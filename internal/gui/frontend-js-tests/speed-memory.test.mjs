import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { createSpeedUsageView } from "../frontend/assets/speed-usage.js";
import { nextGroupExpansion } from "../frontend/assets/group-collapse.js";

// 仅记录组件的写入和监听器，不需要浏览器或 WebGL。
function element() {
  return {
    dataset: {}, style: { setProperty() {} }, listeners: {}, innerHTML: "",
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener(name, handler) { this.listeners[name] = handler; },
    children: [],
    get childElementCount() { return this.children.length; },
    appendChild(child) { child.parentNode = this; this.children.push(child); },
    replaceChildren() { this.innerHTML = ""; this.children = []; },
    setAttribute() {},
    showModal() { this.open = true; },
    close() { this.open = false; this.listeners.close?.(); },
    querySelector(selector) {
      const cls = selector.startsWith(".") ? selector.slice(1) : null;
      if (!cls) return null;
      return this.children
        .flatMap(child => [child, ...child.children])
        .find(child => String(child.className).split(/\s+/).includes(cls)) || null;
    },
    // 真实 DOM 的 .click() 会冒泡：分组头整行可点后，点标题按钮实际触发
    // 的是 head 上的监听器。
    click() {
      let node = this;
      while (node && !node.listeners.click) node = node.parentNode;
      node?.listeners.click();
    },
  };
}

test("折叠组不创建账号卡，单组和全部展开都只创建一次", () => {
  const script = readFileSync(new URL("../frontend/assets/panel.js", import.meta.url), "utf8");
  const nodes = new Map();
  function getElementById(id) {
    if (!nodes.has(id)) nodes.set(id, element());
    return nodes.get(id);
  }
  function createElement() {
    return element();
  }
  const created = [];
  getElementById("summary-attention").closest = () => null;
  const context = {
    document: { createElement, getElementById, querySelectorAll: () => getElementById("targets").children },
    expanded: {}, nextGroupExpansion, syncPrivacyToggle() {}, needsAttention: () => false,
    primaryOperation: () => null, providerForTarget: id => ({ id }), providerMarkNode: element,
    summaryFor: () => ({}), applyQuotaDial() {}, fillGroupQuota() {},
    syncQuotaModeButtons() {}, syncPanelCollapseButton() {}, updateFooter() {},
    accountNode(account) { created.push(account.target); return element(); },
  };
  runInNewContext(script.slice(script.indexOf("function render(view)"), script.indexOf("function showMessage(")) +
    script.slice(script.indexOf('document.getElementById("checkin-collapse-all").addEventListener'),
      script.indexOf('document.getElementById("settings").addEventListener')), context);
  context.render({ accounts: [{ target: "a" }, { target: "a" }, { target: "b" }] });
  assert.deepEqual(created, []);
  const head = getElementById("targets").children[0];
  const toggle = head.querySelector(".app-toggle");
  toggle.click();
  assert.deepEqual(created, ["a", "a"]);
  // 回归：分组头整行都可点，点在额度文案区（非按钮子节点）也必须展开；
  // 且按钮/箭头靠冒泡触发，一次点击只能翻一次状态。卡片下方的账号列表
  // 区域不触发折叠。
  const headBlock = head.querySelector(".app-head");
  const quotaArea = headBlock.querySelector(".summary");
  quotaArea.click();
  assert.deepEqual(context.expanded, { a: false, b: false });
  headBlock.click();
  assert.deepEqual(context.expanded, { a: true, b: false });
  assert.deepEqual(created, ["a", "a"]);
  const toggleAll = getElementById("checkin-collapse-all").listeners.click;
  toggleAll();
  assert.deepEqual(context.expanded, { a: false, b: false });
  toggleAll();
  assert.deepEqual(context.expanded, { a: true, b: true });
  assert.deepEqual(created, ["a", "a", "b"]);
});

