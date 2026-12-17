package providers

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"qka/internal/engine"
)

// waitForSnapshot 等异步快照写盘完成；超时算失败，避免测试碰运气。
func waitForSnapshot(t *testing.T, path string) {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if info, err := os.Stat(path); err == nil && info.Size() > 0 {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("快照 %s 没有写出来", path)
}

// TestCachedListViewServesPersistedSnapshotOnColdStart 验证冷启动秒开：新进程
// 第一条记录来自上一份落盘投影，而不是现场等运行时冷启动。
func TestCachedListViewServesPersistedSnapshotOnColdStart(t *testing.T) {
	f := newFixture(t)
	path := filepath.Join(t.TempDir(), "provider-view.json")
	f.service.SetViewSnapshotPath(path)

	if _, err := f.service.List(context.Background()); err != nil {
		t.Fatal(err)
	}
	waitForSnapshot(t, path)

	// 模拟新进程：运行时还没起来，第一次读取也不该等它。
	cold := NewService(
		f.store.DB(),
		f.account,
		nil,
		engine.New(f.store.DB(), f.service.now, "cold-holder"),
		func(context.Context) (Runtime, error) {
			return &fakeRuntime{providerErrs: errors.New("runtime cold")}, nil
		},
		f.service.now,
	)
	t.Cleanup(func() { _ = cold.Close() })
	cold.SetViewSnapshotPath(path)

	start := time.Now()
	view, err := cold.CachedListView(context.Background())
	if err != nil {
		t.Fatalf("有快照时冷启动不应失败: %v", err)
	}
	if elapsed := time.Since(start); elapsed > 2*time.Second {
		t.Fatalf("冷启动读快照太慢: %s", elapsed)
	}
	if view.AccountCount != 2 {
		t.Fatalf("快照账号数 = %d, want 2", view.AccountCount)
	}
}

// TestInvalidateViewDropsPersistedSnapshot 验证写操作后丢弃旧快照：开关/登录
// 刚改过，再用上一次启动的投影会把用户的操作“变回去”。
func TestInvalidateViewDropsPersistedSnapshot(t *testing.T) {
	f := newFixture(t)
	path := filepath.Join(t.TempDir(), "provider-view.json")
	f.service.SetViewSnapshotPath(path)
	if _, err := f.service.List(context.Background()); err != nil {
		t.Fatal(err)
	}
	waitForSnapshot(t, path)

	f.service.invalidateView()
	if _, err := os.Stat(path); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("写操作后旧快照应被删除，stat err = %v", err)
	}
}

// TestLoadViewSnapshotIgnoresBrokenFile 验证快照坏掉时退回运行时，而不是让
// 页面因为一个半文件或空投影显示「没有供应商」。
func TestLoadViewSnapshotIgnoresBrokenFile(t *testing.T) {
	dir := t.TempDir()
	for name, body := range map[string]string{
		"broken.json": "{not json",
		"empty.json":  `{"providers":[]}`,
	} {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
		svc := &Service{}
		svc.SetViewSnapshotPath(path)
		if _, ok := svc.loadViewSnapshot(); ok {
			t.Fatalf("%s 不应被当成有效快照", name)
		}
	}
}

// TestPersistViewSnapshotKeepsLatestOnly 验证后台刷新频繁时只保留最新一份投影。
func TestPersistViewSnapshotKeepsLatestOnly(t *testing.T) {
	path := filepath.Join(t.TempDir(), "provider-view.json")
	svc := &Service{}
	svc.SetViewSnapshotPath(path)
	for i := 1; i <= 5; i++ {
		svc.persistViewSnapshot(View{
			Providers:    []ProviderView{{ID: "fixture", Name: "x"}},
			AccountCount: i,
		})
	}

	deadline := time.Now().Add(3 * time.Second)
	for {
		data, err := os.ReadFile(path)
		if err == nil {
			var written View
			if json.Unmarshal(data, &written) == nil && written.AccountCount == 5 {
				return
			}
		}
		if time.Now().After(deadline) {
			t.Fatalf("快照没有收敛到最新投影: %s", string(data))
		}
		time.Sleep(10 * time.Millisecond)
	}
}
