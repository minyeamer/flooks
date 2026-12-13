package main

import (
	"fmt"
	"slices"
	"time"
)

func (c *Config) checkDashboard(d *Dashboard) error {
	if !validID.MatchString(d.Id) || c.Dashboards[d.Id].Id != "" {
		return fmt.Errorf("invalid or duplicate dashboard id %q", d.Id)
	}
	if d.Canvas.Width <= 0 || d.Canvas.Height <= 0 || d.Panels == nil || d.DefaultDateRange != "yesterday" {
		return fmt.Errorf("invalid canvas, panels or defaultDateRange")
	}
	if _, e := time.LoadLocation(d.Timezone); e != nil {
		return e
	}
	if d.Filters == nil {
		d.Filters = []Filter{}
	}
	if d.DatePicker.Width == 0 {
		d.DatePicker = Box{X: d.Canvas.Width - 365, Y: 10, Width: 352, Height: 44}
	}
	if !d.DatePicker.valid(d.Canvas) {
		return fmt.Errorf("invalid datePicker position")
	}
	for i, t := range d.Texts {
		if !t.Box.valid(d.Canvas) {
			return fmt.Errorf("invalid texts[%d] position", i)
		}
	}
	ids := map[string]bool{}
	for i, p := range d.Panels {
		if c.Charts[p.Chart].Id == "" {
			return fmt.Errorf("panels[%d].chart: unknown chart %q", i, p.Chart)
		}
		if !p.Box.valid(d.Canvas) {
			return fmt.Errorf("panels[%d] %s: check x, y, width and height against canvas", i, p.Chart)
		}
		ids[p.Chart] = true
	}
	seen := map[string]bool{}
	for i, f := range d.Filters {
		if f.Dataset == "" && len(d.Panels) > 0 {
			f.Dataset = c.Charts[d.Panels[0].Chart].Dataset
		}
		if f.Operator == "" {
			f.Operator = "in"
			if f.Type == "text" {
				f.Operator = "eq"
			}
		}
		d.Filters[i] = f
		if !validID.MatchString(f.Id) || seen[f.Id] {
			return fmt.Errorf("filters[%d].id: invalid or duplicate id %q", i, f.Id)
		}
		if c.Datasets[f.Dataset].Id == "" {
			return fmt.Errorf("filters[%d].dataset: unknown dataset", i)
		}
		if c.Datasets[f.Dataset].Dimensions[f.Field].Label == "" {
			return fmt.Errorf("filters[%d].field: unknown dimension %q", i, f.Field)
		}
		if !f.Box.valid(d.Canvas) {
			return fmt.Errorf("filters[%d]: invalid x, y, width or height", i)
		}
		if !operatorOK(f.Operator) {
			return fmt.Errorf("filters[%d].operator: invalid operator", i)
		}
		if !slices.Contains([]string{"text", "multiSelect"}, f.Type) {
			return fmt.Errorf("filters[%d].type: invalid type", i)
		}
		if len(f.Default) > 0 && !arity(f.Operator, len(f.Default)) {
			return fmt.Errorf("filters[%d].default: wrong number of values", i)
		}
		seen[f.Id] = true
		for _, k := range f.Scope {
			if !ids[k] {
				return fmt.Errorf("filters.%s.scope: %s", f.Id, k)
			}
		}
		for k := range ids {
			if applies(f, k) && c.Datasets[c.Charts[k].Dataset].Dimensions[f.Field].Label == "" {
				return fmt.Errorf("filters.%s.field unavailable for %s", f.Id, k)
			}
		}
	}

	return nil
}

