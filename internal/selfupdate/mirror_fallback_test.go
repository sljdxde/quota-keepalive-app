package selfupdate

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

// 镜像域名解析失败（用户实际遇到的情况：dial tcp: lookup ghfast.top:
// no such host）时，检查更新必须自动回退官方源，而不是直接失败。
func TestFeedFallsBackToOfficialWhenMirrorUnreachable(t *testing.T) {
	artifact := "https://github.com/sljdxde/quota-keepalive-app/releases/download/v0.1.70/QKA-0.1.70-arm64.dmg"
	feed := releaseFeed("0.1.70", "darwin/arm64", "QKA-0.1.70-arm64.dmg",
		artifact, strings.Repeat("a", 64), true)
	var mu sync.Mutex
	var requested []string
	svc := &Service{
		CurrentVersion: "0.1.69",
		Platform:       "darwin/arm64",
		MirrorPrefix:   DomesticMirror,
		Client: doerFunc(func(req *http.Request) (*http.Response, error) {
			mu.Lock()
			requested = append(requested, req.URL.String())
			mu.Unlock()
			if strings.HasPrefix(req.URL.String(), DomesticMirror) {
				return nil, &net.DNSError{Err: "no such host", Name: "ghfast.top"}
			}
			return response(200, bytes.NewReader(feed)), nil
		}),
	}

	status, release, err := svc.fetchRelease(context.Background())
	if err != nil {
		t.Fatalf("镜像不可达时应回退官方源，实际报错: %v", err)
	}
	if !status.Available || release.Version != "0.1.70" {
		t.Fatalf("status = %+v release = %+v", status, release)
	}
	// 界面必须明确告诉用户镜像不通了，别让人以为镜像一直正常。
	if !strings.Contains(status.Message, "国内镜像不可用") {
		t.Fatalf("message = %q，应说明已回退官方源", status.Message)
	}
	mu.Lock()
	got := append([]string(nil), requested...)
	mu.Unlock()
	// 两路并发，顺序不再是契约：镜像与官方源都必须被试过。
	sawMirror, sawOfficial := false, false
	for _, url := range got {
		if strings.HasPrefix(url, DomesticMirror) {
			sawMirror = true
		}
		if url == DefaultFeedURL {
			sawOfficial = true
		}
	}
	if !sawMirror || !sawOfficial {
		t.Fatalf("镜像与官方源都应被请求过，实际 %v", got)
	}
}

// 镜像与官方源都不通时，错误要说清两边都失败，别只丢一个镜像的 DNS 错误。
func TestFeedErrorMentionsBothSources(t *testing.T) {
	svc := &Service{
		CurrentVersion: "0.1.69",
		MirrorPrefix:   DomesticMirror,
		Client: doerFunc(func(req *http.Request) (*http.Response, error) {
			return nil, &net.DNSError{Err: "no such host", Name: "ghfast.top"}
		}),
	}
	_, _, err := svc.fetchRelease(context.Background())
	if err == nil {
		t.Fatal("两边都不可达时应报错")
	}
	if !strings.Contains(err.Error(), "都不可达") {
		t.Fatalf("err = %v，应说明镜像与官方源都不可达", err)
	}
}

// 安装包下载同样要能回退：镜像挂了就退回官方源，且哈希仍按官方 feed 校验。
func TestDownloadFallsBackToOfficialWhenMirrorUnreachable(t *testing.T) {
	artifact := "https://github.com/sljdxde/quota-keepalive-app/releases/download/v0.1.70/QKA-0.1.70-arm64.dmg"
	payload := []byte("installer-bytes")
	hash := sha256Hex(payload)
	dir := t.TempDir()
	var mu sync.Mutex
	var requested []string
	svc := &Service{
		CurrentVersion: "0.1.69",
		Platform:       "darwin/arm64",
		MirrorPrefix:   DomesticMirror,
		StateDir:       dir,
		Client: doerFunc(func(req *http.Request) (*http.Response, error) {
			mu.Lock()
			requested = append(requested, req.URL.String())
			mu.Unlock()
			if strings.HasPrefix(req.URL.String(), DomesticMirror) {
				return nil, &net.DNSError{Err: "no such host", Name: "ghfast.top"}
			}
			return response(200, bytes.NewReader(payload)), nil
		}),
	}
	release := Release{Version: "0.1.70", URL: DomesticMirror + artifact, SHA256: hash, Name: "QKA.dmg"}
	path, err := svc.download(context.Background(), release)
	if err != nil {
		t.Fatalf("镜像不可达时应回退官方源下载: %v", err)
	}
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("读取下载结果: %v", err)
	}
	if !bytes.Equal(got, payload) {
		t.Fatalf("下载内容不对: %q", got)
	}
	mu.Lock()
	saw := append([]string(nil), requested...)
	mu.Unlock()
	if len(saw) < 2 {
		t.Fatalf("应先试镜像再试官方源，实际请求 %v", saw)
	}
	if saw[1] != artifact {
		t.Fatalf("回退地址应是官方制品地址，实际 %q", saw[1])
	}
}

