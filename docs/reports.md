# 리포트 · Phase 46–47

리포트는 기존 대시보드의 ID를 순서대로 저장한다. 예를 들어 ‘자사 매출’과 ‘주간 회의’에 같은 매출 요약 대시보드를 연결하면 원본 수정이 두 곳에 반영된다. 리포트에서 연결을 빼거나 리포트를 삭제해도 원본은 유지된다.

## 리포트 열기

[예제 설정](../examples/config/reports/sales.json)을 사용하는 경우 아래 주소로 열 수 있다. 계정 모드에서는 권한 관리 화면에서 해당 리포트를 선택하고 **리포트 열기**나 **링크 복사**를 사용한다.

| 주소 | 열리는 화면 |
|---|---|
| `/?report=sales` | 리포트의 조회 가능한 첫 대시보드 |
| `/?report=sales&dashboard=sales_comparison` | 리포트 안의 매출 비교 |
| `/?dashboard=sales_comparison` | 매출 비교 단독 화면 |

- 데스크톱에서 대시보드 제목 왼쪽 버튼으로 목록을 접거나 펼친다. 같은 탭에서 이동해도 접힘 상태가 유지된다. 너비가 1,024px 이하면 왼쪽 위 메뉴에서 대시보드를 선택한다.
- 선택한 대시보드만 조회한다. 브라우저 뒤로 가기와 새로고침으로 이전 위치를 복원한다. 리포트에 없는 항목이거나 조회 권한이 없으면 해당 대시보드를 불러오지 않는다.
- **저장된 보기 → 보고서 링크 복사**로 현재 리포트와 대시보드가 지정된 주소를 복사한다. 개인 보기와 필터 값은 링크에 포함되지 않는다. 다른 대시보드로 이동하면 그 대시보드의 기본 조회 조건을 사용한다.
- 주소에서 `report`는 리포트 ID로 사용한다. 같은 이름의 필터를 사용하던 링크는 해당 필터 키를 `filter.report`로 변경한다.

## 생성과 변경

[REST API 인증](api.md)을 적용한다. 아래 경로는 `/api/v1` 기준이다. 설정 파일은 [예제](../examples/config/reports/sales.json)처럼 `config/reports/sales.json`에 저장된다. 기존 환경에는 첫 저장 시 디렉터리가 생성된다.

`POST /reports`

```json
{"id":"sales","title":"자사 매출","dashboards":["sales_summary","sales_comparison"]}
```

- `GET /reports`와 `GET /reports/sales`는 본인이 볼 수 있는 리포트와 대시보드만 반환한다. 볼 수 있는 항목이 없으면 배열이 비어 있다.
- `GET /reports/sales?view=navigation`은 리포트 ID와 제목, 표시 순서대로 정렬된 대시보드의 ID와 제목만 반환한다.
- `GET /reports/sales?view=edit`는 리포트 편집 권한과 모든 원본 조회 권한이 필요하다. 일부 항목이 숨겨진 상태에서 목록을 덮어쓰는 일을 막는다.
- `PATCH /reports/sales`에 `{"dashboards":["sales_comparison","sales_summary"]}`를 보내면 순서가 바뀐다. 배열 전체를 교체하며 빈 배열도 허용한다. 중복 ID나 없는 대시보드는 거절한다. 동시 수정 방지를 위해 조회한 ETag를 If-Match에 넣는다.
- `DELETE /reports/sales`는 리포트와 해당 경로의 권한을 제거한다. 원본 삭제 전에는 참조하는 모든 리포트에서 연결을 해제한다. 여러 변경을 함께 검증하려면 `/validate`, 저장하려면 `/batch`에서 `resource`에 `report`를 쓴다.

## 공유와 회수

계정 모드에서 로그인 세션으로 `POST /access`를 호출한다. 개인 API 토큰으로는 권한을 변경할 수 없다. 사용자 이메일 대신 `group/sales` 같은 기존 그룹도 지정할 수 있다.

**기존 권한 유지** — 아래 요청은 리포트만 공유한다. 원본에 대한 기존 권한은 그대로 유지된다.

```json
{"action":"grant","key":"report/sales","subject":"user@example.com","level":1}
```

**선택한 대시보드도 함께 공유** — 위 요청에 `"dashboards":["sales_summary","sales_comparison"]`을 추가한다. 리포트 관리자 이상이며 리포트와 선택한 각 대시보드의 권한 부여 조건을 충족해야 한다. 하나라도 실패하면 요청 전체가 취소된다. 리포트의 역할이 높아도 일괄 공유로 추가되는 원본 권한은 조회까지다.

**나중에 추가한 대시보드** — 기존 수신자에게 자동으로 권한을 주지 않는다. 리포트를 수정한 후 새 대시보드를 공유할 사용자나 그룹마다 아래 요청을 한 번씩 보낸다. 해당 리포트에 직접 등록된 수신자만 지정할 수 있다. 기존 리포트 역할은 유지된다.

```json
{"action":"shareDashboards","key":"report/sales","subject":"user@example.com","dashboards":["sales_comparison"]}
```

**회수** — 다음 요청은 해당 사용자에게 이 리포트로 부여한 권한만 회수한다. 직접 부여한 권한, 그룹이나 다른 리포트에서 받은 권한은 유지된다.

```json
{"action":"remove","key":"report/sales","subject":"user@example.com"}
```

권한 관리자는 `GET /access`의 `report/sales` 항목에서 `reportViews`로 대상별 일괄 공유 내역을 확인할 수 있다. 연결 해제 시 관련 권한도 정리되도록 계정 모드에서는 파일을 직접 수정하지 말고 API를 사용한다.

## 후속 단계

- Phase 48에서 홈의 리포트 목록, 순서 편집과 공유 대상 선택 화면을 제공한다.
- Phase 49에서 리포트별 공통 기간과 필터를 설정하고 대시보드 간 이동 시 연동한다.
