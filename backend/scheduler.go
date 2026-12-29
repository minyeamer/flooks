package main

import (
	bq "cloud.google.com/go/bigquery"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"time"
)

const briefingSchema = `
 ALTER TABLE notifications ADD COLUMN IF NOT EXISTS briefing jsonb;
 CREATE TABLE IF NOT EXISTS briefings(
 recipient text NOT NULL REFERENCES accounts(email), dashboard text NOT NULL,
 settings jsonb NOT NULL, next_run timestamptz, revision bigint NOT NULL DEFAULT 1,
 budget_day text NOT NULL DEFAULT '', reserved bigint NOT NULL DEFAULT 0,
 reason text NOT NULL DEFAULT '', PRIMARY KEY(recipient,dashboard));
 CREATE INDEX IF NOT EXISTS briefings_due ON briefings(next_run) WHERE next_run IS NOT NULL;`

type scheduledQuery interface {
	estimate(context.Context, Query) (int64, error)
	execute(context.Context, Query, int64) ([]Row, error)
}

func (s *Store) estimate(ctx context.Context, q Query) (int64, error) {
	ctx, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	select {
	case s.slots <- struct{}{}:
		defer func() { <-s.slots }()
	case <-ctx.Done():
		return 0, ctx.Err()
	}
	query := s.client.Query(q.SQL)
	query.Parameters = q.Params
	query.DryRun = true
	job, err := query.Run(ctx)
	if err != nil {
		return 0, err
	}
	status := job.LastStatus()
	if status.Err() != nil || status.Statistics == nil {
		return 0, errors.New("dry run failed")
	}
	stats, ok := status.Statistics.Details.(*bq.QueryStatistics)
	if !ok || stats.StatementType != "SELECT" || status.Statistics.TotalBytesProcessed < 0 {
		return 0, errors.New("invalid estimate")
	}
	// Reserve conservatively for per-table billing minimums and rounding.
	n := status.Statistics.TotalBytesProcessed
	if n > 1<<60 {
		return 0, errors.New("estimate too large")
	}
	const mib = 1 << 20
	n = (n + mib - 1) / mib * mib
	return max(n, int64(max(1, len(stats.ReferencedTables)))*10<<20), nil
}
func (s *Store) execute(ctx context.Context, q Query, cap int64) ([]Row, error) {
	// Do not join a foreground request whose billing limit may be higher.
	isolated := Store{client: s.client, slots: s.slots, maxBytes: cap}
	return isolated.run(ctx, q, true)
}

func (s *Server) scheduleLoop() {
	for {
		err := s.runDue(time.Now(), &s.store)
		if err != nil {
			log.Print("scheduled briefing check failed")
		}
		time.Sleep(20 * time.Second)
	}
}

type dueJob struct {
	user, id string
	revision int64
	due      time.Time
	settings []byte
}

