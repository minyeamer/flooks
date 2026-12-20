package main

import (
	"fmt"
	"strings"
	"testing"
)

func TestScorecardComparison(t *testing.T) {
	d := Dataset{DateField: "day", source: "SELECT @START_DATE, @end_date, '@start_date' -- @end_date", Metrics: map[string]Field{"amount": {Expression: "SUM(amount)"}}}
	c := Config{Datasets: map[string]Dataset{"ds": d}, Dashboards: map[string]Dashboard{"demo": {Filters: []Filter{{Id: "dates", Dataset: "ds", Field: "day", Operator: "in"}}}}}
	a := Chart{Id: "total", Type: "scorecard", Dataset: "ds", Metric: "amount"}
	r := Request{Dashboard: "demo", DateRange: Range{"2024-03-01", "2024-03-14"}, Filters: map[string][]string{"dates": {"2024-03-07"}}}
	for _, bad := range []string{"invalid", "2024-02-30", "2024-03-01", "2024-03-02"} {
		r.CompareStart = bad
		if r.validate(&c) == nil {
			t.Fatal(bad)
		}
	}
	r.CompareStart = "2024-02-23"
	if err := r.validate(&c); err != nil {
		t.Fatal(err)
	}
	q := c.build(r, []Chart{a}, nil)
	if !strings.Contains(q.SQL, "UNION ALL SELECT FALSE AS is_current") || !strings.Contains(q.SQL, "SELECT @p2, @p3, '@start_date' -- @end_date") || strings.Contains(q.SQL, "2024-") {
		t.Fatal(q)
	}
	for i, want := range []string{"2024-03-01", "2024-03-14", "2024-02-23", "2024-03-07", "[2024-03-07]", "[2024-02-29]"} {
		if fmt.Sprint(q.Params[i].Value) != want {
			t.Fatal(q.Params)
		}
	}
	for _, a := range []Chart{{Dataset: "ds", Type: "scorecard", TimeRange: Window{"trailing", 7}, Metric: "amount"}, {Type: "line", Dataset: "ds", X: "day", Series: "brand", Y: "amount"}} {
		if strings.Contains(c.build(r, []Chart{a}, nil).SQL, "UNION ALL") {
			t.Fatal(a)
		}
	}
}
