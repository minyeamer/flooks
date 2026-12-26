package main

import (
	"encoding/json"
	"testing"
)

func TestMobileLayout(t *testing.T) {
	const raw = `{"panels":[{"chart":"a","id":"old"},{"chart":"a","mobileId":"new"}],"texts":[{"mobileId":"note"}],"filters":[{"id":"brand"}],"mobileLayout":{"version":1,"gap":10,"sections":[{"title":"Summary","collapsed":true,"rows":[[{"ref":"panels:old"},{"ref":"panels:new","height":200}],[{"ref":"period:primary"}],[{"ref":"texts:note"},{"ref":"filters:brand"}]]}]}}`
	c := Config{}
	load := func() Dashboard {
		var d Dashboard
		if err := json.Unmarshal([]byte(raw), &d); err != nil {
			t.Fatal(err)
		}
		return d
	}
	d := load()
	if err := c.checkRanges(&d); err != nil {
		t.Fatal(err)
	}
	b, err := json.Marshal(d)
	var saved Dashboard
	if err != nil || json.Unmarshal(b, &saved) != nil || !saved.MobileLayout.Sections[0].Collapsed || c.checkRanges(&saved) != nil {
		t.Fatalf("invalid round trip: %s", b)
	}
	for name, mutate := range map[string]func(*Dashboard){
		"duplicate ID":        func(d *Dashboard) { d.Panels[1].MobileId = "old" },
		"unknown":             func(d *Dashboard) { d.Texts = nil },
		"duplicate reference": func(d *Dashboard) { d.MobileLayout.Sections[0].Rows[0][1].Ref = "panels:old" },
		"height":              func(d *Dashboard) { *d.MobileLayout.Sections[0].Rows[0][1].Height = 1201 },
		"empty row":           func(d *Dashboard) { d.MobileLayout.Sections[0].Rows[0] = nil },
		"wide row": func(d *Dashboard) {
			d.MobileLayout.Sections[0].Rows = [][]MobileCell{{{Ref: "period:primary"}, {Ref: "panels:new"}, {Ref: "texts:note"}}}
		},
		"version": func(d *Dashboard) { d.MobileLayout.Version = 2 },
		"gap":     func(d *Dashboard) { d.MobileLayout.Gap = -1 },
	} {
		d := load()
		mutate(&d)
		if c.checkRanges(&d) == nil {
			t.Errorf("accepted %s", name)
		}
	}
}
