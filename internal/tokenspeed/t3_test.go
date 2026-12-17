package tokenspeed

import (
	"database/sql"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestT3CodeMapsNativePiSession(t *testing.T) {
	now := time.Date(2026, 12, 17, 10, 0, 0, 0, beijingZone)
	root := t.TempDir()
	piRoot := filepath.Join(root, "pi", "sessions")
	piPath := filepath.Join(piRoot, "--Users-yuzhou-quota-keepalive-agent--", "2026-12-17T09-00-00-000Z_sess-t3.jsonl")
	writeLines(t, piPath,
		map[string]any{"type": "session", "id": "sess-t3", "timestamp": ts(now.Add(-time.Hour)), "cwd": "/Users/yuzhou/004个人代码仓库/quota-keepalive-agent"},
		map[string]any{"type": "session_info", "id": "name", "timestamp": ts(now.Add(-30 * time.Minute)), "name": "pi 自带标题"},
		map[string]any{
			"type": "message", "id": "a1", "timestamp": ts(now.Add(-time.Second)),
			"message": map[string]any{
				"role": "assistant", "model": "group/deepseek", "stopReason": "stop",
				"timestamp": now.Add(-2 * time.Second).UnixMilli(), "durationMs": 1000,
				"usage": map[string]any{"input": 100, "output": 300, "cacheRead": 200, "totalTokens": 600},
			},
		},
	)

	dbPath := filepath.Join(root, "t3", "userdata", "statev2.sqlite")
	if err := os.MkdirAll(filepath.Dir(dbPath), 0o755); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, statement := range []string{
		`CREATE TABLE orchestration_v2_projection_provider_threads (
			provider_thread_id TEXT PRIMARY KEY, thread_id TEXT, driver TEXT, payload_json TEXT)`,
		`CREATE TABLE orchestration_v2_projection_threads (
			thread_id TEXT PRIMARY KEY, project_id TEXT, title TEXT)`,
		`CREATE TABLE projection_projects (
			project_id TEXT PRIMARY KEY, title TEXT, workspace_root TEXT)`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	payload := mustJSON(map[string]any{
		"nativeThreadRef": map[string]any{"driver": "pi", "nativeId": piPath, "strength": "strong"},
	})
	if _, err := db.Exec(`INSERT INTO orchestration_v2_projection_provider_threads
		(provider_thread_id, thread_id, driver, payload_json) VALUES (?, ?, ?, ?)`,
		"provider-thread:1", "thread-1", "pi", string(payload)); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO orchestration_v2_projection_threads
		(thread_id, project_id, title) VALUES (?, ?, ?)`, "thread-1", "project-1", "修复 T3 Code 速度"); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO projection_projects
		(project_id, title, workspace_root) VALUES (?, ?, ?)`,
		"project-1", "quota-keepalive-agent", "/Users/yuzhou/004个人代码仓库/quota-keepalive-agent"); err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}

	service := New(Config{
		Roots: []Root{
			{Source: "t3code", Path: dbPath},
			{Source: "pi", Path: piRoot},
		},
		Now: func() time.Time { return now },
	})
	service.Poll()

	snapshot := service.Snapshot()
	if len(snapshot.Sources) != 1 || snapshot.Sources[0].Source != "t3code" ||
		snapshot.Sources[0].Label != "T3 Code" || snapshot.Sources[0].TodayTotalTokens != 600 {
		t.Fatalf("t3 source snapshot = %+v", snapshot.Sources)
	}
	if len(snapshot.Sessions) != 1 ||
		snapshot.Sessions[0].Source != "t3code" ||
		snapshot.Sessions[0].SourceLabel != "T3 Code" ||
		snapshot.Sessions[0].Label != "修复 T3 Code 速度" ||
		snapshot.Sessions[0].Project != "quota-keepalive-agent" {
		t.Fatalf("t3 session snapshot = %+v", snapshot.Sessions)
	}
	if snapshot.TodayTotalTokens != 600 {
		t.Fatalf("t3 today total = %d", snapshot.TodayTotalTokens)
	}
}

func TestTodayUsageMovesWhenSourceChanges(t *testing.T) {
	now := time.Date(2026, 12, 17, 10, 0, 0, 0, beijingZone)
	service := New(Config{Now: func() time.Time { return now }})
	record := responseRecord{
		key: "pi:path:resp", source: "pi", nativeSource: "pi", agentID: "path",
		endMS: now.UnixMilli() - 1000, final: true,
		usage: usage{input: 100, output: 100, total: 200},
	}
	service.mu.Lock()
	service.trackTodayUsage(record)
	record.source = "t3code"
	service.trackTodayUsage(record)
	service.mu.Unlock()
	if got := service.todayBySource["pi"].total; got != 0 {
		t.Fatalf("old source should be cleared, got %d", got)
	}
	if got := service.todayBySource["t3code"].total; got != 200 {
		t.Fatalf("new source total = %d, want 200", got)
	}
	if service.todayTotal != 200 {
		t.Fatalf("overall today total = %d, want 200", service.todayTotal)
	}
}

// 回归保护：T3 的 nativeId 按「文件名包含」兜底匹配时，太短的 id 可能只是
// 一个普通单词（thread id 被人工改短、或老版本写入了别名），把无关会话算成
// T3 会让整个来源的用量错位。
func TestT3IgnoresShortNativeIDs(t *testing.T) {
	service := New(Config{Now: func() time.Time { return time.Now() }})
	service.t3Threads = map[string]t3SessionMeta{
		"test":                                 {Driver: "codex", Title: "无关线程"},
		"01a280de-a7c2-7121-9613-221e2ec74868": {Driver: "codex", Title: "真实线程"},
	}
	if _, ok := service.t3MetaFor("codex", "/sessions/2026/12/17/rollout-latest-test.jsonl"); ok {
		t.Fatal("短 nativeId 不应命中文件名")
	}
	if meta, ok := service.t3MetaFor("codex", "/sessions/2026/12/17/rollout-01a280de-a7c2-7121-9613-221e2ec74868.jsonl"); !ok ||
		meta.Title != "真实线程" {
		t.Fatalf("完整 UUID 应命中，实际 %+v ok=%v", meta, ok)
	}
}
