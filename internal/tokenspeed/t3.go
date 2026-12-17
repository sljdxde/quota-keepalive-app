package tokenspeed

import (
	"context"
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"time"

	"qka/internal/applog"
)

// T3 Code 是一个桌面编排器，真正的模型请求由 pi / Codex / Claude 等本地
// Agent 执行，会话也写在各自的目录里。为了在速度页里正确显示「T3 Code」
// 而不是把它当三个独立 Agent 重复统计，本文件只读取 T3 的 SQLite 投影表：
//   - provider_thread -> 原生会话路径 / thread id
//   - thread.title / project.title -> 会话名与项目名
//
// 不读取消息正文、提示词或 tokenUsage；token 统计仍由原生 transcript 完成，
// 避免同一份 token 被 T3 和原生来源各记一次。
type t3SessionMeta struct {
	Driver  string
	Title   string
	Project string
}

type t3SourceState struct {
	sig         sourceSignature
	sigSet      bool
	lastRefresh time.Time
	lastErr     string
}

func (s *Service) readT3Sources(ctx context.Context, now time.Time) {
	for _, root := range s.cfg.Roots {
		if root.Source != "t3code" {
			continue
		}
		if ctx.Err() != nil {
			return
		}
		info, err := os.Stat(root.Path)
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		s.availableSources["t3code"] = true
		state := s.t3[root.Path]
		if state == nil {
			state = &t3SourceState{}
			s.t3[root.Path] = state
		}
		sig := sqliteSignature(root.Path)
		if state.sigSet && sig == state.sig {
			continue
		}
		// T3 的 WAL 在活跃会话期间几乎每轮都在变；线程表本身只有新建
		// 线程时才需要刷新，按 WalkInterval 节流，避免 750ms 打开一次
		// 200MB 级数据库。
		interval := s.walkInterval()
		if interval > 0 && !state.lastRefresh.IsZero() && now.Sub(state.lastRefresh) < interval {
			continue
		}
		paths, threads, readErr := readT3ThreadMap(ctx, root.Path)
		if readErr != nil {
			if msg := readErr.Error(); msg != state.lastErr {
				state.lastErr = msg
				applog.Warnf("tokenspeed", "读取 t3code 数据源失败 path=%s: %v", root.Path, readErr)
			}
			continue
		}
		state.sig = sig
		state.sigSet = true
		state.lastRefresh = now
		state.lastErr = ""
		s.t3Paths = paths
		s.t3Threads = threads
		s.applyT3Mappings()
	}
}

// readT3ThreadMap 优先读 v2 投影表；老版本 T3 没有该表时退回事件表里的
// provider-thread.updated，至少能拿到 nativeThreadRef，不影响 token 归属。
func readT3ThreadMap(ctx context.Context, dbPath string) (map[string]t3SessionMeta, map[string]t3SessionMeta, error) {
	db, err := sql.Open("sqlite", openCodeReadOnlyDSN(dbPath))
	if err != nil {
		return nil, nil, err
	}
	defer db.Close()
	db.SetMaxOpenConns(1)

	if err := ctx.Err(); err != nil {
		return nil, nil, err
	}
	rows, err := db.QueryContext(ctx, `
SELECT p.provider_thread_id, p.thread_id,
       COALESCE(NULLIF(p.driver, ''), json_extract(p.payload_json, '$.driver'),
                json_extract(p.payload_json, '$.nativeThreadRef.driver'), ''),
       COALESCE(json_extract(p.payload_json, '$.nativeThreadRef.nativeId'), ''),
       COALESCE(t.title, ''), COALESCE(pr.title, ''), COALESCE(pr.workspace_root, '')
FROM orchestration_v2_projection_provider_threads p
LEFT JOIN orchestration_v2_projection_threads t ON t.thread_id = p.thread_id
LEFT JOIN projection_projects pr ON pr.project_id = t.project_id`)
	if err == nil {
		paths, threads := collectT3ProjectionRows(rows)
		if err := rows.Err(); err != nil {
			rows.Close()
			return nil, nil, err
		}
		rows.Close()
		return paths, threads, nil
	}

	return readT3LegacyThreadMap(ctx, db)
}

func collectT3ProjectionRows(rows *sql.Rows) (map[string]t3SessionMeta, map[string]t3SessionMeta) {
	paths := make(map[string]t3SessionMeta)
	threads := make(map[string]t3SessionMeta)
	for rows.Next() {
		var providerThreadID, threadID, driver, nativeID, threadTitle, projectTitle, workspaceRoot string
		if rows.Scan(&providerThreadID, &threadID, &driver, &nativeID, &threadTitle, &projectTitle, &workspaceRoot) != nil {
			continue
		}
		nativeID = strings.TrimSpace(nativeID)
		if nativeID == "" {
			continue
		}
		project := projectBaseName(workspaceRoot)
		if project == "" {
			project = strings.TrimSpace(projectTitle)
		}
		meta := t3SessionMeta{
			Driver:  strings.TrimSpace(driver),
			Title:   normalizeSessionTitle(threadTitle),
			Project: project,
		}
		threads[nativeID] = meta
		if looksLikePath(nativeID) {
			paths[filepath.Clean(nativeID)] = meta
			if filepath.Separator == '\\' {
				paths[filepath.Clean(filepath.FromSlash(nativeID))] = meta
			}
			if base := filepath.Base(nativeID); base != "." && base != string(filepath.Separator) {
				threads[base] = meta
			}
		}
	}
	return paths, threads
}

