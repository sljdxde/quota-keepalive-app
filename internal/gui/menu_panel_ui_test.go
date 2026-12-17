package gui

import (
	"strings"
	"testing"
)

func readMenuPanelAssets(t *testing.T) (string, string) {
	t.Helper()
	pageData, err := frontendFS.ReadFile("frontend/panel.html")
	if err != nil {
		t.Fatal(err)
	}
	scriptData, err := frontendFS.ReadFile("frontend/assets/panel.js")
	if err != nil {
		t.Fatal(err)
	}
	return string(pageData), string(scriptData)
}

func requireStrings(t *testing.T, source, label string, wants ...string) {
	t.Helper()
	for _, want := range wants {
		if !strings.Contains(source, want) {
			t.Errorf("%s缺少 %q", label, want)
		}
	}
}

func TestMenuPanelHasThreeCompleteWorkspaces(t *testing.T) {
	page, script := readMenuPanelAssets(t)
	requireStrings(t, page, "菜单栏面板",
		"width: 392px",
		"background: var(--bg)",
		`class="brand-name">Quota Keepalive</span>`,
		`data-panel-tab="checkin"`,
		`data-panel-tab="speed"`,
		`data-panel-tab="pet"`,
		`id="page-checkin"`,
		`id="page-speed"`,
		`id="page-pet"`,
		`href="assets/title-system.css"`,
		`href="assets/panel-redesign.css"`,
		`id="panel-speed-sparkline"`,
		`class="speed-caption"`,
		`id="panel-peak-speed"`,
		`id="panel-today-output"`,
		`id="panel-today-input"`,
		`id="panel-today-requests"`,
		`id="panel-today-average"`,
		`id="panel-source-mix-track"`,
		`data-source-filter="all"`,
		`data-source-filter="live"`,
		`id="panel-sources"`,
		`class="agent-list" id="panel-sources"`,
		`id="pet-stage"`,
		`data-pet-id="bulbasaur"`,
		`data-pet-id="charmander"`,
		`data-pet-id="squirtle"`,
		`data-pet-id="pikachu"`,
		`<script type="module" src="assets/panel.js"></script>`,
		`id="open-main"`,
	)
	requireStrings(t, script, "菜单栏脚本",
		`const panelTabIds = ["checkin", "speed", "pet"]`,
		`const panelTabStorageKey = "qka.panel.tab"`,
		`function activateTab(`,
		`aria-selected`,
		`tab.tabIndex = active ? 0 : -1`,
		`page.hidden = !active`,
		`event.key === "ArrowRight"`,
		`event.key === "ArrowLeft"`,
		`event.key === "Home"`,
		`event.key === "End"`,
		`function updateFooter(`,
	)
	if strings.Contains(page, `class="brand-tag">QKA</span>`) {
		t.Fatal("菜单栏品牌不应继续显示 QKA 缩写")
	}
	if strings.Contains(script, "setInterval(") {
		t.Fatal("菜单栏动态效果不得依赖隐藏的 setInterval 定时器")
	}
	for _, forbidden := range []string{"title-icons.js", "title-icons.css", "speed-aurora"} {
		if strings.Contains(page, forbidden) || strings.Contains(script, forbidden) {
			t.Errorf("菜单栏不应保留旧称号或极光实现 %q", forbidden)
		}
	}
	if strings.Contains(page, "backdrop-filter: blur(34px)") {
		t.Fatal("菜单栏面板必须使用不透明底，避免桌面文字透出形成幻影")
	}
}

func TestMenuPanelCheckinUsesProviderNamesAndIconsSafely(t *testing.T) {
	page, script := readMenuPanelAssets(t)
	requireStrings(t, page, "签到页",
		`id="summary-total"`,
		`id="summary-done"`,
		`id="summary-attention"`,
		`id="checkin-badge"`,
		`id="checkin-updated"`,
		`id="targets"`,
		`id="message"`,
	)
	requireStrings(t, script, "签到脚本",
		`Bound.Status()`,
		`Bound.ProvidersList()`,
		`function providerMarkNode(provider)`,
		`import { populateProviderIcon, providerIconSpec } from "./provider-icons.js"`,
		`if (providerIconSpec(value))`,
		`return populateProviderIcon(mark, provider)`,
		`provider.name || provider.id || target`,
		`function summaryFor(accounts)`,
		`account.source_health === "reauth_required"`,
		`if (expanded[target] === undefined) expanded[target] = false`,
		`pending++`,
		`return;`,
		`function accountNode(account)`,
		`account.masked_identity || account.display_name`,
		`"登录已失效，需重新登录"`,
		`className = "acct-ops"`,
		`op-chip `,
		`fillEmpty(`,
	)
	if strings.Contains(script, "error.message") {
		t.Fatal("面板错误提示不得把原始异常文本拼入 HTML")
	}
}

