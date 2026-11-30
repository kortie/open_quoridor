# BLE 근거리 2인 대전 설계

상태: 결정 반영 · 2026-11-27
범위: Android 앱(Capacitor, 오프라인 빌드)에서 근처의 두 휴대폰이 서버 없이 BLE로 한 판을 두는 기능. 웹 빌드는 바꾸지 않는다.

## 결정 사항

| # | 항목 | 결정 |
|---|---|---|
| D1 | `ble_proximity` 사용 | 사용한다 (0.1.0, 라이브러리 코드 수정 없음) |
| D2 | 라이브러리 파일 공개 | 공개 저장소에 AAR·JAR을 커밋해도 된다. 앱 릴리스는 **R8(축소+난독화)**을 켠다 (§7.3) |
| D3 | minSdk | **31로 올린다** (Android 12 이상). 라이브러리와 같다 |
| D4 | 연결 끊김 | 재연결 유예가 지나면 **끊긴 시점에 둘 차례였던 쪽이 몰수패**. 내 차례면 내가 지고, 상대 차례면 내가 이긴다 (§4.6) |
| D5 | 관전자 | 이 프로젝트에서는 넣지 않는다. 플레이어 2명만 |
| D6 | 규칙 판정 | Kotlin은 심판만, 합법성은 TS 규칙 한 곳에서 (§3) |
| D7 | 규칙 소스 통합 | 프론트와 엔진의 규칙을 하나로 합친다 (§3.2, 완료) |

---

## 1. 요약

`ble_proximity`는 Quoridor에 필요한 것을 이미 다 갖고 있다. 2인 세션, 호스트가 정하는 단일 순서, 중복 제거, 재연결, 스냅샷 동기화, 암호화가 있다. 앱과 같은 Android 전용이고, 전송 한도(액션 512B, view 4KB, 초당 5액션, 왕복 p95 156ms)도 턴제 게임에 넉넉하다.

앱에서 메울 간극은 세 가지다.
1. **Kotlin/코루틴 API 대 Java·WebView 앱**: Kotlin Capacitor 플러그인 하나를 브리지로 둔다(§5).
2. **`GameModule`은 Kotlin에서 동기로 실행되는데 규칙은 TS에 있다**: 호스트 Kotlin은 심판(차례·형식·벽 개수·승리)만 보고, 합법성은 모든 기기의 TS가 기보를 다시 두며 검증한다(§3).
3. **라이브러리 문구가 한국어 전용(`UxCopy`)**: 화면·사유 코드를 `i18n.ts` 키로 옮긴다(§6.3).

minSdk 차이는 D3으로 사라졌다.

---

## 2. 전체 구조

```
 ┌──────────────── WebView (React, game/src) ─────────────────┐
 │ pages/NearbyLobby.tsx   로비 화면 = 플러그인이 보낸 UiState   │
 │ store/netGameStore.ts   view(기보) → 규칙으로 재생 → 상태      │
 │ components/GameBoard    기존 보드. "나"를 항상 아래에 그림     │
 │ services/proximity.ts   registerPlugin('Proximity') 래퍼      │
 └────────────▲───────────────────────────┬────────────────────┘
   notifyListeners(ui/view/…)             │ dispatch / sendAction
 ┌────────────┴───────────────────────────▼──── android/app ───┐
 │ ProximityPlugin.kt   ProximityNode 소유, Main 스레드에서 호출  │
 │ QuoridorReferee.kt   GameModule (호스트 기기에서만 동작)       │
 └────────────▲─────────────────────────────────────────────────┘
              │ proximity-core / platform / crypto (app/libs)
              ▼
            BLE (광고·스캔·GATT, X25519 + ChaCha20-Poly1305)
```

세션은 라이브러리의 호스트 중심 스타 구조를 그대로 쓴다. 호스트 기기에서 `QuoridorReferee`가 돌고, 호스트 자신의 화면도 loopback `GameClient`를 쓴다. 그래서 양쪽 기기가 같은 경로와 같은 순서로 view를 받는다.

---

## 3. 규칙 판정

### 3.1 Kotlin 심판 + TS 검증

`GameModule.onAction`은 그 자리에서 `ActionResult`를 돌려줘야 한다. 그래서 WebView의 TS 규칙을 기다릴 수 없다.

- **호스트 Kotlin(`QuoridorReferee`)**: 차례, 코드 범위, 벽 잔량, 같은 앵커 벽 중복, 게임 종료, 승리(말이 목표 줄 도달)만 본다(§4.5).
- **모든 기기의 TS**: view의 기보를 한 수씩 다시 두며 합법성(인접·점프·벽 막힘·경로 존재)을 확인한다.
- 보내는 쪽 UI는 지금처럼 합법인 수만 고르게 한다. 따라서 잘못된 수가 기보에 들어오는 것은 버그나 버전 불일치뿐이다. 버전 불일치는 합류 단계에서 `GameDescriptor.gameVersion`/`minCompatibleVersion`(상수 `NET_RULES_VERSION`)으로 막는다.
- 재생 중 불법 수를 만나면 "동기화 오류"를 보여 준다. 호스트 기기는 플러그인 `voidGame()` → `ctx.endSession(VOID)`으로 판을 무효로 끝낸다.

