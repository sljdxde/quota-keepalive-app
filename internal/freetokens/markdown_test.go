package freetokens

import (
	"strings"
	"testing"
)

// sampleMarkdown 按线上 free-tokens.md 的真实形状裁剪：章节 + 条目 + 字段。
const sampleMarkdown = `# 大模型免费额度与免费 API：Token 羊毛

现在能免费领的大模型额度：每天能领的、新人能领的、限时免费和长期免费的模型。

- 网页版：https://aihot.news/free-tokens
- 更新：2026-12-02 15:08（北京时间）
- 折价：赠金和代金券按面值计算（1 美元约合 6.66 元）。积分按适用于这类用户的官方单独售价折算，不含限时加赠，暂无适用单价的暂不折价。赠送 Token 按模型榜官方价（一般用量，缓存命中 : 输入 : 输出 = 7 : 2 : 1）折算。

## 每天都能领（2 个）

### MiniMax 每日签到领 400 积分

- 提供方：MiniMax
- 能领多少：≈¥6.5（每天 · 400 积分，按官方单独充值 10 元买 2000 积分）
- 怎么领：打开 MiniMax 网页签到，每天可领一次。
- 能用在：MiniMax Code 内按积分计费的模型
- 门槛：限产品内使用、需手动签到
- 有效期：奖励积分长期有效
- 核实：2026-11-28 22:04（北京时间）；官方页面
- 去领：https://platform.minimaxi.com/user-center/basic-information/interface-key

### 海绵音乐每天登录领 100 积分

- 提供方：海绵音乐
- 能领多少：100 积分（每天 · 暂无适用的积分单独售价，暂不折价）
- 怎么领：App 和网页各自发放每日登录积分。
- 能用在：海绵音乐内的 Music 5.3 写歌
- 门槛：限产品内使用、登录自动发放
- 有效期：按积分条款，登录积分次日凌晨 5 点清零
- 核实：2026-11-28 22:02（北京时间）；官方页面
- 去领：https://example.com/music

## 每周都能领（1 个）

### 云知声 U Plan 免费档每周 2500 积分

- 提供方：云知声
- 能领多少：2500 积分（每周 · 暂无适用的积分单独售价，暂不折价）
- 怎么领：手机号登录并完成实名认证后手动领取。
- 能用在：U2-Flash、U2-Med 用通用积分
- 有效期：从开通时起每 7 天刷新，未用不结转
- 核实：2026-11-26 22:08（北京时间）；官方页面
- 去领：https://maas.unisound.com/docs/token-plan/overview

## 每月都能领（1 个）

### Rime 每月 50 美元语音模型额度

- 提供方：Rime
- 能领多少：≈¥333（每月 · 50 美元，按模型榜汇率）
- 怎么领：可用于 Prism 语音对话与语音合成。
- 能用在：所有模型
- 有效期：每月刷新，不结转
- 核实：2026-11-29 22:04（北京时间）；官方页面
- 去领：https://www.rime.ai/pricing

## 其他福利（2 个）

### 千问办公限时免费用 MiniMax M3.1 Flash

- 提供方：阿里 千问办公
- 能领多少：免费（文本推理限时免积分）
- 怎么领：选择带「限免」标识的模型。
- 能用在：MiniMax M3.1 Flash 的文本推理
- 门槛：限产品内使用、仅文本推理免积分
- 截止：2026-12-05 23:59（北京时间）
- 核实：2026-12-01 22:04（北京时间）；官方页面
- 去领：https://docs.qwenwork.cn/activity/minimax-m3-1-flash-free

### Trae 新用户送 100 积分

- 提供方：字节 TRAE
- 能领多少：100 积分（暂无适用的积分单独售价，暂不折价）
- 怎么领：注册即送。
- 能用在：Trae 内模型调用
- 核实：2026-12-01 22:04（北京时间）；官方页面
- 去领：https://example.com/trae

## 回答提示
- 额度、门槛和截止时间以活动页为准。
`

func TestParseMarkdownProjectsDeals(t *testing.T) {
	snapshot, err := ParseMarkdown([]byte(sampleMarkdown))
	if err != nil {
		t.Fatalf("解析失败: %v", err)
	}
	if len(snapshot.Deals) != 6 {
		t.Fatalf("deals 数量 = %d，want 6", len(snapshot.Deals))
	}

	daily := snapshot.Deals[0]
	if daily.Provider != "MiniMax" || daily.Title != "MiniMax 每日签到领 400 积分" {
		t.Fatalf("标题/厂商解析异常: %+v", daily)
	}
	if daily.Kind != "daily" {
		t.Fatalf("kind = %q，want daily", daily.Kind)
	}
	if daily.Yuan == nil || *daily.Yuan != 6.5 || !daily.Counted {
		t.Fatalf("折算金额异常: %+v", daily)
	}
	if daily.Label != "≈¥6.5" {
		t.Fatalf("label = %q，want ≈¥6.5", daily.Label)
	}
	if daily.Detail == "" || daily.AppliesTo == "" {
		t.Fatalf("详情/可用范围为空: %+v", daily)
	}
	if !strings.Contains(daily.URL, "platform.minimaxi.com") {
		t.Fatalf("url 解析异常: %q", daily.URL)
	}
	if daily.Validity != "奖励积分长期有效" {
		t.Fatalf("validity 解析异常: %q", daily.Validity)
	}
	if daily.VerifiedAt == "" {
		t.Fatal("verifiedAt 为空")
	}
	// 门槛拆成标签。
	if len(daily.Tags) != 2 || daily.Tags[0] != "限产品内使用" {
		t.Fatalf("tags 解析异常: %+v", daily.Tags)
	}
}

