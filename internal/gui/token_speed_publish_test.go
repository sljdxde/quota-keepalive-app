package gui

import (
	"bytes"
	"encoding/json"
	"testing"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"

	"qka/internal/settings"
	"qka/internal/tokenspeed"
)

func TestVisibleWebViewsOnlyContainsShownWindows(t *testing.T) {
	app := &App{}
	if got := app.visibleWebViews(); len(got) != 0 {
		t.Fatalf("初始可见窗口 = %d，want 0", len(got))
	}
	win := &application.WebviewWindow{}
	app.noteWebViewVisible(win, true)
	if got := app.visibleWebViews(); len(got) != 1 || got[0] != win {
		t.Fatalf("显示后可见窗口 = %#v，want 当前窗口", got)
	}
	app.noteWebViewVisible(win, true)
	if got := app.visibleWebViews(); len(got) != 1 {
		t.Fatalf("重复 show 后可见窗口 = %d，want 1", len(got))
	}
	app.noteWebViewVisible(win, false)
	if got := app.visibleWebViews(); len(got) != 0 {
		t.Fatalf("隐藏后可见窗口 = %d，want 0", len(got))
	}
	app.noteWebViewVisible(nil, true)
}

func TestTokenSpeedLiveOmitsHeavySnapshotFields(t *testing.T) {
	snapshot := tokenspeed.Snapshot{
		OutputTokensPerSecond: 42.5,
		Active:                true,
		TodayTotalTokens:      1234,
		Redline:               500,
		ResponseSeq:           7,
		PeakSeq:               3,
		TitleCatalog: []tokenspeed.TitleThemeDefinition{{
			ID: "vehicles",
		}},
	}
	live := tokenSpeedLive(snapshot)
	if live.OutputTokensPerSecond != 42.5 || !live.Active ||
		live.TodayTotalTokens != 1234 || live.RedlineTokensPerSecond != 500 ||
		live.ResponseSeq != 7 || live.PeakSeq != 3 {
		t.Fatalf("轻量速度快照字段不完整: %+v", live)
	}
	raw, err := json.Marshal(live)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(raw, []byte("title_catalog")) || bytes.Contains(raw, []byte("vehicles")) {
		t.Fatalf("轻量速度快照不应携带称号目录: %s", raw)
	}
}

func TestSetWebViewSpeedFullTracksWindowSubscription(t *testing.T) {
	app := &App{}
	app.setWebViewSpeedFull("main", true)
	if !app.webViewNeedsFullSpeed("main") {
		t.Fatal("切换速度页后主窗口应订阅完整快照")
	}
	app.setWebViewSpeedFull("main", false)
	if app.webViewNeedsFullSpeed("main") {
		t.Fatal("离开速度页后主窗口不应继续订阅完整快照")
	}

	full, ok := tokenSpeedFullFromEventData(map[string]any{"full": true})
	if !ok || !full {
		t.Fatal("前端事件应能解析 full 字段")
	}
	for _, bad := range []any{nil, "true", map[string]any{"full": "true"}, map[string]bool{}} {
		if _, ok := tokenSpeedFullFromEventData(bad); ok {
			t.Fatalf("无效订阅 %T 应被忽略", bad)
		}
	}
}

func TestTokenSpeedPublicationSeparatesLiveAndFull(t *testing.T) {
	var p tokenSpeedPublication
	snapshot := benchmarkSnapshot()
	check := func(needFull, wantLive, wantFull bool) {
		t.Helper()
		live, full := p.changed(snapshot, needFull)
		if live != wantLive || full != wantFull {
			t.Fatalf("发布 live=%v full=%v，期望 live=%v full=%v", live, full, wantLive, wantFull)
		}
	}
	check(false, true, false)
	check(false, false, false)
	check(true, false, true)
	snapshot.UpdatedAt = "2026-12-15T10:00:00+08:00"
	check(true, false, false)
	snapshot.IdleSourceCount++
	check(true, false, true)
	snapshot.GeneratingAgents++
	check(true, true, true)
	snapshot.ResponseSeq++
	check(true, true, true)
	check(false, false, false)
	if p.lastFull != "" {
		t.Fatal("取消详情订阅后不应保留完整 JSON")
	}
	check(true, false, true)
}

func BenchmarkTokenSpeedLivePublication(b *testing.B) {
	var p tokenSpeedPublication
	snapshot := benchmarkSnapshot()
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		p.changed(snapshot, false)
	}
}

