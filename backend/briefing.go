package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"slices"
	"sort"
	"time"
)

type schedule struct {
	Chart   string              `json:"chart"`
	Group   string              `json:"group"`
	Filters map[string][]string `json:"filters"`
	Zone    string              `json:"zone"`
	At      string              `json:"at"`
	Days    []int               `json:"days"`
	Hours   int                 `json:"hours"`
	Limit   int64               `json:"limitMiB"`
	Daily   int64               `json:"dailyMiB"`
}

// Anchor each interval to local wall time, including across DST changes.
func (v schedule) next(now time.Time) (time.Time, error) {
	zone, err := time.LoadLocation(v.Zone)
	clock, e := time.Parse("15:04", v.At)
	if err != nil || v.Zone == "" || v.Zone == "Local" || e != nil || len(v.At) != 5 || !slices.Contains([]int{1, 3, 6, 12, 24}, v.Hours) || len(v.Days) > 7 || v.Limit < 1 || v.Limit > 1<<30 || v.Daily < 1 || v.Daily > 1<<30 {
		return time.Time{}, denied
	}
	for _, n := range v.Days {
		if n < 0 || n > 6 {
			return time.Time{}, denied
		}
	}
	today := now.In(zone)
	for offset := 0; offset <= 8; offset++ {
		day := today.AddDate(0, 0, offset)
		if !slices.Contains(v.Days, int(day.Weekday())) {
			continue
		}
		for hour := clock.Hour(); hour < 24; hour += v.Hours {
			t := time.Date(day.Year(), day.Month(), day.Day(), hour, clock.Minute(), 0, 0, zone)
			if t.Hour() == hour && t.After(now) {
				return t, nil
			}
		}
	}
	return time.Time{}, denied
}

func briefingOptions(c *Config, d Dashboard) map[string][]string {
	out := map[string][]string{}
	root := d.DatePicker.RangeId
	if root == "" {
		root = "primary"
	}
	for _, p := range d.Panels {
		a := c.Charts[p.Chart]
		ds := c.Datasets[a.Dataset]
		if d.DatePicker.Single || p.RangeId != "" && p.RangeId != root || a.Type != "scorecard" || a.TimeRange.Mode != "" || !ds.hasEnd() || alertType(c, a) != "below" {
			continue
		}
		fields := []string{}
		for _, other := range d.Panels {
			b := c.Charts[other.Chart]
			if b.Dataset != a.Dataset {
				continue
			}
			dims, _ := b.fields()
			for _, k := range dims {
				if k != ds.DateField && !slices.Contains(fields, k) {
					fields = append(fields, k)
				}
			}
		}
		out[p.Chart] = fields
	}
	return out
}

// A single grouped query returns both days plus independent totals, including
// ratios and distinct counts. Keep the original chart ID for scoped filters.
func (v schedule) plan(c *Config, id string, now time.Time) (Query, Range, error) {
	d := c.Dashboards[id]
	fields, ok := briefingOptions(c, d)[v.Chart]
	if !ok || v.Group != "" && !slices.Contains(fields, v.Group) {
		return Query{}, Range{}, denied
	}
	zone, err := time.LoadLocation(v.Zone)
	if err != nil {
		return Query{}, Range{}, denied
	}
	local := now.In(zone)
	span := Range{local.AddDate(0, 0, -2).Format(time.DateOnly), local.AddDate(0, 0, -1).Format(time.DateOnly)}
	for _, f := range d.Filters {
		vals, exists := v.Filters[f.Id]
		if !exists || f.Field == c.Datasets[f.Dataset].DateField && len(vals) > 0 {
			return Query{}, Range{}, denied
		}
	}
	r := Request{Dashboard: id, Charts: []string{v.Chart}, DateRange: span, Filters: v.Filters}
	if err = r.validate(c); err != nil {
		return Query{}, Range{}, denied
	}
	card := c.Charts[v.Chart]
	a := Chart{Id: v.Chart, Dataset: card.Dataset, Type: "table", Metrics: []string{card.Metric}, Filters: card.Filters, Columns: []string{c.Datasets[card.Dataset].DateField}}
	if v.Group != "" {
		a.Rows = []string{v.Group}
	}
	return c.build(r, []Chart{a}, nil), span, nil
}

