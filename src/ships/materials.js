// 함선 절차 텍스처 + 공유 재질 팔레트 (SPEC2 A절 "재질/텍스처")
//
// 외부 리소스 없이 CanvasTexture로 전부 생성한다.
//  - makeWoodTexture({...}) → { map, normalMap, roughnessMap }   널판 이음새(굴린 모서리·깊은 홈)·brick 엇갈림·나뭇결·옹이(나이테)·못머리·색 변주·소벨 노멀
//  - makeClothTexture({...}) v2: 돛 1장 = 텍스처 1장(repeat 1). 세로 패널 이음새(겹침 단차+이중 점선)·직조 결·얼룩/햇볕 바램/빗물 줄·
//      가장자리 보강 띠+그로밋·기운 자국(패치). variants 로 조선 삼베(T.cloth)/왜 무명(T.clothWae) 색 변형(노멀·거칠기 공유)
//  - makeIronTexture(리벳 하이라이트·눌린 링·리벳 주변 녹·녹물 세로 줄·단조 자국) / makeTileTexture / makePlasterTexture(흙손 자국·모래·미세 균열·물때·곰팡이·빗물 줄·떨어진 조각) / makeRopeTexture
//  - makeFlagTexture(kind)  '帥'수자기 / 오방기 / 왜 적기 / 노보리
//  - SHIP_MAT: 모듈 레벨 공유 재질(모두 userData.shared=true). 텍스처는 lazy — buildShipMesh 가
//    ensureShipTextures()를 먼저 호출한다(document 필요). 다른 모듈이 SHIP_MAT.xxx 를 바로 써도 된다.
//  - 돛 재질(sailKor/sailWae): DoubleSide, roughness 0.9, 미세 emissive(+emissiveMap=천 맵) 로 뒷면 투과광 흉내.
//  - SHIP_MAT.lantern: 등롱 종이(따뜻한 주황 emissive) — hull.js addLantern/addLanternLit 이 사용.
//  - SHIP_TEX.cloth / SHIP_TEX.clothWae : { map, normalMap, roughnessMap } — wae.js 가 자체 돛 맵에 normal/rough 만 빌려 써도 된다.
//
// 재질 규약
//  - 목재/철/천 계열 재질은 vertexColors=true 다. PartBag(hull.js)이 병합 시 color 속성(기본 흰색, AO 근사)을 채운다.
//    color 속성이 없는 지오메트리(돛/깃발 Plane 등)는 three 기본값(흰색)으로 렌더되므로 안전하다.
//  - 채도를 낮추고 명암 대비·거칠기 변주로 질감을 낸다(AAA 지향). 금속은 envMap이 없으므로 metalness ≤ 0.45.
import * as THREE from 'three';

// ───────────────────────── 유틸: 해시 노이즈(주기적, 이음새 없음) ─────────────────────────
function hash2(ix, iy, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (e0, e1, x) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

// 값 노이즈: (u,v)∈[0,1) 를 격자 fx×fy 로 샘플. 격자를 mod 로 감싸 텍스처가 이음새 없이 반복된다.
function vnoise(u, v, fx, fy, seed) {
  const x = u * fx, y = v * fy;
  const xi = Math.floor(x), yi = Math.floor(y);
  let fxr = x - xi, fyr = y - yi;
  fxr = fxr * fxr * (3 - 2 * fxr); fyr = fyr * fyr * (3 - 2 * fyr);
  const x0 = ((xi % fx) + fx) % fx, x1 = (x0 + 1) % fx;
  const y0 = ((yi % fy) + fy) % fy, y1 = (y0 + 1) % fy;
  const a = hash2(x0, y0, seed), b = hash2(x1, y0, seed), c = hash2(x0, y1, seed), d = hash2(x1, y1, seed);
  return mix(mix(a, b, fxr), mix(c, d, fxr), fyr);
}
// fbm(비등방 가능): fx,fy 는 정수 기본 주파수
function fbm(u, v, fx, fy, oct, seed, gain = 0.5) {
  let s = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < oct; o++) {
    s += vnoise(u, v, fx, fy, seed + o * 31) * amp;
    norm += amp; amp *= gain; fx *= 2; fy *= 2;
  }
  return s / norm;
}

function hslToRgb(h, s, l, out) {
  h = ((h % 360) + 360) % 360; s = clamp01(s); l = clamp01(l);
  const c = (1 - Math.abs(2 * l - 1)) * s, hp = h / 60, x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (hp < 1) { r = c; g = x; } else if (hp < 2) { r = x; g = c; } else if (hp < 3) { g = c; b = x; }
  else if (hp < 4) { g = x; b = c; } else if (hp < 5) { r = x; b = c; } else { r = c; b = x; }
  const m = l - c / 2;
  out[0] = r + m; out[1] = g + m; out[2] = b + m;
  return out;
}

// ───────────────────────── 범용 텍스처 생성기 ─────────────────────────
// fn(u, v, px) 가 px = {r,g,b,h,rough} 를 채운다(0..1). h는 높이(노멀맵용), rough 는 거칠기맵.
// 반환 { map(sRGB), normalMap, roughnessMap } — 전부 RepeatWrapping, anisotropy 8, userData.shared=true.
// variants > 1 이면 fn 이 px.r/g/b 대신 px.cols[k] = [r,g,b] 를 채우고, map 은 배열(maps)로 반환된다(노멀/거칠기 공유).
function genTexture(w, h, fn, { normalStrength = 2.0, anisotropy = 8, name = 'tex', variants = 1 } = {}) {
  const N = w * h;
  const cols = []; for (let k = 0; k < variants; k++) cols.push(new Uint8ClampedArray(N * 4));
  const rough = new Uint8ClampedArray(N * 4);
  const hgt = new Float32Array(N);
  const px = { r: 0, g: 0, b: 0, h: 0.5, rough: 0.8, cols: [] };
  for (let k = 0; k < variants; k++) px.cols.push([0, 0, 0]);
  for (let y = 0; y < h; y++) {
    const v = 1 - (y + 0.5) / h; // 캔버스 y↓ = v↓ (flipY 기본)
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      fn(u, v, px);
      const i = y * w + x;
      if (variants === 1) {
        const col = cols[0];
        col[i * 4] = px.r * 255; col[i * 4 + 1] = px.g * 255; col[i * 4 + 2] = px.b * 255; col[i * 4 + 3] = 255;
      } else {
        for (let k = 0; k < variants; k++) {
          const col = cols[k], c = px.cols[k];
          col[i * 4] = c[0] * 255; col[i * 4 + 1] = c[1] * 255; col[i * 4 + 2] = c[2] * 255; col[i * 4 + 3] = 255;
        }
      }
      const rg = clamp01(px.rough) * 255;
      rough[i * 4] = rg; rough[i * 4 + 1] = rg; rough[i * 4 + 2] = rg; rough[i * 4 + 3] = 255;
      hgt[i] = px.h;
    }
  }
  // 소벨 → 노멀맵 (탄젠트 공간, +Y = +v)
  const nrm = new Uint8ClampedArray(N * 4);
  const kx = normalStrength * w / 512, ky = normalStrength * h / 512;
  for (let y = 0; y < h; y++) {
    const ym = (y - 1 + h) % h, yp = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w, xp = (x + 1) % w;
      const dhdu = ((hgt[y * w + xp] - hgt[y * w + xm]) + 0.5 * (hgt[ym * w + xp] - hgt[ym * w + xm]) + 0.5 * (hgt[yp * w + xp] - hgt[yp * w + xm])) / 4;
      const dhdv = ((hgt[ym * w + x] - hgt[yp * w + x]) + 0.5 * (hgt[ym * w + xm] - hgt[yp * w + xm]) + 0.5 * (hgt[ym * w + xp] - hgt[yp * w + xp])) / 4;
      let nx = -dhdu * kx, ny = -dhdv * ky, nz = 1;
      const il = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= il; ny *= il; nz *= il;
      const i = (y * w + x) * 4;
      nrm[i] = (nx * 0.5 + 0.5) * 255; nrm[i + 1] = (ny * 0.5 + 0.5) * 255; nrm[i + 2] = (nz * 0.5 + 0.5) * 255; nrm[i + 3] = 255;
    }
  }
  const toTex = (data, srgb) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.userData.shared = true;
    t.name = name;
    return t;
  };
  const normalMap = toTex(nrm, false), roughnessMap = toTex(rough, false);
  if (variants === 1) return { map: toTex(cols[0], true), normalMap, roughnessMap };
  return { maps: cols.map((c) => toTex(c, true)), normalMap, roughnessMap };
}

