package main

import (
	"fmt"
	"slices"
	"strings"
)

func (c *Config) checkRanges(d *Dashboard) error {
	root := d.DatePicker.RangeId
	if root == "" {
		root = "primary"
	}
	if !validID.MatchString(root) {
		return fmt.Errorf("invalid datePicker.rangeId")
	}
	refs := map[string]string{root: ""}
	seen := map[string]bool{}
	for _, r := range d.DateRanges {
		if !validID.MatchString(r.Id) || seen[r.Id] || strings.TrimSpace(r.Label) == "" {
			return fmt.Errorf("invalid or duplicate dateRanges id %q", r.Id)
		}
		seen[r.Id] = true
		if r.Position != nil && (r.Id == root || !r.Position.valid(d.Canvas)) {
			return fmt.Errorf("invalid dateRanges box %q", r.Id)
		}
		if d.DatePicker.Single || d.DatePicker.Parameter != "" {
			return fmt.Errorf("named periods require a range picker without batch options")
		}
		if r.RelativeTo != "" {
			if r.Default != "" || !slices.Contains([]string{"previous_period", "week", "month", "year"}, r.Preset) {
				return fmt.Errorf("invalid relative period %q", r.Id)
			}
		} else if r.Preset != "" || !slices.Contains([]string{"", "yesterday", "last_7_days", "last_30_days"}, r.Default) {
			return fmt.Errorf("invalid period default %q", r.Id)
		}
		refs[r.Id] = r.RelativeTo
	}
	for id := range refs {
		visited := map[string]bool{}
		for k := id; k != ""; k = refs[k] {
			if _, ok := refs[k]; !ok || visited[k] {
				return fmt.Errorf("missing or cyclic dateRanges reference %q", k)
			}
			visited[k] = true
		}
	}
	panels := map[string]bool{}
	for i, p := range d.Panels {
		if m := p.Mobile; m != nil && (m.Order < 0 || m.Height != 0 && (m.Height < 80 || m.Height > 1200)) {
			return fmt.Errorf("invalid panels[%d].mobile", i)
		}
		if p.Id != "" && (!validID.MatchString(p.Id) || panels[p.Id]) {
			return fmt.Errorf("invalid or duplicate panels[%d].id", i)
		}
		panels[p.Id] = true
		if _, ok := refs[p.RangeId]; p.RangeId != "" && !ok {
			return fmt.Errorf("unknown panels[%d].rangeId", i)
		}
		if p.CompareTo != "" {
			a := c.Charts[p.Chart]
			if _, ok := refs[p.CompareTo]; !ok || p.CompareTo == p.RangeId || (p.RangeId == "" && p.CompareTo == root) ||
				!(a.Type == "table" || a.Type == "line" && a.X == c.Datasets[a.Dataset].DateField && a.TimeRange.Mode == "") {
				return fmt.Errorf("invalid panels[%d].compareTo", i)
			}
		}
	}
	for _, f := range d.Filters {
		if _, ok := refs[f.RangeId]; f.RangeId != "" && (!ok || f.Field != c.Datasets[f.Dataset].DateField) {
			return fmt.Errorf("invalid date filter %q rangeId", f.Id)
		}
	}
	return checkMobile(d, refs)
}
