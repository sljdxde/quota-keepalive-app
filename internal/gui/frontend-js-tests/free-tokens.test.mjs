import assert from "node:assert/strict";
import test from "node:test";

import {
  actionLabel,
  availableEstimate,
  dealMeta,
  filterDeals,
  findDealProvider,
  formatEndsAt,
  formatYuan,
  heroText,
  kindLabel,
  quotaAction,
  quotaDeadline,
  quotaLink,
  quotaPage,
  summaryText,
  tierLabel,
  validityText,
} from "../frontend/assets/free-tokens.js";
import {
  boardMarkup,
  collectionMarkup,
  formatTokenTotal,
  gymDetail,
  gymPaths,
  gymRulebook,
  leaderboardMarkup,
  tokenHistoryMarkup,
} from "../frontend/assets/free-quota-views.js";

const deals = [
  {
    id: "minimax",
    provider: "MiniMax",
    qka_provider: "MiniMax Code",
    title: "MiniMax 每日领 400",
    tier: "ready",
    tags: ["每日"],
    endsAt: "2026-11-09T16:00:00.000Z",
  },
  {
    id: "qoder",
    provider: "阿里云 Qoder",
    qka_provider: "Qoder",
    title: "Qoder 每日 100",
    tier: "setup",
    tags: [],
    validity: "领取后 7 天",
  },
  {
    id: "amd",
    provider: "AMD Radeon Cloud",
    title: "AMD 体验额度",
    tier: "none",
    tags: ["限时"],
  },
];

test("tier/kind/action 文案", function () {
  assert.equal(tierLabel("ready"), "已配置可用");
  assert.equal(tierLabel("setup"), "有插件待配置");
  assert.equal(tierLabel("none"), "暂无插件");
  assert.equal(tierLabel(""), "");
  assert.equal(kindLabel("daily"), "每日");
  assert.equal(kindLabel("weekly"), "每周");
  assert.equal(kindLabel("monthly"), "每月");
  assert.equal(kindLabel("once"), "一次性");
  assert.equal(kindLabel("weekend"), "weekend");
  assert.equal(actionLabel("checkin"), "去签到");
  assert.equal(actionLabel("login"), "去登录");
  assert.equal(actionLabel("open-apps"), "去应用管理");
  assert.equal(actionLabel(""), "");
});

test("金额：null/0 显示破折号，其余保留一位小数", function () {
  assert.equal(formatYuan(null), "—");
  assert.equal(formatYuan(0), "—");
  assert.equal(formatYuan(201), "¥201");
  assert.equal(formatYuan(6.54), "¥6.5");
  assert.equal(formatYuan("6.55"), "¥6.6");
});

test("endsAt 按 Asia/Shanghai 渲染，无效值回落 validity", function () {
  // 2026-11-09T16:00:00Z = 北京时间 11 月 10 日 00:00
  assert.equal(formatEndsAt("2026-11-09T16:00:00.000Z"), "11/10");
  assert.equal(formatEndsAt(""), "");
  assert.equal(formatEndsAt("not-a-date"), "");
  assert.equal(validityText({ endsAt: "2026-11-09T16:00:00.000Z" }), "截止 11/10");
  assert.equal(validityText({ validity: "领取后 7 天" }), "领取后 7 天");
});

test("dealMeta 合并有效期与标签", function () {
  assert.deepEqual(dealMeta(deals[0]), ["截止 11/10", "每日"]);
  assert.deepEqual(dealMeta(deals[1]), ["领取后 7 天"]);
  assert.deepEqual(dealMeta(null), []);
});

test("filterDeals 按档位与关键词过滤", function () {
  assert.equal(filterDeals(deals, { tier: "ready" }).length, 1);
  assert.equal(filterDeals(deals, { tier: "setup" })[0].id, "qoder");
  assert.equal(filterDeals(deals, {}).length, 3);
  assert.equal(filterDeals(deals, { query: "qoder" }).length, 1);
  assert.equal(filterDeals(deals, { query: "mini" }).length, 1);
  assert.equal(filterDeals(deals, { query: "限时" }).length, 1);
  assert.equal(filterDeals(deals, { query: "不存在" }).length, 0);
  assert.equal(filterDeals(null, {}).length, 0);
});

