package main

import (
	"embed"
	"encoding/json"
	"io"
	"net/http"
)

//go:embed schemas/*.json
var schemas embed.FS

func apiDocs(w http.ResponseWriter, r *http.Request, path string) {
	if r.Method != "GET" {
		w.WriteHeader(405)
		io.WriteString(w, `{"error":"expected GET"}`)
		return
	}
	if path == "docs" {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		io.WriteString(w, `<!doctype html><html lang="ko"><meta charset="utf-8"><title>Flooks API</title>
<link rel="stylesheet" href="/swagger/swagger-ui.css"><div id="swagger-ui"></div>
<script src="/swagger/swagger-ui-bundle.js"></script>
<script>SwaggerUIBundle({url:'/api/v1/openapi.json',dom_id:'#swagger-ui',validatorUrl:null,deepLinking:true,docExpansion:'list'})</script></html>`)
		return
	}
	json.NewEncoder(w).Encode(openAPI())
}

func openAPI() Row {
	str := Row{"type": "string"}
	ref := func(k string) Row { return Row{"$ref": "#/components/schemas/" + k} }
	array := func(v Row) Row { return Row{"type": "array", "items": v} }
	content := func(schema Row) Row { return Row{"application/json": Row{"schema": schema}} }
	models := Row{}
	for _, kind := range []string{"dataset", "chart", "dashboard", "report"} {
		raw, _ := schemas.ReadFile("schemas/" + kind + ".schema.json")
		var schema Row
		if err := json.Unmarshal(raw, &schema); err != nil {
			panic(err)
		}
		delete(schema, "$schema")
		models[kind] = schema
	}
	parameters := Row{"type": "object", "additionalProperties": Row{"type": "integer"}}
	dateRange := Row{"type": "object", "required": []string{"start", "end"}, "properties": Row{"start": Row{"type": "string", "format": "date"}, "end": Row{"type": "string", "format": "date"}}}
	models["datasetInput"] = Row{"type": "object", "required": []string{"id", "dimensions", "metrics", "dateField"}, "properties": Row{
		"id": str, "name": str, "dateField": str, "parameters": parameters, "sql": str, "sqlText": Row{"type": "string", "description": "SQL source instead of an existing filename"}, "dimensions": Row{"type": "object"}, "metrics": Row{"type": "object"}}}
	models["request"] = Row{"type": "object", "required": []string{"dashboard", "dateRange"}, "properties": Row{
		"cross":        array(Row{"type": "object", "required": []string{"source", "fields"}, "properties": Row{"source": str, "fields": Row{"type": "object", "additionalProperties": array(str)}}}),
		"compareStart": Row{"type": "string", "format": "date", "description": "Earlier start of an equal-length scorecard comparison window"},
		"batch":        Row{"type": "integer"}, "dashboard": str, "charts": array(str), "dateRange": dateRange,
		"filters": Row{"type": "object", "additionalProperties": array(str)}, "filter": str, "refresh": Row{"type": "boolean"}}}
	models["operation"] = Row{"type": "object", "required": []string{"action"}, "properties": Row{
		"resource": Row{"enum": []string{"chart", "dashboard", "dataset", "report"}}, "action": Row{"enum": []string{"create", "replace", "patch", "delete", "addPanel", "restore"}}, "id": str, "dashboard": str, "data": Row{"type": "object"}}}
	models["batch"] = Row{"type": "object", "properties": Row{"reportShares": Row{"type": "object", "additionalProperties": array(str)}, "revision": str, "operations": array(ref("operation")), "dryRun": Row{"type": "boolean"}, "preview": ref("request")}}
	models["error"] = Row{"type": "object", "properties": Row{"error": str, "status": Row{"type": "integer"}}}
	paths := Row{}
	add := func(path, method, summary string, body, result Row, params ...Row) {
		if paths[path] == nil {
			paths[path] = Row{}
		}
		code := "200"
		if method == "post" && (path == "/charts" || path == "/datasets" || path == "/dashboards" || path == "/reports") {
			code = "201"
		}
		op := Row{"summary": summary, "responses": Row{code: Row{"description": "Success", "content": content(result)}, "default": Row{"description": "Error", "content": content(ref("error"))}}}
		if body != nil {
			op["requestBody"] = Row{"required": true, "content": content(body)}
		}
		if len(params) > 0 {
			op["parameters"] = params
		}
		paths[path].(Row)[method] = op
	}
	id := Row{"name": "id", "in": "path", "required": true, "schema": str}
	match := Row{"name": "If-Match", "in": "header", "schema": str, "description": "ETag from a previous read"}
	dry := Row{"name": "dryRun", "in": "query", "schema": Row{"type": "boolean"}}
	obj := Row{"type": "object"}
	for _, k := range []string{"dataset", "chart", "dashboard", "report"} {
		path := "/" + k + "s"
		input := ref(k)
		if k == "dataset" {
			input = ref("datasetInput")
		}
		add(path, "get", "List "+k+"s", nil, Row{"type": "object", "additionalProperties": ref(k)})
		add(path, "post", "Create "+k, input, obj, dry, match)
		views := []string{"render", "history"}
		if k != "chart" {
			views = append(views, "edit")
		}
		if k == "report" {
			views = []string{"edit", "navigation"}
		}
		params := []Row{id, {"name": "view", "in": "query", "schema": Row{"enum": views}}}
		response := ref(k)
		if k == "report" {
			item := Row{"type": "object", "properties": Row{"id": str, "title": str, "icon": str, "section": str}}
			response = Row{"anyOf": []Row{ref(k), {"type": "object", "properties": Row{"id": str, "title": str, "dashboards": array(item), "bindings": array(Row{"type": "object", "properties": Row{"label": str, "targets": Row{"type": "object", "additionalProperties": str}}})}}}}
		}
		add(path+"/{id}", "get", "Read "+k, nil, response, params...)
		add(path+"/{id}", "patch", "Merge "+k+" fields", obj, obj, id, dry, match)
		add(path+"/{id}", "delete", "Delete "+k, nil, obj, id, dry, match)
	}
	add("/dataset-preview", "post", "Check SQL or execute a bounded preview (dataset token required)", Row{"type": "object", "required": []string{"sqlText", "dateRange"}, "properties": Row{"sqlText": str, "parameters": parameters, "dateRange": dateRange, "execute": Row{"type": "boolean"}}}, obj)
	add("/validate", "post", "Validate operations or preview one chart", ref("batch"), obj, match, Row{"name": "inspect", "in": "query", "description": "Return masked SQL only, or run the selected chart and include execution statistics", "schema": Row{"enum": []string{"sql", "run"}}})
	add("/batch", "post", "Commit operations together", ref("batch"), obj, dry, match)
	add("/query", "post", "Run chart queries", ref("request"), obj)
	trend := Row{"allOf": []Row{ref("request"), {"type": "object", "required": []string{"charts"}, "properties": Row{"charts": Row{"type": "array", "minItems": 1, "maxItems": 1, "items": str}}}}}
	point := Row{"type": "object", "properties": Row{"day": Row{"type": "string", "format": "date"}, "value": Row{"type": []string{"number", "null"}}, "is_current": Row{"type": "boolean"}}}
	add("/trend", "post", "Daily scorecard values with optional compareStart", trend, Row{"type": "object", "properties": Row{"rows": array(point)}})
	step := Row{"type": "object", "required": []string{"field", "value"}, "properties": Row{"field": str, "value": str}}
	models["drill"] = Row{"allOf": []Row{ref("request"), {"type": "object", "required": []string{"charts", "path", "group"}, "properties": Row{
		"charts":          Row{"type": "array", "minItems": 1, "maxItems": 1, "items": str},
		"optionalMetrics": array(str),
		"breakdown":       Row{"type": "boolean", "description": "Comparison tables only. An empty path returns all groups and the raw aggregate total."},
		"path":            Row{"type": "array", "maxItems": 8, "items": step}, "group": str}}}}
	add("/drill", "post", "Group a selected chart by a dashboard dimension", ref("drill"), Row{"type": "object", "properties": Row{"rows": array(obj), "more": Row{"type": "boolean"}}})
	add("/values", "post", "List filter choices", ref("request"), array(obj))
	add("/health", "get", "Check configuration", nil, obj)
	return Row{"openapi": "3.1.0", "info": Row{"title": "Flooks API", "version": "1.0.0", "description": "Local editor only. Dataset writes require a bearer token and FLOOKS_DATASET_WRITE=1."},
		"servers": []Row{{"url": "/api/v1"}}, "paths": paths, "components": Row{"schemas": models, "securitySchemes": Row{"token": Row{"type": "http", "scheme": "bearer"}}}, "security": []Row{{"token": []string{}}, {}}}
}