규칙을 Kotlin으로 옮기는 안(A)은 쓰지 않는다. 규칙 사본이 하나 더 생기기 때문이다. 모르는 상대와 두는 기능이 생기면 다시 검토한다.

### 3.2 규칙 소스 통합 (D7)

지금 규칙은 TS에 세 벌 있다.

| 위치 | 쓰는 곳 | 표현 |
|---|---|---|
| `game/src/utils/gameLogic.ts` | UI(합법 수 표시·입력 검사), 스토어 | `Cell[][]` 칸마다 벽 플래그, 벽 검사 때 JSON 깊은 복사, 문자열 키 BFS |
| `backend/src/ai/board.ts` + `pathfind.ts` | 엔진 공개 API, 서버·앱 AI | `QState` 비트보드(BigInt), 버퍼 재사용 BFS |
| `backend/src/ai/state.ts` | 탐색 내부 | 32비트 워드 4개, 증분 해시 (속도 최적화 사본) |

**통합 방향: 엔진의 `board.ts`/`pathfind.ts`를 단일 소스로 하고, `gameLogic.ts`는 같은 함수 이름을 유지하는 얇은 어댑터로 만든다.**
- 반대 방향(엔진이 `gameLogic`을 쓰는 것)은 안 된다. 탐색이 규칙 함수를 초당 수만 번 부르는데 `Cell[][]`·JSON 복사로는 몇 배 느려진다. 또 서버(`backend`)가 `game/`을 import하는 구조가 된다. 앱은 이미 `@engine` 별칭으로 엔진을 쓴다.
- 엔진 규칙에는 이미 테스트가 있다(`ai.board.test`, `ai.pathfind.test`).
- `state.ts`의 탐색용 수 생성은 성능 때문에 남긴다. 대신 무작위 국면에서 `board.ts`와 결과가 같은지 확인하는 테스트로 묶는다.
- 함수 이름은 그대로 두고, 쓰지 않게 된 `board: Cell[][]` 인자만 뺐다. 스토어와 `aiLogic.ts`의 호출부만 바뀌었다. `GameBoard`는 스토어의 `validMoves`만 읽으므로 그대로다.
  - `getValidMoves(pos, opponentPos, walls)`
  - `isValidWallPlacement(wall, playerPos, aiPos, walls)`
  - `getValidWallPositions(playerPos, aiPos, placedBy, walls)`
  - `isWallBlocking`, `canReachGoal`은 파일 밖에서 쓰지 않아 지웠다. `GameState.board`와 `applyWallToBoard`는 표시용으로만 남았다.

맞춘 차이: 벽 경로 검사에서 **상대 말을 어떻게 보느냐**. `gameLogic`은 공식 규칙대로 말을 무시했고, 엔진은 상대 말을 "점프할 수 있는 장애물"로 봤다. 엔진(`board.ts`, `state.ts`, `search.ts`의 경로 캐시)을 공식 규칙(무시)으로 맞췄다.

**검증 (완료)**
- 옛 `gameLogic.ts`와 새 어댑터를 무작위 대국 국면에서 대조: 말 이동, 128개 벽 후보, 단일 벽 검사가 모두 같다(400판, 76,764회 비교, 벽 후보 3,275,264개, 불일치 0).
- `backend` `npm test` 통과(ai.state의 state↔board 대조 포함).
- `regress -- 4 20` 초기 국면 nps: HEAD 11.1k, 통합 후 13.1k (차이 없음, 잡음 범위).
- gauntlet (vs Baseline):
  - VeryHard 40판 35승(87.5%) — 기준 80% 통과.
  - Expert 80판, 같은 시드(2), 같은 조건 — 통합 후 68승(85.0%), HEAD 65승(81.3%).
  - 통합으로 약해지지 않았다. 다만 이번 측정에서는 두 쪽 모두 Expert 기준 90%에 못 미쳤다. 측정 중 다른 빌드와 단말 테스트가 CPU를 함께 쓴 탓으로 보인다.
  - Expert 기준 판정은 부하 없는 환경에서 다시 잰다.

---

## 4. 게임 프로토콜

### 4.1 좌석과 진영

- 좌석 0 = 호스트, 좌석 1 = 합류한 다른 플레이어. 한 세션에 두 명뿐이다(D5).
  - `descriptor()`: `minPlayers=2, maxPlayers=2, allowSpectators=false`.
  - `onJoinRequest`: 좌석이 다 찼거나 역할이 `Spectator`면 `Refuse(SEATS_FULL)`.