test("summary/hero 文案", function () {
  const summary = { ready: 2, setup: 3, none: 26, today_yuan: 201 };
  assert.equal(summaryText(summary), "已配置可用 2 · 有插件待配置 3 · 暂无插件 26");
  assert.equal(summaryText(null), "已配置可用 0 · 有插件待配置 0 · 暂无插件 0");
  assert.equal(heroText(summary), "¥201 今日可得 · 已配置可用 2 · 有插件待配置 3 · 暂无插件 26");
});

test("findDealProvider 优先按插件 id、其次按展示名匹配", function () {
  const providers = [
    { id: "zcode", name: "ZCode", enabled: false },
    { id: "trae-cn", name: "Trae", enabled: true },
  ];
  assert.equal(findDealProvider(providers, { qka_provider_id: "zcode" }).id, "zcode");
  assert.equal(findDealProvider(providers, { qka_provider_id: "ZCODE" }).id, "zcode");
  assert.equal(findDealProvider(providers, { qka_provider: "zcode" }).id, "zcode");
  assert.equal(findDealProvider(providers, { qka_provider: "Trae" }).id, "trae-cn");
  // id 不匹配时按展示名兜底；都找不到返回 null，调用方再回落搜索过滤。
  assert.equal(findDealProvider(providers, { qka_provider_id: "missing", qka_provider: "ZCode" }).id, "zcode");
  assert.equal(findDealProvider(providers, { qka_provider_id: "missing" }), null);
  assert.equal(findDealProvider(null, { qka_provider_id: "zcode" }), null);
});

test("额度中心按插件状态分组，金额排序将未知值及结束活动后置", function () {
  const now = Date.parse("2026-12-03T00:00:00Z");
  const base = { tier: "ready", provider: "QKA", counted: true };
  const items = [
    { ...base, id: "unknown", yuan: null },
    { ...base, id: "closed", yuan: 200, endsAt: "2026-12-03T00:00:00Z" },
    { ...base, id: "setup", tier: "setup", yuan: 100 },
    { ...base, id: "active", yuan: 9 },
    { ...base, id: "claimed", yuan: 12, endsAt: "2026-12-07T00:00:00Z" },
  ];
  const badges = new Map([["claimed", { claimed_cycle: true }]]);
  const result = quotaPage(items, badges, { tier: "all", sort: "value", page: 1, now });
  assert.deepEqual(result.rows.map((deal) => deal.id), ["claimed", "active", "unknown", "closed", "setup"]);
  assert.deepEqual(availableEstimate(items, badges, now), { count: 2, total: 109 });
  assert.equal(quotaDeadline(items[1], now), "已结束");
  assert.equal(quotaDeadline(items[4], now), "即将截止");
});

test("260 条活动按 30 项分页，刷新减少记录时收回末页", function () {
  const items = Array.from({ length: 260 }, (_, i) => ({
    id: String(i), provider: "QKA", title: "第 " + i + " 项", tier: "ready",
  }));
  const options = { tier: "all", query: "", sort: "name", page: 9, now: 0 };
  const last = quotaPage(items, new Map(), options);
  assert.equal(last.total, 260);
  assert.equal(last.pages, 9);
  assert.equal(last.rows.length, 20);
  const reduced = quotaPage(items.slice(0, 26), new Map(), options);
  assert.equal(reduced.current, 1);
  assert.equal(reduced.rows.length, 26);
});

test("领取外链只接受不带登录信息的 HTTP(S) 地址", function () {
  assert.equal(quotaLink("https://example.test/reward"), "https://example.test/reward");
  assert.equal(quotaLink("https://example.test"), "https://example.test/");
  assert.equal(quotaLink("https://example@example.test"), "");
  assert.equal(quotaLink("javascript:alert(1)"), "");
  assert.equal(quotaLink("file:///tmp/reward"), "");
  assert.equal(quotaLink("/reward"), "");
});

