package main

import (
	"errors"
	"slices"
)

type drillInput struct {
	OptionalMetrics []string `json:"optionalMetrics,omitempty"`
	Request
	Breakdown bool   `json:"breakdown,omitempty"`
	Group     string `json:"group"`
	Path      []struct {
		Field string `json:"field"`
		Value string `json:"value"`
	} `json:"path"`
}

// 보고서에 표시된 차원 또는 편집자가 명시한 순서에 한해 원래 차트의 지표를 재집계한다.
func (c *Config) drill(in drillInput) (Query, error) {
	invalid := errors.New("invalid drill path or group")
	if len(in.Charts) != 1 || !in.Breakdown && len(in.Path) == 0 || len(in.Path) > 8 {
		return Query{}, invalid
	}
	if !slices.ContainsFunc(c.Dashboards[in.Dashboard].Panels, func(p Panel) bool { return p.Chart == in.Charts[0] }) {
		return Query{}, invalid
	}
	a := c.Charts[in.Charts[0]]
	dims, _ := a.fields()
	if in.Breakdown {
		if a.Type != "table" || !slices.ContainsFunc(c.Dashboards[in.Dashboard].Panels, func(p Panel) bool { return p.Chart == in.Charts[0] && p.CompareTo != "" }) {
			return Query{}, invalid
		}
	} else if !slices.Contains(dims, in.Path[0].Field) {
		return Query{}, invalid
	}
	allowed := map[string]bool{}
	for _, panel := range c.Dashboards[in.Dashboard].Panels {
		other := c.Charts[panel.Chart]
		if other.Dataset != a.Dataset {
			continue
		}
		fields, _ := other.fields()
		for _, k := range fields {
			allowed[k] = true
		}
	}
	// Unplaced dimensions are available only on the exact configured prefix.
	if !in.Breakdown && len(a.DrillPath) > 0 && in.Path[0].Field == a.DrillPath[0] {
		n := len(in.Path)
		if n >= len(a.DrillPath) || a.DrillPath[n] != in.Group {
			return Query{}, invalid
		}
		for i, step := range in.Path {
			if a.DrillPath[i] != step.Field {
				return Query{}, invalid
			}
			allowed[step.Field] = true
		}
		allowed[in.Group] = true
	}
	if len(in.OptionalMetrics) > 0 {
		if in.Breakdown || a.TableOptions == nil || (a.Type != "table" && a.Type != "pivot") {
			return Query{}, invalid
		}
		a.Metrics = slices.Clone(a.Metrics)
		for _, k := range in.OptionalMetrics {
			if !slices.Contains(a.TableOptions.OptionalMetrics, k) || slices.Contains(a.Metrics, k) {
				return Query{}, invalid
			}
			a.Metrics = append(a.Metrics, k)
		}
	}
	a.Filters = slices.Clone(a.Filters)
	for _, step := range in.Path {
		if !allowed[step.Field] || step.Value == "" || len(step.Value) > 2048 {
			return Query{}, invalid
		}
		delete(allowed, step.Field)
		a.Filters = append(a.Filters, Condition{Field: step.Field, Operator: "eq", Value: []string{step.Value}})
	}
	if !allowed[in.Group] {
		return Query{}, invalid
	}
	// 비교 분석은 상위 항목을 자르기 전에 두 기간을 결합한다.
	// 비율과 고유 건수의 총계도 원본에서 다시 집계한다.
	if in.Breakdown && len(in.Path) == 0 {
		a.Rows = []string{in.Group}
		a.Columns = nil
		a.Sort = Sort{}
		return c.aggregate(in.Request, []Chart{a}, nil, false, false), nil
	}
	if a.Type == "line" {
		a.Metrics = []string{a.Y}
	}
	// 단일 차원 집계를 사용하고 비율은 원본 금액으로 다시 계산한다.
	a.Type = "bar"
	a.X = in.Group
	a.Sort = Sort{}
	a.Denominator = ""
	q := c.aggregate(in.Request, []Chart{a}, nil, false, false)
	q.SQL += " ORDER BY 2 DESC, 1 LIMIT 101"
	return q, nil
}
