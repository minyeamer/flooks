# 결제금액 한 장을 따라가는 코드 안내

결제금액 카드의 출발점은 대시보드의 `panels[].chart`입니다. 이 값으로 차트를 찾고, 차트의 `dataset`과 `metric`으로 집계식을 찾습니다. 결과는 다시 **차트 ID**를 키로 돌아옵니다.

이 문서의 금액과 날짜는 공개 예제용입니다. [실행 안내](../README.md)에 따라 예제를 복사한 환경을 기준으로 합니다. 기존 보고서를 사용하는 경우 로컬 config를 덮어쓰지 말고 같은 순서로 ID를 따라가세요.

## 1. 화면에서 SQL까지 거슬러 올라가기

| 순서 | 파일 | 확인할 항목 |
|---|---|---|
| 1 | [대시보드](../examples/config/dashboards/sales_summary.json) | panels에서 chart가 payment_amount인 객체의 x, y, width, height가 위치와 크기를 정합니다. |
| 2 | [차트](../examples/config/charts/sales/scorecards.json) | id가 payment_amount인 카드에서 dataset은 sales, metric은 payment_amount입니다. |
| 3 | [데이터셋](../examples/config/datasets/sales.json) | metrics.payment_amount의 label은 결제금액, expression은 SUM(payment_amount), format은 number입니다. |
| 4 | [조회 SQL](../examples/config/datasets/sales.sql) | 날짜별로 order_date와 payment_amount를 만듭니다. 예제 금액은 날짜의 일에 10,000을 곱한 값입니다. |

여기서는 차트 ID, 지표 ID, SQL 컬럼명이 우연히 같습니다. 차트 ID만 `payment_total`로 바꿀 때는 패널의 chart와 해당 차트를 참조하는 필터 scope도 바꿉니다. metric과 SQL은 유지합니다. 이렇게 하면 같은 지표로 표시 형식이 다른 카드를 여러 장 만들 수 있습니다.

## 2. 브라우저가 설정을 받는 과정

1. [main.tsx](../frontend/src/main.tsx)가 App을 렌더링합니다. [App.tsx](../frontend/src/App.tsx)는 URL의 dashboard를 읽고 값이 없으면 sales_summary를 사용합니다.
2. [api.ts](../frontend/src/api.ts)의 api 함수가 `GET /api/dashboards/sales_summary`를 보냅니다. [main.go](../backend/main.go)의 /api/ 경로가 [handler.go](../backend/handler.go)의 Server.handle로 연결됩니다.
3. Server.reload가 [config.go](../backend/config.go)의 load를 호출합니다. JSON은 [dataset.go](../backend/dataset.go)의 Go 구조체에 담기고 SQL 원문은 Dataset.source에 보관됩니다. [dashboard.go](../backend/dashboard.go)의 check와 checkDashboard는 각각 지표와 패널 참조를 검사합니다.
4. 서버는 대시보드, 참조된 차트, 데이터셋의 화면용 필드를 반환합니다. public 함수가 SQL 파일명과 계산식을 비웁니다. 이 단계에서는 BigQuery를 호출하지 않습니다.

## 3. 조회 요청을 만드는 곳

[Dashboard.tsx](../frontend/src/components/Dashboard.tsx)의 initial은 URL에서 날짜와 필터를 복원합니다. 날짜가 없으면 [date.ts](../frontend/src/utils/date.ts)의 yesterday로 계산합니다. 조회용 useEffect는 카드를 다른 차트와 나눠 요청합니다. 날짜 적용, 필터 변경, 수동 새로고침도 이 경로를 사용합니다.

공개 예제를 실행한 상태에서 다음 요청으로 카드 한 장만 확인할 수 있습니다.

```bash
curl -sS http://localhost:5740/api/query \
  -H 'Content-Type: application/json' \
  -d '{"dashboard":"sales_summary","charts":["payment_amount"],"dateRange":{"start":"2000-01-02","end":"2000-01-02"}}'
```

