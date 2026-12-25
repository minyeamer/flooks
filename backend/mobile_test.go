package main

import (
	"encoding/json"
	"testing"
)

func TestMobilePanel(t *testing.T) {
	var d Dashboard
	if err := json.Unmarshal([]byte(`{"panels":[{"chart":"a","x":21,"mobile":{"order":2,"height":300,"hidden":true}},{"chart":"a"}]}`), &d); err != nil {
		t.Fatal(err)
	}
	c := Config{}
	if err := c.checkRanges(&d); err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(d)
	var saved Dashboard
	if err != nil || json.Unmarshal(raw, &saved) != nil || saved.Panels[0].X != 21 || saved.Panels[1].Mobile != nil || *saved.Panels[0].Mobile != (MobilePanel{Order: 2, Height: 300, Hidden: true}) {
		t.Fatalf("invalid round trip: %s", raw)
	}
	for _, bad := range []MobilePanel{{Height: 79}, {Height: 1201}, {Order: -1}} {
		d.Panels[0].Mobile = &bad
		if c.checkRanges(&d) == nil {
			t.Errorf("accepted %+v", bad)
		}
	}
}
