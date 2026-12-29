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

func TestMobileAppearance(t *testing.T) {
	for _, tc := range []struct {
		cell string
		ok   bool
	}{
		{`{"ref":"panels:a","widthPercent":60,"chartTitle":"주문","style":{"color":"#ABCDEF","padding":0,"valueSize":22}}`, true},
		{`{"ref":"panels:a","widthPercent":101}`, false},
		{`{"ref":"panels:a","widthPercent":0}`, false},
		{`{"ref":"panels:a","style":{"padding":-1}}`, false},
		{`{"ref":"panels:a","style":{"background":"url(x)"}}`, false},
		{`{"ref":"panels:a","style":{"titleSize":1000}}`, false},
		{`{"ref":"period:primary","style":{"valueSize":18}}`, false},
	} {
		var d Dashboard
		if err := json.Unmarshal([]byte(`{"panels":[{"chart":"a","id":"a"}],"mobileLayout":{"version":1,"sections":[{"rows":[[`+tc.cell+`]]}]}}`), &d); err != nil {
			t.Fatal(err)
		}
		if err := checkMobile(&d, map[string]string{"primary": ""}); (err == nil) != tc.ok {
			t.Errorf("unexpected validation for %s: %v", tc.cell, err)
		}
	}
}

func TestMobileCanvasBounds(t *testing.T) {
	var d Dashboard
	if err := json.Unmarshal([]byte(`{"panels":[{"id":"one","chart":"a"}],"mobileLayout":{"version":1,"canvas":{"width":390,"height":800},"sections":[{"rows":[[{"ref":"panels:one","frame":{"x":10,"y":700,"width":380,"height":100}}]]}]}}`), &d); err != nil {
		t.Fatal(err)
	}
	if err := checkMobile(&d, nil); err != nil {
		t.Fatal(err)
	}
	cell := &d.MobileLayout.Sections[0].Rows[0][0]
	cell.Frame.Width++
	if checkMobile(&d, nil) == nil {
		t.Fatal("accepted a frame beyond the canvas edge")
	}
	cell.Frame = nil
	if checkMobile(&d, nil) == nil {
		t.Fatal("accepted a missing frame")
	}
}
