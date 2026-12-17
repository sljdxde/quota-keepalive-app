package gui

import (
	"strings"
	"testing"
)

func renderAppsBody(t *testing.T, page string) string {
	t.Helper()
	start := strings.Index(page, "async function renderApps()")
	if start < 0 {
		t.Fatal("找不到 renderApps")
	}
	rest := page[start:]
	end := strings.Index(rest, "function rowNode(")
	if end < 0 {
		t.Fatal("renderApps 结构变化，无法定位函数体")
	}
	return rest[:end]
}

// 回归保护：应用管理页首次渲染会先写入「正在加载供应商…」占位框，然后
// replaceChildren 后 appendChild 分组。如果成功拿到数据后不清空 body，
// 占位框会永久留在列表上方——看起来像「一直在加载供应商」，实际数据早到了。
func TestAppsBodyClearsLoadingPlaceholder(t *testing.T) {
	data, err := frontendFS.ReadFile("frontend/main.html")
	if err != nil {
		t.Fatal(err)
	}
	body := renderAppsBody(t, string(data))

	// 占位框必须存在（否则冷启动时用户看到空白，误以为坏了）。
	if !strings.Contains(body, "正在加载供应商") {
		t.Error("首次渲染仍应显示「正在加载供应商…」占位")
	}
	awaitIdx := strings.Index(body, "await Bound.ProvidersList()")
	if awaitIdx < 0 {
		t.Fatal("找不到 ProvidersList 调用")
	}
	after := body[awaitIdx:]
	clearIdx := strings.Index(after, "body.replaceChildren()")
	firstAppend := strings.Index(after, "body.appendChild(")
	if clearIdx < 0 {
		t.Fatal("成功拿到数据后没有清空 apps-body：占位框会永久残留")
	}
	if firstAppend >= 0 && clearIdx > firstAppend {
		t.Fatal("清空必须发生在 appendChild 之前，否则占位框仍会被保留")
	}
	if !strings.Contains(after, `body.dataset.loaded = "1"`) {
		t.Fatal("成功分支应标记 body 已加载，否则占位框每次重绘都会插回来")
	}
}

// 回归保护：读取失败时不能把提示换成加载占位就重试——那样用户只看到一个
// 静止的「正在加载」，既看不到原因也没有可点的入口。
func TestAppsFailureKeepsNoticeAndRetryButton(t *testing.T) {
	data, err := frontendFS.ReadFile("frontend/main.html")
	if err != nil {
		t.Fatal(err)
	}
	page := string(data)
	body := renderAppsBody(t, page)

	catchIdx := strings.Index(body, "} catch (err) {")
	if catchIdx < 0 {
		t.Fatal("找不到失败分支")
	}
	recoverIdx := strings.Index(body[catchIdx:], "appsLoadFailed = false;")
	if recoverIdx < 0 {
		t.Fatal("找不到成功分支的状态复位")
	}
	failure := body[catchIdx : catchIdx+recoverIdx]
	for _, want := range []string{
		"appsLoadFailed = true",
		"retryRenderOnce(\"apps\", renderApps)",
		"appsNoticeHTML(",
		"wireAppsRetry(body)",
	} {
		if !strings.Contains(failure, want) {
			t.Errorf("失败分支缺少 %q：用户会看不到原因也点不到重试", want)
		}
	}
	if !strings.Contains(failure, "if (!body.dataset.loaded)") {
		t.Error("已画出列表时，刷新失败不应清掉旧数据")
	}
	if !strings.Contains(page, "data-apps-retry") {
		t.Error("提示框应带一个可点的重试按钮")
	}
}

// 回归保护：今日活跃只是附加信息，不该挡住供应商行的首屏渲染。
func TestAppsRendersRowsBeforeActivityRefresh(t *testing.T) {
	data, err := frontendFS.ReadFile("frontend/main.html")
	if err != nil {
		t.Fatal(err)
	}
	body := renderAppsBody(t, string(data))

	activityIdx := strings.Index(body, "refreshActivityView();")
	if activityIdx < 0 {
		t.Fatal("renderApps 没有刷新今日活跃")
	}
	if strings.Contains(body[:activityIdx], "await refreshActivityView()") {
		t.Fatal("今日活跃不应被 await 挡住首屏")
	}
}

// 回归保护：第 n 次自动重试要按序号等待。按「当前已重试次数」算延迟时
// 第一次是 0ms，等于立刻重跑，失败循环会变成忙等。
func TestAppsRetryBacksOff(t *testing.T) {
	data, err := frontendFS.ReadFile("frontend/main.html")
	if err != nil {
		t.Fatal(err)
	}
	page := string(data)
	if !strings.Contains(page, "function renderRetryDelay(attempt) {") {
		t.Fatal("缺少重试间隔函数")
	}
	if !strings.Contains(page, "renderRetryDelay(count + 1)") {
		t.Fatal("定时器应按「第几次重试」计算等待时间，否则首次重试 0ms 立即重跑")
	}
	if !strings.Contains(page, "Math.min(8000, 2500 * attempt)") {
		t.Fatal("等待时间应从 2.5s 起逐次放缓并封顶")
	}
}
