// 免费额度页的下拉选择：原生 select 的系统菜单不受 CSS 控制，
// 在 macOS/Windows 上会弹出系统高亮菜单，和页面设计割裂。
// 这里保留原生 select 作为值源与无 JS 回退，外层再包一层应用内菜单。

// nextEnabledIndex 在选项之间循环移动，跳过 disabled 项。
export function nextEnabledIndex(options, current, delta) {
  const list = Array.from(options || []);
  if (!list.length) return -1;
  let index = Number(current);
  if (!Number.isInteger(index) || index < 0 || index >= list.length) index = 0;
  for (let step = 0; step < list.length; step += 1) {
    index = (index + delta + list.length) % list.length;
    if (!list[index].disabled) return index;
  }
  return -1;
}

export function firstEnabledIndex(options) {
  const list = Array.from(options || []);
  return list.findIndex((option) => !option.disabled);
}

export function lastEnabledIndex(options) {
  const list = Array.from(options || []);
  for (let index = list.length - 1; index >= 0; index -= 1) {
    if (!list[index].disabled) return index;
  }
  return -1;
}

export function preferredEnabledIndex(options, current, fallbackDelta = 1) {
  const list = Array.from(options || []);
  const index = Number(current);
  if (Number.isInteger(index) && index >= 0 && index < list.length && !list[index].disabled) {
    return index;
  }
  return nextEnabledIndex(list, index, fallbackDelta);
}

export function selectAccessibleLabel(label, value) {
  const base = String(label || "选择项").trim();
  const selected = String(value || "").trim();
  return selected ? base + "，当前值：" + selected : base;
}

export function menuPlacement(triggerRect, menuHeight, viewportHeight, gap = 7, margin = 8) {
  const below = Math.max(0, Number(viewportHeight) - Number(triggerRect.bottom) - gap - margin);
  const above = Math.max(0, Number(triggerRect.top) - gap - margin);
  const useAbove = Number(menuHeight) > below && above > below;
  return {
    above: useAbove,
    maxHeight: Math.max(44, useAbove ? above : below),
  };
}

function checkIcon() {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "m3.2 8.2 3 3 6.6-6.8");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.8");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);
  return svg;
}

// enhanceSelect 把一个 .ft-sort 里的 select 增强为应用内下拉。
export function enhanceSelect(select) {
  if (!select || select.dataset.ftSelectEnhanced === "1") return null;
  const host = select.closest(".ft-sort");
  if (!host) return null;
  select.dataset.ftSelectEnhanced = "1";
  select.classList.add("ft-select-native");
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");

  const labelNode = host.querySelector(".sr-only");
  const baseLabel =
    (labelNode && labelNode.textContent.trim()) || select.getAttribute("aria-label") || "选择项";
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "ft-select-trigger";
  trigger.setAttribute("role", "combobox");
  trigger.setAttribute("aria-haspopup", "listbox");
  trigger.setAttribute("aria-expanded", "false");
  trigger.setAttribute("aria-label", selectAccessibleLabel(baseLabel, ""));

  const valueNode = document.createElement("span");
  valueNode.className = "ft-select-value";
  trigger.appendChild(valueNode);
  select.after(trigger);

  const menu = document.createElement("div");
  menu.className = "ft-select-menu";
  menu.setAttribute("role", "listbox");
  menu.hidden = true;
  menu.id = select.id + "-menu";
  trigger.setAttribute("aria-controls", menu.id);
  host.appendChild(menu);

  let activeIndex = Math.max(0, select.selectedIndex);
  let isOpen = false;

  function syncValue() {
    const option = select.options[select.selectedIndex];
    valueNode.textContent = option ? option.textContent : "";
    trigger.setAttribute("aria-label", selectAccessibleLabel(baseLabel, valueNode.textContent));
    trigger.disabled = select.disabled;
  }

  function setActive(index) {
    const options = Array.from(menu.querySelectorAll('[role="option"]'));
    if (!Number.isInteger(index) || index < 0 || index >= options.length || options[index].disabled) {
      return false;
    }
    activeIndex = index;
    options.forEach(function (option, optionIndex) {
      const active = optionIndex === activeIndex;
      option.classList.toggle("is-active", active);
      if (active) trigger.setAttribute("aria-activedescendant", option.id);
    });
    return true;
  }

  function positionMenu() {
    const placement = menuPlacement(
      trigger.getBoundingClientRect(),
      menu.getBoundingClientRect().height,
      window.innerHeight || document.documentElement.clientHeight,
    );
    host.classList.toggle("is-above", placement.above);
    menu.style.maxHeight = placement.maxHeight + "px";
  }

  function buildMenu() {
    menu.replaceChildren();
    Array.from(select.options).forEach(function (option, index) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "ft-select-option";
      item.setAttribute("role", "option");
      item.id = menu.id + "-option-" + index;
      item.setAttribute("aria-selected", String(index === select.selectedIndex));
      item.classList.toggle("is-selected", index === select.selectedIndex);
      item.disabled = option.disabled;
      item.appendChild(checkIcon());
      const text = document.createElement("span");
      text.textContent = option.textContent;
      item.appendChild(text);
      item.addEventListener("pointermove", function () {
        if (!item.disabled) setActive(index);
      });
      item.addEventListener("click", function () { choose(index); });
      menu.appendChild(item);
    });
  }

  function closeMenu(restoreFocus) {
    if (!isOpen) return;
    isOpen = false;
    menu.hidden = true;
    host.classList.remove("is-open");
    trigger.setAttribute("aria-expanded", "false");
    trigger.removeAttribute("aria-activedescendant");
    document.removeEventListener("pointerdown", onOutsidePointer, true);
    document.removeEventListener("scroll", onViewportChange, true);
    window.removeEventListener("resize", onViewportChange);
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }

  function onOutsidePointer(event) {
    if (!host.contains(event.target)) closeMenu(false);
  }

  function onViewportChange() {
    closeMenu(false);
  }

  function openMenu() {
    if (isOpen || trigger.disabled) return;
    buildMenu();
    isOpen = true;
    menu.hidden = false;
    host.classList.add("is-open");
    trigger.setAttribute("aria-expanded", "true");
    activeIndex = preferredEnabledIndex(select.options, select.selectedIndex, 1);
    setActive(activeIndex);
    positionMenu();
    document.addEventListener("pointerdown", onOutsidePointer, true);
    document.addEventListener("scroll", onViewportChange, true);
    window.addEventListener("resize", onViewportChange);
  }

  function choose(index) {
    if (index < 0 || index >= select.options.length || select.options[index].disabled) return;
    select.selectedIndex = index;
    syncValue();
    closeMenu(true);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }

  trigger.addEventListener("click", function () {
    if (isOpen) closeMenu(true);
    else openMenu();
  });
  trigger.addEventListener("keydown", function (event) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!isOpen) openMenu();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      setActive(nextEnabledIndex(select.options, activeIndex, delta));
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      if (!isOpen) return;
      event.preventDefault();
      setActive(event.key === "Home" ? firstEnabledIndex(select.options) : lastEnabledIndex(select.options));
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!isOpen) openMenu();
      else choose(activeIndex);
      return;
    }
    if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      closeMenu(true);
    }
    if (event.key === "Tab") closeMenu(false);
  });
  select.addEventListener("change", syncValue);
  window.addEventListener("blur", function () { closeMenu(false); });
  syncValue();
  return { trigger, menu };
}

export function enhanceFreeTokenSelects(root = document) {
  return Array.from(root.querySelectorAll(".ft-sort > select.ft-select"))
    .map(enhanceSelect)
    .filter(Boolean);
}
