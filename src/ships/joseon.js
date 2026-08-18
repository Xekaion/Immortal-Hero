// 조선 수군 함선 — 판옥선(板屋船) · 거북선(龜船)   [ship-joseon]
//
// 규약 요약(SPEC2): 로컬 +Z 전방, -X 우현(right), +X 좌현(left). 흘수선 y≈0.
//   빌더는 spec(SHIP_SPECS[type]) 을 받아 THREE.Group 을 돌려준다. userData 는 finishShip() 으로 채운다.
//   cannonPoints 개수는 spec.cannons 와 정확히 일치(우현 포 pos.x < 0).
//
// 조형 방침(한선 = 韓船):
//   · 평저·넓은 선폭·높은 건현. 선체 → 멍에(가룡목) 끝이 뱃전을 뚫고 나옴 → 그 위에 상장(上粧).
//   · 상장 = 하층(격군실: 세로 방패판 + 기둥 + 노 구멍) → 귀틀(단청 띠) → 상갑판 → 상층 여장(가로 널 + 요철 총안 + 포문).
//   · 판옥선: 상갑판 중앙 장대(누각: 단 + 기둥 + 단청 창방 + 팔작 기와지붕 + 난간 + 이순신(붉은 융복 군관)·고수·발광 등롱),
//     돛대 2(한선 사각 돛, 대나무 활대) + 스테이·슈라우드 3/현(줄사다리 포함), 帥 깃발 + 오방 삼각기, 선미 태극 2.
//   · 거북선: 같은 하부 + 상층 포판(박스 벽, 포문 6/현 진짜 개구) 위에 초타원 아치 철갑 지붕(철판·리벳 텍스처, 철침 행/열 정렬 ~110, 十자 통로),
//     용머리 v2(곡선 로프트: 목·두상·아래턱·뿔·갈기·수염, 정점색 비늘), 거북 꼬리(로프트), 함수 포 1(용머리 아래).
//   2라운드(v2) 공통: 포문 = addBulwark ports[].through(벽 뚫음) + addGunport(터널·검은 안판·젖힌 덮개·걸이 로프) + 붉은 단청 테,
//     포신은 포구가 개구 밖 0.5m. 총안 = 검은 안판 + 문설주. 병사 = addCrewV2(궁수·창병·총통·군관). 등롱 = addLanternLit(발광).
//   3라운드(v3): 용머리 2차 조형 — 목·두상 비늘 릴리프(loftCurve bump/tilt: 정점 변위 + 가짜 노멀 기울임 + 정점색 명암, scaleRelief),
//     뿔 2.4m 뒤로 눕힘(마디 릴리프), 굽은 이빨 로프트, 입술선 융기, 눈두덩 주름. 포문: 검은 안판을 벽 안쪽 면에 밀착(depth=두께+0.015),
//     함수/선미 가로벽을 직접 조각(addBowWall)해 함수 포문도 실제 개구, 여장 경로 양끝을 ±wallOff 로 연장(모서리 맞물림). 포구 무광 원판(addCannonV3).
//     addPortTrim/addLoophole 접선 버그 수정(현측 세로 띠·문설주가 벽 안팎으로 빠져 있었음). 갑판 잡동사니(addBallPile 포탄 더미·addBucket 물통·밧줄).
//   3라운드 마무리(v3b): 용 피부 = JM.dragon(절차 비늘 노멀맵+명암 맵 × 정점색, makeDragonScaleTexture; loftCurve uvs 로 반복 수) — 목·두상·아래턱·볼·거북 꼬리.
//     정점 릴리프(scaleRelief)는 큰 비늘 줄 실루엣만 남기고 약화. 코끝 둥글림, 눈구멍 테, 볼을 비늘 로프트로. 방패 걸이를 포문 사이로 이동(개구 가림 해소).
//   드로우콜(재질 수 + 노 1 + 돛 2/장 + 깃발 1/장): 판옥선 ≤ 21, 거북선 ≤ 20. 정점 ≤ 45k(판옥선 ~44.7k, 거북선 ~39.7k).
//   지역 재질(JM.*)은 userData.shared=true (씬 dispose 보호). 텍스처는 SHIP_TEX 재사용(lazy). 귀면/태극 = JM.gwimyeon 아틀라스(좌/우 반). 비늘 = JM.dragon(256² 반복).
import * as THREE from 'three';
import { SHIP_MAT as M, SHIP_TEX, TEX_SCALE } from './materials.js';
import {
  PartBag, buildHull, buildDeck, hullXAt, sectionAt, sm, applyWorldUV,
  addKeel, addRudder, addWales, addPlankLines, addBulwark, addStairs, addLadder, addHatch,
  addCannon, addOars, addMast, addRigging, addSail, addFlag, addCrewV2, addGunport, addRatlines,
  addLanternLit, addAnchor, addRopeCoil, addBarrel, addCrate, addShield, addDrum, addRoof, finishShip,
} from './hull.js';

const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const _box = new THREE.BoxGeometry(1, 1, 1);
const _cyl6 = new THREE.CylinderGeometry(1, 1, 1, 6);
const _cyl8 = new THREE.CylinderGeometry(1, 1, 1, 8);
const _cone = new THREE.ConeGeometry(1, 1, 6);
const _cone5 = new THREE.ConeGeometry(1, 1, 5);
const _sph = new THREE.SphereGeometry(1, 8, 6);
const _sphLo = new THREE.SphereGeometry(1, 6, 4);   // 저해상 구(포탄·동공·콧구멍·깃대 꼭지)
const _disc = new THREE.CircleGeometry(1, 8);       // 포구 안쪽 무광 원판(+Z 를 본다)
const _Y = new THREE.Vector3(0, 1, 0);
const V3 = (p) => (p?.isVector3 ? p : new THREE.Vector3(p[0], p[1], p[2]));

// 단청 팔레트(정점색 → JM.paint 에 곱함)
const C_RED = 0x9a3a2f, C_GREEN = 0x2f6b5c, C_BLUE = 0x2c4f7c, C_WHITE = 0xd9cfb6, C_YELLOW = 0xc9a227, C_DARKRED = 0x6e2a22;

// ───────────────────────── 지역 재질(공유) ─────────────────────────
// paint: 밝은 도장목 grain 텍스처 × 정점색 → 적/청/녹/백 단청목을 재질 1개(드로우콜 1)로 처리
// gwimyeon: 선수판 귀면(鬼面) 문양 — 알파 컷아웃 캔버스 텍스처(외부 리소스 없음)
export const JM = {
  paint: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.66, metalness: 0, vertexColors: true, name: 'joseon_paint' }),
  gwimyeon: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0, transparent: true, alphaTest: 0.45, name: 'joseon_gwimyeon' }),
  // 용머리 피부(3라운드): 절차 비늘 노멀맵 + 비늘 명암 맵 × 정점색(부위별 적/황토/입안). 옻칠한 목조 용머리 느낌으로 거칠기 0.62
  dragon: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0, vertexColors: true, name: 'joseon_dragon' }),
};
for (const m of Object.values(JM)) m.userData.shared = true;
// 비늘 텍스처 256²(반복): 벽돌 배열 U자 비늘(뿌리 = +v, 자유 가장자리 = -v 로 겹침 단차) 높이맵 → 소벨 노멀, 색 = 비늘 중심 밝음·테두리/뿌리 홈 어두움 + 미세 노이즈.
//   cols×rows 비늘/반복(짝수 rows → 벽돌 엇갈림이 이음새 없이 반복). loftCurve uvs 로 반복 수 조절.
function makeDragonScaleTexture(size = 256, cols = 4, rows = 4) {
  const N = size * size;
  const col = new Uint8ClampedArray(N * 4), nrm = new Uint8ClampedArray(N * 4);
  const hgt = new Float32Array(N);
  const cw = 1 / cols, ch = 1 / rows, L = 1.6 * ch;
  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const sm01 = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  // 비늘(행 R, 열 i) 이 (u,v) 를 덮는지 + 깊이·가장자리 거리
  const probe = (u, v, R) => {
    const root = (R + 1) * ch, d = root - v;                              // 뿌리로부터의 깊이(자유 가장자리 쪽 +)
    if (d < 0 || d > L) return null;
    const off = (R % 2) * cw / 2;
    let uu = u - off; uu -= Math.floor(uu / cw) * cw;                    // 셀 로컬 u
    const dx = uu - cw / 2;
    let edge;                                                            // 가장자리까지 거리(0 = 윤곽)
    if (d <= ch) edge = cw / 2 - Math.abs(dx);
    else { const e = Math.hypot(dx / (cw / 2), (d - ch) / (L - ch)); if (e > 1) return null; edge = (1 - e) * cw / 2; }
    return { d, dx, edge, id: R * 131 + Math.floor((u - off) / cw) };
  };
  for (let y = 0; y < size; y++) {
    const v = 1 - (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const r0 = Math.floor(v / ch);
      const s = probe(u, v, r0 + 1) ?? probe(u, v, r0) ?? { d: L, dx: 0, edge: 0, id: 0 };
      const f = s.d / L;                                                  // 0 뿌리 → 1 자유 가장자리
      const rim = sm01(0, cw * 0.14, s.edge);
      let h = 0.25 + 0.55 * f - 0.12 * Math.pow(s.dx / (cw / 2), 2);      // 자유 가장자리로 갈수록 높고 가운데 볼록
      h = h * (0.6 + 0.4 * rim) + 0.05 * hash(x * 0.37, y * 0.53);       // 윤곽에서 급락 + 미세 요철
      hgt[y * size + x] = h;
      const c = (0.68 + 0.32 * rim) * (1 - 0.18 * f * f) * (0.94 + 0.06 * hash(s.id, 3)) ;   // 테두리 어둡고 중심 밝게, 뿌리 밝고 가장자리 살짝 어둡게, 비늘별 미세 변주
      const i = (y * size + x) * 4;
      col[i] = col[i + 1] = col[i + 2] = clamp(c, 0, 1) * 255; col[i + 3] = 255;
    }
  }
  const k = 2.2 * size / 256;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size, yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size, xp = (x + 1) % size;
      const dhdu = ((hgt[y * size + xp] - hgt[y * size + xm]) + 0.5 * (hgt[ym * size + xp] - hgt[ym * size + xm]) + 0.5 * (hgt[yp * size + xp] - hgt[yp * size + xm])) / 4;
      const dhdv = ((hgt[ym * size + x] - hgt[yp * size + x]) + 0.5 * (hgt[ym * size + xm] - hgt[yp * size + xm]) + 0.5 * (hgt[ym * size + xp] - hgt[yp * size + xp])) / 4;
      let nx = -dhdu * k, ny = -dhdv * k, nz = 1;
      const il = 1 / Math.hypot(nx, ny, nz); nx *= il; ny *= il; nz *= il;
      const i = (y * size + x) * 4;
      nrm[i] = (nx * 0.5 + 0.5) * 255; nrm[i + 1] = (ny * 0.5 + 0.5) * 255; nrm[i + 2] = (nz * 0.5 + 0.5) * 255; nrm[i + 3] = 255;
    }
  }
  const toTex = (data, srgb, name) => {
    const c = document.createElement('canvas'); c.width = size; c.height = size;
    c.getContext('2d').putImageData(new ImageData(data, size, size), 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.userData.shared = true; t.name = name;
    return t;
  };
  return { map: toTex(col, true, 'joseon_dragon_map'), normalMap: toTex(nrm, false, 'joseon_dragon_nrm') };
}
// 아틀라스 512×256: 왼쪽 반(u 0..0.5) 귀면, 오른쪽 반(u 0.5..1) 태극 원판(선미 장식)
function makeGwimyeonTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 512, 256);
  // ── 태극(오른쪽 반): 흰 테 원판 + 적/청 태극 + 사괘 대신 금 점 4
  {
    const cx = 384, cy = 128, R = 96;
    g.beginPath(); g.arc(cx, cy, R + 8, 0, Math.PI * 2); g.fillStyle = '#15110e'; g.fill();
    g.beginPath(); g.arc(cx, cy, R + 3, 0, Math.PI * 2); g.fillStyle = '#e8dcc0'; g.fill();
    // 붉은 위(왼쪽 위 → 오른쪽 아래로 S 곡선), 푸른 아래
    const a = -Math.PI * 0.35;
    g.save(); g.translate(cx, cy); g.rotate(a);
    g.fillStyle = '#a3322a'; g.beginPath(); g.arc(0, 0, R, Math.PI, 0); g.arc(R / 2, 0, R / 2, 0, Math.PI); g.arc(-R / 2, 0, R / 2, 0, Math.PI, true); g.closePath(); g.fill();
    g.fillStyle = '#2c4f8c'; g.beginPath(); g.arc(0, 0, R, 0, Math.PI); g.arc(-R / 2, 0, R / 2, Math.PI, 0); g.arc(R / 2, 0, R / 2, Math.PI, 0, true); g.closePath(); g.fill();
    g.restore();
    g.strokeStyle = '#15110e'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#c9a227';
    for (let k = 0; k < 4; k++) { const t = a + Math.PI / 4 + k * Math.PI / 2; g.beginPath(); g.arc(cx + Math.cos(t) * (R + 5), cy + Math.sin(t) * (R + 5), 5, 0, Math.PI * 2); g.fill(); }
  }
  // ── 귀면(왼쪽 반, 256×256 좌표계)
  const ell = (x, y, rx, ry, fill, stroke = null, lw = 0) => { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); } };
  // 얼굴 바탕(짙은 청록) + 검은 테
  ell(128, 140, 112, 100, '#2b5a4c', '#15110e', 7);
  // 볼 소용돌이(금 링)
  ell(52, 158, 16, 14, null, '#c9a227', 4); ell(204, 158, 16, 14, null, '#c9a227', 4);
  // 뿔(금) 2
  g.fillStyle = '#c9a227';
  g.beginPath(); g.moveTo(58, 62); g.lineTo(84, 20); g.lineTo(96, 66); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(198, 62); g.lineTo(172, 20); g.lineTo(160, 66); g.closePath(); g.fill();
  g.strokeStyle = '#15110e'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(58, 62); g.lineTo(84, 20); g.lineTo(96, 66); g.stroke();
  g.beginPath(); g.moveTo(198, 62); g.lineTo(172, 20); g.lineTo(160, 66); g.stroke();
  // 눈썹(적, 굵은 호)
  g.strokeStyle = '#a3322a'; g.lineWidth = 12; g.lineCap = 'round';
  g.beginPath(); g.arc(88, 108, 30, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
  g.beginPath(); g.arc(168, 108, 30, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
  // 눈(흰 원 + 검은 동공 + 하이라이트)
  ell(88, 112, 24, 21, '#efe6d0', '#15110e', 4); ell(168, 112, 24, 21, '#efe6d0', '#15110e', 4);
  ell(90, 114, 11, 11, '#15110e'); ell(166, 114, 11, 11, '#15110e');
  ell(86, 109, 3.5, 3.5, '#ffffff'); ell(162, 109, 3.5, 3.5, '#ffffff');
  // 코(적, 둥근 삼각)
  g.fillStyle = '#a3322a'; g.beginPath(); g.moveTo(128, 122); g.lineTo(148, 156); g.lineTo(108, 156); g.closePath(); g.fill();
  ell(118, 156, 8, 6, '#15110e'); ell(138, 156, 8, 6, '#15110e');
  // 입(검은 넓은 호) + 붉은 입술 테 + 흰 송곳니 상하
  g.fillStyle = '#15110e'; g.beginPath(); g.moveTo(58, 176); g.quadraticCurveTo(128, 150, 198, 176); g.quadraticCurveTo(128, 236, 58, 176); g.closePath(); g.fill();
  g.strokeStyle = '#a3322a'; g.lineWidth = 6; g.beginPath(); g.moveTo(58, 176); g.quadraticCurveTo(128, 150, 198, 176); g.quadraticCurveTo(128, 236, 58, 176); g.closePath(); g.stroke();
  g.fillStyle = '#efe6d0';
  for (const x of [80, 104, 152, 176]) { g.beginPath(); g.moveTo(x - 7, 172); g.lineTo(x + 7, 172); g.lineTo(x, 196); g.closePath(); g.fill(); }
  for (const x of [92, 128, 164]) { g.beginPath(); g.moveTo(x - 6, 214); g.lineTo(x + 6, 214); g.lineTo(x, 194); g.closePath(); g.fill(); }
  // 이마 문양(금 점 + 흰 선)
  ell(128, 78, 9, 9, '#c9a227', '#15110e', 2);
  g.strokeStyle = '#efe6d0'; g.lineWidth = 3; g.beginPath(); g.moveTo(104, 84); g.lineTo(116, 74); g.moveTo(152, 84); g.lineTo(140, 74); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.userData.shared = true; t.name = 'joseon_gwimyeon';
  return t;
}
function ensureLocalMats() {
  const T = SHIP_TEX.paint;
  if (T && !JM.paint.map) {
    JM.paint.map = T.map; JM.paint.normalMap = T.normalMap; JM.paint.roughnessMap = T.roughnessMap;
    JM.paint.normalScale.set(0.5, 0.5); JM.paint.needsUpdate = true;
  }
  if (!JM.gwimyeon.map && typeof document !== 'undefined') { JM.gwimyeon.map = makeGwimyeonTexture(); JM.gwimyeon.needsUpdate = true; }
  if (!JM.dragon.map && typeof document !== 'undefined') {
    const t = makeDragonScaleTexture(256, 4, 4);
    JM.dragon.map = t.map; JM.dragon.normalMap = t.normalMap; JM.dragon.normalScale.set(0.9, 0.9); JM.dragon.needsUpdate = true;
  }
}
// 아틀라스 u 구간을 쓰는 얇은 패널 박스(앞면 uv 0..1 → [u0,u1])
function atlasPanel(u0, u1) {
  const g = _box.clone();
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, lerp(u0, u1, uv.getX(i)));
  return g;
}
// 선수판(뱃머리 평판, 레이크 기울기) 위 귀면 패널. bowRake: buildHull 에 준 값
function addGwimyeon(bag, st, { w = 2.3, h = 1.45, yc = 2.0, bowRake = 0.5 } = {}) {
  const s = st[st.length - 1];
  const H = s.gunY - s.keelY;
  const tilt = Math.atan2(bowRake, H);
  const dz = bowRake * (yc - s.keelY) / H;
  const g = atlasPanel(0, 0.5);
  bag.add(g, JM.gwimyeon, [0, yc, s.z + dz + 0.03], [tilt, 0, 0], [w, h, 0.03]);
  g.dispose();
}
// 선미판(트랜섬) 위 태극 원판. sternRake: buildHull 에 준 값
function addTaegeuk(bag, st, { d = 1.3, yc = 2.0, x = 0, sternRake = 0.35 } = {}) {
  const s = st[0];
  const H = s.gunY - s.keelY;
  const tilt = Math.atan2(sternRake, H);           // yaw π 뒤 로컬 피치 → 뒤·아래를 보는 법선(선미 레이크)
  const dz = -sternRake * (yc - s.keelY) / H;
  const g = atlasPanel(0.5, 1.0);
  bag.add(g, JM.gwimyeon, [x, yc, s.z + dz - 0.03], [tilt, Math.PI, 0], [d, d, 0.03]);
  g.dispose();
}

