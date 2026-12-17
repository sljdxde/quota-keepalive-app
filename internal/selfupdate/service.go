package selfupdate

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"time"

	"qka/internal/applog"
	"qka/internal/atomicfile"
)

const (
	// DefaultFeedURL is updated by the release pipeline. A local override keeps
	// development and controlled acceptance tests away from the network.
	DefaultFeedURL = "https://github.com/sljdxde/quota-keepalive-app/releases/latest/download/feed.json"
	// DomesticMirror 是国内镜像前缀：打开「国内镜像源」后 feed 与安装包都走
	// 这个 GitHub 代理，版本与 SHA-256 仍按官方 feed 校验。
	DomesticMirror = "https://ghfast.top/"
	maxFeedBytes   = 1 << 20
	// releasePagePrefix 是更新说明的官方地址前缀。
	releasePagePrefix = "https://github.com/sljdxde/quota-keepalive-app/releases/tag/"
	// downloadAttempts / feedAttempts 是镜像抖动的最大尝试次数（含首次）：
	// 连接被掐断、服务端 408/429/5xx 或长时间无数据都会自动重试，避免一次
	// 抖动就让检查或下载失败。
	downloadAttempts = 3
	feedAttempts     = 3
	// downloadDialTimeout 限制建连与 TLS 握手，downloadHeaderTimeout 限制
	// 等响应头的时间（镜像可能先回源再开始转发，给足余量）。
	downloadDialTimeout   = 15 * time.Second
	downloadHeaderTimeout = 120 * time.Second
	// mirrorFeedTimeout 限制走国内镜像的**单次** feed 尝试。镜像是可选的加速
	// 路径，不能让它挂住就把整个检查预算（feedTimeout）耗光——必须留出时间
	// 回退官方源，否则镜像一挂，检查更新就跟着一起卡死。
	mirrorFeedTimeout = 25 * time.Second
	// feedHedgeDelay 是官方源的最早启动时机。镜像正常时不必碰 GitHub 直连
	// （国内用户开镜像正是因为直连慢）；镜像明确失败则立刻起官方源，不等这
	// 个延迟。
	feedHedgeDelay = 3 * time.Second
)

// domesticMirrors 是按优先级排列的国内 GitHub 加速前缀。镜像只改变下载
// 前缀，版本与 SHA-256 仍由官方 feed 校验；任何镜像返回的字节对不上哈希
// 都会被丢弃并换下一个源，所以多接几个镜像不会扩大篡改面。
//
// 顺序由 scripts/check-mirrors.sh 实测生成：先看 feed 与 4MB 安装包分片的
// 成功率，成功率相同再按吞吐量。排名靠前只代表当下更可靠，公共代理会不定期
// 挂掉，运行时失败即自动跳过，官方源始终兜底。重排请跑 `make mirror-rank`
// 或 `make check-mirrors WRITE=1`。
//
// 最近一次体检：2026-12-08，版本 0.2.20，feed + 4MB 分片探测。
var domesticMirrors = []string{
	"https://gh.noki.icu/",
	"https://gh-proxy.org/",
	"https://github.mlmle.cn/",
	"https://fastgit.cc/",
	"https://git.669966.xyz/",
	"https://github.788787.xyz/",
	"https://github.880824.xyz/",
	"https://gh-proxy.com/",
	"https://ghproxy.xzhouqd.com/",
	"https://github.ihnic.com/",
	"https://github.ednovas.xyz/",
	DomesticMirror,
}

// DomesticMirrorPrefixes 返回内置国内镜像前缀的副本，避免调用方改到全局表。
func DomesticMirrorPrefixes() []string {
	return append([]string(nil), domesticMirrors...)
}

var (
	// feedTimeout 限制一次 feed 检查的总时长。走国内镜像时首字节可能要等
	// 十几秒；旧实现把所有请求都塞进 30s 的 Client.Timeout，慢速检查与
	// 大文件下载都会被误杀。
	feedTimeout = 60 * time.Second
	// downloadStallTimeout 是「连续多久没有收到任何数据」才判超时。下载不再
	// 设总时长上限：61-81 MB 的安装包经镜像下载常要几分钟，按总时长计时会
	// 误杀正常下载，只惩罚真正停滞的连接。
	downloadStallTimeout = 60 * time.Second
	// downloadRetryDelay 是重试前的等待基线，按尝试次数线性递增。
	downloadRetryDelay = 800 * time.Millisecond
)

// releasePageURL 返回某版本对应的 release 页面；版本为空时返回空串。
func releasePageURL(version string) string {
	value := normalizeVersion(version)
	if value == "" {
		return ""
	}
	return releasePagePrefix + "v" + value
}

var (
	// ErrNoArtifact reports a feed without a compatible release artifact.
	ErrNoArtifact = errors.New("selfupdate: no compatible release artifact")
	// ErrHashMismatch reports a downloaded artifact that failed SHA-256.
	ErrHashMismatch = errors.New("selfupdate: downloaded artifact checksum mismatch")
	// ErrNotStaged reports an install request before a verified download.
	ErrNotStaged = errors.New("selfupdate: update has not been downloaded")
	// errDownloadStalled 表示下载连续 downloadStallTimeout 没有任何数据，
	// 换一次连接可能恢复，所以归入可重试错误。
	errDownloadStalled = errors.New("selfupdate: 下载停滞超时，网络长时间无数据")
	// errUpdateTooLarge 表示安装包超过 maxUpdateBytes，重试没有意义。
	errUpdateTooLarge = errors.New("selfupdate: update artifact is too large")
)

