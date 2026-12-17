package tokenspeed

import (
	"context"
	"database/sql"
	"os"
	"strconv"
	"strings"
	"time"

	"qka/internal/applog"
)

// GitHub Copilot CLI / App 1.0.70+ 在 ~/.copilot/session-store.db 的
// assistant_usage_events 表里逐请求记录 token 用量。没有时长字段，因此只
// 统计今日总量；会话按 session_id 聚合。
type copilotSourceState struct {
	sig      sourceSignature
	sigSet   bool
	lastSize int64
	lastID   int64
	lastErr  string
}

func (s *Service) readCopilotSources(ctx context.Context, now time.Time) {
	for _, root := range s.cfg.Roots {
		if root.Source != "copilot" {
			continue
		}
		info, err := os.Stat(root.Path)
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		state := s.copilot[root.Path]
		if state == nil {
			state = &copilotSourceState{}
			s.copilot[root.Path] = state
		}
		sig := sqliteSignature(root.Path)
		if state.sigSet && sig == state.sig {
			continue
		}
		if state.sigSet && sig.size < state.lastSize {
			// 数据库被替换/重建：从头重读，记录 key 去重不会重复累计。
			state.lastID = 0
		}
		active, readErr := s.readCopilotRows(ctx, root.Path, state, now)
		if active {
			s.availableSources["copilot"] = true
		}
		if readErr != nil {
			if msg := readErr.Error(); msg != state.lastErr {
				state.lastErr = msg
				applog.Warnf("tokenspeed", "读取 copilot 数据源失败 path=%s: %v", root.Path, readErr)
			}
			continue
		}
		state.sig = sig
		state.sigSet = true
		state.lastSize = sig.size
		state.lastErr = ""
	}
}

func (s *Service) readCopilotRows(ctx context.Context, path string, state *copilotSourceState, now time.Time) (bool, error) {
	db, err := sql.Open("sqlite", openCodeReadOnlyDSN(path))
	if err != nil {
		return false, err
	}
	defer db.Close()
	db.SetMaxOpenConns(1)

	var tableCount int
	if err := db.QueryRowContext(ctx, `SELECT count(*) FROM sqlite_master WHERE type='table' AND name='assistant_usage_events'`).Scan(&tableCount); err != nil {
		return false, err
	}
	if tableCount == 0 {
		return false, nil
	}
	rows, err := db.QueryContext(ctx, `
SELECT id, session_id, COALESCE(model, ''),
       COALESCE(input_tokens, 0), COALESCE(output_tokens, 0),
       COALESCE(cache_read_tokens, 0), COALESCE(cache_write_tokens, 0),
       COALESCE(reasoning_tokens, 0), created_at
FROM assistant_usage_events
WHERE id > ?
ORDER BY id`, state.lastID)
	if err != nil {
		return true, err
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var sessionID, model string
		var input, output, cacheRead, cacheWrite, reasoning int64
		var createdAt any
		if err := rows.Scan(&id, &sessionID, &model, &input, &output, &cacheRead, &cacheWrite, &reasoning, &createdAt); err != nil {
			return true, err
		}
		if id > state.lastID {
			state.lastID = id
		}
		endMS, ok := parseCopilotTime(createdAt)
		if !ok || endMS <= 0 {
			continue
		}
		inclusiveInput := input + cacheRead + cacheWrite
		total := inclusiveInput + output
		if total <= 0 {
			continue
		}
		agentID := "copilot:" + firstNonEmpty(sessionID, strconv.FormatInt(id, 10))
		s.upsertRecord(responseRecord{
			key:            "copilot:" + strconv.FormatInt(id, 10),
			source:         "copilot",
			nativeSource:   "copilot",
			agentID:        agentID,
			model:          model,
			endMS:          endMS,
			final:          true,
			noMeasuredRate: true,
			usage: usage{
				input:    inclusiveInput,
				cached:   cacheRead,
				cacheNew: cacheWrite,
				output:   output,
				total:    total,
			},
			updatedAt: time.UnixMilli(endMS),
		})
	}
	return true, rows.Err()
}

func parseCopilotTime(value any) (int64, bool) {
	switch typed := value.(type) {
	case time.Time:
		return typed.UnixMilli(), true
	case int64:
		return normalizeEpochMS(float64(typed))
	case float64:
		return normalizeEpochMS(typed)
	case []byte:
		return parseCopilotTime(string(typed))
	case string:
		if parsed, ok := parseTimestamp(typed); ok {
			return parsed, true
		}
		if number, err := strconv.ParseFloat(strings.TrimSpace(typed), 64); err == nil {
			return normalizeEpochMS(number)
		}
	}
	return 0, false
}

func normalizeEpochMS(value float64) (int64, bool) {
	if value <= 0 {
		return 0, false
	}
	switch {
	case value >= 1e12:
		return int64(value), true
	case value >= 1e9:
		return int64(value * 1000), true
	default:
		return 0, false
	}
}
