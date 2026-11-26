---
name: quoridor-android-offline
description: Use when building, changing, or debugging the serverless Android app of this Quoridor game — the Capacitor wrapper around game/ that runs the AI engine (backend/src/ai) on-device in a Web Worker. Triggers: "안드로이드 앱", "APK 빌드", "오프라인 모드", "서버 없이", "Capacitor", "앱에서 AI가 안 움직여", "android build 실패".
---

# Quoridor 오프라인 안드로이드 앱

이 앱은 **서버 없이** 동작한다. 웹 프론트(`game/`)를 Capacitor로 감싸고, 백엔드가 쓰는 같은 AI 엔진 소스(`backend/src/ai`)를 앱 번들에 넣어 Web Worker에서 돌린다. 엔진 코드는 한 벌만 둔다. Kotlin이나 JS로 포팅해서 복제하지 않는다.

## 구조

```
backend/src/ai/            # 엔진 (단일 소스). 브라우저/Node 양쪽에서 돌아야 함 — node: 모듈 import 금지
backend/src/ai/adapter.ts  # 프론트 요청 형태(AIDecisionRequest) <-> QState/Action 변환. 서버와 앱이 공유
game/src/engine/           # 앱 전용: aiWorker.ts(Web Worker), localAi.ts(워커 호출 + 타임아웃 + fallback)
game/src/config.ts         # OFFLINE = import.meta.env.VITE_OFFLINE === 'true'
game/.env.android          # VITE_OFFLINE=true  (vite build --mode android)
game/capacitor.config.ts   # appId com.juanstudio.wallgame, webDir dist
                           # 패키지명을 바꾸면 android/app/build.gradle(namespace, applicationId),
                           # res/values/strings.xml, MainActivity.java의 package와 디렉터리도 같이 바꾼다
game/android/              # Capacitor가 생성한 Gradle 프로젝트 (커밋함, build 산출물은 .gitignore)
```

- `vite.config.ts`의 alias `@engine` → `../backend/src/ai`. 엔진은 `./board.js`처럼 `.js` 확장자로 import하므로, Vite가 `.ts`로 해석하는지 빌드로 확인한다.
- 오프라인 모드(`OFFLINE`)에서는 다음을 지킨다.
  - AI 수 계산: `fetch('/game/ai-move')` 대신 `localAi`
  - 로그인(Kakao), 리더보드, 프로필, `saveGameRecord`: 숨기거나 호출하지 않는다. 네트워크 호출이 하나라도 남으면 비행기 모드에서 실패한다.
- 웹 빌드(`npm run build`, 서버 사용)는 지금처럼 동작해야 한다. 오프라인 분기는 `OFFLINE` 플래그로만 나눈다.

## 빌드

```bash
cd game
npm run build:android          # tsc + vite build --mode android → dist/
npx cap sync android           # dist/ → android/app/src/main/assets/public
cd android && ./gradlew assembleDebug   # → app/build/outputs/apk/debug/app-debug.apk
```

환경: Node 18 → **Capacitor 6.x** (7.x는 Node 20 이상이 필요). JDK 17, `ANDROID_HOME=~/Android/Sdk`.
`android/local.properties`(sdk.dir)는 커밋하지 않는다.

## 릴리스와 스토어 에셋

- 버전: `android/app/build.gradle`의 `versionName`("1.0")과 `versionCode`(Play에 올릴 때마다 증가). About 화면은 `package.json`의 `1.0.0`을 `1.0`으로 줄여 보여 준다.
- 서명: `android/keystore.properties`(커밋하지 않음)가 있으면 `./gradlew bundleRelease`가 서명된 AAB를 만든다. 결과물은 `wallgame-<versionName>.aab`(예: `wallgame-1.0.aab`)로 복사해 둔다. versionCode는 파일 이름에 넣지 않는다.
- 아이콘·스플래시·스토어 그래픽은 `game/scripts/make_brand_assets.py` 하나로 만든다. 마크(이끼·테라코타 말과 황토 석벽)를 바꾸려면 이 스크립트를 고치고 `icons`를 다시 돌린다. 런처 PNG, `splash_icon.xml`, `ic_launcher_background.xml`, `store-assets/icon-512.png`가 함께 갱신된다.
- 스크린샷은 기기 캡처에서 상태바와 내비게이션 바를 잘라 `store-assets/<ko|en>/`에 둔다(`screenshot` 서브커맨드). 피처 그래픽(`feature`)은 실제 보드 캡처를 잘라 쓴다. 가짜 화면을 만들지 않는다.

