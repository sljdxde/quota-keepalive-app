package gui

import (
	"strings"
	"testing"
)

func TestWebViewsReleaseHiddenResources(t *testing.T) {
	tests := []struct {
		name string
		file string
		want []string
	}{
		{
			name: "main window",
			file: "frontend/main.html",
			want: []string{"MAIN_PET_VIEWER_RELEASE_MS", "scheduleMainPetViewerRelease", "mainPetViewer.dispose()"},
		},
		{
			name: "menu panel",
			file: "frontend/assets/panel.js",
			want: []string{
				"PET_VIEWER_RELEASE_MS", "schedulePetViewerRelease", "petViewer.dispose()",
				"PANEL_SPEED_RELEASE_MS", "PANEL_CHECKIN_RELEASE_MS",
			},
		},
		{
			name: "windows pet mini",
			file: "frontend/petmini.html",
			want: []string{"VIEWER_RELEASE_MS", "scheduleViewerRelease", "viewer.dispose()", "if (!miniVisible)"},
		},
		{
			name: "three renderer",
			file: "frontend/assets/pokemon-3d.js",
			want: []string{"renderer.forceContextLoss()", "renderer.dispose()"},
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			data, err := frontendFS.ReadFile(tc.file)
			if err != nil {
				t.Fatal(err)
			}
			text := string(data)
			for _, want := range tc.want {
				if !strings.Contains(text, want) {
					t.Errorf("%s 缺少 %q", tc.file, want)
				}
			}
		})
	}
}
