# QKA 发布构建矩阵。
# - macOS 双架构（darwin/arm64、darwin/amd64）GUI 原生构建，需要 CGO。
# - Windows 双架构单文件发行物：一个自包含 exe（Bun/adapters/plugins 内嵌），
#   和 magpie 一样没有 zip、没有安装器；真实 Windows 行为需另机验收。

# 版本号单一来源（issue #2）：仓库根 VERSION 文件。环境变量/命令行可覆盖；
# 发行脚本在 RELEASE=1 或 CI 环境下会拒绝 git describe/dev 兜底。
VERSION ?= $(shell cat VERSION 2>/dev/null)
WINVER  := $(shell echo $(VERSION) | sed -E 's/^v//; s/[^0-9.].*//')
# 镜像体检要下载「已经发布」的安装包：发版时新版本还没上传，镜像上只有
# 旧版本制品。所以取最新的、且不等于当前 VERSION 的 tag——发版时 HEAD 往往
# 已经打了新 tag，直接用 git describe 会拿到尚未上传的新版本，探测必然 404。
PROBE_VERSION ?= $(shell for t in $$(git tag --sort=-version:refname 2>/dev/null); do \
	v=$$(printf '%s' "$$t" | sed 's/^v//'); [ "$$v" = "$(VERSION)" ] || { echo "$$v"; break; }; done)
WIN_ARCH ?= all
DIST    ?= dist
PKG     := ./cmd/qka
BUN     := $(shell which bun)
LDFLAGS := -X qka/internal/cli.Version=$(VERSION)
# Windows GUI 产物只能在带 embeddedruntime 标签、且先跑过 build/embedassets
# 的构建里使用：否则双击会进安装向导，却在「解压运行时」一步失败
# （runtimebundle: 本次构建未内嵌运行时）。这里不再自己拼这两步，统一交给
# scripts/build-windows-exe.sh（Bun 缓存 + 构建锁 + embedassets + 标签 + verifype）。
ifeq ($(WIN_ARCH),all)
WIN_ARCHES := amd64 arm64
else
WIN_ARCHES := $(WIN_ARCH)
endif

.PHONY: build-darwin-arm64 build-darwin-amd64 build-linux build-windows \
	build-windows-cli release-windows release-macos-arm64 release-macos-amd64 \
	release-macos release-feed release-all release test vet fmt bench clean-apps \
	check-mirrors mirror-rank verify-release-notes memory-macos

build-darwin-arm64:
	CGO_ENABLED=1 GOOS=darwin GOARCH=arm64 go build -trimpath \
		-ldflags "$(LDFLAGS) -s -w" -o $(DIST)/build/qka-darwin-arm64 $(PKG)

build-darwin-amd64:
	CGO_ENABLED=1 GOOS=darwin GOARCH=amd64 go build -trimpath \
		-ldflags "$(LDFLAGS) -s -w" -o $(DIST)/build/qka-darwin-amd64 $(PKG)

build-linux:
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath \
		-ldflags "$(LDFLAGS) -s -w" -o $(DIST)/build/qka-linux-amd64 $(PKG)

# Windows GUI 产物：必须是自包含 exe（内嵌 Bun/adapters/provider-plugins）。
# 统一走发行脚本，避免再出现「GUI 版但没嵌运行时」的 exe——那种包能弹安装
# 向导，却必然在最后一步失败，用户侧表现为「安装失败：解压运行时失败」。
build-windows:
	@VERSION="$(VERSION)" DIST="$(abspath $(DIST))" WIN_ARCH="$(WIN_ARCH)" \
		scripts/build-windows-exe.sh
	@mkdir -p "$(DIST)/build"
	@for arch in $(WIN_ARCHES); do \
		cp "$(DIST)/QKA-$(VERSION)-windows-$$arch.exe" \
			"$(DIST)/build/QKA-windows-$$arch.exe" || exit 1; \
		echo "  $(DIST)/build/QKA-windows-$$arch.exe"; \
	done

# Windowless GUI builds cannot print to a terminal. Keep a console binary for
# serve/task-run/doctor and other CLI-only workflows.
build-windows-cli:
	@mkdir -p $(DIST)/build
	@for arch in amd64 arm64; do \
		echo "  windows/$$arch CLI"; \
		CGO_ENABLED=0 GOOS=windows GOARCH=$$arch go build -trimpath \
			-ldflags "$(LDFLAGS) -s -w" \
			-o $(DIST)/build/QKA-cli-windows-$$arch.exe $(PKG) || exit 1; \
	done

