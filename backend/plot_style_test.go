package main

import (
	"encoding/json"
	"testing"
)

func TestPlotStyle(t *testing.T) {
	c := propertyConfig()
	var a Chart
	if err := decode([]byte(`{"id":"daily","dataset":"sales","type":"line","x":"order_date","y":"payment_amount","legend":{"position":"right"},"targetLine":{"enabled":true,"value":0,"color":"#cc3344","label":"목표"}}`), &a); err != nil {
		t.Fatal(err)
	}
	if err := c.check(a); err != nil {
		t.Fatal(err)
	}
	c.Charts[a.Id] = a
	d := Dashboard{Id: "report", Canvas: Canvas{Width: 800, Height: 400}, Timezone: "UTC", DefaultDateRange: "yesterday", Panels: []Panel{{Chart: a.Id, Box: Box{Width: 400, Height: 250}}}, DimensionColors: map[string]map[string]string{"brand": {"상품": "#cc3344"}}}
	if err := c.checkDashboard(&d); err != nil {
		t.Fatal(err)
	}
	b, err := json.Marshal(a)
	if err != nil {
		t.Fatal(err)
	}
	var restored Chart
	if err := decode(b, &restored); err != nil || restored.TargetLine == nil || *restored.TargetLine != *a.TargetLine || restored.Legend != a.Legend {
		t.Fatal(string(b))
	}
	d.DimensionColors["brand"]["상품"] = "red"
	if c.checkDashboard(&d) == nil {
		t.Fatal("invalid color")
	}
	a.Legend.Position = "edge"
	if c.check(a) == nil {
		t.Fatal("invalid legend")
	}
	a.Legend.Position = "hidden"
	a.TargetLine.Color = "url(x)"
	if c.check(a) == nil {
		t.Fatal("invalid goal")
	}
}
