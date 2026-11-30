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
  - 기존 스크린샷 4장은 언어마다 같은 구성이다: 1 홈, 2 AI 대국, 3 벽 놓기, 4 근처 대전.
  - 캡처 기기는 SM-F971B 커버 화면(1248×1972)이다. 디스플레이가 둘이라 `screencap -d <id>`로 화면을 지정한다. `screenshot` 서브커맨드의 기본 자르기 값(위 110, 아래 126)은 이 화면 기준이다.
  - 3번은 벽을 끄는 동안 미리보기가 떠 있는 장면이다. `input motionevent DOWN`과 `MOVE`만 보내 손을 떼지 않은 채 캡처한다. 방향은 두 칸(120)보다 더 끌어야 정해진다.
  - 4번은 실제 두 기기로 BLE 대국을 연결해서 찍는다. 상대 기기 닉네임은 "친구"/"Friend"로 둔다.
  - 피처 그래픽의 보드는 2번 캡처에서 보드 SVG 영역을 잘라 쓴다.
  - F971B가 없으면 에뮬레이터에서 `wm density 420`, `wm size 1248x1862`로 두면 WebView가 1248×1736(위 63px부터)이 되어 같은 크기로 찍힌다. 끝나면 `wm size reset`, `wm density reset`. CDP `Emulation.setDeviceMetricsOverride`는 WebView에서 화면이 깨지므로 쓰지 않는다. 회사 보안 워터마크가 있는 폰은 캡처에 쓰지 않는다.
  - 홈의 레벨 줄은 localStorage `quoridor-progress`에 `totalXp`를 넣고 새로고침해서 찍는다(1.0 홈 스크린샷은 레벨 12, 1,450/2,300).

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

- 규칙은 엔진 `backend/src/ai/board.ts` 한 곳에 있다. `game/src/utils/gameLogic.ts`는 `Position`/`Wall[]`을 `QState`로 바꾸는 어댑터일 뿐이므로 여기에 규칙을 다시 구현하지 않는다. UI, AI, BLE 대전의 기보 재생 검증이 같은 규칙을 써야 `toMove`가 null을 내지 않는다.
- 벽 경로 검사는 공식 규칙대로 말을 무시한다(엔진 `state.ts`의 탐색용 사본도 같다. `tests/ai.state.test.ts`가 대조).
- 규칙을 고치면 `board.ts`부터 고치고 `state.ts`를 맞춘 뒤 `npm test`와 `quoridor-ai-difficulty`의 게이트를 돈다. 앱 쪽을 Node에서 돌려 볼 때는 esbuild로 `--alias:@engine=../backend/src/ai`를 주고 묶는다(Node 18에서는 tsx 로더가 동작하지 않는다).

## 주의

- 보드 입력은 **Pointer 이벤트**와 `touch-action: none`으로 처리한다. 마우스 이벤트만 쓰면 터치 드래그 때 `mousemove`가 오지 않아서 모바일에서 말을 옮길 수 없다(실제로 겪었다). 이동 가능한 칸은 탭으로도 이동한다.
- 보드 SVG는 `viewBox`로 화면 폭에 맞춰 줄어든다. 좌표는 `GameBoard.tsx`의 `toBoard()`로 축척을 반영해 변환한다. `clientX - rect.left`를 SVG 단위로 그대로 쓰지 않는다.
- (지금은 보드에 glow 필터를 쓰지 않는다. 다시 넣을 때 참고) SVG glow 필터를 직선(벽)에 기본 영역(바운딩 박스 비율)으로 걸면 폭이나 높이가 0이라 선이 통째로 사라진다. 선에는 `filterUnits="userSpaceOnUse"`인 `#glow-line`을 쓴다. 반대로 `translate`된 그룹 안에 그린 말에 board 좌표 영역 필터를 쓰면 왼쪽·위쪽 절반이 잘린다. 말과 원에는 `#glow`를 쓴다.
- `background-attachment: fixed`를 쓰지 않는다. Android WebView(에뮬레이터)에서 앱 전체가 검은 화면으로 합성됐다. 이때 CDP 캡처로는 정상으로 보였다.
- 화면이 이상하면 WebView 원격 디버깅을 쓴다: `adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>` 후 `http://localhost:9333/json`의 WebSocket으로 `Runtime.evaluate`나 `Page.captureScreenshot`을 호출한다. 디버그 빌드에서 켜져 있다.
- 사용자 실기기가 adb에 연결돼 있어도 묻지 않고 설치하지 않는다. 검증은 에뮬레이터(`emulator -avd <AVD> -no-window`)에서 `svc wifi disable; svc data disable`로 네트워크를 끈 상태로 한다. 끝나면 네트워크를 다시 켠다.

