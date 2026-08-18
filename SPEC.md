# 불멸의 바다: 이순신 — 모듈 계약 명세 (SPEC)

임진왜란 해전 싱글플레이 스토리 게임. Vite + Three.js(^0.180), 순수 ES 모듈 JavaScript(타입스크립트 아님).
언어: 게임 내 모든 텍스트는 한국어.

## 전역 규칙

- Three.js는 `import * as THREE from 'three'` 로만 사용한다. 예제 애드온이 필요하면 `three/addons/...` 경로 사용.
- 외부 네트워크 리소스(CDN, 폰트, 이미지) 금지. 모든 시각 요소는 코드로 생성(프로시저럴 지오메트리, CSS, 인라인 SVG data URI 허용).
- 단위: 미터. 좌표계: Y-up, 함선의 전방은 로컬 +Z. heading(라디안)은 +Z가 세계 -Z를 향할 때 0이 아니라, **세계 기준: heading=0 → 전방이 세계 +Z, heading 증가 → 반시계(위에서 볼 때)**. `group.rotation.y = heading`.
- 성능 목표: 데스크톱 60fps. 지오메트리는 low-poly 스타일이되 실루엣 디테일은 풍부하게. draw call 아끼기(merge 가능하면 merge).
- 각 모듈은 아래 시그니처를 정확히 export 해야 한다. 시그니처 변경 금지. 내부 구현은 자유.
- 파일 상단 주석/문서 최소화. 코드는 자기설명적으로.

## 파일 소유권 (다른 모듈 파일을 수정하지 말 것)

