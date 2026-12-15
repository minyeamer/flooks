package main

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

func TestInspect(t *testing.T) {
	cfg := propertyConfig()
	d := cfg.Datasets["sales"]
	d.source = "SELECT 'private' AS token, @start_date AS order_date, @end_date AS last_date"
	m := d.Metrics["payment_amount"]
	m.Expression = "SUM(IF(token='private',1,0))"
	d.Metrics["payment_amount"] = m
	cfg.Datasets[d.Id] = d
	a := Chart{Id: "card", Dataset: d.Id, Type: "scorecard", Metric: "payment_amount"}
	cfg.Charts[a.Id] = a
	r := Request{Dashboard: "demo", Charts: []string{a.Id}, DateRange: Range{"2026-01-01", "2026-01-01"}}
	s := Server{}
	ctx := context.Background()
	out, err := s.inspect(ctx, cfg, r, false)
	data, _ := json.Marshal(out)
	if err != nil || strings.Contains(string(data), "private") || strings.Contains(string(data), "2026") || out["execution"] != nil || !strings.Contains(string(data), "DATE") {
		t.Fatal(err, string(data))
	}
	q := cfg.build(r, []Chart{a}, nil)
	if !strings.Contains(q.SQL, m.Expression) {
		t.Fatal("inspection changed original query")
	}
	key, _ := json.Marshal(q)
	_, err = s.store.cache.get(ctx, key, false, func(context.Context) ([]Row, error) { return []Row{{"internal": true}}, nil })
	if err != nil {
		t.Fatal(err)
	}
	out, err = s.inspect(ctx, cfg, r, true)
	data, _ = json.Marshal(out)
	if err != nil || out["execution"].(execution).Rows != 1 || strings.Contains(string(data), "internal") {
		t.Fatal(err, string(data))
	}
}
