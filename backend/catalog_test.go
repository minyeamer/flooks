package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestDatasetDocs(t *testing.T) {
	c := &Config{Datasets: map[string]Dataset{"sales": {Sql: "private.sql", Metrics: map[string]Field{"total": {Label: "Total", Expression: "SUM(private)", Origin: "amount", Description: "Total sales"}}, DbtModel: "model.example.sales"}}}
	for input, want := range map[string]bool{
		`{"freshness":{"field":"stamp","expectedAt":"08:00","timezone":"UTC"}}`: true,
		`{"freshness":null}`:               true,
		`{"freshness":{"sql":"SELECT 1"}}`: false,
		`{"dbtGeneratedAt":"2026-12-29T01:00:00Z","metrics":{"total":{"dbtType":"NUMERIC"}}}`:                               true,
		`{"metrics":{"total":{"dbtType":{"expression":"COUNT(*)"}}}}`:                                                       false,
		`{"metrics":{"total":{"numerator":"이익","denominator":"광고비","unit":"%","aggregation":"비율","aggregationNote":null}}}`: true,
		`{"metrics":{"total":{"aggregation":{"sql":"SELECT"}}}}`:                                                            false,
		`{"metrics":{"total":{"unit":"원","expression":"COUNT(*)"}}}`:                                                        false,
		`{"origin":"orders","metrics":{"total":{"origin":"amount","description":"Sum"}}}`:                                   true,
		`{"dbtModel":"model.example.sales","dbtParents":["source.example.orders"]}`:                                         true,
		`{"metrics":{"total":{"dbtDescription":null}}}`:                                                                     true,
		`{"metrics":{"total":{"description":"Sum","expression":"COUNT(*)"}}}`:                                               false,
		`{"origin":{"sql":"x"}}`:                      false,
		`{"metrics":{"absent":{"origin":"unknown"}}}`: false,
	} {
		op := operation{Resource: "dataset", ID: "sales", Action: "patch", Data: json.RawMessage(input)}
		if datasetLabels(c, op) != want {
			t.Fatal(input)
		}
	}
	b, err := json.Marshal(public(c))
	if err != nil || strings.Contains(string(b), "private") || !strings.Contains(string(b), "Total sales") || !strings.Contains(string(b), "model.example.sales") {
		t.Fatal(string(b), err)
	}
}

func TestDatasetDocumentationPatch(t *testing.T) {
	const path = "datasets/sales.json"
	all := files{path: []byte(`{
   "id":"sales", "sql":"sales.sql",
   "dimensions":{"shop":{"label":"Shop","type":"string","description":"Shop name"}},
   "metrics":{"roi":{"label":"ROI","description":"Ratio","expression":"AVG(roi)"}}
 }`)}
	var original Dataset
	if err := decode(all[path], &original); err != nil {
		t.Fatal(err)
	}
	cfg := &Config{Datasets: map[string]Dataset{"sales": original}}
	op := operation{Resource: "dataset", ID: "sales", Action: "patch", Data: json.RawMessage(`{"dbtModel":"model.example.sales","dbtParents":["source.example.shop"],"dimensions":{"shop":{"dbtColumn":"channel","dbtDescription":"판매 채널"}},"metrics":{"roi":{"description":null,"origin":"sales","unit":"%","denominator":"비용"}}}`)}
	if err := all.change(op, datasetLabels(cfg, op)); err != nil {
		t.Fatal(err)
	}
	var got Dataset
	if err := decode(all[path], &got); err != nil {
		t.Fatal(err)
	}
	if got.Metrics["roi"].Denominator != "비용" || got.Metrics["roi"].Unit != "%" || got.DbtModel != "model.example.sales" || got.Dimensions["shop"].DbtDescription != "판매 채널" || got.Dimensions["shop"].Description != original.Dimensions["shop"].Description || got.Metrics["roi"].Description != "" || got.Metrics["roi"].Origin != "sales" || got.Metrics["roi"].Expression != original.Metrics["roi"].Expression || got.Sql != original.Sql {
		t.Fatal("Unexpected dataset changes after documentation patch")
	}
}
