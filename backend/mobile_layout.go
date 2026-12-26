package main

import (
	"fmt"
	"unicode/utf8"
)

type MobileLayout struct {
	Version  int             `json:"version"`
	Gap      int             `json:"gap"`
	Sections []MobileSection `json:"sections"`
}
type MobileSection struct {
	Title     string         `json:"title"`
	Collapsed bool           `json:"collapsed,omitempty"`
	Rows      [][]MobileCell `json:"rows"`
}
type MobileCell struct {
	Ref    string `json:"ref"`
	Height *int   `json:"height,omitempty"`
	Title  string `json:"title,omitempty"`
}

func checkMobile(d *Dashboard, periods map[string]string) error {
	l := d.MobileLayout
	refs := map[string]bool{}
	for _, p := range d.Panels {
		id := p.Id
		if id == "" {
			id = p.MobileId
		}
		if id == "" && l == nil {
			continue
		}
		if !validID.MatchString(id) || refs["panels:"+id] || (p.Id != "" && p.MobileId != "") {
			return fmt.Errorf("invalid or duplicate mobile panel ID %q", id)
		}
		refs["panels:"+id] = true
	}
	for _, t := range d.Texts {
		if t.MobileId == "" && l == nil {
			continue
		}
		if !validID.MatchString(t.MobileId) || refs["texts:"+t.MobileId] {
			return fmt.Errorf("invalid or duplicate mobile text ID %q", t.MobileId)
		}
		refs["texts:"+t.MobileId] = true
	}
	if l == nil {
		return nil
	}
	for id := range periods {
		refs["period:"+id] = true
	}
	for _, f := range d.Filters {
		refs["filters:"+f.Id] = true
	}
	if l.Version != 1 || l.Gap < 0 || l.Gap > 32 || l.Sections == nil {
		return fmt.Errorf("invalid mobileLayout")
	}
	for _, s := range l.Sections {
		if s.Rows == nil || utf8.RuneCountInString(s.Title) > 100 {
			return fmt.Errorf("invalid mobile section")
		}
		for _, r := range s.Rows {
			if len(r) < 1 || len(r) > 2 {
				return fmt.Errorf("invalid mobile row width")
			}
			for _, c := range r {
				if !refs[c.Ref] {
					return fmt.Errorf("unknown or duplicate mobile reference %q", c.Ref)
				}
				delete(refs, c.Ref)
				if utf8.RuneCountInString(c.Title) > 100 || c.Height != nil && (*c.Height < 44 || *c.Height > 1200) {
					return fmt.Errorf("invalid mobile cell %q", c.Ref)
				}
			}
		}
	}
	return nil
}
