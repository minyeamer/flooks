package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestValidateConfig(t *testing.T) {
	root := t.TempDir()
	write := func(name, content string) {
		t.Helper()
		path := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write("datasets/demo.sql", "SELECT @start_date AS day, @end_date AS stop, 1 AS amount")
	write("datasets/demo.json", `{"id":"demo","sql":"demo.sql","dateField":"day","dimensions":{"day":{"label":"Date","type":"date"}},"metrics":{"amount":{"label":"Amount","expression":"SUM(amount)"}}}`)
	const chart = `{"id":"card","type":"scorecard","dataset":"demo","metric":"amount"}`
	const dashboard = `{"id":"dash","canvas":{"width":800,"height":400},"timezone":"Asia/Seoul","defaultDateRange":"yesterday","panels":[{"chart":"card","width":200,"height":90}],"filters":[{"id":"date","field":"day","type":"multiSelect","scope":["card"],"width":140,"height":30}]}`
	const charts = "charts/cards.json"
	const dashboards = "dashboards/main.json"
	valid := map[string]string{charts: "[" + chart + "]", dashboards: dashboard}
	for path, content := range valid {
		write(path, content)
	}
	if _, err := load(root); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ path, find, replace, want string }{
		{charts, "amount", "missing", "metric"},
		{charts, chart, chart + "," + chart, "duplicate chart id"},
		{charts, `"metric"`, `"typo"`, "typo"},
		{dashboards, "200", "900", "panels[0]"},
		{dashboards, `"field":"day"`, `"field":"missing"`, "filters[0].field"},
		{dashboards, `["card"]`, `["missing"]`, "scope"},
	} {
		t.Run(tc.want, func(t *testing.T) {
			write(tc.path, strings.Replace(valid[tc.path], tc.find, tc.replace, 1))
			defer write(tc.path, valid[tc.path])
			_, err := load(root)
			if err == nil || !strings.Contains(err.Error(), tc.path) || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("unexpected diagnostic: %v", err)
			}
		})
	}
}
