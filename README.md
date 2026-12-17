# Quota Keepalive（桌面应用）

本地 Agent 的额度签到与 Token 速度仪表：一个 Go + Wails v3 的桌面应用，macOS 常驻菜单栏，Windows 常驻悬浮球与托盘。

> 供应商插件（Magpie 用的 npm 包 `quota-keepalive`）是另一个项目：
> [sljdxde/quota-keepalive-magpie-plugin](https://github.com/sljdxde/quota-keepalive-magpie-plugin)。
> 本仓库只包含桌面应用本体，两者独立发版。

## 功能

- **每日活跃**：每天每个账号执行一次（不依赖本地安装 agent），按账号记录今日状态、失败原因与连续天数；WorkBuddy 国内版按官方口径往计费域上报一条 chat 事件点亮成长中心连登（不消耗模型额度），其他供应商通过插件通道发送一条最小 `hi` 对话——免费模型优先，订阅账号可走订阅额度，按量计费账号不会自动发送；失败不消耗当天成功次数
- **签到管理**：随包 13 个供应商插件（豆包 / Cloudflare / MiniMax / Qoder / Trae / WorkBuddy / 书生·端砚 / Zed / CodeArts / AutoClaw / ZCode / SenseNova / OpenCode Zen Free）→ 账号两级折叠；按账号控制自动签到、查看今日状态与额度；官方浏览器登录，账号只在只读验证通过后创建，签到结果写入后页面自动刷新；菜单栏面板可一键把账号标识切成马赛克隐藏（eyes 图标，选择会记住），演示或截图时不怕露出账号；账号还能起「备注」当显示名（上游只肯返回脱敏手机号时，比如 WorkBuddy 的 `189****7198`，可以在这里填自己的真实号码），只改 QKA 的显示、不写回供应商，也不影响账号历史
- **应用管理**：按供应商查看账号与模型数量、启用状态；开关只影响该供应商下的全部账号
- **Token 速度**：实时吞吐与今日总量，覆盖 18 个本地 Agent 数据源（Codex / Claude / Qoder / Qoder CN / WorkBuddy / CodeBuddy / ZCode / OpenCode / DeepSeek Harness / Pi / T3 Code / Gemini CLI / Qwen Code / iFlow / Antigravity / GitHub Copilot / Prime Agent / oh-my-pi）；按对话聚合，子代理会话并入所属会话，会话行显示会话标题；T3 Code 驱动的 pi / Codex / Claude 会话会自动归到 T3 Code 名下，不会重复计数
- **速度显示设置**：速度页顶部可现场调采样频率（200 / 300 / 500 / 750ms，改完下一次轮询即生效，不用重启）、数字动效（逐位滚轮 / 平滑缓动 / 直接替换）与 macOS 菜单栏样式（纯文本 / 分段彩色 / 只显示数字）；三项同时写进设置页，主窗口、菜单栏面板与托盘共用同一份值
- **性能模式**：自动识别软件渲染并按需降级毛玻璃、阴影与 3D 宠物开销，也可在设置里强制开启/关闭
- **免费额度**：接入 [AIHOT · Token 羊毛](https://aihot.news/free-tokens)，按本机供应商与登录状态分三档（已配置可用 / 有插件待配置 / 暂无插件）并给出今日折算；数据按需拉取（10 分钟内存缓存），只读公开数据、不落盘、不轮询
- **模型测试**：批量多选 + 全选/反选，结论以绿/红点标在模型名上，失败原因在悬停提示里
- **3D 宠物**：头颈跟随鼠标；轻点放技能，按住蓄力后松手投出精灵球捕获伙伴（指针来回扫、越按越快，进 PERFECT 再松手命中率最高；宠物会躲避），捕获结果用美漫风小横幅提示，捕获后点精灵球放出；技能按 Token 档位自动释放，档位越高粒子/冲击环/镜头冲击越强。主界面宠物与菜单栏面板 / Windows 迷你伙伴使用同一套手势与「美漫风」文字：气泡白底粗描边、捕获结果斜切大字横幅、失败统一显示「捕获失败」，宠物还会自动冒气泡说话。macOS 菜单栏显示当前伙伴的剪影图标，伙伴被收进球时换成精灵球图标，旁边实时显示 tok/s
- **日志**：界面审计日志滚动保留 48 小时，磁盘文件日志按天轮转保留 7 天；写入口统一脱敏，不落盘密码、令牌与提示词
- **自动执行**：内置 launchd / 任务计划程序调度，首次启动默认每 2 小时自动签到并执行每日活跃（之后可在应用管理页改间隔/执行内容或关闭；系统任务缺失时启动会按当前计划自动修复）
- **猫猫旅行（暂时停用）**：WorkBuddy 上游对旅行请求做了账号级风控（403/11140），当前版本隐藏入口并停止自动执行（界面不显示、绑定直接拒绝），代码保留待安全口径确认后恢复
- **软件更新**：启动后自动检查（之后每 6 小时一次），发现新版本在顶栏出横幅且不打断当前页；设置页可看当前/最新版本、打开更新说明；下载时显示已下载字节与百分比，校验 SHA-256 后退出替换并自动重启，失败自动回滚旧版本；下载不设总时长上限（按 60 秒无数据判停滞），网络抖动、408/429/5xx 会自动重试，镜像慢也能把 61-81 MB 的安装包下完
- **国内镜像源**：设置页可一键切换更新检查与安装包下载优先走多个国内 GitHub 加速镜像（默认 11 个，按实测成功率排序：`gh-proxy.org`、`fastgit.cc`、`gh.noki.icu`、`github.ednovas.xyz`、`github.788787.xyz`、`ghproxy.xzhouqd.com`、`gh-proxy.com`、`github.mlmle.cn`、`git.669966.xyz`、`github.880824.xyz`、`github.ihnic.com`，另有 `ghfast.top` 保留在末尾），GitHub 直连慢时更新不再卡住；版本号与 SHA-256 仍按官方 feed 校验，镜像只替换下载前缀，不会绕过完整性检查。feed 实际走通的镜像会优先用于安装包下载；所有镜像都抽风（解析失败、握手超时、5xx）时检查与下载会自动回退官方源，界面会说明「国内镜像不可用/较慢，已改用官方源」
- **界面字体**：Windows 走 Segoe UI + 微软雅黑、macOS 走苹方/系统字，全局统一一套字体栈（此前生产端未声明字体，中文回落到宋体，小字号呈点阵感）

## 安装

从 [Releases](https://github.com/sljdxde/quota-keepalive-app/releases) 下载：

| 平台 | 产物 | 说明 |
| --- | --- | --- |
| macOS（Apple Silicon） | `QKA-<version>-arm64.dmg` | 拖入「应用程序」即可（ad-hoc 签名；若系统拦截，右键「打开」或在「隐私与安全性」里放行） |
| Windows x64（Intel / AMD） | `QKA-<version>-windows-amd64.exe` | 单个 exe：双击进入安装向导，选安装路径后自动装完 |
| Windows ARM64（骁龙 X 等） | `QKA-<version>-windows-arm64.exe` | 同上，仅架构不同 |

**国内镜像下载**（GitHub 直连慢时用）：在 Release 资产地址前拼上镜像前缀即可，例如

```
https://ghfast.top/https://github.com/sljdxde/quota-keepalive-app/releases/download/v0.2.20/QKA-0.2.20-windows-amd64.exe
```

应用内也内置同一组镜像：设置页「国内镜像源」开关打开后，更新检查与安装包下载会自动在多个国内加速前缀之间切换（默认开启），版本与 SHA-256 仍按官方 feed 校验。发布 feed 的资产地址按版本固定到 `releases/download/v<version>/...`，新版本成为 latest 后旧 feed 的下载链接不会失效。

Windows 版是**单文件自包含安装程序**：下载到的就是一个 exe，双击进入安装向导——选择安装路径（默认 `%LOCALAPPDATA%\Programs\Quota Keepalive`，不需要管理员权限），之后自动完成复制程序、解压运行时（Bun / `adapters/` / `provider-plugins/` 都内嵌在 exe 里，解压到 `%LOCALAPPDATA%\QKA\runtime\<version>\`）、创建开始菜单快捷方式与 `HKCU\...\App Paths\QKA.exe`（Win+R 输 `QKA` 可直接启动）。安装完成后可以立即启动 QKA，下次双击安装目录里的 QKA.exe 直接进托盘，不再弹向导。

Windows 上双击启动会直接打开主窗口（macOS 保持菜单栏形态、不弹窗）；关闭主窗口只是隐藏，之后左键点悬浮球出迷你伙伴、左键点托盘出状态面板、右键菜单「打开主界面」都能再打开。重复双击 exe 不会起第二个实例，只会把已有实例的主窗口唤到前台。

Windows 上有一个**常驻悬浮球**：52px 深色能量球（按住可拖到屏幕任意位置），等价于 macOS 菜单栏上的 QKA 图标。球面是**26px 小宠物 + 纯数字速度**（不显示单位，避免拥挤）：有速度时宠物跑动，速度越快跑得越快、摆幅越大；称号主题色的渐变环显示称号总进度（13 级等分圆周）。伙伴被收进精灵球后球面换成精灵球，速度越快晃得越快，**达到 400 tok/s（称号环满环）会自动放出伙伴**。左键单击打开 220×260 的**迷你伙伴**窗口（短按放技能、长按蓄力投出精灵球，成功/失败有美漫风横幅）；右键弹出 magpie 风格菜单（打开主界面 / 设置 / 隐藏悬浮球 / 退出）。拖到任意一条屏幕边缘都会按最近的边吸成 36px 半圆并停在拖动位置，点击弹回浮动态；位置与贴边状态会记住。托盘左键直接打开主界面。悬浮球随应用常驻，关闭主窗口后会重新出现。

主窗口保留系统原生标题栏（关闭/最小化/最大化都交给 Windows）。

Windows 需要 WebView2 运行时：Win11 自带，Win10 可能没有；缺失时程序会弹窗说明并引导安装，而不是静默退出。选错架构会提示「此应用无法在你的电脑上运行」——Intel / AMD 机器必须用 **amd64**，只有 ARM 机器才用 **arm64**。

自更新同样是单文件语义：检查到新版本后下载新的 exe，退出旧进程、把旧 exe 改名备份、放入新 exe 并重启；新版本 5 秒内没起来就回滚到旧版。解压出来的运行时放在 `%LOCALAPPDATA%\QKA\runtime\<version>\`，删掉 `%LOCALAPPDATA%\QKA` 等于重置配置与运行时缓存。

## 首次使用

1. **启动**：Windows 装完即启动、直接进主窗口（之后双击 exe 直达托盘）；macOS 常驻菜单栏，点 Q 图标出面板
2. **添加账号**：在「签到管理」里选一个供应商目标，走官方浏览器登录；账号只在只读验证通过后才会创建
3. **开启自动签到**：按账号单独控制，今日状态与剩余额度直接显示在账号行上
4. **Token 速度**：无需配置，自动读取本机 Codex / Claude / Pi / T3 Code / Gemini CLI / Antigravity 等本地 Agent 的会话记录并按对话聚合；嫌数字更新慢就把速度页顶部的采样调到 200ms，想更安静就换成「直接替换」

## 日志与排障

各平台的磁盘日志都落在配置目录下，默认 info 级别、按天轮转、保留 7 天：

- Windows：`%LOCALAPPDATA%\QKA\logs\qka-YYYYMMDD.log`
- macOS / Linux：`~/.qka/logs/qka-YYYYMMDD.log`

排查时用 `QKA_LOG_LEVEL=debug` 启动（日志目录可用 `QKA_LOG_DIR` 覆盖）。程序 panic 会额外写 `crash-<时间>.log`（含 goroutine 栈），Windows 上同时弹窗显示日志目录。日志写入口统一脱敏，不落令牌、账号与提示词明文。

## 从源码构建

需要 Go 1.27+；macOS 原生构建需要 CGO 与 Xcode 命令行工具。

```sh
make build-darwin-arm64     # macOS GUI
make release-macos          # macOS DMG
make build-windows          # Windows 单文件 exe（内嵌运行时，可直接安装/运行）
make release-windows        # Windows 发行物 + SHA256SUMS（amd64 + arm64）
```

Windows 的 GUI 产物必须是自包含的：构建时先用 `go run ./build/embedassets` 把 Bun、
`adapters/` 与 `provider-plugins/` 压成 `internal/runtimebundle/assets/` 下的 zstd 资源，
再用 `-tags embeddedruntime` 交叉编译。漏掉任何一步都会得到「能弹安装向导、却在
解压运行时一步必然失败」的 exe，所以 `make build-windows` 与 `make release-windows`
统一走 `scripts/build-windows-exe.sh`（Bun 缓存 + 构建锁 + 内嵌 + `build/verifype`）。
资源目录是构建产物，不进版本库；首次构建会下载一次 Bun（约 53MB/架构），之后复用缓存。

版本号来自仓库根 `VERSION` 文件（单一来源，`Makefile` 与两个发行脚本共用）；
发布时也可显式指定，例如 `VERSION=0.1.24 make release-windows`。

发版前可体检并重排国内加速镜像（默认只打印排序，`WRITE=1` 才写回源码）：

```sh
make check-mirrors           # 体检：feed + 4MB 分片，全部并发，约 3 分钟
make check-mirrors WRITE=1   # 按结果重排 internal/selfupdate/service.go
```

判定标准是「能取到正确版本的 feed」且「能取到 4MB 安装包分片」，不下载完整
安装包。脚本按「总成功率 → 吞吐量」排序，`--drop-dead` 可剔除完全不可用的
镜像（默认保留在末尾，等它恢复后自动参与）。

`make release-all` 会先自动跑 `mirror-rank`（用上一个已发布版本探测，因为
新版本还没上传），把顺序写回源码再打包；体检失败默认保留旧顺序继续发版，
加 `MIRRORS_STRICT=1` 可改为中止。

## 开发

```sh
go test ./...               # 单元测试
go test ./... -coverprofile=cover.out && go tool cover -func=cover.out | tail -1
node --test internal/gui/frontend-js-tests/*.test.mjs   # 前端 JS 单测
go vet ./... && gofmt -l .
make bench                  # 性能基线（快照指纹、stat 快路径、零变化写库）
```

性能基线、已落地的优化与「哪些量化后判定不值得做」见 [PERFORMANCE.md](PERFORMANCE.md)。

目标保持 100% 语句覆盖率，当前全量约 98.6%：缺口集中在仅 Windows 生效的分支（安装器、WebView2、窗口 chrome）与少量平台桩。测试优先使用真实行为（真实 SQLite、真实 zstd 会话文件、真实子进程），不为覆盖率造 mock；确实不可达的分支直接删除而不是硬凑。

目录速览：

| 路径 | 内容 |
| --- | --- |
| `cmd/qka` | 程序入口（GUI / CLI 同一二进制） |
| `internal/gui` | Wails 绑定、窗口与内嵌前端（`frontend/`） |
| `internal/providers` | 供应商、账号、模型测试与请求风控 |
| `internal/tokenspeed` | Token 统计与速率测量 |
| `internal/workbuddy` | WorkBuddy CN 官方登录协议移植 |
| `internal/providerruntime` | bun 托管的适配器运行时 |
| `internal/applog` | 落盘日志：按天轮转、写入统一脱敏 |
| `internal/installer`、`internal/runtimebundle`、`internal/selfinstall` | Windows 单文件安装器与内嵌运行时 |
| `internal/settings`、`internal/schedule`、`internal/scheduler` | 设置项与自动巡检调度 |
| `adapters/`、`provider-plugins/` | 运行时适配器，打包时必须随程序一起发布 |

## 发布

每次发布必须先在 `release-notes/v<version>.md` 编写完整 Release Note，内容使用 `release-notes/TEMPLATE.md`。发布门禁会检查版本文件、标题、更新摘要、主要变更、修复、兼容性与升级提示、验证结果、已知限制，并拒绝 `TODO/TBD/待补充` 等占位内容。

打 `v*` tag 后由 CI 自动发布：`.github/workflows/windows.yml` 做 Windows 全量编译 + CLI 冒烟，`.github/workflows/release.yml` 打包 Windows 单文件 exe（amd64/arm64）与 macOS DMG（arm64/amd64），生成 feed.json 与 SHA256SUMS，并自动创建 GitHub Release。最终发布说明还会追加各平台安装包链接、文件大小、SHA256、校验文件、版本对比和完整提交列表。

## 已知限制

- **Windows GUI 未经真机验收**：CI 覆盖「全部包与测试在 Windows 编译通过」与「CLI 真实可执行」；WebView2 渲染、托盘、悬浮球（拖动/贴边/位置记忆）、安装向导与自更新仍需实机确认
- **反馈功能已移除**：内置反馈服务端（Cloudflare Worker）不可达，且 `*.workers.dev` 在部分地区被网络阻断；相关代码与 CI 探活已整体摘除，需要时从历史提交恢复
- **macOS 包未公证**：DMG 使用 ad-hoc 签名，换机或从网上下载后首次打开可能被 Gatekeeper 拦截，需右键「打开」或在「隐私与安全性」放行
- Qoder 上游 token 字段恒为 0；OpenCode 无首 token 时间戳，不出实测速率
- 每日活跃免费模型优先；订阅制账号没有免费模型时使用订阅额度（回执标注），按量计费账号没有免费模型时跳过并显示原因，不会自动花额度

## 许可

见 [LICENSE](LICENSE)。