func readT3LegacyThreadMap(ctx context.Context, db *sql.DB) (map[string]t3SessionMeta, map[string]t3SessionMeta, error) {
	rows, err := db.QueryContext(ctx, `
SELECT payload_json FROM orchestration_events
WHERE event_type = 'provider-thread.updated'
ORDER BY sequence DESC LIMIT 5000`)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	paths := make(map[string]t3SessionMeta)
	threads := make(map[string]t3SessionMeta)
	for rows.Next() {
		var raw []byte
		if rows.Scan(&raw) != nil {
			continue
		}
		var event struct {
			Driver          string `json:"driver"`
			AppThreadID     string `json:"appThreadId"`
			NativeThreadRef struct {
				Driver   string `json:"driver"`
				NativeID string `json:"nativeId"`
			} `json:"nativeThreadRef"`
		}
		if json.Unmarshal(raw, &event) != nil {
			continue
		}
		nativeID := strings.TrimSpace(event.NativeThreadRef.NativeID)
		if nativeID == "" {
			continue
		}
		driver := firstNonEmpty(event.NativeThreadRef.Driver, event.Driver)
		meta := t3SessionMeta{Driver: driver, Project: t3ProjectFromNativeID(nativeID)}
		threads[nativeID] = meta
		if looksLikePath(nativeID) {
			paths[nativeID] = meta
			threads[filepath.Base(nativeID)] = meta
		}
	}
	return paths, threads, rows.Err()
}

func t3ProjectFromNativeID(nativeID string) string {
	if !looksLikePath(nativeID) {
		return ""
	}
	return decodeWorkspaceDir(filepath.Base(filepath.Dir(nativeID)))
}

func looksLikePath(value string) bool {
	return strings.ContainsRune(value, filepath.Separator) ||
		(strings.Contains(value, "/") && !strings.Contains(value, "://"))
}

// t3MetaFor 查找一个原生会话是否由 T3 Code 驱动。pi 的 nativeId 就是完整
// 文件路径；Codex/Claude 的 nativeId 是 thread UUID，需要按文件名匹配。
func (s *Service) t3MetaFor(source, path string) (t3SessionMeta, bool) {
	if meta, ok := s.t3Paths[filepath.Clean(path)]; ok {
		return meta, true
	}
	if len(s.t3Threads) == 0 {
		return t3SessionMeta{}, false
	}
	// pi 的 nativeId 是完整路径（上面按路径命中）；其余来源的 nativeId
	// 通常是文件名里的会话/线程 UUID，按文件名匹配。
	base := filepath.Base(path)
	stem := strings.TrimSuffix(base, filepath.Ext(base))
	if meta, ok := s.t3Threads[stem]; ok {
		return meta, true
	}
	// 文件名里带前缀/时间戳时（Codex 的 rollout-*.jsonl）再做一次包含匹配。
	// 太短的 nativeId 可能是一个普通单词，匹配上会把无关会话错算成 T3，
	// 因此只接受看起来像会话 ID 的长度。
	for nativeID, meta := range s.t3Threads {
		if len(nativeID) >= minT3NativeIDLen && strings.Contains(base, nativeID) {
			return meta, true
		}
	}
	return t3SessionMeta{}, false
}

// minT3NativeIDLen 是一个会话/线程 ID 的最小可信长度（UUID 为 36，Codex 与
// pi 的文件名里也至少有这么长）。
const minT3NativeIDLen = 8

func (s *Service) effectiveSource(source, path string) string {
	if _, ok := s.t3MetaFor(source, path); ok {
		return "t3code"
	}
	return source
}

// applyT3Mappings 在 T3 投影更新后同步磁盘上的文件状态与已生成记录。来源
// 迁移只改展示来源，不新增 token；today 分来源统计会由 trackTodayUsage
// 把旧贡献移走。
func (s *Service) applyT3Mappings() {
	for path, state := range s.files {
		if state == nil {
			continue
		}
		state.displaySource = s.effectiveSource(state.source, path)
		if meta, ok := s.t3MetaFor(state.source, path); ok {
			if meta.Title != "" {
				s.sessionTitles[path] = meta.Title
			}
			if meta.Project != "" {
				state.project = meta.Project
				s.projectByAgent[path] = meta.Project
			}
		}
	}
	for key, record := range s.records {
		if record.endMS <= 0 {
			continue
		}
		next := s.effectiveSource(recordNativeSource(record), record.agentID)
		if next == record.source {
			continue
		}
		record.source = next
		s.records[key] = record
		s.trackTodayUsage(record)
	}
}

// stateDisplaySource 返回文件状态上的展示来源；老状态没有该字段时回退。
func stateDisplaySource(state *fileState) string {
	if state == nil {
		return ""
	}
	if state.displaySource != "" {
		return state.displaySource
	}
	return state.source
}

// specializesReading 返回由独立读取器处理的来源，generic JSONL walker 跳过。
func specializesReading(source string) bool {
	switch source {
	case "opencode", "dsh", "t3code", "gemini", "qwen", "iflow", "antigravity", "copilot":
		return true
	default:
		return false
	}
}
