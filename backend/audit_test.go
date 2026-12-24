package main

import (
	"bytes"
	"testing"
)

func TestAuditScope(t *testing.T) {
	d := directory{everyone: owned("alice"), "group/team": owned("bob"), "dashboard/demo": owned("group/team")}
	d[everyone].Members = map[string]int{"bob": viewer, "c": manager, "d": editor}
	d["group/team"].Members = map[string]int{"c": viewer, "d": manager}
	for _, tc := range []struct {
		key, user string
		ok        bool
	}{
		{"*", "alice", true}, {"*", "bob", false}, {"*", "c", false}, {everyone, "c", true},
		{"dashboard/demo", "d", true}, {"dashboard/demo", "c", false}, {"group/team", "bob", true}, {"group/team", "c", false},
	} {
		if d.canAudit(tc.key, tc.user) != tc.ok {
			t.Errorf("wrong audit scope %s %s", tc.key, tc.user)
		}
	}
	delete(d[everyone].Members, "bob")
	if d.canAudit("group/team", "bob") {
		t.Fatal("missing membership")
	}
}
func TestAuditSnapshot(t *testing.T) {
	r := owned("a")
	r.Requests["b"] = editor
	before := r.state("limits", "")
	r.Limits["grant"] = owner
	if before.Limits["grant"] != manager {
		t.Fatal("mutated snapshot")
	}
	if r.state("approve", "b").Pending != editor || r.state("grant", "c").Pending != 0 {
		t.Fatal("unexpected request")
	}
}
func TestResetPurpose(t *testing.T) {
	a := accounts{key: "test"}
	code, err := newCode()
	if err != nil || len(code) != 8 {
		t.Fatal("invalid code")
	}
	hash := a.resetHash("a", code)
	if bytes.Equal(hash, a.hash("a", code)) || bytes.Equal(hash, a.resetHash("b", code)) {
		t.Fatal("unexpected code reuse")
	}
}
