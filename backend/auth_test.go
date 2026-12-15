package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAccountBoundary(t *testing.T) {
	a := &accounts{key: "test"}
	if address(" Demo@Localhost ") != "demo@localhost" || address("Alias <a@localhost>") != "" || address("a@localhost\r\nBcc: b@localhost") != "" {
		t.Fatal("invalid address normalization")
	}
	if string(a.hash("a@localhost", "00000000")) == string(a.hash("b@localhost", "00000000")) {
		t.Fatal("codes must be bound to an address")
	}
	handler := a.wrap(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { t.Fatal("unexpected access") }))
	for _, tc := range []struct {
		method, path, origin string
		status               int
	}{
		{"GET", "/api/v1/auth/session", "", 200},
		{"GET", "/api/v1/health", "", 200},
		{"GET", "/api/v1/dashboards", "", 401},
		{"GET", "/api/charts", "", 401},
		{"POST", "/api/v1/query", "http://localhost", 401},
		{"POST", "/api/v1/auth/code", "http://other.test", 403},
		{"POST", "/api/v1/auth/users", "http://localhost", 401},
		{"POST", "/api/v1/auth/tokens", "http://localhost", 401},
	} {
		r := httptest.NewRequest(tc.method, "http://localhost"+tc.path, strings.NewReader("{}"))
		r.Header.Set("Origin", tc.origin)
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != tc.status {
			t.Errorf("%s: got %d, want %d", tc.path, w.Code, tc.status)
		}
	}
}

func TestViewerCannotEdit(t *testing.T) {
	t.Setenv("FLOOKS_DATASET_WRITE", "1")
	s := Server{editor: true}
	for _, path := range []string{"v1/batch", "v1/validate", "v1/dataset-preview", "v1/dashboards/demo?view=edit", "editor/dashboards/demo"} {
		method := "POST"
		if strings.Contains(path, "?") {
			method = "GET"
		}
		r := httptest.NewRequest(method, "http://localhost/api/"+path, nil)
		r.Header.Set("Origin", "http://localhost")
		r.Header.Set("Authorization", "Bearer test")
		r = r.WithContext(context.WithValue(r.Context(), accountKey{}, identity{Email: "demo@localhost", Role: "viewer", pat: true}))
		w := httptest.NewRecorder()
		s.handle(w, r)
		if w.Code != 403 && w.Code != 404 {
			t.Errorf("%s: unexpected status %d", path, w.Code)
		}
	}
}