- 엔진에 `node:` 모듈, `process`, `Buffer`를 넣지 않는다. 앱 번들이 깨진다.
- `minSdkVersion`은 31이다(BLE 대전 라이브러리 `proximity`가 요구함, `docs/ble-multiplayer.md` D3). 엔진의 BigInt에 필요한 WebView 67도 이것으로 충족된다.
- 앱 네이티브 코드는 Java(`MainActivity`, `BillingPlugin`)와 Kotlin(`ProximityPlugin`, `QuoridorReferee`)이 섞여 있다. Kotlin 플러그인은 2.2.21이고 라이브러리와 같은 버전이어야 한다. `proximity-*` AAR·JAR은 `app/libs/`에 커밋한다(`.gitignore`의 `!app/libs/proximity-*.aar` 예외). 원본은 `~/Workspace/private/ble_proximity/dist/proximity-<ver>/`이고, 가져올 때 `SHA256SUMS`로 확인한다.
- 릴리스 빌드는 R8(`minifyEnabled true`, full mode)이다. **R8 관련 문제는 디버그 빌드에서 재현되지 않으므로 릴리스 APK로 확인한다.** 실제로 `@CapacitorPlugin(permissions = …)`의 중첩 annotation이 지워져 `getPermissionState()`가 릴리스에서만 NPE로 죽었고, `proguard-rules.pro`의 annotation keep으로 고쳤다. 플러그인이 JS로 보내는 식별자에 `::class.simpleName`을 쓰지 않는다(R8이 이름을 바꾼다). enum `.name`은 괜찮다.
- 릴리스 APK를 에뮬레이터에서 CDP로 시험하려면 `app/src/main/assets/capacitor.config.json`(생성 파일, 커밋 안 함)의 `android`에 `"webContentsDebuggingEnabled": true`를 잠시 넣고 빌드한다. 끝나면 지우고 다시 빌드한다.
- AGP 8.2.1의 lint(`lintVitalAnalyzeRelease`)는 Kotlin 1.9 분석기라 Kotlin 2.2 메타데이터를 읽지 못해 `e: … incompatible version of Kotlin` 줄을 찍는다. 빌드는 성공한다. 없애려면 AGP를 올려야 한다.
- 워커가 3초 넘게 응답하지 않으면 `localAi`가 메인 스레드에서 얕은 탐색(depth 2)으로 대체한다. 서버의 `aiService`와 같은 정책이다.
- 커피 후원은 앱 내 네이티브 플러그인 `android/app/.../BillingPlugin.java`(Play Billing 7.x, `MainActivity`에서 `registerPlugin`)와 `src/services/billing.ts`로 처리한다. Play Console의 인앱 상품 ID는 `coffee`이고 소모성(구매 즉시 consume)이다. 사이드로드 APK나 에뮬레이터에서는 `unavailable`로 실패하는 게 정상이고, 실제 결제 확인은 Play 내부 테스트 트랙에 올려 라이선스 테스터 계정으로 한다.
- UI 문자열은 `src/i18n.ts`(ko/en, `useT()`)에만 둔다. 화면에 한글을 직접 쓰지 않는다. 언어 선택은 localStorage `lang`에 저장된다.
- 난이도 조정은 앱에서 따로 하지 않는다. `backend/src/ai/config.ts`가 유일한 출처다(`quoridor-ai-difficulty` 스킬).
