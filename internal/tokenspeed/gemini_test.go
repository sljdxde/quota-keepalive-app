package tokenspeed

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestGeminiSessionCumulativeUsage(t *testing.T) {
	now := time.Date(2026, 12, 17, 10, 0, 0, 0, beijingZone)
	root := t.TempDir()
	path := filepath.Join(root, "project-hash", "chats", "session-2026-12-17T09-00-00.json")
	session := map[string]any{
		"sessionId": "gemini-session-1",
		"summary":   "Gemini 会话",
		"startTime": ts(now.Add(-10 * time.Minute)),
		"messages": []any{
			map[string]any{"id": "u1", "type": "user", "timestamp": ts(now.Add(-5 * time.Minute)), "content": "hi"},
			map[string]any{
				"id": "m1", "type": "gemini", "timestamp": ts(now.Add(-4 * time.Minute)), "model": "gemini-3-pro",
				"tokens": map[string]any{"input": 100, "cached": 0, "output": 50, "tool": 0, "thoughts": 0, "total": 150},
			},
			map[string]any{"id": "u2", "type": "user", "timestamp": ts(now.Add(-3 * time.Minute)), "content": "again"},
			map[string]any{
				"id": "m2", "type": "gemini", "timestamp": ts(now.Add(-2 * time.Minute)), "model": "gemini-3-pro",
				"tokens": map[string]any{"input": 200, "cached": 50, "output": 100, "tool": 0, "thoughts": 0, "total": 350},
			},
		},
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, mustJSON(session), 0o600); err != nil {
		t.Fatal(err)
	}

	service := New(Config{Roots: []Root{{Source: "gemini", Path: root}}, Now: func() time.Time { return now }})
	service.Poll()
	snapshot := service.Snapshot()
	if len(snapshot.Sources) != 1 || snapshot.Sources[0].Label != "Gemini CLI" ||
		snapshot.Sources[0].TodayTotalTokens != 350 {
		t.Fatalf("gemini source snapshot = %+v", snapshot.Sources)
	}
	if snapshot.TodayTotalTokens != 350 || snapshot.OutputTokensPerSecond != 0 {
		t.Fatalf("gemini totals = %d speed %f", snapshot.TodayTotalTokens, snapshot.OutputTokensPerSecond)
	}
	if len(snapshot.Sessions) != 1 || snapshot.Sessions[0].Label != "Gemini 会话" {
		t.Fatalf("gemini sessions = %+v", snapshot.Sessions)
	}
}
