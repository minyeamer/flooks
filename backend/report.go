package main

import (
	"errors"
	"slices"
	"strings"
)

// A report owns the navigation order, never the dashboards themselves.
type Report struct {
	Id         string   `json:"id"`
	Title      string   `json:"title"`
	Dashboards []string `json:"dashboards"`
}

func (c *Config) addReport(r Report) error {
	if !validID.MatchString(r.Id) || c.Reports[r.Id].Id != "" || strings.TrimSpace(r.Title) == "" || r.Dashboards == nil {
		return errors.New("expected unique report id, title and dashboards array")
	}
	seen := map[string]bool{}
	for _, id := range r.Dashboards {
		if seen[id] || !c.includes("dashboard", id) {
			return errors.New("duplicate or unavailable dashboard in report")
		}
		seen[id] = true
	}
	c.Reports[r.Id] = r
	return nil
}

func (r Report) visible(g grants) Report {
	if g == nil {
		return r
	}
	r.Dashboards = slices.DeleteFunc(slices.Clone(r.Dashboards), func(id string) bool { return g[id] == "" })
	return r
}

// Views are keyed by report rule, then direct subject. Never change dashboard membership.
func (d directory) reportLevels(c *Config, user string, levels map[string]int) {
	for id, report := range c.Reports {
		key := "report/" + id
		if levels[key] == 0 {
			continue
		}
		rule := d[key]
		for who, ids := range rule.ReportViews {
			if rule.Members[who] == 0 || (who != user && !(group(who) && d.role(who, user) > 0)) {
				continue
			}
			for _, bid := range report.Dashboards {
				if ids[bid] {
					k := "dashboard/" + bid
					levels[k] = max(levels[k], viewer)
				}
			}
		}
	}
}

// Only a report manager with grant rights on each source may opt in to bulk sharing.
func (d directory) shareReport(c *Config, actor string, x decision) error {
	id, ok := strings.CutPrefix(x.Key, "report/")
	r := d[x.Key]
	level := d.role(x.Key, actor)
	if !ok || r == nil || level < max(manager, r.Limits["grant"]) || r.Members[x.Subject] == 0 || len(x.Dashboards) == 0 {
		return denied
	}
	for _, bid := range x.Dashboards {
		k := "dashboard/" + bid
		if !slices.Contains(c.Reports[id].Dashboards, bid) || d[k] == nil || d.role(k, actor) < max(viewer, d[k].Limits["grant"]) {
			return denied
		}
	}
	if r.ReportViews == nil {
		r.ReportViews = map[string]map[string]bool{}
	}
	if r.ReportViews[x.Subject] == nil {
		r.ReportViews[x.Subject] = map[string]bool{}
	}
	for _, bid := range x.Dashboards {
		r.ReportViews[x.Subject][bid] = true
	}
	return nil
}

// A removed dashboard must not regain its old grants when added back later.
func (d directory) pruneReports(c *Config, ops []operation) {
	// A delete and create in the same batch can reuse the dashboard ID.
	deleted := map[string]bool{}
	for _, op := range ops {
		if op.Resource == "dashboard" && op.Action == "delete" {
			deleted[op.ID] = true
		}
	}
	for key, r := range d {
		id, ok := strings.CutPrefix(key, "report/")
		if !ok {
			continue
		}
		for who, ids := range r.ReportViews {
			for bid := range ids {
				if deleted[bid] || !slices.Contains(c.Reports[id].Dashboards, bid) {
					delete(ids, bid)
				}
			}
			if len(ids) == 0 {
				delete(r.ReportViews, who)
			}
		}
	}
}
