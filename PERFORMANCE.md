# 性能与资源基线

面向维护者的性能基线、已落地的优化与回归方法。产品功能说明见 [README.md](README.md)。

> 测量环境：macOS（Apple M4，2026-11-13）。Windows 部分为制品与代码推断，
> 无真机采样，按置信度标注（A = 制品/代码硬证据，C = 经验值）。

## 一句话结论

成本不在 Go 业务逻辑，而在三件事：**常驻的外部运行时进程**、**永不销毁的 WebView**、
**每次全量做的周期任务**。Go 侧的热点（快照序列化、状态投影、写库）单次成本都在
微秒级，占比可忽略。

## 基线

| 指标 | 优化前 | 现状 | 备注 |
| --- | --- | --- | --- |
| macOS 空闲 CPU | 3.2%（90s 窗口） | 待复测 | 用户态时间占比，非功耗 |
| macOS 主进程内存 | 65-72MB | 44MB（仅菜单栏）/ 55MB（主窗口打开过） | 不含 WebContent 等共享 XPC 服务 |
| macOS 三阶段合计 | 待测 | 44.3MB / 237.7MB / 164.9MB | 仅菜单栏 / 主窗口打开 / 关闭后空闲 |
| 常驻 Bun 进程 | 4 个，合计 54-87MB | 0 个（按需启动） | 本机 8 条数据源全走 provider 插件 |
| macOS 二进制 | 33.6MB | 25.1MB | `-s -w` 净 -25.2%（含内嵌字体 +0.41MB） |
| Windows exe amd64 | 80.7MB | 76.7MB | zstd L3→L11，净 -5.0%（含字体 +0.41MB） |
| Windows exe arm64 | 74.2MB | 70.4MB | 净 -5.1% |
| `~/.qka` 磁盘占用 | 64MB（其中 59MB 是历史安装包） | 启动自动清理 | 见 `internal/selfupdate` |

## 三个根因

1. **常驻外部运行时**：随包 4 个 Bun adapter 进程在没有任何调用时也常驻，单个
   RSS 8.2-13.8MB。Windows 的 80MB 里 67.6% 是内嵌 Bun。→ 改为按需启动。
2. **永不销毁的 WebView**：窗口只 `Hide` 不 `Destroy`，每开过一个窗口就多一份
   常驻内存与渲染线程。**已决定不修**（`Destroy` 会破坏恢复语义，收益不抵风险）。
3. **全量周期任务**：每 2s 无条件 open 22 个会话文件、每 3s 全量 `WalkDir`
   1600 个文件、每次刷新 UI 写 22 个事务。→ 分别用 stat 快路径、放宽间隔、
   条件 upsert 解决。

## 已落地的优化

| 改动 | 实测收益 |
| --- | --- |
| adapter 宿主按需启动 | 常驻 4 个 Bun 进程归零，约 -33-55MB |
| orb 动画静止自停 + 隐藏停帧 | 窗口开过后不再 60fps 空转 |
| 3D 资源按需加载 | 首载少约 2.5MB（three.js + GLB + Draco） |
| macOS 构建 `-s -w` | 二进制净 -8.5MB（-25.2%，已扣除字体增量），DMG -7.6MB |
| Windows zstd 提到最高档 | exe 净 -4.0MB（amd64）/ -3.8MB（arm64） |
| 更新残留清理 | 每次更新回收 61-116MB |
| tokenspeed stat 快路径 | 空闲态 22 次/2s 的 open 降到约 0 |
| 目录扫描 3s → 15s（可配置） | 单核 0.52% → 0.10%，省 0.42% |
| providers/accounts 条件 upsert | 零变化不再发 UPDATE，消除 WAL 高水位 |

2026-12-14 在 M4 / macOS 27.0.1 上用独立配置目录复测：主窗口打开时新增
WebKit 153.1MB 和按需启动的 Bun 29.9MB；关闭后 WebKit 回落到 80.1MB，
共回收 72.8MB。关闭窗口仍保留 WebKit，是当前「只隐藏、不销毁」策略的代价。

