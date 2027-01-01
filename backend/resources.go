package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
)

type operation struct {
	Action    string          `json:"action"`
	Resource  string          `json:"resource"`
	ID        string          `json:"id"`
	Dashboard string          `json:"dashboard"`
	Data      json.RawMessage `json:"data"`
}

type batch struct {
	ReportShares map[string][]string `json:"reportShares,omitempty"`
	Revision     string              `json:"revision"`
	Operations   []operation         `json:"operations"`
	DryRun       bool                `json:"dryRun"`
	Preview      *Request            `json:"preview"`
}

var notFound = errors.New("resource not found")
var duplicate = errors.New("resource already exists")
var forbidden = errors.New("dataset changes require an API token and FLOOKS_DATASET_WRITE=1")

type resource struct {
	path  string
	value json.RawMessage
	index int
}

// 파일 이름과 ID가 다를 수 있으므로 저장 위치는 항상 원본에서 찾는다.
func (all files) resources(kind string) (map[string]resource, error) {
	out := map[string]resource{}
	for name, b := range all {
		if !strings.HasPrefix(name, kind+"s/") || filepath.Ext(name) != ".json" {
			continue
		}
		var list []json.RawMessage
		if kind == "chart" {
			if err := decode(b, &list); err != nil {
				return nil, err
			}
		} else {
			list = []json.RawMessage{b}
		}
		for i, v := range list {
			id := objectID(v)
			if !validID.MatchString(id) || out[id].path != "" {
				return nil, fmt.Errorf("%s: invalid or duplicate id", name)
			}
			out[id] = resource{name, v, i}
		}
	}
	return out, nil
}

type object map[string]json.RawMessage

// JSON Merge Patch. 배열은 통째로 교체하고 null은 속성을 제거한다.
func merge(old, patch json.RawMessage) json.RawMessage {
	var dst, src object
	if json.Unmarshal(patch, &src) != nil || src == nil {
		return patch
	}
	if json.Unmarshal(old, &dst) != nil || dst == nil {
		dst = object{}
	}
	for key, v := range src {
		if string(v) == "null" {
			delete(dst, key)
		} else {
			dst[key] = merge(dst[key], v)
		}
	}
	return pretty(dst)
}

func (all files) change(op operation, allowDataset bool) error {
	if op.Action == "addPanel" {
		op.Resource = "dashboard"
		if op.Dashboard != "" {
			op.ID = op.Dashboard
		}
	}
	switch op.Resource {
	case "chart", "dashboard", "report":
	case "dataset":
		if !allowDataset {
			return forbidden
		}
	default:
		return errors.New("unknown resource")
	}
	if op.Action == "create" && op.ID == "" {
		op.ID = objectID(op.Data)
	}
	if !validID.MatchString(op.ID) {
		return errors.New("invalid resource id")
	}
	objects, err := all.resources(op.Resource)
	if err != nil {
		return err
	}
	old, exists := objects[op.ID]
	path := old.path
	if op.Action == "create" {
		if exists {
			return duplicate
		}
		path = op.Resource + "s/" + op.ID + ".json"
		if op.Resource == "chart" {
			path = additions
		} else {
			for k := range all {
				if strings.EqualFold(k, path) {
					return duplicate
				}
			}
		}
	} else if !exists {
		return notFound
	}
	var data object
	if op.Action != "delete" {
		if err = decode(op.Data, &data); err != nil || data == nil {
			return errors.New("expected object data")
		}
	}
	if op.Resource == "dataset" && op.Action != "delete" {
		// SQL 본문은 별도 파일로만 저장한다. 다른 데이터셋의 공유 SQL은 교체하지 않는다.
		if raw, ok := data["sqlText"]; ok {
			var sql string
			if json.Unmarshal(raw, &sql) != nil || strings.TrimSpace(sql) == "" {
				return errors.New("invalid sqlText")
			}
			base := op.ID + ".sql"
			if exists {
				var d Dataset
				if err = decode(old.value, &d); err != nil {
					return err
				}
				base = d.Sql
				if filepath.Base(base) != base || filepath.Ext(base) != ".sql" {
					return errors.New("invalid sql filename")
				}
			}
			target := filepath.Join(filepath.Dir(path), base)
			if !exists {
				for k := range all {
					if strings.EqualFold(k, target) {
						return duplicate
					}
				}
			}
			for id, entry := range objects {
				var d Dataset
				if err = decode(entry.value, &d); err != nil {
					return err
				}
				if id != op.ID && strings.EqualFold(target, filepath.Join(filepath.Dir(entry.path), d.Sql)) {
					return errors.New("shared SQL file")
				}
			}
			all[target] = []byte(sql)
			delete(data, "sqlText")
			data["sql"] = pretty(base)
			op.Data = pretty(data)
		}
	}
	value := op.Data
	switch op.Action {
	case "create", "replace":
	case "patch":
		value = merge(old.value, op.Data)
		// Legacy callers replace only the ordered ID list. Drop presentation
		// metadata for detached dashboards, but validate explicit items as sent.
		if op.Resource == "report" && data["dashboards"] != nil {
			var r Report
			if err := decode(value, &r); err != nil {
				return err
			}
			keep := grants{}
			for _, id := range r.Dashboards {
				keep[id] = "view"
			}
			remaining := r.visible(keep)
			if data["items"] == nil {
				r.Items = remaining.Items
			}
			if data["bindings"] == nil {
				r.Bindings = remaining.Bindings
			}
			value = pretty(r)
		}
	case "delete":
	case "addPanel":
		var obj object
		if err = decode(old.value, &obj); err != nil {
			return err
		}
		var panels []json.RawMessage
		if err = decode(obj["panels"], &panels); err != nil {
			return err
		}
		obj["panels"] = pretty(append(panels, op.Data))
		value = pretty(obj)
	default:
		return errors.New("unknown action")
	}
	if op.Action != "delete" && objectID(value) != op.ID {
		return errors.New("resource id mismatch")
	}
	if op.Resource == "chart" {
		var list []json.RawMessage
		if b, ok := all[path]; ok {
			if err = decode(b, &list); err != nil {
				return err
			}
		}
		switch op.Action {
		case "delete":
			list = append(list[:old.index], list[old.index+1:]...)
		case "create":
			list = append(list, value)
		default:
			list[old.index] = value
		}
		all[path] = pretty(list)
	} else if op.Action == "delete" {
		delete(all, path)
	} else {
		all[path] = pretty(value)
	}
	return nil
}

func difference(old, all files) files {
	out := files{}
	for k, b := range all {
		if !bytes.Equal(old[k], b) {
			out[k] = b
		}
	}
	for k := range old {
		if _, ok := all[k]; !ok {
			out[k] = nil
		}
	}
	return out
}