// ───────────────────────── 지역 지오메트리 유틸 ─────────────────────────
function between(a, b) {
  const A = V3(a), B = V3(b);
  const d = new THREE.Vector3().subVectors(B, A);
  const len = d.length();
  const mid = new THREE.Vector3().addVectors(A, B).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(_Y, d.normalize());
  const e = new THREE.Euler().setFromQuaternion(q);
  return [[mid.x, mid.y, mid.z], [e.x, e.y, e.z], len];
}
function boxBetween(bag, mat, a, b, w, h, color = null) {
  const [p, r, len] = between(a, b);
  bag.add(_box, mat, p, r, [w, len, h], color);
}
function cylBetween(bag, mat, a, b, r, color = null, geo = _cyl6) {
  const [p, rr, len] = between(a, b);
  bag.add(geo, mat, p, rr, [r, len, r], color);
}
// 삼각형 2개(사각형 a,b,c,d) 를 법선이 w 쪽을 향하도록 감아서 push
function pushQuad(pos, idx, a, b, c, d, w) {
  const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
  const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az;
  const vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  if (nx * w[0] + ny * w[1] + nz * w[2] >= 0) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c);
}
function pushTri(pos, idx, a, b, c, w) {
  const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
  const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az;
  const vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  if (nx * w[0] + ny * w[1] + nz * w[2] >= 0) idx.push(a, b, c); else idx.push(a, c, b);
}
function toGeo(pos, uv, idx) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// 경로(수평 폴리라인, 닫힘 가능)를 따라 단면 프로파일을 로프트.
//   profile(p, N, i) → [[x,y,z], ...] k점 (연속 점 사이가 면). N = 바깥 방향(마이터 스케일 포함, 수평 [nx, nz]).
//   uvFn(j, arc, p) → [u, v].  wanted(j, N) → 면 j 의 원하는 법선 [x,y,z] (감김 정렬용).
//   날카로운 모서리(꺾임 > sharp rad)는 정점을 복제해 하드 엣지로 만든다. 바깥 = 원점에서 멀어지는 쪽.
function loftProfile(path, { closed = true, profile, uvFn, wanted, sharp = 0.45 }) {
  const pts = closed ? [...path, path[0]] : path;
  const m = pts.length, nseg = m - 1;
  const pos = [], uv = [], idx = [];
  const segN = [], segLen = [];
  for (let i = 0; i < nseg; i++) {
    const a = pts[i], b = pts[i + 1];
    const tx = b.x - a.x, tz = b.z - a.z, l = Math.hypot(tx, tz) || 1e-6;
    let nx = tz / l, nz = -tx / l;
    const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2;
    if (nx * cx + nz * cz < 0) { nx = -nx; nz = -nz; }
    segN.push([nx, nz]); segLen.push(l);
  }
  const arcs = [0];
  for (let i = 0; i < nseg; i++) arcs.push(arcs[i] + segLen[i]);
  let k = 0;
  const startIdx = [], endIdx = [];
  const pushBlock = (i, N) => {
    const base = pos.length / 3;
    const prof = profile(pts[i], N, i);
    k = prof.length;
    for (let j = 0; j < k; j++) {
      const q = prof[j];
      pos.push(q[0], q[1], q[2]);
      const t = uvFn(j, arcs[i], pts[i], q);
      uv.push(t[0], t[1]);
    }
    return base;
  };
  for (let i = 0; i < m; i++) {
    const prevSeg = i > 0 ? i - 1 : (closed ? nseg - 1 : 0);
    const nextSeg = i < nseg ? i : (closed ? 0 : nseg - 1);
    const Np = segN[prevSeg], Nn = segN[nextSeg];
    const ang = Math.acos(clamp(Np[0] * Nn[0] + Np[1] * Nn[1], -1, 1));
    let ax = Np[0] + Nn[0], az = Np[1] + Nn[1];
    const al = Math.hypot(ax, az) || 1e-6; ax /= al; az /= al;
    const scale = 1 / Math.max(0.4, Math.cos(ang / 2));
    const N = [ax * scale, az * scale];
    if (ang > sharp && i > 0 && i < m - 1) {
      endIdx[i - 1] = pushBlock(i, N);
      startIdx[i] = pushBlock(i, N);
    } else {
      const b = pushBlock(i, N);
      if (i > 0) endIdx[i - 1] = b;
      if (i < nseg) startIdx[i] = b;
    }
  }
  for (let i = 0; i < nseg; i++) {
    const s0 = startIdx[i], e0 = endIdx[i];
    for (let j = 0; j < k - 1; j++) pushQuad(pos, idx, s0 + j, s0 + j + 1, e0 + j + 1, e0 + j, wanted(j, segN[i]));
  }
  return toGeo(pos, uv, idx);
}
// 곡선(제어점, Catmull-Rom) 을 따라 초타원 단면을 로프트하는 튜브 — 용머리 목·턱·뿔·갈기·수염용(유기적 곡면).
//   rad(t) → number | [rx, ry] (rx: 옆(+X) 반경, ry: 위 반경). 끝 반경이 0 에 가까우면 뾰족하게 닫힘.
//   n: 초타원 지수(2 = 타원, 클수록 각짐). colorFn(t, a) → 0xrrggbb | [r,g,b] (a: 둘레 각, 0=+X 옆, π/2=위, -π/2=아래)
//   프레임: side(기본 +X) 를 옆 방향으로 고정 → x=0 평면 곡선에서 꼬임 없음. yOff(t): 단면 중심을 위 방향으로 이동.
//   3라운드: bump(t, a) → 반경 방향 정점 변위(비늘·뿔 마디 릴리프), tilt(t, a) → [dt, da] 법선을 곡선 진행 방향(T)/둘레 방향으로 기울임
//     (가짜 노멀맵 — 정점 격자에서 대칭 변위만으로는 법선 변화가 상쇄되므로 비늘 명암은 tilt 가 만든다)
//   uvs: [su, sv] uv 반복 배수(비늘 텍스처용; su 정수면 둘레 이음매가 맞는다)
function loftCurve(ctrl, { rad, segs = 12, radial = 10, n = 2, colorFn = null, side = [1, 0, 0], caps = true, yOff = null, bump = null, tilt = null, uvs = [1, 1] } = {}) {
  const curve = new THREE.CatmullRomCurve3(ctrl.map(V3), false, 'centripetal');
  const pos = [], uv = [], idx = [], col = [], tiltV = [];
  const S = new THREE.Vector3(...side), T = new THREE.Vector3(), B = new THREE.Vector3(), N = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Vector3(), D = new THREE.Vector3(), A = new THREE.Vector3();
  const pw = 2 / n;
  const c = new THREE.Color();
  const pushC = (t, a) => { if (!colorFn) return; const v = colorFn(t, a); if (Array.isArray(v)) c.setRGB(v[0], v[1], v[2]); else c.set(v); col.push(c.r, c.g, c.b); };
  const ringBase = [];
  const rings = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, P); curve.getTangentAt(t, T);
    B.copy(S).addScaledVector(T, -S.dot(T)).normalize();
    N.crossVectors(T, B).normalize();
    let r = rad(t); if (typeof r === 'number') r = [r, r];
    const oy = yOff ? yOff(t) : 0;
    ringBase.push(pos.length / 3);
    rings.push({ P: P.clone(), N: N.clone(), r });
    for (let k = 0; k <= radial; k++) {
      const a = (k / radial) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const cx = Math.sign(ca) * Math.pow(Math.abs(ca), pw), sy = Math.sign(sa) * Math.pow(Math.abs(sa), pw);
      D.set(0, 0, 0).addScaledVector(B, r[0] * cx).addScaledVector(N, r[1] * sy);
      Q.copy(P).add(D).addScaledVector(N, oy);
      if (bump) { const b = bump(t, a); if (b) { D.normalize(); Q.addScaledVector(D, b); } }
      pos.push(Q.x, Q.y, Q.z); uv.push((k / radial) * uvs[0], t * uvs[1]);
      pushC(t, a);
      if (tilt) {
        const tv = tilt(t, a);
        A.set(0, 0, 0).addScaledVector(B, -sa * r[0]).addScaledVector(N, ca * r[1]).normalize();   // 둘레 진행 방향
        tiltV.push(T.x * tv[0] + A.x * tv[1], T.y * tv[0] + A.y * tv[1], T.z * tv[0] + A.z * tv[1]);
      }
    }
  }
  for (let i = 0; i < segs; i++) {
    const a0 = ringBase[i], a1 = ringBase[i + 1];
    for (let k = 0; k < radial; k++) idx.push(a0 + k, a1 + k + 1, a1 + k, a0 + k, a0 + k + 1, a1 + k + 1);   // 바깥 감김(B×N = T)
  }
  if (caps) {
    for (const [i, dir] of [[0, -1], [segs, 1]]) {
      const rg = rings[i]; if (Math.max(rg.r[0], rg.r[1]) < 1e-3) continue;
      const oy = yOff ? yOff(i / segs) : 0;
      const cIdx = pos.length / 3;
      pos.push(rg.P.x + rg.N.x * oy, rg.P.y + rg.N.y * oy, rg.P.z + rg.N.z * oy); uv.push(0.5, i / segs); pushC(i / segs, dir > 0 ? Math.PI / 2 : -Math.PI / 2);
      const b = ringBase[i];
      for (let k = 0; k < radial; k++) { if (dir > 0) idx.push(cIdx, b + k, b + k + 1); else idx.push(cIdx, b + k + 1, b + k); }
    }
  }
  const g = toGeo(pos, uv, idx);
  // 이음매(k=0 / k=radial 중복 정점) 법선 평균 → 매끈한 둘레
  const nrm = g.attributes.normal;
  for (let i = 0; i <= segs; i++) {
    const a = ringBase[i], b = ringBase[i] + radial;
    const nx = (nrm.getX(a) + nrm.getX(b)) / 2, ny = (nrm.getY(a) + nrm.getY(b)) / 2, nz = (nrm.getZ(a) + nrm.getZ(b)) / 2;
    const l = Math.hypot(nx, ny, nz) || 1;
    nrm.setXYZ(a, nx / l, ny / l, nz / l); nrm.setXYZ(b, nx / l, ny / l, nz / l);
  }
  // 법선 기울임(링 정점만; 캡 중심은 제외)
  if (tilt) {
    for (let v = 0; v < tiltV.length / 3; v++) {
      const nx = nrm.getX(v) + tiltV[v * 3], ny = nrm.getY(v) + tiltV[v * 3 + 1], nz = nrm.getZ(v) + tiltV[v * 3 + 2];
      const l = Math.hypot(nx, ny, nz) || 1;
      nrm.setXYZ(v, nx / l, ny / l, nz / l);
    }
  }
  if (colorFn) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
