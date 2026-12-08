package scheduler

import (
	"bytes"
	"encoding/binary"
	"encoding/xml"
	"fmt"
	"io"
	"strings"
	"time"
	"unicode/utf16"
)

// WindowsTaskXML renders a least-privilege per-user Task Scheduler definition
// with a single repeating trigger. StartWhenAvailable is enabled so a missed
// run catches up after sleep; battery restrictions are not used.
func WindowsTaskXML(spec Spec, now time.Time, userID string) ([]byte, error) {
	if !executableOK(spec.Executable) {
		return nil, fmt.Errorf("scheduler: invalid executable")
	}
	if spec.IntervalMinutes < 5 || spec.IntervalMinutes > 7*24*60 {
		return nil, fmt.Errorf("scheduler: invalid interval")
	}
	local := now.In(time.Local)
	start := local.Truncate(time.Minute)
	if start.Before(local) {
		start = start.Add(time.Minute)
	}
	esc := func(value string) string {
		var b bytes.Buffer
		_ = xml.EscapeText(&b, []byte(value))
		return b.String()
	}
	userLine := ""
	if userID != "" {
		userLine = "\n      <UserId>" + esc(userID) + "</UserId>"
	}
	xmlBody := fmt.Sprintf(`<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Author>QKA</Author>
    <Description>QKA built-in interval auto-run</Description>
  </RegistrationInfo>
  <Triggers>
    <TimeTrigger>
      <StartBoundary>%s</StartBoundary>
      <Enabled>true</Enabled>
      <Repetition>
        <Interval>PT%dM</Interval>
        <StopAtDurationEnd>false</StopAtDurationEnd>
      </Repetition>
    </TimeTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">%s
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <WakeToRun>true</WakeToRun>
    <ExecutionTimeLimit>PT1H</ExecutionTimeLimit>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd></IdleSettings>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>%s</Command>
      <Arguments>%s</Arguments>
    </Exec>
  </Actions>
</Task>
`, start.Format("2006-01-02T15:04:05"), spec.IntervalMinutes, userLine,
		esc(spec.Executable),
		esc("task-run --scheduled --config-dir "+quoteWindowsArgument(spec.ConfigDir)))
	return []byte(xmlBody), nil
}

// quoteWindowsArgument encodes one argument using the CommandLineToArgvW /
// MS C runtime rules. In particular, a trailing backslash must be doubled
// before the closing quote so it cannot escape that quote.
func quoteWindowsArgument(value string) string {
	if value != "" && !strings.ContainsAny(value, " \t\n\v\"") {
		return value
	}
	var out strings.Builder
	out.WriteByte('"')
	backslashes := 0
	for _, r := range value {
		switch r {
		case '\\':
			backslashes++
		case '"':
			out.WriteString(strings.Repeat(`\`, backslashes*2+1))
			out.WriteByte('"')
			backslashes = 0
		default:
			out.WriteString(strings.Repeat(`\`, backslashes))
			backslashes = 0
			out.WriteRune(r)
		}
	}
	out.WriteString(strings.Repeat(`\`, backslashes*2))
	out.WriteByte('"')
	return out.String()
}

// windowsTaskXML is the subset of a Task Scheduler definition Status reads to
// decide whether the installed task can still run.
type windowsTaskXML struct {
	Triggers struct {
		TimeTrigger struct {
			Enabled *bool `xml:"Enabled"`
		} `xml:"TimeTrigger"`
	} `xml:"Triggers"`
	Settings struct {
		Enabled *bool `xml:"Enabled"`
	} `xml:"Settings"`
	Actions struct {
		Exec struct {
			Command string `xml:"Command"`
		} `xml:"Exec"`
	} `xml:"Actions"`
}

func parseWindowsTaskXML(data []byte) (windowsTaskXML, error) {
	var task windowsTaskXML
	decoder := xml.NewDecoder(bytes.NewReader(decodeScheduledTaskXML(data)))
	// 数据已在上一步转成 UTF-8；XML 声明里仍写着 UTF-16，直接放行。
	decoder.CharsetReader = func(_ string, input io.Reader) (io.Reader, error) {
		return input, nil
	}
	err := decoder.Decode(&task)
	return task, err
}

// windowsTaskProblem reports why an installed Task Scheduler entry cannot run
// the current executable. Unlike launchd, Windows does not keep a stale
// signature requirement after an in-place update; the silent failures here are
// a disabled task/trigger or a deleted executable.
//
// It deliberately does not compare the task's command with the running
// executable: `qka tray` may be started from a downloaded copy, and rewriting
// the task to that path would hijack the installed one.
func windowsTaskProblem(task windowsTaskXML, exists func(string) bool) string {
	if task.Settings.Enabled != nil && !*task.Settings.Enabled {
		return "系统任务已被禁用，请点「修复」重新启用"
	}
	if task.Triggers.TimeTrigger.Enabled != nil && !*task.Triggers.TimeTrigger.Enabled {
		return "系统任务的定时触发器已被禁用，请点「修复」重新安装"
	}
	command := strings.Trim(strings.TrimSpace(task.Actions.Exec.Command), `"`)
	if command == "" {
		return "系统任务没有可执行程序，请点「修复」重新安装"
	}
	if exists != nil && !exists(command) {
		return "系统任务指向的程序已不存在（可能被移动或卸载），请点「修复」重新安装"
	}
	return ""
}

// decodeScheduledTaskXML 把 schtasks 的 UTF-16LE（BOM）或 UTF-8 BOM 输出转成
// 无 BOM 的 UTF-8；其它编码原样返回，交给 xml.Unmarshal 失败后保守跳过。
func decodeScheduledTaskXML(data []byte) []byte {
	if len(data) >= 2 && data[0] == 0xFF && data[1] == 0xFE {
		units := make([]uint16, 0, (len(data)-2)/2)
		for i := 2; i+1 < len(data); i += 2 {
			units = append(units, binary.LittleEndian.Uint16(data[i:i+2]))
		}
		return []byte(string(utf16.Decode(units)))
	}
	if len(data) >= 3 && data[0] == 0xEF && data[1] == 0xBB && data[2] == 0xBF {
		return data[3:]
	}
	return data
}
