// 免费额度页原型的渲染路径冒烟测试。
//
// 目的：原型的 DOM 结构、档位筛选、搜索排序、按钮语义、抽屉与五种数据状态
// 都在浏览器之外可验证；改完原型跑一次就知道有没有把行结构改坏。
// 不跑浏览器，所以它验证不了视觉与真实交互，只验证渲染路径。
//
// 运行：node design/win-ui/free-quota-page.smoke.mjs
import fs from "node:fs";
import assert from "node:assert/strict";
import vm from "node:vm";

const html = fs.readFileSync(new URL("./free-quota-page.html", import.meta.url), "utf8");
const script = html.match(/<script>\n\(function[\s\S]*?<\/script>/)[0]
  .replace(/^<script>/, "").replace(/<\/script>$/, "");

function parseCompound(part) {
  const out = { tag: null, cls: [], id: null, attr: null };
  const attrMatch = part.match(/\[([\w-]+)="([^"]*)"\]/);
  if (attrMatch) out.attr = { name: attrMatch[1], value: attrMatch[2] };
  let rest = part.replace(/\[[^\]]*\]/, "");
  const tagMatch = rest.match(/^[a-zA-Z][\w-]*/);
  if (tagMatch) { out.tag = tagMatch[0].toUpperCase(); rest = rest.slice(tagMatch[0].length); }
  const idMatch = rest.match(/#([\w-]+)/);
  if (idMatch) { out.id = idMatch[1]; rest = rest.slice(idMatch[0].length); }
  out.cls = (rest.match(/\.[\w-]+/g) || []).map((c) => c.slice(1));
  return out;
}
function matchCompound(node, spec) {
  if (spec.tag && node.tagName !== spec.tag) return false;
  if (spec.id && node.id !== spec.id) return false;
  if (spec.cls.length && !spec.cls.every((c) => node.classList.contains(c))) return false;
  if (spec.attr && node.getAttribute(spec.attr.name) !== spec.attr.value) return false;
  return true;
}
function matches(node, selector) {
  const parts = selector.trim().split(/\s+/);
  const last = parseCompound(parts[parts.length - 1]);
  if (!matchCompound(node, last)) return false;
  let ancestor = node.parent;
  for (let i = parts.length - 2; i >= 0; i -= 1) {
    const spec = parseCompound(parts[i]);
    let found = false;
    while (ancestor) {
      if (matchCompound(ancestor, spec)) { found = true; ancestor = ancestor.parent; break; }
      ancestor = ancestor.parent;
    }
    if (!found) return false;
  }
  return true;
}

class TextNode {
  constructor(data) { this.nodeType = 3; this.data = String(data); }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
}
class Node {
  constructor(tag) {
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    this.children = []; this.parent = null; this.attributes = {};
    this.dataset = {}; this._className = ""; this._innerHTML = "";
    this.listeners = {}; this.hidden = false; this.value = ""; this.id = "";
    this.disabled = false; this.title = ""; this.href = ""; this.target = ""; this.rel = "";
    this.style = {};
  }
  get className() { return this._className; }
  set className(v) { this._className = String(v); }
  get classList() {
    const self = this;
    const list = () => self._className.split(/\s+/).filter(Boolean);
    return {
      add(...names) { names.forEach((n) => { if (!list().includes(n)) self._className = list().concat(n).join(" "); }); },
      remove(n) { self._className = list().filter((x) => x !== n).join(" "); },
      contains(n) { return list().includes(n); },
      toggle(n, force) { const want = force === undefined ? !this.contains(n) : !!force; if (want) this.add(n); else this.remove(n); return want; },
    };
  }
  get textContent() {
    return this.children.map((c) => c.textContent).join("");
  }
  set textContent(v) { this.children = []; if (v !== "" && v !== null && v !== undefined) this.appendChild(new TextNode(v)); }
  set innerHTML(v) { this._innerHTML = String(v); }
  get innerHTML() { return this._innerHTML; }
  appendChild(node) { node.parent = this; this.children.push(node); return node; }
  replaceChildren(...nodes) { this.children = []; nodes.forEach((n) => this.appendChild(n)); }
  removeChild(node) { this.children = this.children.filter((c) => c !== node); }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn); }
  dispatch(type, event) {
    const evt = Object.assign({ target: this, stopped: false,
      stopPropagation() { this.stopped = true; }, preventDefault() {} }, event || {});
    let node = this;
    while (node) {
      (node.listeners[type] || []).slice().forEach((fn) => fn.call(node, evt));
      if (evt.stopped) break;
      node = node.parent;
    }
  }
  setAttribute(k, v) { this.attributes[k] = String(v); if (k === "id") this.id = String(v); }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; }
  focus() { doc.activeElement = this; }
  closest(sel) { let n = this; while (n) { if (n.matches && matches(n, sel)) return n; n = n.parent; } return null; }
  matches(sel) { return matches(this, sel); }
  querySelectorAll(sel) { const out = []; walk(this, (n) => { if (n !== this && matches(n, sel)) out.push(n); }); return out; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
function walk(node, fn) { fn(node); (node.children || []).forEach((c) => { if (c.nodeType === 1) walk(c, fn); }); }

const doc = new Node("html");
doc.documentElement = doc;
doc.activeElement = null;
doc.body = new Node("body");
doc.appendChild(doc.body);

const byId = new Map();
function make(tag, id, cls) {
  const n = new Node(tag);
  if (id) { n.setAttribute("id", id); byId.set(id, n); }
  if (cls) n.className = cls;
  return n;
}
// 页面骨架：只需要 JS 真正访问到的节点。
["stats", "today-yuan", "today-note", "updated", "banner", "list", "count", "search",
 "sort-btn", "sort-menu", "drawer-title", "drawer-body", "drawer-foot", "scrim", "drawer",
 "drawer-close", "toast", "dev-toggle", "dev-body", "dev-modes", "dev-themes", "nav",
 "refresh", "top-refresh", "top-search",
 // 徽章视图：视图切换、集章册、宠物面板、排行榜
 "viewswitch", "vs-count-list", "vs-count-deck", "deck-view", "deck", "pet-panel", "board"].forEach((id) => {
  const tag = id === "search" ? "input" : (id === "count" ? "span" : "div");
  doc.body.appendChild(make(tag, id));
});
const fixtureEl = make("script", "fixture");
fixtureEl.textContent = html.match(/<script id="fixture" type="application\/json">([\s\S]*?)<\/script>/)[1];
doc.body.appendChild(fixtureEl);

const nav = byId.get("nav");
[["apps", "应用管理"], ["speed", "Token 速度"], ["freetokens", "免费额度"],
 ["pet", "宠物设置"], ["logs", "日志"], ["settings", "设置"]].forEach(([tab, label]) => {
  const b = new Node("button");
  b.dataset.tab = tab;
  b.textContent = label;
  nav.appendChild(b);
});
const viewswitch = byId.get("viewswitch");
[["list", "额度列表"], ["deck", "我的徽章"]].forEach(([view, label]) => {
  const b = new Node("button");
  b.className = "vs-btn";
  b.dataset.view = view;
  b.textContent = label;
  viewswitch.appendChild(b);
});
const devModes = byId.get("dev-modes");
[["ok", "正常"], ["loading", "加载中"], ["stale", "刷新失败"], ["error", "完全失败"], ["empty", "空数据"]]
  .forEach(([mode, label]) => {
    const b = new Node("button");
    b.className = "dev-btn";
    b.dataset.mode = mode;
    b.textContent = label;
    devModes.appendChild(b);
  });
const devThemes = byId.get("dev-themes");
[["light", "浅色"], ["dark", "深色"]].forEach(([theme, label]) => {
  const b = new Node("button");
  b.className = "dev-btn";
  b.dataset.theme = theme;
  b.textContent = label;
  devThemes.appendChild(b);
});

doc.getElementById = (id) => byId.get(id) || null;
doc.querySelector = (sel) => doc.querySelectorAll(sel)[0] || null;
doc.querySelectorAll = (sel) => {
  const out = [];
  walk(doc.body, (n) => { if (matches(n, sel)) out.push(n); });
  return out;
};
doc.addEventListener = () => {};
doc.removeEventListener = () => {};
doc.createElement = (tag) => new Node(tag);

const timers = [];
const sandbox = {
  document: doc,
  window: { open() {} },
  Intl, Date, Math, JSON, console, parseInt, parseFloat, isFinite, String, Number, Object, Array, Boolean, Error,
  setTimeout: (fn, ms) => { timers.push(fn); return timers.length; },
  clearTimeout: () => {},
};
vm.createContext(sandbox);
vm.runInContext(script, sandbox, { filename: "free-quota-page.html" });

const list = byId.get("list");
const stats = byId.get("stats");
const rows = () => list.querySelectorAll("article.row");
const groups = () => list.querySelectorAll("section.group");
const buttons = (row) => row.querySelectorAll("button");
const statButtons = () => stats.querySelectorAll("button.stat");

// 1. 首屏：全部档 → 三段分组
assert.equal(rows().length, 26, "首屏应渲染 26 行");
assert.equal(groups().length, 3, "全部档应有 3 个分组");
assert.equal(groups()[0].querySelectorAll("article.row").length, 3, "可直接使用 3 条");
assert.equal(groups()[1].querySelectorAll("article.row").length, 10, "待配置 10 条");
assert.equal(groups()[2].querySelectorAll("article.row").length, 13, "仅展示 13 条");
assert.equal(byId.get("today-yuan").textContent, "¥175.7", "今日折算金额");
assert.equal(statButtons().length, 4, "4 张档位卡");
assert.equal(statButtons().map((b) => b.textContent).join("|").includes("全部"), true);

// 2. 每行都有且只有一个动作按钮，且都有文字
for (const row of rows()) {
  const acts = buttons(row).filter((b) => b.classList.contains("btn"));
  assert.equal(acts.length, 1, "每行恰好一个动作按钮");
  assert.ok(acts[0].textContent.trim().length > 0, "动作按钮必须有文字");
}
// 3. none 档 13 行全部是「去领取」，并带外链图标
const noneRows = groups()[2].querySelectorAll("article.row");
for (const r of noneRows) {
  const btn = buttons(r).find((b) => b.classList.contains("btn"));
  assert.equal(btn.textContent.trim(), "去领取");
  assert.ok(btn.querySelector(".btn-ext"), "去领取必须带外链图标");
}
// 4. 每行标题都是真链接且带外链图标
for (const row of rows()) {
  const a = row.querySelectorAll("a.title-link")[0];
  assert.ok(a, "标题必须是真链接");
  assert.equal(a.target, "_blank");
  assert.ok(a.querySelector(".ext"), "标题必须带外链图标");
}
// 5. 切档位
statButtons()[3].dispatch("click");
assert.equal(rows().length, 13, "切到仅展示后应只剩 13 行");
assert.equal(groups().length, 1, "单档只有一个分组");
statButtons()[0].dispatch("click");
assert.equal(rows().length, 26, "切回全部恢复 26 行");

// 6. 搜索
const search = byId.get("search");
search.value = "实名";
search.dispatch("input");
assert.equal(rows().length, 6, "搜索「实名」应命中 6 条");
search.value = "不存在的厂商";
search.dispatch("input");
assert.equal(rows().length, 0, "无结果");
assert.ok(list.querySelectorAll(".state").length === 1, "无结果应显示空态");
assert.ok(list.textContent.includes("清空搜索"), "空态要给恢复动作");
search.value = "";
search.dispatch("input");
assert.equal(rows().length, 26, "清空搜索恢复");

// 7. 抽屉：点「去签到」→ 抽屉打开 → 模拟签到 → 行状态变化
const readyRow = groups()[0].querySelectorAll("article.row")[0];
const checkinBtn = buttons(readyRow).find((b) => b.classList.contains("btn"));
checkinBtn.dispatch("click");
assert.equal(byId.get("drawer").hidden, false, "抽屉应打开");
assert.ok(byId.get("drawer-title").textContent.includes("签到"), "抽屉标题");
assert.ok(byId.get("drawer-body").textContent.includes("去向：QKA 内部"), "抽屉要说明去向");
const mockBtn = byId.get("drawer-body").querySelectorAll("button").find((b) => b.textContent.includes("模拟签到"));
assert.ok(mockBtn, "签到档要有模拟签到");
mockBtn.dispatch("click");
assert.equal(byId.get("drawer").hidden, true, "签到后抽屉关闭");
assert.ok(rows()[0].textContent.includes("今日已签到"), "行状态应变成今日已签到");
assert.ok(buttons(rows()[0]).find((b) => b.classList.contains("btn")).disabled, "已签到的按钮应禁用");

// 8. 状态演示：加载中 / 完全失败 / 空数据 / 刷新失败
const modeBtn = (mode) => devModes.querySelectorAll("button").find((b) => b.dataset.mode === mode);
modeBtn("loading").dispatch("click", { target: modeBtn("loading") });
assert.ok(list.querySelectorAll(".skeleton").length === 5, "加载中应显示 5 条骨架");
modeBtn("error").dispatch("click", { target: modeBtn("error") });
assert.ok(list.textContent.includes("暂时读不到"), "完全失败应显示错误态");
assert.ok(list.textContent.includes("重试"), "错误态要给重试");
modeBtn("empty").dispatch("click", { target: modeBtn("empty") });
assert.ok(list.textContent.includes("暂时没有可展示的额度"), "空数据应有说明");
modeBtn("stale").dispatch("click", { target: modeBtn("stale") });
assert.equal(byId.get("banner").hidden, false, "刷新失败应显示横幅");
assert.ok(byId.get("banner").textContent.includes("刷新失败"), "横幅文案");
modeBtn("ok").dispatch("click", { target: modeBtn("ok") });
assert.equal(rows().length, 26, "恢复正常");

// 9. 刷新：骨架 → 恢复
modeBtn("loading").dispatch("click", { target: modeBtn("loading") });
byId.get("refresh").dispatch("click");
assert.ok(list.querySelectorAll(".skeleton").length === 5, "刷新中显示骨架");
timers.forEach((fn) => fn());
assert.equal(rows().length, 26, "刷新后恢复列表");

// 10. 主题切换
const themeBtn = byId.get("dev-themes").querySelectorAll("button").find((b) => b.dataset.theme === "dark");
themeBtn.dispatch("click", { target: themeBtn });
assert.equal(doc.documentElement.dataset.theme, "dark", "深色主题");

// 11. hidden 语义兜底：作者样式里带 display 的组件（.banner/.drawer/.dev-body）
//     会盖掉浏览器默认的 [hidden]{display:none}，漏掉兜底就会露出一条空壳。
const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
assert.ok(
  /\[hidden\]\s*\{[^}]*display:\s*none/.test(css),
  "CSS 必须有 [hidden]{display:none} 兜底，否则空状态条/抽屉会露出空壳"
);
["banner", "drawer", "dev-body", "sort-menu", "toast", "scrim"].forEach((id) => {
  assert.ok(
    new RegExp(`id="${id}"[^>]*hidden`).test(html) || id === "dev-body",
    `${id} 初始应带 hidden 属性`
  );
});

// 12. 徽章视图：视图切换、五档换算、道馆升级、宠物解锁、榜单、点亮流程
const deck = byId.get("deck");
const deckView = byId.get("deck-view");
const petPanel = byId.get("pet-panel");
const board = byId.get("board");
const viewBtns = byId.get("viewswitch").querySelectorAll(".vs-btn");
const deckBtn = viewBtns.find((b) => b.dataset.view === "deck");
const listBtn = viewBtns.find((b) => b.dataset.view === "list");

// 12.1 切到徽章视图：列表隐藏，集章册出现
deckBtn.dispatch("click", { target: deckBtn });
assert.equal(byId.get("list").hidden, true, "徽章视图应隐藏额度列表");
assert.equal(deckView.hidden, false, "徽章视图应显示集章册");
assert.equal(byId.get("search").hidden, true, "徽章视图隐藏搜索框");
assert.equal(byId.get("vs-count-deck").textContent, "14", "已点亮徽章数应为 14");

// 12.2 五档徽章：普通/稀有/史诗/传说/钻石各有对应类名
const medals = deck.querySelectorAll("div.medal");
const medalClasses = new Set(medals.map((m) => m.className));
["plain", "rare", "epic", "legendary", "diamond"].forEach((t) => {
  assert.ok(
    [...medalClasses].some((c) => c.includes(t)),
    `集章册应出现 ${t} 档徽章`
  );
});

// 12.3 档位换算：连签天数 → 稀有度
//     doubao-work 连签 12 天 = 史诗；inkstone 连签 31 天 = 钻石；
//     autoclaw ¥11 一次性 = 稀有；zhipu-qingyan ¥4 = 普通。
const slotByDeal = (id) => deck.querySelectorAll("button.badge-slot").find((s) => s.dataset.deal === id);
assert.ok(slotByDeal("doubao-work").className.includes("is-obtained"), "doubao-work 已点亮");
assert.ok(slotByDeal("doubao-work").querySelectorAll("div.medal")[0].className.includes("epic"), "连签 12 天 = 史诗");
assert.ok(slotByDeal("inkstone").querySelectorAll("div.medal")[0].className.includes("diamond"), "连签 31 天 = 钻石");
assert.ok(slotByDeal("autoclaw").querySelectorAll("div.medal")[0].className.includes("rare"), "¥11 一次性 = 稀有");
assert.ok(slotByDeal("zhipu-qingyan").querySelectorAll("div.medal")[0].className.includes("plain"), "¥4 = 普通");
assert.ok(slotByDeal("monkeycode").className.includes("is-ghost"), "未领取的应是 ghost");

// 12.4 道馆分区：4 个馆，每馆带馆徽与进度
const gymSecs = deck.querySelectorAll("section.gym-sec");
assert.equal(gymSecs.length, 4, "应有 4 座道馆");
assert.ok(gymSecs[0].querySelectorAll("div.gym-medal").length === 1, "每个馆应有馆徽");
assert.ok(gymSecs[0].querySelectorAll("span.gym-prog-text").length === 1, "每个馆应有进度文字");

// 12.5 宠物解锁：未集齐的馆 → 宠物锁定；火箭队/喵喵是彩蛋
const petCards = petPanel.querySelectorAll("div.pet-card");
const petLocks = petPanel.querySelectorAll("div.pet-lock");
assert.equal(petCards.length + petLocks.length, 6, "宠物面板应覆盖 6 只宠物（4 基础 + 2 彩蛋）");
assert.ok(petLocks.length > 0, "未集齐道馆时应显示锁定宠物");
assert.ok(
  [...petLocks].some((p) => p.querySelectorAll("span.pet-card-tag").length === 1),
  "应有彩蛋宠物处于锁定态"
);

// 12.6 榜单：opt-in 开关
assert.ok(board.querySelectorAll("div.board-row").length === 0, "未加入榜单时不应有榜单行");
const boardOpt = board.querySelectorAll("button")[0];
boardOpt.dispatch("click", { target: boardOpt });
assert.ok(board.querySelectorAll("div.board-row").length > 0, "加入榜单后应显示排名行");
const ranks = board.querySelectorAll("span.rank").map((r) => r.textContent);
assert.equal(ranks[0], "1", "榜单首行是第 1 名");
assert.ok(
  board.querySelectorAll("span.you-tag").length === 1,
  "榜单里应标记「我」"
);

// 12.7 点亮流程：未点亮的徽章点开抽屉 → 模拟点亮 → 计数 +1
const before = Number(byId.get("vs-count-deck").textContent);
const ghostSlot = slotByDeal("monkeycode");
assert.ok(ghostSlot.className.includes("is-ghost"), "monkeycode 初始应为 ghost");
ghostSlot.dispatch("click", { target: ghostSlot });
assert.equal(byId.get("drawer").hidden, false, "点徽章应打开抽屉");
// monkeycode 没有 QKA 插件（tier=none），走官网领取 + 手动点亮分支。
const litBtn = byId.get("drawer-body").querySelectorAll("button")
  .find((b) => b.textContent === "模拟点亮" || b.textContent === "我领到了");
assert.ok(litBtn, "抽屉里应有点亮动作按钮（模拟点亮 / 我领到了）");
litBtn.dispatch("click", { target: litBtn });
assert.equal(Number(byId.get("vs-count-deck").textContent), before + 1, "点亮后徽章数 +1");

// 12.8 切回列表视图
listBtn.dispatch("click", { target: listBtn });
assert.equal(byId.get("list").hidden, false, "切回列表视图应显示列表");
assert.equal(deckView.hidden, true, "切回列表应隐藏集章册");

console.log("✅ 原型渲染路径冒烟测试全部通过（12 组断言）");
