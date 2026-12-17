package tokenspeed

import (
	"path/filepath"
	"testing"
	"time"
)

// piPhaseSession 写一个完整的 pi 会话文件：user → assistant → 可选 toolResult。
// assistant 的 output/duration 决定实测速率（这里固定 400 tok / 2s = 200 tok/s），
// toolEndMS 为 0 表示工具还没跑完（没有 toolResult 行）。
func piPhaseSession(t *testing.T, root string, now time.Time, assistantEnd time.Time,
	stopReason string, toolEndMS int64) string {
	t.Helper()
	path := filepath.Join(root, "--Users-yuzhou-project--", "2026-12-17T09-00-00-000Z_sess-phase.jsonl")
	lines := []map[string]any{
		map[string]any{
			"type": "session", "id": "sess-phase", "version": 3,
			"timestamp": ts(now.Add(-time.Hour)), "cwd": "/Users/yuzhou/project",
		},
		map[string]any{
			"type": "message", "id": "u1", "timestamp": ts(now.Add(-70 * time.Second)),
			"message": map[string]any{
				"role": "user", "content": "hi",
				"timestamp": now.Add(-70 * time.Second).UnixMilli(),
			},
		},
		map[string]any{
			"type": "message", "id": "a1", "timestamp": ts(assistantEnd),
			"message": map[string]any{
				"role": "assistant", "provider": "magpie", "model": "group/deepseek",
				"responseId": "resp-1", "stopReason": stopReason,
				"timestamp": assistantEnd.Add(-2 * time.Second).UnixMilli(), "durationMs": 2000,
				"usage": map[string]any{
					"input": 100, "output": 400, "cacheRead": 0, "cacheWrite": 0,
					"reasoning": 0, "totalTokens": 500,
				},
			},
		},
	}
	if toolEndMS > 0 {
		lines = append(lines, map[string]any{
			"type": "message", "id": "t1", "timestamp": ts(time.UnixMilli(toolEndMS)),
			"message": map[string]any{
				"role": "toolResult", "toolCallId": "call-1", "toolName": "bash",
				"content": "ok", "isError": false,
				"durationMs": int64(500), "timestamp": toolEndMS,
			},
		})
	}
	writeLines(t, path, lines...)
	return path
}

func piSourceSpeed(t *testing.T, service *Service) (speed float64, share float64, generating int) {
	t.Helper()
	snapshot := service.Snapshot()
	for _, source := range snapshot.Sources {
		if source.Source == "pi" {
			return source.OutputTokensPerSecond, snapshot.EstimatedShare, snapshot.GeneratingAgents
		}
	}
	t.Fatalf("缺少 pi 来源行: %+v", snapshot.Sources)
	return 0, 0, 0
}

// TestPiEstimatesEachCallAfterTools 覆盖 pi 最典型的空档：assistant 落盘后工具
// 跑完、下一次模型调用已经开始，但 assistant 还没落盘。工具结果写出后必须进入
// generating 并给出在飞估算，否则每次都只有第一轮第一次调用有速度，其余时间
// （远超 15 秒保留窗口）仪表都只能显示 0。
func TestPiEstimatesEachCallAfterTools(t *testing.T) {
	now := time.Date(2026, 12, 17, 10, 0, 0, 0, beijingZone)
	root := t.TempDir()
	// 上一条响应 42 秒前结束，工具 40 秒前跑完：早已超过 15 秒保留窗口。
	piPhaseSession(t, root, now, now.Add(-42*time.Second), "toolUse", now.Add(-40*time.Second).UnixMilli())

	service := New(Config{
		Roots: []Root{{Source: "pi", Path: root}},
		Now:   func() time.Time { return now },
	})
	service.Poll()

	speed, share, generating := piSourceSpeed(t, service)
	assertNear(t, speed, 200)
	if generating != 1 {
		t.Fatalf("工具跑完后的模型调用应计为生成中，实际 %d", generating)
	}
	if share < 0.99 {
		t.Fatalf("这段速率应全部来自估算，实际占比 %.2f", share)
	}
}