func TestProviderIconsUseBundledMagpieAssets(t *testing.T) {
	page, script := readMenuPanelAssets(t)
	icons, err := frontendFS.ReadFile("frontend/assets/provider-icons.js")
	if err != nil {
		t.Fatal(err)
	}
	iconScript := string(icons)
	requireStrings(t, script, "供应商图标脚本",
		`return populateProviderIcon(mark, provider)`,
	)
	requireStrings(t, page, "供应商图标样式",
		`.provider-mark .provider-glyph`,
		`background: var(--card-2)`,
	)
	for _, want := range []string{
		`codearts:`,
		`"workbuddy-ai":`,
		`"minimax-code-global":`,
		`"opencode-zen-free":`,
		`"qoder-cn":`,
		`"qwenwork-enterprise":`,
		`"trae-global":`,
		`mode: "mask"`,
	} {
		if !strings.Contains(iconScript, want) {
			t.Errorf("供应商图标映射缺少 %q", want)
		}
	}
	for _, path := range []string{
		"frontend/assets/provider-icons/codearts.svg",
		"frontend/assets/provider-icons/workbuddy.svg",
		"frontend/assets/provider-icons/codebuddy.svg",
		"frontend/assets/provider-icons/minimax.svg",
		"frontend/assets/provider-icons/opencode.svg",
		"frontend/assets/provider-icons/qoder.svg",
		"frontend/assets/provider-icons/qwen.svg",
		"frontend/assets/provider-icons/trae.svg",
		"frontend/assets/provider-icons/zcode.png",
	} {
		data, err := frontendFS.ReadFile(path)
		if err != nil || len(data) < 100 {
			t.Errorf("本地供应商图标 %s 缺失或为空: bytes=%d err=%v", path, len(data), err)
		}
	}
	mainData, err := frontendFS.ReadFile("frontend/main.html")
	if err != nil {
		t.Fatal(err)
	}
	mainPage := string(mainData)
	requireStrings(t, mainPage, "主窗口供应商图标",
		`import { populateProviderIcon, providerIconSpec } from "./assets/provider-icons.js"`,
		`return populateProviderIcon(icon, provider)`,
		`.app-icon.provider-icon .provider-glyph`,
	)
	if strings.Contains(iconScript, "https://") {
		t.Fatal("供应商图标映射不应依赖远程地址")
	}
}

func TestPokemonHeadTrackingUsesDampedBoneMotion(t *testing.T) {
	data, err := frontendFS.ReadFile("frontend/assets/pokemon-3d.js")
	if err != nil {
		t.Fatal(err)
	}
	source := string(data)
	requireStrings(t, source, "3D 宠物头颈动画",
		`function smoothDamp(`,
		`LOOK_SMOOTH_TIME_X`,
		`BODY_FOLLOW_LAMBDA`,
		`HEAD_FOLLOW_LAMBDA`,
		`NECK_FOLLOW_LAMBDA`,
		`bone.quaternion.slerp(boneDesired, item.alpha)`,
		`gazePose(gazeX, gazeY)`,
		`applyEyeLook(gazeX, gazeY)`,
		`applyBlink(time)`,
		`findEyeMeshes(root, settings)`,
		// 眼睛层的位置跟随与眨眼透明度都必须存在，否则眼神会「呆滞」。
		`eye.mesh.position.copy(eye.base).add(eyeLocalOffset)`,
		`material.opacity = eye.baseOpacity[index] * (1 - amount * 0.96)`,
		`pose.bodyYaw + bodyAimX * 0.02`,
		`worldAimQuaternion(pose.headPitch, pose.headYaw, pose.headRoll)`,
		`boneParentInverse.copy(boneParentWorld).invert()`,
		`applyBoneAdjust(root, settings.boneAdjust)`,
		`toonifyMaterials(root, characterGradient)`,
		`addToonOutlines(root)`,
		`new THREE.MeshToonMaterial(`,
	)
	requireStrings(t, source, "投球捕获动画",
		`function throwBall(plan)`,
		`function releaseBall()`,
		`function setCaught(value, animate)`,
		`applyCapture(time)`,
		`CAPTURE_THROW_MS`,
		`CAPTURE_WOBBLE_MS`,
		`effects.burst(skillVfx, skillOrigin(), currentAimX, currentAimY)`,
		`createPokeBall()`,
		// 捕获演出期间不允许外部状态把宠物放出来（修复「收进球后自己弹出」）。
		`if (capture) return;`,
	)
	if strings.Contains(source, "entry.bone.quaternion.copy(desired)") {
		t.Fatal("头颈骨骼不应每帧硬覆盖目标姿态")
	}
}

