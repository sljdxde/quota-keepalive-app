package providers

import (
	"context"
	"strings"
	"testing"
	"time"

	"qka/internal/engine"
	"qka/internal/providerruntime"
)

// hangingProviders is a runtime whose Providers call never answers on its own:
// it only returns when the caller's context ends. That is exactly what a plugin
// waiting on an unreachable vendor looks like from the Go side.
type hangingProviders struct {
	*fakeRuntime
}

func (h *hangingProviders) Providers(ctx context.Context) ([]providerruntime.Provider, error) {
	<-ctx.Done()
	return nil, ctx.Err()
}

// TestListBoundsHungRuntimeCall 保护「正在加载供应商」卡死：运行时往返没有上限
// 时会一直占着 listMu，页面永远等不到结果。List 必须在预算到点后带着错误返回。
func TestListBoundsHungRuntimeCall(t *testing.T) {
	f := newFixture(t)
	svc := NewService(
		f.store.DB(),
		f.account,
		nil,
		engine.New(f.store.DB(), f.service.now, "timeout-holder"),
		func(context.Context) (Runtime, error) {
			return &hangingProviders{fakeRuntime: f.runtime}, nil
		},
		f.service.now,
	)
	t.Cleanup(func() { _ = svc.Close() })

	old := providersRPCTimeout
	providersRPCTimeout = 50 * time.Millisecond
	t.Cleanup(func() { providersRPCTimeout = old })

	start := time.Now()
	_, err := svc.List(context.Background())
	elapsed := time.Since(start)
	if err == nil {
		t.Fatal("运行时卡住时 List 应返回超时错误")
	}
	if !strings.Contains(err.Error(), "超时") {
		t.Fatalf("错误应说明超时，实际 %v", err)
	}
	if elapsed > 2*time.Second {
		t.Fatalf("List 应在预算内返回，实际等了 %s", elapsed)
	}
}

// TestRuntimeProvidersKeepsCallerError 确认调用方自己的取消不被包装成
// 「读取供应商超时」，否则日志会误导排查方向。
func TestRuntimeProvidersKeepsCallerError(t *testing.T) {
	f := newFixture(t)
	svc := &Service{}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, err := svc.runtimeProviders(ctx, &hangingProviders{fakeRuntime: f.runtime})
	if err == nil || strings.Contains(err.Error(), "超时") {
		t.Fatalf("调用方取消不应包装成超时，实际 %v", err)
	}
}
