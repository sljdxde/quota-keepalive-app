import { setRoll } from "./odometer.js";
import {
  normalizeTitleTheme,
  setTitleRedline,
  titleLevelForSpeed,
  titleLevelSigilMarkup,
} from "./title-system.js";
import {
  heatmapCalendar,
  tokenHeatLevel,
  tokenHeatThresholds,
} from "./usage-heatmap.js";

const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const rateNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 });
const MAX_PLAUSIBLE_RATE = 1000;
const LIVE_REFRESH_MS = 1600;

const PERIOD_LABELS = { day: "今日", "7d": "近 7 天", "30d": "近 30 天", all: "全部历史" };
const MODEL_COLORS = [
  "var(--su-star-1)", "var(--su-star-2)", "var(--su-star-3)", "var(--su-star-4)",
  "var(--su-star-5)", "var(--su-star-6)", "var(--su-star-7)", "var(--su-star-8)",
];
const POP_AVATAR_PALETTES = [
  { bg: "#f2c94c", light: "#fff1a8", accent: "#e6533d", skin: "#efb28c", hair: "#1d2731", shirt: "#16756d", ink: "#172128" },
  { bg: "#63c7b1", light: "#dcfff7", accent: "#f26f57", skin: "#d89470", hair: "#33243d", shirt: "#204f76", ink: "#152126" },
  { bg: "#f18f79", light: "#ffe8d6", accent: "#ffd166", skin: "#f4c4a4", hair: "#2a2030", shirt: "#0f706a", ink: "#202029" },
  { bg: "#79b9ea", light: "#dff3ff", accent: "#eb5b52", skin: "#9e684e", hair: "#101b2a", shirt: "#2a705d", ink: "#142127" },
  { bg: "#c4a3ed", light: "#f6ebff", accent: "#ffcc57", skin: "#e5a477", hair: "#2b2024", shirt: "#176b67", ink: "#1d2028" },
  { bg: "#f5d56a", light: "#fff8ca", accent: "#e95477", skin: "#8b573d", hair: "#25303a", shirt: "#0b6d73", ink: "#152127" },
];
const MOCK_RANK_PEOPLE = [
  ["Kestrel", "高速达人", "全平台聚合"],
  ["林深", "满额先锋", "额度覆盖广"],
  ["Echo_Dev", "缓存大师", "低延迟响应"],
  ["DeepDive", "稳定输出", "连续活跃"],
  ["NorthWind", "持续领跑", "多端同步"],
  ["CloudPulse", "效率先锋", "低抖动"],
  ["Momo_AI", "高速达人", "稳定流式"],
  ["NekoOps", "全勤记录", "全平台聚合"],
  ["Zed_Runner", "额度专家", "连续活跃"],
  ["PixelFox", "荣耀前十", "多端同步"],
  ["Aster", "夜航选手", "长会话"],
  ["ByteCraft", "代码工匠", "本地开发"],
  ["SoraLab", "实验先锋", "模型测试"],
  ["Vortex", "吞吐挑战者", "高并发"],
  ["TurboCat", "节奏大师", "稳定输出"],
  ["Plume", "轻量玩家", "移动端"],
  ["Nova", "星轨记录者", "多模型"],
  ["Rin", "全栈冲刺", "长时段"],
  ["Orbit", "回合冠军", "多会话"],
  ["Mosaic", "数据观察员", "缓存优化"],
  ["凌川", "稳定输出", "桌面端"],
  ["夏鸣", "效率先锋", "长会话"],
  ["许舟", "代码工匠", "本地开发"],
  ["周野", "高速达人", "多模型"],
  ["南星", "持续领跑", "连续活跃"],
  ["沈砚", "额度专家", "全平台聚合"],
  ["顾白", "低延迟选手", "响应稳定"],
  ["江朗", "缓存优化", "多端同步"],
  ["宋栖", "节奏稳定", "长时段"],
  ["陈默", "章法清晰", "本地开发"],
  ["苏禾", "轻量玩家", "移动端"],
  ["韩舟", "全天在线", "连续活跃"],
  ["林一", "稳定输出", "多会话"],
  ["叶岚", "模型探索者", "多模型"],
  ["乔远", "效率先锋", "桌面端"],
  ["方糖", "周度常客", "稳定流式"],
  ["小满", "夜航选手", "长会话"],
  ["墨青", "结构派", "本地开发"],
  ["晴川", "低抖动", "多端同步"],
  ["远山", "持续投入", "全平台聚合"],
  ["阿澈", "高速常客", "高峰表现"],
  ["北屿", "缓存达人", "缓存优化"],
  ["洛尘", "稳定节奏", "连续活跃"],
  ["岑溪", "轻量选手", "移动端"],
  ["温言", "长时专注", "长时段"],
  ["于一", "代码工匠", "本地开发"],
  ["观澜", "模型探索者", "多模型"],
  ["若木", "持续输出", "多会话"],
  ["未央", "夜间活跃", "高峰表现"],
  ["听潮", "稳健派", "响应稳定"],
];
const MOCK_RANK_TAGS = ["高速达人", "稳定输出", "缓存大师", "效率先锋", "持续领跑", "全勤记录", "低延迟选手"];
const MOCK_RANK_NOTES = ["全平台聚合", "多端同步", "本地开发", "长会话", "多模型", "高峰表现", "连续活跃", "响应稳定"];
const MOCK_RANK_SURNAMES = "赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜".split("");
const MOCK_RANK_GIVEN = [
  "子涵", "雨辰", "思远", "嘉宁", "景行", "清和", "云舟", "星河",
  "若川", "明轩", "逸晨", "一诺", "安澜", "文博", "知远", "望舒",
  "南乔", "诗雨", "修远", "予安", "书言", "沐阳", "屿川", "亦辰",
  "锦程", "青禾", "闻溪", "承宇", "砚秋", "星野", "庭远", "微澜",
];
const MOCK_RANK_HANDLES = [
  "Kestrel", "Echo", "Deep", "North", "Cloud", "Nova", "Pixel", "Byte",
  "Mosaic", "Orbit", "Astral", "Vector", "Kernel", "Matrix", "Lunar", "Quasar",
];
const MOCK_RANK_HANDLE_SUFFIXES = [
  "Dev", "Ops", "Lab", "Runner", "Pilot", "Node", "Works", "Stack",
  "Code", "Wave", "Field", "Flux", "Prime", "Core", "Zero", "Gate",
];
const BOARD_RANK_TITLES = {
  "q-daily": {
    top: [
      "日榜冠军", "吞吐巨擘", "暴走核心", "满载引擎", "高能先锋",
      "燃效主力", "高频输出", "日均标杆", "稳态主力", "日榜十强",
    ],
    tiers: [
      [50, "高产达人"],
      [100, "活跃输出"],
      [300, "稳健玩家"],
    ],
    fallback: "蓄力选手",
  },
  "q-total": {
    top: [
      "总榜至尊", "算力领主", "Token 宗师", "长跑巨擘", "基石架构",
      "海量先驱", "持久传奇", "全栈常青", "稳健老兵", "总榜十强",
    ],
    tiers: [
      [50, "资深领跑"],
      [100, "长期主义"],
      [300, "蓄势前行"],
    ],
    fallback: "成长积淀",
  },
  "s-daily": {
    top: [
      "极速冠军", "光速引擎", "超频猎手", "破风先锋", "低延迟大师",
      "瞬时爆发", "流式飞将", "疾速核心", "帧率标杆", "极速十强",
    ],
    tiers: [
      [50, "高速达人"],
      [100, "流畅玩家"],
      [300, "稳速同行"],
    ],
    fallback: "起步加速",
  },
};

export function rankTitleFor(rank, boardName = "s-daily") {
  const position = Math.max(1, Number(rank) || 0);
  const config = BOARD_RANK_TITLES[boardName] || BOARD_RANK_TITLES["q-daily"];
  if (position <= config.top.length) return config.top[position - 1];
  for (const [limit, title] of config.tiers) {
    if (position <= limit) return title;
  }
  return config.fallback;
}

function rankBadgeTierClass(rank, isMe) {
  if (rank === 1) return "is-first";
  if (rank === 2) return "is-second";
  if (rank === 3) return "is-third";
  if (rank <= 10) return "is-ten";
  if (isMe) return "is-me";
  if (rank <= 100) return "is-mid";
  return "is-neutral";
}

function buildMockRankPool(size) {
  const pool = MOCK_RANK_PEOPLE.map(([name, tag, note]) => ({ name, tag, note }));
  const seen = new Set(pool.map((person) => person.name));
  for (let index = 0; pool.length < size; index += 1) {
    const name = index % 3 === 0
      ? MOCK_RANK_HANDLES[index % MOCK_RANK_HANDLES.length] + "_" +
        MOCK_RANK_HANDLE_SUFFIXES[Math.floor(index / MOCK_RANK_HANDLES.length) % MOCK_RANK_HANDLE_SUFFIXES.length]
      : MOCK_RANK_SURNAMES[Math.floor(index / MOCK_RANK_GIVEN.length) % MOCK_RANK_SURNAMES.length] +
        MOCK_RANK_GIVEN[index % MOCK_RANK_GIVEN.length];
    if (seen.has(name)) continue;
    seen.add(name);
    pool.push({
      name,
      tag: MOCK_RANK_TAGS[index % MOCK_RANK_TAGS.length],
      note: MOCK_RANK_NOTES[(index * 3 + 1) % MOCK_RANK_NOTES.length],
    });
  }
  return pool;
}

export const MOCK_RANK_POOL_SIZE = 500;
function text(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

export function formatRate(value) {
  return rateNumber.format(Math.max(0, Number(value) || 0));
}

function validMeasuredRate(value) {
  const rate = Number(value) || 0;
  return rate > 0 && rate <= MAX_PLAUSIBLE_RATE ? rate : 0;
}

export function formatTokensBySystem(value, unitSystem = "metric") {
  const amount = Math.max(0, Number(value) || 0);
  if (unitSystem === "chinese") {
    if (amount >= 100000000) return number.format(amount / 100000000) + "亿";
    if (amount >= 10000) return number.format(amount / 10000) + "万";
    if (amount >= 1000) return number.format(amount / 1000) + "千";
    return number.format(amount);
  }
  if (amount >= 1000000000) return number.format(amount / 1000000000) + "B";
  if (amount >= 1000000) return number.format(amount / 1000000) + "M";
  if (amount >= 1000) return number.format(amount / 1000) + "K";
  return number.format(amount);
}

function formatTokens(value) {
  return formatTokensBySystem(value, "metric");
}

function beijingToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

function addDays(day, amount) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

function shortDate(day) {
  const parts = String(day || "").split("-");
  return parts.length === 3 ? parts[1] + "/" + parts[2] : String(day || "");
}

function percentage(values, ratio) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1)];
}