// 2D 캔버스 드로잉 텍스처(깃발/단청 등)
function drawTexture(w, h, draw, { repeat = false, srgb = true, name = 'draw' } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.userData.shared = true;
  t.name = name;
  return t;
}

// ───────────────────────── 목재 ─────────────────────────
// 널판 rows(세로 v 방향 개수) × cols(가로 u 방향 개수, 행마다 엇갈림). u = 널판 길이 방향.
// hue/sat/light: 기본 HSL. weather: 회색화·얼룩(0~1). paint: 도장목(결 약하게, 이음새 옅게).
// variants: [{hue,sat,light,weather}] 를 주면 같은 높이/거칠기 맵을 공유하는 색상 변형 여러 장을 한 번에 만든다
//           → { maps: [..], normalMap, roughnessMap } (생성 시간 절약용).
export function makeWoodTexture({
  w = 1024, h = 1024, rows = 8, cols = 2, hue = 26, sat = 0.32, light = 0.32,
  seed = 1, weather = 0.35, nails = true, grain = 1.0, paint = false, seam = 1.0, normalStrength = 3.0, name = 'wood',
  variants = null,
} = {}) {
  const rgb = [0, 0, 0];
  const seamW = 0.0035 * seam;   // uv 단위 홈 폭
  const nailR = 0.0042;          // 못 반경(uv, v 기준)
  const aspect = w / h;
  const vars = variants ?? [{ hue, sat, light, weather }];
  const nv = vars.length;
  return genTexture(w, h, (u, v, px) => {
    // 널판 인덱스 — 행마다 반 칸씩 엇갈림(brick) + 무작위 흔들림(같은 세로 이음새가 겹치지 않게)
    const rowF = v * rows; const r = Math.floor(rowF); const rf = rowF - r;
    const off = (r % 2) * 0.5 + (hash2(r, 17, seed) - 0.5) * 0.36;
    const colF = (u + off) * cols; const c = Math.floor(colF); const cf = colF - c;
    const cw = ((c % cols) + cols) % cols;
    const pid = hash2(r, cw, seed + 3), pid2 = hash2(r, cw, seed + 5), pid3 = hash2(r, cw, seed + 7), pid4 = hash2(r, cw, seed + 9);
    const pid5 = hash2(r, cw, seed + 13), pid6 = hash2(r, cw, seed + 15), pid7 = hash2(r, cw, seed + 19);

    // 이음새 거리(uv 단위; u 는 종횡비 보정)
    const dv = Math.min(rf, 1 - rf) / rows;
    const du = Math.min(cf, 1 - cf) / cols * aspect;
    const seamV = smooth(0, seamW * 1.7, dv);
    const seamU = smooth(0, seamW * 1.3, du);
    const sm = Math.min(seamV, seamU);           // 0 = 홈 중앙
    // 가장자리 라운딩(널판 모서리 굴림 — 노멀맵에서 널판 경계를 뚜렷하게 읽히게 함) + 폭 방향 볼록(cupping)
    const bevel = Math.min(smooth(0, seamW * 9, dv), smooth(0, seamW * 6, du));
    const cup = Math.sin(rf * Math.PI);          // 널판 가운데가 살짝 볼록

    // 나뭇결: 길이 방향으로 길게 늘어진 굴곡 선 + 미세 섬유
    const wob = fbm(u, v, 3, rows * 2, 3, seed + 11);
    const lines = 0.5 + 0.5 * Math.sin(6.2831 * (v * rows * 5.5 + pid * 9 + wob * 2.6 + u * 0.8 * (pid2 - 0.5) * 3));
    const fig = Math.pow(lines, 3.0); // 날카로운 결선
    const fiber = fbm(u, v, 96, rows * 48, 2, seed + 23);
    const knotN = fbm(u, v, 12, rows * 3, 2, seed + 41);
    const stainK = smooth(0.66, 0.8, knotN); // 드문 얼룩(진 자국)

    // 옹이: 널판의 ~45% 에 하나씩(길이 방향으로 늘어난 타원, 동심 나이테, 어두운 심)
    let knot = 0, knotRing = 0;
    if (!paint && pid5 < 0.45) {
      const ku = 0.15 + pid6 * 0.7, kv = 0.28 + pid7 * 0.44;
      const kr = (0.010 + pid5 * 0.014);
      const ddx = (cf - ku) / cols * aspect / 1.7, ddy = (rf - kv) / rows;
      const d = Math.sqrt(ddx * ddx + ddy * ddy) / kr;
      if (d < 1.6) {
        knot = 1 - smooth(0.55, 1.1, d);
        knotRing = (0.5 + 0.5 * Math.sin(d * 6.2831 * 2.6 + fiber * 2)) * (1 - smooth(0.9, 1.6, d));
      }
    }

    // 풍화: 넓은 얼룩(회색화 + 어두움)
    const low = fbm(u, v, 4, 4, 3, seed + 55);

    // 높이/거칠기(색과 무관 — 변형 공유)
    let hgt = 0.5 + (pid4 - 0.5) * 0.08 + (fig - 0.5) * 0.06 * grain + (fiber - 0.5) * 0.05 + stainK * 0.03 + cup * 0.05
      - knot * 0.06 + knotRing * 0.03 * (knot > 0 || knotRing > 0 ? 1 : 0);
    let rough = 0.80 + (fiber - 0.5) * 0.18 - fig * 0.06 + low * 0.08 - knot * 0.1;
    if (paint) { hgt = 0.5 + (pid4 - 0.5) * 0.04 + (fig - 0.5) * 0.02 + (fiber - 0.5) * 0.02 + cup * 0.02; rough = 0.62 + (fiber - 0.5) * 0.12 + low * 0.1; }
    hgt -= (1 - sm) * 0.40 + (1 - bevel) * 0.12;
    rough = mix(0.96, rough, sm);

    // 못: 널판 양 끝 2열 + 중앙 1열 (둥근 못머리 + 주변 눌린 링)
    let nailDome = -1, nailRim = 0;
    if (nails && !paint) {
      const nu = cf < 0.5 ? (cf < 0.28 ? 0.06 : 0.5) : (cf > 0.72 ? 0.94 : 0.5);
      const nvv = rf < 0.5 ? 0.3 : 0.7;
      const ddx = (cf - nu) / cols * aspect, ddy = (rf - nvv) / rows;
      const d = Math.sqrt(ddx * ddx + ddy * ddy) / nailR;
      if (d < 1) { nailDome = 1 - d * d; hgt += nailDome * 0.32; rough = 0.42 + (1 - nailDome) * 0.2; }
      else if (d < 1.7) { nailRim = 1 - smooth(1, 1.7, d); hgt -= 0.06 * nailRim; }
    }
    px.h = hgt; px.rough = rough;

    // 색(변형별)
    const gAmt = paint ? 0.35 : 1.0;
    const seamDark = paint ? 0.7 : 0.42;
    for (let k = 0; k < nv; k++) {
      const vr = vars[k];
      const out = nv === 1 ? rgb : px.cols[k];
      if (nailDome >= 0) {
        const rust = hash2(r, cw + 100, seed);
        // 못머리: 어두운 철 + 위쪽 하이라이트(돔) + 녹 기미
        hslToRgb(22 + rust * 10, 0.22 + rust * 0.25, 0.13 + nailDome * 0.16 + rust * 0.06, out);
      } else {
        const wea = vr.weather * (0.35 + 0.65 * low);
        let L, S, H;
        if (paint) { L = vr.light + (pid - 0.5) * 0.05 + (fig - 0.35) * 0.05 + (fiber - 0.5) * 0.06 - wea * 0.08; S = vr.sat; H = vr.hue; }
        else {
          L = vr.light + (pid - 0.5) * 0.11 + (fig - 0.35) * 0.09 * grain * gAmt + (fiber - 0.5) * 0.10 * gAmt - wea * 0.14 - stainK * 0.08 + cup * 0.02
            - knot * 0.12 - knotRing * 0.06;
          S = vr.sat + (pid2 - 0.5) * 0.10 - wea * 0.18 - stainK * 0.06 + knot * 0.10;
          H = vr.hue + (pid3 - 0.5) * 9 + (fiber - 0.5) * 3 - knot * 4;
        }
        L *= seamDark + (1 - seamDark) * sm;
        L *= 0.94 + 0.06 * bevel;                 // 모서리 굴림 그늘
        L -= 0.10 * nailRim;
        hslToRgb(H, S, L, out);
      }
    }
    if (nv === 1) { px.r = rgb[0]; px.g = rgb[1]; px.b = rgb[2]; }
  }, { normalStrength, name, variants: nv });
}

