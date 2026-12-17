import * as Bound from "../bindings/qka/internal/gui/boundservice.js";
import { Call, Window, Events } from "/wails/runtime.js";
import {
  POKEMON_CATALOG,
  POKEMON_EVOLUTION_THRESHOLDS,
  POKEMON_MAX_DAILY_TOKENS,
  evolutionStageForDailyTokens,
  pokemonById,
  skillProgressForDailyTokens,
} from "./pokemon-art.js";
import { setRoll } from "./odometer.js";
import {
  FADE_DURATION_MS,
  fadeValue,
  normalizeSpeedDisplay,
  rollDurationFor,
  shouldAnimateSpeed,
} from "./speed-display.js";
import { nextGroupExpansion } from "./group-collapse.js";
import {
  createSpeedHistory,
  pushSpeedSample,
  SPEED_TREND_WINDOW,
  trendWindow,
} from "./speed-history.js";
import {
  beijingDay,
  heatmapCalendar,
  tokenHeatLevel,
  tokenHeatThresholds,
} from "./usage-heatmap.js";
import { aimForClientPoint } from "./pet-gaze.js";
import { resolvePetGesture } from "./bar-gesture.js";
import {
  quotaPercent,
  quotaRemainingPercent,
  quotaViewForBalance,
  quotaViewForReading,
} from "./account-quota.js";
import { activityStateText } from "./activity.js";
import {
  normalizeQuotaMode,
  quotaDialReadout,
  quotaModeLabel,
  quotaTone,
  toggleQuotaMode,
} from "./quota-mode.js";
import {
  CAPTURE_SWEEP,
  autoSkillDelay,
  captureOutcome,
  sweepProgress,
  timingAccuracy,
} from "./pet-motion.js";
import { loadPokemon3D } from "./pokemon-3d-loader.js";
import { initPerformanceMode, PERFORMANCE_MODE_KEY } from "./perf-mode.js";
import { populateProviderIcon, providerIconSpec } from "./provider-icons.js";
import { DEFAULT_REDLINE, drawSparkline, formatSpeed } from "./tokenspeed-viz.js";
import {
  normalizeTitleTheme,
  titleIconMarkup,
  titleLevelForSpeed,
  titleLevelProgress,
  titleThemeOrder,
  titleThresholds,
} from "./title-system.js";

const panelTabIds = ["checkin", "speed", "pet"];
const panelTabStorageKey = "qka.panel.tab";
const petSelectedStorageKey = "qka.pet.selected";
// 与主窗口 Agent 详情共用同一个隐私开关：在哪边切了，另一边也一致。
const accountPrivacyStorageKey = "qka.accounts.hidden";
// 旧版本把面板开关存在自己的 key 里，读一次并迁移过去，不让用户重设。
const legacyPanelPrivacyStorageKey = "qka.panel.hideAccounts";
const opLabels = { checkin: "签到" };
const expanded = {};
const providerInfo = {};
// 采样缓冲：数值与采样时刻成对保存。横轴要用真实时间，不能按轮询间隔
// 推算——窗口隐藏、切页或采样频率变更时都会断档。
const speedHistory = createSpeedHistory();
const latestPointer = { x: null, y: null };
const agentExpansion = new Map();

let activeTab = "checkin";
let currentAccounts = [];
let currentTargets = [];
let latestSpeedOutput = 0;
let latestSpeedActive = false;
let latestTodayTokens = 0;
// 主窗口同源的按天 token 历史；小窗热力图直接读它，保证两边口径一致。
let latestUsageHistory = [];
let latestUsageDay = "";
let usageHistoryLoading = false;
// 快照每 750ms 来一次，但按天历史基本不变；只有拉到新历史才重建 182 个格子。
let heatmapDirty = true;
let latestSpeedRedline = DEFAULT_REDLINE;
let latestSpeedPeak = 0;
let animationFrame = 0;
let animatedOutput = 0;
let speedSeen = false;
// 速度显示设置与主窗口共用同一份：采样频率、数字动效、菜单栏样式。
const SPEED_POLL_KEY = "token_speed_poll";
const SPEED_DISPLAY_KEY = "token_speed_display";
// 面板不是实时仪表：TokenTracker 的菜单栏也是隔一段时间刷一次。采样保持
// 500ms 原样，但数字最多 1.2s 落一次，避免小数位每秒跳两下。
const PANEL_SPEED_COMMIT_MS = 1200;
let speedPollMillis = 500;
let lastSpeedCommitAt = 0;
let pendingSpeedOutput = null;
let pendingSpeedTimer = 0;
let speedDisplayMode = "roll";
let selectedPetId = readStoredString(petSelectedStorageKey, "bulbasaur");
let speedSourceFilter = readStoredString("qka.panel.sourceFilter", "all");
let quotaMode = readStoredString("qka.panel.quotaMode", "remaining") === "used"
  ? "used" : "remaining";
let latestActivity = null;
let latestSpeedSources = [];
let latestSpeedSessions = [];
let latestSpeedIdleCount = 0;
let petMessageIndex = 0;
let refreshInFlight = null;
let lastStatusView = null;
let hideAccounts = readStoredString(accountPrivacyStorageKey, "") === "1";
if (readStoredString(accountPrivacyStorageKey, "") === "" &&
    readStoredString(legacyPanelPrivacyStorageKey, "") === "1") {
  hideAccounts = true;
  writeStoredValue(accountPrivacyStorageKey, "1");
}
let renderedPetId = "";
let renderedSkillTier = 0;
let petViewer = null;
let petViewerPetId = "";
let petViewerReleaseTimer = 0;
const PET_VIEWER_RELEASE_MS = 30_000;
let panelSpeedReleaseTimer = 0;
const PANEL_SPEED_RELEASE_MS = 30_000;
let panelCheckinReleaseTimer = 0;
const PANEL_CHECKIN_RELEASE_MS = 30_000;

const petCatalog = POKEMON_CATALOG;

window.addEventListener("keydown", function (event) {
  if (event.key === "Escape") hidePanel();
});

function readStoredString(key, fallback) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch (_) {
    return fallback;
  }
}

function writeStoredValue(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch (_) {}
}

function asJSON(value) {
  return typeof value === "string" ? JSON.parse(value) : value;
}

function compactTokenRate(value) {
  return formatSpeed(value);
}

function compactTokenCount(value) {
  const number = Math.max(0, Number(value) || 0);
  if (number >= 1e8) {
    const scaled = number / 1e8;
    return (scaled >= 10 ? scaled.toFixed(1) : scaled.toFixed(2))
      .replace(/\.0+$/, "") + " 亿";
  }
  if (number >= 1e4) {
    const scaled = number / 1e4;
    return (scaled >= 100 ? scaled.toFixed(0) : scaled.toFixed(1))
      .replace(/\.0$/, "") + " 万";
  }
  return String(Math.round(number));
}

function shortDayLabel(day) {
  const parts = String(day || "").split("-");
  return parts.length === 3 ? parts[1] + "/" + parts[2] : String(day || "");
}

function renderPanelTitle(view) {
  const themeId = normalizeTitleTheme(view && view.title_theme_id);
  const level = titleLevelForSpeed(
    view && view.output_tokens_per_second,
    !!(view && view.active)
  );
  const progress = titleLevelProgress(
    view && view.output_tokens_per_second,
    !!(view && view.active)
  );
  document.getElementById("panel-speed-icon").innerHTML =
    titleIconMarkup(themeId, level, {
      active: !!(view && view.active),
      compact: true,
      progress: progress,
    });
  document.getElementById("panel-speed").style.setProperty(
    "--title-progress",
    progress.toFixed(1) + "%"
  );
}

