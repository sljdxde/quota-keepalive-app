// AIHOT 免费额度（Token 羊毛）页的纯展示逻辑：分档、kind、金额、时间与
// 筛选。只在 node 单测里覆盖，页面（main.html）只负责 DOM。

export const TIERS = [
  // 口径与「应用管理」一致：启用 + 已登录才叫已配置可用；只装了插件但没启用
  // 的账号归到待配置，否则页面会把一堆没启用的供应商误报成可用。
  { id: "ready", label: "已配置可用", hint: "应用管理里已启用，且已登录账号" },
  { id: "setup", label: "有插件待配置", hint: "插件已内置，去应用管理启用/登录后即可用" },
  { id: "none", label: "暂无插件", hint: "QKA 还没有对应插件，可去 AIHOT 看原文" },
];

export const DEALS_PER_PAGE = 30;
export const QUOTA_SOURCE = "https://aihot.news/free-tokens";

const TIER_LABELS = Object.fromEntries(TIERS.map((tier) => [tier.id, tier.label]));

const KIND_LABELS = {
  daily: "每日",
  weekly: "每周",
  monthly: "每月",
  once: "一次性",
  limited: "限时",
  free: "长期免费",
};

const ACTION_LABELS = {
  checkin: "去签到",
  login: "去登录",
  "open-apps": "去应用管理",
};

export function tierLabel(tier) {
  return TIER_LABELS[tier] || "";
}

export function kindLabel(kind) {
  return KIND_LABELS[String(kind || "").toLowerCase()] || String(kind || "");
}

export function actionLabel(action) {
  return ACTION_LABELS[action] || "";
}

// 折算金额：AIHOT 的 yuan 为 null/0 时不给数字（避免把"不折钱"写成 0 元）。
export function formatYuan(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "—";
  const rounded = Math.round(n * 10) / 10;
  return "¥" + (Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1));
}

export function summaryText(summary) {
  const source = summary || {};
  const ready = Number(source.ready) || 0;
  const setup = Number(source.setup) || 0;
  const none = Number(source.none) || 0;
  return "已配置可用 " + ready + " · 有插件待配置 " + setup + " · 暂无插件 " + none;
}

// endsAt 是 UTC（T16:00:00Z = 北京时间次日 00:00），统一按 Asia/Shanghai 渲染。
export function formatEndsAt(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      month: "numeric",
      day: "numeric",
    }).format(date);
  } catch (_) {
    return "";
  }
}

// 有效口径：有截止时间说"截止 M/D"，否则回落到 validity 原文。
export function validityText(deal) {
  const source = deal || {};
  const ends = formatEndsAt(source.endsAt);
  if (ends) return "截止 " + ends;
  return source.validity || "";
}

export function dealMeta(deal) {
  const parts = [];
  const validity = validityText(deal);
  if (validity) parts.push(validity);
  if (deal && Array.isArray(deal.tags)) {
    for (const tag of deal.tags) {
      if (tag) parts.push(tag);
    }
  }
  return parts;
}