var (
	updateProcessID = os.Getpid
	openUpdateFile  = func(path string) (io.WriteCloser, error) {
		return os.OpenFile(path, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	}
	absUpdatePath        = filepath.Abs
	maxUpdateBytes int64 = 512 << 20
)

// Release is the normalized update metadata used by the service.
type Release = ReleaseInfo

// HTTPDoer is the minimal HTTP client used by update checks.
type HTTPDoer interface {
	Do(*http.Request) (*http.Response, error)
}

// Artifact is one platform release file.
type Artifact struct {
	Platform string `json:"platform,omitempty"`
	Name     string `json:"name,omitempty"`
	URL      string `json:"url"`
	SHA256   string `json:"sha256"`
}

// Status is the credential-free update projection shown by the GUI.
type Status struct {
	CurrentVersion string `json:"current_version"`
	LatestVersion  string `json:"latest_version,omitempty"`
	Available      bool   `json:"available"`
	Downloaded     bool   `json:"downloaded"`
	Ready          bool   `json:"ready"`
	Artifact       string `json:"artifact,omitempty"`
	// ReleaseURL 指向这次版本在 GitHub 上的 release 页（兜底入口）。
	ReleaseURL string `json:"release_url,omitempty"`
	// ReleaseNotes 是这次版本的更新说明原文（Markdown），在应用内渲染。
	ReleaseNotes string `json:"release_notes,omitempty"`
	Message      string `json:"message,omitempty"`
}

type stagedRelease struct {
	Release
	Path string `json:"path"`
}

// Service coordinates a verified, user-local application update.
type Service struct {
	CurrentVersion string
	FeedURL        string
	// Mirror 是旧的环境变量镜像：只替换协议+主机，保留路径（反向代理）。
	Mirror string
	// MirrorPrefix 是前缀式镜像（如 https://ghfast.top/）：拼在完整 GitHub
	// 地址前面，同时作用于 feed 与安装包。
	MirrorPrefix string
	// MirrorPrefixes 是按优先级排列的前缀式镜像，生产环境使用内置的多个
	// 国内加速域名；MirrorPrefix 保留给环境变量与单测覆盖，二者同时设置时
	// 以 MirrorPrefix 为准。
	MirrorPrefixes []string
	StateDir       string
	Client         HTTPDoer
	Platform       string
	Executable     func() (string, error)
	StartInstaller func(context.Context, string, string) error
	// Progress 在下载过程中汇报进度（已下载字节, 总字节；总字节未知时为 0）。
	// 只用于 GUI 展示，不参与校验。
	Progress func(downloaded, total int64)
}

// New constructs a production update service.
func New(currentVersion, configDir string) *Service {
	stateDir := filepath.Join(configDir, "updates")
	service := &Service{
		CurrentVersion: currentVersion,
		FeedURL:        strings.TrimSpace(os.Getenv("QKA_UPDATE_FEED_URL")),
		Mirror:         strings.TrimSpace(os.Getenv("QKA_UPDATE_MIRROR")),
		StateDir:       stateDir,
		Client:         newHTTPClient(),
		Platform:       runtime.GOOS + "/" + runtime.GOARCH,
		Executable:     os.Executable,
		StartInstaller: startInstaller,
	}
	// 启动即回收上次更新留下的安装包：安装成功后安装脚本只删除自身，
	// staged.json 与 60MB+ 的 dmg/exe 会一直留在 updates/ 里。清理是
	// best-effort，失败只记日志，绝不影响启动。
	service.CleanupStale()
	return service
}

func (s *Service) feedURL() string {
	return s.feedSources()[0].url
}

// mirrorPrefixes 返回本次可用的前缀式镜像。MirrorPrefix 是旧的单镜像覆盖，
// 优先级高于 MirrorPrefixes；生产环境只设置 MirrorPrefixes。
func (s *Service) mirrorPrefixes() []string {
	// 显式 FeedURL 可能根本不是 GitHub（开发/自建源），不要擅自把它的
	// 制品地址套上 GitHub 加速前缀；旧的单镜像覆盖仍保留给兼容场景。
	if strings.TrimSpace(s.FeedURL) != "" {
		if value := strings.TrimSpace(s.MirrorPrefix); value != "" {
			return []string{value}
		}
		return nil
	}
	if value := strings.TrimSpace(s.MirrorPrefix); value != "" {
		return []string{value}
	}
	out := make([]string, 0, len(s.MirrorPrefixes))
	seen := make(map[string]struct{}, len(s.MirrorPrefixes))
	for _, raw := range s.MirrorPrefixes {
		prefix := strings.TrimSpace(raw)
		if prefix == "" {
			continue
		}
		if _, ok := seen[prefix]; ok {
			continue
		}
		seen[prefix] = struct{}{}
		out = append(out, prefix)
	}
	return out
}

// feedSource 是一个 feed 候选地址；mirror 为空表示官方源或显式覆盖地址。
type feedSource struct {
	url    string
	mirror string
}

// feedSources 返回 feed 的候选地址，按优先级排列：多个国内镜像在前，官方
// 源在后兜底。显式配置 FeedURL 时只使用该地址（开发/受控测试覆盖）。
func (s *Service) feedSources() []feedSource {
	if value := strings.TrimSpace(s.FeedURL); value != "" {
		return []feedSource{{url: value}}
	}
	prefixes := s.mirrorPrefixes()
	sources := make([]feedSource, 0, len(prefixes)+1)
	seen := make(map[string]struct{}, len(prefixes)+1)
	for _, prefix := range prefixes {
		mirrored, err := prefixMirror(DefaultFeedURL, prefix)
		if err != nil {
			continue
		}
		if _, ok := seen[mirrored]; ok {
			continue
		}
		seen[mirrored] = struct{}{}
		sources = append(sources, feedSource{
			url:    mirrored,
			mirror: strings.TrimRight(strings.TrimSpace(prefix), "/"),
		})
	}
	if _, ok := seen[DefaultFeedURL]; !ok {
		sources = append(sources, feedSource{url: DefaultFeedURL})
	}
	return sources
}

// feedCandidates 返回 feed 的候选地址列表，便于测试与诊断。
//
// 「国内镜像源」是加速选项，不是唯一入口。镜像域名一旦抽风（DNS 解析失败、
// 被墙、代理故障），只试镜像就会让「检查更新」彻底不可用——用户看到的是
// 一个看不懂的网络错误，而不是「换个源也能查」。所以这里始终把官方源作为
// 回退目标：镜像不通就自动走官方，只在两边都失败时才报错。
func (s *Service) feedCandidates() []string {
	sources := s.feedSources()
	out := make([]string, len(sources))
	for i, source := range sources {
		out[i] = source.url
	}
	return out
}

func (s *Service) client() HTTPDoer {
	if s.Client != nil {
		return s.Client
	}
	return newHTTPClient()
}

// newHTTPClient 构造更新检查/下载共用的客户端：不设 Client.Timeout（它的口径
// 是「含响应体在内的整次请求上限」，61-81 MB 的安装包必然超过），只限制建连、
// TLS 与等响应头的时长；下载过程由停滞看门狗兜底，feed 检查由 feedTimeout 兜底。
func newHTTPClient() *http.Client {
	dialer := &net.Dialer{Timeout: downloadDialTimeout, KeepAlive: 30 * time.Second}
	return &http.Client{
		Transport: &http.Transport{
			Proxy:                 http.ProxyFromEnvironment,
			DialContext:           dialer.DialContext,
			TLSHandshakeTimeout:   downloadDialTimeout,
			ResponseHeaderTimeout: downloadHeaderTimeout,
			IdleConnTimeout:       90 * time.Second,
			ExpectContinueTimeout: time.Second,
			ForceAttemptHTTP2:     true,
		},
	}
}

func (s *Service) platform() string {
	if value := strings.TrimSpace(s.Platform); value != "" {
		return value
	}
	return runtime.GOOS + "/" + runtime.GOARCH
}

// Check downloads the small official feed and selects this platform's update.
func (s *Service) Check(ctx context.Context) (Status, error) {
	status, _, err := s.fetchRelease(ctx)
	return status, err
}

func (s *Service) fetchRelease(ctx context.Context) (Status, Release, error) {
	status := s.status()
	// A previously verified update is already usable offline. Do not make
	// installation depend on the feed being reachable again after a restart.
	if status.Ready {
		return status, Release{}, nil
	}
	// feed 体积很小，但走镜像时首字节可能要等十几秒；用单次检查的总超时
	// 兜底，避免界面一直停在「检查中」。网络抖动由 readFeed 内部重试。
	ctx, cancel := context.WithTimeout(ctx, feedTimeout)
	defer cancel()
	feed, err := s.readFeed(ctx)
	if err != nil {
		return status, Release{}, err
	}
	// 走了回退地址就明说：镜像是默认开启的选项，用户有权知道它此刻不通，
	// 免得以为「一直走镜像」没问题。
	note := ""
	if feed.usedFallback {
		if feed.mirrorFailed {
			note = "国内镜像不可用，已改用官方源；"
		} else {
			note = "国内镜像较慢，已改用官方源；"
		}
	}
	release, err := selectRelease(feed.body, s.platform(), s.CurrentVersion, s.Mirror)
	if err == nil {
		mirrorPrefix := strings.TrimSpace(feed.mirror)
		if mirrorPrefix == "" {
			mirrorPrefix = strings.TrimSpace(s.MirrorPrefix)
		}
		if mirrorPrefix != "" {
			mirrored, mirrorErr := prefixMirror(release.URL, mirrorPrefix)
			if mirrorErr == nil {
				release.URL = mirrored
				release.MirrorPrefix = mirrorPrefix
			}
		}
	}
	if errors.Is(err, ErrNoUpdate) {
		status.Message = note + "当前已是最新版本"
		return status, Release{}, nil
	}
	if err != nil {
		return status, Release{}, err
	}
	status.LatestVersion = release.Version
	status.Available = true
	status.Artifact = release.Name
	status.ReleaseURL = releasePageURL(release.Version)
	status.ReleaseNotes = release.Notes
	status.Message = note + "发现新版本，可下载安装"
	return status, release, nil
}

// feedResult 是一次 feed 拉取的结果。
type feedResult struct {
	body []byte
	// mirror 是实际成功的镜像前缀；空字符串表示走的是官方源或显式覆盖地址。
	mirror string
	// usedFallback 表示配置了镜像但最终用了官方源。
	usedFallback bool
	// mirrorFailed 表示镜像确实失败过，而不是仅仅慢到被官方源抢先。
	// 界面据此区分「镜像坏了」和「镜像慢」——说错了会让人白折腾。
	mirrorFailed bool
}

// readFeed 拉取 feed：多个国内镜像并发尝试，官方源兜底。
//
// 候选地址是**并发**尝试的：镜像不通时（TLS 握手挂住、DNS 解析失败）串行
// 尝试会把等待叠成「镜像超时 + 官方源耗时」——实测镜像握手超时要 15 秒，
// 串起来就是 19 秒才出结果。并发后总耗时只是几路里较慢的那个。镜像正常时
// （国内直连慢的常见场景）镜像先回，其余请求会被立刻取消。
//
// 每个候选各自带重试：镜像偶发 DNS/失败或 5xx 时自动再试，避免一次网络
// 抖动就让「检查更新」直接失败。
func (s *Service) readFeed(ctx context.Context) (feedResult, error) {
	sources := s.feedSources()
	if len(sources) == 1 {
		body, err := s.readFeedWithRetry(ctx, sources[0].url, nil)
		if err != nil {
			return feedResult{}, err
		}
		return feedResult{body: body, mirror: sources[0].mirror}, nil
	}

	mirrorCount := 0
	for _, source := range sources {
		if source.mirror != "" {
			mirrorCount++
		}
	}
	inner, cancel := context.WithCancel(ctx)
	defer cancel()
	type outcome struct {
		index int
		body  []byte
		err   error
	}
	outcomes := make(chan outcome, len(sources))
	// mirrorsTried 在所有镜像都至少失败过一次后关闭，官方源据此跳过等待
	// 直接开始；镜像正常时官方源仍然会稍微晚一点起跑。
	mirrorsTried := make(chan struct{})
	var mirrorFailureCount atomic.Int32
	for index, source := range sources {
		go func(index int, source feedSource) {
			onFirstError := func() {}
			if source.mirror != "" {
				onFirstError = func() {
					if mirrorFailureCount.Add(1) == int32(mirrorCount) {
						close(mirrorsTried)
					}
				}
			}
			attemptCtx := inner
			cancelAttempt := func() {}
			if source.mirror != "" {
				// 主地址（镜像）额外限时：它只是加速路径，不该占着整个检查
				// 预算不放；官方源沿用外层预算。
				attemptCtx, cancelAttempt = context.WithTimeout(inner, mirrorFeedTimeout)
			} else {
				// 官方源先等一会儿：镜像多半能成，不必每次检查都往 GitHub
				// 直连打一个请求（国内直连慢正是开镜像的原因）。所有镜像
				// 明确失败时立刻开始，不白等。
				select {
				case <-mirrorsTried:
				case <-time.After(feedHedgeDelay):
				case <-inner.Done():
				}
			}
			defer cancelAttempt()
			body, err := s.readFeedWithRetry(attemptCtx, source.url, onFirstError)
			outcomes <- outcome{index: index, body: body, err: err}
		}(index, source)
	}

	failures := make([]error, len(sources))
	result := feedResult{}
	successIndex := -1
	for range sources {
		got := <-outcomes
		if got.err == nil {
			if successIndex < 0 || got.index < successIndex {
				successIndex = got.index
				result.body = got.body
				result.mirror = sources[got.index].mirror
			}
			// 已经拿到可用结果：取消其余候选，别让它们继续占着连接。
			cancel()
			continue
		}
		failures[got.index] = got.err
	}
	if successIndex < 0 {
		if err := ctx.Err(); err != nil {
			return feedResult{}, err
		}
		return feedResult{}, s.feedError(sources, failures)
	}
	result.usedFallback = mirrorCount > 0 && sources[successIndex].mirror == ""
	// 只有真的失败（不是被我们抢先取消）才算「镜像不可用」。
	if result.usedFallback {
		for index, source := range sources {
			if source.mirror == "" {
				continue
			}
			if failures[index] != nil && !errors.Is(failures[index], context.Canceled) {
				result.mirrorFailed = true
				break
			}
		}
	}
	return result, nil
}

// readFeedWithRetry 带重试地拉取单个地址。
//
// 返回的是**首个**错误而不是最后一个：重试中途被取消时，最后一个错误会是
// context.Canceled，把真正的根因（DNS 解析失败之类）盖掉了。
//
// onFirstError 在第一次失败时调用一次（可为 nil）：让回退地址不必等这边把
// 重试次数用完。
func (s *Service) readFeedWithRetry(
	ctx context.Context, url string, onFirstError func(),
) ([]byte, error) {
	var firstErr error
	for attempt := 1; ; attempt++ {
		body, err := s.readFeedOnce(ctx, url)
		if err == nil {
			if err = validateFeed(body); err == nil {
				return body, nil
			}
		}
		if firstErr == nil {
			firstErr = err
			if onFirstError != nil {
				onFirstError()
			}
		}
		if attempt >= feedAttempts || !retryableTransfer(err) {
			return nil, firstErr
		}
		if err := waitRetry(ctx, attempt); err != nil {
			return nil, firstErr
		}
	}
}

// feedError 汇总各候选地址的失败原因。镜像是默认开启的选项，全部失败时
// 必须说清楚「不是只有某一个镜像不行」，否则用户会一直以为是单点问题。
func (s *Service) feedError(sources []feedSource, failures []error) error {
	if len(failures) == 0 {
		return errors.New("selfupdate: 无法读取更新源")
	}
	if len(sources) < 2 {
		return failures[0]
	}
	parts := make([]string, 0, len(sources))
	mirrorIndex := 0
	for index, source := range sources {
		if failures[index] == nil {
			continue
		}
		label := "官方源"
		if source.mirror != "" {
			mirrorIndex++
			label = fmt.Sprintf("镜像%d", mirrorIndex)
		}
		parts = append(parts, fmt.Sprintf("%s %v", label, failures[index]))
	}
	if len(parts) == 0 {
		return errors.New("selfupdate: 无法读取更新源")
	}
	return fmt.Errorf("国内镜像与官方源都不可达：%s", strings.Join(parts, "；"))
}

// readFeedOnce 读取一次 feed，并在这里校验状态码与体积上限。
func (s *Service) readFeedOnce(ctx context.Context, url string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	// feed 是“最新版本”的小文件，必须尽量拿到最新一份；镜像/CDN 缓存旧
	// feed 会让用户在新版本发布后一段时间内仍看到“已是最新”。
	req.Header.Set("Cache-Control", "no-cache")
	req.Header.Set("Pragma", "no-cache")
	resp, err := s.client().Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		if isTransientStatus(resp.StatusCode) {
			return nil, transientStatusError{resource: "feed", code: resp.StatusCode}
		}
		return nil, fmt.Errorf("selfupdate: feed HTTP %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxFeedBytes+1))
	if err != nil {
		return nil, err
	}
	if len(body) > maxFeedBytes {
		return nil, errors.New("selfupdate: feed is too large")
	}
	return body, nil
}

// feedData 是 feed 中 stable 段的有效内容。解析时就要求版本号非空，避免
// 某些镜像用 200 + HTML/错误 JSON 冒充成功响应，把真正可用的候选挡在后面。
type feedData struct {
	Version   string
	URL       string
	Name      string
	SHA256    string
	Notes     string
	Artifacts []Artifact
}

func parseFeed(data []byte) (feedData, error) {
	var raw struct {
		Stable struct {
			Version   string     `json:"version"`
			URL       string     `json:"url"`
			Name      string     `json:"name"`
			SHA256    string     `json:"sha256"`
			Notes     string     `json:"notes"`
			Artifacts []Artifact `json:"artifacts"`
		} `json:"stable"`
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		return feedData{}, err
	}
	stable := raw.Stable
	if strings.TrimSpace(stable.Version) == "" {
		return feedData{}, errors.New("selfupdate: feed has no stable version")
	}
	return feedData{
		Version: stable.Version, URL: stable.URL, Name: stable.Name,
		SHA256: stable.SHA256, Notes: stable.Notes, Artifacts: stable.Artifacts,
	}, nil
}

func validateFeed(data []byte) error {
	_, err := parseFeed(data)
	return err
}

// DownloadAndApply downloads and verifies the update, then starts the
// platform-specific background handoff. Current process exit remains the GUI's
// responsibility so it can finish closing windows and release the run lock.
func (s *Service) DownloadAndApply(ctx context.Context) (Status, error) {
	status := s.status()
	if status.Ready {
		return s.applyStaged(ctx, status)
	}
	status, release, err := s.fetchRelease(ctx)
	if err != nil {
		return status, err
	}
	if !status.Available {
		return status, ErrNoUpdate
	}
	path, err := s.download(ctx, release)
	if err != nil {
		return status, err
	}
	return s.applyDownloaded(ctx, status, path)
}

func (s *Service) applyStaged(ctx context.Context, status Status) (Status, error) {
	staged, ok := s.stagedRelease()
	if !ok {
		return status, ErrNotStaged
	}
	return s.applyDownloaded(ctx, status, staged.Path)
}

func (s *Service) applyDownloaded(
	ctx context.Context, status Status, path string,
) (Status, error) {
	if s.StartInstaller == nil {
		return status, errors.New("selfupdate: installer is unavailable")
	}
	target, err := s.installer()
	if err != nil {
		return status, err
	}
	if err := s.StartInstaller(ctx, target, path); err != nil {
		return status, err
	}
	status.Downloaded = true
	status.Ready = true
	status.Message = "更新已就绪；Quota Keepalive 退出后会自动替换并重新启动"
	return status, nil
}

// download 下载并校验安装包。大文件不设总超时：只在「连续无数据」时判停滞；
// 对网络抖动、408/429/5xx 自动重试，避免镜像偶发超时让整个更新失败。
func (s *Service) download(ctx context.Context, release Release) (string, error) {
	if strings.TrimSpace(release.URL) == "" || strings.TrimSpace(release.SHA256) == "" {
		return "", errors.New("selfupdate: artifact URL and SHA-256 are required")
	}
	if strings.TrimSpace(s.StateDir) == "" {
		return "", errors.New("selfupdate: state directory is unavailable")
	}
	if err := atomicfile.EnsureDir(s.StateDir, 0o700); err != nil {
		return "", err
	}
	name := filepath.Base(release.Name)
	if name == "." || name == string(filepath.Separator) || name == "" {
		name = "qka-update"
	}
	path := filepath.Join(s.StateDir, name)
	tmp := path + ".part"
	expected := strings.TrimSpace(release.SHA256)
	candidates := s.artifactCandidates(release)
	var lastErr error
	for attempt := 1; ; attempt++ {
		for _, url := range candidates {
			sum, err := s.downloadOnce(ctx, url, tmp)
			if err != nil {
				lastErr = err
				continue
			}
			if !strings.EqualFold(sum, expected) {
				// 镜像给出的字节与官方 feed 的哈希对不上：换一个源再试，
				// 但官方源也校验失败时必须报出来，不能悄悄放过。
				_ = os.Remove(tmp)
				lastErr = ErrHashMismatch
				continue
			}
			if err := os.Rename(tmp, path); err != nil {
				_ = os.Remove(tmp)
				return "", err
			}
			meta, _ := json.Marshal(stagedRelease{Release: release, Path: path})
			if err := atomicfile.WriteFile(filepath.Join(s.StateDir, "staged.json"), meta, 0o600); err != nil {
				return "", err
			}
			return path, nil
		}
		if attempt >= downloadAttempts || !retryableTransfer(lastErr) {
			return "", lastErr
		}
		if err := waitRetry(ctx, attempt); err != nil {
			return "", err
		}
	}
}

func trimMirrorPrefix(rawURL, prefix string) string {
	prefix = strings.TrimRight(strings.TrimSpace(prefix), "/")
	if prefix == "" || !strings.HasPrefix(rawURL, prefix+"/") {
		return ""
	}
	return strings.TrimPrefix(rawURL, prefix+"/")
}

// artifactCandidates 返回安装包的候选地址。feed 实际走通的镜像排第一，
// 其余镜像随后，官方源最后兜底——这样检查更新快的那条链路通常也能直接
// 拿来下大文件，不必再从零试探。哈希仍按官方 feed 校验，换源不会绕过
// 完整性检查。
func (s *Service) artifactCandidates(release Release) []string {
	primary := strings.TrimSpace(release.URL)
	if primary == "" {
		return nil
	}
	prefixes := s.mirrorPrefixes()
	preferred := strings.TrimSpace(release.MirrorPrefix)
	official := ""
	if preferred != "" {
		official = trimMirrorPrefix(primary, preferred)
	}
	if official == "" {
		for _, prefix := range prefixes {
			if stripped := trimMirrorPrefix(primary, prefix); stripped != "" {
				official = stripped
				preferred = strings.TrimRight(strings.TrimSpace(prefix), "/")
				break
			}
		}
	}
	if official == "" {
		official = primary
		preferred = ""
	}

	out := make([]string, 0, len(prefixes)+2)
	seen := make(map[string]struct{}, len(prefixes)+2)
	add := func(url string) {
		url = strings.TrimSpace(url)
		if url == "" {
			return
		}
		if _, ok := seen[url]; ok {
			return
		}
		seen[url] = struct{}{}
		out = append(out, url)
	}

	if preferred != "" {
		// release.URL 已经是 feed 成功镜像的地址，优先复用同一条链路。
		add(primary)
		for _, prefix := range prefixes {
			normalized := strings.TrimRight(strings.TrimSpace(prefix), "/")
			if normalized == preferred {
				continue
			}
			if mirrored, err := prefixMirror(official, normalized); err == nil {
				add(mirrored)
			}
		}
		add(official)
		return out
	}

	// 官方 feed 能通说明镜像这次没抢到；先走官方源，失败后再试镜像。
	add(official)
	for _, prefix := range prefixes {
		if mirrored, err := prefixMirror(official, prefix); err == nil {
			add(mirrored)
		}
	}
	return out
}

// downloadOnce 是完整的一次下载尝试：写完临时文件并返回内容哈希，大小与
// SHA-256 的最终判定由调用方统一做（重试时重新完整写一遍，不做断点续传）。
func (s *Service) downloadOnce(ctx context.Context, url, tmp string) (string, error) {
	attemptCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	watch := newStallWatch(downloadStallTimeout, cancel)
	defer watch.stop()
	req, err := http.NewRequestWithContext(attemptCtx, http.MethodGet, url, nil)
	if err != nil {
		return "", err
	}
	resp, err := s.client().Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		if isTransientStatus(resp.StatusCode) {
			return "", transientStatusError{resource: "download", code: resp.StatusCode}
		}
		return "", fmt.Errorf("selfupdate: download HTTP %d", resp.StatusCode)
	}
	f, err := openUpdateFile(tmp)
	if err != nil {
		return "", err
	}
	hash := sha256.New()
	total := resp.ContentLength
	if total < 0 {
		total = 0
	}
	var source io.Reader = io.LimitReader(&stallReader{reader: resp.Body, watch: watch}, maxUpdateBytes+1)
	if s.Progress != nil {
		source = &progressReader{reader: source, total: total, report: s.Progress}
	}
	written, copyErr := io.Copy(io.MultiWriter(f, hash), source)
	closeErr := f.Close()
	if copyErr != nil {
		_ = os.Remove(tmp)
		if watch.stalled.Load() {
			return "", errDownloadStalled
		}
		return "", copyErr
	}
	if closeErr != nil {
		_ = os.Remove(tmp)
		return "", closeErr
	}
	if written > maxUpdateBytes {
		_ = os.Remove(tmp)
		return "", errUpdateTooLarge
	}
	return hex.EncodeToString(hash.Sum(nil)), nil
}

// retryableTransfer 判断一次下载失败是否值得重试：网络错误、停滞超时、服务端
// 临时错误与连接被提前掐断都可重试；HTTP 4xx、写盘/重命名失败、哈希不符与
// 超大文件重试没有意义。
func retryableTransfer(err error) bool {
	if errors.Is(err, errDownloadStalled) {
		return true
	}
	var statusErr transientStatusError
	if errors.As(err, &statusErr) {
		return true
	}
	var netErr net.Error
	if errors.As(err, &netErr) {
		return true
	}
	return errors.Is(err, io.ErrUnexpectedEOF)
}

// isTransientStatus 报告 HTTP 状态是否是「换一次连接可能成功」的临时错误。
func isTransientStatus(status int) bool {
	return status == http.StatusRequestTimeout ||
		status == http.StatusTooManyRequests ||
		status >= 500
}

// waitRetry 在两次尝试之间等待；父 context 取消时立即返回，保证用户
// 关掉应用或取消操作时不会卡在重试等待里。
func waitRetry(ctx context.Context, attempt int) error {
	timer := time.NewTimer(downloadRetryDelay * time.Duration(attempt))
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

// transientStatusError 表示服务端返回的临时错误（408/429/5xx），可以重试。
type transientStatusError struct {
	resource string
	code     int
}

func (e transientStatusError) Error() string {
	return fmt.Sprintf("selfupdate: %s HTTP %d", e.resource, e.code)
}

// stallWatch 在连续 timeout 没有任何读取进度时取消请求，避免下载无限挂起。
// 每读到数据就重置计时器，所以只惩罚真正停滞的连接。
type stallWatch struct {
	timeout time.Duration
	timer   *time.Timer
	stalled atomic.Bool
}

func newStallWatch(timeout time.Duration, cancel context.CancelFunc) *stallWatch {
	watch := &stallWatch{timeout: timeout}
	watch.timer = time.AfterFunc(timeout, func() {
		watch.stalled.Store(true)
		cancel()
	})
	return watch
}

func (w *stallWatch) touch() { w.timer.Reset(w.timeout) }
func (w *stallWatch) stop()  { w.timer.Stop() }

// stallReader 把每次成功读取的进度喂给 stallWatch。
type stallReader struct {
	reader io.Reader
	watch  *stallWatch
}

func (r *stallReader) Read(buf []byte) (int, error) {
	n, err := r.reader.Read(buf)
	if n > 0 {
		r.watch.touch()
	}
	return n, err
}

// progressReader 按约 200ms 的节流频率汇报下载进度，避免每个 32KB chunk
// 都推一次事件把前端刷爆。
type progressReader struct {
	reader io.Reader
	total  int64
	done   int64
	last   time.Time
	report func(downloaded, total int64)
}

func (p *progressReader) Read(buf []byte) (int, error) {
	n, err := p.reader.Read(buf)
	p.done += int64(n)
	if p.report != nil && (err != nil || time.Since(p.last) >= 200*time.Millisecond) {
		p.last = time.Now()
		p.report(p.done, p.total)
	}
	return n, err
}

func (s *Service) status() Status {
	current := s.CurrentVersion
	if strings.TrimSpace(current) == "" {
		current = "dev"
	}
	status := Status{CurrentVersion: current, Message: "尚未检查更新"}
	staged, ok := s.stagedRelease()
	if !ok || !newer(staged.Version, current) {
		return status
	}
	status.LatestVersion = staged.Version
	status.Available = true
	status.Downloaded = true
	status.Ready = true
	status.Artifact = staged.Name
	status.ReleaseURL = releasePageURL(staged.Version)
	status.ReleaseNotes = staged.Notes
	status.Message = "已验证的更新已暂存"
	return status
}

func (s *Service) stagedRelease() (stagedRelease, bool) {
	if strings.TrimSpace(s.StateDir) == "" {
		return stagedRelease{}, false
	}
	data, err := os.ReadFile(filepath.Join(s.StateDir, "staged.json"))
	if err != nil {
		return stagedRelease{}, false
	}
	var staged stagedRelease
	if json.Unmarshal(data, &staged) != nil || staged.Path == "" || staged.Version == "" {
		return stagedRelease{}, false
	}
	if !pathWithin(s.StateDir, staged.Path) {
		return stagedRelease{}, false
	}
	info, err := os.Stat(staged.Path)
	if err != nil || info.IsDir() {
		return stagedRelease{}, false
	}
	return staged, true
}

func pathWithin(root, candidate string) bool {
	absRoot, err := absUpdatePath(root)
	if err != nil {
		return false
	}
	absCandidate, err := absUpdatePath(candidate)
	if err != nil {
		return false
	}
	relative, err := filepath.Rel(absRoot, absCandidate)
	if err != nil || relative == "." || relative == ".." ||
		strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
		return false
	}
	return true
}

// CleanupStale 回收 updates/ 目录里不再需要的更新残留，best-effort：
//   - staged.json 指向的版本不高于当前版本（更新已安装成功，或回滚/降级后
//     失效）：删除该安装包与 staged.json；
//   - 下载中断留下的 *.part：一律删除；
//   - 目录里本服务下载的旧安装包（QKA-*.dmg/.pkg/.zip/.exe）：除当前仍待
//     安装的那一份外全部删除；
//   - 其它文件（安装脚本、错误日志、非本服务命名的文件）一律不动。
//
// 正在等待安装的更新（staged 版本 > 当前版本）必须保留。任何失败只记日志，
// 不向调用方返回错误：清理只是启动辅助动作，不能因为目录只读、文件被占用
// 而影响应用启动。
func (s *Service) CleanupStale() {
	stateDir := strings.TrimSpace(s.StateDir)
	if stateDir == "" {
		return
	}
	entries, err := os.ReadDir(stateDir)
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) {
			applog.Debugf("selfupdate", "读取更新目录失败，跳过清理 dir=%s: %v", stateDir, err)
		}
		return
	}

	keepPath := ""
	staged, ok := s.stagedRelease()
	current := strings.TrimSpace(s.CurrentVersion)
	if current == "" {
		current = "dev"
	}
	if ok && newer(staged.Version, current) {
		keepPath = staged.Path
	} else {
		// staged 已失效或元数据损坏：先删安装包再删元数据，避免留下无人
		// 引用的孤儿包。staged.Path 已经过 pathWithin 校验，不会删到
		// StateDir 之外。
		if ok {
			s.removeUpdateFile(staged.Path)
		}
		s.removeUpdateFile(filepath.Join(stateDir, "staged.json"))
	}

	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		names = append(names, entry.Name())
	}
	for _, path := range staleUpdateFiles(stateDir, names, keepPath) {
		s.removeUpdateFile(path)
	}
}

