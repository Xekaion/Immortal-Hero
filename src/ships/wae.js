// 왜 수군 함선 — 세키부네(関船) · 아타케부네(安宅船) · 고바야(小早)   [ship-wae, 2라운드]
//
// 규약 요약(SPEC2): 로컬 +Z 전방, -X 우현(right), +X 좌현(left). 흘수선 y≈0.
//   빌더는 spec(SHIP_SPECS[type]) 을 받아 THREE.Group 을 돌려준다. userData 는 finishShip() 으로 채운다.
//   cannonPoints 개수는 spec.cannons 와 정확히 일치(우현 포 pos.x < 0).
//
// 조형 방침(왜선 = 和船):
//   · 평저(航)·각진 빌지·앞으로 크게 기운 선수재(水押, 미요시)·사각 트랜섬(戸立).
//   · 아타케부네: 선체보다 넓게 내민 상자형 성곽(総矢倉) — 2라운드에서 "입체화":
//       회벽 패널은 격자 프레임보다 recess(0.15m) 안쪽으로 함몰(가장자리 어둡게 구운 정점색 = 그늘), 층 사이 기와 처마 링(庇) 돌출,
//       협간(狭間)·격자창·출입구는 실제 개구(터널+검은 안판, 흉벽은 관통), 1층 포문은 addGunport(through) 진짜 구멍 + 들어올린 덮개,
//       2층 앞면 지휘 발코니(高欄), 야구라 2층(격자창·허리판·치도리 하후 박공·용마루·샤치), 선수 금박 사자머리, 노보리 깃대 받침,
//       상갑판 병사 12+(addCrewV2)·다테(楯) 열.
//   · 세키부네: 날렵한 V 선체 + 낮은 방패판(盾板 — 협간 실제 개구) + 흑백 진막(陣幕) + 선미 야카타 + 선수 지휘대 + 슈라우드(줄사다리).
//   · 고바야: 개방형 쾌속정, 노잡이 좌판·노잡이(앉은 자세), 낮은 방패판, 노보리 1 + 지휘 소기, 갑판 짐.
//   3라운드(마무리): 얇은 옻칠 살은 BoxInst(InstancedMesh 1개)로, 노보리 뒷면 문자는 셰이더 u 반전, 흘수선은 addWetBand 리본(짙은 젖은 띠),
//       치도리 하후는 지붕면 위 실제 도머(회벽 삼각+기와 소지붕, 1층 지붕은 앞뒤+좌우 4개), 사자머리 입 벌림·볼·콧등, 선미 갑판 키잡이·선미등·다테.
//   드로우콜(메시 수): 재질 수 + 노 1 + 돛 2 + 깃발 n + 살 인스턴스 1. 아타케부네 22, 세키부네 18, 고바야 11 (모두 ≤22).
//   지역 재질(WM.*)은 모두 userData.shared=true 로 표식(씬 dispose 보호). 텍스처는 lazy(document 필요).
//   노보리는 아틀라스 1장(WM.nobori, 4열) 으로 재질 1개 — 드로우콜(메시 수)은 같지만 재질/텍스처 전환이 준다.
import * as THREE from 'three';
import { SHIP_MAT as M, SHIP_TEX, TEX_SCALE } from './materials.js';
import {
  PartBag, buildHull, buildDeck, hullPath, hullXAt, sectionAt, stationNear,
  addKeel, addRudder, addWales, addPlankLines, addRailing, addStairs, addHatch,
  addCannon, oarPositions, addOars, addMast, addRigging, addSail, addFlag, addCrew, addCrewV2, addGunport, addRatlines,
  addLantern, addAnchor, addRopeCoil, addBarrel, addCrate, addRoof, finishShip,
} from './hull.js';

const _box = new THREE.BoxGeometry(1, 1, 1);
const _cyl = new THREE.CylinderGeometry(1, 1, 1, 8);
const _cyl6 = new THREE.CylinderGeometry(1, 1, 1, 6);
const _sph = new THREE.SphereGeometry(1, 8, 6);
const _sphLo = new THREE.SphereGeometry(1, 6, 4);
const _cone = new THREE.ConeGeometry(1, 1, 6);
const _pyr = new THREE.ConeGeometry(1, 1, 4);
const _disc = new THREE.CylinderGeometry(1, 1, 1, 24);
const _disc12 = new THREE.CylinderGeometry(1, 1, 1, 12);
const _Y = new THREE.Vector3(0, 1, 0);

// ───────────────────────── 지역 재질/텍스처(왜선 전용, 공유) ─────────────────────────
// sailMon/sailMon2: 가문 문양(丸に十字 / 丸に二引)이 든 흰 범포(코어 clothWae 천 텍스처 위에 문양) / nobori: 노보리 아틀라스(4열) / jinmaku: 흑백 진막(가로 반복)
export const WM = {
  sailMon: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, side: THREE.DoubleSide, emissive: 0xebe6d8, emissiveIntensity: 0.10, name: 'wae_sailMon' }),
  sailMon2: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, side: THREE.DoubleSide, emissive: 0xebe6d8, emissiveIntensity: 0.10, name: 'wae_sailMon2' }),
  nobori: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide, name: 'wae_nobori' }),
  jinmaku: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, vertexColors: true, name: 'wae_jinmaku' }),
};
for (const m of Object.values(WM)) m.userData.shared = true;
// 노보리 아틀라스 열(u 범위): 0 흰 '軍船' / 1 검정 흰줄 / 2 붉은 마루주지 / 3 흰 마루주지 2단
const NOB_UV = (col) => [col / 4 + 0.004, 0, (col + 1) / 4 - 0.004, 1];
// 노보리 뒷면 문자 반전 해결(3라운드): DoubleSide 한 장 그대로 두고, 뒷면(gl_FrontFacing=false) 픽셀만 아틀라스 "열 안에서" u 를 좌우 반전해 샘플.
//   → 앞뒤 어느 쪽에서 봐도 '軍船' 이 바르게 읽힌다. 정점/드로우콜 추가 0. 열 양쪽 세로 가장자리에 같은 테두리 띠를 그려(아래 아틀라스) 반전이 어색하지 않게.
WM.nobori.onBeforeCompile = (sh) => {
  sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
#ifdef USE_MAP
  vec2 nobUv = vMapUv;
  if (!gl_FrontFacing) { float nobCol = floor(nobUv.x * 4.0); nobUv.x = (2.0 * nobCol + 1.0) / 4.0 - nobUv.x; }
  vec4 sampledDiffuseColor = texture2D( map, nobUv );
  diffuseColor *= sampledDiffuseColor;
#endif`);
};
WM.nobori.customProgramCacheKey = () => 'wae_nobori_mirror';

