package main

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func resourceFixture(t *testing.T) (string, string, string, string) {
	t.Chdir(t.TempDir())
	t.Setenv("FLOOKS_API_TOKEN", "test-only")
	t.Setenv("FLOOKS_DATASET_WRITE", "0")
	for _, dir := range []string{"charts", "dashboards", "datasets"} {
		if err := os.MkdirAll("config/"+dir, 0700); err != nil {
			t.Fatal(err)
		}
	}
	const cfg = `{"id":"d","sql":"d.sql","dateField":"day","dimensions":{"day":{"type":"date","label":"Day"}},"metrics":{"amount":{"label":"Amount","expression":"SUM(amount)"}}}`
	const sql = "SELECT @start_date AS day, @end_date AS stop, 1 AS amount"
	const chart = `{"id":"c","type":"scorecard","dataset":"d","metric":"amount","style":{"padding":3,"color":"red"}}`
	const board = `{"id":"b","timezone":"UTC","defaultDateRange":"yesterday","canvas":{"width":800,"height":400},"panels":[{"chart":"c","width":180,"height":60}]}`
	for k, v := range map[string]string{"datasets/d.json": cfg, "datasets/d.sql": sql, "charts/set.json": "[" + chart + "," + strings.Replace(chart, `"c"`, `"sibling"`, 1) + "]", "dashboards/example.json": board} {
		if err := os.WriteFile("config/"+k, []byte(v), 0600); err != nil {
			t.Fatal(err)
		}
	}
	return cfg, sql, chart, board
}

func TestResources(t *testing.T) {
	cfg, sql, chart, board := resourceFixture(t)
	s := &Server{}
	auth := "Bearer test-only"
	match := ""
	call := func(method, path, body string, status int) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, "http://localhost/api/v1/"+path, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Authorization", auth)
		r.Header.Set("If-Match", match)
		w := httptest.NewRecorder()
		s.handle(w, r)
		if w.Code != status || !json.Valid(w.Body.Bytes()) {
			t.Fatalf("%s %s: got %d want %d %s", method, path, w.Code, status, w.Body.String())
		}
		return w
	}
	call("GET", "openapi.json", "", 200)
	call("GET", "dashboards/b?view=render", "", 200)
	call("PATCH", "charts/c", "{}", 403)
	s.editor = true
	call("GET", "dashboards/b?view=edit", "", 200)
	call("GET", "charts", "", 200)
	call("GET", "dashboards", "", 200)
	call("PATCH", "datasets/d", "{}", 403)
	t.Setenv("FLOOKS_DATASET_WRITE", "1")
	auth = ""
	if strings.Contains(call("GET", "datasets", "", 200).Body.String(), "SUM(") {
		t.Fatal("leaked expression")
	}
	call("PATCH", "charts/c", "{}", 403)
	auth = "Bearer invalid"
	call("GET", "datasets", "", 401)
	auth = "Bearer test-only"
	match = call("GET", "charts/c", "", 200).Header().Get("ETag")
	if match == "" {
		t.Fatal("missing revision")
	}
	call("PATCH", "charts/c", `{"style":{"padding":8}}`, 200)
	call("PATCH", "charts/c", "{}", 409)
	match = ""
	c, err := load("config")
	if err != nil || c.Charts["c"].Style.Color != "red" || *c.Charts["c"].Style.Padding != 8 || len(c.Charts) != 2 {
		t.Fatal("merge lost fields", err)
	}
	call("DELETE", "charts/c", "", 400)
	call("DELETE", "datasets/d", "", 400)
	call("POST", "charts", chart, 409)
	call("POST", "charts", strings.Replace(chart, `"c"`, `"../../invalid"`, 1), 400)
	call("PATCH", "charts/c", `{"id":"new"}`, 400)
	call("POST", "charts?dryRun=true", strings.Replace(chart, `"c"`, `"dry"`, 1), 200)
	call("GET", "charts/dry", "", 404)
	const bundle = `{"operations":[{"action":"create","resource":"chart","data":{"id":"added","dataset":"d","metric":"amount","type":"scorecard"}},{"action":"addPanel","dashboard":"b","data":{"chart":"added","width":120,"height":40}}]}`
	call("POST", "validate", bundle, 200)
	call("POST", "batch", strings.Replace(bundle, "120", "990", 1), 400)
	call("GET", "charts/added", "", 404)
	call("POST", "batch", bundle, 200)
	call("GET", "charts/added", "", 200)
	call("PATCH", "dashboards/b", `{"panels":[{"chart":"c","width":90,"height":60}]}`, 200)
	call("DELETE", "charts/added", "", 200)
	call("POST", "dashboards", strings.Replace(board, `"b"`, `"second"`, 1), 201)
	call("DELETE", "dashboards/second", "", 200)
	call("GET", "dashboards/second", "", 404)
	another := strings.Replace(strings.Replace(cfg, `"d"`, `"another"`, 1), `"sql":"d.sql"`, `"sqlText":"`+sql+`"`, 1)
	call("POST", "datasets", another, 201)
	call("PATCH", "datasets/another", `{"name":"Demo"}`, 200)
	call("GET", "datasets/another", "", 200)
	call("DELETE", "datasets/another", "", 200)
	call("GET", "datasets/another", "", 404)
	const empty = `{"id":"empty","timezone":"UTC","defaultDateRange":"yesterday","canvas":{"width":800,"height":400},"panels":[]}`
	call("POST", "dashboards", empty, 201)
	edit := call("GET", "dashboards/empty?view=edit", "", 200)
	if !strings.Contains(edit.Body.String(), `"sibling"`) || edit.Header().Get("X-Flooks-Editor") != "enabled" {
		t.Fatal("missing chart catalog or editor mode")
	}
	call("PATCH", "dashboards/empty", `{"filters":[{"id":"day","field":"day","type":"multiSelect","width":100,"height":40}]}`, 400)
	call("POST", "batch", `{"operations":[{"action":"addPanel","dashboard":"empty","data":{"chart":"c","width":100,"height":50}}]}`, 200)
	call("PATCH", "dashboards/empty", `{"canvas":{"width":90}}`, 400)
	call("PATCH", "dashboards/empty", `{"panels":[{"chart":"c","width":100,"height":50,"group":"pair","locked":true}],"texts":[{"text":"label","width":50,"height":30,"group":"pair","locked":true}]}`, 200)
	rendered := call("GET", "dashboards/empty?view=render", "", 200).Body.String()
	if strings.Count(rendered, `"group":"pair"`) != 2 || strings.Count(rendered, `"locked":true`) != 2 {
		t.Fatal("missing group or lock metadata")
	}
	call("PATCH", "dashboards/empty", `{"panels":[{"chart":"c","width":100,"height":50,"locked":"yes"}]}`, 400)
	call("PATCH", "dashboards/empty", `{"panels":[]}`, 200)
	call("DELETE", "dashboards/empty", "", 200)
	call("DELETE", "dashboards/b", "", 400)
}
