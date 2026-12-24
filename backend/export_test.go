package main

import (
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestExportPolicy(t *testing.T) {
	c := &Config{Dashboards: map[string]Dashboard{"sales": {Panels: []Panel{{Chart: "a"}}}}}
	for _, tc := range []struct {
		policy, role, chart   string
		rows, columns, status int
	}{
		{"view", "view", "a", 250000, 8, 200},
		{"view", "", "a", 1, 1, 403},
		{"view", "edit", "b", 1, 1, 403},
		{"edit", "view", "a", 2, 1, 403},
		{"edit", "edit", "a", 2, 1, 200},
		{"off", "edit", "a", 2, 1, 403},
		{"view", "view", "a", 250001, 1, 400},
		{"view", "view", "a", 250000, 9, 400},
	} {
		t.Setenv("FLOOKS_CSV_EXPORT", tc.policy)
		g := grants{}
		if tc.role != "" {
			g["sales"] = tc.role
		}
		body := fmt.Sprintf(`{"dashboard":"sales","chart":%q,"format":"excel","rows":%d,"columns":%d}`, tc.chart, tc.rows, tc.columns)
		w := httptest.NewRecorder()
		authorizeExport(w, httptest.NewRequest("POST", "/api/v1/exports", strings.NewReader(body)), g.visible(c), g)
		if w.Code != tc.status {
			t.Errorf("%+v: got %d", tc, w.Code)
		}
	}
}
