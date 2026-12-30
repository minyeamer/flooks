package main

import (
	bq "cloud.google.com/go/bigquery"
	"cloud.google.com/go/civil"
	"fmt"
	"maps"
	"regexp"
	"slices"
	"strings"
	"time"
)

type Query struct {
	SQL    string
	Params []bq.QueryParameter
}

func (q *Query) bind(name string, v any) string {
	if name == "" {
		name = fmt.Sprintf("p%d", len(q.Params))
	}
	q.Params = append(q.Params, bq.QueryParameter{Name: name, Value: v})
	return "@" + name
}

func arity(op string, n int) bool {
	return op == "in" && n > 0 || op == "between" && n == 2 || (op == "eq" || op == "contains") && n == 1
}
func (q *Query) condition(f Condition, kind string) string {
	col := "`" + f.Field + "`"
	s := "CAST(" + col + " AS STRING)"
	switch f.Operator {
	case "eq":
		return s + " = " + q.bind("", f.Value[0])
	case "contains":
		return "STRPOS(LOWER(" + s + "),LOWER(" + q.bind("", f.Value[0]) + ")) > 0"
	case "between":
		t := map[string]string{"date": "DATE", "number": "NUMERIC", "string": "STRING", "boolean": "BOOL", "time": "TIME", "datetime": "DATETIME", "timestamp": "TIMESTAMP"}[kind]
		return col + " BETWEEN CAST(" + q.bind("", f.Value[0]) + " AS " + t + ") AND CAST(" + q.bind("", f.Value[1]) + " AS " + t + ")"
	default:
		return s + " IN UNNEST(" + q.bind("", f.Value) + ")"
	}
}

var sumExpr = regexp.MustCompile("(?i)^SUM[(](.+)[)]$")

func date(t time.Time) civil.Date { return civil.DateOf(t) }
func (r Request) validate(c *Config) error {
	d, ok := c.Dashboards[r.Dashboard]
	if !ok {
		return fmt.Errorf("unknown dashboard")
	}
	from, e := time.Parse(time.DateOnly, r.DateRange.Start)
	end, e2 := time.Parse(time.DateOnly, r.DateRange.End)
	if e != nil || e2 != nil || end.Before(from) || end.Sub(from) >= 90*24*time.Hour {
		return fmt.Errorf("invalid date range (1-90 days)")
	}
	if r.CompareStart != "" {
		prior, err := time.Parse(time.DateOnly, r.CompareStart)
		if err != nil || prior.Year() < 1 || !prior.Before(from) || d.DatePicker.Single {
			return fmt.Errorf("expected an earlier comparison start for a date range dashboard")
		}
	}
	if d.DatePicker.Single && !from.Equal(end) {
		return fmt.Errorf("expected a single date")
	}
	if r.Batch != nil && !slices.ContainsFunc(d.DatePicker.Options, func(o BatchOption) bool { return *o.Value == *r.Batch }) {
		return fmt.Errorf("invalid batch option")
	}
	for k, v := range r.Filters {
		i := slices.IndexFunc(d.Filters, func(f Filter) bool { return f.Id == k })
		if i < 0 || len(v) > 500 || len(v) > 0 && !arity(d.Filters[i].Operator, len(v)) {
			return fmt.Errorf("invalid filter %s", k)
		}
		if d.Filters[i].Field == c.Datasets[d.Filters[i].Dataset].DateField {
			for _, s := range v {
				t, e := time.Parse(time.DateOnly, s)
				if e != nil || t.Before(from) || t.After(end) {
					return fmt.Errorf("invalid date selection")
				}
			}
		}
	}
	if len(r.Charts) > len(d.Panels) {
		return fmt.Errorf("too many charts")
	}
	for _, id := range r.Charts {
		if !slices.ContainsFunc(d.Panels, func(p Panel) bool { return p.Chart == id }) {
			return fmt.Errorf("unknown chart %q", id)
		}
	}
	return r.validateCross(c, d)
}

// 같은 데이터셋과 필터를 사용하는 카드들을 한 쿼리에서 계산한다.
func (c *Config) build(r Request, charts []Chart, option *Filter) Query {
	return c.aggregate(r, charts, option, false, option == nil)
}

// 일별 조회도 카드의 필터와 지표 계산식을 그대로 사용한다.
func (c *Config) trend(r Request) (Query, error) {
	if len(r.Charts) != 1 || c.Dashboards[r.Dashboard].DatePicker.Single {
		return Query{}, fmt.Errorf("expected one date range scorecard")
	}
	a := c.Charts[r.Charts[0]]
	d := c.Datasets[a.Dataset]
	if a.Type != "scorecard" || a.TimeRange.Mode != "" || !d.hasEnd() || d.Dimensions[d.DateField].Type != "date" {
		return Query{}, fmt.Errorf("expected a scorecard with a date dimension")
	}
	return c.aggregate(r, []Chart{a}, nil, true, false), nil
}

