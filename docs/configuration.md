# JSON 편집 안내

VS Code에서 config 아래의 파일을 저장하고 브라우저를 새로고침합니다. 파일을 추가하거나 삭제해도 같은 방법으로 반영됩니다. JSON에는 주석이나 마지막 쉼표를 넣지 않습니다. ID는 영문자 또는 밑줄로 시작하며 영문자, 숫자, 밑줄을 사용합니다.

## 카드 하나 추가하기

1. config/charts/sales/extra.json을 만들고 아래 배열을 저장합니다.

```json
[
  {
    "id": "confirmed_units",
    "type": "scorecard",
    "dataset": "sales",
    "metric": "sku_quantity",
    "title": "확정수량",
    "style": {"padding": 2, "titleSize": 12, "valueSize": 23, "background": "transparent"}
  }
]
```

2. config/dashboards/sales_summary.json의 panels 배열에 아래 객체를 추가합니다. 공개 예제의 결제금액 오른쪽에 나타납니다.

```json
{"chart":"confirmed_units","x":300,"y":100,"width":180,"height":90}
```

3. 새로고침하고 값을 확인합니다. 제거할 때는 패널 참조부터 지운 뒤 차트 정의를 지웁니다. 차트를 다른 보고서에 재사용할 때는 같은 ID를 panels에서 참조합니다. 다른 보고서는 `/?dashboard=보고서ID`로 엽니다.

## 데이터셋

- datasets/의 JSON 하나가 데이터셋 하나입니다. sql은 같은 폴더에 있는 단일 SELECT 파일명입니다. 기간 조회에는 DATE 인수 @start_date, @end_date를 사용합니다. @start_date만 쓰면 선택한 시작일의 데이터만 조회하며 스코어카드의 전기 비교는 지원하지 않습니다. dateField는 기간을 구분하는 날짜 차원입니다.
- dimensions에는 그룹과 필터에 사용할 실제 반환 컬럼을 등록합니다. type은 string, number, date, boolean, time, datetime, timestamp 중 하나입니다. 화면의 한글명은 label만 바꿉니다.
- metrics의 expression에는 집계식을 씁니다. 예를 들어 객단가와 같은 비율은 분자와 분모를 각각 집계하고 SAFE_DIVIDE로 나눕니다. 행 비율의 평균과 전체 비율은 다릅니다.
- 지표를 추가할 때 해당 데이터셋의 metrics에 먼저 등록하고 차트에서 ID를 참조합니다. 로컬 SQL과 계산식은 서비스 계정으로 실행되므로 신뢰하는 파일만 사용합니다.

### 홈에서 SQL과 필드 편집하기

1. 편집 모드에서 `FLOOKS_DATASET_WRITE=1`과 `FLOOKS_API_TOKEN`을 설정합니다. 홈의 **데이터셋 → 데이터셋 편집 권한 확인**에 토큰을 입력합니다. 새 데이터셋을 만들거나 기존 항목에서 **SQL 및 필드 편집**을 선택합니다.
2. 예를 들어 `SELECT @start_date AS day, @code AS code, 1 AS amount`를 입력하고 정수 파라미터에 이름 `code`와 값을 입력합니다. JSON의 `"parameters": {"code": 1}`과 같은 방식입니다. 이름에 @를 붙이지 않습니다. 날짜는 미리보기 용도이며 정수는 저장 후 차트 조회에도 사용됩니다.
3. **SQL 검사**로 BigQuery 예상 처리량과 스키마를 확인합니다. **결과 미리보기**는 실제 쿼리를 실행하며 최대 50행, 청구 대상 데이터 1 GiB로 제한됩니다. 두 작업 모두 원본 SELECT에만 적용되며 차트 집계식은 차트 조회 시 평가됩니다.
4. 스키마에서 새 필드를 가져와 숫자 코드 등은 차원으로 두고, 수량이나 금액은 지표로 바꿔 집계를 선택합니다. 다른 열을 참조하는 지표는 계산식을 직접 입력합니다. 날짜 차원을 기준 날짜로 지정하고 **참조**에서 영향을 받는 차트와 대시보드를 확인한 뒤 저장합니다.

편집기는 `GET /api/v1/datasets/{id}?view=edit`로 정의와 SQL 원문을 읽고 `POST /api/v1/dataset-preview`에 sqlText, dateRange, parameters와 execute를 전송합니다. execute를 생략하면 dry run만 수행합니다. 저장은 `POST /api/v1/batch`의 create 또는 replace 작업을 사용합니다. 여러 데이터셋이 공유하는 SQL 파일은 편집기로 덮어쓸 수 없습니다.

## 차트

charts/ 아래 JSON은 전부 배열입니다. id는 폴더 전체에서 고유합니다. type과 dataset은 필수입니다.

| type | 설정 |
|---|---|
| scorecard | metric, 선택적 title, comparison에 previous_period, 비율의 차이는 comparisonMode에 points |
| line | x, y, series, topN과 other, timeRange에 {"mode":"trailing","days":14}, xFormat에 MM/DD, yFormat과 tooltipFormat, legend.position에 top 또는 bottom |
| bar | x와 metrics, 비중을 볼 때 denominator에 분모 지표 ID, 정렬은 sort.field와 sort.direction |
| table | rows와 metrics, pageSize, showTotals, sort에 행 차원 또는 지표와 asc 또는 desc |
| pivot | rows 순서가 접기 계층, columns가 열 조합, metrics가 각 열의 수치, topN은 열 그룹 개수, heatmap은 지표별 색상 객체 |