## 2026-12-14 至 15 日的窗口内存优化

同一台机器上用当前安装版复测，两个 WebContent、GPU、Networking、Bun 和
主进程合计约 564MiB。拆分为 WebKit 约 399MiB、主进程约 142MiB、Bun
约 23MiB。12 月 15 日再次采样，已安装版本两次合计均约 556 MiB，其中
WebKit 约 441 MiB（79%）、主进程约 93 MiB、Bun 约 22 MiB。

| 改动 | 实现位置 | 效果 |
| --- | --- | --- |
| 周期性速度和账号更新按窗口派发 | `internal/gui/app.go` | 窗口全隐藏时跳过速度快照指纹和窗口派发。设置保存后的即时通知仍保留 |
| 速度页按页签订阅详情 | `internal/gui/app.go`、`main.html`、`panel.js` | 仅详情需要完整指纹。轻量事件含 7 个字段，含面板角标需要的生成中 Agent 数 |
| 删除被取代的旧速度页标记与样式 | `internal/gui/frontend/main.html` | 旧版整块移除（约 1300 行），不再解析和建节点；留下永远不会匹配的 CSS 也一并清掉 |
| 速度页、设置、日志、宠物按需初始化 | `internal/gui/frontend/main.html`、`panel.js` | 首屏不再为未访问页面建立图表、WebGL 和日志 DOM |
| 3D 查看器隐藏 30 秒后释放 | `main.html`、`panel.js`、`petmini.html`、`pokemon-3d.js` | 停帧后进一步释放 WebGL 上下文、模型、材质与纹理 |
| 速度页和面板延迟回收 | `main.html`、`panel.js`、`orb-agent-speed.js` | 离开或隐藏 30 秒后释放动态内容。速度页保留周期、单位和筛选条件 |
| 排行榜、来源表按需渲染 | `speed-usage.js` | 打开时才生成 500 人模拟榜和最多 100 个头像，关闭后清空。热力图共享三个事件处理函数 |
| 折叠列表按需创建 | `main.html`、`panel.js` | 首次展开时才创建停用供应商行或账号卡，组头保留额度汇总 |
| 新增数据源复用同一条扫描节流 | `internal/tokenspeed/auxsource.go`、`copilot.go`、`t3.go` | 整文件 JSON 来源与 SQLite 来源都按 `WalkInterval` 节流；两次重扫之间只对已知文件做一次 stat。本机实测单轮轮询 0.15ms（最慢 0.42ms），T3 投影表查询 1.7ms |

12 月 14 日阶段性开发版使用独立配置目录和临时 launchd 服务隔离资源组。
仅菜单栏常驻约 43-56 MiB，其他场景如下。

- 主窗口普通页：稳定约 116-132MiB；
- 主窗口速度页与面板同时使用：稳定约 215-250MiB，图表首次绘制峰值更高；
- 两者隐藏并等待 30 秒回收动态 DOM 后：不含供应商 Bun 为 177-192MiB；
- 加载安装包自带 13 个供应商插件后，Bun 增加约 25-27MiB，隐藏后仍约
  260-280MiB；隔离实验导航到 `about:blank` 后约 246-252MiB。

这些样本采集时的账号、窗口历史和运行时长不同，不能据此推算优化百分比。
12 月 15 日又恢复了当前速度页的动态球，修正可见页误回收，增加折叠列表和
弹窗懒加载。最终构建未做同场景整组采样。实验用的自动打开、隐藏和导航到
`about:blank` 的调试入口已从代码中移除。

Apple M4 上针对相同快照运行
`go test -run '^$' -bench 'BenchmarkTokenSpeed(Signature|LivePublication)$' -benchmem ./internal/gui`，
完整 JSON 指纹约 25,247 B/次，轻量字段去重 0 B/次。该指标只统计比较步骤，
不包括获取快照、窗口列表、事件发送和 WebKit 的内存。