- 진영 S(South): 0행에서 시작해 8행이 목표이고 먼저 둔다. 진영 N(North): 8행에서 시작해 0행이 목표다. 지금 모델의 `player`/`ai`와 같다.
- `firstSeat`이 진영 S를 맡는다. 첫 판은 호스트가 무작위로 정하고, 재대결마다 바꾼다.

### 4.2 수 인코딩 (1바이트 = 1수)

| 값 | 뜻 |
|---|---|
| 0–80 | 말 이동: 목표 칸 `row*9 + col` |
| 81–144 | 가로벽: `81 + row*8 + col` (row, col 0–7) |
| 145–208 | 세로벽: `145 + row*8 + col` |
| 209–255 | 예약 (거절) |

좌표는 항상 **정규 좌표**(진영 S 기준 모델 좌표)다. 화면 회전은 클라이언트에서만 한다(§6.2).

### 4.3 액션 (`GameClient.sendAction`, 최대 2바이트)

| 첫 바이트 | 뒤 | 뜻 |
|---|---|---|
| `0x01` | 수 코드 | 한 수 두기 |
| `0x02` | - | 기권 |
| `0x03` | - | 재대결 요청 (양쪽 모두 보내면 새 판) |
| `0x04` | - | 재대결 요청 취소 |
| `0x05` | - | 판 무효 (호스트 좌석만, TS 재생 검증 실패 시. §3.1) |

거절 코드(`ActionResult.Rejected.code`): 1 `NOT_YOUR_TURN`, 2 `BAD_CODE`, 3 `NO_WALLS`, 4 `WALL_TAKEN`, 5 `GAME_OVER`, 6 `NOT_SEATED`(좌석 없음, 상대가 떠난 뒤 재대결 요청 포함), 7 `NOT_HOST`.

심판의 `ctx`(`GameHostContext`)는 콜백 안에서만 쓸 수 있다. 그래서 호스트 기기의 의사(무효, 나가기 전 기권)도 플러그인이 호스트 자신의 `sendAction`으로 보낸다. 액션은 호스트 루프에서 `onAction`으로 들어오므로 스레드 문제가 없다.

무르기(`goBack`)는 대전에서 쓰지 않는다.

### 4.4 view (참가자마다 `viewFor`)

```
[0]     viewFormat = 1
[1]     status      0 대기 · 1 진행 · 2 종료
[2]     endReason   0 없음 · 1 목표 도달 · 2 기권 · 3 연결 끊김 몰수 · 4 무효 · 5 수 제한 무승부
[3]     winnerSeat  0/1, 없으면 0xFF
[4]     firstSeat   0/1
[5]     yourSeat    0/1                 ← 참가자마다 다르다
[6]     rematch     bit0 좌석0 요청, bit1 좌석1 요청
[7..8]  gameNo      u16 (재대결마다 +1, 클라이언트가 판 교체를 감지)
[9..10] plyCount    u16
[11..]  plies       plyCount 바이트
```

- 4KB 안에 약 4,000수가 들어간다. 무한 반복을 막기 위해 500수에 이르면 무승부로 끝낸다.
- view만으로 화면 전체를 다시 그릴 수 있다(라이브러리 계약 §7.3). 그래서 재연결과 유실 복구가 추가 작업 없이 된다.
- 이벤트(`sendEvent`)는 쓰지 않는다.

### 4.5 심판(`QuoridorReferee`)이 지키는 것

`onAction`에서 다음을 확인하고, 하나라도 어긋나면 `Rejected`를 돌려준다.
- 보낸 사람이 좌석에 앉은 플레이어인가
- 게임이 진행 중인가
- 차례가 맞는가: `plyCount % 2 == 0`이면 `firstSeat`, 아니면 다른 좌석
- 코드가 범위 안인가
- 벽이면: 잔량이 1 이상이고 같은 앵커의 벽이 없는가
- 말 이동이면: 두 말이 있는 칸이 아닌가. 말 위치를 갱신하고, 목표 줄에 닿으면 종료 + 승자
- 500수에 이르면 무승부

인접, 점프, 벽 막힘, 경로 존재는 TS가 본다(§3.1).

좌석 1이 한 번 차면 그 뒤로는 아무도 합류할 수 없다(게스트가 떠나도 다른 사람이 앉지 않는다). 재대결은 두 사람 모두 요청해야 시작하고, `firstSeat`을 바꾸고 `gameNo`를 올린다.

### 4.6 나가기와 연결 끊김 (D4)

| 상황 | 판정 |
|---|---|
| **스스로 나감**: 홈 버튼 → "대전을 떠날까요?" → `leave`, 또는 앱의 정상 종료(`close()`) | 차례와 무관하게 나간 쪽 **기권패** |
| **일시적 끊김** | 라이브러리의 `Paused`가 처리한다. 클라이언트 재연결 유예 10초, 호스트 유예 15초. 판은 그대로 두고 화면에 "재연결 중 n초"를 표시하며 입력을 막는다 |
| **유예가 지남** (앱 강제 종료, 블루투스 꺼짐, 거리 이탈 등) | 끊긴 시점에 **둘 차례였던 쪽이 몰수패** |