func TestMenuPanelSpeedMatchesAgentSpeedDensity(t *testing.T) {
	page, script := readMenuPanelAssets(t)
	requireStrings(t, page, "速度页",
		`id="panel-speed"`,
		`id="panel-speed-state"`,
		`id="panel-speed-output"`,
		`id="panel-speed-updated"`,
		`id="panel-speed-agents"`,
		`id="panel-speed-today"`,
		`id="panel-speed-title"`,
		`id="panel-speed-icon"`,
		`id="panel-source-count"`,
		`id="panel-session-count"`,
		`class="agent-list" id="panel-sources"`,
	)
	requireStrings(t, script, "速度脚本",
		`Bound.TokenSpeedGet()`,
		`Events.On("tokenspeed-changed"`,
		`title_theme_id`,
		`titleIconMarkup(themeId, level`,
		`function renderSpeedDirectory(`,
		`const agentExpansion = new Map()`,
		`agentExpansion.has(stateKey)`,
		`agentExpansion.set(stateKey, next)`,
		`head.setAttribute("aria-expanded"`,
		`body.hidden = !next`,
		`function appendSessionRows(`,
		`agent-card`,
		`agent-sessions`,
		`output_tokens_per_second`,
		`today_total_tokens`,
		`generating_agents`,
		`requestAnimationFrame(step)`,
		`PANEL_SPEED_COMMIT_MS`,
		`renderHeatmap()`,
		`speedHistory`,
		`function renderSparkline()`,
		`source-live-dot`,
		`session.generating`,
		`formatUpdated(view.updated_at)`,
		`document.getElementById("refresh").hidden = selected === "speed"`,
		`count.textContent = "自动刷新"`,
		`peak_today_tokens_per_second`,
		`today_output_tokens`,
		`today_input_tokens`,
		`today_requests`,
		`today_average_tokens_per_second`,
		`function renderSourceMix(`,
		`speedSourceFilter`,
	)
	if strings.Contains(page, "刷新速度") || strings.Contains(script, "刷新速度") {
		t.Fatal("Token 速度页应自动刷新，不应保留手动刷新按钮")
	}
	sourceLoop := strings.Index(script, `sourceRows.forEach(function (source) {`)
	if sourceLoop < 0 {
		t.Fatal("Token 速度页缺少 Agent 渲染循环")
	}
	sourceRender := script[sourceLoop:]
	if strings.Index(sourceRender, `row.appendChild(rendered.head)`) >
		strings.Index(sourceRender, `row.appendChild(rendered.body)`) {
		t.Fatal("Token 速度页应先渲染 Agent 卡片，再在卡片内嵌套会话")
	}
	if !strings.Contains(script, `related.some(function (session) {`) {
		t.Fatal("活跃 Agent 首次出现时应默认展开其会话")
	}
	if strings.Contains(script, `appendSessionRows(row, related)`) {
		t.Fatal("会话应挂在 Agent 卡片内部，而不是直接平铺到目录")
	}
}

func TestMenuPanelPetUnlocksPersistAndPlay(t *testing.T) {
	page, script := readMenuPanelAssets(t)
	requireStrings(t, page, "宠物页",
		`id="pet-avatar"`,
		`.pokemon-3d-canvas {`,
		`id="pet-stage"`,
		`id="pet-bubble"`,
		`id="pet-particles"`,
		`id="pet-skill-layer"`,
		`id="pet-today-tokens"`,
		`id="pet-progress"`,
		`id="pet-unlocks"`,
		`cursor: default`,
		`.pet-avatar.is-3d .pokemon-sprites`,
		`.pokemon-stage-image`,
		`[data-evolution="3"] .pokemon-stage-image[data-stage="3"]`,
		`--pet-look-x`,
		`background: var(--bg)`,
		`id="pet-charge"`,
		`.pet-stage.is-caught`,
		`.pet-stage.is-charging .pet-charge`,
		`id="pet-popup"`,
		`.pet-popup.miss`,
		`.pet-bubble.pop`,
		`pet-bubble-speak`,
	)
	requireStrings(t, script, "宠物脚本",
		`const petSelectedStorageKey = "qka.pet.selected"`,
		`POKEMON_EVOLUTION_THRESHOLDS`,
		`POKEMON_MAX_DAILY_TOKENS`,
		`const petCatalog = POKEMON_CATALOG`,
		// 3D 资源按需加载：只在宠物页可见时经 loader 动态 import。
		`import { loadPokemon3D } from "./pokemon-3d-loader.js"`,
		`loadPokemon3D().then(`,
		`if (activeTab === "pet") ensurePetViewer(pet);`,
		`import { aimForClientPoint } from "./pet-gaze.js"`,
		`function currentSkillTier(`,
		`today_total_tokens`,
		`latestTodayTokens`,
		`evolutionStageForDailyTokens`,
		`function ensurePetViewer(`,
		`createPokemon3D(canvas`,
		`modelRotations: pet.stages.map(`,
		`petViewer.setPointer(nx, ny)`,
		`ensurePetViewer(pet)`,
		`avatar.dataset.evolution = "1"`,
		`stageNode.dataset.evolution = "1"`,
		`function updatePetForDailyTokens(`,
		`function selectPet(petId)`,
		`function spawnPetEffect(`,
		`avatar.dataset.renderedPet`,
		`avatar.dataset.evolution`,
		`querySelectorAll("button[data-pet-id]")`,
		`pointermove`,
		`pointerleave`,
		`const latestPointer = { x: null, y: null }`,
		`latestPointer.x = event.clientX`,
		`className = "pet-particle fx-" + pet.effect`,
		`aria-pressed`,
		`event.key !== "Enter"`,
		`writeStoredValue(petSelectedStorageKey`,
		// 捕获：轻点放技能、按住 ≥620ms 松手投球（手势与 Windows 迷你伙伴共用
		// bar-gesture.js 的纯函数），结果用美漫风横幅给出。
		`import { resolvePetGesture } from "./bar-gesture.js"`,
		`resolvePetGesture({`,
		`function playPanelSkill(`,
		`function showPetPopup(`,
		`showPetPopup("捕获成功！", "ok")`,
		`showPetPopup("捕获失败", "miss")`,
		`PET_CAUGHT_STORAGE_KEY`,
		`petViewer.setCaught(panelPetIsCaught(pet.id) || petViewer.isCaught(), false)`,
		`if (petViewer && !petViewer.isCapturing()) {`,
		`function throwPanelBall(accuracy)`,
		`captureOutcome({ accuracy: accuracy, tier: currentSkillTier() })`,
		`sweepProgress(performance.now() - petPressStart)`,
		`timingAccuracy(sweep.position)`,
		`petViewer.throwBall({`,
		`willDodge: outcome.dodged`,
		`willCatch: outcome.caught`,
		`function releasePanelPetBall()`,
		`petViewer.releaseBall()`,
		`function spawnPanelAutoSkill(`,
		`function schedulePanelAutoSkill(`,
		`autoSkillDelay(currentSkillTier())`,
		`const power = petEffectIntensity()`,
		`petViewer.playSkill(pet.effect, power)`,
		`petViewer.setCharging(true)`,
		`petViewer.setCharging(false)`,
		`classList.add("charge")`,
		`function spawnPanelShockwave(`,
		`pet-shockwave`,
	)
	requireStrings(t, script, "宝可梦视线与技能交互",
		`function applyGazeAtClient(`,
		`aimForClientPoint(`,
		`function resetPetGaze(`,
		`setProperty("--pet-look-roll"`,
		`stage.classList.add("skill-" + pet.effect)`,
		`function petSkillSvg(`,
		`skill-vine`,
		`skill-flame-stream`,
		`skill-water-stream`,
		`skill-bolt`,
		`function clearPetSkill(`,
		// 自动说话与指针监听
		`function speakPet(`,
		`function schedulePetTalk(`,
		`stopPetTalk(`,
		`document.addEventListener("pointermove"`,
		`window.addEventListener("pointerup"`,
	)
	if strings.Contains(page, "cursor: none") {
		t.Fatal("宠物舞台必须保留系统鼠标指针，不能隐藏光标")
	}
	if strings.Contains(script, "petViewer.setStage(stage") ||
		strings.Contains(script, "function animatePetEvolution(") {
		t.Fatal("当日 Token 只能升级技能，不能切换宠物形象")
	}
	for _, forbidden := range []string{
		"cat3d", "pet-cat", "pet-dog", "pet-rabbit", "pet-mouse",
		"pet-wand", "wand-sway", "wandFeather", "pet-moon",
		"evolutionStageForSpeed", "petPeakStorageKey",
	} {
		if strings.Contains(page, forbidden) || strings.Contains(script, forbidden) {
			t.Errorf("宠物页不应保留旧宠物实现 %q", forbidden)
		}
	}
}