用以下命令采样。比较时固定配置、插件与账号，分别记录仅菜单栏、主窗口速度页
和面板打开、两窗隐藏超过 30 秒后的稳定区间。保持同样的运行时长和访问顺序，
再重复开关窗口，观察隐藏后的基线是否持续上升。

```sh
make memory-macos INTERVAL=5 DURATION=60
# 同时运行多个实例时指定目标进程，替换为实际 PID
QKA_PID=12345 scripts/measure-macos-memory.sh 5 60
```

仍需单独决策的高风险项：窗口隐藏十分钟后卸载页面或销毁窗口，以及 Bun
空闲回收。前者会改变窗口恢复语义，后者涉及登录、签到与凭据同步，未确认
前不默认启用。

## 量化后判定「不值得做」

| 项 | 实测 | 结论 |
| --- | --- | --- |
| 详情快照 `json.Marshal` 换廉价指纹 | 17.3µs / 次，每 500ms 一次 = 单核 0.003% | 详情保留完整指纹 |
| 状态投影 | 239µs / 10s = 0.002% | 不做 |
| stat 快路径本身开销 | 67µs / 2s = 0.003% | 已实现，成本可忽略 |

## 明确不做

- **窗口关闭 `Destroy`**：每窗约 +80-120MB，但会破坏「关闭后快速重开」的恢复语义，
  用户已拍板不修。
- **UPX 压缩**：上限约 -15MB，但杀软误报与启动解压开销不划算。
- **adapter 多路复用到一个进程**：省内存，但牺牲崩溃隔离。
- **Bun `-baseline` 变体**：同尺寸，无收益。

## 资源权衡记录

- **内嵌 Noto Sans SC 可变字体（+410KB）**：换取 Windows 上任意字重精确渲染。
  Windows 系统中文只有 400/700 两档，界面里 87 处非标准字重会被向上取整成 700，
  整屏偏粗。字体按界面实际用字子集化，不是完整字库。

## 回归方法

```sh
make bench    # 快照指纹、状态投影、stat 快路径、upsert 零变化
go test ./... # 含性能回归用例（见下）
```

已纳入单测的性能守护：

- `internal/tokenspeed/stat_fastpath_test.go`：未变化的会话文件不 open
- `internal/providers/upsert_condition_test.go`、`internal/accounts/upsert_condition_test.go`：
  零变化时 `total_changes()` 为 0
- `internal/app/adapter_lazy_perf_test.go`：Build 阶段 spawn 次数为 0
- `internal/gui/font_embed_test.go`：字体已 embed、字体栈首位是内置字体
- `internal/gui/frontend-js-tests/orb-agent-speed.test.mjs`：静止判定
- `internal/gui/frontend-js-tests/lazy-3d.test.mjs`：3D 不静态 import
- `internal/gui/frontend-js-tests/speed-memory.test.mjs`：折叠组按需创建、弹窗回收与速度页计时器
- `internal/gui/token_speed_publish_test.go`：窗口可见性、轻量与详情快照分别去重

CI 额外校验：`scripts/subset-font.py --check` 确认字体子集覆盖界面全部用字
（见 `.github/workflows/macos.yml`）。

## 测量边界

- 未跑 `powermetrics`（需 sudo）：本文件的 CPU% 是用户态时间占比，**不等于功耗**。
- 12 月采样使用 `footprint -p`，每轮按资源组重新匹配 WebKit 和 Bun，排除
  Summary 汇总行，CSV 单位为 MiB。共用资源组时可能计入其他应用的进程，
  独立资源组以外的进程也可能漏计。早期仅主进程的数字与此口径不同。
- **Windows 无真机数据**：内存与首启耗时在拿到真机采样前不要对外承诺数字。
