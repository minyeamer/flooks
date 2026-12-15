package main

import (
	bq "cloud.google.com/go/bigquery"
	"context"
	"encoding/json"
	"fmt"
	"google.golang.org/api/iterator"
	"log"
	"math/big"
	"time"
)

type Row map[string]any
type Store struct {
	maxBytes int64
	client   *bq.Client
	slots    chan struct{}
	cache    Cache
}

func (s *Store) run(ctx context.Context, q Query, refresh bool) ([]Row, error) {
	return s.measured(ctx, q, refresh, nil)
}

func (s *Store) measured(ctx context.Context, q Query, refresh bool, info *execution) ([]Row, error) {
	key, _ := json.Marshal(q)
	return s.cache.get(ctx, key, refresh, func(shared context.Context) ([]Row, error) {
		ctx, cancel := context.WithTimeout(shared, 120*time.Second)
		defer cancel()
		select {
		case s.slots <- struct{}{}:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
		defer func() { <-s.slots }()
		start := time.Now()
		if info != nil {
			info.Source = "BigQuery"
		}
		query := s.client.Query(q.SQL)
		query.Parameters = q.Params
		query.MaxBytesBilled = s.maxBytes
		query.DisableQueryCache = refresh
		job, e := query.Run(ctx)
		if e != nil {
			return nil, e
		}
		status, e := job.Wait(ctx)
		if e != nil {
			if ctx.Err() != nil {
				cleanup, stop := context.WithTimeout(context.Background(), 5*time.Second)
				defer stop()
				if err := job.Cancel(cleanup); err != nil {
					log.Print("BigQuery job cancellation failed")
				}
			}
			return nil, e
		}
		if status.Err() != nil {
			return nil, status.Err()
		}
		if info != nil {
			bytes := status.Statistics.TotalBytesProcessed
			info.Bytes = &bytes
			if stats, ok := status.Statistics.Details.(*bq.QueryStatistics); ok && stats.CacheHit {
				info.Source = "BigQuery cache"
			}
		}
		it, e := job.Read(ctx)
		if e != nil {
			return nil, e
		}
		if it.TotalRows > 250000 {
			return nil, fmt.Errorf("too many rows, narrow the date range")
		}
		rows := []Row{}
		for {
			var v map[string]bq.Value
			e = it.Next(&v)
			if e == iterator.Done {
				break
			}
			if e != nil {
				return nil, e
			}
			row := Row{}
			for k, x := range v {
				if r, ok := x.(*big.Rat); ok {
					x, _ = r.Float64()
				}
				row[k] = x
			}
			rows = append(rows, row)
		}
		log.Printf("job=%s bytes=%d elapsed=%s rows=%d", job.ID(), status.Statistics.TotalBytesProcessed, time.Since(start), len(rows))
		return rows, nil
	})
}