// 세로/가로 널판 벽 리본(바깥면만). yBot/yTop: (p, i) → y
function loftWall(path, yBot, yTop, { closed = true, vertical = true, s = TEX_SCALE.woodKor, uOff = 0 } = {}) {
  return loftProfile(path, {
    closed,
    profile: (p, N, i) => [[p.x, yBot(p, i), p.z], [p.x, yTop(p, i), p.z]],
    uvFn: (j, arc, p, q) => vertical ? [q[1] / s.u + uOff, arc / s.v] : [arc / s.u + uOff, q[1] / s.v],
    wanted: (j, N) => [N[0], 0, N[1]],
  });
}
// 경로 바깥으로 w 튀어나온 h 높이 각재(위·바깥·아래 면). vBand=true 면 바깥면 v∈[0.03,0.97](단청 띠 텍스처용)
function loftBeam(path, w, h, yAt, { closed = true, vBand = false, uScale = 2.0, s = TEX_SCALE.woodKor, xIn = 0.02 } = {}) {
  return loftProfile(path, {
    closed,
    profile: (p, N, i) => {
      const y = yAt(p, i);
      return [[p.x - N[0] * xIn, y + h / 2, p.z - N[1] * xIn], [p.x + N[0] * w, y + h / 2, p.z + N[1] * w], [p.x + N[0] * w, y - h / 2, p.z + N[1] * w], [p.x - N[0] * xIn, y - h / 2, p.z - N[1] * xIn]];
    },
    uvFn: (j, arc, p, q) => vBand ? [arc / uScale, [0.0, 0.03, 0.97, 1.0][j]] : [arc / s.u, q[1] / s.v],
    wanted: (j, N) => (j === 0 ? [0, 1, 0] : j === 1 ? [N[0], 0, N[1]] : [0, -1, 0]),
  });
}
// 갑판 슬래브: rows [{z, y, w}] → 폭 방향 cols 점, 캠버, 널판 UV(길이 = z)
function loftDeck(rows, { cols = 7, camber = 0.06, s = TEX_SCALE.deckKor } = {}) {
  const pos = [], uv = [], idx = [];
  for (let r = 0; r < rows.length; r++) {
    const { z, y, w } = rows[r];
    for (let c = 0; c < cols; c++) {
      const f = c / (cols - 1), x = -w + 2 * w * f;
      pos.push(x, y + camber * (1 - Math.pow((f - 0.5) * 2, 2)), z);
      uv.push(z / s.u, x / s.v);
    }
  }
  for (let r = 0; r < rows.length - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const a = r * cols + c, b = (r + 1) * cols + c;
    pushQuad(pos, idx, a, b, b + 1, a + 1, [0, 1, 0]);
  }
  return toGeo(pos, uv, idx);
}
// 세로 널판 UV(박스 등): 측면은 널판 길이 = y
function vertPlankUV(geo, s = TEX_SCALE.woodKor) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  let uv = geo.attributes.uv;
  if (!uv) { uv = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2); geo.setAttribute('uv', uv); }
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    if (ay >= ax && ay >= az) uv.setXY(i, x / s.u, z / s.v);
    else if (ax >= az) uv.setXY(i, y / s.u, z / s.v);
    else uv.setXY(i, y / s.u, x / s.v);
  }
  uv.needsUpdate = true;
  return geo;
}
function addPanel(bag, mat, center, size, ry = 0, { color = null, vertical = true } = {}) {
  const g = _box.clone();
  g.applyMatrix4(new THREE.Matrix4().compose(V3(center), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(size[0], size[1], size[2])));
  if (vertical) vertPlankUV(g); else applyWorldUV(g, TEX_SCALE.woodKor);
  bag.add(g, mat, [0, 0, 0], [0, 0, 0], 1, color);
  g.dispose();
}
// 단청 띠 각재(직선): a→b 축, 두께 w, 높이 h. u = 축 방향/2m, v = 높이 0..1
function addDancheongBeam(bag, a, b, w, h) {
  const A = V3(a), B = V3(b);
  const d = new THREE.Vector3().subVectors(B, A); const len = d.length(); const ry = Math.atan2(d.x, d.z);
  const mid = A.clone().add(B).multiplyScalar(0.5);
  const g = _box.clone();
  g.applyMatrix4(new THREE.Matrix4().compose(mid, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(w, h, len)));
  const p = g.attributes.position, uv = g.attributes.uv, yBot = mid.y - h / 2;
  const dn = d.clone().normalize();
  for (let i = 0; i < p.count; i++) {
    const along = (p.getX(i) - A.x) * dn.x + (p.getZ(i) - A.z) * dn.z;
    uv.setXY(i, along / 2.0, clamp((p.getY(i) - yBot) / h, 0.03, 0.97));
  }
  bag.add(g, M.dancheong);
  g.dispose();
}
// 색 지정 난간(기둥 + 가로대 2)
function addRailingC(bag, path, { h = 0.9, postW = 0.1, rails = [1, 0.5], railR = 0.04, postColor = C_RED, railColor = C_GREEN, closed = false, postEvery = 1 } = {}) {
  const pts = closed ? [...path, path[0]] : path;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (i % postEvery === 0 && (!closed || i < pts.length - 1)) bag.add(_box, JM.paint, [p.x, p.y + h / 2, p.z], [0, 0, 0], [postW, h, postW], postColor);
    if (i < pts.length - 1) {
      const q = pts[i + 1];
      for (const f of rails) boxBetween(bag, JM.paint, [p.x, p.y + h * f, p.z], [q.x, q.y + h * f, q.z], railR * 2, railR * 1.6, railColor);
    }
  }
}
// 삼각 오방기(pennant): 깃대 + 끝이 뾰족한 삼각 천. 규약은 'flag'(x=0 고정변, x=dir*w 자유변)
function addPennant(bag, group, { pos, poleH = 3, poleR = 0.035, w = 1.6, h = 0.9, mat = M.flagObang, uv = [0, 0, 0.2, 1], dir = 1, poleMat = M.hullKorDark }) {
  const p = V3(pos);
  bag.add(_cyl6, poleMat, [p.x, p.y + poleH / 2, p.z], [0, 0, 0], [poleR, poleH, poleR]);
  bag.add(_sphLo, JM.paint, [p.x, p.y + poleH + 0.04, p.z], [0, 0, 0], poleR * 2.2, C_YELLOW);
  const pivot = new THREE.Object3D();
  pivot.name = 'flag_pennant';
  pivot.position.set(p.x, p.y + poleH - h / 2 - 0.05, p.z);
  const geo = new THREE.PlaneGeometry(w, h, 10, 3);
  geo.translate(dir * w / 2, 0, 0);
  const pa = geo.attributes.position, ua = geo.attributes.uv;
  for (let i = 0; i < pa.count; i++) {
    const f = Math.abs(pa.getX(i)) / w;
    pa.setY(i, pa.getY(i) * (1 - 0.92 * f));                       // 끝으로 갈수록 뾰족
    pa.setZ(i, Math.sin(f * 5.5) * 0.06 * w * f);
    ua.setXY(i, lerp(uv[0], uv[2], ua.getX(i)), lerp(uv[1], uv[3], ua.getY(i)));
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true; mesh.name = 'flagCloth';
  pivot.add(mesh);
  group.add(pivot);
  return { mesh, rest: Float32Array.from(pa.array), dir, pivot, kind: 'flag', w, h };
}
// 포문 둘레 붉은 단청 테(addGunport 의 목재 틀 바깥에 얇게 붙는 4각 띠). p: 벽면 위 점, N: 바깥 수평 법선, w/h: 틀 바깥 치수
function addPortTrim(bag, p, N, y, { w = 0.84, h = 0.74, band = 0.05, off = 0.012, color = C_RED } = {}) {
  const ry = Math.atan2(N[0], N[1]) + Math.PI / 2; // 박스 z 축이 벽을 따라가도록
  const ox = N[0] * off, oz = N[1] * off;
  const tz = [Math.sin(ry), Math.cos(ry)];           // 벽 접선(수평, 박스 로컬 z 축의 월드 방향) — 3라운드 수정(현측 세로 띠가 벽 안팎으로 빠져 있던 버그)
  bag.add(_box, JM.paint, [p.x + ox, y + h / 2 + band / 2, p.z + oz], [0, ry, 0], [0.024, band, w + band * 2], color);
  bag.add(_box, JM.paint, [p.x + ox, y - h / 2 - band / 2, p.z + oz], [0, ry, 0], [0.024, band, w + band * 2], color);
  for (const s of [-1, 1]) bag.add(_box, JM.paint, [p.x + ox + tz[0] * s * (w / 2 + band / 2), y, p.z + oz + tz[1] * s * (w / 2 + band / 2)], [0, ry, 0], [0.024, h, band], color);
}
// 총안(작은 사각 구멍): 검은 안판 + 옆 문설주 2(약간 튀어나와 개구감)
function addLoophole(bag, p, N, y, { w = 0.16, h = 0.24, jamb = 0.05, mat = M.hullKorDark } = {}) {
  const ry = Math.atan2(N[0], N[1]) + Math.PI / 2;
  const tz = [Math.sin(ry), Math.cos(ry)];           // 벽 접선(수평, 박스 로컬 z 축) — 3라운드 수정
  bag.add(_box, M.black, [p.x + N[0] * 0.012, y, p.z + N[1] * 0.012], [0, ry, 0], [0.024, h, w]);
  if (jamb > 0) for (const s of [-1, 1]) bag.add(_box, mat, [p.x + N[0] * 0.03 + tz[0] * s * (w / 2 + jamb / 2), y, p.z + N[1] * 0.03 + tz[1] * s * (w / 2 + jamb / 2)], [0, ry, 0], [0.06, h + jamb * 1.6, jamb], 0x8f8a83);
}
// 포 + 포구 마감(3라운드): hull.addCannon 의 포구는 검은 재질(metalness 0.15) 의 평평한 원판이라 태양 스펙큘러 점이 생긴다
//   → 포구 앞 0.006m 에 무광(M.painted 정점색 거의 검정) 원판을 덮어 "검은 링(포신 테) + 어두운 안쪽(포강)" 으로 읽히게 한다.
function addCannonV3(bag, pos, side, opts = {}) {
  const cp = addCannon(bag, pos, side, opts);
  const r = opts.r ?? 0.17;
  const p = cp.pos;
  const ry = side === 'bow' ? 0 : side === 'right' ? -Math.PI / 2 : Math.PI / 2;
  const dx = Math.sin(ry), dz = Math.cos(ry);
  bag.add(_disc, M.painted, [p.x + dx * 0.006, p.y, p.z + dz * 0.006], [0, ry, 0], r * 0.62, 0x0a0908);
  return cp;
}
// 함수(앞) 여장 벽(3라운드): addBulwark 는 z 가 같은 가로 세그먼트에 포문을 뚫지 못하므로 앞 벽을 직접 조각내어 실제 개구를 만든다.
//   x0<x1: 벽 양끝(모서리 포함), zc: 벽 중심선 z, y: 벽 밑, h/thick, holes: [{x, w, h, y}], cap: {h, over, mat}, portOpts: addGunport 옵션
function addBowWall(bag, mat, { x0, x1, zc, y, h, thick, holes = [], cap = null, uvScale = TEX_SCALE.woodKor, portOpts = {} }) {
  const uvo = { uvScale };
  const seg = (a, b, y0, y1) => { if (b - a < 0.01 || y1 - y0 < 0.01) return; bag.add(_box, mat, [(a + b) / 2, y + (y0 + y1) / 2, zc], [0, 0, 0], [b - a + 0.01, y1 - y0, thick], null, uvo); };
  const spans = holes.map((hl) => ({ x0: hl.x - (hl.w + 0.02) / 2, x1: hl.x + (hl.w + 0.02) / 2, y0: hl.y - (hl.h + 0.02) / 2, y1: hl.y + (hl.h + 0.02) / 2 })).sort((p, q) => p.x0 - q.x0);
  let cur = x0;
  for (const sp of spans) { seg(cur, sp.x0, 0, h); seg(sp.x0, sp.x1, 0, sp.y0); seg(sp.x0, sp.x1, sp.y1, h); cur = sp.x1; }
  seg(cur, x1, 0, h);
  if (cap) bag.add(_box, cap.mat ?? mat, [(x0 + x1) / 2, y + h + (cap.h ?? 0.08) / 2, zc], [0, 0, 0], [x1 - x0 + 0.05, cap.h ?? 0.08, thick + (cap.over ?? 0.08)]);
  const face = zc + thick / 2;
  for (const hl of holes) addGunport(bag, [hl.x, y + hl.y, face], 'bow', { w: hl.w, h: hl.h, through: true, depth: thick + 0.015, thick, ...portOpts });
  return face;
}
// 갑판 잡동사니(3라운드): 포탄 더미(나무 틀 + 4+1 피라미드) / 물통(벌어진 통 + 물 표면 + 밧줄 손잡이 2토막)
function addBallPile(bag, pos, yaw = 0, r = 0.11) {
  const [bx, by, bz] = pos, c = Math.cos(yaw), s = Math.sin(yaw);
  bag.add(_box, M.hullKorDark, [bx, by + 0.04, bz], [0, yaw, 0], [r * 5.6, 0.08, r * 5.6]);
  for (const [dx, dz] of [[-r, -r], [r, -r], [-r, r], [r, r]]) bag.add(_sphLo, M.black, [bx + dx * c - dz * s, by + 0.08 + r, bz + dx * s + dz * c], [0, 0, 0], r);
  bag.add(_sphLo, M.black, [bx, by + 0.08 + r * 2.55, bz], [0, 0, 0], r);
}
function addBucket(bag, pos, yaw = 0) {
  const [wx, wy, wz] = pos, c = Math.cos(yaw), s = Math.sin(yaw);
  bag.add(_cyl8, M.painted, [wx, wy + 0.19, wz], [0, yaw, 0], [0.2, 0.38, 0.17], 0x6b665e);
  bag.add(_cyl8, M.painted, [wx, wy + 0.39, wz], [0, 0, 0], [0.18, 0.02, 0.18], 0x2f5a7a);
  cylBetween(bag, M.rope, [wx - 0.16 * c, wy + 0.4, wz + 0.16 * s], [wx, wy + 0.62, wz], 0.014);
  cylBetween(bag, M.rope, [wx, wy + 0.62, wz], [wx + 0.16 * c, wy + 0.4, wz - 0.16 * s], 0.014);
}
// 노 InstancedMesh 정점색 보정: hull.addOars 의 지오메트리에는 color 속성이 없어 vertexColors 재질에서 검게 나온다 → 목재 톤 채움
function fixOarColors(group, tint = [0.9, 0.86, 0.8]) {
  for (const o of group.children) {
    if (!o.isInstancedMesh || o.name !== 'oars' || o.geometry.attributes.color) continue;
    const n = o.geometry.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = tint[0]; arr[i * 3 + 1] = tint[1]; arr[i * 3 + 2] = tint[2]; }
    o.geometry.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }
}
// 경로 위 z 에서 보간된 점(좌현 +X 쪽 경로) 과 세그 법선
function pathAtZ(path, z) {
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1];
    if ((z >= a.z && z <= b.z) || (z <= a.z && z >= b.z)) {
      const f = (z - a.z) / ((b.z - a.z) || 1e-6);
      const tx = b.x - a.x, tz = b.z - a.z, l = Math.hypot(tx, tz) || 1e-6;
      let nx = tz / l, nz = -tx / l;
      const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2;
      if (nx * cx + nz * cz < 0) { nx = -nx; nz = -nz; }
      return { x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f), z, N: [nx, nz] };
    }
  }
  const p = path[path.length - 1];
  return { x: p.x, y: p.y, z: p.z, N: [Math.sign(p.x) || 1, 0] };
}

// ───────────────────────── 상장(上粧) 공통 ─────────────────────────
// 선체 스테이션 정보에서 상장 형상 함수를 만든다.
//   gunY(z) 뱃전 높이, xHull(z) 뱃전 반폭, upY(z) 상갑판 높이(뱃전 현호의 sheerK 배), U(z) 상갑판 가장자리 반폭
function makeSangjang(st, { i0, i1, roomH = 1.65, sheerK = 0.55, over = 0.55, boardOut = 0.2 }) {
  const mid = st[Math.floor(st.length / 2)];
  const gunMid = mid.gunY;
  const gunY = (z) => sectionAt(st, z).gunY;
  const upY = (z) => gunMid + roomH + sheerK * (gunY(z) - gunMid);
  const xHull = (z) => hullXAt(st, z, gunY(z));
  const U = (z) => xHull(z) + over;
  const z0 = st[i0].z, z1 = st[i1].z;
  // 폐루프(좌현 선미→선수, 선수 가로, 우현 선수→선미, 선미 가로 = 닫힘). 첫 점 = 좌현 선미 모서리(날카로움).
  const loop = (off, yFn = upY) => {
    const out = [];
    for (let i = i0; i <= i1; i++) { const z = st[i].z; out.push({ x: xHull(z) + off, y: yFn(z), z }); }
    for (let i = i1; i >= i0; i--) { const z = st[i].z; out.push({ x: -(xHull(z) + off), y: yFn(z), z }); }
    return out;
  };
  const sidePath = (sign, off, yFn = upY) => {
    const out = [];
    for (let i = i0; i <= i1; i++) { const z = st[i].z; out.push({ x: sign * (xHull(z) + off), y: yFn(z), z }); }
    return out;
  };
  return { st, i0, i1, z0, z1, gunMid, gunY, upY, xHull, U, loop, sidePath, over, boardOut, roomH, upMid: gunMid + roomH };
}

// 하층 상장: 멍에 끝 + 세로 방패판(폐루프 리본) + 기둥 + 노 구멍 + 귀틀(가장자리 각재)
//   postZs: 기둥/멍에 z 목록, oarZs: 노 구멍 z 목록. beamMat: 귀틀 재질(단청이면 vBand)
function buildLowerWorks(bag, S, { postZs, oarZs, oarY = 0.55, edgeMat = M.dancheong, edgeBand = true, edgeW = null }) {
  const { st, gunY, xHull, upY, over, boardOut } = S;
  // 멍에(가룡목) 끝: 뱃전을 뚫고 나온 각재
  for (const z of postZs) {
    const gy = gunY(z), xh = xHull(z);
    for (const sign of [1, -1]) {
      bag.add(_box, M.hullKorDark, [sign * (xh - 0.0), gy - 0.02, z], [0, 0, 0], [1.0, 0.32, 0.32], 0x9e9992, { uvScale: TEX_SCALE.woodKor });
      // 하층 기둥(방패판 바깥 세로 각재)
      const y0 = gy + 0.12, y1 = upY(z) - 0.3;
      bag.add(_box, M.hullKorDark, [sign * (xh + boardOut + 0.03), (y0 + y1) / 2, z], [0, 0, 0], [0.2, y1 - y0, 0.2], 0x8f8a83);
    }
  }
  // 세로 방패판(폐루프 리본, 바깥면) — 뱃전+0.1 → 귀틀 밑
  const wall = loftWall(S.loop(boardOut), (p) => gunY(p.z) + 0.1, (p) => upY(p.z) - 0.28, { vertical: true });
  bag.add(wall, M.hullKor, [0, 0, 0], [0, 0, 0], 1, 0xc9c4bc); wall.dispose();
  // 노 구멍(검은 개구 + 아래 받침)
  for (const z of oarZs) {
    const gy = gunY(z), xh = xHull(z);
    for (const sign of [1, -1]) {
      bag.add(_box, M.black, [sign * (xh + boardOut + 0.012), gy + oarY, z], [0, 0, 0], [0.024, 0.42, 0.56]);
      bag.add(_box, M.hullKorDark, [sign * (xh + boardOut + 0.04), gy + oarY - 0.26, z], [0, 0, 0], [0.1, 0.06, 0.7]);
    }
  }
  // 귀틀(상갑판 가장자리 각재): 방패판 면에서 over-boardOut 만큼 내밈
  const w = edgeW ?? (over - boardOut);
  const beam = loftBeam(S.loop(boardOut), w, 0.28, (p) => upY(p.z) - 0.14, { vBand: edgeBand, xIn: 0.06 });
  bag.add(beam, edgeMat); beam.dispose();
}
// 상갑판 슬래브(상장 폭 전체)
function addUpperDeck(bag, S, { camber = 0.06, i0 = null, i1 = null } = {}) {
  const rows = [];
  for (let i = i0 ?? S.i0; i <= (i1 ?? S.i1); i++) { const z = S.st[i].z; rows.push({ z, y: S.upY(z), w: S.U(z) - 0.02 }); }
  const g = loftDeck(rows, { cols: 7, camber });
  bag.add(g, M.deckKor); g.dispose();
}