// ───────────────────────── 천(돛) ─────────────────────────
// 돛 한 장 = 텍스처 1장(UV 0..1, repeat 1). u: 가로(폭), v: 세로(1 = 활대 쪽 위).
//  - 세로 패널(panels 개) 이음새: 겹침 단차 + 이중 점선 바느질 / 패널마다 톤·색 변주(다른 삼베 두루마리)
//  - 패널 안 가로 봉제선(짧은 필 잇기, 패널마다 엇갈림) / 직조 결(가는 격자 + 실 굵기 노이즈)
//  - 얼룩(넓은 갈색·중간 회색), 햇볕 바램(밝은 광역 패치), 빗물 세로 줄, 아랫단 흙때
//  - 가장자리 보강 띠(edge 폭, 볼트로프 능선 + 안쪽 점선) + 그로밋(작은 어두운 고리)
//  - 기운 자국(patches 개): 다른 톤 사각 천 + 둘레 점선 + 미세 단차
//  variants: [{ hue, sat, light, stain, gray }] — 같은 높이/거칠기 맵을 공유하는 색 변형(예: 조선 삼베 / 왜 흰 무명)
//  반환: 단일이면 { map, normalMap, roughnessMap }, variants 면 { maps:[...], normalMap, roughnessMap }
export function makeClothTexture({
  w = 1024, h = 1024, panels = 7, seed = 3, name = 'cloth', edge = 0.028, patches = 2,
  hue = 42, sat = 0.10, light = 0.86, stainAmt = 1.0, gray = 0, variants = null, normalStrength = 1.4,
} = {}) {
  const rgb = [0, 0, 0];
  const vars = variants ?? [{ hue, sat, light, stain: stainAmt, gray }];
  const nv = vars.length;
  const aspect = w / h;
  // 기운 자국 위치(패널 좌표계, 시드 고정)
  const patchList = [];
  for (let k = 0; k < patches; k++) {
    const pu = 0.12 + hash2(k, 3, seed) * 0.76, pv = 0.15 + hash2(k, 5, seed) * 0.6;
    patchList.push({ u: pu, v: pv, w: 0.05 + hash2(k, 7, seed) * 0.05, h: 0.045 + hash2(k, 9, seed) * 0.05, tone: hash2(k, 11, seed) < 0.5 ? -0.09 : 0.06 });
  }
  const dash = (x, period, duty = 0.55) => (((x / period) % 1 + 1) % 1) < duty ? 1 : 0;
  return genTexture(w, h, (u, v, px) => {
    // ── 직조 결
    const weave = 0.5 + 0.5 * Math.sin(u * 6.2831 * 170 * aspect) * Math.sin(v * 6.2831 * 170);
    const thread = fbm(u, v, 96, 96, 2, seed);          // 실 굵기 슬럽
    const slub = fbm(u, v, 3, 220, 1, seed + 2);        // 세로 실 줄무늬(가늘고 긴)
    // ── 세로 패널
    const pf = u * panels, pr = Math.floor(pf), prf = pf - pr;
    const prw = ((pr % panels) + panels) % panels;
    const dL = prf / panels * aspect, dR = (1 - prf) / panels * aspect;   // 왼쪽/오른쪽 경계까지 거리(v 단위)
    const panelTone = (hash2(prw, 1, seed) - 0.5) * 0.07;
    const panelHue = (hash2(prw, 2, seed) - 0.5) * 6;
    // 겹침 단차: 오른쪽 패널이 왼쪽 패널 위로 겹침 → 경계 오른쪽에 좁은 그림자, 높이 계단
    const overlapShadow = (1 - smooth(0.0, 0.010, dL)) * 0.10;
    const stepH = smooth(0.0, 0.004, dL) * 0.03;
    // 이중 점선 바느질(경계 양쪽 0.007, 0.014)
    const st1 = 1 - smooth(0.0, 0.0028, Math.abs(dL - 0.008)), st2 = 1 - smooth(0.0, 0.0028, Math.abs(dL - 0.017));
    const st3 = 1 - smooth(0.0, 0.0028, Math.abs(dR - 0.008));
    const stitchV = Math.max(st1, st2, st3) * dash(v + prw * 0.37, 0.011);
    // 패널 안 가로 봉제(짧은 필 잇기) — 패널마다 다른 위치 1~2개
    let stitchH = 0;
    for (let k = 0; k < 2; k++) {
      const yv = 0.15 + hash2(prw, 20 + k, seed) * 0.7;
      if (k === 1 && hash2(prw, 30, seed) < 0.5) break;
      const d = Math.abs(v - yv);
      stitchH = Math.max(stitchH, (1 - smooth(0.0, 0.0028, d)) * dash(u * panels, 0.011));
      stitchH = Math.max(stitchH, (1 - smooth(0.0, 0.004, d - 0.002)) * 0.18); // 봉제 아래 얕은 그림자
    }
    // ── 얼룩·바램·줄
    const stain = fbm(u, v, 3, 3, 3, seed + 7);
    const stain2 = fbm(u, v, 9, 9, 2, seed + 9);
    const fade = smooth(0.5, 0.8, fbm(u, v, 2, 2, 2, seed + 13));       // 햇볕 바램(밝은 광역)
    const streak = smooth(0.60, 0.78, fbm(u, v, 70, 5, 3, seed + 17)) * smooth(0.45, 0.7, fbm(u, v, 3, 3, 2, seed + 18)); // 빗물 세로 줄(가늘게, 부분적으로)
    const hemDirt = (1 - smooth(0.0, 0.16, v)) * (0.6 + 0.4 * stain2);   // 아랫단 흙때
    const spots = smooth(0.74, 0.86, fbm(u, v, 14, 14, 2, seed + 19));  // 작은 곰팡이 점
    // ── 가장자리 보강 띠 + 그로밋
    const de = Math.min(u * aspect, (1 - u) * aspect, v, 1 - v);
    const band = 1 - smooth(edge - 0.004, edge + 0.004, de);
    const rope = 1 - smooth(0.0, 0.010, Math.abs(de - 0.006));           // 볼트로프 능선
    const bandStitch = (1 - smooth(0.0, 0.0028, Math.abs(de - edge + 0.006))) * dash(u * aspect + v, 0.011);
    let grommet = 0;
    if (de < edge) {
      // 가장자리를 따라 일정 간격 고리: 어느 변인지에 따라 진행 좌표 선택
      const along = (u * aspect <= v && u * aspect <= 1 - v) || ((1 - u) * aspect <= v && (1 - u) * aspect <= 1 - v) ? v : u * aspect;
      const pitch = 1 / 9;
      const m = ((along / pitch) % 1 + 1) % 1 - 0.5;
      const dd = Math.hypot(m * pitch, de - edge * 0.55) / 0.009;
      if (dd < 1) grommet = 1 - smooth(0.55, 1.0, dd);
    }
    // ── 기운 자국
    let patch = 0, patchTone = 0, patchStitch = 0;
    for (const p of patchList) {
      const dx = Math.abs(u - p.u) * aspect, dy = Math.abs(v - p.v);
      const inside = dx < p.w && dy < p.h;
      if (inside) { patch = 1; patchTone = p.tone; }
      const dEdge = Math.abs(Math.max(dx - p.w, dy - p.h));
      if (dEdge < 0.004 && (dx < p.w + 0.004 && dy < p.h + 0.004)) patchStitch = Math.max(patchStitch, dash(u * aspect * 3 + v * 3, 0.011));
    }
    // ── 높이/거칠기(색 무관, 변형 공유)
    let hgt = 0.5 + (weave - 0.5) * 0.10 + (thread - 0.5) * 0.06 + (slub - 0.5) * 0.04
      + stepH - overlapShadow * 0.3 - stitchV * 0.06 - stitchH * 0.05
      + band * 0.05 + rope * 0.10 - bandStitch * 0.05 - grommet * 0.25 + patch * 0.03 - patchStitch * 0.05;
    let rough = 0.90 - (thread - 0.5) * 0.06 + band * 0.02 + patch * 0.02 - grommet * 0.35;
    px.h = hgt; px.rough = rough;
    // ── 색
    for (let k = 0; k < nv; k++) {
      const vr = vars[k];
      const out = nv === 1 ? rgb : px.cols[k];
      const g = vr.gray ?? 0, sa = vr.stain ?? 1;
      let L = vr.light + panelTone + (weave - 0.5) * 0.05 + (thread - 0.5) * 0.07 + (slub - 0.5) * 0.04
        - stain * 0.11 * sa - stain2 * 0.05 * sa + fade * 0.045 - streak * 0.035 * sa - hemDirt * 0.07 * sa - spots * 0.08 * sa
        - overlapShadow - stitchV * 0.22 - stitchH * 0.20
        - band * 0.07 - rope * 0.05 - bandStitch * 0.22 - grommet * 0.55
        + patch * patchTone - patchStitch * 0.22;
      let S = vr.sat + stain * 0.09 * sa + hemDirt * 0.06 * sa - fade * 0.04 - patch * 0.02 - g * 0.06;
      let H = vr.hue + panelHue + (stain2 - 0.5) * 6 + patch * 8;
      if (grommet > 0.3) { S = 0.15; H = 30; }
      hslToRgb(H, S, L, out);
    }
    if (nv === 1) { px.r = rgb[0]; px.g = rgb[1]; px.b = rgb[2]; }
  }, { normalStrength, name, variants: nv });
}