// 镜像给的字节对不上官方哈希时，要换源再试；官方源也校验不过才报错。
func TestDownloadRejectsMismatchedMirrorBytes(t *testing.T) {
	artifact := "https://github.com/sljdxde/quota-keepalive-app/releases/download/v0.1.70/QKA-0.1.70-arm64.dmg"
	payload := []byte("installer-bytes")
	hash := sha256Hex(payload)
	dir := t.TempDir()
	svc := &Service{
		CurrentVersion: "0.1.69",
		Platform:       "darwin/arm64",
		MirrorPrefix:   DomesticMirror,
		StateDir:       dir,
		Client: doerFunc(func(req *http.Request) (*http.Response, error) {
			if strings.HasPrefix(req.URL.String(), DomesticMirror) {
				return response(200, bytes.NewReader([]byte("tampered"))), nil
			}
			return response(200, bytes.NewReader(payload)), nil
		}),
	}
	release := Release{Version: "0.1.70", URL: DomesticMirror + artifact, SHA256: hash, Name: "QKA.dmg"}
	path, err := svc.download(context.Background(), release)
	if err != nil {
		t.Fatalf("镜像字节不符时应换官方源: %v", err)
	}
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("读取下载结果: %v", err)
	}
	if !bytes.Equal(got, payload) {
		t.Fatalf("应采用官方源的字节，实际 %q", got)
	}
}

// 官方源的字节也不对时必须报错，不能悄悄放过被篡改的安装包。
func TestDownloadFailsWhenOfficialBytesMismatch(t *testing.T) {
	artifact := "https://github.com/sljdxde/quota-keepalive-app/releases/download/v0.1.70/QKA-0.1.70-arm64.dmg"
	dir := t.TempDir()
	svc := &Service{
		CurrentVersion: "0.1.69",
		Platform:       "darwin/arm64",
		MirrorPrefix:   DomesticMirror,
		StateDir:       dir,
		Client: doerFunc(func(req *http.Request) (*http.Response, error) {
			return response(200, bytes.NewReader([]byte("tampered"))), nil
		}),
	}
	release := Release{Version: "0.1.70", URL: DomesticMirror + artifact, SHA256: sha256Hex([]byte("x")), Name: "QKA.dmg"}
	if _, err := svc.download(context.Background(), release); !errors.Is(err, ErrHashMismatch) {
		t.Fatalf("err = %v，want ErrHashMismatch", err)
	}
}

// 没有开镜像时，候选地址只有官方源一个，行为不变。
func TestFeedCandidatesWithoutMirror(t *testing.T) {
	svc := &Service{}
	candidates := svc.feedCandidates()
	if len(candidates) != 1 || candidates[0] != DefaultFeedURL {
		t.Fatalf("candidates = %v", candidates)
	}
}

// 显式指定 FeedURL 时以它为准（测试/开发覆盖），不额外拼镜像。
func TestFeedCandidatesWithExplicitFeedURL(t *testing.T) {
	svc := &Service{FeedURL: "https://updates.example/feed"}
	candidates := svc.feedCandidates()
	if len(candidates) != 1 || candidates[0] != "https://updates.example/feed" {
		t.Fatalf("candidates = %v", candidates)
	}
}

// 镜像开启时候选顺序是「镜像 → 官方」，官方永远兜底。
func TestFeedCandidatesWithMirrorKeepsOfficialFallback(t *testing.T) {
	svc := &Service{MirrorPrefix: DomesticMirror}
	candidates := svc.feedCandidates()
	if len(candidates) != 2 {
		t.Fatalf("candidates = %v", candidates)
	}
	if candidates[0] != DomesticMirror+DefaultFeedURL {
		t.Fatalf("主地址 = %q", candidates[0])
	}
	if candidates[1] != DefaultFeedURL {
		t.Fatalf("回退地址 = %q", candidates[1])
	}
}

// sha256Hex 便于测试构造官方 feed 里的哈希。
func sha256Hex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

// 确认暂存目录里不会残留镜像下载的半成品。
func TestDownloadLeavesNoPartialFile(t *testing.T) {
	artifact := "https://github.com/sljdxde/quota-keepalive-app/releases/download/v0.1.70/QKA-0.1.70-arm64.dmg"
	dir := t.TempDir()
	svc := &Service{
		CurrentVersion: "0.1.69",
		Platform:       "darwin/arm64",
		MirrorPrefix:   DomesticMirror,
		StateDir:       dir,
		Client: doerFunc(func(req *http.Request) (*http.Response, error) {
			return nil, errors.New("boom")
		}),
	}
	release := Release{Version: "0.1.70", URL: DomesticMirror + artifact, SHA256: sha256Hex([]byte("x")), Name: "QKA.dmg"}
	if _, err := svc.download(context.Background(), release); err == nil {
		t.Fatal("应报错")
	}
	if _, err := os.Stat(filepath.Join(dir, "QKA.dmg.part")); !os.IsNotExist(err) {
		t.Fatalf("不应留下 .part 残留: %v", err)
	}
}
