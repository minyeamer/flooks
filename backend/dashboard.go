package main

import (
	"fmt"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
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
		d.DatePicker.Box = Box{X: d.Canvas.Width - 365, Y: 10, Width: 352, Height: 44}
	}
	if !d.DatePicker.valid(d.Canvas) {
		return fmt.Errorf("invalid datePicker position")
	}
	for i, t := range d.Texts {
		if !t.Box.valid(d.Canvas) {
			return fmt.Errorf("invalid texts[%d] position", i)
		}
	}
	for field, colors := range d.DimensionColors {
		if !validID.MatchString(field) {
			return fmt.Errorf("invalid color dimension")
		}
		for key, color := range colors {
			if strings.TrimSpace(key) == "" || !cellColor.MatchString(color) {
				return fmt.Errorf("invalid dimension color")
			}
		}
	}
	for name, style := range d.Presets {
		if strings.TrimSpace(name) == "" || !style.valid() {
			return fmt.Errorf("invalid preset %q", name)
		}
	}
	picker := d.DatePicker
	if picker.Parameter != "" || len(picker.Options) > 0 {
		if !validID.MatchString(picker.Parameter) || len(picker.Options) == 0 || !slices.ContainsFunc(d.Panels, func(p Panel) bool {
			_, ok := c.Datasets[c.Charts[p.Chart].Dataset].Parameters[picker.Parameter]
			return ok
		}) {
			return fmt.Errorf("invalid datePicker parameter or missing options")
		}
		used := map[int64]bool{}
		for _, o := range picker.Options {
			if o.Value == nil || *o.Value < -9007199254740991 || *o.Value > 9007199254740991 || strings.TrimSpace(o.Label) == "" || used[*o.Value] {
				return fmt.Errorf("invalid or duplicate batch option")
			}
			used[*o.Value] = true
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
		if f.Id == "_batch" || !validID.MatchString(f.Id) || seen[f.Id] {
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

	if l := d.MobileLayout; l != nil {
		charts := map[string]Chart{}
		for _, p := range d.Panels {
			id := p.Id
			if id == "" {
				id = p.MobileId
			}
			charts["panels:"+id] = c.Charts[p.Chart]
		}
		for _, section := range l.Sections {
			for _, row := range section.Rows {
				for _, cell := range row {
					f := cell.Format
					if f == nil {
						continue
					}
					a := charts[cell.Ref]
					a.ColumnStyles = f.ColumnStyles
					a.SeriesColors = f.SeriesColors
					a.TargetLine = f.TargetLine
					if f.Legend != nil {
						a.Legend = *f.Legend
					}
					if f.RowHeight != nil {
						a.RowHeight = *f.RowHeight
					}
					if f.Format != nil && !formatOK(*f.Format) || f.Decimals != nil && (*f.Decimals < 0 || *f.Decimals > 12) {
						return fmt.Errorf("invalid mobile format")
					}
					if err := checkDisplay(a, c.Datasets[a.Dataset]); err != nil {
						return err
					}
				}
			}
		}
	}
	return c.checkRanges(d)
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
	if !a.Style.valid() {
		return fmt.Errorf("invalid style size or padding")
	}
	if a.Sort.Direction != "" && a.Sort.Direction != "asc" && a.Sort.Direction != "desc" {
		return fmt.Errorf("invalid sort.direction")
	}
	if a.TopN < 0 || a.PageSize < 0 || !formatOK(a.Format) || a.Decimals != nil && (*a.Decimals < 0 || *a.Decimals > 12) {
		return fmt.Errorf("invalid topN/pageSize/format/decimals")
	}
	if a.Graph != "" {
		if a.Graph == "area" {
			if a.Type != "line" {
				return fmt.Errorf("area requires line")
			}
		} else {
			if a.Type != "bar" {
				return fmt.Errorf("graph requires bar")
			}
			if a.Denominator != "" && a.Graph != "percent" && a.Graph != "horizontalPercent" {
				return fmt.Errorf("unexpected graph denominator")
			}
			switch a.Graph {
			case "grouped", "stacked", "percent", "horizontal", "horizontalStacked", "horizontalPercent":
			case "pie", "donut":
				if len(a.Metrics) != 1 {
					return fmt.Errorf("pie requires one metric")
				}
			case "combo":
				if len(a.Metrics) != 2 {
					return fmt.Errorf("combo requires two metrics")
				}
			case "trend":
				if d.Dimensions[a.X].Type != "date" && a.X != d.DateField {
					return fmt.Errorf("trend requires date dimension")
				}
			default:
				return fmt.Errorf("unknown graph %q", a.Graph)
			}
		}
		for _, key := range append(slices.Clone(a.Metrics), a.Y, a.Denominator) {
			if key != "" && d.Metrics[key].Format == "date" {
				return fmt.Errorf("graph requires numeric metrics")
			}
		}
	}
	if t := a.TableOptions; t != nil {
		if a.Type != "table" && a.Type != "pivot" || len(a.Metrics) == 0 {
			return fmt.Errorf("tableOptions requires a table or pivot with metrics")
		}
		position := func(v string) bool { return v == "" || v == "top" || v == "bottom" }
		if !position(t.TotalPosition) || !position(t.Subtotals) {
			return fmt.Errorf("invalid total position")
		}
		if a.Type != "pivot" && (len(t.Levels) > 0 || t.ExpandDepth != 0 || t.Subtotals != "") {
			return fmt.Errorf("pivot options on regular table")
		}
		if t.ExpandDepth < 0 || t.ExpandDepth > len(a.Rows) {
			return fmt.Errorf("invalid pivot depth")
		}
		for key, level := range t.Levels {
			if !slices.Contains(a.Rows, key) || level.Limit < 0 || !slices.Contains([]string{"", "asc", "desc"}, level.Direction) {
				return fmt.Errorf("invalid pivot level %s", key)
			}
			if level.Field != "" && level.Field != key && !slices.Contains(a.Metrics, level.Field) && !slices.Contains(t.OptionalMetrics, level.Field) {
				return fmt.Errorf("invalid pivot sort field %s", level.Field)
			}
		}
	}
	dims, ms := a.fields()
	if path := a.DrillPath; len(path) > 0 {
		starts := dims
		if a.Type == "pivot" && len(a.Columns) != 1 {
			starts = a.Rows
		}
		if len(path) < 2 || len(path) > 9 || !slices.Contains(starts, path[0]) {
			return fmt.Errorf("invalid drillPath start or length")
		}
		for i, k := range path {
			if d.Dimensions[k].Label == "" || slices.Contains(path[:i], k) {
				return fmt.Errorf("invalid drillPath dimension %q", k)
			}
		}
	}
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
	if err := checkDisplay(a, d); err != nil {
		return err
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

var cellColor = regexp.MustCompile("^#[0-9a-fA-F]{6}$")

func (s Style) valid() bool {
	return s.TitleSize >= 0 && s.ValueSize >= 0 && s.ComparisonSize >= 0 && (s.Padding == nil || *s.Padding >= 0)
}

func (a Chart) fields() ([]string, []string) {
	switch a.Type {
	case "scorecard":
		return nil, []string{a.Metric}
	case "line":
		if a.Series == "" {
			return []string{a.X}, []string{a.Y}
		}
		return []string{a.X, a.Series}, []string{a.Y}
	}
	dims := slices.Concat(a.Rows, a.Columns)
	if a.Type == "bar" {
		dims = []string{a.X}
	}
	ms := slices.Clone(a.Metrics)
	if a.TableOptions != nil && (a.Type == "table" || a.Type == "pivot") {
		ms = append(ms, a.TableOptions.OptionalMetrics...)
	}
	for _, k := range []string{a.Denominator, a.Sort.Field} {
		if k != "" && !slices.Contains(ms, k) && !(a.Type == "table" && slices.Contains(a.Rows, k)) {
			ms = append(ms, k)
		}
	}
	return dims, ms
}

func checkDisplay(a Chart, d Dataset) error {
	if !slices.Contains([]string{"", "top", "bottom", "left", "right", "hidden"}, a.Legend.Position) {
		return fmt.Errorf("invalid legend position")
	}
	if t := a.TargetLine; t != nil && (math.IsNaN(t.Value) || math.IsInf(t.Value, 0) || t.Color != "" && !cellColor.MatchString(t.Color) || len([]rune(t.Label)) > 40) {
		return fmt.Errorf("invalid target line")
	}
	if a.RowHeight < 0 {
		return fmt.Errorf("invalid rowHeight")
	}
	for key, color := range a.SeriesColors {
		if strings.TrimSpace(key) == "" || !cellColor.MatchString(color) {
			return fmt.Errorf("invalid series color")
		}
	}
	for k, v := range a.ColumnStyles {
		if !formatOK(v.Format) && !slices.Contains([]string{"man", "eok", "points", "ym", "ymd", "weekday", "md"}, v.Format) ||
			v.Decimals != nil && (*v.Decimals < 0 || *v.Decimals > 12) ||
			v.TextColor != "" && !cellColor.MatchString(v.TextColor) || v.Background != "" && !cellColor.MatchString(v.Background) {
			return fmt.Errorf("invalid display style for %s", k)
		}
		if v.HeatMin != nil && v.HeatMax != nil && *v.HeatMin >= *v.HeatMax {
			return fmt.Errorf("invalid heatmap range for %s", k)
		}
		if v.Width < 0 {
			return fmt.Errorf("invalid columnStyles.%s.width", k)
		}
		if d.Dimensions[k].Label == "" && d.Metrics[k].Label == "" || !slices.Contains([]string{"", "left", "center", "right"}, v.Align) {
			return fmt.Errorf("invalid columnStyles.%s", k)
		}
		for _, r := range v.Rules {
			if !slices.Contains([]string{"eq", "contains", "lt", "lte", "gt", "gte", "between", "empty", "starts", "ends"}, r.Operator) || !cellColor.MatchString(r.Color) || r.TextColor != "" && !cellColor.MatchString(r.TextColor) {
				return fmt.Errorf("invalid rule for %s", k)
			}
			if slices.Contains([]string{"lt", "lte", "gt", "gte", "between"}, r.Operator) {
				n, e := strconv.ParseFloat(r.Value, 64)
				if r.Operator == "between" {
					high, err := strconv.ParseFloat(r.Upper, 64)
					if err != nil || math.IsInf(high, 0) || math.IsNaN(high) || high < n {
						return fmt.Errorf("invalid range for %s", k)
					}
				}
				if e != nil || math.IsInf(n, 0) || math.IsNaN(n) {
					return fmt.Errorf("invalid threshold for %s", k)
				}
			}
		}
	}
	return nil
}
