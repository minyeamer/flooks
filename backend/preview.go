package main

import (
	bq "cloud.google.com/go/bigquery"
	"context"
	"fmt"
	"google.golang.org/api/iterator"
	"math/big"
	"strings"
	"time"
)

type previewInput struct {
	SQL        string           `json:"sqlText"`
	Parameters map[string]int64 `json:"parameters"`
	Dates      Range            `json:"dateRange"`
	Execute    bool             `json:"execute"`
}

func (in previewInput) query() (Query, error) {
	d := Dataset{source: strings.TrimSuffix(strings.TrimSpace(in.SQL), ";"), Parameters: in.Parameters}
	if err := d.checkParams(); err != nil {
		return Query{}, err
	}
	start, e := time.Parse(time.DateOnly, in.Dates.Start)
	end := start
	if d.hasEnd() {
		var err error
		end, err = time.Parse(time.DateOnly, in.Dates.End)
		if err != nil {
			return Query{}, err
		}
	}
	if e != nil || end.Before(start) || end.Sub(start) >= 90*24*time.Hour {
		return Query{}, fmt.Errorf("invalid date range (1-90 days)")
	}
	q := Query{SQL: "SELECT * FROM (\n" + d.source + "\n) LIMIT 50"}
	d.bindParams(&q, start, end)
	return q, nil
}

func (s *Store) preview(ctx context.Context, in previewInput) (Row, error) {
	q, err := in.query()
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	select {
	case s.slots <- struct{}{}:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	defer func() { <-s.slots }()
	query := s.client.Query(q.SQL)
	query.Parameters = q.Params
	query.DryRun = true
	job, err := query.Run(ctx)
	if err != nil {
		return nil, err
	}
	status := job.LastStatus()
	if status.Err() != nil {
		return nil, status.Err()
	}
	stats, ok := status.Statistics.Details.(*bq.QueryStatistics)
	if !ok || stats.StatementType != "SELECT" {
		return nil, fmt.Errorf("expected a single SELECT")
	}
	fields := []Row{}
	for _, f := range stats.Schema {
		fields = append(fields, Row{"name": f.Name, "type": f.Type, "repeated": f.Repeated})
	}
	result := Row{"schema": fields, "bytes": status.Statistics.TotalBytesProcessed}
	if !in.Execute {
		return result, nil
	}
	query.DryRun = false
	query.MaxBytesBilled = 1 << 30
	if s.maxBytes > 0 {
		query.MaxBytesBilled = min(query.MaxBytesBilled, s.maxBytes)
	}
	it, err := query.Read(ctx)
	if err != nil {
		return nil, err
	}
	rows := []Row{}
	for len(rows) < 50 {
		var v map[string]bq.Value
		err = it.Next(&v)
		if err == iterator.Done {
			break
		}
		if err != nil {
			return nil, err
		}
		row := Row{}
		for k, x := range v {
			switch n := x.(type) {
			case *big.Rat:
				x = strings.TrimRight(strings.TrimRight(n.FloatString(38), "0"), ".")
			case int64:
				x = fmt.Sprint(n)
			}
			row[k] = x
		}
		rows = append(rows, row)
	}
	result["rows"] = rows
	return result, nil
}
