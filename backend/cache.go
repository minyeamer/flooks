package main

import (
	"crypto/sha256"
	"encoding/json"
	"sync"
	"time"
)

// 직렬화된 결과만 보관해 캐시 용량을 실제 바이트 단위로 제한한다.
type entry struct {
	data  []byte
	err   error
	ready chan struct{}
	until time.Time
}
type Cache struct {
	mu    sync.Mutex
	items map[[32]byte]*entry
	size  int
}

func (x *entry) read() ([]Row, error) {
	if x.err != nil {
		return nil, x.err
	}
	var rows []Row
	err := json.Unmarshal(x.data, &rows)
	return rows, err
}

func (c *Cache) get(key []byte, refresh bool, fetch func() ([]Row, error)) ([]Row, error) {
	k := sha256.Sum256(key)
	c.mu.Lock()
	if c.items == nil {
		c.items = make(map[[32]byte]*entry)
	}
	if x := c.items[k]; x != nil {
		if x.ready != nil {
			done := x.ready
			c.mu.Unlock()
			<-done
			return x.read()
		}
		if !refresh && time.Now().Before(x.until) {
			c.mu.Unlock()
			return x.read()
		}
		c.size -= len(x.data)
	}
	x := &entry{ready: make(chan struct{})}
	c.items[k] = x
	c.mu.Unlock()
	rows, err := fetch()
	x.err = err
	if err == nil {
		x.data, x.err = json.Marshal(rows)
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	close(x.ready)
	x.ready = nil
	x.until = time.Now().Add(10 * time.Minute)
	const maxSize = 128 << 20
	if x.err != nil || len(x.data) > maxSize {
		delete(c.items, k)
	} else {
		c.size += len(x.data)
		for id, y := range c.items {
			if y != x && y.ready == nil && (time.Now().After(y.until) || c.size > maxSize) {
				delete(c.items, id)
				c.size -= len(y.data)
			}
		}
	}
	return rows, x.err
}