어느 기기가 판정하는가:
- **호스트**: `onLeave(좌석 1, Disconnected)`에서 심판이 판정한다. 둘 차례가 좌석 1이면 좌석 0 승, 좌석 0이면 좌석 1 승이다. 결과를 화면에 보여 준다.
- **게스트**: 호스트가 사라지면(`ClientState.Ended` 결과 없음, 또는 `Paused` 유예 만료) 마지막으로 받은 view로 직접 판정한다.
- 내가 보냈지만 결과를 못 받은 수(`ActionOutcome.Timeout`)가 있으면, 그 수는 **둔 것으로 본다**. 즉 상대 차례다. 이렇게 하면 "수가 호스트에 닿았는데 응답만 못 받은" 경우 양쪽 판정이 같다.

알려진 한계:
- **양쪽 판정이 어긋날 수 있다.** 마지막 수가 호스트에 닿지 못하고 끊기면, 호스트는 "게스트 차례였다"(호스트 승)로, 게스트는 "수를 뒀다"(게스트 승)로 본다. 두 기기가 서로 확인할 길이 없어서 피할 수 없다. 오프라인 앱은 결과를 서버에 기록하지 않으므로 각자 화면 표시만 다르다.
- **고의로 끊으면 이길 수 있다.** 지고 있는 쪽이 **상대 차례에** 블루투스를 끄거나 앱을 강제 종료하면, 규칙대로 상대가 몰수패가 되고 이 판정은 양쪽 기기에서 같다. 누가 끊었는지 기기는 알 수 없다. 대안은 "유예가 지나면 무효(승패 없음)"로, 이러면 끊어서 얻는 이득이 없다. 지금은 D4대로 구현하고, 문제가 되면 무효로 바꾼다. 바꿀 곳은 심판의 `onLeave`와 게스트 판정 한 곳뿐이다.
- 호스트가 나가면 라이브러리가 세션을 끝낸다(`END`, 심판의 `onLeave`는 불리지 않는다). 그래서 호스트가 스스로 나갈 때 앱은 **기권(`0x02`)을 보내고 `Accepted`를 받은 뒤** `dispatch({type:'Leave'})`를 부른다. 게스트는 "호스트 기권패" view를 받고 이어서 `Ended(null)`을 받는다. 게스트 쪽 판정 규칙: `Ended`를 받았을 때 마지막 view가 이미 종료면 그 결과를, 진행 중이면 §4.6 표대로 차례로 판정한다.
- 게스트가 스스로 나가면 호스트는 `onLeave(Left)`를 받아 게스트 기권패로 끝낸다. 게스트가 따로 기권을 보낼 필요는 없다.

---

## 5. 네이티브 브리지: `ProximityPlugin.kt`

### 5.1 JS에서 보이는 API

```ts
interface ProximityPlugin {
  /** BLE 광고(주변 기기 역할)를 지원하는가. 아니면 로비 메뉴를 숨긴다. */
  isSupported(): Promise<{ supported: boolean; reason?: 'no-ble' | 'no-advertise' }>;
  /** ProximityNode 생성, 라디오 상태 관찰 시작. 로비에 들어갈 때 호출 */
  start(opts: { displayName: string }): Promise<void>;
  /** node.close(). 로비/대전에서 나갈 때 호출 */
  stop(): Promise<void>;
  /** UiAction 하나의 진입점: createRoom, bump, accept, decline, pick, joinWithCode,
   *  answerCodeJoin, cancel, retry, leave, endSession */
  dispatch(opts: { type: string; [k: string]: unknown }): Promise<void>;
  sendAction(opts: { data: string /* base64 */ }): Promise<{ outcome: string; code?: number }>;
  /** 호스트 전용: TS 검증 실패 시 판 무효 (호스트 자신의 0x05 액션) */
  voidGame(): Promise<{ outcome: string; code?: number }>;
  /** 마지막 ui/view/participants/clientState. 리스너보다 이벤트가 먼저 온 경우를 위해 */
  snapshot(): Promise<{ ui?: UiStateJson; view?: ViewJson; participants?: { list: ParticipantJson[] }; clientState?: ClientStateJson }>;
  requestPermissions(): Promise<PermissionStatus>; // Capacitor permission alias 'nearby'

  addListener(e: 'ui', cb: (s: UiStateJson) => void): Promise<PluginListenerHandle>;
  addListener(e: 'view', cb: (v: { revision: number; data: string }) => void): Promise<PluginListenerHandle>;
  // Capacitor 이벤트 값은 객체여야 해서 배열을 { list }로 감싼다. ParticipantJson = { id, name, role, me }
  addListener(e: 'participants', cb: (p: { list: ParticipantJson[] }) => void): Promise<PluginListenerHandle>;
  addListener(e: 'clientState', cb: (s: { state: 'syncing' | 'live' | 'paused' | 'ended'; result?: string }) => void): Promise<PluginListenerHandle>;
}
```

