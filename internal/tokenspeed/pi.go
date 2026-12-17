package tokenspeed

import (
	"encoding/json"
	"strconv"
	"strings"
	"time"
)

// pi / Prime Agent / oh-my-pi 共用同一种会话文件：一行一个 JSON 事件，
// 首行是 session 头，assistant 消息的 message.usage 带真实 token 用量，
// message.timestamp（毫秒）与 durationMs 能还原一次响应的解码时长。
//
// 与 Claude/Codex 的 JSONL 不同，pi 的 message.timestamp 是请求开始时间，
// entry.timestamp 是消息写入磁盘（响应结束）时间，因此速度优先用
// timestamp+durationMs，缺失时才退回 entry.timestamp，绝不读提示词正文。
type piEnvelope struct {
	Type      string     `json:"type"`
	ID        string     `json:"id"`
	Timestamp string     `json:"timestamp"`
	Cwd       string     `json:"cwd"`
	Name      string     `json:"name"`
	Provider  string     `json:"provider"`
	ModelID   string     `json:"modelId"`
	Kind      string     `json:"kind"`
	Message   *piMessage `json:"message"`
	Usage     *piUsage   `json:"usage"`
}

type piMessage struct {
	Role          string   `json:"role"`
	Provider      string   `json:"provider"`
	Model         string   `json:"model"`
	ResponseModel string   `json:"responseModel"`
	ResponseID    string   `json:"responseId"`
	ToolCallID    string   `json:"toolCallId"`
	ToolName      string   `json:"toolName"`
	Usage         *piUsage `json:"usage"`
	StopReason    string   `json:"stopReason"`
	IsError       bool     `json:"isError"`
	Timestamp     int64    `json:"timestamp"`
	DurationMS    *int64   `json:"durationMs"`
}

type piUsage struct {
	Input       json.Number `json:"input"`
	Output      json.Number `json:"output"`
	CacheRead   json.Number `json:"cacheRead"`
	CacheWrite  json.Number `json:"cacheWrite"`
	Reasoning   json.Number `json:"reasoning"`
	TotalTokens json.Number `json:"totalTokens"`
}

func (s *Service) ingestPi(source, fileID string, state *fileState, line []byte) {
	var envelope piEnvelope
	if json.Unmarshal(line, &envelope) != nil {
		return
	}
	entryTS, hasEntryTS := parseTimestamp(envelope.Timestamp)
	switch envelope.Type {
	case "session":
		state.createdMS = entryTS
		if cwd := strings.TrimSpace(envelope.Cwd); cwd != "" {
			state.project = projectBaseName(cwd)
			if state.project != "" {
				s.projectByAgent[state.agentID] = state.project
			}
		}
	case "session_info":
		// T3 Code 的线程标题比 pi 的首条输入截断更可读：T3 映射存在时保留
		// 映射标题，不让 session_info 覆盖。
		if meta, t3 := s.t3MetaFor("pi", fileID); !t3 || meta.Title == "" {
			if title := normalizeSessionTitle(envelope.Name); title != "" {
				s.sessionTitles[fileID] = title
			}
		}
		if hasEntryTS {
			state.lastLineMS = entryTS
		}
	case "model_change":
		if envelope.ModelID != "" {
			state.model = envelope.ModelID
		}
	case "message":
		if envelope.Message == nil {
			return
		}
		message := envelope.Message
		switch message.Role {
		case "user":
			resetOutputTiming(state)
			state.pendingMS = firstPositive(message.Timestamp, entryTS)
			state.hasPending = state.pendingMS > 0
			state.inFlightMS = state.pendingMS
			state.active = true
			state.toolsRunning = false
			state.lastLineMS = maxInt64(state.lastLineMS, state.pendingMS)
		case "assistant":
			s.ingestPiAssistant(source, fileID, state, message, entryTS, envelope.ID)
		case "toolResult":
			// 嵌套工具调用可能带独立 usage；它没有可靠的解码时间，只计今日
			// 总量，不参与速度（避免把工具执行时长当成模型解码时长）。
			toolEndMS := firstPositive(message.Timestamp, entryTS)
			s.ingestPiUsageEntry(source, fileID, state, message.Usage, "", envelope.ID, toolEndMS)
			s.piAdvanceAfterToolResult(state, message, toolEndMS)
		}
	case "usage", "compaction", "branch_summary":
		// 扩展 usage / 压缩摘要的模型调用：只计今日总量，不参与速度。
		s.ingestPiUsageEntry(source, fileID, state, envelope.Usage, envelope.ModelID, envelope.ID, entryTS)
	}
}