// 가짜 AO(정점색): 격군실 내부·상갑판 처마 밑·뱃전 밑·아래를 향한 면
function makeSangjangAO(S, extra = null) {
  const { z0, z1, gunY, xHull, upY } = S;
  return (x, y, z, nx, ny) => {
    let f = 1;
    const ax = Math.abs(x);
    if (z > z0 - 0.5 && z < z1 + 0.5) {
      const xh = xHull(clamp(z, z0, z1)), uy = upY(clamp(z, z0, z1)), gy = gunY(clamp(z, z0, z1));
      const outerFace = nx * Math.sign(x || 1) > 0.5 && ax > xh - 0.35;
      if (y < uy - 0.05 && y > gy - 0.8 && ax < xh + 0.06 && !outerFace) f *= 0.4 + 0.3 * clamp((uy - y) / 1.6, 0, 1);
      else if (y < uy - 0.12 && y > uy - 1.25 && ax > xh - 0.5 && ax < xh + 0.75) f *= lerp(0.5, 1, clamp((uy - 0.12 - y) / 0.95, 0, 1));
      else if (y <= gy + 0.12 && y > gy - 0.75 && ax > xh - 0.7) f *= lerp(0.72, 1, clamp((gy + 0.12 - y) / 0.8, 0, 1));
    }
    if (extra) f *= extra(x, y, z, nx, ny);
    if (ny < -0.3) f *= 0.72;
    return clamp(f, 0.28, 1);
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// 판옥선
// ══════════════════════════════════════════════════════════════════════════════
export function buildPanokseon(spec) {
  ensureLocalMats();
  const group = new THREE.Group();
  const bag = new PartBag();
  const sails = [], flags = [], cannonPoints = [];

  // 1) 선체: 평저·넓은 선폭·높은 건현, 앞뒤로 기운 평판 선수/선미
  const { geo, st } = buildHull({
    length: spec.length, beam: spec.beam, draft: 1.7, freeboard: 2.35,
    bowW: 0.58, sternW: 0.66, bowLen: 0.25, sternLen: 0.23, fullness: 0.85,
    chine: 0.8, bottom: 0.7, deadrise: 0.0, flare: 0.06, bilgeStart: 0.5,
    sheerBow: 0.9, sheerStern: 0.7, bowKeelUp: 0.7, sternKeelUp: 0.5, bowRake: 0.5, sternRake: 0.35,
    waterline: { y: 0.35, color: 0x3a3128, fade: 1.0 },
  });
  bag.add(geo, M.hullKor); geo.dispose();
  const NS = st.length;
  addKeel(bag, st, M.hullKorDark, { w: 0.34, h: 0.36 });
  addRudder(bag, st, M.hullKorDark, { w: 0.24, h: 2.8, d: 1.2, rake: 0.3 });
  addWales(bag, st, M.hullKorDark, { yOff: -0.08, h: 0.28, w: 0.24, xOut: 0.06, color: 0xa39e97 });
  addWales(bag, st, M.hullKorDark, { yOff: -0.85, h: 0.24, w: 0.2, xOut: 0.06, color: 0xa39e97 });
  addWales(bag, st, M.hullKorDark, { yOff: -1.62, h: 0.22, w: 0.18, xOut: 0.05, color: 0xa39e97 });
  addPlankLines(bag, st, M.hullKor, { yOffs: [-0.45, -1.22, -2.0], step: 0.03, band: 0.1, color: 0xd8d3cc });

  // 2) 상장 형상 + 하갑판(격군실)
  const S = makeSangjang(st, { i0: 0, i1: NS - 1, roomH: 1.65, sheerK: 0.55, over: 0.55, boardOut: 0.2 });
  const { z0, z1, gunY, xHull, upY, U } = S;
  const upMid = S.upMid;
  const lowDeck = buildDeck(st, { drop: 0.3, camber: 0.06, uvScale: TEX_SCALE.deckKor });
  bag.add(lowDeck, M.deckKor); lowDeck.dispose();
  // 기둥/멍에 z(2.5m 간격) · 노 구멍 z(8쌍)
  const postZs = []; for (let z = -13.75; z <= 13.76; z += 2.5) postZs.push(z);
  const oarZs = [-10, -7.5, -5, -2.5, 0, 2.5, 5, 7.5];
  buildLowerWorks(bag, S, { postZs, oarZs, oarY: 0.55, edgeMat: M.dancheong, edgeBand: true });
  // (격군실 내부 기둥은 방패판·상갑판에 완전히 가려져 보이지 않으므로 생략 — 정점 예산)
  addUpperDeck(bag, S, { camber: 0.06 });

  // 3) 상층 여장(방패판): 가로 널 + 요철 + 포문 6/현(진짜 개구·젖힌 덮개·걸이 로프) + 총안(개구감) + 기둥
  const shieldH = 1.3, portY = 0.72, wallThick = 0.15;
  const portZs = [-10.5, -6.3, -2.1, 2.1, 6.3, 10.5];
  const wallOff = S.over - 0.09;
  const wallLoop = S.loop(wallOff);
  const nSide = S.i1 - S.i0 + 1;
  // 3라운드: 좌현·(우현+선미) 두 열린 경로 — 양끝을 z0-wallOff / z1+wallOff 까지 연장해 선수·선미 가로벽이 귀틀 바깥선(총안·기둥·트림 자리)과 맞는다.
  //   앞 가로벽은 addBowWall(실제 개구 포문). through 포문 depth = 벽 두께 + 0.015 → 검은 안판이 벽 안쪽 면에 붙는다(갑판에서 떠 보이던 문제·위로 새는 틈 해소).
  const wallPathL = [{ x: xHull(z0) + wallOff, y: upY(z0), z: z0 - wallOff }, ...wallLoop.slice(0, nSide), { x: xHull(z1) + wallOff, y: upY(z1), z: z1 + wallOff }];
  const wallPathR = [{ x: -(xHull(z1) + wallOff), y: upY(z1), z: z1 + wallOff }, ...wallLoop.slice(nSide), { x: -(xHull(z0) + wallOff), y: upY(z0), z: z0 - wallOff }, wallPathL[0]];
  const bulwarkOpts = {
    h: shieldH, thick: wallThick,
    merlon: { h: 0.4, every: 2, len: 0.55, mat: M.hullKor },
    cap: { h: 0.07, over: 0.1, mat: M.hullKorDark },
    ports: portZs.map((z) => ({ z, y: portY, w: 0.7, h: 0.6, through: true, depth: wallThick + 0.015, open: 1.2, mat: M.black, frameMat: M.hullKorDark, lidMat: M.hullKor })),
  };
  addBulwark(bag, M.hullKor, wallPathL, bulwarkOpts);
  addBulwark(bag, M.hullKor, wallPathR, bulwarkOpts);
  // 포문 둘레 붉은 단청 테(틀 바깥) + 총안 + 여장 기둥
  const leftWall = S.sidePath(1, S.over - 0.015), rightWall = S.sidePath(-1, S.over - 0.015);
  for (const [path, sign] of [[leftWall, 1], [rightWall, -1]]) {
    for (const z of portZs) {
      const p = pathAtZ(path, z);
      addPortTrim(bag, p, p.N, p.y + portY, { w: 0.7 + 0.14, h: 0.6 + 0.14 });
    }
    for (let z = -12.5; z <= 12.5; z += 2.5) {
      if (portZs.some((pz) => Math.abs(pz - z) < 0.9)) continue;
      const p = pathAtZ(path, z);
      addLoophole(bag, p, p.N, p.y + 0.78, { w: 0.16, h: 0.26, jamb: 0 });   // 문설주 생략(정점 예산 -670)
    }
    for (const z of postZs) {
      const p = pathAtZ(path, z);
      bag.add(_box, M.hullKorDark, [p.x + p.N[0] * 0.02, p.y + shieldH / 2 + 0.05, p.z], [0, 0, 0], [0.14, shieldH + 0.1, 0.16]);
    }
  }
  // 앞 여장 벽(실제 개구 포문 2) + 앞·뒤 여장 기둥 + 선미 총안
  const uy1 = upY(z1), uy0 = upY(z0);
  const bowPortXs = [-1.6, 1.6];
  const bowFaceZ = addBowWall(bag, M.hullKor, {
    x0: -(xHull(z1) + wallOff) - wallThick / 2, x1: xHull(z1) + wallOff + wallThick / 2, zc: z1 + wallOff, y: uy1, h: shieldH, thick: wallThick,
    holes: bowPortXs.map((x) => ({ x, w: 0.7, h: 0.6, y: portY })), cap: { h: 0.07, over: 0.1, mat: M.hullKorDark },
    portOpts: { open: 1.2, mat: M.hullKorDark, frameMat: M.hullKorDark, innerMat: M.black, lidMat: M.hullKor },
  });
  for (const x of [-U(z1) + 0.3, -1.6 - 0.62, -1.6 + 0.62, 1.6 - 0.62, 1.6 + 0.62, U(z1) - 0.3]) bag.add(_box, M.hullKorDark, [x, uy1 + shieldH / 2 + 0.05, z1 + S.over - 0.02], [0, 0, 0], [0.16, shieldH + 0.1, 0.14]);
  for (const x of bowPortXs) addPortTrim(bag, { x, z: bowFaceZ }, [0, 1], uy1 + portY, { w: 0.84, h: 0.74, off: 0.012 });
  for (const x of [-3.2, 0, 3.2]) addLoophole(bag, { x, z: bowFaceZ }, [0, 1], uy1 + 0.8, { jamb: 0 });
  for (const x of [-U(z0) + 0.3, -1.5, 1.5, U(z0) - 0.3]) bag.add(_box, M.hullKorDark, [x, uy0 + shieldH / 2 + 0.05, z0 - S.over + 0.02], [0, 0, 0], [0.16, shieldH + 0.1, 0.14]);
  for (const x of [-3.0, 0, 3.0]) addLoophole(bag, { x, z: z0 - S.over + 0.015 }, [0, -1], uy0 + 0.8, { jamb: 0 });

  // 4) 포: 현측 6·6 — 포구가 개구 밖으로 0.5m(포가 앞끝이 벽 두께 안에 머무는 최대) 나오도록(벽 바깥면 U-0.015), 함수 2
  for (const [side, sign] of [['left', 1], ['right', -1]]) {
    for (const z of portZs) {
      const y = upY(z) + portY;
      cannonPoints.push(addCannonV3(bag, [sign * (U(z) + 0.5), y, z], side, { len: 2.0, r: 0.17, woodMat: M.hullKorDark }));
      // 포 뒤 탄약 상자·포탄(간헐)
      if (z === -6.3 || z === 6.3) addCrate(bag, [sign * (U(z) - 2.9), upY(z), z + 0.9], { w: 0.5, h: 0.4, d: 0.5, mat: M.hullKorDark, yaw: 0.2 * sign });
      if ((z === -2.1 && sign > 0) || (z === 10.5 && sign < 0)) for (let k = 0; k < 3; k++) bag.add(_sphLo, M.black, [sign * (U(z) - 2.4 + (k - 1) * 0.2), upY(z) + 0.1, z - 0.9 + (k % 2) * 0.1], [0, 0, 0], 0.1);
    }
  }
  // 함수 포 2: 포구가 개구 밖 0.5m(포가 앞끝이 벽 두께 안)
  for (const x of bowPortXs) cannonPoints.push(addCannonV3(bag, [x, uy1 + portY, bowFaceZ + 0.5], 'bow', { len: 2.0, r: 0.17, woodMat: M.hullKorDark }));
  // 3라운드 갑판 잡동사니: 포탄 더미(피라미드 4+1, 나무 틀) 2, 물통(밧줄 손잡이) 2, 밧줄 사림 — 함수 포 뒤·현측 포 사이·선미 승강구 옆
  addBallPile(bag, [0, upY(z1 - 3.4), z1 - 3.4], 0.15);
  addBallPile(bag, [-U(-8.4) + 2.4, upY(-8.2), -8.2], -0.4);
  addBucket(bag, [U(-8.5) - 1.9, upY(-7.6), -7.6]);
  addBucket(bag, [2.2, upY(-12.6), -12.6], 0.7);
  addRopeCoil(bag, [-U(4.6) + 1.9, upY(4.6), 4.6], { r: 0.26, turns: 3, layers: 2 });

  // 5) 장대(將臺): 단(귀틀 위 마루) → 기둥 4 + 창방(단청) + 공포 → 팔작 기와지붕. 난간·사다리·북·지휘관·등
  const jx = 0, jz = 0.2, pw = 5.0, pd = 4.4, ph = 0.9;
  const pY = upMid + ph;
  // 단 밑 기둥·마루
  for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) bag.add(_box, M.hullKorDark, [jx + sx * (pw / 2 - 0.2), upMid + ph / 2, jz + sz * (pd / 2 - 0.2)], [0, 0, 0], [0.22, ph, 0.22]);
  bag.add(_box, M.hullKorDark, [jx, pY - 0.16, jz], [0, 0, 0], [pw + 0.1, 0.16, 0.16]);
  bag.add(_box, M.deckKor, [jx, pY - 0.06, jz], [0, 0, 0], [pw + 0.3, 0.12, pd + 0.3], null, { uvScale: TEX_SCALE.deckKor });
  addDancheongBeam(bag, [jx + pw / 2 + 0.15, pY - 0.13, jz - pd / 2 - 0.15], [jx + pw / 2 + 0.15, pY - 0.13, jz + pd / 2 + 0.15], 0.06, 0.16);
  addDancheongBeam(bag, [jx - pw / 2 - 0.15, pY - 0.13, jz - pd / 2 - 0.15], [jx - pw / 2 - 0.15, pY - 0.13, jz + pd / 2 + 0.15], 0.06, 0.16);
  addDancheongBeam(bag, [jx - pw / 2 - 0.15, pY - 0.13, jz + pd / 2 + 0.15], [jx + pw / 2 + 0.15, pY - 0.13, jz + pd / 2 + 0.15], 0.06, 0.16);
  addDancheongBeam(bag, [jx - pw / 2 - 0.15, pY - 0.13, jz - pd / 2 - 0.15], [jx + pw / 2 + 0.15, pY - 0.13, jz - pd / 2 - 0.15], 0.06, 0.16);
  // 난간(적 기둥·녹 가로대) — 앞쪽 계단 자리 비움
  const rw = pw / 2 + 0.1, rd = pd / 2 + 0.1;
  const rail = [];
  for (let i = 0; i <= 4; i++) rail.push({ x: jx - rw + (2 * rw * i) / 4, y: pY, z: jz - rd });
  for (let i = 1; i <= 4; i++) rail.push({ x: jx + rw, y: pY, z: jz - rd + (2 * rd * i) / 4 });
  rail.push({ x: jx + 0.7, y: pY, z: jz + rd });
  addRailingC(bag, rail, { h: 0.8, rails: [1, 0.55], railR: 0.035, postW: 0.1, postColor: C_RED, railColor: C_GREEN });
  const rail2 = [{ x: jx - 0.7, y: pY, z: jz + rd }, { x: jx - rw, y: pY, z: jz + rd }];
  for (let i = 1; i <= 4; i++) rail2.push({ x: jx - rw, y: pY, z: jz + rd - (2 * rd * i) / 4 });
  addRailingC(bag, rail2, { h: 0.8, rails: [1, 0.55], railR: 0.035, postW: 0.1, postColor: C_RED, railColor: C_GREEN });
  // 계단(앞)
  addStairs(bag, M.hullKorDark, { pos: [jx, upMid, jz + rd + 1.35], yaw: Math.PI, steps: 4, w: 1.2, rise: ph / 4, run: 0.33 });
  // 기둥 4 + 창방(단청) + 평방 + 공포
  const cx = pw / 2 - 0.55, cz = pd / 2 - 0.5, ch = 2.45;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    bag.add(_cyl8, JM.paint, [jx + sx * cx, pY + ch / 2, jz + sz * cz], [0, 0, 0], [0.15, ch, 0.15], C_RED);
    bag.add(_box, JM.paint, [jx + sx * cx, pY + 0.06, jz + sz * cz], [0, 0, 0], [0.4, 0.12, 0.4], 0x8a8478); // 주춧돌
  }
  const bY = pY + ch - 0.2;
  addDancheongBeam(bag, [jx + cx, bY, jz - cz], [jx + cx, bY, jz + cz], 0.16, 0.36);
  addDancheongBeam(bag, [jx - cx, bY, jz - cz], [jx - cx, bY, jz + cz], 0.16, 0.36);
  addDancheongBeam(bag, [jx - cx, bY, jz + cz], [jx + cx, bY, jz + cz], 0.16, 0.36);
  addDancheongBeam(bag, [jx - cx, bY, jz - cz], [jx + cx, bY, jz - cz], 0.16, 0.36);
  bag.add(_box, JM.paint, [jx, bY + 0.26, jz], [0, 0, 0], [cx * 2 + 0.3, 0.14, 0.2], C_GREEN);
  bag.add(_box, JM.paint, [jx, bY + 0.26, jz], [0, 0, 0], [0.2, 0.14, cz * 2 + 0.3], C_GREEN);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    bag.add(_box, JM.paint, [jx + sx * cx, bY + 0.26, jz + sz * cz], [0, 0, 0], [0.5, 0.14, 0.5], C_GREEN);
    bag.add(_box, JM.paint, [jx + sx * cx, bY + 0.42, jz + sz * cz], [0, 0, 0], [0.7, 0.18, 0.7], C_BLUE);   // 공포(주두)
  }
  for (const sx of [-1, 1]) bag.add(_box, JM.paint, [jx + sx * cx, bY + 0.42, jz], [0, 0, 0], [0.5, 0.18, 0.5], C_BLUE);
  for (const sz of [-1, 1]) bag.add(_box, JM.paint, [jx, bY + 0.42, jz + sz * cz], [0, 0, 0], [0.5, 0.18, 0.5], C_BLUE);
  // 뒷벽(격자 창살) — 지휘소 뒤판
  bag.add(_box, JM.paint, [jx, pY + ch * 0.55, jz - cz - 0.05], [0, 0, 0], [cx * 2 - 0.3, ch * 0.9, 0.06], C_WHITE);
  for (let i = -3; i <= 3; i++) bag.add(_box, JM.paint, [jx + i * 0.55, pY + ch * 0.55, jz - cz - 0.09], [0, 0, 0], [0.05, ch * 0.9, 0.04], C_DARKRED);
  for (let i = -3; i <= 3; i++) bag.add(_box, JM.paint, [jx, pY + ch * 0.55 + i * 0.3, jz - cz - 0.09], [0, 0, 0], [cx * 2 - 0.3, 0.05, 0.04], C_DARKRED);
  const roofY = bY + 0.55;
  addRoof(bag, { pos: [jx, roofY, jz], w: cx * 2 + 0.6, d: cz * 2 + 0.6, h: 1.35, ridge: 0.34, over: 0.95, curve: 0.5, upturn: 0.32, tileMat: M.tile, woodMat: M.hullKorDark, ridgeMat: M.black });
  // 처마 밑 발광 등롱(앞 2모서리) + 북 + 지휘관(이순신: 붉은 융복·갓·영기) + 고수 + 군관
  for (const sx of [-1, 1]) addLanternLit(bag, [jx + sx * (cx + 0.5), roofY - 0.66, jz + cz + 0.5], { r: 0.19, h: 0.3, hang: 0.26 });
  addDrum(bag, [jx + 1.3, pY, jz + 0.9], { r: 0.42, h: 0.6, yaw: 0.35 });
  addCrewV2(bag, [jx + 1.35, pY, jz - 0.05], { yaw: Math.PI, pose: 'stand', faction: 'joseon', seed: 1 });
  addCrewV2(bag, [jx - 0.4, pY, jz + 0.95], { yaw: 0.15, pose: 'officer', faction: 'joseon', seed: 2 });
  addCrewV2(bag, [jx - 1.5, pY, jz - 0.9], { yaw: 0.6, pose: 'stand', faction: 'joseon', seed: 3 });
  // 단 밑 보관(상자·통)
  addCrate(bag, [jx - 1.2, upMid, jz + 0.2], { w: 0.8, h: 0.6, d: 0.8, mat: M.hullKorDark, yaw: 0.2 });
  addBarrel(bag, [jx + 1.3, upMid, jz - 0.5], { r: 0.3, h: 0.7, mat: M.hullKorDark });

  // 6) 돛대 2 + 한선 사각돛(대나무 활대) + 로프
  const zMain = -7.0, zFore = 8.6;
  const mainTop = upMid + 13.6, foreTop = upMid + 11.6;
  const mastMain = addMast(bag, { z: zMain, base: upMid, top: mainTop, r: 0.28, mat: M.hullKorDark, bands: 3, knobMat: M.black });
  const mastFore = addMast(bag, { z: zFore, base: upMid, top: foreTop, r: 0.25, mat: M.hullKorDark, bands: 3, knobMat: M.black });
  // 돛대 밑 받침(멍에 위 각재) + 밑동 쐐기 판
  for (const z of [zMain, zFore]) {
    bag.add(_box, M.hullKorDark, [0, upMid + 0.2, z], [0, 0, 0], [1.6, 0.4, 0.9]);
    bag.add(_box, M.hullKorDark, [0, upMid + 0.55, z], [0, 0, 0], [0.9, 0.3, 0.7]);
  }
  const sailA = addSail(group, { pos: [0, mainTop - 0.9, zMain], w: 7.4, h: 9.0, kind: 'junk', battens: 6, bulge: 0.075, sparMat: M.hullKorDark });
  const sailB = addSail(group, { pos: [0, foreTop - 0.9, zFore], w: 6.2, h: 7.6, kind: 'junk', battens: 5, bulge: 0.075, sparMat: M.hullKorDark });
  sails.push(sailA, sailB);
  // 스테이(앞·뒤·마스트 사이) + 슈라우드(현측 3/마스트/현) + 활대 끝 → 마스트 톱(리프트)
  addRigging(bag, [0, mainTop - 0.3, zMain], [0, uy0 + shieldH, z0 - 0.2], { r: 0.035, sag: 0.35, segs: 4 });
  addRigging(bag, [0, mainTop - 0.3, zMain], [0, foreTop - 0.3, zFore], { r: 0.035, sag: 0.4, segs: 5 });
  addRigging(bag, [0, foreTop - 0.3, zFore], [0, uy1 + shieldH, z1 + 0.2], { r: 0.035, sag: 0.35, segs: 4 });
  for (const sign of [-1, 1]) {
    // 슈라우드 3줄/현: 뒤 2줄은 줄사다리(래트라인), 앞 1줄은 홑줄. 밑동은 여장 위 핀 레일
    const rlMain = zMain - 1.5, rlFore = zFore - 0.9;
    addRatlines(bag, [sign * (U(rlMain) - 0.25), upY(rlMain) + shieldH, rlMain], [sign * 0.12, mainTop - 0.7, zMain - 0.15], { w: 1.7, wTop: 0.3, rungs: 9, r: 0.028, rungR: 0.013, sag: 0 });
    addRatlines(bag, [sign * (U(rlFore) - 0.25), upY(rlFore) + shieldH, rlFore], [sign * 0.12, foreTop - 0.7, zFore - 0.1], { w: 1.5, wTop: 0.28, rungs: 8, r: 0.028, rungR: 0.013, sag: 0 });
    addRigging(bag, [sign * 0.1, mainTop - 0.6, zMain], [sign * (U(zMain + 1.2) - 0.25), upY(zMain + 1.2) + shieldH, zMain + 1.2], { r: 0.03 });
    addRigging(bag, [sign * 0.1, foreTop - 0.6, zFore], [sign * (U(zFore + 2.0) - 0.25), upY(zFore + 2.0) + shieldH, zFore + 2.0], { r: 0.03 });
    addRigging(bag, [sign * 3.7, mainTop - 0.9, zMain], [0, mainTop - 0.15, zMain], { r: 0.025 });
    addRigging(bag, [sign * 3.1, foreTop - 0.9, zFore], [0, foreTop - 0.15, zFore], { r: 0.025 });
    // 밧줄 걸이(핀 레일) 현측 — 슈라우드 밑동
    for (const zz of [rlMain - 0.85, rlMain + 0.85, zMain + 1.2, rlFore - 0.75, rlFore + 0.75, zFore + 2.0]) bag.add(_box, M.hullKorDark, [sign * (U(zz) - 0.25), upY(zz) + shieldH - 0.05, zz], [0, 0, 0], [0.22, 0.1, 0.36]);
  }

  // 7) 노 8쌍 — 하층 방패판 노 구멍에서 나온다(pivot = 노 구멍)
  const oarList = [];
  for (const [side, sign] of [['left', 1], ['right', -1]]) {
    oarZs.forEach((z, i) => oarList.push({ pos: new THREE.Vector3(sign * (xHull(z) + S.boardOut + 0.1), gunY(z) + 0.55, z), side, phase: i * 0.08 }));
  }
  const oars = addOars(group, oarList, { mat: M.hullKorDark, len: 6.6, r: 0.075, tilt: 0.6 });
  fixOarColors(group);

  // 8) 갑판 소품·병사
  addAnchor(bag, [-U(z1) + 0.9, uy1 + 1.45, z1 - 1.0], { size: 1.5, yaw: 0.25, tilt: 0.15, mat: M.black });
  // 닻줄: 여장 너머로 뱃머리를 타고 내려가 수면으로
  cylBetween(bag, M.rope, [-U(z1) + 0.9, uy1 + 2.1, z1 - 1.0], [-U(z1) + 0.6, uy1 + shieldH + 0.05, z1 + S.over], 0.035);
  cylBetween(bag, M.rope, [-U(z1) + 0.6, uy1 + shieldH + 0.05, z1 + S.over + 0.02], [-xHull(z1) * 0.55, gunY(z1) - 0.4, st[NS - 1].z + 0.62], 0.035);
  cylBetween(bag, M.rope, [-xHull(z1) * 0.55, gunY(z1) - 0.4, st[NS - 1].z + 0.62], [-xHull(z1) * 0.5, -0.3, st[NS - 1].z + 0.9], 0.035);
  addGwimyeon(bag, st, { w: 2.4, h: 1.5, yc: 1.95, bowRake: 0.5 });
  for (const x of [-1.2, 1.2]) addTaegeuk(bag, st, { d: 0.95, yc: 1.95, x, sternRake: 0.35 });   // 키 기둥 양옆
  // 예비 노(현측에 눕혀 쌓음) + 물통
  for (let i = 0; i < 3; i++) bag.add(_cyl6, M.hullKorDark, [U(-3) - 1.35 - i * 0.05, upY(-3) + 0.09 + (i === 2 ? 0.16 : 0), -3.5 + (i - 1) * 0.12], [Math.PI / 2, 0.02 * i, 0], [0.07, 6.0, 0.07], 0xb5b0a8);
  for (const [x, z] of [[-U(2) + 1.3, 2.4], [1.9, -9.6]]) { bag.add(_cyl8, M.painted, [x, upY(z) + 0.2, z], [0, 0, 0], [0.22, 0.4, 0.22], 0x6b665e); bag.add(_cyl8, M.painted, [x, upY(z) + 0.41, z], [0, 0, 0], [0.19, 0.02, 0.19], 0x2f5a7a); }
  addRopeCoil(bag, [-U(z1) + 1.9, uy1, z1 - 1.5], { r: 0.34 });
  addRopeCoil(bag, [U(z0) - 1.3, uy0, z0 + 1.1], { r: 0.3 });
  addRopeCoil(bag, [1.6, upMid, zFore - 1.6], { r: 0.28 });
  addBarrel(bag, [U(z1) - 1.0, upY(z1 - 2.6), z1 - 2.6], { r: 0.34, h: 0.85, mat: M.hullKorDark });
  addBarrel(bag, [U(z1) - 1.8, upY(z1 - 2.4), z1 - 2.4], { r: 0.34, h: 0.85, mat: M.hullKorDark, lying: true, yaw: 0.4 });
  addCrate(bag, [-U(z0) + 1.0, uy0, z0 + 2.4], { w: 0.9, h: 0.7, d: 0.9, mat: M.hullKorDark, yaw: 0.3 });
  addCrate(bag, [-U(z0) + 1.0, uy0 + 0.7, z0 + 2.4], { w: 0.7, h: 0.5, d: 0.7, mat: M.hullKorDark, yaw: -0.2 });
  addHatch(bag, M.hullKorDark, { pos: [0, upY(-11.5), -11.5], w: 1.4, d: 1.8, h: 0.28 });
  addHatch(bag, M.hullKorDark, { pos: [0, upY(4.5), 4.5], w: 1.2, d: 1.5, h: 0.26 });
  addLadder(bag, M.hullKorDark, { from: [0.9, upY(-11.5) - 1.9, -11.5], to: [0.9, upY(-11.5) + 0.35, -11.5], w: 0.5, rungs: 5 });
  // 병사 v2(활·창·총통·포수·군관) — 여장 뒤(바깥을 향해) + 포 옆 + 돛대 옆.  yaw: +X(좌현) 을 보려면 +π/2, -X(우현) 은 -π/2
  const crewSpots = [
    [U(9) - 0.8, 8.6, 'archer', Math.PI / 2 - 0.1], [U(4.5) - 0.85, 4.4, 'spear', Math.PI / 2], [U(-4) - 0.8, -4.2, 'archer', Math.PI / 2 + 0.2], [U(-8.5) - 0.8, -8.6, 'gunner', Math.PI / 2],
    [-U(8) + 0.8, 8.2, 'spear', -Math.PI / 2], [-U(0) + 0.8, 0.2, 'archer', -Math.PI / 2 - 0.1], [-U(-4.5) + 0.8, -4.4, 'gunner', -Math.PI / 2], [-U(-9) + 0.8, -9.2, 'archer', -Math.PI / 2 + 0.15],
    [U(6.3) - 2.0, 6.3 - 1.0, 'stand', Math.PI / 2 + 0.4],                                     // 포수(포 옆)
    [1.4, z1 - 1.6, 'spear', 0.1], [-2.6, z1 - 2.4, 'officer', 0.5],
  ];
  crewSpots.forEach(([x, z, pose, yaw], i) => addCrewV2(bag, [x, upY(z), z], { yaw, pose, faction: 'joseon', seed: i + 10 }));
  // 선수·선미 여장 기둥에 매단 발광 등롱(야간 식별)
  addLanternLit(bag, [U(z1 - 0.9) - 0.5, upY(z1 - 0.9) + shieldH + 0.35, z1 - 0.9], { r: 0.17, h: 0.28, hang: 0.08 });
  addLanternLit(bag, [-U(z0 + 0.9) + 0.5, upY(z0 + 0.9) + shieldH + 0.35, z0 + 0.9], { r: 0.17, h: 0.28, hang: 0.08 });
  for (const [x, z] of [[U(z1 - 0.9) - 0.5, z1 - 0.9], [-U(z0 + 0.9) + 0.5, z0 + 0.9]]) {
    // 등롱 걸이: 여장 위 짧은 기둥 + 가로 팔
    bag.add(_box, M.hullKorDark, [x + (x > 0 ? 0.25 : -0.25), upY(z) + shieldH + 0.4, z], [0, 0, 0], [0.08, 0.8, 0.08]);
    bag.add(_box, M.hullKorDark, [x + (x > 0 ? 0.1 : -0.1), upY(z) + shieldH + 0.78, z], [0, 0, 0], [0.4, 0.06, 0.06]);
  }
  // 방패(여장 안쪽 걸이)
  // (3라운드: 포문 z(±2.1/±6.3/±10.5) 사이에 걸어 개구를 가리지 않게)
  [-12.6, 0, 12.6].forEach((z, i) => addShield(bag, [U(z) - 0.22, upY(z) + 0.9, z], { r: 0.4, yaw: Math.PI / 2, color: i % 2 ? C_RED : C_BLUE }));
  [-12.6, 4.2, 12.6].forEach((z, i) => addShield(bag, [-U(z) + 0.22, upY(z) + 0.9, z], { r: 0.4, yaw: -Math.PI / 2, color: i % 2 ? C_BLUE : C_RED }));

  // 9) 깃발: 帥 수자기(주돛대 톱) + 오방 삼각기 4(여장 네 모서리)
  flags.push(addFlag(bag, group, { pos: [0, mainTop, zMain], poleH: 2.4, poleR: 0.045, w: 3.0, h: 2.1, mat: M.flagSu, dir: 1, knob: false }));
  bag.add(_sph, JM.paint, [0, mainTop + 2.46, zMain], [0, 0, 0], 0.11, C_YELLOW);
  flags.push(addPennant(bag, group, { pos: [U(z0) - 0.45, uy0 + shieldH, z0 + 0.4], poleH: 3.2, w: 1.7, h: 0.95, uv: [0.0, 0, 0.2, 1], dir: -1 }));
  flags.push(addPennant(bag, group, { pos: [-U(z0) + 0.45, uy0 + shieldH, z0 + 0.4], poleH: 3.2, w: 1.7, h: 0.95, uv: [0.2, 0, 0.4, 1], dir: 1 }));
  flags.push(addPennant(bag, group, { pos: [U(z1) - 0.45, uy1 + shieldH, z1 - 0.4], poleH: 2.8, w: 1.5, h: 0.85, uv: [0.4, 0, 0.6, 1], dir: -1 }));
  flags.push(addPennant(bag, group, { pos: [-U(z1) + 0.45, uy1 + shieldH, z1 - 0.4], poleH: 2.8, w: 1.5, h: 0.85, uv: [0.6, 0, 0.8, 1], dir: 1 }));

  // 장대 처마 밑/단 밑 어둡게
  const extraAO = (x, y, z) => {
    let f = 1;
    if (Math.abs(x - jx) < cx + 0.8 && Math.abs(z - jz) < cz + 0.8 && y > pY - 0.2 && y < roofY - 0.05) f *= lerp(0.72, 1, clamp((roofY - 0.05 - y) / 1.6, 0, 1));
    if (Math.abs(x - jx) < pw / 2 && Math.abs(z - jz) < pd / 2 && y > upMid - 0.05 && y < pY - 0.05) f *= 0.72;
    return f;
  };
  bag.build(group, { ao: makeSangjangAO(S, extraAO) });
  return finishShip(group, { type: 'panokseon', deckY: upMid, cannonPoints, sails, flags, oars, cannons: [], length: spec.length, beam: spec.beam });
}

