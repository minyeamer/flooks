package main

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
)

func (s *Server) manage(w http.ResponseWriter, r *http.Request) {
	fail := func(code int, msg string) { w.WriteHeader(code); json.NewEncoder(w).Encode(Row{"error": msg}) }
	u := current(r)
	if s.accounts == nil || u.Email == "" || u.pat {
		fail(403, "session required")
		return
	}
	var x decision
	if r.Method == "POST" {
		if !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") || json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&x) != nil {
			fail(400, "invalid request")
			return
		}
		if !group(x.Subject) {
			x.Subject = address(x.Subject)
		}
	} else if r.Method != "GET" {
		fail(405, "invalid method")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	problem := func() { fail(503, "policy unavailable") }
	c, e := load("config")
	if e != nil {
		problem()
		return
	}
	tx, e := s.accounts.db.Begin()
	if e != nil {
		problem()
		return
	}
	defer tx.Rollback()
	d, e := policy(tx, r.Method == "POST")
	if e != nil {
		problem()
		return
	}
	d.sync(c)
	if d.role(everyone, u.Email) == 0 {
		fail(403, "membership required")
		return
	}
	if key := r.URL.Query().Get("audit"); r.Method == "GET" && key != "" {
		d.audit(tx, w, r, u.Email, key)
		return
	}
	if r.Method == "POST" {
		if x.Action == "shareDashboards" {
			if e = d.shareReport(c, u.Email, x); e == nil {
				e = d.record(tx, u.Email, x.Key, x.Action, x.Subject, auditState{}, auditState{Role: viewer})
			}
		} else {
			e = d.change(tx, u.Email, x)
			if e == nil && x.Dashboards != nil {
				if x.Action != "grant" {
					e = denied
				} else {
					e = d.shareReport(c, u.Email, x)
				}
			}
		}
		if e != nil {
			fail(403, "invalid target or insufficient permission")
			return
		}
		if e = d.write(tx); e != nil {
			problem()
			return
		}
	}
	levels := d.effective(c, u.Email)
	result := map[string]Row{}
	for k, v := range d {
		kind, id, _ := strings.Cut(k, "/")
		if !group(k) && (!c.includes(kind, id) || levels[k] == 0) {
			continue
		}
		level := d.role(k, u.Email)
		out := Row{"level": levels[k], "direct": level, "requested": v.Requests[u.Email]}
		if level > 0 {
			out["limits"] = v.Limits
			out["owner"] = v.Owner
			out["force"] = v.Force
			if level >= v.Limits["grant"] || level >= v.Limits["remove"] || level == owner {
				out["members"] = v.Members
				if len(v.ReportViews) > 0 && level >= manager {
					visible := map[string][]string{}
					for who, ids := range v.ReportViews {
						for _, bid := range c.Reports[id].Dashboards {
							if ids[bid] && levels["dashboard/"+bid] > 0 {
								visible[who] = append(visible[who], bid)
							}
						}
					}
					out["reportViews"] = visible
				}
			}
			if level >= v.Limits["approve"] {
				out["requests"] = v.Requests
			}
		}
		result[k] = out
	}
	if e = tx.Commit(); e != nil {
		problem()
		return
	}
	json.NewEncoder(w).Encode(result)
}
func (d directory) change(tx *sql.Tx, actor string, x decision) error {
	if x.Action == "request" || x.Action == "force" || x.Action == "limits" || x.Action == "create" {
		x.Subject = ""
	}
	if x.Action != "request" && x.Action != "force" && x.Action != "limits" && x.Action != "create" {
		if group(x.Subject) {
			if d[x.Subject] == nil {
				return denied
			}
		} else {
			var ok bool
			if err := tx.QueryRow("SELECT active OR ($2 AND verified) FROM accounts WHERE email=$1 FOR UPDATE", x.Subject, x.Key == everyone).Scan(&ok); err != nil || !ok {
				return denied
			}
		}
	}
	subject := x.Subject
	if x.Action == "request" {
		subject = actor
	}
	before := d[x.Key].state(x.Action, subject)
	// 기본 그룹에서 탈퇴하면 다른 모든 직접 권한과 대기 중인 요청도 삭제된다.
	if x.Key == everyone && x.Action == "remove" {
		for key, r := range d {
			if key != everyone && (r.Members[subject] > 0 || r.Requests[subject] > 0) {
				if err := d.record(tx, actor, key, "remove", subject, r.state("remove", subject), auditState{}); err != nil {
					return err
				}
			}
		}
	}
	if err := d.apply(actor, x); err != nil {
		return err
	}
	if x.Key == everyone {
		for _, email := range []string{x.Subject, actor} {
			if email == "" {
				continue
			}
			n := d.role(everyone, email)
			role := []string{"viewer", "viewer", "editor", "admin", "admin"}[n]
			if _, err := tx.Exec("UPDATE accounts SET active=$2,role=$3,reset_hash=CASE WHEN $2 THEN reset_hash END WHERE email=$1", email, n > 0, role); err != nil {
				return err
			}
		}
	}
	// 강제 인증이나 그룹 편입으로 새 정책이 적용되면 기존 세션과 개인 토큰도 종료한다.
	if group(x.Key) {
		if x.Action == "force" && x.Force {
			for email := range d[everyone].Members {
				if d.role(x.Key, email) > 0 {
					if _, err := tx.Exec("DELETE FROM credentials WHERE email=$1", email); err != nil {
						return err
					}
				}
			}
			if d.role(x.Key, d[everyone].Owner) > 0 {
				if _, err := tx.Exec("DELETE FROM credentials WHERE email=$1", d[everyone].Owner); err != nil {
					return err
				}
			}
		}
		if x.Subject != "" {
			if _, err := tx.Exec("DELETE FROM credentials WHERE email=$1", x.Subject); err != nil {
				return err
			}
		}
	}
	return d.record(tx, actor, x.Key, x.Action, subject, before, d[x.Key].state(x.Action, subject))
}

