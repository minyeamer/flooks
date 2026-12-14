package main

import (
	"context"
	"maps"
	"regexp"
	"time"

	"cloud.google.com/go/civil"
)

type execution struct {
	Source  string `json:"source"`
	Bytes   *int64 `json:"bytes"`
	Elapsed int64  `json:"elapsedMs"`
	Rows    int    `json:"rows"`
}

var simpleAggregate = regexp.MustCompile("(?i)^(SUM|COUNT|AVG|MIN|MAX)\\((DISTINCT )?([a-z_][a-z_0-9]*|\\*|`[a-z_][a-z_0-9]*`)\\)$")

// 원본 SQL을 응답에 넣지 않고 동일한 집계·조건 생성기를 다시 사용한다.
func maskedSQL(cfg *Config, r Request, a Chart) string {
	d := cfg.Datasets[a.Dataset]
	end := d.hasEnd()
	d.source = "  /* dataset SQL hidden */ SELECT @start_date"
	if end {
		d.source += ", @end_date"
	}
	d.Metrics = maps.Clone(d.Metrics)
	for k, m := range d.Metrics {
		if !simpleAggregate.MatchString(m.Expression) {
			m.Expression = "/* expression hidden */ NULL"
			if sumExpr.MatchString(d.Metrics[k].Expression) {
				m.Expression = "SUM(" + m.Expression + ")"
			}
			d.Metrics[k] = m
		}
	}
	safe := Config{Datasets: map[string]Dataset{a.Dataset: d}, Dashboards: cfg.Dashboards}
	return safe.build(r, []Chart{a}, nil).SQL
}

func (s *Server) inspect(ctx context.Context, cfg *Config, r Request, run bool) (Row, error) {
	a := cfg.Charts[r.Charts[0]]
	q := cfg.build(r, []Chart{a}, nil)
	params := []Row{}
	for _, p := range q.Params {
		kind := "STRING"
		switch p.Value.(type) {
		case civil.Date:
			kind = "DATE"
		case int64:
			kind = "INT64"
		case []string:
			kind = "ARRAY<STRING>"
		}
		params = append(params, Row{"name": p.Name, "type": kind})
	}
	out := Row{"sql": maskedSQL(cfg, r, a), "parameters": params}
	if run {
		start := time.Now()
		info := execution{Source: "Flooks cache / shared"}
		rows, err := s.store.measured(ctx, q, r.Refresh, &info)
		if err != nil {
			return nil, err
		}
		info.Elapsed = time.Since(start).Milliseconds()
		info.Rows = len(rows)
		out["execution"] = info
	}
	return out, nil
}