// ───────────────────────── 철판(거북선 지붕 등) ─────────────────────────
// 직사각 철판(엇갈림) + 리벳 + 은은한 육각 귀갑 문양 + 녹/산화 얼룩.
export function makeIronTexture({ w = 512, h = 512, rows = 4, cols = 3, seed = 5, hex = true, name = 'iron' } = {}) {
  const rgb = [0, 0, 0];
  const rivR = 0.011;
  return genTexture(w, h, (u, v, px) => {
    const rowF = v * rows, r = Math.floor(rowF), rf = rowF - r;
    const off = (r % 2) * 0.5;
    const colF = (u + off) * cols, c = Math.floor(colF), cf = colF - c;
    const cw = ((c % cols) + cols) % cols;
    const pid = hash2(r, cw, seed);
    const dv = Math.min(rf, 1 - rf) / rows, du = Math.min(cf, 1 - cf) / cols;
    const edge = Math.min(smooth(0, 0.005, dv), smooth(0, 0.005, du));
    const ox = fbm(u, v, 6, 6, 3, seed + 3);      // 산화 얼룩
    const scratch = fbm(u, v, 40, 8, 2, seed + 4);
    const drip = smooth(0.56, 0.78, fbm(u, v, 34, 3, 2, seed + 8)); // 녹물 세로 줄(v 방향으로 길게)
    let rustK = smooth(0.55, 0.85, ox) + drip * 0.5 * smooth(0.35, 0.7, ox);
    const hammer = fbm(u, v, 22, 22, 2, seed + 12);  // 단조 망치 자국(얕은 요철)
    let L = 0.34 + (pid - 0.5) * 0.08 - ox * 0.08 + (scratch - 0.5) * 0.06 - rustK * 0.06 + (hammer - 0.5) * 0.04;
    let S = 0.05, H = 212; // 철 기본색(청회색); 녹은 아래에서 RGB 로 섞는다(HSL 색상 보간 시 녹색이 끼는 것 방지)
    let hgt = 0.5 + (pid - 0.5) * 0.06 + (scratch - 0.5) * 0.02 + (hammer - 0.5) * 0.05;
    let rough = 0.55 + ox * 0.3 + (scratch - 0.5) * 0.1;
    // 귀갑(육각) 문양 — 얕은 홈
    if (hex) {
      const hr = 1 / 9; // 육각 크기(uv)
      const q = u / (hr * 1.5), rr = (v - (Math.floor(q) % 2 ? hr * 0.866 : 0)) / (hr * 1.732);
      const gx = (q % 1 + 1) % 1, gy = (rr % 1 + 1) % 1;
      const dHex = Math.min(Math.abs(gx - 0.5) * 1.2, Math.abs(gy - 0.5), Math.abs(gx - 0.5) * 0.7 + Math.abs(gy - 0.5) * 0.7) ;
      const hexLine = 1 - smooth(0.4, 0.5, dHex);
      hgt -= hexLine * 0.05; L -= hexLine * 0.03;
    }
    // 판 이음 홈 + 리벳
    hgt -= (1 - edge) * 0.25; L *= 0.7 + 0.3 * edge; rough = mix(0.85, rough, edge);
    // 리벳: 판 가장자리 안쪽 라인
    const inset = 0.028;
    const rx = Math.min(Math.abs(cf / cols - inset), Math.abs((1 - cf) / cols - inset));
    const ry = Math.min(Math.abs(rf / rows - inset), Math.abs((1 - rf) / rows - inset));
    const pitchU = 1 / (cols * 6), pitchV = 1 / (rows * 6);
    const onU = rx < rivR * 1.2 && rf / rows > inset - rivR && (1 - rf) / rows > inset - rivR;
    const onV = ry < rivR * 1.2 && cf / cols > inset - rivR && (1 - cf) / cols > inset - rivR;
    let dR = 9;
    if (onU) { const m = ((rf / rows) % pitchV) - pitchV / 2; dR = Math.sqrt(rx * rx + m * m) / rivR; }
    if (onV) { const m = ((cf / cols) % pitchU) - pitchU / 2; dR = Math.min(dR, Math.sqrt(ry * ry + m * m) / rivR); }
    // 리벳: 돔(위쪽 하이라이트 — 노멀맵이 조명을 받으므로 색은 은은히) + 바깥 눌린 링(그늘) + 주변 녹 번짐
    let rivRust = 0;
    if (dR < 1) { const dome = 1 - dR * dR; hgt += dome * 0.38; L += dome * 0.14 + (1 - dR) * 0.04; rough = 0.38 + (1 - dome) * 0.15; }
    else if (dR < 1.6) { const rim = 1 - smooth(1.0, 1.6, dR); hgt -= rim * 0.06; L -= rim * 0.05; }
    if (dR < 2.6) rivRust = (1 - smooth(1.2, 2.6, dR)) * smooth(0.3, 0.6, hash2(Math.floor(u * cols * 6), Math.floor(v * rows * 6), seed + 21));
    rustK = Math.min(1.2, rustK + rivRust * 0.7);
    hslToRgb(H, S, L, rgb);
    const rr = rgb[0], rg = rgb[1], rb = rgb[2];
    hslToRgb(22 + drip * 6, 0.48, L * 0.9 + 0.02, rgb); // 녹색(rust)
    const rk = Math.min(0.7, rustK * 0.55);
    px.r = mix(rr, rgb[0], rk); px.g = mix(rg, rgb[1], rk); px.b = mix(rb, rgb[2], rk); px.h = hgt; px.rough = rough + rk * 0.2;
  }, { normalStrength: 2.2, name });
}

