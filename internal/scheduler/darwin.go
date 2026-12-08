//go:build darwin

package scheduler

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"

	"qka/internal/atomicfile"
)

type commandRunner func(ctx context.Context, name string, args ...string) ([]byte, error)

var writePlistFile = atomicfile.WriteFile

type darwinScheduler struct {
	home string
	uid  string
	run  commandRunner
}

func realRunner(ctx context.Context, name string, args ...string) ([]byte, error) {
	return exec.CommandContext(ctx, name, args...).CombinedOutput()
}

// New returns the current-user LaunchAgent scheduler.
func New() Scheduler {
	home, _ := os.UserHomeDir()
	return &darwinScheduler{
		home: home,
		uid:  fmt.Sprintf("%d", os.Getuid()),
		run:  realRunner,
	}
}

func newDarwinScheduler(home, uid string, run commandRunner) *darwinScheduler {
	return &darwinScheduler{home: home, uid: uid, run: run}
}

func (s *darwinScheduler) plistPath(spec Spec) string {
	return filepath.Join(s.home, "Library", "LaunchAgents", LaunchdLabel(spec.ConfigDir)+".plist")
}

func (s *darwinScheduler) Install(ctx context.Context, spec Spec) error {
	if !executableOK(spec.Executable) {
		return fmt.Errorf("scheduler: invalid executable")
	}
	data, err := LaunchdPlist(spec)
	if err != nil {
		return err
	}
	path := s.plistPath(spec)
	if err := atomicfile.EnsureDir(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	label := LaunchdLabel(spec.ConfigDir)
	old, oldErr := os.ReadFile(path)
	hadOld := oldErr == nil
	if oldErr != nil && !os.IsNotExist(oldErr) {
		return oldErr
	}
	wasLoaded, err := s.loaded(ctx, label)
	if err != nil {
		return err
	}
	if wasLoaded {
		if _, err := s.run(ctx, "launchctl", "bootout", "gui/"+s.uid+"/"+label); err != nil {
			stillLoaded, checkErr := s.loaded(ctx, label)
			if checkErr != nil {
				return errors.Join(fmt.Errorf("scheduler: launchctl bootout: %w", err), checkErr)
			}
			if stillLoaded {
				return fmt.Errorf("scheduler: launchctl bootout: %w", err)
			}
		}
	}
	if err := writePlistFile(path, data, 0o644); err != nil {
		if wasLoaded {
			_ = s.bootstrap(ctx, path)
		}
		return err
	}
	out, err := s.run(ctx, "launchctl", "bootstrap", "gui/"+s.uid, path)
	if err != nil {
		loaded, checkErr := s.loaded(ctx, label)
		if checkErr != nil || !loaded {
			restoreErr := s.restorePlist(ctx, path, old, hadOld, wasLoaded)
			primary := fmt.Errorf("scheduler: launchctl bootstrap: %w (%s)",
				err, strings.TrimSpace(string(out)))
			if checkErr != nil {
				return errors.Join(primary, checkErr, restoreErr)
			}
			return errors.Join(primary, restoreErr)
		}
	}
	return nil
}

func (s *darwinScheduler) restorePlist(
	ctx context.Context,
	path string,
	old []byte,
	hadOld, wasLoaded bool,
) error {
	var errs []error
	if hadOld {
		if err := writePlistFile(path, old, 0o644); err != nil {
			errs = append(errs, err)
		} else if wasLoaded {
			if err := s.bootstrap(ctx, path); err != nil {
				errs = append(errs, err)
			}
		}
	} else if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
		errs = append(errs, err)
	}
	return errors.Join(errs...)
}

func (s *darwinScheduler) bootstrap(ctx context.Context, path string) error {
	out, err := s.run(ctx, "launchctl", "bootstrap", "gui/"+s.uid, path)
	if err == nil || alreadyLoaded(out) {
		return nil
	}
	return fmt.Errorf("scheduler: launchctl bootstrap: %w", err)
}

func (s *darwinScheduler) loaded(ctx context.Context, label string) (bool, error) {
	_, loaded, err := s.job(ctx, label)
	return loaded, err
}

func (s *darwinScheduler) job(ctx context.Context, label string) ([]byte, bool, error) {
	out, err := s.run(ctx, "launchctl", "print", "gui/"+s.uid+"/"+label)
	if err == nil {
		return out, true, nil
	}
	if launchdMissing(out) {
		return out, false, nil
	}
	return out, false, fmt.Errorf("scheduler: launchctl print: %w", err)
}