// ══════════════════════════════════════════════════════════════════════════════
// 거북선
// ══════════════════════════════════════════════════════════════════════════════
// 철갑 지붕 loft: 길이 방향 t∈[0,1] 에 대해 반폭 W(t)·높이 H(t)·밑 baseY(t) 를 주면 초타원(n) 아치 링을 로프트.
// 양끝은 별도 캡(수직 목판, 반아치 부채꼴). 반환 { geo(iron UV), capGeo, sample(t, ak) }
function buildTurtleRoof({ zA, zB, W, H, baseY, n = 2.6, NA = 21, NZ = 36 }) {
  const pos = [], uv = [], idx = [];
  const rings = [];
  const pw = 2 / n;
  const ringPt = (t, ak) => {
    const z = lerp(zA, zB, t), w = W(t), h = H(t), by = baseY(t);
    const a = ak * Math.PI, c = Math.cos(a), s = Math.sin(a);
    const x = w * Math.sign(c) * Math.pow(Math.abs(c), pw), y = by + h * Math.pow(Math.abs(s), pw);
    // 초타원 법선 ∝ (x^(n-1)/W^n, y'^(n-1)/H^n)
    const xn = Math.abs(x) / w, yn = Math.max(0, (y - by)) / h;
    let nx = Math.pow(xn, n - 1) / w * Math.sign(x), ny = Math.pow(yn, n - 1) / h;
    const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    return { x, y, z, nx, ny };
  };
  for (let i = 0; i < NZ; i++) {
    const t = i / (NZ - 1);
    const ring = [];
    let arc = 0;
    for (let k = 0; k < NA; k++) {
      const p = ringPt(t, k / (NA - 1));
      if (k > 0) arc += Math.hypot(p.x - ring[k - 1].x, p.y - ring[k - 1].y);
      ring.push(p);
      pos.push(p.x, p.y, p.z);
      uv.push(p.z / TEX_SCALE.iron.u, arc / TEX_SCALE.iron.v);
    }
    rings.push(ring);
  }
  for (let i = 0; i < NZ - 1; i++) for (let k = 0; k < NA - 1; k++) {
    const a = i * NA + k, b = (i + 1) * NA + k;
    const p = rings[i][k];
    pushQuad(pos, idx, a, b, b + 1, a + 1, [p.nx, p.ny + 0.2, 0]);
  }
  const geo = toGeo(pos, uv, idx);
  // 캡(목판): 링 + 중심(0, baseY, z) 부채꼴
  const cpos = [], cuv = [], cidx = [];
  for (const [i, wz] of [[0, -1], [NZ - 1, 1]]) {
    const ring = rings[i], base = cpos.length / 3;
    const t = i / (NZ - 1), by = baseY(t), z = lerp(zA, zB, t);
    for (const p of ring) { cpos.push(p.x, p.y, p.z); cuv.push(p.y / TEX_SCALE.woodKor.u, p.x / TEX_SCALE.woodKor.v); }
    cpos.push(0, by, z); cuv.push(by / TEX_SCALE.woodKor.u, 0);
    const c = base + ring.length;
    for (let k = 0; k < ring.length - 1; k++) pushTri(cpos, cidx, c, base + k, base + k + 1, [0, 0, wz]);
  }
  const capGeo = toGeo(cpos, cuv, cidx);
  return { geo, capGeo, sample: ringPt };
}

