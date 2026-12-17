const PROVIDER_ICONS = {
  codearts: { path: "assets/provider-icons/codearts.svg", mode: "color" },
  workbuddy: { path: "assets/provider-icons/workbuddy.svg", mode: "color" },
  "workbuddy-ai": { path: "assets/provider-icons/workbuddy.svg", mode: "color" },
  codebuddy: { path: "assets/provider-icons/codebuddy.svg", mode: "color" },
  "minimax-code": { path: "assets/provider-icons/minimax.svg", mode: "color" },
  "minimax-code-global": { path: "assets/provider-icons/minimax.svg", mode: "color" },
  "opencode-zen-free": { path: "assets/provider-icons/opencode.svg", mode: "mask" },
  opencode: { path: "assets/provider-icons/opencode.svg", mode: "mask" },
  qoder: { path: "assets/provider-icons/qoder.svg", mode: "mask" },
  "qoder-cn": { path: "assets/provider-icons/qoder.svg", mode: "mask" },
  qwenwork: { path: "assets/provider-icons/qwen.svg", mode: "color" },
  "qwenwork-enterprise": { path: "assets/provider-icons/qwen.svg", mode: "color" },
  "trae-cn": { path: "assets/provider-icons/trae.svg", mode: "mask" },
  "trae-global": { path: "assets/provider-icons/trae.svg", mode: "mask" },
  trae: { path: "assets/provider-icons/trae.svg", mode: "mask" },
  zcode: { path: "assets/provider-icons/zcode.png", mode: "color" },
  // Token 速度页的 Agent 来源。都用各家官方品牌图标（取自随仓库的 magpie 图标集）：
  // 彩色原图直接贴图，单色品牌标记用 mask 跟随 currentColor。
  codex: { path: "assets/provider-icons/codex.svg", mode: "color" },
  claude: { path: "assets/provider-icons/claude.svg", mode: "color" },
  dsh: { path: "assets/provider-icons/dsh.svg", mode: "color" },
  gemini: { path: "assets/provider-icons/gemini.svg", mode: "color" },
  qwen: { path: "assets/provider-icons/qwen.svg", mode: "color" },
  copilot: { path: "assets/provider-icons/copilot.svg", mode: "mask" },
  t3code: { path: "assets/provider-icons/t3code.svg", mode: "mask" },
  antigravity: { path: "assets/provider-icons/antigravity.svg", mode: "color" },
  pi: { path: "assets/provider-icons/pi.svg", mode: "color" },
  prime: { path: "assets/provider-icons/prime.svg", mode: "mask" },
  omp: { path: "assets/provider-icons/omp.svg", mode: "mask" },
  iflow: { path: "assets/provider-icons/iflow.png", mode: "color" },
};

export function providerIconSpec(provider) {
  const id = String((provider && provider.id) || provider || "").trim().toLowerCase();
  return PROVIDER_ICONS[id] || null;
}

export function populateProviderIcon(host, provider) {
  if (!host) return host;
  host.replaceChildren();
  host.classList.remove("is-logo", "is-mask", "is-color");
  const spec = providerIconSpec(provider);
  if (!spec) {
    host.textContent = String((provider && (provider.name || provider.id)) || "?")
      .slice(0, 2).toUpperCase();
    return host;
  }
  host.classList.add("is-logo", spec.mode === "mask" ? "is-mask" : "is-color");
  if (spec.mode === "mask") {
    const glyph = document.createElement("span");
    glyph.className = "provider-glyph";
    const mask = 'url("' + spec.path + '") center / contain no-repeat';
    glyph.style.webkitMask = mask;
    glyph.style.mask = mask;
    host.appendChild(glyph);
    return host;
  }
  const image = document.createElement("img");
  image.src = spec.path;
  image.alt = "";
  image.draggable = false;
  host.appendChild(image);
  return host;
}
