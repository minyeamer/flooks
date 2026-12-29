package main

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"errors"
	"io/fs"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

const historyDir = ".flooks-history"

var historyPath = regexp.MustCompile(`^\.flooks-history/(dashboard|chart|dataset)\.[a-zA-Z_][a-zA-Z0-9_]*\.[0-9]+-[A-Z2-7]+\.json$`)

type version struct {
	ID           string    `json:"id"`
	At           time.Time `json:"at"`
	Actor        string    `json:"actor"`
	RestoredFrom string    `json:"restoredFrom,omitempty"`
	Before       Row       `json:"before"`
	After        Row       `json:"after"`
	Blocked      string    `json:"blocked,omitempty"`
}

func author(r *http.Request) string {
	if email := current(r).Email; email != "" {
		return email
	}
	if r.Header.Get("Authorization") != "" {
		return "API 토큰"
	}
	return "로컬 편집자"
}

func historyFolder(root string) (string, error) {
	dir := filepath.Join(root, historyDir)
	info, err := os.Lstat(dir)
	if err != nil {
		return dir, err
	}
	if !info.IsDir() {
		return dir, errors.New("invalid history directory")
	}
	return dir, nil
}

// Preserve exact numeric literals, including INT64 parameters. SQL lives outside dataset JSON.
func (all files) state(entry resource) (Row, error) {
	if entry.path == "" {
		return nil, nil
	}
	var data Row
	dec := json.NewDecoder(bytes.NewReader(entry.value))
	dec.UseNumber()
	if err := dec.Decode(&data); err != nil {
		return nil, err
	}
	if strings.HasPrefix(entry.path, "datasets/") {
		sql, _ := data["sql"].(string)
		data["sqlText"] = string(all[filepath.Join(filepath.Dir(entry.path), sql)])
	}
	return data, nil
}

// One save ID across all changed resources. Independent files keep unrelated objects
// out of the restore path, even when multiple charts share a configuration file.
func recordChanges(root string, old, changes files, actor, restored string) (files, error) {
	next := maps.Clone(old)
	for k, v := range changes {
		if v == nil {
			delete(next, k)
		} else {
			next[k] = v
		}
	}
	out := maps.Clone(changes)
	now := time.Now().UTC()
	id := strconv.FormatInt(now.UnixNano(), 10) + "-" + rand.Text()
	for _, kind := range []string{"chart", "dataset", "dashboard"} {
		a, err := old.resources(kind)
		if err != nil {
			return nil, err
		}
		b, err := next.resources(kind)
		if err != nil {
			return nil, err
		}
		union := maps.Clone(a)
		maps.Copy(union, b)
		for key := range union {
			before, err := old.state(a[key])
			if err != nil {
				return nil, err
			}
			after, err := next.state(b[key])
			if err != nil {
				return nil, err
			}
			if reflect.DeepEqual(before, after) {
				continue
			}
			path := historyDir + "/" + kind + "." + key + "." + id + ".json"
			if !historyPath.MatchString(path) {
				return nil, errors.New("invalid history path")
			}
			out[path], err = json.Marshal(version{ID: id, At: now, Actor: actor, RestoredFrom: restored, Before: before, After: after})
			if err != nil {
				return nil, err
			}
		}
	}
	if len(out) > len(changes) {
		dir, err := historyFolder(root)
		if errors.Is(err, fs.ErrNotExist) {
			err = os.Mkdir(dir, 0700)
		}
		if err != nil {
			return nil, err
		}
	}
	return out, nil
}