Server.handle은 요청에서 생략된 필터에 기본값을 채우고 Request.validate로 기간과 ID를 검사합니다. Server.query는 같은 데이터셋, 기간 설정, 적용 필터를 공유하는 카드를 묶습니다. 한 번에 여러 카드를 요청하면 SELECT에 여러 집계식이 들어갈 수 있습니다.

## 4. BigQuery에서 두 기간을 한 번에 계산하기

[query.go](../backend/query.go)의 Config.build에서 `case scores`를 찾으세요. 하루를 선택하면 직전 하루까지 읽습니다. 예제에서 @start_date는 1월 1일, @current_start와 @end_date는 1월 2일입니다. 날짜는 모두 BigQuery DATE 파라미터로 전달됩니다.

```sql
WITH base AS (
  SELECT
    day AS order_date,
    EXTRACT(DAY FROM day) AS sku_quantity,
    10000 * EXTRACT(DAY FROM day) AS payment_amount
  FROM UNNEST(GENERATE_DATE_ARRAY(@start_date, @end_date)) AS day
)
SELECT
  order_date >= @current_start AS is_current,
  SUM(payment_amount) AS payment_amount
FROM base
WHERE TRUE
GROUP BY is_current
```

base는 SQL 파일에서 오고, SUM은 데이터셋의 expression에서 옵니다. AS 뒤 결과 이름은 카드 ID입니다. 공통 필터는 WHERE에 추가되고 개별 카드의 고정 조건은 SUM 안의 IF에 들어갑니다. Query.condition과 Query.bind가 조건 및 값 바인딩을 담당합니다.

[bigquery.go](../backend/bigquery.go)의 Store.run은 SQL과 파라미터를 [cache.go](../backend/cache.go)의 Cache.get에 전달합니다. 캐시에 없으면 Query.Run, Job.Wait, Job.Read 순으로 실행하고 결과를 Row 목록으로 바꿉니다. 예제의 두 행은 각각 직전 10,000과 현재 20,000입니다.

## 5. 결과가 숫자와 화살표가 되는 곳

Server.query는 is_current가 참인 행을 value, 거짓인 행을 previous에 넣습니다. 위 요청의 응답은 다음과 같습니다.

```json
{"payment_amount":{"value":20000,"previous":10000}}
```

Dashboard가 응답을 data에 합치고 각 패널에 `data[c.id]`를 넘깁니다. [Chart.tsx](../frontend/src/components/Chart.tsx)가 로딩과 오류를 처리한 뒤 type이 scorecard이면 [Scorecard.tsx](../frontend/src/components/Scorecard.tsx)를 렌더링합니다.

- 제목은 카드의 title이 우선이고 생략하면 지표의 label을 씁니다.
- [format.ts](../frontend/src/utils/format.ts)의 format이 숫자 20000을 20,000으로 표시합니다. 카드의 format이 지표 기본값보다 우선합니다.
- comparison이 previous_period이면 change가 (20,000 − 10,000) ÷ 10,000을 계산해 ▲ 100.0%를 표시합니다. 이전 값이 0이면 해당 사항 없음, 값이 빠졌으면 데이터 없음입니다.
- [place.ts](../frontend/src/utils/place.ts)가 패널 좌표를 CSS로 바꿉니다. 카드 안쪽 간격과 글씨는 style 및 [Scorecard.module.css](../frontend/src/components/Scorecard.module.css)에서 정합니다.

## 6. 직접 바꾸고 확인하기

로컬 `config/charts/sales/scorecards.json`에서 카드에 `"format": "compact_ko"`를 추가하고 style.valueSize를 32로 바꾼 뒤 브라우저를 새로고침하세요. 공개 예제의 날짜를 2000년 1월 2일로 선택하면 20,000이 2만으로 표시됩니다. API 응답의 value는 그대로 20000입니다.

금액 자체가 다르면 브라우저 개발자 도구의 Network에서 query 요청의 dateRange와 filters, 응답의 value와 previous를 먼저 확인하세요. 응답이 맞으면 Scorecard와 format을, 응답부터 다르면 데이터셋의 SQL과 expression, Config.build를 확인합니다. 상단 새로고침은 데이터 캐시를 우회하고 브라우저 새로고침은 설정부터 다시 읽습니다.
