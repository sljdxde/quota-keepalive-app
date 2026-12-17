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

// Gemini CLI（以及 Qwen Code/iFlow 等同格式分支）把一次会话写成一个完整 JSON：
//
//	~/.gemini/tmp/<project>/chats/session-*.json
//
// messages[].tokens 是截至目前该会话的累计值，和 Codex 的 token_count 一样
// 需要做差分；每个 message 的 timestamp 是响应完成时间，没有 duration，
// 因此只贡献今日总量，不伪造实时速度。
type geminiSession struct {
	SessionID string          `json:"sessionId"`
	Summary   string          `json:"summary"`
	Messages  []geminiMessage `json:"messages"`
}

type geminiMessage struct {
	ID        string        `json:"id"`
	Timestamp string        `json:"timestamp"`
	Type      string        `json:"type"`
	Model     string        `json:"model"`
	Tokens    *geminiTokens `json:"tokens"`
}

type geminiTokens struct {
	Input    json.Number `json:"input"`
	Output   json.Number `json:"output"`
	Cached   json.Number `json:"cached"`
	Thoughts json.Number `json:"thoughts"`
	Tool     json.Number `json:"tool"`
	Total    json.Number `json:"total"`
}

func (s *Service) readGeminiSources(ctx context.Context, now time.Time) {
	for _, source := range []string{"gemini", "qwen", "iflow"} {
		s.readAuxSource(ctx, source, now, isGeminiSessionFile, func(path string) error {
			return s.parseGeminiFile(source, path)
		})
	}
}

// isGeminiSessionFile 只收 chats/session-*.json：同一个 tmp 目录下还有
// 日志、临时文件和子 Agent 产物，整目录读会把它们当成会话。
func isGeminiSessionFile(path string) bool {
	base := strings.ToLower(filepath.Base(path))
	return strings.HasPrefix(base, "session-") && strings.HasSuffix(base, ".json") &&
		strings.EqualFold(filepath.Base(filepath.Dir(path)), "chats")
}

func (s *Service) parseGeminiFile(source, path string) error {
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	var session geminiSession
	if err := json.Unmarshal(data, &session); err != nil {
		return err
	}
	agentID := source + ":" + firstNonEmpty(session.SessionID, filepath.Base(path))
	if title := normalizeSessionTitle(session.Summary); title != "" {
		s.sessionTitles[agentID] = title
	}
	var previous geminiTokenView
	model := ""
	for index, message := range session.Messages {
		if message.Model != "" {
			model = message.Model
		}
		if message.Tokens == nil {
			continue
		}
		current := geminiTokenViewOf(message.Tokens)
		delta := diffGeminiTokenView(current, previous)
		previous = current
		if delta.total <= 0 {
			continue
		}
		endMS, ok := parseTimestamp(message.Timestamp)
		if !ok {
			endMS = 0
		}
		if endMS <= 0 {
			continue
		}
		key := firstNonEmpty(message.ID, "m"+strconv.Itoa(index))
		s.upsertRecord(responseRecord{
			key:            "gemini:" + agentID + ":" + key,
			source:         source,
			nativeSource:   source,
			agentID:        agentID,
			model:          model,
			endMS:          endMS,
			final:          true,
			noMeasuredRate: true,
			usage: usage{
				input:    delta.input,
				cached:   delta.cached,
				cacheNew: 0,
				output:   delta.output,
				total:    delta.total,
			},
			updatedAt: time.UnixMilli(endMS),
		})
	}
	return nil
}

type geminiTokenView struct {
	input, cached, output, total int64
}

func geminiTokenViewOf(value *geminiTokens) geminiTokenView {
	input := numberTokens(value.Input)
	cached := numberTokens(value.Cached)
	output := numberTokens(value.Output) + numberTokens(value.Tool)
	thoughts := numberTokens(value.Thoughts)
	reported := numberTokens(value.Total)
	total := reported
	if computed := input + cached + output + thoughts; total < computed {
		total = computed
	}
	return geminiTokenView{input: input + cached, cached: cached, output: output, total: total}
}

func diffGeminiTokenView(current, previous geminiTokenView) geminiTokenView {
	if current.total < previous.total {
		return current
	}
	return geminiTokenView{
		input:  maxInt64(0, current.input-previous.input),
		cached: maxInt64(0, current.cached-previous.cached),
		output: maxInt64(0, current.output-previous.output),
		total:  maxInt64(0, current.total-previous.total),
	}
}

func (s *Service) rootsFor(source string) []string {
	out := make([]string, 0, 4)
	for _, root := range s.cfg.Roots {
		if root.Source == source {
			out = append(out, root.Path)
		}
	}
	return out
}
