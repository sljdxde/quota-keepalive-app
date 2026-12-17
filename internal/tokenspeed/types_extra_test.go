package tokenspeed

import (
	"math"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestDefaultConfigRoots(t *testing.T) {
	root := t.TempDir()
	paths := map[string]string{
		"CODEX_HOME":                  filepath.Join(root, "codex"),
		"CLAUDE_CONFIG_DIR":           filepath.Join(root, "claude"),
		"QODER_CONFIG_DIR":            filepath.Join(root, "qoder"),
		"QODERCN_CONFIG_DIR":          filepath.Join(root, "qoder-cn"),
		"WORKBUDDY_CONFIG_DIR":        filepath.Join(root, "workbuddy"),
		"CODEBUDDY_CONFIG_DIR":        filepath.Join(root, "codebuddy"),
		"DSH_HOME":                    filepath.Join(root, "dsh"),
		"XDG_DATA_HOME":               filepath.Join(root, "xdg"),
		"PI_CODING_AGENT_SESSION_DIR": filepath.Join(root, "pi", "sessions"),
		"PRIME_AGENT_HOME":            filepath.Join(root, "prime"),
		"OMP_HOME":                    filepath.Join(root, "omp"),
		"GEMINI_HOME":                 filepath.Join(root, "gemini"),
		"QWEN_HOME":                   filepath.Join(root, "qwen"),
		"IFLOW_HOME":                  filepath.Join(root, "iflow"),
		"COPILOT_HOME":                filepath.Join(root, "copilot"),
		"T3_HOME":                     filepath.Join(root, "t3"),
	}
	for key, value := range paths {
		t.Setenv(key, value)
	}

	cfg := DefaultConfig()
	home, err := os.UserHomeDir()
	if err != nil {
		t.Fatal(err)
	}
	want := []Root{
		{Source: "codex", Path: filepath.Join(paths["CODEX_HOME"], "sessions")},
		{Source: "claude", Path: filepath.Join(paths["CLAUDE_CONFIG_DIR"], "projects")},
		{Source: "qoder", Path: filepath.Join(paths["QODER_CONFIG_DIR"], "projects")},
		{Source: "qoder-cn", Path: filepath.Join(paths["QODERCN_CONFIG_DIR"], "projects")},
		{Source: "workbuddy", Path: filepath.Join(paths["WORKBUDDY_CONFIG_DIR"], "projects")},
		{Source: "codebuddy", Path: filepath.Join(paths["CODEBUDDY_CONFIG_DIR"], "projects")},
		{Source: "dsh", Path: filepath.Join(paths["DSH_HOME"], "sessions")},
		{Source: "zcode", Path: filepath.Join(home, ".zcode", "cli", "db", "db.sqlite")},
		{Source: "opencode", Path: filepath.Join(paths["XDG_DATA_HOME"], "opencode", "opencode.db")},
		{Source: "pi", Path: paths["PI_CODING_AGENT_SESSION_DIR"]},
		{Source: "prime", Path: filepath.Join(paths["PRIME_AGENT_HOME"], "agent", "sessions")},
		{Source: "omp", Path: filepath.Join(paths["OMP_HOME"], "agent", "sessions")},
		{Source: "gemini", Path: filepath.Join(paths["GEMINI_HOME"], "tmp")},
		{Source: "antigravity", Path: filepath.Join(paths["GEMINI_HOME"], "antigravity", "brain")},
		{Source: "antigravity", Path: filepath.Join(paths["GEMINI_HOME"], "antigravity-ide", "brain")},
		{Source: "antigravity", Path: filepath.Join(paths["GEMINI_HOME"], "antigravity-cli", "brain")},
		{Source: "qwen", Path: filepath.Join(paths["QWEN_HOME"], "tmp")},
		{Source: "iflow", Path: filepath.Join(paths["IFLOW_HOME"], "tmp")},
		{Source: "copilot", Path: filepath.Join(paths["COPILOT_HOME"], "session-store.db")},
		{Source: "t3code", Path: filepath.Join(paths["T3_HOME"], "userdata", "statev2.sqlite")},
	}
	if len(cfg.Roots) != len(want) {
		t.Fatalf("roots = %+v, want %d configured roots", cfg.Roots, len(want))
	}
	for index := range want {
		if cfg.Roots[index] != want[index] {
			t.Fatalf("root %d = %+v, want %+v", index, cfg.Roots[index], want[index])
		}
	}
	if cfg.PollInterval != 750*time.Millisecond || cfg.Now == nil {
		t.Fatalf("defaults = %+v", cfg)
	}

	for key := range paths {
		t.Setenv(key, "")
	}
	cfg = DefaultConfig()
	if home == "" {
		return
	}
	fallback := []Root{
		{Source: "codex", Path: filepath.Join(home, ".codex", "sessions")},
		{Source: "claude", Path: filepath.Join(home, ".claude", "projects")},
		{Source: "qoder", Path: filepath.Join(home, ".qoder", "projects")},
		{Source: "qoder-cn", Path: filepath.Join(home, ".qoder-cn", "projects")},
		{Source: "workbuddy", Path: filepath.Join(home, ".workbuddy", "projects")},
		{Source: "codebuddy", Path: filepath.Join(home, ".codebuddy", "projects")},
		{Source: "dsh", Path: filepath.Join(home, ".dsh", "sessions")},
		{Source: "zcode", Path: filepath.Join(home, ".zcode", "cli", "db", "db.sqlite")},
		{Source: "opencode", Path: filepath.Join(home, ".local", "share", "opencode", "opencode.db")},
		{Source: "pi", Path: filepath.Join(home, ".pi", "agent", "sessions")},
		{Source: "prime", Path: filepath.Join(home, ".prime", "agent", "sessions")},
		{Source: "omp", Path: filepath.Join(home, ".omp", "agent", "sessions")},
		{Source: "gemini", Path: filepath.Join(home, ".gemini", "tmp")},
		{Source: "antigravity", Path: filepath.Join(home, ".gemini", "antigravity", "brain")},
		{Source: "antigravity", Path: filepath.Join(home, ".gemini", "antigravity-ide", "brain")},
		{Source: "antigravity", Path: filepath.Join(home, ".gemini", "antigravity-cli", "brain")},
		{Source: "qwen", Path: filepath.Join(home, ".qwen", "tmp")},
		{Source: "iflow", Path: filepath.Join(home, ".iflow", "tmp")},
		{Source: "copilot", Path: filepath.Join(home, ".copilot", "session-store.db")},
		{Source: "t3code", Path: filepath.Join(home, ".t3", "userdata", "statev2.sqlite")},
	}
	if len(cfg.Roots) != len(fallback) {
		t.Fatalf("fallback roots = %+v", cfg.Roots)
	}
	for index, root := range fallback {
		if cfg.Roots[index] != root {
			t.Fatalf("fallback root %d = %+v, want %+v", index, cfg.Roots[index], root)
		}
	}
}

func TestFormatSpeedScaleBoundaries(t *testing.T) {
	cases := []struct {
		value float64
		want  string
	}{
		{math.NaN(), "0"},
		{math.Inf(1), "0"},
		{123456, "123k"},
		{1_234_567, "1.23M"},
		{12_345_678, "12.3M"},
		{123_456_789, "123M"},
		{1_234_567_890, "1.23B"},
		{12_345_678_900, "12.3B"},
		{123_456_789_000, "123B"},
	}
	for _, tc := range cases {
		if got := FormatSpeed(tc.value); got != tc.want {
			t.Errorf("FormatSpeed(%v) = %q, want %q", tc.value, got, tc.want)
		}
	}
}

func TestTitleAndSourceEdgeCases(t *testing.T) {
	if got := NormalizeTitleTheme("not-a-theme"); got != TitleThemeVehicles {
		t.Fatalf("unknown theme = %q", got)
	}
	if got := ThemeTitle(TitleThemeVehicles, math.NaN(), true); got != "步行" {
		t.Fatalf("NaN title = %q, want first rung", got)
	}
	if got := sourceLabel("custom"); got != "custom" {
		t.Fatalf("custom source label = %q", got)
	}
	if got := clampTokens(math.NaN()); got != 0 {
		t.Fatalf("NaN tokens = %d", got)
	}
	if got := clampTokens(math.Inf(1)); got != maxTokenValue {
		t.Fatalf("infinite tokens = %d", got)
	}
	if got := clampTokens(float64(maxTokenValue) + 1); got != maxTokenValue {
		t.Fatalf("large tokens = %d", got)
	}
}
