import assert from "node:assert/strict";
import test from "node:test";

import {
  enhanceSelect,
  firstEnabledIndex,
  lastEnabledIndex,
  menuPlacement,
  nextEnabledIndex,
  preferredEnabledIndex,
  selectAccessibleLabel,
} from "../frontend/assets/ft-select.js";

test("dropdown keyboard navigation wraps and skips disabled options", function () {
  const options = [
    { disabled: false },
    { disabled: true },
    { disabled: false },
    { disabled: false },
  ];
  assert.equal(nextEnabledIndex(options, 0, 1), 2);
  assert.equal(nextEnabledIndex(options, 2, 1), 3);
  assert.equal(nextEnabledIndex(options, 3, 1), 0);
  assert.equal(nextEnabledIndex(options, 0, -1), 3);
  assert.equal(nextEnabledIndex(options, 2, -1), 0);
});

test("dropdown keyboard navigation handles empty and fully disabled lists", function () {
  assert.equal(nextEnabledIndex([], 0, 1), -1);
  assert.equal(nextEnabledIndex([{ disabled: true }, { disabled: true }], 0, 1), -1);
});

test("dropdown keyboard navigation repairs an invalid active index", function () {
  const options = [{ disabled: false }, { disabled: false }];
  assert.equal(nextEnabledIndex(options, 99, 1), 1);
  assert.equal(nextEnabledIndex(options, -3, 1), 1);
});

test("enabled edge and preferred indexes skip disabled options", function () {
  const options = [{ disabled: true }, { disabled: false }, { disabled: true }, { disabled: false }];
  assert.equal(firstEnabledIndex(options), 1);
  assert.equal(lastEnabledIndex(options), 3);
  assert.equal(preferredEnabledIndex(options, 1), 1);
  assert.equal(preferredEnabledIndex(options, 2, 1), 3);
  assert.equal(firstEnabledIndex([{ disabled: true }]), -1);
  assert.equal(lastEnabledIndex([]), -1);
});

test("accessible label includes the current selected value", function () {
  assert.equal(selectAccessibleLabel("排序免费额度", "推荐排序"), "排序免费额度，当前值：推荐排序");
  assert.equal(selectAccessibleLabel(" 排序免费额度 ", ""), "排序免费额度");
  assert.equal(selectAccessibleLabel("", "临近截止"), "选择项，当前值：临近截止");
});

test("menu placement flips above only when the lower side is too small", function () {
  assert.deepEqual(menuPlacement({ top: 100, bottom: 134 }, 150, 520), {
    above: false,
    maxHeight: 371,
  });
  assert.deepEqual(menuPlacement({ top: 430, bottom: 464 }, 150, 520), {
    above: true,
    maxHeight: 415,
  });
});

class FakeClassList {
  constructor() {
    this.values = new Set();
  }
  add(...names) {
    names.forEach((name) => this.values.add(name));
  }
  remove(...names) {
    names.forEach((name) => this.values.delete(name));
  }
  toggle(name, force) {
    const enabled = force === undefined ? !this.values.has(name) : Boolean(force);
    if (enabled) this.values.add(name);
    else this.values.delete(name);
    return enabled;
  }
  contains(name) {
    return this.values.has(name);
  }
}

class FakeEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.key = init.key || "";
    this.target = null;
    this.defaultPrevented = false;
  }
  preventDefault() {
    this.defaultPrevented = true;
  }
}

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.dataset = {};
    this.classList = new FakeClassList();
    this.listeners = new Map();
    this.style = {};
    this.disabled = false;
    this.hidden = false;
    this.id = "";
    this.text = "";
  }
  set className(value) {
    this.classList = new FakeClassList();
    String(value).split(/\s+/).filter(Boolean).forEach((name) => this.classList.add(name));
  }
  get className() {
    return Array.from(this.classList.values).join(" ");
  }
  set textContent(value) {
    this.text = String(value);
    this.children = [];
  }
  get textContent() {
    return this.text + this.children.map((child) => child.textContent).join("");
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }
  removeAttribute(name) {
    this.attributes.delete(name);
  }
  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  append(...children) {
    children.forEach((child) => this.appendChild(child));
  }
  replaceChildren(...children) {
    this.children = [];
    this.append(...children);
  }
  after(node) {
    const siblings = this.parentNode.children;
    siblings.splice(siblings.indexOf(this) + 1, 0, node);
    node.parentNode = this.parentNode;
  }
  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) || [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }
  removeEventListener(type, listener) {
    const listeners = this.listeners.get(type) || [];
    this.listeners.set(type, listeners.filter((candidate) => candidate !== listener));
  }
  dispatchEvent(event) {
    try {
      event.target = this;
    } catch (_) {
      Object.defineProperty(event, "target", { value: this, configurable: true });
    }
    for (const listener of this.listeners.get(event.type) || []) listener(event);
    return !event.defaultPrevented;
  }
  focus() {
    this.ownerDocument.activeElement = this;
  }
  contains(node) {
    if (node === this) return true;
    return this.children.some((child) => child.contains && child.contains(node));
  }
  closest(selector) {
    if (selector === ".ft-sort" && this.classList.contains("ft-sort")) return this;
    return this.parentNode && this.parentNode.closest(selector);
  }
  querySelectorAll(selector) {
    const matches = [];
    const visit = (node) => {
      for (const child of node.children) {
        if (matchesSelector(child, selector)) matches.push(child);
        visit(child);
      }
    };
    visit(this);
    return matches;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
  getBoundingClientRect() {
    return { top: 100, bottom: 134, left: 20, right: 180, width: 160, height: 34 };
  }
}