// 파일 저장 실패 시 소유자 변경도 롤백한다.
func (s *Server) persist(r *http.Request, b batch, old, next *Config, save func() error) error {
	ops := b.Operations
	if s.accounts == nil {
		return save()
	}
	tx, e := s.accounts.db.Begin()
	if e != nil {
		return e
	}
	defer tx.Rollback()
	d, e := policy(tx, true)
	if e != nil {
		return e
	}
	actor := current(r).Email
	if len(b.ReportShares) > 0 {
		d.sync(old)
		if err := d.addedShares(old, next, actor, b); err != nil {
			return err
		}
		for who := range b.ReportShares {
			if err := d.record(tx, actor, target(ops[0]), "shareDashboards", who, auditState{}, auditState{Role: viewer}); err != nil {
				return err
			}
		}
	}
	by, err := url.PathUnescape(r.Header.Get("X-Flooks-Owner"))
	if err != nil {
		return denied
	}
	if by == "" {
		by = actor
	} else if !group(by) || d.role(by, actor) < editor {
		return denied
	}
	if r.Header.Get("X-Flooks-Owner") == "" {
		for _, op := range ops {
			if strings.HasPrefix(target(op), "dashboard/") && op.Action != "create" {
				if item := d[target(op)]; item != nil && group(item.Owner) && d.role(item.Owner, actor) >= editor {
					by = item.Owner
				}
			}
		}
	}
	for _, op := range ops {
		key := target(op)
		before := d[key].state(op.Action, "")
		switch op.Action {
		case "delete":
			delete(d, target(op))
		case "create":
			d[target(op)] = owned(by)
		default:
			continue
		}
		if err := d.record(tx, actor, key, op.Action, "", before, d[key].state(op.Action, "")); err != nil {
			return err
		}
	}
	d.pruneReports(next, ops)
	if e = d.write(tx); e != nil {
		return e
	}
	if e = save(); e != nil {
		return e
	}
	return tx.Commit()
}

// 일반 편집자는 SQL, 계산식과 원본 컬럼을 건드리지 않고 표시 이름과 문서만 수정할 수 있다.
func datasetLabels(c *Config, op operation) bool {
	if op.Resource != "dataset" || op.Action != "patch" {
		return false
	}
	var patch map[string]json.RawMessage
	if json.Unmarshal(op.Data, &patch) != nil || patch == nil {
		return false
	}
	valid := func(raw json.RawMessage) bool {
		var v string
		return json.Unmarshal(raw, &v) == nil && strings.TrimSpace(v) != ""
	}
	for k, raw := range patch {
		if k == "name" && valid(raw) {
			continue
		}
		switch k {
		case "description", "origin", "dbtDescription", "dbtModel", "dbtGeneratedAt":
			var text string
			if json.Unmarshal(raw, &text) != nil {
				return false
			}
			continue
		case "freshness":
			var f *Freshness
			if decode(raw, &f) != nil {
				return false
			}
			continue
		case "dbtParents":
			var parents []string
			if json.Unmarshal(raw, &parents) != nil {
				return false
			}
			continue
		}
		if k != "metrics" && k != "dimensions" {
			return false
		}
		fields := c.Datasets[op.ID].Dimensions
		if k == "metrics" {
			fields = c.Datasets[op.ID].Metrics
		}
		var edits map[string]map[string]json.RawMessage
		if json.Unmarshal(raw, &edits) != nil || edits == nil {
			return false
		}
		for id, props := range edits {
			if _, ok := fields[id]; !ok || len(props) == 0 {
				return false
			}
			for key, value := range props {
				if key == "label" && valid(value) {
					continue
				}
				switch key {
				case "unit", "aggregation", "numerator", "denominator", "aggregationNote":
					var text string
					if k != "metrics" || json.Unmarshal(value, &text) != nil {
						return false
					}
				case "description", "origin", "dbtColumn", "dbtDescription", "dbtType":
					var text string
					if json.Unmarshal(value, &text) != nil {
						return false
					}
				default:
					return false
				}
			}
		}
	}
	return true
}
