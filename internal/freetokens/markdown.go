package freetokens

import (
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// AIHOT 在 2026-11-30 左右改了数据策略：网页自用的 free-tokens.data
// （turbo-stream flatten）对程序读取一律返回 403，并要求改用开放入口。
// Token 羊毛只提供了 Markdown 版（free-tokens.md），没有对应的 JSON 接口，
// 所以这里按 Markdown 解析成 Deal。
//
// 结构（AIHOT free-tokens.md）：
//
//	## 每天都能领（14 个）
//
//	### 标题
//
//	- 提供方：xxx
//	- 能领多少：≈¥333（每月 · 50 美元，按模型榜汇率）
//	- 怎么领：……
//	- 能用在：……
//	- 门槛：……
//	- 有效期：……
//	- 截止：2026-12-05 23:59（北京时间）
//	- 核实：2026-11-28 22:04（北京时间）；官方页面
//	- 去领：https://example.com
const (
	// fieldProvider 是厂商名（决定三档分档）。
	fieldProvider = "提供方"
	// fieldAmount 是额度与折算（金额与 kind 的主要来源）。
	fieldAmount = "能领多少"
	// fieldHowTo 是领取方式（展示用长文案）。
	fieldHowTo = "怎么领"
	// fieldAppliesTo 是可用范围（展示用）。
	fieldAppliesTo = "能用在"
	// fieldThreshold 是门槛（转成标签）。
	fieldThreshold = "门槛"
	// fieldValidity 是有效期。
	fieldValidity = "有效期"
	// fieldEndsAt 是截止时间。
	fieldEndsAt = "截止"
	// fieldVerifiedAt 是核实时间。
	fieldVerifiedAt = "核实"
	// fieldURL 是领取入口。
	fieldURL = "去领"
)

// 章节标题 → kind。章节是上游给的稳定语义，比从文案猜更可靠。
const (
	kindDaily   = "daily"
	kindWeekly  = "weekly"
	kindMonthly = "monthly"
	kindOnce    = "once"
	kindLimited = "limited"
	kindFree    = "free"
)

var (
	// headingRe 匹配章节标题：## 每天都能领（14 个）
	headingRe = regexp.MustCompile(`^##\s+(.+?)(（[^）]*）)?\s*$`)
	// itemRe 匹配条目标题：### 标题
	itemRe = regexp.MustCompile(`^###\s+(.+?)\s*$`)
	// fieldRe 匹配条目字段：- 提供方：xxx
	fieldRe = regexp.MustCompile(`^-\s*([^：:]+)[：:]\s*(.*)$`)
	// yuanRe 提取折算金额：≈¥333 / ¥10 / ≈¥5.4 起
	yuanRe = regexp.MustCompile(`¥\s*([0-9]+(?:\.[0-9]+)?)`)
	// amountPrefixRe 提取括号里的额度说明头：≈¥333（每月 · 50 美元，按模型榜汇率）
	amountPrefixRe = regexp.MustCompile(`^([^（(]*)[（(]([^）)]*)[）)]`)
	// usdRe 从说明里提美元面值：50 美元 / 2.5 美元
	usdRe = regexp.MustCompile(`([0-9]+(?:\.[0-9]+)?)\s*美元`)
	// deadlineRe 从截止时间里提日期时间：2026-12-05 23:59（北京时间）
	deadlineRe = regexp.MustCompile(`(\d{4})-(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?`)
	// updatedRe 从头部更新时间里提日期时间：2026-12-02 15:08（北京时间）
	updatedRe = regexp.MustCompile(`(\d{4})-(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})`)
	// beijingZone 是截止时间使用的时区（北京时间）。
	beijingZone = "Asia/Shanghai"
)

// ParseMarkdown 把 AIHOT free-tokens.md 解析成快照。
func ParseMarkdown(text []byte) (Snapshot, error) {
	lines := strings.Split(strings.ReplaceAll(string(text), "\r\n", "\n"), "\n")
	snapshot := Snapshot{}
	deals := make([]Deal, 0, 64)
	seen := map[string]int{}
	var section string
	var current *Deal
	var fields map[string]string

	flush := func() {
		if current == nil {
			return
		}
		deal := *current
		deal.Provider = strings.TrimSpace(fields[fieldProvider])
		deal.Title = strings.TrimSpace(fields["标题"])
		deal.Detail = strings.TrimSpace(fields[fieldHowTo])
		deal.AppliesTo = strings.TrimSpace(fields[fieldAppliesTo])
		deal.Validity = strings.TrimSpace(fields[fieldValidity])
		deal.VerifiedAt = strings.TrimSpace(fields[fieldVerifiedAt])
		deal.URL = strings.TrimSpace(fields[fieldURL])
		deal.ID = dealID(deal)
		// 同厂商同标题可能重复（上游偶发），加序号保证 id 唯一。
		if count, ok := seen[deal.ID]; ok {
			seen[deal.ID] = count + 1
			deal.ID = fmt.Sprintf("%s-%d", deal.ID, count+1)
		} else {
			seen[deal.ID] = 1
		}
		amount := strings.TrimSpace(fields[fieldAmount])
		deal.Label = amountLabel(amount)
		deal.Yuan, deal.Counted = parseAmount(amount)
		deal.Tags = append(deal.Tags, splitTags(fields[fieldThreshold])...)
		if ends := parseDeadline(fields[fieldEndsAt]); ends != nil {
			deal.EndsAt = ends
		}
		deal.Kind = kindForDeal(section, deal)
		deals = append(deals, deal)
		current = nil
		fields = nil
	}

	for _, line := range lines {
		switch {
		case strings.HasPrefix(line, "## ") && !strings.HasPrefix(line, "### "):
			flush()
			if match := headingRe.FindStringSubmatch(line); match != nil {
				section = strings.TrimSpace(match[1])
			} else {
				section = ""
			}
		case strings.HasPrefix(line, "### "):
			flush()
			match := itemRe.FindStringSubmatch(line)
			if match == nil {
				continue
			}
			current = &Deal{}
			fields = map[string]string{"标题": strings.TrimSpace(match[1])}
		default:
			if current == nil {
				continue
			}
			match := fieldRe.FindStringSubmatch(line)
			if match == nil {
				continue
			}
			key := strings.TrimSpace(match[1])
			value := strings.TrimSpace(match[2])
			// 同一字段出现多次时保留首条（上游不会重复，重复多半是脏数据）。
			if _, exists := fields[key]; !exists {
				fields[key] = value
			}
		}
	}
	flush()

	if len(deals) == 0 {
		return Snapshot{}, errors.New("free-tokens.md 没有解析出任何额度条目")
	}
	snapshot.Deals = deals
	snapshot.Basis = parseBasis(lines)
	snapshot.ServerNow = parseUpdated(lines)
	snapshot.ExpiresAt = snapshot.ServerNow
	return snapshot, nil
}

// kindForDeal 由章节与文案决定 kind；「其他福利」里按文案细分
// 一次性赠送 / 限时免费 / 长期免费。
func kindForDeal(section string, deal Deal) string {
	switch section {
	case "每天都能领":
		return kindDaily
	case "每周都能领":
		return kindWeekly
	case "每月都能领":
		return kindMonthly
	}
	// 其他福利：新人一次性额度 / 限时免费 / 长期免费。
	// 判定要同时看标题、额度文案与领取说明——「限时免费」常只写在说明里
	// （例如 Devin Desktop 的标题只有「免费用」，详情才写「限时免费」）。
	text := deal.Title + " " + deal.Label + " " + deal.Detail
	if strings.Contains(text, "限时") || strings.Contains(text, "限免") {
		return kindLimited
	}
	// 体验卡、试用这类一次性福利同样归到「一次性」，不是长期免费。
	if strings.Contains(text, "体验") || strings.Contains(text, "试用") ||
		strings.Contains(text, "新人") || strings.Contains(text, "新用户") {
		return kindOnce
	}
	if strings.Contains(text, "免费") {
		return kindFree
	}
	return kindOnce
}

// amountLabel 从额度文案里取出可读的额度描述（不含括号里的折算说明）。
func amountLabel(amount string) string {
	match := amountPrefixRe.FindStringSubmatch(amount)
	if match == nil {
		return amount
	}
	label := strings.TrimSpace(match[1])
	if label == "" {
		return amount
	}
	return label
}

// parseAmount 解析折算金额：文案里有 ¥ 才是可折算额度，counted=true；
// 「暂无适用的积分单独售价，暂不折价」这类没有 ¥ 的不计入今日折算。
func parseAmount(amount string) (*float64, bool) {
	match := yuanRe.FindStringSubmatch(amount)
	if match == nil {
		return nil, false
	}
	value, err := strconv.ParseFloat(match[1], 64)
	if err != nil || value <= 0 {
		return nil, false
	}
	return &value, true
}

// splitTags 把门槛拆成标签（逗号或顿号分隔）。
func splitTags(threshold string) []string {
	threshold = strings.TrimSpace(threshold)
	if threshold == "" {
		return nil
	}
	parts := strings.FieldsFunc(threshold, func(r rune) bool {
		return r == ',' || r == '，' || r == '、' || r == ';'
	})
	tags := make([]string, 0, len(parts))
	for _, part := range parts {
		if tag := strings.TrimSpace(part); tag != "" {
			tags = append(tags, tag)
		}
	}
	return tags
}

// parseDeadline 解析截止时间（北京时间）成 RFC3339；没有截止时间返回 nil。
func parseDeadline(value string) *string {
	match := deadlineRe.FindStringSubmatch(value)
	if match == nil {
		return nil
	}
	location, err := time.LoadLocation(beijingZone)
	if err != nil {
		location = time.FixedZone("CST", 8*3600)
	}
	layout := "2006-01-02 15:04"
	if match[4] == "" {
		layout = "2006-01-02"
	}
	parsed, err := time.ParseInLocation(layout, match[0], location)
	if err != nil {
		return nil
	}
	formatted := parsed.Format(time.RFC3339)
	return &formatted
}

// parseBasis 从头部折价说明里抽汇率与折算口径。
func parseBasis(lines []string) Basis {
	basis := Basis{Mix: "一般用量", Ratio: "7 : 2 : 1"}
	for _, line := range lines {
		if !strings.HasPrefix(line, "- 折价：") {
			continue
		}
		value := strings.TrimPrefix(line, "- 折价：")
		if match := regexp.MustCompile(`1 美元约合 ([0-9.]+) 元`).FindStringSubmatch(value); match != nil {
			if rate, err := strconv.ParseFloat(match[1], 64); err == nil {
				basis.USDCNY = rate
			}
		}
		if match := regexp.MustCompile(`缓存命中 : 输入 : 输出 = ([0-9]+ : [0-9]+ : [0-9]+)`).FindStringSubmatch(value); match != nil {
			basis.Ratio = match[1]
		}
		break
	}
	return basis
}

// parseUpdated 从头部拿更新时间（北京时间），归一化成 RFC3339。
func parseUpdated(lines []string) string {
	for _, line := range lines {
		if !strings.HasPrefix(line, "- 更新：") {
			continue
		}
		match := updatedRe.FindStringSubmatch(line)
		if match == nil {
			continue
		}
		location, err := time.LoadLocation(beijingZone)
		if err != nil {
			location = time.FixedZone("CST", 8*3600)
		}
		parsed, err := time.ParseInLocation("2006-01-02 15:04", match[0], location)
		if err != nil {
			return ""
		}
		return parsed.Format(time.RFC3339)
	}
	return ""
}

// dealID 给条目生成稳定 id：厂商 + 标题（保留中文，截断到合理长度）。
func dealID(deal Deal) string {
	base := strings.TrimSpace(deal.Provider + "-" + deal.Title)
	base = strings.Map(func(r rune) rune {
		switch {
		case r == ' ' || r == '-' || r == '_' || r == '/':
			return '-'
		case r < 0x20 || r == 0x7f:
			return -1
		default:
			return r
		}
	}, base)
	if base == "" {
		base = "deal"
	}
	return base
}
