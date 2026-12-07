# 아키텍처

정적·무빌드 웹 앱입니다. 앱 셸(`js/`, `styles/`, `index.html`)은 게임을 몰라도 되고, 각 게임(`games/<id>/`)은 폴더 안에서 완결됩니다.

## 1. 로딩 순서

1. `index.html`이 공통 스타일(`tokens → base → lobby → shell → components → setup`)과 `js/app.js`를 불러옵니다.
2. `js/shell/registry.js`가 `games/registry.js`의 `GAME_IDS`를 읽고, 각 폴더의 `manifest.js`(import)와 `style.css`(`<link>` 삽입)를 병렬로 로드합니다. 한 게임이 실패해도 나머지 로비는 뜹니다.
3. `js/shell/lobby.js`가 manifest로 게임 카드를 만듭니다.
4. 카드의 시작하기를 누르면 `js/shell/runner.js`가 `games/<id>/index.js`를 **그때** `import()`해 `mount()`합니다.

`games/<id>/index.html`은 같은 `runner`를 `js/standalone.js`로 단독 실행합니다(로비 없음, 상단바는 전체화면·로비 링크만 남긴 얇은 띠).

## 2. 셸 모듈

| 모듈 | 역할 |
| --- | --- |
| `app.js` | 부트스트랩, `?seed=&game=&mode=` ↔ 주소창, 브라우저 뒤로가기 = 로비 복귀 |
| `shell/registry.js` | 게임 발견·로딩. 각 게임의 `modeLabel`로 요청 모드를 검증하고 유효하지 않으면 기본 모드를 선택 |
| `shell/runner.js` | `ctx` 생성, mount/unmount, 3·2·1 카운트다운, 일시정지 커튼, 결과 팝업 |
| `shell/game-view.js` | 공통 상단바와 `레이아웃 숨기기`, 나가기 확인 |
| `shell/lobby.js` | 히어로·프로필/룸 시드 폼·카드 목록 |
| `shell/room.js` | 룸 시드 저장소(변경 구독) |
| `shell/screen-mode.js` | `[data-fullscreen-toggle]` 버튼 전체화면 ↔ 축소하기 (미지원 브라우저에서는 숨김) |
| `shell/sound.js`, `host-modals.js`, `result-modal.js` | 음소거, QR·MC 가이드, 결과 팝업 |

공통 상단바에는 **타이머·점수·진행도가 없습니다.** 그 값은 각 게임의 화면에 있습니다.

## 3. 게임 폴더 계약

```
games/<id>/
  manifest.js   export default { title, accent, tag, players, timeHint, summary,
                                 defaultMode, modeLabel(modeId) → string('' = 잘못된 id), cardArt, popular? }
  index.js      export function mount(container, ctx) → { unmount(), idle? }
  style.css     .game-<id> 스코프, @keyframes 접두사, 로비 카드 그림(.game-card__…-art)
  index.html    단독 실행 페이지 (body[data-game="<id>"])
```

- `id`는 폴더 이름이며 URL(`?game=<id>`)과 RNG 시드 문자열에 쓰입니다.
- `idle: true`를 돌려주면 난이도 선택·그림 선택 같은 **선택 화면**으로 취급되어 카운트다운·일시정지·나가기 확인이 없습니다.
- `unmount()`는 이벤트 리스너·타이머·rAF를 정리합니다. 스테이지 비우기는 실행기가 합니다.
- 모드 id는 `settings.js`가 `js/core/mode-codec.js`로 인코딩/파싱합니다. 공유 링크가 같은 문제를 재현하도록 **커스텀 값도 id에 담습니다**(`setup` · `<프리셋>` · `<프리셋>-party` · `custom-<필드 순서대로 정수>`).
- 함께하기에서 비활성인 설정이 있는 게임은 매니페스트의 `canonicalMode(modeId)`로 기존 링크를 정규화합니다. 주소와 문제 생성에 같은 모드 ID를 사용합니다.

### `ctx`

| 필드 | 설명 |
| --- | --- |
| `seed`, `mode`, `player`, `rng` | 룸 시드 · 현재 모드 id · `{ nickname, team }` · 룸 시드, 게임 id, 모드 id를 `::`로 연결한 문자열에서 생성한 난수 생성기 |
| `previousMode` | 결과 화면에서 난이도를 변경할 때 직전 플레이 방식을 복원하는 데 사용하는 모드 ID |
| `onPause(fn)` | `fn(paused: boolean)`. 일시정지 버튼·탭 이탈·시작 카운트다운(게임은 mount 직후 `paused=true`를 받고 `Go!`에서 `false`를 받음). 해제 함수 반환 |
| `completeGame({ score, timeMs, cleared, ranked?, modeLabel?, details?, resultDelayMs? })` | 승패 확정 시 호출합니다. `ranked: false`인 다같이 진행은 점수·최고 기록 표시와 기록 저장을 생략합니다. 마지막 애니메이션을 보여줄 때는 `resultDelayMs`로 결과 팝업만 늦춥니다. 화면을 떠나면 예약한 팝업이 취소됩니다. `details`는 `{ value }` 칩 최대 4개입니다. |
| `switchMode(mode)` | 같은 게임을 다른 모드로 다시 시작(선택 화면 → 본게임) |
| `exitToHub()` | 로비로 |
| `audio`, `ui`, `storage` | `core/audio.js`, `core/ui.js`(토스트 등), `core/storage.js`(`getPref/setPref`) |