test("排行榜和来源明细仅在打开时渲染，关闭后释放，重开显示最新数据", (t) => {
  const nodes = new Map();
  function get(selector) {
    if (!nodes.has(selector)) nodes.set(selector, element());
    return nodes.get(selector);
  }
  globalThis.document = { createElement: element, createElementNS: element };
  globalThis.window = { matchMedia: () => ({ matches: true }) };
  t.after(() => { delete globalThis.document; delete globalThis.window; });
  const view = createSpeedUsageView({ querySelector: get, querySelectorAll: () => [] });
  const ranks = get("#su-modal-rank-list");
  const sources = get("#su-source-rows");
  view.setBoard({ history: [] });
  view.setLive({
    sources: [{ source: "alpha", today_total_tokens: 321 }],
    sessions: [{ source: "alpha", generating: true, model: "model-A" }],
    today_by_model: [{ model: "first", tokens: 10 }],
  });
  assert.equal(ranks.innerHTML.length, 0);
  assert.equal(sources.innerHTML.length, 0);
  assert.equal(get("#su-model-count").textContent, "1 个模型");
  get("#su-open-ranks").listeners.click();
  assert.equal(ranks.innerHTML.match(/data-rank-row/g).length, 100);
  get("#su-rank-dialog").close();
  assert.equal(ranks.innerHTML.length, 0);
  get("#su-open-sources").listeners.click();
  assert.match(sources.innerHTML, /alpha/);
  assert.match(sources.innerHTML, /正在生成/);
  assert.match(sources.innerHTML, /model-A/);
  assert.match(sources.innerHTML, /321/);
  get("#su-source-dialog").close();
  view.setLive({ sources: [{ source: "beta" }] });
  assert.equal(sources.innerHTML.length, 0);
  get("#su-open-sources").listeners.click();
  assert.match(sources.innerHTML, /beta/);
  assert.doesNotMatch(sources.innerHTML, /alpha/);
  const cells = get("#su-heat-grid").children.flatMap(column => column.children).filter(cell => !cell.disabled);
  assert.ok(cells.length > 170);
  assert.equal(new Set(cells.map(cell => cell.listeners.click)).size, 1);
  cells[0].listeners.click({ currentTarget: cells[0] });
  cells[1].listeners.mouseenter({ currentTarget: cells[1] });
  assert.ok(get("#su-heat-detail").innerHTML.includes(cells[1].dataset.day));
  cells[1].listeners.mouseleave();
  assert.ok(get("#su-heat-detail").innerHTML.includes(cells[0].dataset.day));
  get("#su-range").listeners.click({ target: { closest: () => ({ dataset: { period: "7d" } }) } });
  const preferences = view.dispose();
  assert.equal(preferences.period, "7d");
  assert.ok(Object.values(preferences).every(value => typeof value === "string"));
  const restored = createSpeedUsageView({ querySelector: get, querySelectorAll: () => [] }, { preferences });
  assert.match(get("#su-table-range").textContent, /7 天/);
  restored.dispose();
});

test("速度页停留 30 秒仍可用，切走再回到速度页会取消回收", () => {
  const page = readFileSync(new URL("../frontend/main.html", import.meta.url), "utf8");
  const tabs = ["speed", "pet", "apps"].map(tab => ({ ...element(), dataset: { tab } }));
  const jobs = new Map();
  let next = 0;
  let released = 0;
  let active = "";
  const context = {
    document: {
      querySelectorAll: selector => selector === "#tabs button" ? tabs : [],
      getElementById: id => ({
        classList: { add() { active = id; } },
        replaceChildren() { released++; },
      }),
    },
    window: { setTimeout(fn, ms) { assert.equal(ms, 30_000); jobs.set(++next, fn); return next; } },
    clearTimeout(id) { jobs.delete(id); },
    mainWindowVisible: true, pendingSpeedSnapshot: null,
    speedTabVisible: () => active === "speed",
    createAgentSpeedOrb() {},
    createSpeedUsageView: () => ({ dispose() {}, setEnabled() {} }),
    syncTokenSpeedDetail() {}, refreshTokenSpeed() {}, stopMainPetTalk() {},
    scheduleMainPetViewerRelease() {}, cancelMainPetViewerRelease() {},
    refreshMainPet() {}, scheduleMainPetTalk() {},
  };
  function elapse() {
    for (const job of jobs.values()) job();
    jobs.clear();
  }
  runInNewContext(page.slice(page.indexOf("let speedUsageView ="), page.indexOf("function renderTokenSpeed(")) +
    page.slice(page.indexOf("const tabs = document.querySelectorAll(\"#tabs button\")"), page.indexOf("function openTab(")), context);
  tabs[0].onclick();
  elapse();
  assert.equal(released, 0);
  tabs[2].onclick();
  tabs[0].onclick();
  elapse();
  assert.equal(released, 0);
  tabs[1].onclick();
  elapse();
  assert.equal(released, 1);
});