let _waeTexReady = false;
function canvasTex(w, h, draw, { repeat = false, name = 'wae' } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.userData.shared = true;
  t.name = name;
  return t;
}
// 결정적 난수(스크린샷 재현성)
function lcg(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
// 丸に十字 문양(시마즈풍) — 굵은 원 + 십자
function drawMaruJuji(g, cx, cy, r, color, lw) {
  g.strokeStyle = color; g.fillStyle = color; g.lineWidth = lw;
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
  const a = r * 0.72, t = lw * 0.9;
  g.fillRect(cx - a, cy - t / 2, a * 2, t);
  g.fillRect(cx - t / 2, cy - a, t, a * 2);
}
// 천 결(세로 실 + 얼룩) — 코어 천 텍스처가 없을 때의 대체
function clothFallback(g, w, h, rnd, base) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '90,70,40'},${0.03 + rnd() * 0.05})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 6 + rnd() * 26); }
  for (let i = 1; i < 7; i++) { const y = (h * i) / 7; g.fillStyle = 'rgba(60,45,25,0.22)'; g.fillRect(0, y - 1, w, 2); }
}
function ensureWaeTex() {
  if (_waeTexReady) return;
  _waeTexReady = true;
  // 범포: 코어 clothWae(흰 무명·봉제·얼룩·보강 띠) 를 바탕으로 중앙 문양(mon: 0 丸に十字 / 1 丸に二引) — 문양은 살짝 바래고 천 결이 비치도록 multiply
  const base = SHIP_TEX.clothWae?.map?.image ?? null;
  const makeSail = (mon, seed) => canvasTex(768, 768, (g, w, h) => {
    const rnd = lcg(seed);
    if (base) g.drawImage(base, 0, 0, w, h); else clothFallback(g, w, h, rnd, '#e6dfcf');
    g.save(); g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.92;
    if (mon === 0) drawMaruJuji(g, w / 2, h * 0.5, w * 0.19, '#221c18', w * 0.045);
    else {
      g.strokeStyle = '#221c18'; g.lineWidth = w * 0.045; g.beginPath(); g.arc(w / 2, h * 0.5, w * 0.19, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#221c18'; for (const dy of [-0.06, 0.06]) g.fillRect(w * 0.5 - w * 0.13, h * (0.5 + dy) - w * 0.028, w * 0.26, w * 0.056);
    }
    g.restore();
    // 문양 위 햇볕 바램(살짝 흰 점) — 오래된 염색 느낌
    for (let i = 0; i < 260; i++) { const a = rnd() * Math.PI * 2, r = w * (0.14 + rnd() * 0.06); g.fillStyle = `rgba(230,222,205,${0.15 + rnd() * 0.25})`; g.fillRect(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r, 1 + rnd() * 2, 1 + rnd() * 2); }
  }, { name: `wae_sail${mon}` });
  WM.sailMon.map = makeSail(0, 11);
  WM.sailMon2.map = makeSail(1, 13);
  for (const m of [WM.sailMon, WM.sailMon2]) {
    const T = SHIP_TEX.clothWae ?? SHIP_TEX.cloth;
    if (T) { m.normalMap = T.normalMap; m.normalScale.set(0.8, 0.8); m.roughnessMap = T.roughnessMap; }
    m.emissiveMap = m.map;
    m.needsUpdate = true;
  }
  // 노보리 아틀라스(512×384, 4열): 흰 '軍船' / 검정 흰줄+원 / 붉은 마루주지 / 흰 마루주지 2단. 열마다 위 띠·좌측 깃대 쪽 고리 띠
  WM.nobori.map = canvasTex(512, 384, (g, w, h) => {
    const rnd = lcg(21), cw = w / 4;
    const cloth = (x0, base, grain) => {
      g.fillStyle = base; g.fillRect(x0, 0, cw, h);
      for (let i = 0; i < 220; i++) { g.fillStyle = `rgba(${grain},${0.03 + rnd() * 0.05})`; g.fillRect(x0 + rnd() * cw, rnd() * h, 2, 8 + rnd() * 30); }
      const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(60,40,20,0.18)'); g.fillStyle = gr; g.fillRect(x0, 0, cw, h);   // 아랫단 흙때
    };
    // 테두리 띠: 위 + 좌우 양쪽(뒷면 u 반전 시에도 깃대 쪽 띠가 제자리) — 縁取り
    const border = (x0, color, top, side) => { g.fillStyle = color; g.fillRect(x0, 0, cw, top); g.fillRect(x0, 0, side, h); g.fillRect(x0 + cw - side, 0, side, h); };
    // 0: 흰 軍船
    cloth(0, '#ebe4d4', '80,60,30');
    border(0, '#1c1714', 10, 7);
    drawMaruJuji(g, cw / 2, h * 0.17, 26, '#1c1714', 7);
    g.fillStyle = '#1c1714'; g.font = 'bold 78px "Batang","Malgun Gothic",serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('軍', cw / 2, h * 0.47); g.fillText('船', cw / 2, h * 0.72);
    // 1: 검정 + 흰 원 + 흰 가로줄 3 + 붉은 테
    cloth(cw, '#1e1a17', '255,255,255');
    g.fillStyle = '#ece5d5'; g.beginPath(); g.arc(cw * 1.5, h * 0.18, 30, 0, Math.PI * 2); g.fill();
    for (const y of [0.42, 0.55, 0.68]) g.fillRect(cw + 16, h * y - 8, cw - 32, 16);
    border(cw, '#8f2a22', 8, 6);
    // 2: 붉은 + 흰 마루주지 + 검은 위 띠
    cloth(cw * 2, '#a02b25', '0,0,0');
    drawMaruJuji(g, cw * 2.5, h * 0.3, 34, '#efe7d6', 9);
    g.fillStyle = '#efe7d6'; g.fillRect(cw * 2 + 22, h * 0.6, cw - 44, 12); g.fillRect(cw * 2 + 22, h * 0.72, cw - 44, 12);
    border(cw * 2, '#1c1410', 8, 8);
    // 3: 흰 + 검은 마루주지 2단 + 검은 테
    cloth(cw * 3, '#e8e1d1', '80,60,30');
    drawMaruJuji(g, cw * 3.5, h * 0.28, 32, '#1c1714', 8); drawMaruJuji(g, cw * 3.5, h * 0.66, 32, '#1c1714', 8);
    border(cw * 3, '#1c1714', 10, 7);
    // 열 경계 아랫단 그늘 선
    g.fillStyle = 'rgba(0,0,0,0.3)'; for (let c = 0; c < 4; c++) g.fillRect(c * cw, h - 4, cw, 4);
  }, { name: 'wae_nobori' });
  WM.nobori.needsUpdate = true;
  // 진막: 흑백 세로 줄무늬(가로 반복 1주기 = 4줄) + 검은 줄 위 흰 문양 + 상단 어둡게(그늘)
  WM.jinmaku.map = canvasTex(256, 128, (g, w, h) => {
    const rnd = lcg(41);
    for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 === 0 ? '#1d1916' : '#e8e1d1'; g.fillRect((w * i) / 4, 0, w / 4, h); }
    for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(120,100,70,${0.03 + rnd() * 0.05})`; g.fillRect(rnd() * w, rnd() * h, 2, 6 + rnd() * 20); }
    drawMaruJuji(g, w / 8, h * 0.45, 13, '#e8e1d1', 4); drawMaruJuji(g, (w * 5) / 8, h * 0.45, 13, '#e8e1d1', 4);
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(0,0,0,0.35)'); gr.addColorStop(0.25, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.15)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = '#5a4630'; g.fillRect(0, 0, w, 4);
  }, { repeat: true, name: 'wae_jinmaku' });
  WM.jinmaku.needsUpdate = true;
}

// ───────────────────────── 지역 헬퍼 ─────────────────────────
// a→b 를 잇는 각재(단면 w×h)
function beam(bag, mat, a, b, w, h, color = null) {
  const A = new THREE.Vector3(a[0], a[1], a[2]), B = new THREE.Vector3(b[0], b[1], b[2]);
  const d = B.clone().sub(A); const len = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(_Y, d.normalize());
  bag.add(_box, mat, A.add(B).multiplyScalar(0.5), q, [w, len, h], color);
}
// 박스 인스턴서(3라운드): 얇은 옻칠 살(격자창 살·창틀·허리띠·협간 테 …) 수백 개를 병합 대신 InstancedMesh 1개(단위 박스 24정점)로 —
//   정점 예산 ~4.5k 절약, 드로우콜 +1. bag.add 와 같은 (pos, [rx,ry,rz] 'YXZ', [sx,sy,sz]) 인터페이스. AO 베이크는 안 받는다(작은 부재라 무시).
class BoxInst {
  constructor(mat) { this.mat = mat; this.items = []; }
  add(p, r = [0, 0, 0], s = [1, 1, 1]) { this.items.push([p, r, s]); return this; }
  build(group, name = 'lacquerBars') {
    if (!this.items.length) return null;
    const geo = _box.clone();
    const n = geo.attributes.position.count;   // vertexColors 재질 → 흰 정점색 필요(없으면 검게 나옴)
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    const im = new THREE.InstancedMesh(geo, this.mat, this.items.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    this.items.forEach(([p, r, s], i) => {
      q.setFromEuler(e.set(r[0], r[1], r[2], 'YXZ'));
      m.compose(v.set(p[0], p[1], p[2]), q, sc.set(s[0], s[1], s[2]));
      im.setMatrixAt(i, m);
    });
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = true; im.receiveShadow = true;
    im.name = name;
    im.computeBoundingSphere();
    group.add(im);
    this.items.length = 0;
    return im;
  }
}
// 로컬(정면 +z, yaw 회전) → 월드 변환기
function frameAt(pos, yaw) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  return (lx, ly, lz) => [pos[0] + cy * lx + sy * lz, pos[1] + ly, pos[2] - sy * lx + cy * lz];
}
// 노 InstancedMesh 정점색 보정: hull.addOars 의 지오메트리에는 color 속성이 없어 vertexColors 재질에서 검게 나온다 → 밝은 삼나무 톤 채움
function fixOarColors(group, tint = [0.92, 0.88, 0.8]) {
  for (const o of group.children) {
    if (!o.isInstancedMesh || o.name !== 'oars' || o.geometry.attributes.color) continue;
    const n = o.geometry.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = tint[0]; arr[i * 3 + 1] = tint[1]; arr[i * 3 + 2] = tint[2]; }
    o.geometry.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }
}
// 노걸이(櫓杭·櫓臍): 노 피벗마다 뱃전 바깥의 받침 블록 + 옻칠 핀 — 노가 선체에서 "나오는" 자리를 시각적으로 고정
function addOarLocks(bag, list, { mat = M.hullWaeDark, pinMat = M.lacquer, size = 1, pin = true } = {}) {
  for (const o of list) {
    const p = o.pos, sx = o.side === 'left' ? 1 : -1;
    bag.add(_box, mat, [p.x - sx * 0.02, p.y + 0.02, p.z], [0, 0, 0], [0.16 * size, 0.13 * size, 0.3 * size], 0xb4aca0);
    if (pin) bag.add(_cyl6, pinMat, [p.x + sx * 0.02, p.y + 0.14 * size, p.z - 0.09 * size], [0, 0, 0], [0.022 * size, 0.24 * size, 0.022 * size]);
  }
}
// 경로(뱃전 path)를 따라 바깥으로 out 만큼 띄운 세로 커튼(사각 스트립, 바깥 면만). period: 텍스처 1주기 길이(m)
function curtainAlong(bag, mat, path, { yTop, h, out = 0.08, period = 2.4, sign = 1, color = null }) {
  const pos = [], uv = [], idx = [];
  let cum = 0;
  for (let i = 0; i < path.length; i++) {
    const p = path[i], a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
    const tx = b.x - a.x, tz = b.z - a.z, tl = Math.hypot(tx, tz) || 1;
    const nx = (tz / tl) * sign, nz = (-tx / tl) * sign;   // 수평 바깥 법선
    if (i > 0) cum += Math.hypot(p.x - path[i - 1].x, p.z - path[i - 1].z);
    const sway = Math.sin(cum * 2.1) * 0.03;               // 살짝 펄럭인 느낌
    pos.push(p.x + nx * (out + sway), yTop, p.z + nz * (out + sway), p.x + nx * (out + sway * 2 + 0.03), yTop - h, p.z + nz * (out + sway * 2 + 0.03));
    uv.push(cum / period, 1, cum / period, 0);
    if (i > 0) { const k = i * 2; idx.push(k - 2, k, k + 1, k - 2, k + 1, k - 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  // 바깥(sign 방향)을 향하도록 감김 보정
  let sx = 0; const n = g.attributes.normal; for (let i = 0; i < n.count; i++) sx += n.getX(i);
  if (sx * sign < 0) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } g.computeVertexNormals(); }
  bag.add(g, mat, [0, 0, 0], [0, 0, 0], 1, color);
  g.dispose();
}
// 함몰 벽 패널 지오메트리(로컬: x 접선, y 0..h 위, z 바깥. 앞면 z=0):
//   구멍 없음 → 4×4 격자(바깥 링 어둡게 = 프레임 그늘, 안쪽 밝게) / 구멍 → 바깥 링 → 안쪽 링 → 구멍 링 + 터널 4면(어둡게) + (through 아니면) 검은 안판.
//   k*: 정점 밝기. edgeK 좌우/아래 가장자리, topK 위 가장자리(처마·가로대 그늘이 가장 짙다).
function panelGeo({ w, h, hole = null, depth = 0.14, through = false, edgeK = 0.66, topK = 0.5, inset = 0.14, uvS = TEX_SCALE.plaster, uOff = 0, vOff = 0, tint = null }) {
  const pos = [], col = [], uv = [], idx = [];
  const tc = tint != null ? new THREE.Color(tint) : new THREE.Color(1, 1, 1);
  const V = (x, y, z, k) => { pos.push(x, y, z); col.push(k * tc.r, k * tc.g, k * tc.b); uv.push((x + uOff) / uvS.u, (y + vOff) / uvS.v); return pos.length / 3 - 1; };
  const quad = (a, b, c, d) => idx.push(a, b, c, a, c, d);   // 앞(+z)에서 봤을 때 CCW
  const x0 = -w / 2, x1 = w / 2;
  const kEdge = (x, y) => (y > h - 1e-3 ? topK : (y < 1e-3 ? edgeK * 1.15 : edgeK));
  if (!hole) {
    const inx = Math.min(inset, w * 0.3), iny = Math.min(inset, h * 0.3);
    const xs = [x0, x0 + inx, x1 - inx, x1], ys = [0, iny, h - iny, h];
    const id = [];
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const outer = i === 0 || i === 3 || j === 0 || j === 3;
      id.push(V(xs[i], ys[j], 0, outer ? kEdge(xs[i], ys[j]) : 1));
    }
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const a = id[j * 4 + i]; quad(a, a + 1, a + 5, a + 4); }
  } else {
    const hx = hole.x ?? 0, hy = hole.y ?? h / 2, hw = hole.w / 2, hh = hole.h / 2;
    // 바깥 링 4 → 안쪽 링 4(구멍이 안쪽 링에 들어가면) → 구멍 링 4
    const inx = Math.min(inset, w * 0.3), iny = Math.min(inset, h * 0.3);
    const fits = hx - hw > x0 + inx + 0.02 && hx + hw < x1 - inx - 0.02 && hy - hh > iny + 0.02 && hy + hh < h - iny - 0.02;
    const O = [V(x0, 0, 0, kEdge(x0, 0)), V(x1, 0, 0, kEdge(x1, 0)), V(x1, h, 0, topK), V(x0, h, 0, topK)];
    let I = O;
    if (fits) {
      I = [V(x0 + inx, iny, 0, 1), V(x1 - inx, iny, 0, 1), V(x1 - inx, h - iny, 0, 1), V(x0 + inx, h - iny, 0, 1)];
      for (let k = 0; k < 4; k++) quad(O[k], O[(k + 1) % 4], I[(k + 1) % 4], I[k]);
    }
    const H = [V(hx - hw, hy - hh, 0, 1), V(hx + hw, hy - hh, 0, 1), V(hx + hw, hy + hh, 0, 1), V(hx - hw, hy + hh, 0, 1)];
    for (let k = 0; k < 4; k++) quad(I[k], I[(k + 1) % 4], H[(k + 1) % 4], H[k]);
    // 터널(구멍 안쪽 4면, 안으로 depth): 아래면 밝고 위면 가장 어둡다
    const zi = -depth;
    const T = [[hx - hw, hy - hh], [hx + hw, hy - hh], [hx + hw, hy + hh], [hx - hw, hy + hh]];
    const tk = [0.78, 0.55, 0.42, 0.55];   // 아래·우·위·좌
    for (let k = 0; k < 4; k++) {
      const a = T[k], b = T[(k + 1) % 4];
      const f0 = V(a[0], a[1], 0, tk[k]), f1 = V(b[0], b[1], 0, tk[k]), b1 = V(b[0], b[1], zi, tk[k] * 0.8), b0 = V(a[0], a[1], zi, tk[k] * 0.8);
      quad(f0, f1, b1, b0);   // 터널 안쪽(구멍 중심)을 향함
    }
    if (!through) {
      const B = [V(hx - hw, hy - hh, zi, 0.05), V(hx + hw, hy - hh, zi, 0.05), V(hx + hw, hy + hh, zi, 0.05), V(hx - hw, hy + hh, zi, 0.05)];
      quad(B[0], B[1], B[2], B[3]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// 처마 링(庇): 벽 링(중심 cx,cz · 폭 w · 깊이 d · 프레임 앞면 기준) 둘레에 바깥으로 out 만큼 내민 사면 지붕 띠.
//   안쪽 모서리 높이 y+rise, 바깥 y. 윗면(기와/판) + 아랫면(어두운 서까래 판) + 평고대(옻칠) + 추녀마루 4 + 까치발.
function addEaveRing(bag, { cx = 0, cz = 0, w, d, y, out = 0.5, rise = 0.28, thick = 0.07, topMat = M.tile, underMat = M.hullWaeDark, fasciaMat = M.lacquer, underTint = 0x6e665e, topTint = null, hips = true, brackets = 0, bracketMat = M.lacquer, uvS = TEX_SCALE.tile }) {
  const hw = w / 2, hd = d / 2;
  const inC = [[hw, hd], [hw, -hd], [-hw, -hd], [-hw, hd]];
  const outC = inC.map(([x, z]) => [x + Math.sign(x) * out, z + Math.sign(z) * out]);
  const mk = (dy, flip, tint) => {
    const pos = [], uv = [], idx = [], col = [];
    const c = new THREE.Color(tint ?? 0xffffff);
    for (let k = 0; k < 4; k++) {
      const a = inC[k], b = inC[(k + 1) % 4], a2 = outC[k], b2 = outC[(k + 1) % 4];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), len2 = Math.hypot(b2[0] - a2[0], b2[1] - a2[1]);
      const sl = Math.hypot(out, rise);
      const base = pos.length / 3;
      pos.push(cx + a[0], y + rise + dy, cz + a[1], cx + b[0], y + rise + dy, cz + b[1], cx + b2[0], y + dy, cz + b2[1], cx + a2[0], y + dy, cz + a2[1]);
      uv.push(0, 0, len / uvS.u, 0, (len2 / uvS.u) + (len2 - len) / 2 / uvS.u * 0, sl / uvS.v, -((len2 - len) / 2) / uvS.u, sl / uvS.v);
      for (let i = 0; i < 4; i++) col.push(c.r, c.g, c.b);
      // 감김: 위에서 보이도록(법선 y>0). a→b→b2→a2 는 시계 방향(위에서) 이므로 뒤집는다
      if (!flip) idx.push(base, base + 2, base + 1, base, base + 3, base + 2); else idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals();
    // 법선 방향 검증(윗면은 위, 아랫면은 아래) — 틀리면 뒤집기
    let sy = 0; const n = g.attributes.normal; for (let i = 0; i < n.count; i++) sy += n.getY(i);
    if ((sy > 0) === flip) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } g.computeVertexNormals(); }
    bag.add(g, flip ? underMat : topMat, [0, 0, 0]);
    g.dispose();
  };
  mk(0, false, topTint);
  mk(-thick, true, underTint);
  // 평고대(바깥 가장자리 세로 판) + 추녀마루
  for (let k = 0; k < 4; k++) {
    const a2 = outC[k], b2 = outC[(k + 1) % 4];
    const len = Math.hypot(b2[0] - a2[0], b2[1] - a2[1]);
    const yaw = Math.atan2(b2[0] - a2[0], b2[1] - a2[1]);
    bag.add(_box, fasciaMat, [cx + (a2[0] + b2[0]) / 2, y - thick / 2 + 0.01, cz + (a2[1] + b2[1]) / 2], [0, yaw, 0], [0.06, thick + 0.08, len + 0.02]);
    if (hips) beam(bag, fasciaMat, [cx + inC[k][0], y + rise + 0.03, cz + inC[k][1]], [cx + a2[0] * 1.0, y + 0.03, cz + a2[1]], 0.08, 0.08);
    // 까치발(처마 밑 팔): 벽면에서 바깥으로 짧은 각재
    if (brackets > 0) {
      const a = inC[k], b = inC[(k + 1) % 4];
      const nb = Math.max(1, Math.round(len / brackets));
      const nx = Math.sign(a[0] + b[0]) * (Math.abs(a[0] - b[0]) < 1e-3 ? 1 : 0), nz = Math.sign(a[1] + b[1]) * (Math.abs(a[1] - b[1]) < 1e-3 ? 1 : 0);
      for (let i = 0; i < nb; i++) {
        const f = (i + 0.5) / nb;
        const px = cx + a[0] + (b[0] - a[0]) * f, pz = cz + a[1] + (b[1] - a[1]) * f;
        beam(bag, bracketMat, [px, y + rise - 0.22, pz], [px + nx * out * 0.72, y + rise - 0.22 - rise * 0.62, pz + nz * out * 0.72], 0.1, 0.12);
      }
    }
  }
}
// hull.makeRoofGeometry 와 같은 프로파일로 지붕면 높이(지붕 pos 기준 로컬 lx, lz) — 하후를 지붕면에 정확히 앉히기 위함
function roofSurfaceY({ w, d, h, ridge = 0.35, over = 0.6, curve = 0.45, upturn = 0.22 }, lx, lz) {
  const w2 = w / 2 + over, d2 = d / 2 + over, r2 = (d / 2) * ridge, p = 1 + curve * 1.4;
  const ax = Math.abs(lx), az = Math.abs(lz);
  let m, s;
  if (az <= THREE.MathUtils.lerp(r2, d2, Math.min(1, ax / w2))) {   // ±x 면(사다리꼴)
    m = Math.min(1, ax / w2);
    const ze = THREE.MathUtils.lerp(r2, d2, m); s = ze > 1e-4 ? (lz + ze) / (2 * ze) : 0.5;
  } else {                                                          // ±z 면(삼각)
    m = Math.min(1, Math.max(0, (az - r2) / (d2 - r2)));
    const xe = w2 * m; s = xe > 1e-4 ? (lx + xe) / (2 * xe) : 0.5;
  }
  const corner = Math.pow(Math.abs(s - 0.5) * 2, 3);
  return h * Math.pow(1 - m, p) + upturn * Math.pow(m, 3) * corner;
}
// 치도리 하후(千鳥破風) 박공(3라운드 개정): 지붕면 위에 "앉은" 삼각 도머.
//   pos = 밑변 중심(지붕면 위), yaw = 로컬 +z 바깥(박공 정면). roof = { pos, w, d, h, ridge, over, curve, upturn }(주 지붕 — 마루 뒤쪽 높이 계산용).
//   회벽 삼각판 + 옻칠 밑보 + 오목 박공판(2단×2) + 기와 소지붕 삼각면 2(주 지붕과 골로 만남) + 소지붕 마루 + 마루 앞 갓 + 금 현어(懸魚).
//   이전 버전의 "경사 위 얇은 기와 박스 2개"(측면에서 검은 날개로 보이던 것)를 삼각 지붕면으로 대체 — 정점은 비슷, 형태는 실제 도머.
function addHafu(bag, { pos, yaw = 0, w = 1.6, h = 0.7, roof = null, plasterMat = M.plaster, frameMat = M.lacquer, tileMat = M.tile, gold = true }) {
  const F = frameAt(pos, yaw);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  // 소지붕 마루 뒤끝: 박공에서 안쪽(-z 로컬)으로 가며 주 지붕면이 밑변+h 높이에 닿는 곳(없으면 1.2m)
  let D = 1.2, hb = h;
  if (roof) {
    const rp = roof.pos, ys = pos[1];
    for (let t = 0.3; t <= 2.4; t += 0.05) {
      const wx = pos[0] - sy * t, wz = pos[2] - cy * t;   // 로컬 (0,·,-t) → 월드
      const yr = rp[1] + roofSurfaceY(roof, wx - rp[0], wz - rp[2]);
      D = t; hb = Math.max(h * 0.9, yr - ys + 0.06);
      if (yr - ys >= h) break;
    }
  }
  // 삼각 회벽판(앞면만, 아래 밝고 위 살짝 어둡게) — 박공판 뒤로 살짝 함몰
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-w / 2, 0, -0.03, w / 2, 0, -0.03, 0, h, -0.03], 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute([0.92, 0.92, 0.92, 0.92, 0.92, 0.92, 0.7, 0.7, 0.7], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, w / 2, 0, w / 4, h / 2], 2));
  g.setIndex([0, 1, 2]); g.computeVertexNormals();
  bag.add(g, plasterMat, pos, [0, yaw, 0]);
  g.dispose();
  // 밑변 옻칠 보(長押)
  bag.add(_box, frameMat, F(0, 0.035, 0.03), [0, yaw, 0], [w + 0.12, 0.08, 0.1]);
  // 박공판(破風板): 발치→중간→꼭대기 2단으로 살짝 오목(치도리 곡선). 앞면 z=+0.05
  const mid = [w * 0.27, h * 0.44];   // 중간점(오목: 직선 (w/4, h/2) 보다 바깥·아래)
  for (const s of [-1, 1]) {
    const seg = (x0, y0, x1, y1) => {
      const L = Math.hypot(x1 - x0, y1 - y0), a = Math.atan2(y1 - y0, x1 - x0);
      bag.add(_box, frameMat, F((x0 + x1) / 2, (y0 + y1) / 2, 0.05), [0, yaw, a], [L + 0.06, 0.09, 0.07]);
    };
    seg(s * w / 2, 0.02, s * mid[0], mid[1]);
    seg(s * mid[0], mid[1], 0, h);
  }
  // 소지붕 기와 삼각면 2: A 꼭대기 앞 / B 발치 앞(밖으로 조금 더) / C 마루 뒤끝(주 지붕면 위)
  {
    const A = [0, h + 0.05, 0.13], C = [0, hb + 0.05, -D];
    const pts = [], uv = [], col = [], idx = [];
    for (const s of [-1, 1]) {
      const B = [s * (w / 2 + 0.16), -0.06, 0.13];
      const base = pts.length / 3;
      for (const P of [A, B, C]) { const q = F(P[0], P[1], P[2]); pts.push(q[0], q[1], q[2]); col.push(1, 1, 1); }
      // 기와 골이 소지붕 경사(x 방향)를 따라 흐르도록: u = 로컬 z, v = 로컬 x
      for (const P of [A, B, C]) uv.push(P[2] / TEX_SCALE.tile.u, P[0] / TEX_SCALE.tile.v);
      // 감김: 법선이 위(+y)를 향하도록
      const ax = pts[base * 3 + 3] - pts[base * 3], ay = pts[base * 3 + 4] - pts[base * 3 + 1], az = pts[base * 3 + 5] - pts[base * 3 + 2];
      const bx = pts[base * 3 + 6] - pts[base * 3], by = pts[base * 3 + 7] - pts[base * 3 + 1], bz = pts[base * 3 + 8] - pts[base * 3 + 2];
      const ny = az * bx - ax * bz;
      if (ny >= 0) idx.push(base, base + 1, base + 2); else idx.push(base, base + 2, base + 1);
    }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    tg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    tg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    tg.setIndex(idx); tg.computeVertexNormals();
    bag.add(tg, tileMat, [0, 0, 0]);
    tg.dispose();
    // 소지붕 마루(옻칠) + 앞 갓(마루 끝 장식) + 기와 앞 처마 밑 어두운 띠(그늘)
    beam(bag, frameMat, F(0, h + 0.09, 0.12), F(0, hb + 0.09, -D + 0.05), 0.11, 0.1);
    bag.add(_box, frameMat, F(0, h + 0.13, 0.12), [0, yaw, 0], [0.18, 0.13, 0.16]);
  }
  // 현어(懸魚): 금 원판 + 아래 늘어진 술
  if (gold) {
    bag.add(_disc12, M.gold, F(0, h * 0.62, 0.02), [Math.PI / 2, yaw, 0], [0.11, 0.03, 0.11]);
    bag.add(_box, M.gold, F(0, h * 0.62 - 0.16, 0.02), [0, yaw, 0], [0.05, 0.16, 0.025]);
  }
}
// 금박 사자머리(獅子頭) 장식: 미요시 꼭대기 앞. size ≈ 머리 폭. (3라운드: 갈기 7엽 링·눈썹 융기·코·이빨·혀 — 원경에서도 '머리'로 읽히게 덩어리 키움)
function addLionHead(bag, pos, { yaw = 0, pitch = 0, size = 0.5, mat = M.gold }) {
  const F = frameAt(pos, yaw);
  const s = size, R = [pitch, yaw, 0];
  bag.add(_sph, mat, F(0, 0, 0), R, [s * 0.52, s * 0.44, s * 0.5]);                       // 머리
  bag.add(_box, mat, F(0, -s * 0.1, s * 0.4), R, [s * 0.46, s * 0.26, s * 0.4]);           // 주둥이(윗턱)
  bag.add(_box, mat, F(0, s * 0.07, s * 0.34), [pitch - 0.55, yaw, 0], [s * 0.2, s * 0.09, s * 0.34]);   // 콧등(주둥이→이마 경사) — 옆에서 '사자 코'로 읽히게
  for (const k of [-1, 1]) bag.add(_sphLo, mat, F(k * s * 0.2, -s * 0.11, s * 0.44), R, [s * 0.13, s * 0.1, s * 0.11]);   // 볼(수염 방석) — 상자 주둥이 실루엣 완화
  bag.add(_box, M.painted, F(0, -s * 0.24, s * 0.58), R, [s * 0.4, s * 0.16, s * 0.14], 0x7a1c1a);   // 크게 벌린 입(붉은 안)
  bag.add(_box, M.painted, F(0, -s * 0.28, s * 0.55), R, [s * 0.16, s * 0.04, s * 0.16], 0xb03a30); // 혀
  for (let i = 0; i < 4; i++) bag.add(_box, M.painted, F((i - 1.5) * s * 0.1, -s * 0.19, s * 0.64), R, [s * 0.04, s * 0.06, s * 0.03], 0xf2ead8);   // 윗니(붉은 입 안에 흰 이가 보이도록 앞으로)
  for (const k of [-1, 1]) bag.add(_box, M.painted, F(k * s * 0.15, -s * 0.3, s * 0.64), R, [s * 0.04, s * 0.06, s * 0.03], 0xf2ead8);             // 아랫 송곳니
  bag.add(_box, mat, F(0, -s * 0.36, s * 0.4), [pitch + 0.18, yaw, 0], [s * 0.46, s * 0.12, s * 0.4]);   // 아래턱(살짝 벌려 내림)
  bag.add(_sphLo, M.black, F(0, -s * 0.03, s * 0.62), R, [s * 0.11, s * 0.07, s * 0.06]);   // 코
  for (const k of [-1, 1]) {
    bag.add(_sphLo, M.black, F(k * s * 0.19, s * 0.08, s * 0.42), R, s * 0.07);              // 눈
    bag.add(_box, mat, F(k * s * 0.2, s * 0.17, s * 0.4), [pitch + 0.3, yaw, k * 0.35], [s * 0.2, s * 0.06, s * 0.1]);   // 눈썹 융기(성난 표정)
    bag.add(_cone, mat, F(k * s * 0.3, s * 0.4, -s * 0.02), [pitch - 0.3, yaw, k * 0.5], [s * 0.1, s * 0.28, s * 0.1]);  // 귀/뿔
  }
  for (let i = 0; i < 9; i++) {                                                             // 갈기(뒤쪽 원뿔 링 9엽 — 위쪽은 크게, 후광처럼 펼침)
    const a = (i / 8 - 0.5) * 2.9, big = 1 - Math.abs(i / 8 - 0.5) * 0.8;
    bag.add(_cone, mat, F(Math.sin(a) * s * 0.5, s * 0.1 + Math.cos(a) * s * 0.5, -s * 0.24), [pitch - 1.75, yaw, a], [s * 0.12 * big, s * 0.5 * big, s * 0.1 * big]);
  }
}
// 샤치(鯱) 용마루 장식(3라운드): 머리는 마루 위에서 안쪽(용마루 중심)을 향해 입을 벌리고, 몸통은 위로 굽어 꼬리 지느러미가 하늘로.
//   pos = 마루 끝 윗점, yaw = 안쪽(+z 로컬) 방향, size = 전체 높이(≈0.55)
function addShachi(bag, pos, { yaw = 0, size = 0.55, mat = M.gold }) {
  const F = frameAt(pos, yaw), s = size;
  const R = [0, yaw, 0];
  bag.add(_sph, mat, F(0, s * 0.16, s * 0.05), R, [s * 0.15, s * 0.14, s * 0.19]);                       // 머리
  bag.add(_box, mat, F(0, s * 0.08, s * 0.2), R, [s * 0.13, s * 0.06, s * 0.16]);                        // 위턱
  bag.add(_box, mat, F(0, -s * 0.02, s * 0.16), [-0.35, yaw, 0], [s * 0.11, s * 0.05, s * 0.16]);        // 아래턱(벌림)
  bag.add(_box, M.painted, F(0, s * 0.03, s * 0.2), R, [s * 0.09, s * 0.06, s * 0.1], 0x7a1c1a);          // 입 안
  for (const k of [-1, 1]) bag.add(_sphLo, M.black, F(k * s * 0.09, s * 0.2, s * 0.15), R, s * 0.035);   // 눈
  // 몸통: 원통 3단으로 위로 굽음(머리 뒤 → 수직) — 반지름 점감
  const p = [[0, s * 0.2, -s * 0.06], [0, s * 0.42, -s * 0.2], [0, s * 0.66, -s * 0.24], [0, s * 0.86, -s * 0.18]];
  const rr = [s * 0.11, s * 0.09, s * 0.065];
  for (let i = 0; i < 3; i++) {
    const A = new THREE.Vector3(...F(...p[i])), B = new THREE.Vector3(...F(...p[i + 1]));
    const d = B.clone().sub(A), len = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(_Y, d.normalize());
    bag.add(_cyl, mat, A.add(B).multiplyScalar(0.5), q, [rr[i], len + s * 0.04, rr[i]]);
  }
  // 등지느러미(얇은 판) + 꼬리 지느러미 V(좌우로 벌어짐)
  bag.add(_box, mat, F(0, s * 0.5, -s * 0.31), [-0.4, yaw, 0], [s * 0.03, s * 0.34, s * 0.12]);
  for (const k of [-1, 1]) bag.add(_box, mat, F(k * s * 0.07, s * 0.98, -s * 0.16), [0.1, yaw, k * 0.5], [s * 0.05, s * 0.26, s * 0.12]);
}
// 흘수선 젖은 띠(3라운드): 선체 표면에 정확히 밀착한 리본(스테이션마다 링을 높이로 보간 → 위치·UV 가 선체 널판과 일치).
//   y 아래→위: [wl-0.3, wl+solid, wl+wet·0.36, wl+wet], 정점색 [c0, c0, c1, 1] — 물가 solid 구간은 균일하게 짙고(젖은 판자), 그 위로 짧게 마른다.
//   (3라운드 마무리: 경계를 더 위·더 급하게 — 파도(±0.3m)에 가려도 어두운 띠가 읽히도록. 색은 살짝 녹회(물때) 기울임.)
//   버텍스 해상도가 낮은 선체 정점색만으로는 읽히지 않던 흘수선을 또렷하게 한다(정점 ~250, 재질 = 선체 재질).
function addWetBand(bag, st, mat, { wl = 0.3, wet = 1.0, solid = 0.16, c0 = [0.42, 0.42, 0.38], c1 = [0.74, 0.72, 0.69], uvS = TEX_SCALE.woodWae, keelDepth = 0.15, minHb = 0.35, out = 0.012 }) {
  const ys = [wl - 0.3, wl + solid, wl + solid + (wet - solid) * 0.3, wl + wet];
  const cs = [c0, c0, c1, [1, 1, 1]];
  for (const sign of [1, -1]) {
    const pos = [], uv = [], col = [], idx = [];
    let n = 0;
    for (let i = 0; i < st.length; i++) {
      const s = st[i];
      if (s.hb < minHb) continue;
      const ring = s.ring, RP = ring.length;
      const arc = [0];
      for (let k = 1; k < RP; k++) arc.push(arc[k - 1] + Math.hypot(ring[k].x - ring[k - 1].x, ring[k].y - ring[k - 1].y));
      const keelArc = arc[RP - 1] + keelDepth;
      for (let r = 0; r < 4; r++) {
        const Y = ys[r];
        let k = 0; while (k < RP - 2 && ring[k + 1].y > Y) k++;
        const a = ring[k], b = ring[k + 1];
        const f = THREE.MathUtils.clamp((a.y - Y) / Math.max(1e-4, a.y - b.y), 0, 1);
        const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f, dz = a.dz + (b.dz - a.dz) * f, ar = arc[k] + (arc[k + 1] - arc[k]) * f;
        pos.push(sign * (x + out), y, s.z + dz);
        uv.push((s.z + dz) / uvS.u, (sign > 0 ? ar : 2 * keelArc - ar) / uvS.v);
        col.push(cs[r][0], cs[r][1], cs[r][2]);
      }
      if (n > 0) for (let r = 0; r < 3; r++) { const a = (n - 1) * 4 + r, b = n * 4 + r; idx.push(a, b, b + 1, a, b + 1, a + 1); }
      n++;
    }
    if (n < 2) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals();
    let sx = 0; const nn = g.attributes.normal; for (let i = 0; i < nn.count; i++) sx += nn.getX(i);
    if (sx * sign < 0) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } g.computeVertexNormals(); }
    bag.add(g, mat, [0, 0, 0]);
    g.dispose();
  }
}
// 다테(楯·방패판): 세워 둔 나무 판 + 흰 문양 원반. pos = 발치, yaw 정면(+z), tilt 뒤로 기울임
function addTate(bag, pos, { yaw = 0, tilt = 0.18, w = 0.62, h = 1.05, mat = M.hullWaeDark, tint = 0x9c948a, mon = true } = {}) {
  const F = frameAt(pos, yaw);
  bag.add(_box, mat, F(0, h / 2, -Math.sin(tilt) * h / 2), [-tilt, yaw, 0], [w, h, 0.045], tint, { uvScale: { u: 1.2, v: 1.6 } });
  bag.add(_box, M.lacquer, F(0, h + 0.03, -Math.sin(tilt) * h), [-tilt, yaw, 0], [w + 0.05, 0.06, 0.07]);
  if (mon) bag.add(_disc12, M.painted, F(0, h * 0.62, 0.02 - Math.sin(tilt) * h * 0.62), [Math.PI / 2 - tilt, yaw, 0], [w * 0.28, 0.02, w * 0.28], 0xe6e0d2);
}
// 미요시(水押): 선수 끝선(용골→뱃전, bowRake 만큼 앞으로 기움)을 그대로 연장해 뱃전 위 hUp 까지 솟는 두꺼운 선수재
//   + 상단 뾰족 옻칠 갓(사각뿔) + 옻칠 띠 + 새김 홈 + 앞면 금박 원판(가문). 반환 { topY, topZ, ang, front:(k)=>[x,y,z] }(로프/장식 고정점)
function addMiyoshi(bag, st, { bowRake, hUp = 1.6, w = 0.32, d = 0.9, gold = true, goldR = 0.32, mat = M.hullWaeDark, bands = 2, grooves = true }) {
  const s = st[st.length - 1];
  const H = s.gunY - s.keelY;
  const zAt = (y) => s.z + bowRake * (y - s.keelY) / H;     // 선수 끝선(높이 y 에서의 z)
  const yB = s.keelY + 0.25, yT = s.gunY + hUp;
  const ang = Math.atan2(bowRake, H);                        // 기울기(rad)
  const dir = new THREE.Vector3(0, Math.cos(ang), Math.sin(ang));
  // 두 겹: 앞판(얇고 높음) + 뒷판(두껍고 낮음) — 선체 속으로 물려 들어가도록 뒤로 d 만큼
  const back = (y, k) => [0, y + dir.z * d * k, zAt(y) - dir.y * d * k];   // 뒤쪽 법선 = (0, sin, -cos)
  beam(bag, mat, back(yB, 0.35), back(yT, 0.35), w, d * 0.7);
  beam(bag, mat, back(yB + 0.2, 0.75), back(yT - 0.5, 0.75), w * 1.5, d * 0.6);
  // 상단 옻칠 갓(뾰족 사각뿔 + 목) + 옻칠 띠(bands) + 앞면 새김 홈
  const capC = back(yT - 0.2, 0.35);
  bag.add(_box, M.lacquer, capC, [ang, 0, 0], [w + 0.08, 0.4, d * 0.7 + 0.06]);
  const tip = back(yT + Math.min(0.3, (w + 0.08) * 0.75), 0.35);
  const tipH = Math.min(0.65, (w + 0.08) * 1.5);
  bag.add(_pyr, M.lacquer, tip, [ang, Math.PI / 4, 0], [(w + 0.08) * 0.62, tipH, (d * 0.7 + 0.06) * 0.62]);
  for (let i = 0; i < bands; i++) {
    const yy = yT - 0.75 - i * ((yT - yB - 1.2) / bands);
    bag.add(_box, M.lacquer, back(yy, 0.35), [ang, 0, 0], [w + 0.05, 0.1, d * 0.7 + 0.04]);
  }
  if (grooves) {
    const fz = d * 0.35 + 0.005;
    for (let i = 0; i < 3; i++) {
      const yy = yT - 1.35 - i * 0.28;
      const gc = back(yy, 0.35);
      bag.add(_box, M.black, [0, gc[1] - dir.z * fz, gc[2] + dir.y * fz], [ang, 0, 0], [w * 0.55, 0.035, 0.02]);
    }
  }
  const frontAt = (yy, k) => { const gc = back(yy, 0.35); const fz = d * 0.35 + 0.02; return [gc[0], gc[1] - dir.z * (fz + k), gc[2] + dir.y * (fz + k)]; };   // 앞면 위 점(앞쪽 법선 = (0, -sin, cos))
  const front = (k) => frontAt(yT - 0.9, k);
  if (gold) {
    bag.add(_disc, M.gold, front(0), [ang + Math.PI / 2, 0, 0], [goldR, 0.05, goldR]);
    bag.add(_disc, M.lacquer, front(0.03), [ang + Math.PI / 2, 0, 0], [goldR * 0.62, 0.05, goldR * 0.62]);
    bag.add(_disc, M.gold, front(0.06), [ang + Math.PI / 2, 0, 0], [goldR * 0.4, 0.05, goldR * 0.4]);
  }
  return { topY: yT - 0.1, topZ: zAt(yT - 0.1) - dir.y * d * 0.35, ang, frontAt };
}
// 방패판(盾板, 다테이타) — 협간(狭間) 실제 개구(판을 구멍 둘레 4조각으로 나눔) + 검은 옻칠 갓돌 + 이음 띠
function addTateita(bag, st, sign, { i0, i1, h = 0.95, thick = 0.1, hazamaEvery = 1.4, hazamaW = 0.2, hazamaH = 0.32, cap = true, mat = M.hullWaeDark, tint = null, inst = null }) {
  const bar = (p, r, s) => (inst ? inst.add(p, r, s) : bag.add(_box, M.lacquer, p, r, s));   // 협간 테·이음 띠(인스턴스 가능)
  const path = hullPath(st, sign, { i0, i1, yOff: 0.02, xOut: 0.0 });
  const uvo = { uvScale: TEX_SCALE.woodWae };
  const z0 = st[i0].z + 0.5, z1 = st[i1].z - 0.5;
  const hz = [];
  for (let z = z0 + 0.3; z < z1; z += hazamaEvery) hz.push(z);
  const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3();
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z, dy = b.y - a.y, len = Math.hypot(dx, dz), ry = Math.atan2(dx, dz);
    const pitch = -Math.atan2(dy, len), slen = Math.hypot(len, dy);   // 현호(sheer)를 따라 기울인 판(계단 현상 방지)
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, cz = (a.z + b.z) / 2;
    const C = [cx, cy + h / 2, cz];
    _q.setFromEuler(_e.set(pitch, ry, 0, 'YXZ'));
    const at = (lx, ly, lz) => { _v.set(lx, ly, lz).applyQuaternion(_q); return [C[0] + _v.x, C[1] + _v.y, C[2] + _v.z]; };
    const slits = hz.filter((z) => !(z < Math.min(a.z, b.z) || z >= Math.max(a.z, b.z))).map((z) => {
      const f = (z - a.z) / (dz || 1);
      const lz = THREE.MathUtils.clamp((f - 0.5) * slen, -slen / 2 + hazamaW / 2 + 0.03, slen / 2 - hazamaW / 2 - 0.03);
      return { lz };
    }).sort((p, q) => p.lz - q.lz);
    if (!slits.length) bag.add(_box, mat, C, [pitch, ry, 0], [thick, h, slen + 0.04], tint, uvo);
    else {
      // 구멍 둘레 조각: [cur, lz-hw] 전체 높이 / 구멍 위·아래 띠 / 다음
      const hw = hazamaW / 2, hh = hazamaH / 2, ly = h * 0.58 - h / 2;   // 구멍 중심(로컬 y, 판 중심 기준)
      let cur = -slen / 2 - 0.02;
      const piece = (l0, l1, y0, y1) => { if (l1 - l0 < 0.01 || y1 - y0 < 0.01) return; bag.add(_box, mat, at(0, (y0 + y1) / 2, (l0 + l1) / 2), [pitch, ry, 0], [thick, y1 - y0, l1 - l0], tint, uvo); };
      for (const s of slits) {
        piece(cur, s.lz - hw, -h / 2, h / 2);
        piece(s.lz - hw, s.lz + hw, -h / 2, ly - hh);
        piece(s.lz - hw, s.lz + hw, ly + hh, h / 2);
        cur = s.lz + hw;
        // 옻칠 테(위·아래) — 바깥면
        bar(at(sign * (thick / 2 + 0.015), ly + hh + 0.03, s.lz), [pitch, ry, 0], [0.04, 0.05, hazamaW + 0.14]);
        bar(at(sign * (thick / 2 + 0.015), ly - hh - 0.03, s.lz), [pitch, ry, 0], [0.04, 0.05, hazamaW + 0.14]);
      }
      piece(cur, slen / 2 + 0.02, -h / 2, h / 2);
    }
    if (cap) bag.add(_box, M.lacquer, at(0, h / 2 + 0.035, 0), [pitch, ry, 0], [thick + 0.08, 0.07, slen + 0.06]);
    // 판 이음 세로 옻칠 띠(격 세그먼트)
    if (i % 3 === 1) bar(at(sign * (thick / 2 + 0.01), 0, 0), [pitch, ry, 0], [0.03, h - 0.02, 0.07]);
  }
  return path;
}
// 성곽 벽 링(총야구라) v2: 중심(cx,cz), x 폭 w, z 깊이 d(프레임 기준선), 바닥 y0.
//   levels: [{ h, kind:'slit'|'square'|'window'|'none', ports:[{sign:±1, z}], door:'z+'|'z-'|null, skirt, tint, through, override(sideIdx, bayIdx, nb)→kind|null, eave:{out,rise,...}|null }]
//   프레임(옻칠 기둥·가로대) 앞면 F = postT/2+0.02, 회벽 패널은 F-recess 에 함몰(panelGeo — 가장자리 그늘 구움). 협간/창/문은 실제 개구,
//   포문은 addGunport(through) + 포신. 층 끝에 eave 가 있으면 처마 링. 포문은 cannonPoints 에 push. 반환: 벽 상단 y
function addCastleRing(bag, { cx = 0, cz = 0, w, d, y0, levels, bay = 1.6, postT = 0.2, wallMat = M.plaster, wallUV = TEX_SCALE.plaster, frameMat = M.lacquer, cannonPoints = null, cannonLen = 2.3, cannonR = 0.18, sills = true, recess = 0.15, portY = 1.15, portW = 0.8, portH = 0.68, skirtMat = M.hullWaeDark, inst = null }) {
  // 얇은 살(격자창 살·창틀·허리띠) — inst(BoxInst) 가 있으면 인스턴스로, 없으면 병합
  const bar = (p, r, s) => (inst ? inst.add(p, r, s) : bag.add(_box, frameMat, p, r, s));
  const sides = [
    { n: [1, 0], len: d, at: (u) => [cx + w / 2, cz - d / 2 + u], corner: true },
    { n: [-1, 0], len: d, at: (u) => [cx - w / 2, cz + d / 2 - u], corner: true },
    { n: [0, 1], len: w, at: (u) => [cx + w / 2 - u, cz + d / 2], corner: false },
    { n: [0, -1], len: w, at: (u) => [cx - w / 2 + u, cz - d / 2], corner: false },
  ];
  const F = postT / 2 + 0.02;          // 프레임 앞면(out)
  const pf = F - recess;               // 패널 앞면(out)
  let y = y0;
  levels.forEach((lv, li) => {
    const h = lv.h;
    const dep = lv.depth ?? 0.42;      // 개구 터널 깊이
    sides.forEach((s, si) => {
      const nb = Math.max(1, Math.round(s.len / bay)), bw = s.len / nb;
      const yaw = Math.atan2(s.n[0], s.n[1]);
      const P = (u, out, yy) => { const [x, z] = s.at(u); return [x + s.n[0] * out, yy, z + s.n[1] * out]; };
      // 가로대(아래/위) — 앞면 F 에 맞춤
      if (sills && li === 0) bag.add(_box, frameMat, P(s.len / 2, 0.02, y + postT / 2), [0, yaw, 0], [s.len + postT * 1.3, postT, postT]);
      bag.add(_box, frameMat, P(s.len / 2, 0.02, y + h - postT / 2), [0, yaw, 0], [s.len + postT * 1.3, postT, postT]);
      // 포문 베이 인덱스
      const portBays = new Map();
      if (lv.ports && s.n[0] !== 0) for (const pt of lv.ports) {
        if (pt.sign !== s.n[0]) continue;
        const u = s.n[0] > 0 ? pt.z - (cz - d / 2) : (cz + d / 2) - pt.z;
        const bi = Math.min(nb - 1, Math.max(0, Math.floor(u / bw)));
        portBays.set(bi, pt);
      }
      const doorBay = (lv.door === 'z+' && s.n[1] > 0) || (lv.door === 'z-' && s.n[1] < 0) ? Math.floor(nb / 2) : -1;
      const skirt = lv.skirt ?? 0;
      for (let i = 0; i < nb; i++) {
        const um = (i + 0.5) * bw;
        const kind = lv.override?.(si, i, nb) ?? lv.kind;
        // 기둥(베이 경계; 모서리는 x 면만)
        for (const k of (i === 0 ? [0, 1] : [1])) {
          const u = (i + k) * bw;
          const isCorner = u < 0.01 || u > s.len - 0.01;
          if (isCorner && !s.corner) continue;
          const pt2 = isCorner ? postT * 1.35 : postT;
          bag.add(_box, frameMat, P(u, isCorner ? 0.02 + (pt2 - postT) / 2 : 0.02, y + h / 2), [0, yaw, 0], [pt2, h + 0.02, pt2]);
        }
        // 패널(함몰) — 베이 폭 + 기둥 뒤로 겹침. 구멍은 kind 에 따라
        const pw = bw + postT, ph = h;
        let hole = null, through = !!lv.through, depth = dep;
        const pt = portBays.get(i);
        if (i === doorBay) { hole = { w: 0.95, h: 1.7, y: postT + 0.85 }; depth = 0.9; }
        else if (pt) { hole = { w: portW + 0.04, h: portH + 0.04, y: portY }; through = true; depth = 0.05; }
        else if (kind === 'slit') {
          const k3 = (i + (s.n[0] !== 0 ? 0 : 1)) % 3;
          hole = k3 === 1 ? { w: 0.24, h: 0.24, y: h * 0.56 } : { w: 0.12, h: Math.min(0.55, h * 0.45), y: h * 0.56 };
        } else if (kind === 'square') { if (i % 2 === 0) hole = { w: 0.38, h: 0.38, y: h * 0.6 }; }
        else if (kind === 'window') { hole = { w: Math.min(bw * 0.58, 1.1), h: h * 0.42, y: h * 0.56 }; }
        const tv = 0.955 + 0.045 * (((i * 7 + si * 3 + li * 5) % 5) / 4);   // 베이별 미세 명도 변주(회벽 얼룩)
        const tint = new THREE.Color(lv.tint ?? 0xffffff).multiplyScalar(tv);
        const g = panelGeo({ w: pw, h: ph, hole, depth, through, uvS: wallUV, uOff: um + si * 3.1, vOff: y, topK: 0.5, edgeK: 0.68, tint });
        bag.add(g, wallMat, P(um, pf, y), [0, yaw, 0]);
        g.dispose();
        // 하단 검은 판벽(下見板, skirt) — 함몰면 위에 얇게
        if (skirt > 0) {
          bag.add(_box, skirtMat, P(um, pf + 0.025, y + postT * 0.5 + skirt / 2), [0, yaw, 0], [bw + 0.03, skirt, 0.05], 0x5a544c, { uvScale: { u: 2.0, v: 1.3 } });
          bar(P(um, pf + 0.045, y + postT * 0.5 + skirt + 0.03), [0, yaw, 0], [bw + 0.03, 0.06, 0.09]);
        }
        if (i === doorBay) {
          // 문틀(옻칠) + 상인방
          bag.add(_box, frameMat, P(um, pf + 0.03, y + postT + 1.72), [0, yaw, 0], [1.15, 0.1, 0.1]);
          for (const k of [-1, 1]) bag.add(_box, frameMat, P(um + k * 0.53, pf + 0.03, y + postT + 0.85), [0, yaw, 0], [0.09, 1.72, 0.1]);
          continue;
        }
        if (pt) {
          // 포문: 진짜 구멍(패널 hole) + addGunport(through: 터널·검은 안판·테두리·들어올린 덮개·걸이 로프) + 포신
          addGunport(bag, P(um, pf, y + portY), yaw, { w: portW, h: portH, through: true, depth: 0.55, thick: 0.14, open: 1.35, mat: M.hullWaeDark, frameMat, innerMat: M.black, lidMat: M.hullWaeDark });
          if (cannonPoints) {
            const side = s.n[0] > 0 ? 'left' : 'right';
            cannonPoints.push(addCannon(bag, P(um, pf + 0.9, y + portY - 0.03), side, { len: cannonLen, r: cannonR, carriage: false, woodMat: M.hullWaeDark }));
          }
          continue;
        }
        if (hole && kind === 'square') {
          // 격자(2×2) 창살
          bar(P(um, pf + 0.01, y + hole.y), [0, yaw, 0], [hole.w + 0.02, 0.04, 0.04]);
          bar(P(um, pf + 0.01, y + hole.y), [0, yaw, 0], [0.04, hole.h + 0.02, 0.04]);
        } else if (hole && kind === 'window') {
          // 격자창(格子窓): 세로 살 4 + 가로 살 1 + 옻칠 창틀 (인스턴스)
          const nbar = 4;
          for (let k = 0; k < nbar; k++) bar(P(um + (k / (nbar - 1) - 0.5) * hole.w * 0.72, pf + 0.02, y + hole.y), [0, yaw, 0], [0.045, hole.h, 0.045]);
          bar(P(um, pf + 0.02, y + hole.y), [0, yaw, 0], [hole.w, 0.035, 0.035]);
          bar(P(um, pf + 0.03, y + hole.y + hole.h / 2 + 0.04), [0, yaw, 0], [hole.w + 0.16, 0.08, 0.1]);
          bar(P(um, pf + 0.03, y + hole.y - hole.h / 2 - 0.04), [0, yaw, 0], [hole.w + 0.16, 0.08, 0.1]);
        }
      }
    });
    y += h;
    if (lv.eave) addEaveRing(bag, { cx, cz, w: w + F * 2, d: d + F * 2, y: y - (lv.eave.drop ?? 0.06), ...lv.eave });
  });
  return y;
}
// AO 존 리스트 → ao 함수
function makeAO(zones) {
  return (x, y, z, nx, ny) => {
    let f = ny < -0.3 ? 0.7 : 1;
    for (const zn of zones) {
      const ax = zn.abs ? Math.abs(x) : x;
      if (ax > zn.x0 && ax < zn.x1 && y > zn.y0 && y < zn.y1 && z > zn.z0 && z < zn.z1) f *= zn.f;
    }
    return Math.max(0.3, f);
  };
}

// ══════════════════════════ 세키부네(関船) ══════════════════════════
export function buildSekibune(spec) {
  ensureWaeTex();
  const group = new THREE.Group();
  const bag = new PartBag();
  const sails = [], flags = [], cannonPoints = [];
  const L = spec.length, B = spec.beam;

  // 1) 선체: 날렵한 V형, 앞으로 크게 기운 미요시, 각진 빌지, 사각 트랜섬
  const { geo, st } = buildHull({
    length: L, beam: B, draft: 1.05, freeboard: 1.5, stations: 28, ringPts: 9,
    bowW: 0.03, sternW: 0.5, bowLen: 0.4, sternLen: 0.26, fullness: 0.5,
    chine: 0.55, bottom: 0.35, deadrise: 0.16, flare: 0.12, bilgeStart: 0.35,
    sheerBow: 0.95, sheerStern: 0.5, bowKeelUp: 1.0, sternKeelUp: 0.4, bowRake: 1.45, sternRake: 0.35,
    uvScale: TEX_SCALE.woodWae, waterline: { y: 0.3, color: 0x4a4034, fade: 0.9, wet: 0.7, wetDark: 0.4 },
  });
  bag.add(geo, M.hullWae); geo.dispose();
  addWetBand(bag, st, M.hullWae, { wl: 0.3, wet: 1.0, solid: 0.2, c0: [0.39, 0.39, 0.35], c1: [0.72, 0.7, 0.67] });
  const inst = new BoxInst(M.lacquer);   // 협간 테·이음 띠 인스턴서(정점 ~1.2k 절약, 드로우콜 +1)
  addKeel(bag, st, M.hullWaeDark, { w: 0.22, h: 0.26 });
  addRudder(bag, st, M.hullWaeDark, { w: 0.18, h: 2.1, d: 0.95, rake: 0.3 });
  const miyo = addMiyoshi(bag, st, { bowRake: 1.45, hUp: 1.25, w: 0.3, d: 0.85, goldR: 0.3, bands: 2 });
  const deckDrop = 0.28;
  const deckGeo = buildDeck(st, { drop: deckDrop, camber: 0.06, uvScale: TEX_SCALE.deckWae, hatches: [{ z0: -2.6, z1: -1.2, w: 1.1 }] });
  bag.add(deckGeo, M.deckWae); deckGeo.dispose();
  const deckY = st[Math.floor(st.length / 2)].gunY - deckDrop;
  const dY = (z) => sectionAt(st, z).gunY - deckDrop;
  addWales(bag, st, M.hullWaeDark, { yOff: -0.06, h: 0.2, w: 0.16, xOut: 0.04 });
  addWales(bag, st, M.hullWaeDark, { yOff: -0.78, h: 0.15, w: 0.11, xOut: 0.03 });
  addPlankLines(bag, st, M.hullWae, { yOffs: [-0.42, -1.15, -1.5], step: 0.022, band: 0.09, color: 0xd6d0c4 });
  addHatch(bag, M.hullWaeDark, { pos: [0, dY(-1.9), -1.9], w: 1.1, d: 1.4, h: 0.22 });

  // 2) 방패판(다테이타, 협간 실제 개구) — 선수 지휘대 뒤부터 선미까지. 뒤쪽 1/3 은 흑백 진막(陣幕) 커튼
  const tI0 = 3, tI1 = st.length - 6;
  for (const sign of [1, -1]) {
    const path = addTateita(bag, st, sign, { i0: tI0, i1: tI1, h: 1.05, thick: 0.1, hazamaEvery: 1.35, hazamaH: 0.34, tint: 0xb9b2a6, inst });
    const cut = path.filter((p) => p.z < 0.2 && p.z > st[tI0].z - 0.1);
    curtainAlong(bag, WM.jinmaku, cut, { yTop: cut[0].y + 1.0, h: 0.86, out: 0.1, period: 2.4, sign });
  }
  // 3) 선미 야카타(屋形): 지휘 좌소 — 옻칠 기둥 4 + 흰 회벽 측판 + 앞 트임 + 곡선 판자 지붕
  const az = st[3].z + 1.75, ay = st[3].gunY + 0.02, aw = 2.7, ad = 2.5, ah = 1.25;
  bag.add(_box, M.deckWae, [0, ay - 0.05, az], [0, 0, 0], [aw + 0.3, 0.1, ad + 0.3], null, { uvScale: TEX_SCALE.deckWae });
  for (const sx of [-1, 1]) {
    // 측판: 함몰 회벽 패널(가장자리 그늘) + 격자 소창
    const g = panelGeo({ w: ad, h: ah, hole: { w: 0.7, h: 0.4, y: ah * 0.62 }, depth: 0.1, edgeK: 0.7, topK: 0.55 });
    bag.add(g, M.plaster, [sx * (aw / 2 - 0.02), ay, az], [0, sx > 0 ? Math.PI / 2 : -Math.PI / 2, 0]); g.dispose();
    for (let k = 0; k < 3; k++) bag.add(_box, M.lacquer, [sx * aw / 2, ay + ah * 0.62, az + (k - 1) * 0.22], [0, 0, 0], [0.04, 0.42, 0.04]);
    bag.add(_box, M.lacquer, [sx * aw / 2, ay + ah * 0.34, az], [0, 0, 0], [0.12, 0.1, ad + 0.1]);   // 허리 가로대(창 아래)
    for (const sz of [-1, 1]) bag.add(_box, M.lacquer, [sx * aw / 2, ay + ah / 2, az + sz * ad / 2], [0, 0, 0], [0.16, ah + 0.1, 0.16]);
  }
  bag.add(_box, M.plaster, [0, ay + ah / 2, az - ad / 2], [0, 0, 0], [aw, ah, 0.08]);
  bag.add(_box, M.lacquer, [0, ay + ah - 0.06, az], [0, 0, 0], [aw + 0.2, 0.12, ad + 0.2]);
  bag.add(_box, M.lacquer, [0, ay + 0.06, az], [0, 0, 0], [aw + 0.2, 0.12, ad + 0.2]);
  addRoof(bag, { pos: [0, ay + ah + 0.02, az], w: aw, d: ad, h: 0.62, ridge: 0.45, over: 0.5, curve: 0.35, upturn: 0.14, tileMat: M.hullWaeDark, woodMat: M.lacquer, ridgeMat: M.lacquer, thick: 0.1 });
  // 야카타 뒤 진막(선미 트랜섬 위)
  bag.add(_box, M.hullWaeDark, [0, st[0].gunY + 0.35, st[0].z + 0.15], [0, 0, 0], [st[0].hb * 1.9, 0.7, 0.08], null, { uvScale: TEX_SCALE.woodWae });
  bag.add(_box, M.lacquer, [0, st[0].gunY + 0.72, st[0].z + 0.15], [0, 0, 0], [st[0].hb * 1.95, 0.08, 0.14]);
  // 4) 선수 지휘대(물견대): 단 + 옻칠 난간
  const fz = st[st.length - 6].z + 0.2, fy = sectionAt(st, fz).gunY + 0.32;
  bag.add(_box, M.hullWaeDark, [0, fy, fz - 0.2], [0, 0, 0], [1.9, 0.1, 1.7], null, { uvScale: TEX_SCALE.woodWae });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) bag.add(_box, M.lacquer, [sx * 0.9, fy - 0.35, fz - 0.2 + sz * 0.8], [0, 0, 0], [0.1, 0.7, 0.1]);
  const frail = [{ x: 0.95, y: fy, z: fz - 1.05 }, { x: 0.95, y: fy, z: fz + 0.65 }, { x: -0.95, y: fy, z: fz + 0.65 }, { x: -0.95, y: fy, z: fz - 1.05 }];
  addRailing(bag, M.lacquer, frail, { h: 0.85, postEvery: 1, postW: 0.07, rails: [1, 0.55], railR: 0.03, closed: false });
  addStairs(bag, M.hullWaeDark, { pos: [0, dY(fz - 1.2), fz - 2.6], yaw: 0, steps: 4, w: 0.9, rise: (fy - dY(fz - 1.2)) / 4, run: 0.34 });
  // 5) 선회포 1/1 — 방패판 위 옻칠 요크
  const gz = 3.2;
  for (const [side, sign] of [['left', 1], ['right', -1]]) {
    const gy = sectionAt(st, gz).gunY + 1.02;
    const gx = sign * (hullXAt(st, gz, gy - 0.6) + 0.06);
    cannonPoints.push(addCannon(bag, [gx + sign * 0.55, gy + 0.05, gz], side, { len: 1.15, r: 0.09, carriage: false }));
    bag.add(_cyl, M.lacquer, [gx - sign * 0.05, gy - 0.5, gz], [0, 0, 0], [0.07, 0.75, 0.07]);
    bag.add(_box, M.lacquer, [gx - sign * 0.05, gy - 0.05, gz], [0, 0, 0], [0.32, 0.12, 0.12]);
  }
  // 6) 돛대·사각돛·로프 + 슈라우드(줄사다리)
  const mz = 1.4, mTop = 11.8;
  addMast(bag, { z: mz, base: deckY, top: mTop, r: 0.17, mat: M.hullWaeDark, knobMat: M.lacquer, bands: 2, bandMat: M.lacquer });
  const sw = 5.0, sh = 5.8, sy = mTop - 0.9;
  sails.push(addSail(group, { pos: [0, sy, mz], w: sw, h: sh, kind: 'square', bulge: 0.11, mat: WM.sailMon2, sparMat: M.hullWaeDark }));
  addRigging(bag, [0, mTop - 0.2, mz], [0, miyo.topY, miyo.topZ], { r: 0.03, sag: 0.35, segs: 5 });
  addRigging(bag, [0, mTop - 0.2, mz], [0, ay + ah + 0.7, az], { r: 0.03, sag: 0.3, segs: 4 });
  for (const sign of [-1, 1]) {
    addRigging(bag, [0, mTop - 0.4, mz], [sign * (hullXAt(st, mz + 2.4, deckY + 0.9) - 0.05), deckY + 1.15, mz + 2.4], { r: 0.024 });
    addRatlines(bag, [sign * (hullXAt(st, mz - 1.0, deckY + 1.0) - 0.12), deckY + 1.08, mz - 1.0], [sign * 0.12, mTop - 1.5, mz - 0.05], { w: 1.25, wTop: 0.22, rungs: 9, r: 0.022, rungR: 0.012, sag: 0.02 });
    addRigging(bag, [sign * sw * 0.55, sy, mz], [0, mTop - 0.05, mz], { r: 0.02 });                       // 활대 리프트
    addRigging(bag, [sign * sw * 0.5, sy - sh, mz + 0.35], [sign * 1.4, deckY + 0.9, mz - 3.6], { r: 0.022, sag: 0.25, segs: 3 }); // 시트
  }
  // 7) 노 10쌍(가늘고 길게) — 방패판 아래 뱃전에서 + 노걸이
  const oarList = oarPositions(st, { perSide: 10, t0: 0.19, t1: 0.73, yOff: -0.4, xOut: 0.06 });
  const oars = addOars(group, oarList, { mat: M.hullWae, len: 5.0, r: 0.045, tilt: 0.5 });
  fixOarColors(group);
  addOarLocks(bag, oarList, { size: 0.9, pin: false });
  // 8) 왜병 8(v2, 자세 다양) + 지휘관 + 소품
  const crew = [
    [0.85, 5.3, 'spear', 0.1], [-0.9, 4.4, 'gunner', -Math.PI / 2 - 0.2], [1.0, 2.9, 'gunner', Math.PI / 2 + 0.2],
    [-0.9, 0.3, 'archer', -Math.PI / 2], [0.9, -1.4, 'spear', Math.PI / 2], [-0.8, -3.2, 'stand', 0.6], [0.5, -0.4, 'gunner', -0.4], [-1.0, 1.9, 'spear', -Math.PI / 2 + 0.3],
    [-0.35, 3.7, 'archer', 0.35], [0.7, -2.7, 'stand', -2.1],   // 3라운드 추가: 선수 쪽 궁수 + 해치 옆 대기병
  ];
  crew.forEach(([x, z, pose, yaw], i) => addCrewV2(bag, [x, dY(z), z], { yaw, pose, faction: 'wae', seed: 20 + i }));
  addCrewV2(bag, [0, fy + 0.05, fz - 0.3], { yaw: 0, pose: 'officer', faction: 'wae', seed: 29 });        // 지휘관(선수 지휘대)
  addCrewV2(bag, [0.2, ay, az + 0.2], { yaw: 0.2, pose: 'stand', faction: 'wae', seed: 30, scale: 0.97 }); // 야카타 안
  addBarrel(bag, [-0.9, dY(-3.9), -3.9], { r: 0.27, h: 0.66, mat: M.hullWaeDark });
  addBarrel(bag, [0.9, dY(-4.0), -4.0], { r: 0.24, h: 0.6, mat: M.hullWaeDark, lying: true, yaw: 0.4 });
  addRopeCoil(bag, [0.9, dY(6.4), 6.4], { r: 0.26 });
  addCrate(bag, [-0.7, dY(6.0), 6.0], { w: 0.7, h: 0.5, d: 0.7, mat: M.hullWaeDark, yaw: 0.3 });
  addCrate(bag, [0.75, dY(0.5), 0.5], { w: 0.55, h: 0.42, d: 0.55, mat: M.hullWaeDark, yaw: -0.5 });          // 돛대 옆 탄약 상자
  addBarrel(bag, [-1.0, dY(2.6), 2.6], { r: 0.22, h: 0.55, mat: M.hullWaeDark, lying: true, yaw: 1.3 });   // 물통(눕힘)
  addAnchor(bag, [-1.15, st[st.length - 4].gunY + 0.75, st[st.length - 4].z - 0.5], { size: 1.0, yaw: 0.3, mat: M.black, woodMat: M.hullWaeDark });
  addLantern(bag, [aw / 2 + 0.12, ay + ah - 0.35, az + ad / 2 + 0.1], { r: 0.15, h: 0.26, hang: 0.18 });
  // 창 다발(선미) + 다테 2(선미 좌우)
  for (let i = 0; i < 4; i++) bag.add(_cyl6, M.painted, [-0.2 + i * 0.12, dY(-4.8) + 1.4, -4.8 - i * 0.05], [0.12 - i * 0.05, 0, 0.1 * (i - 1.5)], [0.02, 2.8, 0.02], 0x4a3620);
  addTate(bag, [1.05, dY(-0.6), -0.6], { yaw: -Math.PI / 2, tilt: 0.16, w: 0.55, h: 0.95 });
  addTate(bag, [-1.05, dY(2.2), 2.2], { yaw: Math.PI / 2, tilt: 0.16, w: 0.55, h: 0.95 });
  // 9) 깃발: 붉은 노보리 + 흰 노보리(선미 좌우) + 야카타 위 적기 — 노보리는 아틀라스 재질 1개
  flags.push(addFlag(bag, group, { pos: [1.15, ay + 0.1, az - 0.9], poleH: 3.8, poleR: 0.03, w: 0.62, h: 2.3, mat: WM.nobori, uv: NOB_UV(2), kind: 'nobori', dir: -1, poleMat: M.lacquer }));
  flags.push(addFlag(bag, group, { pos: [-1.15, ay + 0.1, az - 0.9], poleH: 3.8, poleR: 0.03, w: 0.62, h: 2.3, mat: WM.nobori, uv: NOB_UV(0), kind: 'nobori', dir: 1, poleMat: M.lacquer }));
  flags.push(addFlag(bag, group, { pos: [0, ay + ah + 0.6, az + 0.2], poleH: 2.3, poleR: 0.03, w: 1.35, h: 0.95, mat: M.flagWae, dir: 1, poleMat: M.lacquer }));
  // 깃대 받침(야카타 바닥 블록)
  for (const sx of [-1, 1]) bag.add(_box, M.hullWaeDark, [sx * 1.15, ay + 0.28, az - 0.9], [0, 0, 0], [0.14, 0.36, 0.14], 0x8a8078);

  bag.build(group, { ao: makeAO([
    { abs: true, x0: 0, x1: aw / 2 + 0.6, y0: ay - 0.2, y1: ay + ah + 0.1, z0: az - ad / 2 - 0.6, z1: az + ad / 2 + 0.6, f: 0.7 },   // 야카타 처마 아래
    { abs: true, x0: 0, x1: 1.1, y0: fy - 0.5, y1: fy + 0.02, z0: fz - 1.2, z1: fz + 0.8, f: 0.7 },                                     // 지휘대 아래
  ]) });
  inst.build(group, 'lacquerBars');
  return finishShip(group, { type: 'sekibune', deckY: deckY + 0.5, cannonPoints, sails, flags, oars, length: L, beam: B });
}

// ══════════════════════════ 아타케부네(安宅船) ══════════════════════════
export function buildAtakebune(spec) {
  ensureWaeTex();
  const group = new THREE.Group();
  const bag = new PartBag();
  const sails = [], flags = [], cannonPoints = [];
  const L = spec.length, B = spec.beam;

  // 1) 선체: 상자형 평저·풍만, 큰 미요시, 넓은 트랜섬
  const { geo, st } = buildHull({
    length: L, beam: B, draft: 1.7, freeboard: 2.3, stations: 30, ringPts: 10,
    bowW: 0.1, sternW: 0.66, bowLen: 0.32, sternLen: 0.22, fullness: 0.7,
    chine: 0.7, bottom: 0.55, deadrise: 0.05, flare: 0.1, bilgeStart: 0.45,
    sheerBow: 0.9, sheerStern: 0.45, bowKeelUp: 1.0, sternKeelUp: 0.4, bowRake: 1.8, sternRake: 0.4,
    uvScale: TEX_SCALE.woodWae, waterline: { y: 0.35, color: 0x4a4034, fade: 0.9, wet: 0.8, wetDark: 0.4 },
  });
  bag.add(geo, M.hullWae); geo.dispose();
  addWetBand(bag, st, M.hullWae, { wl: 0.35, wet: 1.3, solid: 0.26, c0: [0.38, 0.38, 0.34], c1: [0.7, 0.68, 0.65] });
  const inst = new BoxInst(M.lacquer);   // 얇은 옻칠 살 인스턴서(격자창·창틀·허리띠·협간 테)
  addKeel(bag, st, M.hullWaeDark, { w: 0.3, h: 0.34 });
  addRudder(bag, st, M.hullWaeDark, { w: 0.24, h: 2.7, d: 1.15, rake: 0.3 });
  const miyo = addMiyoshi(bag, st, { bowRake: 1.8, hUp: 2.0, w: 0.38, d: 1.05, goldR: 0.42, bands: 3 });
  // 선수 금박 사자머리(미요시 앞, 앞을 노려봄)
  addLionHead(bag, miyo.frontAt(miyo.topY - 0.14, 0.28), { yaw: 0, pitch: -miyo.ang * 0.5, size: 0.7 });
  const deckDrop = 0.3;
  const deckGeo = buildDeck(st, { drop: deckDrop, camber: 0.08, uvScale: TEX_SCALE.deckWae });
  bag.add(deckGeo, M.deckWae); deckGeo.dispose();
  const deckY = st[Math.floor(st.length / 2)].gunY - deckDrop;
  const dY = (z) => sectionAt(st, z).gunY - deckDrop;
  addWales(bag, st, M.hullWaeDark, { yOff: -0.04, h: 0.26, w: 0.2, xOut: 0.05 });
  addWales(bag, st, M.hullWaeDark, { yOff: -0.95, h: 0.22, w: 0.16, xOut: 0.04 });
  addPlankLines(bag, st, M.hullWae, { yOffs: [-0.5, -1.4, -1.9], step: 0.025, band: 0.1, color: 0xd6d0c4 });

  // 2) 성곽(総矢倉) — 선체보다 넓은 슬래브 + 지지 까치발 + 2층 벽 링(함몰 회벽·실제 개구·처마) + 상갑판 흉벽
  const cz0 = -L * 0.39, cz1 = L * 0.27, clen = cz1 - cz0, cmz = (cz0 + cz1) / 2;
  const cw = B + 1.7;                       // 현측 overhang 0.85
  const slabB = 2.05, slabT = 2.62;         // 슬래브(성곽 바닥 보) 아래/위
  const cy0 = slabT;
  bag.add(_box, M.hullWaeDark, [0, (slabB + slabT) / 2, cmz], [0, 0, 0], [cw, slabT - slabB, clen], 0x9c9791, { uvScale: TEX_SCALE.woodWae });
  bag.add(_box, M.lacquer, [0, slabT - 0.08, cmz], [0, 0, 0], [cw + 0.08, 0.16, clen + 0.08]);           // 슬래브 상단 옻칠 띠
  for (const sign of [-1, 1]) {
    // 까치발(張出 지지 보) — 선체 현측 → 슬래브 바깥 모서리
    for (let z = cz0 + 0.9; z < cz1 - 0.5; z += 1.85) {
      const y1 = 1.5, x1 = hullXAt(st, z, y1) + 0.03;
      beam(bag, M.lacquer, [sign * x1, y1, z], [sign * (cw / 2 - 0.1), slabB + 0.02, z], 0.16, 0.2);
      beam(bag, M.hullWaeDark, [sign * (x1 - 0.02), slabB - 0.02, z], [sign * (cw / 2 - 0.05), slabB - 0.02, z], 0.14, 0.14);
    }
  }
  // 성곽 벽: 1층 포문(현측 3·3) + 앞면 출입구 + 격자 소창, 2층 협간(실제 개구) + 앞면 중앙 지휘 발코니 창. 층 사이/상단 기와 처마 링
  const portZs = [cz0 + clen * 0.22, cmz, cz1 - clen * 0.22];
  const ports = [];
  for (const sign of [1, -1]) for (const z of portZs) ports.push({ sign, z });
  const lv1H = 2.3, lv2H = 1.95, postT = 0.2;
  const F = postT / 2 + 0.02;
  const balconyBays = (si, i, nb) => (si === 2 && (i === Math.floor(nb / 2) || i === Math.floor(nb / 2) - 1 || i === Math.floor(nb / 2) + 1) ? 'window' : null);
  const wallTop = addCastleRing(bag, {
    cx: 0, cz: cmz, w: cw, d: clen, y0: cy0, bay: 1.6, postT, wallUV: TEX_SCALE.plaster, recess: 0.15, portY: 1.15,
    levels: [
      { h: lv1H, kind: 'square', ports, door: 'z+', skirt: 0.62, tint: 0xd8d3ca, depth: 0.45, eave: { out: 0.55, rise: 0.3, brackets: 3.2, drop: 0.04 } },
      { h: lv2H, kind: 'slit', tint: 0xe4e0d8, depth: 0.42, override: balconyBays, eave: { out: 0.6, rise: 0.32, brackets: 0, drop: 0.3 } },
    ],
    cannonPoints, cannonLen: 2.0, cannonR: 0.16, inst,
  });
  // 2층 앞면 지휘 발코니(高欄): 1층 처마 위에 얹은 마루 + 옻칠 난간 + 까치발
  {
    const by = cy0 + lv1H + 0.34, bz = cmz + clen / 2 + F, bd = 0.62, bwid = 1.6 * 3 + 0.2;
    bag.add(_box, M.hullWaeDark, [0, by, bz + bd / 2], [0, 0, 0], [bwid, 0.08, bd], 0xa39a8e, { uvScale: TEX_SCALE.deckWae });
    bag.add(_box, M.lacquer, [0, by + 0.01, bz + bd - 0.03], [0, 0, 0], [bwid + 0.06, 0.1, 0.07]);
    const rail = [{ x: bwid / 2, y: by + 0.04, z: bz }, { x: bwid / 2, y: by + 0.04, z: bz + bd }, { x: -bwid / 2, y: by + 0.04, z: bz + bd }, { x: -bwid / 2, y: by + 0.04, z: bz }];
    addRailing(bag, M.lacquer, rail, { h: 0.78, postEvery: 1, postW: 0.07, rails: [1, 0.55], railR: 0.028, closed: false });
    bag.add(_box, M.lacquer, [0, by + 0.44, bz + bd], [0, 0, 0], [0.07, 0.78, 0.07]);
    for (const k of [-1, 1]) beam(bag, M.lacquer, [k * bwid * 0.4, by - 0.06, bz + bd - 0.08], [k * bwid * 0.4, by - 0.55, bz + 0.05], 0.1, 0.1);
    // 발코니 지휘관 + 조총병 1
    addCrewV2(bag, [0.15, by + 0.04, bz + 0.3], { yaw: 0.05, pose: 'officer', faction: 'wae', seed: 61 });
    addCrewV2(bag, [-1.35, by + 0.04, bz + 0.28], { yaw: -0.2, pose: 'gunner', faction: 'wae', seed: 62 });
    // 앞면 상단 금박 가문(丸に十字) 원판 — 발코니 위 벽
    bag.add(_disc, M.gold, [0, by + 1.35, bz - 0.13], [Math.PI / 2, 0, 0], [0.42, 0.04, 0.42]);
    bag.add(_disc, M.lacquer, [0, by + 1.35, bz - 0.10], [Math.PI / 2, 0, 0], [0.3, 0.04, 0.3]);
    bag.add(_box, M.gold, [0, by + 1.35, bz - 0.08], [0, 0, 0], [0.5, 0.07, 0.03]);
    bag.add(_box, M.gold, [0, by + 1.35, bz - 0.08], [0, 0, 0], [0.07, 0.5, 0.03]);
  }
  // 상갑판 슬래브(처마 위) + 옻칠 띠
  const topY = wallTop + 0.16;
  bag.add(_box, M.deckWae, [0, wallTop + 0.08, cmz], [0, 0, 0], [cw + 0.5, 0.16, clen + 0.5], null, { uvScale: TEX_SCALE.deckWae });
  bag.add(_box, M.lacquer, [0, wallTop + 0.03, cmz], [0, 0, 0], [cw + 0.56, 0.12, clen + 0.56]);
  // 흉벽(垣立): 낮은 판벽 링 + 협간(관통) + 옻칠 갓 + 금박 띠
  const parapetH = 1.0;
  addCastleRing(bag, { cx: 0, cz: cmz, w: cw + 0.3, d: clen + 0.3, y0: topY, bay: 1.6, postT: 0.14, wallMat: M.hullWaeDark, wallUV: { u: 4.0, v: 1.3 }, recess: 0.09, levels: [{ h: parapetH, kind: 'slit', tint: 0xa9a297, through: true, depth: 0.1, override: (si, i) => (i % 2 === 1 ? 'none' : null) }], sills: true, inst });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) bag.add(_sphLo, M.gold, [sx * (cw / 2 + 0.15 + 0.02), topY + parapetH + 0.1, cmz + sz * (clen / 2 + 0.15 + 0.02)], [0, 0, 0], 0.09);   // 흉벽 모서리 기둥 금 보주
  // 성곽 → 상갑판 계단(선수 갑판 → 성곽 출입구 계단)
  addStairs(bag, M.hullWaeDark, { pos: [0, dY(cz1 + 0.4), cz1 + 1.5], yaw: Math.PI, steps: 3, w: 1.1, rise: (cy0 - dY(cz1 + 0.4)) / 3, run: 0.36 });

  // 3) 망루(야구라) 2층 — 함몰 회벽·격자창·허리판 + 기와 팔작지붕 2단(치도리 하후 박공) + 금 보주·샤치
  const tz = cmz - 3.2;
  const t1w = 3.9, t1d = 3.5, t1h = 2.1, t2w = 2.6, t2d = 2.3, t2h = 1.7;
  const t1Top = addCastleRing(bag, { cx: 0, cz: tz, w: t1w, d: t1d, y0: topY, bay: 1.3, postT: 0.16, recess: 0.12, levels: [{ h: t1h, kind: 'window', skirt: 0.5, depth: 0.35 }], inst });
  // 1층 지붕 + 앞뒤 치도리 하후(지붕면 위에 정확히 앉힘 — roofSurfaceY)
  const roof1 = { pos: [0, t1Top + 0.04, tz], w: t1w, d: t1d, h: 0.9, ridge: 0.3, over: 0.75, curve: 0.35, upturn: 0.2 };
  addRoof(bag, { ...roof1, tileMat: M.tile, woodMat: M.lacquer, ridgeMat: M.lacquer, thick: 0.1 });
  for (const s of [1, -1]) {
    const lz = s * (t1d / 2 + 0.75 - 0.75);
    addHafu(bag, { pos: [0, roof1.pos[1] + roofSurfaceY(roof1, 0, lz) + 0.02, tz + lz], yaw: s > 0 ? 0 : Math.PI, w: 1.55, h: 0.55, roof: roof1 });
    // 3라운드 마무리: 긴 변(±x, 측면·사분면에서 가장 잘 보이는 면)에도 작은 치도리 하후 — 2층 하후와 겹쳐 '층층 박공' 실루엣(앞뒤 것은 돛·선미에 가려 잘 안 보였다)
    const lx = s * (t1w / 2 + 0.03);
    addHafu(bag, { pos: [lx, roof1.pos[1] + roofSurfaceY(roof1, lx, 0) + 0.02, tz], yaw: s > 0 ? Math.PI / 2 : -Math.PI / 2, w: 1.3, h: 0.48, roof: roof1, gold: false });
  }
  const t2y = t1Top + 0.9 + 0.3;
  bag.add(_box, M.hullWaeDark, [0, t2y - 0.06, tz], [0, 0, 0], [t2w + 0.3, 0.12, t2d + 0.3]);
  const t2Top = addCastleRing(bag, { cx: 0, cz: tz, w: t2w, d: t2d, y0: t2y, bay: 1.2, postT: 0.14, recess: 0.1, levels: [{ h: t2h, kind: 'window', skirt: 0.42, depth: 0.3 }], inst });
  // 2층 지붕 + 좌우 치도리 하후 + 용마루 샤치 2 + 금 보주
  const roof2 = { pos: [0, t2Top + 0.04, tz], w: t2w, d: t2d, h: 0.85, ridge: 0.3, over: 0.65, curve: 0.4, upturn: 0.22 };
  addRoof(bag, { ...roof2, tileMat: M.tile, woodMat: M.lacquer, ridgeMat: M.lacquer, thick: 0.1 });
  for (const s of [1, -1]) {
    const lx = s * (t2w / 2 + 0.65 - 0.62);
    addHafu(bag, { pos: [lx, roof2.pos[1] + roofSurfaceY(roof2, lx, 0) + 0.02, tz], yaw: s > 0 ? Math.PI / 2 : -Math.PI / 2, w: 1.15, h: 0.42, roof: roof2 });
  }
  const roofTop = t2Top + 0.04 + 0.85;
  const r2z = (t2d / 2) * 0.3;   // 용마루 반길이(addRoof 와 동일)
  bag.add(_sph, M.gold, [0, roofTop + 0.26, tz], [0, 0, 0], 0.13);
  for (const s of [-1, 1]) addShachi(bag, [0, roofTop + 0.1, tz + s * (r2z + 0.12)], { yaw: s > 0 ? Math.PI : 0, size: 0.6 });
  // 1층 지붕 위 난간(2층 주위 회랑)
  const gal = []; const gw = t2w / 2 + 0.55, gd = t2d / 2 + 0.55;
  for (const [x, z] of [[gw, -gd], [gw, gd], [-gw, gd], [-gw, -gd]]) gal.push({ x, y: t2y, z: tz + z });
  addRailing(bag, M.lacquer, gal, { h: 0.55, postEvery: 1, postW: 0.07, rails: [1, 0.5], railR: 0.028, closed: true });

  // 4) 선수 갑판: 방패판 + 함수 포 + 금박 미요시 / 선미 갑판: 키·난간
  for (const sign of [1, -1]) {
    addTateita(bag, st, sign, { i0: stationNear(st, cz1 + 0.6).i, i1: st.length - 2, h: 0.85, thick: 0.1, hazamaEvery: 1.4, hazamaH: 0.28, inst });
    addTateita(bag, st, sign, { i0: 1, i1: stationNear(st, cz0 - 0.5).i, h: 0.8, thick: 0.1, hazamaEvery: 1.4, hazamaH: 0.26, inst });
  }
  const bz = st[st.length - 3].z - 0.6;
  cannonPoints.push(addCannon(bag, [0, dY(bz) + 0.62, bz + 1.0], 'bow', { len: 1.9, r: 0.16, woodMat: M.hullWaeDark }));
  bag.add(_box, M.hullWaeDark, [0, st[0].gunY + 0.35, st[0].z + 0.15], [0, 0, 0], [st[0].hb * 1.9, 0.7, 0.08], null, { uvScale: TEX_SCALE.woodWae });
  bag.add(_box, M.lacquer, [0, st[0].gunY + 0.72, st[0].z + 0.15], [0, 0, 0], [st[0].hb * 1.95, 0.08, 0.14]);
  addHatch(bag, M.hullWaeDark, { pos: [0, dY(cz0 - 2.2), cz0 - 2.2], w: 1.0, d: 1.2, h: 0.2 });
  // 선미 갑판(3라운드 마무리): 키잡이 2(타두 기둥 곁·키손잡이 잡는 자세) + 선미등 기둥 + 등롱 + 트랜섬 안쪽 다테 2 — 텅 빈 선미를 채움
  {
    const sz0 = st[0].z, sy0 = dY(st[1].z);
    addCrewV2(bag, [0.55, sy0, sz0 + 1.15], { yaw: Math.PI - 0.5, pose: 'stand', faction: 'wae', seed: 56 });
    addCrewV2(bag, [-0.7, sy0, sz0 + 1.7], { yaw: Math.PI + 0.35, pose: 'spear', faction: 'wae', seed: 57 });
    bag.add(_cyl6, M.lacquer, [1.35, st[0].gunY + 1.25, sz0 + 0.45], [0, 0, 0], [0.035, 2.4, 0.035]);              // 선미등 기둥
    bag.add(_cyl6, M.lacquer, [1.35 - 0.22, st[0].gunY + 2.4, sz0 + 0.45], [0, 0, Math.PI / 2], [0.028, 0.5, 0.028]); // 가로 팔
    addLantern(bag, [0.95, st[0].gunY + 1.95, sz0 + 0.45], { r: 0.16, h: 0.28, hang: 0.16 });
    for (const sx of [-1, 1]) addTate(bag, [sx * 1.9, sy0, sz0 + 0.55], { yaw: Math.PI, tilt: 0.16, w: 0.62, h: 1.0 });
  }

  // 5) 돛대(성곽 관통) + 큰 사각돛(가문 문양) + 로프
  const mz = cmz + 3.0, mTop = 17.6;
  addMast(bag, { z: mz, base: deckY, top: mTop, r: 0.28, mat: M.hullWaeDark, knobMat: M.lacquer, bands: 2, bandMat: M.lacquer });
  const sw = 7.4, sh = 7.2, sy = mTop - 1.1;
  sails.push(addSail(group, { pos: [0, sy, mz], w: sw, h: sh, kind: 'square', bulge: 0.12, mat: WM.sailMon, sparMat: M.hullWaeDark }));
  addRigging(bag, [0, mTop - 0.25, mz], [0, miyo.topY, miyo.topZ], { r: 0.035, sag: 0.4, segs: 5 });
  addRigging(bag, [0, mTop - 0.25, mz], [0, st[1].gunY + 0.95, st[1].z], { r: 0.035, sag: 0.4, segs: 5 });
  for (const sign of [-1, 1]) {
    addRigging(bag, [0, mTop - 0.5, mz], [sign * (cw / 2 - 0.35), topY + parapetH, mz + 3.4], { r: 0.028 });
    addRatlines(bag, [sign * (cw / 2 - 0.4), topY + parapetH + 0.02, mz - 2.4], [sign * 0.2, mTop - 2.2, mz - 0.1], { w: 1.5, wTop: 0.3, rungs: 11, r: 0.026, rungR: 0.013, sag: 0.02 });
    addRigging(bag, [sign * sw * 0.55, sy, mz], [0, mTop - 0.05, mz], { r: 0.022 });                                    // 활대 리프트
    addRigging(bag, [sign * sw * 0.5, sy - sh, mz + 0.4], [sign * (cw / 2 - 0.6), topY + parapetH, mz - 4.5], { r: 0.024, sag: 0.3, segs: 3 }); // 시트
  }
  // 6) 노 12쌍 — 슬래브 아래 뱃전에서 + 노걸이
  const oarList = oarPositions(st, { perSide: 12, t0: 0.14, t1: 0.7, yOff: -0.55, xOut: 0.08 });
  const oars = addOars(group, oarList, { mat: M.hullWae, len: 5.8, r: 0.06, tilt: 0.55 });
  fixOarColors(group);
  addOarLocks(bag, oarList, { size: 1.1, pin: false });

  // 7) 노보리(아틀라스 4종) 6 + 선미 흉벽 대기 1 — 깃대 받침 블록 + 흉벽 결속 띠
  const nx = cw / 2 - 0.35;
  const nob = [[nx, cz0 + 2.3, -1, 2], [-nx, cz0 + 2.3, 1, 0], [nx, cmz + 1.0, -1, 1], [-nx, cmz + 1.0, 1, 2], [nx, cz1 - 2.2, -1, 3], [-nx, cz1 - 2.2, 1, 2]];
  nob.forEach(([x, z, dir, col]) => {
    flags.push(addFlag(bag, group, { pos: [x, topY, z], poleH: 4.6, poleR: 0.035, w: 0.72, h: 2.8, mat: WM.nobori, uv: NOB_UV(col), kind: 'nobori', dir, poleMat: M.lacquer }));
    bag.add(_box, M.hullWaeDark, [x, topY + 0.2, z], [0, 0, 0], [0.16, 0.4, 0.16], 0x8a8078);                                   // 깃대 받침
    bag.add(_box, M.lacquer, [x + Math.sign(x) * 0.22, topY + parapetH - 0.12, z], [0, 0, 0], [0.5, 0.06, 0.1]);               // 흉벽 결속 띠
    bag.add(_box, M.rope, [x, topY + parapetH - 0.12, z], [0, 0, 0], [0.09, 0.05, 0.09]);
  });
  flags.push(addFlag(bag, group, { pos: [0, topY, cz0 + 0.55], poleH: 3.9, poleR: 0.04, w: 1.9, h: 1.3, mat: M.flagWae, dir: 1, poleMat: M.lacquer }));
  bag.add(_box, M.hullWaeDark, [0, topY + 0.2, cz0 + 0.55], [0, 0, 0], [0.18, 0.4, 0.18], 0x8a8078);

  // 8) 병사 12+(v2) : 상갑판 흉벽 뒤(조총·창·활)·지휘관·선수·선미 + 다테(楯) 열
  const crew = [
    [nx - 0.5, cmz + 5.5, 'gunner', -Math.PI / 2], [nx - 0.5, cmz + 2.6, 'archer', -Math.PI / 2], [nx - 0.5, cmz - 1.2, 'spear', -Math.PI / 2 + 0.2], [nx - 0.5, cmz - 5.6, 'gunner', -Math.PI / 2],
    [-nx + 0.5, cmz + 4.6, 'spear', Math.PI / 2], [-nx + 0.5, cmz + 0.4, 'gunner', Math.PI / 2], [-nx + 0.5, cmz - 3.0, 'archer', Math.PI / 2 - 0.2], [-nx + 0.5, cmz - 6.6, 'gunner', Math.PI / 2],
    [1.4, cz1 - 1.1, 'stand', 0.2], [-1.3, cz1 - 1.3, 'officer', -0.3], [2.4, tz + 3.2, 'spear', 0.4], [-2.2, tz + 3.4, 'gunner', -0.6], [1.1, cmz + 1.6, 'archer', -0.9], [-1.6, cmz + 4.2, 'spear', 0.7],
  ];
  crew.forEach(([x, z, pose, yaw], i) => addCrewV2(bag, [x, topY, z], { yaw, pose, faction: 'wae', seed: 40 + i }));
  addCrewV2(bag, [0.9, dY(cz1 + 2.6), cz1 + 2.6], { yaw: 0.1, pose: 'gunner', faction: 'wae', seed: 52 });
  addCrewV2(bag, [-0.9, dY(cz1 + 3.6), cz1 + 3.6], { yaw: -0.2, pose: 'spear', faction: 'wae', seed: 53 });
  addCrewV2(bag, [0.8, dY(cz0 - 1.6), cz0 - 1.6], { yaw: Math.PI - 0.4, pose: 'stand', faction: 'wae', seed: 54 });
  // 다테 열: 흉벽 안쪽에 기대어 세운 방패판(좌우 3씩)
  for (const [x, z] of [[nx - 0.15, cmz + 4.0], [nx - 0.15, cmz - 3.4], [-nx + 0.15, cmz + 2.6], [-nx + 0.15, cmz - 4.8]]) {
    addTate(bag, [x, topY, z], { yaw: x > 0 ? -Math.PI / 2 : Math.PI / 2, tilt: -0.14, w: 0.66, h: 1.08 });
  }
  addBarrel(bag, [1.7, dY(cz1 + 2.0), cz1 + 2.0], { r: 0.3, h: 0.72, mat: M.hullWaeDark });
  addCrate(bag, [-1.7, dY(cz1 + 1.6), cz1 + 1.6], { w: 0.8, h: 0.6, d: 0.8, mat: M.hullWaeDark, yaw: 0.2 });
  addRopeCoil(bag, [0.5, dY(cz1 + 4.4), cz1 + 4.4], { r: 0.3 });
  addAnchor(bag, [-B / 2 + 0.7, st[st.length - 4].gunY + 0.95, st[st.length - 4].z - 0.5], { size: 1.3, yaw: 0.2, mat: M.black, woodMat: M.hullWaeDark });
  addRopeCoil(bag, [-1.2, dY(cz0 - 2.4), cz0 - 3.0], { r: 0.28 });
  // 상갑판 소품: 상자·밧줄 사림·창 다발 + 등롱(성곽 앞 모서리 2 + 망루 회랑 1)
  addCrate(bag, [1.6, topY, tz + 3.4], { w: 0.7, h: 0.5, d: 0.7, mat: M.hullWaeDark, yaw: -0.3 });
  addCrate(bag, [-2.2, topY, tz - 2.8], { w: 0.8, h: 0.55, d: 0.8, mat: M.hullWaeDark, yaw: 0.4 });
  addRopeCoil(bag, [-1.8, topY, mz + 4.2], { r: 0.28 });
  for (let i = 0; i < 4; i++) bag.add(_cyl6, M.painted, [2.6 + i * 0.12, topY + 1.35, cz1 - 3.2 - i * 0.05], [0.1, 0, 0.09 * (i - 1.5)], [0.02, 2.7, 0.02], 0x4a3620);
  for (const sx of [-1, 1]) {
    bag.add(_cyl6, M.lacquer, [sx * (nx + 0.05), topY + parapetH + 0.45, cz1 - 0.55], [0, 0, 0], [0.03, 0.9, 0.03]);
    bag.add(_cyl6, M.lacquer, [sx * (nx + 0.05) - sx * 0.2, topY + parapetH + 0.88, cz1 - 0.55], [0, 0, Math.PI / 2], [0.025, 0.45, 0.025]);
    addLantern(bag, [sx * (nx - 0.35), topY + parapetH + 0.4, cz1 - 0.55], { r: 0.17, h: 0.3, hang: 0.16 });
  }
  addLantern(bag, [gw + 0.05, t2y + 0.55, tz + gd + 0.05], { r: 0.15, h: 0.26, hang: 0.14 });

  bag.build(group, { ao: makeAO([
    { abs: true, x0: 2.6, x1: cw / 2 + 0.2, y0: 0.9, y1: slabB + 0.05, z0: cz0 - 0.2, z1: cz1 + 0.2, f: 0.62 },        // 성곽 overhang 아래 현측
    { abs: true, x0: 0, x1: t1w / 2 + 0.9, y0: t1Top - 0.9, y1: t1Top + 0.05, z0: tz - t1d / 2 - 0.9, z1: tz + t1d / 2 + 0.9, f: 0.72 },  // 1층 처마 아래
    { abs: true, x0: 0, x1: t2w / 2 + 0.8, y0: t2Top - 0.8, y1: t2Top + 0.05, z0: tz - t2d / 2 - 0.8, z1: tz + t2d / 2 + 0.8, f: 0.72 },  // 2층 처마 아래
    { abs: true, x0: 0, x1: cw / 2 + 0.7, y0: wallTop - 0.75, y1: wallTop + 0.03, z0: cz0 - 0.7, z1: cz1 + 0.7, f: 0.8 },                 // 상갑판 처마 아래
    { abs: true, x0: 0, x1: cw / 2 + 0.7, y0: cy0 + lv1H - 0.55, y1: cy0 + lv1H + 0.05, z0: cz0 - 0.7, z1: cz1 + 0.7, f: 0.82 },          // 1층 처마 아래
  ]) });
  inst.build(group, 'lacquerBars');
  return finishShip(group, { type: 'atakebune', deckY: topY, cannonPoints, sails, flags, oars, length: L, beam: B });
}

// ══════════════════════════ 고바야(小早) ══════════════════════════
export function buildKobaya(spec) {
  ensureWaeTex();
  const group = new THREE.Group();
  const bag = new PartBag();
  const sails = [], flags = [], cannonPoints = [];
  const L = spec.length, B = spec.beam;

  const { geo, st } = buildHull({
    length: L, beam: B, draft: 0.55, freeboard: 0.9, stations: 18, ringPts: 7,
    bowW: 0.03, sternW: 0.45, bowLen: 0.44, sternLen: 0.24, fullness: 0.45,
    chine: 0.5, bottom: 0.3, deadrise: 0.18, flare: 0.12, bilgeStart: 0.35,
    sheerBow: 0.62, sheerStern: 0.3, bowKeelUp: 0.6, sternKeelUp: 0.25, bowRake: 1.0, sternRake: 0.2,
    uvScale: TEX_SCALE.woodWae, waterline: { y: 0.2, color: 0x4a4034, fade: 0.6, wet: 0.45, wetDark: 0.38 },
  });
  bag.add(geo, M.hullWae); geo.dispose();
  addKeel(bag, st, M.hullWaeDark, { w: 0.14, h: 0.16, extend: 0.1 });
  addMiyoshi(bag, st, { bowRake: 1.0, hUp: 0.55, w: 0.13, d: 0.3, gold: true, goldR: 0.12, bands: 1, grooves: false });
  const deckDrop = 0.42;
  const deckGeo = buildDeck(st, { drop: deckDrop, camber: 0.04, uvScale: TEX_SCALE.deckWae, cols: 5 });
  bag.add(deckGeo, M.deckWae); deckGeo.dispose();
  const deckY = st[Math.floor(st.length / 2)].gunY - deckDrop;
  const dY = (z) => sectionAt(st, z).gunY - deckDrop;
  addWales(bag, st, M.hullWaeDark, { yOff: -0.06, h: 0.14, w: 0.1, xOut: 0.03 });
  addPlankLines(bag, st, M.hullWae, { yOffs: [-0.4, -0.75], step: 0.02, band: 0.07, color: 0xd6d0c4 });
  // 낮은 방패판(중앙부) + 협간(실제 개구) 2~3
  for (const sign of [1, -1]) addTateita(bag, st, sign, { i0: 4, i1: st.length - 6, h: 0.5, thick: 0.08, hazamaEvery: 2.1, hazamaW: 0.16, hazamaH: 0.2 });
  // 노잡이 좌판 6 + 노잡이
  const benchZ = [];
  for (let i = 0; i < 6; i++) { const s = st[3 + i * 2]; benchZ.push(s.z); bag.add(_box, M.hullWaeDark, [0, s.gunY - deckDrop + 0.34, s.z], [0, 0, 0], [s.hb * 1.85, 0.06, 0.3]); }
  // 선미 조타 노 + 키잡이 발판
  bag.add(_cyl6, M.hullWaeDark, [0.3, 0.55, st[0].z - 0.7], [1.15, 0, 0.22], [0.045, 2.9, 0.045]);
  bag.add(_box, M.hullWaeDark, [0, dY(st[1].z) + 0.28, st[1].z + 0.2], [0, 0, 0], [st[1].hb * 1.8, 0.06, 0.8]);
  // 선미 트랜섬 판 + 옻칠 갓돌
  bag.add(_box, M.hullWaeDark, [0, st[0].gunY + 0.2, st[0].z + 0.1], [0, 0, 0], [st[0].hb * 1.9, 0.4, 0.06]);
  bag.add(_box, M.lacquer, [0, st[0].gunY + 0.42, st[0].z + 0.1], [0, 0, 0], [st[0].hb * 1.95, 0.06, 0.12]);
  // 노 6쌍 + 노걸이
  const oarList = oarPositions(st, { perSide: 6, t0: 0.24, t1: 0.72, yOff: -0.12, xOut: 0.05 });
  const oars = addOars(group, oarList, { mat: M.hullWae, len: 3.6, r: 0.042, tilt: 0.45 });
  fixOarColors(group);
  addOarLocks(bag, oarList, { size: 0.7, pin: false });
  // 병사 4(v2) + 노잡이 4(앉음) + 키잡이 1
  const crew = [[0.45, 4.1, 'gunner', 0.1], [-0.5, 3.2, 'spear', 0.2], [0.55, -0.2, 'gunner', Math.PI / 2 + 0.3], [-0.55, -1.6, 'archer', -Math.PI / 2 - 0.2]];
  crew.forEach(([x, z, pose, yaw], i) => addCrewV2(bag, [x, dY(z), z], { yaw, pose, faction: 'wae', seed: 60 + i, scale: 0.95 }));
  [[0.5, benchZ[1]], [-0.5, benchZ[2]], [0.5, benchZ[3]], [-0.5, benchZ[4]]].forEach(([x, z], i) => addCrew(bag, [x, dY(z), z + 0.28], { yaw: x > 0 ? Math.PI / 2 : -Math.PI / 2, pose: 'row', faction: 'wae', seed: 70 + i, scale: 0.9 }));
  addCrew(bag, [-0.25, dY(st[1].z) + 0.3, st[1].z + 0.25], { yaw: 0.3, pose: 'stand', faction: 'wae', seed: 75, scale: 0.95 });
  // 깃발: 노보리 1(아틀라스) + 선수 지휘 소기 + 소품(통·상자·밧줄·창 다발)
  flags.push(addFlag(bag, group, { pos: [0.5, st[2].gunY - 0.05, st[2].z], poleH: 2.7, poleR: 0.03, w: 0.5, h: 1.7, mat: WM.nobori, uv: NOB_UV(2), kind: 'nobori', dir: -1, poleMat: M.lacquer }));
  bag.add(_box, M.hullWaeDark, [0.5, st[2].gunY + 0.1, st[2].z], [0, 0, 0], [0.12, 0.3, 0.12], 0x8a8078);
  flags.push(addFlag(bag, group, { pos: [-0.35, dY(4.9), 4.9], poleH: 1.9, poleR: 0.022, w: 0.62, h: 0.42, mat: M.flagWae, dir: -1, poleMat: M.lacquer }));
  addBarrel(bag, [-0.35, dY(-3.4), -3.4], { r: 0.2, h: 0.5, mat: M.hullWaeDark });
  addCrate(bag, [0.4, dY(-3.6), -3.6], { w: 0.5, h: 0.4, d: 0.5, mat: M.hullWaeDark, yaw: 0.4 });
  addRopeCoil(bag, [0.4, dY(4.6), 4.6], { r: 0.18, turns: 2 });
  for (let i = 0; i < 2; i++) bag.add(_cyl6, M.painted, [-0.15 + i * 0.1, dY(4.9) + 1.05, 4.9], [0.35, 0, 0.08 * (i - 0.5)], [0.018, 2.2, 0.018], 0x4a3620);

  bag.build(group, { ao: makeAO([]) });
  return finishShip(group, { type: 'kobaya', deckY: deckY + 0.3, cannonPoints, sails, flags, oars, length: L, beam: B });
}
