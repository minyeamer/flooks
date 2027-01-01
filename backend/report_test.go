package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"
)

func reportCall(t *testing.T, s *Server, actor, method, path, body string, status int) string {
	t.Helper()
	r := httptest.NewRequest(method, "http://localhost/api/v1/"+path, strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	if actor == "" {
		r.Header.Set("Authorization", "Bearer test-only")
		s.handle(w, r)
	} else {
		r.Header.Set("Origin", "http://localhost")
		r = r.WithContext(context.WithValue(r.Context(), accountKey{}, identity{Email: actor}))
		s.v1(w, r, strings.TrimPrefix(r.URL.Path, "/api/v1/"))
	}
	if w.Code != status || !json.Valid(w.Body.Bytes()) {
		t.Fatalf("%s %s: expected %d, got %d %s", method, path, status, w.Code, w.Body.String())
	}
	return w.Body.String()
}

func TestReportResources(t *testing.T) {
	_, _, _, board := resourceFixture(t)
	s := &Server{editor: true}
	call := func(method, path, body string, status int) string {
		t.Helper()
		return reportCall(t, s, "", method, path, body, status)
	}
	call("GET", "reports", "", 200)
	call("POST", "dashboards", strings.Replace(board, `"b"`, `"other"`, 1), 201)
	const data = `{"id":"sales","title":"매출","dashboards":["other","b"]}`
	for _, bad := range []string{`["b","b"]`, `["missing"]`, `null`} {
		call("POST", "reports", strings.Replace(data, `["other","b"]`, bad, 1), 400)
	}
	call("POST", "reports?dryRun=true", data, 200)
	call("GET", "reports/sales", "", 404)
	call("POST", "reports", data, 201)
	call("POST", "reports", strings.Replace(data, "sales", "another", 1), 201)
	if !strings.Contains(call("GET", "reports/sales?view=edit", "", 200), `["other","b"]`) {
		t.Fatal("lost order")
	}
	call("PATCH", "reports/sales", `{"bindings":[{"label":"기간","targets":{"b":"period","other":"filter:no"}}]}`, 400)
	call("PATCH", "reports/sales", `{"bindings":[{"label":"기간","targets":{"b":"period","other":"period"}}]}`, 200)
	nav := call("GET", "reports/sales?view=navigation", "", 200)
	if !strings.Contains(nav, `"dashboards":[{"id":"other","title":""},{"id":"b","title":""}]`) || !strings.Contains(nav, "기간") || strings.Contains(nav, "panels") {
		t.Fatal(nav)
	}
	call("PATCH", "reports/sales", `{"dashboards":["b","other"]}`, 200)
	if !strings.Contains(call("GET", "reports/sales", "", 200), `["b","other"]`) {
		t.Fatal("reordering failed")
	}
	call("PATCH", "reports/sales", `{"items":{"missing":{"label":"secret"}}}`, 400)
	call("PATCH", "reports/sales", `{"items":{"b":{"icon":"unknown"}}}`, 400)
	call("PATCH", "reports/sales", `{"items":{"b":{"icon":"chart","section":"요약","label":"별칭"}}}`, 200)
	nav = call("GET", "reports/sales?view=navigation", "", 200)
	if !strings.Contains(nav, "별칭") || !strings.Contains(nav, "요약") || !strings.Contains(nav, "chart") {
		t.Fatal(nav)
	}
	for _, path := range []string{"dashboards/b", "reports/another?view=navigation"} {
		if strings.Contains(call("GET", path, "", 200), "별칭") {
			t.Fatal("alias escaped report")
		}
	}
	call("PATCH", "reports/sales", `{"dashboards":["other"]}`, 200)
	if got := call("GET", "reports/sales", "", 200); strings.Contains(got, "별칭") || strings.Contains(got, "bindings") {
		t.Fatal("orphan metadata")
	}
	call("DELETE", "dashboards/other", "", 400)
	call("DELETE", "reports/sales", "", 200)
	call("GET", "reports/another", "", 200)
	call("DELETE", "reports/another", "", 200)
	call("GET", "dashboards/other?view=render", "", 200)
	call("DELETE", "dashboards/other", "", 200)
}

func TestReportViewSources(t *testing.T) {
	c := sharingFixture()
	c.Reports = map[string]Report{}
	d := directory{everyone: owned("admin"), "group/team": owned("admin")}
	d[everyone].Members["alice"] = viewer
	d["group/team"].Members["alice"] = viewer
	for _, id := range []string{"sales", "weekly"} {
		if err := c.addReport(Report{Id: id, Title: id, Dashboards: []string{"first", "second"}}); err != nil {
			t.Fatal(err)
		}
	}
	d.sync(c)
	a := decision{Key: "report/sales", Subject: "group/team", Action: "grant", Level: viewer, Dashboards: []string{"first", "second"}}
	b := decision{Key: "report/weekly", Subject: "alice", Action: "grant", Level: viewer, Dashboards: []string{"second"}}
	if err := d.apply("admin", a); err != nil {
		t.Fatal(err)
	}
	r := c.Reports["sales"]
	r.Items = map[string]ReportItem{"first": {Label: "secret"}}
	c.Reports["sales"] = r
	g := d.permissions(c, "alice")
	v := g.visible(c)
	if len(v.Reports["sales"].Items) != 0 || len(v.Reports) != 1 || len(v.Reports["sales"].Dashboards) != 0 || len(c.Reports["sales"].Dashboards) != 2 {
		t.Fatal("unshared dashboard exposed or removed")
	}
	d["dashboard/second"].Owner = "other"
	if d.shareReport(c, "admin", a) == nil || len(d[a.Key].ReportViews) != 0 {
		t.Fatal("mixed permissions must fail atomically")
	}
	d["dashboard/second"].Owner = "admin"
	if d.shareReport(c, "alice", a) == nil || d.shareReport(c, "admin", b) == nil {
		t.Fatal("viewer or non-member allowed")
	}
	if d.apply("admin", b) != nil || d.shareReport(c, "admin", a) != nil || d.shareReport(c, "admin", b) != nil {
		t.Fatal("share failed")
	}
	g = d.permissions(c, "alice")
	if g["first"] != "view" || g["chart/a"] != "view" || g["dataset/one"] != "view" || !slices.Equal(g.visible(c).Reports["sales"].Dashboards, []string{"first", "second"}) {
		t.Fatal(g)
	}
	d["dashboard/first"].Members["alice"] = editor
	d.pruneReports(c, []operation{{Resource: "dashboard", ID: "second", Action: "delete"}})
	if d.permissions(c, "alice")["second"] != "" {
		t.Fatal("reused ID retained report grants")
	}
	if d.shareReport(c, "admin", a) != nil || d.shareReport(c, "admin", b) != nil {
		t.Fatal("re-share failed")
	}
	a.Action = "remove"
	if err := d.apply("admin", a); err != nil {
		t.Fatal(err)
	}
	if g = d.permissions(c, "alice"); g["first"] != "edit" || g["second"] != "view" {
		t.Fatal(g)
	}
	b.Action = "remove"
	if err := d.apply("admin", b); err != nil {
		t.Fatal(err)
	}
	if g = d.permissions(c, "alice"); g["first"] != "edit" || g["second"] != "" || g["chart/b"] != "" {
		t.Fatal(g)
	}
}

func TestReportAccessDB(t *testing.T) {
	dsn := os.Getenv("FLOOKS_TEST_DSN")
	if dsn == "" {
		t.Skip("set FLOOKS_TEST_DSN for PostgreSQL integration")
	}
	resourceFixture(t)
	db, err := sql.Open("postgres", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if _, err = db.Exec(`CREATE TEMP TABLE accounts(email text primary key,active boolean,verified boolean);
 INSERT INTO accounts VALUES('user@example.com',true,true);
 CREATE TEMP TABLE access_policy(id int,doc jsonb);
 CREATE TEMP TABLE access_events(id bigserial,actor text,scope text,action text,subject text,changes jsonb);
 CREATE TEMP TABLE notifications(id bigserial,recipient text,scope text,kind text,created_at timestamptz DEFAULT now(),read_at timestamptz,level int DEFAULT 0,event_id bigint,mail_due timestamptz);
 CREATE TEMP TABLE alert_rules(scope text);`); err != nil {
		t.Fatal(err)
	}
	const admin, user = "admin@example.com", "user@example.com"
	d := directory{everyone: owned(admin)}
	d[everyone].Members[user] = viewer
	raw, _ := json.Marshal(d)
	if _, err = db.Exec("INSERT INTO access_policy VALUES(1,$1)", string(raw)); err != nil {
		t.Fatal(err)
	}
	s := &Server{editor: true, accounts: &accounts{db: db}}
	call := func(actor, method, path, body string, status int) string {
		t.Helper()
		return reportCall(t, s, actor, method, path, body, status)
	}
	call(admin, "POST", "reports", `{"id":"sales","title":"sales","dashboards":["b"]}`, 201)
	const grant = `{"key":"report/sales","subject":"user@example.com","action":"grant","level":1}`
	const share = `{"key":"report/sales","subject":"user@example.com","action":"shareDashboards","dashboards":["b"]}`
	call(admin, "POST", "access", strings.Replace(grant, `}`, `,"dashboards":["bad"]}`, 1), 403)
	call(user, "GET", "reports/sales", "", 404)
	call(admin, "POST", "access", grant, 200)
	call(user, "PATCH", "reports/sales", `{"title":"no"}`, 403)
	call(user, "POST", "access", share, 403)
	if !strings.Contains(call(user, "GET", "reports/sales", "", 200), `"dashboards":[]`) {
		t.Fatal("exposed hidden dashboard")
	}
	if nav := call(user, "GET", "reports/sales?view=navigation", "", 200); !strings.Contains(nav, `"dashboards":[]`) {
		t.Fatal(nav)
	}
	call(admin, "POST", "access", share, 200)
	if nav := call(user, "GET", "reports/sales?view=navigation", "", 200); !strings.Contains(nav, `"id":"b"`) || strings.Contains(nav, "panels") {
		t.Fatal(nav)
	}
	call(user, "GET", "dashboards/b", "", 200)
	call(admin, "PATCH", "reports/sales", `{"dashboards":[]}`, 200)
	call(admin, "PATCH", "reports/sales", `{"dashboards":["b"]}`, 200)
	call(user, "GET", "dashboards/b", "", 404)
	call(admin, "PATCH", "reports/sales", `{"dashboards":[]}`, 200)
	const update = `{"operations":[{"resource":"report","id":"sales","action":"replace","data":{"id":"sales","title":"sales","dashboards":["b"],"items":{"b":{"label":"hidden"}}}}],"reportShares":{"user@example.com":["b"]}}`
	call(admin, "POST", "batch", strings.Replace(update, "user@example.com", "other@example.com", 1), 403)
	call(admin, "POST", "validate", update, 200)
	if strings.Contains(call(admin, "GET", "reports/sales", "", 200), "hidden") {
		t.Fatal("unexpected save")
	}
	call(user, "GET", "dashboards/b", "", 404)
	call(admin, "POST", "batch", update, 200)
	call(user, "GET", "dashboards/b", "", 200)
	call(admin, "POST", "batch", update, 403)
	call(admin, "POST", "access", strings.Replace(grant, "grant", "remove", 1), 200)
	call(user, "GET", "dashboards/b", "", 404)
	call(admin, "POST", "access", strings.Replace(grant, `}`, `,"dashboards":["b"]}`, 1), 200)
	call(user, "GET", "dashboards/b", "", 200)
	call(admin, "DELETE", "reports/sales", "", 200)
	call(user, "GET", "dashboards/b", "", 404)
}

func TestReportBindingCompatibility(t *testing.T) {
	c := emptyConfig()
	c.Datasets["sales"] = Dataset{Dimensions: map[string]Field{"shop": {Type: "string"}, "count": {Type: "number"}}}
	filter := Filter{Id: "shop", Type: "multiSelect", Operator: "in", Field: "shop", Dataset: "sales"}
	c.Dashboards["a"] = Dashboard{Filters: []Filter{filter}}
	filter.Id = "market"
	b := Dashboard{Filters: []Filter{filter}}
	c.Dashboards["b"] = b
	r := Report{Id: "sales", Title: "Sales", Dashboards: []string{"a", "b"}, Bindings: []ReportBinding{
		{"Period", map[string]string{"a": "period", "b": "period"}},
		{"Shop", map[string]string{"a": "filter:shop", "b": "filter:market"}},
	}}
	boards := map[string]bool{"a": true, "b": true}
	if err := c.checkBindings(r, boards); err != nil {
		t.Fatal(err)
	}
	if len(r.visible(grants{"a": "view"}).Bindings) != 0 || len(r.Bindings[0].Targets) != 2 {
		t.Fatal("hidden target or source mutation")
	}
	b.DatePicker.Single = true
	c.Dashboards["b"] = b
	if c.checkBindings(r, boards) == nil {
		t.Fatal("mixed periods")
	}
	b.DatePicker.Single = false
	for _, change := range []func(*Filter){
		func(f *Filter) { f.Field = "count" },
		func(f *Filter) { f.Operator = "eq" },
		func(f *Filter) { f.Type = "text" },
	} {
		altered := filter
		change(&altered)
		b.Filters = []Filter{altered}
		c.Dashboards["b"] = b
		if c.checkBindings(r, boards) == nil {
			t.Fatal("incompatible filter", altered)
		}
	}
}