func TestMenuPanelPokemonCatalogHasEvolutionAndDistinctEffects(t *testing.T) {
	moduleData, err := frontendFS.ReadFile("frontend/assets/pokemon-art.js")
	if err != nil {
		t.Fatal(err)
	}
	module := string(moduleData)
	requireStrings(t, module, "宝可梦资源目录",
		`export const POKEMON_EVOLUTION_THRESHOLDS = [0, 200000000, 400000000]`,
		`export const POKEMON_MAX_DAILY_TOKENS = 1000000000`,
		`export const POKEMON_CATALOG`,
		`id: "bulbasaur"`,
		`id: "charmander"`,
		`id: "squirtle"`,
		`id: "pikachu"`,
		`stageNames: ["妙蛙种子", "妙蛙草", "妙蛙花"]`,
		`stageNames: ["小火龙", "火恐龙", "喷火龙"]`,
		`stageNames: ["杰尼龟", "卡咪龟", "水箭龟"]`,
		`stageNames: ["皮卡丘", "雷丘", "皮卡丘·巅峰"]`,
		`effect: "leaf"`,
		`effect: "ember"`,
		`effect: "water"`,
		`effect: "electric"`,
		`class="pokemon-stage-image"`,
		`src="./assets/pokemon/`,
		`bulbasaur.png`,
		`venusaur.png`,
		`charizard.png`,
		`blastoise.png`,
		`./assets/pokemon3d/1.glb`,
		`./assets/pokemon3d/4.glb`,
		`./assets/pokemon3d/7.glb`,
		`./assets/pokemon3d/25.glb`,
		`export function evolutionStageForDailyTokens(`,
	)
	if strings.Contains(module, "cat3d") || strings.Contains(module, "setInterval(") {
		t.Fatal("宝可梦资源不得回退到旧橘猫或隐藏定时器")
	}
	for _, model := range []string{
		"1.glb", "2.glb", "3.glb", "4.glb", "5.glb", "6.glb",
		"7.glb", "8.glb", "9.glb", "25.glb", "26.glb",
	} {
		data, err := frontendFS.ReadFile("frontend/assets/pokemon3d/" + model)
		if err != nil {
			t.Errorf("缺少 3D 宝可梦模型 %s: %v", model, err)
			continue
		}
		if len(data) < 50*1024 {
			t.Errorf("3D 宝可梦模型 %s 过小，可能不完整", model)
		}
	}
	notice, err := frontendFS.ReadFile("frontend/assets/pokemon3d/NOTICE.md")
	if err != nil || !strings.Contains(string(notice), "Pokemon-3D-api/assets") {
		t.Fatal("3D 宝可梦素材应保留来源说明")
	}
	viewer, err := frontendFS.ReadFile("frontend/assets/pokemon-3d.js")
	if err != nil {
		t.Fatal(err)
	}
	requireStrings(t, string(viewer), "3D 宝可梦渲染器",
		`GLTFLoader`,
		`DRACOLoader`,
		`setDecoderPath(new URL("./assets/vendor/draco/"`,
		`findRigBones`,
		`/head|neck/i`,
		`applyBoneAim`,
		`setPointer`,
		`playSkill`,
		`material.userData.qkaTransparent`,
		`material.userData.qkaDepthWrite`,
		`material.depthWrite = depthWrite`,
		`webglcontextlost`,
		`prefers-reduced-motion`,
	)
	for _, vendor := range []string{
		"frontend/assets/vendor/GLTFLoader.js",
		"frontend/assets/vendor/DRACOLoader.js",
		"frontend/assets/vendor/draco/draco_decoder.wasm",
		"frontend/assets/vendor/draco/draco_wasm_wrapper.js",
	} {
		if data, err := frontendFS.ReadFile(vendor); err != nil || len(data) == 0 {
			t.Errorf("缺少离线 3D 加载资源 %s", vendor)
		}
	}
}