func scheduleSettings(db *sql.DB, c *Config, user, id string, levels map[string]int, input notificationInput) (Row, error) {
	if levels["dashboard/"+id] == 0 || !c.includes("dashboard", id) {
		return nil, denied
	}
	switch input.Action {
	case "schedule":
		v := input.Schedule
		if v == nil {
			return nil, denied
		}
		now := time.Now()
		next, err := v.next(now)
		if err != nil {
			return nil, denied
		}
		if _, _, err = v.plan(c, id, now); err != nil {
			return nil, denied
		}
		if v.Filters == nil {
			v.Filters = map[string][]string{}
		}
		for key, values := range v.Filters {
			if values == nil {
				v.Filters[key] = []string{}
			}
		}
		raw, _ := json.Marshal(v)
		_, err = db.Exec(`INSERT INTO briefings(recipient,dashboard,settings,next_run) VALUES($1,$2,$3,$4)
 ON CONFLICT(recipient,dashboard) DO UPDATE SET settings=excluded.settings,next_run=excluded.next_run,reason='',revision=briefings.revision+1`, user, id, string(raw), next)
		if err != nil {
			return nil, err
		}
	case "unschedule":
		if _, err := db.Exec("UPDATE briefings SET next_run=NULL,settings='{}',reason='',revision=revision+1 WHERE recipient=$1 AND dashboard=$2", user, id); err != nil {
			return nil, err
		}
	case "":
	default:
		return nil, denied
	}
	out := Row{"options": briefingOptions(c, c.Dashboards[id])}
	var raw json.RawMessage
	var next *time.Time
	var reason string
	err := db.QueryRow("SELECT settings,next_run,reason FROM briefings WHERE recipient=$1 AND dashboard=$2", user, id).Scan(&raw, &next, &reason)
	if errors.Is(err, sql.ErrNoRows) {
		return out, nil
	}
	if err != nil {
		return nil, err
	}
	if next != nil {
		out["schedule"], out["next"] = raw, next
	}
	out["reason"] = reason
	return out, nil
}

type changeItem struct {
	Label string  `json:"label"`
	Delta float64 `json:"delta"`
}
type briefing struct {
	Label    string              `json:"label"`
	Format   string              `json:"format"`
	Group    string              `json:"group"`
	Chart    string              `json:"chart"`
	Dataset  string              `json:"dataset"`
	Day      string              `json:"day"`
	Filters  map[string][]string `json:"filters"`
	Reason   string              `json:"reason,omitempty"`
	Value    *float64            `json:"value,omitempty"`
	Previous *float64            `json:"previous,omitempty"`
	Changes  []changeItem        `json:"changes,omitempty"`
}

func (v schedule) message(c *Config, span Range) briefing {
	a := c.Charts[v.Chart]
	ds := c.Datasets[a.Dataset]
	metric := ds.Metrics[a.Metric]
	label := a.Title
	if label == "" {
		label = metric.Label
	}
	return briefing{Label: label, Format: metric.Format, Group: ds.Dimensions[v.Group].Label, Chart: v.Chart, Dataset: a.Dataset, Day: span.End, Filters: v.Filters}
}

func (v schedule) summarize(c *Config, span Range, rows []Row, now time.Time) (briefing, Row) {
	a := c.Charts[v.Chart]
	ds := c.Datasets[a.Dataset]
	b := v.message(c, span)
	var current []Row
	type pair [2]*float64
	byKey := map[string]pair{}
	var seenPrevious bool
	for _, r := range rows {
		day, _ := r[ds.DateField].(string)
		i := 0
		if day == span.End {
			current = append(current, r)
		} else if day == span.Start {
			i = 1
			seenPrevious = true
		} else {
			continue
		}
		n, ok := r[a.Metric].(float64)
		if !ok || math.IsNaN(n) || math.IsInf(n, 0) {
			continue
		}
		if r["_depth"] == float64(0) {
			if i == 0 {
				b.Value = &n
			} else {
				b.Previous = &n
			}
		} else if v.Group != "" {
			k := fmt.Sprint(r[v.Group])
			if r[v.Group] == nil {
				k = "(미지정)"
			}
			values := byKey[k]
			values[i] = &n
			byKey[k] = values
		}
	}
	q := ds.observation([]Chart{{Type: "table"}}, current, span.End, now)
	result := Row{"quality": q}
	if ds.Freshness != nil && q.Status != "normal" {
		b.Value, b.Previous = nil, nil
		b.Reason = map[string]string{"empty": "빈 결과", "unknown": "갱신 미확인", "delayed": "수집 지연"}[q.Status] + " · 수치 경보 보류"
	} else if b.Value == nil {
		b.Reason = "전일 데이터 없음"
	} else {
		result["value"] = *b.Value
		if seenPrevious && b.Previous != nil {
			for k, p := range byKey {
				var diff float64
				if p[0] != nil {
					diff += *p[0]
				}
				if p[1] != nil {
					diff -= *p[1]
				}
				if diff != 0 {
					b.Changes = append(b.Changes, changeItem{k, diff})
				}
			}
			sort.Slice(b.Changes, func(i, j int) bool {
				x, y := b.Changes[i], b.Changes[j]
				if math.Abs(x.Delta) == math.Abs(y.Delta) {
					return x.Label < y.Label
				}
				return math.Abs(x.Delta) > math.Abs(y.Delta)
			})
			b.Changes = b.Changes[:min(5, len(b.Changes))]
		}
	}
	return b, Row{v.Chart: result}
}
