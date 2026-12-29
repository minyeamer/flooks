package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestDBTSync(t *testing.T) {
	if os.Getenv("FLOOKS_DBT_TEST") != "1" {
		t.Skip("set FLOOKS_DBT_TEST=1 with Node.js 22.6+")
	}
	script, err := filepath.Abs("../frontend/dbt-sync.mjs")
	if err != nil {
		t.Fatal(err)
	}
	cfg, _, _, _ := resourceFixture(t)
	cfg = strings.Replace(cfg, `"id":"d"`, `"id":"d","dbtModel":"model.example.d","description":"Manual"`, 1)
	cfg = strings.Replace(cfg, `"label":"Day"`, `"label":"Day","description":"Local","dbtColumn":"ordered_at"`, 1)
	if err = os.WriteFile("config/datasets/d.json", []byte(cfg), 0600); err != nil {
		t.Fatal(err)
	}
	s := &Server{editor: true}
	server := httptest.NewServer(http.HandlerFunc(s.handle))
	defer server.Close()
	t.Setenv("FLOOKS_PORT", strings.TrimPrefix(server.URL, "http://127.0.0.1:"))
	t.Setenv("FLOOKS_DATASET_WRITE", "1")
	run := func(at time.Time, wantError bool, args ...string) string {
		t.Helper()
		manifest := Row{"metadata": Row{"generated_at": at}, "nodes": Row{"model.example.d": Row{
			"unique_id": "model.example.d", "raw_code": "secret_sql", "description": "Model", "columns": Row{"ordered_at": Row{"description": "Order date", "data_type": "DATE"}}}}}
		if err := os.WriteFile("manifest.json", pretty(manifest), 0600); err != nil {
			t.Fatal(err)
		}
		cmd := exec.CommandContext(t.Context(), "node", append([]string{"--experimental-strip-types", script, "manifest.json"}, args...)...)
		out, err := cmd.CombinedOutput()
		if (err != nil) != wantError || strings.Contains(string(out), "secret_sql") || strings.Contains(string(out), "SUM(") {
			t.Fatalf("%v %s", err, out)
		}
		return string(out)
	}
	now := time.Now().UTC()
	preview := run(now, false)
	if !strings.Contains(preview, `"status": "missing"`) || !strings.Contains(preview, `"chart": "c"`) || !strings.Contains(preview, `"b"`) {
		t.Fatal(preview)
	}
	run(now.Add(-48*time.Hour), true, "--apply")
	if _, err := os.Stat("config/" + historyDir); !os.IsNotExist(err) {
		t.Fatal("preview or stale input mutated configuration")
	}
	run(now, false, "--apply")
	if out := run(now, false, "--apply"); !strings.Contains(out, `"saved": 0`) {
		t.Fatal(out)
	}
	v, err := versions("config", "dataset", "d", "")
	if err != nil || len(v) != 1 {
		t.Fatal("expected one change", err, len(v))
	}
	var d Dataset
	data, _ := os.ReadFile("config/datasets/d.json")
	if json.Unmarshal(data, &d) != nil || d.Description != "Manual" || d.Dimensions["day"].Description != "Local" || d.Dimensions["day"].DbtDescription != "Order date" || d.Dimensions["day"].DbtType != "DATE" || d.Metrics["amount"].Expression != "SUM(amount)" {
		t.Fatal("unexpected sync result", string(data))
	}
}