func (c *Config) aggregate(r Request, charts []Chart, option *Filter, daily, metadata bool) Query {
	a := charts[0]
	d := c.Datasets[a.Dataset]
	q := Query{}
	start, _ := time.Parse(time.DateOnly, r.DateRange.Start)
	end, _ := time.Parse(time.DateOnly, r.DateRange.End)
	if a.TimeRange.Mode == "trailing" {
		start = end.AddDate(0, 0, 1-a.TimeRange.Days)
	}
	days := int(end.Sub(start).Hours()/24) + 1
	scores := a.Type == "scorecard"
	first := start
	// 별도 비교 기간은 조회 기간과 겹칠 수 있으므로 두 집계를 독립적으로 계산한다.
	separate := scores && r.CompareStart != "" && d.hasEnd() && a.TimeRange.Mode == ""
	snapshotOnly := !d.hasEnd() || separate || daily
	if scores && !snapshotOnly {
		first = start.AddDate(0, 0, -days)
	}
	d.bindParams(&q, first, end)
	picker := c.Dashboards[r.Dashboard].DatePicker
	if len(picker.Options) > 0 {
		batch := r.Batch
		if batch == nil {
			batch = picker.Options[0].Value
		}
		for i, p := range q.Params {
			if p.Name == picker.Parameter {
				q.Params[i].Value = *batch
			}
		}
	}
	where := []string{"TRUE"}
	var priorSQL string
	var offset int
	var currentDates, priorDates []string
	if separate {
		prior, _ := time.Parse(time.DateOnly, r.CompareStart)
		offset = date(prior).DaysSince(date(start))
		bounds := map[string]string{
			"@start_date": q.bind("", date(prior)),
			"@end_date":   q.bind("", date(prior.AddDate(0, 0, days-1))),
		}
		priorSQL = sqlTokens.ReplaceAllStringFunc(d.source, func(token string) string {
			if name, ok := bounds[strings.ToLower(token)]; ok {
				return name
			}
			return token
		})
	}
	var conditions []Condition
	for _, f := range c.Dashboards[r.Dashboard].Filters {
		// 분류 선택지를 조회할 때 하위 분류 조건은 적용하지 않는다.
		if option != nil && option.Id == f.Id && !f.Independent && len(f.Scope) > 0 {
			break
		}
		v := slices.Clone(r.Filters[f.Id])
		if len(v) == 0 || !applies(f, a.Id) || option != nil && option.Id == f.Id {
			continue
		}
		conditions = append(conditions, Condition{f.Field, f.Operator, v})
	}
	if option == nil && len(r.Cross) > 0 {
		conditions = append(conditions, c.crossConditions(r, a)...)
	}
	for _, f := range conditions {
		v := f.Value
		if separate && f.Field == d.DateField {
			cond := Condition{f.Field, f.Operator, v}
			currentDates = append(currentDates, q.condition(cond, "date"))
			shifted := make([]string, len(v))
			for i, s := range v {
				t, _ := time.Parse(time.DateOnly, s)
				shifted[i] = date(t.AddDate(0, 0, offset)).String()
			}
			cond.Value = shifted
			priorDates = append(priorDates, q.condition(cond, "date"))
			continue
		}
		if scores && !snapshotOnly && f.Field == d.DateField && f.Operator == "in" {
			for _, s := range v {
				t, _ := time.Parse(time.DateOnly, s)
				v = append(v, date(t.AddDate(0, 0, -days)).String())
			}
		}
		where = append(where, q.condition(Condition{f.Field, f.Operator, v}, d.Dimensions[f.Field].Type))
	}
	var cols []string
	suffix := ""
	switch {
	case option != nil:
		cols = []string{"DISTINCT CAST(`" + option.Field + "` AS STRING) AS choice"}
		suffix = " ORDER BY choice LIMIT 5000"
	case scores:
		if snapshotOnly {
			cols = append(cols, "TRUE AS is_current")
		} else {
			cols = append(cols, "`"+d.DateField+"` >= "+q.bind("current_start", date(start))+" AS is_current")
			suffix = " GROUP BY is_current"
		}
		if daily {
			cols = append(cols, "CAST(`"+d.DateField+"` AS STRING) AS day")
			suffix = " GROUP BY 2"
		}
		for _, card := range charts {
			expr := d.Metrics[card.Metric].Expression
			if len(card.Filters) > 0 {
				var tests []string
				for _, f := range card.Filters {
					tests = append(tests, q.condition(f, d.Dimensions[f.Field].Type))
				}
				expr = "SUM(IF(" + strings.Join(tests, " AND ") + "," + sumExpr.FindStringSubmatch(expr)[1] + ",NULL))"
			}
			alias := card.Id
			if daily {
				alias = "value"
			}
			cols = append(cols, expr+" AS `"+alias+"`")
		}
	default:
		for _, f := range a.Filters {
			where = append(where, q.condition(f, d.Dimensions[f.Field].Type))
		}
		dims, ms := a.fields()
		quoted := []string{}
		for _, k := range dims {
			quoted = append(quoted, "`"+k+"`")
		}
		cols = append(cols, quoted...)
		for _, k := range ms {
			cols = append(cols, d.Metrics[k].Expression+" AS `"+k+"`")
		}
		suffix = " GROUP BY " + strings.Join(quoted, ",")
		// 각 단계 소계도 원본 행에서 집계해야 비율과 고유 개수가 정확하다.
		if a.Type == "pivot" || a.Type == "table" {
			n := len(a.Rows)
			sets := []string{}
			depth := fmt.Sprint(n)
			for i := 0; i < n; i++ {
				depth += "-GROUPING(" + quoted[i] + ")"
			}
			for i := n; i >= 0; i-- {
				if i != n && a.Type == "table" && i != 0 {
					continue
				}
				sets = append(sets, "("+strings.Join(slices.Concat(quoted[:i], quoted[n:]), ",")+")")
			}
			// 열을 합친 행 순위도 원본 집계식으로 계산한다. 실제 NULL 열과 구별한다.
			if a.Type == "pivot" && len(a.Columns) > 0 {
				for i := n; i > 0; i-- {
					sets = append(sets, "("+strings.Join(quoted[:i], ",")+")")
				}
				cols = append(cols, "GROUPING("+quoted[n]+") AS _pivot_total")
			}
			cols = append(cols, depth+" AS _depth")
			suffix = " GROUP BY GROUPING SETS (" + strings.Join(sets, ",") + ")"
		}
	}
	if metadata {
		cols = append(cols, d.qualityColumns(charts)...)
	}
	if separate {
		metrics := strings.Join(cols[1:], ", ")
		q.SQL = "WITH base AS (\n" + d.source + "\n), previous_base AS (\n" + priorSQL + "\n) " +
			"SELECT TRUE AS is_current, " + metrics + " FROM base WHERE " + strings.Join(slices.Concat(where, currentDates), " AND ") + suffix +
			" UNION ALL SELECT FALSE AS is_current, " + metrics + " FROM previous_base WHERE " + strings.Join(slices.Concat(where, priorDates), " AND ") + suffix
		return q
	}
	q.SQL = "WITH base AS (\n" + d.source + "\n) SELECT " + strings.Join(cols, ", ") + " FROM base WHERE " + strings.Join(where, " AND ") + suffix
	return q
}

