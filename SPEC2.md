# SPEC2 — 3D 비주얼 고도화 명세

목표: 현재 "low-poly 프로토타입" 수준의 비주얼을 **AAA 지향(스타일라이즈드 리얼리즘)** 으로 끌어올린다.
성능 목표: RTX 3070 기준 1080p 60fps (동시 함선 ~20척, 그림자 켬).
SPEC.md의 기존 계약은 유지된다. 이 문서는 그 위에 얹는 v2 규약이다.

## 공통 규칙

- Three.js `^0.180`, `three/addons/*` 사용 가능(EffectComposer, BufferGeometryUtils, SimplexNoise 등). npm 패키지 추가 금지.
- 외부 리소스 금지 — 텍스처는 전부 CanvasTexture/DataTexture로 절차 생성. 노멀맵도 높이맵→노멀 변환으로 절차 생성 가능.
- 공유 자산(모듈 레벨 재질/지오메트리/텍스처)은 반드시 `obj.userData.shared = true` 표식(씬 dispose에서 보호됨).
- **좌표 규약(변경됨!)**: 함선 로컬 +Z 전방, **-X = 우현(right/starboard), +X = 좌현(left/port)**. cannonPoints의 side 라벨은 이 규약대로 직접 붙인다(ship.js에서 더 이상 스왑하지 않음).
- 검증 도구(필수 사용): 개발 서버(`http://localhost:5173`)가 떠 있다. **자기 결과를 반드시 스크린샷으로 확인**하고 다듬어라.
  - 함선: `node tools/shot.mjs viewer <type> --views=quarter,side,front,stern,top,detail --out=shots/<자기이름>` → `shots/<자기이름>/*.png` 를 Read로 열어 눈으로 확인. `--bg=studio`(회색 스튜디오) / `--preset=sunset|night` 옵션. `all` 로 5종 동시.
  - 전투 장면: `node tools/shot.mjs game --mission=okpo --sim=600 --extra --out=shots/<자기이름>` (명량은 `--mission=myeongnyang`: 협수로 섬, 노량은 야간).
  - 타이틀: `node tools/shot.mjs title --out=shots/<자기이름>`.
  - 출력 JSON의 stats(verts/meshes/drawCalls)로 예산 확인. 콘솔 에러도 같이 출력된다.
- 스크린샷을 보고 "AAA 게임 스크린샷과 비교해 무엇이 부족한가"를 최소 3회 반복 자문하며 개선하라. 한 번 만들고 끝내지 말 것.

---

## A. 함선 (가장 중요)

### 파일 구조 (신규)
| 파일 | 소유 | 내용 |
| --- | --- | --- |
| `src/ships/materials.js` | ship-core | 절차 텍스처(목재 널판/철/천/기와/회벽/밧줄) + 공유 재질 팔레트 `SHIP_MAT`, `makeWoodTexture()` 등 |
| `src/ships/hull.js` | ship-core | 선체 loft v2, 갑판, 공통 부품 빌더, `PartBag` |
| `src/ships/shipFactory.js` | ship-core | `SHIP_SPECS`(기존 수치 유지) + `buildShipMesh(type)` 디스패치 → joseon/wae |
| `src/ships/joseon.js` | ship-joseon | `buildPanokseon()`, `buildGeobukseon()` |
| `src/ships/wae.js` | ship-wae | `buildSekibune()`, `buildAtakebune()`, `buildKobaya()` |
| `src/ships/shipAnim.js` | ship-anim | `animateShip(ship, dt, t, wind)` — 돛 부풀기·깃발 펄럭임·노 젓기·포 반동 |