function matchesSelector(element, selector) {
  if (selector.startsWith(".")) return element.classList.contains(selector.slice(1));
  const role = selector.match(/^\[role="([^"]+)"\]$/);
  return Boolean(role && element.getAttribute("role") === role[1]);
}

function makeSelectFixture(options, selectedIndex = 0) {
  const document = {
    activeElement: null,
    documentElement: { clientHeight: 520 },
    listeners: new Map(),
    createElement(tagName) {
      return new FakeElement(tagName, document);
    },
    createElementNS(_namespace, tagName) {
      return new FakeElement(tagName, document);
    },
    addEventListener(type, listener) {
      this.listeners.set(type, listener);
    },
    removeEventListener(type, listener) {
      if (this.listeners.get(type) === listener) this.listeners.delete(type);
    },
    fire(type, event) {
      const listener = this.listeners.get(type);
      if (listener) listener(event);
    },
  };
  const window = {
    innerHeight: 520,
    listeners: new Map(),
    addEventListener(type, listener) {
      this.listeners.set(type, listener);
    },
    removeEventListener(type, listener) {
      if (this.listeners.get(type) === listener) this.listeners.delete(type);
    },
    fire(type, event) {
      const listener = this.listeners.get(type);
      if (listener) listener(event);
    },
  };
  globalThis.document = document;
  globalThis.window = window;

  const host = document.createElement("div");
  host.className = "ft-sort";
  const label = document.createElement("span");
  label.className = "sr-only";
  label.textContent = "排序免费额度";
  const select = document.createElement("select");
  select.id = "sort";
  select.options = options.map((option, index) => ({
    disabled: Boolean(option.disabled),
    textContent: option.textContent,
    value: String(index),
  }));
  select.selectedIndex = selectedIndex;
  host.append(label, select);
  return { host, label, select, document, window };
}

test("enhanced select handles value, keyboard selection, outside close and blur", function () {
  const fixture = makeSelectFixture([
    { textContent: "推荐排序" },
    { textContent: "额度从高到低" },
    { textContent: "临近截止" },
  ], 0);
  const controller = enhanceSelect(fixture.select);
  let changes = 0;
  fixture.select.addEventListener("change", () => { changes += 1; });

  assert.match(controller.trigger.getAttribute("aria-label"), /当前值：推荐排序/);
  controller.trigger.dispatchEvent(new FakeEvent("click"));
  assert.equal(controller.menu.hidden, false);
  assert.equal(controller.trigger.getAttribute("aria-expanded"), "true");
  controller.trigger.dispatchEvent(new FakeEvent("keydown", { key: "End" }));
  controller.trigger.dispatchEvent(new FakeEvent("keydown", { key: "Enter" }));

  assert.equal(fixture.select.selectedIndex, 2);
  assert.equal(changes, 1);
  assert.match(controller.trigger.getAttribute("aria-label"), /当前值：临近截止/);
  assert.equal(controller.menu.hidden, true);

  controller.trigger.dispatchEvent(new FakeEvent("click"));
  fixture.document.fire("pointerdown", { target: {} });
  assert.equal(controller.menu.hidden, true);

  controller.trigger.dispatchEvent(new FakeEvent("click"));
  fixture.window.fire("blur", new FakeEvent("blur"));
  assert.equal(controller.menu.hidden, true);

  controller.trigger.dispatchEvent(new FakeEvent("click"));
  fixture.document.fire("scroll", new FakeEvent("scroll"));
  assert.equal(controller.menu.hidden, true);

  controller.trigger.dispatchEvent(new FakeEvent("click"));
  fixture.window.fire("resize", new FakeEvent("resize"));
  assert.equal(controller.menu.hidden, true);
});

test("enhanced select never chooses a disabled edge option", function () {
  const fixture = makeSelectFixture([
    { textContent: "禁用首项", disabled: true },
    { textContent: "可用首项" },
    { textContent: "可用末项" },
    { textContent: "禁用末项", disabled: true },
  ], 1);
  const controller = enhanceSelect(fixture.select);
  let changes = 0;
  fixture.select.addEventListener("change", () => { changes += 1; });

  controller.trigger.dispatchEvent(new FakeEvent("click"));
  controller.trigger.dispatchEvent(new FakeEvent("keydown", { key: "End" }));
  controller.trigger.dispatchEvent(new FakeEvent("keydown", { key: "Enter" }));
  assert.equal(fixture.select.selectedIndex, 2);
  assert.equal(changes, 1);

  controller.trigger.dispatchEvent(new FakeEvent("click"));
  controller.trigger.dispatchEvent(new FakeEvent("keydown", { key: "Home" }));
  controller.trigger.dispatchEvent(new FakeEvent("keydown", { key: "Enter" }));
  assert.equal(fixture.select.selectedIndex, 1);
  assert.equal(changes, 2);
});
