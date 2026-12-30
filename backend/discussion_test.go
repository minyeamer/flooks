package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestPostgresDiscussion(t *testing.T) {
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
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := db.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`CREATE TEMP TABLE accounts(email text PRIMARY KEY,active boolean);
 INSERT INTO accounts VALUES('alice',true),('bob',true),('eve',true),('lead',true),('admin',true);
 CREATE TEMP TABLE notifications(id bigserial PRIMARY KEY,recipient text,scope text,kind text,level int DEFAULT 0,created_at timestamptz DEFAULT now(),read_at timestamptz,event_id bigint,briefing jsonb);
 CREATE TEMP TABLE access_policy(id int PRIMARY KEY,doc jsonb);
 CREATE TEMP TABLE access_events(id bigint,subject text);` + strings.ReplaceAll(discussionSchema, "CREATE TABLE IF NOT EXISTS", "CREATE TEMP TABLE IF NOT EXISTS"))
	const dash = "dashboard/sales_summary"
	d := directory{everyone: owned("admin"), dash: owned("admin"), "chart/payment_amount": owned("bob")}
	for _, u := range []string{"alice", "bob", "eve", "lead"} {
		d[everyone].Members[u] = viewer
		d[dash].Members[u] = viewer
	}
	d[dash].Members["lead"] = editor
	save := func() {
		raw, _ := json.Marshal(d)
		exec("INSERT INTO access_policy VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET doc=excluded.doc", string(raw))
	}
	save()
	t.Chdir("../examples")
	s := Server{accounts: &accounts{db: db}}
	call := func(user, path, body string, code int) string {
		t.Helper()
		method := "GET"
		if body != "" {
			method = "POST"
		}
		r := httptest.NewRequest(method, "http://localhost/api/v1/notifications"+path, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Origin", "http://localhost")
		w := httptest.NewRecorder()
		s.handle(w, r.WithContext(context.WithValue(r.Context(), accountKey{}, identity{Email: user})))
		if w.Code != code {
			t.Fatalf("%s %s %d %s", user, path, w.Code, w.Body.String())
		}
		return w.Body.String()
	}
	const path = "?discussion=sales_summary"
	const note = `{"action":"comment","note":{"chart":"payment_amount","start":"2026-12-01","end":"2026-12-02","tag":"행사","body":"special","mention":"bob","snapshot":[{"dateRange":{"start":"2026-12-01","end":"2026-12-02"},"filters":{"shop":["private"]}}]}}`
	page := call("alice", path, note, 200)
	if !strings.Contains(page, "special") || !strings.Contains(page, "private") {
		t.Fatal(page)
	}
	if inbox := call("admin", "", "", 200); !strings.Contains(inbox, `"kind":"comment"`) {
		t.Fatal(inbox)
	}
	const thread = path + "&thread=1"
	inbox := call("bob", "", "", 200)
	if !strings.Contains(inbox, `"thread":"1"`) || !strings.Contains(inbox, "mention") || strings.Contains(inbox, "private") || strings.Contains(inbox, "special") {
		t.Fatal(inbox)
	}
	const resolve = `{"action":"resolve","note":{}}`
	call("eve", thread, resolve, 403)
	call("alice", path, strings.Replace(note, "2026-12-02", "2025-12-01", 1), 403)
	reply := strings.NewReplacer("comment", "reply", "special", "answer", "private", "changed", "bob", "alice").Replace(note)
	page = call("bob", thread, reply, 200)
	if !strings.Contains(page, "private") || !strings.Contains(page, "changed") || !strings.Contains(page, "answer") {
		t.Fatal(page)
	}
	if !strings.Contains(call("bob", thread, resolve, 200), `"resolved":true`) {
		t.Fatal("resolve failed")
	}
	call("bob", thread, resolve, 403)
	call("alice", thread, reply, 403)
	call("lead", thread, `{"action":"reopen","note":{}}`, 200)
	call("eve", thread, strings.Replace(reply, `"mention":"alice"`, `"mention":""`, 1), 200)
	if inbox := call("alice", "", "", 200); !strings.Contains(inbox, `"kind":"reply"`) {
		t.Fatal(inbox)
	}
	if !strings.Contains(call("alice", "", "", 200), "resolve") {
		t.Fatal("missing resolution notice")
	}
	delete(d[dash].Members, "bob")
	save()
	call("bob", thread, "", 403)
	call("bob", thread, reply, 403)
	call("alice", path, note, 403)
	inbox = call("bob", "", "", 200)
	for _, field := range []string{"title", "thread", "scope", "private", "special"} {
		if strings.Contains(inbox, field) {
			t.Fatal(inbox)
		}
	}
}
