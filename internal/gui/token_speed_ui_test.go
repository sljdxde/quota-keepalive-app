package gui

import (
	"strings"
	"testing"
)

func TestTokenSpeedPageUsesBackendSnapshot(t *testing.T) {
	data, err := frontendFS.ReadFile("frontend/main.html")
	if err != nil {
		t.Fatal(err)
	}
	page := string(data)
	for _, want := range []string{
		`data-tab="speed"`,
		`id="speed"`,
		"速度和用量",
		`id="speed-v2-root"`,
		`createSpeedUsageView`,
		`assets/speed-usage.js`,
		`assets/speed-usage.css`,
		`qka/internal/gui.BoundService.FreeTokensLeaderboard`,
		"Bound.TokenSpeedGet()",
		`Events.On("tokenspeed-changed"`,
		"output_tokens_per_second",
		"title_theme",
		"title_theme_id",
		"title_catalog",
		`id="title-picker-dialog"`,
		`id="title-theme-grid"`,
		`id="title-ladder-grid"`,
		`id="title-ladder-preview"`,
		`assets/title-system.js`,
		`href="assets/title-system.css"`,
		`title-rank-mark`,
		`title-rank-sigil`,
		`position: fixed; inset: 0; margin: auto;`,
		`Bound.SettingsSetString("title_theme"`,
	} {
		if !strings.Contains(page, want) {
			t.Errorf("Token 速度页缺少 %q", want)
		}
	}
	// 旧会话样式还在共享样式表中，实时来源的数据绑定由速度页组件负责。
	requireStrings(t, readFrontendAsset(t, "frontend/assets/qka-ui.css"), "会话样式", ".sess-agent", ".sess-row")
	usagePage, err := frontendFS.ReadFile("frontend/assets/speed-usage.js")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		`export function createSpeedUsageView`,
		"input_tokens_per_second",
		"source.today_total_tokens",
		"generating_agents",
		"session.generating",
		`id="su-source-rows"`,
		`class="su-source-cell"`,
		`data-period="7d" aria-pressed="false"`,
		`data-period="30d" aria-pressed="true"`,
		`data-scope="top10"`,
		`data-scope="top100"`,
		`class="su-v3-overview-grid"`,
		`class="su-v3-analysis-grid"`,
		`su-v3-live-card`,
		`su-v3-total-card`,
		`su-v3-model-card`,
		`su-v3-heat-card`,
		`su-v3-table-card`,
		`id="su-total-value"`,
		`id="su-total-share"`,
		`id="su-live-input"`,
		`id="su-live-total"`,
		`id="su-live-peak"`,
		`id="su-model-tooltip"`,
		`id="su-chart-total"`,
		`id="su-chart-axis-labels"`,
		`id="su-provider-grid"`,
		`id="su-provider-donut"`,
		`class="su-provider-arc"`,
		`class="su-provider-center"`,
		`--su-star-1`,
		`--su-star-4`,
		`--su-star-8`,
		`id="su-daily-rows"`,
		`id="su-chart-range"`,
		`id="su-unit-system"`,
		`data-unit-system="metric"`,
		`data-unit-system="chinese"`,
		`K/M/B`,
		`千/万/亿`,
		`data-chart-period="7d"`,
		`data-chart-period="30d"`,
		`Token 用量`,
		`Token 用量热力图`,
		`用量趋势`,
		`每日明细`,
		`峰值 ' + formatRate(point.peak) + ' tok/s`,
		`id="su-rank-banner"`,
		`class="su-rank-table-head"`,
		`role="table"`,
		`aria-label="排行榜 Top 100"`,
		`aria-colcount="5"`,
		`aria-rowcount="100"`,
		`role="columnheader"`,
		`role="rowgroup"`,
		`aria-rowcount`,
		`id="su-rank-dialog"`,
		`id="su-source-dialog"`,
		`id="su-speed-orb-gl"`,
		`id="su-speed-orb-fx"`,
		`setRoll(valueNode`,
		`duration: 620`,
		`id="su-live-meter"`,
		`id="su-live-shockwave"`,
		`pulse(strength = .6)`,
		`cell.addEventListener("click"`,
		`cell.addEventListener("mouseenter"`,
		`renderHeatDetail(item, true)`,
		`function emptyBoard`,
		`const MAX_PLAUSIBLE_RATE = 1000`,
		`function validMeasuredRate`,
		`export function dailyRatePoints`,
		`export function dailyTokenPoints`,
		`export function formatTokensBySystem`,
		`export function formatRate`,
		`rateNumber`,
		`maximumFractionDigits: 0`,
		`today_by_model`,
		`暂无本机模型数据`,
		`state.modelSignature`,
		`now - state.modelRenderedAt < 60_000`,
		`const LIVE_REFRESH_MS = 1600`,
		`now - state.liveRenderedAt >= LIVE_REFRESH_MS`,
		`MOCK_RANK_PEOPLE`,
		`MOCK_RANK_POOL_SIZE = 500`,
		`buildMockRankPool(MOCK_RANK_POOL_SIZE)`,
		`RANK_TITLES`,
		`export function rankTitleFor`,
		`极速冠军`,
		`实力选手`,
		`共 ' + rows.length + ' 人`,
		`其他参与者为模拟数据`,
		`su-model-tooltip`,
		`export function popAvatarMarkup`,
		`su-pop-avatar`,
		`su-chart-bar-cap`,
		`su-chart-bar-glint`,
		`su-chart-current-dot`,
		`su-chart-tip`,
		`id="su-heat-months"`,
		`class="su-heat-weekdays"`,
		`不含提示词或响应正文`,
		`输出速度按每个响应首个正文到完成的时间计算`,
		`id="su-orb-title-icon"`,
		`titleLevelSigilMarkup`,
		`titleLevelForSpeed`,
		`BOARD_RANK_TITLES`,
		`极速冠军`,
		`日榜冠军`,
		`总榜至尊`,
	} {
		if !strings.Contains(string(usagePage), want) {
			t.Errorf("速度和用量原型组件缺少 %q", want)
		}
	}
	usageCSS, err := frontendFS.ReadFile("frontend/assets/speed-usage.css")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		`.su-live-strip`,
		`--su-live-border`,
		`--su-live-shadow`,
		`.su-speed-stats`,
		`.su-heat-grid`,
		`.su-heat-months`,
		`.su-heat-weekdays`,
		`.su-heat-cell:hover`,
		`@keyframes su-chart-bar-in`,
		`@keyframes su-chart-glint-in`,
		`@keyframes su-arc-in`,
		`.su-provider-arc.is-active`,
		`.su-provider-card:hover`,
		`.su-model-rank:hover`,
		`.su-chart-bar`,
		`.su-v3-overview-grid`,
		`.su-v3-analysis-grid`,
		`.su-v3-live-card`,
		`.su-v3-total-card`,
		`.su-v3-model-card`,
		`.su-v3-heat-card`,
		`.su-v3-chart-axis-labels`,
		`.su-model-tooltip`,
		`.su-v3-model-card .su-provider-center`,
		`@keyframes su-saturn-orbit`,
		`.su-total-value`,
		`.su-total-unit`,
		`.su-card-actions`,
		`.su-provider-grid`,
		`.su-daily-table`,
		`@media (prefers-reduced-transparency: reduce)`,
		`@keyframes su-status-pulse`,
		`@keyframes su-shockwave`,
		`.su-split`,
		`.su-rank-row`,
		`.su-dialog`,
	} {
		if !strings.Contains(string(usageCSS), want) {
			t.Errorf("速度和用量样式缺少 %q", want)
		}
	}
	if strings.Contains(string(usageCSS), ".su-speed-stat::before") {
		t.Error("统计卡不应使用单侧色条强调")
	}
	if strings.Contains(string(usageCSS), "overflow-x: auto") {
		t.Error("速度和用量页不应依赖屏内横向滚动")
	}
	if strings.Contains(string(usageCSS), "animation: su-card-sheen") ||
		strings.Contains(string(usageCSS), "animation: su-chart-scan") {
		t.Error("常驻扫光动画应移除")
	}
	if strings.Contains(string(usageCSS), "--su-hero-bg-deep") ||
		strings.Contains(string(usageCSS), "--su-on-dark") {
		t.Error("实时速度卡应使用页面主题令牌，不应保留独立深色表面")
	}
	if strings.Contains(string(usagePage), `<svg class="su-speed-chart"`) &&
		!strings.Contains(string(usagePage), `aria-label="Token 用量日柱图"`) {
		t.Error("用量趋势应使用柱状图语义")
	}
	if !strings.Contains(string(usagePage), `你的成绩为真实采集`) ||
		!strings.Contains(string(usagePage), `模拟对手`) {
		t.Error("人物排行榜应明确区分本机真实成绩与模拟对手")
	}
	if strings.Contains(string(usagePage), `formatMoney(`) ||
		strings.Contains(string(usagePage), `次 · 省 `) {
		t.Error("热力图详情不应根据 Token 估算虚构节省金额")
	}
	if strings.Contains(string(usagePage), `if (state.period === "day") renderKpis();`) {
		t.Error("实时速度快照不应在每次轮询时重建模型分布")
	}
	if !strings.Contains(string(usagePage), `renderModels(false);`) ||
		!strings.Contains(string(usagePage), `now - state.modelRenderedAt < 60_000`) {
		t.Error("模型分布应按稳定快照节流更新")
	}
	if strings.Contains(string(usagePage), `window.__qkaSpeedUsageView`) {
		t.Error("速度和用量组件不应向生产页面暴露调试视图对象")
	}
	if strings.Contains(string(usagePage), `aria-colcount", "4"`) {
		t.Error("排行榜列数必须与五个表头单元格保持一致")
	}
	if strings.Contains(string(usagePage), `'<tr><td colspan="4" class="su-empty">`) {
		t.Error("排行榜空态应使用与行容器一致的 div 结构")
	}
	if !strings.Contains(string(usagePage), `class="su-v3-heat-layout"`) ||
		!strings.Contains(string(usagePage), `id="su-heat-detail" aria-live="polite"`) {
		t.Error("热力图应使用日历与详情并排的完整布局")
	}
	if !strings.Contains(string(usagePage), `class="su-v3-live-body"`) ||
		!strings.Contains(string(usagePage), `class="su-v3-total-main"`) {
		t.Error("实时速度和 Token 用量应使用并列总览布局")
	}
	if strings.Contains(string(usagePage), `const slotWidth = plotWidth / Math.max(1, data.points.length);`) {
		t.Error("用量趋势渲染必须使用新的 dailyTokenPoints 数据")
	}
	if strings.Contains(string(usagePage), `'<td class="is-num"><b>' + number.format(tokens) +`) {
		t.Error("每日明细应使用全局 Token 单位系统")
	}
	for _, forbidden := range []string{
		`TOTAL TOKENS`,
		`ACTIVITY HEATMAP`,
		`USAGE TREND`,
		`Daily Breakdown`,
		`<span>Started `,
		`<span>Active days `,
	} {
		if strings.Contains(string(usagePage), forbidden) {
			t.Errorf("速度和用量界面说明应使用中文，仍包含 %q", forbidden)
		}
	}
	if strings.Contains(string(usagePage), `String(row[0]).slice(0, 1)`) {
		t.Error("排行榜头像不应使用姓名首字母")
	}
	if strings.Contains(string(usagePage), `' + text(hit.name) + '</span>';`) {
		t.Error("模型圆环悬停时不应把长模型名塞进圆环中心")
	}
	for _, want := range []string{
		`--su-medal-gold: var(--gold)`,
		`--su-medal-silver: var(--accent)`,
		`--su-medal-bronze: var(--bad)`,
	} {
		if !strings.Contains(string(usageCSS), want) {
			t.Errorf("排行榜奖牌色应复用现有语义令牌 %q", want)
		}
	}
	titleSystem, err := frontendFS.ReadFile("frontend/assets/title-system.js")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		"titleThemeSigilMarkup",
		"titleThemeLabel",
		"stroke-width=\"1.75\"",
		"export function titleLevelProgress",
	} {
		if !strings.Contains(string(titleSystem), want) {
			t.Errorf("共享称号体系缺少 %q", want)
		}
	}
	if strings.Contains(page, "setInterval(") {
		t.Error("Token 速度页不应在前端重复实现采样计时器")
	}
	if strings.Contains(page, `<b>当前称号</b>`) {
		t.Error("速度称号面板应直接展示当前称号，而不是泛化的占位标签")
	}
	if strings.Contains(page, "<h1>Token 速度</h1>") {
		t.Error("速度页应改名为速度和用量，而不是保留旧标题")
	}
	for _, forbidden := range []string{
		"title-icons.js",
		"title-icons.css",
		"title-vehicles/",
		"speed-orbit",
		"motion-breathe",
	} {
		if strings.Contains(page, forbidden) {
			t.Errorf("Token 速度页不应保留旧称号实现 %q", forbidden)
		}
	}
}

