package providers

import (
	"context"
	"errors"
	"strings"
	"testing"

	"qka/internal/engine"
	"qka/internal/providerruntime"
)

const encryptedWorkBuddyDesktop = "WorkBuddy desktop keeps its sign-in encrypted " +
	"(WorkBuddy 5.6 and later), which magpie can't read; sign in with " +
	`"WorkBuddy account (browser)" instead`

func TestSignInFailureMessageRecognizesEncryptedDesktopWorkBuddy(t *testing.T) {
	message, ok := signInFailureMessage(encryptedWorkBuddyDesktop)
	if !ok {
		t.Fatal("加密的 WorkBuddy 桌面登录态应识别为需要重新登录")
	}
	if !strings.Contains(message, "浏览器登录") ||
		!strings.Contains(message, "重新登录") {
		t.Fatalf("提示应指向浏览器重新登录，实际 %q", message)
	}
	if _, ok := signInFailureMessage("ECONNREFUSED: network is unreachable"); ok {
		t.Fatal("普通网络错误不应被当成登录态失效")
	}
}

func TestCheckinPermanentAuthFailureBecomesManualRequired(t *testing.T) {
	f := newFixture(t)
	f.runtime.checkinErr = errors.New(encryptedWorkBuddyDesktop)

	if err := f.service.Run(context.Background(), "fixture", "a1", "checkin"); err != nil {
		t.Fatal(err)
	}
	var state, message string
	if err := f.store.DB().QueryRow(`
SELECT state, message FROM daily_ops
WHERE target = 'fixture' AND account_id = 'a1' AND operation = 'checkin'
`).Scan(&state, &message); err != nil {
		t.Fatal(err)
	}
	if state != string(engine.ManualRequired) {
		t.Fatalf("state = %q, want %q", state, engine.ManualRequired)
	}
	if !strings.Contains(message, "浏览器登录") {
		t.Fatalf("失败原因应给出浏览器登录指引，实际 %q", message)
	}
	if f.runtime.checkinCalls != 1 {
		t.Fatalf("checkin calls = %d", f.runtime.checkinCalls)
	}

	// 同日再点「手动签到」不会重新执行，但必须带回真实原因，不能伪装成功。
	err := f.service.Run(context.Background(), "fixture", "a1", "checkin")
	if !errors.Is(err, ErrNotExecuted) {
		t.Fatalf("second run should be not executed: %v", err)
	}
	if !strings.Contains(err.Error(), "浏览器登录") {
		t.Fatalf("terminal error should carry the sign-in reason, got %v", err)
	}
	if f.runtime.checkinCalls != 1 {
		t.Fatalf("terminal state must not call upstream again, got %d", f.runtime.checkinCalls)
	}
}

func TestActivityPermanentAuthFailureIsFinalForToday(t *testing.T) {
	f := newFixture(t)
	f.runtime.loadErr = errors.New(encryptedWorkBuddyDesktop)

	result, outcome := f.service.activity(context.Background(), f.runtime, "fixture", "a1")
	if result.Kind != engine.RFinal {
		t.Fatalf("kind = %q, want final", result.Kind)
	}
	if outcome.State != "unauthorized" {
		t.Fatalf("activity state = %q, want unauthorized", outcome.State)
	}
	if !strings.Contains(outcome.Message, "浏览器登录") {
		t.Fatalf("activity message = %q", outcome.Message)
	}
}

func TestWorkBuddyDesktopMethodCarriesBrowserWarning(t *testing.T) {
	f := newFixture(t)
	f.runtime.providers[0].ID = "workbuddy"
	f.runtime.providers[0].Name = "WorkBuddy"
	f.runtime.providers[0].Methods = []providerruntime.Method{
		{Type: "oauth", Label: "WorkBuddy account (browser)"},
		{Type: "oauth", Label: "WorkBuddy desktop's sign-in"},
	}

	view, err := f.service.List(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	methods := view.Providers[0].Methods
	if len(methods) != 2 {
		t.Fatalf("methods = %+v", methods)
	}
	if strings.Contains(methods[0].Label, "5.6+") {
		t.Fatalf("浏览器登录不应带桌面登录警告: %q", methods[0].Label)
	}
	if !strings.Contains(methods[1].Label, "WorkBuddy 5.6+ 不可用") {
		t.Fatalf("桌面登录应带明确警告，实际 %q", methods[1].Label)
	}
}
