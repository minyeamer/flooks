# 조회 흐름

1. 브라우저의 App이 GET /api/dashboards/sales_summary를 요청합니다. backend/config.go가 datasets, charts, dashboards 순으로 읽습니다. dataset.go는 JSON 자료형, dashboard.go는 참조 검증과 필드 선택을 담당합니다.
2. Dashboard.tsx가 URL과 기본값으로 조건을 구성합니다. 먼저 끝나는 결과부터 그리기 위해 KPI와 나머지 패널을 별도로 요청합니다. Filter.tsx는 목록을 열 때만 값을 조회합니다.
3. handler.go가 요청을 검증하고 기간과 필터 적용 대상이 같은 카드를 묶습니다. query.go는 로컬 SQL을 공통 테이블 식으로 감싸고 날짜 및 검색값을 바인딩합니다. 조건부 SUM은 일치 행이 없으면 NULL입니다.
4. bigquery.go는 공식 클라이언트 한 개를 재사용합니다. 인증과 토큰 갱신은 이 클라이언트에 맡깁니다. 동시 작업 4개, 작업 제한 120초, 결과 25만 행, 기본 구간 최대 90일입니다. 같은 요청이 진행 중이면 완료를 기다립니다. cache.go는 SQL 및 바인딩 값으로 키를 만들고 정상 결과의 직렬화 본문을 최대 128 MiB, 10분간 보관합니다.
5. Chart.tsx가 차트 유형을 선택합니다. 표와 피벗은 BigQuery GROUPING SETS가 계산한 소계와 총계를 사용합니다. _depth가 0이면 전체 또는 열 합계입니다. PivotTable.tsx는 각 계층의 경로로 트리를 만들고 펼친 행만 그립니다. ECharts는 선 및 막대 그래프를 SVG로 렌더링합니다.

## 조회 API

GET /api/health, /api/datasets, /api/charts, /api/dashboards, /api/dashboards/{id}를 제공합니다. 데이터셋 응답에서 로컬 SQL과 집계식은 비웁니다. 기본 실행에서는 설정을 읽기만 합니다. 모든 실행 모드에서 브라우저가 임의 SQL을 전달할 수 없습니다.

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

`FLOOKS_EDITOR=1`로 실행했을 때만 `/api/editor/dashboards/{id}`를 사용합니다. [editor.go](../backend/editor.go)는 요청의 호스트를 로컬 주소로 제한합니다. POST와 PUT은 같은 출처의 JSON 요청만 받습니다.

1. GET이 대시보드와 참조 차트의 원문을 `document`에 담아 반환합니다. 설정 전체의 해시가 `document.revision`입니다. `resolved`는 기본값을 반영한 표시용 대시보드이며 `usage`는 차트별 전체 배치 수입니다.
2. [model.ts](../frontend/src/editor/model.ts)의 begin이 배치마다 임시 키를 붙입니다. [Editor.tsx](../frontend/src/editor/Editor.tsx)는 사용자의 변경을 초안에 쌓고 [Properties.tsx](../frontend/src/editor/Properties.tsx)는 선택한 유형에 맞는 입력 필드를 구성합니다. serialize는 임시 키를 제외하고 원문의 생략된 기본값을 유지합니다.
3. POST는 초안 문서와 `preview`에 담긴 차트 한 개의 조회 조건을 받습니다. 서버가 임시 디렉터리에서 전체 설정을 검증한 뒤 기존 조회 로직으로 처리합니다. SQL과 지표 계산식은 로컬 데이터셋에서 읽습니다.
4. PUT은 초안의 revision, dashboard, charts를 받습니다. [editor_files.go](../backend/editor_files.go)가 변경 직전에 파일 해시를 다시 확인합니다. 서버 내부에서 설정 로드와 저장은 같은 잠금을 사용합니다. BigQuery 미리보기 실행 전에는 잠금을 해제합니다.
5. 각 파일은 같은 디렉터리에서 임시 파일로 쓴 뒤 교체합니다. 여러 파일의 이전 상태는 작업 중에만 `config/.flooks-rollback`에 남습니다. 교체 오류가 나면 복원하며 프로세스가 중단된 경우 다음 편집 모드의 첫 설정 로드에서 복원합니다. 한 설정 폴더에 여러 서버를 동시에 실행하지 마세요.
