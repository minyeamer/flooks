package main

type Field struct {
	Label      string `json:"label"`
	Type       string `json:"type"`
	Expression string `json:"expression"`
	Format     string `json:"format"`
}

type Dataset struct {
	source     string
	Parameters map[string]int64 `json:"parameters,omitempty"`
	Id         string           `json:"id"`
	Name       string           `json:"name"`
	Sql        string           `json:"sql"`
	DateField  string           `json:"dateField"`
	Dimensions map[string]Field `json:"dimensions"`
	Metrics    map[string]Field `json:"metrics"`
}

type Condition struct {
	Field    string   `json:"field"`
	Operator string   `json:"operator"`
	Value    []string `json:"value"`
}

type Style struct {
	TitleSize      int    `json:"titleSize"`
	ValueSize      int    `json:"valueSize"`
	ComparisonSize int    `json:"comparisonSize"`
	Padding        *int   `json:"padding"`
	Color          string `json:"color"`
	Background     string `json:"background"`
}

type Chart struct {
	ComparisonMode string `json:"comparisonMode"`

	Id            string            `json:"id"`
	Title         string            `json:"title"`
	Type          string            `json:"type"`
	Dataset       string            `json:"dataset"`
	Metric        string            `json:"metric"`
	Comparison    string            `json:"comparison"`
	Format        string            `json:"format"`
	Decimals      *int              `json:"decimals"`
	Style         Style             `json:"style"`
	Filters       []Condition       `json:"filters"`
	X             string            `json:"x"`
	Y             string            `json:"y"`
	Series        string            `json:"series"`
	TimeRange     Window            `json:"timeRange"`
	TopN          int               `json:"topN"`
	Other         bool              `json:"other"`
	XFormat       string            `json:"xFormat"`
	YFormat       string            `json:"yFormat"`
	TooltipFormat string            `json:"tooltipFormat"`
	Legend        Legend            `json:"legend"`
	Inset         int               `json:"inset"`
	Metrics       []string          `json:"metrics"`
	Denominator   string            `json:"denominator"`
	Rows          []string          `json:"rows"`
	Columns       []string          `json:"columns"`
	Sort          Sort              `json:"sort"`
	ShowTotals    bool              `json:"showTotals"`
	Heatmap       map[string]string `json:"heatmap"`
	PageSize      int               `json:"pageSize"`
}

type Sort struct {
	Field     string `json:"field"`
	Direction string `json:"direction"`
}

type Window struct {
	Mode string `json:"mode"`
	Days int    `json:"days"`
}

type Legend struct {
	Position string `json:"position"`
}

type Box struct {
	Group  string `json:"group,omitempty"`
	Locked bool   `json:"locked,omitempty"`
	Z      int    `json:"z,omitempty"`
	X      int    `json:"x"`
	Y      int    `json:"y"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
}

type Canvas struct {
	Width      int    `json:"width"`
	Height     int    `json:"height"`
	Background string `json:"background"`
}

type Filter struct {
	Box
	Id       string   `json:"id"`
	Dataset  string   `json:"dataset"`
	Field    string   `json:"field"`
	Type     string   `json:"type"`
	Operator string   `json:"operator"`
	Default  []string `json:"default"`
	Scope    []string `json:"scope"`
}

type Text struct {
	Box
	Text  string `json:"text"`
	Size  int    `json:"size"`
	Color string `json:"color"`
}

type Panel struct {
	Box
	Chart string `json:"chart"`
}

type Dashboard struct {
	Id               string   `json:"id"`
	Title            string   `json:"title"`
	Canvas           Canvas   `json:"canvas"`
	Timezone         string   `json:"timezone"`
	DefaultDateRange string   `json:"defaultDateRange"`
	DatePicker       Box      `json:"datePicker"`
	Filters          []Filter `json:"filters"`
	Texts            []Text   `json:"texts"`
	Panels           []Panel  `json:"panels"`
}

type Request struct {
	Dashboard string              `json:"dashboard"`
	Charts    []string            `json:"charts"`
	DateRange Range               `json:"dateRange"`
	Filters   map[string][]string `json:"filters"`
	Refresh   bool                `json:"refresh"`
	Filter    string              `json:"filter"`
}

type Range struct {
	Start string `json:"start"`
	End   string `json:"end"`
}
