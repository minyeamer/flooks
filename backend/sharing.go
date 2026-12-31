package main

import (
	"net/http"
	"strings"
)

// nil은 계정 기능이 꺼졌을 때만 사용한다.
type grants map[string]string

func (g grants) edits(id string) bool { return g == nil || g[id] == "edit" }
func scoped(u identity) bool          { return u.Email != "" }

func (s *Server) access(r *http.Request, c *Config) (grants, error) {
	u := current(r)
	if !scoped(u) {
		return nil, nil
	}
	d, e := policy(s.accounts.db, false)
	if e != nil {
		return nil, e
	}
	d.sync(c)
	return d.permissions(c, u.Email), nil
}
func (d directory) permissions(c *Config, email string) grants {
	g := grants{"/acl": "yes"}
	if d.role(everyone, email) == 0 {
		return g
	}
	for k, n := range d.effective(c, email) {
		if n == 0 {
			continue
		}
		if n >= editor {
			g["/create"] = "edit"
		}
		g[k] = []string{"", "view", "edit", "admin", "owner"}[n]
		if id, ok := strings.CutPrefix(k, "dashboard/"); ok {
			g[id] = "view"
			if n >= editor {
				g[id] = "edit"
			}
		}
	}
	return g
}
func (g grants) writes(k string) bool {
	return g == nil || g[k] == "edit" || g[k] == "admin" || g[k] == "owner"
}
func (g grants) manages(k string) bool { return g == nil || g[k] == "admin" || g[k] == "owner" }

// 원본 캐시는 변경하지 않고 접근 가능한 보고서가 참조하는 리소스만 반환한다.
func (g grants) visible(c *Config) *Config {
	if g == nil {
		return c
	}
	v := emptyConfig()
	for id, r := range c.Reports {
		if g["report/"+id] != "" {
			v.Reports[id] = r.visible(g)
		}
	}
	for id := range g {
		if key, ok := strings.CutPrefix(id, "chart/"); ok {
			if a, ok := c.Charts[key]; ok {
				v.Charts[key] = a
				v.Datasets[a.Dataset] = c.Datasets[a.Dataset]
			}
			continue
		}
		if key, ok := strings.CutPrefix(id, "dataset/"); ok {
			if ds, ok := c.Datasets[key]; ok {
				v.Datasets[key] = ds
			}
			continue
		}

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
	case "report":
		_, ok := c.Reports[id]
		return ok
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
	if g["/acl"] != "" {
		return g.permit(b)
	}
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
	if g["/acl"] != "" {
		return g.links(old, next, b)
	}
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

func target(op operation) string {
	if op.Action == "addPanel" {
		if op.Dashboard != "" {
			return "dashboard/" + op.Dashboard
		}
		return "dashboard/" + op.ID
	}
	id := op.ID
	if op.Action == "create" && id == "" {
		id = objectID(op.Data)
	}
	return op.Resource + "/" + id
}
func (g grants) permit(b batch) bool {
	if b.Preview != nil && !g.edits(b.Preview.Dashboard) {
		return false
	}
	for _, op := range b.Operations {
		k := target(op)
		switch op.Action {
		case "create":
			if !g.writes("/create") {
				return false
			}
		case "delete":
			if !g.manages(k) {
				return false
			}
		default:
			if !g.writes(k) {
				return false
			}
		}
	}
	return true
}
func (g grants) links(old, next *Config, b batch) bool {
	added := map[string]bool{}
	for _, op := range b.Operations {
		if op.Action == "create" {
			added[target(op)] = true
		}
	}
	allowed := func(k string) bool { return added[k] || g.writes(k) }
	for _, op := range b.Operations {
		kind, id, _ := strings.Cut(target(op), "/")
		if op.Action == "delete" {
			continue
		}
		switch kind {
		case "report":
			for _, bid := range old.Reports[id].Dashboards {
				if g[bid] == "" {
					return false
				}
			}
			for _, bid := range next.Reports[id].Dashboards {
				if g[bid] == "" && !added["dashboard/"+bid] {
					return false
				}
			}
		case "chart":
			ds := next.Charts[id].Dataset
			if !allowed("dataset/" + ds) {
				return false
			}
		case "dashboard":
			board := next.Dashboards[id]
			for _, p := range board.Panels {
				if !allowed("chart/" + p.Chart) {
					return false
				}
			}
			for _, f := range board.Filters {
				if !allowed("dataset/" + f.Dataset) {
					return false
				}
			}
		}
	}
	return true
}
