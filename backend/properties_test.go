package main

import (
	"encoding/json"
	"reflect"
	"testing"
)

func propertyConfig() *Config {
	ds := Dataset{Id: "sales", DateField: "order_date", Dimensions: map[string]Field{"order_date": {Type: "date", Label: "Date"}}, Metrics: map[string]Field{"payment_amount": {Label: "Amount", Expression: "SUM(payment_amount)"}}}
	return &Config{Datasets: map[string]Dataset{"sales": ds}, Charts: map[string]Chart{}, Dashboards: map[string]Dashboard{}}
}

func TestPickerBinding(t *testing.T) {
	c := propertyConfig()
	card := Chart{Id: "card", Type: "scorecard", Dataset: "sales", Metric: "payment_amount"}
	c.Charts[card.Id] = card
	d := Dashboard{Id: "test", Canvas: Canvas{Width: 800, Height: 400}, Timezone: "UTC", DefaultDateRange: "yesterday", Panels: []Panel{{Chart: card.Id, Box: Box{Width: 120, Height: 50}}}}
	ds := c.Datasets[card.Dataset]
	ds.Parameters = map[string]int64{"slot": 7}
	ds.source = "SELECT @start_date AS order_date, @slot AS payment_amount"
	c.Datasets[ds.Id] = ds
	zero, chosen, unknown := int64(0), int64(2), int64(3)
	d.DatePicker.Single = true
	d.DatePicker.Parameter = "slot"
	d.DatePicker.Options = []BatchOption{{"First", &zero}, {"Second", &chosen}}
	if err := c.checkDashboard(&d); err != nil {
		t.Fatal(err)
	}
	c.Dashboards[d.Id] = d
	r := Request{Dashboard: d.Id, DateRange: Range{"2026-01-01", "2026-01-01"}}
	for _, batch := range []*int64{nil, &chosen, &unknown} {
		r.Batch = batch
		err := r.validate(c)
		if (err != nil) != (batch == &unknown) {
			t.Fatal(err)
		}
		if err != nil {
			continue
		}
		want := zero
		if batch != nil {
			want = *batch
		}
		q := c.build(r, []Chart{card}, nil)
		if q.Params[1].Value != want || ds.Parameters["slot"] != 7 {
			t.Fatal(q)
		}
	}
	r.Batch = nil
	r.DateRange.End = "2026-01-02"
	if r.validate(c) == nil {
		t.Fatal("accepted multiple dates")
	}
	delete(c.Dashboards, d.Id)
	d.DatePicker.Options[1].Value = &zero
	if c.checkDashboard(&d) == nil {
		t.Fatal("accepted duplicate batch")
	}
}

func TestTableRules(t *testing.T) {
	c := propertyConfig()
	rules := []CellRule{{Operator: "lte", Value: "0", Color: "#00FF00"}}
	a := Chart{Id: "detail", Dataset: "sales", Type: "table", Rows: []string{"order_date"}, Metrics: []string{"payment_amount"}, Sort: Sort{"order_date", "asc"}, ColumnStyles: map[string]ColumnStyle{"payment_amount": {Rules: rules}}}
	if err := c.check(a); err != nil {
		t.Fatal(err)
	}
	rules[0].Value = "NaN"
	if c.check(a) == nil {
		t.Fatal("accepted non-finite threshold")
	}
}

func TestStyleRoundTrip(t *testing.T) {
	var a Chart
	if err := decode([]byte(`{"id":"a","type":"table","dataset":"sales","rows":["order_date"],"metrics":["payment_amount"],"seriesColors":{"A":"#ffffff"},"columnStyles":{"order_date":{"format":"weekday"},"payment_amount":{"format":"man","zero":"","decimals":0,"rules":[{"operator":"between","value":"-2","upper":"3","row":true,"totals":true,"textColor":"#111111","color":"#ffffff"}]}}}`), &a); err != nil {
		t.Fatal(err)
	}
	c := propertyConfig()
	if err := c.check(a); err != nil {
		t.Fatal(err)
	}
	data, err := json.Marshal(a)
	var b Chart
	if err != nil || decode(data, &b) != nil || !reflect.DeepEqual(a, b) {
		t.Fatal("style round trip failed")
	}
	v := b.ColumnStyles["payment_amount"]
	v.Rules[0].Upper = "-4"
	if c.check(b) == nil {
		t.Fatal("accepted inverted range")
	}
	v.Rules[0].Upper = "3"
	*v.Decimals = 13
	if c.check(b) == nil {
		t.Fatal("accepted excessive precision")
	}
}
