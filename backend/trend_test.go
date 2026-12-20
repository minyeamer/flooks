package main

import (
	"strings"
	"testing"
)

func TestDailyCard(t *testing.T) {
	d := Dataset{DateField: "day", source: "SELECT @start_date, @end_date", Dimensions: map[string]Field{"day": {Type: "date"}}, Metrics: map[string]Field{"total": {Expression: "SUM(amount)"}}}
	a := Chart{Id: "card", Type: "scorecard", Dataset: "ds", Metric: "total", Filters: []Condition{{"kind", "in", []string{"private-kind"}}}}
	c := Config{Datasets: map[string]Dataset{"ds": d}, Charts: map[string]Chart{"card": a}, Dashboards: map[string]Dashboard{"demo": {Panels: []Panel{{Chart: "card"}}}}}
	r := Request{Dashboard: "demo", Charts: []string{"card"}, DateRange: Range{"2024-03-01", "2024-03-14"}}
	if err := r.validate(&c); err != nil {
		t.Fatal(err)
	}
	q, e := c.trend(r)
	if e != nil || !strings.Contains(q.SQL, "SUM(IF(") || strings.Contains(q.SQL, "private-kind") || len(q.Params) != 3 || !strings.Contains(q.SQL, "GROUP BY 2") {
		t.Fatal(q, e)
	}
	r.CompareStart = "2024-02-23"
	q, e = c.trend(r)
	if e != nil || strings.Count(q.SQL, "GROUP BY 2") != 2 || strings.Count(q.SQL, "AS `value`") != 2 {
		t.Fatal(q, e)
	}
	for _, ids := range [][]string{nil, {"missing"}, {"card", "card"}} {
		r.Charts = ids
		if _, err := c.trend(r); err == nil {
			t.Fatal(ids)
		}
	}
	r.Charts = []string{"card"}
	d.source = "SELECT @start_date"
	c.Datasets["ds"] = d
	if _, err := c.trend(r); err == nil {
		t.Fatal("accepted snapshot")
	}
}