func (s *Service) ingestPiAssistant(source, fileID string, state *fileState, message *piMessage, entryTS int64, entryID string) {
	if message.Usage == nil {
		return
	}
	startMS := message.Timestamp
	if startMS <= 0 {
		startMS = state.pendingMS
	}
	endMS := entryTS
	durationMS := int64(0)
	if message.DurationMS != nil && *message.DurationMS > 0 {
		durationMS = *message.DurationMS
	}
	if startMS > 0 && durationMS > 0 {
		candidate := startMS + durationMS
		// 写入时间与单调时钟可能有几毫秒偏差；只接受不离谱的候选值。
		if entryTS <= 0 || candidate <= entryTS+2000 {
			endMS = candidate
		}
	}
	if endMS <= 0 {
		return
	}
	model := firstNonEmpty(message.Model, message.ResponseModel)
	model = firstNonEmpty(model, state.model)
	normalized := piUsageNormalized(message.Usage)
	if normalized.total <= 0 {
		return
	}
	key := "pi:" + fileID + ":" + firstNonEmpty(message.ResponseID, firstNonEmpty(entryID, strconv.FormatInt(endMS, 10)))
	claim := s.claim(key, fileID)
	if claim == dedupOtherFile {
		return
	}
	record := responseRecord{
		key:          key,
		source:       source,
		nativeSource: "pi",
		agentID:      fileID,
		model:        model,
		startMS:      startMS,
		hasStart:     startMS > 0 && endMS > startMS,
		endMS:        endMS,
		final:        message.StopReason != "pending" && message.StopReason != "deferred",
		usage:        normalized,
		updatedAt:    time.UnixMilli(endMS),
	}
	if durationMS > 0 && startMS > 0 && endMS > startMS && endMS-startMS <= maxResponseAge.Milliseconds() {
		record.decodeStartMS = startMS
		record.hasDecodeStart = true
	} else {
		record.noMeasuredRate = true
	}
	state.lastLineMS = maxInt64(state.lastLineMS, endMS)
	state.model = model
	state.active = false
	state.inFlightMS = 0
	state.pendingMS = 0
	state.hasPending = false
	// 阶段判定（见 design/win-ui/agent-speed/METRICS.md 的 pi/omp 段落）：
	// stopReason=toolUse 说明模型已停、工具正在跑（tools 阶段，没有 token
	// 产出）；stop/error/aborted 说明这一轮结束，回到 idle。
	state.toolsRunning = message.StopReason == "toolUse"
	if state.toolsRunning {
		state.toolsSinceMS = endMS
	} else {
		state.toolsSinceMS = 0
	}
	s.upsertRecord(record)
}

// piAdvanceAfterToolResult 在工具结果落盘后推进会话阶段。
//
// pi 的 assistant 消息要等整条流结束才写盘（没有流式落盘），所以「工具跑完 →
// 下一次模型调用开始产出」这段时间磁盘上最后一行必然是 toolResult。按 pi/omp
// 的计时模型，toolResult 写出后紧接着就是下一次请求开始，因此这里必须回到
// 「生成中」并给在飞估算：否则除了一轮里的第一次模型调用，其余每次模型解码
// 期间仪表都读不到任何活动，只能显示 0，等 assistant 落盘才猛地跳一下。
//
// yield 工具（omp 系列）表示这一轮到此结束，不应该再有下一次调用。
func (s *Service) piAdvanceAfterToolResult(state *fileState, message *piMessage, ts int64) {
	state.toolsRunning = false
	state.toolsSinceMS = 0
	if ts <= 0 {
		return
	}
	if message.ToolName == "yield" && !message.IsError {
		state.active = false
		state.inFlightMS = 0
		state.pendingMS = 0
		state.hasPending = false
		return
	}
	state.active = true
	state.pendingMS = ts
	state.hasPending = true
	state.inFlightMS = ts
	state.lastLineMS = maxInt64(state.lastLineMS, ts)
}

// piToolsRunning 判断会话是否处于「工具执行中」阶段：模型已经结束本轮输出、
// 工具还在跑，磁盘上没有任何新行。这段时间没有 token，但会话在忙，保留速率
// 不应过期；超过 toolSpeedHold 视为轮次被中断，交回普通闲置的 15 秒规则。
func piToolsRunning(state *fileState, nowMS int64) bool {
	if !state.toolsRunning || state.toolsSinceMS <= 0 {
		return false
	}
	return nowMS-state.toolsSinceMS <= toolSpeedHold.Milliseconds()
}

func (s *Service) ingestPiUsageEntry(source, fileID string, state *fileState, value *piUsage, model, entryID string, endMS int64) {
	if value == nil || endMS <= 0 {
		return
	}
	normalized := piUsageNormalized(value)
	if normalized.total <= 0 {
		return
	}
	key := "pi:" + fileID + ":" + firstNonEmpty(entryID, strconv.FormatInt(endMS, 10)) + ":usage"
	if s.claim(key, fileID) == dedupOtherFile {
		return
	}
	if model == "" {
		model = state.model
	}
	if model != "" {
		state.model = model
	}
	state.lastLineMS = maxInt64(state.lastLineMS, endMS)
	s.upsertRecord(responseRecord{
		key:            key,
		source:         source,
		nativeSource:   "pi",
		agentID:        fileID,
		model:          model,
		endMS:          endMS,
		final:          true,
		noMeasuredRate: true,
		usage:          normalized,
		updatedAt:      time.UnixMilli(endMS),
	})
}

func piUsageNormalized(value *piUsage) usage {
	if value == nil {
		return usage{}
	}
	input := numberTokens(value.Input)
	cacheRead := numberTokens(value.CacheRead)
	cacheWrite := numberTokens(value.CacheWrite)
	output := numberTokens(value.Output)
	total := numberTokens(value.TotalTokens)
	// pi 的 input 不含缓存读写；对外统一成「inclusive input」，与 Claude /
	// T3 Code 的口径一致，今日总量不会漏掉缓存 token。
	inclusiveInput := input + cacheRead + cacheWrite
	if total < inclusiveInput+output {
		total = inclusiveInput + output
	}
	return usage{
		input:    inclusiveInput,
		cached:   cacheRead,
		cacheNew: cacheWrite,
		output:   output,
		// reasoning 已包含在 output 里；速度解码窗口覆盖整段响应，不再二次
		// 扣减，否则会像 Claude 的 thinking 一样把速度误判为 0。
		reasoning: 0,
		total:     total,
	}
}