// removeUpdateFile 删除一个更新残留文件；文件已不存在视为清理完成，
// 其它失败只记 warn，留给下次启动重试。
func (s *Service) removeUpdateFile(path string) {
	if err := os.Remove(path); err != nil {
		if !errors.Is(err, os.ErrNotExist) {
			applog.Warnf("selfupdate", "清理更新残留失败 path=%s: %v", path, err)
		}
		return
	}
	applog.Infof("selfupdate", "已清理更新残留 file=%s", filepath.Base(path))
}

// staleUpdateFiles 是清理规则里的纯函数部分：根据 StateDir 下的普通文件名
// 计算应删除的文件路径。keepPath 是仍待安装的安装包路径（没有则为空）。
//
// 只处理两类文件：*.part（下载中断残留）与 isUpdateArtifactName 认可的
// 安装包；staged.json、安装脚本、日志及其它文件都不在此列。
func staleUpdateFiles(stateDir string, names []string, keepPath string) []string {
	keep := filepath.Clean(keepPath)
	stale := make([]string, 0, len(names))
	for _, name := range names {
		path := filepath.Join(stateDir, name)
		if strings.HasSuffix(strings.ToLower(name), ".part") {
			stale = append(stale, path)
			continue
		}
		if !isUpdateArtifactName(name) {
			continue
		}
		if keepPath != "" && filepath.Clean(path) == keep {
			continue
		}
		stale = append(stale, path)
	}
	return stale
}