function sourceLogoNode(source) {
  const value = String(source || "").toLowerCase();
  const logo = document.createElement("span");
  logo.className = "source-logo";
  logo.setAttribute("aria-hidden", "true");
  if (providerIconSpec(value)) {
    // 带上来源 id 做 class，让每种来源能用自己的配色，而不是共用兜底色。
    const node = populateProviderIcon(logo, { id: value });
    if (value) logo.classList.add(value);
    return node;
  } else if (value === "dsh" || value.indexOf("deepseek") >= 0) {
      logo.classList.add("dsh");
      logo.innerHTML = '<svg viewBox="0 0 16 16" fill="none">' +
        '<path d="M2.4 5.6c1.6-1.8 3.1-1.8 4.7 0 1.6 1.8 3.1 1.8 4.7 0 1-.1 1.5.3 1.8.7" ' +
        'stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>' +
        '<path d="M2.4 9.2c1.6-1.8 3.1-1.8 4.7 0 1.6 1.8 3.1 1.8 4.7 0" ' +
        'stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>' +
        '<path d="M2.4 12.6c1.6-1.6 3.1-1.6 4.7 0" ' +
        'stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity=".55"/></svg>';
  } else if (value.indexOf("claude") >= 0) {
    logo.classList.add("claude");
    logo.innerHTML = '<svg viewBox="0 0 16 16" fill="none">' +
      '<path d="M8 2.2v11.6M2.2 8h11.6M3.9 3.9l8.2 8.2M12.1 3.9 3.9 12.1" ' +
      'stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>';
  } else if (value.indexOf("gemini") >= 0) {
    logo.classList.add("gemini");
    logo.innerHTML = '<svg viewBox="0 0 16 16" fill="none">' +
      '<path d="M8 1.8c.6 3.2 2.4 5 5.6 5.6-3.2.6-5 2.4-5.6 5.6-.6-3.2-2.4-5-5.6-5.6C5.6 6.8 7.4 5 8 1.8Z" ' +
      'stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/></svg>';
  } else {
    logo.classList.add("codex");
    logo.innerHTML = '<svg viewBox="0 0 16 16" fill="none">' +
      '<path d="m8 1.9 5.2 3v6.2L8 14.1l-5.2-3V4.9L8 1.9Z" stroke="currentColor" stroke-width="1.25"/>' +
      '<path d="m5.7 8 1.5 1.5L10.4 6" stroke="currentColor" stroke-width="1.35" ' +
      'stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  return logo;
}

function providerMarkNode(provider) {
  const mark = document.createElement("span");
  mark.className = "provider-mark";
  mark.setAttribute("aria-hidden", "true");
  return populateProviderIcon(mark, provider);
}

function activateTab(tabId, options) {
  const selected = panelTabIds.indexOf(tabId) >= 0 ? tabId : "checkin";
  const settings = options || {};
  activeTab = selected;
  document.getElementById("refresh").hidden = selected === "speed";
  document.querySelectorAll("[data-panel-tab]").forEach(function (tab) {
    const active = tab.dataset.panelTab === selected;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", active ? "true" : "false");
    tab.tabIndex = active ? 0 : -1;
  });
  panelTabIds.forEach(function (id) {
    const page = document.getElementById("page-" + id);
    const active = id === selected;
    page.hidden = !active;
    page.classList.toggle("active", active);
    // 切页入场动画：先移除再下一帧加回，重复切同一页也重播。
    page.classList.remove("panel-page-enter");
    if (active) {
      void page.offsetWidth;
      page.classList.add("panel-page-enter");
    }
  });
  if (selected === "pet") {
    cancelPetViewerRelease();
    if (petViewer) petViewer.setEnabled(true);
  } else {
    schedulePetViewerRelease();
  }
  if (selected === "speed") cancelPanelSpeedRelease();
  else schedulePanelSpeedRelease();
  if (selected === "checkin") cancelPanelCheckinRelease();
  else schedulePanelCheckinRelease();
  Events.Emit("token-speed-detail", { full: panelVisible && selected === "speed" });
  if (selected === "pet") {
    resetPetGaze();
    renderPet();
  }
  schedulePanelAutoSkill();
  if (selected === "pet") schedulePetTalk();
  else stopPetTalk();
  if (settings.persist !== false) writeStoredValue(panelTabStorageKey, selected);
  updateFooter();
  const checkinUpdated = document.getElementById("checkin-updated");
  if (checkinUpdated) checkinUpdated.hidden = selected !== "checkin";
  if (settings.focus) {
    const tab = document.getElementById("tab-" + selected);
    if (tab) tab.focus();
  }
  if (settings.load === true) {
    if (selected === "speed") refreshSpeed();
    if (selected === "checkin") refresh();
  }
}

document.querySelectorAll("[data-panel-tab]").forEach(function (tab) {
  tab.addEventListener("click", function () {
    activateTab(tab.dataset.panelTab, { load: true });
  });
  tab.addEventListener("keydown", function (event) {
    const current = panelTabIds.indexOf(tab.dataset.panelTab);
    let next = current;
    if (event.key === "ArrowRight") next = (current + 1) % panelTabIds.length;
    else if (event.key === "ArrowLeft") next = (current - 1 + panelTabIds.length) % panelTabIds.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = panelTabIds.length - 1;
    else return;
    event.preventDefault();
    activateTab(panelTabIds[next], { load: true, focus: true });
  });
});

document.querySelectorAll("[data-source-filter]").forEach(function (button) {
  button.addEventListener("click", function () {
    speedSourceFilter = button.dataset.sourceFilter === "live" ? "live" : "all";
    writeStoredValue("qka.panel.sourceFilter", speedSourceFilter);
    document.querySelectorAll("[data-source-filter]").forEach(function (item) {
      item.setAttribute("aria-pressed", String(item.dataset.sourceFilter === speedSourceFilter));
    });
    renderSpeedDirectory(latestSpeedSources, latestSpeedSessions, latestSpeedIdleCount);
  });
});

function stateClass(state) {
  if (!state) return "wait";
  if (state.indexOf("failed") >= 0) return "bad";
  if (state === "signed_confirmed" || state === "already" ||
      state === "completed" || state === "ineligible" || state === "inactive") return "good";
  return "warn";
}

function stateLabel(state) {
  const labels = {
    signed_confirmed: "已到账",
    signed_provisional: "待复核",
    already: "已领取",
    ineligible: "不符合活动资格",
    inactive: "活动未开始或已结束",
    manual_required: "需 App 签到",
    failed_retryable: "可重试",
    failed_final: "失败",
    completed: "已完成",
  };
  return labels[state] || "待执行";
}

function displayAccountIdentity(value) {
  const text = String(value || "").trim();
  if (!text) return "账号";
  return text.indexOf("\uFFFD") >= 0 ? "账号信息待刷新" : text;
}

// accountIdentityText 优先用供应商视图里的完整账号标识；状态投影只有脱敏值，
// 取不到完整值时回落脱敏值。「显示账号」要显示完整信息，而不是继续打码。
function accountIdentityText(account) {
  const masked = displayAccountIdentity(account.masked_identity || account.display_name);
  const provider = providerInfo[account.target];
  const accountKey = account.account_id || account.id || "";
  const known = provider && Array.isArray(provider.accounts)
    ? provider.accounts.find(function (item) { return item && item.key === accountKey; })
    : null;
  // 用户备注优先：上游账号标识可能是脱敏手机号，备注才是他认得的那串号码。
  const label = known && typeof known.label === "string" ? known.label.trim() : "";
  if (label) return label;
  const full = known && known.identity ? displayAccountIdentity(known.identity) : "";
  return full || masked;
}

// 马赛克：按账号标识哈希生成固定宽度/深浅的小色块，刷新后图案不变；
// DOM 里不保留明文标识，避免「只是视觉遮住、复制/读屏还能拿到」。
function mosaicIdentityNode(text) {
  const span = document.createElement("span");
  span.className = "acct-mosaic";
  span.setAttribute("aria-hidden", "true");
  const source = String(text || "");
  let seed = 2166136261;
  for (let i = 0; i < source.length; i++) {
    seed ^= source.charCodeAt(i);
    seed = Math.imul(seed, 16777619) >>> 0;
  }
  const count = Math.max(6, Math.min(14, Math.round(source.length * 1.6)));
  for (let i = 0; i < count; i++) {
    const cell = document.createElement("i");
    const bits = (seed >>> ((i * 3) % 24)) & 7;
    cell.style.width = 3 + (bits & 3) + "px";
    cell.style.opacity = (0.35 + ((bits >> 2) & 3) * 0.18).toFixed(2);
    span.appendChild(cell);
  }
  return span;
}

function syncPrivacyToggle() {
  const page = document.getElementById("page-checkin");
  if (page) page.classList.toggle("is-private", hideAccounts);
  const button = document.getElementById("account-privacy");
  if (!button) return;
  button.setAttribute("aria-pressed", hideAccounts ? "true" : "false");
  const label = hideAccounts ? "显示账号" : "隐藏账号（马赛克）";
  button.setAttribute("aria-label", label);
  button.title = label;
  const text = document.getElementById("account-privacy-label");
  if (text) text.textContent = hideAccounts ? "显示账号" : "隐藏账号";
}

function toggleAccountPrivacy() {
  hideAccounts = !hideAccounts;
  writeStoredValue(accountPrivacyStorageKey, hideAccounts ? "1" : "0");
  syncPrivacyToggle();
  if (lastStatusView) render(lastStatusView);
}

function syncPanelCollapseButton() {
  const button = document.getElementById("checkin-collapse-all");
  if (!button) return;
  const allCollapsed = currentTargets.length > 0 &&
    currentTargets.every(function (target) { return expanded[target] === false; });
  button.textContent = allCollapsed ? "全部展开" : "全部收起";
  button.setAttribute("aria-pressed", allCollapsed ? "true" : "false");
  button.disabled = currentTargets.length === 0;
}

function openCheckin(payload) {
  Events.Emit("open-checkin", payload || {});
  hidePanel();
}

function primaryOperation(account) {
  const operations = account.operations || [];
  return operations.find(function (operation) {
    return operation.operation === "checkin";
  }) || null;
}

function activityForAccount(account) {
  const rows = (latestActivity && latestActivity.accounts) || [];
  const accountKey = account.account_id || account.id || "";
  return rows.find(function (row) {
    return row && row.provider === account.target && row.account === accountKey;
  }) || null;
}

// activityEnabledFor 判断该账号是否支持每日活跃：provider 视图里 activity 为
// 真，且账号的任务偏好没有明确关掉。
function activityEnabledFor(account) {
  const provider = providerInfo[account.target];
  if (!provider || provider.activity !== true) return false;
  const prefs = account.task_preferences || {};
  return prefs.keepalive !== false && prefs.activity !== false;
}

function activityStateLabel(account) {
  const row = activityForAccount(account);
  if (!row) return "活跃 —";
  if (row.sent_today || row.today_state === "completed") return "活跃 完成";
  if (row.today_state === "running" || row.today_state === "pending") return "活跃 执行中";
  if (String(row.today_state).indexOf("failed") >= 0) return "活跃 失败";
  return "活跃 " + activityStateText(row.today_state);
}

// isAlreadyDoneError 与主窗口同口径：后端对「今天已做过」的幂等跳过会报错，
// 这不是失败，按远端确认处理，避免小窗里显示红色失败。
function isAlreadyDoneError(err) {
  const message = String((err && err.message) || err || "");
  if (message.indexOf("operation not executed") >= 0) {
    const match = message.match(/当前状态：([a-z_]+)/);
    return !match ||
      ["already", "signed_confirmed", "signed_provisional", "inactive",
        "ineligible", "completed"].indexOf(match[1]) !== -1;
  }
  return message.indexOf("无需重复") >= 0 || message.indexOf("已活跃") >= 0;
}

// runAccountAction 执行一次账号级操作，并在按钮上就地反馈。成功后刷新状态和
// 额度（签到可能到账），失败只报真实原因，不伪造成功。
async function runAccountAction(button, operation, account) {
  if (!button || button.disabled) return;
  const accountKey = account.account_id || account.id || "";
  if (!account.target || !accountKey) return;
  const label = operation === "activity" ? "每日活跃" : "签到";
  button.disabled = true;
  const original = button.textContent;
  button.textContent = operation === "activity" ? "活跃中…" : "签到中…";
  try {
    if (operation === "activity") {
      await Bound.ActivityRun(account.target, accountKey);
    } else {
      await Bound.ProvidersRun(account.target, accountKey, "checkin");
    }
    accountQuotaCache.clear();
    await refreshActivity();
    await refresh();
    showMessage(label + "执行完成", true);
  } catch (err) {
    if (isAlreadyDoneError(err)) {
      showMessage("今日" + label + "已完成（远端确认）", true);
    } else {
      const detail = err && err.message ? String(err.message) : "";
      showMessage(detail || (label + "执行失败；本次未宣称成功。"), false);
    }
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

// summaryFor 只描述签到状态（分组副标题用）；圆环另由额度读数驱动，避免把
// 「签到完成」画成 100% 额度。
// reducedMotionPreferred：多处共用的减动效判断。
function reducedMotionPreferred() {
  return !!(window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

function summaryFor(accounts) {
  if (!accounts.length) {
    return {
      cls: "warn",
      title: "暂无账号",
    };
  }
  let pending = 0;
  let failed = 0;
  let done = 0;
  accounts.forEach(function (account) {
    if (account.source_health === "reauth_required") {
      pending++;
      return;
    }
    const operation = primaryOperation(account);
    if (!operation) return;
    const cls = stateClass(operation.state);
    if (cls === "bad") failed++;
    else if (cls === "warn") pending++;
    else if (cls === "good") done++;
  });
  const summary = {};
  if (failed) return Object.assign(summary, {
    cls: "bad",
    title: failed + " 个失败",
  });
  if (pending) return Object.assign(summary, {
    cls: "warn",
    title: pending + " 个待处理",
  });
  if (done === accounts.length) return Object.assign(summary, {
    cls: "good",
    title: "今日完成",
  });
  if (done) return Object.assign(summary, {
    cls: "good",
    title: done + "/" + accounts.length,
  });
  return Object.assign(summary, {
    cls: "warn",
    title: "待巡检",
  });
}

function needsAttention(account) {
  if (account.source_health === "reauth_required") return true;
  const operation = primaryOperation(account);
  return !!operation && (operation.state === "manual_required" ||
    operation.state === "failed_retryable" || operation.state === "failed_final");
}

// 额度观测缓存：面板每次弹出都会重建账号卡，同一账号 2 分钟内只取一次历史，
// 避免频繁唤起供应商运行时。
const accountQuotaCache = new Map();
const ACCOUNT_QUOTA_CACHE_MS = 120000;

// applyQuotaLine 把纯函数算出的视图落到 DOM：文案 + 可选已用比例细条。
function applyQuotaLine(line, view) {
  line.replaceChildren();
  line.hidden = false;
  line.classList.toggle("none", !view);
  if (!view) {
    line.textContent = "暂无额度读数";
    return;
  }
  const text = document.createElement("span");
  text.textContent = view.text;
  line.appendChild(text);
  if (view.pct == null) return;
  const track = document.createElement("span");
  track.className = "quota-track";
  const bar = document.createElement("i");
  bar.className = "quota-bar" + (view.pct >= 100 ? " full" : "");
  bar.style.width = view.pct.toFixed(1) + "%";
  track.appendChild(bar);
  line.appendChild(track);
}

// loadAccountQuota 读账号最近一次额度观测（2 分钟内缓存）。返回 null 表示
// 没有读数或读取失败；调用方据此决定显示「—」还是保留兜底。
async function loadAccountQuota(account) {
  const providerId = account.target;
  const accountKey = account.account_id || account.id || "";
  if (!providerId || !accountKey) return null;
  const cacheKey = providerId + "|" + accountKey;
  const cached = accountQuotaCache.get(cacheKey);
  if (cached && Date.now() - cached.at < ACCOUNT_QUOTA_CACHE_MS) {
    return cached.reading;
  }
  try {
    const page = asJSON(await Bound.ProvidersHistory(providerId, accountKey, 1));
    const reading = (page.quota || [])[0] || null;
    accountQuotaCache.set(cacheKey, { at: Date.now(), reading: reading });
    return reading;
  } catch (_) {
    return null;
  }
}

// fillAccountQuota 异步补账号的额度行：先给签到返回的余额兜底，再尝试读最近
// 一次额度观测（带缓存）。节点已被下一次渲染替换时不再写入。
async function fillAccountQuota(line, account, operation) {
  if (!line) return;
  const fallback = quotaViewForBalance(operation && operation.balance);
  if (fallback) applyQuotaLine(line, fallback);
  const reading = await loadAccountQuota(account);
  if (!line.isConnected) return;
  if (!reading) {
    if (!fallback) applyQuotaLine(line, null);
    return;
  }
  const view = quotaViewForReading(reading);
  applyQuotaLine(line, quotaMode === "used" && view && view.usedText
    ? Object.assign({}, view, { text: view.usedText })
    : view);
}

// applyQuotaDial 把分组圆环画成「剩余 / 已用额度」：有总量才画比例，只有余额
// 或没有读数时显示「—」，不拿 100% 冒充。规则在 quota-mode.js 里单测。
// --p 是注册的 <number>，CSS 里带过渡；首次渲染（.ring-settled 未加）
// 临时关过渡直接落位，之后每次新读数圆环从当前位置扫到目标。
function applyQuotaDial(dial, percent, remainingPct) {
  if (!dial) return;
  const readout = quotaDialReadout(percent, quotaMode);
  const tone = quotaTone(remainingPct);
  dial.classList.remove("good", "warn", "bad");
  if (tone) dial.classList.add(tone);
  dial.classList.toggle("unknown", readout.percent == null);
  dial.classList.toggle("used", normalizeQuotaMode(quotaMode) === "used");
  const first = !dial.classList.contains("ring-settled");
  if (first) dial.classList.add("ring-settled");
  dial.style.setProperty("--p", readout.percent == null ? "0" : String(readout.percent));
  const value = dial.querySelector("b");
  if (value) value.textContent = readout.text;
  dial.title = readout.title;
  // 圆环本体是装饰，真正的读数在相邻的额度文案里；给读屏一个完整句子。
  dial.setAttribute("role", "img");
  dial.setAttribute("aria-label", readout.ariaLabel);
}

// syncQuotaModeButtons 同步标题行上唯一的「剩余 / 已用」切换按钮。
function syncQuotaModeButtons() {
  document.querySelectorAll(".quota-mode-toggle").forEach(function (button) {
    const mode = quotaModeLabel(quotaMode);
    button.textContent = mode;
    button.setAttribute("aria-pressed", quotaMode === "used" ? "true" : "false");
    button.title = "当前显示额度" + mode + "，点击切换";
  });
}

function setQuotaMode(next) {
  quotaMode = normalizeQuotaMode(next);
  writeStoredValue("qka.panel.quotaMode", quotaMode);
  syncQuotaModeButtons();
  // 口径变了要读屏播报一次，否则只有视觉上的百分比在变。
  const toggle = document.getElementById("quota-mode");
  if (toggle) toggle.setAttribute("aria-label", "额度显示" + quotaModeLabel(quotaMode) + "，点击切换口径");
  if (lastStatusView) {
    render(lastStatusView);
    return;
  }
  // 首屏还没拿到状态时也要立刻重画额度区，避免按钮点了没反应。
  document.querySelectorAll("#targets .summary.with-quota").forEach(function (state) {
    const dial = state.querySelector(".summary-ring");
    const text = state.querySelector(".quota-summary-text");
    const app = state.closest(".app");
    const group = currentAccounts.filter(function (account) {
      return account.target === (app && app.dataset.target);
    });
    if (dial && group.length) fillGroupQuota(dial, text, group, summaryFor(group));
  });
}

// fillGroupQuota 为供应商分组异步补额度：圆环取该组所有账号同一口径的均值，
// 文字取第一个有窗口的账号（与账号卡同一套「剩余 / 总量」文案）。只有拿到
// 总量的账号参与平均；一个都没有就显示「—」。
async function fillGroupQuota(dial, textNode, accounts, summary) {
  const readings = await Promise.all(accounts.map(loadAccountQuota));
  const known = readings
    .map(function (reading) { return quotaPercent(reading, quotaMode); })
    .filter(function (value) { return value != null; });
  const remaining = readings
    .map(function (reading) { return quotaPercent(reading, "remaining"); })
    .filter(function (value) { return value != null; });
  const percent = known.length
    ? known.reduce(function (sum, value) { return sum + value; }, 0) / known.length
    : null;
  const remainingAvg = remaining.length
    ? remaining.reduce(function (sum, value) { return sum + value; }, 0) / remaining.length
    : null;
  if (textNode) {
    const view = readings.map(quotaViewForReading).find(Boolean);
    const full = view
      ? quotaMode === "used" && view.usedPct != null
        ? (view.usedText || "已用 " + Math.round(view.usedPct) + "%")
        : view.text
      : "";
    // 分组头只有一行额度文案：去掉「窗口名 · 」前缀与「总量 」字样，
    // 只保留「剩余 803 / 3,000」，完整原文放 title 里备查。
    textNode.textContent = full
      ? full.replace(/^.*?· /, "").replace("总量 ", "")
      : "额度读取中";
    textNode.title = full;
  }
  if (dial.isConnected) applyQuotaDial(dial, percent, remainingAvg);
}

function accountNode(account) {
  const node = document.createElement("div");
  const operation = primaryOperation(account);
  const state = (operation && operation.state) || "";
  node.className = "account" + (stateClass(state) === "bad" ? " bad" : "");
  node.dataset.accountKey = account.account_id || account.id || "";
  node.tabIndex = 0;
  node.setAttribute("role", "link");
  const identity = accountIdentityText(account);
  node.setAttribute("aria-label", hideAccounts
    ? "打开主窗口查看账号（已隐藏）"
    : "打开主窗口查看账号 " + identity);

  const copy = document.createElement("div");
  const title = document.createElement("div");
  title.className = "acct-title";
  const dot = document.createElement("i");
  dot.className = "dot " +
    (account.source_health === "reauth_required" ? "warn" : stateClass(state));
  title.appendChild(dot);
  if (hideAccounts) {
    title.appendChild(mosaicIdentityNode(identity));
  } else {
    title.appendChild(document.createTextNode(identity));
  }
  copy.appendChild(title);

  const meta = document.createElement("div");
  meta.className = "acct-meta";
  if (account.source_health === "reauth_required") {
    meta.textContent = "登录已失效，需重新登录";
  } else if (account.source_health === "healthy") {
    meta.textContent = "受管来源 · 健康";
  } else {
    meta.textContent = "受管来源 · 待检查";
  }
  if (activityEnabledFor(account)) {
    meta.textContent += " · " + activityStateLabel(account);
  }
  copy.appendChild(meta);
  // 额度行：与主窗口同一套口径（剩余 / 总量）。先渲染账号卡，再异步补最近
  // 一次额度观测；供应商只在用量窗口里给额度时也能显示出来。
  const quotaLine = document.createElement("div");
  quotaLine.className = "acct-quota";
  quotaLine.hidden = true;
  copy.appendChild(quotaLine);
  const operations = account.operations || [];
  if (operations.length) {
    const strip = document.createElement("div");
    strip.className = "acct-ops";
    operations.forEach(function (entry) {
      const chip = document.createElement("span");
      chip.className = "op-chip " + stateClass(entry.state);
      chip.textContent = (opLabels[entry.operation] || "操作") + " · " +
        stateLabel(entry.state);
      // 插件原文（英文实现细节）收进悬停提示，卡片上只说人话。
      if (entry.message) chip.title = entry.message;
      strip.appendChild(chip);
    });
    copy.appendChild(strip);
  }
  // 账号级手动入口：小窗里直接执行，不必跳主窗口。签到沿用 ProvidersRun
  // 的 checkin；活跃走 ActivityRun（受当天幂等与冷却约束）。
  const actions = document.createElement("div");
  actions.className = "acct-actions";
  const checkinButton = document.createElement("button");
  checkinButton.type = "button";
  checkinButton.className = "acct-action";
  checkinButton.textContent = "手动签到";
  checkinButton.addEventListener("click", function (event) {
    event.stopPropagation();
    runAccountAction(checkinButton, "checkin", account);
  });
  actions.appendChild(checkinButton);
  if (activityEnabledFor(account)) {
    const activityButton = document.createElement("button");
    activityButton.type = "button";
    activityButton.className = "acct-action";
    activityButton.textContent = "手动活跃";
    activityButton.title = activityStateLabel(account);
    activityButton.addEventListener("click", function (event) {
      event.stopPropagation();
      runAccountAction(activityButton, "activity", account);
    });
    actions.appendChild(activityButton);
  }
  copy.appendChild(actions);
  node.appendChild(copy);
  fillAccountQuota(quotaLine, account, operation);

  // 行尾按钮只负责打开主窗口详情；手动签到/活跃已经放到操作区。
  const evidence = document.createElement("button");
  evidence.className = "mini-action" + (stateClass(state) === "bad" ? " danger" : "");
  evidence.type = "button";
  evidence.textContent = account.source_health === "reauth_required" ? "处理" : "证据";
  evidence.addEventListener("click", function (event) {
    event.stopPropagation();
    openCheckin({
      target: account.target,
      account_key: account.account_id || account.id || "",
      scope: needsAttention(account) ? "attention" : "account",
    });
  });
  node.appendChild(evidence);
  function activateAccount() {
    openCheckin({
      target: account.target,
      account_key: account.account_id || account.id || "",
      scope: needsAttention(account) ? "attention" : "account",
    });
  }
  node.addEventListener("click", function (event) {
    if (event.target.closest("button")) return;
    activateAccount();
  });
  node.addEventListener("keydown", function (event) {
    if (event.target !== node || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    activateAccount();
  });
  return node;
}

function fillEmpty(container, title, detail) {
  container.replaceChildren();
  const empty = document.createElement("div");
  empty.className = "empty";
  const heading = document.createElement("b");
  heading.textContent = title;
  empty.appendChild(heading);
  empty.appendChild(document.createTextNode(detail));
  container.appendChild(empty);
}

function providerForTarget(target) {
  return providerInfo[target] || { id: target, name: target, icon: "" };
}

function render(view) {
  lastStatusView = view;
  syncPrivacyToggle();
  currentAccounts = view.accounts || [];
  const box = document.getElementById("targets");
  box.replaceChildren();

  const attention = currentAccounts.filter(needsAttention).length;
  const completed = currentAccounts.filter(function (account) {
    if (account.source_health === "reauth_required") return false;
    const operation = primaryOperation(account);
    return !!operation && stateClass(operation.state) === "good";
  }).length;
  const summaryData = {
    total: currentAccounts.length,
    done: completed,
    attention: attention,
  };
  // 顶部三格数值改用与速度大数字同一套逐位滚轮（odometer 首帧静态、变化
  // 才滚、reduced-motion 自动退化）。数值写在 .roll 子元素里，innerHTML
  // 会拆掉滚轮结构，所以改完后重新对 .roll 节点 setRoll；small 单位不动。
  // 滚轮的 0-9 数字带对读屏是噪音：label 挂在 b 上（完整读数），滚轮容器
  // 标 aria-hidden。odometer 重建的是 .roll 内部，这两个属性不会被拆。
  [
    ["summary-total", summaryData.total],
    ["summary-done", summaryData.done],
    ["summary-attention", summaryData.attention],
  ].forEach(function (entry) {
    const tile = document.getElementById(entry[0]);
    if (!tile) return;
    const num = tile.querySelector(".roll");
    if (!num) return;
    num.setAttribute("aria-hidden", "true");
    tile.setAttribute("aria-label", entry[1] + " 个");
    setRoll(num, String(entry[1]));
  });
  const attentionTile = document.getElementById("summary-attention");
  if (attentionTile) {
    const tile = attentionTile.closest(".summary-tile");
    if (tile) tile.classList.toggle("has-attention", summaryData.attention > 0);
  }
  const badge = document.getElementById("checkin-badge");
  badge.hidden = summaryData.attention === 0;
  badge.textContent = String(summaryData.attention);
  // status.View 没有 updated_at；以本次渲染完成的时刻作为「更新于」。
  const updated = new Date().toLocaleTimeString("zh-CN", { hour12: false });
  document.getElementById("checkin-updated").textContent =
    updated === "—" ? "等待刷新" : "更新于 " + updated;

  if (!currentAccounts.length) {
    box.classList.add("empty-list");
    fillEmpty(
      box,
      "还没有已启用账号",
      "打开主窗口，在「签到管理」中添加或启用供应商账号。"
    );
  } else {
    box.classList.remove("empty-list");
  }

  const grouped = {};
  currentAccounts.forEach(function (account) {
    (grouped[account.target] = grouped[account.target] || []).push(account);
  });

  currentTargets = Object.keys(grouped).sort();
  document.getElementById("checkin-count").textContent = String(currentTargets.length);
  currentTargets.forEach(function (target) {
    const group = grouped[target];
    const provider = providerForTarget(target);
    // 默认收起：面板只展示到供应商层级，账号详情要手动展开。
    if (expanded[target] === undefined) expanded[target] = false;
    const app = document.createElement("section");
    app.className = "app" + (expanded[target] ? " open" : "");
    app.dataset.target = target;
    // 分组头只做展示分区：标题按钮承载 aria-expanded（键盘/读屏入口），
    // 额度区与箭头没有自己的交互控件（「剩余 / 已用」口径开关在上方标题行）。
    const head = document.createElement("div");
    head.className = "app-head";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "app-toggle";
    toggle.setAttribute("aria-expanded", expanded[target] ? "true" : "false");
    toggle.setAttribute("aria-label",
      (expanded[target] ? "收起 " : "展开 ") + (provider.name || provider.id || target));
    head.appendChild(providerMarkNode(provider));
    const who = document.createElement("div");
    who.className = "who";
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = provider.name || provider.id || target;
    const sub = document.createElement("div");
    sub.className = "sub";
    sub.textContent = "签到 · " + group.length + " 个账号";
    who.appendChild(name);
    who.appendChild(sub);
    toggle.appendChild(who);
    head.appendChild(toggle);

    const summary = summaryFor(group);
    const state = document.createElement("div");
    state.className = "summary " + summary.cls;
    const dial = document.createElement("span");
    dial.className = "summary-ring";
    const percent = document.createElement("b");
    percent.textContent = "—";
    percent.setAttribute("aria-hidden", "true");
    dial.appendChild(percent);
    applyQuotaDial(dial, null, null);
    const quotaText = document.createElement("small");
    quotaText.className = "quota-summary-text";
    quotaText.textContent = "额度读取中";
    const label = document.createElement("small");
    label.className = "quota-status-text";
    label.textContent = summary.title;
    // 文字在中间、圆环在右侧；口径切换只保留分组标题行的一个总开关。
    state.appendChild(quotaText);
    state.appendChild(label);
    state.appendChild(dial);
    state.classList.add("with-quota");
    head.appendChild(state);
    fillGroupQuota(dial, quotaText, group, summary);

    const chevron = document.createElement("span");
    chevron.className = "chev";
    chevron.innerHTML = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none">' +
      '<path d="m3 6 5 5 5-5" stroke="currentColor" stroke-width="1.5" ' +
      'stroke-linecap="round"/></svg>';
    head.appendChild(chevron);
    function toggleGroup() {
      expanded[target] = !expanded[target];
      if (expanded[target]) ensureAccountRows();
      // 高度动画：先把当前高度锁死，再折算到目标高度，结束后清掉。
      // 首次测量为 0（隐藏页/reduced-motion）时直接跳变，不播半截动画。
      const startH = app.offsetHeight;
      app.classList.toggle("open", expanded[target]);
      const endH = app.offsetHeight;
      if (startH !== endH && startH > 0 && endH > 0 && !reducedMotionPreferred()) {
        app.style.height = startH + "px";
        void app.offsetHeight;
        app.classList.add("accounts-anim");
        app.style.height = endH + "px";
        const onEnd = function (ev) {
          if (ev.propertyName !== "height") return;
          app.removeEventListener("transitionend", onEnd);
          app.classList.remove("accounts-anim");
          app.style.height = "";
        };
        app.addEventListener("transitionend", onEnd);
      } else {
        app.classList.remove("accounts-anim");
        app.style.height = "";
      }
      toggle.setAttribute("aria-expanded", expanded[target] ? "true" : "false");
      toggle.setAttribute("aria-label",
        (expanded[target] ? "收起 " : "展开 ") + (provider.name || provider.id || target));
      syncPanelCollapseButton();
    }
    // 整行分组头都可点：悬停高亮铺满整行，点在额度文案/圆环/列间隙上必须
    // 等同点标题，否则用户点行右侧会毫无反应。标题按钮与箭头靠事件冒泡到
    // head 触发，这里不能在按钮/箭头上再单独绑定，否则一次点击冒泡触发
    // 两次（展开又立刻收起），看起来同样是「没反应」。
    head.addEventListener("click", toggleGroup);
    app.appendChild(head);

    const accountList = document.createElement("div");
    accountList.className = "accounts";
    // 组头已有汇总。首次展开才创建账号卡，避免折叠时重复查询每个账号的额度。
    function ensureAccountRows() {
      if (accountList.childElementCount) return;
      group.forEach(function (account) {
        accountList.appendChild(accountNode(account));
      });
    }
    if (expanded[target]) ensureAccountRows();
    app.appendChild(accountList);
    box.appendChild(app);
  });
  syncQuotaModeButtons();
  syncPanelCollapseButton();

  const alert = document.getElementById("alert");
  alert.hidden = attention === 0;
  if (attention) {
    document.getElementById("alert-title").textContent = attention + " 个账号需要处理";
    document.getElementById("alert-detail").textContent =
      "登录失效或签到失败，请打开主窗口查看详情。";
  }
  updateFooter();
}

function showMessage(text, success) {
  const node = document.getElementById("message");
  node.textContent = text;
  node.className = "message" + (success ? " success" : "");
  node.hidden = false;
}

async function loadProviderInfo() {
  Object.keys(providerInfo).forEach(function (key) {
    delete providerInfo[key];
  });
  try {
    const view = asJSON(await Bound.ProvidersList());
    (view.providers || []).forEach(function (provider) {
      providerInfo[provider.id] = provider;
    });
  } catch (_) {}
}

// 供应商运行时是随包 Bun 进程，首次读取要冷启动；首次加载时先把状态行写成
// “加载中”，并在失败时做有限次自动重试，避免面板一直停在默认的空状态。
let panelLoadedOnce = false;
let panelRetryCount = 0;

function refresh() {
  if (!panelVisible || activeTab !== "checkin") return;
  cancelPanelCheckinRelease();
  if (refreshInFlight) return refreshInFlight;
  const button = document.getElementById("refresh");
  button.disabled = true;
  button.classList.add("busy");
  if (!panelLoadedOnce) {
    document.getElementById("checkin-updated").textContent = "加载中…";
  }
  refreshInFlight = (async function () {
    try {
      const status = asJSON(await Bound.Status());
      await loadProviderInfo();
      await refreshActivity();
      if (!panelVisible || activeTab !== "checkin") return;
      render(status);
      panelLoadedOnce = true;
      panelRetryCount = 0;
    } catch (_) {
      if (!panelVisible || activeTab !== "checkin") return;
      fillEmpty(
        document.getElementById("targets"),
        "加载失败",
        "供应商运行时尚未就绪，正在自动重试；也可打开主窗口检查供应商状态。"
      );
      if (!panelLoadedOnce && panelRetryCount < 5) {
        panelRetryCount += 1;
        window.setTimeout(function () { refresh(); }, 2500);
      }
    } finally {
      button.disabled = false;
      button.classList.remove("busy");
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

// refreshActivity 拉取每日活跃投影；小窗不常驻轮询，只在打开面板、切回签到页
// 或手动执行后刷新，避免隐藏窗口反复重建。
async function refreshActivity() {
  try {
    latestActivity = asJSON(await Bound.ActivityView());
  } catch (_) {
    latestActivity = null;
  }
  return latestActivity;
}

function renderSparkline() {
  const canvas = document.getElementById("panel-speed-sparkline");
  const windowData = trendWindow(speedHistory);
  if (canvas) {
    drawSparkline(canvas, windowData.values, {
      redline: latestSpeedRedline,
      peak: latestSpeedPeak,
      times: windowData.times,
      now: Date.now(),
      label: "tok/s",
    });
  }
  renderHeatmap();
  renderActivityMeta();
}

function renderActivityMeta() {
  const meta = document.getElementById("panel-speed-activity-meta");
  if (!meta) return;
  const activeDays = latestUsageHistory.filter(function (item) {
    return Number(item.tokens) > 0;
  }).length;
  meta.textContent = activeDays
    ? "过去 26 周 · " + activeDays + " 天有用量"
    : "过去 26 周 · 暂无用量";
}

// renderHeatmap 与主窗口共用同一份按天 token 历史：26 周 × 7 天，
// 颜色越深表示当天消耗的 token 越多。分档也走 usage-heatmap 的同一套
// 25/50/75/90 分位，避免小窗和主页面出现两种口径。
function renderHeatmap() {
  const box = document.getElementById("panel-speed-heatmap");
  if (!box) return;
  if (!heatmapDirty && box.childElementCount) return;
  heatmapDirty = false;
  const history = latestUsageHistory;
  const today = latestUsageDay || beijingDay();
  box.replaceChildren();
  const byDay = new Map(history.map(function (item) { return [item.day, item]; }));
  const thresholds = tokenHeatThresholds(history.map(function (item) { return item.tokens; }));
  const columns = heatmapCalendar(today, 26).columns;
  columns.forEach(function (days) {
    const column = document.createElement("div");
    column.className = "speed-heatmap-col";
    days.forEach(function (day) {
      const item = byDay.get(day);
      const tokens = Number(item && item.tokens) || 0;
      const cell = document.createElement("i");
      cell.dataset.level = String(day > today ? 0 : tokenHeatLevel(tokens, thresholds));
      if (day > today) {
        cell.classList.add("is-future");
        cell.title = shortDayLabel(day) + " · 未来";
      } else {
        cell.title = shortDayLabel(day) + " · " +
          (tokens > 0 ? compactTokenCount(tokens) + " tokens" : "无用量");
      }
      column.appendChild(cell);
    });
    box.appendChild(column);
  });
}

function renderSpeedDirectory(sources, sessions, idleCount) {
  const list = document.getElementById("panel-sources");
  list.replaceChildren();
  latestSpeedSources = Array.isArray(sources) ? sources : [];
  latestSpeedSessions = Array.isArray(sessions) ? sessions : [];
  latestSpeedIdleCount = Number(idleCount) || 0;
  const allSourceRows = latestSpeedSources;
  const activeSourceCount = allSourceRows.filter(function (source) {
    return Number(source.output_tokens_per_second) > 0 ||
      Number(source.generating_agents) > 0;
  }).length;
  const sourceRows = speedSourceFilter === "live"
    ? allSourceRows.filter(function (source) {
      return Number(source.output_tokens_per_second) > 0 ||
        Number(source.generating_agents) > 0;
    })
    : allSourceRows;
  const sessionRows = speedSourceFilter === "live"
    ? latestSpeedSessions.filter(function (session) { return !!session.generating; })
    : latestSpeedSessions;
  document.getElementById("panel-source-count").textContent =
    activeSourceCount + "/" + allSourceRows.length + " 活跃";
  document.getElementById("panel-session-count").textContent =
    sessionRows.length ? "最近 10 分钟 · " + sessionRows.length + " 个会话" : "暂无近期会话";
  renderSourceMix(allSourceRows);
  if (!sourceRows.length && !sessionRows.length) {
    const empty = document.createElement("div");
    empty.className = "agent-empty";
    empty.textContent = speedSourceFilter === "live"
      ? "当前没有正在生成的 Agent"
      : "未发现本机 Agent 数据源";
    list.appendChild(empty);
    return;
  }

  const sessionsBySource = new Map();
  sessionRows.forEach(function (session) {
    const key = String(session.source || "");
    if (!sessionsBySource.has(key)) sessionsBySource.set(key, []);
    sessionsBySource.get(key).push(session);
  });

  function renderAgentHead(options) {
    const hasSessions = options.related.length > 0;
    const stateKey = options.stateKey;
    const expanded = hasSessions
      ? (agentExpansion.has(stateKey)
        ? agentExpansion.get(stateKey)
        : options.generating || options.related.some(function (session) {
          return !!session.generating;
        }))
      : false;
    const head = document.createElement(hasSessions ? "button" : "div");
    head.className = "agent-head" + (hasSessions ? " agent-toggle" : "");
    if (hasSessions) {
      head.type = "button";
      head.setAttribute("aria-expanded", expanded ? "true" : "false");
      head.setAttribute("aria-controls", options.sessionsId);
      head.setAttribute(
        "aria-label",
        (expanded ? "收起 " : "展开 ") + options.label + " 的 " +
          options.related.length + " 个会话"
      );
    }
    const identity = document.createElement("div");
    identity.className = "agent-identity";
    identity.appendChild(sourceLogoNode(options.logoKey));
    const copy = document.createElement("div");
    copy.className = "agent-copy";
    const name = document.createElement("div");
    name.className = "agent-name";
    if (options.generating) {
      const dot = document.createElement("i");
      dot.className = "source-live-dot active";
      name.appendChild(dot);
    } else if (options.showIdleDot) {
      const dot = document.createElement("i");
      dot.className = "source-live-dot";
      name.appendChild(dot);
    }
    const label = document.createElement("span");
    label.textContent = options.label;
    name.appendChild(label);
    const sub = document.createElement("div");
    sub.className = "agent-sub";
    sub.textContent = options.subText;
    copy.appendChild(name);
    copy.appendChild(sub);
    identity.appendChild(copy);
    head.appendChild(identity);

    const side = document.createElement("div");
    side.className = "agent-head-side";
    const rate = document.createElement("div");
    rate.className = "agent-rate";
    const strong = document.createElement("b");
    strong.textContent = compactTokenRate(options.rate);
    rate.appendChild(strong);
    rate.appendChild(document.createTextNode(" tok/s"));
    if (options.rateSub) {
      const rateSub = document.createElement("small");
      rateSub.textContent = options.rateSub;
      rate.appendChild(rateSub);
    }
    side.appendChild(rate);
    if (hasSessions) {
      const chevron = document.createElement("span");
      chevron.className = "agent-chevron";
      chevron.setAttribute("aria-hidden", "true");
      chevron.innerHTML = '<svg viewBox="0 0 16 16" fill="none">' +
        '<path d="M3.4 5.8 8 10.2l4.6-4.4" stroke="currentColor" ' +
        'stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      side.appendChild(chevron);
    }
    head.appendChild(side);

    const body = appendSessionRows(options.related, options.sessionsId);
    if (!hasSessions) body.hidden = true;
    if (hasSessions && !expanded) body.hidden = true;
    const toggle = function () {
      const next = head.getAttribute("aria-expanded") !== "true";
      agentExpansion.set(stateKey, next);
      head.setAttribute("aria-expanded", next ? "true" : "false");
      head.setAttribute(
        "aria-label",
        (next ? "收起 " : "展开 ") + options.label + " 的 " +
          options.related.length + " 个会话"
      );
      body.hidden = !next;
      const card = body.closest(".agent-card");
      if (card) card.classList.toggle("is-collapsed", !next);
    };
    return {
      head: head,
      body: body,
      expanded: expanded,
      hasSessions: hasSessions,
      toggle: toggle,
    };
  }

  function appendSessionRows(related, sessionsId) {
    const nested = document.createElement("div");
    nested.className = "agent-sessions";
    nested.id = sessionsId;
    related
      .slice()
      .sort(function (a, b) {
        return Number(!!b.generating) - Number(!!a.generating);
      })
      .forEach(function (session) {
        const item = document.createElement("div");
        item.className = "agent-session";
        const main = document.createElement("div");
        main.className = "agent-session-main";
        const sessionDot = document.createElement("i");
        sessionDot.className = "source-live-dot" +
          (session.generating ? " active" : "");
        main.appendChild(sessionDot);
        const sessionCopy = document.createElement("div");
        sessionCopy.className = "agent-session-copy";
        const sessionName = document.createElement("span");
        sessionName.className = "agent-session-name";
        sessionName.textContent = session.label || "会话";
        sessionName.title = [
          session.label || "会话",
          session.model || "",
        ].filter(Boolean).join(" · ");
        const meta = document.createElement("span");
        meta.className = "agent-session-meta";
        meta.textContent = [
          session.model || "模型未知",
          session.generating ? "生成中" : "最近活跃",
        ].join(" · ");
        sessionCopy.appendChild(sessionName);
        sessionCopy.appendChild(meta);
        main.appendChild(sessionCopy);
        item.appendChild(main);
        const sessionRate = document.createElement("span");
        sessionRate.className = "agent-session-rate";
        sessionRate.textContent =
          compactTokenRate(session.output_tokens_per_second) + " tok/s";
        item.appendChild(sessionRate);
        nested.appendChild(item);
      });
    return nested;
  }

  // 整行空白（含卡片内边距）都可折叠；会话明细行本身不触发折叠。
  function bindAgentCardToggle(row, rendered) {
    if (!rendered.hasSessions) return;
    row.addEventListener("click", function (event) {
      const target = event.target;
      if (!target || !target.closest) return;
      if (target.closest(".agent-sessions")) return;
      rendered.toggle();
    });
  }

  sourceRows.forEach(function (source) {
    const sourceKey = String(source.source || "");
    const related = sessionsBySource.get(sourceKey) || [];
    sessionsBySource.delete(sourceKey);
    const row = document.createElement("article");
    row.className = "agent-card" +
      (Number(source.generating_agents) > 0 ? " generating" : "");
    const sessionsId = "agent-sessions-" + sourceKey.replace(/[^a-z0-9_-]/gi, "-");
    const rendered = renderAgentHead({
      stateKey: sourceKey,
      sessionsId: sessionsId,
      logoKey: source.source || source.label,
      label: source.label || source.source || "Agent",
      subText: "今日 " + compactTokenCount(Number(source.today_total_tokens) || 0) +
        (related.length ? " · " + related.length + " 个会话" : ""),
      rate: source.output_tokens_per_second,
      rateSub: Number(source.generating_agents) > 0 ? "正在生成" :
        (Number(source.today_total_tokens) > 0 ? "今日已用" : "待使用"),
      generating: Number(source.generating_agents) > 0,
      showIdleDot: true,
      related: related,
    });
    row.appendChild(rendered.head);
    row.appendChild(rendered.body);
    bindAgentCardToggle(row, rendered);
    if (!rendered.expanded && related.length) row.classList.add("is-collapsed");
    list.appendChild(row);
  });

  sessionsBySource.forEach(function (orphanSessions, sourceKey) {
    const row = document.createElement("article");
    const generating = orphanSessions.some(function (item) { return !!item.generating; });
    row.className = "agent-card" + (generating ? " generating" : "");
    const sessionsId = "agent-sessions-orphan-" +
      sourceKey.replace(/[^a-z0-9_-]/gi, "-");
    const rendered = renderAgentHead({
      stateKey: sourceKey,
      sessionsId: sessionsId,
      logoKey: sourceKey,
      label: orphanSessions[0] && orphanSessions[0].source_label || "其他 Agent",
      subText: orphanSessions.length + " 个近期会话",
      rate: orphanSessions.reduce(function (total, item) {
      return total + (Number(item.output_tokens_per_second) || 0);
      }, 0),
      rateSub: generating ? "正在生成" : "近期活跃",
      generating: generating,
      showIdleDot: false,
      related: orphanSessions,
    });
    row.appendChild(rendered.head);
    row.appendChild(rendered.body);
    bindAgentCardToggle(row, rendered);
    if (!rendered.expanded) row.classList.add("is-collapsed");
    list.appendChild(row);
  });

  // 今天没用过的 Agent 不再各占一张空卡片，只在末尾用一行提示数量。
  if (!list.children.length) {
    const empty = document.createElement("p");
    empty.className = "panel-sources-empty";
    empty.textContent = "今天还没有 Agent 使用记录，开始对话后这里会出现";
    list.appendChild(empty);
  } else if (Number(idleCount) > 0) {
    const hint = document.createElement("p");
    hint.className = "panel-sources-empty";
    hint.textContent = "另有 " + Number(idleCount) + " 个已配置的 Agent 今天未使用";
    list.appendChild(hint);
  }
}

function renderSourceMix(sources) {
  const track = document.getElementById("panel-source-mix-track");
  const label = document.getElementById("panel-source-mix-label");
  if (!track || !label) return;
  track.replaceChildren();
  const colors = ["var(--accent)", "#38bdf8", "var(--green)", "var(--amber)"];
  const rows = (Array.isArray(sources) ? sources : [])
    .map(function (source) {
      return {
        label: source.label || source.source || "Agent",
        value: Math.max(0, Number(source.output_tokens_per_second) || 0),
      };
    })
    .filter(function (source) { return source.value > 0; })
    .sort(function (a, b) { return b.value - a.value; });
  const total = rows.reduce(function (sum, source) { return sum + source.value; }, 0);
  if (!rows.length || total <= 0) {
    label.textContent = "暂无数据";
    return;
  }
  const top = rows.slice(0, 4);
  top.forEach(function (source, index) {
    const segment = document.createElement("i");
    segment.style.width = (source.value / total * 100).toFixed(1) + "%";
    segment.style.background = colors[index % colors.length];
    segment.title = source.label + " · " + Math.round(source.value / total * 100) + "%";
    track.appendChild(segment);
  });
  label.textContent = top.slice(0, 2).map(function (source) {
    return String(source.label).split(/\s+/)[0] + " " + Math.round(source.value / total * 100) + "%";
  }).join(" · ");
}

function formatUpdated(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

// animateOutput 按设置里的「数字显示方式」渲染面板大数字：
// roll 逐位滚轮、fade 平滑缓动、direct 直接替换。
function animateOutput(target) {
  if (!panelVisible || activeTab !== "speed") return;
  const el = document.getElementById("panel-speed-output");
  if (!el) return;
  const now = performance.now();
  const changed = Math.abs(target - animatedOutput) > 0.05;
  if (changed && lastSpeedCommitAt &&
      now - lastSpeedCommitAt < PANEL_SPEED_COMMIT_MS) {
    // 节流窗口内先记下最新值，窗口结束时补画一次；否则停止生成后最后
    // 一次变化会被永久丢掉，数字停在旧值上。
    pendingSpeedOutput = target;
    if (!pendingSpeedTimer) {
      pendingSpeedTimer = window.setTimeout(function () {
        pendingSpeedTimer = 0;
        const next = pendingSpeedOutput;
        pendingSpeedOutput = null;
        if (next != null) animateOutput(next);
      }, PANEL_SPEED_COMMIT_MS - (now - lastSpeedCommitAt));
    }
    return;
  }
  pendingSpeedOutput = null;
  lastSpeedCommitAt = now;
  if (animationFrame) cancelAnimationFrame(animationFrame);
  const reduced = window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const animate = shouldAnimateSpeed(speedDisplayMode, {
    first: !speedSeen,
    reducedMotion: reduced,
  });
  const text = compactTokenRate(target);
  el.setAttribute("aria-label", text + " tok/s");

  if (speedDisplayMode === "roll") {
    el.classList.add("roll");
    el.style.removeProperty("--roll-duration");
    setRoll(el, text);
    animatedOutput = target;
    speedSeen = true;
    return;
  }

  // fade / direct 是纯文本：拆掉滚轮结构，否则会残留 0-9 的列。
  if (el.classList.contains("roll")) {
    el.classList.remove("roll");
    el.removeAttribute("data-text");
    el.removeAttribute("data-len");
  }
  if (!animate) {
    el.textContent = text;
    animatedOutput = target;
    speedSeen = true;
    return;
  }
  if (speedDisplayMode === "direct") {
    el.textContent = text;
    animatedOutput = target;
    speedSeen = true;
    return;
  }
  const startValue = animatedOutput;
  const started = performance.now();
  function step(now) {
    const progress = Math.min(1, (now - started) / FADE_DURATION_MS);
    const value = progress >= 1
      ? target
      : fadeValue(startValue, target, progress);
    el.textContent = compactTokenRate(value);
    animatedOutput = value;
    if (progress < 1) animationFrame = requestAnimationFrame(step);
    else animationFrame = 0;
  }
  speedSeen = true;
  animationFrame = requestAnimationFrame(step);
}

function renderLiveSpeed(view) {
  if (!panelVisible) return;
  const output = Number(view && view.output_tokens_per_second) || 0;
  const generating = Number(view && view.generating_agents) || 0;
  const total = Math.max(0, Number(view && view.today_total_tokens) || 0);
  const changed = latestSpeedOutput !== output || latestTodayTokens !== total;
  latestSpeedOutput = output;
  latestSpeedActive = !!(view && view.active);
  latestTodayTokens = total;
  const badge = document.getElementById("speed-badge");
  badge.hidden = output <= 0 && generating === 0;
  badge.textContent = generating > 0 ? String(generating) : compactTokenRate(output);
  if (changed && activeTab === "pet") updatePetForDailyTokens(total);
}

function renderSpeed(raw) {
  if (!panelVisible) return;
  const view = raw ? asJSON(raw) : null;
  renderLiveSpeed(view);
  if (activeTab !== "speed") return;
  const card = document.getElementById("panel-speed");
  const output = latestSpeedOutput;
  card.classList.toggle("active", latestSpeedActive);

  if (!view) {
    document.getElementById("panel-speed-state").textContent = "速度读取失败";
    document.getElementById("panel-speed-title").textContent = "待机";
    document.getElementById("panel-speed-theme").textContent = "交通工具";
    document.getElementById("panel-speed-updated").textContent = "—";
    document.getElementById("panel-speed-agents").textContent = "0";
    document.getElementById("panel-speed-today").textContent = "0";
    document.getElementById("panel-peak-speed").textContent = "0";
    document.getElementById("panel-today-output").textContent = "0";
    document.getElementById("panel-today-input").textContent = "0";
    document.getElementById("panel-today-requests").textContent = "0";
    document.getElementById("panel-today-average").textContent = "0";
    document.getElementById("panel-source-count").textContent = "0 个 Agent";
    document.getElementById("panel-session-count").textContent = "暂无近期会话";
    latestSpeedRedline = DEFAULT_REDLINE;
    latestSpeedPeak = 0;
    renderPanelTitle(null);
    renderSpeedDirectory([], []);
    pushSpeedSample(speedHistory, 0);
    renderSparkline();
    animateOutput(0);
    return;
  }

  const generating = Number(view.generating_agents) || 0;
  const stateText = generating > 0 ? "正在生成 " + generating + " 个 Agent" :
    (view.active ? "最近一次响应已完成解码" : "当前空闲");
  document.getElementById("panel-speed-state").textContent = stateText;
  document.getElementById("panel-speed-updated").textContent =
    formatUpdated(view.updated_at);
  document.getElementById("panel-speed-title").textContent = view.title || "待机";
  document.getElementById("panel-speed-theme").textContent =
    view.title_theme || "交通工具";
  // 「活跃」按最近速度统计：DSH 按 step 批量落盘，两次 step 之间没有
  // generating，但界面仍显示保留速率，此时说 0 个 Agent 活跃是自相矛盾的。
  const activeAgents = (view.sources || []).filter(
    (source) => (Number(source.output_tokens_per_second) || 0) > 0).length;
  document.getElementById("panel-speed-agents").textContent =
    String(activeAgents || generating);
  document.getElementById("panel-speed-today").textContent =
    compactTokenCount(Number(view.today_total_tokens) || 0);
  latestSpeedRedline = Number(view.redline_tokens_per_second) || DEFAULT_REDLINE;
  latestSpeedPeak = Number(view.peak_today_tokens_per_second) || 0;
  document.getElementById("panel-peak-speed").textContent =
    compactTokenRate(latestSpeedPeak);
  document.getElementById("panel-today-output").textContent =
    compactTokenCount(Number(view.today_output_tokens) || 0);
  document.getElementById("panel-today-input").textContent =
    compactTokenCount(Number(view.today_input_tokens) || 0);
  document.getElementById("panel-today-requests").textContent =
    (Number(view.today_requests) || 0).toLocaleString("zh-CN");
  document.getElementById("panel-today-average").textContent =
    compactTokenRate(Number(view.today_average_tokens_per_second) || 0);
  renderPanelTitle(view);
  renderSpeedDirectory(view.sources || [], view.sessions || [],
    Number(view.idle_source_count) || 0);
  pushSpeedSample(speedHistory, output);
  renderSparkline();
  animateOutput(output);
  updateFooter();
}

function cancelPanelSpeedRelease() {
  if (!panelSpeedReleaseTimer) return;
  clearTimeout(panelSpeedReleaseTimer);
  panelSpeedReleaseTimer = 0;
}

function schedulePanelSpeedRelease() {
  if (!document.getElementById("panel-sources") || panelSpeedReleaseTimer) return;
  panelSpeedReleaseTimer = window.setTimeout(function () {
    panelSpeedReleaseTimer = 0;
    if (panelVisible && activeTab === "speed" && !document.hidden) return;
    const list = document.getElementById("panel-sources");
    const heatmap = document.getElementById("panel-speed-heatmap");
    const mix = document.getElementById("panel-source-mix-track");
    if (list) list.replaceChildren();
    if (heatmap) heatmap.replaceChildren();
    if (mix) mix.replaceChildren();
    const canvas = document.getElementById("panel-speed-sparkline");
    if (canvas) {
      canvas.width = 1;
      canvas.height = 1;
    }
    latestSpeedSources = [];
    latestSpeedSessions = [];
    latestUsageHistory = [];
    heatmapDirty = true;
  }, PANEL_SPEED_RELEASE_MS);
}

function cancelPanelCheckinRelease() {
  if (!panelCheckinReleaseTimer) return;
  clearTimeout(panelCheckinReleaseTimer);
  panelCheckinReleaseTimer = 0;
}

function schedulePanelCheckinRelease() {
  if (!document.getElementById("targets") || panelCheckinReleaseTimer) return;
  panelCheckinReleaseTimer = window.setTimeout(function () {
    panelCheckinReleaseTimer = 0;
    if (panelVisible && activeTab === "checkin" && !document.hidden) return;
    const targets = document.getElementById("targets");
    if (targets) targets.replaceChildren();
    panelLoadedOnce = false;
    lastStatusView = null;
    latestActivity = null;
    currentAccounts = [];
    currentTargets = [];
  }, PANEL_CHECKIN_RELEASE_MS);
}

async function refreshSpeed() {
  if (activeTab === "speed") cancelPanelSpeedRelease();
  try {
    renderSpeed(await Bound.TokenSpeedGet());
  } catch (_) {
    renderSpeed(null);
  }
  if (panelVisible && activeTab === "speed") await refreshUsageHistory();
}

// refreshUsageHistory 拉主窗口同一份按天 token 历史（FreeTokensLeaderboard），
// 小窗只取 day/history，不碰免费额度卡片。失败时保留上一次数据，不清空热力图。
async function refreshUsageHistory() {
  if (usageHistoryLoading) return;
  usageHistoryLoading = true;
  try {
    const board = asJSON(await Call.ByName(
      "qka/internal/gui.BoundService.FreeTokensLeaderboard"));
    if (!panelVisible || activeTab !== "speed") return;
    latestUsageHistory = board && Array.isArray(board.history) ? board.history : [];
    latestUsageDay = board && board.day ? String(board.day) : "";
    heatmapDirty = true;
    renderHeatmap();
    renderActivityMeta();
  } catch (_) {
    // 读取失败保留上一次历史：热力图宁可旧一点，也不要闪成空白。
  } finally {
    usageHistoryLoading = false;
  }
}

function updateFooter() {
  const count = document.getElementById("count");
  // 底部不再有全局「巡检」按钮：自动执行每 2 小时跑一次，账号卡里也有
  // 立即签到/立即活跃，这个入口属于重复且容易误触。宠物技能改为直接点
  // 宠物舞台（短按放技能、长按蓄力抛球），底部只留计数与导航。
  if (activeTab === "checkin") {
    count.innerHTML = "<b>" + currentAccounts.length + "</b> 个账号";
    return;
  }
  if (activeTab === "speed") {
    count.textContent = "自动刷新";
    return;
  }
  if (activeTab === "pet") {
    count.innerHTML = "<b>" + romanStage(currentSkillTier()) + "</b> / III 技能";
    return;
  }
}

function currentPet() {
  return pokemonById(selectedPetId) || POKEMON_CATALOG[0];
}

let panelTrayPetId = "";
let panelTrayCaught = null;
function syncPanelTrayIcon() {
  if (panelTrayPetId === selectedPetId) return;
  panelTrayPetId = selectedPetId;
  try {
    Events.Emit("pet-selected", { pet: selectedPetId });
  } catch (_) {}
}

function syncPanelTrayCaught() {
  const caught = panelPetIsCaught(selectedPetId);
  if (panelTrayCaught === caught) return;
  panelTrayCaught = caught;
  try {
    Events.Emit("pet-caught", { caught: caught });
  } catch (_) {}
}

function currentSkillTier() {
  return evolutionStageForDailyTokens(latestTodayTokens);
}

function romanStage(stage) {
  return ["I", "II", "III"][Math.max(0, Math.min(2, stage - 1))];
}

function evolutionThreshold(stage) {
  return POKEMON_EVOLUTION_THRESHOLDS[Math.max(0, Math.min(2, stage - 1))];
}

function petEffectIntensity() {
  const tier = currentSkillTier();
  if (tier < 3) return tier;
  const strengthened = Math.max(
    0,
    Math.min(
      1,
      (latestTodayTokens - POKEMON_EVOLUTION_THRESHOLDS[2]) /
        Math.max(1, POKEMON_MAX_DAILY_TOKENS - POKEMON_EVOLUTION_THRESHOLDS[2])
    )
  );
  return 3 + Math.round(strengthened * 2);
}

// 等待 3D 模块下载的宠物 id：同一只宠物不重复排队。
let petViewerPending = "";
// 单调递增的创建序号：A→B→A 快速切换会有两个同 id 的 Promise 在飞，
// 只比对 id 会让先回来的那个在已废弃的 canvas 上再建一个 WebGL 上下文。
let petViewerGen = 0;
// 当前 DOM 里画的是哪只宠物的 2D 立绘（3D 未创建时也要跟着切宠物更新）。
let petAvatarArtId = "";

function cancelPetViewerRelease() {
  if (!petViewerReleaseTimer) return;
  clearTimeout(petViewerReleaseTimer);
  petViewerReleaseTimer = 0;
}

function schedulePetViewerRelease() {
  if (petViewerPending) {
    petViewerGen++;
    petViewerPending = "";
  }
  if (!petViewer || petViewerReleaseTimer) return;
  petViewer.setEnabled(false);
  petViewerReleaseTimer = window.setTimeout(function () {
    petViewerReleaseTimer = 0;
    if (activeTab === "pet" && panelVisible && !document.hidden) return;
    petViewerGen++;
    petViewerPending = "";
    if (petViewer) petViewer.dispose();
    petViewer = null;
    petViewerPetId = "";
    petAvatarArtId = "";
  }, PET_VIEWER_RELEASE_MS);
}

function ensurePetViewer(pet) {
  if (!panelVisible || document.hidden) return;
  cancelPetViewerRelease();
  const avatar = document.getElementById("pet-avatar");
  if (petViewer && petViewerPetId === pet.id) {
    petViewer.setEffectIntensity(petEffectIntensity());
    return;
  }
  // 宠物页不可见时不下载 3D：面板默认停在签到页，首屏不该为隐藏页付 2.5MB。
  // 这里只保证 2D 立绘与当前宠物一致；activateTab 切到 pet 时会调用 renderPet
  // -> renderPetAvatar 再进来，走下面的真正加载路径。
  if (activeTab !== "pet") {
    // 在飞的加载结果作废：作废序号，否则切回宠物页会被拦住不加载。
    petViewerPending = "";
    petViewerGen++;
    if (!petViewer && petAvatarArtId !== pet.id) {
      petAvatarArtId = pet.id;
      petViewerPetId = pet.id;
      avatar.innerHTML =
        '<canvas class="pokemon-3d-canvas" aria-hidden="true"></canvas>' + pet.art;
      avatar.className = "pet-avatar pet-" + pet.id;
    }
    return;
  }
  // 同一只宠物的模块还在路上：DOM 已画好，等 then 里创建即可。
  if (petViewerPending === pet.id) return;

  if (petViewer) petViewer.dispose();
  petViewer = null;
  petViewerPetId = pet.id;
  petViewerPending = pet.id;
  petViewerGen++;
  const gen = petViewerGen;
  petAvatarArtId = pet.id;
  // 先上 2D 立绘 + is-loading，3D 就绪前不白屏。
  avatar.innerHTML =
    '<canvas class="pokemon-3d-canvas" aria-hidden="true"></canvas>' + pet.art;
  avatar.className = "pet-avatar pet-" + pet.id + " is-loading";
  loadPokemon3D().then(function (createPokemon3D) {
    // 竞态：加载期间切了宠物 / 重建过，这次结果作废。
    if (gen !== petViewerGen) return;
    if (petViewerPetId !== pet.id) return;
    petViewerPending = "";
    const canvas = avatar.querySelector(".pokemon-3d-canvas");
    if (!canvas) return;
    petViewer = createPokemon3D(canvas, {
      models: pet.stages.map(function (entry) { return entry.model; }),
      boneAdjust: pet.stages[0].pose || null,
      eyeMaterial: pet.eyeMaterial || null,
      eyeMesh: pet.eyeMesh || null,
      modelRotations: pet.stages.map(function (entry) { return entry.rotation || null; }),
      stage: 1,
      enabled: activeTab === "pet",
      effectIntensity: petEffectIntensity(),
      onLoading: function (loading) {
        if (petViewerPetId === pet.id) {
          avatar.classList.toggle("is-loading", loading !== false);
        }
      },
      onReady: function () {
        if (petViewerPetId !== pet.id) return;
        avatar.classList.remove("is-loading", "model-fallback");
        avatar.classList.add("is-3d");
        if (latestPointer.x !== null && latestPointer.y !== null) {
          applyGazeAtClient(latestPointer.x, latestPointer.y);
        }
      },
      onUnavailable: function () {
        if (petViewerPetId !== pet.id) return;
        avatar.classList.remove("is-3d", "is-loading");
        avatar.classList.add("model-fallback");
      },
      onError: function () {
        if (petViewerPetId !== pet.id) return;
        avatar.classList.remove("is-3d", "is-loading");
        avatar.classList.add("model-fallback");
      },
    });
    if (petViewer && !petViewer.isCapturing()) {
      petViewer.setCaught(panelPetIsCaught(pet.id) || petViewer.isCaught(), false);
    }
  }).catch(function () {
    // 模块下载/解析失败：退回 2D 立绘，与 onUnavailable 同一视觉状态。
    if (gen !== petViewerGen) return;
    petViewerPending = "";
    avatar.classList.remove("is-3d", "is-loading");
    avatar.classList.add("model-fallback");
  });
}

function renderPetAvatar(pet) {
  const avatar = document.getElementById("pet-avatar");
  const stageNode = document.getElementById("pet-stage");
  // 只在宠物页可见时才建 3D：面板默认停在签到页，隐藏页不该触发 2.5MB 下载。
  // activateTab 切到 pet 时会调用 renderPet，从而在这里补上加载。
  if (activeTab === "pet") ensurePetViewer(pet);
  if (stageNode) stageNode.classList.toggle("is-caught", panelPetIsCaught(pet.id));
  avatar.dataset.renderedPet = pet.id;
  avatar.dataset.evolution = "1";
  if (latestPointer.x !== null && latestPointer.y !== null) {
    requestAnimationFrame(function () {
      applyGazeAtClient(latestPointer.x, latestPointer.y);
    });
  }
}

function renderPet() {
  const pet = currentPet();
  const tier = currentSkillTier();
  const previousId = renderedPetId;
  const previousTier = renderedSkillTier;
  const changedTier = previousId === pet.id && previousTier > 0 &&
    tier !== previousTier;

  selectedPetId = pet.id;
  syncPanelTrayIcon();
  syncPanelTrayCaught();
  const stageNode = document.getElementById("pet-stage");
  stageNode.dataset.pet = pet.id;
  stageNode.dataset.evolution = "1";
  stageNode.style.setProperty("--pet-accent", pet.accent);
  renderPetAvatar(pet);
  renderedPetId = pet.id;
  renderedSkillTier = tier;

  document.getElementById("pet-name").textContent = pet.name;
  document.getElementById("pet-subtitle").textContent = pet.subtitle;
  document.getElementById("pet-current-speed").innerHTML =
    compactTokenRate(latestSpeedOutput) + " <small>tok/s</small>";
  document.getElementById("pet-today-tokens").textContent =
    compactTokenCount(latestTodayTokens);
  document.getElementById("pet-level").innerHTML =
    romanStage(tier) + "<small>技能等级</small>";
  document.getElementById("pet-stage-label").innerHTML =
    romanStage(tier) + " <small>/ III 技能</small>";

  // 进度条规则在 pokemon-art.js 的 skillProgressForDailyTokens 里单测：
  // 升级段按相邻阈值插值，满级后按 4 亿 → 10 亿继续强化。
  const progress = skillProgressForDailyTokens(latestTodayTokens);
  document.getElementById("pet-progress-title").textContent = progress.next
    ? "下一技能等级 · " + romanStage(progress.next)
    : (progress.capped ? "技能特效已达顶峰" : "技能特效强化中");
  document.getElementById("pet-progress-copy").textContent =
    compactTokenCount(latestTodayTokens) + " / " +
    compactTokenCount(progress.target) + " Token";
  document.getElementById("pet-progress").style.width = progress.percent + "%";

  document.querySelectorAll("button[data-pet-id]").forEach(function (button) {
    const candidate = petCatalog.find(function (entry) {
      return entry.id === button.dataset.petId;
    });
    const current = !!candidate && candidate.id === pet.id;
    button.disabled = false;
    button.classList.toggle("unlocked", !!candidate);
    button.classList.toggle("current", current);
    button.setAttribute("aria-pressed", current ? "true" : "false");
    const badge = document.createElement("span");
    badge.className = "pet-unlock-lock";
    badge.textContent = current ? "使用中" : "切换";
    button.replaceChildren(
      document.createTextNode((candidate && candidate.name) || "伙伴"),
      badge
    );
  });
  updateFooter();
  schedulePanelAutoSkill();
  return { pet, tier, previousTier, changedTier };
}

// applyGazeAtClient 用指针的屏幕坐标驱动眼神：指针在面板任意位置都有效，
// 舞台外会钳到最近边缘（朝那个方向看），不会因为指针离开舞台而突然回正。
function applyGazeAtClient(clientX, clientY) {
  const stage = document.getElementById("pet-stage");
  const avatar = document.getElementById("pet-avatar");
  if (!stage || !avatar) return;
  const stageRect = stage.getBoundingClientRect();
  const avatarRect = avatar.getBoundingClientRect();
  const aim = aimForClientPoint(clientX, clientY, stageRect, avatarRect);
  if (!aim) {
    resetPetGaze();
    return;
  }
  const nx = aim.x;
  const ny = aim.y;
  stage.style.setProperty("--pet-look-x", (nx * 6.4).toFixed(1) + "px");
  stage.style.setProperty("--pet-look-y", (ny * 4.2).toFixed(1) + "px");
  stage.style.setProperty("--pet-look-roll", (nx * 2.2).toFixed(1) + "deg");
  if (petViewer) petViewer.setPointer(nx, ny);
}

function resetPetGaze() {
  const stage = document.getElementById("pet-stage");
  if (!stage) return;
  stage.style.setProperty("--pet-look-x", "0px");
  stage.style.setProperty("--pet-look-y", "0px");
  stage.style.setProperty("--pet-look-roll", "0deg");
  if (petViewer) petViewer.resetPointer();
}

function updatePetForDailyTokens(total) {
  const previousTier = renderedSkillTier;
  latestTodayTokens = Math.max(0, Number(total) || 0);
  const rendered = renderPet();
  if (rendered.changedTier && previousTier > 0) {
    const pet = rendered.pet;
    speakPet(rendered.tier > previousTier
      ? "今日 Token 达到 " + compactTokenCount(evolutionThreshold(rendered.tier)) +
        "，「" + pet.name + "」技能提升到 " + romanStage(rendered.tier) + " 级。"
      : "今日 Token 重置，「" + pet.name + "」技能回到 " +
        romanStage(rendered.tier) + " 级。");
  }
  return rendered;
}

function selectPet(petId) {
  const pet = pokemonById(petId);
  if (!pet) return;
  selectedPetId = pet.id;
  syncPanelTrayIcon();
  syncPanelTrayCaught();
  writeStoredValue(petSelectedStorageKey, selectedPetId);
  latestPointer.x = null;
  latestPointer.y = null;
  resetPetGaze();
  clearPetSkill();
  renderPet();
  speakPet("轮到「" + pet.name + "」啦，技能等级 " + romanStage(currentSkillTier()));
}

document.querySelectorAll("button[data-pet-id]").forEach(function (button) {
  button.addEventListener("click", function () {
    selectPet(button.dataset.petId);
  });
});

function clampSkillPoint(value, max) {
  return Math.max(8, Math.min(max - 8, Number(value) || 0));
}

function skillZigzagPath(x1, y1, x2, y2, power) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.max(1, Math.hypot(dx, dy));
  const px = -dy / length;
  const py = dx / length;
  const segments = 7 + power;
  const points = [];
  for (let index = 0; index <= segments; index += 1) {
    const t = index / segments;
    const taper = Math.sin(Math.PI * t);
    const jitter = index === 0 || index === segments
      ? 0
      : (index % 2 ? 1 : -1) * (2.8 + power * .75) * taper;
    points.push([
      x1 + dx * t + px * jitter,
      y1 + dy * t + py * jitter,
    ]);
  }
  return "M" + points.map(function (point) {
    return point[0].toFixed(1) + " " + point[1].toFixed(1);
  }).join(" L");
}

// 实心技能形状：火焰不再是「粗描边直线」，而是带尖端与宽度的火舌轮廓；
// 水同理是锥形水柱。两者都从宠物身上指向落点，power 决定宽度/层数。
function skillFlameTonguePath(x1, y1, x2, y2, scale) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / length;
  const ny = dx / length;
  const half = 12 * scale;
  const tipX = x2 + dx / length * 10;
  const tipY = y2 + dy / length * 10;
  const mx = x1 + dx * .55;
  const my = y1 + dy * .55;
  const f = function (n) { return n.toFixed(1); };
  return "M" + f(x1) + " " + f(y1) +
    " Q" + f(x1 + dx * .18 + nx * half) + " " + f(y1 + dy * .18 + ny * half) +
    " " + f(mx + nx * half * .8) + " " + f(my + ny * half * .8) +
    " Q" + f(tipX + nx * half * .3) + " " + f(tipY + ny * half * .3) +
    " " + f(tipX) + " " + f(tipY) +
    " Q" + f(tipX - nx * half * .3) + " " + f(tipY - ny * half * .3) +
    " " + f(mx - nx * half * .8) + " " + f(my - ny * half * .8) +
    " Q" + f(x1 + dx * .18 - nx * half) + " " + f(y1 + dy * .18 - ny * half) +
    " " + f(x1) + " " + f(y1) + " Z";
}

function skillJetConePath(x1, y1, x2, y2, scale) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / length;
  const ny = dx / length;
  const w0 = 6 * scale;
  const w1 = 15 * scale;
  const tx = x2 + dx / length * 8;
  const ty = y2 + dy / length * 8;
  const f = function (n) { return n.toFixed(1); };
  return "M" + f(x1 + nx * w0) + " " + f(y1 + ny * w0) +
    " L" + f(tx + nx * w1) + " " + f(ty + ny * w1) +
    " L" + f(tx - nx * w1) + " " + f(ty - ny * w1) +
    " L" + f(x1 - nx * w0) + " " + f(y1 - ny * w0) + " Z";
}

function petSkillSvg(pet, targetX, targetY, rect, power) {
  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);
  const f = function (n) { return n.toFixed(1); };
  const cx = width * .5;
  const cy = height * .52;
  const effects = [];
  const count = pet.effect === "leaf" ? 12 + power : 9 + power;

  // 背景光爆：放射星芒 + 中心辉光，把宠物与粒子包成一个整体画面。
  const rays = [];
  for (let index = 0; index < 12; index += 1) {
    const angle = (index / 12) * Math.PI * 2;
    const angle2 = angle + Math.PI / 12 * .62;
    const R = Math.min(width, height) * .42 * (index % 2 ? .78 : 1.12);
    rays.push('M' + f(cx) + ' ' + f(cy) +
      ' L' + f(cx + Math.cos(angle - .06) * R) + ' ' + f(cy + Math.sin(angle - .06) * R) +
      ' Q' + f(cx + Math.cos(angle) * R * .72) + ' ' + f(cy + Math.sin(angle) * R * .72) +
      ' ' + f(cx + Math.cos(angle2) * R * .42) + ' ' + f(cy + Math.sin(angle2) * R * .42) + ' Z');
  }
  effects.push('<g class="skill-burst-rays">' + rays.map(function (d) {
    return '<path d="' + d + '"></path>';
  }).join('') + '</g>');
  effects.push('<ellipse class="skill-burst-halo" cx="' + f(cx) + '" cy="' + f(cy) +
    '" rx="' + f(Math.min(width, height) * .38) + '" ry="' + f(Math.min(width, height) * .32) + '"></ellipse>');

  // 统一的周身分布：四系共用同一个「半透明、环绕、向上飘」的构图，
  // 内容各是各的（火苗 / 电光 / 水泡 / 树叶），不遮挡立绘本体。
  for (let index = 0; index < count; index += 1) {
    const angle = index * 2.399 + .4;
    const radius = Math.min(width, height) * (.2 + (index % 4) * .065);
    const x = cx + Math.cos(angle) * radius * 1.15;
    const y = cy + Math.sin(angle) * radius * .82;
    const delay = index * 52;
    const front = index % 3 === 0;
    const style = '--dx:' + (((index * 13) % 18) - 9) + 'px;' +
      '--dy:' + (-20 - (index % 3) * 8) + 'px;animation-delay:' + delay + 'ms';
    let shape = '';

    if (pet.effect === "ember") {
      // 小火龙：一簇小簇火苗（半透明，不糊原图）
      const s = 7 + (index % 3) * 2.2;
      const outer = 'M' + f(x - s * .5) + ' ' + f(y) +
        ' Q' + f(x - s * .55) + ' ' + f(y - s * .75) + ' ' + f(x - s * .1) + ' ' + f(y - s * 1.25) +
        ' Q' + f(x + s * .05) + ' ' + f(y - s * 1.75) + ' ' + f(x + s * .16) + ' ' + f(y - s * 2.1) +
        ' Q' + f(x + s * .3) + ' ' + f(y - s * 1.2) + ' ' + f(x + s * .42) + ' ' + f(y - s * .72) +
        ' Q' + f(x + s * .55) + ' ' + f(y - s * .25) + ' ' + f(x + s * .5) + ' ' + f(y) + ' Z';
      const inner = 'M' + f(x - s * .24) + ' ' + f(y) +
        ' Q' + f(x - s * .28) + ' ' + f(y - s * .6) + ' ' + f(x + s * .05) + ' ' + f(y - s * 1.15) +
        ' Q' + f(x + s * .3) + ' ' + f(y - s * .55) + ' ' + f(x + s * .24) + ' ' + f(y) + ' Z';
      shape = '<g class="skill-float skill-flame-stream" style="' + style + '" data-depth="' + (front ? "front" : "back") + '">' +
        '<path class="outer" d="' + outer + '"></path><path class="inner" d="' + inner + '"></path></g>';
    } else if (pet.effect === "leaf") {
      // 妙蛙种子：半透明小叶片。外层 <g> 只做定位，内层 .skill-float 才做 CSS 动画：
      // 否则 animation 的 transform 会覆盖 translate，叶片全堆在原点看不见。
      const s = 13 + (index % 3) * 3;
      const d = 'M0 0 Q' + f(s * .6) + ' ' + f(-s * .85) + ' ' + f(s * 1.35) + ' ' + f(-s * .15) +
        ' Q' + f(s * .6) + ' ' + f(s * .7) + ' 0 0 Z';
      shape = '<g transform="translate(' + f(x) + ' ' + f(y) + ')">' +
        '<g class="skill-float" style="' + style + '" data-depth="' + (front ? "front" : "back") + '">' +
        '<g transform="rotate(' + (index * 37 - 20) + ')">' +
        '<path class="skill-vine" d="' + d + '"></path>' +
        '<path class="vein" d="M0 0 L' + f(s * 1.1) + ' ' + f(-s * .2) + '"></path>' +
        '</g></g></g>';
    } else if (pet.effect === "water") {
      // 杰尼龟：半透明水泡（基准样式）
      const r = 6 + (index % 4) * 3.4;
      shape = '<g class="skill-float skill-water-stream" style="' + style + '" data-depth="' + (front ? "front" : "back") + '">' +
        '<circle cx="' + f(x) + '" cy="' + f(y) + '" r="' + f(r) + '"></circle>' +
        '<circle class="glint" cx="' + f(x - r * .35) + '" cy="' + f(y - r * .38) + '" r="' + f(r * .22) + '"></circle></g>';
    } else {
      // 皮卡丘：周身短电弧
      const ex = x + Math.cos(angle) * 18;
      const ey = y + Math.sin(angle) * 18;
      const mx = x + Math.cos(angle + .5) * 9;
      const my = y + Math.sin(angle + .5) * 9;
      shape = '<path class="skill-line skill-bolt" style="animation-delay:' + delay + 'ms" ' +
        'd="M' + f(x) + ' ' + f(y) + ' L' + f(mx) + ' ' + f(my) + ' L' + f(ex) + ' ' + f(ey) + '"></path>';
    }
    effects.push(shape);
  }
  // 皮卡丘再加一圈落点电光球，把周身电弧收成一个整体。
  if (pet.effect === "electric") {
    effects.push('<circle class="skill-arc-ball" cx="' + f(cx) + '" cy="' + f(cy) +
      '" r="' + f(Math.min(width, height) * .24) + '"></circle>');
  }

  const defs = '<defs>' +
    '<radialGradient id="skill-grad-halo"><stop offset="0" stop-color="rgba(255,255,255,.9)"/>' +
      '<stop offset=".45" stop-color="rgba(255,190,80,.5)"/><stop offset="1" stop-color="rgba(255,255,255,0)"/></radialGradient>' +
    '<linearGradient id="skill-grad-rays" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="rgba(255,255,255,.85)"/><stop offset="1" stop-color="rgba(255,255,255,0)"/></linearGradient>' +
    '<linearGradient id="skill-grad-fire" x1="0" y1="1" x2="0" y2="0">' +
      '<stop offset="0" stop-color="#ff6a18"/><stop offset=".5" stop-color="#ffab35"/><stop offset="1" stop-color="#ffe799"/></linearGradient>' +
    '<linearGradient id="skill-grad-fire-inner" x1="0" y1="1" x2="0" y2="0">' +
      '<stop offset="0" stop-color="#ffe07a"/><stop offset="1" stop-color="#fff8d8"/></linearGradient>' +
    '<linearGradient id="skill-grad-leaf" x1="0" y1="1" x2="1" y2="0">' +
      '<stop offset="0" stop-color="#4ea56a"/><stop offset="1" stop-color="#c8f0a4"/></linearGradient>' +
    '<radialGradient id="skill-grad-bubble"><stop offset="0" stop-color="rgba(255,255,255,.5)"/>' +
      '<stop offset=".65" stop-color="rgba(140,220,250,.22)"/><stop offset="1" stop-color="rgba(210,245,255,.65)"/></radialGradient>' +
    '<radialGradient id="skill-grad-bolt"><stop offset="0" stop-color="#fffde7"/>' +
      '<stop offset=".55" stop-color="#ffe45f"/><stop offset="1" stop-color="rgba(255,210,50,0)"/></radialGradient>' +
    '</defs>';
  return '<svg class="pet-skill-vector is-' + pet.effect + '" viewBox="0 0 ' +
    width.toFixed(1) + " " + height.toFixed(1) +
    '" preserveAspectRatio="none" aria-hidden="true">' + defs + effects.join("") + "</svg>";
}

function clearPetSkill() {
  const stage = document.getElementById("pet-stage");
  const layer = document.getElementById("pet-skill-layer");
  const particles = document.getElementById("pet-particles");
  if (layer) layer.replaceChildren();
  if (particles) particles.replaceChildren();
  if (!stage) return;
  stage.classList.remove(
    "skill-leaf", "skill-ember", "skill-water", "skill-electric", "playing"
  );
}

function spawnPetEffect(pet, x, y, rect, options) {
  const ultimate = !!(options && options.ultimate);
  const stage = document.getElementById("pet-stage");
  const layer = document.getElementById("pet-skill-layer");
  const particles = document.getElementById("pet-particles");
  particles.replaceChildren();
  layer.replaceChildren();
  stage.classList.remove("skill-leaf", "skill-ember", "skill-water", "skill-electric");
  void stage.offsetWidth;
  stage.classList.add("skill-" + pet.effect);

  const counts = { leaf: 12, ember: 16, water: 14, electric: 12 };
  const power = ultimate ? 5 : petEffectIntensity();
  stage.style.setProperty("--fx-power", String(power));
  const targetX = clampSkillPoint(x, rect.width);
  const targetY = clampSkillPoint(y, rect.height);
  layer.innerHTML = petSkillSvg(pet, targetX, targetY, rect, power);

  const origins = {
    leaf: [rect.width * .5, rect.height * .72],
    ember: [rect.width * .5, rect.height * .47],
    water: [rect.width * .5, rect.height * .61],
    electric: [rect.width * .5, rect.height * .48],
  };
  const origin = origins[pet.effect] || [rect.width * .5, rect.height * .55];
  const baseCount = (counts[pet.effect] || 12) * (0.72 + power * 0.28);
  const count = Math.round(baseCount * (ultimate ? 1.9 : 1));
  for (let index = 0; index < count; index++) {
    const particle = document.createElement("i");
    particle.className = "pet-particle fx-" + pet.effect;
    const travel = .48 + (index % 5) * .07;
    particle.style.left =
      (origin[0] + (targetX - origin[0]) * travel).toFixed(1) + "px";
    particle.style.top =
      (origin[1] + (targetY - origin[1]) * travel).toFixed(1) + "px";
    particle.style.setProperty("--particle-accent", pet.accent);
    const angle = index / count * Math.PI * 2 + (index % 3) * 0.16;
    const distance = (18 + power * 4 + (index % 5) * 8) * (ultimate ? 1.45 : 1);
    particle.style.setProperty("--dx", Math.cos(angle) * distance + "px");
    particle.style.setProperty("--dy", Math.sin(angle) * distance + "px");
    particle.style.setProperty("--spin", (index % 2 ? -1 : 1) * (45 + index * 9) + "deg");
    particle.addEventListener("animationend", function () {
      particle.remove();
    }, { once: true });
    particles.appendChild(particle);
  }
  window.setTimeout(function () {
    stage.classList.remove("skill-leaf", "skill-ember", "skill-water", "skill-electric");
    layer.replaceChildren();
  }, 760 + power * 110);
}

// 捕获交互（与 Windows 迷你伙伴同一套手势）：轻点放技能、按住 ≥620ms 蓄力
// 松手投球；已捕获时点一下放出伙伴。结果用美漫风横幅给。
// 已捕获状态按宠物 id 存在 localStorage，和主窗口共用同一份记录。
const PET_CAUGHT_STORAGE_KEY = "qka.pet.caught.v1";
let petPressStart = 0;
let petChargeFrame = 0;
let petCharging = false;
let petPopupTimer = 0;

function showPetPopup(text, kind) {
  const popup = document.getElementById("pet-popup");
  const label = document.getElementById("pet-popup-text");
  if (!popup || !label) return;
  label.textContent = text;
  popup.className = "pet-popup" + (kind === "miss" ? " miss" : "");
  popup.hidden = false;
  // 重播入场动画：先清掉再强制回流一次。
  popup.style.animation = "none";
  void popup.offsetWidth;
  popup.style.animation = "";
  if (petPopupTimer) window.clearTimeout(petPopupTimer);
  petPopupTimer = window.setTimeout(function () {
    popup.hidden = true;
    petPopupTimer = 0;
  }, 2200);
}

function readPetCaughtMap() {
  try {
    const raw = localStorage.getItem(PET_CAUGHT_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_) {
    return {};
  }
}

function panelPetIsCaught(petId) {
  return !!readPetCaughtMap()[petId || selectedPetId];
}

function writePanelPetCaught(petId, caught) {
  const map = readPetCaughtMap();
  if (caught) map[petId] = true;
  else delete map[petId];
  try {
    localStorage.setItem(PET_CAUGHT_STORAGE_KEY, JSON.stringify(map));
  } catch (_) {}
}

function spawnPanelShockwave(count) {
  const stage = document.getElementById("pet-stage");
  if (!stage) return;
  const total = Math.max(1, Math.min(3, Number(count) || 1));
  for (let index = 0; index < total; index += 1) {
    const ring = document.createElement("span");
    ring.className = "pet-shockwave" + (index > 0 ? " second" : "");
    stage.appendChild(ring);
    ring.addEventListener("animationend", function () { ring.remove(); });
  }
}

// 技能演出：轻点宠物与自动释放共用同一套（随机目标点 + 2D 技能层 + 3D 特效）。
function playPanelSkill() {
  const pet = currentPet();
  const stage = document.getElementById("pet-stage");
  if (!stage) return;
  const rect = stage.getBoundingClientRect();
  const targetX = rect.width * (0.5 + (Math.random() - 0.5) * 0.46);
  const targetY = rect.height * (0.3 + Math.random() * 0.24);
  const avatar = document.getElementById("pet-avatar");
  if (avatar) {
    avatar.classList.remove("pounce", "ultimate");
    void avatar.offsetWidth;
    avatar.classList.add("pounce");
  }
  const power = petEffectIntensity();
  if (petViewer) petViewer.playSkill(pet.effect, power);
  // 档位越高圈越多：与 3D 粒子一起把「这次更强」讲清楚。
  spawnPanelShockwave(power >= 4 ? 3 : power >= 2 ? 2 : 1);
  const bubble = document.getElementById("pet-bubble");
  if (bubble) bubble.classList.remove("is-ultimate");
  speakPet(pet.messages[petMessageIndex++ % pet.messages.length]);
  spawnPetEffect(pet, targetX, targetY, rect);
  stage.classList.remove("playing");
  void stage.offsetWidth;
  stage.classList.add("playing");
}

// 自动释放（按 Token 档位定时）保留原入口名：轻点与自动走同一套演出。
function spawnPanelAutoSkill() {
  playPanelSkill();
}

function panelChargeUi(sweep) {
  const stage = document.getElementById("pet-stage");
  const gauge = document.getElementById("pet-gauge");
  const fill = document.getElementById("pet-charge-fill");
  const needle = document.getElementById("pet-charge-needle");
  const bubble = document.getElementById("pet-bubble");
  const position = Math.max(0, Math.min(1, Number(sweep.position) || 0));
  const perfect = Math.abs(position - CAPTURE_SWEEP.perfectCenter) <=
    CAPTURE_SWEEP.perfectHalfWidth;
  const percent = position * 100;
  if (stage) {
    stage.style.setProperty("--pet-charge", String(position));
    stage.style.setProperty("--pet-charge-pct", percent.toFixed(1) + "%");
  }
  if (fill) fill.style.width = percent.toFixed(1) + "%";
  if (needle) needle.style.left = percent.toFixed(1) + "%";
  if (gauge) gauge.classList.toggle("is-perfect", perfect);
  if (!bubble) return;
  if (perfect) {
    bubble.textContent = "PERFECT！松手投球";
  } else {
    const speed = Number(sweep.speed) || CAPTURE_SWEEP.baseSpeed;
    bubble.textContent = "指针进 PERFECT 再松手（×" +
      (speed / CAPTURE_SWEEP.baseSpeed).toFixed(1) + "）";
  }
}

function stopPanelChargeLoop() {
  if (!petChargeFrame) return;
  cancelAnimationFrame(petChargeFrame);
  petChargeFrame = 0;
}

function panelChargeTick() {
  petChargeFrame = 0;
  if (!petCharging) return;
  panelChargeUi(sweepProgress(performance.now() - petPressStart));
  petChargeFrame = requestAnimationFrame(panelChargeTick);
}

let petPressActive = false;

function beginPanelPetPress() {
  if (petViewer && (petViewer.isCapturing() || petViewer.isCharging())) return;
  petPressActive = true;
  petPressStart = performance.now();
  // 已捕获：按下不蓄力；松手时手势判为「放出」，不会误投第二球。
  if (panelPetIsCaught()) return;
  stopPanelChargeLoop();
  petCharging = true;
  const stage = document.getElementById("pet-stage");
  if (stage) stage.classList.add("is-charging");
  const avatar = document.getElementById("pet-avatar");
  if (avatar) avatar.classList.add("charge");
  if (petViewer) petViewer.setCharging(true);
  panelChargeUi({ position: 0, speed: CAPTURE_SWEEP.baseSpeed });
  petChargeFrame = requestAnimationFrame(panelChargeTick);
}

function endPanelPetPress(cancelled) {
  if (!petPressActive) return;
  petPressActive = false;
  const held = petPressStart ? performance.now() - petPressStart : 0;
  const sweep = sweepProgress(held);
  stopPanelChargeLoop();
  petCharging = false;
  petPressStart = 0;
  const stage = document.getElementById("pet-stage");
  if (stage) stage.classList.remove("is-charging");
  const avatar = document.getElementById("pet-avatar");
  if (avatar) avatar.classList.remove("charge");
  if (petViewer) petViewer.setCharging(false);
  panelChargeUi({ position: 0, speed: CAPTURE_SWEEP.baseSpeed });
  if (cancelled || !petViewer) return;
  // 手势与 Windows 迷你伙伴共用同一套纯函数：短按放技能，按住 ≥620ms 才投球，
  // 已捕获一律按「放出」处理，抓住演出中则忽略。
  const gesture = resolvePetGesture({
    heldMs: held,
    caught: panelPetIsCaught(),
    capturing: petViewer.isCapturing(),
  });
  if (gesture.action === "release") {
    releasePanelPetBall();
    return;
  }
  if (gesture.action === "skill") {
    playPanelSkill();
    schedulePanelAutoSkill();
    return;
  }
  if (gesture.action === "throw") {
    throwPanelBall(timingAccuracy(sweep.position));
  }
}

function throwPanelBall(accuracy) {
  if (!petViewer || petViewer.isCapturing() || panelPetIsCaught()) return;
  const pet = currentPet();
  const outcome = captureOutcome({ accuracy: accuracy, tier: currentSkillTier() });
  const bubble = document.getElementById("pet-bubble");
  if (bubble) {
    bubble.textContent = outcome.rating === "perfect"
      ? "完美投球！"
      : outcome.rating === "good" ? "投得不错…" : "这一球有点飘。";
  }
  if (outcome.rating === "perfect") spawnPanelShockwave(1);
  petViewer.throwBall({
    willDodge: outcome.dodged,
    willCatch: outcome.caught,
    onResolved: function (result) {
      const stageNode = document.getElementById("pet-stage");
      if (result.caught) {
        writePanelPetCaught(pet.id, true);
        syncPanelTrayCaught();
        if (stageNode) stageNode.classList.add("is-caught");
        showPetPopup("捕获成功！", "ok");
        if (bubble) bubble.textContent = "点精灵球放出伙伴";
        stopPetTalk();
        spawnPanelShockwave(2);
      } else {
        showPetPopup("捕获失败", "miss");
        if (bubble) {
          bubble.textContent = result.dodged
            ? "它躲开了！再来一球"
            : "球晃了两下弹开了…卡准 PERFECT 更稳";
        }
        schedulePetTalk();
      }
      schedulePanelAutoSkill();
    },
  });
}

// panelPetAction 供面板顶部的按钮使用：已捕获就放出，否则按完美判定投一球。
function panelPetAction() {
  if (panelPetIsCaught()) {
    releasePanelPetBall();
    return;
  }
  throwPanelBall(1);
}

function releasePanelPetBall() {
  if (!petViewer || !petViewer.isCaught()) return;
  const pet = currentPet();
  petViewer.releaseBall();
  writePanelPetCaught(pet.id, false);
  syncPanelTrayCaught();
  const stage = document.getElementById("pet-stage");
  if (stage) stage.classList.remove("is-caught");
  const bubble = document.getElementById("pet-bubble");
  if (bubble) bubble.textContent = pet.name + "回来了！";
  showPetPopup("回来了！", "ok");
  spawnPanelShockwave(1);
  schedulePanelAutoSkill();
  speakPet(pet.name + "回来啦！");
}

// ---------- 宠物自动说话（美漫气泡） ----------
// 每 9-15 秒随机说一句；技能演出也会占用同一条气泡。说话/技能互不打断
// 正在进行的手势（蓄力/捕获演出期间不自动说话）。
let petTalkTimer = 0;
let petTalkIndex = 0;

function speakPet(text) {
  const bubble = document.getElementById("pet-bubble");
  if (!bubble || !text) return;
  bubble.textContent = text;
  bubble.classList.remove("pop");
  void bubble.offsetWidth;
  bubble.classList.add("pop");
  schedulePetTalk();
}

function stopPetTalk() {
  window.clearTimeout(petTalkTimer);
  petTalkTimer = 0;
}

function schedulePetTalk() {
  stopPetTalk();
  if (!panelVisible || activeTab !== "pet" || document.visibilityState === "hidden" || panelPetIsCaught()) {
    return;
  }
  petTalkTimer = window.setTimeout(function () {
    petTalkTimer = 0;
    if (activeTab !== "pet" || document.visibilityState === "hidden" || panelPetIsCaught()) {
      return;
    }
    if (petViewer && (petViewer.isCapturing() || petViewer.isCharging())) {
      schedulePetTalk();
      return;
    }
    const pet = currentPet();
    const messages = pet.messages && pet.messages.length
      ? pet.messages
      : [pet.name + "在陪你写代码。"];
    speakPet(messages[petTalkIndex++ % messages.length]);
  }, 9000 + Math.random() * 6000);
}

let panelAutoSkillTimer = 0;
function schedulePanelAutoSkill() {
  if (!panelVisible || activeTab !== "pet" || panelPetIsCaught() || document.visibilityState === "hidden") {
    window.clearTimeout(panelAutoSkillTimer);
    panelAutoSkillTimer = 0;
    return;
  }
  if (panelAutoSkillTimer) return;
  panelAutoSkillTimer = window.setTimeout(function () {
    panelAutoSkillTimer = 0;
    if (activeTab !== "pet" || panelPetIsCaught() || document.visibilityState === "hidden") {
      schedulePanelAutoSkill();
      return;
    }
    if (!petViewer || petViewer.isCapturing() || petViewer.isCharging()) {
      schedulePanelAutoSkill();
      return;
    }
    spawnPanelAutoSkill();
    schedulePanelAutoSkill();
  }, autoSkillDelay(currentSkillTier()));
}

const petStage = document.getElementById("pet-stage");
// 眼神跟随监听整个文档：指针在面板任意位置移动都生效（舞台外自动钳到边缘）。
// 只挂 petStage 时，指针移到标题栏/统计区就完全没有事件，头会停在上一帧。
document.addEventListener("pointermove", function (event) {
  if (activeTab !== "pet") return;
  latestPointer.x = event.clientX;
  latestPointer.y = event.clientY;
  applyGazeAtClient(event.clientX, event.clientY);
}, { passive: true });
document.documentElement.addEventListener("pointerleave", function () {
  latestPointer.x = null;
  latestPointer.y = null;
  resetPetGaze();
});
document.addEventListener("visibilitychange", function () {
  if (petViewer) {
    petViewer.setEnabled(panelVisible && !document.hidden && activeTab === "pet");
  }
  schedulePanelAutoSkill();
  if (document.visibilityState === "hidden") {
    stopPetTalk();
    schedulePetViewerRelease();
    schedulePanelSpeedRelease();
    schedulePanelCheckinRelease();
  } else if (panelVisible) {
    if (activeTab === "speed") {
      cancelPanelSpeedRelease();
      if (!document.getElementById("panel-speed-heatmap").childElementCount) refreshSpeed();
    }
    if (activeTab === "checkin") {
      cancelPanelCheckinRelease();
      if (!panelLoadedOnce) refresh();
    }
    if (activeTab === "pet") {
      renderPet();
      schedulePetTalk();
    }
  }
});
window.addEventListener("blur", resetPetGaze);

petStage.addEventListener("pointerdown", function (event) {
  if (event.button !== 0) return;
  beginPanelPetPress();
});
// 松手/取消挂在 window 上：长按蓄力后即使指针滑出舞台再松手，也能正常结算，
// 不会出现「投出去了但没有任何结果提示」。
window.addEventListener("pointerup", function (event) {
  if (event.button !== undefined && event.button !== 0) return;
  endPanelPetPress(false);
});
window.addEventListener("pointercancel", function () { endPanelPetPress(true); });
petStage.addEventListener("keydown", function (event) {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  if (event.repeat) return;
  beginPanelPetPress();
});
petStage.addEventListener("keyup", function (event) {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  endPanelPetPress(false);
});
document.getElementById("pet-avatar").addEventListener("animationend", function () {
  this.classList.remove("pounce");
});
document.getElementById("pet-stage").addEventListener("animationend", function () {
  this.classList.remove("playing");
});

function applyTheme(theme) {
  if (theme === "light" || theme === "dark") {
    document.documentElement.dataset.theme = theme;
  } else {
    delete document.documentElement.dataset.theme;
  }
}

async function syncTheme() {
  try {
    const values = asJSON(await Bound.SettingsGet());
    applyTheme(values.theme || "system");
    // 面板与主窗口共用同一份性能模式设置；软件渲染时面板的玻璃也会降级。
    initPerformanceMode({ setting: values[PERFORMANCE_MODE_KEY] });
  } catch (_) {
    initPerformanceMode({ setting: "auto" });
  }
}

function hidePanel() {
  Events.Emit("collapse-panel");
  Window.Hide().catch(function () {});
}

function openMain() {
  Events.Emit("open-main");
  hidePanel();
}

document.getElementById("refresh").addEventListener("click", function () {
  if (activeTab === "speed") {
    refreshSpeed();
    return;
  }
  if (activeTab === "pet") {
    panelPetAction();
    return;
  }
  refresh();
});
document.getElementById("open-main-top").addEventListener("click", openMain);
document.getElementById("account-privacy").addEventListener("click", function () {
  toggleAccountPrivacy();
});
document.getElementById("quota-mode").addEventListener("click", function () {
  setQuotaMode(toggleQuotaMode(quotaMode));
});
document.getElementById("checkin-collapse-all").addEventListener("click", function () {
  if (!currentTargets.length) return;
  const next = nextGroupExpansion(currentTargets, expanded);
  document.querySelectorAll("#targets .app").forEach(function (app) {
    const target = app.dataset.target;
    if (expanded[target] !== next[target]) app.querySelector(".app-toggle").click();
  });
});
document.getElementById("settings").addEventListener("click", function () {
  Events.Emit("open-settings");
  hidePanel();
});
document.getElementById("collapse").addEventListener("click", hidePanel);
document.getElementById("open-main").addEventListener("click", openMain);
document.getElementById("quit").addEventListener("click", function () {
  Events.Emit("quit");
});

Events.On("accounts-updated", function () {
  accountQuotaCache.clear();
  if (activeTab === "checkin") refresh();
});
Events.On("accounts-changed", function () {
  accountQuotaCache.clear();
  if (activeTab === "checkin") refresh();
});

// 首次打开才创建窗口，脚本加载时首个 WindowShow 可能已发出。
let panelVisible = true;

Events.On("common:WindowShow", function (event) {
  if (event && event.sender && event.sender !== "panel") return;
  panelVisible = true;
  if (activeTab === "speed") cancelPanelSpeedRelease();
  if (activeTab === "checkin") {
    cancelPanelCheckinRelease();
    refresh();
  }
  Events.Emit("token-speed-detail", { full: activeTab === "speed" });
  refreshSpeed();
  if (activeTab === "pet") {
    if (petViewer) petViewer.setEnabled(true);
    renderPet();
    schedulePetTalk();
  }
});
Events.On("common:WindowHide", function (event) {
  if (event && event.sender && event.sender !== "panel") return;
  panelVisible = false;
  stopPetTalk();
  schedulePanelAutoSkill();
  schedulePetViewerRelease();
  schedulePanelSpeedRelease();
  schedulePanelCheckinRelease();
  Events.Emit("token-speed-detail", { full: false });
});
Events.On("tokenspeed-live-changed", function (event) {
  if (event && event.data) renderLiveSpeed(asJSON(event.data));
});
Events.On("tokenspeed-changed", function (event) {
  if (event && event.data) renderSpeed(event.data);
});
// ---------- 速度显示设置（与主窗口共用同一份 settings.json） ----------
async function loadSpeedDisplaySettings() {
  try {
    const values = asJSON(await Bound.SettingsGet());
    speedPollMillis = Number(values[SPEED_POLL_KEY]) || 500;
    speedDisplayMode = normalizeSpeedDisplay(values[SPEED_DISPLAY_KEY]);
    document.documentElement.style.setProperty(
      "--roll-duration", rollDurationFor(speedPollMillis) + "ms");
    // 设置变了就按新方式重画一次，不用等下一轮速度事件。
    speedSeen = false;
    animateOutput(latestSpeedOutput);
  } catch (_) {
    // 读取失败保留默认值：面板仍可用，只是动效按默认方式。
  }
}
Events.On("token-speed-settings-changed", function () {
  loadSpeedDisplaySettings();
});
loadSpeedDisplaySettings();

Events.On("theme-changed", function (event) {
  applyTheme(event && event.data);
});
Events.On("performance-changed", function (event) {
  initPerformanceMode({ setting: event && event.data });
});
syncPanelTrayIcon();
syncPanelTrayCaught();
activateTab(readStoredString(panelTabStorageKey, "checkin"), { persist: false });
refreshSpeed();
if (activeTab === "checkin") refresh();
syncTheme();
