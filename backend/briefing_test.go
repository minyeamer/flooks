package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

func morning() schedule {
	return schedule{Chart: "payment_amount", Group: "shop", Zone: "Asia/Seoul", At: "09:00", Days: []int{1, 2, 3, 4, 5}, Hours: 1, Limit: 20, Daily: 30, Filters: map[string][]string{"shop": {"온라인몰"}}}
}

func TestBriefingTime(t *testing.T) {
	v := morning()
	// Friday 23:00 in Seoul. The next weekday starts at 09:00.
	now := time.Date(2026, 12, 25, 14, 0, 0, 0, time.UTC)
	next, e := v.next(now)
	if e != nil || next.UTC() != time.Date(2026, 12, 28, 0, 0, 0, 0, time.UTC) {
		t.Fatal(next, e)
	}
	next2, _ := v.next(next)
	if next2.Sub(next) != time.Hour {
		t.Fatal(next2)
	}
	for _, mutate := range []func(*schedule){
		func(v *schedule) { v.Days = nil }, func(v *schedule) { v.Hours = 0 }, func(v *schedule) { v.At = "24:00" },
		func(v *schedule) { v.Zone = "not/a/zone" }, func(v *schedule) { v.Limit = -1 }, func(v *schedule) { v.Daily = 0 },
	} {
		v := morning()
		mutate(&v)
		if _, err := v.next(now); err == nil {
			t.Fatal(v)
		}
	}
}

func sampleBriefingRows() []Row {
	return []Row{
		{"_depth": 0.0, "order_date": "2026-12-29", "payment_amount": 0.0, "_flooks_day": "2026-12-29", "_flooks_collected": "2026-12-28"},
		{"_depth": 0.0, "order_date": "2026-12-28", "payment_amount": 40.0},
		{"_depth": 1.0, "order_date": "2026-12-29", "shop": "A", "payment_amount": 10.0},
		{"_depth": 1.0, "order_date": "2026-12-28", "shop": "A", "payment_amount": 15.0},
		{"_depth": 1.0, "order_date": "2026-12-29", "shop": "B", "payment_amount": -10.0},
		{"_depth": 1.0, "order_date": "2026-12-28", "shop": "C", "payment_amount": 25.0},
	}
}
func TestBriefingAmounts(t *testing.T) {
	c, err := load("../examples/config")
	if err != nil {
		t.Fatal(err)
	}
	v := morning()
	now := time.Date(2026, 12, 30, 0, 0, 0, 0, time.UTC)
	q, span, err := v.plan(c, "sales_summary", now)
	if err != nil || span != (Range{"2026-12-28", "2026-12-29"}) || !strings.Contains(q.SQL, "GROUP BY GROUPING SETS ((`shop`,`order_date`),(`order_date`))") || !strings.Contains(q.SQL, "IN UNNEST(@p2)") || len(q.Params) != 3 {
		t.Fatal(q, span, err)
	}
	b, _ := v.summarize(c, span, sampleBriefingRows(), now)
	if b.Value == nil || *b.Value != 0 || *b.Previous != 40 || len(b.Changes) != 3 || b.Changes[0] != (changeItem{"C", -25}) || b.Changes[1].Delta != -10 {
		t.Fatal(b)
	}
	d := c.Datasets["sales"]
	d.Freshness = &Freshness{Field: "order_date", ExpectedAt: "08:00", Timezone: v.Zone}
	c.Datasets["sales"] = d
	b, result := v.summarize(c, span, sampleBriefingRows(), now)
	if b.Value != nil || !strings.Contains(b.Reason, "지연") || result[v.Chart].(Row)["value"] != nil {
		t.Fatal(b, result)
	}
	v.Group = "not_exposed"
	if _, _, err = v.plan(c, "sales_summary", now); err == nil {
		t.Fatal("unknown group")
	}
}

type budgetStore struct {
	size                  int64
	estimates, executions int
}

func (f *budgetStore) estimate(context.Context, Query) (int64, error) {
	f.estimates++
	return f.size, nil
}
func (f *budgetStore) execute(_ context.Context, _ Query, n int64) ([]Row, error) {
	if n != f.size {
		panic("incorrect billing limit")
	}
	f.executions++
	return sampleBriefingRows(), nil
}

