package main

import (
	"encoding/json"
	"net/http"
	"strings"
)

// 이전 계정 목록과 대시보드 공유 API도 같은 권한 정책을 사용한다.
func (a *accounts) legacy(w http.ResponseWriter, r *http.Request, u identity, k string, x decision) {
	fail := func(n int) { w.WriteHeader(n); json.NewEncoder(w).Encode(Row{"error": "access denied"}) }
	if u.pat || u.Email == "" {
		fail(403)
		return
	}
	tx, e := a.db.Begin()
	if e != nil {
		fail(503)
		return
	}
	defer tx.Rollback()
	d, e := policy(tx, true)
	if e != nil {
		fail(503)
		return
	}
	if k != everyone {
		c, e := load("config")
		if e != nil || !c.includes("dashboard", strings.TrimPrefix(k, "dashboard/")) {
			fail(404)
			return
		}
		d.sync(c)
	}
	if d.role(everyone, u.Email) < manager || d.role(k, u.Email) < manager {
		fail(403)
		return
	}
	if r.Method == "POST" {
		if x.Subject == "" || x.Action == "" {
			fail(400)
			return
		}
		if e = d.change(tx, u.Email, x); e != nil {
			fail(403)
			return
		}
		if e = d.write(tx); e != nil {
			fail(503)
			return
		}
	} else if r.Method != "GET" {
		fail(405)
		return
	}
	rows, e := tx.Query("SELECT email,role,active FROM accounts WHERE active OR verified ORDER BY email")
	if e != nil {
		fail(503)
		return
	}
	defer rows.Close()
	list := []Row{}
	for rows.Next() {
		var email, role string
		var active bool
		if rows.Scan(&email, &role, &active) != nil {
			fail(503)
			return
		}
		item := Row{"email": email, "role": role, "active": active}
		if k != everyone {
			item["permission"] = []string{"none", "view", "edit", "edit", "edit"}[d.role(k, email)]
		}
		list = append(list, item)
	}
	if rows.Err() != nil || tx.Commit() != nil {
		fail(503)
		return
	}
	json.NewEncoder(w).Encode(list)
}
func (s *Server) legacyShare(w http.ResponseWriter, r *http.Request, id string) {
	if s.accounts == nil {
		w.WriteHeader(403)
		return
	}
	x := decision{Key: "dashboard/" + id}
	if r.Method == "POST" {
		var in struct{ Email, Permission string }
		if !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") || json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&in) != nil {
			w.WriteHeader(400)
			return
		}
		x.Subject = address(in.Email)
		switch in.Permission {
		case "view":
			x.Action = "grant"
			x.Level = viewer
		case "edit":
			x.Action = "grant"
			x.Level = editor
		case "none":
			x.Action = "remove"
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.accounts.legacy(w, r, current(r), x.Key, x)
}
