package main

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestEditor(t *testing.T) {
	t.Chdir(t.TempDir())
	for _, k := range []string{"datasets", "charts", "dashboards"} {
		if err := os.MkdirAll("config/"+k, 0700); err != nil {
			t.Fatal(err)
		}
	}
	write := func(k, b string) {
		t.Helper()
		if err := os.WriteFile("config/"+k, []byte(b), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write("datasets/d.sql", "SELECT @start_date AS day, @end_date AS stop, 1 AS amount")
	write("datasets/d.json", `{"id":"d","sql":"d.sql","dateField":"day","dimensions":{"day":{"label":"Date","type":"date"}},"metrics":{"amount":{"label":"Amount","expression":"SUM(amount)"}}}`)
	const card = `{"id":"card","type":"scorecard","dataset":"d","metric":"amount","columnStyles":{"amount":{"format":"man","zero":"","decimals":0,"rules":[{"operator":"empty","value":"","color":"#abcdef"}]}}}`
	const path = "dashboards/main.json"
	const dashboard = `{"id":"dash","canvas":{"width":800,"height":400},"timezone":"Asia/Seoul","defaultDateRange":"yesterday","panels":[{"chart":"card","width":200,"height":90}]}`
	write(path, dashboard)
	write("charts/set.json", "["+card+","+strings.Replace(card, "card", "other", 1)+"]")
	s := &Server{}
	request := func(method, origin string, v any, want int) []byte {
		t.Helper()
		h := httptest.NewRequest(method, "http://localhost/api/editor/dashboards/dash", bytes.NewReader(pretty(v)))
		h.Header.Set("Content-Type", "application/json")
		h.Header.Set("Origin", origin)
		w := httptest.NewRecorder()
		s.handle(w, h)
		if w.Code != want {
			t.Fatalf("got %d: %s", w.Code, w.Body.String())
		}
		return w.Body.Bytes()
	}
	const local = "http://localhost"
	request("GET", local, nil, 404)
	s.editor = true
	var res struct{ Document draft }
	b := request("GET", local, nil, 200)
	if json.Unmarshal(b, &res) != nil || bytes.Contains(b, []byte("SUM(")) {
		t.Fatal("unexpected document")
	}
	doc := res.Document
	request("PUT", "https://example.org", doc, 403)
	request("PUT", "", doc, 403)
	doc.Dashboard = bytes.Replace(doc.Dashboard, []byte("200"), []byte("999"), 1)
	request("PUT", local, doc, 400)
	doc.Dashboard = json.RawMessage(strings.Replace(dashboard, "200", "201", 1))
	doc.Charts["other"] = json.RawMessage(strings.Replace(card, "card", "other", 1))
	request("PUT", local, doc, 400)
	delete(doc.Charts, "other")
	doc.Dashboard = bytes.Replace(doc.Dashboard, []byte("card"), []byte("copy"), 1)
	doc.Charts = map[string]json.RawMessage{"copy": json.RawMessage(strings.Replace(card, "card", "copy", 1))}
	request("PUT", local, doc, 200)
	request("PUT", local, doc, 409)
	c, err := load("config")
	if err != nil || len(c.Charts) != 3 || c.Dashboards["dash"].Panels[0].Width != 201 {
		t.Fatal(err)
	}
	saved := c.Charts["copy"].ColumnStyles["amount"]
	if saved.Format != "man" || saved.Zero == nil || *saved.Zero != "" || saved.Decimals == nil || *saved.Decimals != 0 || len(saved.Rules) != 1 {
		t.Fatal("lost saved style")
	}
	after, _ := os.ReadFile("config/" + path)
	if bytes.Contains(after, []byte("datePicker")) {
		t.Fatal("wrote implicit default")
	}
	write(journal, string(pretty(files{path: []byte(dashboard), additions: nil})))
	write(path, "{")
	c, msg := s.reload()
	if msg != "" || len(c.Charts) != 2 || c.Dashboards["dash"].Panels[0].Width != 200 {
		t.Fatal("rollback failed", msg)
	}
	if err = os.Symlink("set.json", "config/charts/alias.json"); err != nil {
		t.Fatal(err)
	}
	request("GET", local, nil, 500)
}
