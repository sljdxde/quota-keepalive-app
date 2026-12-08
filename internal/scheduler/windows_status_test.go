package scheduler

import (
	"encoding/binary"
	"strings"
	"testing"
	"unicode/utf16"
)

const installedExe = `C:\Users\me\AppData\Local\Programs\Quota Keepalive\QKA.exe`

func taskXML(enabled, triggerEnabled bool, command string) []byte {
	boolText := func(value bool) string {
		if value {
			return "true"
		}
		return "false"
	}
	return []byte(`<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers>
    <TimeTrigger><Enabled>` + boolText(triggerEnabled) + `</Enabled></TimeTrigger>
  </Triggers>
  <Settings><Enabled>` + boolText(enabled) + `</Enabled></Settings>
  <Actions Context="Author"><Exec><Command>` + command + `</Command></Exec></Actions>
</Task>`)
}

func TestWindowsTaskProblemHealthy(t *testing.T) {
	task, err := parseWindowsTaskXML(taskXML(true, true, installedExe))
	if err != nil {
		t.Fatal(err)
	}
	problem := windowsTaskProblem(task, func(string) bool { return true })
	if problem != "" {
		t.Fatalf("健康任务不应报错，实际 %q", problem)
	}
}

func TestWindowsTaskProblemDetectsSilentFailures(t *testing.T) {
	cases := []struct {
		name    string
		data    []byte
		exists  func(string) bool
		wantSub string
	}{
		{
			name:    "task disabled",
			data:    taskXML(false, true, installedExe),
			exists:  func(string) bool { return true },
			wantSub: "已被禁用",
		},
		{
			name:    "trigger disabled",
			data:    taskXML(true, false, installedExe),
			exists:  func(string) bool { return true },
			wantSub: "触发器已被禁用",
		},
		{
			name:    "executable deleted",
			data:    taskXML(true, true, installedExe),
			exists:  func(string) bool { return false },
			wantSub: "程序已不存在",
		},
		{
			name:    "no command",
			data:    taskXML(true, true, ""),
			exists:  func(string) bool { return true },
			wantSub: "没有可执行程序",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			task, err := parseWindowsTaskXML(tc.data)
			if err != nil {
				t.Fatal(err)
			}
			problem := windowsTaskProblem(task, tc.exists)
			if !strings.Contains(problem, tc.wantSub) {
				t.Fatalf("problem = %q, want contains %q", problem, tc.wantSub)
			}
		})
	}
}

func TestWindowsTaskProblemReadsUTF16TaskXML(t *testing.T) {
	units := utf16.Encode([]rune(string(taskXML(false, true, installedExe))))
	encoded := []byte{0xFF, 0xFE}
	for _, unit := range units {
		var buf [2]byte
		binary.LittleEndian.PutUint16(buf[:], unit)
		encoded = append(encoded, buf[:]...)
	}
	task, err := parseWindowsTaskXML(encoded)
	if err != nil {
		t.Fatal(err)
	}
	if problem := windowsTaskProblem(task, func(string) bool { return true }); problem == "" {
		t.Fatal("UTF-16 任务定义里的禁用状态也必须识别")
	}
}

// TestWindowsTaskProblemToleratesMissingOptionalFlags 覆盖旧版任务定义：
// 没有 <Settings><Enabled> 时按启用处理，不能误报成需要修复。
func TestWindowsTaskProblemToleratesMissingOptionalFlags(t *testing.T) {
	data := []byte(`<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4"><Triggers><TimeTrigger/></Triggers>
<Actions><Exec><Command>` + installedExe + `</Command></Exec></Actions></Task>`)
	task, err := parseWindowsTaskXML(data)
	if err != nil {
		t.Fatal(err)
	}
	if problem := windowsTaskProblem(task, func(string) bool { return true }); problem != "" {
		t.Fatalf("缺省启用状态不应报错，实际 %q", problem)
	}
}
