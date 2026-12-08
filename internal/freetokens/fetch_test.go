package freetokens

import (
	"context"
	"encoding/json"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func serverPayload(t *testing.T) []byte {
	t.Helper()
	return []byte(sampleMarkdown)
}

func TestFetchUsesDesktopUserAgentAndDecodes(t *testing.T) {
	var gotUA, gotAccept string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotUA = r.Header.Get("User-Agent")
		gotAccept = r.Header.Get("Accept")
		w.Header().Set("Content-Type", "text/plain")
		_, _ = w.Write(serverPayload(t))
	}))
	defer server.Close()

	snapshot, err := Fetch(context.Background(), server.Client(), server.URL)
	if err != nil {
		t.Fatalf("Fetch: %v", err)
	}
	if len(snapshot.Deals) != 6 || snapshot.Deals[0].Provider != "MiniMax" {
		t.Fatalf("解码结果异常: %+v", snapshot.Deals)
	}
	if snapshot.FetchedAt.IsZero() {
		t.Fatal("FetchedAt 未设置")
	}
	if !validDesktopUserAgent(gotUA) {
		t.Fatalf("User-Agent 不在桌面浏览器池内，实际 %q", gotUA)
	}
	if gotAccept != "text/plain" {
		t.Fatalf("Accept = %q，want text/plain", gotAccept)
	}
}

func TestFetchPicksUserAgentForEveryRequest(t *testing.T) {
	var got []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = append(got, r.Header.Get("User-Agent"))
		_, _ = w.Write(serverPayload(t))
	}))
	defer server.Close()

	picks := []int{0, 1}
	call := 0
	pickIndex := func(int) int {
		index := picks[call]
		call++
		return index
	}
	for range picks {
		if _, err := fetchWithUserAgentPicker(
			context.Background(),
			server.Client(),
			server.URL,
			pickIndex,
		); err != nil {
			t.Fatalf("Fetch: %v", err)
		}
	}
	if len(got) != 2 || got[0] != desktopUserAgents[0] || got[1] != desktopUserAgents[1] {
		t.Fatalf("每次请求应重新选择 UA，实际 %#v", got)
	}
}

func TestRandomDesktopUserAgentVariesWithinPool(t *testing.T) {
	seen := make(map[string]bool)
	for range 32 {
		agent := desktopUserAgents[rand.IntN(len(desktopUserAgents))]
		if !validDesktopUserAgent(agent) {
			t.Fatalf("随机 UA 不在池内: %q", agent)
		}
		seen[agent] = true
	}
	if len(seen) < 2 {
		t.Fatalf("连续随机 32 次仍只有一种 UA: %#v", seen)
	}
}

func validDesktopUserAgent(agent string) bool {
	for _, allowed := range desktopUserAgents {
		if agent == allowed {
			return true
		}
	}
	return false
}

func TestFetchReportsUpstreamErrors(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "boom", http.StatusBadGateway)
	}))
	defer server.Close()
	_, err := Fetch(context.Background(), server.Client(), server.URL)
	if err == nil || !strings.Contains(err.Error(), "502") {
		t.Fatalf("err = %v，want 502", err)
	}

	bad := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("<html>not flatten</html>"))
	}))
	defer bad.Close()
	if _, err := Fetch(context.Background(), bad.Client(), bad.URL); err == nil {
		t.Fatal("非法数据应报错")
	}
}

// 上游会返回 JSON 错误体说明「请改用开放入口」，这个指引要透传给用户，
// 否则只剩一个看不懂的 403。
func TestFetchSurfacesUpstreamHint(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusForbidden)
		_, _ = w.Write([]byte(`{"error":"use_open_interfaces","message":"请改用开放入口：https://aihot.news/free-tokens.md"}`))
	}))
	defer server.Close()
	_, err := Fetch(context.Background(), server.Client(), server.URL)
	if err == nil {
		t.Fatal("403 应报错")
	}
	if !strings.Contains(err.Error(), "403") {
		t.Fatalf("err = %v，want 含 403", err)
	}
	if !strings.Contains(err.Error(), "请改用开放入口") {
		t.Fatalf("上游提示未透传: %v", err)
	}
}

