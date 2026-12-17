package tokenspeed

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// Antigravity（CLI / IDE / 主应用）把每个会话的步骤时间线写在
// brain/<session-uuid>/.system_generated/logs/transcript.jsonl。
// PLANNER_RESPONSE 事件带 input/output/cache_read token，但没有可靠的
// 起止时长，所以只统计今日用量，不参与实时速度。
type antigravityStep struct {
	StepIndex      int64       `json:"step_index"`
	Source         string      `json:"source"`
	Type           string      `json:"type"`
	Status         string      `json:"status"`
	CreatedAt      string      `json:"created_at"`
	Model          string      `json:"model"`
	InputTokens    json.Number `json:"input_tokens"`
	CacheRead      json.Number `json:"cache_read_tokens"`
	OutputTokens   json.Number `json:"output_tokens"`
	ThinkingTokens json.Number `json:"thinking_tokens"`
}

func (s *Service) readAntigravitySources(ctx context.Context, now time.Time) {
	s.readAuxSource(ctx, "antigravity", now, isAntigravityTranscript, s.parseAntigravityTranscript)
}

// isAntigravityTranscript 只收 .system_generated/logs/transcript.jsonl：
// brain 目录下还有大量会话产物，只读取带步骤时间线的那一份。
func isAntigravityTranscript(path string) bool {
	if strings.ToLower(filepath.Base(path)) != "transcript.jsonl" {
		return false
	}
	return strings.Contains(filepath.ToSlash(strings.ToLower(path)), "/.system_generated/logs/")
}

func (s *Service) parseAntigravityTranscript(path string) error {
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	sessionDir := filepath.Base(filepath.Dir(filepath.Dir(filepath.Dir(path))))
	agentID := "antigravity:" + firstNonEmpty(sessionDir, filepath.Base(path))
	processLines(data, func(line []byte) {
		var step antigravityStep
		if json.Unmarshal(line, &step) != nil {
			return
		}
		if !strings.EqualFold(step.Source, "MODEL") || !strings.Contains(strings.ToUpper(step.Type), "PLANNER_RESPONSE") {
			return
		}
		input := numberTokens(step.InputTokens)
		cached := numberTokens(step.CacheRead)
		output := numberTokens(step.OutputTokens)
		thinking := numberTokens(step.ThinkingTokens)
		total := input + cached + output + thinking
		if total <= 0 {
			return
		}
		endMS, ok := parseTimestamp(step.CreatedAt)
		if !ok {
			return
		}
		s.upsertRecord(responseRecord{
			key:            "antigravity:" + agentID + ":" + strconv.Itoa(int(step.StepIndex)),
			source:         "antigravity",
			nativeSource:   "antigravity",
			agentID:        agentID,
			model:          step.Model,
			endMS:          endMS,
			final:          true,
			noMeasuredRate: true,
			usage: usage{
				input:  input + cached,
				cached: cached,
				output: output,
				total:  total,
			},
			updatedAt: time.UnixMilli(endMS),
		})
	})
	return nil
}
