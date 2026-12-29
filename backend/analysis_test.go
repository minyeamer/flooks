package main

import (
	"context"
	"encoding/json"
	"slices"
	"testing"
)

func TestContributionMetrics(t *testing.T) {
	ds := Dataset{Metrics: map[string]Field{
		"sales":  {Expression: "SUM(amount)"},
		"units":  {Expression: "sum(units)"},
		"rate":   {Expression: "SUM(rate)", Format: "percent"},
		"unique": {Expression: "SUM(DISTINCT amount)"},
		"avg":    {Expression: "AVG(amount)"},
	}}
	cfg := &Config{Datasets: map[string]Dataset{"example": ds}}
	got := additiveMetrics(cfg, map[string]Chart{"table": {Dataset: "example", Type: "table", Metrics: []string{"sales", "units", "rate", "unique", "avg"}}})
	if !slices.Equal(got["table"], []string{"sales", "units"}) {
		t.Fatal(got)
	}
}

func TestQueryReportsCacheSource(t *testing.T) {
	cfg := propertyConfig()
	a := Chart{Id: "card", Dataset: "sales", Type: "scorecard", Metric: "payment_amount"}
	cfg.Charts[a.Id] = a
	r := Request{Dashboard: "demo", Charts: []string{a.Id}, DateRange: Range{"2024-01-01", "2024-01-01"}}
	s := Server{}
	ctx := context.Background()
	key, _ := json.Marshal(cfg.build(r, []Chart{a}, nil))
	_, err := s.store.cache.get(ctx, key, false, func(context.Context) ([]Row, error) {
		return []Row{{"is_current": true, "card": 0, "_flooks_day": "2023-12-31", "_flooks_count": 1}}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	v := s.query(ctx, cfg, r)["card"].(Row)
	if v["source"] != "Flooks cache / shared" || v["receivedAt"] == nil || v["value"] != float64(0) || v["quality"].(quality).ReportDate != "2023-12-31" {
		t.Fatal(v)
	}
}