func TestMenuPanelOpenMainStillHidesPanel(t *testing.T) {
	_, script := readMenuPanelAssets(t)
	const start = "function openMain() {"
	index := strings.Index(script, start)
	if index < 0 {
		t.Fatal("菜单栏面板缺少 openMain")
	}
	body := script[index:]
	if strings.Index(body, `Events.Emit("open-main")`) < 0 ||
		strings.Index(body, "hidePanel()") < 0 {
		t.Fatal("打开主窗口时必须同时通知原生层并隐藏面板")
	}
	requireStrings(t, script, "窗口事件",
		`Events.On("accounts-updated"`,
		`Events.On("common:WindowShow"`,
		`Events.On("theme-changed"`,
		`Events.Emit("collapse-panel")`,
	)
}

func TestMenuPanelVisibilityIgnoresOtherWindowEvents(t *testing.T) {
	_, script := readMenuPanelAssets(t)
	start := `Events.On("common:WindowShow", function (event) {`
	index := strings.Index(script, start)
	if index < 0 {
		t.Fatal("面板缺少 WindowShow 处理")
	}
	block := script[index:]
	end := strings.Index(block, `Events.On("common:WindowHide"`)
	if end >= 0 {
		block = block[:end]
	}
	senderCheck := strings.Index(block, `event.sender !== "panel"`)
	setVisible := strings.Index(block, `panelVisible = true`)
	if senderCheck < 0 || setVisible < 0 || senderCheck > setVisible {
		t.Fatal("面板必须先确认 WindowShow 来自 panel，再更新可见状态")
	}
}

func TestCheckinPanelNavigationCollapseAndHiddenScrollbars(t *testing.T) {
	page, script := readMenuPanelAssets(t)
	// 汇总三格「账号 / 今日完成 / 需处理」只做状态展示，点击不跳转主窗口。
	requireStrings(t, page, "菜单栏签到导航",
		`class="summary-tile primary"`,
		`class="summary-tile"`,
		`class="summary-tile attention"`,
		`id="checkin-collapse-all"`,
		`scrollbar-width: none`,
	)
	if strings.Contains(page, "data-checkin-scope") {
		t.Error("汇总三格应只读展示，不应保留跳转入口 data-checkin-scope")
	}
	requireStrings(t, script, "菜单栏签到导航逻辑",
		`function openCheckin(payload)`,
		`Events.Emit("open-checkin"`,
		`account_key: account.account_id || account.id || ""`,
		`function syncPanelCollapseButton(`,
		`currentTargets.every(function (target)`,
		`function displayAccountIdentity(`,
	)
	if strings.Contains(script, "[data-checkin-scope]") {
		t.Error("panel.js 不应再给汇总三格绑定跳转点击")
	}
	// 额度行与状态文案向主窗口对齐：只报「剩余 / 总量」一套口径，窗口额度
	// 异步补读（带缓存），插件英文原文收进悬停提示。
	requireStrings(t, page, "菜单栏账号卡额度行",
		`.acct-quota {`,
		`.acct-quota .quota-track`,
		`.acct-quota .quota-bar.full`,
	)
	requireStrings(t, script, "菜单栏额度与状态文案",
		`function fillAccountQuota(`,
		`Bound.ProvidersHistory(providerId, accountKey, 1)`,
		`const ACCOUNT_QUOTA_CACHE_MS = 120000`,
		`quotaRemainingPercent,`,
		`quotaViewForBalance,`,
		`quotaViewForReading,`,
		`quotaViewForBalance(operation && operation.balance)`,
		`quotaViewForReading(reading)`,
		`if (entry.message) chip.title = entry.message`,
		`ineligible: "不符合活动资格"`,
		`inactive: "活动未开始或已结束"`,
	)

	main, err := frontendFS.ReadFile("frontend/main.html")
	if err != nil {
		t.Fatal(err)
	}
	requireStrings(t, string(main), "主窗口签到深链",
		`Events.On("open-checkin"`,
		`function focusCheckinRequest(payload)`,
		// 深链现在打开该 Agent 的详情弹层，并滚动到目标账号。
		`openAgentModal(`,
		`agentModalProvider`,
		`card.scrollIntoView(`,
		// 账号卡照 mac 版行式布局：状态 + 额度常驻首屏，不再需要点头部展开。
		`title.className = "acct-title"`,
		`meta.className = "acct-meta"`,
		`status.className = "acct-status"`,
		`links.className = "acct-links"`,
		`function displayAccountIdentity(`,
		`scrollbar-width: none`,
	)

	settings, err := frontendFS.ReadFile("frontend/settings.html")
	if err != nil {
		t.Fatal(err)
	}
	requireStrings(t, string(settings), "独立设置窗口滚动条",
		`scrollbar-width: none`,
		`*::-webkit-scrollbar`,
	)
}