### 재질/텍스처 (materials.js)
- `makeWoodTexture({ hue, plankW, plankL, seed })` → `{ map, normalMap, roughnessMap }` (CanvasTexture 1024², RepeatWrapping). 널판 사이 이음새(어두운 홈), 나뭇결 노이즈, 못 자국, 색 변주. 노멀맵은 높이맵 소벨 필터로 생성.
- 천(돛): 직조 패턴 + 바느질 선 + 얼룩. 철(거북선 지붕): 리벳/판 이음새. 기와: 골 패턴. 회벽: 미세 노이즈. 밧줄: 나선 스트라이프.
- 재질은 MeshStandardMaterial(또는 MeshPhysicalMaterial 최소 사용). 모든 공유 재질에 `userData.shared=true`. 텍스처 lazy 생성(document 필요 시 ensure 함수).
- 팔레트: 조선(짙은 참나무 선체 + 적/청 단청 + 검은 철 + 금박 포인트), 왜(밝은 삼나무 + 흰 회벽 + 검은 옻칠 + 적색 깃발). AAA 느낌은 **채도를 낮추고 명암 대비·거칠기 변주**에서 나온다는 점 유의.

### 선체/부품 빌더 (hull.js)
- `buildHull(opts)`: 스테이션 24~32개 × 링 17~21점, 부드러운 곡률(캣멀롬 보간), 선수 스템/선미 트랜섬 옵션, 용골, 널판 UV(길이 방향 반복). `{ geo, st }` 반환(st = 스테이션 정보: t,z,hb,gunY,keelY 등 — 기존 규약 유지+확장 가능).
- `buildDeck(st, opts)`: 널판 UV, 캠버, 해치 구멍 옵션.
- 부품 헬퍼(각각 PartBag에 add): `addWales`, `addPlankLines`(선체 표면 얇은 띠), `addBulwark`(방패판/총안), `addRailing`(기둥+난간), `addStairs`, `addHatch`, `addCannon(bag, pos, side)`(포신+포가+바퀴), `addOar(...)`(피벗 반환), `addMast(...)`(돛대+가로 활대+로프), `addRigging(bag, from, to)`(얇은 원통 로프), `addSail(...)`(세분화 PlaneGeometry 8×12, 한선 돛은 대나무 활대 5~7개), `addFlag(...)`, `addCrew(bag, pos, pose)`(로우폴리 병사 ~80tri: 몸통·머리·팔·전립/투구), `addLantern`, `addAnchor`, `addRopeCoil`, `addBarrel`, `addShield`.
- `PartBag`: 재질별 병합 + 옵션 vertex color(AO 근사: 갑판 아래/모서리 어둡게 — `bakeFakeAO(geo, ...)` 선택 구현).

### 그룹 규약 (userData) — 필수
```js
group.userData = {
  type, deckY,
  cannonPoints: [{ pos: Vector3(로컬), side: 'left'|'right'|'bow' }],   // SHIP_SPECS.cannons 개수와 정확히 일치. 우현=-X!
  sails: [{ mesh, rest: Float32Array(원본 위치), w, h, kind: 'junk'|'square', pivot: Object3D }],  // rest는 로컬 좌표. mesh.geometry.attributes.position을 매 프레임 갱신 가능해야 함(비공유 지오메트리!)
  flags: [{ mesh, rest: Float32Array, dir: 1|-1 }],
  oars:  [{ pivot: Object3D, side: 'left'|'right', phase: number }],  // pivot은 뱃전 위치, 노는 pivot의 자식(회전으로 젓기)
  cannons: [{ pivot: Object3D, side }],   // 선택: 반동 애니메이션용
  smokePoint: Vector3|null,               // 거북선 용머리 입(연기 이펙트)
  bounds: { length, beam, height },
}
```
- 돛/깃발 지오메트리는 함선마다 clone된 고유 인스턴스(공유 금지 — 애니메이션이 정점을 바꾼다).
- 정점 예산: 판옥선/거북선/아타케부네 ≤ 45k, 세키부네 ≤ 20k, 고바야 ≤ 8k. 드로우콜 ≤ 22/함선.

