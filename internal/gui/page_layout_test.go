package gui

import (
	"strings"
	"testing"
)

// cssRule 返回选择器 sel 对应的声明块（去掉花括号）；找不到返回空串。
func cssRule(source, sel string) string {
	i := strings.Index(source, sel)
	if i < 0 {
		return ""
	}
	rest := source[i+len(sel):]
	if j := strings.Index(rest, "}"); j >= 0 {
		return rest[:j]
	}
	return ""
}

// 页面留白：内容不应被硬卡在 1040px（旧实现 max(30px, calc(50% - 520px))），
// 宽窗口下两侧各浪费近 200px。这里锁住「按比例留白 + 更宽上限」的方案。
func TestPageGuttersUseProportionalPadding(t *testing.T) {
	data, err := frontendFS.ReadFile("frontend/main.html")
	if err != nil {
		t.Fatal(err)
	}
	page := string(data)
	rule := cssRule(page, ".page {")
	if rule == "" {
		t.Fatal("找不到 .page 规则")
	}
	if strings.Contains(rule, "calc(50% - 520px)") {
		t.Error(".page 仍在使用硬编码 1040px 内容宽度：宽窗口下留白过多")
	}
	for _, want := range []string{"clamp(16px", "max-width: 1180px", "margin-inline: auto"} {
		if !strings.Contains(rule, want) {
			t.Errorf(".page 缺少 %q:\n%s", want, rule)
		}
	}
}
