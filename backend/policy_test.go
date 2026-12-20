package main

import "testing"

func TestGroupInheritance(t *testing.T) {
	c := sharingFixture()
	d := directory{everyone: owned("alice"), "group/test": owned("alice"), "dashboard/first": owned("group/test")}
	d.sync(c)
	d[everyone].Members["bob"] = viewer
	d["group/test"].Members["bob"] = manager
	d["group/test"].Force = true
	g := d.permissions(c, "bob")
	if !d.forced("bob") || !g.manages("dashboard/first") || !g.writes("chart/a") || !g.writes("dataset/filters") || !g.writes("dataset/one") || g.manages("chart/shared") || g.writes("dashboard/second") {
		t.Fatal(g)
	}
	d["dashboard/second"].Members["group/test"] = viewer
	if d.effective(c, "bob")["dataset/two"] != viewer {
		t.Fatal("group cap")
	}
	delete(d["group/test"].Members, "bob")
	if d.forced("bob") || len(d.permissions(c, "bob").visible(c).Charts) != 0 {
		t.Fatal("stale access")
	}
}
func TestMembershipDecision(t *testing.T) {
	const k = "group/test"
	d := directory{everyone: owned("a"), k: owned("a")}
	d[k].Members["b"] = editor
	check := func(actor, action, target string, n int, ok bool) {
		t.Helper()
		if (d.apply(actor, decision{Key: k, Action: action, Subject: target, Level: n}) == nil) != ok {
			t.Fatalf("%s %s %s", actor, action, target)
		}
	}
	check("c", "request", "", viewer, true)
	check("c", "approve", "c", 0, false)
	check("b", "approve", "c", 0, false)
	d[k].Limits["approve"] = editor
	check("b", "approve", "c", 0, true)
	check("b", "transfer", "c", 0, false)
	check("a", "grant", "c", owner, false)
	check("a", "transfer", "c", 0, true)
	if d.role(k, "c") != owner || d.role(k, "a") != manager || d[k].Members["c"] != 0 {
		t.Fatal("expected a single owner")
	}
	check("a", "remove", "c", 0, false)
}
func TestMetadataOnly(t *testing.T) {
	c := sharingFixture()
	for raw, want := range map[string]bool{`{"name":"Example"}`: true, `{"sql":"x.sql"}`: false, `{"metrics":{"new":{"label":"New"}}}`: false, `{"name":null}`: false} {
		if datasetLabels(c, operation{Resource: "dataset", Action: "patch", ID: "one", Data: []byte(raw)}) != want {
			t.Error(raw)
		}
	}
}