## 검증 (필수)

1. `cd backend && npm test`: 엔진을 공유하므로 서버 쪽 테스트가 깨지지 않아야 한다.
2. `cd game && npx tsc --noEmit`, `npm run build`(웹), `npm run build:android`가 모두 통과해야 한다.
3. 번들에 서버 호출이 남지 않았는지 확인한다. `grep -r "ai-move\|kakao" dist/assets/*.js`에서 오프라인 빌드 결과가 없어야 한다(문자열이 상수로만 남는 경우는 코드 경로를 확인한다).
4. `./gradlew assembleDebug`가 성공하고 APK가 생성돼야 한다.
5. 기기나 에뮬레이터가 있으면 `adb install -r app-debug.apk`로 설치하고, 비행기 모드에서 Expert 한 판을 둔다. AI 응답이 3초 안팎이고 UI가 멈추지 않아야 한다(워커가 동작한다는 뜻).

## 화면 규칙

- 앱 화면은 스크롤 없이 한 화면에 들어가야 한다. 화면 루트는 `.app-screen`(`height: 100dvh; overflow: hidden`)을 쓰고, 오프라인 빌드는 `main.tsx`가 `html.app-mode`를 붙여 문서 스크롤과 바운스를 막는다.
- 게임 화면 구성: 상단(홈 아이콘, 진행 시간, 난이도) / 상태줄 / 남은 높이를 채우는 정사각 보드(`useSquareFit`, ResizeObserver) / 하단(이전으로, 포기). 홈 버튼은 상단에만 둔다.
- 앱 홈에는 게임 규칙과 조작 방법 카드를 넣지 않는다(웹 빌드에만 있다).
- 스타일: 중세풍 Organic 팔레트. 호두나무 바닥(`ground`/`bark`), 양피지 패널(`.parchment`, sand→oat), 이끼(`moss`, 나) / 테라코타(`terracotta`, AI) / 황토(`ochre`, 선택·미리보기). 색과 그림자(`shadow-rest`, `shadow-board`)는 `tailwind.config.js`에만 정의한다. 네온 glow는 쓰지 않는다.
- 글꼴은 IM Fell English(본문), IM Fell English SC(제목), 나눔명조(한글·숫자, `font-num`)를 `@fontsource`로 번들한다(`main.tsx`). IM Fell은 old-style 숫자라 1이 I처럼 보이므로 타이머·카운트 숫자에는 `font-num`을 쓴다. Google Fonts CDN을 쓰면 비행기 모드에서 깨진다. 폰트를 추가하면 About의 라이선스 목록(OFL)도 갱신한다.
- 벽은 `GameBoard.tsx`의 `StoneWall`(돌 블록 석축)로 그린다. 이모지·유니코드 기호를 아이콘으로 쓰지 않고 `components/Icons.tsx`의 SVG를 쓴다.

## 규칙 일치

- 프론트 `gameLogic.ts`의 말 이동은 엔진 `board.ts`와 같아야 한다. 직선 점프는 상대 뒤에 벽이 없을 때만 되고, 막히면 대각선 양옆으로 간다. 다르면 엔진이 고른 수가 `toMove`에서 거절되어 AI가 엉뚱한 기본 수를 둔다.
- 벽 합법성: 같은 방향 겹침, 같은 중심점에서의 교차(이미 놓인 `walls` 목록으로 판정), 양쪽 모두 목표까지 길이 남는지를 검사한다. 엔진은 상대 말을 장애물로 보고 길을 검사해서 프론트보다 조금 더 엄격하다(공식 규칙은 말을 무시하는 프론트 쪽). 이 방향의 차이는 AI 수가 거절되는 일을 만들지 않는다.
- 규칙을 고치면 무작위 국면에서 양쪽을 대조한다. 엔진과 `gameLogic.ts`를 esbuild로 묶어 Node에서 돌리면 된다(Node 18에서는 tsx 로더가 동작하지 않는다).