function randomFor(seed) {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
}

function popAvatarHash(value) {
  let hash = 2166136261;
  for (const character of String(value)) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function popAvatarChoice(seed, salt, values) {
  return values[popAvatarHash(seed + ":" + salt) % values.length];
}

export function popAvatarMarkup(displayName, rank) {
  const seed = String(displayName);
  const palette = popAvatarChoice(seed, "palette", POP_AVATAR_PALETTES);
  const backdrop = popAvatarChoice(seed, "backdrop", [0, 1, 2]);
  const face = popAvatarChoice(seed, "face", [0, 1, 2]);
  const hair = popAvatarChoice(seed, "hair", [0, 1, 2, 3]);
  const expression = popAvatarChoice(seed, "expression", [0, 1, 2, 3]);
  const mouth = popAvatarChoice(seed, "mouth", [0, 1, 2]);
  const accessory = popAvatarChoice(seed, "accessory", [0, 1, 2]);
  const style = "--pop-bg:" + palette.bg + ";--pop-light:" + palette.light + ";--pop-accent:" + palette.accent +
    ";--pop-skin:" + palette.skin + ";--pop-hair:" + palette.hair +
    ";--pop-shirt:" + palette.shirt + ";--pop-ink:" + palette.ink;
  const backdropMarkup = [
    '<path d="M-3 39 27-5M7 49 43 2M-4 21 20-3" stroke="var(--pop-light)" stroke-width="5" opacity=".48"/>' +
      '<circle cx="39" cy="8" r="9" fill="var(--pop-light)" opacity=".42"/>',
    '<circle cx="8" cy="8" r="1.7" fill="var(--pop-ink)" opacity=".34"/>' +
      '<circle cx="17" cy="6" r="1.2" fill="var(--pop-ink)" opacity=".25"/>' +
      '<circle cx="39" cy="13" r="1.7" fill="var(--pop-ink)" opacity=".34"/>' +
      '<circle cx="44" cy="22" r="1.2" fill="var(--pop-ink)" opacity=".25"/>',
    '<path d="M39 0 32 17l8-5 3 13 4-17 4 5Z" fill="var(--pop-light)" opacity=".58"/>' +
      '<path d="M5 45c5-9 11-13 19-13s14 4 19 13" fill="none" stroke="var(--pop-light)" stroke-width="5" opacity=".2"/>',
  ][backdrop];
  const faceMarkup = [
    '<ellipse cx="24" cy="24" rx="10.6" ry="12.2" fill="var(--pop-skin)" stroke="var(--pop-ink)" stroke-width="1.8"/>',
    '<path d="M13.3 22c0-7.4 4.7-12.2 10.7-12.2S34.7 14.6 34.7 22v5.2c0 7.1-4.8 11.5-10.7 11.5S13.3 34.3 13.3 27.2Z" fill="var(--pop-skin)" stroke="var(--pop-ink)" stroke-width="1.8"/>',
    '<path d="M14 21c.5-8 4.7-13 10-13s9.5 5 10 13l-3.2 6.7c-.5 5.8-3.4 9.8-6.8 9.8s-6.3-4-6.8-9.8Z" fill="var(--pop-skin)" stroke="var(--pop-ink)" stroke-width="1.8"/>',
  ][face];
  const hairMarkup = [
    '<path d="M12.4 21.4c0-8.5 4.4-14 11.6-14s11.6 5.5 11.6 14c-2.2-3.8-4.8-5.5-8.5-5.1-2.8.3-4.5 2-7.1 1.7-3-.4-5.2 1-7.6 3.4Z" fill="var(--pop-hair)"/>' +
      '<path d="M14 18.3C17 9 34 8 36 19c-3-1.7-5.2-1.2-7.3.2-3.5 2.2-7.1-1-10.5.8-1.4.7-2.8-.2-4.2-1.7Z" fill="var(--pop-hair)"/>',
    '<path d="M12 20.5 13.5 11l4 1.8L20 6l4 5.4L29 7l1 5 5.4 8.5c-2.8-2.1-4.7-2.9-7.1-2.3-2.9.7-5.3 1.4-8.5.2-2.9-1.1-5.3-1-7.8 2.1Z" fill="var(--pop-hair)"/>',
    '<path d="M11.5 23.5c.8-5.3 3-9.1 12.5-10.6 7.5-1.2 12.2 3.7 12.5 10.4-4.8-3.1-8.8-3.3-12.6-1.7-4.2 1.8-8.1 1.8-12.4 1.9Z" fill="var(--pop-hair)"/>',
    '<circle cx="16" cy="14.5" r="4.1" fill="var(--pop-hair)"/><circle cx="21" cy="11.7" r="4.3" fill="var(--pop-hair)"/><circle cx="27" cy="11.2" r="4.1" fill="var(--pop-hair)"/><circle cx="32" cy="14" r="4.1" fill="var(--pop-hair)"/><path d="M13 22c.7-5 4-8.2 11-8.2s10.3 3.2 11 8.2c-7-2.4-15-2.4-22 0Z" fill="var(--pop-hair)"/>',
  ][hair];
  const expressionMarkup = [
    '<circle cx="20" cy="24" r="1.8" fill="var(--pop-ink)"/><circle cx="29" cy="24" r="1.8" fill="var(--pop-ink)"/>' +
      '<path d="M17.3 20.8c1.5-1.1 3.4-1.1 5 0M26 20.8c1.5-1.1 3.4-1.1 5 0" fill="none" stroke="var(--pop-ink)" stroke-width="1.4" stroke-linecap="round"/>',
    '<circle cx="20" cy="24" r="1.8" fill="var(--pop-ink)"/><path d="M26 24.5h5" stroke="var(--pop-ink)" stroke-width="1.7" stroke-linecap="round"/>' +
      '<path d="M17.3 20.5c1.4-1 3-1 4.4 0M26 20.7c1.4-1 3-1 4.4 0" fill="none" stroke="var(--pop-ink)" stroke-width="1.4" stroke-linecap="round"/>',
    '<circle cx="20" cy="24" r="2" fill="var(--pop-ink)"/><circle cx="29" cy="24" r="2" fill="var(--pop-ink)"/>' +
      '<circle cx="20.4" cy="23.4" r=".55" fill="white"/><circle cx="29.4" cy="23.4" r=".55" fill="white"/>' +
      '<rect x="16.3" y="20.5" width="7" height="7" rx="2.4" fill="none" stroke="var(--pop-accent)" stroke-width="1.5"/>' +
      '<rect x="25.6" y="20.5" width="7" height="7" rx="2.4" fill="none" stroke="var(--pop-accent)" stroke-width="1.5"/>' +
      '<path d="M23.3 23.6h2.3" stroke="var(--pop-accent)" stroke-width="1.5"/>',
    '<path d="m20 21.8 2.9 1.8-2.9 1.8-2.9-1.8Z" fill="var(--pop-accent)" stroke="var(--pop-ink)" stroke-width="1"/>' +
      '<path d="m29 21.8 2.9 1.8-2.9 1.8-2.9-1.8Z" fill="var(--pop-accent)" stroke="var(--pop-ink)" stroke-width="1"/>',
  ][expression];
  const mouthMarkup = [
    '<path d="M19 31c3.1 3.1 7 3.1 10 0" fill="none" stroke="var(--pop-ink)" stroke-width="1.8" stroke-linecap="round"/>',
    '<path d="M18.7 30.6c3.3-1.2 7.3-1.2 10.6 0-1.3 4.4-3.1 5.8-5.3 5.8s-4-1.4-5.3-5.8Z" fill="var(--pop-accent)" stroke="var(--pop-ink)" stroke-width="1.4"/>',
    '<path d="M19 31.2c3.2 1.2 6.8 1.2 10 0" fill="none" stroke="var(--pop-ink)" stroke-width="1.7" stroke-linecap="round"/><circle cx="24" cy="31" r="1.2" fill="var(--pop-accent)"/>',
  ][mouth];
  const accessoryMarkup = [
    '<path d="m37 7 1.3 3 3.2.3-2.5 1.9.8 3.1-2.8-1.7-2.9 1.7.9-3.1-2.5-1.9 3.2-.3Z" fill="var(--pop-accent)" stroke="var(--pop-ink)" stroke-width=".9"/>',
    '<path d="m7 38 2-5 2 2 5-2-2 5-2-2Z" fill="var(--pop-accent)" stroke="var(--pop-ink)" stroke-width=".9"/>',
    '<circle cx="36.5" cy="30.5" r="2.5" fill="var(--pop-accent)" stroke="var(--pop-ink)" stroke-width="1"/>',
  ][accessory];
  return '<span class="su-rank-avatar su-pop-avatar" aria-hidden="true" style="' + style + '">' +
    '<svg viewBox="0 0 48 48" focusable="false">' +
    '<rect width="48" height="48" fill="var(--pop-bg)"/>' +
    '<circle cx="24" cy="24" r="24" fill="var(--pop-light)" opacity=".24"/>' +
    backdropMarkup +
    '<path d="M5 48c2.4-9.2 9.1-14.1 19-14.1S40.6 38.8 43 48Z" fill="var(--pop-shirt)" stroke="var(--pop-ink)" stroke-width="1.8"/>' +
    '<path d="m17 34 7 5 7-5" fill="none" stroke="var(--pop-ink)" stroke-width="1.3"/>' +
    '<circle cx="13.2" cy="25.3" r="2.7" fill="var(--pop-skin)" stroke="var(--pop-ink)" stroke-width="1.4"/>' +
    '<circle cx="34.8" cy="25.3" r="2.7" fill="var(--pop-skin)" stroke="var(--pop-ink)" stroke-width="1.4"/>' +
    faceMarkup + hairMarkup + expressionMarkup + mouthMarkup + accessoryMarkup +
    '</svg></span>';
}

function emptyBoard(day = beijingToday()) {
  return { day, history: [], claim_history: [], stats: {} };
}

function periodStart(day, period) {
  if (period === "all") return "0000-00-00";
  const days = period === "day" ? 1 : period === "7d" ? 7 : 30;
  return addDays(day, -(days - 1));
}

function periodHistory(board, period) {
  const history = Array.isArray(board?.history) ? board.history : [];
  const start = periodStart(board?.day || beijingToday(), period);
  return history.filter((item) => String(item.day || "") >= start);
}

function periodClaims(board, period) {
  const claims = Array.isArray(board?.claim_history) ? board.claim_history : [];
  const start = periodStart(board?.day || beijingToday(), period);
  return claims.filter((item) => String(item.day || "") >= start);
}

function summarize(board, period) {
  const items = periodHistory(board, period);
  const claims = periodClaims(board, period);
  const tokens = items.reduce((total, item) => total + Number(item.tokens || 0), 0);
  const output = items.reduce((total, item) => total + Number(item.output_tokens || 0), 0);
  const generated = items.reduce((total, item) => total + Number(item.generation_ms || 0), 0);
  const samples = items.reduce((total, item) => total + Number(item.speed_samples || 0), 0);
  const peaks = items.map((item) => validMeasuredRate(item.peak_speed)).filter(Boolean);
  const peak = peaks.length ? Math.max(...peaks) : 0;
  return {
    items, tokens, output, generated, samples, peaks, peak,
    average: generated > 0 ? output * 1000 / generated : 0,
    p95: percentage(peaks, 0.95),
    claims: claims.reduce((total, item) => total + Number(item.cents || 0), 0),
    claimCount: claims.length,
  };
}

export function dailyRatePoints(board, count) {
  const days = Math.max(1, Math.min(30, Math.floor(Number(count) || 0)));
  const endDay = board?.day || beijingToday();
  const byDay = new Map((Array.isArray(board?.history) ? board.history : [])
    .map((item) => [String(item.day || ""), item]));
  return Array.from({ length: days }, (_, index) => {
    const day = addDays(endDay, index - days + 1);
    const item = byDay.get(day) || { day, peak_speed: 0, output_tokens: 0, generation_ms: 0 };
    const generated = Number(item.generation_ms) || 0;
    return {
      label: index === days - 1 ? "今天" : shortDate(day),
      day,
      value: validMeasuredRate(item.peak_speed),
      average: generated > 0 ? Number(item.output_tokens || 0) * 1000 / generated : 0,
      today: index === days - 1,
    };
  });
}

export function dailyTokenPoints(board, count) {
  const days = Math.max(1, Math.min(30, Math.floor(Number(count) || 0)));
  const endDay = board?.day || beijingToday();
  const byDay = new Map((Array.isArray(board?.history) ? board.history : [])
    .map((item) => [String(item.day || ""), item]));
  return Array.from({ length: days }, (_, index) => {
    const day = addDays(endDay, index - days + 1);
    const item = byDay.get(day) || {
      day, tokens: 0, output_tokens: 0, speed_samples: 0, peak_speed: 0,
    };
    const tokens = Number(item.tokens) || 0;
    const output = Number(item.output_tokens) || 0;
    return {
      day,
      label: index === days - 1 ? "今天" : shortDate(day),
      value: tokens,
      output,
      input: Math.max(0, tokens - output),
      samples: Number(item.speed_samples) || 0,
      peak: validMeasuredRate(item.peak_speed),
      today: index === days - 1,
    };
  });
}

function streak(board) {
  const active = new Set((board?.history || [])
    .filter((item) => Number(item.tokens) > 0)
    .map((item) => item.day));
  let current = 0;
  let cursor = board?.day || beijingToday();
  while (active.has(cursor)) {
    current += 1;
    cursor = addDays(cursor, -1);
  }

  const days = [...active].sort();
  let best = 0;
  let running = 0;
  let previous = "";
  for (const day of days) {
    running = previous && addDays(previous, 1) === day ? running + 1 : 1;
    best = Math.max(best, running);
    previous = day;
  }
  return { current, best };
}

function seededRankNoise(seed) {
  return (popAvatarHash(String(seed)) % 1000003) / 1000003;
}

function rankDayNumber(day) {
  const parsed = Date.parse(String(day || beijingToday()) + "T00:00:00Z");
  return Number.isFinite(parsed) ? Math.floor(parsed / 86400000) : 0;
}

export function beijingDayProgress(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, Number(part.value)]));
  return Math.max(0, Math.min(1,
    (values.hour * 3600 + values.minute * 60 + values.second) / 86400));
}