// 용머리 v3 — 곡선 로프트 재조각. 로컬 원점 = 목 밑동(지붕 캡 안), +Z 전방. 반환 입(연기 지점) 로컬 좌표
//   목(S자 테이퍼 튜브 + 비늘 릴리프(3링=비늘 1줄 벽돌 배열) + 밝은 배 + 등지느러미) → 두상(위턱: 앞으로 길고 콧등 융기·눈두덩·정수리 비늘, 아래턱: 벌림)
//   이빨(굽은 로프트 22 + 송곳니 4), 입술선 2/현, 뿔 2(위로 솟았다 뒤로 길게 눕는 마디 테이퍼), 갈기 7(납작 칼날 로프트), 수염 2(가는 곡선),
//   눈(눈구멍 테 + 눈두덩 + 주름 2 + 금 구 + 검은 동공), 콧구멍 2, 입안(정점색 짙은 적) + 혀.
//   재질: 피부(목·두상·턱·볼) = JM.dragon(비늘 노멀맵 × 정점색), 나머지 유기 부품 = M.painted(정점색), 금 포인트 M.gold.
const D_BODY = 0x8a3b2a, D_BODY2 = 0x74301f, D_BELLY = 0xb98a58, D_MOUTH = 0x4a140f, D_TONGUE = 0x9a3838, D_TOOTH = 0xefe6d2, D_MANE = 0x2f6b5c, D_LIP = 0x5a2016;
// 비늘 릴리프(3라운드): 로프트 격자에서 (링 i + 둘레 k) 짝수 정점 = 비늘 중심(볼록·밝음·법선 뒤로), 홀수 = 비늘 경계(오목·어둡고·법선 앞으로 = 겹친 비늘의 앞 단차).
//   정점 격자 다이아몬드 체커 → 명암·변위·법선이 함께 비늘 무늬를 만든다. radial 은 짝수여야 이음매(k=0/k=radial) 패리티가 맞는다.
//   mask(t, a) ∈ [0,1] 로 부위별 세기 조절(입천장·배 등은 0). amp: 변위(m), tl: 법선 기울기, shade: 경계 어둡기 비율.
//   rows=3 모드(목): 링 3개가 비늘 한 줄(자유 가장자리 → 몸통 → 뿌리 홈), 줄마다 둘레 반 칸씩 엇갈림(벽돌 배열) → 겹친 비늘 줄이 읽힌다.
function scaleRelief(segs, radial, { amp = 0.028, tl = 0.32, shade = 0.8, mask = null, rows = 2 } = {}) {
  const m = (t, a) => (mask ? mask(t, a) : 1);
  if (rows === 3) {
    const kOf = (a) => Math.round((a / (Math.PI * 2)) * radial);
    const info = (t, a) => { const i = Math.round(t * segs); const r = i % 3, g = Math.floor(i / 3); const c = ((kOf(a) + (g % 2)) % 2 === 0) ? 1 : 0; return [r, c]; };
    // r0 = 자유 가장자리(가장 높음, 단차 면은 뒤(-T)를 향함), r1 = 몸통(앞으로 갈수록 낮아짐), r2 = 뿌리 홈(가장 낮고 어둡다). c=1 비늘 중심 열, c=0 옆 열(경계)
    return {
      bump: (t, a) => { const [r, c] = info(t, a); const w = m(t, a); return (r === 0 ? (c ? amp : amp * 0.55) : r === 1 ? (c ? amp * 0.45 : amp * 0.15) : -amp * 0.5) * w; },
      tilt: (t, a) => { const [r, c] = info(t, a); const w = m(t, a); return [(r === 0 ? -tl : r === 1 ? tl * 0.45 : tl * 0.7) * w, (c ? 0 : (kOf(a) % 2 ? 1 : -1) * tl * 0.25 * w)]; },
      shade: (t, a) => { const [r, c] = info(t, a); return 1 - (1 - (r === 0 ? (c ? 1 : 0.92) : r === 1 ? (c ? 0.96 : 0.88) : shade)) * m(t, a); },
    };
  }
  const cell = (t, a) => ((Math.round(t * segs) + Math.round((a / (Math.PI * 2)) * radial)) % 2 === 0 ? 1 : 0);
  return {
    bump: (t, a) => (cell(t, a) ? amp : -amp * 0.35) * m(t, a),
    tilt: (t, a) => { const w = m(t, a); return cell(t, a) ? [-tl * w, 0] : [tl * 0.6 * w, 0]; },
    shade: (t, a) => 1 - (1 - (cell(t, a) ? 1 : shade)) * m(t, a),
  };
}
function buildDragonHead(bag) {
  const gold = M.gold, pm = M.painted, dm = JM.dragon;   // dm: 비늘 노멀맵 피부(목·두상·아래턱)
  const _c1 = new THREE.Color(), _c2 = new THREE.Color();
  const mixC = (a, b, f) => { _c1.set(a); _c2.set(b); _c1.lerp(_c2, clamp(f, 0, 1)); return [_c1.r, _c1.g, _c1.b]; };
  // ── 목: S 자로 올라와 앞으로 뻗음. 비늘 릴리프(변위+법선 기울임+명암 체커), 배(아래) 는 밝은 황토(비늘 약하게)
  const neckSegs = 18, neckRad = 20;
  const neckSc = scaleRelief(neckSegs, neckRad, { rows: 3, amp: 0.022, tl: 0.28, shade: 0.82, mask: (t, a) => 1 - 0.6 * clamp((-Math.sin(a) - 0.45) / 0.5, 0, 1) });   // 3라운드 후반: 노멀맵 비늘이 주역 → 정점 릴리프는 큰 비늘 줄 실루엣만
  const neck = loftCurve([[0, -0.4, -0.35], [0, 0.35, 0.05], [0, 1.0, 0.5], [0, 1.6, 1.0], [0, 2.0, 1.55], [0, 2.1, 1.95]], {
    rad: (t) => [lerp(0.6, 0.42, t) * (1 + 0.06 * Math.sin(t * Math.PI)), lerp(0.66, 0.46, t)],
    segs: neckSegs, radial: neckRad, n: 2.2, bump: neckSc.bump, tilt: neckSc.tilt, uvs: [5, 6],
    colorFn: (t, a) => {
      const belly = clamp((-Math.sin(a) - 0.45) / 0.5, 0, 1) * 0.55;                              // 아래(목구멍 쪽) = 배, 은은하게
      const base = mixC(D_BODY, D_BELLY, belly);
      const k = neckSc.shade(t, a) * (1 - 0.05 * Math.sin(t * 7.3 + a * 2.1));                   // 비늘 명암 + 은은한 색 변주
      return [base[0] * k, base[1] * k, base[2] * k];
    },
  });
  bag.add(neck, dm); neck.dispose();
  // 목 금 테(지붕 캡에서 나오는 자리 바로 위) + 등지느러미(녹, 4 칼날)
  { const q = new THREE.Quaternion().setFromUnitVectors(_Y, new THREE.Vector3(0, 0.66, 0.5).normalize());
    bag.add(_cyl8, gold, [0, 1.15, 0.6], q, [0.65, 0.12, 0.67]); }   // 비늘 변위(+0.025) 바깥으로
  for (let i = 0; i < 4; i++) {
    const t = 0.25 + i * 0.16;
    const y = lerp(0.35, 2.05, (t - 0.25) / 0.64) + 0.55, z = lerp(0.05, 1.7, (t - 0.25) / 0.64) - 0.25;
    const fin = loftCurve([[0, y, z], [0, y + 0.22, z - 0.12], [0, y + 0.36, z - 0.32]], { rad: (s) => [0.03 * (1 - s), 0.09 * (1 - s * 0.9)], segs: 3, radial: 5, n: 2, colorFn: () => D_MANE });
    bag.add(fin, pm); fin.dispose();
  }
  // ── 위턱/두개골: 뒤통수(목 위) → 눈두덩(가장 넓음) → 콧등 융기 → 들린 코끝. 아래면(입천장) 은 짙은 적
  const skullCtrl = [[0, 1.85, 1.2], [0, 2.02, 1.7], [0, 2.08, 2.3], [0, 2.14, 2.85], [0, 2.12, 3.5]];
  const skullRad = (t) => {
    const rx = t < 0.35 ? lerp(0.58, 0.7, t / 0.35) : lerp(0.7, 0.36, (t - 0.35) / 0.65);
    const ry = t < 0.3 ? lerp(0.58, 0.6, t / 0.3) : lerp(0.6, 0.26, Math.pow((t - 0.3) / 0.7, 0.85));
    const tip = t > 0.85 ? Math.sqrt(1 - 0.62 * Math.pow((t - 0.85) / 0.15, 2)) : 1;   // 코끝 둥글림(평평한 캡 → 둥근 주둥이)
    return [rx * tip, ry * tip];
  };
  const skullBump = (t) => 0.11 * Math.exp(-Math.pow((t - 0.8) / 0.15, 2));                       // 콧등 융기(위로만)
  const skSegs = 14, skRad = 16;
  // 두상 비늘: 정수리·볼에만(입천장·코끝은 매끈), 뒤로 갈수록 강하게
  const skullSc = scaleRelief(skSegs, skRad, { amp: 0.014, tl: 0.2, shade: 0.86, mask: (t, a) => clamp((Math.sin(a) + 0.35) / 0.5, 0, 1) * clamp((0.85 - t) / 0.3, 0, 1) });
  const skull = loftCurve(skullCtrl, {
    rad: (t) => { const r = skullRad(t); return [r[0], r[1] + skullBump(t)]; },
    yOff: skullBump,
    segs: skSegs, radial: skRad, n: 2.7, bump: skullSc.bump, tilt: skullSc.tilt, uvs: [6, 4],
    colorFn: (t, a) => {
      const under = clamp((-Math.sin(a) - 0.25) / 0.35, 0, 1) * clamp((t - 0.25) / 0.15, 0, 1);  // 입천장(앞쪽 아래)
      const top = clamp((Math.sin(a) - 0.2) / 0.5, 0, 1);
      const base = mixC(D_BODY, D_BODY2, top * 0.7);
      if (under > 0.02) return mixC(base, D_MOUTH, under);
      const k = skullSc.shade(t, a);
      return [base[0] * k, base[1] * k, base[2] * k];
    },
  });
  bag.add(skull, dm); skull.dispose();
  // ── 아래턱: 경첩(두개골 뒤 아래) 에서 앞·아래로 크게 벌어짐(약 18°). 윗면(입 바닥) 짙은 적
  const jawCtrl = [[0, 1.34, 1.3], [0, 1.26, 1.85], [0, 1.12, 2.45], [0, 1.02, 2.95], [0, 1.0, 3.22]];
  const jawRad = (t) => [lerp(0.5, 0.3, t), lerp(0.22, 0.11, t)];
  const jaw = loftCurve(jawCtrl, {
    rad: jawRad, segs: 8, radial: 12, n: 2.4, uvs: [4, 3],
    colorFn: (t, a) => { const up = clamp((Math.sin(a) - 0.2) / 0.4, 0, 1) * clamp((t - 0.1) / 0.15, 0, 1); return up > 0.02 ? mixC(D_BODY, D_MOUTH, up) : mixC(D_BODY, D_BELLY, clamp((-Math.sin(a) - 0.4) / 0.4, 0, 1) * 0.4); },
  });
  bag.add(jaw, dm); jaw.dispose();
  // 볼(턱 관절 위 살집) 2 + 목구멍(입 안 뒤 어두운 덩어리) + 혀
  for (const s of [-1, 1]) {   // 볼: 비늘 피부 로프트(구 → 매끈한 덩어리로 튀던 것을 두상과 같은 재질로)
    const cheek = loftCurve([[s * 0.42, 1.6, 1.32], [s * 0.6, 1.72, 1.65], [s * 0.46, 1.86, 1.98]], { rad: (t) => [0.19 * Math.sin(Math.PI * t) + 0.01, 0.24 * Math.sin(Math.PI * t) + 0.01], segs: 5, radial: 8, n: 2.2, colorFn: () => D_BODY, uvs: [3, 1] });
    bag.add(cheek, dm); cheek.dispose();
  }
  bag.add(_sph, pm, [0, 1.6, 1.85], [0, 0, 0], [0.42, 0.34, 0.5], D_MOUTH);
  const tongue = loftCurve([[0, 1.36, 1.7], [0, 1.32, 2.3], [0, 1.28, 2.8], [0, 1.4, 3.05]], { rad: (t) => [lerp(0.2, 0.06, t), lerp(0.05, 0.03, t)], segs: 6, radial: 8, n: 2, colorFn: () => D_TONGUE });
  bag.add(tongue, pm); tongue.dispose();
  // ── 이빨: 위턱 아래 가장자리(아래로) 5/현 + 아래턱 위 가장자리(위로) 4/현 + 송곳니 + 앞니 — 같은 곡선에서 샘플
  //   3라운드: 곧은 원뿔 → 뒤(-Z)로 휘는 굽은 송곳니 로프트(밑동 반경 1·길이 1 단위, 스케일로 크기 조절)
  const toothCtrl = [[0, 0, 0], [0, -0.42, -0.03], [0, -0.76, -0.13], [0, -1.0, -0.3]];
  const toothUp = loftCurve(toothCtrl, { rad: (t) => 1.0 * (1 - t) * (1 - 0.35 * t) + 0.02, segs: 4, radial: 5, caps: true });      // 끝 -Y(위턱용)
  const toothLo = toothUp.clone().rotateZ(Math.PI);                                                                                   // 끝 +Y(아래턱용), 굽음은 그대로 -Z
  const skullCurve = new THREE.CatmullRomCurve3(skullCtrl.map(V3), false, 'centripetal');
  const jawCurve = new THREE.CatmullRomCurve3(jawCtrl.map(V3), false, 'centripetal');
  const _tp = new THREE.Vector3(), _tg = new THREE.Vector3(), _tn = new THREE.Vector3(), _tb = new THREE.Vector3(1, 0, 0);
  // 두상 로프트 표면 점(t, 둘레각 a; off 만큼 바깥) — loftCurve 와 같은 프레임/초타원(n 2.7) 공식
  const skullSurf = (t, a, off = 0) => {
    skullCurve.getPointAt(t, _tp); skullCurve.getTangentAt(t, _tg);
    _tn.crossVectors(_tg, _tb).normalize();
    const r = skullRad(t), pw = 2 / 2.7, ca = Math.cos(a), sa = Math.sin(a);
    const cx = Math.sign(ca) * Math.pow(Math.abs(ca), pw), sy = Math.sign(sa) * Math.pow(Math.abs(sa), pw);
    const dx = r[0] * cx, dyN = (r[1] + skullBump(t)) * sy;
    const l = Math.hypot(dx, dyN) || 1;
    const ox = dx + dx / l * off, oy = dyN + dyN / l * off + skullBump(t);
    return [_tp.x + ox, _tp.y + _tn.y * oy, _tp.z + _tn.z * oy];
  };
  const upperEdge = (t) => { skullCurve.getPointAt(t, _tp); const r = skullRad(t); return [r[0] - 0.07, _tp.y - r[1] + 0.03, _tp.z + 0.02]; };
  const lowerEdge = (t) => { jawCurve.getPointAt(t, _tp); const r = jawRad(t); return [r[0] - 0.05, _tp.y + r[1] - 0.02, _tp.z]; };
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const t = 0.45 + i * 0.12, [x, y, z] = upperEdge(t);
      const big = i === 1;                                                        // 송곳니
      bag.add(toothUp, pm, [s * x, y + 0.02, z], [0.1, 0, s * 0.1], big ? [0.055, 0.3, 0.05] : [0.036, 0.17, 0.034], D_TOOTH);
    }
    for (let i = 0; i < 4; i++) {
      const t = 0.5 + i * 0.14, [x, y, z] = lowerEdge(t);
      const big = i === 0;
      bag.add(toothLo, pm, [s * x, y - 0.02, z], [-0.15, 0, -s * 0.1], big ? [0.05, 0.28, 0.045] : [0.032, 0.16, 0.03], D_TOOTH);
    }
    // 앞니(코끝 아래) 2
    bag.add(toothUp, pm, [s * 0.1, 1.9, 3.34], [0.05, 0, 0], [0.032, 0.16, 0.03], D_TOOTH);
  }
  toothUp.dispose(); toothLo.dispose();
  // ── 입술선: 위턱 아래 가장자리·아래턱 위 가장자리를 따라 짙은 융기(가는 튜브) — 입 윤곽이 또렷해진다
  for (const s of [-1, 1]) {
    const upLip = [], loLip = [];
    for (let i = 0; i <= 5; i++) { const [x, y, z] = upperEdge(0.3 + i * 0.136); upLip.push([s * (x + 0.06), y - 0.005, z]); }
    upLip.push([s * 0.1, 1.95, 3.42]);
    for (let i = 0; i <= 4; i++) { const [x, y, z] = lowerEdge(0.32 + i * 0.16); loLip.push([s * (x + 0.05), y + 0.005, z]); }
    loLip.push([s * 0.1, 1.11, 3.28]);
    const lipA = loftCurve(upLip, { rad: (t) => [0.045, 0.03], segs: 8, radial: 6, colorFn: () => D_LIP });
    bag.add(lipA, pm); lipA.dispose();
    const lipB = loftCurve(loLip, { rad: (t) => [0.04, 0.026], segs: 7, radial: 6, colorFn: () => D_LIP });
    bag.add(lipB, pm); lipB.dispose();
  }
  // ── 눈: 눈두덩(돌출 능선) + 눈두덩 주름 2줄 + 금 안구 + 검은 동공 + 콧구멍
  for (const s of [-1, 1]) {
    const brow = loftCurve([[s * 0.42, 2.55, 1.55], [s * 0.6, 2.62, 1.85], [s * 0.66, 2.5, 2.2]], { rad: (t) => [0.14 * Math.sin(Math.PI * t) + 0.02, 0.1 * Math.sin(Math.PI * t) + 0.02], segs: 5, radial: 8, colorFn: () => D_BODY2 });
    bag.add(brow, pm); brow.dispose();
    // 주름: 눈두덩 안쪽(정수리 쪽) 두상 표면에 반쯤 묻힌 동심 호 2(짙은 색 가는 융기) — 찡그린 눈 주위 살집
    for (const [k, a] of [[0, 1.12], [1, 1.3]]) {
      const pts = [];
      for (let i = 0; i <= 3; i++) { const t = 0.12 + i * 0.1; const q = skullSurf(t, a + 0.06 * Math.sin(Math.PI * i / 3), 0.004); pts.push([s * q[0], q[1], q[2]]); }
      const wr = loftCurve(pts, { rad: (t) => [0.02 + 0.012 * Math.sin(Math.PI * t), 0.017 + 0.01 * Math.sin(Math.PI * t)], segs: 5, radial: 6, colorFn: () => (k ? D_BODY2 : D_LIP) });
      bag.add(wr, pm); wr.dispose();
    }
    bag.add(_sph, pm, [s * 0.58, 2.35, 1.95], [0, 0, 0], [0.22, 0.2, 0.23], D_LIP);           // 눈구멍(짙은 테 — 안구 뒤 살짝 큰 구)
    bag.add(_sph, gold, [s * 0.62, 2.36, 1.95], [0, 0, 0], [0.19, 0.17, 0.19]);
    bag.add(_sphLo, M.black, [s * 0.74, 2.38, 2.06], [0, 0, 0], 0.075);
    bag.add(_sphLo, M.black, [s * 0.15, 2.22, 3.43], [0, 0.5 * s, 0], [0.07, 0.05, 0.05]);      // 콧구멍(둥근 코끝 앞·위, 바깥으로 벌어짐)
    // 귀 지느러미(눈 뒤, 뒤·바깥으로 젖힘)
    const ear = loftCurve([[s * 0.55, 2.35, 1.35], [s * 0.85, 2.55, 1.05], [s * 1.05, 2.7, 0.75]], { rad: (t) => [0.03 * (1 - t) + 0.005, 0.16 * (1 - t * 0.85) + 0.01], segs: 4, radial: 6, colorFn: () => D_MANE });
    bag.add(ear, pm); ear.dispose();
    // 뿔: 이마에서 위로 솟았다가 길게 뒤로 누워 휘는 금색 테이퍼(끝 뾰족, 마디 릴리프) — 3라운드: 길이 1.2→2.4m, 갈기 위로 뒤로 뻗음
    const hornSegs = 12;
    const horn = loftCurve([[s * 0.30, 2.5, 1.5], [s * 0.40, 2.92, 1.34], [s * 0.54, 3.24, 0.8], [s * 0.70, 3.42, 0.1], [s * 0.86, 3.4, -0.7]], {
      rad: (t) => 0.12 * (1 - t) * (1 - t) + 0.10 * (1 - t) + 0.001, segs: hornSegs, radial: 8,
      bump: (t) => (t < 0.9 ? 0.02 * (1 - t) * (0.5 + 0.5 * Math.cos(t * hornSegs * Math.PI)) : 0),                       // 마디(6 링)
      tilt: (t) => [t < 0.9 ? 0.4 * Math.sin(t * hornSegs * Math.PI) : 0, 0],                                          // 법선 = -h'(t)·T (h = cos → +sin)
    });
    bag.add(horn, gold); horn.dispose();
    // 수염: 코끝 옆에서 바깥·뒤로 늘어지는 가는 금색 곡선
    const whisker = loftCurve([[s * 0.28, 2.0, 3.28], [s * 0.66, 2.02, 3.3], [s * 1.02, 1.86, 3.0], [s * 1.2, 1.55, 2.5], [s * 1.16, 1.3, 2.05]], { rad: (t) => 0.024 * (1 - t) + 0.006, segs: 9, radial: 5 });   // 바깥·뒤로 뻗다 처지는 S 곡선
    bag.add(whisker, gold); whisker.dispose();
  }
  // ── 갈기: 뒤통수에서 뒤·위로 휘는 납작한 갈래 7(적/녹 교대)
  for (let i = 0; i < 7; i++) {
    const th = (i - 3) * 0.32;                                          // 뒤통수 둘레 각(0 = 정수리)
    const x0 = Math.sin(th) * 0.5, y0 = 2.0 + Math.cos(th) * 0.58, z0 = 1.15;
    const mane = loftCurve([[x0, y0, z0], [x0 * 1.35, y0 + 0.4, z0 - 0.35], [x0 * 1.7, y0 + 0.62, z0 - 0.85], [x0 * 1.9, y0 + 0.66, z0 - 1.15]], {
      rad: (t) => [0.035 * (1 - t) + 0.004, 0.13 * (1 - t * 0.9) + 0.01], segs: 6, radial: 6, colorFn: () => (i % 2 ? D_MANE : D_BODY),
    });
    bag.add(mane, pm); mane.dispose();
  }
  return new THREE.Vector3(0, 1.45, 3.35);
}
// 거북 꼬리(선미): 뒤·위로 휘어 오르는 테이퍼 로프트(정점색 마디 무늬) + 금 띠 3 + 끝 금 원뿔
function buildTurtleTail(bag, base) {
  const p = V3(base);
  const ctrl = [[0, -0.15, 0.5], [0, 0.0, -0.3], [0, 0.18, -0.95], [0, 0.6, -1.7], [0, 1.25, -2.3], [0, 2.0, -2.65]].map((q) => [p.x + q[0], p.y + q[1], p.z + q[2]]);
  const segsT = 12;
  const tail = loftCurve(ctrl, {
    rad: (t) => [lerp(0.44, 0.09, Math.pow(t, 0.9)) * (1 + 0.04 * Math.sin(t * segsT * Math.PI)), lerp(0.4, 0.09, Math.pow(t, 0.9))],
    segs: segsT, radial: 10, n: 2.2, uvs: [3, 7],
    colorFn: (t, a) => { const k = 1 - 0.1 * (0.5 + 0.5 * Math.sin(t * segsT * Math.PI)); const under = clamp((-Math.sin(a) - 0.3) / 0.5, 0, 1); const c = new THREE.Color(0x6a4a30).lerp(new THREE.Color(0x8c6a44), under * 0.5); return [c.r * k, c.g * k, c.b * k]; },
  });
  bag.add(tail, JM.dragon); tail.dispose();   // 3라운드: 비늘 노멀맵 피부(용머리와 같은 재질 → 드로우콜 추가 없음)
  const curve = new THREE.CatmullRomCurve3(ctrl.map(V3), false, 'centripetal');
  const _q = new THREE.Quaternion(), _pt = new THREE.Vector3(), _tg = new THREE.Vector3();
  for (const t of [0.35, 0.6, 0.85]) {
    curve.getPointAt(t, _pt); curve.getTangentAt(t, _tg); _q.setFromUnitVectors(_Y, _tg);
    const r = lerp(0.44, 0.09, Math.pow(t, 0.9)) + 0.03;
    bag.add(_cyl8, M.gold, [_pt.x, _pt.y, _pt.z], _q, [r, 0.08, r]);
  }
  curve.getPointAt(1, _pt); curve.getTangentAt(1, _tg); _q.setFromUnitVectors(_Y, _tg);
  bag.add(_cone, M.gold, [_pt.x + _tg.x * 0.25, _pt.y + _tg.y * 0.25, _pt.z + _tg.z * 0.25], _q, [0.12, 0.55, 0.12]);
}