// ───────────────────────── 기와 ─────────────────────────
// 수키와(볼록)/암키와(오목) 골 패턴 — u: 처마 방향(가로), v: 용마루→처마(경사). rows 개 겹침.
export function makeTileTexture({ w = 512, h = 512, rows = 5, cols = 8, seed = 8, hue = 215, sat = 0.06, light = 0.28, name = 'tile' } = {}) {
  const rgb = [0, 0, 0];
  return genTexture(w, h, (u, v, px) => {
    const rowF = v * rows, r = Math.floor(rowF), rf = rowF - r;
    const colF = u * cols, c = Math.floor(colF), cf = colF - c;
    const cw = ((c % cols) + cols) % cols;
    // 단면: 볼록 수키와 위 + 오목 암키와
    const prof = Math.cos(cf * 6.2831);            // -1(골)..1(마루)
    const bump = prof > 0 ? Math.pow(prof, 0.7) : -Math.pow(-prof, 1.4) * 0.5;
    // 행 겹침: 아래(처마쪽) 끝 계단
    const lip = 1 - smooth(0.0, 0.10, rf);          // 처마쪽 끝 단
    const lipShadow = 1 - smooth(0.0, 0.22, rf);
    const tid = hash2(r, cw, seed);
    const dirt = fbm(u, v, 5, 5, 3, seed + 2);
    const moss = smooth(0.62, 0.8, fbm(u, v, 7, 7, 3, seed + 6)) * (0.5 - bump * 0.5);
    let L = light + (tid - 0.5) * 0.06 + bump * 0.10 - lipShadow * 0.16 - dirt * 0.08 + moss * 0.03;
    let hgt = 0.5 + bump * 0.30 - lip * 0.25 - lipShadow * 0.05;
    let rough = 0.72 - bump * 0.08 + dirt * 0.15 + moss * 0.15;
    // 수키와 끝 막새(둥근 문양) — 처마 끝 행 느낌은 지오메트리로 대체, 여기선 미세 홈
    const cap = smooth(0.0, 0.03, rf) ; hgt -= (1 - cap) * 0.1;
    hslToRgb(hue, sat + (dirt - 0.5) * 0.05, L, rgb);
    const tr = rgb[0], tg = rgb[1], tb = rgb[2];
    hslToRgb(90, 0.22, L + 0.02, rgb); // 이끼(은은하게)
    const mk = moss * 0.45;
    px.r = mix(tr, rgb[0], mk); px.g = mix(tg, rgb[1], mk); px.b = mix(tb, rgb[2], mk); px.h = hgt; px.rough = rough;
  }, { normalStrength: 2.6, name });
}

