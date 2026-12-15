package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"sync"
	"time"
)

// 직렬화된 결과만 보관해 캐시 용량을 실제 바이트 단위로 제한한다.
type entry struct {
	users  int
	cancel context.CancelFunc
	data   []byte
	err    error
	ready  chan struct{}
	until  time.Time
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

// 같은 조회를 공유하는 모든 요청이 취소됐을 때만 실행 중인 작업을 취소한다.
func (c *Cache) leave(k [32]byte, x *entry) {
	c.mu.Lock()
	defer c.mu.Unlock()
	x.users--
	if x.users == 0 && x.ready != nil && c.items[k] == x {
		delete(c.items, k)
		x.cancel()
	}
}
func (c *Cache) get(ctx context.Context, key []byte, refresh bool, fetch func(context.Context) ([]Row, error)) ([]Row, error) {
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	k := sha256.Sum256(key)
	c.mu.Lock()
	if c.items == nil {
		c.items = make(map[[32]byte]*entry)
	}
	if x := c.items[k]; x != nil {
		if x.ready != nil {
			done := x.ready
			x.users++
			c.mu.Unlock()
			defer c.leave(k, x)
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-done:
				return x.read()
			}
		}
		if !refresh && time.Now().Before(x.until) {
			c.mu.Unlock()
			return x.read()
		}
		c.size -= len(x.data)
	}
	shared, cancel := context.WithCancel(context.WithoutCancel(ctx))
	defer cancel()
	x := &entry{ready: make(chan struct{}), users: 1, cancel: cancel}
	c.items[k] = x
	c.mu.Unlock()
	stop := context.AfterFunc(ctx, func() { c.leave(k, x) })
	defer stop()
	rows, err := fetch(shared)
	x.err = err
	if err == nil {
		x.data, x.err = json.Marshal(rows)
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	close(x.ready)
	x.ready = nil
	x.cancel = nil
	if c.items[k] != x {
		return nil, ctx.Err()
	}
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