test("道馆把未知口径与真实进度分开，Token 看板仍显示真实本地数据", function () {
  const stats = {
    tokens_all: 50000, tokens_day: 50000, speed_best: null, speed_day: null,
    speed_samples: 2, speed_output: 700, claim_day_cents: null, claim_day_unpriced: 1,
  };
  const collection = { day: "2026-12-03", distinct_claims: 1, stats };
  assert.deepEqual(gymPaths({ claims: 5, tokens: 100000, speed: 10 }, collection)
    .map((path) => path.progress), [20, 50, null]);
  const dashboard = boardMarkup(collection, "day", "heatmap");
  assert.match(dashboard, /Token 用量看板/);
  assert.match(dashboard, /平均输出速度/);
  assert.match(dashboard, /0 个有效样本/);
});

test("V3.2 道馆总览只放三个计数，各馆独立进度，当前伙伴有高亮", function () {
  const pets = ["bulbasaur", "charmander", "squirtle", "pikachu", "gengar", "eevee", "snorlax", "dragonite"];
  const gyms = pets.map((id, i) => ({
    id: "gym-" + i, name: "馆 " + i, pets: [id], claims: 2, tokens: 1000, speed: 5,
  }));
  gyms.push(
    { id: "rocket", pets: ["jessie", "james"], earned_at: "2026-12-01T00:00:00Z" },
    { id: "cat", pets: ["meowth"], earned_at: "2026-12-01T00:00:00Z" },
  );
  const deck = collectionMarkup({
    gyms, regular_earned: 0, distinct_claims: 1, badges: [], stats: { tokens_all: null, speed_best: null },
  }, "pikachu");
  assert.equal((deck.overview.match(/<dt>/g) || []).length, 3);
  assert.doesNotMatch(deck.overview, /quota-badges/);
  assert.equal((deck.gyms.match(/<progress /g) || []).length, 8);
  assert.equal((deck.pets.match(/data-ft-pet=/g) || []).length, 11);
  assert.match(deck.pets, /class="ft-pet-card is-selected"[^>]+data-ft-pet="pikachu"/);
  assert.match(deck.pets, /当前伙伴/);
  assert.match(deck.pets, /assets\/pokemon\/gengar\.png/);
  assert.match(deck.pets, /assets\/pokemon\/jessie\.svg/);
  assert.match(deck.pets, /assets\/pokemon\/james\.svg/);
  assert.match(deck.pets, /assets\/pokemon\/meowth\.png/);
  assert.doesNotMatch(deck.pets, /立绘未载入/);
  assert.match(deck.pets, /data-ft-rocket/);
  for (const sprite of ["bulbasaur", "charmander", "squirtle", "pikachu"]) {
    assert.match(deck.gyms, new RegExp(`class="ft-pet-sprite is-locked" src="\\.\\/assets\\/pokemon\\/${sprite}\\.png"`));
  }
  const lockedDetail = gymDetail(gyms[0], { distinct_claims: 1, stats: {} });
  assert.match(lockedDetail, /已拥有伙伴，馆徽待解锁/);
  assert.match(lockedDetail, /class="ft-pet-sprite is-locked"/);
  assert.match(deck.gyms, /伙伴 妙蛙种子/);
  assert.match(deck.gyms, /≥ 2\s+项/);
  assert.match(deck.gyms, /≥ 1,000\s+Token/);
  assert.match(deck.gyms, /≥ 5\s+tok\/s/);
  assert.equal((deck.gyms.match(/class="ft-medal-item"/g) || []).length, 10);
  assert.equal((deck.gyms.match(/class="ft-tier-item"/g) || []).length, 5);
  assert.match(deck.gyms, /道馆徽章 · 10 枚/);
  assert.match(deck.gyms, /领取徽章 · 5 档/);
});