### 각 함선 조형 목표
- **판옥선**: 평저·넓은 선폭·높은 건현. 2층 구조(하층 격군실 = 방패판, 상층 갑판 = 전투). 상갑판 중앙 장대(누각: 기둥·난간·팔작 기와지붕·단청 띠). 방패판에 총안+요철. 노 8쌍(피벗). 돛대 2(앞·주), 한선 사각 돛(대나무 활대 6개, 부풀림). 帥 깃발 + 삼각 오방기 몇 개. 포문 좌우 6·함수 2 — 포신이 밖으로 보이게. 갑판에 병사 8~12(활·창), 북, 등, 밧줄 사림, 닻(선수), 사다리, 상자. 선체 널판 텍스처+웨일(가로 띠 3줄)+못.
- **거북선**: 판옥선 하부 + 둥근 철갑 지붕(반원통+양끝 곡면, 철판 이음새 텍스처, 육각 귀갑 문양 은은히), 철침 80~120개(원뿔), 지붕 중앙 좁은 통로(십자 좁은 판), 용머리(입 벌림·이빨·눈·수염·뿔·비늘 링, 목은 곡선 세그먼트), 선미 거북 꼬리, 측면 포문 6×2 + 용머리 아래 포 1, 노 8쌍, 돛대 2(접이식 — 짧게), 깃발. smokePoint = 용머리 입.
- **세키부네**: 날렵한 V형 선체, 낮은 방패벽(총안), 함수 뾰족 스템, 흰 사각돛 1(가로 활대), 붉은 노보리 깃발 2, 노 10쌍(가늘고 길게), 갑판 위 왜병 6~8(투구·창·조총), 함수에 작은 누각/지휘대. 포 1×2.
- **아타케부네**: 큰 상자형 성곽(2층: 흰 회벽 패널 + 검은 목재 격자, 총안 슬릿, 지붕 기와/판자), 지휘 망루(야구라) 1개, 큰 사각돛 1(내려진 상태여도 됨), 노보리 깃발 다수(붉은/흰), 노 12쌍, 함수 포 1·현측 3×2, 갑판 병사 10+, 함수 장식(금박).
- **고바야**: 소형 쾌속정, 돛 없음, 노 6쌍, 방패벽 낮음, 병사 4, 깃발 1.

### 애니메이션 (shipAnim.js)
- `animateShip(ship, dt, t, wind)`: `ship.group.userData`의 sails/flags/oars/cannons 사용. 
  - 돛: 로컬 바람 = wind를 함선 로컬로 변환. 부풀기 = sailLevel(0~2)·바람 세기에 비례하는 곡면 변위(중앙 최대, 가장자리 0) + 잔물결(sin). sailLevel 0이면 접힘(y 스케일 0.15 + pivot 하강). 부드럽게 lerp.
  - 깃발: 고정변에서 자유변으로 갈수록 진폭 증가하는 진행파, 바람 방향 정렬(pivot y 회전).
  - 노: 속도가 있고 sailLevel<2이거나 speed>0.5일 때 젓기 사이클(pivot.rotation: 앞으로 밀기→들어올리기→복귀), 노마다 phase 오프셋 약간, 침몰 시 정지.
  - 포 반동: cannons[i].pivot에 recoilT를 두고 combat이 `ship.group.userData.cannons[k].recoil = 1` 세팅하면 뒤로 밀렸다가 복귀(선택 — combat 쪽 수정은 하지 말고 userData 필드만 읽어라).
- 성능: 정점 갱신은 돛/깃발만(함선당 수백 정점). `needsUpdate` + `computeVertexNormals` 는 돛만.

---

## B. 지형/하늘/날씨

| 파일 | 소유 |
| --- | --- |
| `src/world/terrain.js` (신규) | terrain |
| `src/world/environment.js` | sky |