func TestParseMarkdownSkipsUnpricedDeals(t *testing.T) {
	snapshot, err := ParseMarkdown([]byte(sampleMarkdown))
	if err != nil {
		t.Fatalf("解析失败: %v", err)
	}
	// 「暂不折价」的额度没有 ¥ 金额，不计入今日折算。
	unpriced := snapshot.Deals[1]
	if unpriced.Counted {
		t.Fatalf("不折价的额度不应计入折算: %+v", unpriced)
	}
	if unpriced.Yuan != nil {
		t.Fatalf("不折价的额度不应有金额: %+v", unpriced.Yuan)
	}
	if unpriced.Label != "100 积分" {
		t.Fatalf("label = %q，want 100 积分", unpriced.Label)
	}
}

func TestParseMarkdownKindsBySection(t *testing.T) {
	snapshot, err := ParseMarkdown([]byte(sampleMarkdown))
	if err != nil {
		t.Fatalf("解析失败: %v", err)
	}
	kinds := map[string]string{}
	for _, deal := range snapshot.Deals {
		kinds[deal.Provider] = deal.Kind
	}
	if kinds["MiniMax"] != "daily" {
		t.Fatalf("每天章节的 kind = %q", kinds["MiniMax"])
	}
	if kinds["云知声"] != "weekly" {
		t.Fatalf("每周章节的 kind = %q", kinds["云知声"])
	}
	if kinds["Rime"] != "monthly" {
		t.Fatalf("每月章节的 kind = %q", kinds["Rime"])
	}
	// 其他福利里带「限时」→ limited；带「新人」→ once。
	if kinds["阿里 千问办公"] != "limited" {
		t.Fatalf("限时条目的 kind = %q", kinds["阿里 千问办公"])
	}
	if kinds["字节 TRAE"] != "once" {
		t.Fatalf("新人条目的 kind = %q", kinds["字节 TRAE"])
	}
}

func TestParseMarkdownParsesDeadline(t *testing.T) {
	snapshot, err := ParseMarkdown([]byte(sampleMarkdown))
	if err != nil {
		t.Fatalf("解析失败: %v", err)
	}
	var limited *Deal
	for i := range snapshot.Deals {
		if snapshot.Deals[i].Provider == "阿里 千问办公" {
			limited = &snapshot.Deals[i]
		}
	}
	if limited == nil || limited.EndsAt == nil {
		t.Fatal("限时条目没有截止时间")
	}
	// 2026-12-05 23:59（北京时间）按上游口径保留 +08:00 偏移；
	// 前端 formatEndsAt 统一按 Asia/Shanghai 渲染。
	if !strings.HasPrefix(*limited.EndsAt, "2026-12-05T23:59:00+08:00") {
		t.Fatalf("截止时间解析异常: %q", *limited.EndsAt)
	}
	// 没有截止时间的条目不该凭空造一个。
	for _, deal := range snapshot.Deals {
		if deal.Provider == "MiniMax" && deal.EndsAt != nil {
			t.Fatalf("没有截止时间的条目不应有 endsAt: %+v", deal)
		}
	}
}

func TestParseMarkdownParsesHeader(t *testing.T) {
	snapshot, err := ParseMarkdown([]byte(sampleMarkdown))
	if err != nil {
		t.Fatalf("解析失败: %v", err)
	}
	// 更新时间是北京时间，归一化成 RFC3339。
	if !strings.HasPrefix(snapshot.ServerNow, "2026-12-02T15:08:00+08:00") {
		t.Fatalf("更新时间解析异常: %q", snapshot.ServerNow)
	}
	if snapshot.Basis.USDCNY != 6.66 {
		t.Fatalf("汇率解析异常: %+v", snapshot.Basis)
	}
	if snapshot.Basis.Ratio != "7 : 2 : 1" {
		t.Fatalf("折算口径解析异常: %+v", snapshot.Basis)
	}
}

func TestParseMarkdownRejectsEmptyDocument(t *testing.T) {
	if _, err := ParseMarkdown([]byte("# 空文档\n\n没有条目。\n")); err == nil {
		t.Fatal("没有条目时应报错")
	}
}

func TestParseMarkdownAssignsUniqueIDs(t *testing.T) {
	duplicate := `# 标题

## 每天都能领（2 个）

### 同一标题

- 提供方：某厂
- 能领多少：100 积分
- 核实：2026-12-01 22:04（北京时间）
- 去领：https://example.com

### 同一标题

- 提供方：某厂
- 能领多少：100 积分
- 核实：2026-12-01 22:04（北京时间）
- 去领：https://example.com
`
	snapshot, err := ParseMarkdown([]byte(duplicate))
	if err != nil {
		t.Fatalf("解析失败: %v", err)
	}
	if len(snapshot.Deals) != 2 {
		t.Fatalf("deals 数量 = %d，want 2", len(snapshot.Deals))
	}
	if snapshot.Deals[0].ID == snapshot.Deals[1].ID {
		t.Fatalf("重复条目的 id 应唯一: %q", snapshot.Deals[0].ID)
	}
}

// 厂商名必须与 mapping.go 的映射键对齐，否则三档分档会全部落到「暂无插件」。
func TestParsedProvidersMatchMappings(t *testing.T) {
	snapshot, err := ParseMarkdown([]byte(sampleMarkdown))
	if err != nil {
		t.Fatalf("解析失败: %v", err)
	}
	for _, deal := range snapshot.Deals {
		switch deal.Provider {
		case "MiniMax":
			if _, ok := LookupProvider(deal.Provider); !ok {
				t.Fatalf("MiniMax 应能命中映射")
			}
		case "字节 TRAE":
			if _, ok := LookupProvider(deal.Provider); !ok {
				t.Fatalf("字节 TRAE 应能命中映射")
			}
		}
	}
}
