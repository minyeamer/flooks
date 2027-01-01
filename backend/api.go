package main

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

func (s *Server) v1(w http.ResponseWriter, r *http.Request, path string) {
	send := func(code int, v any) { w.WriteHeader(code); json.NewEncoder(w).Encode(v) }
	fail := func(code int, msg string) { send(code, Row{"error": msg, "status": code}) }
	if path == "docs" || path == "openapi.json" {
		apiDocs(w, r, path)
		return
	}
	token := os.Getenv("FLOOKS_API_TOKEN")
	auth := r.Header.Get("Authorization")
	trusted := token != "" && subtle.ConstantTimeCompare([]byte(auth), []byte("Bearer "+token)) == 1
	user := current(r)
	if user.Email != "" {
		trusted = user.pat
	}
	if auth != "" && !trusted {
		fail(401, "invalid API token")
		return
	}
	if !localRequest(r) && !(trusted && r.Header.Get("Origin") == "" && localHost(r.Host)) {
		fail(403, "local origin or API token required")
		return
	}
	if strings.HasPrefix(path, "sharing/") {
		s.legacyShare(w, r, strings.TrimPrefix(path, "sharing/"))
		return
	}
	if path == "access" {
		s.manage(w, r)
		return
	}
	name, id, detail := strings.Cut(path, "/")
	kind := map[string]string{"datasets": "dataset", "charts": "chart", "dashboards": "dashboard", "reports": "report"}[name]
	preview := path == "dataset-preview"
	multi := path == "batch" || path == "validate"
	if !preview && !multi && kind == "" || detail && !validID.MatchString(id) {
		fail(404, "unknown endpoint")
		return
	}
	read := r.Method == "GET"
	edit := r.URL.Query().Get("view") == "edit"
	if (!read || edit) && (!s.editor || !canEdit(r) && s.accounts == nil) {
		fail(403, "editor disabled")
		return
	}
	admin := (user.Role == "admin" || user.Email == "" && trusted) && os.Getenv("FLOOKS_DATASET_WRITE") == "1"
	if (preview || kind == "dataset" && edit) && (!admin || !s.editor) {
		fail(403, forbidden.Error())
		return
	}
	if preview && r.Method != "POST" {
		fail(405, "expected POST")
		return
	}
	inspect := r.URL.Query().Get("inspect")
	var b batch
	if !read {
		media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if r.Method != "DELETE" && media != "application/json" {
			fail(415, "expected application/json")
			return
		}
		data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4<<20))
		if err != nil {
			fail(413, "request too large")
			return
		}
		if preview {
			var input previewInput
			if err = decode(data, &input); err != nil {
				fail(400, err.Error())
				return
			}
			result, err := s.store.preview(r.Context(), input)
			if err != nil {
				fail(400, err.Error())
				return
			}
			send(200, result)
			return
		}
		if multi {
			if r.Method != "POST" {
				fail(405, "expected POST")
				return
			}
			if err = decode(data, &b); err != nil {
				fail(400, err.Error())
				return
			}
		} else {
			action := map[string]string{"POST": "create", "PATCH": "patch", "DELETE": "delete"}[r.Method]
			if action == "" || detail == (action == "create") {
				fail(405, "invalid resource method")
				return
			}
			b.Operations = []operation{{Action: action, Resource: kind, ID: id, Data: data}}
		}
		if len(b.Operations) > 500 || len(b.Operations) == 0 && path != "validate" && b.Revision == "" {
			fail(400, "expected up to 500 operations")
			return
		}
		if match := r.Header.Get("If-Match"); match != "" {
			tag := strings.Trim(match, "\"")
			if tag == "" || b.Revision != "" && tag != b.Revision {
				fail(409, conflict.Error())
				return
			}
			b.Revision = tag
		}
		b.DryRun = b.DryRun || path == "validate" || r.URL.Query().Get("dryRun") == "true"
		if inspect != "" && (path != "validate" || b.Preview == nil || inspect != "sql" && inspect != "run") {
			fail(400, "inspection requires validate, one preview and sql or run")
			return
		}
		if b.Preview != nil && !b.DryRun {
			fail(400, "preview requires validation")
			return
		}
	} else if multi {
		fail(405, "expected POST")
		return
	}

	s.mu.Lock()
	locked := true
	defer func() {
		if locked {
			s.mu.Unlock()
		}
	}()
	if s.editor {
		if err := recoverSave("config"); err != nil {
			fail(500, err.Error())
			return
		}
	}
	all, rev, err := snapshot("config")
	if err != nil {
		fail(500, err.Error())
		return
	}
	original, err := all.validate()
	if err != nil {
		fail(400, err.Error())
		return
	}
	g, err := s.access(r, original)
	if err != nil {
		fail(503, "sharing unavailable")
		return
	}
	if read {
		if user.Email != "" && !user.pat {
			w.Header().Set("X-Flooks-Sharing", "enabled")
		}
		if s.editor && g.writes("/create") {
			w.Header().Set("X-Flooks-Editor", "enabled")
			if admin {
				w.Header().Set("X-Flooks-Dataset-Write", "enabled")
			}
		}
		w.Header().Set("ETag", `"`+rev+`"`)
		cfg := g.visible(original)
		if g != nil && kind == "dashboard" && !detail {
			w.Header().Set("X-Flooks-Shared", "enabled")
			var editable []string
			for key := range cfg.Dashboards {
				if s.editor && g.edits(key) {
					editable = append(editable, key)
				}
			}
			w.Header().Set("X-Flooks-Editable", strings.Join(editable, ","))
		}
		if detail && !cfg.includes(kind, id) {
			fail(404, notFound.Error())
			return
		}
		if edit && g != nil && (!detail || !g.writes(kind+"/"+id)) {
			fail(403, "dashboard edit denied")
			return
		}
		if kind == "report" {
			if r.URL.Query().Get("view") == "navigation" && detail {
				report := cfg.Reports[id]
				items := make([]Row, 0, len(report.Dashboards))
				for _, bid := range report.Dashboards {
					item := report.Items[bid]
					row := Row{"id": bid, "title": cfg.Dashboards[bid].Title}
					if item.Label != "" {
						row["title"] = item.Label
					}
					if item.Section != "" {
						row["section"] = item.Section
					}
					if item.Icon != "" {
						row["icon"] = item.Icon
					}
					items = append(items, row)
				}
				out := Row{"id": id, "title": report.Title, "dashboards": items}
				if len(report.Bindings) > 0 {
					out["bindings"] = report.Bindings
				}
				send(200, out)
				return
			}
			if r.URL.Query().Get("view") == "history" {
				fail(400, "unsupported report view")
				return
			}
			if detail {
				report := cfg.Reports[id]
				if edit && len(report.Dashboards) != len(original.Reports[id].Dashboards) {
					fail(403, "report contains inaccessible dashboards")
					return
				}
				send(200, report)
			} else {
				send(200, cfg.Reports)
			}
			return
		}
		if detail && r.URL.Query().Get("view") == "history" {
			if !s.editor || !g.writes(kind+"/"+id) || s.accounts == nil && !canEdit(r) {
				fail(403, "edit permission required")
				return
			}
			vs, e := versions("config", kind, id, "")
			if e != nil {
				fail(500, "변경 이력을 읽지 못했습니다.")
				return
			}
			now, e := all.currentState(kind, id)
			if e != nil {
				fail(400, "invalid resource")
				return
			}
			for i, v := range vs {
				_, vs[i].Blocked = restoreOperation(original, kind, id, now, v.Before, admin)
				if kind == "dataset" && !admin {
					if g == nil {
						vs[i].Blocked = "데이터셋 쓰기 권한이 필요합니다."
					}
					redactState(v.Before)
					redactState(v.After)
				}
			}
			if kind == "dataset" && !admin {
				redactState(now)
			}
			send(200, Row{"versions": vs, "current": now, "affected": affected(cfg, kind, id), "revision": rev})
			return
		}
		if kind == "dashboard" && detail && edit {

			doc, usage, e := all.document(id, rev)
			if e != nil {
				fail(404, e.Error())
				return
			}
			// 공유할 차트도 동일한 revision의 원문을 사용한다.
			catalog, err := all.resources("chart")
			if err != nil {
				fail(400, err.Error())
				return
			}
			available := map[string]json.RawMessage{}
			for key, entry := range catalog {
				if _, used := doc.Charts[key]; !used && g.writes("chart/"+key) {
					available[key] = entry.value
				}
			}
			if g != nil {
				maps.DeleteFunc(usage, func(key string, _ int) bool { return !cfg.includes("chart", key) })
			}
			params := map[string]any{}
			sums := map[string][]string{}
			for k, d := range cfg.Datasets {
				for name, metric := range d.Metrics {
					if sumExpr.MatchString(metric.Expression) {
						sums[k] = append(sums[k], name)
					}
				}
				slices.Sort(sums[k])
				params[k] = slices.Sorted(maps.Keys(d.Parameters))
			}
			send(200, Row{"sumMetrics": sums, "parameterNames": params, "document": doc, "availableCharts": available, "usage": usage, "datasets": public(cfg), "resolved": cfg.Dashboards[id]})
			return
		}
		entries, e := all.resources(kind)
		if e != nil {
			fail(400, e.Error())
			return
		}
		result := Row{}
		if kind == "dataset" && !admin {
			for k, v := range public(cfg) {
				result[k] = v
			}
		} else {
			for k, v := range entries {
				if cfg.includes(kind, k) {
					if kind == "dataset" && !g.writes("dataset/"+k) {
						result[k] = public(cfg)[k]
					} else {
						result[k] = v.value
					}
				}
			}
		}
		if detail {
			if _, ok := result[id]; !ok {
				fail(404, notFound.Error())
				return
			}
			if kind == "dataset" && edit {
				path := filepath.Join(filepath.Dir(entries[id].path), cfg.Datasets[id].Sql)
				send(200, Row{"dataset": result[id], "sqlText": string(all[path])})
				return
			}
			send(200, result[id])
			return
		}
		send(200, result)
		return
	}
	if b.Revision != "" && b.Revision != rev {
		fail(409, conflict.Error())
		return
	}
	restored := ""
	for _, op := range b.Operations {
		if op.Action != "restore" {
			continue
		}
		var input struct {
			Version string `json:"version"`
		}
		if len(b.Operations) != 1 || b.Preview != nil || b.Revision == "" || decode(op.Data, &input) != nil || input.Version == "" {
			fail(400, "restore requires one target, version and revision")
			return
		}
		if !g.writes(target(op)) || !original.includes(op.Resource, op.ID) {
			fail(403, "edit permission required")
			return
		}
		restored = input.Version
		vs, e := versions("config", op.Resource, op.ID, restored)
		if e != nil || len(vs) != 1 {
			fail(404, "version unavailable")
			return
		}
		now, e := all.currentState(op.Resource, op.ID)
		if e != nil {
			fail(400, "invalid resource")
			return
		}
		resolved, reason := restoreOperation(original, op.Resource, op.ID, now, vs[0].Before, admin)
		if reason != "" {
			fail(403, reason)
			return
		}
		b.Operations[0] = resolved
	}
	if g != nil {
		if !g.allows(original, b) {
			fail(403, "dashboard edit denied")
			return
		}
	}
	before := maps.Clone(all)
	for i, op := range b.Operations {
		if err = all.change(op, admin || g != nil && (datasetLabels(original, op) || op.Resource == "dataset" && op.Action == "delete" && g.manages(target(op)))); err != nil {
			code := 400
			switch {
			case errors.Is(err, duplicate):
				code = 409
			case errors.Is(err, notFound):
				code = 404
			case errors.Is(err, forbidden):
				code = 403
			}
			fail(code, fmt.Sprintf("operations[%d]: %v", i, err))
			return
		}
	}
	cfg, err := all.validate()
	if err != nil && restored != "" {
		op := b.Operations[0]
		deps := affected(g.visible(original), op.Resource, op.ID)
		msg := "현재 설정과 호환되지 않아 복원할 수 없습니다. 필드와 차트 참조를 확인하세요."
		if len(deps) > 0 {
			msg += " 관련 항목 · " + strings.Join(deps, ", ")
		}
		fail(400, msg)
		return
	}
	if err != nil {
		if g != nil && strings.HasPrefix(err.Error(), "reports/") {
			fail(400, "invalid report or dashboard reference")
			return
		}
		fail(400, err.Error())
		return
	}
	if g != nil && !g.validResult(original, cfg, b) {
		fail(403, "resource outside dashboard scope")
		return
	}
	if len(b.ReportShares) > 0 {
		if s.accounts == nil || user.Email == "" || user.pat || b.Preview != nil {
			fail(403, "session required")
			return
		}
		if b.DryRun {
			d, e := policy(s.accounts.db, false)
			if e != nil {
				fail(503, "sharing unavailable")
				return
			}
			d.sync(original)
			if d.addedShares(original, cfg, user.Email, b) != nil {
				fail(403, "invalid report sharing")
				return
			}
		}
	}
	if b.Preview != nil {
		s.mu.Unlock()
		locked = false
		q := b.Preview
		if len(q.Charts) != 1 {
			fail(400, "expected one chart")
			return
		}
		if err = q.validate(cfg); err != nil {
			fail(400, err.Error())
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 120*time.Second)
		defer cancel()
		if inspect != "" {
			result, err := s.inspect(ctx, cfg, *q, inspect == "run")
			if err != nil {
				fail(502, "chart execution failed")
				return
			}
			send(200, result)
			return
		}
		send(200, s.query(ctx, cfg, *q))
		return
	}
	changes := difference(before, all)
	code := 200
	if !b.DryRun {
		if err = s.persist(r, b, original, cfg, func() error { return saveFiles("config", rev, changes, author(r), restored) }); err != nil {
			if errors.Is(err, denied) {
				fail(403, err.Error())
				return
			}
			if errors.Is(err, conflict) {
				fail(409, err.Error())
			} else {
				fail(500, err.Error())
			}
			return
		}
		s.config = cfg
		if !multi && r.Method == "POST" {
			code = 201
		}
	}
	send(code, Row{"saved": !b.DryRun, "valid": true, "changedFiles": len(changes)})
}
