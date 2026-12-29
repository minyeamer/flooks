package main

import (
	"context"
	"database/sql"
	"maps"
	"net/http/httptest"
	"os"
	"testing"
)

func TestNotificationRecipients(t *testing.T) {
	d := directory{everyone: owned("owner"), "group/team": owned("lead"), "dashboard/test": owned("group/team")}
	d[everyone].Members = map[string]int{"lead": viewer, "alice": viewer, "bob": viewer, "guest": viewer}
	d["group/team"].Members = map[string]int{"alice": manager, "bob": editor}
	const key = "dashboard/test"
	req := auditState{Pending: editor}
	recipients := func() map[string]int { return d.recipients(key, "request", "guest", auditState{}, req) }
	if !maps.Equal(recipients(), map[string]int{"lead": editor, "alice": editor}) {
		t.Fatal(recipients())
	}
	d[key].Limits["approve"] = viewer
	if recipients()["bob"] != editor || recipients()["owner"] != 0 {
		t.Fatal(recipients())
	}
	if len(d.recipients(key, "request", "guest", req, req)) != 0 {
		t.Fatal("duplicate request")
	}
	if !maps.Equal(d.recipients(key, "transfer", "guest", auditState{Owner: "lead"}, auditState{Owner: "guest"}), map[string]int{"lead": manager, "guest": owner}) {
		t.Fatal("missing transfer party")
	}
	if !maps.Equal(d.recipients(key, "grant", "group/team", auditState{}, auditState{Role: manager}), map[string]int{"lead": manager, "alice": manager, "bob": editor}) {
		t.Fatal("unexpected group recipients")
	}
	if !maps.Equal(d.recipients(everyone, "request", "new", auditState{}, auditState{Pending: viewer}), map[string]int{"owner": viewer}) {
		t.Fatal("unexpected signup recipients")
	}
}

func TestNotificationAccess(t *testing.T) {
	c := &Config{Dashboards: map[string]Dashboard{"private": {Title: "Private"}}}
	if title, ok := notificationTitle(c, map[string]int{}, "dashboard/private"); ok || title != "" {
		t.Fatal("disclosed revoked title")
	}
	s := Server{accounts: &accounts{}}
	for _, u := range []identity{{}, {Email: "user", pat: true}} {
		r := httptest.NewRequest("GET", "http://localhost/api/v1/notifications", nil)
		w := httptest.NewRecorder()
		s.handle(w, r.WithContext(context.WithValue(r.Context(), accountKey{}, u)))
		if w.Code != 403 {
			t.Fatal(w.Code)
		}
	}
}

func TestAlertConditions(t *testing.T) {
	for _, tc := range []struct {
		kind          string
		row           Row
		active, valid bool
	}{
		{"below", Row{"value": 0}, true, true},
		{"below", Row{"value": 0, "quality": quality{Status: "delayed"}}, false, false},
		{"below", Row{"value": 2}, false, true},
		{"below", Row{"value": nil}, false, false},
		{"below", Row{"error": "timeout"}, false, false},
		{"failure", Row{"error": "timeout"}, true, true},
		{"failure", Row{"rows": []Row{}}, false, true},
		{"stale", Row{"value": "2024-02-28"}, true, true},
		{"stale", Row{"value": "2024-02-29"}, false, true},
	} {
		active, valid := alertCondition(tc.kind, 2, tc.row, "2024-03-02")
		if active != tc.active || valid != tc.valid {
			t.Errorf("unexpected condition %+v", tc)
		}
	}
}

// 임시 테이블만 사용해 같은 상태의 반복 조회와 복구를 검증한다.
func TestPostgresAlertTransitions(t *testing.T) {
	dsn := os.Getenv("FLOOKS_TEST_DSN")
	if dsn == "" {
		t.Skip("FLOOKS_TEST_DSN not set")
	}
	db, err := sql.Open("postgres", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`CREATE TEMP TABLE alert_rules(recipient text,scope text,kind text,threshold double precision,triggered boolean DEFAULT false, PRIMARY KEY(recipient,scope,kind));
 CREATE TEMP TABLE notifications(recipient text,scope text,kind text);
 INSERT INTO alert_rules VALUES('a','chart/x','below',100,false),('b','chart/x','below',200,false);`)
	if err != nil {
		t.Fatal(err)
	}
	a := accounts{db: db}
	c := &Config{Charts: map[string]Chart{"x": {Type: "scorecard"}}}
	for _, n := range []int{150, 90, 80, 100, 110} {
		if err = a.checkAlerts(t.Context(), "a", c, Dashboard{Timezone: "Asia/Seoul"}, Row{"x": Row{"value": n}}); err != nil {
			t.Fatal(err)
		}
	}
	var total, recovered int
	if err = db.QueryRow("SELECT count(*),count(*) FILTER(WHERE kind='below_recovered' AND recipient='a') FROM notifications").Scan(&total, &recovered); err != nil || total != 2 || recovered != 1 {
		t.Fatal(err, total, recovered)
	}

	c.Charts["x"] = Chart{Type: "scorecard", Dataset: "ds"}
	c.Datasets = map[string]Dataset{"ds": {Freshness: &Freshness{}}}
	input := notificationInput{Action: "subscribe", Scope: "dataset/ds", Kind: "freshness"}
	if _, err = alertSettings(db, c, "a", nil, input); err != denied {
		t.Fatal("unexpected access", err)
	}
	if _, err = alertSettings(db, c, "a", map[string]int{"dataset/ds": 1}, input); err != nil {
		t.Fatal(err)
	}
	for _, q := range []quality{
		{Status: "delayed", notify: true}, {Status: "delayed", notify: true},
		{Status: "empty"}, {Status: "failed"}, {Status: "unknown", notify: true},
		{Status: "normal"}, {Status: "delayed", notify: true},
		{Status: "normal", notify: true}, {Status: "normal", notify: true},
	} {
		if err = a.checkAlerts(t.Context(), "a", c, Dashboard{Timezone: "Asia/Seoul"}, Row{"x": Row{"quality": q}}); err != nil {
			t.Fatal(err)
		}
	}
	if err = db.QueryRow("SELECT count(*),count(*) FILTER(WHERE kind='freshness_recovered') FROM notifications WHERE scope='dataset/ds' AND recipient='a'").Scan(&total, &recovered); err != nil || total != 2 || recovered != 1 {
		t.Fatal(err, total, recovered)
	}
}