// 速度页改由 speed-usage.js 现场构建后，旧版静态标记是一份没人读的死 DOM：
// 它仍会被解析、仍要在每次打开窗口时建节点。这里锁住「不许回来」。
func TestTokenSpeedPageHasNoLegacyMarkup(t *testing.T) {
	data, err := frontendFS.ReadFile("frontend/main.html")
	if err != nil {
		t.Fatal(err)
	}
	page := string(data)
	for _, forbidden := range []string{
		`speed-legacy-template`,
		`class="speed-hero"`,
		`class="speed-rank-panel"`,
		`id="speed-sources"`,
		`id="speed-title-picker"`,
	} {
		if strings.Contains(page, forbidden) {
			t.Errorf("速度页不应残留旧版静态标记 %q", forbidden)
		}
	}
	for _, want := range []string{
		`let speedUsageView = null`,
		`function ensureSpeedUsageView()`,
		`SPEED_USAGE_RELEASE_MS`,
		`root.replaceChildren()`,
	} {
		if !strings.Contains(page, want) {
			t.Errorf("速度页缺少懒加载或回收逻辑 %q", want)
		}
	}
}

func TestTokenSpeedBindingUsesStableMethodID(t *testing.T) {
	data, err := frontendFS.ReadFile("frontend/bindings/qka/internal/gui/boundservice.js")
	if err != nil {
		t.Fatal(err)
	}
	bindings := string(data)
	if !strings.Contains(bindings, "export function TokenSpeedGet()") ||
		!strings.Contains(bindings, "$Call.ByID(1388247339)") {
		t.Fatal("TokenSpeedGet Wails 绑定缺失或方法 ID 已漂移")
	}
}
