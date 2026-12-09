package gui

import (
	"strings"
	"testing"
)

// 免费额度页（AIHOT · Token 羊毛）是这一版新增的第六个页签：确认入口、
// 三档筛选、列表挂载点、绑定调用与纯函数模块都在产物里。
func TestFreeTokensPageShipped(t *testing.T) {
	data, err := frontendFS.ReadFile("frontend/main.html")
	if err != nil {
		t.Fatal(err)
	}
	page := string(data)
	requireStrings(t, page, "免费额度页",
		`data-tab="freetokens"`,
		`id="freetokens"`,
		`id="freetokens-tiers"`,
		`id="freetokens-list"`,
		`id="freetokens-hero"`,
		`id="freetokens-search"`,
		`class="ft-tiles" id="freetokens-tiers"`,
		`<search class="ft-filters" id="ft-filters" aria-label="搜索和筛选免费额度">`,
		`class="ft-find"`,
		`class="ft-sort"`,
		`placeholder="搜索厂商、标题或标签"`,
		`badge.className = "ft-tile-count"`,
		`side.className = "ft-row-side"`,
		`open.className = "ft-open"`,
		`groupRows.className = "ft-group-rows"`,
		`id="freetokens-refresh"`,
		`Bound.FreeTokensGet(`,
		`Bound.OpenURL(`,
		`from "./assets/free-tokens.js"`,
		`from "./assets/ft-select.js"`,
		`enhanceFreeTokenSelects(document.getElementById("freetokens"))`,
		`function renderFreeTokens(`,
		`function loadFreeTokens(`,
		`function freeTokenAvatar(`,
		`providerIconSpec(providerId)`,
		`deal.qka_provider_icon`,
		`.ft-avatar.has-icon`,
		`.ft-avatar .provider-glyph`,
		`<h1>免费额度</h1>`,
		`AIHOT`,
		`id="freetokens-nav" aria-label="免费额度页面" hidden`,
		`const FREE_TOKEN_BADGES_PETS_ENABLED = false`,
		`const FREE_TOKEN_LEADERBOARD_ENABLED = false`,
	)
	if strings.Contains(page, `results.scrollIntoView({ block: "start", behavior: "instant" })`) {
		t.Error("免费额度筛选和分页不应通过 scrollIntoView 改变页面滚动位置")
	}
	requireStrings(t, page, "免费额度焦点行为",
		`ft("freetokens-search").focus({ preventScroll: true });`,
	)

	script, err := frontendFS.ReadFile("frontend/assets/free-tokens.js")
	if err != nil {
		t.Fatal(err)
	}
	requireStrings(t, string(script), "免费额度纯函数",
		`export const TIERS`,
		`export function tierLabel(`,
		`export function kindLabel(`,
		`export function actionLabel(`,
		`export function formatYuan(`,
		`export function summaryText(`,
		`export function dealMeta(`,
		`export function filterDeals(`,
		`export function heroText(`,
		`export function findDealProvider(`,
	)

	bindings, err := frontendFS.ReadFile("frontend/bindings/qka/internal/gui/boundservice.js")
	if err != nil {
		t.Fatal(err)
	}
	requireStrings(t, string(bindings), "免费额度绑定",
		`export function FreeTokensGet(force)`,
		`$Call.ByID(3050685063, force)`,
		`export function OpenURL(raw)`,
		`$Call.ByID(3465478630, raw)`,
	)

	views, err := frontendFS.ReadFile("frontend/assets/free-quota-views.js")
	if err != nil {
		t.Fatal(err)
	}
	requireStrings(t, string(views), "道馆、伙伴与徽章图鉴",
		`const extraPetSprites = new Map(`,
		`export function gymRulebook(`,
		`道馆徽章 · 10 枚`,
		`领取徽章 · 5 档`,
		`任意一项达到门槛`,
		`八座常规道馆全部解锁后自动开启`,
		`export function tokenHistoryMarkup(`,
		`export function leaderboardMarkup(`,
		`Token 速率统计与峰值趋势`,
		`活跃热力图与每日趋势`,
		`近 14 日柱状图`,
		`export function formatTokenTotal(`,
		`连续使用 Streak`,
	)
	for _, asset := range []string{
		"frontend/assets/pokemon/gengar.png",
		"frontend/assets/pokemon/eevee.png",
		"frontend/assets/pokemon/snorlax.png",
		"frontend/assets/pokemon/dragonite.png",
		"frontend/assets/pokemon/meowth.png",
		"frontend/assets/pokemon/jessie.svg",
		"frontend/assets/pokemon/james.svg",
	} {
		data, err := frontendFS.ReadFile(asset)
		if err != nil {
			t.Fatalf("缺少伙伴素材 %s: %v", asset, err)
		}
		if len(data) == 0 {
			t.Fatalf("伙伴素材为空: %s", asset)
		}
	}
}

func TestFreeTokensSelectUsesCustomMenu(t *testing.T) {
	pageData, err := frontendFS.ReadFile("frontend/main.html")
	if err != nil {
		t.Fatal(err)
	}
	page := string(pageData)
	requireStrings(t, page, "免费额度下拉结构",
		`<div class="ft-sort">`,
		`<div class="ft-sort ft-sort-compact">`,
		`id="freetokens-sort" aria-label="排序免费额度"`,
		`id="ft-badge-filter" aria-label="徽章筛选"`,
	)
	for _, forbidden := range []string{
		`<label class="ft-sort">`,
		`<label class="ft-sort ft-sort-compact">`,
	} {
		if strings.Contains(page, forbidden) {
			t.Errorf("下拉选择不应再用 label 包原生 select：%q", forbidden)
		}
	}

	scriptData, err := frontendFS.ReadFile("frontend/assets/ft-select.js")
	if err != nil {
		t.Fatal(err)
	}
	requireStrings(t, string(scriptData), "自定义下拉组件",
		`export function nextEnabledIndex(`,
		`export function firstEnabledIndex(`,
		`export function lastEnabledIndex(`,
		`export function selectAccessibleLabel(`,
		`export function menuPlacement(`,
		`export function enhanceSelect(`,
		`export function enhanceFreeTokenSelects(`,
		`role", "combobox"`,
		`role", "listbox"`,
		`aria-activedescendant`,
		`classList.toggle("is-above"`,
		`ArrowDown`,
		`Escape`,
		`select.dispatchEvent(new Event("change"`,
	)

	cssData, err := frontendFS.ReadFile("frontend/assets/free-quota.css")
	if err != nil {
		t.Fatal(err)
	}
	requireStrings(t, string(cssData), "自定义下拉样式",
		`.ft-select-trigger {`,
		`.ft-select-menu {`,
		`.ft-select-option.is-selected`,
		`.ft-sort.is-open .ft-sort-chevron`,
		`.ft-sort.is-above .ft-select-menu`,
		`.ft-select-trigger, .ft-select-option { min-height: 44px; }`,
		`#freetokens .ft-select-native`,
	)
}
