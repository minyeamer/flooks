package main

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"

	"github.com/lib/pq"
)

// nil은 계정 기능이 꺼졌거나 관리자일 때만 사용한다.
type grants map[string]string

func (g grants) edits(id string) bool { return g == nil || g[id] == "edit" }
func scoped(u identity) bool          { return u.Email != "" && u.Role != "admin" }

func (s *Server) access(r *http.Request) (grants, error) {
	u := current(r)
	if !scoped(u) {
		return nil, nil
	}
	rows, e := s.accounts.db.QueryContext(r.Context(), "SELECT dashboard,permission FROM dashboard_shares WHERE email=$1", u.Email)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	g := grants{}
	for rows.Next() {
		var id, p string
		if e = rows.Scan(&id, &p); e != nil {
			return nil, e
		}
		if u.Role != "editor" {
			p = "view"
		}
		g[id] = p
	}
	return g, rows.Err()
}

// 원본 캐시는 변경하지 않고 접근 가능한 보고서가 참조하는 리소스만 반환한다.
func (g grants) visible(c *Config) *Config {
	if g == nil {
		return c
	}
	v := &Config{map[string]Dataset{}, map[string]Chart{}, map[string]Dashboard{}}
	for id := range g {
		d, ok := c.Dashboards[id]
		if !ok {
			continue
		}
		v.Dashboards[id] = d
		for _, p := range d.Panels {
			a := c.Charts[p.Chart]
			v.Charts[p.Chart] = a
			v.Datasets[a.Dataset] = c.Datasets[a.Dataset]
		}
		for _, f := range d.Filters {
			v.Datasets[f.Dataset] = c.Datasets[f.Dataset]
		}
	}
	return v
}
func (c *Config) includes(kind, id string) bool {
	switch kind {
	case "dashboard":
		_, ok := c.Dashboards[id]
		return ok
	case "chart":
		_, ok := c.Charts[id]
		return ok
	case "dataset":
		_, ok := c.Datasets[id]
		return ok
	}
	return false
}

func (g grants) allows(c *Config, b batch) bool {
	if b.Preview != nil && !g.edits(b.Preview.Dashboard) {
		return false
	}
	for _, op := range b.Operations {
		id := op.ID
		if op.Action == "addPanel" {
			if op.Dashboard != "" {
				id = op.Dashboard
			}
			if !g.edits(id) {
				return false
			}
			continue
		}
		switch op.Resource {
		case "dashboard":
			if !g.edits(id) || op.Action == "create" || op.Action == "delete" {
				return false
			}
		case "chart":
			if op.Action == "create" {
				continue
			}
			found := false
			for board, d := range c.Dashboards {
				for _, p := range d.Panels {
					if p.Chart == id {
						if !g.edits(board) {
							return false
						}
						found = true
					}
				}
			}
			if !found {
				return false
			}
		default:
			return false
		}
	}
	return true
}

// 편집자가 다른 보고서의 차트나 데이터셋을 패널·필터로 끌어오지 못하게 한다.
func (g grants) validResult(old, next *Config, b batch) bool {
	created := map[string]bool{}
	attached := map[string]bool{}
	for _, op := range b.Operations {
		if op.Action == "create" && op.Resource == "chart" {
			created[objectID(op.Data)] = true
		}
	}
	for id, d := range next.Dashboards {
		if !g.edits(id) {
			continue
		}
		original := grants{id: "edit"}.visible(old)
		for _, p := range d.Panels {
			if !original.includes("chart", p.Chart) && !created[p.Chart] {
				return false
			}
			if !original.includes("dataset", next.Charts[p.Chart].Dataset) {
				return false
			}
			attached[p.Chart] = true
		}
		for _, f := range d.Filters {
			if !original.includes("dataset", f.Dataset) {
				return false
			}
		}
	}
	for id := range created {
		if !attached[id] {
			return false
		}
	}
	for _, op := range b.Operations {
		if op.Resource == "chart" && op.Action != "delete" && op.Action != "create" && !attached[op.ID] {
			return false
		}
	}
	return true
}

func (s *Server) sharing(w http.ResponseWriter, r *http.Request, id string) {
	send := func(n int, v any) { w.WriteHeader(n); json.NewEncoder(w).Encode(v) }
	fail := func(n int, msg string) { send(n, Row{"error": msg}) }
	u := current(r)
	if u.Role != "admin" || u.pat || s.accounts == nil {
		fail(403, "administrator session required")
		return
	}
	var input struct {
		Email      string `json:"email"`
		Permission string `json:"permission"`
	}
	if r.Method == "POST" {
		raw, e := io.ReadAll(http.MaxBytesReader(w, r.Body, 4096))
		if e != nil || !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") || decode(raw, &input) != nil || address(input.Email) == "" || (input.Permission != "view" && input.Permission != "edit" && input.Permission != "none") {
			fail(400, "invalid sharing request")
			return
		}
	} else if r.Method != "GET" {
		fail(405, "expected GET or POST")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	c, e := load("config")
	if e != nil {
		fail(500, "cannot load dashboards")
		return
	}
	if !c.includes("dashboard", id) {
		fail(404, "unknown dashboard")
		return
	}
	db := s.accounts.db
	problem := func() { fail(503, "sharing unavailable") }
	if r.Method == "POST" {
		email := address(input.Email)
		if input.Permission == "none" {
			_, e = db.Exec("DELETE FROM dashboard_shares WHERE dashboard=$1 AND email=$2", id, email)
		} else {
			result, err := db.Exec(`INSERT INTO dashboard_shares(dashboard,email,permission)
 SELECT $1,email,$3 FROM accounts WHERE email=$2 AND active AND role!='admin' AND (role='editor' OR $3='view')
 ON CONFLICT(dashboard,email) DO UPDATE SET permission=EXCLUDED.permission`, id, email, input.Permission)
			if err != nil {
				problem()
				return
			}
			if n, _ := result.RowsAffected(); n == 0 {
				fail(400, "ineligible account or permission")
				return
			}
		}
		if e != nil {
			problem()
			return
		}
	}
	rows, e := db.Query(`SELECT accounts.email,role,active,COALESCE(permission,'none') FROM accounts
 LEFT JOIN dashboard_shares ON dashboard=$1 AND dashboard_shares.email=accounts.email
 WHERE role!='admin' ORDER BY accounts.email`, id)
	if e != nil {
		problem()
		return
	}
	defer rows.Close()
	list := []Row{}
	for rows.Next() {
		var email, role, p string
		var active bool
		if rows.Scan(&email, &role, &active, &p) != nil {
			problem()
			return
		}
		list = append(list, Row{"email": email, "role": role, "active": active, "permission": p})
	}
	if rows.Err() != nil {
		problem()
		return
	}
	send(200, list)
}

// API로 ID를 삭제하거나 재사용할 때 이전 공유 설정이 따라가지 않도록 한다.
func (s *Server) clearShares(ops []operation) error {
	if s.accounts == nil {
		return nil
	}
	var ids []string
	for _, op := range ops {
		if op.Resource != "dashboard" {
			continue
		}
		switch op.Action {
		case "delete":
			ids = append(ids, op.ID)
		case "create":
			ids = append(ids, objectID(op.Data))
		}
	}
	if len(ids) == 0 {
		return nil
	}
	_, e := s.accounts.db.Exec("DELETE FROM dashboard_shares WHERE dashboard=ANY($1)", pq.Array(ids))
	return e
}
