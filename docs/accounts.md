# 이메일 로그인과 계정 관리

Flooks는 로컬에서 실행합니다. 기본 Compose에는 로그인이 없습니다. 계정 관리를 사용하려면 실행할 때마다 `compose.auth.yaml`을 포함하세요. 이 구성은 PostgreSQL에 계정, 코드 검증값, 세션 및 개인 토큰 검증값을 저장합니다. 대시보드와 차트는 계속 설정 파일에 저장됩니다.

## 테스트 메일함으로 시작하기

기본 실행용 `.env`를 준비한 뒤 최초 한 번만 아래 명령으로 별도 파일을 만듭니다. 이미 있는 파일은 덮어쓰지 않습니다.

```bash
(
  set -C
  umask 077
  printf 'FLOOKS_ADMIN_EMAIL=admin@localhost\nFLOOKS_AUTH_KEY=%s\nFLOOKS_DB_PASSWORD=%s\n' \
    "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env.auth
)
docker compose --env-file .env --env-file .env.auth \
  -f compose.yaml -f compose.editor.yaml -f compose.auth.yaml -f compose.mailpit.yaml \
  up -d --build
```

[로그인 화면](http://localhost:5740)에서 초기 관리자 주소를 입력하고 [Mailpit](http://localhost:8025)에서 최신 8자리 코드를 확인합니다. 코드는 5분간 유효하며 한 번만 사용할 수 있습니다. 5회 실패하면 새 코드가 필요합니다. 같은 주소의 발송 간격은 60초입니다. 브라우저 세션은 12시간 유지됩니다.

Mailpit은 외부로 발송하지 않습니다. 로컬 메일함을 열 수 있는 누구나 관리자 코드도 확인할 수 있으므로 혼자 사용하는 테스트 환경에서만 실행하세요.

## 역할과 사용자 등록

홈의 **내 계정 → 사용자 관리**에서 관리자가 이메일과 역할을 등록합니다. 사용자가 로그인 화면에서 직접 코드를 요청합니다. 기본적으로 등록된 활성 계정에만 발송합니다. `FLOOKS_ALLOWED_DOMAINS`에 쉼표로 구분한 도메인을 설정하면 일치하는 주소는 코드 요청 시 조회자로 등록됩니다. 모든 역할은 모든 보고서를 볼 수 있습니다.

| 역할 | 허용 범위 |
|---|---|
| 조회자 | 보고서, 차트, 공개 필드 조회 및 필터 사용 |
| 편집자 | 조회자 기능과 차트·대시보드 편집 및 검증 |
| 관리자 | 편집자 기능과 사용자 관리, 서버에서 허용한 데이터셋·SQL 편집 |

편집에는 `compose.editor.yaml`이 필요하며 SQL 편집은 추가로 `FLOOKS_DATASET_WRITE=1`을 설정해야 합니다. 본인 계정은 수정할 수 없습니다. 계정 변경 시 대상 사용자의 로그인 코드와 모든 세션 및 개인 토큰이 무효화됩니다.

**내 계정 → 개인 API 토큰**에서 30일짜리 토큰을 발급하고 폐기합니다. 발급 시 한 번만 보이는 값을 [REST API](api.md)의 Bearer 토큰으로 사용합니다. 개인 토큰으로는 계정 관리 API를 호출할 수 없습니다. 계정 모드에서는 서버의 공유 토큰이 적용되지 않습니다.

## SMTP 연결

빈 계정 DB에서만 초기 관리자를 생성합니다. 테스트 DB를 계속 쓸 경우 Mailpit 모드에서 실제 관리자 주소를 관리자로 먼저 등록합니다. 새 DB를 사용한다면 최초 실행 전에 `FLOOKS_ADMIN_EMAIL`을 실제 주소로 설정합니다. DB 볼륨을 유지하는 동안 DB 비밀번호도 유지하세요.

`.env.auth`에 SMTP_HOST, SMTP_PORT(기본 587), SMTP_FROM과 필요 시 SMTP_USER, SMTP_PASSWORD를 설정합니다. SMTP 서버는 STARTTLS를 지원해야 합니다. 아래 명령은 테스트 메일함을 구성에서 제외합니다. 전환 전에 테스트 세션과 개인 토큰을 정리하고 전환 후 실제 관리자로 로그인하여 테스트 계정을 비활성화하세요.

```bash
docker compose --env-file .env --env-file .env.auth \
  -f compose.yaml -f compose.editor.yaml -f compose.auth.yaml \
  up -d --build --remove-orphans
```

## 계정 API

경로의 공통 접두사는 `/api/v1/auth/`입니다. POST는 같은 출처에서 JSON을 전송합니다.

| 요청 | 동작 |
|---|---|
| GET session | enabled와 로그인한 경우 user 반환 |
| POST code, POST verify | email로 코드 요청 후 email과 code 문자열로 검증 |
| POST logout | 현재 세션 종료 |
| GET users, POST users | 관리자 전용 목록 및 email, role, active 등록·변경 |
| GET tokens, POST tokens | 본인 토큰 목록 및 name으로 발급 |
| POST revoke | id로 본인 토큰 폐기 |