카드의 style은 padding, titleSize, valueSize, comparisonSize, background, color를 지원합니다. 글자 크기는 카드 너비에 자동 연동되지 않습니다. 긴 값은 말줄임 처리하고 마우스를 올리면 원래 값을 보여 줍니다. 전체 화면 맞춤은 모든 요소를 함께 축소합니다.

format은 number, compact_ko, percent, currency_krw, date를 지원합니다. compact_ko는 절댓값으로 천·만·억·조를 고릅니다. decimals는 카드의 소수점 자릿수를 정합니다. percent는 0.1을 10.00%로 표시합니다. 값 없음과 실제 0을 구분합니다.

차트의 filters 배열에는 field, operator, value를 지정합니다. 값은 문자열 배열이며 eq와 contains는 1개, between은 2개, in은 1개 이상입니다. 여러 조건은 모두 만족해야 합니다. 조건부 카드에는 SUM(컬럼) 형태를 씁니다. 더 복잡한 조건은 데이터셋에 별도 지표를 정의하세요.

### 차트 속성 편집

차트를 선택한 뒤 **데이터**에서 조회 조건을, **스타일**에서 표시 방식을, **배치**에서 위치와 크기를 바꿉니다. 데이터 구조가 바뀌면 **데이터 미리보기**를 눌러 결과를 확인하세요.

- **유형 전환**은 일반 표를 중심으로 지원합니다. 행 차원 하나는 막대그래프, 행 차원 둘과 지표 하나는 선 그래프로 전환할 수 있습니다. 피벗 표로 바꾸면 마지막 행 차원을 열로 옮깁니다. 행 차원이 하나면 데이터셋의 다른 차원을 열로 추가합니다. 피벗 표를 일반 표로 바꾸면 열 차원을 행 뒤에 붙입니다.
- **스타일 프리셋**은 대시보드의 `presets`에 저장합니다. 예를 들어 `"presets": {"small": {"titleSize": 12, "padding": 4}}`를 정의하고 차트에서 `"preset": "small"`을 지정합니다. 차트의 `style`이 공통 설정보다 우선합니다. 개별 값을 초기화하면 공통 값이 적용됩니다. 다른 대시보드에서 같은 차트를 사용할 때는 해당 대시보드의 프리셋을 참조합니다.
- **열 서식**에서 일반 표와 피벗 표의 행 차원과 지표에 줄바꿈, 정렬, 조건부 배경색을 지정합니다. 지표의 합계를 숨겨도 원본 집계에는 영향을 주지 않습니다.

차트 JSON에 다음과 같이 열별 속성을 추가할 수 있습니다.

```json
{
  "columnStyles": {
    "order_date": {"wrap": true, "align": "center"},
    "payment_amount": {
      "hideTotal": true,
      "rules": [{"operator": "lte", "value": "0", "color": "#ffd4ce"}]
    }
  }
}
```

규칙은 원본 값에 대해 위에서부터 첫 번째 일치 항목을 적용합니다. 문자열 비교에는 eq, contains를 사용하고 숫자 비교에는 lt, lte, gt, gte를 사용합니다. 빈 값과 전체 합계에는 규칙을 적용하지 않습니다.

## 배치와 필터

canvas 좌측 상단이 원점입니다. panels, filters, texts, datePicker의 x, y, width, height는 픽셀입니다. 배열 뒤쪽 패널이 위에 그려집니다.

필터는 id, dataset, field, type, operator 및 배치를 지정합니다. text는 eq 또는 contains, multiSelect는 in을 사용합니다. default는 문자열 배열입니다. scope를 생략하면 전체에 적용하므로 모든 대상 데이터셋에 해당 차원이 있어야 합니다. 분류 필터는 상위부터 나열합니다. 상위를 변경하면 뒤에 나오는 scope 필터의 선택을 해제합니다.

### 날짜와 조회 배치

편집기에서 **조회 기간**을 선택하고 **하루만 선택**을 켜면 시작일과 종료일을 같은 날짜로 조회합니다. **조회 배치 파라미터**에서 데이터셋에 등록한 정수 파라미터를 선택하고 이름과 값을 추가합니다. 기간과 배치를 함께 표시할 때는 선택기의 너비를 넓혀 주세요.

```json
{
  "datePicker": {
    "x": 12, "y": 10, "width": 360, "height": 44,
    "single": true, "parameter": "slot",
    "options": [{"label": "기본", "value": 0}, {"label": "다음", "value": 1}]
  }
}
```

첫 항목이 기본값입니다. 선택한 값은 URL의 `_batch`와 조회 API의 `batch`에 전달됩니다. 서버는 등록된 선택지만 허용하고 같은 이름의 파라미터를 선언한 데이터셋에만 적용합니다.

## 오류 복구

서버가 파일 문법, 참조, 타입, 패널 배치를 검증합니다. 오류가 있으면 마지막 정상 설정으로 응답하며 상단에 경고를 표시합니다. 시작부터 잘못된 경우 이전 설정이 없어 오류만 표시합니다. SQL의 실행 가능 여부는 BigQuery가 조회 시점에 판정합니다. SQL 자체의 오류가 있는 경우 해당 SQL을 수정하거나 개인 백업에서 복구하세요.
