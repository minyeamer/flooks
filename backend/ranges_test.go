package main

import "testing"

func TestNamedRanges(t *testing.T) {
	c := propertyConfig()
	c.Charts["grid"] = Chart{Id: "grid", Type: "table", Dataset: "sales"}
	valid := DateRangeDef{Id: "base", Label: "B", RelativeTo: "primary", Preset: "previous_period"}
	d := Dashboard{DateRanges: []DateRangeDef{valid}, Panels: []Panel{{Id: "left", Chart: "grid", CompareTo: "base"}, {Id: "right", Chart: "grid", RangeId: "base"}}}
	if err := c.checkRanges(&d); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []Dashboard{
		{DateRanges: []DateRangeDef{valid, valid}},
		{DateRanges: []DateRangeDef{{Id: "x", Label: "X", RelativeTo: "xx", Preset: "year"}}},
		{DateRanges: []DateRangeDef{{Id: "x", Label: "X", RelativeTo: "y", Preset: "month"}, {Id: "y", Label: "Y", RelativeTo: "x", Preset: "week"}}},
		{DatePicker: Picker{Single: true}, DateRanges: d.DateRanges},
		{Panels: d.Panels},
		{Panels: []Panel{{Id: "same"}, {Id: "same"}}},
		{Filters: []Filter{{RangeId: "base"}}},
		{Panels: []Panel{{Chart: "grid", CompareTo: "primary"}}},
	} {
		if c.checkRanges(&bad) == nil {
			t.Errorf("accepted invalid dashboard %+v", bad)
		}
	}
}

func TestPeriodPlacement(t *testing.T) {
	c := propertyConfig()
	d := Dashboard{Canvas: Canvas{Width: 600, Height: 200}, DatePicker: Picker{RangeId: "current"}, DateRanges: []DateRangeDef{{Id: "other", Label: "B", RelativeTo: "current", Preset: "week", Position: &Box{X: 300, Width: 300, Height: 40}}}}
	if err := c.checkRanges(&d); err != nil {
		t.Fatal(err)
	}
	d.DateRanges[0].Position.X++
	if c.checkRanges(&d) == nil {
		t.Fatal("out of bounds picker accepted")
	}
}