// 按档位与关键词筛选；query 匹配厂商/标题/标签。
export function filterDeals(deals, options) {
  const source = Array.isArray(deals) ? deals : [];
  const opts = options || {};
  const tier = opts.tier || "";
  const query = String(opts.query || "").trim().toLowerCase();
  return source.filter(function (deal) {
    if (tier && tier !== "all" && deal.tier !== tier) return false;
    if (!query) return true;
    const haystack = [
      deal.provider,
      deal.title,
      deal.qka_provider,
      ...(Array.isArray(deal.tags) ? deal.tags : []),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(query);
  });
}

export function quotaAction(deal) {
  if (deal.tier === "none" || deal.kind !== "daily") {
    const url = quotaLink(deal.url) || QUOTA_SOURCE;
    return { label: "领取说明", url };
  }
  const label = deal.action === "open-apps" && deal.qka_provider_id && !deal.enabled
    ? "去启用"
    : actionLabel(deal.action);
  return label ? { label, primary: deal.action === "checkin" } : null;
}

export function quotaDeadline(deal, now) {
  const end = Date.parse(deal.endsAt);
  if (!Number.isFinite(end)) return "";
  if (end <= now) return "已结束";
  if (end - now <= 7 * 86400000) return "即将截止";
  return "";
}

function estimateValue(deal) {
  return deal.counted && Number.isFinite(deal.yuan) && deal.yuan > 0 ? deal.yuan : null;
}

export function availableEstimate(deals, badges, now) {
  let count = 0;
  let total = 0;
  for (const deal of deals) {
    const value = estimateValue(deal);
    if (value == null || quotaDeadline(deal, now) === "已结束" || badges.get(deal.id)?.claimed_cycle) continue;
    count++;
    total += value;
  }
  return { count, total };
}

export function quotaPage(deals, badges, { tier, query, sort, page, now }) {
  const tierOrder = new Map(TIERS.map((item, index) => [item.id, index]));
  const collator = new Intl.Collator("zh-CN", { numeric: true });
  const visible = filterDeals(deals, { tier, query });
  visible.sort(function (left, right) {
    const group = tierOrder.get(left.tier) - tierOrder.get(right.tier);
    if (group) return group;
    const ended = Number(quotaDeadline(left, now) === "已结束") - Number(quotaDeadline(right, now) === "已结束");
    if (ended) return ended;
    if (sort === "value") {
      const valueOrder = (estimateValue(right) ?? -Infinity) - (estimateValue(left) ?? -Infinity);
      if (valueOrder) return valueOrder;
    } else if (sort === "end") {
      const deadlineOrder = (Date.parse(left.endsAt) || Infinity) - (Date.parse(right.endsAt) || Infinity);
      if (deadlineOrder) return deadlineOrder;
    } else if (sort !== "name") {
      const claimed = Number(!!badges.get(left.id)?.claimed_cycle) - Number(!!badges.get(right.id)?.claimed_cycle);
      if (claimed) return claimed;
    }
    return collator.compare(left.provider, right.provider) || collator.compare(left.title, right.title);
  });
  const counts = {};
  for (const deal of visible) counts[deal.tier] = (counts[deal.tier] || 0) + 1;
  const total = visible.length;
  const pages = Math.max(1, Math.ceil(total / DEALS_PER_PAGE));
  const current = Math.max(1, Math.min(page, pages));
  const start = (current - 1) * DEALS_PER_PAGE;
  return { rows: visible.slice(start, start + DEALS_PER_PAGE), total, counts, pages, current };
}

export function quotaLink(value) {
  if (!value) return "";
  try {
    const url = new URL(value);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) {
      return url.href;
    }
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
  }
  return "";
}

// 页面顶部摘要数字：今日折算 + 计数。
export function heroText(summary) {
  const source = summary || {};
  return formatYuan(source.today_yuan) + " 今日可得 · " + summaryText(source);
}

// findDealProvider 在应用管理的供应商列表里找出免费额度条目对应的那条。
// 优先按 provider id（插件 target），其次按 QKA 展示名；找不到返回 null，
// 调用方再回落到搜索过滤。大小写/空值都做归一，避免插件改名后点「去配置」
// 跳过去只看到「没有匹配的应用」。
export function findDealProvider(providers, deal) {
  const list = Array.isArray(providers) ? providers : [];
  const providerId = String((deal && deal.qka_provider_id) || "").trim().toLowerCase();
  const providerName = String((deal && deal.qka_provider) || "").trim().toLowerCase();
  if (providerId) {
    const byId = list.find(function (item) {
      return String((item && item.id) || "").trim().toLowerCase() === providerId;
    });
    if (byId) return byId;
  }
  if (providerName) {
    return list.find(function (item) {
      return String((item && item.name) || "").trim().toLowerCase() === providerName;
    }) || null;
  }
  return null;
}
