package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

type Server struct {
	accounts *accounts
	editor   bool
	mu       sync.Mutex
	config   *Config
	store    Store
}

func (s *Server) reload() (*Config, string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.editor {
		if err := recoverSave("config"); err != nil {
			return s.config, err.Error()
		}
	}
	c, e := load("config")
	if e != nil {
		return s.config, e.Error()
	}
	s.config = c
	return c, ""
}

// 일반 합계만 기여도 계산에 사용한다. 계산식은 공개하지 않는다.
func additiveMetrics(c *Config, charts map[string]Chart) map[string][]string {
	out := map[string][]string{}
	for id, a := range charts {
		if a.Type != "table" {
			continue
		}
		for _, k := range a.Metrics {
			m := c.Datasets[a.Dataset].Metrics[k]
			match := simpleAggregate.FindStringSubmatch(strings.TrimSpace(m.Expression))
			if match != nil && strings.EqualFold(match[1], "SUM") && match[2] == "" && m.Format != "percent" && m.Format != "date" {
				out[id] = append(out[id], k)
			}
		}
	}
	return out
}

func public(c *Config) map[string]Dataset {
	out := map[string]Dataset{}
	for id, d := range c.Datasets {
		ms := map[string]Field{}
		for k, v := range d.Metrics {
			v.Expression = ""
			ms[k] = v
		}
		d.Metrics = ms
		d.Sql = ""
		d.Parameters = nil
		out[id] = d
	}
	return out
}

func (s *Server) handle(w http.ResponseWriter, h *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	reply := func(v any) { json.NewEncoder(w).Encode(v) }
	fail := func(code int, msg string) { w.WriteHeader(code); reply(Row{"error": msg}) }
	path := strings.TrimPrefix(h.URL.Path, "/api/")
	if path == "v1/notifications" {
		s.notifications(w, h)
		return
	}
	if path == "docs" || strings.HasPrefix(path, "v1/") {
		if path == "v1/exports" || path == "v1/trend" || path == "v1/drill" || path == "v1/query" || path == "v1/values" || path == "v1/health" || h.Method == "GET" && strings.HasPrefix(path, "v1/dashboards/") && h.URL.Query().Get("view") == "render" {
			path = strings.TrimPrefix(path, "v1/")
		} else {
			s.v1(w, h, strings.TrimPrefix(path, "v1/"))
			return
		}
	}
	if strings.HasPrefix(path, "editor/dashboards/") {
		if !s.editor || scoped(current(h)) {
			fail(404, "editor disabled")
			return
		}
		s.edit(w, h, strings.TrimPrefix(path, "editor/dashboards/"))
		return
	}
	c, warning := s.reload()
	if c == nil {
		fail(500, warning)
		return
	}
	g, err := s.access(h, c)
	if err != nil {
		fail(503, "sharing unavailable")
		return
	}
	c = g.visible(c)
	if path == "exports" {
		if warning != "" {
			fail(503, "configuration unavailable")
			return
		}
		authorizeExport(w, h, c, g)
		return
	}
	if g != nil {
		warning = ""
	}
	if h.Method == "GET" {
		switch path {
		case "health":
			reply(Row{"status": "ok", "warning": warning})
		case "datasets":
			reply(public(c))
		case "charts":
			reply(c.Charts)
		case "dashboards":
			reply(c.Dashboards)
		default:
			d, ok := c.Dashboards[strings.TrimPrefix(path, "dashboards/")]
			if !ok || !strings.HasPrefix(path, "dashboards/") {
				fail(404, "unknown dashboard")
				return
			}
			charts := map[string]Chart{}
			for _, p := range d.Panels {
				charts[p.Chart] = c.Charts[p.Chart]
			}
			reply(Row{"additive": additiveMetrics(c, charts), "editor": s.editor && g.edits(d.Id), "dashboard": d, "charts": charts, "datasets": public(c), "warning": warning})
		}
		return
	}
	if h.Method != "POST" || !strings.HasPrefix(h.Header.Get("Content-Type"), "application/json") || path != "values" && path != "query" && path != "drill" && path != "trend" {
		fail(400, "expected JSON POST")
		return
	}
	var in drillInput
	var dest any = &in.Request
	if path == "drill" {
		dest = &in
	}
	b, e := io.ReadAll(http.MaxBytesReader(w, h.Body, 128<<10))
	if e != nil || decode(b, dest) != nil {
		fail(400, "invalid request body")
		return
	}
	r := in.Request
	if g != nil && !c.includes("dashboard", r.Dashboard) {
		fail(404, "unknown dashboard")
		return
	}
	if r.Filters == nil {
		r.Filters = map[string][]string{}
	}
	for _, f := range c.Dashboards[r.Dashboard].Filters {
		if _, ok := r.Filters[f.Id]; !ok && len(f.Default) > 0 {
			r.Filters[f.Id] = f.Default
		}
	}
	if e = r.validate(c); e != nil {
		fail(400, e.Error())
		return
	}
	ctx, cancel := context.WithTimeout(h.Context(), 120*time.Second)
	defer cancel()
	d := c.Dashboards[r.Dashboard]
	if path == "trend" {
		q, err := c.trend(r)
		if err != nil {
			fail(400, err.Error())
			return
		}
		rows, err := s.store.run(ctx, q, r.Refresh)
		if err != nil {
			fail(502, "trend query failed")
			return
		}
		if rows == nil {
			rows = []Row{}
		}
		reply(Row{"rows": rows})
		return
	}
	if path == "drill" {
		in.Request = r
		q, err := c.drill(in)
		if err != nil {
			fail(400, err.Error())
			return
		}
		rows, err := s.store.run(ctx, q, r.Refresh)
		if err != nil {
			fail(502, "drill query failed")
			return
		}
		if rows == nil {
			rows = []Row{}
		}
		if in.Breakdown && len(in.Path) == 0 {
			reply(Row{"rows": rows, "more": false})
			return
		}
		reply(Row{"rows": rows[:min(len(rows), 100)], "more": len(rows) > 100})
		return
	}
	if path == "values" {
		for _, f := range d.Filters {
			if f.Id == r.Filter {
				id := ""
				if len(f.Scope) > 0 {
					id = f.Scope[0]
				}
				q := c.build(r, []Chart{{Id: id, Dataset: f.Dataset}}, &f)
				rows, e := s.store.run(ctx, q, r.Refresh)
				if e != nil {
					fail(502, e.Error())
					return
				}
				reply(rows)
				return
			}
		}
		fail(400, "unknown filter")
		return
	}
	result := s.query(ctx, c, r)
	if u := current(h); s.accounts != nil && u.Email != "" && !u.pat && ctx.Err() == nil {
		s.accounts.evaluateAlerts(ctx, u.Email, c, d, result)
	}
	reply(result)
}