func (s *Server) runDue(now time.Time, store scheduledQuery) error {
	rows, err := s.accounts.db.Query("SELECT recipient,dashboard,revision,next_run,settings FROM briefings WHERE next_run<=$1 ORDER BY next_run LIMIT 50", now)
	if err != nil {
		return err
	}
	defer rows.Close()
	var jobs []dueJob
	for rows.Next() {
		var j dueJob
		if err = rows.Scan(&j.user, &j.id, &j.revision, &j.due, &j.settings); err != nil {
			return err
		}
		jobs = append(jobs, j)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	for _, j := range jobs {
		c, warning := s.reload()
		if c == nil || warning != "" {
			return errors.New("configuration unavailable")
		}
		if err = s.runBriefing(c, j, now, store); err != nil {
			log.Print("scheduled briefing failed")
		}
	}
	return nil
}
func (j dueJob) allowed(db *sql.DB, c *Config) (bool, error) {
	var active bool
	if err := db.QueryRow(`SELECT EXISTS(SELECT FROM accounts JOIN briefings ON email=recipient WHERE email=$1 AND dashboard=$2 AND revision=$3 AND active AND next_run IS NOT NULL)`, j.user, j.id, j.revision).Scan(&active); err != nil || !active {
		return false, err
	}
	d, err := policy(db, false)
	if err != nil {
		return false, err
	}
	d.sync(c)
	return d.role(everyone, j.user) > 0 && d.role("dashboard/"+j.id, j.user) > 0, nil
}

func (s *Server) runBriefing(c *Config, j dueJob, now time.Time, store scheduledQuery) error {
	db := s.accounts.db
	var v schedule
	if err := json.Unmarshal(j.settings, &v); err != nil {
		return err
	}
	next, invalid := v.next(now)
	q, span, bad := v.plan(c, j.id, now)
	check := func() (bool, error) {
		allowed, err := j.allowed(db, c)
		if err != nil {
			return false, err
		}
		if !allowed || invalid != nil || bad != nil {
			_, err = db.Exec("UPDATE briefings SET next_run=NULL,reason='권한 또는 설정 변경으로 중단' WHERE recipient=$1 AND dashboard=$2 AND revision=$3", j.user, j.id, j.revision)
			return false, err
		}
		return true, nil
	}
	if ok, err := check(); !ok {
		return err
	}
	// Compare-and-swap before any BigQuery call. Only one server owns this slot.
	err := db.QueryRow(`UPDATE briefings SET revision=revision+1,next_run=$5,reason='점검 중'
 WHERE recipient=$1 AND dashboard=$2 AND revision=$3 AND next_run=$4 RETURNING revision`, j.user, j.id, j.revision, j.due, next).Scan(&j.revision)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	zone, _ := time.LoadLocation(v.Zone)
	day := now.In(zone).Format(time.DateOnly)
	// Coalesce missed intervals into today's latest due check. Never backfill
	// prior days or run before today's first slot after a restart.
	local := now.In(zone)
	start := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, zone)
	first, _ := v.next(start.Add(-time.Second))
	if first.After(now) {
		_, err = db.Exec("UPDATE briefings SET reason='지난 예약 건너뜀' WHERE recipient=$1 AND dashboard=$2 AND revision=$3", j.user, j.id, j.revision)
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	b := v.message(c, span)
	var results Row
	n, estimateErr := store.estimate(ctx, q)
	switch {
	case estimateErr != nil || n < 0:
		b.Reason = "예상 처리량 확인 실패"
	case n > min(v.Limit<<20, s.store.maxBytes):
		b.Reason = "예상 처리량 상한 초과"
	default:
		if ok, err := check(); !ok {
			return err
		}
		// Keep the reservation even on failure: a cancelled job may still be billed.
		res, err := db.Exec(`UPDATE briefings SET budget_day=$4,reserved=(CASE WHEN budget_day=$4 THEN reserved ELSE 0 END)+$5
 WHERE recipient=$1 AND dashboard=$2 AND revision=$3 AND next_run IS NOT NULL
 AND (CASE WHEN budget_day=$4 THEN reserved ELSE 0 END)+$5<=$6`, j.user, j.id, j.revision, day, n, v.Daily<<20)
		if err != nil {
			return err
		}
		count, err := res.RowsAffected()
		if err != nil {
			return err
		}
		if count == 0 {
			b.Reason = "일별 예산 초과"
		} else {
			rows, err := store.execute(ctx, q, max(1, n))
			if err != nil {
				b.Reason = "조회 실패"
				results = Row{v.Chart: Row{"error": "failed"}}
			} else {
				b, results = v.summarize(c, span, rows, now)
			}
		}
	}
	if ok, err := check(); !ok {
		return err
	}
	raw, err := json.Marshal(b)
	if err != nil {
		return err
	}
	reason := b.Reason
	if reason == "" {
		reason = "브리핑 완료"
	}
	if estimateErr == nil {
		reason += fmt.Sprintf(" · 예상 상한 %.1f MiB", float64(n)/(1<<20))
	}
	res, err := db.Exec(`WITH done AS (
 UPDATE briefings SET reason=$4 WHERE recipient=$1 AND dashboard=$2 AND revision=$3 AND next_run IS NOT NULL AND reason='점검 중' RETURNING recipient,dashboard)
 INSERT INTO notifications(recipient,scope,kind,briefing) SELECT recipient,'dashboard/'||dashboard,'briefing',$5 FROM done`, j.user, j.id, j.revision, reason, string(raw))
	if err != nil {
		return err
	}
	count, err := res.RowsAffected()
	if count == 1 && results != nil {
		s.accounts.evaluateAlerts(ctx, j.user, c, c.Dashboards[j.id], results)
	}
	return err
}