| 파일 | 소유 |
| --- | --- |
| src/main.js, src/battle/battle.js, src/core/*, src/ships/ship.js | 통합 담당(작성 완료됨, 참고만) |
| src/world/ocean.js, src/world/environment.js | 월드 에이전트 |
| src/ships/shipFactory.js | 함선 에이전트 |
| src/combat/combat.js, src/combat/effects.js, src/combat/enemyAI.js | 전투 에이전트 |
| src/story/campaign.js, src/story/dialogue.js | 스토리 에이전트 |
| src/ui/hud.js, src/ui/menus.js, src/ui/style.css | UI 에이전트 |
| src/audio/audio.js | 오디오 에이전트 |
| tools/make_concepts.py, tools/forge_assets.mjs | 파이프라인 에이전트 |

## core (참고용 — 이미 작성됨)

`src/core/events.js`:
```js
export const bus; // EventTarget
export function emit(name, detail);
export function on(name, fn);  // returns unsubscribe fn
```

`src/core/input.js`:
```js
export const input; // singleton
// input.keys: Set<string> (e.code), input.mouse: {x, y, ndc: THREE.Vector2, down, rightDown}
// input.axis('turn') → -1..1 (A/D or ←/→), input.axis('sail') → -1..1 (W/S or ↑/↓)
// input.pressed(code) → true once per keydown (edge trigger, consumed on read)
```

`src/core/assets.js`:
```js
export const assets;
// await assets.init() — loads /assets/models/generated/manifest.json if present
// assets.getShipMesh(type) → THREE.Group (cloned). GLB override if manifest entry source==='trellis2', else shipFactory.buildShipMesh(type)
```

`src/ships/ship.js` (참고 — Ship 엔티티, 이미 작성됨):
```js
export class Ship {
  // constructor(scene, ocean, type, { faction: 'joseon'|'wae', name, hp, ai })
  // .group (THREE.Group), .pos (Vector3 참조), .heading, .speed, .sailLevel (0|1|2)
  // .hp, .maxHp, .dead, .faction, .type, .name, .sinkT
  // .steer(-1..1), .setSail(0|1|2), .update(dt, t), .applyDamage(n, worldPoint?)
  // .forward → THREE.Vector3 (수평 전방), .side(sign) → 우현(+1)/좌현(-1) 방향벡터
  // .cannons = { left:{count, ready:0..1}, right:{...}, bow:{...} } — CombatSystem이 관리
  // userData 규약: ship.group.userData.ship === ship
}
```

## 월드 에이전트

`src/world/ocean.js`:
```js
export class Ocean {
  constructor(scene, opts = {}); // opts: {size=4000, color, stormLevel=0}
  update(t, dt, cameraPos);
  getHeightAt(x, z, t);       // 파도 높이(미터). CPU에서 셰이더와 같은 파형 계산(Gerstner 3~5개 합)
  setStormLevel(v);           // 0 잔잔 ~ 1 폭풍. 파고/속도 연속 변화
  setCurrent(x, z);           // 해류 벡터(m/s). 명량 울돌목용 (예: 4 m/s)
  currentAt(x, z);            // THREE.Vector2 — 위치별 해류 (기본: 전역 current 반환)
}
```
요구: 카메라 주변을 따라다니는 대형 평면 + 커스텀 ShaderMaterial. Gerstner 파도(정점 변위), 프레넬 기반 색(깊은 남색→하늘 반사), 스펙큘러 태양 하이라이트, 거리 페이드. 폭풍 시 파고·화이트캡 증가. uniform으로 태양 방향을 받을 것: `ocean.setSunDirection(vec3)` 도 export 시그니처에 추가.

`src/world/environment.js`:
```js
export class Environment {
  constructor(scene, renderer);
  setPreset(name); // 'dawn'|'day'|'sunset'|'dusk'|'night'|'storm' — 하늘색, 태양 위치/색, 안개, 조명 전환
  update(t, dt, cameraPos);
  addIslands(list); // [{x,z,r,h}] — 프로시저럴 바위섬+능선, 약간의 초목 색
  get sunDirection(); // THREE.Vector3 (normalized, 셰이더용)
}
```
요구: 하늘은 대형 구 + 그라디언트 셰이더(수평선 밝음), 태양 원반/글로우, 밤에는 별. DirectionalLight(그림자 캐스케이드 불필요, 2048 섀도맵 1개, 카메라 따라다니는 shadow box), HemisphereLight. 안개는 `scene.fog` (프리셋별 색/거리). 섬은 시드 기반 변형된 콘/능선 지오메트리 + 버텍스 컬러.

## 함선 에이전트

`src/ships/shipFactory.js`:
```js
export const SHIP_SPECS = {
  panokseon:  { length: 32, beam: 9,  maxSpeed: 6,  turnRate: 0.28, hp: 400, cannons: { left: 6, right: 6, bow: 2 }, label: '판옥선' },
  geobukseon: { length: 26, beam: 9,  maxSpeed: 5.5,turnRate: 0.30, hp: 550, cannons: { left: 6, right: 6, bow: 1 }, label: '거북선', ram: true },
  sekibune:   { length: 20, beam: 5,  maxSpeed: 7,  turnRate: 0.40, hp: 120, cannons: { left: 1, right: 1, bow: 0 }, label: '세키부네' },
  atakebune:  { length: 30, beam: 8,  maxSpeed: 5,  turnRate: 0.22, hp: 320, cannons: { left: 3, right: 3, bow: 1 }, label: '아타케부네' },
  kobaya:     { length: 12, beam: 3,  maxSpeed: 8.5,turnRate: 0.55, hp: 50,  cannons: { left: 0, right: 0, bow: 0 }, label: '고바야' },
};
export function buildShipMesh(type); // → THREE.Group
```
그룹 규약:
- 원점 = 흘수선 중앙. +Z 전방. 흘수선 아래 선체도 약간(1~2m) 포함.
- `group.userData = { type, cannonPoints, sailPivots, flagMeshes, deckY }`
  - `cannonPoints`: `[{ pos: THREE.Vector3(로컬), side: 'left'|'right'|'bow' }]` — SHIP_SPECS의 문수와 일치
  - `sailPivots`: 돛 회전용 THREE.Object3D 배열(없으면 빈 배열)
- 스타일: 스타일라이즈드 low-poly + 풍부한 실루엣. 판옥선: 2층 구조, 장대(누각), 방패판 난간, 2개 돛(사각 한선 돛), 노. 거북선: 둥근 철갑 지붕 + 육각 패턴 + 철침, 용머리(입에서 연기 포인트), 꼬리, 노. 세키부네/아타케부네: 일본식 선형, 아타케부네는 상자형 성곽(하얀 벽 + 검은 목재), 세일은 흰 사각돛(일장 문양 없이 무지). 색: 조선 함선은 짙은 목재+적색 포인트+청색 깃발, 왜선은 밝은 목재+흰 돛+적색 깃발.
- 깃발: 조선 '帥' 느낌의 파란 깃발 / 왜선 붉은 깃발 — 단색 평면 + 간단한 문양(CanvasTexture 허용).
- 재질: MeshStandardMaterial 계열, flatShading 위주, castShadow/receiveShadow 켜기(작은 부품 제외).
- 정점 예산: 함선당 약 3만 이하.

## 전투 에이전트

`src/combat/effects.js`:
```js
export class Effects {
  constructor(scene);
  update(dt);
  cannonBlast(pos, dir);        // 포구 화염+연기
  splash(pos, scale=1);         // 물기둥
  hitWood(pos);                 // 목재 파편
  explosion(pos, scale=1);      // 화염 폭발(침몰 시 등)
  fireOnShip(ship);             // 함선 화재(불+연기 지속). ship.dead 시 자동 중단
  smokeTrail(pos);              // 용머리 연기 등
  wakeFor(ship);                // 항적 거품(속도 비례) — 매 프레임 호출 아니라 등록형
}
```
요구: THREE.Points 기반 파티클 풀(총 수천 파티클 재사용). additive/알파 혼합. 텍스처는 CanvasTexture로 생성한 soft circle.

`src/combat/combat.js`:
```js
export class CombatSystem {
  constructor(scene, ocean, effects, audio);
  registerShip(ship); unregisterShip(ship);
  get ships(); // 등록된 생존 함선 배열
  fireBroadside(ship, side, aimPoint?); // side: 'left'|'right'. 준비 안 되면 false 반환
  fireBow(ship, aimPoint?);
  canFire(ship, side);
  update(dt, t);
  onShipSunk = null; // (ship, killer?) 콜백
  ramCheck(ship, dt); // 거북선 충각: 충돌 시 상대에 큰 피해, 자신 소량
}
```
요구: 포탄은 인스턴스 메시 또는 소형 구 풀. 포물선 탄도(중력 9.8*2 게임감), 사거리 ~350m, 발사 시 약간의 산포. 명중 판정은 함선을 길이×폭×높이 OBB로 근사. 물에 닿으면 splash, 함선 명중 시 hitWood + 피해(포탄당 15~25). 재장전: 판옥선 6초, 왜선 8초(cannons[side].ready 0→1). HP 30% 이하 함선은 fireOnShip. 침몰: ship.applyDamage가 dead 전환 → onShipSunk 호출 → effects.explosion. 충돌(함선끼리): 간단한 원-원 밀어내기 + 속도 기반 충돌 피해(거북선 ram이면 상대 피해 ×4).

`src/combat/enemyAI.js`:
```js
export class EnemyAI {
  constructor(combat, ocean);
  attach(ship, profile); // 'boarder'(접근 후 들이받기 시도) | 'gunner'(측면 유지 포격) | 'flagship'(중거리 지휘) | 'runner'(도주)
  detach(ship);
  update(dt, t, playerShip);
  setAggression(v); // 0..1 전역 난이도
}
```
요구: 각 프로필은 steering behavior(seek/orbit/flee + 함선 물리 한계 준수: steer/setSail만 사용). boarder는 플레이어에 직진 접근(역사: 왜군 등선육박전술), gunner는 150~250m 측면 유지 후 fireBroadside. 아군끼리 회피(분리 조향). 지능적으로 보이도록 상태 전환에 히스테리시스.

## 스토리 에이전트

`src/story/campaign.js` — 데이터 전용 모듈:
```js
export const PROLOGUE; // DialogueLine[]
export const ENDING;   // DialogueLine[]
export const CAMPAIGN; // Mission[]
// DialogueLine = { speaker: 'narrator'|'yi'|'gwon'|'eo'|'won'|'king'|'ryu'|'song'|'wakizaka'|'kurushima'|'준사', text: string, mood?: 'calm'|'grim'|'resolve'|'fury' }
// Mission = {
//   id: 'okpo'|'hansan'|'myeongnyang'|'noryang',
//   title, subtitle, year,            // '옥포 해전', '첫 승전', '1592년 5월'
//   briefing: string[],               // 작전 브리핑 문단들
//   dialogueBefore: DialogueLine[], dialogueAfter: DialogueLine[],
//   diaryQuote: string,               // 난중일기 인용(출처 표기 포함)
//   playerShip: 'panokseon'|'geobukseon',
//   allies:  [{type, name, count}],
//   waves:   [{ delay, ships: [{type, profile, count}] , announce?: string }],
//   environment: { preset, stormLevel, islands: [{x,z,r,h}], current?: {x,z} },
//   special: null|'hakikjin'|'current_shift'|'night_finale',
//   objectives: { main: string, sub?: string },
//   defeatText: string, victoryText: string,
// }
```
역사 고증 요구: 4개 해전(옥포 1592.5, 한산도 1592.7, 명량 1597.9, 노량 1598.11). 명량은 판옥선 13척 vs 왜선 133척(게임에선 웨이브로 표현, 울돌목 조류 `current` + 전투 중 조류 반전 `current_shift`), 노량은 이순신 전사 엔딩(관음포, "戰方急 愼勿言我死" — "싸움이 급하니 내 죽음을 알리지 마라"). 한산도는 학익진 특수 명령. 대사는 절제된 사극 문체. 프롤로그는 1591년 전라좌수사 부임과 거북선 건조. 원균 갈등, 백의종군(명량 전 브리핑에서 서술) 포함. 각 미션 dialogueBefore 6~12줄, after 4~8줄. 총 분량 아끼지 말 것.

`src/story/dialogue.js`:
```js
export class DialogueUI {
  constructor(rootEl); // #dialogue-root
  play(lines) → Promise<void>; // 타자기 효과, Space/클릭으로 진행, 마지막 줄 후 resolve. Esc 스킵(전체)
  get active();
}
```
요구: 하단 대화 박스(사극 느낌 — 어두운 반투명 + 금색 테두리), 화자명 + 초상. 초상은 인라인 SVG로 화자별 스타일라이즈드 실루엣/문양(이순신: 두정갑+전립 실루엣, 선조: 익선관, 왜장: 카부토 등). 'narrator'는 초상 없이 전체 화면 중앙 자막 스타일. mood에 따라 테두리색 미세 변화.

## UI 에이전트

`src/ui/style.css` — 전체 UI 스타일. 폰트 스택: `'Noto Serif KR','Nanum Myeongjo','Batang',serif` 제목 / `'Noto Sans KR','Malgun Gothic',sans-serif` 본문(로컬 폰트만, @import 금지). 테마: 먹색 배경, 한지 질감 느낌(CSS 그라디언트), 금색(#c9a227)·진홍(#8b2a2a)·심청(#1f3a5f) 포인트. `#ui-root`는 pointer-events:none, 자식 패널만 auto.

`src/ui/menus.js`:
```js
export class Menus {
  constructor(rootEl, cb); // cb: {onNewGame, onContinue, onSelectMission(id), onStartBattle, onRetry, onNext, onToTitle, onResume}
  // 중요: this.cb = cb 로 공개 보관할 것 — main이 상황별로 cb.onStartBattle 등을 재할당한다.
  showLoading();           // 부팅 로딩 화면(로고+물결 애니메이션)
  showTitle(hasSave);      // 게임 로고(CSS 타이포), '새 항해' + hasSave면 '이어하기'. 배경은 투명(3D 바다가 비침)
  showMissionSelect(campaign, progress); // 세로 타임라인 형태, 잠금/완료 표시
  showBriefing(mission);   // 브리핑 패널(연/제목/문단/목표/난중일기 인용) + '출전' 버튼 → cb.onStartBattle
  showPause(); hidePause();
  showVictory(mission, stats); // stats: {sunk, time, hpLeft} + '다음' 버튼
  showDefeat(mission);     // '재도전'/'본진으로'
  showEnding();            // 노량 후 에필로그 화면(연표+헌사) → '처음으로'
  hideAll();
  fadeBlack(seconds) → Promise; fadeIn(seconds) → Promise; // 전환용 오버레이
}
```

`src/ui/hud.js`:
```js
export class HUD {
  constructor(rootEl);
  show(); hide();
  update(s); // s = { hp, maxHp, sail, speedKts, reload: {left, right, bow}, objective, enemiesLeft, alliesLeft,
             //       special: null|{name, ready, cd}, compass, minimap: {px, pz, heading, allies:[{x,z}], enemies:[{x,z}], range, current?} }
  banner(main, sub?, ms?);   // 중앙 배너(웨이브 알림, '한산도 대첩' 타이틀 카드 등)
  toast(text, ms?);          // 하단 작은 알림
  damageFlash(); hitMarker();
  showControls(list); // [{key:'W/S', label:'돛 조절'}...] 전투 시작 시 몇 초 표시
}
```
요구: 좌하 HP/돛 게이지, 우하 포 재장전 3게이지(좌현/우현/함수), 좌상 목표+적/아군 수, 우상 원형 미니맵(canvas, 플레이어 중심 회전 없음 north-up, 적=적색 점, 아군=청색, 조류 화살표), 중앙 상단 배너. 모든 요소 사극+수묵 테마, 얇은 금테.

## 오디오 에이전트

`src/audio/audio.js`:
```js
export const audio; // 싱글턴
// audio.init() — 첫 사용자 제스처에서 호출됨(이미 main이 호출)
// audio.play(name, {volume, pitch, pos?}) — 'cannon','cannon_far','hit','splash','explosion','ram','creak','sail','drum','click','banner'
// audio.startAmbience(level) — 0 잔잔~1 폭풍 (바람+파도 노이즈, 크로스페이드)
// audio.music(track) — 'title'|'story'|'battle'|'tense'|'victory'|'defeat'|'ending'|null(정지). 같은 트랙이면 무시, 전환은 크로스페이드
// audio.setStorm(v), audio.duck(sec)
```
요구: 전부 WebAudio 프로시저럴(샘플 파일 금지). cannon: 노이즈 버스트+저역 붐. 음악: 국악 느낌 — 평조/계면조 펜타토닉 스케일, 대금 느낌(사인+비브라토+브레스노이즈), 북(전고) 리듬, battle 트랙은 북+절박한 단조 선율. 루프는 Web Audio 스케줄러로 마디 단위 생성. 마스터 컴프레서/리버브(Convolver 대신 피드백 딜레이 허용).

## 파이프라인 에이전트 (LocalForge 연동)

`tools/make_concepts.py` — Python(PIL, LocalForge venv 사용: `C:\repos\Local-Forge-main\engine\.venv\Scripts\python.exe`):
- `tools/concepts/` 에 함선별 콘셉트 이미지 PNG 생성(1024×1024, 흰 배경 중앙 단일 오브젝트 — TRELLIS.2 입력 규격에 유리): panokseon, geobukseon, sekibune, atakebune, kobaya. 측면 뷰 스타일라이즈드 일러스트를 PIL 도형으로 정성껏(선체 곡선, 돛, 깃발, 거북선 지붕 철침 등).

`tools/forge_assets.mjs` — Node 스크립트:
- 환경변수 `LOCALFORGE_API`(기본 `http://127.0.0.1:8000`), `LOCALFORGE_API_TOKEN`(선택).
- `tools/concepts/*.png` 각각에 대해: `GET /health` 확인 → `POST /v1/generations` (multipart: image, quality=draft, Idempotency-Key=파일명+해시) → 상태 폴링(`GET /v1/generations/{id}`) → succeeded 시 `/output`(GLB)과 `/manifest` 다운로드 → `public/assets/models/generated/{name}.glb` + `{name}.manifest.json` 저장 → SHA-256 재계산해 헤더/manifest와 대조.
- 전체 결과를 `public/assets/models/generated/manifest.json`에 기록: `{ generatedAt, engineBackend, entries: { panokseon: {file, sha256, source: 'mock'|'trellis2', bytes}, ... } }`
- 429면 대기 후 재시도, 실패 항목은 기록하고 계속. 종료 코드 0/1 구분. 콘솔에 진행 로그(한국어).

## 통합(main) 상태 흐름 — 참고

TITLE → (새 항해) PROLOGUE 대사 → MISSION_SELECT → BRIEFING → BATTLE(dialogueBefore → 전투 → dialogueAfter) → VICTORY/다음 → ... → 노량 후 ENDING.
진행 저장: localStorage `leesunshin_save` = `{cleared: ['okpo',...]}`.

## 조작

- W/S: 돛 올리기/내리기(3단), A/D: 타. 마우스: 조준(화면 위치가 조준점), 좌클릭: 조준점 쪽 현측 일제사격, Q/E: 좌현/우현 강제 일제사격, Space: 함수포/충각 부스트(거북선), Shift: 특수(학익진 명령 등 미션별), Esc: 일시정지, C: 카메라 모드.
