package main

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"math"
	"strconv"
	"strings"
	"time"
)

func alertType(c *Config, a Chart) string {
	if a.Type != "scorecard" {
		return ""
	}
	if c.Datasets[a.Dataset].Metrics[a.Metric].Format == "date" || a.Format == "date" {
		return "stale"
	}
	return "below"
}
func alertSettings(db *sql.DB, c *Config, user string, levels map[string]int, x notificationInput) (Row, error) {
	if x.Action != "" {
		kind, id, _ := strings.Cut(x.Scope, "/")
		if levels[x.Scope] == 0 || !c.includes(kind, id) {
			return nil, denied
		}
		switch kind {
		case "dataset":
			if x.Kind != "freshness" || x.Action == "subscribe" && c.Datasets[id].Freshness == nil {
				return nil, denied
			}
			x.Threshold = 0
		case "chart":
			if x.Kind == "" || x.Kind != "failure" && alertType(c, c.Charts[id]) != x.Kind {
				return nil, denied
			}
		default:
			return nil, denied
		}
		if x.Action == "unsubscribe" {
			_, e := db.Exec("DELETE FROM alert_rules WHERE recipient=$1 AND scope=$2 AND kind=$3", user, x.Scope, x.Kind)
			return Row{"ok": true}, e
		}
		if x.Kind == "stale" && (x.Threshold < 0 || x.Threshold > 3650 || math.Trunc(x.Threshold) != x.Threshold) {
			return nil, denied
		}
		_, e := db.Exec(`INSERT INTO alert_rules(recipient,scope,kind,threshold) VALUES($1,$2,$3,$4)
 ON CONFLICT(recipient,scope,kind) DO UPDATE SET threshold=excluded.threshold,triggered=false
 WHERE alert_rules.threshold<>excluded.threshold`, user, x.Scope, x.Kind, x.Threshold)
		return Row{"ok": true}, e
	}
	options := map[string]Row{}
	for id, a := range c.Charts {
		key := "chart/" + id
		if title, ok := notificationTitle(c, levels, key); ok {
			options[key] = Row{"title": title, "type": alertType(c, a)}
		}
	}
	for id, d := range c.Datasets {
		key := "dataset/" + id
		if title, ok := notificationTitle(c, levels, key); ok && d.Freshness != nil {
			options[key] = Row{"title": title, "type": "freshness"}
		}
	}
	rows, e := db.Query("SELECT scope,kind,threshold FROM alert_rules WHERE recipient=$1 ORDER BY scope,kind", user)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	rules := []Row{}
	for rows.Next() {
		var key, kind string
		var threshold float64
		if e = rows.Scan(&key, &kind, &threshold); e != nil {
			return nil, e
		}
		if options[key] != nil {
			rules = append(rules, Row{"scope": key, "kind": kind, "threshold": threshold})
		}
	}
	return Row{"options": options, "rules": rules}, rows.Err()
}

// 오류나 누락된 수치를 0으로 간주하지 않는다.
func alertCondition(kind string, threshold float64, result Row, today string) (bool, bool) {
	if kind == "failure" {
		return result["error"] != nil, true
	}
	if q, ok := result["quality"].(quality); ok && kind == "below" && q.Status == "delayed" {
		return false, false
	}
	if result["error"] != nil || result["value"] == nil {
		return false, false
	}
	raw := fmt.Sprint(result["value"])
	if kind == "stale" {
		date, e := time.Parse(time.DateOnly, raw)
		day, err := time.Parse(time.DateOnly, today)
		return day.Sub(date).Hours() > threshold*24, e == nil && err == nil
	}
	n, e := strconv.ParseFloat(raw, 64)
	return n < threshold, e == nil && !math.IsNaN(n) && !math.IsInf(n, 0)
}

func (a *accounts) evaluateAlerts(ctx context.Context, user string, c *Config, d Dashboard, result Row) {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	if err := a.checkAlerts(ctx, user, c, d, result); err != nil && ctx.Err() == nil {
		log.Print("alert evaluation failed")
	}
}
func (a *accounts) checkAlerts(ctx context.Context, user string, c *Config, d Dashboard, result Row) error {
	zone, err := time.LoadLocation(d.Timezone)
	if err != nil {
		return err
	}
	today := time.Now().In(zone).Format(time.DateOnly)
	rows, err := a.db.QueryContext(ctx, "SELECT scope,kind,threshold,triggered FROM alert_rules WHERE recipient=$1", user)
	if err != nil {
		return err
	}
	defer rows.Close()
	type transition struct {
		key, kind string
		threshold float64
		active    bool
	}
	var changes []transition
	for rows.Next() {
		var v transition
		var previous bool
		if err = rows.Scan(&v.key, &v.kind, &v.threshold, &previous); err != nil {
			return err
		}
		var ok bool
		if v.kind == "freshness" {
			v.active, ok = freshnessCondition(c, strings.TrimPrefix(v.key, "dataset/"), result)
		} else {
			id := strings.TrimPrefix(v.key, "chart/")
			r, found := result[id].(Row)
			if !found || v.kind != "failure" && alertType(c, c.Charts[id]) != v.kind {
				continue
			}
			v.active, ok = alertCondition(v.kind, v.threshold, r, today)
		}
		if ok && v.active != previous {
			changes = append(changes, v)
		}
	}
	if rows.Err() != nil {
		return rows.Err()
	}
	for _, v := range changes {
		kind := v.kind
		if !v.active {
			kind += "_recovered"
		}
		_, err = a.db.ExecContext(ctx, `WITH changed AS (
 UPDATE alert_rules SET triggered=$4 WHERE recipient=$1 AND scope=$2 AND kind=$3 AND threshold=$5 AND triggered<>$4 RETURNING recipient,scope)
 INSERT INTO notifications(recipient,scope,kind) SELECT recipient,scope,$6 FROM changed`, user, v.key, v.kind, v.active, v.threshold, kind)
		if err != nil {
			return err
		}
	}
	return nil
}

// A current batch in any visible panel proves arrival. Empty, failed and
// historical queries cannot resolve an outstanding incident.
func freshnessCondition(c *Config, dataset string, results Row) (bool, bool) {
	if c.Datasets[dataset].Freshness == nil {
		return false, false
	}
	delayed := false
	for id, raw := range results {
		if c.Charts[id].Dataset != dataset {
			continue
		}
		result, _ := raw.(Row)
		q, ok := result["quality"].(quality)
		if !ok || !q.notify {
			continue
		}
		if q.Status == "normal" {
			return false, true
		}
		if q.Status == "delayed" {
			delayed = true
		}
	}
	return delayed, delayed
}