// ───────────────────────── 회벽 ─────────────────────────
// 흙손 자국(넓은 미세 요철) + 모래 알갱이 + 미세 균열(가늘고 굽은 선, 드문드문) + 얼룩(누런 물때·회색 곰팡이) + 빗물 줄 + 떨어져 나간 조각(어두운 밑바탕)
export function makePlasterTexture({ w = 512, h = 512, seed = 12, name = 'plaster', cracks = 1.0, stains = 1.0 } = {}) {
  const rgb = [0, 0, 0];
  return genTexture(w, h, (u, v, px) => {
    const n1 = fbm(u, v, 24, 24, 3, seed), n2 = fbm(u, v, 4, 4, 2, seed + 3);
    const grit = vnoise(u, v, 180, 180, seed + 5);                       // 모래 알갱이
    const trowel = fbm(u, v, 5, 3, 2, seed + 4);                          // 흙손 자국(가로로 길게)
    // 균열: 능선형(|n-0.5| 작은 곳) × 드문 마스크
    const cr = Math.abs(fbm(u, v, 9, 9, 3, seed + 9) - 0.5);
    const crMask = smooth(0.52, 0.66, fbm(u, v, 3, 3, 2, seed + 11));
    const crack = (1 - smooth(0.0, 0.007, cr)) * crMask * cracks;
    const crackShadow = (1 - smooth(0.0, 0.02, cr)) * crMask * 0.3 * cracks;
    // 얼룩
    const stain = smooth(0.55, 0.85, fbm(u, v, 5, 5, 3, seed + 15)) * stains;         // 누런 물때
    const mold = smooth(0.72, 0.9, fbm(u, v, 10, 10, 3, seed + 17)) * stains;         // 회녹색 곰팡이(드문 작은 점)
    const streak = smooth(0.62, 0.8, fbm(u, v, 36, 2, 2, seed + 19)) * stains;        // 빗물 세로 줄
    const chip = smooth(0.84, 0.88, fbm(u, v, 6, 6, 3, seed + 23));                    // 떨어져 나간 조각(어두운 흙벽, 드물게)
    let L = 0.88 - n1 * 0.06 - n2 * 0.07 + (grit - 0.5) * 0.05 + (trowel - 0.5) * 0.03
      - crack * 0.30 - crackShadow * 0.08 - stain * 0.10 - mold * 0.10 - streak * 0.04 - chip * 0.30;
    let S = 0.09 + n2 * 0.05 + stain * 0.10 - mold * 0.06 + chip * 0.12;
    let H = 40 + stain * 4 + mold * 50 - chip * 6;
    hslToRgb(H, S, L, rgb);
    px.r = rgb[0]; px.g = rgb[1]; px.b = rgb[2];
    px.h = 0.5 + (n1 - 0.5) * 0.12 + (trowel - 0.5) * 0.10 + (grit - 0.5) * 0.06 - crack * 0.35 - chip * 0.3;
    px.rough = 0.9 + (n1 - 0.5) * 0.1 - stain * 0.05 + chip * 0.05;
  }, { normalStrength: 1.4, name });
}

// ───────────────────────── 밧줄 ─────────────────────────
// 원통 UV(u 둘레, v 길이) 기준 나선 스트라이프.
export function makeRopeTexture({ w = 64, h = 256, strands = 3, seed = 20, name = 'rope' } = {}) {
  const rgb = [0, 0, 0];
  return genTexture(w, h, (u, v, px) => {
    const s = 0.5 + 0.5 * Math.sin(6.2831 * (u * strands - v * 12));
    const fz = fbm(u, v, 8, 32, 2, seed);
    hslToRgb(37, 0.30, 0.38 + s * 0.15 + (fz - 0.5) * 0.1, rgb);
    px.r = rgb[0]; px.g = rgb[1]; px.b = rgb[2];
    px.h = 0.5 + s * 0.3; px.rough = 0.9;
  }, { normalStrength: 1.6, name });
}