게임이 사용하는 시간은 게임 자신의 시계(`requestAnimationFrame` 누적, 일시정지 중 정지)여야 합니다. 프레임 간격은 120ms로 잘라 탭 복귀 때 시간이 한꺼번에 줄지 않게 합니다.

## 4. 공통 코드(`js/core`)

| 모듈 | 내용 |
| --- | --- |
| `seed.js` | `createRng`(FNV-1a 해시 + Mulberry32), `shuffleSeeded`, `pickSeeded`, `pickDispersed` |
| `clock.js` | `frameDeltaMs`는 프레임 간격을 0~120ms로 제한한다. `bindClock`과 `bindScore`는 표시할 값이 바뀔 때만 DOM을 갱신한다. |
| `mode-codec.js` | 설정형 게임의 모드 id 코덱(`matchPreset`·`modeId`·`parse`·`label`). 게임은 필드·프리셋만 선언 |
| `setup-screen.js` | 프리셋 카드 + 스테퍼 + (선택) 혼자/다같이 스위치 + 시작 버튼. 고른 값은 브라우저에 저장해 복원하고, 처음에는 EASY. 세부 설정을 바꾸면 CUSTOM(기본값은 EASY와 동일). 게임이 프리셋·필드·모드 코덱을 넘김. `styles/setup.css`와 한 쌍 |
| `rules.js` | 공정성 상수: 오답 후 입력 잠금 `WRONG_INPUT_COOLDOWN_MS`, 터치 여유 `TOUCH_HIT_SLOP` |
| `storage.js` | 프로필, 최고 기록, 시드 이력, 음소거, 게임별 선호값(메모리 폴백 포함) |
| `ui.js`, `qr.js`, `audio.js`, `dom.js` | 토스트·컨페티·모달, QR 인코더, 효과음 합성, `escapeHtml` |

## 5. 스타일

`styles/`는 `tokens`(CSS 변수) → `base`(리셋·버튼) → `lobby` → `shell`(게임 화면 틀) → `components`(모달·결과·토스트·타이머/점수) → `setup`(난이도 선택) 순서입니다. 게임 폴더의 `style.css`에서 플레이 화면은 `.game-<id>`, 로비 카드 그림은 해당 카드 아트 클래스 아래로 한정합니다.

- 라이트 아케이드 톤. hover/focus 시각 효과는 추가하지 않습니다.
- 상세 용어·파일·네이밍 규칙은 [`docs/conventions.md`](./conventions.md)를 따릅니다.
- **난이도·플레이 방식 선택 화면 통일**:
  - 모든 게임의 시작 전 설정 화면은 반드시 `js/core/setup-screen.js`(`mountSetupScreen`)와 `styles/setup.css`(`.game-root.setup`)를 사용합니다. 게임별로 독자적인 난이도/모드 선택 UI를 만들지 않습니다.
  - 기본 난이도 프리셋에는 최소한 **`EASY`(쉬움), `MEDIUM`(보통), `HARD`(어려움)**(`id: 'easy' | 'medium' | 'hard'`)이 포함되어야 합니다(필요 시 `EXTREME`, `INSANE` 확장 가능). `CUSTOM` 카드는 설정 화면이 자동으로 추가합니다.
  - 혼자하기·다같이 모드를 모두 지원하는 게임(`players: 'both'`)은 `setup-screen.js`의 `playSwitch` 옵션(`.setup-playmode` 2열 라디오 스위치)으로 플레이 방식을 선택합니다.
- 결과 팝업(`js/shell/result-modal.js`, `styles/components.css`):
  - 모든 게임은 종료 시 반드시 `ctx.completeGame(...)`을 호출해 공통 결과 팝업을 사용합니다. 게임별로 자체 결과 화면을 만들거나 `.result-*` 레이아웃·버튼 패딩/여백을 임의로 오버라이드하지 않습니다.
  - 결과 팝업 버튼(`로비`·`난이도 변경`·`재도전`)은 동일한 크기·패딩·여백의 가로 한 줄 배치(초소형 모바일 제외)를 유지합니다.
- `--hud-height`는 `.game-view`에서 정의되고(`레이아웃 숨기기` 시 36px) 16:9 프레임 계산과 카운트다운·일시정지 오버레이가 사용합니다.

## 6. 검증

저장소 루트에서 `npm test --prefix tools/e2e`를 실행하면 다음 검사를 수행합니다.

- `verify-balance.mjs`는 난이도별 설정, 시드로 만든 라운드와 정답 판정을 검사합니다.
- `verify-spot-sets.mjs`는 틀린그림찾기 원본의 영역 비중복, 이미지 쌍별 차이 수, 영역 안팎의 픽셀 차이를 검사합니다.
- `play.mjs`는 로비·단독 진입, 게임별 플레이와 결과, 화면 도구, 등록된 게임과 실제 폴더의 일치를 브라우저에서 검사합니다. 이 과정에서 `regressions.mjs`가 키보드 입력, 기록 저장, 브라우저 이동, 이미지 재시도와 정지 중 힌트를 확인합니다.
