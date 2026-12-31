package main

import (
	bq "cloud.google.com/go/bigquery"
	"context"
	"log"
	"net/http"
	"os"
	"strconv"
	"time"
	_ "time/tzdata"
)

func main() {
	// 오프라인 검사에서는 인증이나 HTTP 서버 초기화가 필요 없다.
	if len(os.Args) > 1 {
		if len(os.Args) != 3 || os.Args[1] != "validate" {
			log.Fatal("Usage: flooks validate <config-directory>")
		}
		cfg, err := load(os.Args[2])
		if err != nil {
			log.Fatal(err)
		}
		log.Printf("Valid configuration: %d datasets, %d charts, %d dashboards, %d reports", len(cfg.Datasets), len(cfg.Charts), len(cfg.Dashboards), len(cfg.Reports))
		return
	}
	client, e := bq.NewClient(context.Background(), os.Getenv("BIGQUERY_PROJECT_ID"))
	if e != nil {
		log.Fatal(e)
	}
	defer client.Close()
	client.Location = os.Getenv("BIGQUERY_LOCATION")
	budget := int64(10 << 30)
	if raw := os.Getenv("FLOOKS_MAX_BYTES_BILLED"); raw != "" {
		budget, e = strconv.ParseInt(raw, 10, 64)
		if e != nil || budget <= 0 {
			log.Fatal("FLOOKS_MAX_BYTES_BILLED must be a positive integer")
		}
	}
	s := &Server{editor: os.Getenv("FLOOKS_EDITOR") == "1", store: Store{maxBytes: budget, client: client, slots: make(chan struct{}, 4)}}
	mux := http.NewServeMux()
	auth, e := openAccounts()
	if e != nil {
		log.Fatal(e)
	}
	s.accounts = auth
	if auth != nil {
		go s.scheduleLoop()
	}
	if auth != nil && localMailbox() {
		go auth.signupMail()
	}
	mux.Handle("/api/", auth.wrap(http.HandlerFunc(s.handle)))
	mux.Handle("/", http.FileServer(http.Dir("dist")))
	addr := os.Getenv("LISTEN")
	if addr == "" {
		addr = ":5740"
	}
	log.Println("Flooks", addr)
	log.Fatal((&http.Server{Addr: addr, Handler: mux, ReadHeaderTimeout: 5 * time.Second}).ListenAndServe())
}