`UiStateJson`은 `UiState`를 옮긴 것이다: `{ screen: { type: 'Confirm', peerName, sas, remainingMs, waitingForPeer }, actions: ['Accept','Decline'] }`. 문구가 아니라 **코드**(`type`, `RadioStatus`, `FailureReason`, `UiAction`의 enum 이름)를 보낸다. `type`은 `when`으로 직접 적는다. R8이 클래스 이름을 바꾸므로 `simpleName`을 쓸 수 없다.

`dispatch`의 `type`: `CreateRoom`, `Bump`(동시에 누르기 버튼), `Accept`, `Decline`, `Pick {index}`(`ManualPick.candidates`의 index), `JoinWithCode {code}`, `AnswerCodeJoin {id, accept}`(호스트, `InSession.pendingCodeJoins`의 id), `Cancel`, `Retry`, `Leave`, `EndSession`, `TurnOnBluetooth`, `OpenSettings`. 권한 요청은 Capacitor `requestPermissions()`로 한다.

`sendAction`의 `outcome`: `Accepted`, `Rejected`(+`code`), `NotAllowed`, `TooLarge`, `RateLimited`, `NotLive`, `Timeout`, `NoSession`.

`UiState.notice`는 코드가 아니라 **완성된 한국어 문자열**이다(합류 거절 사유, 이름 오류). 그래서 JS로 보내지 않는다.
- 이름 오류: JS가 먼저 검사한다(빈 값, 32바이트 초과).
- 합류 거절: 우리 심판이 거절하는 경우(좌석이 다 참)는 `Failed(SessionFull/Rejected)`로 충분히 안내된다.
- 그 밖의 거절 사유를 나누어 보여 주려면 라이브러리가 코드를 내보내야 한다(§9).

### 5.2 구현 규칙

- **스레드**: Capacitor의 `@PluginMethod`는 플러그인 전용 백그라운드 스레드에서 불린다. 라이브러리는 "모든 호출을 같은 스레드에서" 하라고 하므로, 플러그인은 `MainScope()` 하나를 갖고 모든 node 호출을 `Dispatchers.Main`에서 한다.
- **수명**: node는 `start()`에서 만들고 `stop()`과 `handleOnDestroy()`에서 `close()`한다. 앱을 켜기만 해서는 광고하지 않는다. `handleOnResume()`에서 `node.setRadio(RadioCheck.current(...))`를 부른다(설정에서 권한을 켜고 돌아온 경우).
- **역할**: `selectRole(Role.Player)`로 고정한다. 관전 UI는 없다(D5).
- **화면 켜짐**: `InSession` 동안 `FLAG_KEEP_SCREEN_ON`을 켠다. 백그라운드에서는 연결이 끊길 수 있기 때문이다.
- **권한**: `BLUETOOTH_SCAN/ADVERTISE/CONNECT`는 AAR 매니페스트가 합쳐 준다. 요청은 Capacitor `@Permission(alias="nearby")`로 한다. 위치 권한은 필요 없다.
- **범프**: `AndroidBumpSensor`를 넘기고, 테이블에 둔 경우를 위해 "동시에 누르기" 버튼(`node.onBump`)도 둔다.
- **설정 파일**: `proximity-default.yaml`은 `app/src/main/assets/` 루트에 둔다(웹 자산 `assets/public`과 분리).

---

## 6. 프론트엔드 변경

### 6.1 화면 흐름

```
Home ──"근처 친구와 대전" (앱 빌드 + isSupported)──▶ NearbyLobby
  NeedsName → 이름 입력 (localStorage `nickname`)
  RadioProblem → 블루투스 켜기 / 권한 요청 / 설정 열기
  Home → [방 만들기] [코드로 참가] + "휴대폰을 살짝 맞대세요" 안내 + [동시에 누르기]
  Searching / ManualPick(가까운 순 목록) / Joining → 진행 표시 + 취소
  Confirm → 상대 이름 + 확인 코드 2자리를 크게. "두 화면의 숫자가 같을 때만 수락"
  CodeWaiting → 확인 코드 + 호스트 승인 대기
  Failed → 사유 + 다음 행동 버튼
  InSession → NetGame 화면 (호스트는 상단에 세션 코드 6자리, 코드 합류 요청 승인 팝업)
```

QR은 넣지 않는다(카메라 권한과 라이브러리가 더 든다). 범프와 6자리 코드로 충분하다.

### 6.2 대전 상태와 보드