// ───────────────────────── 깃발/문양(2D 드로잉) ─────────────────────────
// kind: 'su'(帥 수자기) | 'obang'(오방기 5색 가로 5칸 — 깃발 하나에 UV 1/5씩) | 'wae'(적기·흰 문양) | 'nobori'(세로 노보리)
//       | 'dancheong'(단청 띠, 가로 반복) | 'lattice'(아타케부네 회벽+검은 격자, 가로 반복)
export function makeFlagTexture(kind) {
  if (kind === 'su') return drawTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#28446e'; g.fillRect(0, 0, w, h);
    // 옅은 천 결
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(255,255,255,${0.02 + Math.random() * 0.03})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 12 + Math.random() * 30); }
    g.strokeStyle = '#c9a54a'; g.lineWidth = 12; g.strokeRect(9, 9, w - 18, h - 18);
    g.strokeStyle = '#8f7025'; g.lineWidth = 3; g.strokeRect(19, 19, w - 38, h - 38);
    g.fillStyle = '#f0e8d4';
    g.font = 'bold 168px "Malgun Gothic","Batang",serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('帥', w / 2, h / 2 + 8);
  }, { name: 'flag_su' });
  if (kind === 'obang') return drawTexture(640, 128, (g, w, h) => {
    const cols = ['#2f6b8e', '#b0322c', '#c9a227', '#e6e0d2', '#25262a']; // 청·적·황·백·흑
    const cw = w / 5;
    cols.forEach((c, i) => {
      g.fillStyle = c; g.fillRect(i * cw, 0, cw, h);
      g.strokeStyle = i === 3 ? '#8a7a55' : 'rgba(255,255,255,0.35)'; g.lineWidth = 4; g.strokeRect(i * cw + 4, 4, cw - 8, h - 8);
    });
  }, { name: 'flag_obang' });
  if (kind === 'wae') return drawTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#9c2a26'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(0,0,0,${0.02 + Math.random() * 0.05})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 10 + Math.random() * 30); }
    g.strokeStyle = '#1c1410'; g.lineWidth = 10; g.strokeRect(6, 6, w - 12, h - 12);
    // 흰 원(일장) + 검은 마름모 문(紋)
    g.fillStyle = '#efe7d6'; g.beginPath(); g.arc(w / 2, h / 2, 62, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#1c1410'; g.lineWidth = 8;
    g.beginPath(); g.moveTo(w / 2, h / 2 - 40); g.lineTo(w / 2 + 40, h / 2); g.lineTo(w / 2, h / 2 + 40); g.lineTo(w / 2 - 40, h / 2); g.closePath(); g.stroke();
  }, { name: 'flag_wae' });
  if (kind === 'nobori') return drawTexture(128, 384, (g, w, h) => {
    g.fillStyle = '#a02b25'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 200; i++) { g.fillStyle = `rgba(0,0,0,${0.02 + Math.random() * 0.05})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 10 + Math.random() * 30); }
    g.fillStyle = '#efe7d6';
    for (const y of [0.22, 0.5, 0.78]) { g.beginPath(); g.arc(w / 2, h * y, 30, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = '#1c1410'; g.lineWidth = 6;
    for (const y of [0.22, 0.5, 0.78]) { g.beginPath(); g.arc(w / 2, h * y, 30, 0, Math.PI * 2); g.stroke(); }
    g.fillStyle = '#1c1410'; g.fillRect(0, 0, 8, h); g.fillRect(0, 0, w, 6);
  }, { name: 'flag_nobori' });
  if (kind === 'dancheong') return drawTexture(512, 64, (g, w, h) => {
    // 머리초 느낌: 녹청 바탕 + 적/백/황 띠 + 연화 점
    g.fillStyle = '#2f6b5c'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#b0322c'; g.fillRect(0, 0, w, h * 0.22); g.fillRect(0, h * 0.78, w, h * 0.22);
    g.fillStyle = '#e8dcc0'; g.fillRect(0, h * 0.22, w, h * 0.05); g.fillRect(0, h * 0.73, w, h * 0.05);
    g.fillStyle = '#c9a227';
    for (let x = 0; x < w; x += 64) { g.beginPath(); g.arc(x + 32, h / 2, 9, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#28446e';
    for (let x = 0; x < w; x += 64) { g.beginPath(); g.moveTo(x + 4, h / 2); g.lineTo(x + 18, h * 0.32); g.lineTo(x + 18, h * 0.68); g.closePath(); g.fill(); g.beginPath(); g.moveTo(x + 60, h / 2); g.lineTo(x + 46, h * 0.32); g.lineTo(x + 46, h * 0.68); g.closePath(); g.fill(); }
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 0, w, 3); g.fillRect(0, h - 3, w, 3);
  }, { repeat: true, name: 'dancheong' });
  if (kind === 'lattice') return drawTexture(512, 256, (g, w, h) => {
    g.fillStyle = '#e4dccb'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(90,70,40,${0.03 + Math.random() * 0.05})`; g.fillRect(Math.random() * w, Math.random() * h, 3 + Math.random() * 20, 2 + Math.random() * 6); }
    g.strokeStyle = '#1e1712'; g.lineWidth = 11;
    for (let x = 0; x <= w; x += w / 8) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    g.lineWidth = 12; g.beginPath(); g.moveTo(0, 6); g.lineTo(w, 6); g.stroke(); g.beginPath(); g.moveTo(0, h - 6); g.lineTo(w, h - 6); g.stroke();
    g.lineWidth = 7; g.beginPath(); g.moveTo(0, h * 0.5); g.lineTo(w, h * 0.5); g.stroke();
    // 총안 슬릿(세로 좁은 검은 구멍) — 격자 칸마다 하나
    g.fillStyle = '#0d0b09';
    for (let x = w / 16; x < w; x += w / 8) { g.fillRect(x - 5, h * 0.18, 10, h * 0.26); }
  }, { repeat: true, name: 'lattice' });
  throw new Error(`알 수 없는 깃발 텍스처: ${kind}`);
}

// ───────────────────────── 공유 재질 팔레트 ─────────────────────────
function std(color, o = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, vertexColors: true, ...o });
}
function plain(color, o = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, ...o });
}

export const SHIP_MAT = {
  // 조선
  hullKor: std(0xffffff),                 // 짙은 참나무 선체(텍스처)
  hullKorDark: std(0xc4c4c4),             // 같은 텍스처, 어둡게(웨일·부재)
  deckKor: std(0xffffff),                 // 풍화된 갑판 널판
  woodRed: std(0x9a3a2f, { roughness: 0.7 }),   // 단청 적색 도장목
  woodBlue: std(0x2c4f7c, { roughness: 0.7 }),  // 단청 청색
  woodGreen: std(0x2f6b5c, { roughness: 0.7 }), // 단청 녹청
  dancheong: std(0xffffff, { roughness: 0.7 }), // 단청 띠(가로 반복 텍스처)
  gold: std(0xd0a83a, { roughness: 0.4, metalness: 0.4 }),
  black: std(0x17140f, { roughness: 0.55, metalness: 0.15 }), // 검은 옻칠/철 포신
  iron: std(0xffffff, { roughness: 0.6, metalness: 0.4 }),    // 철판(텍스처)
  tile: std(0xffffff, { roughness: 0.75, metalness: 0.05 }),  // 기와(텍스처)
  plaster: std(0xffffff, { roughness: 0.92 }),                // 회벽(텍스처)
  rope: std(0xffffff, { roughness: 0.92 }),                   // 밧줄(텍스처)
  painted: std(0xffffff, { roughness: 0.88 }),                // 정점색 전용(병사·소품)
  // 등롱 종이(발광): 따뜻한 주황 emissive — addLantern/addLanternLit 이 사용. 블룸 임계(0.85) 근처라 은은히 빛난다.
  lantern: plain(0xf6dcae, { roughness: 0.75, emissive: 0xff8f38, emissiveIntensity: 1.25 }),
  // 돛: roughness 0.9(천), DoubleSide, 미세 emissive(텍스처 emissiveMap 은 ensure 에서 연결) 로 뒷면 투과광 흉내
  sailKor: plain(0xcdb68a, { roughness: 0.9, side: THREE.DoubleSide, emissive: 0xcdb68a, emissiveIntensity: 0.11 }),  // 한선 삼베 돛(텍스처 tint)
  flagSu: plain(0xffffff, { roughness: 0.9, side: THREE.DoubleSide }),
  flagObang: plain(0xffffff, { roughness: 0.9, side: THREE.DoubleSide }),
  // 왜
  hullWae: std(0xffffff),                 // 밝은 삼나무
  hullWaeDark: std(0xc0c0c0),
  deckWae: std(0xffffff),
  lacquer: std(0x1a1512, { roughness: 0.4, metalness: 0.1 }), // 검은 옻칠 목재
  lattice: std(0xffffff, { roughness: 0.9 }),                 // 회벽+격자(아타케부네 성곽)
  sailWae: plain(0xebe6d8, { roughness: 0.9, side: THREE.DoubleSide, emissive: 0xebe6d8, emissiveIntensity: 0.10 }),
  flagWae: plain(0xffffff, { roughness: 0.9, side: THREE.DoubleSide }),
  flagNobori: plain(0xffffff, { roughness: 0.9, side: THREE.DoubleSide }),
};
for (const m of Object.values(SHIP_MAT)) m.userData.shared = true;

