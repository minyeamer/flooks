package main

import (
	"fmt"
	"strings"
	"time"
)

// The deadline is relative to the requested reporting day in the dataset's zone.
type Freshness struct {
	Field        string `json:"field"`
	Timezone     string `json:"timezone"`
	ExpectedAt   string `json:"expectedAt"`
	DayOffset    int    `json:"dayOffset"`
	GraceMinutes int    `json:"graceMinutes"`
}

func (f Freshness) validate(d Dataset) error {
	switch d.Dimensions[f.Field].Type {
	case "date", "datetime", "timestamp":
	default:
		return fmt.Errorf("수집 시각 필드는 날짜 또는 날짜·시간 차원이어야 합니다")
	}
	if _, err := time.LoadLocation(f.Timezone); err != nil || f.Timezone == "" || f.Timezone == "Local" {
		return fmt.Errorf("시간대를 확인하세요")
	}
	if _, err := time.Parse("15:04", f.ExpectedAt); err != nil || len(f.ExpectedAt) != 5 || f.DayOffset < 0 || f.DayOffset > 1 || f.GraceMinutes < 0 || f.GraceMinutes > 1440 {
		return fmt.Errorf("갱신 시각과 허용 지연(0~1440분)을 확인하세요")
	}
	return nil
}

type quality struct {
	Status      string `json:"status"`
	ReportDate  string `json:"reportDate,omitempty"`
	CollectedAt string `json:"collectedAt,omitempty"`
	Deadline    string `json:"deadline,omitempty"`
	// Only the latest due reporting day can transition an inbox subscription.
	notify bool
}

// Avoid shadowing chart IDs and dataset columns in the aggregate projection.
func (d Dataset) qualityPrefix(charts []Chart) string {
	ids := map[string]bool{}
	for id := range d.Dimensions {
		ids[strings.ToLower(id)] = true
	}
	for id := range d.Metrics {
		ids[strings.ToLower(id)] = true
	}
	for _, a := range charts {
		ids[strings.ToLower(a.Id)] = true
	}
	prefix := "_flooks_"
	for ids[prefix+"day"] || ids[prefix+"count"] || ids[prefix+"collected"] {
		prefix = "_" + prefix
	}
	return prefix
}

func (d Dataset) qualityColumns(charts []Chart) []string {
	if d.DateField == "" {
		return nil
	}
	prefix := d.qualityPrefix(charts)
	cols := []string{"COUNT(*) AS " + prefix + "count", "CAST(MAX(`" + d.DateField + "`) AS STRING) AS " + prefix + "day"}
	if f := d.Freshness; f != nil {
		field := "`" + f.Field + "`"
		expr := "CAST(" + field + " AS STRING)"
		if d.Dimensions[f.Field].Type == "timestamp" {
			expr = "FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%SZ', " + field + ", 'UTC')"
		}
		// ISO date and clock sort chronologically. Keep them paired so a
		// backfill of an older day cannot make the latest day look fresh.
		latest := "MAX(CONCAT(CAST(`" + d.DateField + "` AS STRING), ' ', COALESCE(" + expr + ", '')))"
		cols = append(cols, "SUBSTR("+latest+", 12) AS "+prefix+"collected")
	}
	return cols
}

// Extract once per group from the request's decoded cache copy. Never include
// comparison rows or expose auxiliary keys in tables, CSV or drill-down data.
func (d Dataset) observation(charts []Chart, rows []Row, requested string, now time.Time) quality {
	q := quality{Status: "empty"}
	prefix := d.qualityPrefix(charts)
	for _, row := range rows {
		if charts[0].Type == "scorecard" && row["is_current"] != true {
			continue
		}
		count, hasCount := row[prefix+"count"].(float64)
		day, _ := row[prefix+"day"].(string)
		stamp, _ := row[prefix+"collected"].(string)
		delete(row, prefix+"count")
		delete(row, prefix+"day")
		delete(row, prefix+"collected")
		if hasCount && count == 0 {
			continue
		}
		q.Status = "unknown"
		if day > q.ReportDate {
			q.ReportDate = day
			q.CollectedAt = stamp
		} else if day == q.ReportDate && stamp > q.CollectedAt {
			q.CollectedAt = stamp
		}
	}
	if q.Status == "empty" || d.Freshness == nil {
		return q
	}
	f := d.Freshness
	zone, err := time.LoadLocation(f.Timezone)
	if err != nil {
		return q
	}
	target, err := time.ParseInLocation(time.DateOnly, requested, zone)
	if err != nil {
		return q
	}
	due := func(day time.Time) time.Time {
		clock, _ := time.ParseInLocation("2006-01-02 15:04", day.AddDate(0, 0, f.DayOffset).Format(time.DateOnly)+" "+f.ExpectedAt, zone)
		return clock.Add(time.Duration(f.GraceMinutes) * time.Minute)
	}
	deadline := due(target)
	q.Deadline = deadline.Format(time.RFC3339)
	q.notify = !now.Before(deadline) && now.Before(due(target.AddDate(0, 0, 1)))
	if _, err = time.Parse(time.DateOnly, q.ReportDate); err != nil || q.ReportDate > requested {
		return q
	}
	var collected time.Time
	switch d.Dimensions[f.Field].Type {
	case "date":
		collected, err = time.ParseInLocation(time.DateOnly, q.CollectedAt, zone)
	case "datetime":
		collected, err = time.ParseInLocation(time.DateTime, q.CollectedAt, zone)
	case "timestamp":
		collected, err = time.Parse(time.RFC3339, q.CollectedAt)
	}
	if err != nil || collected.After(now) {
		q.CollectedAt = ""
		if q.ReportDate < requested && !now.Before(deadline) {
			q.Status = "delayed"
		}
		return q
	}
	if d.Dimensions[f.Field].Type != "date" {
		q.CollectedAt = collected.In(zone).Format(time.RFC3339)
	}
	if q.ReportDate == requested && !collected.Before(target.AddDate(0, 0, f.DayOffset)) {
		q.Status = "normal"
	} else if !now.Before(deadline) {
		q.Status = "delayed"
	}
	return q
}
