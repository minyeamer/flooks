# Flooks

Flooks는 BigQuery 데이터를 조회하고 시각화하는 로컬 대시보드입니다. JSON으로 데이터셋, 차트, 대시보드 배치를 정의하고 SQL로 조회할 데이터를 지정합니다. 매출 요약 예제는 가상 데이터를 사용합니다.

## 실행

저장소 루트에서 처음 실행할 때만 아래 명령으로 빈 환경 파일과 예제를 준비합니다. 기존 파일이나 설정 폴더가 있으면 그대로 유지합니다.

```bash
test -e .env || cp .env.example .env
test -e config || cp -R examples/config config
```

.env에 본인의 작업 프로젝트, 실행 리전, 서비스 계정 파일의 절대 경로를 입력합니다. API 토큰과 데이터셋 쓰기 설정은 선택 사항입니다. 예제도 BigQuery에서 SQL을 실행하므로 인증과 쿼리 실행 권한이 필요합니다.

```bash
docker compose up -d --build
```

[홈](http://localhost:5740) · [매출 요약 열기](http://localhost:5740/?dashboard=sales_summary) · [상태 확인](http://localhost:5740/api/health)

- .env의 GOOGLE_SERVICE_ACCOUNT_FILE은 호스트에 있는 서비스 계정 JSON의 절대 경로입니다. Compose가 이 파일을 읽기 전용으로 연결합니다. 키 파일을 저장소에 복사하지 마세요.
- BIGQUERY_PROJECT_ID는 작업 실행 프로젝트이고 BIGQUERY_LOCATION은 실행 리전입니다. 실제 테이블을 연결하려면 로컬 config/datasets 안의 SQL을 수정합니다.
- FLOOKS_PORT 기본값은 5740입니다. 기본 구성은 로그인 없이 127.0.0.1에서만 접속합니다. 외부에 공개하지 마세요.
- 입력 검색은 Enter 또는 포커스 이동으로, 선택 목록과 날짜는 적용 버튼으로 반영됩니다. 목록에서 전체를 누르고 적용하면 해당 제한이 해제됩니다.
- URL에 필터와 날짜가 남습니다. 매일 어제를 보려면 날짜가 없는 대시보드 링크를 북마크하거나 초기화를 누르세요.
- 브라우저 새로고침은 설정을 다시 읽습니다. 보고서 상단의 새로고침은 현재 조건으로 Go와 BigQuery 결과 캐시를 건너뜁니다. 실제 BigQuery 작업 비용이 발생할 수 있습니다.
- 조회 정보에서 보고서 기준일과 원본 수집 시각을 확인할 수 있습니다. [갱신 기준 설정과 지연·복구 알림](docs/freshness.md)
- 계정 모드에서는 [예약 점검과 개인 브리핑](docs/briefing.md)으로 전일 실적과 변동 상위 항목을 알림함에서 확인할 수 있습니다.

## 편집

[dbt 문서 동기화와 변경 영향 확인](docs/dbt.md)에서 데이터셋 칼럼을 연결하고 관련 차트와 대시보드를 찾는 방법을 확인하세요.

기본 실행에서 브라우저 편집이 활성화됩니다. 계정과 그룹을 사용하려면 [이메일 인증 설정](docs/accounts.md)을 구성하세요. 우측 상단 프로필에서 시스템 설정, 라이트, 다크 테마를 선택할 수 있습니다.

[홈](http://localhost:5740)에서 대시보드를 열고 **편집 → 카드 선택 → 복제**를 누릅니다. 오른쪽에서 지표를 선택한 뒤 **데이터 미리보기**로 결과를 확인하고 **저장**을 누릅니다. [화면 편집 안내](docs/editor.md)에 키보드 조작, 저장 위치와 외부 변경 충돌 처리 방법을 정리했습니다.

편집 모드에서는 로컬 `config/`가 쓰기 가능하고 서비스 계정 파일은 계속 읽기 전용입니다. 계정 모드에서는 해당 대시보드의 편집자 이상에게 편집이 표시됩니다.

### REST API

UI와 자동화 프로그램이 같은 [REST API](docs/api.md)를 사용합니다. [Swagger UI](http://localhost:5740/api/docs)에서 요청을 확인할 수 있습니다. 외부 프로그램에서 설정을 변경하려면 개인용 구성에서는 로컬 API 토큰을, 계정 모드에서는 개인 API 토큰을 사용하세요. [Python 예제](examples/create_card.py)는 기본적으로 저장 없이 검증만 합니다.

### JSON과 SQL 직접 편집

[결제금액 카드의 코드 흐름](docs/payment-scorecard.md)에서 설정 파일, API, SQL, React 표시 순서로 따라갈 수 있습니다.

| 바꿀 내용 | 공개 예제 |
|---|---|
| 배치와 필터 | [sales_summary.json](examples/config/dashboards/sales_summary.json) |
| 카드와 표시 단위 | [scorecards.json](examples/config/charts/sales/scorecards.json) |
| 필드명과 계산식 | [sales.json](examples/config/datasets/sales.json) |
| 조회 SQL | [sales.sql](examples/config/datasets/sales.sql) |

설정은 `config/`에서 편집합니다. `.env`와 `config/`는 Git에서 제외되므로 별도로 백업하세요. 필터 값과 날짜가 URL에 포함되므로 링크를 공유하기 전에 내용을 확인하세요.

[카드 추가 예시와 설정 안내](docs/configuration.md) · [코드 구조와 API](docs/architecture.md)

## 운영과 개발

```bash
docker compose logs --tail 40 flooks
docker compose down
```

Go 또는 React 변경 후에는 실행 명령으로 다시 빌드합니다. React만 개발할 때는 컨테이너를 실행해 둔 채 아래 명령을 사용합니다. Vite는 기본 포트 5740으로 API를 전달합니다.

```bash
(cd frontend && npm ci && npm run dev)
```

로컬 테스트는 Go 1.26.3 이상과 Node 22.13 이상에서 실행합니다. 테스트 자체는 BigQuery를 호출하지 않습니다.

```bash
(cd backend && go test -race ./... && go vet ./...)
(cd frontend && npm ci && npm test && npm run build)
```

설정 경고가 보이면 표시된 파일을 고치고 브라우저를 다시 로드하세요. SQL 오류는 해당 차트에 표시됩니다. 시작에 실패하면 서비스 계정 파일 존재 여부, 프로젝트와 리전, 쿼리 작업 및 테이블 함수 접근 권한을 확인하세요. 상태 API는 서버와 설정만 점검합니다.

## 설정 검사

프로젝트 루트에서 아래 명령으로 공개 예제와 개인 설정을 각각 검사합니다. 서버가 읽는 것과 같은 Go 로더를 사용합니다. Go 의존성이 설치되어 있으면 네트워크 연결과 서비스 계정 없이 실행할 수 있습니다.

```bash
go -C backend run . validate ../examples/config
go -C backend run . validate ../config
```

오류가 있으면 파일 경로와 원인을 출력하고 실패 상태로 종료합니다. JSON 구조와 참조, 좌표, SQL 파일 및 날짜 인수의 존재 여부를 검사합니다. SQL 문법과 실제 테이블 권한은 BigQuery 조회 시 확인합니다.
