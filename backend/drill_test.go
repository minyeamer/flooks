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

func TestComparisonBreakdown(t *testing.T) {
	c := &Config{
		Datasets: map[string]Dataset{"sales": {source: "SELECT @start_date, @end_date", Metrics: map[string]Field{
			"amount": {Expression: "SUM(net)"},
			"orders": {Expression: "COUNT(DISTINCT order_id)"},
			"roi":    {Expression: "SAFE_DIVIDE(SUM(profit), SUM(cost))"},
		}}},
		Charts: map[string]Chart{
			"salesTable": {Id: "salesTable", Dataset: "sales", Type: "table", Rows: []string{"brand"}, Metrics: []string{"amount", "orders", "roi"}, Filters: []Condition{{"kind", "eq", []string{"paid"}}}},
			"products":   {Id: "products", Dataset: "sales", Type: "table", Rows: []string{"product", "shop"}},
			"other":      {Dataset: "stock", Type: "table", Rows: []string{"warehouse"}},
		},
		Dashboards: map[string]Dashboard{"demo": {Panels: []Panel{{Chart: "salesTable", CompareTo: "baseline"}, {Chart: "products"}, {Chart: "other"}}, Filters: []Filter{{Id: "team", Field: "team", Operator: "in", Scope: []string{"salesTable"}}}}},
	}
	var in drillInput
	if err := decode([]byte(`{"dashboard":"demo","charts":["salesTable"],"dateRange":{"start":"2026-12-01","end":"2026-12-05"},"filters":{"team":["sales"]},"cross":[{"source":"products","fields":{"shop":["online"]}}],"breakdown":true,"group":"product","path":[]}`), &in); err != nil || in.validate(c) != nil {
		t.Fatal(err, in.validate(c))
	}
	q, err := c.drill(in)
	if err != nil || strings.Contains(q.SQL, "LIMIT") || len(q.Params) != 5 {
		t.Fatal(q, err)
	}
	for _, sql := range []string{"GROUP BY GROUPING SETS ((`product`),())", "COUNT(DISTINCT order_id)", "SAFE_DIVIDE(SUM(profit), SUM(cost))", "CAST(`team` AS STRING)", "CAST(`shop` AS STRING)", "CAST(`kind` AS STRING)"} {
		if !strings.Contains(q.SQL, sql) {
			t.Fatal(q.SQL)
		}
	}
	for _, group := range []string{"hidden", "warehouse", "amount"} {
		in.Group = group
		if _, err = c.drill(in); err == nil {
			t.Fatal(group)
		}
	}
	in.Group = "brand"
	if err = decode([]byte(`{"path":[{"field":"product","value":"selected"}]}`), &in); err != nil {
		t.Fatal(err)
	}
	q, err = c.drill(in)
	if err != nil || !strings.Contains(q.SQL, "LIMIT 101") || strings.Contains(q.SQL, "selected") {
		t.Fatal(q, err)
	}
	in.Charts = []string{"products"}
	if _, err = c.drill(in); err == nil {
		t.Fatal("not a comparison panel")
	}
}

func TestGuidedDrill(t *testing.T) {
	c := propertyConfig()
	d := c.Datasets["sales"]
	d.source = "SELECT @start_date, @end_date"
	for _, k := range []string{"brand", "shop", "product", "team", "secret"} {
		d.Dimensions[k] = Field{Type: "string", Label: k}
	}
	d.Metrics["roi"] = Field{Label: "ROI", Expression: "SAFE_DIVIDE(SUM(profit), SUM(cost))"}
	c.Datasets["sales"] = d
	a := Chart{Id: "orders", Dataset: "sales", Type: "table", Rows: []string{"brand"}, Metrics: []string{"payment_amount"}, Filters: []Condition{{"team", "eq", []string{"direct"}}}, DrillPath: []string{"brand", "shop", "product"}, TableOptions: &TableOptions{OptionalMetrics: []string{"roi"}}}
	if err := c.check(a); err != nil {
		t.Fatal(err)
	}
	c.Charts[a.Id] = a
	c.Charts["source"] = Chart{Id: "source", Dataset: a.Dataset, Type: "table", Rows: []string{"team"}}
	c.Dashboards["demo"] = Dashboard{Panels: []Panel{{Chart: a.Id}, {Chart: "source"}}, Filters: []Filter{{Id: "f", Field: "team", Operator: "in"}}}
	for _, bad := range [][]string{{"brand"}, {"shop", "brand"}, {"brand", "missing"}, {"brand", "shop", "brand"}} {
		copy := a
		copy.DrillPath = bad
		if c.check(copy) == nil {
			t.Fatalf("accepted invalid hierarchy %v", bad)
		}
	}
	var in drillInput
	if err := decode([]byte(`{"dashboard":"demo","charts":["orders"],"dateRange":{"start":"2026-01-01","end":"2026-01-02"},"filters":{"f":["test"]},"cross":[{"source":"source","fields":{"team":["partner"]}}],"path":[{"field":"brand","value":"A'B"},{"field":"shop","value":"online"}],"group":"product","optionalMetrics":["roi"]}`), &in); err != nil {
		t.Fatal(err)
	}
	if err := in.validate(c); err != nil {
		t.Fatal(err)
	}
	q, err := c.drill(in)
	if err != nil || !strings.Contains(q.SQL, "GROUP BY `product`") || !strings.Contains(q.SQL, "SAFE_DIVIDE") || strings.Contains(q.SQL, "A'B") || len(q.Params) != 7 {
		t.Fatalf("%v %+v", err, q)
	}
	reject := func(v drillInput) {
		t.Helper()
		if _, err := c.drill(v); err == nil {
			t.Errorf("accepted invalid request %+v", v)
		}
	}
	bad := in
	bad.OptionalMetrics = []string{"payment_amount"}
	reject(bad)
	bad.OptionalMetrics = []string{"unknown"}
	reject(bad)
	bad.OptionalMetrics = []string{"roi", "roi"}
	reject(bad)
	bad = in
	bad.Group = "secret"
	reject(bad)
	bad = in
	bad.Path = bad.Path[:1]
	reject(bad)
	bad.Group = "shop"
	bad.OptionalMetrics = nil
	q, err = c.drill(bad)
	if err != nil || strings.Contains(q.SQL, "SAFE_DIVIDE") || !strings.Contains(q.SQL, "GROUP BY `shop`") {
		t.Fatalf("%v %+v", err, q)
	}
	bad.Dashboard = "other"
	reject(bad)
	if bad.validate(c) == nil {
		t.Fatal("foreign dashboard")
	}
	in.Path[1].Field = "team"
	reject(in)
	if len(c.Charts[a.Id].Metrics) != 1 || len(c.Charts[a.Id].Filters) != 1 {
		t.Fatal("source mutated")
	}
}