// isUpdateArtifactName 判断文件名是否本服务下载的安装包：QKA 前缀加发行
// 流水线使用的安装包扩展名（QKA-<version>-<platform>.dmg/.exe/.zip）。
// 收紧到固定命名模式，避免误删 updates/ 下其它文件（如 qka-install.sh、
// qka-install-error.log 或用户自己的 QKA.backup.zip）。
func isUpdateArtifactName(name string) bool {
	ext := filepath.Ext(name)
	switch strings.ToLower(ext) {
	case ".dmg", ".pkg", ".zip", ".exe":
	default:
		return false
	}
	stem := strings.TrimSuffix(name, ext)
	if strings.EqualFold(stem, "QKA") {
		return true
	}
	return len(stem) > 4 && strings.EqualFold(stem[:4], "QKA-")
}

func selectRelease(data []byte, platform, current, mirror string) (Release, error) {
	stable, err := parseFeed(data)
	if err != nil {
		return Release{}, err
	}
	selected := Artifact{URL: stable.URL, SHA256: stable.SHA256, Name: stable.Name}
	if len(stable.Artifacts) > 0 {
		found := false
		for _, artifact := range stable.Artifacts {
			if artifact.Platform == platform {
				selected = artifact
				found = true
				break
			}
		}
		if !found {
			return Release{}, ErrNoArtifact
		}
	}
	release := Release{
		Version: stable.Version, URL: selected.URL,
		SHA256: selected.SHA256, Name: selected.Name, Notes: stable.Notes,
	}
	if !newer(release.Version, current) {
		return Release{}, ErrNoUpdate
	}
	if mirror != "" {
		url, err := applyMirror(release.URL, mirror)
		if err != nil {
			return Release{}, err
		}
		release.URL = url
	}
	return release, nil
}