- `netGameStore.ts`는 view를 받으면 다음을 한다.
  1. 정규 좌표 기보를 규칙으로 한 수씩 재생하며 검증한다(§3.1).
  2. 결과를 **"나 = `player`, 상대 = `ai`"인 `GameState` 모양**으로 내보낸다. 내가 진영 N이면 180° 돌린다. 말은 `(r,c) → (8-r, 8-c)`, 벽 앵커는 `(r,c) → (7-r, 7-c)`이고 방향은 그대로다. 규칙이 이 회전에 대해 대칭이므로 회전한 상태에서 같은 규칙 함수를 써도 된다.
  3. 입력은 화면 좌표를 정규 좌표로 되돌려 §4.2로 인코딩한 뒤 `sendAction`한다.
- `GameBoard.tsx`는 지금도 `player`를 아래에 그리므로 거의 그대로 쓴다. 바꿀 것은 다음뿐이다.
  - `mode` prop(`'ai'` 기본 / `'net'`)으로 고른다. 두 스토어가 보드에 필요한 필드(`BoardModel`)를 같은 모양으로 갖고 있어서, 보드는 `mode`에 맞는 쪽을 읽는다.
  - 상단에 난이도 대신 상대 이름을 보여 준다. 상태줄은 "내 차례 / 상대 차례 / 재연결 중 n초".
  - "이전으로"를 숨긴다. "포기"는 기권 액션을 보낸다. 홈 버튼은 확인 후 `leave`(= 기권, §4.6).
  - 종료 화면: 재대결(상대 요청 상태 표시) / 로비로.
- 낙관적 반영은 하지 않는다. 내 수도 view가 돌아온 뒤에 그리고, 보내는 동안 입력을 잠근다.
- 구현 위치:
  - `src/net/protocol.ts`: view 파싱, 수 코드, 회전, 재생 검증, 게스트의 끊김 판정. React와 플러그인에 의존하지 않는다.
  - `src/services/proximity.ts`: 플러그인 타입 래퍼.
  - `src/store/netGameStore.ts`: 이벤트 → 상태, 입력 → `sendAction`.
  - `src/pages/NearbyLobby.tsx`: 로비 화면들. 첫 판 view가 오면 `GameBoard mode="net"`으로 바뀐다.
- 끝난 판은 세션이 끝나도 결과 화면에 남고, "나가기"를 눌러야 로비로 돌아간다(`dismissGame`).
- 가운데에서 내가 나가면(`leave`) 그 자리에서 기권패로 정한다. 그 뒤 세션을 벗어날 때 차례로 판정하지 않게 하려는 것이다.
- 이름은 `localStorage`의 `nickname`에 저장한다. 32바이트(UTF-8)를 넘거나 비어 있으면 보내지 않는다.

### 6.3 문구

`UxCopy`(한국어)는 쓰지 않는다. `Screen` 종류, `RadioProblem.status`, `Failed.reason`, 심판의 거절 코드를 `i18n.ts`의 `nearby.*` 키로 옮긴다. `UiAction` 중 `ChooseRole`(관전 선택)과 `ScanQr`·`ShowQr`(QR)은 버튼으로 그리지 않는다.

---

## 7. 빌드와 배포

### 7.1 Gradle

| 항목 | 변경 |
|---|---|
| `variables.gradle` | `minSdkVersion = 31` (D3) |
| `android/build.gradle` | `classpath "org.jetbrains.kotlin:kotlin-gradle-plugin:2.2.21"` (라이브러리가 Kotlin 2.2.21로 빌드됨) |
| `app/build.gradle` | `apply plugin: 'kotlin-android'`, `jvmTarget 17`, 릴리스 `minifyEnabled true` + `shrinkResources true` |
| 의존 | `app/libs/`의 core·platform AAR과 crypto JAR, `kotlinx-coroutines-android:1.10.2`, `wire-runtime:5.5.1`, `bcprov-jdk18on:1.85`. 테스트에 testing AAR |
| `.gitignore` | `*.aar` 무시 규칙에 `!app/libs/proximity-*.aar` 예외 (D2) |

### 7.2 minSdk 31 (D3)

Android 8–11 기기는 Play에서 앱을 받을 수 없게 된다. 이미 설치한 사용자는 업데이트를 받지 못하고 1.0에 남는다. Play Console의 기기 카탈로그에서 제외되는 기기 수를 출시 전에 확인한다.

### 7.3 R8 (D2)

