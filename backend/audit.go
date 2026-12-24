package main

import (
	"database/sql"
	"encoding/json"
	"maps"
	"net/http"
	"strconv"
	"time"
)

// 요청 본문 전체를 보관하지 않고 대상 권한의 변경 전후만 기록한다.
type auditState struct {
	Owner   string         `json:"owner,omitempty"`
	Role    int            `json:"role,omitempty"`
	Pending int            `json:"pending,omitempty"`
	Force   bool           `json:"force,omitempty"`
	Limits  map[string]int `json:"limits,omitempty"`
}

func (r *rules) state(action, subject string) auditState {
	if r == nil {
		return auditState{}
	}
	switch action {
	case "limits":
		return auditState{Limits: maps.Clone(r.Limits)}
	case "force":
		return auditState{Force: r.Force}
	case "create", "delete", "transfer":
		return auditState{Owner: r.Owner}
	default:
		return auditState{Role: r.Members[subject], Pending: r.Requests[subject]}
	}
}

func (d directory) record(tx *sql.Tx, actor, key, action, subject string, before, after auditState) error {
	raw, err := json.Marshal([]auditState{before, after})
	if err != nil {
		return err
	}
	var id int64
	err = tx.QueryRow("INSERT INTO access_events(actor,scope,action,subject,changes) VALUES($1,$2,$3,$4,$5) RETURNING id", actor, key, action, subject, string(raw)).Scan(&id)
	if err != nil {
		return err
	}
	return d.notify(tx, id, key, action, subject, before, after)
}

func (d directory) canAudit(key, user string) bool {
	if key == "*" {
		return d.role(everyone, user) == owner
	}
	return d.role(everyone, user) > 0 && d.role(key, user) >= manager
}

func (d directory) audit(tx *sql.Tx, w http.ResponseWriter, r *http.Request, user, key string) {
	fail := func(n int) { w.WriteHeader(n); json.NewEncoder(w).Encode(Row{"error": "audit unavailable"}) }
	if !d.canAudit(key, user) {
		fail(403)
		return
	}
	var before int64
	if v := r.URL.Query().Get("before"); v != "" {
		n, e := strconv.ParseInt(v, 10, 64)
		if e != nil || n <= 0 {
			fail(400)
			return
		}
		before = n
	}
	// 같은 ID로 새로 만든 리소스의 관리자는 삭제 전 이력을 조회할 수 없다.
	rows, e := tx.Query(`SELECT id,created_at,actor,scope,action,subject,changes FROM access_events
 WHERE ($1='*' OR (scope=$1 AND id>COALESCE(
   (SELECT max(id) FROM access_events WHERE scope=$1 AND action='delete'),0)))
 AND ($2::bigint=0 OR id<$2) ORDER BY id DESC LIMIT 31`, key, before)
	if e != nil {
		fail(503)
		return
	}
	defer rows.Close()
	list := []Row{}
	var next string
	for rows.Next() {
		if len(list) == 30 {
			next = list[29]["id"].(string)
			break
		}
		var id, actor, k, action, subject string
		var at time.Time
		var changes []byte
		if rows.Scan(&id, &at, &actor, &k, &action, &subject, &changes) != nil {
			fail(503)
			return
		}
		list = append(list, Row{"id": id, "at": at, "actor": actor, "key": k, "action": action, "subject": subject, "changes": json.RawMessage(changes)})
	}
	if rows.Err() != nil || rows.Close() != nil || tx.Commit() != nil {
		fail(503)
		return
	}
	json.NewEncoder(w).Encode(Row{"events": list, "next": next})
}
