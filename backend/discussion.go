package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const discussionSchema = `
 CREATE TABLE IF NOT EXISTS chart_threads(
 id bigserial PRIMARY KEY, dashboard text NOT NULL, chart text NOT NULL, dataset text NOT NULL,
 first_day text NOT NULL, last_day text NOT NULL, tag text NOT NULL, author text NOT NULL,
 resolved boolean NOT NULL DEFAULT false, updated timestamptz NOT NULL DEFAULT now());
 CREATE INDEX IF NOT EXISTS threads_dashboard ON chart_threads(dashboard,updated DESC);
 CREATE TABLE IF NOT EXISTS chart_posts(
 id bigserial PRIMARY KEY, thread bigint NOT NULL REFERENCES chart_threads ON DELETE CASCADE,
 author text NOT NULL, body text NOT NULL, mention text NOT NULL, snapshot jsonb NOT NULL,
 created timestamptz NOT NULL DEFAULT now());
 CREATE INDEX IF NOT EXISTS posts_thread ON chart_posts(thread,id);`

type noteSelection struct {
	Days      int                 `json:"days,omitempty"`
	Fixed     []Condition         `json:"fixed,omitempty"`
	DateRange Range               `json:"dateRange"`
	Filters   map[string][]string `json:"filters"`
	Batch     *int64              `json:"batch,omitempty"`
	Cross     []CrossSelection    `json:"cross"`
}
type noteInput struct {
	Chart    string          `json:"chart"`
	Tag      string          `json:"tag"`
	Start    string          `json:"start"`
	End      string          `json:"end"`
	Body     string          `json:"body"`
	Mention  string          `json:"mention"`
	Snapshot []noteSelection `json:"snapshot"`
}
type chartThread struct {
	ID       string `json:"id"`
	Chart    string `json:"chart"`
	Tag      string `json:"tag"`
	Start    string `json:"start"`
	End      string `json:"end"`
	Resolved bool   `json:"resolved"`
	Manage   bool   `json:"manage"`
	Count    int    `json:"count"`
	dataset  string
}

func discussionAccess(c *Config, levels map[string]int, id, chart, dataset string) bool {
	return levels["dashboard/"+id] > 0 && levels["chart/"+chart] > 0 && levels["dataset/"+dataset] > 0 && c.Charts[chart].Dataset == dataset && slices.ContainsFunc(c.Dashboards[id].Panels, func(p Panel) bool { return p.Chart == chart })
}

// Only opaque references go into the inbox. Recheck membership and the chart
// binding on every list/read, including after a dashboard has been edited.
func discussionTarget(c *Config, levels map[string]int, key string) (string, string, bool) {
	p := strings.Split(key, "/")
	if len(p) != 5 || p[0] != "discussion" || !discussionAccess(c, levels, p[1], p[2], p[3]) {
		return "", "", false
	}
	return p[1], p[4], true
}

