import { POKEMON_CATALOG, pokemonById } from "./pokemon-art.js";
import { kindLabel } from "./free-tokens.js";

const extraPets = new Map([
  ["gengar", "耿鬼"], ["eevee", "伊布"], ["snorlax", "卡比兽"], ["dragonite", "快龙"],
  ["jessie", "武藏"], ["james", "小次郎"], ["meowth", "喵喵"],
]);
const extraPetSprites = new Map([
  ["gengar", "gengar.png"], ["eevee", "eevee.png"], ["snorlax", "snorlax.png"],
  ["dragonite", "dragonite.png"], ["jessie", "jessie.svg"], ["james", "james.svg"],
  ["meowth", "meowth.png"],
]);
const legacyPets = new Set(["bulbasaur", "charmander", "squirtle", "pikachu"]);
const numbers = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const rateNumbers = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 });
const money = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" });
const dateFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
});
export const tierNames = ["普通", "稀有", "史诗", "传说", "钻石"];

function text(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

export function amountText(cents) {
  return cents == null ? "—" : money.format(cents / 100);
}

export function formatTokenTotal(value) {
  const number = Math.max(0, Number(value) || 0);
  if (number >= 100000000) {
    return numbers.format(number / 100000000) + " 亿 Token";
  }
  if (number >= 10000) {
    return numbers.format(number / 10000) + " 万 Token";
  }
  return numbers.format(number) + " Token";
}

export function quotaDate(value) {
  const date = Date.parse(value);
  return Number.isFinite(date) ? dateFormat.format(date) : "";
}

function asset(name, className) {
  return `<img class="${className}" src="./assets/quota-badges/${text(name)}.svg" alt="" draggable="false" loading="lazy">`;
}

function petName(id) {
  return pokemonById(id)?.name || extraPets.get(id) || "";
}

function petArt(id, unlocked) {
  const pet = pokemonById(id);
  const sprite = pet?.stages[0].sprite || extraPetSprites.get(id);
  if (!sprite) return '<span class="ft-art-missing">立绘未载入</span>';
  return `<img class="ft-pet-sprite${unlocked ? "" : " is-locked"}" src="./assets/pokemon/${sprite}" alt=""
    draggable="false" loading="lazy">`;
}

export function gymPaths(gym, collection) {
  return [
    { id: "claims", label: "领取额度", value: collection.distinct_claims, target: gym.claims, unit: "项" },
    { id: "tokens", label: "累计消耗", value: collection.stats.tokens_all, target: gym.tokens, unit: "Token" },
    { id: "speed", label: "最佳有效日速度", value: collection.stats.speed_best, target: gym.speed, unit: "tok/s" },
  ].map((path) => ({
    ...path,
    progress: path.value == null ? null : Math.min(100, Math.floor(path.value * 100 / path.target)),
  }));
}

function pathMarkup(path) {
  const formatValue = path.unit === "tok/s" ? rateNumbers : numbers;
  const reading = path.value == null
    ? "数据不足"
    : `${formatValue.format(path.value)} / ${formatValue.format(path.target)} ${path.unit}`;
  return `<div class="ft-path"><span>${path.label}</span><strong>${reading}</strong>${path.progress == null ? "" :
    `<progress max="100" value="${path.progress}" aria-label="${path.label}"></progress>`}</div>`;
}

function gymCard(gym, collection) {
  const earned = Boolean(gym.earned_at);
  const paths = gymPaths(gym, collection);
  const known = paths.filter((path) => path.progress != null);
  const best = known.reduce((closest, path) => !closest || path.progress > closest.progress ? path : closest, null);
  const progress = earned ? 100 : best?.progress ?? 0;
  const requirements = [
    ["领取", gym.claims, "项"],
    ["累计消耗", gym.tokens, "Token"],
    ["日速度", gym.speed, "tok/s"],
  ];
  return `<button class="ft-gym-card${earned ? " earned" : ""}" type="button" data-ft-gym="${text(gym.id)}">
    <span class="ft-gym-heading"><strong>${text(gym.name)}</strong>
      <span class="ft-card-status${earned ? " earned" : ""}">${earned ? "已解锁" : best ? progress + "%" : "数据不足"}</span></span>
    <span class="ft-gym-art">
      <span>${asset(gym.id + (earned ? "" : "-locked"), "ft-gym-emblem")}</span>
      <span>${petArt(gym.pets[0], earned)}</span></span>
    <span class="ft-gym-pet-line"><strong class="ft-gym-pet-name">伙伴 ${text(petName(gym.pets[0]))}</strong>
      <small>${text(gym.description)}</small></span>
    <span class="ft-gym-progress">${earned ? "已取得馆徽" : best ? best.label + " · 最接近达成" : "等待读取进度"}</span>
    <progress max="100" value="${progress}" aria-label="${text(gym.name)}解锁进度"></progress>
    <span class="ft-route-labels">${paths.map((path, index) => {
      const completed = path.progress === 100;
      return `<span class="${completed ? "earned" : ""}"><b>${completed ? "✓ " : "○ "}${requirements[index][0]}</b>
        <small>≥ ${(requirements[index][2] === "tok/s" ? rateNumbers : numbers).format(requirements[index][1])}
          ${requirements[index][2]}</small></span>`;
    }).join("")}</span>
  </button>`;
}

function secretCard(gym) {
  const earned = Boolean(gym.earned_at);
  return `<button class="ft-secret-card" type="button" data-ft-gym="${text(gym.id)}">
    ${asset(gym.id + (earned ? "" : "-locked"), "ft-gym-emblem")}
    <span class="ft-secret-copy"><strong>${earned ? text(gym.name) : "隐藏彩蛋馆"}</strong>
    <small>伙伴 ${gym.pets.map(petName).map(text).join("、")}</small>
    <small>${earned ? "已解锁" : "八座常规道馆全部解锁后自动开启"}</small></span>
    <span class="ft-secret-pets">${gym.pets.map((id) => petArt(id, earned)).join("")}</span>
  </button>`;
}

function badgeCatalog(gyms, secrets) {
  const gymMedals = [...gyms, ...secrets].map((gym) =>
    `<div class="ft-medal-item">${asset(gym.id, "ft-gym-emblem")}
      <span><strong>${text(gym.name)}</strong><small>${text(gym.description)}</small></span></div>`).join("");
  const tiers = [
    ["普通", "首次点亮", "一次性 <¥10 · 连续 <2 天"],
    ["稀有", "稳定领取", "≥¥10 · 连续 ≥2 天 · 月 ≥1"],
    ["史诗", "持续投入", "≥¥15 · 连续 ≥7 天 · 月 ≥2"],
    ["传说", "长期达成", "≥¥30 · 连续 ≥15 天 · 月 ≥3"],
    ["钻石", "单次高价值", "一次性额度 ≥¥100"],
  ].map(([name, summary, rule], index) =>
    `<div class="ft-tier-item">${asset("tier-" + index, "ft-tier-emblem")}
      <span><strong>${name}</strong><small>${summary}</small><em>${rule}</em></span></div>`).join("");
  return `<section class="ft-badge-system" aria-labelledby="ft-badge-system-title">
    <div class="ft-section-head"><div><h2 id="ft-badge-system-title">徽章体系</h2>
      <p>道馆徽章代表伙伴权益，领取徽章记录每项活动成果。</p></div></div>
    <div class="ft-badge-family"><div><h3>道馆徽章 · 10 枚</h3><p>八座常规馆 + 两座隐藏馆，材质与身份色各不相同。</p></div>
      <div class="ft-medal-row">${gymMedals}</div></div>
    <div class="ft-badge-family"><div><h3>领取徽章 · 5 档</h3><p>活动确认领取后点亮，按金额或连续周期升级。</p></div>
      <div class="ft-tier-row">${tiers}</div></div>
  </section>`;
}

export function collectionMarkup(collection, selected) {
  const gyms = collection.gyms.filter((gym) => gym.claims);
  const secrets = collection.gyms.filter((gym) => !gym.claims);
  const unlocked = new Set(legacyPets);
  for (const gym of collection.gyms) {
    if (gym.earned_at) gym.pets.forEach((id) => unlocked.add(id));
  }
  const regular = gyms.flatMap((gym) => gym.pets);
  const hidden = secrets.flatMap((gym) => gym.pets);
  const all = [...regular, ...hidden];
  const activeBadges = collection.badges.filter((badge) => !badge.archived);
  const lit = activeBadges.filter((badge) => badge.obtained_at).length;
  const hiddenEarned = secrets.filter((gym) => gym.earned_at).length;
  return {
    overview: `<section class="ft-deck-overview">
      <div><h2>道馆与伙伴</h2><p>每座道馆对应一位伙伴。领取不同活动、累计真实 Token 消耗、
        历史最佳有效日速度，只要任一达到馆卡门槛，就永久解锁馆徽与伙伴权益。</p></div>
      <dl>
        <div><dt>常规道馆</dt><dd>${collection.regular_earned}<small> / ${gyms.length}</small></dd></div>
        <div><dt>伙伴图鉴</dt><dd>${unlocked.size}<small> / ${all.length}</small></dd></div>
        <div><dt>领取徽章</dt><dd>${lit}<small> / ${activeBadges.length}</small></dd></div>
      </dl>
      <button type="button" class="btn ghost" data-ft-gym-rules>解锁规则</button>
    </section>`,
    gyms: `<div class="ft-section-head"><div><h2>常规道馆</h2>
        <p>卡片直接列出伙伴与三条门槛；符号表示当前已达成，点击可查看实际进度。</p></div>
        <span class="pill">${collection.regular_earned} / ${gyms.length}</span></div>
      <div class="ft-gym-grid">${gyms.map((gym) => gymCard(gym, collection)).join("")}</div>
      <div class="ft-section-head"><div><h2>隐藏彩蛋馆</h2><p>没有额外门槛；八座常规道馆全部解锁后，
        武藏与小次郎、喵喵会一起加入图鉴。</p></div>
        <span class="pill">${hiddenEarned} / ${secrets.length}</span></div>
      <div class="ft-secret-grid">${secrets.map(secretCard).join("")}</div>
      ${badgeCatalog(gyms, secrets)}`,
    pets: `<div class="ft-section-head"><h2>伙伴图鉴</h2><span class="pill">${unlocked.size} / ${all.length}</span></div>
      <div class="ft-pet-grid">${all.map((id) => {
        const owned = unlocked.has(id);
        const hiddenIdentity = hidden.includes(id) && !owned;
        return `<button class="ft-pet-card${selected === id ? " is-selected" : ""}" type="button" data-ft-pet="${text(id)}">
          <span class="ft-pet-area${owned ? "" : " is-locked"}">${hiddenIdentity ? '<span class="ft-art-missing">等待揭晓</span>' : petArt(id, owned)}</span>
          <strong>${hiddenIdentity ? "神秘伙伴" : text(petName(id))}</strong>
          <small>${selected === id ? "当前伙伴" : owned ? pokemonById(id) ? "可选择" : "图鉴已载入" : "未解锁"}</small>
        </button>`;
      }).join("")}</div>
      ${secrets.every((gym) => gym.earned_at) ? '<button type="button" class="btn ghost ft-reveal" data-ft-rocket>查看火箭队组合</button>' : ""}`,
  };
}

export function gymDetail(gym, collection) {
  const earned = Boolean(gym.earned_at);
  if (!gym.claims && !earned) {
    return `<p>${collection.regular_earned} / 8 座常规道馆已解锁。完成八馆后自动开启。</p>`;
  }
  return `<div class="ft-gym-art ft-dialog-art">
      ${asset(gym.id + (earned ? "" : "-locked"), "ft-gym-emblem")}
      ${gym.pets.map((id) => petArt(id, earned)).join("")}</div>
    <p>${gym.pets.map(petName).map(text).join("、")}${earned ? " · 道馆已解锁"
      : gym.pets.some((id) => legacyPets.has(id)) ? " · 已拥有伙伴，馆徽待解锁" : " · 任一路径达标即可解锁"}</p>
    ${gym.claims ? gymPaths(gym, collection).map(pathMarkup).join("") : ""}
    ${earned ? `<p>获得时间 ${quotaDate(gym.earned_at)}${gym.path === "gyms" ? " · 八座常规道馆均已解锁" :
      ` · ${gymPaths(gym, collection).find((path) => path.id === gym.path)?.label || ""} ${numbers.format(gym.evidence)}`}</p>` : ""}`;
}

export function gymRulebook(collection) {
  const gyms = collection?.gyms || [];
  return `<p class="ft-rule-intro">每座常规道馆有三个独立条件。领取、消耗、速度三项中，
    任意一项达到门槛就会解锁该馆和对应伙伴；三种条件不叠加，也没有先后顺序。</p>
    <div class="ft-rule-table" role="table" aria-label="道馆解锁条件">
      <div class="ft-rule-row ft-rule-head" role="row">
        <span role="columnheader">道馆 / 伙伴</span><span role="columnheader">领取</span>
        <span role="columnheader">累计消耗</span><span role="columnheader">日速度</span>
      </div>
      ${gyms.filter((gym) => gym.claims).map((gym) => `<div class="ft-rule-row" role="row">
        <span role="cell"><strong>${text(gym.name)}</strong><small>${text(petName(gym.pets[0]))} · ${text(gym.description)}</small></span>
        <span role="cell">≥ ${numbers.format(gym.claims)} 项</span>
        <span role="cell">≥ ${numbers.format(gym.tokens)} Token</span>
        <span role="cell">≥ ${rateNumbers.format(gym.speed)} tok/s</span>
      </div>`).join("")}
    </div>
    <p class="ft-rule-note"><strong>隐藏馆：</strong>${gyms.filter((gym) => !gym.claims)
      .map((gym) => `${text(gym.name)}（${gym.pets.map(petName).map(text).join("、")}）`)
      .join("、")}。没有额外任务，八座常规道馆全部解锁后自动开启。</p>`;
}

export function petDetail(id, collection, selected) {
  const builtIn = Boolean(pokemonById(id));
  const gym = collection.gyms.find((item) => item.pets.includes(id));
  const earned = legacyPets.has(id) || Boolean(gym?.earned_at);
  if (!earned && !gym?.claims) return { title: "神秘伙伴", body: "<p>完成八座常规道馆后揭晓。</p>" };
  const status = selected === id ? "当前使用中" : earned
    ? builtIn ? "已解锁，可设为桌面伙伴" : "已解锁 · 图鉴立绘已载入，桌面模型待提供"
    : `解锁${gym?.name || ""}后可获得`;
  return {
    title: petName(id),
    body: `<div class="ft-pet-area ft-dialog-art${earned ? "" : " is-locked"}">${petArt(id, earned)}</div><p>${text(status)}</p>`,
    selectable: builtIn && earned && selected !== id,
  };
}

export function badgeMarkup(badges, filter, query) {
  const term = query.trim().toLowerCase();
  const visible = badges.filter((badge) => {
    if (filter === "earned" && !badge.obtained_at || filter === "locked" && badge.obtained_at ||
        filter === "archived" && !badge.archived) return false;
    return !term || [badge.provider, badge.title, kindLabel(badge.kind)].join(" ").toLowerCase().includes(term);
  });
  if (!visible.length) return '<p class="ft-empty">没有匹配的领取徽章</p>';
  return visible.map((badge) => {
    const earned = Boolean(badge.obtained_at);
    return `<button type="button" class="ft-badge-card${earned ? "" : " is-locked"}" data-ft-badge="${text(badge.id)}">
      ${asset("tier-" + badge.level, "ft-tier-emblem")}
      <span><strong>${text(badge.title)}</strong><small>${text(badge.provider)} · ${text(kindLabel(badge.kind))}</small>
      <small>${earned ? tierNames[badge.level] : "未点亮"}${badge.archived ? " · 历史" : ""}</small></span>
      ${earned ? `<progress max="1" value="${badge.progress}" aria-label="等级进度"></progress>` : ""}
    </button>`;
  }).join("");
}

export function badgeDetail(badge) {
  if (!badge) return "";
  const earned = Boolean(badge.obtained_at);
  const next = badge.gap == null ? "" : badge.kind === "daily" ? `还差 ${badge.gap} 天达到${tierNames[badge.level + 1]}` :
    badge.kind === "monthly" ? `还差 ${badge.gap} 个有效周期达到${tierNames[badge.level + 1]}` :
    `与${tierNames[badge.level + 1]}的价值门槛相差 ${numbers.format(badge.gap)} 元`;
  return `<div class="ft-badge-detail${earned ? "" : " is-locked"}">${asset("tier-" + badge.level, "ft-tier-emblem")}
    <div><strong>${earned ? tierNames[badge.level] : "徽章未点亮"}</strong>
    <p>${earned ? badge.verified ? "已核验" : "本地自报" : "确认领取后点亮"}${badge.archived ? " · 历史记录" : ""}</p></div></div>
    ${earned ? `<p>获得 ${quotaDate(badge.obtained_at)} · 最近领取 ${quotaDate(badge.last_claim_at)}</p>
      ${badge.last_quantity == null ? "" : `<p>最近到账 ${numbers.format(badge.last_quantity)} · ${text(badge.unit)}</p>`}
      ${badge.kind === "daily" ? `<p>当前连续 ${badge.current_streak || 0} 天 · 历史最长 ${badge.best_streak} 天</p>` : ""}
      ${badge.kind === "monthly" ? `<p>累计 ${badge.periods} 个有效周期</p>` : ""}
      ${badge.gap != null || badge.progress === 1 ?
        `<progress max="1" value="${badge.progress}" aria-label="等级进度"></progress><p>${next || "已达到最高档"}</p>` : ""}` : ""}`;
}

const boardLabels = {
  claim: ["免费额度领取", "我的核验领取", "只计供应商核验且可折算的真实到账。自报和缺少可靠折算的记录单独保留。"],
  tokens: ["Token 消耗", "我的 Token 消耗", "从本机采集已完成响应的归一化 Token。总榜覆盖范围取决于采集记录。"],
  speed: ["Token 峰值速度", "周期峰值速度", "按所选周期内每日有效峰值中的最高值排序。至少需要 3 个有效样本和 1,000 个输出 Token。"],
};

export function boardMethod(metric) {
  return boardLabels[metric][2];
}

function utcDate(value) {
  return new Date(value + "T00:00:00Z");
}

function dateKey(date) {
  return date.toISOString().slice(0, 10);
}

function shortDate(value) {
  const date = utcDate(value);
  return (date.getUTCMonth() + 1) + "/" + date.getUTCDate();
}

function historyRange(day, days) {
  const end = utcDate(day);
  const range = [];
  for (let offset = days - 1; offset >= 0; offset--) {
    const date = new Date(end);
    date.setUTCDate(end.getUTCDate() - offset);
    range.push(dateKey(date));
  }
  return range;
}

function historySpan(history, day, period) {
  if (period === "day") return 1;
  if (period === "7d") return 7;
  if (period === "30d") return 30;
  const days = (history || [])
    .filter((item) => item.day <= day)
    .map((item) => Date.parse(item.day + "T00:00:00Z"))
    .filter(Number.isFinite);
  if (!days.length) return 30;
  const end = utcDate(day);
  const earliest = new Date(Math.min(...days));
  return Math.max(1, Math.floor((end - earliest) / 86400000) + 1);
}

function rateBuckets(history, day, period) {
  const span = historySpan(history, day, period);
  const bucketDays = period === "30d" ? 2 : period === "all" ? Math.max(1, Math.ceil(span / 30)) : 1;
  const dates = historyRange(day, span);
  const byDay = new Map((history || []).map((item) => [item.day, item]));
  const buckets = [];
  for (let start = 0; start < dates.length; start += bucketDays) {
    const bucketDates = dates.slice(start, start + bucketDays);
    const items = bucketDates.map((date) => byDay.get(date)).filter(Boolean);
    const peakValues = items.map((item) => Number(item.peak_speed)).filter((value) => value > 0);
    const output = items.reduce((total, item) => total + (Number(item.output_tokens) || 0), 0);
    const generation = items.reduce((total, item) => total + (Number(item.generation_ms) || 0), 0);
    buckets.push({
      first: bucketDates[0],
      last: bucketDates[bucketDates.length - 1],
      label: bucketDays === 1 ? shortDate(bucketDates[0]) :
        shortDate(bucketDates[0]) + "–" + shortDate(bucketDates[bucketDates.length - 1]),
      peak: peakValues.length ? Math.max(...peakValues) : null,
      average: generation > 0 ? output * 1000 / generation : null,
      output,
      generation,
      items,
    });
  }
  return { span, bucketDays, buckets };
}

function niceRateAxis(maximum, ticks = 4) {
  if (!(maximum > 0)) return { max: 4, step: 1 };
  const target = maximum / ticks;
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const normalized = target / magnitude;
  const nice = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 :
    normalized <= 5 ? 5 : 10;
  const step = nice * magnitude;
  return { max: step * ticks, step };
}

function formatRateAxis(value) {
  if (value >= 1000000) return rateNumbers.format(Math.round(value / 1000000)) + "M";
  if (value >= 1000) return rateNumbers.format(Math.round(value / 1000)) + "k";
  return rateNumbers.format(Math.round(value));
}

function rateLineSegments(points, valueKey, xFor, yFor) {
  const segments = [];
  let current = [];
  for (const point of points) {
    if (point[valueKey] == null) {
      if (current.length) segments.push(current);
      current = [];
      continue;
    }
    current.push({
      x: xFor(point.index),
      y: yFor(point[valueKey]),
      value: point[valueKey],
      point,
    });
  }
  if (current.length) segments.push(current);
  return segments;
}

function rateChartMarkup(history, day, period) {
  const { span, bucketDays, buckets } = rateBuckets(history, day, period);
  const populated = buckets.filter((bucket) => bucket.peak != null || bucket.average != null);
  const peakValues = populated.map((bucket) => bucket.peak).filter((value) => value != null);
  const averageValues = populated.map((bucket) => bucket.average).filter((value) => value != null);
  const maxPeak = Math.max(0, ...peakValues);
  const maxAverage = Math.max(0, ...averageValues);
  const sortedPeaks = [...peakValues].sort((left, right) => left - right);
  const secondPeak = sortedPeaks.length > 1 ? sortedPeaks[sortedPeaks.length - 2] : 0;
  const outlier = maxPeak > Math.max(maxAverage * 4, secondPeak * 4, 1000);
  const ordinaryMax = Math.max(1, ...peakValues.filter((value) => value !== maxPeak), ...averageValues);
  const displayMax = outlier ? Math.max(maxAverage * 1.35, ordinaryMax * 1.25) : Math.max(maxPeak * 1.08, maxAverage * 1.08);
  const axis = niceRateAxis(displayMax);
  const width = 960;
  const height = 248;
  const left = 58;
  const right = 30;
  const top = 34;
  const bottom = 40;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const xFor = (index) => buckets.length === 1 ? left + plotWidth / 2 :
    left + index * plotWidth / Math.max(1, buckets.length - 1);
  const yFor = (value) => top + plotHeight - Math.min(axis.max, Math.max(0, value)) / axis.max * plotHeight;
  const points = buckets.map((bucket, index) => ({ ...bucket, index }));
  const peakSegments = rateLineSegments(points, "peak", xFor, yFor);
  const averageSegments = rateLineSegments(points, "average", xFor, yFor);
  const totalOutput = buckets.reduce((total, bucket) => total + bucket.output, 0);
  const totalGeneration = buckets.reduce((total, bucket) => total + bucket.generation, 0);
  const overallAverage = totalGeneration > 0 ? totalOutput * 1000 / totalGeneration : null;
  const grid = Array.from({ length: 5 }, (_, index) => {
    const ratio = index / 4;
    const value = axis.max * ratio;
    const y = top + plotHeight - ratio * plotHeight;
    return `<line class="ft-chart-gridline" x1="${left}" x2="${left + plotWidth}" y1="${y}" y2="${y}"></line>
      <text class="ft-chart-axis" x="${left - 10}" y="${y + 3.5}" text-anchor="end">${formatRateAxis(value)}</text>`;
  }).join("");
  const labelEvery = buckets.length <= 8 ? 1 : Math.ceil((buckets.length - 1) / 7);
  const xLabels = points.map((point, index) =>
    index % labelEvery === 0 || index === points.length - 1
      ? `<text class="ft-chart-axis ft-chart-x-label" x="${xFor(index)}" y="${height - 11}" text-anchor="middle">${point.label}</text>`
      : "").join("");
  const pathFor = (segment) => "M " + segment.map((point) =>
    point.x.toFixed(1) + " " + point.y.toFixed(1)).join(" L ");
  const areaFor = (segment) =>
    pathFor(segment) + " L " + segment[segment.length - 1].x.toFixed(1) + " " + (top + plotHeight) +
    " L " + segment[0].x.toFixed(1) + " " + (top + plotHeight) + " Z";
  const areas = peakSegments.map((segment) => `<path class="ft-chart-area" d="${areaFor(segment)}"></path>`).join("");
  const peakLines = peakSegments.map((segment) =>
    `<path class="ft-chart-line" d="${pathFor(segment)}"></path>`).join("");
  const averageLines = averageSegments.map((segment) =>
    `<path class="ft-chart-average-line" d="${pathFor(segment)}"></path>`).join("");
  const averageLine = overallAverage == null ? "" : (() => {
    const y = yFor(overallAverage);
    return `<line class="ft-chart-mean-line" x1="${left}" x2="${left + plotWidth}" y1="${y}" y2="${y}"></line>
      <text class="ft-chart-mean-label" x="${left + plotWidth - 2}" y="${Math.max(top + 10, y - 5)}" text-anchor="end">均值 ${rateNumbers.format(overallAverage)} tok/s</text>`;
  })();
  const dots = points.map((point) => {
    if (point.peak == null) return "";
    const x = xFor(point.index);
    const y = yFor(point.peak);
    return `<g class="ft-chart-point" tabindex="0" role="img"
        aria-label="${point.label}，峰值 ${rateNumbers.format(point.peak)} tok/s${point.average == null ? "" :
          "，加权均值 " + rateNumbers.format(point.average) + " tok/s"}">
      <circle cx="${x}" cy="${y}" r="9" class="ft-chart-hit"></circle>
      <circle cx="${x}" cy="${y}" r="3.6" class="ft-chart-dot"></circle>
      <title>${point.label} · 峰值 ${rateNumbers.format(point.peak)} tok/s${point.average == null ? "" :
        " · 加权均值 " + rateNumbers.format(point.average) + " tok/s"}</title>
    </g>`;
  }).join("");
  const peakPoint = points.find((point) => point.peak === maxPeak);
  let peakCallout = "";
  if (peakPoint) {
    const x = xFor(peakPoint.index);
    const y = yFor(peakPoint.peak);
    const label = `峰值 ${rateNumbers.format(peakPoint.peak)} tok/s${peakPoint.peak > axis.max ? " ↑" : ""}`;
    const boxWidth = Math.max(124, Math.min(206, label.length * 8.5 + 18));
    const boxX = Math.min(left + plotWidth - boxWidth, Math.max(left, x - boxWidth / 2));
    const boxY = Math.max(4, y - 34);
    peakCallout = `<line class="ft-chart-peak-guide" x1="${x}" x2="${x}" y1="${top}" y2="${top + plotHeight}"></line>
      <circle class="ft-chart-peak-ring" cx="${x}" cy="${y}" r="8"></circle>
      <circle class="ft-chart-peak-dot" cx="${x}" cy="${y}" r="4.5"></circle>
      <g class="ft-chart-peak-label">
        <rect x="${boxX}" y="${boxY}" width="${boxWidth}" height="22" rx="6"></rect>
        <text x="${boxX + boxWidth / 2}" y="${boxY + 14.5}" text-anchor="middle">${label}</text>
      </g>`;
  }
  const empty = populated.length ? "" :
    `<text class="ft-chart-empty" x="${left + plotWidth / 2}" y="${top + plotHeight / 2}" text-anchor="middle">暂无可绘制的有效速率样本</text>`;
  const rangeText = period === "day" ? "今日" : period === "7d" ? "近 7 天" :
    period === "all" ? "全部历史" : "近 30 天";
  const sampleText = bucketDays === 1
    ? `${span} 天 · 按日聚合 · 空白表示无有效样本`
    : `${span} 天 · 每 ${bucketDays} 天聚合 · 空白表示无有效样本`;
  const clippingNote = outlier ? " · 异常尖峰已标出，纵轴按主要区间缩放" : "";
  return `<div class="ft-rate-chart-wrap">
    <svg class="ft-rate-chart" viewBox="0 0 ${width} ${height}" role="img"
      aria-labelledby="ft-rate-chart-title ft-rate-chart-desc">
      <title id="ft-rate-chart-title">${rangeText} Token 输出峰值与加权均值</title>
      <desc id="ft-rate-chart-desc">主实线表示每个${bucketDays === 1 ? "自然日" : bucketDays + "天区间"}的最高有效速率，
        虚线表示同期按输出 Token 与生成时长计算的加权均值。</desc>
      <defs>
        <linearGradient id="ft-rate-gradient" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--accent)" stop-opacity=".22"></stop>
          <stop offset="100%" stop-color="var(--accent)" stop-opacity=".015"></stop>
        </linearGradient>
      </defs>
      ${grid}${areas}${averageLines}${peakLines}${averageLine}${dots}${peakCallout}${xLabels}${empty}
    </svg>
    <div class="ft-chart-foot">
      <div class="ft-chart-legend">
        <span><i class="is-peak-line"></i>分桶峰值</span>
        <span><i class="is-average-line"></i>加权均值</span>
        <span><i class="is-peak-dot"></i>周期峰值</span>
      </div>
      <span>${sampleText}${clippingNote}</span>
    </div>
  </div>`;
}

function consumptionChartMarkup(history, day) {
  const byDay = new Map((history || []).map((item) => [item.day, item]));
  const dates = historyRange(day, 14);
  const values = dates.map((date) => Math.max(0, Number(byDay.get(date)?.tokens) || 0));
  const max = Math.max(1, ...values);
  const columns = dates.map((date, index) => {
    const value = values[index];
    const height = value ? Math.max(5, Math.round(value / max * 100)) : 2;
    return `<span class="ft-consumption-day${date === day ? " is-today" : ""}">
      <span class="ft-consumption-bar" style="height:${height}%"
        title="${date} · ${formatTokenTotal(value)}"></span>
      <small>${shortDate(date)}</small></span>`;
  }).join("");
  return `<div class="ft-chart-summary"><span>近 14 天每日消耗</span>
      <strong>${formatTokenTotal(values[values.length - 1])}</strong></div>
    <div class="ft-consumption-bars" role="img" aria-label="近 14 天 Token 消耗柱状趋势">${columns}</div>`;
}

function percentile(values, ratio) {
  if (!values.length) return 0;
  const index = Math.min(values.length - 1, Math.max(0, Math.ceil(values.length * ratio) - 1));
  return values[index];
}

function heatLevel(value, thresholds) {
  if (!value) return 0;
  if (value >= thresholds[3]) return 4;
  if (value >= thresholds[2]) return 3;
  if (value >= thresholds[1]) return 2;
  return 1;
}

function heatmapMarkup(history, day) {
  const byDay = new Map((history || []).map((item) => [item.day, item]));
  const end = utcDate(day);
  const endOffset = (end.getUTCDay() + 6) % 7;
  end.setUTCDate(end.getUTCDate() + (6 - endOffset));
  const start = new Date(end);
  start.setUTCDate(end.getUTCDate() - 26 * 7 + 1);
  const startDate = dateKey(start);
  const endDate = dateKey(end);
  const positive = (history || [])
    .filter((item) => item.day >= startDate && item.day <= endDate)
    .map((item) => Number(item.tokens) || 0)
    .filter((value) => value > 0).sort((left, right) => left - right);
  const thresholds = [
    percentile(positive, .25),
    percentile(positive, .5),
    percentile(positive, .75),
    percentile(positive, .9),
  ];
  const weeks = [];
  let activeDays = 0;
  for (let week = 0; week < 26; week++) {
    const cells = [];
    for (let weekday = 0; weekday < 7; weekday++) {
      const date = new Date(start);
      date.setUTCDate(start.getUTCDate() + week * 7 + weekday);
      const key = dateKey(date);
      const value = Math.max(0, Number(byDay.get(key)?.tokens) || 0);
      if (value) activeDays++;
      const className = "ft-heat-cell" + (key === day ? " is-today" : "");
      cells.push(`<span class="${className}" data-level="${heatLevel(value, thresholds)}"
        title="${key} · ${formatTokenTotal(value)}" aria-label="${key}，${formatTokenTotal(value)}"></span>`);
    }
    weeks.push(`<span class="ft-heat-week">${cells.join("")}</span>`);
  }
  return `<div class="ft-chart-summary"><span>近 26 周</span><strong>${activeDays} 天有记录</strong></div>
    <div class="ft-heat-scroll"><div class="ft-heat-grid ft-heat-grid-fill" role="img"
      aria-label="近 26 周 Token 消耗热力图，颜色越深表示当日用量越高">${weeks.join("")}</div></div>
    <div class="ft-heat-foot"><span>26 周前</span>
      <span class="ft-heat-legend"><span>少</span><i data-level="0"></i><i data-level="1"></i>
        <i data-level="2"></i><i data-level="3"></i><i data-level="4"></i><span>多</span></span>
      <span>今日</span></div>`;
}

function speedStatsMarkup(items, summary) {
  const peak = items.reduce((best, item) =>
    !best || Number(item.peak_speed) > Number(best.peak_speed) ? item : best, null);
  const output = items.reduce((total, item) => total + (Number(item.output_tokens) || 0), 0) ||
    Number(summary?.output) || 0;
  const duration = items.reduce((total, item) => total + (Number(item.generation_ms) || 0), 0);
  const samples = items.reduce((total, item) => total + (Number(item.speed_samples) || 0), 0) ||
    Number(summary?.samples) || 0;
  const average = duration > 0 ? output * 1000 / duration : summary?.averageSpeed ?? null;
  const peakSpeed = Number(peak?.peak_speed) || Number(summary?.speedPeak) || null;
  return `<div class="ft-speed-stats">
    <div class="is-peak"><span>峰值速率 <em>PEAK</em></span><strong>${peakSpeed ? rateNumbers.format(peakSpeed) + " tok/s" : "—"}</strong>
      <small>${peak ? shortDate(peak.day) + " · 有效样本" : peakSpeed ? "周期最高有效峰值" : "暂无有效样本"}</small></div>
    <div><span>周期均值 <em>加权</em></span><strong>${average == null ? "—" : rateNumbers.format(average) + " tok/s"}</strong>
      <small>有效输出 ÷ 生成时长</small></div>
    <div><span>有效样本 <em>总计</em></span><strong>${numbers.format(samples)} 个</strong>
      <small>至少 3 个样本且 1,000 输出 Token</small></div>
    <div><span>输出 Token <em>周期</em></span><strong>${formatTokenTotal(output)}</strong>
      <small>参与速率计算的输出量</small></div>
  </div>`;
}

function speedHistoryMarkup(history, day, period, summary) {
  const byDay = new Map((history || []).map((item) => [item.day, item]));
  const items = historyRange(day, historySpan(history, day, period))
    .map((date) => byDay.get(date)).filter(Boolean);
  const rangeText = period === "day" ? "今日" : period === "7d" ? "近 7 天" :
    period === "all" ? "全部历史" : "近 30 天";
  const aggregation = period === "30d" ? "，每 2 天聚合" :
    period === "all" ? "，按约 30 个分段聚合" : "";
  return `<section class="ft-token-viz ft-speed-viz" aria-label="Token 峰值速度变化">
    <article class="ft-viz-panel"><header><h3>Token 速率统计与峰值趋势</h3>
      <p>${rangeText}${aggregation} · 实线为分桶峰值，虚线为同期加权均值</p></header>
      ${speedStatsMarkup(items, summary)}${rateChartMarkup(history, day, period)}</article>
  </section>`;
}

function consumptionHistoryMarkup(history, day, chartMode) {
  const heat = chartMode !== "bars";
  return `<section class="ft-token-viz ft-consumption-viz" aria-label="Token 消耗趋势与热力图">
    <article class="ft-viz-panel">
      <header class="ft-viz-panel-head"><div><h3>活跃热力图与每日趋势</h3>
        <p>${heat ? "近 26 周 Token 消耗密度" : "近 14 天每日输入与输出总量"}</p></div>
        <div class="ft-segments" role="group" aria-label="消耗图表模式">
          <button class="ft-tier" type="button" data-ft-chart="heatmap"
            aria-pressed="${String(heat)}">26 周热力图</button>
          <button class="ft-tier" type="button" data-ft-chart="bars"
            aria-pressed="${String(!heat)}">近 14 日柱状图</button>
        </div></header>
      ${heat ? heatmapMarkup(history, day) : consumptionChartMarkup(history, day)}
    </article>
  </section>`;
}

export function tokenHistoryMarkup(history, day, metric, chartMode) {
  return metric === "speed"
    ? speedHistoryMarkup(history, day, "30d")
    : consumptionHistoryMarkup(history, day, chartMode);
}

function leaderboardValue(metric, value, period) {
  if (value == null) return null;
  if (metric === "claim") return amountText(Math.max(0, Math.round(value)));
  if (metric === "tokens") return formatTokenTotal(value);
  return rateNumbers.format(value) + " tok/s";
}

function leaderboardActual(collection, metric, period) {
  const summary = summarizePeriod(
    collection.stats || {}, collection.history || [], collection.claim_history || [], collection.day, period,
  );
  return metric === "tokens" ? summary.tokens : summary.speedPeak;
}

export function leaderboardMarkup(collection, metric, period) {
  const actual = leaderboardActual(collection, metric, period);
  const periodText = period === "day" ? "今日" : period === "7d" ? "近 7 天" :
    period === "30d" ? "近 30 天" : "全部历史";
  const value = leaderboardValue(metric, actual, period);
  const body = actual == null
    ? `<div class="ft-rank-row is-me is-empty" role="row"><span role="cell">—</span>
      <span role="cell">本机</span><span role="cell">当前周期数据不足</span><span role="cell">本地统计</span></div>`
    : `<div class="ft-rank-row is-me" role="row">
      <span class="ft-rank-number" role="cell" data-rank="1">1</span>
      <span class="ft-rank-person" role="cell"><i>本</i><strong>本机</strong></span>
      <span role="cell">${value}</span>
      <span role="cell" class="ft-rank-source">本地统计</span>
    </div>`;
  return `<div class="ft-rank-heading"><strong>${metric === "speed" ? "Token 速率榜" : "Token 消耗榜"}</strong>
      <span>${periodText} · 本机成绩</span></div>
    <div class="ft-demo-banner"><span><strong>本机统计</strong>
      这里只展示本机采集到的真实成绩。跨用户榜单开放前不生成虚构参与者或名次。</span>
      <span class="ft-demo-tag">LOCAL</span></div>
    <div class="ft-rank-table" role="table" aria-label="本机排行榜">
      <div class="ft-rank-row ft-rank-head" role="row"><span role="columnheader">名次</span>
        <span role="columnheader">参与者</span><span role="columnheader">成绩</span>
        <span role="columnheader">来源</span></div>
      ${body}
    </div>`;
}

function periodItems(history, day, period) {
  const items = history || [];
  if (period === "all") return items.filter((item) => item.day <= day);
  const dates = new Set(historyRange(day, period === "7d" ? 7 : period === "30d" ? 30 : 1));
  return items.filter((item) => dates.has(item.day));
}

function previousPeriodItems(history, day, period) {
  if (period === "all") return [];
  const count = period === "7d" ? 7 : period === "30d" ? 30 : 1;
  const dates = new Set(historyRange(day, count * 2).slice(0, count));
  return (history || []).filter((item) => dates.has(item.day));
}

function sumBy(items, key, transform) {
  return (items || []).reduce((total, item) => total + (transform ? transform(item) : Number(item[key]) || 0), 0);
}

function summarizePeriod(stats, history, claimHistory, day, period) {
  const source = stats || {};
  const items = periodItems(history, day, period);
  const claims = periodItems(claimHistory, day, period);
  let tokens = sumBy(items, "tokens");
  let claimCents = sumBy(claims, "cents");
  let claimPriced = sumBy(claims, "priced");
  let claimUnpriced = sumBy(claims, "unpriced");
  if (!items.length && period === "day" && source.tokens_day != null) tokens = Number(source.tokens_day);
  if (!items.length && period === "all" && source.tokens_all != null) tokens = Number(source.tokens_all);
  if (!claims.length && period === "day") {
    claimCents = Number(source.claim_day_cents) || 0;
    claimPriced = source.claim_day_cents == null ? 0 : 1;
    claimUnpriced = Number(source.claim_day_unpriced) || 0;
  }
  if (!claims.length && period === "all") {
    claimCents = Number(source.claim_all_cents) || 0;
    claimPriced = source.claim_all_cents == null ? 0 : 1;
    claimUnpriced = Number(source.claim_all_unpriced) || 0;
  }
  const output = sumBy(items, "output_tokens");
  const generation = sumBy(items, "generation_ms");
  const samples = sumBy(items, "speed_samples");
  const peakItem = items.reduce((best, item) =>
    Number(item.peak_speed) > Number(best?.peak_speed || 0) ? item : best, null);
  return {
    tokens,
    claimCents: claims.length || period === "all" || period === "day" ? claimCents : null,
    claimPriced,
    claimUnpriced,
    output,
    generation,
    samples,
    speedPeak: Number(peakItem?.peak_speed) || (period === "day" ? Number(source.speed_peak_day) || null : null),
    peakDay: peakItem?.day || (period === "day" ? day : ""),
    averageSpeed: generation > 0 ? output * 1000 / generation : null,
  };
}

function tokenDelta(history, day, period, current) {
  if (period === "all") return "累计";
  const previous = summarizePeriod({}, previousPeriodItems(history, day, period), [], day, period).tokens;
  if (!previous) return "上周期无记录";
  const delta = (current - previous) * 100 / previous;
  return (delta >= 0 ? "+" : "") + numbers.format(delta) + "% 较上周期";
}

function streakInfo(history, day) {
  const active = new Set((history || []).filter((item) => Number(item.tokens) > 0).map((item) => item.day));
  const dates = Array.from(active).sort();
  let best = 0;
  let running = 0;
  let previous = null;
  for (const date of dates) {
    const current = utcDate(date);
    running = previous && (current - previous) / 86400000 === 1 ? running + 1 : 1;
    best = Math.max(best, running);
    previous = current;
  }
  let current = 0;
  const cursor = utcDate(day);
  while (active.has(dateKey(cursor))) {
    current++;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return { current, best };
}

function kpiCard(label, value, note, tone) {
  return `<article class="ft-kpi${tone ? " " + tone : ""}"><div class="ft-kpi-label">${label}</div>
    <strong>${value}</strong><small>${note}</small></article>`;
}

export function boardMarkup(collection, period, chartMode) {
  const { stats, day } = collection;
  const history = collection.history || [];
  const claimHistory = collection.claim_history || [];
  const summary = summarizePeriod(stats, history, claimHistory, day, period);
  const streak = streakInfo(history, day);
  const coverageTotal = summary.claimPriced + summary.claimUnpriced;
  const coverage = coverageTotal ? Math.round(summary.claimPriced * 100 / coverageTotal) : null;
  return `<div class="ft-section-head"><div><h2>Token 用量看板</h2>
      <p>${period === "all" ? "全部历史" : period === "day" ? text(day) : "近 " + period.replace("d", "") + " 天"} · 本地统计</p></div></div>
    <section class="ft-kpi-grid" aria-label="Token 核心指标">
      ${kpiCard("总消耗 Tokens", formatTokenTotal(summary.tokens), tokenDelta(history, day, period, summary.tokens), "primary")}
      ${kpiCard("免费额度抵扣", summary.claimCents == null ? "—" : amountText(summary.claimCents),
        coverage == null ? "暂无核验到账" : "覆盖 " + coverage + "% · " + summary.claimUnpriced + " 笔待折算", "ok")}
      ${kpiCard("连续使用 Streak", streak.current + " 天", "历史最长 " + streak.best + " 天", "warm")}
      ${kpiCard("平均输出速度", summary.averageSpeed == null ? "—" : rateNumbers.format(summary.averageSpeed) + " tok/s",
        summary.samples + " 个有效样本 · " + formatTokenTotal(summary.output) + " 输出", "accent")}
    </section>
    ${speedHistoryMarkup(history, day, period, summary)}
    ${consumptionHistoryMarkup(history, day, chartMode)}`;
}
