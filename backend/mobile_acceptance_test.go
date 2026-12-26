package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

// 공개 예제의 임시 복사본에서만 편집 요청을 처리한다.
func TestMobileAcceptance(t *testing.T) {
	if os.Getenv("FLOOKS_MOBILE_TEST") != "1" {
		t.Skip("run npm test in acceptance")
	}
	root, err := filepath.Abs("..")
	if err != nil {
		t.Fatal(err)
	}
	t.Chdir(t.TempDir())
	if err := os.CopyFS("config", os.DirFS(filepath.Join(root, "examples", "config"))); err != nil {
		t.Fatal(err)
	}
	t.Setenv("FLOOKS_API_TOKEN", "")
	t.Setenv("FLOOKS_DATASET_WRITE", "0")
	s := &Server{editor: true}
	server := httptest.NewServer(http.HandlerFunc(s.handle))
	defer server.Close()
	cmd := exec.CommandContext(t.Context(), "node", "mobile.mjs")
	cmd.Dir = filepath.Join(root, "acceptance")
	cmd.Env = append(os.Environ(), "FIXTURES="+server.URL)
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	if err := cmd.Run(); err != nil {
		t.Fatal(err)
	}
}
