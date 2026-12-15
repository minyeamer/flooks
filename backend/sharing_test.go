package main

import "testing"

func sharingFixture() *Config {
	return &Config{
		Datasets: map[string]Dataset{"one": {}, "two": {}, "filters": {}},
		Charts:   map[string]Chart{"a": {Dataset: "one"}, "b": {Dataset: "two"}, "shared": {Dataset: "one"}},
		Dashboards: map[string]Dashboard{
			"first":  {Panels: []Panel{{Chart: "a"}, {Chart: "shared"}}, Filters: []Filter{{Dataset: "filters"}}},
			"second": {Panels: []Panel{{Chart: "b"}, {Chart: "shared"}}},
		},
	}
}
func TestSharedCatalog(t *testing.T) {
	c := sharingFixture()
	if grants(nil).visible(c) != c || len((grants{}).visible(c).Dashboards) != 0 {
		t.Fatal("invalid defaults")
	}
	g := grants{"first": "view"}
	v := g.visible(c)
	if len(v.Dashboards) != 1 || len(v.Datasets) != 2 || !v.includes("dataset", "filters") || v.includes("chart", "b") || v.includes("dataset", "two") || !v.includes("chart", "shared") {
		t.Fatal("incorrect dependency set")
	}
	if len(c.Dashboards) != 2 || g.edits("first") || g.edits("second") {
		t.Fatal("unexpected access")
	}
}
func TestSharedEdits(t *testing.T) {
	c := sharingFixture()
	g := grants{"first": "edit", "second": "view"}
	patch := operation{Resource: "dashboard", ID: "first", Action: "patch"}
	if !g.allows(c, batch{Operations: []operation{patch, {Resource: "chart", ID: "a", Action: "replace"}}}) {
		t.Fatal("expected edit")
	}
	for _, op := range []operation{
		{Resource: "chart", ID: "shared", Action: "patch"},
		{Resource: "chart", ID: "b", Action: "delete"},
		{Resource: "dashboard", ID: "first", Action: "delete"},
		{Resource: "dashboard", ID: "first", Dashboard: "second", Action: "addPanel"},
		{Resource: "dataset", ID: "one", Action: "patch"},
	} {
		if g.allows(c, batch{Operations: []operation{patch, op}}) {
			t.Fatalf("unexpected access: %+v", op)
		}
	}
	if g.allows(c, batch{Preview: &Request{Dashboard: "second"}}) {
		t.Fatal("preview denied")
	}
	next := sharingFixture()
	next.Charts["a"] = Chart{Dataset: "two"}
	if g.validResult(c, next, batch{}) {
		t.Fatal("unexpected dataset change")
	}
	next = sharingFixture()
	next.Dashboards["first"].Panels[0].Chart = "b"
	if g.validResult(c, next, batch{}) {
		t.Fatal("unexpected chart reference")
	}
	next.Dashboards["first"].Panels[0].Chart = "new"
	next.Charts["new"] = Chart{Dataset: "one"}
	if !g.validResult(c, next, batch{Operations: []operation{{Resource: "chart", Action: "create", Data: []byte(`{"id":"new"}`)}}}) {
		t.Fatal("new chart denied")
	}
}
