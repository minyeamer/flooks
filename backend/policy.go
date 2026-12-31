package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
)

const everyone = "group/default"
const viewer = 1
const editor = 2
const manager = 3
const owner = 4

type rules struct {
	ReportViews map[string]map[string]bool `json:"reportViews,omitempty"`
	Owner       string                     `json:"owner"`
	Members     map[string]int             `json:"members"`
	Requests    map[string]int             `json:"requests"`
	Limits      map[string]int             `json:"limits"`
	Force       bool                       `json:"force"`
}
type directory map[string]*rules

func owned(by string) *rules {
	return &rules{Owner: by, Members: map[string]int{}, Requests: map[string]int{}, Limits: map[string]int{"approve": manager, "grant": manager, "remove": manager, "force": manager}}
}
func group(k string) bool { return strings.HasPrefix(k, "group/") }
func (d directory) role(k, user string) int {
	r := d[k]
	if r == nil {
		return 0
	}
	if r.Owner == user {
		return owner
	}
	level := r.Members[user]
	if !group(k) {
		if group(r.Owner) {
			level = max(level, d.role(r.Owner, user))
		}
		for who, v := range r.Members {
			if group(who) {
				level = max(level, min(v, d.role(who, user)))
			}
		}
	}
	return level
}
func (d directory) forced(user string) bool {
	for k, r := range d {
		if group(k) && r.Force && d.role(k, user) > 0 {
			return true
		}
	}
	return false
}
func (d directory) sync(c *Config) {
	for kind, ids := range map[string][]string{"report": keysOf(c.Reports), "dashboard": keysOf(c.Dashboards), "chart": keysOf(c.Charts), "dataset": keysOf(c.Datasets)} {
		for _, id := range ids {
			k := kind + "/" + id
			if d[k] == nil {
				d[k] = owned(d[everyone].Owner)
			}
		}
	}
}
func keysOf[T any](m map[string]T) []string {
	var ids []string
	for id := range m {
		ids = append(ids, id)
	}
	return ids
}

// 상속은 대시보드에서 차트로, 차트에서 데이터셋으로만 흐른다.
func (d directory) effective(c *Config, user string) map[string]int {
	levels := map[string]int{}
	for k := range d {
		levels[k] = d.role(k, user)
	}
	d.reportLevels(c, user, levels)
	inherit := func(k string, n int) { levels[k] = max(levels[k], min(n, editor)) }
	for id, b := range c.Dashboards {
		n := levels["dashboard/"+id]
		for _, p := range b.Panels {
			inherit("chart/"+p.Chart, n)
		}
		for _, f := range b.Filters {
			inherit("dataset/"+f.Dataset, n)
		}
	}
	for id, a := range c.Charts {
		inherit("dataset/"+a.Dataset, levels["chart/"+id])
	}
	return levels
}

func (a *accounts) migrate(admin string) error {
	tx, e := a.db.Begin()
	if e != nil {
		return e
	}
	defer tx.Rollback()
	_, e = tx.Exec(`ALTER TABLE accounts ADD COLUMN IF NOT EXISTS password_hash bytea,
 ADD COLUMN IF NOT EXISTS mfa boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS failures int NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS blocked_until timestamptz,
 ADD COLUMN IF NOT EXISTS reset_hash bytea,
 ADD COLUMN IF NOT EXISTS reset_sent timestamptz,
 ADD COLUMN IF NOT EXISTS reset_attempts integer NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS verified boolean NOT NULL DEFAULT false;
 CREATE TABLE IF NOT EXISTS access_events(
 id bigserial PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 actor text NOT NULL, scope text NOT NULL, action text NOT NULL, subject text NOT NULL, changes jsonb NOT NULL);
 CREATE INDEX IF NOT EXISTS access_events_scope ON access_events(scope,id DESC);
 CREATE TABLE IF NOT EXISTS notifications(
 id bigserial PRIMARY KEY, recipient text NOT NULL REFERENCES accounts(email),
 event_id bigint REFERENCES access_events(id), scope text NOT NULL, kind text NOT NULL,
 level int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 read_at timestamptz, mail_due timestamptz, attempts int NOT NULL DEFAULT 0,
 UNIQUE(recipient,event_id));
 CREATE INDEX IF NOT EXISTS notifications_user ON notifications(recipient,id DESC);
 CREATE INDEX IF NOT EXISTS notifications_unread ON notifications(recipient) WHERE read_at IS NULL;
 CREATE INDEX IF NOT EXISTS notifications_mail ON notifications(mail_due) WHERE mail_due IS NOT NULL;
 CREATE TABLE IF NOT EXISTS alert_rules(
 recipient text NOT NULL REFERENCES accounts(email), scope text NOT NULL, kind text NOT NULL,
 threshold double precision NOT NULL, triggered boolean NOT NULL DEFAULT false,
 PRIMARY KEY(recipient,scope,kind));
 CREATE TABLE IF NOT EXISTS access_policy(id int PRIMARY KEY CHECK(id=1), doc jsonb NOT NULL);
 LOCK TABLE access_policy IN EXCLUSIVE MODE;` + briefingSchema + discussionSchema)
	if e != nil {
		return e
	}
	var exists bool
	if e = tx.QueryRow("SELECT EXISTS(SELECT FROM access_policy)").Scan(&exists); e != nil {
		return e
	}
	if exists {
		return tx.Commit()
	}
	var first string
	if e = tx.QueryRow("SELECT email FROM accounts WHERE active AND role='admin' ORDER BY (email=$1) DESC,email LIMIT 1", admin).Scan(&first); e != nil {
		return e
	}
	d := directory{everyone: owned(first)}
	rows, e := tx.Query("SELECT email,role FROM accounts")
	if e != nil {
		return e
	}
	for rows.Next() {
		var email, role string
		if e = rows.Scan(&email, &role); e != nil {
			return e
		}
		if email != first {
			d[everyone].Members[email] = map[string]int{"admin": manager, "editor": editor, "viewer": viewer}[role]
		}
	}
	if e = rows.Err(); e != nil {
		return e
	}
	rows, e = tx.Query("SELECT dashboard,email,permission FROM dashboard_shares")
	if e != nil {
		return e
	}
	for rows.Next() {
		var id, email, p string
		if e = rows.Scan(&id, &email, &p); e != nil {
			return e
		}
		k := "dashboard/" + id
		if d[k] == nil {
			d[k] = owned(first)
		}
		d[k].Members[email] = map[string]int{"view": viewer, "edit": editor}[p]
	}
	if e = rows.Err(); e != nil {
		return e
	}
	if c, err := load("config"); err == nil {
		d.sync(c)
		for k, r := range d {
			if !group(k) {
				for u, n := range d[everyone].Members {
					if n == manager {
						r.Members[u] = manager
					}
				}
			}
		}
	}
	raw, _ := json.Marshal(d)
	if _, e = tx.Exec("INSERT INTO access_policy VALUES(1,$1)", string(raw)); e != nil {
		return e
	}
	return tx.Commit()
}

