package tokenspeed

import (
	"path/filepath"
	"testing"
	"time"
)

func TestAntigravityTranscriptUsage(t *testing.T) {
	now := time.Date(2026, 12, 17, 10, 0, 0, 0, beijingZone)
	root := t.TempDir()
	path := filepath.Join(root, "session-uuid-1", ".system_generated", "logs", "transcript.jsonl")
	writeLines(t, path,
		map[string]any{
			"step_index": 0, "source": "USER_EXPLICIT", "type": "USER_INPUT", "status": "DONE",
			"created_at": ts(now.Add(-5 * time.Minute)),
		},
		map[string]any{
			"step_index": 1, "source": "MODEL", "type": "PLANNER_RESPONSE", "status": "DONE",
			"created_at": ts(now.Add(-4 * time.Minute)), "model": "gemini-4-hydrogen-high",
			"input_tokens": 1000, "cache_read_tokens": 200, "output_tokens": 300, "thinking_tokens": 50,
		},
		map[string]any{
			"step_index": 2, "source": "MODEL", "type": "PLANNER_RESPONSE", "status": "DONE",
			"created_at": ts(now.Add(-3 * time.Minute)), "model": "gemini-4-hydrogen-high",
			"input_tokens": 2000, "cache_read_tokens": 100, "output_tokens": 400, "thinking_tokens": 0,
		},
	)
	service := New(Config{Roots: []Root{{Source: "antigravity", Path: root}}, Now: func() time.Time { return now }})
	service.Poll()
	snapshot := service.Snapshot()
	want := int64(1000 + 200 + 300 + 50 + 2000 + 100 + 400)
	if len(snapshot.Sources) != 1 || snapshot.Sources[0].Label != "Antigravity" ||
		snapshot.Sources[0].TodayTotalTokens != want {
		t.Fatalf("antigravity source snapshot = %+v, want total %d", snapshot.Sources, want)
	}
	if snapshot.TodayTotalTokens != want || snapshot.OutputTokensPerSecond != 0 {
		t.Fatalf("antigravity totals = %d speed %f", snapshot.TodayTotalTokens, snapshot.OutputTokensPerSecond)
	}
}
