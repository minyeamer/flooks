package main

import (
	"strings"
	"testing"
)

func TestDrill(t *testing.T) {
	c := &Config{
		Datasets: map[string]Dataset{"ds": {source: "SELECT @start_date, @end_date", Metrics: map[string]Field{"amount": {Expression: "SUM(amount)"}}}},
		Charts: map[string]Chart{
			"line":    {Id: "line", Type: "line", Dataset: "ds", Series: "brand", X: "day", Y: "amount", TimeRange: Window{Mode: "trailing", Days: 14}, Filters: []Condition{{"kind", "eq", []string{"direct"}}}},
			"detail":  {Type: "table", Dataset: "ds", Rows: []string{"product", "unit"}},
			"hidden":  {Type: "bar", Dataset: "ds", X: "hidden_field"},
			"foreign": {Type: "bar", Dataset: "another", X: "foreign_field"},
		},
		Dashboards: map[string]Dashboard{"report": {Panels: []Panel{{Chart: "line"}, {Chart: "detail"}, {Chart: "foreign"}}, Filters: []Filter{{Id: "f", Field: "team", Operator: "in"}}}},
	}
	var in drillInput
	err := decode([]byte(`{"dashboard":"report","charts":["line"],"dateRange":{"start":"2025-01-02","end":"2025-01-02"},"filters":{"f":["sample"]},"group":"product","path":[{"field":"brand","value":"A'B"},{"field":"day","value":"2025-01-01"}]}`), &in)
	if err != nil || in.validate(c) != nil {
		t.Fatal("invalid test request", err)
	}
	q, e := c.drill(in)
	if e != nil || !strings.Contains(q.SQL, "SUM(amount)") || !strings.Contains(q.SQL, "GROUP BY `product`") || !strings.Contains(q.SQL, "LIMIT 101") || strings.Contains(q.SQL, "A'B") || len(q.Params) != 6 || q.Params[4].Value != "A'B" {
		t.Fatal(q, e)
	}
	for _, field := range []string{"hidden_field", "foreign_field", "brand", "day", "unknown"} {
		in.Group = field
		if _, err := c.drill(in); err == nil {
			t.Fatal(field)
		}
	}
	in.Group = "unit"
	in.Path[0].Field = "product"
	if _, err := c.drill(in); err == nil {
		t.Fatal("path must start on source chart")
	}
}