type reader interface{ QueryRow(string, ...any) *sql.Row }

func policy(db reader, lock bool) (directory, error) {
	q := "SELECT doc FROM access_policy WHERE id=1"
	if lock {
		q += " FOR UPDATE"
	}
	var raw []byte
	if e := db.QueryRow(q).Scan(&raw); e != nil {
		return nil, e
	}
	var d directory
	e := json.Unmarshal(raw, &d)
	return d, e
}
func (d directory) write(tx *sql.Tx) error {
	raw, e := json.Marshal(d)
	if e != nil {
		return e
	}
	_, e = tx.Exec("UPDATE access_policy SET doc=$1 WHERE id=1", string(raw))
	return e
}

type decision struct {
	Dashboards           []string `json:"dashboards,omitempty"`
	Key, Action, Subject string
	Level                int
	Limits               map[string]int
	Force                bool
}

var denied = errors.New("permission denied")

func (d directory) apply(actor string, x decision) error {
	k, target, n := x.Key, x.Subject, x.Level
	r := d[k]
	if x.Action == "create" {
		if !group(k) || r != nil || len(k) > 100 || strings.TrimSpace(k[6:]) == "" || strings.ContainsAny(k[6:], "/@\r\n") {
			return denied
		}
		d[k] = owned(actor)
		return nil
	}
	if r == nil {
		return denied
	}
	level := d.role(k, actor)
	if x.Action == "request" {
		if k == everyone || n < viewer || n > manager || level >= n {
			return denied
		}
		r.Requests[actor] = n
		return nil
	}
	if level == 0 {
		return denied
	}
	switch x.Action {
	case "limits":
		if level != owner {
			return denied
		}
		for action := range r.Limits {
			if x.Limits[action] < viewer || x.Limits[action] > owner {
				return denied
			}
		}
		for action := range r.Limits {
			r.Limits[action] = x.Limits[action]
		}
		return nil
	case "force":
		if !group(k) || level < r.Limits["force"] {
			return denied
		}
		r.Force = x.Force
		return nil
	case "transfer":
		if level != owner || target == r.Owner || group(k) && (group(target) || r.Members[target] == 0) || group(target) && d.role(target, actor) < manager {
			return denied
		}
		r.Members[r.Owner] = manager
		delete(r.ReportViews, target)
		delete(r.Members, target)
		delete(r.Requests, target)
		r.Owner = target
		return nil
	}
	if target == "" || target == actor || target == r.Owner || group(target) && (group(k) || d[target] == nil) || d.role(k, target) > level {
		return denied
	}
	switch x.Action {
	case "approve", "reject":
		if level < r.Limits["approve"] || r.Requests[target] == 0 {
			return denied
		}
		n = r.Requests[target]
		if x.Action == "reject" {
			delete(r.Requests, target)
			return nil
		}
	case "grant":
		if level < r.Limits["grant"] {
			return denied
		}
	case "remove":
		if level < r.Limits["remove"] || r.Members[target] == 0 {
			return denied
		}
		if k == everyone {
			for _, item := range d {
				if item.Owner == target {
					return denied
				}
			}
			for _, item := range d {
				delete(item.ReportViews, target)
				delete(item.Members, target)
				delete(item.Requests, target)
			}
		}
		delete(r.ReportViews, target)
		delete(r.Members, target)
		return nil
	default:
		return denied
	}
	if n < viewer || n > min(level, manager) || n < r.Members[target] && level < r.Limits["remove"] {
		return denied
	}
	r.Members[target] = n
	delete(r.Requests, target)
	return nil
}