### terrain.js
```js
export class Terrain {
  constructor(scene, opts = {});     // opts.seed
  build(islands);                    // [{x,z,r,h}] → 그룹 생성/추가. 여러 번 호출 가능(누적)
  heightAt(x, z);                    // 지형 높이(없으면 -Infinity) — 선택
  dispose();
}
```
- 섬: 극좌표 그리드(각 128 × 반경 40)에 fbm(SimplexNoise from three/addons/math/SimplexNoise.js) 변위. 실루엣: 다중 봉우리(2~3 lobes), 능선, 절벽(경사 급한 곳은 반경 방향으로 밀어 오버행 느낌 X, 대신 계단식 암반), 해안은 완만한 모래턱(y 0~1.5)과 바위. 흘수선 아래 -25m까지.
- 버텍스 컬러: 높이·경사 기반 — 모래(해안) → 초지 → 소나무 숲(짙은 청록) → 암반(회갈) → 정상 바위. 색 변주 노이즈. flatShading 아님(부드러운 노멀) + 약간의 슬로프 하이라이트.
- 식생: `InstancedMesh` 소나무(줄기+2~3단 원뿔) 섬 크기에 비례해 수백~수천 그루, 경사 완만·중간 고도에 배치, 크기·회전 변주. 바위 InstancedMesh(해안). castShadow.
- 원경: 4000m 링에 저폴리 산 실루엣(안개색으로 흐려짐, 그림자 X) — 한려수도의 겹겹이 섬 느낌.
- 검증: `node tools/shot.mjs game --mission=okpo --sim=300` / `--mission=myeongnyang`.

### environment.js (sky)
- 기존 API 유지(setPreset/update/addIslands/sunDirection). `addIslands`는 `new Terrain(scene)` 에 위임(this.terrain).
- 하늘: 대기 산란 근사(레일리·미 — 태양 방향으로 밝아지는 aureole, 수평선 헤이즈, 프리셋별 파라미터), 태양 원반, **구름층**(고도 800m 대형 평면 2겹, fbm 알파, 느린 스크롤, 태양 반대편은 어둡게 — 또는 하늘 돔 셰이더 안에서 구름 fbm), 밤: 별(밝기 변주·은하수 띠), 달(원반+글로우, 노량).
- 날씨: `setWeather({ storm })` — storm>0.4면 비(Points 스트릭, 카메라 따라다님) + 간헐 번개(하늘 플래시 + DirectionalLight 순간 강도), 구름 짙어짐.
- 태양 화면 위치용: `get sunWorldPosition()` (카메라 기준 먼 위치 Vector3) 제공 → postfx 갓레이가 사용.
- 노출: `get skyColors()` → `{ zenith: Color, horizon: Color, sun: Color }` (ocean.setSky가 읽음).
- 검증: title/game 스크린샷 프리셋별(sunset/day/dawn/night).

---

## C. 바다 v2 (`src/world/ocean.js`, 소유 ocean)
- 기존 API 및 **WAVE_DEFS/getHeightAt 파형 정합**은 절대 유지.
- 신규 API: `setIslands(list)` (최대 16개 uniform 배열: x,z,r) → 해안 근처 **거품 띠**(해안선 따라 노이즈 있는 백색), **얕은 물 색**(청록으로 전이), 파고 감쇠. `setSky(environment)` → environment.skyColors로 반사 하늘색을 **반사 벡터 기준 그라디언트**로 계산(균일색 X).
- 디테일: 2옥타브 절차 노멀(스크롤 방향 다르게), 거리 페이드. 태양 글리터: 태양 방향으로 길게 늘어진 하이라이트(anisotropic 근사) + 미세 스파클(노이즈로 깜빡임).
- 파도 마루 SSS 유지·강화, 프레넬 반사 vs 굴절색 비율 정교화, 원거리 안개 정합.
- 폭풍: 화이트캡 대폭 증가 + 스프레이 느낌.
- 검증: title(sunset), game okpo(day), game noryang(night) 스크린샷.

---