// 广播节奏必须跟随采样频率：采样调密了却仍按 750ms 广播，等于把设置抹掉。
func TestTokenSpeedPublishIntervalFollowsSampling(t *testing.T) {
	tests := []struct {
		name   string
		sample time.Duration
		want   time.Duration
	}{
		{name: "200ms 采样按 200ms 广播", sample: 200 * time.Millisecond, want: 200 * time.Millisecond},
		{name: "300ms 采样按 300ms 广播", sample: 300 * time.Millisecond, want: 300 * time.Millisecond},
		{name: "500ms 采样按 500ms 广播", sample: 500 * time.Millisecond, want: 500 * time.Millisecond},
		{name: "750ms 采样按 750ms 广播", sample: 750 * time.Millisecond, want: 750 * time.Millisecond},
		// 上限：再密也不给 WebView 制造空转。
		{name: "50ms 采样压到 200ms", sample: 50 * time.Millisecond, want: 200 * time.Millisecond},
		// 下限：设置被写坏时不要变成每秒几十次。
		{name: "5s 采样压到 1s", sample: 5 * time.Second, want: time.Second},
		{name: "零值回退 200ms", sample: 0, want: 200 * time.Millisecond},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := tokenSpeedPublishInterval(tc.sample); got != tc.want {
				t.Fatalf("tokenSpeedPublishInterval(%v) = %v, want %v", tc.sample, got, tc.want)
			}
		})
	}
}

// 采样间隔从服务读：设置页改完立即影响广播节奏。
func TestTokenSpeedSampleIntervalReadsService(t *testing.T) {
	service := tokenspeed.New(tokenspeed.Config{PollInterval: time.Second})
	app := &App{tokenSpeed: service}
	if got := app.tokenSpeedSampleInterval(); got != time.Second {
		t.Fatalf("初始采样间隔 = %v，want 1s", got)
	}
	service.SetPollInterval(200 * time.Millisecond)
	if got := app.tokenSpeedSampleInterval(); got != 200*time.Millisecond {
		t.Fatalf("调整后采样间隔 = %v，want 200ms", got)
	}
}

// 没有服务时退回设置值；两者都没有时给默认 500ms（不能是 0，否则 ticker 会 panic）。
func TestTokenSpeedSampleIntervalFallsBackToSettings(t *testing.T) {
	st := settings.Default()
	if err := st.SetString(settings.KeyTokenSpeedPoll, "300"); err != nil {
		t.Fatal(err)
	}
	app := &App{settings: func() *settings.Settings { return st }}
	if got := app.tokenSpeedSampleInterval(); got != 300*time.Millisecond {
		t.Fatalf("无服务时应读设置，实际 %v", got)
	}

	empty := &App{}
	if got := empty.tokenSpeedSampleInterval(); got != 500*time.Millisecond {
		t.Fatalf("无服务无设置时应回退 500ms，实际 %v", got)
	}
}

// 菜单栏样式从设置读；没有设置来源时用纯文本，不能 panic。
func TestMenuBarSpeedStyleFallsBack(t *testing.T) {
	if got := (&App{}).menuBarSpeedStyle(); got != settings.MenuBarSpeedLabel {
		t.Fatalf("无设置来源时应回退纯文本，实际 %q", got)
	}
	st := settings.Default()
	if err := st.SetString(settings.KeyTokenSpeedMenuBar, settings.MenuBarSpeedTinted); err != nil {
		t.Fatal(err)
	}
	app := &App{settings: func() *settings.Settings { return st }}
	if got := app.menuBarSpeedStyle(); got != settings.MenuBarSpeedTinted {
		t.Fatalf("应读到分段彩色，实际 %q", got)
	}
}

// 启动时把设置里的采样间隔应用给服务。
func TestApplyTokenSpeedPollAppliesSetting(t *testing.T) {
	st := settings.Default()
	if err := st.SetString(settings.KeyTokenSpeedPoll, "200"); err != nil {
		t.Fatal(err)
	}
	service := tokenspeed.New(tokenspeed.Config{PollInterval: time.Second})
	applyTokenSpeedPoll(service, func() *settings.Settings { return st })
	if got := service.PollInterval(); got != 200*time.Millisecond {
		t.Fatalf("应用后采样间隔 = %v，want 200ms", got)
	}

	// 缺服务或缺设置来源时必须安全跳过。
	applyTokenSpeedPoll(nil, func() *settings.Settings { return st })
	applyTokenSpeedPoll(service, nil)
}
