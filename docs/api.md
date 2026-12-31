# Flooks REST API v1

[Swagger UI](http://localhost:5740/api/docs) · [OpenAPI 3.1](http://localhost:5740/api/v1/openapi.json) · [Python 예제](../examples/create_card.py)

기본 주소는 `http://127.0.0.1:5740/api/v1`입니다. 브라우저 편집기와 외부 프로그램은 같은 조회·검증·저장 경로를 사용합니다. 한 설정 디렉터리에 서버 하나만 실행하고 외부 네트워크에 공개하지 마세요.

[이메일 로그인과 계정 관리](accounts.md)를 사용하면 개인 API 토큰으로 자동화 요청을 인증합니다. 아래 공유 토큰 실행 예제는 계정 관리가 꺼진 환경에만 적용됩니다.

## 로컬 자동화

기본 Compose에서는 설정을 읽을 수 있습니다. 차트와 대시보드 수정은 편집 모드가 필요합니다. 브라우저 UI는 로컬 동일 출처로 요청합니다. 자동화 프로그램은 Authorization 헤더에 Bearer 토큰을 보냅니다. 이 설정은 로컬의 다른 프로세스를 격리하는 사용자 인증 체계가 아닙니다.

다음은 **공개 예제를 복사한 환경**에서 실행할 명령입니다. 토큰은 현재 셸과 컨테이너에만 전달합니다. 기존 토큰을 사용 중이면 새 토큰 생성 줄을 생략하세요.

```bash
export FLOOKS_API_TOKEN="$(openssl rand -hex 32)"
docker compose -f compose.yaml -f compose.editor.yaml up -d --build
python3 examples/create_card.py
python3 examples/create_card.py --apply
```

두 번째 실행은 새 카드와 배치를 함께 저장합니다. 같은 ID로 다시 생성하면 409가 반환됩니다. 컨테이너 재생성 후에도 토큰을 유지하려면 Git에서 제외된 .env에 같은 값을 설정하세요. Python은 셸 환경변수에서 토큰과 선택적인 FLOOKS_PORT를 읽습니다.

## 리소스

[리포트 API와 공유 예제](reports.md)에서 기존 대시보드 연결, 순서 변경, 사용자·그룹별 조회 권한 관리 방법을 확인할 수 있습니다.

| 요청 | 결과 |
|---|---|
| GET /datasets, /charts, /dashboards, /reports | ID를 키로 하는 객체와 전체 설정의 ETag |
| GET /{종류}/{id} | 단일 정의와 ETag |
| GET /dashboards/{id}?view=render | 보기용 배치, 참조 차트, 공개 필드와 경고 |
| GET /dashboards/{id}?view=edit | 편집용 원문과 revision, 사용 횟수, 표시용 기본값, 미배치 차트(availableCharts) |
| POST /{종류} | ID를 포함한 개별 객체 생성 |
| PATCH /{종류}/{id} | 중첩 객체 병합, 배열 전체 교체, null인 키 삭제 |
| DELETE /{종류}/{id} | 설정 삭제. 참조가 남거나 마지막 대시보드이면 거절 |
| POST /batch | operations를 순서대로 적용한 뒤 전체 검증 및 저장 |
| POST /validate | 같은 형식으로 저장 없이 검증. preview가 있으면 한 차트 조회 |
| POST /query, /values | 등록 차트 조회, 필터 선택지 조회 |
| GET /health | 서버 상태. 계정 관리가 꺼진 경우 설정 로드 상태 포함 |

리소스 조회 응답은 편집 모드에서 X-Flooks-Editor 헤더를, 데이터셋 쓰기까지 허용된 경우 X-Flooks-Dataset-Write 헤더도 반환합니다. 값은 enabled입니다. 대시보드는 빈 panels 배열로 생성할 수 있습니다. 배치가 없을 때 필터에는 dataset을 명시하세요.

종류는 datasets, charts, dashboards 중 하나입니다. JSON 요청에는 Content-Type을 application/json으로 지정합니다. 쓰기 요청에 `?dryRun=true`를 붙이면 저장을 생략합니다. 설정 검증만으로는 BigQuery SQL의 실행 가능 여부를 알 수 없습니다.

```bash
curl --fail-with-body -X PATCH http://127.0.0.1:5740/api/v1/charts/payment_amount \
  -H "Authorization: Bearer $FLOOKS_API_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"style":{"valueSize":32}}'
```

## 일괄 변경

```json
{
  "dryRun": true,
  "operations": [
    {"resource":"chart","action":"create","data":{"id":"quantity_card","type":"scorecard","dataset":"sales","metric":"sku_quantity"}},
    {"action":"addPanel","dashboard":"sales_summary","data":{"chart":"quantity_card","x":310,"y":100,"width":250,"height":90}}
  ]
}
```

resource는 단수형 dataset, chart, dashboard입니다. action은 create, replace, patch, delete 또는 addPanel입니다. replace와 patch, delete에는 id가 필요합니다. replace는 문서 전체를 교체합니다. 차트 정의를 삭제하지 않고 배치만 제거하려면 대시보드의 panels 배열을 수정합니다. 요청은 최대 4 MiB, 작업은 최대 500개입니다.

동시 변경을 방지하려면 읽을 때 받은 ETag를 If-Match로 보내세요. 일괄 요청은 본문의 revision으로도 전달할 수 있습니다. UI는 항상 revision을 보냅니다. 409 충돌이면 최신 원문을 다시 읽고 변경을 검토하세요. 요청 오류의 error 필드에는 원인이 표시됩니다. 검증 오류는 400, 잘못된 토큰은 401, 권한 부족은 403, 없는 리소스는 404입니다.

## 변경 이력과 복원

편집 권한으로 `GET /api/v1/charts/{id}?view=history`를 호출합니다. `dashboards`와 `datasets`도 같은 방식입니다. 응답에는 현재 설정 `current`, 최신 구성 해시 `revision`, 현재 참조 목록 `affected`, 최신순 `versions`가 있습니다. 같은 저장에서 변경한 항목은 저장 ID를 공유합니다. 데이터셋 SQL과 계산식은 SQL 편집 권한이 있을 때만 반환합니다.

`POST /api/v1/batch`에 다음 형식으로 단일 작업을 보내면 해당 저장 **직전** 상태가 새 버전이 됩니다. `revision` 또는 `If-Match`가 필요하며 충돌 시 409를 반환합니다. 먼저 `/api/v1/validate`로 검사할 수 있습니다.

```json
{
  "revision": "현재 구성 해시",
  "operations": [
    {"resource":"chart","id":"payment_amount","action":"restore","data":{"version":"저장 ID"}}
  ]
}
```

## 데이터셋과 SQL

데이터셋 변경에는 편집 모드와 FLOOKS_DATASET_WRITE=1 설정이 필요합니다. 이메일 로그인 환경에서는 관리자 세션 또는 관리자 개인 토큰을 사용합니다. 계정 관리가 꺼진 환경에서는 서버에 FLOOKS_API_TOKEN을 설정하고 해당 토큰을 제공해야 합니다. SQL 및 집계식 변경은 서비스 계정 권한으로 실행될 수 있으므로 신뢰하는 환경에서만 잠시 켜세요. 일반 읽기에서는 SQL 파일명과 지표 식을 비웁니다.

데이터셋 생성 시 [정의 예제](../examples/config/datasets/sales.json)의 sql에 기존 SQL 파일명을 넣거나 sqlText에 SQL 본문을 넣습니다. 새 SQL은 데이터셋 ID에 .sql을 붙인 파일로 생성됩니다. 수정 시 공유 SQL 덮어쓰기를 거절합니다. 데이터셋 삭제 후 SQL 파일은 보존하므로 재생성할 때 기존 파일명을 지정할 수 있습니다.

## JSON 자동완성

VS Code에서 저장소 루트를 열면 [스키마 연결](../.vscode/settings.json)이 config와 examples/config의 JSON에 적용됩니다. [데이터셋](../backend/schemas/dataset.schema.json), [차트](../backend/schemas/chart.schema.json), [대시보드](../backend/schemas/dashboard.schema.json)의 속성과 타입을 확인할 수 있습니다. 파일 간 참조와 캔버스 경계는 서버 검증 또는 Go validate 명령으로 검사합니다.

## 교차 필터와 드릴다운

보기 화면에서는 클릭한 항목으로 다른 차트를 필터링합니다. 상단 **클릭 동작** 버튼으로 드릴다운 모드로 바꿀 수 있습니다.

| 선택 위치 | 적용되는 조건 |
|---|---|
| 표의 차원 값 | 해당 차원의 값 하나 |
| 표의 숫자나 행 여백 | 행을 구성하는 모든 차원 |
| 피벗 행 또는 열 제목 | 선택한 행의 상위 경로 또는 열의 차원 조합 |
| 피벗 숫자 | 해당 행과 열의 차원 조합 |
| 선 또는 막대 | 시리즈 또는 범주 |

합계와 합성된 기타 항목은 제외합니다. 표에서는 Enter 또는 Space로 선택할 수 있습니다. 단일 차원에서 Ctrl 또는 ⌘를 누른 채 클릭하면 여러 값을 선택합니다. 같은 항목을 다시 누르면 선택을 해제합니다. 복합 조건은 한 번에 한 셀만 지원합니다.

같은 데이터셋에서 선택한 모든 차원의 적용 범위를 만족하는 차트만 갱신합니다. 원본 차트는 자신의 선택을 무시합니다. 동일한 차트 ID를 여러 패널에 배치하면 하나의 원본으로 취급합니다. 상단에서 선택별 적용 차트 수를 확인하고 개별 해제, 한 단계 취소, 전체 해제를 할 수 있습니다. 직접 지정한 필터는 보존됩니다. 교차 선택은 URL에 저장하지 않으며 기간을 적용하거나 페이지를 다시 열면 초기화됩니다.

`POST /api/v1/query`, `/trend`, `/drill` 요청의 선택 속성 `cross`는 배열입니다. 각 원소의 `source`는 원본 차트 ID이며 `fields`는 차원 ID를 문자열 배열에 연결합니다. 같은 차원의 값은 OR, 다른 차원과 수동 필터는 AND로 적용합니다. 원본 차트별로 한 항목만 허용하며 단일 차원은 최대 500개, 복합 조건은 차원마다 값 하나를 지정합니다. 드롭다운 옵션은 수동 필터를 기준으로 유지됩니다.

- **드릴다운**은 선택한 값 안에서 다른 차원별로 지표를 다시 집계합니다. 예를 들어 브랜드를 클릭한 뒤 쇼핑몰별로 조회하고, 특정 쇼핑몰을 선택해 품목별로 볼 수 있습니다. 기존 보고서의 필터 상태는 유지됩니다. 표의 셀을 클릭하면 그 값 하나에서 시작합니다. 선 그래프는 시리즈 전체 기간, 누적 비율 막대는 구성 지표의 원본 집계값을 사용합니다.

`POST /api/v1/drill`은 `/query` 요청과 같은 기간·필터·배치 설정을 받습니다. charts에는 보고서에 배치된 차트 ID 하나를 지정합니다. path는 field와 value 문자열 쌍의 배열이며 group은 다음 집계 차원 ID입니다. 첫 필드는 원본 차트의 차원이어야 합니다. 기본적으로 같은 보고서에서 같은 데이터셋의 차트에 표시된 차원만 사용할 수 있습니다. path에는 서로 다른 차원을 최대 8개까지 지정합니다.

차트의 `drillPath`는 시작 차원을 포함한 2~9개 차원 ID 배열입니다. 지정된 시작 차원으로 일반 상세 분석을 요청하면 path의 순서와 바로 다음 group이 설정과 일치해야 합니다. 예컨대 `["brand","shop","product"]`에서 브랜드만 선택했다면 group은 shop이어야 합니다. 이때 경로에 명시한 차원은 다른 차트에 없어도 사용할 수 있습니다. 일반 표와 피벗의 상세 분석에서 `optionalMetrics`에는 해당 차트의 `tableOptions.optionalMetrics`에 등록된 추가 지표만 한 번씩 지정할 수 있습니다. 기간 비교 분석에는 이 두 확장을 적용하지 않습니다.

응답의 rows는 첫 지표 내림차순으로 최대 100개입니다. more가 true이면 표시되지 않은 행이 있으므로 표시된 행의 합이 전체 합계와 다를 수 있습니다.

기간 비교 표에서 `breakdown: true`를 지정하면 같은 보고서와 데이터셋에 표시된 다른 차원에서도 경로를 시작할 수 있습니다. `path: []`로 요청하면 해당 기간의 모든 그룹과 원본 총계(`_depth: 0`)를 반환합니다. 이때 일반 드릴다운의 상위 100개 제한은 적용하지 않으며 전체 조회 행 수 제한은 유지합니다. 클라이언트는 두 기간의 결과를 결합한 뒤 차액으로 순위를 계산합니다. 경로를 하나 이상 지정한 상세 조회에는 기존 100개 제한이 적용됩니다.