## D. 포스트프로세싱 (`src/world/postfx.js`, 소유 postfx)
```js
export class PostFX {
  constructor(renderer);
  setScene(scene, camera);   // 매 프레임 호출될 수 있음(같으면 무시)
  setPreset(name);           // 프리셋별 컬러 그레이딩 파라미터
  setSunDirection(v3);
  setEnvironment(env);       // env.sunWorldPosition 사용(갓레이)
  resize(w, h);
  render(dt);                // 여기서 실제 렌더
  dispose();
  enabled = true;            // false면 renderer.render 직접
}
```
- EffectComposer(three/addons/postprocessing/*): 렌더타깃은 `samples: 4`(MSAA) + HalfFloat.
- 패스: RenderPass → GodRays(태양 화면 좌표 기준 방사 블러: 다운샘플 밝기 마스크 → 방사 블러 → additive, 태양이 화면 밖/뒤면 0) → UnrealBloomPass(threshold ~0.85, strength 0.35~0.5, radius 0.55) → 컬러 그레이딩 패스(프리셋별 lift/gamma/gain 또는 split-toning, 채도, 콘트라스트, 비네트, 필름 그레인 미세, 가장자리 색수차 미세) → SMAA 또는 FXAA(MSAA 있으면 생략 가능). OutputPass로 톤매핑/색공간 마무리(renderer.toneMapping 사용).
- 프리셋 감성: dawn(차가운 청회 + 주황 하이라이트), day(맑고 약간 채도↑), sunset(따뜻한 금빛, 강한 갓레이), dusk(보라·남색), night(청록 틴트, 어두운 비네트, 달빛), storm(탈채도, 콘트라스트↑).
- 성능: 갓레이/블룸은 1/2 해상도.
- 검증: `node tools/shot.mjs title` 및 game(okpo/noryang). 통합은 main.js가 이미 `postfx.setScene/render/resize/setPreset/setSunDirection/setEnvironment`를 호출하고 있다(그대로 동작해야 함).

---

## E. 이펙트 v2 (`src/combat/effects.js`, 소유 effects)
- 기존 API 전부 유지(cannonBlast/splash/hitWood/explosion/fireOnShip/smokeTrail/wakeFor/ballTrail/update). 내부를 고도화:
  - **연기**: 파티클 셰이더에서 스프라이트를 구 노멀로 간주해 태양 방향 라이팅(밝은 면/어두운 면) + 회전 + 크기 성장 + 알파 감쇠. 포연은 크고 느리게 퍼지며 바람에 흘러감.
  - **포구 화염**: 짧은 스타 스프라이트 + PointLight 플래시(0.1s) + 불꽃 파편.
  - **물기둥**: 원뿔형 파티클 분출 + 낙하 + 수면 링 + 거품 잔류.
  - **목재 파편**: InstancedMesh 나무 조각(회전·중력·수면에 떠서 잠시 부유 후 사라짐).
  - **화재**: 불꽃 파티클(additive, 위로 가속) + 검은 연기 + 불씨(작은 밝은 점) + 함선에 붙는 PointLight 깜빡임(풀 관리).
  - **폭발**: 섬광 + 화구 + 파편 + 연기 기둥 + 수면 충격 링.
  - **항적**: 파티클 대신 **리본 메시**(선미에서 뒤로 이어지는 quad strip, 폭 확장·알파 감쇠·거품 텍스처) + 선수 물보라 파티클. 속도 비례.
  - **침몰**: 기포 + 소용돌이 거품.
- 성능: 파티클 총량 ≤ 12k, PointLight 풀 ≤ 6.
- 검증: `node tools/shot.mjs game --mission=okpo --sim=900 --extra` (broadside 스크린샷 확인).

---

## 통합 담당(작성자) 체크리스트
- main.js: PostFX 경유 렌더(완료), 뷰어 라우트(완료), 타이틀 카메라 개선.
- ship.js: animateShip 호출(완료), 바람 벡터.
- battle.js: ocean.setIslands/setSky, postfx preset, 인트로 카메라(완료), 그림자 캐스케이드 없이 섀도 박스 유지.
- 최종 라운드에서 스크린샷 비교(before/after) 및 성능 측정.