export function buildGeobukseon(spec) {
  ensureLocalMats();
  const group = new THREE.Group();
  const bag = new PartBag();
  const sails = [], flags = [], cannonPoints = [];

  // 1) 선체(판옥선 하부와 동일 계열, 조금 더 통통)
  const { geo, st } = buildHull({
    length: spec.length, beam: spec.beam, draft: 1.7, freeboard: 2.3,
    bowW: 0.56, sternW: 0.62, bowLen: 0.27, sternLen: 0.25, fullness: 0.8,
    chine: 0.8, bottom: 0.7, flare: 0.05, bilgeStart: 0.5,
    sheerBow: 0.55, sheerStern: 0.45, bowKeelUp: 0.7, sternKeelUp: 0.5, bowRake: 0.5, sternRake: 0.35,
    waterline: { y: 0.35, color: 0x3a3128, fade: 1.0 },
  });
  bag.add(geo, M.hullKor); geo.dispose();
  const NS = st.length;
  addKeel(bag, st, M.hullKorDark, { w: 0.34, h: 0.36 });
  addRudder(bag, st, M.hullKorDark, { w: 0.24, h: 2.6, d: 1.1, rake: 0.3 });
  addWales(bag, st, M.hullKorDark, { yOff: -0.08, h: 0.28, w: 0.24, xOut: 0.06, color: 0xa39e97 });
  addWales(bag, st, M.hullKorDark, { yOff: -0.85, h: 0.24, w: 0.2, xOut: 0.06, color: 0xa39e97 });
  addWales(bag, st, M.hullKorDark, { yOff: -1.62, h: 0.22, w: 0.18, xOut: 0.05, color: 0xa39e97 });
  addPlankLines(bag, st, M.hullKor, { yOffs: [-0.45, -1.22, -2.0], step: 0.03, band: 0.1, color: 0xd8d3cc });

  // 2) 상장 하층(격군실) — 판옥선과 같은 구조
  const S = makeSangjang(st, { i0: 0, i1: NS - 1, roomH: 1.55, sheerK: 0.5, over: 0.55, boardOut: 0.2 });
  const { z0, z1, gunY, xHull, upY, U } = S;
  const upMid = S.upMid;
  const lowDeck = buildDeck(st, { drop: 0.3, camber: 0.06, uvScale: TEX_SCALE.deckKor });
  bag.add(lowDeck, M.deckKor); lowDeck.dispose();
  const postZs = []; for (let z = -11.0; z <= 11.01; z += 2.2) postZs.push(z);
  const oarZs = [-8.8, -6.6, -4.4, -2.2, 0, 2.2, 4.4, 6.6];
  buildLowerWorks(bag, S, { postZs, oarZs, oarY: 0.55, edgeMat: M.hullKorDark, edgeBand: false });
  // (격군실 내부 기둥은 방패판·상갑판에 완전히 가려져 보이지 않으므로 3라운드에서 삭제 — 정점 예산 -530)
  addUpperDeck(bag, S, { camber: 0.05 });

  // 3) 상층 포판(가로 널 벽, 두께 있는 박스 세그먼트) + 포문 6/현(진짜 개구·젖힌 덮개) + 총안 + 기둥 + 처마 각재, 그 위 철갑 지붕
  const wallH = 1.32, portY = 0.72, wallThick = 0.16;
  const wallOff = 0.42;                            // 방패판(0.2)보다 조금 바깥, 귀틀(0.55)보다 안 — 벽 중심선
  const roofBase = (z) => upY(z) + wallH;
  const wallLoop = S.loop(wallOff);
  const nSide = S.i1 - S.i0 + 1;
  const portZs = [-8.6, -5.2, -1.8, 1.8, 5.2, 8.6];
  // 3라운드: 좌현·(우현+선미) 두 열린 경로(양끝 z0-wallOff / z1+wallOff 까지 연장) + 앞 가로벽은 addBowWall(실제 개구). 안판은 벽 안쪽 면에 밀착.
  const wallPathL = [{ x: xHull(z0) + wallOff, y: upY(z0), z: z0 - wallOff }, ...wallLoop.slice(0, nSide), { x: xHull(z1) + wallOff, y: upY(z1), z: z1 + wallOff }];
  const wallPathR = [{ x: -(xHull(z1) + wallOff), y: upY(z1), z: z1 + wallOff }, ...wallLoop.slice(nSide), { x: -(xHull(z0) + wallOff), y: upY(z0), z: z0 - wallOff }, wallPathL[0]];
  const bulwarkOpts = {
    h: wallH + 0.04, thick: wallThick, base: -0.02,
    ports: portZs.map((z) => ({ z, y: portY + 0.02, w: 0.66, h: 0.56, through: true, depth: wallThick + 0.015, open: 1.25, mat: M.black, frameMat: M.hullKorDark, lidMat: M.hullKor })),
  };
  addBulwark(bag, M.hullKor, wallPathL, bulwarkOpts);
  addBulwark(bag, M.hullKor, wallPathR, bulwarkOpts);
  const wallFace = wallOff + wallThick / 2;         // 바깥 벽면 오프셋
  const leftWall = S.sidePath(1, wallFace), rightWall = S.sidePath(-1, wallFace);
  for (const [path, sign, side] of [[leftWall, 1, 'left'], [rightWall, -1, 'right']]) {
    for (const z of portZs) {
      const p = pathAtZ(path, z);
      addPortTrim(bag, p, p.N, p.y + portY, { w: 0.66 + 0.14, h: 0.56 + 0.14 });
      // 포구가 개구 밖으로 0.5m(무광 포강 원판 포함)
      cannonPoints.push(addCannonV3(bag, [p.x + p.N[0] * 0.5, p.y + portY, z], side, { len: 1.9, r: 0.16, woodMat: M.hullKorDark }));
    }
    for (let z = -10.2; z <= 10.3; z += 1.7) {
      if (portZs.some((pz) => Math.abs(pz - z) < 0.75)) continue;
      const p = pathAtZ(path, z);
      addLoophole(bag, p, p.N, p.y + 0.85, { w: 0.14, h: 0.28 });
    }
    for (const z of postZs) {
      const p = pathAtZ(path, z);
      bag.add(_box, M.hullKorDark, [p.x + p.N[0] * 0.03, p.y + wallH / 2, p.z], [0, 0, 0], [0.14, wallH, 0.16]);
    }
    // 현측 중간 가로 띠(포판 허리)
    const band = loftBeam(path, 0.05, 0.12, (p) => upY(p.z) + 0.34, { closed: false, xIn: 0.0 });
    bag.add(band, M.hullKorDark); band.dispose();
  }
  // 앞 포판 벽(실제 개구 함수 포문 1, 용머리 아래) + 앞·뒤 포판 기둥 + 선미 총안
  const uy1 = upY(z1), uy0 = upY(z0);
  const sternFaceZ = z0 - wallFace;
  const bowFaceZ = addBowWall(bag, M.hullKor, {
    x0: -(xHull(z1) + wallOff) - wallThick / 2, x1: xHull(z1) + wallOff + wallThick / 2, zc: z1 + wallOff, y: uy1 - 0.02, h: wallH + 0.04, thick: wallThick,
    holes: [{ x: 0, w: 0.7, h: 0.6, y: portY + 0.02 }],
    portOpts: { lid: false, mat: M.hullKorDark, frameMat: M.hullKorDark, innerMat: M.black },
  });
  for (const x of [-U(z1) + 0.5, -1.4, 1.4, U(z1) - 0.5]) bag.add(_box, M.hullKorDark, [x, uy1 + wallH / 2, bowFaceZ + 0.03], [0, 0, 0], [0.16, wallH, 0.14]);
  addPortTrim(bag, { x: 0, z: bowFaceZ }, [0, 1], uy1 + portY, { w: 0.84, h: 0.74, off: 0.012 });
  cannonPoints.push(addCannonV3(bag, [0, uy1 + portY, bowFaceZ + 0.5], 'bow', { len: 1.9, r: 0.16, woodMat: M.hullKorDark, carriage: false }));
  bag.add(_box, M.hullKorDark, [0, uy1 + portY - 0.34, bowFaceZ - 0.62], [0, 0, 0], [0.7, 0.16, 1.2]);   // 함수 포 받침(포가 대신 — 벽 안쪽, 개구 밑턱 뒤)
  for (const x of [-2.6, 2.6]) addLoophole(bag, { x, z: bowFaceZ }, [0, 1], uy1 + 0.85);
  for (const x of [-U(z0) + 0.5, 0, U(z0) - 0.5]) bag.add(_box, M.hullKorDark, [x, uy0 + wallH / 2, sternFaceZ - 0.03], [0, 0, 0], [0.16, wallH, 0.14]);
  for (const x of [-2.4, 2.4]) addLoophole(bag, { x, z: sternFaceZ }, [0, -1], uy0 + 0.85);
  // 처마 각재(지붕/벽 이음 덮개)
  const eave = loftBeam(wallLoop, 0.34, 0.2, (p) => roofBase(p.z) - 0.02, { xIn: 0.04 });
  bag.add(eave, M.hullKorDark, [0, 0, 0], [0, 0, 0], 1, 0xb5b0a8); eave.dispose();

  // 철갑 지붕(초타원 아치, 양끝 낮아짐) + 캡(목판) + 철침 + 十자 통로 + 승강구
  const roofZA = z0 - wallOff, roofZB = z1 + wallOff;
  const roofH = 2.35;
  const roofT = (t) => lerp(roofZA, roofZB, t);
  const endE = (t) => sm(0, 0.17, t) * sm(1, 0.83, t);
  const roof = buildTurtleRoof({
    zA: roofZA, zB: roofZB,
    W: (t) => xHull(clamp(roofT(t), z0, z1)) + wallOff + 0.3,
    H: (t) => roofH * (0.32 + 0.68 * endE(t)),
    baseY: (t) => roofBase(clamp(roofT(t), z0, z1)) - 0.06,
    n: 3.0, NA: 21, NZ: 36,
  });
  bag.add(roof.geo, M.iron); roof.geo.dispose();
  bag.add(roof.capGeo, M.hullKor, [0, 0, 0], [0, 0, 0], 1, 0xc4bfb7); roof.capGeo.dispose();
  // 지붕 끝단 캡 테두리(목재 띠)
  for (const [t, dz] of [[0, -0.02], [1, 0.02]]) {
    for (let k = 0; k < 20; k++) {
      const a = roof.sample(t, k / 20), b = roof.sample(t, (k + 1) / 20);
      boxBetween(bag, M.hullKorDark, [a.x, a.y, a.z + dz], [b.x, b.y, b.z + dz], 0.14, 0.14, 0xb5b0a8);
    }
  }
  const ridgeY = roofBase(0) - 0.06 + roofH;
  // 十자 통로(널판) + 승강구 2 + 통로 옆 낮은 턱
  bag.add(_box, M.deckKor, [0, ridgeY + 0.05, 0], [0, 0, 0], [0.9, 0.12, (roofZB - roofZA) * 0.68], 0xd8d2c8, { uvScale: TEX_SCALE.deckKor });
  bag.add(_box, M.deckKor, [0, ridgeY + 0.04, 0.4], [0, 0, 0], [(xHull(0) + wallOff) * 1.75, 0.1, 1.0], 0xd8d2c8, { uvScale: TEX_SCALE.deckKor });
  for (const s of [-1, 1]) bag.add(_box, M.hullKorDark, [s * 0.5, ridgeY + 0.13, 0], [0, 0, 0], [0.08, 0.1, (roofZB - roofZA) * 0.68]);
  for (const s of [-1, 1]) bag.add(_box, M.hullKorDark, [0, ridgeY + 0.12, 0.4 + s * 0.54], [0, 0, 0], [(xHull(0) + wallOff) * 1.75, 0.08, 0.08]);
  for (const z of [-5.5, 6.0]) { bag.add(_box, M.black, [0, ridgeY + 0.12, z], [0, 0, 0], [0.6, 0.02, 0.9]); bag.add(_box, M.hullKorDark, [0, ridgeY + 0.16, z], [0, 0, 0], [0.7, 0.06, 1.0]); }
  // 철침 ~112개 — 행(길이 16) × 열(둘레 8, 좌우 대칭) 정렬 격자(통로·승강구·가로 통로 제외), 지붕 법선 방향. 밑동 사각 받침판
  const spike = new THREE.ConeGeometry(0.08, 0.8, 5);
  const q = new THREE.Quaternion(), nrm = new THREE.Vector3();
  const spikeRows = 16, spikeCols = 8;
  for (let i = 0; i < spikeRows; i++) {
    const t = 0.06 + 0.88 * (i / (spikeRows - 1));
    const zz = roofT(t);
    if (Math.abs(zz - 0.4) < 0.7) continue;                       // 가로 통로 자리
    for (let k = 0; k < spikeCols; k++) {
      // 열: 좌우 대칭 4+4 (ak 0.5 = 정수리 통로 → 비움)
      const side = k < spikeCols / 2 ? -1 : 1, kk = k < spikeCols / 2 ? k : k - spikeCols / 2;
      const ak = 0.5 + side * (0.13 + 0.09 * kk);
      const p = roof.sample(t, ak);
      nrm.set(p.nx, p.ny, 0).normalize();
      q.setFromUnitVectors(_Y, nrm);
      bag.add(spike, M.iron, [p.x + nrm.x * 0.38, p.y + nrm.y * 0.38, p.z], q);
      bag.add(_box, M.black, [p.x + nrm.x * 0.015, p.y + nrm.y * 0.015, p.z], q, [0.2, 0.03, 0.2]);
    }
  }
  spike.dispose();

  // 용머리(선수 지붕 캡에서 나옴 — 목 밑동은 캡 안쪽) + 충각 + 거북 꼬리
  const dhz = roofZB - 0.9, dhy = roofBase(z1) + 0.1;
  const dbag = new PartBag();
  const mouthLocal = buildDragonHead(dbag);
  bag.absorb(dbag, [0, dhy, dhz]);
  const smokePoint = mouthLocal.clone().add(new THREE.Vector3(0, dhy, dhz));
  bag.add(_cone, M.iron, [0, -0.55, st[NS - 1].z + 1.0], [Math.PI / 2 - 0.12, 0, 0], [0.4, 2.2, 0.4]);
  buildTurtleTail(bag, [0, roofBase(z0) + 0.15, roofZA + 0.2]);

  // 돛대 2(전투 시 눕히던 것 — 짧게) — 지붕 통로에 세움. 밑동 받침 상자
  const zA = 3.2, zB = -5.8;
  const topA = ridgeY + 8.2, topB = ridgeY + 6.9;
  const mA = addMast(bag, { z: zA, base: ridgeY, top: topA, r: 0.22, mat: M.hullKorDark, bands: 2 });
  const mB = addMast(bag, { z: zB, base: ridgeY, top: topB, r: 0.2, mat: M.hullKorDark, bands: 2 });
  for (const z of [zA, zB]) bag.add(_box, M.hullKorDark, [0, ridgeY + 0.25, z], [0, 0, 0], [1.1, 0.5, 0.9]);
  sails.push(addSail(group, { pos: [0, topA - 0.7, zA], w: 5.0, h: 5.6, kind: 'junk', battens: 4, bulge: 0.07 }));
  sails.push(addSail(group, { pos: [0, topB - 0.7, zB], w: 4.4, h: 4.8, kind: 'junk', battens: 4, bulge: 0.07 }));
  addRigging(bag, [0, topA - 0.25, zA], [0, topB - 0.25, zB], { r: 0.03, sag: 0.3, segs: 4 });
  addRigging(bag, [0, topA - 0.25, zA], [0, roofBase(z1) + 0.9, roofZB - 0.4], { r: 0.03, sag: 0.3, segs: 3 });
  addRigging(bag, [0, topB - 0.25, zB], [0, roofBase(z0) + 0.9, roofZA + 0.5], { r: 0.03, sag: 0.3, segs: 3 });
  for (const sign of [-1, 1]) {
    // 슈라우드: 지붕 가장자리 고리 → 돛대(줄사다리 1 + 홑줄 1 / 돛대 / 현). 밑동 = 처마 각재 위 쇠고리
    const shroudPt = (z) => [sign * (xHull(z) + wallOff + 0.12), roofBase(z) + 0.36, z];
    addRatlines(bag, shroudPt(zA - 1.6), [sign * 0.1, topA - 0.5, zA - 0.1], { w: 1.2, wTop: 0.22, rungs: 7, r: 0.026, rungR: 0.012, sag: 0 });
    addRigging(bag, [sign * 0.1, topA - 0.5, zA], shroudPt(zA + 1.3), { r: 0.026 });
    addRatlines(bag, shroudPt(zB - 1.4), [sign * 0.1, topB - 0.5, zB - 0.1], { w: 1.1, wTop: 0.2, rungs: 6, r: 0.026, rungR: 0.012, sag: 0 });
    addRigging(bag, [sign * 0.1, topB - 0.5, zB], shroudPt(zB + 1.1), { r: 0.026 });
    for (const z of [zA - 2.2, zA - 1.0, zA + 1.3, zB - 1.95, zB - 0.85, zB + 1.1]) bag.add(_box, M.black, [sign * (xHull(z) + wallOff + 0.12), roofBase(z) + 0.3, z], [0, 0, 0], [0.12, 0.12, 0.12]);
    addRigging(bag, [sign * 2.5, topA - 0.7, zA], [0, topA - 0.12, zA], { r: 0.022 });
    addRigging(bag, [sign * 2.2, topB - 0.7, zB], [0, topB - 0.12, zB], { r: 0.022 });
  }
  // 통로 위 감시병(군관 1 + 창병 1 + 포수 겸 궁수 1) + 발광 등롱 2(선수 처마 밑) + 선미 등롱 1
  addCrewV2(bag, [0.3, ridgeY + 0.11, -2.2], { yaw: 0.3, pose: 'officer', faction: 'joseon', seed: 5 });
  addCrewV2(bag, [-0.25, ridgeY + 0.11, 8.0], { yaw: 0.0, pose: 'spear', faction: 'joseon', seed: 6 });
  addCrewV2(bag, [0.25, ridgeY + 0.11, -0.4], { yaw: -0.4, pose: 'archer', faction: 'joseon', seed: 7 });
  for (const s of [-1, 1]) addLanternLit(bag, [s * (xHull(z1 - 1.5) + wallOff + 0.5), roofBase(z1 - 1.5) - 0.62, z1 - 1.5], { r: 0.18, h: 0.28, hang: 0.24 });
  addLanternLit(bag, [0.9, roofBase(z0 + 1.2) - 0.6, z0 - wallFace - 0.25], { r: 0.16, h: 0.26, hang: 0.2 });
  // 닻: 우현 뱃머리 옆에 매달림 + 닻줄(멍에 끝 → 닻)
  { const az = z1 - 1.6, ax = -(xHull(az) + 0.55), ay = gunY(az) - 1.0;
    addAnchor(bag, [ax, ay, az], { size: 1.3, yaw: Math.PI / 2, tilt: 0.12, mat: M.black });
    cylBetween(bag, M.rope, [ax + 0.1, ay + 0.65, az], [-(xHull(az) + 0.28), gunY(az) + 0.35, az + 0.4], 0.035); }
  addGwimyeon(bag, st, { w: 2.4, h: 1.5, yc: 1.9, bowRake: 0.5 });
  for (const x of [-1.15, 1.15]) addTaegeuk(bag, st, { d: 0.9, yc: 1.9, x, sternRake: 0.35 });

  // 노 8쌍
  const oarList = [];
  for (const [side, sign] of [['left', 1], ['right', -1]]) {
    oarZs.forEach((z, i) => oarList.push({ pos: new THREE.Vector3(sign * (xHull(z) + S.boardOut + 0.1), gunY(z) + 0.55, z), side, phase: i * 0.08 }));
  }
  const oars = addOars(group, oarList, { mat: M.hullKorDark, len: 6.4, r: 0.075, tilt: 0.6 });
  fixOarColors(group);

  // 깃발(지붕 통로 위): 帥 + 오방 삼각기 2
  flags.push(addFlag(bag, group, { pos: [0, ridgeY + 0.1, -8.4], poleH: 3.6, poleR: 0.045, w: 2.2, h: 1.55, mat: M.flagSu, dir: 1 }));
  flags.push(addPennant(bag, group, { pos: [0.4, ridgeY + 0.1, 9.6], poleH: 2.6, w: 1.4, h: 0.8, uv: [0.2, 0, 0.4, 1], dir: 1 }));
  flags.push(addPennant(bag, group, { pos: [-0.4, ridgeY + 0.1, -0.6], poleH: 2.4, w: 1.3, h: 0.75, uv: [0.4, 0, 0.6, 1], dir: -1 }));

  // AO: 처마 밑(포판 상단) 어둡게
  const extraAO = (x, y, z) => {
    if (z > z0 - 0.5 && z < z1 + 0.5) {
      const rb = roofBase(clamp(z, z0, z1));
      if (y < rb - 0.05 && y > rb - 0.8 && Math.abs(x) > xHull(clamp(z, z0, z1)) - 0.3) return lerp(0.55, 1, clamp((rb - 0.05 - y) / 0.75, 0, 1));
    }
    return 1;
  };
  bag.build(group, { ao: makeSangjangAO(S, extraAO) });
  return finishShip(group, { type: 'geobukseon', deckY: roofBase(0) + 1.0, cannonPoints, sails, flags, oars, cannons: [], smokePoint, length: spec.length, beam: spec.beam });
}