// 문자열, 주석, 인용 식별자 안의 @ 문자는 파라미터가 아니다.
var sqlTokens = regexp.MustCompile("(?s)\x60[^`]*`|'(?:\\\\.|[^'\\\\])*'|\"(?:\\\\.|[^\"\\\\])*\"|(?:--|#)[^\\n]*|/\\*.*?\\*/|@@?\\w+")
var reservedParam = regexp.MustCompile("^(current_start|p[0-9]+)$")

func (d Dataset) params() map[string]bool {
	names := map[string]bool{}
	for _, tok := range sqlTokens.FindAllString(d.source, -1) {
		if tok[0] == '@' && tok[1] != '@' {
			names[strings.ToLower(tok[1:])] = true
		}
	}
	return names
}
func (d Dataset) hasEnd() bool { return d.params()["end_date"] }
func (d Dataset) checkParams() error {
	names := d.params()
	if !names["start_date"] {
		return fmt.Errorf("missing @start_date")
	}
	delete(names, "start_date")
	delete(names, "end_date")
	for k, v := range d.Parameters {
		name := strings.ToLower(k)
		if !validID.MatchString(k) || reservedParam.MatchString(name) || !names[name] || v > 9007199254740991 || v < -9007199254740991 {
			return fmt.Errorf("invalid or unused integer parameter %q", k)
		}
		delete(names, name)
	}
	for k := range names {
		return fmt.Errorf("missing integer parameter @%s", k)
	}
	return nil
}
func (d Dataset) bindParams(q *Query, start, end time.Time) {
	q.bind("start_date", date(start))
	if d.hasEnd() {
		q.bind("end_date", date(end))
	}
	for _, k := range slices.Sorted(maps.Keys(d.Parameters)) {
		q.bind(k, d.Parameters[k])
	}
}
