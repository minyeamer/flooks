package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"strings"
	"time"
)

type draft struct {
	Revision  string                     `json:"revision"`
	Dashboard json.RawMessage            `json:"dashboard"`
	Charts    map[string]json.RawMessage `json:"charts"`
	Preview   *Request                   `json:"preview,omitempty"`
}

func objectID(b []byte) string {
	var obj struct {
		Id string `json:"id"`
	}
	if json.Unmarshal(b, &obj) != nil {
		return ""
	}
	return obj.Id
}

func pretty(v any) []byte {
	b, _ := json.MarshalIndent(v, "", "  ")
	return append(b, '\n')
}

func (all files) document(id, rev string) (draft, map[string]int, error) {
	doc := draft{Revision: rev, Charts: map[string]json.RawMessage{}}
	used := map[string]int{}
	for path, b := range all {
		if !strings.HasSuffix(path, ".json") {
			continue
		}
		switch {
		case strings.HasPrefix(path, "dashboards/"):
			var d Dashboard
			if err := decode(b, &d); err != nil {
				return doc, nil, fmt.Errorf("%s: %w", path, err)
			}
			if d.Id == id {
				doc.Dashboard = b
				for _, p := range d.Panels {
					doc.Charts[p.Chart] = nil
				}
			}
			for _, p := range d.Panels {
				used[p.Chart]++
			}
		}
	}
	if doc.Dashboard == nil {
		return doc, nil, errors.New("unknown dashboard")
	}
	for path, b := range all {
		if !strings.HasPrefix(path, "charts/") || !strings.HasSuffix(path, ".json") {
			continue
		}
		var list []json.RawMessage
		if err := decode(b, &list); err != nil {
			return doc, nil, fmt.Errorf("%s: %w", path, err)
		}
		for _, a := range list {
			k := objectID(a)
			if _, ok := doc.Charts[k]; ok {
				doc.Charts[k] = a
			}
			used[k] += 0
		}
	}
	return doc, used, nil
}

// 문서 ID로만 원본을 찾는다. 삭제된 배치의 차트 원본은 남긴다.
func (all files) apply(old, next draft, used map[string]int) (files, error) {
	var d Dashboard
	if err := decode(next.Dashboard, &d); err != nil {
		return nil, err
	}
	if d.Id != objectID(old.Dashboard) {
		return nil, errors.New("dashboard id mismatch")
	}
	refs := map[string]bool{}
	for _, p := range d.Panels {
		refs[p.Chart] = true
	}
	var extra []json.RawMessage
	for k, a := range next.Charts {
		if k != objectID(a) || !refs[k] {
			return nil, fmt.Errorf("invalid chart reference %q", k)
		}
		if _, exists := used[k]; exists {
			if old.Charts[k] == nil {
				return nil, fmt.Errorf("duplicate chart id %q", k)
			}
		} else {
			extra = append(extra, a)
		}
	}
	changes := files{}
	for path, b := range all {
		if !strings.HasSuffix(path, ".json") {
			continue
		}
		if strings.HasPrefix(path, "dashboards/") && objectID(b) == d.Id {
			if !bytes.Equal(pretty(next.Dashboard), pretty(old.Dashboard)) {
				changes[path] = pretty(next.Dashboard)
			}
		}
		if !strings.HasPrefix(path, "charts/") {
			continue
		}
		var list []json.RawMessage
		if err := decode(b, &list); err != nil {
			return nil, err
		}
		dirty := false
		for i, a := range list {
			if v := next.Charts[objectID(a)]; v != nil && !bytes.Equal(pretty(a), pretty(v)) {
				list[i] = v
				dirty = true
			}
		}
		if path == additions && len(extra) > 0 {
			list = append(list, extra...)
			extra = nil
			dirty = true
		}
		if dirty {
			changes[path] = pretty(list)
		}
	}
	if len(extra) > 0 {
		changes[additions] = pretty(extra)
	}
	for k, b := range changes {
		all[k] = b
	}
	return changes, nil
}

func localRequest(r *http.Request) bool {
	host, _, err := net.SplitHostPort(r.Host)
	if err != nil {
		host = r.Host
	}
	if host != "localhost" && host != "127.0.0.1" && host != "::1" {
		return false
	}
	origin := r.Header.Get("Origin")
	if origin == "" && r.Method == "GET" {
		return true
	}
	return origin == "http://"+r.Host
}

func (s *Server) edit(w http.ResponseWriter, r *http.Request, id string) {
	send := func(code int, v any) { w.WriteHeader(code); json.NewEncoder(w).Encode(v) }
	fail := func(code int, msg string) { send(code, Row{"error": msg}) }
	if !localRequest(r) || !validID.MatchString(id) {
		fail(403, "local editor only")
		return
	}
	var next draft
	if r.Method != "GET" {
		media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if (r.Method != "PUT" && r.Method != "POST") || media != "application/json" {
			fail(400, "expected JSON PUT or POST")
			return
		}
		b, e := io.ReadAll(http.MaxBytesReader(w, r.Body, 4<<20))
		if e != nil || decode(b, &next) != nil {
			fail(400, "invalid draft")
			return
		}
	}
	s.mu.Lock()
	locked := true
	defer func() {
		if locked {
			s.mu.Unlock()
		}
	}()
	if err := recoverSave("config"); err != nil {
		fail(500, err.Error())
		return
	}
	all, rev, err := snapshot("config")
	if err != nil {
		fail(500, err.Error())
		return
	}
	if r.Method != "GET" && rev != next.Revision {
		fail(409, conflict.Error())
		return
	}
	old, used, err := all.document(id, rev)
	if err != nil {
		fail(400, err.Error())
		return
	}
	if r.Method == "GET" {
		cfg, e := all.validate()
		if e != nil {
			fail(400, e.Error())
			return
		}
		send(200, Row{"document": old, "usage": used, "datasets": public(cfg), "resolved": cfg.Dashboards[id]})
		return
	}
	changes, err := all.apply(old, next, used)
	if err != nil {
		fail(400, err.Error())
		return
	}
	cfg, err := all.validate()
	if err != nil {
		fail(400, err.Error())
		return
	}
	if r.Method == "POST" {
		s.mu.Unlock()
		locked = false
		q := next.Preview
		if q == nil || q.Dashboard != id || len(q.Charts) != 1 {
			fail(400, "expected one chart")
			return
		}
		if err = q.validate(cfg); err != nil {
			fail(400, err.Error())
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 120*time.Second)
		defer cancel()
		send(200, s.query(ctx, cfg, *q))
		return
	}
	if err = saveFiles("config", rev, changes); errors.Is(err, conflict) {
		fail(409, err.Error())
		return
	} else if err != nil {
		fail(500, err.Error())
		return
	}
	s.config = cfg
	send(200, Row{"saved": true})
}
