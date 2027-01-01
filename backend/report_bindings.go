package main

import (
	"errors"
	"strings"
)

// Keys are dashboard IDs. A period is the dashboard's primary picker, never a comparison override.
type ReportBinding struct {
	Label   string            `json:"label"`
	Targets map[string]string `json:"targets"`
}

func (c *Config) bindingType(board Dashboard, target string) string {
	if target == "period" {
		if board.DatePicker.Single {
			return "single"
		}
		return "range"
	}
	id, ok := strings.CutPrefix(target, "filter:")
	if !ok {
		return ""
	}
	for _, f := range board.Filters {
		if f.Id == id {
			field := c.Datasets[f.Dataset].Dimensions[f.Field]
			return f.Type + "/" + f.Operator + "/" + field.Type
		}
	}
	return ""
}

func (c *Config) checkBindings(r Report, boards map[string]bool) error {
	used := map[[2]string]bool{}
	labels := map[string]bool{}
	for _, binding := range r.Bindings {
		label := strings.TrimSpace(binding.Label)
		if label == "" || labels[label] || len(binding.Targets) < 2 {
			return errors.New("expected a unique condition name and at least two dashboards")
		}
		labels[label] = true
		kind := ""
		for id, target := range binding.Targets {
			key := [2]string{id, target}
			t := c.bindingType(c.Dashboards[id], target)
			if !boards[id] || used[key] || t == "" || (kind != "" && kind != t) {
				return errors.New("missing, repeated or incompatible report condition")
			}
			used[key] = true
			kind = t
		}
	}
	return nil
}