func (s *Server) query(ctx context.Context, c *Config, r Request) Row {
	d := c.Dashboards[r.Dashboard]
	groups := map[string][]Chart{}
	slices.Sort(r.Charts)
	for _, id := range slices.Compact(r.Charts) {
		a := c.Charts[id]
		key := "single:" + id
		if a.Type == "scorecard" {
			key = a.Dataset + ":" + a.TimeRange.Mode + ":" + strconv.Itoa(a.TimeRange.Days)
			for _, f := range d.Filters {
				if applies(f, id) {
					key += ":" + f.Id
				}
			}
		}
		groups[key] = append(groups[key], a)
	}
	var wg sync.WaitGroup
	var mu sync.Mutex
	out := Row{}
	for _, group := range groups {
		wg.Go(func() {
			q := c.build(r, group, nil)
			info := execution{Source: "Flooks cache / shared"}
			rows, err := s.store.measured(ctx, q, r.Refresh, &info)
			received := time.Now().UTC()
			ds := c.Datasets[group[0].Dataset]
			requested := r.DateRange.End
			if !ds.hasEnd() {
				requested = r.DateRange.Start
			}
			observation := ds.observation(group, rows, requested, received)
			mu.Lock()
			defer mu.Unlock()
			for _, a := range group {
				if err != nil {
					out[a.Id] = Row{"error": err.Error(), "receivedAt": received, "quality": quality{Status: "failed"}}
					continue
				}
				v := Row{"source": info.Source, "receivedAt": received, "quality": observation}
				out[a.Id] = v
				if a.Type != "scorecard" {
					v["rows"], v["end"] = rows, r.DateRange.End
					continue
				}
				for _, row := range rows {
					if row["is_current"] == true {
						v["value"] = row[a.Id]
					} else {
						v["previous"] = row[a.Id]
					}
				}
			}
		})
	}
	wg.Wait()
	return out
}