func versions(root, kind, id, wanted string) ([]version, error) {
	result := []version{}
	dir, err := historyFolder(root)
	if errors.Is(err, fs.ErrNotExist) {
		return result, nil
	}
	if err != nil {
		return nil, err
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	prefix := kind + "." + id + "."
	slices.Reverse(entries)
	for _, e := range entries {
		if !strings.HasPrefix(e.Name(), prefix) || !historyPath.MatchString(historyDir+"/"+e.Name()) {
			continue
		}
		if !e.Type().IsRegular() {
			return nil, errors.New("invalid history entry")
		}
		data, err := os.ReadFile(filepath.Join(dir, e.Name()))
		if err != nil {
			return nil, err
		}
		var v version
		dec := json.NewDecoder(bytes.NewReader(data))
		dec.UseNumber()
		if err = dec.Decode(&v); err != nil || prefix+v.ID+".json" != e.Name() {
			return nil, errors.New("invalid history data")
		}
		// Never cross a delete/re-create boundary, even with a known old version ID.
		if v.After == nil {
			break
		}
		if wanted == "" || wanted == v.ID {
			result = append(result, v)
		}
		if v.Before == nil || wanted != "" && len(result) > 0 {
			break
		}
	}
	return result, nil
}

func redactState(data Row) {
	for k, value := range data {
		switch strings.ToLower(k) {
		case "sqltext", "sql", "parameters":
			delete(data, k)
		case "dimensions", "metrics":
			fields, _ := value.(map[string]any)
			for _, v := range fields {
				field, _ := v.(map[string]any)
				maps.DeleteFunc(field, func(key string, _ any) bool { return strings.EqualFold(key, "expression") })
			}
		}
	}
}

func metadataDelta(from, to map[string]any) Row {
	patch := Row{}
	for k := range from {
		if _, ok := to[k]; !ok {
			patch[k] = nil
		}
	}
	for k, v := range to {
		if reflect.DeepEqual(from[k], v) {
			continue
		}
		a, aok := from[k].(map[string]any)
		b, bok := v.(map[string]any)
		if aok && bok {
			patch[k] = metadataDelta(a, b)
		} else {
			patch[k] = v
		}
	}
	return patch
}

func restoreOperation(c *Config, kind, id string, now, prior Row, admin bool) (operation, string) {
	op := operation{Resource: kind, ID: id, Action: "replace"}
	if prior == nil {
		return op, "생성 이전으로 복원할 수 없습니다."
	}
	if reflect.DeepEqual(now, prior) {
		return op, "현재 설정과 같습니다."
	}
	if missing := missingReferences(c, kind, prior); len(missing) > 0 {
		return op, "복원에 필요한 항목이 없습니다 · " + strings.Join(missing, ", ")
	}
	data := maps.Clone(prior)
	if kind == "dataset" {
		if prior["sql"] != now["sql"] {
			return op, "SQL 파일 경로가 변경되었습니다."
		}
		if !admin {
			op.Action = "patch"
			op.Data = pretty(metadataDelta(now, prior))
			if !datasetLabels(c, op) {
				return op, "SQL 및 필드 편집 권한이 필요합니다."
			}
			return op, ""
		}
		if prior["sqlText"] == now["sqlText"] {
			delete(data, "sqlText")
		}
	}
	op.Data = pretty(data)
	return op, ""
}

func affected(c *Config, kind, id string) []string {
	keys := []string{}
	charts := map[string]bool{}
	for k, ch := range c.Charts {
		if kind == "dataset" && ch.Dataset == id || kind == "chart" && k == id {
			charts[k] = true
			if kind == "dataset" {
				keys = append(keys, "chart/"+k)
			}
		}
	}
	for k, d := range c.Dashboards {
		used := false
		for _, p := range d.Panels {
			used = used || charts[p.Chart]
		}
		for _, f := range d.Filters {
			used = used || kind == "dataset" && f.Dataset == id
		}
		if used {
			keys = append(keys, "dashboard/"+k)
		}
	}
	slices.Sort(keys)
	return keys
}

func (all files) currentState(kind, id string) (Row, error) {
	entries, err := all.resources(kind)
	if err != nil {
		return nil, err
	}
	return all.state(entries[id])
}

// Check outgoing references from the proposed version as well as current consumers.
func missingReferences(c *Config, kind string, data Row) []string {
	missing := map[string]bool{}
	check := func(kind, id string) {
		if id != "" && !c.includes(kind, id) {
			missing[kind+"/"+id] = true
		}
	}
	switch kind {
	case "dashboard":
		var d Dashboard
		if json.Unmarshal(pretty(data), &d) == nil {
			for _, p := range d.Panels {
				check("chart", p.Chart)
			}
			for _, f := range d.Filters {
				check("dataset", f.Dataset)
			}
		}
	case "chart":
		id, _ := data["dataset"].(string)
		check("dataset", id)
	}
	return slices.Sorted(maps.Keys(missing))
}
