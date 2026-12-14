package main

import (
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSnapshotParameters(t *testing.T) {
	sql := "SELECT @start_date AS day, @batch AS code, '@end_date' AS note -- @skip"
	input := previewInput{SQL: sql, Dates: Range{Start: "2026-01-01"}, Parameters: map[string]int64{"batch": 3}}
	q, err := input.query()
	if err != nil || len(q.Params) != 2 || q.Params[1].Value != int64(3) || !strings.HasSuffix(q.SQL, "LIMIT 50") {
		t.Fatal(q, err)
	}
	d := Dataset{source: sql, Parameters: input.Parameters, Metrics: map[string]Field{"total": {Expression: "COUNT(*)"}}}
	c := Config{Datasets: map[string]Dataset{"test": d}}
	q = c.build(Request{DateRange: Range{"2026-01-01", "2026-01-07"}}, []Chart{{Dataset: "test", Type: "scorecard", Metric: "total", Id: "card"}}, nil)
	if len(q.Params) != 2 || fmt.Sprint(q.Params[0].Value) != "2026-01-01" || !strings.Contains(q.SQL, "TRUE AS is_current") {
		t.Fatal(q)
	}
	for _, sql := range []string{"SELECT @batch", "SELECT @start_date", "SELECT @start_date,@batch,@missing", "SELECT @start_date,@end_date,@batch"} {
		input.SQL = sql
		if _, err := input.query(); err == nil {
			t.Fatal(sql)
		}
	}
}

func TestPreviewAuthorization(t *testing.T) {
	t.Setenv("FLOOKS_API_TOKEN", "test")
	t.Setenv("FLOOKS_DATASET_WRITE", "1")
	s := Server{editor: true}
	for method, path := range map[string]string{"POST": "dataset-preview", "GET": "datasets/demo?view=edit"} {
		r := httptest.NewRequest(method, "http://localhost/api/v1/"+path, strings.NewReader("{}"))
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		s.handle(w, r)
		if w.Code != 403 {
			t.Fatal(w.Code)
		}
	}
}
