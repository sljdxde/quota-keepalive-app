package tokenspeed

import (
	"context"
	"os"
	"path/filepath"
	"sort"
	"time"

	"qka/internal/applog"
)

// auxFileState 是整文件 JSON 来源（Gemini/Antigravity）的单文件变更指纹。
type auxFileState struct {
	sig    sourceSignature
	sigSet bool
}

// auxSourceState 缓存一次目录扫描得到的文件清单：两次完整扫描之间只对已知
// 文件做 stat，新增文件最多延迟一个 WalkInterval 出现。
type auxSourceState struct {
	files    map[string]*auxFileState
	lastWalk time.Time
	lastErr  string
}

// scanAuxFiles 返回来源下的文件清单；walk 为 true 时重扫目录树。
// accept 只接收目标文件名/路径后缀，避免把整个 .gemini 目录的杂项读进来。
func (s *Service) scanAuxFiles(source string, roots []string, now time.Time, accept func(path string) bool) []string {
	state := s.aux[source]
	if state == nil {
		state = &auxSourceState{files: make(map[string]*auxFileState)}
		s.aux[source] = state
	}
	interval := s.walkInterval()
	walk := interval <= 0 || state.lastWalk.IsZero() || now.Sub(state.lastWalk) >= interval
	rootExists := false
	for _, root := range roots {
		if info, err := os.Stat(root); err == nil && info.IsDir() {
			rootExists = true
			break
		}
	}
	if rootExists {
		s.availableSources[source] = true
	}
	if !walk {
		return sortedAuxPaths(state.files)
	}
	state.lastWalk = now
	found := make(map[string]*auxFileState)
	for _, root := range roots {
		_ = filepath.WalkDir(root, func(path string, entry os.DirEntry, walkErr error) error {
			if walkErr != nil || entry.IsDir() {
				return nil
			}
			if entry.Type()&os.ModeSymlink != 0 || !accept(path) {
				return nil
			}
			file := state.files[path]
			if file == nil {
				file = &auxFileState{}
			}
			found[path] = file
			return nil
		})
	}
	state.files = found
	return sortedAuxPaths(found)
}

func sortedAuxPaths(files map[string]*auxFileState) []string {
	out := make([]string, 0, len(files))
	for path := range files {
		out = append(out, path)
	}
	sort.Strings(out)
	return out
}

// auxFileChanged 比较文件大小/mtime，未变化时返回 false；记录读取失败也
// 不更新指纹，下一轮会重试。
func auxFileChanged(path string, state *auxFileState) bool {
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() {
		return false
	}
	sig := sourceSignature{size: info.Size(), modNS: info.ModTime().UnixNano()}
	if state.sigSet && state.sig == sig {
		return false
	}
	state.sig = sig
	state.sigSet = true
	return true
}

// readAuxSource 是整文件 JSON 来源（Gemini/Antigravity）共用的读取循环：扫描
// 目录、只解析变更过的文件；解析失败时清掉指纹让下一轮重试（半写入的文件
// 否则会被永久跳过），同一个错误只记一条日志。
func (s *Service) readAuxSource(
	ctx context.Context, source string, now time.Time,
	accept func(path string) bool, parse func(path string) error,
) {
	roots := s.rootsFor(source)
	if len(roots) == 0 {
		return
	}
	files := s.scanAuxFiles(source, roots, now, accept)
	state := s.aux[source]
	if state == nil {
		return
	}
	for _, path := range files {
		if ctx.Err() != nil {
			return
		}
		file := state.files[path]
		if file == nil || !auxFileChanged(path, file) {
			continue
		}
		if err := parse(path); err != nil {
			file.sigSet = false
			if msg := err.Error(); msg != state.lastErr {
				state.lastErr = msg
				applog.Warnf("tokenspeed", "读取 %s 数据源失败 path=%s: %v", source, path, err)
			}
		}
	}
}