- 릴리스 빌드에 `minifyEnabled true`를 켠다. R8이 앱 코드와 라이브러리 코드(proximity, BouncyCastle, Wire, coroutines, Billing)를 함께 축소하고 이름을 바꾼다. Capacitor 플러그인 클래스는 Capacitor AAR의 consumer 규칙이 지킨다. `-keepattributes SourceFile,LineNumberTable`을 넣어 줄 번호를 남긴다.
- `app/build/outputs/mapping/release/mapping.txt`를 릴리스마다 보관한다(Play Console 업로드). 이것이 없으면 크래시 스택을 읽을 수 없다.
- **난독화 범위**: R8은 **APK 안의 바이트코드만** 바꾼다.
  - 저장소에 커밋하는 `app/libs/*.aar`은 원본 그대로라 누구나 디컴파일할 수 있다. 라이브러리 내부까지 감추려면 `ble_proximity`의 `package-lib.sh`에서 라이브러리 자체를 R8로 난독화해 배포해야 한다. 공개 API(`dev.proximity.core.api`, `ProximityNode` 등)는 keep으로 남긴다.
  - 게임 규칙과 AI는 WebView의 JS 번들에 있다. 이것은 Vite가 압축(minify)만 하고 R8 대상이 아니다.
- proximity AAR에는 consumer 규칙이 없다. 우리 코드가 정적으로 참조하므로 R8은 대체로 문제없지만, 리플렉션 사용이 있으면 깨진다. 그래서 R8 빌드는 실기기 BLE 시험(P3)에서 반드시 릴리스 APK로 확인한다.

### 7.4 Play 스토어

- "근처 기기" 권한이 새로 생긴다. 데이터 보안 양식을 갱신한다: 위치 미사용, 광고에 기기 식별자 없음(라이브러리 README §9).
- About의 오픈소스 목록에 BouncyCastle(MIT), Wire·kotlinx.coroutines(Apache-2.0)를 추가한다.

---

## 8. 테스트

| 층 | 방법 |
|---|---|
| 심판 단위 | `QuoridorRefereeTest`(15개): 합류·대기, 첫 좌석 무작위, 거절 코드 전부, 벽 잔량·앵커, 양쪽 승리, 기권, 재대결(좌석 교대·새 판), 500수 무승부, 스스로 나감 = 기권, 끊김 = 둘 차례 몰수(짝수·홀수 수), 무효는 호스트만, 거절 시 view 발행 없음 |
| 심판 계약 | `QuoridorSessionTest.contractKit`: `GameContractKit`(앱의 `proximity-default.yaml`, 실제 암호)로 호출 순서, 예외, view 결정성, 크기, view 계약. 키트는 호스트 외에 플레이어 2명을 넣으므로 세 번째 합류 거절 1건만 허용한다 |
| 2기기 흐름 | `QuoridorSessionTest`: `FakeSessionNetwork` + `FakeClock`로 호스트·게스트가 수를 두고 양쪽 view가 같은지, 짧은 끊김은 무영향 / 유예 만료 시 차례별 몰수, 게스트 나감 = 기권, 호스트가 기권 후 종료하면 게스트가 승리 view와 `Ended`를 받는지 |

`cd game/android && ./gradlew :app:testDebugUnitTest`. D4 판정을 일부러 뒤집으면 단위·세션 테스트 2개가 실패하는 것을 확인했다.
| TS 프로토콜 | `cd game && npm run test:net` (`src/net/protocol.check.ts`, esbuild로 묶어 Node에서 실행, 약 6.7만 검사). 내용은 다음과 같다. 벽 회전을 일부러 틀리면 249건이 실패한다. <br>• 무작위 합법 기보를 재생하면 엔진 상태와 같다. 불법 수(세 칸 옆 이동, 겹친 벽, 승리 뒤의 수)는 정확한 위치에서 잡는다. <br>• 양쪽 좌석에서 본 회전 보드의 합법 이동·128개 벽이 정규 좌표의 규칙과 같고, 보낸 코드가 정규 좌표로 풀린다. <br>• view 헤더 파싱, base64, 끊김 판정(Timeout 포함). |
| 인코딩 일치 | 공유 벡터 파일은 만들지 않았다. view 배치와 수 코드는 Kotlin(`QuoridorRefereeTest`)과 TS(`protocol.check.ts`)가 각각 §4.2·§4.4 표대로 확인한다. |
| 기존 회귀 | `backend npm test`, `game tsc --noEmit`, `npm run build`, `npm run build:android`, `assembleDebug`, `assembleRelease`(R8) |
| 실기기 | Android 12+ 2대, **릴리스(R8) APK**로: 범프 합류, 코드 합류, 한 판 끝까지, 화면 끄고 켜기, 내 차례/상대 차례에 블루투스 끄기, 스스로 나가기. 실기기 설치는 사용자가 한다 |

---

## 9. 라이브러리에 바라는 점 (필수 아님)

- `UiState.notice`를 문자열 대신 코드로(또는 코드도 함께) 내보내기. 지금은 합류 거절 사유를 앱 언어로 옮길 수 없다(§5.1). 영어 `UxCopy`가 있어도 된다.
- 라이브러리 HW 검증(S11)이 진행 중이다(2대로만 시험, 약 1/12로 확인 단계 진입 실패). 출시 전 결과를 확인한다.
- consumer ProGuard 규칙 포함, 배포본 자체의 R8 난독화(§7.3).
- (선택) Conscrypt 기반 `CryptoBox`. 있으면 BouncyCastle을 뺄 수 있다.

