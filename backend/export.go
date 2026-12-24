package main

import (
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"slices"
)

// 화면에 전달된 집계 결과를 재사용한다. 요청 이력에는 셀 값이나 필터를 남기지 않는다.
func authorizeExport(w http.ResponseWriter, r *http.Request, visible *Config, g grants) {
	fail := func(code int, msg string) { w.WriteHeader(code); json.NewEncoder(w).Encode(Row{"error": msg}) }
	if r.Method != http.MethodPost {
		fail(405, "POST required")
		return
	}
	var req struct {
		Dashboard string `json:"dashboard"`
		Chart     string `json:"chart"`
		Rows      int    `json:"rows"`
		Columns   int    `json:"columns"`
		Format    string `json:"format"`
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4096))
	if err != nil || decode(data, &req) != nil || req.Rows < 1 || req.Rows > 250000 || req.Columns < 1 || req.Columns > 16384 || req.Rows*req.Columns > 2000000 || (req.Format != "csv" && req.Format != "excel") {
		fail(400, "invalid export request")
		return
	}
	policy := os.Getenv("FLOOKS_CSV_EXPORT")
	allowed := policy == "" || policy == "view" || policy == "edit" && g.edits(req.Dashboard)
	d, ok := visible.Dashboards[req.Dashboard]
	if !allowed || !ok || !slices.ContainsFunc(d.Panels, func(p Panel) bool { return p.Chart == req.Chart }) {
		fail(403, "export denied")
		return
	}
	log.Printf("CSV export authorized actor=%q dashboard=%q chart=%q rows=%d columns=%d format=%q", current(r).Email, req.Dashboard, req.Chart, req.Rows, req.Columns, req.Format)
	json.NewEncoder(w).Encode(Row{"allowed": true})
}