func launchdMissing(output []byte) bool {
	text := strings.ToLower(string(output))
	for _, marker := range []string{
		"could not find service", "service not found", "no such process",
		"not loaded", "not found",
	} {
		if strings.Contains(text, marker) {
			return true
		}
	}
	return false
}

func alreadyLoaded(output []byte) bool {
	text := strings.ToLower(string(output))
	return strings.Contains(text, "already loaded") ||
		strings.Contains(text, "already bootstrapped") ||
		strings.Contains(text, "service already loaded")
}

func (s *darwinScheduler) Remove(ctx context.Context, spec Spec) error {
	label := LaunchdLabel(spec.ConfigDir)
	loaded, err := s.loaded(ctx, label)
	if err != nil {
		return err
	}
	if loaded {
		if _, err := s.run(ctx, "launchctl", "bootout", "gui/"+s.uid+"/"+label); err != nil {
			stillLoaded, checkErr := s.loaded(ctx, label)
			if checkErr != nil {
				return errors.Join(fmt.Errorf("scheduler: launchctl bootout: %w", err), checkErr)
			}
			if stillLoaded {
				return fmt.Errorf("scheduler: launchctl bootout: %w", err)
			}
		}
	}
	err = os.Remove(s.plistPath(spec))
	if os.IsNotExist(err) {
		return nil
	}
	return err
}

func (s *darwinScheduler) Status(ctx context.Context, spec Spec) (Status, error) {
	_, err := os.Stat(s.plistPath(spec))
	if os.IsNotExist(err) {
		return Status{Installed: false, PowerPolicy: "当前用户登录后运行"}, nil
	}
	if err != nil {
		return Status{}, err
	}
	out, loaded, err := s.job(ctx, LaunchdLabel(spec.ConfigDir))
	if err != nil {
		return Status{}, err
	}
	return Status{
		Installed:   loaded,
		LastError:   launchdSpawnFailure(out),
		PowerPolicy: "当前用户登录后运行",
	}, nil
}

// launchdSpawnFailure reports a loaded job that launchd cannot execute. After
// an in-place app update, launchd keeps the old code-signing requirement
// (LWCR); every spawn then fails with EX_CONFIG (78) until the job is
// bootstrapped again. Status surfaces it so the app can reinstall the job.
func launchdSpawnFailure(output []byte) string {
	text := strings.ToLower(string(output))
	if strings.Contains(text, "job state = running") {
		return ""
	}
	if strings.Contains(text, "needs lwcr update") ||
		strings.Contains(text, "job state = spawn failed") {
		return "系统任务因应用更新后的签名校验失效而无法启动，请点「修复」重新安装"
	}
	return ""
}

// pruneLabelPattern 只匹配「自动执行」任务（com.qka.agent.<8 位 hash>），
// 不碰登录自启的 com.qka.agent。
var pruneLabelPattern = regexp.MustCompile(`^com\.qka\.agent\.[0-9a-f]{8}$`)

// PruneOrphans 清理 launchctl 里已经没有 plist 的 QKA 自动执行任务。
// 这类条目通常来自测试二进制（go test 用临时配置目录启动 GUI）或已删除的
// 配置目录；它们每次都会按 StartInterval 尝试启动已经不存在的程序。
// plist 仍存在的条目可能属于另一个仍在使用的配置目录，保留不动。
func (s *darwinScheduler) PruneOrphans(ctx context.Context, current Spec) (int, error) {
	out, err := s.run(ctx, "launchctl", "list")
	if err != nil {
		return 0, fmt.Errorf("scheduler: launchctl list: %w", err)
	}
	keep := LaunchdLabel(current.ConfigDir)
	removed := 0
	for _, line := range strings.Split(string(out), "\n") {
		fields := strings.Fields(line)
		if len(fields) < 3 {
			continue
		}
		label := fields[len(fields)-1]
		if label == keep || !pruneLabelPattern.MatchString(label) {
			continue
		}
		plist := filepath.Join(s.home, "Library", "LaunchAgents", label+".plist")
		if _, statErr := os.Stat(plist); statErr == nil {
			// 还有 plist：可能是另一个仍在用的配置目录，交给用户/其目录清理。
			continue
		}
		if _, bootErr := s.run(ctx, "launchctl", "bootout", "gui/"+s.uid+"/"+label); bootErr != nil {
			// 可能已被别的进程移除；继续清理其它条目。
			continue
		}
		removed++
	}
	return removed, nil
}
