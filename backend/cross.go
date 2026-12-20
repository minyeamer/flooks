package main

import (
	"fmt"
	"maps"
	"slices"
	"time"
)

type CrossSelection struct {
	Source string              `json:"source"`
	Fields map[string][]string `json:"fields"`
}

func (r Request) validateCross(c *Config, d Dashboard) error {
	seen := map[string]bool{}
	composite := false
	for _, pick := range r.Cross {
		a := c.Charts[pick.Source]
		if seen[pick.Source] || len(pick.Fields) == 0 || !slices.ContainsFunc(d.Panels, func(p Panel) bool { return p.Chart == pick.Source }) {
			return fmt.Errorf("invalid cross-filter source")
		}
		seen[pick.Source] = true
		if len(pick.Fields) > 1 {
			if composite {
				return fmt.Errorf("only one composite cross-filter is supported")
			}
			composite = true
		}
		dims, _ := a.fields()
		if a.Type == "line" {
			dims = []string{a.Series}
		}
		for field, values := range pick.Fields {
			if !slices.Contains(dims, field) || len(values) == 0 || len(values) > 500 || len(pick.Fields) > 1 && len(values) != 1 {
				return fmt.Errorf("invalid cross-filter dimension or cardinality")
			}
			for _, value := range values {
				if value == "" || len(value) > 2048 {
					return fmt.Errorf("invalid cross-filter value")
				}
				if field == c.Datasets[a.Dataset].DateField {
					if _, err := time.Parse(time.DateOnly, value); err != nil || value < r.DateRange.Start || value > r.DateRange.End {
						return fmt.Errorf("invalid cross-filter date")
					}
				}
			}
		}
	}
	return nil
}

// 복합 조건은 모든 차원이 허용되는 대상에만 적용한다.
func (c *Config) accepts(d Dashboard, a Chart, pick CrossSelection) bool {
	if a.Id == pick.Source || a.Dataset != c.Charts[pick.Source].Dataset {
		return false
	}
	for field := range pick.Fields {
		restricted, allowed := false, false
		for _, f := range d.Filters {
			if f.Field != field {
				continue
			}
			restricted = true
			if applies(f, pick.Source) && applies(f, a.Id) {
				allowed = true
				break
			}
		}
		if restricted && !allowed {
			return false
		}
	}
	return true
}

// 수동 조건과 별도로 바인딩한다. 같은 차원의 교차 선택은 합집합이다.
func (c *Config) crossConditions(r Request, a Chart) []Condition {
	values := map[string][]string{}
	for _, p := range r.Cross {
		if c.accepts(c.Dashboards[r.Dashboard], a, p) {
			for k, v := range p.Fields {
				values[k] = append(values[k], v...)
			}
		}
	}
	var out []Condition
	for _, k := range slices.Sorted(maps.Keys(values)) {
		v := values[k]
		slices.Sort(v)
		out = append(out, Condition{k, "in", slices.Compact(v)})
	}
	return out
}
