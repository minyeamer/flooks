# 모바일 화면 인수 테스트

로컬 Docker에서 실행 중인 Flooks(http://127.0.0.1:5740), Chrome, Node.js 22, Go 1.26.3을 사용합니다. 저장소 루트에서 다음 명령으로 실행합니다.

```sh
cd acceptance
npm ci
node node_modules/playwright-core/cli.js install webkit
npm test
```

일반 Chrome 창으로 화면 너비 전환을 확인하려면 `HEADED=1 npm test`를 사용합니다. Pixel 7과 iPhone 13 프로필은 각각 Chrome과 WebKit에서 터치 입력을 에뮬레이션합니다.

배포된 프런트엔드에서 홈과 세 대시보드를 열고 화면 너비, 테마, 주요 버튼 크기, 조회 요청을 검사합니다. 세션과 조회 결과는 모의 응답을 사용합니다. Go 테스트 서버가 공개 예제의 임시 복사본으로 리소스 조회와 저장을 처리합니다. 모바일 섹션 제목을 저장한 뒤 다시 열어 데스크톱 구성과 차트 정의가 유지되는지 비교합니다.

화면과 실행 기록은 `docs/draft/phase30/after/`에 덮어씁니다. 변경 전 화면을 따로 기록하려면 배포 전에 `CAPTURE=before npm test`를 실행합니다.
