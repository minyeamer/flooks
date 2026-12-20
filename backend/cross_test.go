package main

import (
	"fmt"
	"strings"
	"testing"
)

func TestCrossFilter(t *testing.T) {
	card := Chart{Id: "card", Dataset: "ds", Type: "scorecard", Metric: "amount"}
	pivot := Chart{Id: "pivot", Dataset: "ds", Type: "pivot", Rows: []string{"brand", "day"}, Columns: []string{"store"}, Metrics: []string{"amount"}}
	d := Dashboard{Panels: []Panel{{Chart: "card"}, {Chart: "pivot"}}, Filters: []Filter{{Id: "brand", Field: "brand", Dataset: "ds", Operator: "in"}}}
	c := Config{Charts: map[string]Chart{"card": card, "pivot": pivot}, Dashboards: map[string]Dashboard{"demo": d}, Datasets: map[string]Dataset{"ds": {DateField: "day", source: "SELECT @start_date,@end_date", Metrics: map[string]Field{"amount": {Expression: "SUM(amount)"}}}}}
	r := Request{Dashboard: "demo", DateRange: Range{"2024-03-01", "2024-03-02"}, CompareStart: "2024-02-01", Filters: map[string][]string{"brand": {"manual"}}, Cross: []CrossSelection{{"pivot", map[string][]string{"brand": {"O'Brian"}, "store": {"shop"}, "day": {"2024-03-02"}}}}}
	if err := r.validate(&c); err != nil {
		t.Fatal(err)
	}
	if len(c.crossConditions(r, pivot)) != 0 || len(c.crossConditions(r, card)) != 3 {
		t.Fatal("invalid targets")
	}
	q := c.build(r, []Chart{card}, nil)
	if strings.Contains(q.SQL, "O'Brian") || strings.Count(q.SQL, "CAST(`brand`") != 4 || !strings.Contains(fmt.Sprint(q.Params), "2024-02-02") {
		t.Fatal(q)
	}
	d.Filters[0].Scope = []string{"pivot"}
	if len(c.crossConditions(r, card)) != 0 {
		t.Fatal("partial scope")
	}
	for _, bad := range []CrossSelection{{"absent", r.Cross[0].Fields}, {"card", r.Cross[0].Fields}, {"pivot", map[string][]string{"amount": {"1"}}}, {"pivot", map[string][]string{"day": {"2024-03-03"}}}, {"pivot", map[string][]string{"brand": {"a", "b"}, "store": {"x"}}}} {
		r.Cross = []CrossSelection{bad}
		if r.validate(&c) == nil {
			t.Fatal(bad)
		}
	}
}
