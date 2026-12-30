package main

import (
	"database/sql"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

func (d directory) recipients(key, action, subject string, before, after auditState) map[string]int {
	out := map[string]int{}
	include := func(target string, n int) {
		if !group(target) {
			if target != "" {
				out[target] = n
			}
			return
		}
		if g := d[target]; g != nil {
			out[g.Owner] = n
			for email, role := range g.Members {
				out[email] = min(role, n)
			}
		}
	}
	switch action {
	case "request":
		if before.Pending == after.Pending {
			return out
		}
		r := d[key]
		for _, email := range append(keysOf(d[everyone].Members), d[everyone].Owner) {
			level := d.role(key, email)
			if email != subject && level >= r.Limits["approve"] && level >= after.Pending && level >= d.role(key, subject) {
				out[email] = after.Pending
			}
		}
	case "approve", "reject", "remove", "grant":
		if before.Role != after.Role || before.Pending != after.Pending {
			include(subject, after.Role)
		}
	case "transfer":
		include(before.Owner, manager)
		include(after.Owner, owner)
	}
	return out
}

func localMailbox() bool {
	return os.Getenv("FLOOKS_DEV_MAIL") == "1" && os.Getenv("SMTP_HOST") == "mailpit" && os.Getenv("SMTP_PORT") == "1025"
}

func (d directory) notify(tx *sql.Tx, event int64, key, action, subject string, before, after auditState) error {
	if action == "delete" {
		kind, resource, _ := strings.Cut(key, "/")
		if kind == "dashboard" || kind == "chart" || kind == "dataset" {
			if _, err := tx.Exec("DELETE FROM chart_threads WHERE "+kind+"=$1", resource); err != nil {
				return err
			}
		}
		if id, ok := strings.CutPrefix(key, "dashboard/"); ok {
			if _, err := tx.Exec("DELETE FROM briefings WHERE dashboard=$1", id); err != nil {
				return err
			}
		}
		if _, err := tx.Exec("DELETE FROM alert_rules WHERE scope=$1", key); err != nil {
			return err
		}
		_, err := tx.Exec("UPDATE notifications SET scope='' WHERE scope=$1", key)
		return err
	}
	signup := key == everyone && before.Pending > 0 && (action == "approve" || action == "reject" || action == "grant")
	for user, n := range d.recipients(key, action, subject, before, after) {
		kind := action
		if signup && action == "grant" {
			kind = "approve"
		}
		_, err := tx.Exec(`INSERT INTO notifications(recipient,event_id,scope,kind,level,mail_due)
 VALUES($1,$2,$3,$4,$5,CASE WHEN $6 THEN now() END) ON CONFLICT DO NOTHING`, user, event, key, kind, n, signup && localMailbox())
		if err != nil {
			return err
		}
	}
	return nil
}

// 가입 결과는 커밋된 알림만 로컬 테스트 메일함에 전달한다.
func (a *accounts) signupMail() {
	for range time.Tick(3 * time.Second) {
		var id int64
		var email, kind string
		err := a.db.QueryRow(`UPDATE notifications SET attempts=attempts+1,
 mail_due=CASE WHEN attempts<2 THEN now()+interval '1 minute' END
 WHERE id=(SELECT id FROM notifications WHERE mail_due<=now() ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
 RETURNING id,recipient,kind`).Scan(&id, &email, &kind)
		if err != nil {
			continue
		}
		result := "approved"
		if kind == "reject" {
			result = "declined"
		}
		if deliver(email, "Flooks registration "+result, "Your registration request was "+result+".") == nil {
			a.db.Exec("UPDATE notifications SET mail_due=NULL WHERE id=$1", id)
		}
	}
}

type notificationInput struct {
	Note      *noteInput `json:"note"`
	Schedule  *schedule  `json:"schedule"`
	Action    string     `json:"action"`
	ID        string     `json:"id"`
	Scope     string     `json:"scope"`
	Kind      string     `json:"kind"`
	Threshold float64    `json:"threshold"`
}

func (s *Server) notifications(w http.ResponseWriter, r *http.Request) {
	fail := func(code int) {
		w.WriteHeader(code)
		json.NewEncoder(w).Encode(Row{"error": "notifications unavailable"})
	}
	send := func(v any) { json.NewEncoder(w).Encode(v) }
	u := current(r)
	if s.accounts == nil || u.Email == "" || u.pat || !localRequest(r) {
		fail(403)
		return
	}
	db := s.accounts.db
	var input notificationInput
	if r.Method == "POST" {
		raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 128<<10))
		if err != nil || !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") || decode(raw, &input) != nil || input.Action == "" {
			fail(400)
			return
		}
	} else if r.Method != "GET" {
		fail(405)
		return
	}
	user := u.Email
	if input.Action == "all" {
		if _, e := db.Exec("UPDATE notifications SET read_at=now() WHERE recipient=$1 AND read_at IS NULL", user); e != nil {
			fail(503)
			return
		}
		send(Row{"ok": true})
		return
	}
	if input.Action == "" && r.URL.Query().Has("count") {
		var unread int
		if db.QueryRow("SELECT count(*) FROM notifications WHERE recipient=$1 AND read_at IS NULL", user).Scan(&unread) != nil {
			fail(503)
			return
		}
		send(Row{"unread": unread})
		return
	}
	c, warning := s.reload()
	if warning != "" || c == nil {
		fail(503)
		return
	}
	d, e := policy(db, false)
	if e != nil {
		fail(503)
		return
	}
	d.sync(c)
	if d.role(everyone, user) == 0 {
		fail(403)
		return
	}
	levels := d.effective(c, user)
	if id := r.URL.Query().Get("discussion"); id != "" {
		result, err := discussion(db, c, d, user, id, r.URL.Query().Get("thread"), input)
		if err == denied {
			fail(403)
			return
		}
		if err != nil {
			fail(503)
			return
		}
		send(result)
		return
	}
	if id := r.URL.Query().Get("schedules"); id != "" {
		result, err := scheduleSettings(db, c, user, id, levels, input)
		if err == denied {
			fail(403)
			return
		}
		if err != nil {
			fail(503)
			return
		}
		send(result)
		return
	}
	if input.Action == "subscribe" || input.Action == "unsubscribe" || r.Method == "GET" && r.URL.Query().Has("rules") {
		result, err := alertSettings(db, c, user, levels, input)
		if err == denied {
			fail(403)
			return
		}
		if err != nil {
			fail(503)
			return
		}
		send(result)
		return
	}
	var id, before int64
	if input.Action != "" {
		id, e = strconv.ParseInt(input.ID, 10, 64)
		if e != nil || id <= 0 || input.Action != "read" {
			fail(400)
			return
		}
		res, err := db.Exec("UPDATE notifications SET read_at=COALESCE(read_at,now()) WHERE recipient=$1 AND id=$2", user, id)
		if err != nil {
			fail(503)
			return
		}
		if n, _ := res.RowsAffected(); n == 0 {
			fail(404)
			return
		}
	} else if cursor := r.URL.Query().Get("before"); cursor != "" {
		before, e = strconv.ParseInt(cursor, 10, 64)
		if e != nil || before <= 0 {
			fail(400)
			return
		}
	}
	rows, err := db.Query(`SELECT id,scope,kind,level,created_at,read_at,briefing,
 CASE WHEN kind='request' THEN (SELECT subject FROM access_events WHERE access_events.id=notifications.event_id) END
 FROM notifications
 WHERE recipient=$1 AND ($2::bigint=0 OR id=$2) AND ($3::bigint=0 OR id<$3) ORDER BY id DESC LIMIT 31`, user, id, before)
	if err != nil {
		fail(503)
		return
	}
	defer rows.Close()
	items := []Row{}
	next := ""
	for rows.Next() {
		if len(items) == 30 {
			next = items[29]["id"].(string)
			break
		}
		var key, kind string
		var level int
		var created time.Time
		var read *time.Time
		var requester *string
		var brief []byte
		if rows.Scan(&id, &key, &kind, &level, &created, &read, &brief, &requester) != nil {
			fail(503)
			return
		}
		item := Row{"id": strconv.FormatInt(id, 10), "kind": kind, "level": level, "createdAt": created, "readAt": read, "signup": key == everyone}
		if dashboard, thread, ok := discussionTarget(c, levels, key); ok {
			item["scope"] = "dashboard/" + dashboard
			item["title"] = c.Dashboards[dashboard].Title
			item["thread"] = thread
		} else if title, ok := notificationTitle(c, levels, key); ok && (kind != "request" || d.role(key, user) >= max(level, d[key].Limits["approve"])) {
			if kind == "briefing" {
				var b briefing
				if json.Unmarshal(brief, &b) == nil && levels["chart/"+b.Chart] > 0 && levels["dataset/"+b.Dataset] > 0 && c.Charts[b.Chart].Dataset == b.Dataset {
					item["briefing"] = b
				}
			}
			item["title"] = title
			item["scope"] = key
			if requester != nil && d[key].Requests[*requester] == level {
				item["requester"] = *requester
			}
		}
		items = append(items, item)
	}
	if rows.Err() != nil {
		fail(503)
		return
	}
	send(Row{"items": items, "next": next})
}

func notificationTitle(c *Config, levels map[string]int, key string) (string, bool) {
	kind, id, _ := strings.Cut(key, "/")
	if levels[key] == 0 || !group(key) && !c.includes(kind, id) {
		return "", false
	}
	switch kind {
	case "dashboard":
		return c.Dashboards[id].Title, true
	case "dataset":
		return c.Datasets[id].Name, true
	case "chart":
		if title := c.Charts[id].Title; title != "" {
			return title, true
		}
	}
	return id, true
}