func TestCheckinPanelUsesQuotaPageCardRhythm(t *testing.T) {
	page, script := readMenuPanelAssets(t)
	requireStrings(t, page, "签到页额度页结构",
		`id="checkin-count"`,
		`class="section-name">签到</span>`,
		`class="foot-meta" id="checkin-updated"`,
	)
	if strings.Contains(page, `class="muted" id="checkin-updated"`) {
		t.Fatal("更新时间应放进底部状态行，避免和签到筛选操作挤在同一行")
	}
	requireStrings(t, script, "签到页完成环",
		`attentionTile.closest(".summary-tile")`,
		`classList.toggle("has-attention"`,
		`dial.className = "summary-ring"`,
		`function applyQuotaDial(dial, percent, remainingPct)`,
		`quotaRemainingPercent`,
		`fillGroupQuota(dial, quotaText, group, summary)`,
	)
	// 圆环必须明确标注口径，并可在「剩余 / 已用」之间切换；用户不能猜。
	// 口径文案、健康度、读数规则已抽到 quota-mode.js，由 node 单测覆盖，
	// 这里只锁面板侧的接线。
	requireStrings(t, script, "签到页额度口径",
		`from "./quota-mode.js"`,
		`function setQuotaMode(next)`,
		`quotaPercent(reading, quotaMode)`,
		`classList.toggle("used", normalizeQuotaMode(quotaMode) === "used")`,
		`view.usedText`,
		`quotaDialReadout(percent, quotaMode)`,
	)
	// 小窗要能直接执行签到与活跃，不能只给「证据」跳主窗口。
	requireStrings(t, script, "签到页手动执行",
		`function runAccountAction(button, operation, account)`,
		`Bound.ActivityRun(account.target, accountKey)`,
		`Bound.ProvidersRun(account.target, accountKey, "checkin")`,
		`checkinButton.textContent = "手动签到"`,
		`activityButton.textContent = "手动活跃"`,
	)
	cssData, err := frontendFS.ReadFile("frontend/assets/panel-redesign.css")
	if err != nil {
		t.Fatal(err)
	}
	requireStrings(t, string(cssData), "签到页卡片样式",
		`.summary-tile.attention.has-attention b`,
		`.summary-ring {`,
		`.summary-ring.unknown {`,
		`.summary-ring.good {`,
		`.quota-mode-toggle {`,
		`.summary.with-quota {`,
		`.app-head .app-toggle {`,
		`.acct-actions {`,
		`.checkin-page .list {`,
		`flex: 0 0 auto;`,
		`gap: 8px;`,
		`.checkin-page .list.empty-list`,
	)
}