export function mockRankValue(boardName, day, personName, progress = beijingDayProgress()) {
  const fraction = Math.max(0, Math.min(1, Number(progress) || 0));
  if (boardName === "s-daily") {
    const profile = seededRankNoise(personName + "|speed-profile");
    const daily = seededRankNoise(day + "|" + personName + "|speed");
    const start = .08 + profile * .18;
    const personal = Math.max(0, Math.min(1, (fraction - start) / Math.max(.01, 1 - start)));
    const progressCurve = personal * personal * (3 - 2 * personal);
    const cap = (45 + Math.pow(profile, 1.7) * 900) * (.82 + daily * .36);
    return Math.max(1, Math.round(cap * (.04 + progressCurve * .96)));
  }
  const dayNumber = rankDayNumber(day);
  const profile = seededRankNoise(personName + "|token-profile");
  const start = .04 + profile * .16;
  const personal = Math.max(0, Math.min(1, (fraction - start) / Math.max(.01, 1 - start)));
  const progressCurve = personal * personal * (3 - 2 * personal);
  if (boardName === "q-total") {
    const activeDays = Math.max(1, dayNumber - rankDayNumber("2026-10-01") + 1);
    const dailyRate = seededRankNoise(personName + "|daily-rate");
    const rate = 12000000 + profile * 28000000 + dailyRate * 5000000;
    const completedDays = Math.max(0, activeDays - 1);
    return Math.round(700000000 + profile * 3100000000 +
      completedDays * rate + rate * (.08 + progressCurve * .92));
  }
  const daily = seededRankNoise(day + "|" + personName + "|" + boardName);
  const dailyCapacity = 20000000 + Math.pow(profile, 2.2) * 2300000000 + daily * 120000000;
  return Math.max(1, Math.round(dailyCapacity * (.02 + progressCurve * .98)));
}

function svgElement(tag, attributes) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes || {})) {
    node.setAttribute(key, String(value));
  }
  return node;
}

function sourceRows(live) {
  const sources = Array.isArray(live?.sources) ? live.sources : [];
  const sessions = Array.isArray(live?.sessions) ? live.sessions : [];
  const models = new Map();
  const generating = new Set();
  for (const session of sessions) {
    if (session.generating) generating.add(session.source);
    if (!session.model) continue;
    if (!models.has(session.source)) models.set(session.source, []);
    models.get(session.source).push(session.model);
  }
  const time = live?.updated_at ? new Date(live.updated_at).toLocaleTimeString("zh-CN", { hour12: false }) : "刚刚";
  return sources.map((source) => {
    const output = Number(source.today_output_tokens) || 0;
    const input = Number(source.today_input_tokens) || 0;
    return {
      time,
      icon: String(source.label || source.source || "?").slice(0, 2),
      name: source.label || source.source || "本机 Agent",
      action: Number(source.generating_agents) > 0 || generating.has(source.source) ? "正在生成" : "最近调用",
      model: models.get(source.source)?.join(" / ") || "本机实测",
      input,
      output,
      total: Number(source.today_total_tokens) || input + output,
      ttft: "—",
      speed: validMeasuredRate(source.output_tokens_per_second),
    };
  });
}