// TestPiKeepsSpeedWhileToolsRun 覆盖工具执行中的显示：模型已停、bash 还在跑，
// 这段时间没有 token，但会话在忙，应延续最后一次实测速率而不是掉到 0。
func TestPiKeepsSpeedWhileToolsRun(t *testing.T) {
	now := time.Date(2026, 12, 17, 10, 0, 0, 0, beijingZone)
	root := t.TempDir()
	// 工具已经跑了 60 秒还没结束（没有 toolResult 行）。
	piPhaseSession(t, root, now, now.Add(-60*time.Second), "toolUse", 0)

	service := New(Config{
		Roots: []Root{{Source: "pi", Path: root}},
		Now:   func() time.Time { return now },
	})
	service.Poll()

	speed, share, generating := piSourceSpeed(t, service)
	// 保留值是「最后一条响应按 3 秒窗口折算」：400 tok / 3s ≈ 133.3 tok/s。
	assertNear(t, speed, 400.0/3.0)
	if generating != 0 {
		t.Fatalf("工具执行中不应计为生成中，实际 %d", generating)
	}
	if share < 0.5 {
		t.Fatalf("延续的速率应标注为估算，实际占比 %.2f", share)
	}
}

// TestPiStopsHoldingAfterToolHoldLimit 覆盖兜底：轮次被中断、工具结果永远不会
// 落盘时，不能把旧数字一直挂在仪表上。
func TestPiStopsHoldingAfterToolHoldLimit(t *testing.T) {
	now := time.Date(2026, 12, 17, 10, 0, 0, 0, beijingZone)
	root := t.TempDir()
	piPhaseSession(t, root, now, now.Add(-(toolSpeedHold + time.Minute)), "toolUse", 0)

	service := New(Config{
		Roots: []Root{{Source: "pi", Path: root}},
		Now:   func() time.Time { return now },
	})
	service.Poll()

	speed, _, generating := piSourceSpeed(t, service)
	if speed != 0 {
		t.Fatalf("超过保留上限后应归零，实际 %.1f", speed)
	}
	if generating != 0 {
		t.Fatalf("中断的轮次不应计为生成中，实际 %d", generating)
	}
}

// TestPiFinishedTurnDropsToZero 确认正常结束的一轮不会被一直保留：stop 之后
// 没有工具在跑，数字应按普通闲置规则回落。
func TestPiFinishedTurnDropsToZero(t *testing.T) {
	now := time.Date(2026, 12, 17, 10, 0, 0, 0, beijingZone)
	root := t.TempDir()
	piPhaseSession(t, root, now, now.Add(-60*time.Second), "stop", 0)

	service := New(Config{
		Roots: []Root{{Source: "pi", Path: root}},
		Now:   func() time.Time { return now },
	})
	service.Poll()

	speed, _, generating := piSourceSpeed(t, service)
	if speed != 0 || generating != 0 {
		t.Fatalf("结束一轮后应归零，实际 %.1f（生成中 %d）", speed, generating)
	}
}

// TestPiYieldToolEndsTurn 确认 omp 系列的 yield 工具是「本轮结束」信号：工具
// 结果之后不再有下一次模型调用，不应给在飞估算。
func TestPiYieldToolEndsTurn(t *testing.T) {
	now := time.Date(2026, 12, 17, 10, 0, 0, 0, beijingZone)
	root := t.TempDir()
	path := filepath.Join(root, "--Users-yuzhou-project--", "2026-12-17T09-00-00-000Z_sess-yield.jsonl")
	writeLines(t, path,
		map[string]any{
			"type": "session", "id": "sess-yield", "version": 3,
			"timestamp": ts(now.Add(-time.Hour)), "cwd": "/Users/yuzhou/project",
		},
		map[string]any{
			"type": "message", "id": "a1", "timestamp": ts(now.Add(-42 * time.Second)),
			"message": map[string]any{
				"role": "assistant", "provider": "magpie", "model": "group/deepseek",
				"responseId": "resp-1", "stopReason": "toolUse",
				"timestamp": now.Add(-44 * time.Second).UnixMilli(), "durationMs": 2000,
				"usage": map[string]any{"input": 10, "output": 400, "totalTokens": 410},
			},
		},
		map[string]any{
			"type": "message", "id": "t1", "timestamp": ts(now.Add(-40 * time.Second)),
			"message": map[string]any{
				"role": "toolResult", "toolCallId": "call-1", "toolName": "yield",
				"content": "done", "isError": false,
				"durationMs": int64(500), "timestamp": now.Add(-40 * time.Second).UnixMilli(),
			},
		},
	)

	service := New(Config{
		Roots: []Root{{Source: "pi", Path: root}},
		Now:   func() time.Time { return now },
	})
	service.Poll()

	speed, _, generating := piSourceSpeed(t, service)
	if speed != 0 {
		t.Fatalf("yield 之后不应再有在飞估算，实际 %.1f", speed)
	}
	if generating != 0 {
		t.Fatalf("yield 之后不应计为生成中，实际 %d", generating)
	}
}