func TestSpeedPanelUsesTokenTrackerLayout(t *testing.T) {
	page, script := readMenuPanelAssets(t)
	requireStrings(t, page, "速度页读数与热力格结构",
		`class="speed-caption"`,
		`class="speed-line"`,
		`class="speed-title"`,
		`id="panel-speed-output"`,
		`class="speed-activity" aria-label="Token 用量热力图"`,
		`id="panel-speed-heatmap"`,
		`aria-label="过去 26 周每日 Token 用量热力图"`,
		`class="speed-trend"`,
		`id="panel-speed-activity-meta"`,
	)
	// 用户明确要求去掉速率球：速度页不再挂 WebGL 球，也不再为隐藏页跑帧。
	for _, forbidden := range []string{
		`id="panel-speed-orb"`,
		`panel-speed-orb-gl`,
		`panel-speed-orb-fx`,
		`speed-orb-readout`,
	} {
		if strings.Contains(page, forbidden) {
			t.Errorf("速度页不应再保留速率球 %q", forbidden)
		}
	}
	requireStrings(t, script, "速度页读数与采样",
		`DEFAULT_REDLINE`,
		`drawSparkline`,
		`formatSpeed`,
		`function animateOutput(target)`,
		`function renderHeatmap()`,
		`PANEL_SPEED_COMMIT_MS`,
		`const speedHistory = createSpeedHistory()`,
		// 热力图必须读主窗口同源的按天 token 历史，而不是速度采样。
		`FreeTokensLeaderboard`,
		`latestUsageHistory`,
		`tokenHeatLevel`,
		`heatmapCalendar`,
		`cell.dataset.level`,
		// 横轴用真实采样时刻，不能用轮询间隔推算。
		`times: windowData.times`,
		`pushSpeedSample(speedHistory, output)`,
	)
	for _, forbidden := range []string{
		`createAgentSpeedOrb`,
		`initPanelSpeedOrb`,
		`panelSpeedOrb`,
	} {
		if strings.Contains(script, forbidden) {
			t.Errorf("速度页脚本不应再挂速率球 %q", forbidden)
		}
	}
	cssData, err := frontendFS.ReadFile("frontend/assets/panel-redesign.css")
	if err != nil {
		t.Fatal(err)
	}
	requireStrings(t, string(cssData), "速度页卡片样式",
		`.speed-caption {`,
		`.speed-line strong {`,
		`.speed-hero .speed-line strong.roll {`,
		`.speed-heatmap {`,
		`.speed-heatmap-col {`,
		`.speed-heatmap i[data-level="4"] { background: var(--heat-4); }`,
		`.speed-trend {`,
		`--glass-card:`,
		`backdrop-filter: blur(14px)`,
		// 趋势图高度要给坐标轴留位置，否则刻度会压到曲线。
		`height: 76px;`,
		// 面板是透明窗口：body 铺底色会把圆角窗口的四角填成直角。
		`body {`,
		`background: transparent;`,
	)
	// 主窗口与小窗必须共用同一套热力分档和同一份按天历史。
	for _, forbidden := range []string{
		`--heat-5`,
		`i[data-level="5"]`,
	} {
		if strings.Contains(string(cssData), forbidden) {
			t.Errorf("小窗热力图只能有 0-4 档，不应出现 %q", forbidden)
		}
	}
	shared, err := frontendFS.ReadFile("frontend/assets/usage-heatmap.js")
	if err != nil {
		t.Fatal(err)
	}
	requireStrings(t, string(shared), "共享 Token 热力分档",
		`export function tokenHeatThresholds(`,
		`export function tokenHeatLevel(`,
		`export function heatmapCalendar(`,
	)
}

// TestSpeedTrendDrawsAxes 锁住趋势图的坐标轴实现：
// 只有曲线没有刻度时，用户读不出「多快」和「什么时候」。
func TestSpeedTrendDrawsAxes(t *testing.T) {
	vizData, err := frontendFS.ReadFile("frontend/assets/tokenspeed-viz.js")
	if err != nil {
		t.Fatal(err)
	}
	viz := string(vizData)
	requireStrings(t, viz, "趋势图坐标轴",
		`export function niceCeil(`,
		`export function axisPlan(`,
		`export function mapTrendPoints(`,
		`export function monotoneTangents(`,
		`function drawTrendAxes(`,
		`function clockLabel(`,
		// 横轴刻度用真实时间戳，断档处留空。
		`useTime`,
		// 空态不画网格与峰值虚线，避免只剩一条悬空的虚线。
		`grid: values.length >= 2 && hasTimeAxis`,
		`peak > 0 && hasTimeAxis`,
	)
	if strings.Contains(viz, "采样不足") {
		t.Fatal("趋势图空态不应再显示「采样不足」文案")
	}
	if strings.Contains(viz, "fillText(unit, 0, 0)") {
		t.Fatal("纵轴左侧不应再画 tok/s 单位文字")
	}
	if strings.Contains(viz, "const { plot, height, maxValue, unit, times, now, hasTimeAxis, theme, grid } = options;\n  const ticks = 3;") {
		t.Fatal("刻度数量必须来自 axisPlan，不能在绘图里写死")
	}
}

// TestCheckinQuotaModeHasSingleToggle 锁住「剩余 / 已用」只有一个总开关，
// 并且按剩余比例判断健康度——切到已用时不能把 80% 已用画成绿色。
func TestCheckinQuotaModeHasSingleToggle(t *testing.T) {
	page, script := readMenuPanelAssets(t)
	if got := strings.Count(page, `id="quota-mode"`); got != 1 {
		t.Fatalf("额度口径开关应只有一个，实际 %d 个", got)
	}
	// 开关必须排在「全部收起」之后（Magpie 的右上角角标位置），
	// 而不是夹在「签到」计数和占位之间。
	toggleAt := strings.Index(page, `id="quota-mode"`)
	collapseAt := strings.Index(page, `id="checkin-collapse-all"`)
	if toggleAt < 0 || collapseAt < 0 || toggleAt < collapseAt {
		t.Fatal("额度口径开关应位于标题行最右侧（全部收起之后）")
	}
	requireStrings(t, script, "签到页口径逻辑",
		`from "./quota-mode.js"`,
		`setQuotaMode(toggleQuotaMode(quotaMode))`,
		`quotaDialReadout(percent, quotaMode)`,
	)
	modeData, err := frontendFS.ReadFile("frontend/assets/quota-mode.js")
	if err != nil {
		t.Fatal(err)
	}
	requireStrings(t, string(modeData), "额度口径纯逻辑",
		`export function quotaTone(remainingPct)`,
		`if (value <= 10) return "bad";`,
		`if (value <= 30) return "warn";`,
		`export function quotaDialReadout(percent, mode)`,
		`"暂无额度总量 · 等待额度读数"`,
	)
}

