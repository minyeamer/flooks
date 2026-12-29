package main

import (
	"strings"
	"testing"
	"time"
)

func TestFreshness(t *testing.T) {
	f := Freshness{"stamp", "Asia/Seoul", "09:00", 0, 30}
	d := Dataset{DateField: "day", Dimensions: map[string]Field{"stamp": {Type: "datetime"}}, Freshness: &f}
	cards := []Chart{{Type: "scorecard"}}
	target := "2026-12-24"
	now := time.Date(2026, 12, 24, 0, 30, 0, 0, time.UTC)
	for _, tc := range []struct {
		day, stamp, kind string
		offset           int
		elapsed          time.Duration
		status           string
		notify           bool
	}{
		{"2026-12-23", "2026-12-23 08:45:00", "datetime", 0, -time.Second, "unknown", false},
		{"2026-12-23", "2026-12-23 08:45:00", "datetime", 0, 0, "delayed", true},
		{target, "2026-12-23T23:00:00Z", "timestamp", 0, 0, "normal", true},
		{target, "2026-12-23", "date", 0, 0, "delayed", true},
		{target, "", "date", 0, 0, "unknown", true},
		{target, target, "date", 0, 24 * time.Hour, "normal", false},
		{target, target, "date", 1, 24 * time.Hour, "delayed", true},
		{target, "2026-12-25 08:45:00.123", "datetime", 1, 24 * time.Hour, "normal", true},
	} {
		f.DayOffset = tc.offset
		d.Dimensions["stamp"] = Field{Type: tc.kind}
		if err := f.validate(d); err != nil {
			t.Fatal(err)
		}
		row := Row{"is_current": true, "sales": 0, "_flooks_day": tc.day, "_flooks_count": float64(1), "_flooks_collected": tc.stamp}
		q := d.observation(cards, []Row{row}, target, now.Add(tc.elapsed))
		if q.Status != tc.status || q.ReportDate != tc.day || q.notify != tc.notify || len(row) != 2 {
			t.Fatalf("%+v: %+v %v", tc, q, row)
		}
		if tc.kind == "timestamp" && q.CollectedAt != "2026-12-24T08:00:00+09:00" {
			t.Fatal(q)
		}
	}
	rows := []Row{{"is_current": false, "_flooks_count": float64(1)}, {"is_current": true, "_flooks_count": float64(0)}}
	if q := d.observation(cards, rows, target, now); q.Status != "empty" || q.notify {
		t.Fatal(q)
	}
	for _, bad := range []Freshness{
		{"bad", "UTC", "09:00", 0, 0}, {"stamp", "No/Zone", "09:00", 0, 0}, {"stamp", "UTC", "24:30", 0, 0}, {"stamp", "UTC", "09:00", 2, 0}, {"stamp", "UTC", "09:00", 0, -1},
	} {
		if bad.validate(d) == nil {
			t.Fatal(bad)
		}
	}
}

func TestFreshnessSQL(t *testing.T) {
	ds := Dataset{DateField: "day", source: "SELECT @start_date,@end_date", Dimensions: map[string]Field{"stamp": {Type: "timestamp"}, "day": {Type: "date"}}, Metrics: map[string]Field{"sales": {Expression: "SUM(amount)"}}, Freshness: &Freshness{Field: "stamp"}}
	a := Chart{Id: "_FLOOKS_DAY", Dataset: "ds", Type: "scorecard", Metric: "sales"}
	c := Config{Datasets: map[string]Dataset{"ds": ds}, Charts: map[string]Chart{a.Id: a}}
	r := Request{Charts: []string{a.Id}, DateRange: Range{"2026-12-24", "2026-12-24"}, CompareStart: "2026-12-20"}
	q := c.build(r, []Chart{a}, nil)
	if strings.Count(q.SQL, "AS __flooks_day") != 2 || !strings.Contains(q.SQL, "FORMAT_TIMESTAMP") {
		t.Fatal(q.SQL)
	}
	if strings.Contains(c.build(r, []Chart{a}, &Filter{Field: "day"}).SQL, "__flooks_count") {
		t.Fatal("metadata in choices")
	}
}
