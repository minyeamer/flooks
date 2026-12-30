package main

import (
	"encoding/json"
	"testing"
)

func TestGraphDefinitions(t *testing.T) {
	c := propertyConfig()
	ds := c.Datasets["sales"]
	ds.Metrics["margin"] = Field{Label: "이익률", Expression: "SUM(margin)", Format: "percent"}
	ds.Dimensions["shop"] = Field{Type: "string", Label: "쇼핑몰"}
	a := Chart{Id: "g", Dataset: "sales", Type: "bar", X: "order_date", Metrics: []string{"payment_amount", "margin"}}
	for _, g := range []string{"", "grouped", "stacked", "percent", "horizontal", "horizontalStacked", "horizontalPercent", "trend", "combo", "pie", "donut", "area"} {
		b := a
		b.Graph = g
		if g == "pie" || g == "donut" {
			b.Metrics = b.Metrics[:1]
		}
		if g == "area" {
			b.Type = "line"
			b.Y = b.Metrics[0]
			b.Metrics = nil
		}
		raw, err := json.Marshal(b)
		if err != nil {
			t.Fatal(err)
		}
		var out Chart
		if err = json.Unmarshal(raw, &out); err != nil || out.Graph != g {
			t.Fatalf("round trip %s: %v", g, err)
		}
		if err = c.check(out); err != nil {
			t.Errorf("%s: %v", g, err)
		}
	}
	for _, g := range []string{"unknown", "combo", "pie", "area", "trend", "grouped"} {
		b := a
		b.Graph = g
		b.X = "shop"
		if g == "combo" {
			b.Metrics = b.Metrics[:1]
		}
		if g == "grouped" {
			b.Denominator = "margin"
		}
		if c.check(b) == nil {
			t.Errorf("accepted invalid %s", g)
		}
	}
}
