package main

import (
	bq "cloud.google.com/go/bigquery"
	"context"
	"log"
	"net/http"
	"os"
	"time"
	_ "time/tzdata"
)

func main() {
	client, e := bq.NewClient(context.Background(), os.Getenv("BIGQUERY_PROJECT_ID"))
	if e != nil {
		log.Fatal(e)
	}
	defer client.Close()
	client.Location = os.Getenv("BIGQUERY_LOCATION")
	s := &Server{store: Store{client: client, slots: make(chan struct{}, 4)}}
	mux := http.NewServeMux()
	mux.HandleFunc("/api/", s.handle)
	mux.Handle("/", http.FileServer(http.Dir("dist")))
	addr := os.Getenv("LISTEN")
	if addr == "" {
		addr = ":5740"
	}
	log.Println("Flooks", addr)
	log.Fatal((&http.Server{Addr: addr, Handler: mux, ReadHeaderTimeout: 5 * time.Second}).ListenAndServe())
}
