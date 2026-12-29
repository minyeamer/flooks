package main

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestHistory(t *testing.T) {
	resourceFixture(t)
	t.Setenv("FLOOKS_DATASET_WRITE", "1")
	s := &Server{editor: true}
	token := "Bearer test-only"
	call := func(method, path, body string, status int) string {
		t.Helper()
		r := httptest.NewRequest(method, "http://localhost/api/v1/"+path, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Authorization", token)
		r.Header.Set("Origin", "http://localhost")
		w := httptest.NewRecorder()
		s.handle(w, r)
		if w.Code != status {
			t.Fatalf("%s: want %d got %d %s", path, status, w.Code, w.Body.String())
		}
		return w.Body.String()
	}
	get := func(kind, id string) (version, string) {
		t.Helper()
		var h struct {
			Versions []version
			Revision string
		}
		raw := call("GET", kind+"s/"+id+"?view=history", "", 200)
		if json.Unmarshal([]byte(raw), &h) != nil || len(h.Versions) == 0 {
			t.Fatal(raw)
		}
		v := h.Versions[0]
		body := string(pretty(Row{"revision": h.Revision, "operations": []operation{{Resource: kind, ID: id, Action: "restore", Data: pretty(Row{"version": v.ID})}}}))
		return v, body
	}
	call("POST", "batch", `{"operations":[{"action":"patch","resource":"dashboard","id":"b","data":{"panels":[{"chart":"c","id":"card","width":180,"height":60}],"mobileLayout":{"version":1,"gap":10,"sections":[{"title":"Summary","rows":[[{"ref":"period:primary"}]]}]}}},{"action":"patch","resource":"dataset","id":"d","data":{"metrics":{"amount":{"description":"Revenue"}}}}]}`, 200)
	board, stale := get("dashboard", "b")
	ds, restore := get("dataset", "d")
	if board.ID != ds.ID || ds.Actor != "API 토큰" || ds.At.IsZero() {
		t.Fatal("missing grouped history")
	}
	token = ""
	raw := call("GET", "datasets/d?view=history", "", 200)
	for _, secret := range []string{"SUM(", "SELECT", "d.sql", "sqlText", "expression"} {
		if strings.Contains(raw, secret) {
			t.Fatal("leaked " + secret)
		}
	}
	if !strings.Contains(raw, "chart/c") || !strings.Contains(raw, "dashboard/b") {
		t.Fatal("missing impact")
	}
	token = "Bearer test-only"
	call("POST", "batch", restore, 200)
	if strings.Contains(call("GET", "datasets/d", "", 200), "Revenue") {
		t.Fatal("field not restored")
	}
	call("POST", "batch", stale, 409)
	_, fresh := get("dashboard", "b")
	call("POST", "validate", fresh, 200)
	if !strings.Contains(call("GET", "dashboards/b", "", 200), "mobileLayout") {
		t.Fatal("dry run wrote files")
	}
	call("POST", "batch", fresh, 200)
	if strings.Contains(call("GET", "dashboards/b", "", 200), "mobileLayout") {
		t.Fatal("mobile layout not restored")
	}
	v, undo := get("dashboard", "b")
	if v.RestoredFrom != board.ID {
		t.Fatal("missing restore source")
	}
	call("POST", "batch", undo, 200)
	if !strings.Contains(call("GET", "dashboards/b", "", 200), "mobileLayout") {
		t.Fatal("undo failed")
	}
	call("PATCH", "charts/c", `{"style":{"padding":8}}`, 200)
	call("PATCH", "charts/sibling", `{"style":{"padding":9}}`, 200)
	_, restore = get("chart", "c")
	call("POST", "batch", restore, 200)
	if !strings.Contains(call("GET", "charts/sibling", "", 200), `"padding":9`) {
		t.Fatal("overwrote sibling")
	}
	call("PATCH", "datasets/d", `{"sqlText":"SELECT @start_date AS day, @end_date AS stop, 2 AS amount"}`, 200)
	_, restore = get("dataset", "d")
	token = ""
	call("POST", "batch", restore, 403)
	token = "Bearer test-only"
	call("POST", "batch", restore, 200)
	if !strings.Contains(call("GET", "datasets/d?view=edit", "", 200), "1 AS amount") {
		t.Fatal("sql not restored")
	}
	call("PATCH", "datasets/d", `{"metrics":{"new_metric":{"label":"New","expression":"SUM(amount)"}}}`, 200)
	call("PATCH", "charts/c", `{"metric":"new_metric"}`, 200)
	_, restore = get("dataset", "d")
	if !strings.Contains(call("POST", "batch", restore, 400), "chart/c") {
		t.Fatal("missing dependency")
	}
	if !strings.Contains(call("GET", "datasets/d", "", 200), "new_metric") {
		t.Fatal("broken restore persisted")
	}
}

func TestHistoryWriteFailure(t *testing.T) {
	resourceFixture(t)
	_, rev, _ := snapshot("config")
	if err := os.WriteFile("config/"+historyDir, []byte("blocked"), 0600); err != nil {
		t.Fatal(err)
	}
	if saveFiles("config", rev, files{"charts/set.json": []byte("[]")}, "test", "") == nil {
		t.Fatal("missing history should abort save")
	}
	if _, next, _ := snapshot("config"); next != rev {
		t.Fatal("partial save")
	}
}

func TestHistoryMetadataScope(t *testing.T) {
	resourceFixture(t)
	all, _, err := snapshot("config")
	if err != nil {
		t.Fatal(err)
	}
	cfg, err := all.validate()
	if err != nil {
		t.Fatal(err)
	}
	prior, err := all.currentState("dataset", "d")
	if err != nil {
		t.Fatal(err)
	}
	now, _ := all.currentState("dataset", "d")
	metric := now["metrics"].(map[string]any)["amount"].(map[string]any)
	metric["description"] = "Edited"
	op, reason := restoreOperation(cfg, "dataset", "d", now, prior, false)
	if reason != "" || !datasetLabels(cfg, op) || strings.Contains(string(op.Data), "expression") || !strings.Contains(string(op.Data), `"description": null`) {
		t.Fatalf("unsafe patch %s %s", reason, op.Data)
	}
	metric["expression"] = "SUM(other)"
	if _, reason = restoreOperation(cfg, "dataset", "d", now, prior, false); reason == "" {
		t.Fatal("restored restricted field")
	}
}

func TestHistoryRecovery(t *testing.T) {
	resourceFixture(t)
	name := historyDir + "/chart.c.123-ABC.json"
	if err := os.Mkdir("config/"+historyDir, 0700); err != nil {
		t.Fatal(err)
	}
	for path, data := range (files{name: []byte("{}"), journal: pretty(files{name: nil})}) {
		if err := os.WriteFile("config/"+path, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := recoverSave("config"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat("config/" + name); !os.IsNotExist(err) {
		t.Fatal("failed save left a version")
	}
}