## 주의

- 보드 입력은 **Pointer 이벤트**와 `touch-action: none`으로 처리한다. 마우스 이벤트만 쓰면 터치 드래그 때 `mousemove`가 오지 않아서 모바일에서 말을 옮길 수 없다(실제로 겪었다). 이동 가능한 칸은 탭으로도 이동한다.
- 보드 SVG는 `viewBox`로 화면 폭에 맞춰 줄어든다. 좌표는 `GameBoard.tsx`의 `toBoard()`로 축척을 반영해 변환한다. `clientX - rect.left`를 SVG 단위로 그대로 쓰지 않는다.
- (지금은 보드에 glow 필터를 쓰지 않는다. 다시 넣을 때 참고) SVG glow 필터를 직선(벽)에 기본 영역(바운딩 박스 비율)으로 걸면 폭이나 높이가 0이라 선이 통째로 사라진다. 선에는 `filterUnits="userSpaceOnUse"`인 `#glow-line`을 쓴다. 반대로 `translate`된 그룹 안에 그린 말에 board 좌표 영역 필터를 쓰면 왼쪽·위쪽 절반이 잘린다. 말과 원에는 `#glow`를 쓴다.
- `background-attachment: fixed`를 쓰지 않는다. Android WebView(에뮬레이터)에서 앱 전체가 검은 화면으로 합성됐다. 이때 CDP 캡처로는 정상으로 보였다.
- 화면이 이상하면 WebView 원격 디버깅을 쓴다: `adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>` 후 `http://localhost:9333/json`의 WebSocket으로 `Runtime.evaluate`나 `Page.captureScreenshot`을 호출한다. 디버그 빌드에서 켜져 있다.
- 사용자 실기기가 adb에 연결돼 있어도 묻지 않고 설치하지 않는다. 검증은 에뮬레이터(`emulator -avd <AVD> -no-window`)에서 `svc wifi disable; svc data disable`로 네트워크를 끈 상태로 한다. 끝나면 네트워크를 다시 켠다.

- 엔진에 `node:` 모듈, `process`, `Buffer`를 넣지 않는다. 앱 번들이 깨진다.
- 엔진은 BigInt를 쓴다. Android System WebView는 67 이상이어야 하므로 `minSdkVersion`은 Capacitor 기본값(22 이상)으로 두되, 오래된 WebView에서는 동작하지 않는다는 점을 README에 적는다.
- 워커가 3초 넘게 응답하지 않으면 `localAi`가 메인 스레드에서 얕은 탐색(depth 2)으로 대체한다. 서버의 `aiService`와 같은 정책이다.
- 커피 후원은 앱 내 네이티브 플러그인 `android/app/.../BillingPlugin.java`(Play Billing 7.x, `MainActivity`에서 `registerPlugin`)와 `src/services/billing.ts`로 처리한다. Play Console의 인앱 상품 ID는 `coffee`이고 소모성(구매 즉시 consume)이다. 사이드로드 APK나 에뮬레이터에서는 `unavailable`로 실패하는 게 정상이고, 실제 결제 확인은 Play 내부 테스트 트랙에 올려 라이선스 테스터 계정으로 한다.
- UI 문자열은 `src/i18n.ts`(ko/en, `useT()`)에만 둔다. 화면에 한글을 직접 쓰지 않는다. 언어 선택은 localStorage `lang`에 저장된다.
- 난이도 조정은 앱에서 따로 하지 않는다. `backend/src/ai/config.ts`가 유일한 출처다(`quoridor-ai-difficulty` 스킬).