# Windows 单文件发行物：每个架构一个自包含 exe（内嵌 Bun、adapters/、
# provider-plugins/，首次运行解压到配置目录）。没有 zip、没有安装器。
release-windows:
	@VERSION="$(VERSION)" DIST="$(DIST)" WIN_ARCH="$(WIN_ARCH)" \
		scripts/build-windows-exe.sh

# 汇总已生成的 macOS DMG 与 Windows 单文件 exe，生成官方 feed.json 和 SHA256SUMS。
release-feed:
	@VERSION="$(VERSION)" DIST="$(abspath $(DIST))" \
		scripts/build-release-feed.sh

verify-release-notes:
	@VERSION="$(VERSION)" scripts/build-release-notes.sh --check "$(VERSION)"

# macOS 发布使用可安装 DMG，不再把裸二进制当作更新制品。
release-macos-arm64:
	@VERSION="$(VERSION)" ARCH=arm64 scripts/build-dmg.sh

release-macos-amd64:
	@VERSION="$(VERSION)" ARCH=amd64 scripts/build-dmg.sh

release-macos: release-macos-arm64 release-macos-amd64

# 完整发布必须同时具备 macOS 双架构与 Windows 双架构制品。
# 顺序很重要：先按实测重排镜像列表（顺序会被编译进二进制），再打包，
# 最后汇总 feed；否则发出去的包还带着上一次的旧排序。
release-all: verify-release-notes mirror-rank release-macos release-windows release-feed

release: release-macos

test:
	go test ./...

vet:
	go vet ./...

# 体检国内加速镜像并按成功率排序。默认只打印报告，不改文件。
#   make check-mirrors          体检：feed + 4MB 分片，全部并发
#   make check-mirrors WRITE=1  按结果重排源码
check-mirrors:
	@VERSION="$(if $(PROBE_VERSION),$(PROBE_VERSION),$(VERSION))" \
		scripts/check-mirrors.sh $(if $(WRITE),--write)

# 发版前的自动重排：用上一个已发布版本探测（新版本还没上传），把顺序写回
# 源码，并跑一遍相关测试确认没有改坏。探测失败（全部镜像不可用/断网）时
# 默认保留旧顺序继续发版，只打印警告；要让它阻塞发布请传 MIRRORS_STRICT=1。
mirror-rank:
	@version="$(if $(PROBE_VERSION),$(PROBE_VERSION),$(VERSION))"; \
	if [ -z "$$version" ]; then \
		echo "!! 找不到可体检的已发布版本（没有 git tag），跳过镜像重排"; \
		exit 0; \
	fi; \
	echo "==> 按 $$version 的实测结果重排国内镜像"; \
	if VERSION="$$version" scripts/check-mirrors.sh --write; then \
		go test ./internal/selfupdate ./internal/app ./cmd/releasefeed; \
		if ! git diff --quiet -- internal/selfupdate/service.go; then \
			echo "!! 镜像顺序已更新，记得提交后再发版（否则下一个 tag 会漏掉这次调整）"; \
		fi; \
	elif [ "$(MIRRORS_STRICT)" = "1" ]; then \
		echo "!! 镜像体检失败，MIRRORS_STRICT=1 要求中止发布" >&2; \
		exit 1; \
	else \
		echo "!! 镜像体检失败，保留现有顺序继续发版；加 MIRRORS_STRICT=1 可改为中止"; \
	fi

# 本地性能基线：只跑 Benchmark，不进入 CI（CI 机器噪声大，阈值会抖）。
# 覆盖三点：空闲轮询的 stat 快路径、零变化写库、速度快照指纹。
bench:
	go test -run '^$$' -bench . -benchmem ./internal/tokenspeed ./internal/providers ./internal/accounts ./internal/gui

# macOS 内存基线：make memory-macos INTERVAL=5 DURATION=60
INTERVAL ?= 5
DURATION ?= 60
memory-macos:
	scripts/measure-macos-memory.sh $(INTERVAL) $(DURATION)

fmt:
	gofmt -w .

# 清掉 dist 下可重建的 .app 副本（含手工备份）。体积统计工具会把所有 .app
# 都算成同一个应用，手工 cp 几份备份就会让「安装占用」虚高好几倍。
# 只删 .app，不碰 dmg / exe / build 产物。
clean-apps:
	@find dist/app dist/app-backups -maxdepth 1 -name "*.app" -exec rm -rf {} + 2>/dev/null || true
	@echo "已清理 dist 下的 .app 副本"
