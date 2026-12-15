package main

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestQuery(t *testing.T) {
	c := Config{Datasets: map[string]Dataset{"sales": {DateField: "day", source: "SELECT @start_date,@end_date", Metrics: map[string]Field{"amount": {Expression: "SUM(amount)"}}}}, Dashboards: map[string]Dashboard{"demo": {Filters: []Filter{{Id: "team", Field: "team", Operator: "in"}, {Id: "cat", Field: "category", Scope: []string{"detail"}, Operator: "in"}}}}}
	r := Request{Dashboard: "demo", DateRange: Range{"2026-01-01", "2026-01-07"}, Filters: map[string][]string{"team": {"A' OR TRUE"}, "cat": {"excluded"}}}
	if err := r.validate(&c); err != nil {
		t.Fatal(err)
	}
	a := Chart{Id: "total", Type: "scorecard", Dataset: "sales", Metric: "amount", Filters: []Condition{{"shop", "in", []string{"shop1"}}}}
	q := c.build(r, []Chart{a}, nil)
	if fmt.Sprint(q.Params[0].Value) != "2025-12-25" || strings.Contains(q.SQL, "OR TRUE") || strings.Contains(q.SQL, "category") || !strings.Contains(q.SQL, "SUM(IF(") {
		t.Fatal(q)
	}
	a.Type = "line"
	a.X = "day"
	a.Series = "shop"
	a.Y = "amount"
	a.TimeRange = Window{"trailing", 14}
	if fmt.Sprint(c.build(r, []Chart{a}, nil).Params[0].Value) != "2025-12-25" {
		t.Fatal("unexpected trailing range")
	}
	r.DateRange.Start = "2025-01-01"
	if r.validate(&c) == nil {
		t.Fatal("accepted excessive range")
	}
	r.DateRange.Start = "2026-01-01"
	r.Filters["unknown"] = []string{"x"}
	if r.validate(&c) == nil {
		t.Fatal("accepted unknown filter")
	}
}

func TestCache(t *testing.T) {
	var n atomic.Int32
	var wg sync.WaitGroup
	var c Cache
	fetch := func(context.Context) ([]Row, error) {
		n.Add(1)
		time.Sleep(5 * time.Millisecond)
		return []Row{{"value": 1}}, nil
	}
	for range 20 {
		wg.Go(func() {
			r, e := c.get(context.Background(), nil, false, fetch)
			if e != nil || len(r) != 1 {
				t.Error(e)
			}
		})
	}
	wg.Wait()
	if n.Load() != 1 {
		t.Fatal(n.Load())
	}
	c.get(context.Background(), nil, true, fetch)
	c.get(context.Background(), nil, true, func(context.Context) ([]Row, error) { return nil, fmt.Errorf("failed") })
	c.get(context.Background(), nil, false, fetch)
	if n.Load() != 3 {
		t.Fatal(n.Load())
	}
}

func TestInvalidInput(t *testing.T) {
	var r Request
	if decode([]byte(`{"sql":"SELECT 1"}`), &r) == nil {
		t.Fatal("unexpected sql")
	}
	if err := decode([]byte("{\n!"), &r); err == nil || !strings.Contains(err.Error(), "line 2") {
		t.Fatal(err)
	}
}

func TestCancelShared(t *testing.T) {
	var c Cache
	ctx, cancel := context.WithCancel(context.Background())
	started := make(chan struct{})
	done := make(chan error, 1)
	go func() {
		_, e := c.get(ctx, nil, false, func(shared context.Context) ([]Row, error) {
			close(started)
			<-shared.Done()
			return nil, shared.Err()
		})
		done <- e
	}()
	<-started
	other, stop := context.WithTimeout(context.Background(), 10*time.Millisecond)
	defer stop()
	_, err := c.get(other, nil, false, func(context.Context) ([]Row, error) { t.Fatal("duplicate execution"); return nil, nil })
	if err != context.DeadlineExceeded {
		t.Fatal(err)
	}
	select {
	case <-done:
		t.Fatal("cancelled while still in use")
	default:
	}
	cancel()
	select {
	case e := <-done:
		if e != context.Canceled {
			t.Fatal(e)
		}
	case <-time.After(time.Second):
		t.Fatal("abandoned query still running")
	}
}

func TestIndependentOptions(t *testing.T) {
	a := Chart{Id: "detail", Dataset: "demo"}
	f := Filter{Id: "first", Field: "one", Scope: []string{a.Id}, Independent: true}
	other := Filter{Id: "second", Field: "two", Operator: "in", Scope: f.Scope}
	cfg := Config{Dashboards: map[string]Dashboard{"board": {Filters: []Filter{f, other}}}}
	r := Request{Dashboard: "board", DateRange: Range{"2026-01-01", "2026-01-01"}, Filters: map[string][]string{"first": {"a"}, "second": {"b"}}}
	q := cfg.build(r, []Chart{a}, &f)
	if !strings.Contains(q.SQL, "`two` AS STRING) IN UNNEST") || len(q.Params) != 2 {
		t.Fatal(q)
	}
}

func TestTableSizing(t *testing.T) {
	cfg := propertyConfig()
	a := Chart{Id: "detail", Dataset: "sales", Type: "table", Rows: []string{"order_date"}, Metrics: []string{"payment_amount"}, RowHeight: 33, ColumnStyles: map[string]ColumnStyle{"order_date": {Width: 120}}}
	if err := cfg.check(a); err != nil {
		t.Fatal(err)
	}
	a.RowHeight = -1
	if cfg.check(a) == nil {
		t.Fatal("accepted negative row height")
	}
	a.RowHeight = 0
	a.ColumnStyles["order_date"] = ColumnStyle{Width: -1}
	if cfg.check(a) == nil {
		t.Fatal("accepted negative column width")
	}
}
