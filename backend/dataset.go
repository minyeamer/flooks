package main

type Field struct {
	Unit            string `json:"unit,omitempty"`
	Aggregation     string `json:"aggregation,omitempty"`
	Numerator       string `json:"numerator,omitempty"`
	Denominator     string `json:"denominator,omitempty"`
	AggregationNote string `json:"aggregationNote,omitempty"`

	Description    string `json:"description,omitempty"`
	Origin         string `json:"origin,omitempty"`
	DbtType        string `json:"dbtType,omitempty"`
	DbtColumn      string `json:"dbtColumn,omitempty"`
	DbtDescription string `json:"dbtDescription,omitempty"`
	Label          string `json:"label"`
	Type           string `json:"type"`
	Expression     string `json:"expression"`
	Format         string `json:"format"`
}

type Dataset struct {
	Freshness      *Freshness `json:"freshness,omitempty"`
	Description    string     `json:"description,omitempty"`
	Origin         string     `json:"origin,omitempty"`
	DbtGeneratedAt string     `json:"dbtGeneratedAt,omitempty"`
	DbtModel       string     `json:"dbtModel,omitempty"`
	DbtDescription string     `json:"dbtDescription,omitempty"`
	DbtParents     []string   `json:"dbtParents,omitempty"`
	source         string
	Parameters     map[string]int64 `json:"parameters,omitempty"`
	Id             string           `json:"id"`
	Name           string           `json:"name"`
	Sql            string           `json:"sql"`
	DateField      string           `json:"dateField"`
	Dimensions     map[string]Field `json:"dimensions"`
	Metrics        map[string]Field `json:"metrics"`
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

type CellRule struct {
	Upper     string `json:"upper,omitempty"`
	TextColor string `json:"textColor,omitempty"`
	Row       bool   `json:"row,omitempty"`
	Totals    bool   `json:"totals,omitempty"`
	Operator  string `json:"operator"`
	Value     string `json:"value"`
	Color     string `json:"color"`
}
type ColumnStyle struct {
	HeatMin     *float64   `json:"heatMin,omitempty"`
	HeatMax     *float64   `json:"heatMax,omitempty"`
	Format      string     `json:"format,omitempty"`
	Decimals    *int       `json:"decimals,omitempty"`
	Ungrouped   bool       `json:"ungrouped,omitempty"`
	Parentheses bool       `json:"parentheses,omitempty"`
	Zero        *string    `json:"zero,omitempty"`
	Empty       *string    `json:"empty,omitempty"`
	TextColor   string     `json:"textColor,omitempty"`
	Background  string     `json:"background,omitempty"`
	Width       int        `json:"width,omitempty"`
	Wrap        bool       `json:"wrap,omitempty"`
	Align       string     `json:"align,omitempty"`
	HideTotal   bool       `json:"hideTotal,omitempty"`
	Rules       []CellRule `json:"rules,omitempty"`
}
type Chart struct {
	DrillPath      []string               `json:"drillPath,omitempty"`
	TargetLine     *TargetLine            `json:"targetLine,omitempty"`
	SeriesColors   map[string]string      `json:"seriesColors,omitempty"`
	RowHeight      int                    `json:"rowHeight,omitempty"`
	Preset         string                 `json:"preset,omitempty"`
	ColumnStyles   map[string]ColumnStyle `json:"columnStyles,omitempty"`
	ComparisonMode string                 `json:"comparisonMode"`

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
	Graph         string            `json:"graph,omitempty"`
	Legend        Legend            `json:"legend"`
	Inset         int               `json:"inset"`
	Metrics       []string          `json:"metrics"`
	Denominator   string            `json:"denominator"`
	Rows          []string          `json:"rows"`
	Columns       []string          `json:"columns"`
	Sort          Sort              `json:"sort"`
	TableOptions  *TableOptions     `json:"tableOptions,omitempty"`
	ShowTotals    bool              `json:"showTotals"`
	Heatmap       map[string]string `json:"heatmap"`
	PageSize      int               `json:"pageSize"`
}

type TableOptions struct {
	OptionalMetrics []string              `json:"optionalMetrics,omitempty"`
	ExpandDepth     int                   `json:"expandDepth,omitempty"`
	Subtotals       string                `json:"subtotals,omitempty"`
	TotalPosition   string                `json:"totalPosition,omitempty"`
	Levels          map[string]PivotLevel `json:"levels,omitempty"`
}
type PivotLevel struct {
	Field     string `json:"field,omitempty"`
	Direction string `json:"direction,omitempty"`
	Limit     int    `json:"limit,omitempty"`
}

type Sort struct {
	Field     string `json:"field"`
	Direction string `json:"direction"`
}

type Window struct {
	Mode string `json:"mode"`
	Days int    `json:"days"`
}

type TargetLine struct {
	Enabled bool    `json:"enabled"`
	Value   float64 `json:"value"`
	Label   string  `json:"label,omitempty"`
	Color   string  `json:"color,omitempty"`
}

type Legend struct {
	Position string `json:"position"`
}

type Box struct {
	MobileOnly bool   `json:"mobileOnly,omitempty"`
	Group      string `json:"group,omitempty"`
	Locked     bool   `json:"locked,omitempty"`
	Z          int    `json:"z,omitempty"`
	X          int    `json:"x"`
	Y          int    `json:"y"`
	Width      int    `json:"width"`
	Height     int    `json:"height"`
}

type Canvas struct {
	Width      int    `json:"width"`
	Height     int    `json:"height"`
	Background string `json:"background"`
}

type Filter struct {
	RangeId     string `json:"rangeId,omitempty"`
	Independent bool   `json:"independent,omitempty"`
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
	MobileId string `json:"mobileId,omitempty"`
	Box
	Text  string `json:"text"`
	Size  int    `json:"size"`
	Color string `json:"color"`
}

type DateRangeDef struct {
	Position   *Box   `json:"box,omitempty"`
	Id         string `json:"id"`
	Label      string `json:"label"`
	Default    string `json:"default,omitempty"`
	RelativeTo string `json:"relativeTo,omitempty"`
	Preset     string `json:"preset,omitempty"`
}
type MobilePanel struct {
	Order  int  `json:"order,omitempty"`
	Height int  `json:"height,omitempty"`
	Hidden bool `json:"hidden,omitempty"`
}

type Panel struct {
	MobileId  string       `json:"mobileId,omitempty"`
	Mobile    *MobilePanel `json:"mobile,omitempty"`
	Id        string       `json:"id,omitempty"`
	RangeId   string       `json:"rangeId,omitempty"`
	CompareTo string       `json:"compareTo,omitempty"`
	Box
	Chart string `json:"chart"`
}

type BatchOption struct {
	Label string `json:"label"`
	Value *int64 `json:"value"`
}
type Picker struct {
	RangeId string `json:"rangeId,omitempty"`
	Box
	Single    bool          `json:"single,omitempty"`
	Parameter string        `json:"parameter,omitempty"`
	Options   []BatchOption `json:"options,omitempty"`
}
type Dashboard struct {
	MobileLayout     *MobileLayout                `json:"mobileLayout,omitempty"`
	DateRanges       []DateRangeDef               `json:"dateRanges,omitempty"`
	DimensionColors  map[string]map[string]string `json:"dimensionColors,omitempty"`
	Presets          map[string]Style             `json:"presets,omitempty"`
	Id               string                       `json:"id"`
	Title            string                       `json:"title"`
	Canvas           Canvas                       `json:"canvas"`
	Timezone         string                       `json:"timezone"`
	DefaultDateRange string                       `json:"defaultDateRange"`
	DatePicker       Picker                       `json:"datePicker"`
	Filters          []Filter                     `json:"filters"`
	Texts            []Text                       `json:"texts"`
	Panels           []Panel                      `json:"panels"`
}

type Request struct {
	Cross        []CrossSelection    `json:"cross,omitempty"`
	CompareStart string              `json:"compareStart,omitempty"`
	Batch        *int64              `json:"batch,omitempty"`
	Dashboard    string              `json:"dashboard"`
	Charts       []string            `json:"charts"`
	DateRange    Range               `json:"dateRange"`
	Filters      map[string][]string `json:"filters"`
	Refresh      bool                `json:"refresh"`
	Filter       string              `json:"filter"`
}

type Range struct {
	Start string `json:"start"`
	End   string `json:"end"`
}
