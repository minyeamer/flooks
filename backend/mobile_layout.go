package main

import (
	"fmt"
	"strings"
	"unicode/utf8"
)

type MobileLayout struct {
	Canvas   *Canvas         `json:"canvas,omitempty"`
	Version  int             `json:"version"`
	Gap      int             `json:"gap"`
	Sections []MobileSection `json:"sections"`
}
type MobileSection struct {
	Title     string         `json:"title"`
	Collapsed bool           `json:"collapsed,omitempty"`
	Rows      [][]MobileCell `json:"rows"`
}
type MobileStyle struct {
	TitleSize      int    `json:"titleSize,omitempty"`
	ValueSize      int    `json:"valueSize,omitempty"`
	ComparisonSize int    `json:"comparisonSize,omitempty"`
	Padding        *int   `json:"padding,omitempty"`
	Color          string `json:"color,omitempty"`
	Background     string `json:"background,omitempty"`
}

func (s MobileStyle) valid() bool {
	for _, size := range []int{s.TitleSize, s.ValueSize, s.ComparisonSize} {
		if size != 0 && (size < 8 || size > 96) {
			return false
		}
	}
	return (s.Padding == nil || *s.Padding >= 0 && *s.Padding <= 64) &&
		(s.Color == "" || cellColor.MatchString(s.Color)) &&
		(s.Background == "" || cellColor.MatchString(s.Background))
}

type MobileFormat struct {
	TargetLine    *TargetLine            `json:"targetLine,omitempty"`
	SeriesColors  map[string]string      `json:"seriesColors,omitempty"`
	ColumnStyles  map[string]ColumnStyle `json:"columnStyles,omitempty"`
	Heatmap       map[string]string      `json:"heatmap,omitempty"`
	RowHeight     *int                   `json:"rowHeight,omitempty"`
	Format        *string                `json:"format,omitempty"`
	Decimals      *int                   `json:"decimals,omitempty"`
	XFormat       *string                `json:"xFormat,omitempty"`
	YFormat       *string                `json:"yFormat,omitempty"`
	TooltipFormat *string                `json:"tooltipFormat,omitempty"`
	Legend        *Legend                `json:"legend,omitempty"`
	Preset        *string                `json:"preset,omitempty"`
}
type MobileText struct {
	Text  string `json:"text"`
	Size  int    `json:"size"`
	Color string `json:"color"`
}
type MobileCell struct {
	Frame        *Box          `json:"frame,omitempty"`
	Text         *MobileText   `json:"text,omitempty"`
	Format       *MobileFormat `json:"format,omitempty"`
	WidthPercent *int          `json:"widthPercent,omitempty"`
	ChartTitle   string        `json:"chartTitle,omitempty"`
	Style        *MobileStyle  `json:"style,omitempty"`
	Ref          string        `json:"ref"`
	Height       *int          `json:"height,omitempty"`
	Title        string        `json:"title,omitempty"`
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
	if l.Canvas != nil && (l.Canvas.Width < 280 || l.Canvas.Width > 1024 || l.Canvas.Height < 1 || l.Canvas.Height > 100000) {
		return fmt.Errorf("invalid mobile canvas")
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
				if c.WidthPercent != nil && (*c.WidthPercent < 25 || *c.WidthPercent > 100) {
					return fmt.Errorf("invalid mobile width %q", c.Ref)
				}
				if l.Canvas != nil && (c.Frame == nil || !c.Frame.valid(*l.Canvas)) {
					return fmt.Errorf("invalid mobile frame %q", c.Ref)
				}
				if c.Text != nil && (!strings.HasPrefix(c.Ref, "texts:") || c.Text.Size < 0 || c.Text.Size > 200 || c.Text.Color != "" && !cellColor.MatchString(c.Text.Color)) {
					return fmt.Errorf("invalid mobile text %q", c.Ref)
				}
				if c.ChartTitle != "" || c.Style != nil || c.Format != nil {
					if !strings.HasPrefix(c.Ref, "panels:") || utf8.RuneCountInString(c.ChartTitle) > 100 || c.Style != nil && !c.Style.valid() {
						return fmt.Errorf("invalid mobile chart appearance %q", c.Ref)
					}
				}
				if utf8.RuneCountInString(c.Title) > 100 || c.Height != nil && (*c.Height < 44 || *c.Height > 1200) {
					return fmt.Errorf("invalid mobile cell %q", c.Ref)
				}
			}
		}
	}
	return nil
}