func TestServiceCachesAndRefreshes(t *testing.T) {
	var hits int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		atomic.AddInt32(&hits, 1)
		_, _ = w.Write(serverPayload(t))
	}))
	defer server.Close()

	service := &Service{URL: server.URL, TTL: time.Hour, Client: server.Client()}
	for i := 0; i < 3; i++ {
		snapshot, stale, err := service.Get(context.Background())
		if err != nil || stale || len(snapshot.Deals) != 6 {
			t.Fatalf("第 %d 次 Get: snapshot=%+v stale=%v err=%v", i, snapshot, stale, err)
		}
	}
	if got := atomic.LoadInt32(&hits); got != 1 {
		t.Fatalf("TTL 内应只打一次上游，实际 %d 次", got)
	}
	if _, err := service.Refresh(context.Background()); err != nil {
		t.Fatalf("Refresh: %v", err)
	}
	if got := atomic.LoadInt32(&hits); got != 2 {
		t.Fatalf("Refresh 应强制打上游，实际 %d 次", got)
	}
}

func TestServiceFallsBackToStaleSnapshot(t *testing.T) {
	var fail atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		if fail.Load() {
			http.Error(w, "down", http.StatusInternalServerError)
			return
		}
		_, _ = w.Write(serverPayload(t))
	}))
	defer server.Close()

	service := &Service{URL: server.URL, TTL: 0, Client: server.Client()}
	first, stale, err := service.Get(context.Background())
	if err != nil || stale || len(first.Deals) != 6 {
		t.Fatalf("首次 Get 失败: %v stale=%v", err, stale)
	}
	fail.Store(true)
	// TTL=0 会走默认值；把 fetched 时间调旧，模拟缓存过期。
	service.mu.Lock()
	service.fetched = time.Now().Add(-time.Hour)
	service.mu.Unlock()
	second, stale, err := service.Get(context.Background())
	if err == nil || !stale {
		t.Fatalf("上游失败时应返回 stale 快照: stale=%v err=%v", stale, err)
	}
	if second.Deals[0].ID != first.Deals[0].ID {
		t.Fatalf("stale 快照内容不一致: %+v", second.Deals)
	}
}

func TestDecodeSnapshotRejectsNonObjectRoot(t *testing.T) {
	raw, _ := json.Marshal([]any{"not-an-object"})
	_, err := decodeSnapshot(raw)
	if err == nil {
		t.Fatal("根节点不是对象时应报错")
	}
}

func TestFailedForceRefreshKeepsCachedClaimsPaused(t *testing.T) {
	var fail atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		if fail.Load() {
			http.Error(w, "down", http.StatusServiceUnavailable)
			return
		}
		_, _ = w.Write(serverPayload(t))
	}))
	defer server.Close()

	ctx := context.Background()
	service := &Service{URL: server.URL, TTL: time.Hour, Client: server.Client()}
	first, _, err := service.Get(ctx)
	if err != nil {
		t.Fatal(err)
	}
	revision := first.FetchedAt.Format(time.RFC3339Nano)
	fail.Store(true)
	if _, err := service.Refresh(ctx); err == nil {
		t.Fatal("forced refresh unexpectedly succeeded")
	}
	got, stale, err := service.Get(ctx)
	if err == nil || !stale || !got.FetchedAt.Equal(first.FetchedAt) {
		t.Fatalf("cached snapshot status: stale=%v, err=%v", stale, err)
	}
	if _, err := service.CurrentForClaim(revision); err == nil {
		t.Fatal("stale revision accepted")
	}
	fail.Store(false)
	fresh, err := service.Refresh(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.CurrentForClaim(revision); err == nil {
		t.Fatal("superseded revision accepted")
	}
	if _, err := service.CurrentForClaim(fresh.FetchedAt.Format(time.RFC3339Nano)); err != nil {
		t.Fatal(err)
	}
}
