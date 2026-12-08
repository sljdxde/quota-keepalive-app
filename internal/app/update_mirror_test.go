package app

import (
	"slices"
	"testing"

	"qka/internal/selfupdate"
	"qka/internal/settings"
)

func TestApplyUpdateMirrorFollowsSetting(t *testing.T) {
	svc := selfupdate.New("0.1.70", t.TempDir())
	st := settings.Default()
	applyUpdateMirror(svc, st)
	if svc.MirrorPrefix != "" || !slices.Equal(svc.MirrorPrefixes, selfupdate.DomesticMirrorPrefixes()) {
		t.Fatalf("默认应开启多个国内镜像: prefix=%q prefixes=%v", svc.MirrorPrefix, svc.MirrorPrefixes)
	}
	if err := st.Set("update_domestic_mirror", false); err != nil {
		t.Fatal(err)
	}
	applyUpdateMirror(svc, st)
	if svc.MirrorPrefix != "" || len(svc.MirrorPrefixes) != 0 {
		t.Fatalf("关闭后镜像前缀 = %q / %v", svc.MirrorPrefix, svc.MirrorPrefixes)
	}
	if err := st.Set("update_domestic_mirror", true); err != nil {
		t.Fatal(err)
	}
	applyUpdateMirror(svc, st)
	if svc.MirrorPrefix != "" || !slices.Equal(svc.MirrorPrefixes, selfupdate.DomesticMirrorPrefixes()) {
		t.Fatalf("重新开启后镜像前缀 = %q / %v", svc.MirrorPrefix, svc.MirrorPrefixes)
	}
}