test("V3.2 规则弹层列出全部道馆的实际伙伴和三条门槛", function () {
  const pets = ["bulbasaur", "charmander", "squirtle", "pikachu", "gengar", "eevee", "snorlax", "dragonite"];
  const claims = [1, 3, 5, 8, 12, 16, 20, 24];
  const tokens = [100000, 300000, 1000000, 3000000, 5000000, 10000000, 20000000, 50000000];
  const speeds = [5, 10, 15, 20, 25, 35, 45, 60];
  const gyms = pets
    .map((pet, index) => ({
      id: "gym-" + index, name: "馆 " + index, description: "章节 " + index, pets: [pet],
      claims: claims[index], tokens: tokens[index], speed: speeds[index],
    }));
  gyms.push(
    { id: "rocket", name: "火箭队秘馆", description: "集结之章", pets: ["jessie", "james"] },
    { id: "cat", name: "喵喵秘馆", description: "意外之章", pets: ["meowth"] },
  );
  const rules = gymRulebook({ gyms });
  assert.equal((rules.match(/class="ft-rule-row"/g) || []).length, 8);
  assert.match(rules, /馆 4/);
  assert.match(rules, /耿鬼/);
  assert.match(rules, /≥ 24 项/);
  assert.match(rules, /≥ 50,000,000 Token/);
  assert.match(rules, /≥ 60 tok\/s/);
  assert.match(rules, /武藏、小次郎/);
  assert.match(rules, /八座常规道馆全部解锁后自动开启/);
});

test("Token 用量看板使用与参考一致的四项核心指标", function () {
  const result = boardMarkup({
    day: "2026-12-03",
    history: [],
    claim_history: [],
    stats: {
      tokens_day: 123, tokens_all: 456, claim_day_cents: 120, claim_all_cents: 456,
      claim_day_unpriced: 0, claim_all_unpriced: 0, coverage_start: "2026-12-01", coverage_end: "2026-12-03",
    },
  }, "all", "heatmap");
  assert.equal((result.match(/class="ft-kpi(?: |")/g) || []).length, 4);
  assert.match(result, /总消耗 Tokens/);
  assert.match(result, /免费额度抵扣/);
  assert.match(result, /连续使用 Streak/);
  assert.match(result, /平均输出速度/);
  assert.doesNotMatch(result, /我的位次|当前榜首/);
});

test("Token 总量使用万和亿换算，并保留完整数值提示", function () {
  assert.equal(formatTokenTotal(9999), "9,999 Token");
  assert.equal(formatTokenTotal(10000), "1 万 Token");
  assert.equal(formatTokenTotal(733105489), "7.33 亿 Token");
  const result = boardMarkup({
    day: "2026-12-03",
    history: [],
    stats: {
      tokens_day: 733105489, tokens_all: 733105489, speed_peak_day: 150.34,
      speed_samples: 1991, speed_output: 1648072,
    },
  }, "day", "heatmap");
  assert.match(result, /7\.33 亿 Token/);
});

test("Token 峰值速度与消耗统计合并在同一页，但使用独立速率面板", function () {
  const result = boardMarkup({
    day: "2026-12-03",
    history: [
      { day: "2026-12-03", tokens: 1000, output_tokens: 600, generation_ms: 5000, speed_samples: 3, peak_speed: 150.34 },
    ],
    claim_history: [],
    stats: {
      speed_day: 42, speed_peak_day: 150.34, speed_samples: 1991, speed_output: 1648072,
    },
  }, "day", "heatmap");
  assert.match(result, /Token 速率统计与峰值趋势/);
  assert.match(result, /活跃热力图与每日趋势/);
  assert.match(result, /150 tok\/s/);
  assert.doesNotMatch(result, />42 tok\/s</);
});