export function createSpeedUsageView(root, options = {}) {
  if (!root) throw new Error("speed usage root is required");
  const state = {
    board: emptyBoard(), mock: false, period: "30d", metric: "speed",
    chartPeriod: "30d", unitSystem: "metric", previewRank: "q-daily", modalBoard: "q-daily",
    modalScope: "top100", logFilter: "all", live: null, selectedHeat: "",
    modelSignature: "", modelRenderedAt: 0,
    logSignature: "",
    liveRenderedAt: 0, liveState: "",
    rankRenderedAt: 0, rankRenderedCount: 0,
  };

  root.innerHTML = `
    <div class="su-v3-shell">
      <header class="su-v3-page-head">
        <div>
          <div class="su-v3-context"><span></span>本机监测 <i>/</i> 数据分析</div>
          <h1>速度和用量</h1>
          <p>实时吞吐、Token 消耗与模型分布</p>
        </div>
        <div class="su-v3-page-tools">
          <div class="su-v3-unit-control">
            <span>单位</span>
            <div class="su-seg" id="su-unit-system" role="group" aria-label="Token 单位">
              <button type="button" data-unit-system="metric" aria-pressed="true">K/M/B</button>
              <button type="button" data-unit-system="chinese" aria-pressed="false">千/万/亿</button>
            </div>
          </div>
          <button class="su-btn su-v3-rank-button" id="su-open-ranks" type="button">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 21h8m-4-4v4M7 4h10v6a5 5 0 0 1-10 0zM7 6H4v2a4 4 0 0 0 4 4m9-6h3v2a4 4 0 0 1-4 4"/></svg>
            排行榜
          </button>
        </div>
      </header>
      <p class="su-demo-note" id="su-demo-note" hidden></p>

      <div class="su-v3-overview-grid">
        <section class="su-v3-card su-v3-live-card" aria-label="实时输出速度">
          <span class="su-live-shockwave" id="su-live-shockwave" aria-hidden="true"></span>
          <header class="su-v3-section-head su-v3-live-head">
            <div class="su-v3-title-with-icon">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg>
              <h2>实时输出速度</h2>
            </div>
            <span class="su-live-pill is-idle" id="su-live-status"><i></i><span id="su-live-status-text">当前空闲</span></span>
          </header>
          <div class="su-v3-live-body">
            <div class="su-v3-live-copy">
              <div class="su-v3-live-number-line">
                <span class="su-v3-live-number roll" id="su-live-value">0</span>
                <span class="su-v3-live-unit">tok/s</span>
              </div>
              <p class="su-v3-live-sub" id="su-live-sub">输出 Token / 秒 · 正在读取本机 Agent 日志</p>
            </div>
            <div class="su-v3-orb-wrap">
              <button class="su-live-orb su-v3-live-orb" id="su-title-button" type="button" title="更换称号" aria-label="更换速度称号">
                <canvas id="su-speed-orb-gl" aria-hidden="true"></canvas>
                <canvas id="su-speed-orb-fx" aria-hidden="true"></canvas>
                <span class="su-orb-title-icon" id="su-orb-title-icon" aria-hidden="true"></span>
              </button>
              <small id="su-live-title">待机</small>
            </div>
          </div>
          <div class="su-v3-meter" role="meter" id="su-live-meter-track"
            aria-label="实时输出速度占有效测量上限的比例" aria-valuemin="0" aria-valuemax="100">
            <i id="su-live-meter"></i>
          </div>
          <div class="su-v3-live-facts">
            <div><span>输入吞吐</span><b id="su-live-input">—</b><small>tok/s</small></div>
            <div><span>总吞吐</span><b id="su-live-total">—</b><small>tok/s</small></div>
            <div><span>今日峰值</span><b id="su-live-peak">—</b><small>tok/s</small></div>
          </div>
          <footer class="su-v3-live-foot">
            <span>连续使用 <b id="su-live-streak">0 天</b><em>平均首字 <b>—</b></em></span>
            <button class="su-v3-text-button" id="su-open-sources" type="button">实时来源 <span>↗</span></button>
          </footer>
        </section>

        <section class="su-v3-card su-v3-total-card" aria-label="Token 用量">
          <header class="su-v3-section-head">
            <div class="su-v3-title-with-icon">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V5m0 14h16M8 15v-4m5 4V7m5 8V3"/></svg>
              <h2>Token 用量</h2>
            </div>
            <div class="su-seg su-range" id="su-range" role="group" aria-label="统计周期">
              <button type="button" data-period="7d" aria-pressed="false">7 天</button>
              <button type="button" data-period="30d" aria-pressed="true">30 天</button>
            </div>
          </header>
          <div class="su-v3-total-main">
            <div>
              <div class="su-total-value" id="su-total-value">—</div>
              <p class="su-v3-total-exact">精确值 <b id="su-total-exact">—</b> · <b id="su-total-samples">0</b> 个样本</p>
            </div>
            <div class="su-v3-io-summary">
              <div><span><i></i>输入</span><b id="su-total-input">—</b></div>
              <div><span><i></i>输出</span><b id="su-total-output">—</b></div>
              <div class="su-v3-io-track"><i id="su-total-share"></i></div>
            </div>
          </div>
          <div class="su-summary-grid">
            <div class="su-stat-tile"><span><i></i>近 7 天</span><b id="su-summary-7d">—</b></div>
            <div class="su-stat-tile"><span><i></i>近 30 天</span><b id="su-summary-30d">—</b></div>
            <div class="su-stat-tile"><span><i></i>30 天日均</span><b id="su-summary-average">—</b></div>
            <div class="su-stat-tile"><span><i></i>连续使用</span><b id="su-summary-streak">—</b></div>
          </div>
          <footer class="su-card-foot" id="su-summary-meta"></footer>
        </section>
      </div>

      <div class="su-v3-analysis-grid">
        <section class="su-v3-card su-v3-trend-card" aria-label="用量趋势">
          <header class="su-v3-section-head">
            <div>
              <h2>用量趋势</h2>
              <p id="su-chart-foot-label">近 30 天 · 按日聚合</p>
            </div>
            <div class="su-seg" id="su-chart-range" role="group" aria-label="趋势周期">
              <button type="button" data-chart-period="7d" aria-pressed="false">7 天</button>
              <button type="button" data-chart-period="30d" aria-pressed="true">30 天</button>
            </div>
          </header>
          <div class="su-v3-chart-summary">
            <strong id="su-chart-total">—</strong><span>Token</span>
            <em><i></i>每日消耗</em>
          </div>
          <div class="su-v3-chart-layout">
            <div class="su-v3-chart-axis-labels" id="su-chart-axis-labels" aria-hidden="true"></div>
            <div class="su-chart-box">
              <svg class="su-speed-chart" id="su-speed-chart" viewBox="0 0 620 180" role="img"
                aria-label="Token 用量日柱图"></svg>
              <div class="su-chart-tip" id="su-chart-tip" aria-hidden="true"></div>
            </div>
          </div>
          <div class="su-v3-chart-foot">
            <span id="su-chart-start">—</span><span id="su-chart-end">今天</span>
          </div>
          <p class="su-chart-hint" id="su-chart-hint">悬停柱体查看每日明细</p>
        </section>

        <section class="su-v3-card su-v3-model-card" aria-label="今日模型占比">
          <header class="su-v3-section-head">
            <div><h2>模型分布</h2><p>今日 · 本机实测</p></div>
            <span class="su-v3-model-count" id="su-model-count">0 个模型</span>
          </header>
          <div class="su-v3-model-overview">
            <div class="su-provider-visual" role="img" id="su-provider-donut"
              aria-label="今日模型开销占比饼图" tabindex="0"></div>
            <div>
              <span>今日模型用量</span>
              <small>悬停圆环或模型名称查看占比与用量</small>
              <div class="su-v3-model-stack" id="su-model-stack"></div>
            </div>
          </div>
          <div class="su-provider-grid" id="su-provider-grid" role="list" aria-label="今日模型用量占比"></div>
          <div class="su-model-tooltip" id="su-model-tooltip" role="tooltip" hidden></div>
        </section>
      </div>

      <section class="su-v3-card su-v3-heat-card" aria-label="Token 用量热力图">
        <header class="su-v3-section-head">
          <div><h2>Token 用量热力图</h2><p>过去 26 周 · UTC+08:00</p></div>
          <div class="su-heat-legend" aria-hidden="true">
            <span>少</span><i data-level="0"></i><i data-level="1"></i><i data-level="2"></i>
            <i data-level="3"></i><i data-level="4"></i><span>多</span>
          </div>
        </header>
        <div class="su-v3-heat-layout">
          <div class="su-v3-heat-calendar">
            <div class="su-heat-months" id="su-heat-months" aria-hidden="true"></div>
            <div class="su-heat-layout">
              <div class="su-heat-weekdays" aria-hidden="true">
                <span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span>
              </div>
              <div class="su-heat-grid" id="su-heat-grid" role="group"
                aria-label="过去 26 周每日 Token 消耗热力图"></div>
            </div>
          </div>
          <div class="su-heat-detail" id="su-heat-detail" aria-live="polite"></div>
        </div>
      </section>

      <section class="su-v3-card su-v3-table-card" aria-label="每日明细">
        <header class="su-v3-section-head">
          <div><h2>每日明细</h2><p id="su-table-range">近 30 天 · 按日期倒序</p></div>
          <span>本地统计</span>
        </header>
        <div class="su-v3-table-scroll">
          <table class="su-daily-table">
            <thead><tr><th>日期</th><th class="is-num">总量</th><th class="is-num">输入</th>
              <th class="is-num">输出</th><th class="is-num">样本</th><th class="is-num">峰值</th></tr></thead>
            <tbody id="su-daily-rows"></tbody>
          </table>
        </div>
      </section>
      <p class="su-footnote">Quota Keepalive · 实时测速读取本机 Agent 日志；历史统计来自本机记录，不包含提示词或响应正文。<br>
        输出速度按每个响应首个正文到完成的时间计算；输入速度按请求墙钟时间计算。首 token 等待和供应商攒包不冒充解码速度，流式阶段只借用最近一次可靠实测值。会话按顶层对话聚合，子代理会话并入所属会话；名称取自会话自身的标题事件（由首条消息生成）。</p>
    </div>

    <dialog class="su-dialog su-rank-dialog" id="su-rank-dialog" aria-labelledby="su-rank-dialog-title">
      <div class="su-dialog-shell">
        <header class="su-dialog-head">
          <div class="su-dialog-title-group">
            <span class="su-dialog-emblem" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <path d="M8 21h8m-4-4v4M7 4h10v6a5 5 0 0 1-10 0zM7 6H4v2a4 4 0 0 0 4 4m9-6h3v2a4 4 0 0 1-4 4"/>
              </svg>
            </span>
            <div><h2 id="su-rank-dialog-title">Token 人物排行榜</h2>
              <p>你的成绩为真实采集 · 其他参与者为模拟数据 · 不同榜单独立称号体系</p></div>
          </div>
          <button class="su-dialog-close" type="button" data-su-close="su-rank-dialog" aria-label="关闭">×</button>
        </header>
        <div class="su-dialog-body">
          <div class="su-rank-toolbar">
            <div class="su-seg" id="su-modal-rank-seg" role="group" aria-label="榜单类型">
              <button type="button" data-modal-rank="q-daily" aria-pressed="true">Token 消耗 · 今日</button>
              <button type="button" data-modal-rank="q-total" aria-pressed="false">Token 消耗 · 累计</button>
              <button type="button" data-modal-rank="s-daily" aria-pressed="false">输出速度 · 今日</button>
            </div>
            <div class="su-seg" id="su-modal-scope" role="group" aria-label="显示范围">
              <button type="button" data-scope="top100" aria-pressed="true">Top 100</button>
              <button type="button" data-scope="top10" aria-pressed="false">前 10 名</button>
            </div>
          </div>
          <div class="su-rank-banner" id="su-rank-banner"></div>
          <div class="su-rank-table" id="su-rank-table" role="table"
            aria-label="排行榜 Top 100" aria-colcount="5" aria-rowcount="100">
            <div class="su-rank-table-head" role="row">
              <span role="columnheader">名次</span><span role="columnheader">参与者</span>
              <span role="columnheader">称号</span><span role="columnheader">成绩</span>
              <span role="columnheader">来源</span>
            </div>
            <div class="su-rank-scroll" id="su-modal-rank-list" role="rowgroup"></div>
          </div>
        </div>
      </div>
    </dialog>

    <dialog class="su-dialog su-source-dialog" id="su-source-dialog" aria-labelledby="su-source-dialog-title">
      <div class="su-dialog-shell">
        <header class="su-dialog-head">
          <div><h2 id="su-source-dialog-title">实时来源与最近调用</h2>
            <p>仅读取本地遥测元数据，不包含提示词、响应正文或凭据。</p></div>
          <button class="su-dialog-close" type="button" data-su-close="su-source-dialog" aria-label="关闭">×</button>
        </header>
        <div class="su-dialog-body">
          <div class="su-log-summary" id="su-log-summary"></div>
          <div class="su-log-toolbar">
            <div class="su-seg" id="su-log-filter" role="group" aria-label="来源筛选">
              <button type="button" data-log-filter="all" aria-pressed="true">全部</button>
              <button type="button" data-log-filter="fast" aria-pressed="false">高速 ≥100 tok/s</button>
              <button type="button" data-log-filter="active" aria-pressed="false">今日有用量</button>
            </div>
            <span>按最近活动排序</span>
          </div>
          <div class="su-table-wrap">
            <table class="su-table">
              <thead><tr><th>时间</th><th>工具 / 供应商</th><th>模型</th><th class="is-num">输入 / 输出</th>
                <th class="is-num">TTFT</th><th class="is-num">输出速度</th><th class="is-num">今日总量</th></tr></thead>
              <tbody id="su-source-rows"></tbody>
            </table>
          </div>
        </div>
        <footer class="su-dialog-foot"><span>本地运行数据 · 不含提示词或响应正文</span>
          <button class="su-btn" type="button" data-su-close="su-source-dialog">关闭</button></footer>
      </div>
    </dialog>`;

  const $ = (selector) => root.querySelector(selector);
  const $$ = (selector) => Array.from(root.querySelectorAll(selector));
  const preferences = ["period", "chartPeriod", "unitSystem", "modalBoard", "modalScope", "logFilter"];
  if (options.preferences) {
    for (const name of preferences) state[name] = options.preferences[name] ?? state[name];
    for (const name of ["period", "chartPeriod", "unitSystem"]) {
      const attribute = name.replace(/[A-Z]/g, letter => "-" + letter.toLowerCase());
      $$("[data-" + attribute + "]").forEach(button => {
        button.setAttribute("aria-pressed", String(button.dataset[name] === state[name]));
      });
    }
  }
  const darkTheme = () => document.documentElement.dataset.theme === "dark" ||
    (!document.documentElement.dataset.theme && window.matchMedia("(prefers-color-scheme: dark)").matches);
  let orb = null;
  let themeObserver = null;
  let pulseTimer = 0;
  if (options.createOrb) {
    try {
      orb = options.createOrb({
        stage: $("#su-title-button"), glCanvas: $("#su-speed-orb-gl"), fxCanvas: $("#su-speed-orb-fx"),
        size: 72, clip: true, dark: darkTheme(), level: 1,
      });
      orb.setState({ value: 0, immediate: true });
      themeObserver = new MutationObserver(() => orb.setDark(darkTheme()));
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    } catch {
      themeObserver?.disconnect();
      orb?.destroy();
      orb = null;
      console.warn("速度球初始化失败，保留静态图标");
    }
  }
  const tokenText = (value) => formatTokensBySystem(value, state.unitSystem);

  function chartPoints() {
    const summary = summarize(state.board, state.period);
    if (state.metric === "ttft") {
      const count = state.period === "day" ? 6 : state.period === "7d" ? 7 : 9;
      const points = Array.from({ length: count }, (_, index) => {
        const base = 610 - index * 24 + Math.sin(index * 1.2) * 48;
        return { label: state.period === "day" ? String(index * 4).padStart(2, "0") + ":00" : shortDate(addDays(state.board.day, -(count - 1 - index))), value: Math.max(180, Math.round(base)), average: Math.max(160, Math.round(base * 0.86)) };
      });
      return { points, unit: "ms", peak: Math.max(...points.map((point) => point.value)), average: Math.round(points.reduce((total, point) => total + point.value, 0) / points.length), p95: percentage(points.map((point) => point.value), 0.95), summary };
    }
    let items = summary.items;
    if (!items.length) items = [{ day: state.board.day, peak_speed: 0, output_tokens: 0, generation_ms: 0 }];
    if (state.period === "day") {
      const peak = Number(summary.peak) || Number(state.live?.peak_today_tokens_per_second) || 96;
      const points = Array.from({ length: 6 }, (_, index) => ({
        label: String(index * 4).padStart(2, "0") + ":00",
        value: Math.max(0, Math.round(peak * (0.58 + randomFor(index + peak) * 0.42))),
        average: Math.max(0, Math.round(peak * 0.62)),
      }));
      points[2].value = Math.max(...points.map((point) => point.value));
      return { points, unit: "tok/s", peak: Math.max(...points.map((point) => point.value)), average: summary.average, p95: summary.p95, summary };
    }
    if (state.period === "7d" || state.period === "30d") {
      const points = dailyRatePoints(state.board, state.period === "7d" ? 7 : 30);
      return {
        points, unit: "tok/s", peak: Math.max(0, ...points.map((point) => point.value)),
        average: summary.average, p95: summary.p95, summary,
      };
    }
    const bucketCount = Math.min(9, items.length || 1);
    const bucketSize = Math.max(1, Math.ceil(items.length / bucketCount));
    const points = [];
    for (let start = 0; start < items.length; start += bucketSize) {
      const bucket = items.slice(start, start + bucketSize);
      const output = bucket.reduce((total, item) => total + Number(item.output_tokens || 0), 0);
      const generated = bucket.reduce((total, item) => total + Number(item.generation_ms || 0), 0);
      const peak = Math.max(0, ...bucket.map((item) => validMeasuredRate(item.peak_speed)));
      points.push({
        label: shortDate(bucket[bucket.length - 1].day),
        value: peak,
        average: generated ? output * 1000 / generated : 0,
        day: bucket[bucket.length - 1].day,
      });
    }
    return { points, unit: "tok/s", peak: Math.max(0, ...points.map((point) => point.value)), average: summary.average, p95: summary.p95, summary };
  }

  function renderChart() {
    const count = state.chartPeriod === "7d" ? 7 : 30;
    const points = dailyTokenPoints(state.board, count);
    const total = points.reduce((sum, point) => sum + point.value, 0);
    const peak = Math.max(0, ...points.map((point) => point.value));
    const maximum = Math.max(1, ...points.map((point) => point.value));
    const magnitude = 10 ** Math.floor(Math.log10(maximum));
    const axisMaximum = Math.ceil(maximum / magnitude * 2) / 2 * magnitude;
    $("#su-chart-total").textContent = tokenText(total);
    $("#su-chart-axis-labels").innerHTML = [1, .75, .5, .25, 0]
      .map((ratio) => "<span>" + tokenText(ratio * axisMaximum) + "</span>").join("");
    $("#su-chart-hint").textContent = points.some((point) => point.value > 0)
      ? "最高用量 " + tokenText(peak) + " · 悬停查看当日用量与峰值速率"
      : "暂无有效用量样本";
    $("#su-chart-foot-label").textContent = PERIOD_LABELS[state.chartPeriod] + " · 按日聚合";

    const svg = $("#su-speed-chart");
    svg.replaceChildren();
    svg.setAttribute("aria-label", "Token 用量柱状图");
    const width = 620;
    const height = 180;
    const left = 12;
    const right = 12;
    const top = 8;
    const bottom = 30;
    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;
    const yMax = Math.max(1, axisMaximum);
    const yFor = (value) => top + plotHeight - Math.max(0, value) * plotHeight / yMax;
    const slotWidth = plotWidth / Math.max(1, points.length);
    const dense = points.length > 10;
    const barWidth = Math.max(4, Math.min(16, slotWidth * .46));
    const tip = $("#su-chart-tip");
    tip.classList.remove("is-visible");
    tip.setAttribute("aria-hidden", "true");

    const defs = svgElement("defs", {});
    const barGradient = svgElement("linearGradient", {
      id: "su-speed-bar-gradient", x1: "0", y1: "0", x2: "0", y2: "1",
    });
    barGradient.appendChild(svgElement("stop", {
      offset: "0%", "stop-color": "var(--su-green-bright)", "stop-opacity": ".94",
    }));
    barGradient.appendChild(svgElement("stop", {
      offset: "52%", "stop-color": "var(--su-green)", "stop-opacity": ".72",
    }));
    barGradient.appendChild(svgElement("stop", {
      offset: "100%", "stop-color": "var(--su-green)", "stop-opacity": ".54",
    }));
    defs.appendChild(barGradient);
    svg.appendChild(defs);

    const baseline = top + plotHeight;
    svg.appendChild(svgElement("line", {
      class: "su-chart-baseline", x1: left, y1: baseline, x2: width - right, y2: baseline,
    }));
    points.forEach((point, index) => {
      const slotX = left + index * slotWidth;
      const x = slotX + (slotWidth - barWidth) / 2;
      const centerX = slotX + slotWidth / 2;
      const y = yFor(point.value);
      const barHeight = Math.max(2, top + plotHeight - y);
      const barY = top + plotHeight - barHeight;
      const isPeak = point.value === peak;
      const isCurrent = point.today;
      const group = svgElement("g", {
        class: "su-chart-bar-group" + (isPeak ? " is-peak" : "") + (isCurrent ? " is-current" : ""),
        tabindex: "0",
        role: "img",
        "aria-label": point.day + "，总量 " + tokenText(point.value) +
          "，峰值 " + formatRate(point.peak) + " tok/s，输入/输出 " +
          tokenText(point.input) + " / " + tokenText(point.output),
      });
      group.appendChild(svgElement("rect", {
        class: "su-chart-hit", x: slotX + 3, y: top, width: Math.max(1, slotWidth - 6),
        height: plotHeight + bottom,
      }));
      group.appendChild(svgElement("rect", {
        class: "su-chart-bar", x, y: barY, width: barWidth, height: barHeight, rx: 4,
        style: "--bar-order:" + index,
      }));
      group.appendChild(svgElement("rect", {
        class: "su-chart-bar-cap", x: x + 3, y: barY, width: Math.max(4, barWidth - 6), height: 2.4, rx: 1.2,
        style: "--bar-order:" + index,
      }));
      group.appendChild(svgElement("rect", {
        class: "su-chart-bar-glint", x: x + Math.max(1.5, barWidth * .15), y: barY + 5,
        width: Math.max(1.5, Math.min(3, barWidth * .12)), height: Math.max(5, barHeight - 12), rx: 1.5,
        style: "--bar-order:" + index,
      }));
      if (isCurrent) {
        group.appendChild(svgElement("circle", {
          class: "su-chart-current-dot", cx: centerX, cy: baseline + 7, r: 2.4,
        }));
      }
      const title = svgElement("title", {});
      title.textContent = point.day + " · 总量 " + tokenText(point.value) +
        " · 峰值 " + formatRate(point.peak) + " tok/s · 输入/输出 " +
        tokenText(point.input) + " / " + tokenText(point.output);
      group.appendChild(title);
      function showChartTip() {
        group.classList.add("is-hovered");
        const tipX = Math.max(14, Math.min(86, centerX / width * 100));
        const tipY = Math.max(34, Math.min(80, y / height * 100));
        tip.style.setProperty("--tip-x", tipX.toFixed(2) + "%");
        tip.style.setProperty("--tip-y", tipY.toFixed(2) + "%");
        tip.innerHTML = '<span>' + text(point.day) + '</span><b>' + tokenText(point.value) + ' Token</b>' +
          '<small>峰值 ' + formatRate(point.peak) + ' tok/s</small>' +
          '<small>输入/输出 ' + tokenText(point.input) + ' / ' + tokenText(point.output) + '</small>';
        tip.classList.add("is-visible");
        tip.setAttribute("aria-hidden", "false");
        $("#su-chart-hint").textContent = point.day + " · 用量 " + tokenText(point.value) +
          " · 峰值 " + formatRate(point.peak) + " tok/s";
      }
      function hideChartTip() {
        group.classList.remove("is-hovered");
        tip.classList.remove("is-visible");
        tip.setAttribute("aria-hidden", "true");
        $("#su-chart-hint").textContent = points.some((point) => point.value > 0)
          ? "最高用量 " + tokenText(peak) + " · 悬停查看当日用量与峰值速率"
          : "暂无有效用量样本";
      }
      group.addEventListener("mouseenter", showChartTip);
      group.addEventListener("mouseleave", function () {
        hideChartTip();
      });
      group.addEventListener("focus", showChartTip);
      group.addEventListener("blur", hideChartTip);
      svg.appendChild(group);
    });
    const firstPoint = points[0];
    const lastPoint = points[points.length - 1];
    $("#su-chart-start").textContent = firstPoint?.day || "—";
    $("#su-chart-end").textContent = lastPoint?.today ? "今天" : lastPoint?.day || "—";
  }

  function renderKpis() {
    const summary = summarize(state.board, state.period);
    const week = summarize(state.board, "7d");
    const month = summarize(state.board, "30d");
    const activeDays = month.items.filter((item) => Number(item.tokens) > 0).length;
    const currentStreak = streak(state.board);
    $("#su-summary-7d").textContent = tokenText(week.tokens);
    $("#su-summary-30d").textContent = tokenText(month.tokens);
    $("#su-summary-average").textContent = tokenText(Math.round(month.tokens / 30));
    $("#su-summary-streak").textContent = currentStreak.current + " 天";
    const history = Array.isArray(state.board.history) ? state.board.history : [];
    const started = history.find((item) => Number(item.tokens) > 0)?.day;
    $("#su-summary-meta").innerHTML =
      '<span>开始 ' + text(started || "—") + '</span>' +
      '<span>活跃 ' + activeDays + ' 天</span>' +
      '<span>所选周期日均 ' +
      tokenText(Math.round(summary.tokens / Math.max(1, summary.items.length))) + '</span>';

    const input = Math.max(0, summary.tokens - summary.output);
    $("#su-total-value").textContent = tokenText(summary.tokens);
    $("#su-total-exact").textContent = number.format(Math.round(summary.tokens));
    $("#su-total-samples").textContent = number.format(summary.samples);
    $("#su-total-input").textContent = tokenText(input);
    $("#su-total-output").textContent = tokenText(summary.output);
    $("#su-total-share").style.width =
      Math.max(0, Math.min(100, input / Math.max(1, summary.tokens) * 100)).toFixed(2) + "%";
    $("#su-table-range").textContent = PERIOD_LABELS[state.period] + " · 按日期倒序";

    const rows = summary.items.slice().reverse();
    $("#su-daily-rows").innerHTML = rows.map((item) => {
      const tokens = Number(item.tokens) || 0;
      const output = Number(item.output_tokens) || 0;
      const peak = validMeasuredRate(item.peak_speed);
      return '<tr><td>' + text(item.day) + '</td><td class="is-num"><b>' + tokenText(tokens) +
        '</b></td><td class="is-num">' + tokenText(Math.max(0, tokens - output)) +
        '</td><td class="is-num">' + tokenText(output) + '</td><td class="is-num">' +
        number.format(Number(item.speed_samples) || 0) + '</td><td class="is-num">' +
        (peak ? formatRate(peak) + ' tok/s' : '—') + '</td></tr>';
    }).join("") || '<tr><td colspan="6" class="su-empty">暂无每日明细</td></tr>';
  }

  function modelRowsForPeriod() {
    const source = Array.isArray(state.live?.today_by_model) ? state.live.today_by_model : [];
    const rows = source.filter((item) => Number(item?.tokens) > 0).map((item, index) => ({
      name: String(item.model || "未知模型"),
      provider: "本机实测",
      tokens: Number(item.tokens) || 0,
      color: MODEL_COLORS[index % MODEL_COLORS.length],
    }));
    const total = rows.reduce((sum, item) => sum + item.tokens, 0);
    return rows.map((item) => ({
      ...item,
      pct: total > 0 ? Number((item.tokens / total * 100).toFixed(1)) : 0,
    }));
  }

  function modelSignature() {
    return (Array.isArray(state.live?.today_by_model) ? state.live.today_by_model : [])
      .filter((item) => Number(item?.tokens) > 0)
      .map((item) => String(item.model || "") + ":" + String(item.tokens || 0))
      .join("|");
  }

  function renderModels(force = false) {
    const signature = modelSignature();
    const now = Date.now();
    if (!force && state.modelRenderedAt && state.modelSignature === signature) return;
    if (!force && signature && state.modelSignature && now - state.modelRenderedAt < 60_000) return;
    const liveModels = modelRowsForPeriod();
    state.modelSignature = signature;
    state.modelRenderedAt = now;
    $("#su-model-count").textContent = liveModels.length + " 个模型";
    $("#su-model-stack").innerHTML = liveModels.map((item) =>
      '<i data-provider="' + text(item.name) + '" style="width:' + item.pct +
      '%;background:' + item.color + '" title="' + text(item.name) + ' ' +
      item.pct + '%"></i>').join("");
    const donut = $("#su-provider-donut");
    const radius = 62;
    const circumference = 2 * Math.PI * radius;
    let consumed = 0;
    donut.innerHTML = '<svg viewBox="0 0 160 160" role="img">' +
      '<circle class="su-provider-track" cx="80" cy="80" r="' + radius +
      '" fill="none"></circle>' + liveModels.map((item) => {
        const offset = consumed / 100 * circumference;
        consumed += item.pct;
        return '<circle class="su-provider-arc" data-provider="' + text(item.name) + '" cx="80" cy="80" r="' + radius +
          '" fill="none" stroke="' + item.color + '" stroke-linecap="round"' +
          ' tabindex="0" role="img" aria-label="' + text(item.name) + "，" + item.pct + "%，" + tokenText(item.tokens) + '"' +
          ' stroke-dasharray="' + Math.max(1, item.pct / 100 * circumference - 5).toFixed(1) + ' ' +
          circumference.toFixed(1) + '" stroke-dashoffset="' + (-offset).toFixed(1) +
          '" transform="rotate(-90 80 80)" style="--arc-order:' + liveModels.indexOf(item) + '">' +
          '<title>' + text(item.name) + ' ' + item.pct + '%</title></circle>';
      }).join("") + '</svg><div class="su-provider-center"><b>模型占比</b><span>' +
      (liveModels.length ? '悬停查看' : '暂无数据') + '</span></div>';
    $("#su-provider-grid").innerHTML = liveModels.map((item) =>
      '<button class="su-provider-card" role="listitem" type="button" data-provider="' + text(item.name) +
      '" aria-label="' + text(item.name) + "，" + item.pct + "%，" + tokenText(item.tokens) + '"' +
      '"><span class="su-provider-dot" style="background:' +
      item.color + '"></span><span class="su-provider-copy"><b>' + text(item.name) +
      '</b><i><span style="width:' + item.pct + '%;background:' +
      item.color + '"></span></i></span></button>').join("") ||
      '<span class="su-empty" role="listitem">暂无本机模型数据</span>';
    const tooltip = $("#su-model-tooltip");
    function showModelTip(item, event) {
      if (!item) {
        tooltip.hidden = true;
        return;
      }
      tooltip.innerHTML = '<b>' + text(item.name) + '</b><span>' + item.pct + '% · ' +
        tokenText(item.tokens) + '</span>';
      tooltip.hidden = false;
      if (event) {
        const width = 220;
        const left = Math.max(12, Math.min(window.innerWidth - width - 12, event.clientX + 14));
        const top = Math.max(12, Math.min(window.innerHeight - 74, event.clientY + 14));
        tooltip.style.left = left + "px";
        tooltip.style.top = top + "px";
      }
    }
    function highlightProvider(name) {
      $$(".su-provider-arc").forEach((arc) =>
        arc.classList.toggle("is-active", arc.dataset.provider === name));
      $$(".su-provider-card").forEach((card) =>
        card.classList.toggle("is-active", card.dataset.provider === name));
      $$("#su-model-stack i").forEach((bar) =>
        bar.style.opacity = name && bar.dataset.provider !== name ? ".28" : "1");
      const hit = name ? liveModels.find((item) => item.name === name) : null;
      if (!hit) {
        $(".su-provider-center").innerHTML = '<b>模型占比</b><span>' +
          (liveModels.length ? '悬停查看' : '暂无数据') + '</span>';
        return;
      }
      $(".su-provider-center").innerHTML = '<b>' + hit.pct + '%</b><span>模型占比</span>';
    }
    $$(".su-provider-arc").forEach((arc) => {
      const item = liveModels.find((model) => model.name === arc.dataset.provider);
      arc.addEventListener("mouseenter", (event) => { highlightProvider(arc.dataset.provider); showModelTip(item, event); });
      arc.addEventListener("mousemove", (event) => showModelTip(item, event));
      arc.addEventListener("mouseleave", () => { highlightProvider(""); showModelTip(null); });
      arc.addEventListener("focus", () => { highlightProvider(arc.dataset.provider); showModelTip(item); });
      arc.addEventListener("blur", () => { highlightProvider(""); showModelTip(null); });
    });
    $$(".su-provider-card").forEach((card) => {
      const item = liveModels.find((model) => model.name === card.dataset.provider);
      card.addEventListener("mouseenter", (event) => { highlightProvider(card.dataset.provider); showModelTip(item, event); });
      card.addEventListener("mousemove", (event) => showModelTip(item, event));
      card.addEventListener("mouseleave", () => { highlightProvider(""); showModelTip(null); });
      card.addEventListener("focus", () => { highlightProvider(card.dataset.provider); showModelTip(item); });
      card.addEventListener("blur", () => { highlightProvider(""); showModelTip(null); });
    });
    donut.setAttribute("tabindex", "0");
    donut.addEventListener("mouseleave", () => { highlightProvider(""); showModelTip(null); });
    if (!liveModels.length) showModelTip(null);
  }

  function renderLive() {
    const live = state.live || {};
    const output = Number(live.output_tokens_per_second) || 0;
    const input = Number(live.input_tokens_per_second) || 0;
    const total = Number(live.total_tokens_per_second) || 0;
    const peak = validMeasuredRate(live.peak_today_tokens_per_second);
    const active = !!live.active;
    const generating = Number(live.generating_agents) || 0;
    const valueNode = $("#su-live-value");
    const reduceMotion = window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setRoll(valueNode, formatRate(output), {
      duration: 620, extra: 1, spin: !reduceMotion,
    });
    if (!reduceMotion) {
      valueNode.classList.remove("is-changing");
      void valueNode.offsetWidth;
      valueNode.classList.add("is-changing");
    }
    const meterPercent = Math.max(0, Math.min(100, output / MAX_PLAUSIBLE_RATE * 100));
    $("#su-live-meter").style.width = meterPercent.toFixed(1) + "%";
    $("#su-live-meter-track").setAttribute("aria-valuenow", meterPercent.toFixed(0));
    const statusNode = $("#su-live-status");
    statusNode.classList.toggle("is-idle", generating === 0 && !active);
    $("#su-live-status-text").textContent =
      generating > 0 ? (live.agent || "本机 Agent") + " 正在生成" : active ? "最近响应已完成" : "当前空闲";
    const currentStreak = streak(state.board).current;
    $("#su-live-sub").textContent = active
      ? "输出 Token / 秒 · 按最近响应统计"
      : "输出 Token / 秒 · 当前没有正在生成的会话";
    $("#su-live-input").textContent = formatRate(input);
    $("#su-live-total").textContent = formatRate(total);
    $("#su-live-peak").textContent = formatRate(peak);
    $("#su-live-streak").textContent = currentStreak + " 天";
    if (live.redline_tokens_per_second) setTitleRedline(live.redline_tokens_per_second);
    const titleThemeId = normalizeTitleTheme(live.title_theme_id);
    const titleLevel = titleLevelForSpeed(output, active);
    const orbIcon = $("#su-orb-title-icon");
    if (orbIcon) {
      const nextSig = titleThemeId + ":" + titleLevel;
      if (orbIcon.dataset.sig !== nextSig) {
        orbIcon.dataset.sig = nextSig;
        orbIcon.innerHTML = titleLevelSigilMarkup(titleThemeId, titleLevel, "su-orb-sigil");
        if (!reduceMotion) {
          orbIcon.classList.remove("is-level-shift");
          void orbIcon.offsetWidth;
          orbIcon.classList.add("is-level-shift");
        }
      }
      orbIcon.classList.toggle("is-active", active && titleLevel >= 1);
    }
    $("#su-live-title").textContent = live.title || "待机";
    $("#su-title-button").title = (live.title || "待机") + " · " +
      (live.title_theme || "速度称号") + " · 点击更换";
  }

  function renderHeatmap() {
    const grid = $("#su-heat-grid");
    const history = Array.isArray(state.board.history) ? state.board.history : [];
    const byDay = new Map(history.map((item) => [item.day, item]));
    const thresholds = tokenHeatThresholds(history.map((item) => item.tokens));
    const today = state.board.day || beijingToday();
    const { columns } = heatmapCalendar(today, 26);
    const monthLabels = [];
    let previousMonth = "";
    columns.forEach((days, week) => {
      const weekDay = days[0];
      const month = weekDay.slice(0, 7);
      if (month !== previousMonth) {
        monthLabels.push({ week, label: Number(month.slice(5, 7)) + " 月" });
        previousMonth = month;
      }
    });
    $("#su-heat-months").innerHTML = monthLabels.map((item, index) => {
      const span = Math.max(1, (monthLabels[index + 1]?.week ?? 26) - item.week);
      return '<span style="grid-column:' + (item.week + 1) + ' / span ' + span + '">' +
        text(item.label) + "</span>";
    }).join("");
    grid.replaceChildren();
    let lastCell = null;
    let selectedItem = null;
    // 同一张热力图的所有日期共用三个处理函数，避免每轮重建近 900 个闭包。
    function previewHeatDay(event) {
      const day = event.currentTarget.dataset.day;
      const item = byDay.get(day) || { day };
      renderHeatDetail(item, true);
    }
    function restoreHeatDay() {
      if (selectedItem) renderHeatDetail(selectedItem);
    }
    function selectHeatDay(event) {
      const cell = event.currentTarget;
      $$(".su-heat-cell.is-selected").forEach(node => node.classList.remove("is-selected"));
      cell.classList.add("is-selected");
      const day = cell.dataset.day;
      selectedItem = byDay.get(day) || { day };
      state.selectedHeat = day;
      renderHeatDetail(selectedItem);
    }
    columns.forEach((days, week) => {
      const column = document.createElement("div");
      column.className = "su-heat-col";
      days.forEach((day, weekday) => {
        const item = byDay.get(day) || { day, tokens: 0, output_tokens: 0, speed_samples: 0 };
        const tokens = Number(item.tokens) || 0;
        const future = day > today;
        const level = tokenHeatLevel(tokens, thresholds);
        const cell = document.createElement("button");
        cell.type = "button";
        cell.className = "su-heat-cell" + (day === today ? " is-today" : "") + (future ? " is-future" : "");
        cell.disabled = future;
        cell.dataset.level = String(level);
        cell.dataset.day = day;
        cell.style.setProperty("--cell-order", String(week * 7 + weekday));
        cell.title = day + " · " + tokenText(tokens);
        cell.setAttribute("aria-label", future ? day + "，未来日期" : day + "，消耗 " + tokenText(tokens));
        if (!future) {
          cell.addEventListener("mouseenter", previewHeatDay);
          cell.addEventListener("focus", previewHeatDay);
          cell.addEventListener("mouseleave", restoreHeatDay);
          cell.addEventListener("blur", restoreHeatDay);
          cell.addEventListener("click", selectHeatDay);
        }
        column.appendChild(cell);
        if (day <= today) lastCell = { cell, item };
      });
      grid.appendChild(column);
    });
    if (lastCell) {
      lastCell.cell.classList.add("is-selected");
      selectedItem = lastCell.item;
      state.selectedHeat = lastCell.item.day;
      renderHeatDetail(selectedItem);
    }
  }

  function renderHeatDetail(item, preview = false) {
    const tokens = Number(item?.tokens) || 0;
    const output = Number(item?.output_tokens) || 0;
    const input = Math.max(0, tokens - output);
    const calls = Number(item?.speed_samples) || 0;
    const peak = validMeasuredRate(item?.peak_speed);
    const detail = $("#su-heat-detail");
    detail.classList.toggle("is-preview", preview);
    detail.innerHTML = '<span class="su-detail-date">' +
      (preview ? "预览 · " : "") + text(item?.day || "暂无记录") + '</span>' +
      '<div class="su-detail-metrics"><span>总消耗 <b>' + tokenText(tokens) + '</b></span>' +
      '<span>输入/输出 <b>' + tokenText(input) + ' / ' + tokenText(output) + '</b></span>' +
      '<span>' + (calls ? calls + ' 次有效样本' : '暂无有效样本') + ' · 峰值 <b>' +
      (peak ? formatRate(peak) + ' tok/s' : '—') + '</b></span></div>';
  }

  let rankPool;
  function rankSource(boardName) {
    rankPool ??= buildMockRankPool(MOCK_RANK_POOL_SIZE);
    const progress = beijingDayProgress();
    if (boardName === "s-daily") {
      const local = validMeasuredRate(state.live?.output_tokens_per_second) ||
        validMeasuredRate(summarize(state.board, "7d").peak) || 150;
      const rows = rankPool.map(({ name, note: detail }) => ({
        name,
        tag: rankTitleFor(11, boardName),
        detail: "今日 " + Math.max(1, Math.round((24 +
          seededRankNoise(state.board.day + "|" + name + "|speed-samples") * 180) * (.15 + progress * .85))) +
          " 次测速 · " + detail,
        value: mockRankValue(boardName, state.board.day, name, progress),
        extra: rankTitleFor(11, boardName),
        isMock: true,
      }));
      rows.push({
        name: "你", tag: "速度玩家", detail: "实时输出速度 · 本机实测",
        value: local, extra: "", isMock: false, me: true,
      });
      return rows.sort((left, right) => right.value - left.value);
    }
    const local = summarize(state.board, boardName === "q-total" ? "all" : "day").tokens;
    const offBoardTag = rankTitleFor(11, boardName);
    const rows = rankPool.map(({ name, note: detail }) => ({
      name,
      tag: offBoardTag,
      detail: boardName === "q-total"
        ? "累计活跃 " + (12 + Math.round(seededRankNoise(name + "|days") * 120)) + " 天 · " + detail
        : "今日 " + Math.max(1, Math.round((40 +
          seededRankNoise(state.board.day + "|" + name + "|calls") * 260) * (.15 + progress * .85))) +
          " 次调用 · " + detail,
      value: mockRankValue(boardName, state.board.day, name, progress),
      extra: offBoardTag,
      isMock: true,
    }));
    rows.push({
      name: "你", tag: "实力选手",
      detail: boardName === "q-total" ? "累计 Token · 本机实测" : "今日 Token · 本机实测",
      value: local, extra: "", isMock: false, me: true,
    });
    return rows.sort((left, right) => right.value - left.value);
  }

  function rankRowMarkup(row, rank, boardName = "q-daily", topValue = 1, compact = false) {
    const value = row.isSpeed ? formatRate(row.value) + " tok/s" : tokenText(row.value);
    const ratio = topValue > 0 ? Math.max(4, Math.min(100, row.value / topValue * 100)) : 0;
    const rankClass = rank === 1 ? " is-rank-first" : rank === 2 ? " is-rank-second" :
      rank === 3 ? " is-rank-third" : "";
    const subtitle = compact ? row.tag + " · " + row.detail : row.detail;
    const badge = rankTitleFor(rank, boardName);
    const badgeClass = rankBadgeTierClass(rank, !!row.me);
    const classes = ["su-rank-row"];
    if (rankClass) classes.push(rankClass.trim());
    if (rank <= 3) classes.push("is-top");
    if (compact) classes.push("is-compact");
    if (row.me) classes.push("is-me");
    const meTag = row.me ? '<i class="su-rank-me-tag">我</i>' : "";
    return '<div class="' + classes.join(" ") + '" role="row" aria-label="第 ' + rank + ' 名，' +
      text(row.name) + '，' + text(badge) + '，' + value + '" aria-rowindex="' + (rank + 1) + '" data-rank-row' +
      ' style="--rank-order:' + Math.min(9, Math.max(0, rank - 1)) + '">' +
      '<span class="su-rank-number' + (rank <= 3 ? " is-top" : "") + '" role="cell">' + rank + '</span>' +
      '<span class="su-rank-main" role="cell">' + popAvatarMarkup(row.name, rank) +
      '<span class="su-rank-copy"><b>' + text(row.name) + meTag + '</b><small>' +
      text(subtitle) + '</small></span></span>' +
      '<span class="su-rank-badgecol" role="cell"><em class="' + badgeClass + '">' + text(badge) + '</em></span>' +
      '<span class="su-rank-right" role="cell"><b>' + value + '</b>' +
      '<span class="su-rank-meter" aria-label="相对榜首比例"><i style="width:' + ratio.toFixed(1) + '%"></i></span></span>' +
      '<span class="su-rank-source" role="cell"><em class="' + (row.isMock ? "is-mock" : "is-real") + '">' +
      (row.isMock ? "模拟对手" : "真实采集") + '</em></span></div>';
  }

  function renderRanks() {
    const currentBoard = state.modalBoard;
    const isSpeed = currentBoard === "s-daily";
    const rows = rankSource(currentBoard).map((row) => ({ ...row, isSpeed }));
    const me = rows.find((row) => row.me);
    const myRank = Math.max(1, rows.indexOf(me) + 1);
    const myTitle = rankTitleFor(myRank, currentBoard);
    const myTierClass = rankBadgeTierClass(myRank, true);
    const myValue = me ? (isSpeed ? formatRate(me.value) + " tok/s" : tokenText(me.value)) : "—";
    const topValue = rows.length ? Math.max(1, Number(rows[0].value) || 0) : 1;
    const topPct = me && topValue > 0 ? Math.min(100, Math.round(me.value / topValue * 100)) : 0;
    const boardLabel = isSpeed ? "实时生成速度" : currentBoard === "q-total" ? "累计 Token" : "今日 Token";
    $("#su-rank-banner").innerHTML =
      '<div class="su-rank-banner-id">' +
        popAvatarMarkup("你", myRank) +
        '<span class="su-rank-badge">#' + myRank + '</span>' +
      '</div>' +
      '<div class="su-rank-banner-copy">' +
        '<div class="su-rank-banner-title"><strong>你</strong><em class="su-rank-banner-ranktitle ' + myTierClass + '">' + text(myTitle) + '</em></div>' +
        '<small>' + text(boardLabel) + ' · 达榜首 ' + topPct + '% · 你的成绩为真实采集，其他参与者为模拟数据 · 共 ' + rows.length + ' 人</small>' +
      '</div>' +
      '<div class="su-rank-banner-score"><b>' + myValue + '</b><small>我的成绩</small></div>';
    const shown = state.modalScope === "top10" ? rows.slice(0, 10) : rows.slice(0, 100);
    const list = $("#su-modal-rank-list");
    $("#su-rank-table").setAttribute("aria-rowcount", String(shown.length));
    $("#su-rank-table").setAttribute("aria-colcount", "5");
    list.setAttribute("aria-label",
      currentBoard === "s-daily" ? "峰值速度日榜" :
        currentBoard === "q-total" ? "额度总榜" : "额度日榜");
    const listNode = $("#su-modal-rank-list");
    listNode.classList.toggle("is-live-update", state.rankRenderedCount > 0);
    listNode.innerHTML = shown.map((item, index) =>
      rankRowMarkup(item, index + 1, currentBoard, topValue)).join("") ||
      '<div class="su-empty" role="row">暂无本机排行数据</div>';
    state.rankRenderedAt = Date.now();
    state.rankRenderedCount += 1;
    $$("#su-modal-rank-seg button").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.modalRank === state.modalBoard));
    });
    $$("#su-modal-scope button").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.scope === state.modalScope));
    });
  }

  function logRows() {
    return sourceRows(state.live);
  }

  function renderLogs(force = false) {
    const rows = logRows();
    const signature = rows.map((row) => [
      row.time, row.icon, row.name, row.action, row.model,
      row.input, row.output, row.total, row.speed,
    ].join("\u0000")).join("\u0001");
    if (!force && state.logSignature === signature) return;
    state.logSignature = signature;
    const visible = rows.filter((row) => state.logFilter === "all" ? true :
      state.logFilter === "fast" ? Number(row.speed) >= 100 :
      state.logFilter === "active" ? Number(row.input) + Number(row.output) > 0 : true);
    $("#su-log-summary").innerHTML =
      '<div><span>活跃接入工具</span><b>' + rows.length + ' 个来源</b></div>' +
      '<div><span>平均输出速度</span><b>' + formatRate(rows.reduce((total, row) => total + Number(row.speed || 0), 0) / Math.max(1, rows.length)) + ' tok/s</b></div>' +
      '<div><span>最高单次峰值</span><b>' + formatRate(Math.max(0, ...rows.map((row) => Number(row.speed || 0)))) + ' tok/s</b></div>' +
      '<div><span>今日总量</span><b>' + tokenText(rows.reduce((total, row) => total + row.total, 0)) + '</b></div>';
    $("#su-source-rows").innerHTML = visible.map((row) => {
      const input = Number(row.input) || 0;
      const output = Number(row.output) || 0;
      const speed = Number(row.speed) || 0;
      return '<tr><td>' + text(row.time) + '</td><td><div class="su-source-cell"><span>' +
        text(row.icon) + '</span><div><b>' + text(row.name) + '</b><small>' + text(row.action) +
        '</small></div></div></td><td><code>' + text(row.model) + '</code></td><td class="is-num">' +
        tokenText(input) + ' / ' + tokenText(output) + '</td><td class="is-num">' + text(row.ttft) +
        '</td><td class="is-num"><b>' + formatRate(speed) + ' tok/s</b><i class="su-speed-bar"><span style="width:' +
        Math.min(100, speed / 1.5) + '%"></span></i></td><td class="is-num">' +
        tokenText(row.total) + '</td></tr>';
    }).join("") || '<tr><td colspan="7" class="su-empty">暂无本机实时来源</td></tr>';
    $$("#su-log-filter button").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.logFilter === state.logFilter));
    });
  }

  function renderAll() {
    $("#su-demo-note").hidden = true;
    $("#su-demo-note").textContent = "";
    renderLive();
    renderKpis();
    renderModels(true);
    renderChart();
    renderHeatmap();
    if ($("#su-rank-dialog").open) renderRanks();
    if ($("#su-source-dialog").open) renderLogs(true);
  }

  $("#su-range").addEventListener("click", function (event) {
    const button = event.target.closest("[data-period]");
    if (!button) return;
    state.period = button.dataset.period;
    $$("#su-range button").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
    renderKpis();
  });
  $("#su-chart-range").addEventListener("click", function (event) {
    const button = event.target.closest("[data-chart-period]");
    if (!button) return;
    state.chartPeriod = button.dataset.chartPeriod;
    $$("#su-chart-range button").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
    renderChart();
  });
  $("#su-unit-system").addEventListener("click", function (event) {
    const button = event.target.closest("[data-unit-system]");
    if (!button) return;
    state.unitSystem = button.dataset.unitSystem;
    $$("#su-unit-system button").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
    renderAll();
  });
  $("#su-modal-rank-seg").addEventListener("click", function (event) {
    const button = event.target.closest("[data-modal-rank]");
    if (!button) return;
    state.modalBoard = button.dataset.modalRank;
    renderRanks();
  });
  $("#su-modal-scope").addEventListener("click", function (event) {
    const button = event.target.closest("[data-scope]");
    if (!button) return;
    state.modalScope = button.dataset.scope;
    renderRanks();
  });
  $("#su-log-filter").addEventListener("click", function (event) {
    const button = event.target.closest("[data-log-filter]");
    if (!button) return;
    state.logFilter = button.dataset.logFilter;
    renderLogs(true);
  });
  $("#su-open-ranks").addEventListener("click", function () {
    renderRanks();
    $("#su-rank-dialog").showModal();
  });
  $("#su-rank-dialog").addEventListener("close", function () {
    if (this.open) return;
    $("#su-modal-rank-list").replaceChildren();
    $("#su-rank-banner").replaceChildren();
    rankPool = null;
    state.rankRenderedCount = 0;
  });
  $("#su-source-dialog").addEventListener("close", function () {
    if (this.open) return;
    $("#su-source-rows").replaceChildren();
    $("#su-log-summary").replaceChildren();
    state.logSignature = "";
  });
  $("#su-open-sources").addEventListener("click", function () { renderLogs(true); $("#su-source-dialog").showModal(); });
  $("#su-title-button").addEventListener("click", function () {
    if (typeof options.onOpenTitle === "function") options.onOpenTitle();
  });
  $$("[data-su-close]").forEach((button) => {
    button.addEventListener("click", () => $("#" + button.dataset.suClose).close());
  });
  $$(".su-dialog").forEach((dialog) => {
    dialog.addEventListener("click", function (event) {
      if (event.target === dialog) dialog.close();
    });
  });

  const view = {
    setEnabled(enabled) {
      orb?.setEnabled(enabled);
    },
    dispose() {
      themeObserver?.disconnect();
      orb?.destroy();
      clearTimeout(pulseTimer);
      return Object.fromEntries(preferences.map(name => [name, state[name]]));
    },
    setLive(snapshot) {
      const next = snapshot || {};
      if (orb) {
        orb.setState({ value: next.output_tokens_per_second, redline: next.redline_tokens_per_second });
        if (state.live && next.peak_seq > state.live.peak_seq) orb.peak();
      }
      state.live = next;
      const nextState = [
        next.active ? "active" : "idle",
        Number(next.generating_agents) || 0,
        String(next.agent || ""),
      ].join("|");
      const now = Date.now();
      if (!state.liveRenderedAt || nextState !== state.liveState || now - state.liveRenderedAt >= LIVE_REFRESH_MS) {
        renderLive();
        state.liveRenderedAt = now;
        state.liveState = nextState;
      }
      renderModels(false);
      if ($("#su-rank-dialog").open && now - state.rankRenderedAt >= 5000) {
        renderRanks();
      }
      if ($("#su-source-dialog").open) renderLogs(false);
    },
    setBoard(board, meta = {}) {
      const usable = board && Array.isArray(board.history) &&
        board.history.some((item) => Number(item.tokens) > 0);
      state.board = usable ? board : emptyBoard(board?.day || beijingToday());
      state.mock = false;
      renderAll();
    },
    setError() {
      state.board = emptyBoard();
      state.mock = false;
      renderAll();
    },
    pulse(strength = .6) {
      orb?.pulse(strength);
      const ring = $("#su-live-shockwave");
      if (!ring || (window.matchMedia &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
      const strip = root.querySelector(".su-v3-live-card");
      ring.style.setProperty("--su-wave-strength", String(Math.max(.3, Math.min(1, strength))));
      ring.classList.remove("is-active");
      strip.classList.remove("is-pulsing");
      void ring.offsetWidth;
      ring.classList.add("is-active");
      strip.classList.add("is-pulsing");
      clearTimeout(pulseTimer);
      pulseTimer = window.setTimeout(function () { strip.classList.remove("is-pulsing"); }, 760);
    },
  };
  renderAll();
  return view;
}