func TestPostgresBriefings(t *testing.T) {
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
	exec := func(stmt string, args ...any) {
		t.Helper()
		if _, err := db.Exec(stmt, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`CREATE TEMP TABLE accounts(email text PRIMARY KEY,active boolean);
 INSERT INTO accounts VALUES('user',true);
 CREATE TEMP TABLE notifications(id bigserial,recipient text,scope text,kind text,created_at timestamptz DEFAULT now(),read_at timestamptz,level int DEFAULT 0,event_id bigint);
 CREATE TEMP TABLE access_policy(id int,doc jsonb);
 CREATE TEMP TABLE access_events(id bigint,subject text);
 CREATE TEMP TABLE alert_rules(recipient text,scope text,kind text,threshold double precision,triggered boolean);
 INSERT INTO alert_rules VALUES('user','chart/payment_amount','below',10,false);` + strings.Replace(briefingSchema, "CREATE TABLE IF NOT EXISTS", "CREATE TEMP TABLE IF NOT EXISTS", 1))
	d := directory{everyone: owned("admin"), "dashboard/sales_summary": owned("admin")}
	d[everyone].Members["user"] = viewer
	d["dashboard/sales_summary"].Members["user"] = viewer
	raw, _ := json.Marshal(d)
	exec("INSERT INTO access_policy VALUES(1,$1)", string(raw))
	t.Chdir("../examples")
	s := Server{accounts: &accounts{db: db}, store: Store{maxBytes: 1 << 30}}
	c, _ := s.reload()
	v := morning()
	input := notificationInput{Action: "schedule", Schedule: &v}
	if _, err := scheduleSettings(db, c, "user", "sales_summary", nil, input); err != denied {
		t.Fatal(err)
	}
	if _, err := scheduleSettings(db, c, "user", "sales_summary", d.effective(c, "user"), input); err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 12, 30, 0, 0, 0, 0, time.UTC)
	exec("UPDATE briefings SET next_run=$1", now)
	f := &budgetStore{size: 20 << 20}
	run := func(at time.Time) {
		t.Helper()
		if err := s.runDue(at, f); err != nil {
			t.Fatal(err)
		}
	}
	run(now)
	run(now)
	if f.executions != 1 || f.estimates != 1 {
		t.Fatal(f)
	}
	inbox := func() string {
		r := httptest.NewRequest("GET", "http://localhost/api/v1/notifications", nil)
		w := httptest.NewRecorder()
		s.handle(w, r.WithContext(context.WithValue(r.Context(), accountKey{}, identity{Email: "user"})))
		if w.Code != 200 {
			t.Fatal(w.Body.String())
		}
		return w.Body.String()
	}
	body := inbox()
	if strings.Count(body, `"kind":"briefing"`) != 1 || !strings.Contains(body, "온라인몰") || !strings.Contains(body, `"kind":"below"`) {
		t.Fatal(body)
	}
	run(now.Add(time.Hour))
	if f.executions != 1 || !strings.Contains(inbox(), "일별 예산 초과") {
		t.Fatal(f, inbox())
	}
	f.size = 21 << 20
	run(now.Add(2 * time.Hour))
	if f.executions != 1 || !strings.Contains(inbox(), "상한 초과") {
		t.Fatal(f, inbox())
	}
	f.size = 20 << 20
	run(now.Add(24 * time.Hour))
	if f.executions != 2 {
		t.Fatal(f)
	}
	delete(d["dashboard/sales_summary"].Members, "user")
	raw, _ = json.Marshal(d)
	exec("UPDATE access_policy SET doc=$1", string(raw))
	run(now.Add(25 * time.Hour))
	var stopped bool
	if err = db.QueryRow("SELECT next_run IS NULL FROM briefings").Scan(&stopped); err != nil || !stopped || f.estimates != 4 || strings.Contains(inbox(), "온라인몰") {
		t.Fatal(err, stopped, f, inbox())
	}
}
