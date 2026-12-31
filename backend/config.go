package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

type Config struct {
	Reports    map[string]Report
	Datasets   map[string]Dataset
	Charts     map[string]Chart
	Dashboards map[string]Dashboard
}

var validID = regexp.MustCompile("^[a-zA-Z_][a-zA-Z_0-9]*$")

func decode(data []byte, dest any) error {
	d := json.NewDecoder(bytes.NewReader(data))
	d.DisallowUnknownFields()
	if err := d.Decode(dest); err != nil {
		if syntax, ok := err.(*json.SyntaxError); ok {
			return fmt.Errorf("line %d: %w", 1+bytes.Count(data[:syntax.Offset], []byte("\n")), err)
		}
		return err
	}
	if d.Decode(new(any)) != io.EOF {
		return fmt.Errorf("unexpected trailing data")
	}
	return nil
}

func emptyConfig() *Config {
	return &Config{Reports: map[string]Report{}, Datasets: map[string]Dataset{}, Charts: map[string]Chart{}, Dashboards: map[string]Dashboard{}}
}

func load(root string) (*Config, error) {
	c := emptyConfig()
	for _, dir := range []string{"datasets", "charts", "dashboards", "reports"} {
		if dir == "reports" {
			if _, e := os.Stat(filepath.Join(root, dir)); os.IsNotExist(e) {
				continue
			}
		}
		err := filepath.WalkDir(filepath.Join(root, dir), func(path string, entry os.DirEntry, e error) (err error) {
			if e != nil {
				return e
			}
			if entry.IsDir() || !strings.HasSuffix(path, ".json") {
				return nil
			}
			defer func() {
				if err != nil {
					err = fmt.Errorf("%s: %w", path, err)
				}
			}()
			b, e := os.ReadFile(path)
			if e != nil {
				return e
			}
			switch dir {
			case "datasets":
				var d Dataset
				if e = decode(b, &d); e != nil {
					return e
				}
				if !validID.MatchString(d.Id) || c.Datasets[d.Id].Id != "" {
					return fmt.Errorf("invalid or duplicate dataset id %q", d.Id)
				}
				if d.Dimensions[d.DateField].Type != "date" {
					return fmt.Errorf("invalid dateField %q", d.DateField)
				}
				if filepath.Base(d.Sql) != d.Sql || filepath.Ext(d.Sql) != ".sql" {
					return fmt.Errorf("%s: invalid sql filename", d.Id)
				}
				sql, e := os.ReadFile(filepath.Join(filepath.Dir(path), d.Sql))
				if e != nil {
					return e
				}
				d.source = strings.TrimSuffix(strings.TrimSpace(string(sql)), ";")
				if e = d.checkParams(); e != nil {
					return fmt.Errorf("%s: %w", d.Sql, e)
				}
				for k, f := range d.Dimensions {
					if !validID.MatchString(k) || f.Label == "" || !slices.Contains([]string{"number", "date", "string", "boolean", "time", "datetime", "timestamp"}, f.Type) {
						return fmt.Errorf("invalid dimensions.%s", k)
					}
				}
				for k, f := range d.Metrics {
					if !validID.MatchString(k) || f.Label == "" || f.Expression == "" || d.Dimensions[k].Label != "" || !formatOK(f.Format) {
						return fmt.Errorf("invalid metrics.%s", k)
					}
				}
				if d.Freshness != nil {
					if err := d.Freshness.validate(d); err != nil {
						return err
					}
				}
				c.Datasets[d.Id] = d
			case "charts":
				var charts []json.RawMessage
				if e = decode(b, &charts); e != nil {
					return e
				}
				for i, raw := range charts {
					var a Chart
					if e = decode(raw, &a); e != nil {
						return fmt.Errorf("[%d] %s: %w", i, a.Id, e)
					}
					if e = c.check(a); e != nil {
						return fmt.Errorf("[%d] %s: %w", i, a.Id, e)
					}
					c.Charts[a.Id] = a
				}
			case "reports":
				var r Report
				if e = decode(b, &r); e != nil {
					return e
				}
				return c.addReport(r)
			case "dashboards":
				var d Dashboard
				if e = decode(b, &d); e != nil {
					return e
				}
				if e = c.checkDashboard(&d); e != nil {
					return e
				}
				c.Dashboards[d.Id] = d
			}
			return nil
		})
		if err != nil {
			return nil, err
		}
	}
	if len(c.Dashboards) == 0 {
		return nil, fmt.Errorf("no dashboards")
	}
	return c, nil
}
