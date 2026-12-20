# 조회 흐름

1. 홈은 /api/v1/dashboards, /api/v1/charts, /api/v1/datasets의 ETag가 같은 목록을 표시합니다. 예제 보고서를 열면 App이 GET /api/v1/dashboards/sales_summary?view=render를 요청합니다. backend/config.go가 datasets, charts, dashboards 순으로 읽습니다. dataset.go는 JSON 자료형, dashboard.go는 참조 검증과 필드 선택을 담당합니다.
2. Dashboard.tsx가 URL과 기본값으로 조건을 구성합니다. 먼저 끝나는 결과부터 그리기 위해 KPI와 나머지 패널을 별도로 요청합니다. Filter.tsx는 목록을 열 때만 값을 조회합니다.
3. handler.go가 요청을 검증하고 기간과 필터 적용 대상이 같은 카드를 묶습니다. query.go는 로컬 SQL을 공통 테이블 식으로 감싸고 날짜 및 검색값을 바인딩합니다. 조건부 SUM은 일치 행이 없으면 NULL입니다.
4. bigquery.go는 공식 클라이언트 한 개를 재사용합니다. 인증과 토큰 갱신은 이 클라이언트에 맡깁니다. 동시 작업 4개, 작업 제한 120초, 결과 25만 행, 기본 구간 최대 90일입니다. 같은 요청이 진행 중이면 완료를 기다립니다. cache.go는 SQL 및 바인딩 값으로 키를 만들고 정상 결과의 직렬화 본문을 최대 128 MiB, 10분간 보관합니다.
5. Chart.tsx가 차트 유형을 선택합니다. 표와 피벗은 BigQuery GROUPING SETS가 계산한 소계와 총계를 사용합니다. _depth가 0이면 전체 또는 열 합계입니다. PivotTable.tsx는 각 계층의 경로로 트리를 만들고 펼친 행만 그립니다. ECharts는 선 및 막대 그래프를 SVG로 렌더링합니다.

## 조회 API

GET /api/health, /api/datasets, /api/charts, /api/dashboards, /api/dashboards/{id}를 제공합니다. 데이터셋 응답에서 로컬 SQL과 집계식은 비웁니다. Compose에서 편집을 기본으로 활성화합니다. 계정 모드에서는 PostgreSQL의 [그룹 및 리소스 정책](accounts.md)을 참조해 조회 범위와 변경 권한을 결정합니다. 조회 요청은 등록된 차트와 필터만 받습니다. 데이터셋 수정은 별도 권한이 필요합니다.

```bash
curl -sS http://localhost:5740/api/query -H 'Content-Type: application/json' -d '{
  "dashboard":"sales_summary",
  "charts":["payment_amount"],
  "dateRange":{"start":"2000-01-02","end":"2000-01-02"}
}'
```

키가 없는 필터에는 기본값을 적용하고 빈 배열은 전체 선택입니다. refresh를 true로 보내면 결과 캐시를 우회합니다. 응답은 차트별 value 및 previous, 또는 rows입니다. 개별 조회 오류는 해당 차트의 error로 전달합니다. POST /api/values는 같은 조건에 charts 대신 filter에 필터 ID 하나를 넣으며 최대 5천 개 선택지를 반환합니다.

시작일과 종료일은 포함합니다. 한국 시간 기준 어제가 기본이며, 비교 기간은 직전 동일 일수입니다. 특정 주문일자를 골랐다면 비교일도 같은 간격만큼 이동합니다. 최근 2주 선 그래프는 종료일에서 13일을 뺀 날부터 표시합니다. ROI는 두 기간의 비율 차이를 %p로 표시합니다.

## 편집 API

1. UI는 [REST API](api.md)의 GET /api/v1/dashboards/{id}?view=edit로 대시보드와 차트 원문, 배치 가능한 차트 목록(availableCharts), 해시, 표시용 기본값과 참조 횟수를 받습니다.
2. [model.ts](../frontend/src/editor/model.ts)가 배치에 임시 키를 붙이고 [Editor.tsx](../frontend/src/editor/Editor.tsx)가 초안과 실행 취소 이력을 관리합니다. 저장할 때 임시 키를 빼고 원문과 달라진 차트와 배치만 operations로 만듭니다.
3. 미리보기는 POST /api/v1/validate, 저장은 POST /api/v1/batch로 전달합니다. [api.go](../backend/api.go)는 인증 및 권한을 확인한 뒤 개별 변경도 같은 작업 형식으로 변환합니다. [resources.go](../backend/resources.go)가 메모리 사본에 변경을 적용하고 기존 Go 로더가 전체 설정을 검증합니다.
4. 미리보기는 파일 잠금을 해제하고 한 차트의 조회를 실행합니다. 저장은 [editor_files.go](../backend/editor_files.go)에서 원본 해시를 다시 비교한 뒤 변경된 파일만 교체합니다. 이전 버전의 편집 경로는 호환용으로 유지합니다.
5. 각 파일은 같은 디렉터리에서 임시 파일로 쓴 뒤 교체합니다. 여러 파일의 이전 상태는 작업 중에만 `config/.flooks-rollback`에 남습니다. 교체 오류가 나면 복원하며 프로세스가 중단된 경우 다음 편집 모드의 첫 설정 로드에서 복원합니다. 한 설정 폴더에 여러 서버를 동시에 실행하지 마세요.

## 조회 우선순위와 비용 제한

조회 시작 시 화면에 보이는 패널을 먼저 요청합니다. 스코어카드는 집계를 공유하도록 한 요청에 담고 나머지는 두 개씩 묶습니다. 브라우저는 동시에 두 요청까지 보냅니다. 선과 막대 차트가 필요할 때 ECharts를 불러옵니다.

조건을 변경하면 대기 중인 요청과 이전 응답 처리를 중단합니다. 같은 조회를 기다리는 요청이 모두 취소되면 서버는 진행 중인 BigQuery 작업의 취소를 시도합니다. 이미 처리한 작업에는 비용이 발생할 수 있습니다. **실패한 차트 다시 시도**는 성공한 패널을 유지합니다. **새로고침**은 모든 패널에 대해 서버 캐시와 BigQuery 결과 캐시를 우회합니다.

`FLOOKS_MAX_BYTES_BILLED`는 BigQuery 작업 한 건의 최대 청구 바이트입니다. 기본값은 10 GiB이며 양의 정수로 지정합니다. 데이터셋 미리보기에는 이 값과 1 GiB 중 작은 한도가 적용됩니다. 개발자 도구의 실행 정보에서 개별 조회의 처리량과 캐시 사용 여부를 확인할 수 있습니다.

## 표와 필터 설정

일반 표의 스타일 탭에서 최소 행 높이(`rowHeight`)와 대상 열의 너비(`columnStyles.<필드>.width`)를 픽셀 단위로 설정합니다. 빈칸이나 0은 자동 크기입니다. 줄바꿈을 켜면 여러 줄의 내용에 맞춰 행이 늘어납니다. 열 너비의 합이 패널보다 크면 가로로 스크롤할 수 있습니다.

적용 차트가 지정된 필터에서 **독립 필터**(`independent`)를 켜면 다른 필터를 변경할 때 선택값을 유지합니다. 선택지 조회에는 같은 차트에 적용되는 다른 필터의 조건도 반영됩니다.

[가상 재고 예제](../examples/config/dashboards/inventory.json)는 생성한 데이터로 단일 조회일, 수집 배치, 조건부 서식과 두 가지 집계 단위를 보여 줍니다.
