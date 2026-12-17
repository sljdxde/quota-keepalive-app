package tokenspeed

import (
	"database/sql"
	"path/filepath"
	"testing"
	"time"
)

func TestCopilotSessionStoreUsage(t *testing.T) {
	now := time.Date(2026, 12, 17, 10, 0, 0, 0, beijingZone)
	root := t.TempDir()
	dbPath := filepath.Join(root, "session-store.db")
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`CREATE TABLE assistant_usage_events (
		id INTEGER PRIMARY KEY, session_id TEXT, model TEXT,
		input_tokens INTEGER, output_tokens INTEGER,
		cache_read_tokens INTEGER, cache_write_tokens INTEGER,
		reasoning_tokens INTEGER, created_at TEXT)`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO assistant_usage_events
		(id, session_id, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, reasoning_tokens, created_at)
		VALUES (1, 'copilot-sess', 'gpt-5', 100, 200, 50, 0, 0, ?)`,
		ts(now.Add(-time.Minute))); err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}

	service := New(Config{Roots: []Root{{Source: "copilot", Path: dbPath}}, Now: func() time.Time { return now }})
	service.Poll()
	snapshot := service.Snapshot()
	if len(snapshot.Sources) != 1 || snapshot.Sources[0].Label != "GitHub Copilot" ||
		snapshot.Sources[0].TodayTotalTokens != 350 {
		t.Fatalf("copilot source snapshot = %+v", snapshot.Sources)
	}
}