func discussion(db *sql.DB, c *Config, d directory, user, id, focus string, input notificationInput) (Row, error) {
	levels := d.effective(c, user)
	if levels["dashboard/"+id] == 0 || !c.includes("dashboard", id) {
		return nil, denied
	}
	if focus != "" {
		n, e := strconv.ParseInt(focus, 10, 64)
		if e != nil || n <= 0 {
			return nil, denied
		}
	}
	if input.Action != "" {
		var err error
		focus, err = writeDiscussion(db, c, user, id, focus, input)
		if err != nil {
			return nil, err
		}
	}
	rows, err := db.Query(`SELECT t.id,t.chart,t.dataset,t.first_day,t.last_day,t.tag,t.resolved,
 t.author=$2 OR EXISTS(SELECT FROM chart_posts WHERE thread=t.id AND mention=$2),
 (SELECT count(*) FROM chart_posts WHERE thread=t.id)
 FROM chart_threads t WHERE dashboard=$1 ORDER BY updated DESC,t.id DESC`, id, user)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	threads := []chartThread{}
	found := false
	for rows.Next() {
		var t chartThread
		if err = rows.Scan(&t.ID, &t.Chart, &t.dataset, &t.Start, &t.End, &t.Tag, &t.Resolved, &t.Manage, &t.Count); err != nil {
			return nil, err
		}
		if !discussionAccess(c, levels, id, t.Chart, t.dataset) {
			continue
		}
		t.Manage = t.Manage || levels["dashboard/"+id] >= editor
		threads = append(threads, t)
		if t.ID == focus {
			found = true
		}
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	out := Row{"threads": threads}
	if !found {
		return out, nil
	}
	posts, err := db.Query("SELECT author,body,mention,snapshot,created FROM chart_posts WHERE thread=$1 ORDER BY id", focus)
	if err != nil {
		return nil, err
	}
	defer posts.Close()
	messages := []Row{}
	for posts.Next() {
		var author, body, mention string
		var snapshot json.RawMessage
		var created time.Time
		if err = posts.Scan(&author, &body, &mention, &snapshot, &created); err != nil {
			return nil, err
		}
		messages = append(messages, Row{"author": author, "body": body, "mention": mention, "snapshot": snapshot, "created": created})
	}
	out["focus"], out["posts"] = focus, messages
	return out, posts.Err()
}

func writeDiscussion(db *sql.DB, c *Config, user, id, focus string, input notificationInput) (string, error) {
	tx, err := db.Begin()
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	d, err := policy(tx, true)
	if err != nil {
		return "", err
	}
	d.sync(c)
	if d.role(everyone, user) == 0 || d.role("dashboard/"+id, user) == 0 {
		return "", denied
	}
	v := input.Note
	if v == nil {
		return "", denied
	}
	action := input.Action
	chart := v.Chart
	ds := c.Charts[chart].Dataset
	if action == "comment" {
		start, e := time.Parse(time.DateOnly, v.Start)
		end, e2 := time.Parse(time.DateOnly, v.End)
		if focus != "" || e != nil || e2 != nil || end.Before(start) || !slices.Contains([]string{"행사", "품절", "가격 변경", "메모"}, v.Tag) || !discussionAccess(c, d.effective(c, user), id, chart, ds) {
			return "", denied
		}
		err = tx.QueryRow(`INSERT INTO chart_threads(dashboard,chart,dataset,first_day,last_day,tag,author) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`, id, chart, ds, v.Start, v.End, v.Tag, user).Scan(&focus)
		if err != nil {
			return "", err
		}
	}
	if focus == "" {
		return "", denied
	}
	var resolved, manage bool
	err = tx.QueryRow(`SELECT chart,dataset,resolved,author=$3 OR EXISTS(SELECT FROM chart_posts WHERE thread=t.id AND mention=$3)
 FROM chart_threads t WHERE dashboard=$1 AND id=$2 FOR UPDATE`, id, focus, user).Scan(&chart, &ds, &resolved, &manage)
	if errors.Is(err, sql.ErrNoRows) {
		return "", denied
	}
	if err != nil {
		return "", err
	}
	if !discussionAccess(c, d.effective(c, user), id, chart, ds) {
		return "", denied
	}
	mention := ""
	switch action {
	case "comment", "reply":
		v.Body = strings.TrimSpace(v.Body)
		mention = strings.ToLower(strings.TrimSpace(v.Mention))
		if resolved || v.Chart != chart || v.Body == "" || utf8.RuneCountInString(v.Body) > 2000 || len(v.Snapshot) < 1 || len(v.Snapshot) > 2 {
			return "", denied
		}
		for i, s := range v.Snapshot {
			a := c.Charts[chart]
			v.Snapshot[i].Fixed = a.Filters
			v.Snapshot[i].Days = a.TimeRange.Days
			for _, f := range c.Dashboards[id].Filters {
				if !applies(f, chart) {
					delete(s.Filters, f.Id)
				}
			}
			r := Request{Dashboard: id, Charts: []string{chart}, DateRange: s.DateRange, Filters: s.Filters, Batch: s.Batch, Cross: s.Cross}
			if r.validate(c) != nil {
				return "", denied
			}
		}
		if mention != "" {
			var active bool
			if err = tx.QueryRow("SELECT EXISTS(SELECT FROM accounts WHERE email=$1 AND active)", mention).Scan(&active); err != nil {
				return "", err
			}
			if !active || d.role(everyone, mention) == 0 || d.role("dashboard/"+id, mention) == 0 {
				return "", denied
			}
		}
		raw, _ := json.Marshal(v.Snapshot)
		if _, err = tx.Exec("INSERT INTO chart_posts(thread,author,body,mention,snapshot) VALUES($1,$2,$3,$4,$5)", focus, user, v.Body, mention, string(raw)); err != nil {
			return "", err
		}
	case "resolve", "reopen":
		if (!manage && d.role("dashboard/"+id, user) < editor) || resolved == (action == "resolve") {
			return "", denied
		}
		resolved = !resolved
	default:
		return "", denied
	}
	if _, err = tx.Exec("UPDATE chart_threads SET updated=now(),resolved=$2 WHERE id=$1", focus, resolved); err != nil {
		return "", err
	}
	recipient := ""
	if action == "comment" {
		recipient = d["dashboard/"+id].Owner
		if group(recipient) && d[recipient] != nil {
			recipient = d[recipient].Owner
		}
	}
	rows, err := tx.Query(`SELECT email FROM accounts WHERE active AND email<>$2 AND (email=$3 OR email IN
 (SELECT author FROM chart_posts WHERE thread=$1 UNION SELECT mention FROM chart_posts WHERE thread=$1))`, focus, user, recipient)
	if err != nil {
		return "", err
	}
	defer rows.Close()
	var targets []string
	for rows.Next() {
		var email string
		if err = rows.Scan(&email); err != nil {
			return "", err
		}
		if d.role(everyone, email) > 0 && d.role("dashboard/"+id, email) > 0 {
			targets = append(targets, email)
		}
	}
	if err = rows.Err(); err != nil {
		return "", err
	}
	for _, target := range targets {
		kind := action
		if target == mention {
			kind = "mention"
		}
		key := strings.Join([]string{"discussion", id, chart, ds, focus}, "/")
		if _, err = tx.Exec("INSERT INTO notifications(recipient,scope,kind) VALUES($1,$2,$3)", target, key, kind); err != nil {
			return "", err
		}
	}
	return focus, tx.Commit()
}