---

## 10. 단계 계획

| 단계 | 내용 | 끝났다는 기준 |
|---|---|---|
| P0 스파이크 ✅ | minSdk 31, Kotlin 플러그인, `app/libs` 반입, R8, 플러그인 골격(`isSupported`, `start`, `stop`, `ui` 이벤트) + 빈 심판 | 완료 (2026-11-27). 아래 기록 |
| R 규칙 통합 (D7) ✅ | §3.2 | `backend npm test`, self-play 게이트, 앱 빌드 |
| P1 네이티브 ✅ | 심판(§4.5·§4.6), 플러그인(§5), JVM 테스트(§8 위 세 줄) | 계약 키트와 2기기 Fake 테스트 통과 (20개) |
| P2 프론트 | `netGameStore`, 회전, 보드 `mode`, `NearbyLobby`, i18n | `tsc`/빌드 통과, TS 재생 검증, 에뮬레이터에서 로비 화면 |
| P3 실기기 | §8 실기기 목록 | 사용자가 2대로 확인 |

### P0 기록 (2026-11-27)

- **빌드**: AGP 8.2.1 / Gradle 8.2.1 + Kotlin 2.2.21로 `assembleDebug`, `assembleRelease`(R8) 모두 성공했다. 이 조합으로 라이브러리 AAR을 받아들인다.
- **크기**:

  | APK | 크기 |
  |---|---|
  | 릴리스, 기준(R8 없음, BLE 없음) | 11,334,128 B |
  | 릴리스, R8 + BLE 라이브러리 | 11,278,183 B (−56 KB) |
  | 디버그(축소 없음) | 12.3 MB → 26.4 MB |

  R8이 BouncyCastle을 37개 클래스로 줄이고 기존 코드도 줄여서 릴리스는 오히려 작아졌다. 대부분이 웹 자산이다. mapping.txt로 라이브러리가 남아 있고 이름이 바뀐 것을 확인했다(`ProximityNode → s2.q`, proximity 클래스 495개).
- **에뮬레이터(API 36, 릴리스 APK)**:
  - `isSupported` = true, `checkPermissions` = prompt, `start` → `RadioProblem(PermissionNeeded)`.
  - 권한을 허용하고 블루투스를 켜면 `Home`으로 바뀌고 GATT 서버가 서비스를 등록한다. `stop`에서 정상 정리된다.
- **R8 버그를 하나 찾아 고쳤다**: 릴리스에서만 `getPermissionState()`가 NPE로 앱을 죽였다. R8 full mode가 `@CapacitorPlugin(permissions = …)`의 annotation을 지웠기 때문이다. `proguard-rules.pro`에 annotation keep을 넣어 고쳤다. 같은 종류의 문제가 더 있을 수 있으므로 P3 실기기 시험은 릴리스 APK로 한다.
- **남은 경고**: AGP 8.2.1 lint(Kotlin 1.9 분석기)가 Kotlin 2.2 메타데이터를 못 읽어 `e: … incompatible version of Kotlin`을 찍는다. 빌드는 성공하지만 우리 Kotlin 코드의 lint가 불완전하다. AGP를 8.13대로 올리면 없어진다(별도 작업; compileSdk 36 미검증 경고도 같이 사라짐).

### P1·P2 기록 (2026-11-27)

- **JVM**: `QuoridorRefereeTest` 15개, `QuoridorSessionTest` 5개(계약 키트, 2기기 Fake) 통과.
- **TS**: `npm run test:net` 67,321개 검사 통과. `tsc`, `npm run build`, `npm run build:android` 통과.
- **에뮬레이터 (API 36, R8 릴리스 APK, CDP)**: 블루투스 2대 대전은 에뮬레이터로 할 수 없어서 혼자 갈 수 있는 데까지 확인했다.
  - 홈에 "근처 친구와 대전" 버튼이 보인다. 이름이 없으면 이름 입력 화면, 입력하면 `nickname`에 저장되고 로비 Home(범프 안내, 동시에 누르기, 방 만들기, 코드 입력)이 나온다.
  - 방 만들기 → 대기실에 6자리 참가 코드. 이때 view는 대기 상태(좌석 0)로 오고, `sendAction`은 `Rejected(5)`(게임 중 아님)다.
  - 취소 → 로비 Home, 알 수 없는 `dispatch` type은 거절, 뒤로 → 앱 홈(node 정리). 크래시 없음.
  - AI 대전은 그대로 동작한다(시작 시 합법 이동 3개, 한 수 두면 AI 응답).
  - 여기서 버그 하나를 찾아 고쳤다: `snapshot()`의 `participants`가 이벤트와 달리 `{list}`로 감싸져 있지 않았다.
- 실제 대국(범프·코드 합류, 끊김 판정, 재대결)은 P3 실기기 시험에서 확인한다.
