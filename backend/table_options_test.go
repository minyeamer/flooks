package main

import (
	"strings"
	"testing"
)

func TestTableOptionsGrouping(t *testing.T) {
	c := propertyConfig()
	ds := c.Datasets["sales"]
	ds.Dimensions["shop"] = Field{Type: "string", Label: "매장"}
	ds.Dimensions["brand"] = Field{Type: "string", Label: "브랜드"}
	ds.Metrics["roi"] = Field{Label: "ROI", Format: "percent", Expression: "SAFE_DIVIDE(SUM(profit), SUM(cost))"}
	a := Chart{Id: "report", Dataset: "sales", Type: "pivot", Rows: []string{"brand", "order_date"}, Columns: []string{"shop"}, Metrics: []string{"payment_amount"}, TableOptions: &TableOptions{ExpandDepth: 1, OptionalMetrics: []string{"roi"}, Levels: map[string]PivotLevel{"brand": {Field: "roi", Direction: "desc", Limit: 5}}}}
	if err := c.check(a); err != nil {
		t.Fatal(err)
	}
	r := Request{DateRange: Range{"2026-12-01", "2026-12-02"}}
	sql := c.build(r, []Chart{a}, nil).SQL
	for _, want := range []string{"SAFE_DIVIDE(SUM(profit), SUM(cost)) AS `roi`", "GROUPING(`shop`) AS _pivot_total", "GROUP BY GROUPING SETS ((`brand`,`order_date`,`shop`),(`brand`,`shop`),(`shop`),(`brand`,`order_date`),(`brand`))"} {
		if !strings.Contains(sql, want) {
			t.Fatalf("missing %s in %s", want, sql)
		}
	}
	for _, bad := range []TableOptions{{ExpandDepth: 3}, {Subtotals: "wrong"}, {OptionalMetrics: []string{"missing"}}, {OptionalMetrics: []string{"payment_amount"}}, {Levels: map[string]PivotLevel{"shop": {Limit: 1}}}, {Levels: map[string]PivotLevel{"brand": {Field: "roi"}}}, {Levels: map[string]PivotLevel{"brand": {Limit: -1}}}} {
		a.TableOptions = &bad
		if c.check(a) == nil {
			t.Fatalf("accepted %+v", bad)
		}
	}
	a.Type = "table"
	a.Columns = nil
	a.TableOptions = &TableOptions{OptionalMetrics: []string{"roi"}, TotalPosition: "top"}
	if err := c.check(a); err != nil {
		t.Fatal(err)
	}
	sql = c.build(r, []Chart{a}, nil).SQL
	if !strings.Contains(sql, "GROUP BY GROUPING SETS ((`brand`,`order_date`),())") || !strings.Contains(sql, "SAFE_DIVIDE(SUM(profit), SUM(cost)) AS `roi`") {
		t.Fatal(sql)
	}
	a.TableOptions = nil
	if strings.Contains(c.build(r, []Chart{a}, nil).SQL, "`roi`") {
		t.Fatal("unconfigured optional metric included")
	}
}