// TestPetProgressBarStaysVisible 锁住两个已修过的回归：
//  1. 进度条渐变引用了只定义在舞台上的 --pet-accent，没有 fallback 时
//     整条进度条计算为无效值、完全不可见；
//  2. 进度百分比由 skillProgressForDailyTokens 统一计算，不再写死。
func TestPetProgressBarStaysVisible(t *testing.T) {
	page, script := readMenuPanelAssets(t)
	requireStrings(t, page, "宠物进度条渐变",
		`--pet-accent, var(--accent)`,
	)
	requireStrings(t, script, "宠物进度条计算",
		`skillProgressForDailyTokens`,
		`progress.percent + "%"`,
	)
	art, err := frontendFS.ReadFile("frontend/assets/pokemon-art.js")
	if err != nil {
		t.Fatal(err)
	}
	requireStrings(t, string(art), "宠物技能进度纯函数",
		`export function skillProgressForDailyTokens(`,
		`const next = stage < 3 ? stage + 1 : 0;`,
		`percent: value >= target ? 100 : percent,`,
		`capped: value >= POKEMON_MAX_DAILY_TOKENS,`,
	)
}

// TestPanelFootStaysOpaque 锁住底栏不透明：底栏透明时滚动内容会从文字
// 后面透出来，形成文字压文字。
func TestPanelFootStaysOpaque(t *testing.T) {
	cssData, err := frontendFS.ReadFile("frontend/assets/panel-redesign.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(cssData)
	start := strings.Index(css, ".foot {")
	if start < 0 {
		t.Fatal("缺少 .foot 样式")
	}
	end := strings.Index(css[start:], "}")
	if end < 0 {
		t.Fatal(".foot 样式块不完整")
	}
	block := css[start : start+end]
	if !strings.Contains(block, "background: var(--bg);") {
		t.Error("底栏必须铺不透明底，否则滚动卡片会从文字后面透出")
	}
	if strings.Contains(block, "background: transparent;") {
		t.Error("底栏不能是透明底")
	}
}

// TestPanelPageKeepsBottomPadding 锁住滚动区底部留白：
// 没有留白时最后一行卡片会贴着内容区下沿被硬切。
func TestPanelPageKeepsBottomPadding(t *testing.T) {
	cssData, err := frontendFS.ReadFile("frontend/assets/panel-redesign.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(cssData)
	start := strings.Index(css, ".panel-page {")
	if start < 0 {
		t.Fatal("缺少 .panel-page 样式")
	}
	end := strings.Index(css[start:], "}")
	block := css[start : start+end]
	requireStrings(t, block, "滚动区底部留白",
		`gap: var(--page-gap);`,
		`padding-bottom: 8px;`,
	)
}

func TestMainWindowRenderKeepsCaptureState(t *testing.T) {
	mainData, err := frontendFS.ReadFile("frontend/main.html")
	if err != nil {
		t.Fatal(err)
	}
	main := string(mainData)
	// 统计轮询会周期性 renderMainPet：必须跳过捕获演出中的状态覆盖，
	// 否则精灵球刚收下宠物就会被打回「未捕获」而自己弹出来。
	requireStrings(t, main, "主窗口捕获状态保真",
		`if (mainPetViewer && !mainPetViewer.isCapturing()) {`,
		`mainPetIsCaught(pet.id) ||`,
		`mainPetViewer.isCaught()`,
	)
}

func TestMenuBarIconSyncsWithSelectedPet(t *testing.T) {
	mainData, err := frontendFS.ReadFile("frontend/main.html")
	if err != nil {
		t.Fatal(err)
	}
	requireStrings(t, string(mainData), "主窗口菜单栏宠物图标",
		`function syncMainPetTrayIcon()`,
		`Events.Emit("pet-selected", { pet: mainPetId })`,
		`syncMainPetTrayIcon();`,
	)

	scriptData, err := frontendFS.ReadFile("frontend/assets/panel.js")
	if err != nil {
		t.Fatal(err)
	}
	requireStrings(t, string(scriptData), "面板菜单栏宠物图标",
		`function syncPanelTrayIcon()`,
		`Events.Emit("pet-selected", { pet: selectedPetId })`,
		`syncPanelTrayIcon();`,
	)
}

func TestMenuBarIconSyncsCaughtState(t *testing.T) {
	mainData, err := frontendFS.ReadFile("frontend/main.html")
	if err != nil {
		t.Fatal(err)
	}
	requireStrings(t, string(mainData), "主窗口菜单栏捕获状态",
		`function syncMainPetTrayCaught()`,
		`Events.Emit("pet-caught", { caught: caught })`,
		`syncMainPetTrayCaught();`,
	)
	scriptData, err := frontendFS.ReadFile("frontend/assets/panel.js")
	if err != nil {
		t.Fatal(err)
	}
	requireStrings(t, string(scriptData), "面板菜单栏捕获状态",
		`function syncPanelTrayCaught()`,
		`Events.Emit("pet-caught", { caught: caught })`,
		`syncPanelTrayCaught();`,
	)
}
