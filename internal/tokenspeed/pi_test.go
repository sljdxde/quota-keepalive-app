package tokenspeed

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestPiSessionMeasuresSpeedAndUsage(t *testing.T) {
	now := time.Date(2026, 12, 17, 10, 0, 0, 0, beijingZone)
	start := now.Add(-2 * time.Second)
	root := t.TempDir()
	path := filepath.Join(root, "--Users-yuzhou-project--", "2026-12-17T09-00-00-000Z_sess-1.jsonl")
	writeLines(t, path,
		map[string]any{
			"type": "session", "id": "sess-1", "version": 3,
			"timestamp": ts(start.Add(-time.Hour)), "cwd": "/Users/yuzhou/project",
		},
		map[string]any{
			"type": "session_info", "id": "name-1",
			"timestamp": ts(start.Add(-time.Minute)), "name": "修复速度",
		},
		map[string]any{
			"type": "message", "id": "u1", "timestamp": ts(start.Add(-time.Second)),
			"message": map[string]any{"role": "user", "content": "hi", "timestamp": start.Add(-time.Second).UnixMilli()},
		},
		map[string]any{
			"type": "message", "id": "a1", "timestamp": ts(start.Add(1500 * time.Millisecond)),
			"message": map[string]any{
				"role": "assistant", "provider": "magpie", "model": "group/deepseek",
				"responseId": "resp-1", "stopReason": "stop",
				"timestamp": start.UnixMilli(), "durationMs": 1500,
				"usage": map[string]any{
					"input": 100, "output": 300, "cacheRead": 200, "cacheWrite": 0,
					"reasoning": 50, "totalTokens": 600,
				},
			},
		},
	)

	service := New(Config{
		Roots: []Root{{Source: "pi", Path: root}},
		Now:   func() time.Time { return now },
	})
	service.Poll()

	snapshot := service.Snapshot()
	assertNear(t, snapshot.OutputTokensPerSecond, 100)
	if len(snapshot.Sources) != 1 || snapshot.Sources[0].Label != "Pi" {
		t.Fatalf("pi source snapshot = %+v", snapshot.Sources)
	}
	if snapshot.TodayTotalTokens != 600 || snapshot.TodayOutputTokens != 300 || snapshot.TodayInputTokens != 300 {
		t.Fatalf("pi today usage = total %d output %d input %d",
			snapshot.TodayTotalTokens, snapshot.TodayOutputTokens, snapshot.TodayInputTokens)
	}
	if len(snapshot.Sessions) != 1 || snapshot.Sessions[0].Label != "修复速度" ||
		snapshot.Sessions[0].SourceLabel != "Pi" || snapshot.Sessions[0].Project != "project" {
		t.Fatalf("pi session snapshot = %+v", snapshot.Sessions)
	}

	// 文件被整体重写（例如 pi 压缩/迁移）时，相同 entry 不能重复累计。
	rewrite := mustJSON(map[string]any{
		"type": "message", "id": "a1", "timestamp": ts(start.Add(1500 * time.Millisecond)),
		"message": map[string]any{
			"role": "assistant", "provider": "magpie", "model": "group/deepseek",
			"responseId": "resp-1", "stopReason": "stop",
			"timestamp": start.UnixMilli(), "durationMs": 1500,
			"usage": map[string]any{
				"input": 100, "output": 300, "cacheRead": 200, "cacheWrite": 0,
				"reasoning": 50, "totalTokens": 600,
			},
		},
	})
	rewriteFile(t, path, append(append([]byte{}, mustJSON(map[string]any{
		"type": "session", "id": "sess-1", "version": 3,
		"timestamp": ts(start.Add(-time.Hour)), "cwd": "/Users/yuzhou/project",
	})...), '\n'), append(append([]byte{}, rewrite...), '\n'))
	service.Poll()
	if got := service.Snapshot().TodayTotalTokens; got != 600 {
		t.Fatalf("pi rewrite should not double count, got %d", got)
	}
}

func TestPiUsageEntryCountsWithoutSpeed(t *testing.T) {
	now := time.Date(2026, 12, 17, 10, 0, 0, 0, beijingZone)
	root := t.TempDir()
	path := filepath.Join(root, "proj", "session.jsonl")
	writeLines(t, path,
		map[string]any{"type": "session", "id": "sess-2", "timestamp": ts(now.Add(-time.Hour)), "cwd": "/x/proj"},
		map[string]any{
			"type": "usage", "id": "warm-1", "kind": "cache_warm", "model": "claude-sonnet",
			"timestamp": ts(now.Add(-time.Minute)),
			"usage":     map[string]any{"input": 0, "output": 0, "cacheRead": 500, "cacheWrite": 0, "totalTokens": 500},
		},
	)
	service := New(Config{Roots: []Root{{Source: "pi", Path: root}}, Now: func() time.Time { return now }})
	service.Poll()
	snapshot := service.Snapshot()
	if snapshot.TodayTotalTokens != 500 || snapshot.OutputTokensPerSecond != 0 {
		t.Fatalf("pi usage entry snapshot = total %d speed %f", snapshot.TodayTotalTokens, snapshot.OutputTokensPerSecond)
	}
}

func rewriteFile(t *testing.T, path string, chunks ...[]byte) {
	t.Helper()
	var data []byte
	for _, chunk := range chunks {
		data = append(data, chunk...)
	}
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatal(err)
	}
}