func (b Box) valid(c Canvas) bool {
	return b.X >= 0 && b.Y >= 0 && b.Width > 0 && b.Height > 0 && b.X <= c.Width-b.Width && b.Y <= c.Height-b.Height
}
func applies(f Filter, id string) bool { return len(f.Scope) == 0 || slices.Contains(f.Scope, id) }
func operatorOK(s string) bool {
	return slices.Contains([]string{"eq", "contains", "in", "between"}, s)
}
func formatOK(s string) bool {
	return slices.Contains([]string{"", "number", "compact_ko", "currency_krw", "percent", "date"}, s)
}
func (c *Config) check(a Chart) error {
	d := c.Datasets[a.Dataset]
	if d.Id == "" {
		return fmt.Errorf("unknown dataset %q", a.Dataset)
	}
	if !validID.MatchString(a.Id) || c.Charts[a.Id].Id != "" {
		return fmt.Errorf("invalid or duplicate chart id")
	}
	if a.TimeRange.Mode != "" && (a.TimeRange.Mode != "trailing" || a.TimeRange.Days < 1 || a.TimeRange.Days > 90) {
		return fmt.Errorf("invalid timeRange")
	}
	if a.Style.TitleSize < 0 || a.Style.ValueSize < 0 || a.Style.ComparisonSize < 0 || a.Style.Padding != nil && *a.Style.Padding < 0 {
		return fmt.Errorf("invalid style size or padding")
	}
	if a.Sort.Direction != "" && a.Sort.Direction != "asc" && a.Sort.Direction != "desc" {
		return fmt.Errorf("invalid sort.direction")
	}
	if a.TopN < 0 || a.PageSize < 0 || !formatOK(a.Format) || a.Decimals != nil && (*a.Decimals < 0 || *a.Decimals > 12) {
		return fmt.Errorf("invalid topN/pageSize/format/decimals")
	}
	dims, ms := a.fields()
	switch a.Type {
	case "scorecard":
		if a.ComparisonMode != "" && a.ComparisonMode != "points" {
			return fmt.Errorf("invalid comparisonMode")
		}
		if a.Comparison != "" && a.Comparison != "previous_period" {
			return fmt.Errorf("invalid comparison")
		}
	case "line":
	case "bar":
		if len(a.Metrics) == 0 {
			return fmt.Errorf("missing metrics")
		}
	case "table", "pivot":
		if len(a.Rows) == 0 || a.Type == "pivot" && len(a.Columns) == 0 {
			return fmt.Errorf("missing rows or columns")
		}
	default:
		return fmt.Errorf("unknown type %q", a.Type)
	}
	seen := map[string]bool{}
	for _, k := range dims {
		if seen[k] {
			return fmt.Errorf("duplicate dimension %s", k)
		}
		seen[k] = true
		if d.Dimensions[k].Label == "" {
			return fmt.Errorf("unknown dimension %q", k)
		}
	}
	if len(ms) == 0 {
		return fmt.Errorf("missing metrics")
	}
	for _, k := range ms {
		if seen[k] {
			return fmt.Errorf("duplicate metric %s", k)
		}
		seen[k] = true
		if d.Metrics[k].Expression == "" {
			return fmt.Errorf("unknown metric %q", k)
		}
	}
	for i, f := range a.Filters {
		if d.Dimensions[f.Field].Label == "" {
			return fmt.Errorf("filters[%d].field: unknown dimension %q", i, f.Field)
		}
		if !operatorOK(f.Operator) || !arity(f.Operator, len(f.Value)) {
			return fmt.Errorf("filters[%d]: invalid operator or value count", i)
		}
	}
	if a.Type == "scorecard" && len(a.Filters) > 0 && !sumExpr.MatchString(d.Metrics[a.Metric].Expression) {
		return fmt.Errorf("filtered metric requires SUM")
	}
	return nil
}

func (a Chart) fields() ([]string, []string) {
	switch a.Type {
	case "scorecard":
		return nil, []string{a.Metric}
	case "line":
		return []string{a.X, a.Series}, []string{a.Y}
	}
	dims := slices.Concat(a.Rows, a.Columns)
	if a.Type == "bar" {
		dims = []string{a.X}
	}
	ms := slices.Clone(a.Metrics)
	for _, k := range []string{a.Denominator, a.Sort.Field} {
		if k != "" && !slices.Contains(ms, k) {
			ms = append(ms, k)
		}
	}
	return dims, ms
}