test("Token 消耗使用柱状趋势和 26 周热力图，缺少日期保持空档", function () {
  const history = [
    { day: "2026-11-30", tokens: 1000000, peak_speed: 20 },
    { day: "2026-12-02", tokens: 7000000, peak_speed: 80 },
    { day: "2026-12-03", tokens: 733105489, peak_speed: 150.34 },
  ];
  const result = tokenHistoryMarkup(history, "2026-12-03", "tokens", "heatmap");
  assert.match(result, /活跃热力图与每日趋势/);
  assert.match(result, /26 周热力图/);
  assert.match(result, /2026-12-03 · 7\.33 亿 Token/);
  assert.match(result, /3 天有记录/);
  assert.equal((result.match(/class="ft-heat-cell/g) || []).length, 26 * 7);
  assert.match(result, /class="ft-heat-grid ft-heat-grid-fill"/);
  assert.match(result, /26 周前/);
  assert.match(result, />今日</);
  assert.match(result, /data-level="4"[^>]+title="2026-12-03/);
  const bars = tokenHistoryMarkup(history, "2026-12-03", "tokens", "bars");
  assert.match(bars, /近 14 日柱状图/);
  assert.match(bars, /class="ft-consumption-bars"/);
});

test("Token 峰值速度使用独立峰值统计和折线面板", function () {
  const result = tokenHistoryMarkup([
    { day: "2026-11-30", tokens: 1000000, output_tokens: 200000, generation_ms: 4000000, speed_samples: 40, peak_speed: 20 },
    { day: "2026-12-02", tokens: 7000000, output_tokens: 300000, generation_ms: 4000000, speed_samples: 50, peak_speed: 80 },
    { day: "2026-12-03", tokens: 733105489, output_tokens: 600000, generation_ms: 5000000, speed_samples: 60, peak_speed: 150.34 },
  ], "2026-12-03", "speed");
  assert.match(result, /Token 速率统计与峰值趋势/);
  assert.match(result, /峰值速率/);
  assert.match(result, /周期均值/);
  assert.match(result, /150 tok\/s/);
  assert.match(result, /85 tok\/s/);
  assert.doesNotMatch(result, /Token 热力图/);
});

test("Token 速率图按近 30 天每 2 天聚合，并同时绘制峰值与加权均值", function () {
  const history = Array.from({ length: 30 }, (_, index) => {
    const date = new Date(Date.UTC(2026, 10, 4 + index));
    return {
      day: date.toISOString().slice(0, 10),
      tokens: 1000 + index,
      output_tokens: 600 + index * 10,
      generation_ms: 5000 + index * 20,
      speed_samples: 3,
      peak_speed: 110 + index * 8,
    };
  });
  const result = tokenHistoryMarkup(history, "2026-12-03", "speed");
  assert.equal((result.match(/class="ft-chart-point"/g) || []).length, 15);
  assert.match(result, /class="ft-chart-line"/);
  assert.match(result, /class="ft-chart-average-line"/);
  assert.match(result, /class="ft-chart-mean-line"/);
  assert.match(result, /class="ft-chart-peak-label"/);
  assert.match(result, /分桶峰值/);
  assert.match(result, /加权均值/);
  assert.match(result, /30 天 · 每 2 天聚合/);
});

test("排行榜只展示真实本机成绩，不生成模拟参与者", function () {
  const result = leaderboardMarkup({
    day: "2026-12-03",
    stats: { tokens_day: 733105489 },
  }, "tokens", "day");
  assert.match(result, /本机统计/);
  assert.match(result, /本机成绩/);
  assert.match(result, /<span class="ft-rank-number" role="cell" data-rank="1">1<\/span>/);
  assert.match(result, /class="ft-rank-row is-me"/);
  assert.match(result, />本机</);
  assert.match(result, /7\.33 亿 Token/);
  assert.doesNotMatch(result, /固定模拟数据|模拟排行榜|>模拟</);
  assert.equal((result.match(/class="ft-rank-row/g) || []).length, 2);
});

test("新手赠送、月度额度与限时免费使用活动链接，不借用供应商的每日签到", function () {
  const configured = {
    tier: "ready", action: "checkin", qka_provider_id: "qoder-cn", enabled: true,
    url: "https://example.test/event",
  };
  assert.deepEqual(quotaAction({ ...configured, kind: "daily" }), { label: "去签到", primary: true });
  for (const kind of ["weekly", "monthly", "once", "limited", "free"]) {
    assert.deepEqual(quotaAction({ ...configured, kind }), {
      label: "领取说明", url: "https://example.test/event",
    });
  }
  assert.deepEqual(quotaAction({ ...configured, kind: "daily", tier: "setup", action: "login" }), {
    label: "去登录", primary: false,
  });
  assert.deepEqual(quotaAction({ ...configured, kind: "daily", tier: "none", url: "javascript:alert(1)" }), {
    label: "领取说明", url: "https://aihot.news/free-tokens",
  });
});