// 텍스처 lazy 생성 — 최초 buildShipMesh 시 1회. (document 필요)
let _ready = false;
export const SHIP_TEX = {};
export function ensureShipTextures() {
  if (_ready) return SHIP_TEX;
  _ready = true;
  const t0 = performance.now();
  const T = SHIP_TEX;
  // 선체 널판(조선/왜 색상 변형 — 높이·거칠기 공유)
  const hull = makeWoodTexture({
    w: 1536, h: 512, rows: 8, cols: 2, seed: 1, name: 'hull',
    variants: [{ hue: 25, sat: 0.30, light: 0.42, weather: 0.4 }, { hue: 33, sat: 0.34, light: 0.55, weather: 0.3 }],
  });
  T.woodKor = { map: hull.maps[0], normalMap: hull.normalMap, roughnessMap: hull.roughnessMap };
  T.woodWae = { map: hull.maps[1], normalMap: hull.normalMap, roughnessMap: hull.roughnessMap };
  const deck = makeWoodTexture({
    w: 1024, h: 512, rows: 8, cols: 3, seed: 3, name: 'deck',
    variants: [{ hue: 34, sat: 0.16, light: 0.53, weather: 0.5 }, { hue: 38, sat: 0.22, light: 0.62, weather: 0.35 }],
  });
  T.deckKor = { map: deck.maps[0], normalMap: deck.normalMap, roughnessMap: deck.roughnessMap };
  T.deckWae = { map: deck.maps[1], normalMap: deck.normalMap, roughnessMap: deck.roughnessMap };
  T.paint = makeWoodTexture({ w: 512, h: 256, rows: 4, cols: 2, hue: 30, sat: 0.0, light: 0.86, seed: 6, weather: 0.25, paint: true, nails: false, name: 'paint' });
  // 돛 천: 조선 삼베(누런 톤·얼룩 강) / 왜 무명(흰색·회색 변주·얼룩 약) — 높이/거칠기 공유
  const cloth = makeClothTexture({
    w: 768, h: 768, panels: 7, seed: 3, name: 'cloth',
    variants: [{ hue: 42, sat: 0.11, light: 0.86, stain: 1.0, gray: 0 }, { hue: 40, sat: 0.035, light: 0.90, stain: 0.55, gray: 1 }],
  });
  T.cloth = { map: cloth.maps[0], normalMap: cloth.normalMap, roughnessMap: cloth.roughnessMap };
  T.clothWae = { map: cloth.maps[1], normalMap: cloth.normalMap, roughnessMap: cloth.roughnessMap };
  T.iron = makeIronTexture({});
  T.tile = makeTileTexture({});
  T.plaster = makePlasterTexture({});
  T.rope = makeRopeTexture({});
  T.flagSu = makeFlagTexture('su');
  T.flagObang = makeFlagTexture('obang');
  T.flagWae = makeFlagTexture('wae');
  T.flagNobori = makeFlagTexture('nobori');
  T.dancheong = makeFlagTexture('dancheong');
  T.lattice = makeFlagTexture('lattice');

  const apply = (m, tex, ns = 1) => {
    m.map = tex.map; m.normalMap = tex.normalMap; m.roughnessMap = tex.roughnessMap;
    m.normalScale.set(ns, ns);
    m.needsUpdate = true;
  };
  apply(SHIP_MAT.hullKor, T.woodKor, 1.15);
  apply(SHIP_MAT.hullKorDark, T.woodKor, 1.15);
  apply(SHIP_MAT.deckKor, T.deckKor, 1.0);
  apply(SHIP_MAT.hullWae, T.woodWae, 1.15);
  apply(SHIP_MAT.hullWaeDark, T.woodWae, 1.15);
  apply(SHIP_MAT.deckWae, T.deckWae, 1.0);
  for (const k of ['woodRed', 'woodBlue', 'woodGreen']) apply(SHIP_MAT[k], T.paint, 0.5);
  apply(SHIP_MAT.iron, T.iron, 1.0);
  apply(SHIP_MAT.tile, T.tile, 1.0);
  apply(SHIP_MAT.plaster, T.plaster, 0.6);
  apply(SHIP_MAT.rope, T.rope, 0.8);
  apply(SHIP_MAT.sailKor, T.cloth, 0.8);
  apply(SHIP_MAT.sailWae, T.clothWae, 0.8);
  // 돛 뒷면 투과광 흉내: 같은 맵을 emissiveMap 으로 미세 발광(뒷면이 죽은 회색으로 보이지 않게)
  SHIP_MAT.sailKor.emissiveMap = T.cloth.map;
  SHIP_MAT.sailWae.emissiveMap = T.clothWae.map;
  SHIP_MAT.dancheong.map = T.dancheong; SHIP_MAT.dancheong.needsUpdate = true;
  SHIP_MAT.lattice.map = T.lattice; SHIP_MAT.lattice.needsUpdate = true;
  SHIP_MAT.flagSu.map = T.flagSu; SHIP_MAT.flagSu.needsUpdate = true;
  SHIP_MAT.flagObang.map = T.flagObang; SHIP_MAT.flagObang.needsUpdate = true;
  SHIP_MAT.flagWae.map = T.flagWae; SHIP_MAT.flagWae.needsUpdate = true;
  SHIP_MAT.flagNobori.map = T.flagNobori; SHIP_MAT.flagNobori.needsUpdate = true;
  // 돛 텍스처: 돛 지오메트리 UV 0..1 = 텍스처 1장(가장자리 보강 띠·기운 자국이 돛 한 장에 맞게 배치됨) → repeat 1
  T.rope.map.repeat.set(1, 4); T.rope.normalMap.repeat.set(1, 4); T.rope.roughnessMap.repeat.set(1, 4);
  console.info(`[ships] 절차 텍스처 생성 ${(performance.now() - t0).toFixed(0)}ms`);
  return T;
}

// 텍스처 월드 스케일 규약(hull.js UV 계산이 참조): 1 타일이 덮는 미터 수
export const TEX_SCALE = {
  woodKor: { u: 8.0, v: 2.6 },   // 널판 길이 8m(2장) × 폭 0.325m×8행
  woodWae: { u: 8.0, v: 2.6 },
  deckKor: { u: 6.0, v: 2.0 },   // 갑판: 널판 3장(2m) × 폭 0.25m×8행
  deckWae: { u: 6.0, v: 2.0 },
  paint: { u: 2.0, v: 1.0 },
  iron: { u: 3.0, v: 3.0 },
  tile: { u: 2.4, v: 2.0 },
  plaster: { u: 2.0, v: 2.0 },
};
