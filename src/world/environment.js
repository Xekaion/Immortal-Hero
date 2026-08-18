// 하늘·조명·날씨 v2 (sky)
//  - 대기 산란 근사(레일리·미, Preetham 계열) 하늘 돔 + 태양 원반/aureole
//  - 절차 노이즈 텍스처 기반 구름 2층(적운·권운), 태양 방향 조명 근사(실버라이닝)
//  - 별(반짝임) + 은하수 띠 + 달(위상·크레이터·글로우)
//  - 날씨: setWeather({storm}) → 비 스트릭(LineSegments, 카메라 추종) + 번개(플래시·볼트)
//  - 하늘 PMREM → scene.environment (함선 재질 IBL, 저강도)
//  - 섬: Terrain(terrain.js)에 위임, 로드 실패 시 간이 섬 폴백
//  - 기존 API 유지: setPreset / update(t, dt, cameraPos) / addIslands / sunDirection
//  - 신규: setWeather, get sunWorldPosition, get skyColors, dispose
import * as THREE from 'three';
import { Terrain } from './terrain.js';

const SKY_R = 4200;
const SUN_DIST = 3800;
const _UP = new THREE.Vector3(0, 1, 0);
const _grey = new THREE.Color(0.8, 0.82, 0.86);
const _white = new THREE.Color(1, 1, 1);
const _stormFog = new THREE.Color(0x6a7480);
const _flashCol = new THREE.Color(0.85, 0.9, 1.0);
const _moonCol = new THREE.Color(0.78, 0.86, 1.0);
const _warmWhite = new THREE.Color(1.0, 0.93, 0.82);
const _coolWhite = new THREE.Color(0.9, 0.93, 1.0);

// ---------------------------------------------------------------------------
// 프리셋
// ---------------------------------------------------------------------------
const COLOR_KEYS = ['lightColor', 'fogColor', 'hemiSky', 'hemiGround', 'tint', 'amb', 'warm'];
const NUM_KEYS = [
  'elev', 'azim', 'fogNear', 'fogFar', 'dirI', 'hemiI', 'envI',
  'stars', 'moon', 'cloud', 'cloudHi', 'cloudDark', 'cloudBright',
  'sunSize', 'glow', 'sunI', 'turb', 'rayleigh', 'mieK', 'mieG', 'expo', 'hazeK', 'fogMix', 'warmK',
];

function preset(o) {
  const p = {};
  // 색: hex(sRGB) 또는 [r,g,b](선형)
  for (const k of COLOR_KEYS) p[k] = Array.isArray(o[k]) ? new THREE.Color().setRGB(o[k][0], o[k][1], o[k][2], THREE.LinearSRGBColorSpace) : new THREE.Color(o[k]);
  for (const k of NUM_KEYS) p[k] = o[k];
  return p;
}

// 태양 방위: sunDir = (cos(elev)·sin(azim), sin(elev), cos(elev)·cos(azim)) — 카메라가 +Z를 볼 때 azim≈0.5면 화면 우측에 태양
const PRESETS = {
  dawn: preset({
    lightColor: 0xffd0a2, fogColor: 0xd7b6a4, hemiSky: 0x8fa2c4, hemiGround: 0x35404e,
    tint: 0xf2f5ff, amb: [0.004, 0.004, 0.008], warm: 0xffbf94,
    elev: 0.1, azim: 5.6, fogNear: 220, fogFar: 1600, dirI: 1.3, hemiI: 0.5, envI: 0.35,
    stars: 0.0, moon: 0, cloud: 0.46, cloudHi: 0.45, cloudDark: 0.05, cloudBright: 0.95,
    sunSize: 0.99985, glow: 0.8, sunI: 1.0, turb: 2.5, rayleigh: 3.0, mieK: 0.001, mieG: 0.82, expo: 0.44, hazeK: 0.7, fogMix: 0.35, warmK: 0.45,
  }),
  day: preset({
    lightColor: 0xfff1d6, fogColor: 0xc9dbe8, hemiSky: 0xb9d4f0, hemiGround: 0x33506a,
    tint: 0xffffff, amb: [0, 0, 0], warm: 0xfff2dc,
    elev: 0.85, azim: 2.6, fogNear: 400, fogFar: 2300, dirI: 1.75, hemiI: 0.48, envI: 0.4,
    stars: 0, moon: 0, cloud: 0.42, cloudHi: 0.35, cloudDark: 0, cloudBright: 1.15,
    sunSize: 0.99992, glow: 0.35, sunI: 1.0, turb: 2.0, rayleigh: 3.0, mieK: 0.0014, mieG: 0.72, expo: 0.18, hazeK: 0.6, fogMix: 0.3, warmK: 0.15,
  }),
  sunset: preset({
    lightColor: 0xffb06a, fogColor: 0xdca07a, hemiSky: 0x9c8aa8, hemiGround: 0x3a2e33,
    tint: 0xfff6f0, amb: [0.006, 0.004, 0.008], warm: 0xffa86b,
    elev: 0.085, azim: 6.0, fogNear: 220, fogFar: 1600, dirI: 1.25, hemiI: 0.45, envI: 0.35,
    stars: 0.0, moon: 0, cloud: 0.5, cloudHi: 0.4, cloudDark: 0.05, cloudBright: 1.2,
    sunSize: 0.99985, glow: 0.9, sunI: 1.0, turb: 2.5, rayleigh: 3.6, mieK: 0.001, mieG: 0.84, expo: 0.44, hazeK: 0.7, fogMix: 0.35, warmK: 0.5,
  }),
  dusk: preset({
    lightColor: 0xd98f6b, fogColor: 0x5a5473, hemiSky: 0x4a5578, hemiGround: 0x20242e,
    tint: 0xe6dcff, amb: [0.006, 0.005, 0.012], warm: 0xf59ab2,
    elev: 0.02, azim: 0.7, fogNear: 180, fogFar: 1300, dirI: 0.65, hemiI: 0.42, envI: 0.3,
    stars: 0.6, moon: 0, cloud: 0.45, cloudHi: 0.4, cloudDark: 0.1, cloudBright: 0.6,
    sunSize: 0.99985, glow: 0.6, sunI: 1.0, turb: 2.5, rayleigh: 3.5, mieK: 0.001, mieG: 0.82, expo: 0.42, hazeK: 0.7, fogMix: 0.4, warmK: 0.5,
  }),
  night: preset({
    lightColor: 0xbfd4f2, fogColor: 0x0d1624, hemiSky: 0x223349, hemiGround: 0x090d13,
    tint: 0xb4c8ff, amb: [0.004, 0.008, 0.02], warm: 0xffffff,
    elev: 0.24, azim: 0.3, fogNear: 160, fogFar: 1200, dirI: 0.55, hemiI: 0.3, envI: 0.3,
    stars: 1, moon: 1, cloud: 0.3, cloudHi: 0.32, cloudDark: 0.15, cloudBright: 0.28,
    sunSize: 0.99982, glow: 0.5, sunI: 0.05, turb: 2.0, rayleigh: 2.5, mieK: 0.002, mieG: 0.7, expo: 0.5, hazeK: 0.7, fogMix: 0.5, warmK: 0,
  }),
  storm: preset({
    lightColor: 0xaeb8c2, fogColor: 0x66707a, hemiSky: 0x535d68, hemiGround: 0x272b30,
    tint: 0xd8dde4, amb: [0.01, 0.011, 0.012], warm: 0xffffff,
    elev: 0.55, azim: 2.8, fogNear: 140, fogFar: 1000, dirI: 0.6, hemiI: 0.6, envI: 0.3,
    stars: 0, moon: 0, cloud: 1.0, cloudHi: 0.8, cloudDark: 0.75, cloudBright: 0.7,
    sunSize: 0.9997, glow: 0.0, sunI: 0.35, turb: 20.0, rayleigh: 1.2, mieK: 0.02, mieG: 0.6, expo: 0.22, hazeK: 0.85, fogMix: 0.5, warmK: 0,
  }),
};

function cloneState(p) {
  const s = {};
  for (const k of COLOR_KEYS) s[k] = p[k].clone();
  for (const k of NUM_KEYS) s[k] = p[k];
  return s;
}

// ---------------------------------------------------------------------------
// 절차 노이즈 텍스처(공유): R/G = 타일링 그래디언트 노이즈(서로 다른 격자), B = 값 노이즈(미세), A = 예비
// ---------------------------------------------------------------------------
let _noiseTex = null;

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fade5(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

// 타일링 2D 그래디언트(펄린) 노이즈 → [0,1]
function perlinField(size, cells, seed) {
  const rng = mulberry32(seed);
  const gx = new Float32Array(cells * cells);
  const gz = new Float32Array(cells * cells);
  for (let i = 0; i < cells * cells; i++) {
    const a = rng() * Math.PI * 2;
    gx[i] = Math.cos(a);
    gz[i] = Math.sin(a);
  }
  const out = new Float32Array(size * size);
  const sc = cells / size;
  for (let y = 0; y < size; y++) {
    const py = y * sc;
    const y0 = Math.floor(py);
    const fy = py - y0;
    const uy = fade5(fy);
    for (let x = 0; x < size; x++) {
      const px = x * sc;
      const x0 = Math.floor(px);
      const fx = px - x0;
      const ux = fade5(fx);
      let v = 0;
      let wsum = 0;
      for (let j = 0; j < 2; j++) {
        for (let i = 0; i < 2; i++) {
          const gi = ((y0 + j) % cells) * cells + ((x0 + i) % cells);
          const dot = gx[gi] * (fx - i) + gz[gi] * (fy - j);
          const w = (i ? ux : 1 - ux) * (j ? uy : 1 - uy);
          v += dot * w;
          wsum += w;
        }
      }
      out[y * size + x] = THREE.MathUtils.clamp(v / wsum * 0.72 + 0.5, 0, 1);
    }
  }
  return out;
}

// 타일링 값 노이즈 → [0,1]
function valueField(size, cells, seed) {
  const rng = mulberry32(seed);
  const lat = new Float32Array(cells * cells);
  for (let i = 0; i < lat.length; i++) lat[i] = rng();
  const out = new Float32Array(size * size);
  const sc = cells / size;
  for (let y = 0; y < size; y++) {
    const py = y * sc;
    const y0 = Math.floor(py);
    const uy = fade5(py - y0);
    for (let x = 0; x < size; x++) {
      const px = x * sc;
      const x0 = Math.floor(px);
      const ux = fade5(px - x0);
      const a = lat[(y0 % cells) * cells + (x0 % cells)];
      const b = lat[(y0 % cells) * cells + ((x0 + 1) % cells)];
      const c = lat[((y0 + 1) % cells) * cells + (x0 % cells)];
      const d = lat[((y0 + 1) % cells) * cells + ((x0 + 1) % cells)];
      out[y * size + x] = (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
    }
  }
  return out;
}

const NOISE_RES = 512;
// halfFloat: 16bit 부동소수 텍스처(RGBA16F) — 8bit 양자화 계단이 사라져 임계 샤프닝 뒤에도 등고선 띠가 생기지 않는다.
// (WebGL2 + EXT_color_buffer_float 에서만: 밉맵 생성이 색 렌더 가능 포맷을 요구). 미지원이면 8bit + 화면 디더로 폴백
function ensureNoiseTexture(halfFloat = false) {
  if (_noiseTex) return _noiseTex;
  // 512²: 셀 수는 그대로(모양 동일) 두고 텍셀만 촘촘히 → 큰 배율로 늘려 쓰는 저주파 옥타브의 보간 계단 완화
  const S = NOISE_RES;
  const r = perlinField(S, 12, 1101);
  const g = perlinField(S, 20, 2203);
  const b = valueField(S, 48, 3307);
  const a = perlinField(S, 6, 4409);
  let data;
  let type;
  if (halfFloat && THREE.DataUtils?.toHalfFloat) {
    const h = THREE.DataUtils.toHalfFloat;
    data = new Uint16Array(S * S * 4);
    for (let i = 0; i < S * S; i++) {
      data[i * 4] = h(r[i]);
      data[i * 4 + 1] = h(g[i]);
      data[i * 4 + 2] = h(b[i]);
      data[i * 4 + 3] = h(a[i]);
    }
    type = THREE.HalfFloatType;
  } else {
    data = new Uint8Array(S * S * 4);
    for (let i = 0; i < S * S; i++) {
      data[i * 4] = Math.round(r[i] * 255);
      data[i * 4 + 1] = Math.round(g[i] * 255);
      data[i * 4 + 2] = Math.round(b[i] * 255);
      data[i * 4 + 3] = Math.round(a[i] * 255);
    }
    type = THREE.UnsignedByteType;
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, type);
  tex.userData.halfFloat = type === THREE.HalfFloatType;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  tex.userData.shared = true;
  _noiseTex = tex;
  return tex;
}

// 달 표면 텍스처(공유, 128², R=알베도): 어두운 '바다'(마리아) 얼룩 + 크레이터 고리 + 미세 노이즈. document 불필요(DataTexture)
let _moonTex = null;
function ensureMoonTexture() {
  if (_moonTex) return _moonTex;
  const S = 128;
  const rng = mulberry32(8123);
  const nA = perlinField(S, 6, 5501);
  const nB = perlinField(S, 14, 6607);
  const nC = valueField(S, 40, 7703);
  // 마리아(어두운 현무암 평원) 몇 개: 타원 blob
  const maria = [];
  for (let i = 0; i < 7; i++) maria.push({ x: 0.28 + rng() * 0.5, y: 0.25 + rng() * 0.45, rx: 0.06 + rng() * 0.12, ry: 0.05 + rng() * 0.1, d: 0.35 + rng() * 0.3 });
  // 크레이터: 밝은 테두리 + 어두운 바닥
  const craters = [];
  for (let i = 0; i < 26; i++) craters.push({ x: rng(), y: rng(), r: 0.012 + rng() * rng() * 0.05, s: 0.4 + rng() * 0.6 });
  const data = new Uint8Array(S * S * 4);
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const u = (i + 0.5) / S;
      const v = (j + 0.5) / S;
      const k = j * S + i;
      let alb = 0.72 + (nA[k] - 0.5) * 0.3 + (nB[k] - 0.5) * 0.18 + (nC[k] - 0.5) * 0.1;
      // 마리아
      let mareK = 0;
      for (const m of maria) {
        const dx = (u - m.x) / m.rx;
        const dy = (v - m.y) / m.ry;
        const dd = dx * dx + dy * dy;
        const edgeN = (nB[k] - 0.5) * 0.9; // 가장자리 들쭉날쭉
        mareK = Math.max(mareK, THREE.MathUtils.smoothstep(1.25 + edgeN, 0.75 + edgeN, dd) * m.d);
      }
      alb *= 1 - mareK * 0.8;
      // 크레이터
      for (const c of craters) {
        const dx = u - c.x;
        const dy = v - c.y;
        const dist = Math.hypot(dx, dy) / c.r;
        if (dist < 1.6) {
          const rim = Math.exp(-((dist - 1) * (dist - 1)) * 18) * 0.28 * c.s;
          const floor = (1 - THREE.MathUtils.smoothstep(dist, 0.55, 1.0)) * 0.22 * c.s;
          alb += rim - floor;
        }
      }
      const a8 = Math.round(THREE.MathUtils.clamp(alb, 0.15, 1) * 255);
      data[k * 4] = a8;
      data[k * 4 + 1] = Math.round(mareK * 255);
      data[k * 4 + 2] = a8;
      data[k * 4 + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  tex.userData.shared = true;
  _moonTex = tex;
  return tex;
}

// 타일링 필드 바이리니어 샘플(u,v 임의 실수, 래핑)
function sampleField(f, S, u, v) {
  const x = ((u % 1) + 1) % 1 * S;
  const y = ((v % 1) + 1) % 1 * S;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const x1 = (x0 + 1) % S;
  const y1 = (y0 + 1) % S;
  const a = f[y0 * S + x0];
  const b = f[y0 * S + x1];
  const c = f[y1 * S + x0];
  const d = f[y1 * S + x1];
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

// 빌보드 구름 아틀라스(공유, 1024×512 = 256² 타일 4×2): R=알파(밀도), G/B=상단 높이장 의사 법선 xy, A=두께.
// 적운 한 덩어리: 겹친 둥근 돌기(위) + 평평한 밑면(아래) + fbm 침식 가장자리. document 불필요(DataTexture)
let _cloudAtlas = null;
const CLOUD_TILE = 256;
const CLOUD_COLS = 4;
const CLOUD_ROWS = 2;
function ensureCloudAtlas() {
  if (_cloudAtlas) return _cloudAtlas;
  const T = CLOUD_TILE;
  const W = T * CLOUD_COLS;
  const H = T * CLOUD_ROWS;
  const FS = 128;
  const nA = perlinField(FS, 5, 9101);
  const nB = perlinField(FS, 10, 9203);
  const nC = perlinField(FS, 20, 9307);
  const nD = valueField(FS, 40, 9409);
  const fbmS = (u, v) => 0.5 * sampleField(nA, FS, u, v) + 0.25 * sampleField(nB, FS, u * 1.02 + 0.3, v * 0.98) + 0.15 * sampleField(nC, FS, u + 0.7, v + 0.1) + 0.1 * sampleField(nD, FS, u, v + 0.5);
  const data = new Uint8Array(W * H * 4);
  const hgt = new Float32Array(T * T);
  const dens = new Float32Array(T * T);
  const rng = mulberry32(31337);
  for (let tile = 0; tile < CLOUD_COLS * CLOUD_ROWS; tile++) {
    const tx = tile % CLOUD_COLS;
    const ty = Math.floor(tile / CLOUD_COLS);
    // 돌기(퍼프): 가운데 크고 양옆으로 작아짐 + 각 퍼프 윗가장자리에 작은 자식 퍼프(다중 스케일 뭉게 윤곽)
    // 타일 유형: 납작·넓은 층적운(퍼프 많고 작음) ↔ 솟은 적운(퍼프 적고 큼)
    const tall = rng() < 0.45;
    const nP = tall ? 3 + Math.floor(rng() * 3) : 5 + Math.floor(rng() * 4);
    const puffs = [];
    const spanL = 0.10 + rng() * 0.08;
    const spanR = 0.90 - rng() * 0.08;
    for (let i = 0; i < nP; i++) {
      const t = nP === 1 ? 0.5 : i / (nP - 1);
      const cxp = spanL + (spanR - spanL) * t + (rng() - 0.5) * 0.07;
      const mid = 1 - Math.abs(t - 0.5) * 2; // 0(끝)~1(가운데)
      const rad = (tall ? 0.13 + 0.16 * mid : 0.09 + 0.09 * mid) + rng() * 0.05;
      const cyp = 0.33 + rad * 0.6 + rng() * 0.07 + mid * (tall ? 0.1 : 0.04);
      puffs.push({ x: cxp, y: cyp, r: rad, w: 1 });
      // 자식 퍼프: 윗반원 둘레
      const nc = 2 + Math.floor(rng() * 2);
      for (let c = 0; c < nc; c++) {
        const ang = 0.35 + rng() * 2.4;
        const cr = rad * (0.32 + rng() * 0.25);
        puffs.push({ x: cxp + Math.cos(ang) * rad * 0.8, y: cyp + Math.sin(ang) * rad * 0.8, r: cr, w: 0.85 });
      }
    }
    // 밑판(넓고 납작한 타원) — 평평한 구름 밑면
    const slab = { x: 0.5, y: 0.39, rx: (spanR - spanL) * 0.5 + 0.05, ry: 0.10 + rng() * 0.04 };
    const baseV = 0.29 + rng() * 0.04;
    const off = rng() * 10;
    for (let j = 0; j < T; j++) {
      const v = (j + 0.5) / T;
      for (let i = 0; i < T; i++) {
        const u = (i + 0.5) / T;
        // 돔 높이(구 단면) — 최대값 결합
        let e = 0;
        let hh = 0;
        let eG = 0; // 넓은 게이트(반경 ×1.3) — 바깥의 노이즈 잡티 제거
        for (const p of puffs) {
          const dx = (u - p.x) / p.r;
          const dy = (v - p.y) / p.r;
          const dd = dx * dx + dy * dy;
          const q = 1 - dd;
          if (q > 0) {
            e = Math.max(e, q * p.w);
            hh = Math.max(hh, Math.sqrt(q) * p.w);
          }
          eG = Math.max(eG, 1 - dd / 1.7);
        }
        {
          const dx = (u - slab.x) / slab.rx;
          const dy = (v - slab.y) / slab.ry;
          const dd = dx * dx + dy * dy;
          const q = 1 - dd;
          if (q > 0) {
            e = Math.max(e, q * 0.9);
            hh = Math.max(hh, Math.sqrt(q) * 0.7);
          }
          eG = Math.max(eG, 1 - dd / 1.7);
        }
        // 침식 노이즈 3스케일(도메인 워프 포함)
        const n = fbmS(u * 1.5 + off, v * 1.5 + off * 0.37);
        const wu = (n - 0.5) * 0.12;
        const n2 = fbmS(u * 3.6 - off + wu, v * 3.6 + 2.0 - wu);
        const n3 = sampleField(nC, FS, u * 2.2 + off * 0.3, v * 2.2 + 1.7) * 0.6 + sampleField(nD, FS, u * 3.0 - 1.1, v * 3.0 + off) * 0.4;
        // 밑면: 살짝 너덜한 수평 컷
        const bv = baseV + (n - 0.5) * 0.06 + (n2 - 0.5) * 0.03;
        const baseMask = sstep(bv - 0.04, bv + 0.03, v);
        // 밀도: 돔 × 노이즈 변조 + 침식(가장자리는 너덜, 중심은 꽉 참). 노이즈 항은 돔 밖에서 약하게(퍼프 주변의 잡티 방지)
        const inDome = 0.3 + 0.7 * sstep(0.0, 0.25, e);
        let val = e * baseMask * (0.72 + 0.55 * n) + ((n - 0.5) * 0.5 + (n2 - 0.5) * 0.36 * (1 - e * 0.5) + (n3 - 0.5) * 0.14) * inDome;
        val *= sstep(0.0, 0.06, u) * sstep(1.0, 0.94, u) * sstep(0.02, 0.09, v) * sstep(1.0, 0.92, v);
        let alpha = sstep(0.06, 0.62, val) * sstep(0.02, 0.32, eG) * sstep(bv - 0.12, bv - 0.02, v);
        if (alpha < 0.03) alpha = 0;
        const k = j * T + i;
        dens[k] = alpha;
        // 높이장(법선·두께용): 돔 + 중간 노이즈 돌기 + 내부 얕은 웅덩이(n2 높은 곳) — 내부 명암 구조가 평평하지 않게
        hgt[k] = (hh * baseMask * (0.75 + 0.5 * n) + (n2 - 0.5) * 0.36 + (n3 - 0.5) * 0.08 - 0.24 * sstep(0.58, 0.8, n2)) * Math.min(1, alpha * 1.6 + 0.2);
      }
    }
    // 알파 3×3 박스 블러 2회 → 실루엣 가장자리 부드럽게(종이 오려낸 듯한 하드 엣지 완화)
    for (let pass = 0; pass < 2; pass++) {
      const src = dens.slice();
      for (let j = 0; j < T; j++) {
        const j0 = Math.max(0, j - 1);
        const j1 = Math.min(T - 1, j + 1);
        for (let i = 0; i < T; i++) {
          const i0 = Math.max(0, i - 1);
          const i1 = Math.min(T - 1, i + 1);
          let sum = 0;
          for (let jj = j0; jj <= j1; jj++) sum += src[jj * T + i0] + src[jj * T + i] + src[jj * T + i1];
          dens[j * T + i] = sum / ((j1 - j0 + 1) * 3);
        }
      }
    }
    // 의사 법선(높이장 차분) + 두께 → 기록
    for (let j = 0; j < T; j++) {
      for (let i = 0; i < T; i++) {
        const k = j * T + i;
        const i0 = Math.max(0, i - 2);
        const i1 = Math.min(T - 1, i + 2);
        const j0 = Math.max(0, j - 2);
        const j1 = Math.min(T - 1, j + 2);
        const gx = (hgt[j * T + i1] - hgt[j * T + i0]) / ((i1 - i0) / T);
        const gy = (hgt[j1 * T + i] - hgt[j0 * T + i]) / ((j1 - j0) / T);
        let nx = -gx * 0.3;
        let ny = -gy * 0.3;
        const nl = Math.hypot(nx, ny, 1);
        nx /= nl;
        ny /= nl;
        const a = dens[k];
        // 두께 = 알파² × (0.25 + 0.6·높이) — 셰이더가 (thick/a² − 0.25)/0.6 로 높이장을 복원(내부 변주가 1.0에 눌리지 않게)
        const thick = THREE.MathUtils.clamp(a * a * (0.25 + 0.6 * Math.max(0, hgt[k])), 0, 1);
        const o = ((ty * T + j) * W + (tx * T + i)) * 4;
        data[o] = Math.round(a * 255);
        data[o + 1] = Math.round((nx * 0.5 + 0.5) * 255);
        data[o + 2] = Math.round((ny * 0.5 + 0.5) * 255);
        data[o + 3] = Math.round(thick * 255);
      }
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  tex.userData.shared = true;
  _cloudAtlas = tex;
  return tex;
}

// ---------------------------------------------------------------------------
// 하늘 돔 셰이더
// ---------------------------------------------------------------------------
const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
}
`;

const SKY_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
uniform float uSunI;
uniform float uTurb;
uniform float uRayleigh;
uniform float uMieK;
uniform float uMieG;
uniform float uExpo;
uniform vec3 uTint;
uniform vec3 uAmb;
uniform vec3 uWarm;
uniform float uWarmK;
uniform vec3 uHaze;
uniform float uHazeK;
uniform float uCloud;
uniform float uCloudHi;
uniform float uCloudDark;
uniform float uCloudBright;
uniform float uStars;
uniform float uMoon;
uniform float uSunSize;
uniform float uGlow;
uniform float uFlash;
uniform vec3 uFlashDir;
uniform float uTime;
uniform vec2 uCamXZ;
uniform vec2 uWind;
uniform sampler2D uNoise;
uniform float uNoiseRes;
uniform float uDither;
uniform sampler2D uMoonTex;
varying vec3 vDir;

const vec3 UP = vec3(0.0, 1.0, 0.0);
const float PI = 3.141592653589793;
const vec3 TOTAL_RAYLEIGH = vec3(5.804542996261093E-6, 1.3562911419845635E-5, 3.0265902468824876E-5);
const vec3 MIE_CONST = vec3(1.8399918514433978E14, 2.7798023919660528E14, 4.0790479543861094E14);
const float CUTOFF = 1.6110731556870734;
const float STEEP = 1.5;
const float EE = 1000.0;
const float RAY_ZEN = 8.4E3;
const float MIE_ZEN = 1.25E3;
const float SKY_GAMMA = 0.6897; // 1/1.45 — 출력 압축(채도 유지)

float sunIntensity(float cz) {
  cz = clamp(cz, -1.0, 1.0);
  return EE * max(0.0, 1.0 - exp(-((CUTOFF - acos(cz)) / STEEP)));
}
vec3 totalMie(float T) {
  float c = (0.2 * T) * 10E-18;
  return 0.434 * c * MIE_CONST;
}
float rayleighPhase(float c) { return 0.05968310365946075 * (1.0 + c * c); }
float hgPhase(float c, float g) {
  float g2 = g * g;
  return 0.07957747154594767 * ((1.0 - g2) / pow(1.0 - 2.0 * g * c + g2, 1.5));
}
float airInv(float y) {
  float za = acos(max(0.0, y));
  return 1.0 / (cos(za) + 0.15 * pow(93.885 - degrees(za), -1.253));
}

// 대기 산란 기저색(출력 공간). sunHue: 태양 투과 색조, sunK: 태양 유효 세기(0~1)
vec3 skyBase(vec3 d, vec3 s, out vec3 sunHue, out float sunK) {
  float sunE = sunIntensity(s.y) * uSunI;
  vec3 betaR = TOTAL_RAYLEIGH * uRayleigh;
  vec3 betaM = totalMie(uTurb) * uMieK;
  float inv = airInv(d.y);
  vec3 Fex = exp(-(betaR * (RAY_ZEN * inv) + betaM * (MIE_ZEN * inv)));
  float cosT = dot(d, s);
  vec3 betaT = betaR * rayleighPhase(cosT * 0.5 + 0.5) + betaM * hgPhase(cosT, uMieG);
  vec3 ratio = betaT / (betaR + betaM);
  vec3 Lin = pow(sunE * ratio * (1.0 - Fex), vec3(1.5));
  Lin *= mix(vec3(1.0), pow(sunE * ratio * Fex, vec3(0.5)), clamp(pow(1.0 - s.y, 5.0), 0.0, 1.0));
  vec3 L0 = vec3(0.1) * Fex;
  vec3 tex = (Lin + L0) * 0.04 + vec3(0.0, 0.0003, 0.00075);
  vec3 col = pow(tex, vec3(SKY_GAMMA));
  // 태양 투과색
  float sInv = airInv(s.y);
  vec3 Ts = exp(-(betaR * (RAY_ZEN * sInv) + betaM * (MIE_ZEN * sInv)));
  sunHue = Ts / max(max(Ts.r, Ts.g), max(Ts.b, 1e-4));
  sunK = clamp(sunE / 90.0, 0.0, 1.0);
  return col;
}

// 화면 공간 디더(interleaved gradient noise): 8bit 노이즈 텍스처의 양자화 계단을 1px 잡음으로 흩뜨림(16F 텍스처면 uDither=0)
float ign(vec2 p) { return fract(52.9829189 * fract(0.06711056 * p.x + 0.00583715 * p.y)); }

// 노이즈 샘플: 텍셀 보간 가중치를 smoothstep으로 — 바이리니어의 마름모 능선(확대 시 계단·물결)이 사라져 C1 연속.
// LOD는 원래 uv의 미분으로 고정(보정 uv의 불연속 미분이 밉 레벨을 흔들지 않게)
vec4 tnoise(vec2 uv) {
  vec2 p = uv * uNoiseRes + 0.5;
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 uv2 = (floor(p) + f - 0.5) / uNoiseRes;
  return textureGrad(uNoise, uv2, dFdx(uv), dFdy(uv));
}

// 텍스처 fbm (5옥타브)
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    v += a * tnoise(p).r;
    p = m * p * 2.03 + vec2(0.17, 0.31);
    a *= 0.5;
  }
  return v;
}
float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 3; i++) {
    v += a * tnoise(p).g;
    p = m * p * 2.11 + vec2(0.23, 0.13);
    a *= 0.5;
  }
  return v;
}

// 적운 밀도: 도메인 워프 + 빌로우(꽃양배추) 형태.
// 반환 x = 덮임(0~1, 샤프한 가장자리), y = 두꺼운 중심부(0~1), z = 상단 높이장(0~1, 돌기 포함 — 태양쪽 구배로 덩어리 음영)
vec3 cumulus(vec2 p, float cov) {
  vec2 w = vec2(tnoise(p * 0.31 + vec2(0.13, 0.71)).a, tnoise(p * 0.31 + vec2(0.61, 0.27)).a) - 0.5;
  // 큰 스케일 군집 마스크: 구름 무리와 맑은 하늘 구역이 번갈아 나타남
  float cluster = tnoise(p * 0.09 + vec2(0.37, 0.53)).a;
  float covL = clamp(cov * (0.25 + 1.5 * cluster), 0.0, 1.0);
  float n = fbm(p + w * 0.45);
  // fbm 분포(≈0.5±0.15)를 0..1로 펼친 뒤 덮임률로 임계값 결정
  float nn = clamp((n - 0.5) * 2.6 + 0.5, 0.0, 1.0);
  // 빌로우: 둥근 돌기(적운 상단의 뭉게 덩어리) — 부드러운 펄린 2단(릿지형은 줄무늬가 생겨 피함)
  float b1 = tnoise(p * 1.25 + w * 0.3 + vec2(0.4, 0.8)).g;
  float b2 = tnoise(p * 2.7 - w * 0.2 + vec2(0.7, 0.2)).r;
  // 고주파 침식: 가장자리를 너덜너덜하게
  float det = tnoise(p * 2.6 + w).b * 0.65 + tnoise(p * 6.1 - w).b * 0.35;
  // 디더(8bit 텍스처일 때만): 임계 샤프닝이 텍셀 계단을 증폭하지 않도록(같은 픽셀의 차분 샘플에는 동일 값 → 법선 계산에 영향 없음)
  nn = clamp(nn + (b1 - 0.5) * 0.16 - (det - 0.5) * 0.18 + (ign(gl_FragCoord.xy) - 0.5) * uDither, 0.0, 1.0);
  float th = 1.0 - covL * 0.92;
  // 임계 샤프닝: 좁은 전이폭 → 덩어리 윤곽이 또렷. 중심부는 넓게 → 두께(음영)용
  float d = smoothstep(th, min(1.0, th + 0.16), nn);
  float core = smoothstep(th + 0.02, min(1.0, th + 0.13), nn);
  // 상단 높이장: 임계 위 여유(fbm의 부드러운 기복) × 둥근 돌기 → 구름 내부에도 연속적인 명암 구조
  float hgt = clamp((nn - th) / max(1.0 - th, 0.25), 0.0, 1.0) * (0.5 + 0.35 * b1 + 0.15 * b2);
  return vec3(d, core, hgt);
}
// 권운(상층 얇은 줄무늬): 바람 방향으로 늘어진 이방성 좌표 + 릿지 노이즈로 실 가닥 느낌
float cirrus(vec2 p, float cov) {
  vec2 q = vec2(p.x * 0.42, p.y * 1.15);
  float n1 = fbm3(q);
  float rg = 1.0 - abs(2.0 * tnoise(q * vec2(1.3, 2.4) + vec2(3.3, 1.7)).g - 1.0);
  float n = n1 * 0.78 + rg * 0.30 * smoothstep(0.35, 0.6, n1) + (ign(gl_FragCoord.xy) - 0.5) * uDither * 0.8;
  float th = mix(0.74, 0.44, cov);
  return smoothstep(th, th + 0.26, n) * (0.75 + 0.25 * rg);
}

// 권운(얇은 층) 음영 — lit: 태양쪽 밀도 구배(0.5 중립)
vec3 cloudShade(vec3 sky, vec3 sunHue, float sunK, float dens, float lit, float mu, float dark) {
  float lum = dot(sky, vec3(0.299, 0.587, 0.114));
  // 그늘: 하늘빛 주변광(약간 탈채도·한색) — 두꺼울수록 어둡다
  vec3 ambient = mix(sky, vec3(lum) * vec3(0.86, 0.9, 1.06), 0.4) * (1.1 - 0.5 * dark);
  vec3 shade = ambient * (0.72 - 0.5 * dens);
  // 폭풍운은 중성~한색으로
  vec3 litHue = mix(sunHue, vec3(0.9, 0.93, 1.0), dark);
  vec3 sunLit = litHue * uCloudBright * mix(0.22, 1.0, sunK) * (1.0 - dark * 0.85);
  float litK = smoothstep(0.15, 0.95, lit) * (0.35 + 0.65 * (1.0 - dens * 0.6));
  vec3 c = mix(shade, sunLit, litK);
  // 얇은 가장자리 투과광(파우더 효과)
  c += sunLit * pow(1.0 - dens, 2.0) * dens * 0.9;
  // 실버 라이닝(역광 얇은 가장자리)
  c += sunHue * pow(max(mu, 0.0), 10.0) * (1.0 - dens) * 0.85 * sunK * (1.0 - dark);
  // 달빛 라이닝(밤): 달 근처의 얇은 구름이 은빛으로 밝아짐
  c += vec3(0.78, 0.85, 1.0) * pow(max(mu, 0.0), 8.0) * (1.0 - dens * 0.6) * 0.45 * uMoon;
  return c;
}

// 적운 음영 — sky: 그 픽셀의 하늘색, zen: 천정색(주변광 기준), dens: 덮임, thick: 중심부 두께,
// ndl: 상단 높이장 의사 법선·태양 내적(돌기 음영), edgeS: 태양쪽 밀도 감소율(>0 태양을 향한 가장자리, <0 반대편), sunY: 태양 고도
vec3 cumulusShade(vec3 sky, vec3 zen, vec3 sunHue, float sunK, float dens, float thick, float ndl, float edgeS, float mu, float dark, float sunY) {
  // 주변광: 천정 하늘빛(푸른 기) 위주 + 그 픽셀 하늘색 약간 — 그늘진 면은 한색 회청
  vec3 ambient = mix(zen * 1.25, sky, 0.3) * (1.1 - 0.5 * dark);
  float al = dot(ambient, vec3(0.299, 0.587, 0.114));
  ambient = mix(ambient, vec3(al) * vec3(0.9, 0.94, 1.05), 0.35);
  // 태양이 높을수록 시선은 그늘진 평평한 밑면을 보게 됨 → 두꺼운 중심부일수록 어둡게
  float high = smoothstep(0.04, 0.45, sunY);
  vec3 shade = ambient * (0.95 - 0.5 * thick * high - 0.3 * thick * (1.0 - high));
  vec3 litHue = mix(sunHue, vec3(0.9, 0.93, 1.0), dark);
  vec3 sunLit = litHue * uCloudBright * mix(0.25, 1.0, sunK) * (1.0 - dark * 0.85);
  // 저고도 태양: 옆에서 받은 빛이 주황~분홍으로 물듦
  sunLit = mix(sunLit, sunLit * vec3(1.02, 0.8, 0.86) + vec3(0.05, 0.015, 0.04), (1.0 - high) * 0.35 * sunK);
  // 돌기 음영(N·L): 태양을 향한 면은 밝고 반대 면은 그늘 — 연속적인 명암
  float litK = smoothstep(-0.15, 0.85, ndl);
  // 얇은 부분은 전체적으로 투광되어 밝음, 두꺼운 밑면(태양 높을 때)은 어둡게
  litK = mix(litK, max(litK, 0.6), (1.0 - thick) * 0.6);
  litK *= 1.0 - thick * (0.6 * high + 0.1);
  // 저고도 태양: 밑면 전체가 옆·아래에서 빛을 받음(태양 반대편은 조금 덜)
  litK = max(litK, (1.0 - high) * 0.6 * (0.45 + 0.55 * smoothstep(-0.6, 0.3, edgeS)) * sunK);
  vec3 c = mix(shade, sunLit, litK);
  // 태양쪽 가장자리 하이라이트(볕 받는 덩어리 측면)
  c += sunLit * smoothstep(0.05, 0.7, edgeS) * (0.2 + 0.3 * (1.0 - thick));
  // 반대편 가장자리는 조금 더 그늘
  c *= 1.0 - 0.18 * smoothstep(-0.05, -0.7, edgeS) * (0.4 + 0.6 * high);
  // 얇은 가장자리 투과광(파우더 효과)
  c += sunLit * pow(1.0 - dens, 2.0) * dens * 0.7;
  // 실버 라이닝(역광 얇은 가장자리)
  c += sunHue * pow(max(mu, 0.0), 10.0) * (1.0 - thick) * 0.9 * sunK * (1.0 - dark);
  // 달빛 라이닝(밤)
  c += vec3(0.78, 0.85, 1.0) * pow(max(mu, 0.0), 8.0) * (1.0 - thick * 0.7) * 0.4 * uMoon;
  return c;
}

void main() {
  vec3 d = normalize(vDir);
  vec3 s = normalize(uSunDir);
  float y = d.y;
  float mu = dot(d, s);

  vec3 sunHue;
  float sunK;
  vec3 col = skyBase(d, s, sunHue, sunK) * uTint * uExpo;
  // 달빛은 중성~한색
  sunHue = mix(sunHue, vec3(0.78, 0.86, 1.0), uMoon);
  // 저고도 태양의 따뜻한 색조(모델의 녹회색 밴드 보정): 태양 쪽·수평선 근처일수록 강함
  {
    float low = 1.0 - smoothstep(0.08, 0.45, s.y);
    float horizW = exp(-max(y, 0.0) * 4.0);
    float sunW = pow(clamp(mu * 0.5 + 0.5, 0.0, 1.0), 2.0);
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(col, lum * uWarm, uWarmK * low * horizW * (0.18 + 0.82 * sunW * sunW));
  }
  col += uAmb;

  // --- 별/은하수 (구름·헤이즈 아래에 깔림) ---
  if (uStars > 0.001 && y > -0.02) {
    vec3 mwN = normalize(vec3(0.55, 0.62, -0.56));
    vec3 mwT = normalize(cross(mwN, UP));
    vec3 mwB = cross(mwN, mwT);
    float bd = dot(d, mwN);
    // 띠 좌표(등방: 둘 다 라디안 비례) — 이방성 늘림으로 생기던 사선 줄무늬 제거
    vec2 muv = vec2(atan(dot(d, mwB), dot(d, mwT)) * 2.2, bd * 2.2);
    float core = exp(-bd * bd * 34.0);
    // 성운·먼지 띠는 저주파(큰 얼룩), 미세 잔점은 약하게 — 잘게 얼룩진 '노이즈 텍스처' 인상 완화
    float neb = fbm(muv * 0.45 + 3.1);
    float dust = fbm3(muv * 0.7 + 7.7);
    float fine = texture2D(uNoise, muv * 1.6).b;
    float mw = core * (0.25 + 1.1 * neb) * (1.0 - smoothstep(0.44, 0.68, dust) * 0.75) * (0.88 + 0.24 * fine);
    vec3 mwCol = mix(vec3(0.5, 0.6, 0.9), vec3(0.98, 0.86, 0.72), neb * neb);
    col += mwCol * mw * uStars * 0.6 * smoothstep(0.0, 0.16, y);
  }

  // --- 태양/달 원반 ---
  float mup = max(mu, 0.0);
  float glowB = pow(mup, 220.0) * 0.55 + pow(mup, 22.0) * 0.14;
  if (uMoon > 0.5) {
    // 달: 표면 얼룩(바다·크레이터 텍스처) + 위상 음영 + 후광(근접 글로우 + 22° 무리)
    float rad = acos(clamp(uSunSize, -1.0, 1.0));
    vec3 T = normalize(cross(UP, s));
    vec3 B = cross(s, T);
    vec2 luv = vec2(dot(d, T), dot(d, B)) / max(sin(rad), 1e-4);
    float rr = dot(luv, luv);
    float disk = 1.0 - smoothstep(0.9, 1.0, rr);
    if (disk > 0.0) {
      vec2 mtex = texture2D(uMoonTex, luv * 0.5 + 0.5).rg;
      float alb = mtex.r;
      vec3 nrm = vec3(luv, sqrt(max(0.0, 1.0 - rr)));
      // 위상(약간 이지러진 달): 빛 방향 좌상단
      float shade = clamp(dot(nrm, normalize(vec3(-0.5, 0.25, 0.83))), 0.0, 1.0);
      shade = smoothstep(0.0, 0.3, shade) * 0.9 + 0.1;
      // 가장자리 어둡기(림 다크닝)
      shade *= 1.0 - 0.25 * smoothstep(0.55, 1.0, rr);
      // 원반 휘도 ≈ 0.55(선형, 밤 블룸 임계 0.7 아래) — 바다/크레이터 무늬가 블룸에 날아가지 않게
      col += vec3(0.93, 0.94, 1.0) * 0.62 * alb * shade * disk;
    }
    // 근접 글로우 + 넓은 달빛 산란(약하게 — 블룸이 마무리)
    col += vec3(0.75, 0.82, 1.0) * (pow(mup, 700.0) * 0.11 + pow(mup, 90.0) * 0.04 + pow(mup, 12.0) * 0.03 + glowB * 0.03) * uGlow;
    // 22° 무리(halo): 얇고 희미한 고리(권운이 있는 밤하늘)
    float ang = acos(clamp(mu, -1.0, 1.0));
    float halo = exp(-pow((ang - 0.384) / 0.014, 2.0)) * 0.03 + smoothstep(0.42, 0.2, ang) * smoothstep(0.1, 0.25, ang) * 0.007;
    col += vec3(0.7, 0.78, 1.0) * halo * uGlow * uCloudHi * 2.0;
  } else {
    float w = (1.0 - uSunSize) * 0.6;
    float disk = smoothstep(uSunSize - w, uSunSize + w * 0.35, mu);
    float limb = mix(0.55, 1.0, smoothstep(uSunSize - w, 1.0, mu));
    vec3 diskCol = mix(sunHue, vec3(1.0), 0.3) * (1.0 + 1.6 * sunK);
    col += diskCol * disk * limb;
    // 원반 주변 헤이즈: 좁은 aureole + 중간 산란 + 넓은 안개 산란(탁도 비례)
    float hazeW = clamp(uTurb / 2.5, 0.5, 2.5);
    float sunHaze = glowB + pow(mup, 60.0) * 0.1 + pow(mup, 5.0) * 0.045 * hazeW;
    // 수평선 근처의 태양은 헤이즈가 더 넓게 번짐
    sunHaze += pow(mup, 3.0) * 0.06 * (1.0 - smoothstep(0.02, 0.3, s.y)) * hazeW;
    col += mix(sunHue, vec3(1.0), 0.25) * sunHaze * uGlow * (0.35 + 0.65 * sunK);
  }

  // --- 구름 3층(권운 3200m / 중층 적운 1700m / 저층 적운 900m) — 층마다 스크롤 속도·스케일 다름 ---
  if (y > 0.002) {
    // 수평선 부근(≈0~9°)의 평면 투영 저층운은 늘어진 띠로만 보이므로 억제 — 그 띠는 빌보드 스프라이트 구름이 채운다
    float horiz = smoothstep(0.07, 0.26, y);
    // 평면 투영. 분모 상수를 키워 수평선 근처의 극단적 늘어짐(스미어) 완화
    float pj = 1.0 / (y * 0.9 + 0.075);
    // 원거리 구름은 대기 원근으로 그 방향의 하늘색(헤이즈)에 묻힘 — 수평선 근처의 늘어진 띠가 배경에 녹는다
    float aerial = clamp(exp(-y * 9.0) * 0.9, 0.0, 0.9);
    // 상층 권운
    if (uCloudHi > 0.01) {
      vec2 p2 = (d.xz * (3200.0 * pj) + uCamXZ) * 0.00004 + uWind * uTime * 0.0004 + vec2(11.0, 3.0);
      float dens = cirrus(p2, uCloudHi);
      if (dens > 0.001) {
        vec2 toSun = normalize(s.xz + vec2(1e-3, 0.0)) * 0.004;
        float lit = clamp(0.62 + (dens - cirrus(p2 + toSun, uCloudHi)) * 1.5, 0.0, 1.0);
        // 고층운은 덜 붉어진 햇빛을 받음
        vec3 cc = cloudShade(col, mix(sunHue, vec3(1.0, 0.94, 0.85), 0.55), sunK, dens * 0.5, lit, mu, uCloudDark * 0.5);
        cc = mix(cc, col, aerial * 0.6);
        // 수평선 근처의 권운은 늘어진 줄무늬로만 보이므로 억제
        col = mix(col, cc, dens * smoothstep(0.02, 0.22, y) * 0.6);
      }
    }
    // 적운 공통: 천정색(주변광 기준) — 태양 쪽 구배 샘플 방향
    vec3 zenHue;
    float zenK;
    vec3 zenCol = skyBase(UP, s, zenHue, zenK) * uTint * uExpo + uAmb;
    vec2 sunXZ = normalize(s.xz + vec2(1e-3, 0.0));
    // 중층 적운(느림·성김·작은 덩어리)
    if (uCloud > 0.01) {
      float cov = uCloud * 0.7;
      vec2 p1 = (d.xz * (1700.0 * pj) + uCamXZ) * 0.000062 + uWind * uTime * 0.0007 + vec2(5.0, 17.0);
      vec3 cm = cumulus(p1, cov);
      if (cm.x > 0.001) {
        // 상단 높이장의 의사 법선(x/z 차분) → N·L, 태양 방향 밀도 감소율 → 가장자리
        float e = 0.02;
        vec3 cx = cumulus(p1 + vec2(e, 0.0), cov);
        vec3 cz = cumulus(p1 + vec2(0.0, e), cov);
        vec3 N = normalize(vec3(-(cx.z - cm.z) * 0.07, e, -(cz.z - cm.z) * 0.07));
        float ndl = dot(N, s);
        float edgeS = clamp(-((cx.x - cm.x) * sunXZ.x + (cz.x - cm.x) * sunXZ.y) / e * 0.03, -1.0, 1.0);
        vec3 cc = cumulusShade(col, zenCol, mix(sunHue, vec3(1.0, 0.93, 0.85), 0.5), sunK, cm.x, cm.y * 0.8, ndl, edgeS, mu, uCloudDark, s.y);
        cc = mix(cc, col, aerial * 0.85);
        // 중층은 수평선 근처에서 저층과 겹쳐 줄무늬가 어지러워지므로 위쪽 하늘에서만
        col = mix(col, cc, clamp(cm.x * 1.1, 0.0, 1.0) * smoothstep(0.07, 0.34, y));
      }
    }
    // 저층 적운(빠름·큰 덩어리)
    if (uCloud > 0.01) {
      vec2 p1 = (d.xz * (900.0 * pj) + uCamXZ) * 0.00008 + uWind * uTime * 0.0015;
      vec3 cm = cumulus(p1, uCloud);
      if (cm.x > 0.001) {
        float e = 0.02;
        vec3 cx = cumulus(p1 + vec2(e, 0.0), uCloud);
        vec3 cz = cumulus(p1 + vec2(0.0, e), uCloud);
        vec3 N = normalize(vec3(-(cx.z - cm.z) * 0.07, e, -(cz.z - cm.z) * 0.07));
        float ndl = dot(N, s);
        float edgeS = clamp(-((cx.x - cm.x) * sunXZ.x + (cz.x - cm.x) * sunXZ.y) / e * 0.03, -1.0, 1.0);
        vec3 cc = cumulusShade(col, zenCol, mix(sunHue, vec3(1.0, 0.93, 0.82), 0.45), sunK, cm.x, cm.y, ndl, edgeS, mu, uCloudDark, s.y);
        cc = mix(cc, col, aerial);
        float alpha = clamp(cm.x * 1.15, 0.0, 1.0) * horiz;
        col = mix(col, cc, alpha);
      }
    }
  }

  // --- 수평선 헤이즈(안개색과 정합) ---
  float yy = max(y, 0.0);
  float hz = uHazeK * exp(-yy * 22.0) + (1.0 - uHazeK) * exp(-yy * 140.0);
  col = mix(col, uHaze, hz);
  col = mix(col, uHaze * 0.92, smoothstep(0.0, -0.06, y));

  // --- 번개 플래시 ---
  if (uFlash > 0.001) {
    float fl = pow(max(dot(d, uFlashDir), 0.0), 24.0);
    col += uFlash * (vec3(0.72, 0.78, 1.0) * 0.22 + vec3(1.0, 1.0, 1.0) * fl * 2.0);
  }

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------
// 별 셰이더(Points)
// ---------------------------------------------------------------------------
const STAR_VERT = /* glsl */ `
attribute float aSize;
attribute float aPhase;
uniform float uTime;
uniform float uPR;
varying vec3 vColor;
varying float vFade;
void main() {
  vColor = color;
  vec3 d = normalize(position);
  vFade = smoothstep(0.0, 0.12, d.y);
  float tw = 0.72 + 0.28 * sin(uTime * (1.3 + aPhase * 2.4) + aPhase * 19.0);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uPR * tw;
}
`;
const STAR_FRAG = /* glsl */ `
uniform float uOpacity;
varying vec3 vColor;
varying float vFade;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  float a = smoothstep(1.0, 0.1, r);
  a *= a * 1.4;
  gl_FragColor = vec4(vColor * a * uOpacity * vFade, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------
// 비 스트릭 셰이더(LineSegments)
// ---------------------------------------------------------------------------
const RAIN_VERT = /* glsl */ `
attribute vec3 aSeed;
attribute float aEnd;
uniform float uTime;
uniform vec3 uCam;
uniform vec2 uWind;
uniform float uBoxR;
uniform float uBoxH;
uniform float uSpeed;
uniform float uLen;
varying float vA;
void main() {
  float spd = uSpeed * (0.85 + 0.3 * fract(aSeed.x * 7.31 + aSeed.z * 3.17));
  float y = mod(aSeed.y * uBoxH - uTime * spd, uBoxH) + uCam.y - uBoxH * 0.4;
  vec2 xz = mod(aSeed.xz * uBoxR + uBoxR - uCam.xz, 2.0 * uBoxR) - uBoxR + uCam.xz;
  vec3 p = vec3(xz.x, y, xz.y);
  vec3 dir = normalize(vec3(uWind.x * 0.25, -1.0, uWind.y * 0.25));
  p += dir * (aEnd * uLen);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float dist = -mv.z;
  vA = (1.0 - aEnd * 0.75) * smoothstep(1.5, 6.0, dist) * (1.0 - smoothstep(uBoxR * 0.6, uBoxR, dist));
  gl_Position = projectionMatrix * mv;
}
`;
const RAIN_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vA;
void main() {
  gl_FragColor = vec4(uColor, uOpacity * vA);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------
// 빌보드 구름 스프라이트 셰이더(InstancedBufferGeometry, 하늘 돔의 자식 → 카메라 추종)
//  - 원경 수평선 3~12° 고도 띠에 배치. 태양(달) 방향 2톤 라이팅(아틀라스 의사 법선) + 실버라이닝 + 대기 원근/헤이즈
// ---------------------------------------------------------------------------
const CLOUD_VERT = /* glsl */ `
attribute vec4 aPose;  // 방위각, 고도각, 거리, 기울기(rad)
attribute vec4 aTile;  // 아틀라스 uv: u0, v0, du, dv
attribute vec4 aSpr;   // 폭, 높이, 시드(0~1, 덮임 임계), 좌우 반전(0/1)
uniform float uTime;
uniform float uDrift;
uniform float uCover;
varying vec2 vUv;
varying float vA;
varying vec3 vDirW;
varying float vLocalV;
varying float vFlip;
void main() {
  // 아주 느린 드리프트(방위각 회전) — 스프라이트마다 속도 다름
  vFlip = aSpr.w > 0.5 ? -1.0 : 1.0;
  float az = aPose.x + uTime * uDrift * (0.6 + 0.8 * aSpr.z);
  float el = aPose.y;
  vec3 dir = vec3(sin(az) * cos(el), sin(el), cos(az) * cos(el));
  vDirW = dir;
  vec4 mv = modelViewMatrix * vec4(dir * aPose.z, 1.0);
  float c = cos(aPose.w);
  float s = sin(aPose.w);
  vec2 corner = vec2(position.x * aSpr.x, position.y * aSpr.y);
  corner = vec2(corner.x * c - corner.y * s, corner.x * s + corner.y * c);
  mv.xy += corner;
  gl_Position = projectionMatrix * mv;
  vec2 tuv = vec2(aSpr.w > 0.5 ? 1.0 - uv.x : uv.x, uv.y);
  vUv = aTile.xy + tuv * aTile.zw;
  vLocalV = uv.y;
  // 덮임률(uCover)이 시드를 넘으면 나타남 — 프리셋/폭풍 전환 시 부드럽게
  vA = smoothstep(aSpr.z - 0.14, aSpr.z + 0.04, uCover);
}
`;
const CLOUD_FRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec3 uSunDir;
uniform vec3 uSunLit;    // 볕 받는 면 색(출력 공간)
uniform vec3 uAmbient;   // 그늘면 주변광 색
uniform vec3 uRim;       // 실버라이닝 색
uniform vec3 uHaze;
uniform float uHazeK;
uniform float uHigh;     // 태양 고도(0 낮음 ~ 1 높음)
uniform float uSunK;
uniform float uFlash;
varying vec2 vUv;
varying float vA;
varying vec3 vDirW;
varying float vLocalV;
varying float vFlip;
void main() {
  vec4 t = texture2D(uAtlas, vUv);
  float a0 = t.r;
  // 가장자리 감쇠를 완만하게(pow) — 종이 오려낸 실루엣 대신 부드러운 수증기 가장자리
  float a = pow(a0, 1.3) * vA;
  if (a < 0.004) discard;
  float thick = t.a;
  float thin = 1.0 - thick;
  // 높이장 복원(아틀라스: thick = a²(0.25 + 0.6·hgt)) — 낮은 곳이 돌기 사이 골
  float hgt = clamp((thick / max(a0 * a0, 0.05) - 0.25) / 0.6, 0.0, 1.0);
  // 의사 법선(빌보드 공간: x 우, y 상, z 카메라 쪽) · 뷰 공간 태양 방향
  vec3 n = normalize(vec3((t.g * 2.0 - 1.0) * vFlip, t.b * 2.0 - 1.0, 0.7));
  vec3 sv = normalize(mat3(viewMatrix) * uSunDir);
  float ndl = dot(n, sv);
  vec3 dirW = normalize(vDirW);
  float mu = dot(dirW, uSunDir);
  // 역광(태양 쪽 하늘의 구름): 몸통은 실루엣, 얇은 가장자리는 투광·실버라이닝
  float back = smoothstep(0.1, 0.75, mu) * uSunK;
  // 태양 쪽 가장자리: 빌보드 공간에서 태양 방향으로 조금 옮겨 샘플한 알파가 낮으면 볕 받는 가장자리(구름 돔의 태양쪽 측면)
  vec2 sxy = sv.xy;
  float sl = length(sxy);
  sxy = sl > 1e-3 ? sxy / sl : vec2(0.0, 1.0);
  sxy.x *= vFlip;
  float aS = texture2D(uAtlas, vUv + sxy * vec2(0.25, 0.5) * 0.035).r;
  float edgeS = clamp((a0 - aS) * 3.0, 0.0, 1.0) * smoothstep(0.03, 0.3, a0);
  // 2톤: 볕면/그늘면. 얇은 부분은 투광되어 밝고, 두꺼운 밑면은 태양이 높을수록 어둡다
  float litK = smoothstep(-0.35, 0.65, ndl);
  litK = mix(litK, max(litK, 0.6), thin * 0.7);
  float bottom = 1.0 - smoothstep(0.25, 0.7, vLocalV);
  litK *= 1.0 - thick * (0.3 + 0.35 * uHigh) * bottom;
  // 역광이면 두꺼운 몸통은 그늘(실루엣)
  litK *= 1.0 - back * 0.75 * thick;
  vec3 shade = uAmbient * (1.0 - 0.42 * thick * (0.35 + 0.65 * uHigh)) * (1.0 - back * 0.42 * thick);
  vec3 col = mix(shade, uSunLit, litK);
  // 돌기 사이 골·밑면의 차폐 — 내부(알파 높은 곳)만. 가장자리엔 적용하지 않아 어두운 윤곽선이 생기지 않게
  float occ = (1.0 - smoothstep(0.2, 0.9, hgt)) * smoothstep(0.5, 0.9, a0);
  col *= 1.0 - occ * 0.55 * (1.0 - back * 0.4);
  // 역광 실루엣: 두꺼운 몸통은 주변 하늘보다 확실히 어둡게(태양 쪽 하늘이 밝을수록 대비)
  col *= 1.0 - back * 0.22 * thick;
  // 위에서 오는 하늘빛: 돌기 윗면은 밝고 아랫면은 그늘(정면광이라 N·L이 평평할 때도 덩어리감 유지)
  col *= mix(0.8, 1.06, smoothstep(-0.6, 0.6, n.y));
  // 저고도 태양(정면광 구름): 밑면이 옆·아래에서 온 빛을 받아 따뜻하게 물듦
  col = mix(col, uSunLit * 1.05, (1.0 - uHigh) * 0.35 * bottom * thick * uSunK * (1.0 - back));
  // 태양쪽 가장자리 하이라이트(볕 받는 돌기 측면) + 실버라이닝(역광 얇은 가장자리)
  col += uSunLit * edgeS * (0.22 + 0.3 * thin) * uSunK * (1.0 - back * 0.5);
  col += uRim * edgeS * thin * (0.4 + 1.6 * back);
  // 얇은 가장자리 투과광(파우더) — 역광일수록 강함
  col += uSunLit * thin * a0 * (0.1 + 0.22 * back);
  // 넓은 후광: 태양 근처의 구름 전체가 은은히 밝음
  col += uRim * pow(max(mu, 0.0), 7.0) * (1.0 - thick * 0.8) * 0.8 * uSunK;
  // 대기 원근(멀리 있는 구름은 헤이즈에 묻힘) + 수평선 헤이즈(하늘 돔과 동일식)
  float y = max(dirW.y, 0.0);
  float aerial = clamp(exp(-y * 12.0) * 0.6, 0.0, 0.6);
  col = mix(col, uHaze, aerial);
  float hz = uHazeK * exp(-y * 22.0) + (1.0 - uHazeK) * exp(-y * 140.0);
  col = mix(col, uHaze, hz);
  col += uFlash * vec3(0.72, 0.78, 1.0) * 0.22;
  gl_FragColor = vec4(col, a * (1.0 - hz * 0.6));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------
// CPU 측 하늘 모델(셰이더와 동일 수식) — skyColors / 안개색 산출
// ---------------------------------------------------------------------------
const SKY_GAMMA_JS = 1 / 1.45;
const TOTAL_RAYLEIGH = [5.804542996261093e-6, 1.3562911419845635e-5, 3.0265902468824876e-5];
const MIE_CONST = [1.8399918514433978e14, 2.7798023919660528e14, 4.0790479543861094e14];
const _tmpArr = [0, 0, 0];

function sunIntensityJS(cz) {
  cz = THREE.MathUtils.clamp(cz, -1, 1);
  return 1000 * Math.max(0, 1 - Math.exp(-((1.6110731556870734 - Math.acos(cz)) / 1.5)));
}
function airInvJS(y) {
  const za = Math.acos(Math.max(0, y));
  return 1 / (Math.cos(za) + 0.15 * Math.pow(93.885 - THREE.MathUtils.radToDeg(za), -1.253));
}
// out(Color)에 출력공간 색을 기록. 반환: sunK
function skyBaseJS(d, s, P, out, sunHueOut) {
  const sunE = sunIntensityJS(s.y) * P.sunI;
  const mieC = 0.434 * (0.2 * P.turb) * 10e-18 * P.mieK;
  const inv = airInvJS(d.y);
  const sInv = airInvJS(s.y);
  const cosT = d.x * s.x + d.y * s.y + d.z * s.z;
  const rc = cosT * 0.5 + 0.5;
  const rPh = 0.05968310365946075 * (1 + rc * rc);
  const g = P.mieG;
  const g2 = g * g;
  const mPh = 0.07957747154594767 * ((1 - g2) / Math.pow(1 - 2 * g * cosT + g2, 1.5));
  const fade = THREE.MathUtils.clamp(Math.pow(1 - s.y, 5), 0, 1);
  const addc = [0, 0.0003, 0.00075];
  let tmax = 1e-4;
  for (let c = 0; c < 3; c++) {
    const bR = TOTAL_RAYLEIGH[c] * P.rayleigh;
    const bM = MIE_CONST[c] * mieC;
    const Fex = Math.exp(-(bR * 8.4e3 * inv + bM * 1.25e3 * inv));
    const ratio = (bR * rPh + bM * mPh) / (bR + bM);
    let Lin = Math.pow(Math.max(0, sunE * ratio * (1 - Fex)), 1.5);
    Lin *= 1 + (Math.pow(Math.max(0, sunE * ratio * Fex), 0.5) - 1) * fade;
    const tex = (Lin + 0.1 * Fex) * 0.04 + addc[c];
    _tmpArr[c] = Math.pow(Math.max(0, tex), SKY_GAMMA_JS);
    const Ts = Math.exp(-(bR * 8.4e3 * sInv + bM * 1.25e3 * sInv));
    if (sunHueOut) {
      sunHueOut[c] = Ts;
      if (Ts > tmax) tmax = Ts;
    }
  }
  out.setRGB(_tmpArr[0], _tmpArr[1], _tmpArr[2]);
  if (sunHueOut) for (let c = 0; c < 3; c++) sunHueOut[c] /= tmax;
  return THREE.MathUtils.clamp(sunE / 90, 0, 1);
}

// ---------------------------------------------------------------------------
// 간이 섬 폴백(Terrain 로드 실패 시)
// ---------------------------------------------------------------------------
function harmonics(rng, count, fMin, fSpan, ampBase) {
  const h = [];
  for (let i = 0; i < count; i++) h.push({ f: fMin + Math.floor(rng() * fSpan), a: (0.5 + rng() * 0.5) * ampBase, p: rng() * Math.PI * 2 });
  return (ang) => {
    let v = 0;
    for (const c of h) v += c.a * Math.sin(ang * c.f + c.p);
    return v;
  };
}
function sstep(a, b, x) {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
const _c0 = new THREE.Color();
const _c1 = new THREE.Color();
const _c2 = new THREE.Color();

function makeSimpleIsland(spec, index) {
  const { x, z, r, h } = spec;
  const rng = mulberry32(index * 7919 + 1337);
  const radial = Math.max(24, Math.min(48, Math.round(r * 0.22)));
  const rings = 10;
  const depth = 15;
  const radNoise = harmonics(rng, 5, 2, 7, 0.13);
  const ridgeNoise = harmonics(rng, 3, 2, 5, 0.5);
  const vegNoise = harmonics(rng, 4, 1, 8, 0.45);
  const spurN = 2 + Math.floor(rng() * 4);
  const spurPh = rng() * Math.PI * 2;
  const spurAmp = 0.28 + rng() * 0.35;
  const peakOx = (rng() - 0.5) * r * 0.3;
  const peakOz = (rng() - 0.5) * r * 0.3;
  const hh = h * (0.9 + rng() * 0.25);
  const positions = [];
  const colors = [];
  const indices = [];
  for (let j = 0; j <= rings; j++) {
    const u = j / rings;
    const prof = Math.pow(1 - u, 1.35);
    const baseRad = r * (0.1 + 1.02 * prof);
    const y0 = -depth + u * (hh + depth);
    for (let a = 0; a < radial; a++) {
      const ang = (a / radial) * Math.PI * 2;
      const n = radNoise(ang);
      const spur = Math.pow(Math.abs(Math.sin(ang * spurN * 0.5 + spurPh)), 5) * spurAmp;
      const rr = baseRad * (1 + n * (1.0 - 0.45 * u) + spur * (1 - u));
      const vy = y0 + ridgeNoise(ang) * hh * 0.1 * u + (rng() - 0.5) * 1.2;
      positions.push(x + Math.cos(ang) * rr + peakOx * u, vy, z + Math.sin(ang) * rr + peakOz * u);
      const nv = vegNoise(ang);
      _c0.setHex(0x5c544a).lerp(_c1.setHex(0x7a7060), THREE.MathUtils.clamp(0.5 + n * 1.6, 0, 1));
      if (vy < 1.5) {
        _c0.lerp(_c2.setHex(0x322d26), sstep(1.5, -1.5, vy));
      } else {
        const vegAmt = sstep(0.22, 0.42, u) * (1 - sstep(0.9, 1.0, u)) * sstep(0.02, 0.35, nv) * (1 - sstep(0.28, 0.55, spur));
        _c2.setHex(nv > 0.25 ? 0x1e3b25 : 0x2c4f2e);
        _c0.lerp(_c2, THREE.MathUtils.clamp(vegAmt, 0, 1));
      }
      colors.push(_c0.r, _c0.g, _c0.b);
    }
  }
  const apex = positions.length / 3;
  positions.push(x + peakOx, hh * 1.06, z + peakOz);
  _c0.setHex(0x6b635a);
  colors.push(_c0.r, _c0.g, _c0.b);
  for (let j = 0; j < rings; j++) {
    for (let a = 0; a < radial; a++) {
      const a1 = (a + 1) % radial;
      const i00 = j * radial + a;
      const i01 = j * radial + a1;
      const i10 = (j + 1) * radial + a;
      const i11 = (j + 1) * radial + a1;
      indices.push(i00, i10, i11, i00, i11, i01);
    }
  }
  const top = rings * radial;
  for (let a = 0; a < radial; a++) indices.push(top + a, apex, top + ((a + 1) % radial));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// 개발용 오버라이드(URL ?sky=key:value,...) — 프리셋 숫자 키 / storm / flash / noenv. 한 번만 파싱.
let _ovCache;
function _devOverride() {
  if (_ovCache !== undefined) return _ovCache;
  _ovCache = null;
  try {
    if (typeof location === 'undefined') return null;
    const q = new URLSearchParams(location.search).get('sky');
    if (!q) return null;
    const o = {};
    for (const kv of q.split(',')) {
      const [k, v] = kv.split(':');
      if (k && v !== undefined && !Number.isNaN(Number(v))) o[k] = Number(v);
    }
    _ovCache = o;
  } catch (e) {
    _ovCache = null;
  }
  return _ovCache;
}

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------
export class Environment {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this._sunDir = new THREE.Vector3(0.3, 0.6, 0.4).normalize();
    this._sunWorld = new THREE.Vector3();
    this._camPos = new THREE.Vector3(0, 10, 0);
    this._snapped = false;
    this._cur = cloneState(PRESETS.day);
    this._tgt = PRESETS.day;
    this._disposed = false;
    this._t = 0;

    // 날씨
    this._storm = 0;
    this._stormCur = 0;
    this._flash = 0;
    this._flashDir = new THREE.Vector3(0, 0.3, 1).normalize();
    this._nextStrike = 3 + Math.random() * 6;

    // skyColors 캐시
    this._skyColors = { zenith: new THREE.Color(), horizon: new THREE.Color(), sun: new THREE.Color() };
    this._sunHue = [1, 1, 1];
    this._tmpCol = new THREE.Color();
    this._tmpCol2 = new THREE.Color();
    this._tmpDir = new THREE.Vector3();
    this._fogCol = new THREE.Color();

    // --- 하늘 돔 ---
    // 노이즈 텍스처: WebGL2 + 부동소수 색 버퍼 확장이 있으면 16F(양자화 계단 없음), 아니면 8bit + 디더
    let halfOK = false;
    try {
      halfOK = !!(renderer && renderer.isWebGLRenderer && renderer.capabilities?.isWebGL2 && renderer.extensions?.has?.('EXT_color_buffer_float'));
    } catch (e) {
      halfOK = false;
    }
    if (_devOverride()?.noise8) halfOK = false;
    const noise = ensureNoiseTexture(halfOK);
    this.skyUniforms = {
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunI: { value: 1 },
      uTurb: { value: 2.5 },
      uRayleigh: { value: 1.7 },
      uMieK: { value: 0.004 },
      uMieG: { value: 0.76 },
      uExpo: { value: 0.55 },
      uTint: { value: new THREE.Color(1, 1, 1) },
      uAmb: { value: new THREE.Color(0, 0, 0) },
      uWarm: { value: new THREE.Color(1, 1, 1) },
      uWarmK: { value: 0 },
      uHaze: { value: new THREE.Color(0.7, 0.8, 0.9) },
      uHazeK: { value: 0.6 },
      uCloud: { value: 0.4 },
      uCloudHi: { value: 0.3 },
      uCloudDark: { value: 0 },
      uCloudBright: { value: 1 },
      uStars: { value: 0 },
      uMoon: { value: 0 },
      uSunSize: { value: 0.9996 },
      uGlow: { value: 0.5 },
      uFlash: { value: 0 },
      uFlashDir: { value: this._flashDir },
      uTime: { value: 0 },
      uCamXZ: { value: new THREE.Vector2() },
      uWind: { value: new THREE.Vector2(0.62, 0.35) },
      uNoise: { value: noise },
      uNoiseRes: { value: NOISE_RES },
      uDither: { value: noise.userData.halfFloat ? 0.0 : 0.01 },
      uMoonTex: { value: ensureMoonTexture() },
    };
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(SKY_R, 48, 24), this.skyMat);
    this.sky.renderOrder = -100;
    this.sky.frustumCulled = false;
    scene.add(this.sky);
    // 씬 dispose(재질 dispose)와 함께 내부 자원 정리 — 씬 traverse 도중 자식이 제거되지 않도록 마이크로태스크로 지연
    this.skyMat.addEventListener('dispose', () => queueMicrotask(() => this.dispose()));

    // --- 별 ---
    this._buildStars();

    // --- 빌보드 구름(수평선 띠) --- (개발용 ?sky=nosprite:1 로 끔)
    this._buildCloudSprites();
    if (_devOverride()?.nosprite) this.clouds.visible = false;

    // --- 조명 ---
    this.sun = new THREE.DirectionalLight(0xffffff, 1.6);
    this.sun.castShadow = true;
    const sh = this.sun.shadow;
    sh.mapSize.set(2048, 2048);
    sh.camera.left = -250;
    sh.camera.right = 250;
    sh.camera.top = 250;
    sh.camera.bottom = -250;
    sh.camera.near = 20;
    sh.camera.far = 1700;
    sh.bias = -0.00035;
    sh.normalBias = 1.6;
    scene.add(this.sun);
    scene.add(this.sun.target);

    this.hemi = new THREE.HemisphereLight(0xbdd8f5, 0x2f4a63, 0.6);
    scene.add(this.hemi);

    scene.fog = new THREE.Fog(0xc6dcea, 380, 2200);

    // --- 하늘 IBL(PMREM) ---
    this._pmrem = null;
    this._envRT = null;
    this._envScene = null;
    this._envAge = 99;
    if (renderer && renderer.isWebGLRenderer && !_devOverride()?.noenv) {
      try {
        this._pmrem = new THREE.PMREMGenerator(renderer);
        this._envScene = new THREE.Scene();
        this._envSky = new THREE.Mesh(this.sky.geometry, this.skyMat);
        this._envSky.frustumCulled = false;
        this._envScene.add(this._envSky);
      } catch (e) {
        this._pmrem = null;
      }
    }

    // --- 비/번개 ---
    this._buildRain();
    this._buildBolt();

    // --- 섬 ---
    this.terrain = null;
    this._terrainFailed = false;
    this._islands = [];
    this.islandMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.96, metalness: 0 });

    this._applyState(null, 0, 0);
  }

  // ------------------------------------------------------------------ 빌더
  _buildStars() {
    const n = 2600;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const phase = new Float32Array(n);
    const rng = mulberry32(20260801);
    const mwN = new THREE.Vector3(0.55, 0.62, -0.56).normalize();
    for (let i = 0; i < n; i++) {
      let dx;
      let dy;
      let dz;
      let l;
      do {
        dx = rng() * 2 - 1;
        dy = rng();
        dz = rng() * 2 - 1;
        l = Math.hypot(dx, dy, dz);
      } while (l < 0.2 || l > 1 || dy / l < 0.0);
      dx /= l;
      dy /= l;
      dz /= l;
      // 은하수 띠 근처 밀도 ↑
      const bd = Math.abs(dx * mwN.x + dy * mwN.y + dz * mwN.z);
      if (bd > 0.18 && rng() < 0.45) {
        i--;
        continue;
      }
      const rr = SKY_R - 260;
      pos[i * 3] = dx * rr;
      pos[i * 3 + 1] = dy * rr;
      pos[i * 3 + 2] = dz * rr;
      // 등급 분포: 대부분 어둡고 소수 밝음
      const m = Math.pow(rng(), 3.2);
      const b = 0.35 + m * 2.2;
      size[i] = 1.5 + m * 3.0 + (rng() < 0.03 ? 1.6 : 0);
      phase[i] = rng();
      const temp = rng();
      let cr = 0.86;
      let cg = 0.9;
      let cb = 1.0;
      if (temp > 0.9) { cr = 1.0; cg = 0.82; cb = 0.66; } else if (temp > 0.72) { cr = 1.0; cg = 0.95; cb = 0.85; } else if (temp < 0.12) { cr = 0.72; cg = 0.82; cb = 1.0; }
      col[i * 3] = b * cr;
      col[i * 3 + 1] = b * cg;
      col[i * 3 + 2] = b * cb;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    this.starUniforms = { uTime: { value: 0 }, uPR: { value: 1 }, uOpacity: { value: 0 } };
    this.starMat = new THREE.ShaderMaterial({
      uniforms: this.starUniforms,
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.stars = new THREE.Points(g, this.starMat);
    this.stars.renderOrder = -99;
    this.stars.frustumCulled = false;
    this.stars.visible = false;
    this.sky.add(this.stars);
  }

  // 빌보드 구름 스프라이트 40개: 군집 5~6개 + 흩어진 낱개. 원경 3~12° 고도 띠, 거리 3900~4150(원경 산 링 바깥 → 산 뒤로 가려짐)
  _buildCloudSprites() {
    const N = 48;
    const rng = mulberry32(60101);
    const D0 = 3900;
    const items = [];
    const nClusters = 5 + Math.floor(rng() * 2);
    const centers = [];
    for (let c = 0; c < nClusters; c++) centers.push({ az: (c + rng() * 0.8) / nClusters * Math.PI * 2, spread: c % 2 === 0 ? 0.05 + rng() * 0.07 : 0.16 + rng() * 0.22, seed: rng() });
    for (let i = 0; i < N; i++) {
      const cl = i < N * 0.8 ? centers[i % nClusters] : null;
      const az = cl ? cl.az + (rng() - 0.5) * 2 * cl.spread : rng() * Math.PI * 2;
      const dist = D0 + rng() * 250;
      // 크기: 군집 중심부는 크게, 낱개는 작게
      const big = (cl ? 1 : 0.7) * (rng() < 0.15 ? 1.5 : 1);
      const w = (420 + rng() * 640) * big;
      const h = w * (0.32 + rng() * 0.2);
      // 밑면 고도(≈ 2.4~5.4°) — 적운 밑면은 대체로 같은 높이. 일부는 더 높은 작은 조각
      const hiPiece = rng() < 0.2;
      const bottomY = dist * Math.tan(THREE.MathUtils.degToRad(hiPiece ? 5.5 + rng() * 2.5 : 2.0 + rng() * 3.6));
      const el = Math.atan2(bottomY + h * 0.5, dist);
      const tilt = (rng() - 0.5) * 0.06;
      const seed = cl ? THREE.MathUtils.clamp(cl.seed * 0.65 + rng() * 0.35, 0.04, 1) : 0.05 + rng() * 0.95;
      const tile = Math.floor(rng() * CLOUD_COLS * CLOUD_ROWS);
      items.push({ az, el, dist, tilt, w, h, seed, flip: rng() < 0.5 ? 1 : 0, tile });
    }
    // 뒤→앞(먼 것 먼저) — 카메라가 항상 중심이므로 정렬이 고정
    items.sort((a, b) => b.dist - a.dist);
    const pose = new Float32Array(N * 4);
    const tileA = new Float32Array(N * 4);
    const spr = new Float32Array(N * 4);
    items.forEach((it, i) => {
      pose[i * 4] = it.az;
      pose[i * 4 + 1] = it.el;
      pose[i * 4 + 2] = it.dist;
      pose[i * 4 + 3] = it.tilt;
      const tx = it.tile % CLOUD_COLS;
      const ty = Math.floor(it.tile / CLOUD_COLS);
      tileA[i * 4] = tx / CLOUD_COLS;
      tileA[i * 4 + 1] = ty / CLOUD_ROWS;
      tileA[i * 4 + 2] = 1 / CLOUD_COLS;
      tileA[i * 4 + 3] = 1 / CLOUD_ROWS;
      spr[i * 4] = it.w;
      spr[i * 4 + 1] = it.h;
      spr[i * 4 + 2] = it.seed;
      spr[i * 4 + 3] = it.flip;
    });
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.attributes.position);
    g.setAttribute('uv', base.attributes.uv);
    g.setAttribute('aPose', new THREE.InstancedBufferAttribute(pose, 4));
    g.setAttribute('aTile', new THREE.InstancedBufferAttribute(tileA, 4));
    g.setAttribute('aSpr', new THREE.InstancedBufferAttribute(spr, 4));
    g.instanceCount = N;
    this._cloudBaseGeo = base;
    this.cloudUniforms = {
      uAtlas: { value: ensureCloudAtlas() },
      uSunDir: { value: this._sunDir },
      uSunLit: { value: new THREE.Color(1, 1, 1) },
      uAmbient: { value: new THREE.Color(0.5, 0.55, 0.65) },
      uRim: { value: new THREE.Color(1, 1, 1) },
      uHaze: { value: this.skyUniforms.uHaze.value },
      uHazeK: { value: 0.6 },
      uHigh: { value: 1 },
      uSunK: { value: 1 },
      uFlash: { value: 0 },
      uTime: { value: 0 },
      uDrift: { value: 0.0006 },
      uCover: { value: 0.5 },
    };
    this.cloudMat = new THREE.ShaderMaterial({
      uniforms: this.cloudUniforms,
      vertexShader: CLOUD_VERT,
      fragmentShader: CLOUD_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.clouds = new THREE.Mesh(g, this.cloudMat);
    this.clouds.renderOrder = -90;
    this.clouds.frustumCulled = false;
    this.sky.add(this.clouds);
  }

  _buildRain() {
    const n = 3200;
    const seed = new Float32Array(n * 2 * 3);
    const end = new Float32Array(n * 2);
    const rng = mulberry32(777);
    for (let i = 0; i < n; i++) {
      const sx = rng() * 2 - 1;
      const sy = rng();
      const sz = rng() * 2 - 1;
      for (let k = 0; k < 2; k++) {
        const v = i * 2 + k;
        seed[v * 3] = sx;
        seed[v * 3 + 1] = sy;
        seed[v * 3 + 2] = sz;
        end[v] = k;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.rainUniforms = {
      uTime: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uWind: { value: new THREE.Vector2(0.62, 0.35) },
      uBoxR: { value: 90 },
      uBoxH: { value: 70 },
      uSpeed: { value: 26 },
      uLen: { value: 1.6 },
      uColor: { value: new THREE.Color(0.72, 0.78, 0.86) },
      uOpacity: { value: 0 },
    };
    this.rainMat = new THREE.ShaderMaterial({
      uniforms: this.rainUniforms,
      vertexShader: RAIN_VERT,
      fragmentShader: RAIN_FRAG,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    this.rain = new THREE.LineSegments(g, this.rainMat);
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.rain.renderOrder = 50;
    this.scene.add(this.rain);
  }

  _buildBolt() {
    const segs = 64;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(segs * 2 * 3), 3));
    this.boltMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(0.85, 0.9, 1.0),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.bolt = new THREE.LineSegments(g, this.boltMat);
    this.bolt.frustumCulled = false;
    this.bolt.visible = false;
    this.bolt.renderOrder = 51;
    this._boltSegs = segs;
    this.scene.add(this.bolt);
  }

  // 번개 볼트 지오메트리 생성(카메라 주변 먼 곳, 임의 방위)
  _strike() {
    const cam = this._camPos;
    const ang = Math.random() * Math.PI * 2;
    const dist = 500 + Math.random() * 700;
    const x0 = cam.x + Math.sin(ang) * dist;
    const z0 = cam.z + Math.cos(ang) * dist;
    this._flashDir.set(x0 - cam.x, 260, z0 - cam.z).normalize();
    const arr = this.bolt.geometry.attributes.position.array;
    let vi = 0;
    const put = (x, y, z) => { arr[vi++] = x; arr[vi++] = y; arr[vi++] = z; };
    const walk = (x, y, z, targetY, count, jitter) => {
      let px = x;
      let py = y;
      let pz = z;
      const dy = (py - targetY) / count;
      for (let i = 0; i < count && vi + 6 <= arr.length; i++) {
        const nx = px + (Math.random() - 0.5) * jitter;
        const ny = py - dy * (0.6 + Math.random() * 0.8);
        const nz = pz + (Math.random() - 0.5) * jitter;
        put(px, py, pz);
        put(nx, ny, nz);
        px = nx;
        py = ny;
        pz = nz;
      }
      return [px, py, pz];
    };
    const [bx, by, bz] = walk(x0, 620, z0, 0, 40, 34);
    // 가지 2개
    walk(x0 + (Math.random() - 0.5) * 60, 480, z0 + (Math.random() - 0.5) * 60, 260, 12, 26);
    walk(bx, by + 200, bz, by + 60, 12, 30);
    while (vi < arr.length) arr[vi++] = 0;
    this.bolt.geometry.attributes.position.needsUpdate = true;
    this.bolt.visible = true;
    this._flash = 1;
    this._flashDecay = 0;
  }

  // ------------------------------------------------------------------ API
  get sunDirection() {
    return this._sunDir;
  }

  // 카메라 기준 먼 곳의 태양 월드 위치(갓레이 화면 좌표용)
  get sunWorldPosition() {
    return this._sunWorld;
  }

  // { zenith, horizon, sun } — 출력공간(톤매핑 전 선형) 색. ocean.setSky가 읽음
  get skyColors() {
    return this._skyColors;
  }

  get stormLevel() {
    return this._storm;
  }

  setPreset(name) {
    let p = PRESETS[name] ?? PRESETS.day;
    // 개발용 오버라이드: ?sky=key:value,key:value (숫자 키만)
    const ov = _devOverride();
    if (ov) {
      p = { ...p };
      for (const k in ov) if (NUM_KEYS.includes(k)) p[k] = ov[k];
    }
    this._tgt = p;
    if (!this._snapped) {
      this._snapped = true;
      this._cur = cloneState(p);
      this._envAge = 99;
      this._applyState(null, 0, 0);
    }
  }

  // 날씨: storm 0~1. 0.4 이상이면 비 + 번개
  setWeather(opts = {}) {
    const ov = _devOverride();
    if (ov && typeof ov.storm === 'number') opts = { ...opts, storm: ov.storm };
    if (typeof opts.storm === 'number') {
      this._storm = THREE.MathUtils.clamp(opts.storm, 0, 1);
      if (opts.snap) this._stormCur = this._storm; // 미션 진입 직후에는 램프 없이 즉시 적용
    }
    if (opts.wind && typeof opts.wind.x === 'number') {
      this.skyUniforms.uWind.value.set(opts.wind.x, opts.wind.z ?? opts.wind.y ?? 0).normalize();
      this.rainUniforms.uWind.value.copy(this.skyUniforms.uWind.value);
    }
  }

  // 섬 → Terrain(terrain.js)에 위임. 생성/빌드 실패 시 간이 섬으로 폴백
  addIslands(list) {
    if (!list || !list.length) return;
    const specs = list.map((it) => ({ x: it.x, z: it.z, r: it.r, h: it.h }));
    if (!this._terrainFailed) {
      try {
        if (!this.terrain) this.terrain = new Terrain(this.scene, { seed: 1592 });
        this.terrain.build(specs);
        return;
      } catch (e) {
        console.warn('[environment] Terrain 실패 — 간이 섬으로 폴백:', e);
        this._terrainFailed = true;
        try { this.terrain?.dispose?.(); } catch (e2) { /* 무시 */ }
        this.terrain = null;
      }
    }
    this._addSimpleIslands(specs);
  }

  _addSimpleIslands(list) {
    const geos = list.map((it, i) => makeSimpleIsland(it, i));
    for (const g of geos) {
      const mesh = new THREE.Mesh(g, this.islandMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      this._islands.push(mesh);
    }
  }

  // 지형 높이(있으면) — 충돌 등 보조용
  heightAt(x, z) {
    return this.terrain?.heightAt?.(x, z) ?? -Infinity;
  }

  update(t, dt, cameraPos) {
    dt = dt || 0.016;
    this._t = t;
    const k = 1 - Math.exp(-dt * 2.2);
    const cur = this._cur;
    const tgt = this._tgt;
    let moved = 0;
    for (const key of COLOR_KEYS) {
      const c = cur[key];
      const g = tgt[key];
      moved += Math.abs(c.r - g.r) + Math.abs(c.g - g.g) + Math.abs(c.b - g.b);
      c.lerp(g, k);
    }
    for (const key of NUM_KEYS) {
      const d = tgt[key] - cur[key];
      moved += Math.abs(d) * (key === 'fogNear' || key === 'fogFar' ? 0.001 : 1);
      cur[key] += d * k;
    }
    this._stormCur += (this._storm - this._stormCur) * (1 - Math.exp(-dt * 0.8));

    // 번개 스케줄
    if (this._stormCur > 0.4) {
      this._nextStrike -= dt;
      if (this._nextStrike <= 0) {
        this._strike();
        this._nextStrike = 3 + Math.random() * 9 * (1.4 - this._stormCur);
      }
    }
    // 개발용: ?sky=flash:1 → 번개 상시 표시
    const ovF = _devOverride()?.flash;
    if (ovF) {
      if (!this.bolt.visible) this._strike();
      this._flash = ovF;
      this._flashDecay = 0;
    } else if (this._flash > 0) {
      this._flashDecay += dt;
      // 이중 플리커: 급감 + 0.12s 뒤 재점등
      const f1 = Math.exp(-this._flashDecay * 14);
      const f2 = this._flashDecay > 0.1 ? Math.exp(-(this._flashDecay - 0.1) * 10) * 0.6 : 0;
      this._flash = Math.max(f1, f2);
      if (this._flashDecay > 0.6) {
        this._flash = 0;
        this.bolt.visible = false;
      }
    }

    this._applyState(cameraPos, t, moved);
  }

  _applyState(cameraPos, t, moved) {
    const s = this._cur;
    const ce = Math.cos(s.elev);
    this._sunDir.set(ce * Math.sin(s.azim), Math.sin(s.elev), ce * Math.cos(s.azim)).normalize();
    if (cameraPos) this._camPos.copy(cameraPos);
    const cam = this._camPos;
    this._sunWorld.copy(this._sunDir).multiplyScalar(SUN_DIST).add(cam);

    const storm = this._stormCur;
    const flash = this._flash;

    // 하늘 유니폼
    const u = this.skyUniforms;
    u.uSunDir.value.copy(this._sunDir);
    u.uSunI.value = s.sunI;
    u.uTurb.value = s.turb + storm * 10;
    u.uRayleigh.value = s.rayleigh;
    u.uMieK.value = s.mieK + storm * 0.01;
    u.uMieG.value = s.mieG;
    u.uExpo.value = s.expo * (1 - storm * 0.25);
    u.uTint.value.copy(s.tint).lerp(_grey, storm * 0.5);
    u.uAmb.value.copy(s.amb);
    u.uWarm.value.copy(s.warm);
    u.uWarmK.value = s.warmK * (1 - storm);
    u.uCloud.value = Math.min(1, s.cloud + storm * 0.7);
    u.uCloudHi.value = Math.min(1, s.cloudHi + storm * 0.4);
    u.uCloudDark.value = Math.min(1, s.cloudDark + storm * 0.7);
    u.uCloudBright.value = s.cloudBright;
    u.uStars.value = s.stars * (1 - storm);
    u.uMoon.value = s.moon;
    u.uSunSize.value = s.sunSize;
    u.uGlow.value = s.glow * (1 - storm * 0.8);
    u.uHazeK.value = Math.min(1, s.hazeK + storm * 0.15);
    u.uFlash.value = flash;
    u.uTime.value = t;
    u.uCamXZ.value.set(cam.x, cam.z);

    // CPU 하늘 모델 → 안개색/skyColors
    const P = { sunI: s.sunI, turb: u.uTurb.value, rayleigh: s.rayleigh, mieK: u.uMieK.value, mieG: s.mieG };
    const sd = this._sunDir;
    const expo = u.uExpo.value;
    const tint = u.uTint.value;
    // 천정
    const zen = this._skyColors.zenith;
    skyBaseJS(_UP, sd, P, zen, this._sunHue);
    zen.multiply(tint).multiplyScalar(expo);
    this._warmJS(zen, _UP, sd, s, u.uWarmK.value);
    zen.add(s.amb);
    // 수평선(태양 기준 ±90°, 180° 방향 평균, y=0.04)
    const hor = this._tmpCol.setRGB(0, 0, 0);
    const az = Math.atan2(sd.x, sd.z);
    for (let i = 0; i < 3; i++) {
      const a = az + Math.PI * 0.5 * (i + 1);
      this._tmpDir.set(Math.sin(a) * 0.999, 0.04, Math.cos(a) * 0.999).normalize();
      skyBaseJS(this._tmpDir, sd, P, this._tmpCol2, null);
      this._tmpCol2.multiply(tint).multiplyScalar(expo);
      this._warmJS(this._tmpCol2, this._tmpDir, sd, s, u.uWarmK.value);
      hor.add(this._tmpCol2);
    }
    hor.multiplyScalar(1 / 3).add(s.amb);
    // 안개색 = 모델 수평선색과 프리셋 안개색의 혼합(폭풍 시 회색으로)
    const fogCol = this._fogCol.copy(hor).lerp(s.fogColor, s.fogMix).lerp(_stormFog, storm * 0.6);
    u.uHaze.value.copy(fogCol);
    const hz = u.uHazeK.value * Math.exp(-0.04 * 22);
    this._skyColors.horizon.copy(hor).lerp(fogCol, hz);
    // 태양색(색조 × 세기)
    const sunK = THREE.MathUtils.clamp(sunIntensityJS(sd.y) * s.sunI / 90, 0, 1);
    // 원반과 같은 비율로 흰색을 섞어 과도한 적색 방지
    this._skyColors.sun.setRGB(this._sunHue[0], this._sunHue[1], this._sunHue[2]).lerp(_white, 0.3).multiplyScalar(0.3 + 0.7 * sunK);

    // 빌보드 구름 유니폼(하늘 셰이더 cumulusShade와 같은 규칙으로 볕면/그늘면 색 산출)
    {
      const cu = this.cloudUniforms;
      const dark = u.uCloudDark.value;
      const high = THREE.MathUtils.smoothstep(sd.y, 0.04, 0.45);
      const moon = s.moon;
      // 볕면 색조: 태양 투과색(밤엔 달빛) → 약간 흰색 쪽 → 폭풍이면 중성
      const lit = this._tmpCol2.setRGB(this._sunHue[0], this._sunHue[1], this._sunHue[2]).lerp(_moonCol, moon);
      cu.uRim.value.copy(lit).multiplyScalar(1 - dark);
      lit.lerp(_warmWhite, 0.45).lerp(_coolWhite, dark);
      lit.multiplyScalar(s.cloudBright * (0.25 + 0.75 * sunK) * (1 - dark * 0.85));
      // 저고도 태양: 옆에서 받은 빛이 주황~분홍으로
      const pk = (1 - high) * 0.35 * sunK;
      lit.r += (lit.r * 1.02 + 0.05 - lit.r) * pk;
      lit.g += (lit.g * 0.8 + 0.015 - lit.g) * pk;
      lit.b += (lit.b * 0.86 + 0.04 - lit.b) * pk;
      cu.uSunLit.value.copy(lit);
      // 그늘면 주변광: 천정색 위주 + 수평선색 약간, 살짝 탈채도·한색
      const amb = cu.uAmbient.value.copy(zen).multiplyScalar(1.25).lerp(hor, 0.55);
      const al = amb.r * 0.299 + amb.g * 0.587 + amb.b * 0.114;
      amb.r += (al * 0.9 - amb.r) * 0.35;
      amb.g += (al * 0.94 - amb.g) * 0.35;
      amb.b += (al * 1.05 - amb.b) * 0.35;
      amb.multiplyScalar(1.1 - 0.5 * dark);
      // 밤: 달빛 산란이 그늘면도 회청색으로 살짝 밝힘(검은 실루엣 방지)
      if (moon > 0) { amb.r += _moonCol.r * 0.05 * moon; amb.g += _moonCol.g * 0.05 * moon; amb.b += _moonCol.b * 0.05 * moon; }
      cu.uHazeK.value = u.uHazeK.value;
      cu.uHigh.value = high;
      cu.uSunK.value = sunK;
      cu.uFlash.value = flash;
      cu.uTime.value = t;
      cu.uCover.value = Math.min(1, u.uCloud.value * 1.3);
      this.clouds.visible = cu.uCover.value > 0.05 && !_devOverride()?.nosprite;
    }

    // 안개
    const fog = this.scene.fog;
    if (fog && fog.isFog) {
      fog.color.copy(fogCol);
      fog.near = s.fogNear * (1 - storm * 0.45);
      fog.far = s.fogFar * (1 - storm * 0.45);
    }

    // 조명
    // 폭풍: 햇빛이 구름에 가려 약해지고 회색으로, 반구광도 탈채도
    this.sun.color.copy(s.lightColor).lerp(_grey, storm * 0.6).lerp(_flashCol, Math.min(1, flash * 0.8));
    this.sun.intensity = s.dirI * (1 - storm * 0.6) + flash * 2.6;
    this.hemi.color.copy(s.hemiSky).lerp(_stormFog, storm * 0.5).lerp(_flashCol, Math.min(1, flash * 0.6));
    this.hemi.groundColor.copy(s.hemiGround);
    this.hemi.intensity = s.hemiI * (1 - storm * 0.2) + flash * 0.5;
    if (this.scene.environmentIntensity !== undefined) this.scene.environmentIntensity = s.envI;

    // 별
    const starOp = s.stars * (1 - storm);
    this.starUniforms.uOpacity.value = starOp;
    this.starUniforms.uTime.value = t;
    this.starUniforms.uPR.value = this.renderer?.getPixelRatio?.() ?? 1;
    this.stars.visible = starOp > 0.003;

    // 비
    const rainAmt = THREE.MathUtils.clamp((storm - 0.4) / 0.5, 0, 1);
    this.rain.visible = rainAmt > 0.01;
    if (this.rain.visible) {
      const ru = this.rainUniforms;
      ru.uTime.value = t;
      ru.uCam.value.copy(cam);
      ru.uOpacity.value = 0.05 + 0.13 * rainAmt;
      ru.uSpeed.value = 22 + 12 * storm;
      ru.uLen.value = 0.9 + 0.8 * storm;
      ru.uColor.value.copy(fogCol).lerp(_white, 0.35).lerp(_flashCol, Math.min(1, flash));
    }
    // 번개 볼트
    if (this.bolt.visible) {
      this.boltMat.opacity = Math.min(1, flash * 1.4);
    }

    if (cameraPos) {
      this.sky.position.copy(cameraPos);
      // 그림자 박스가 카메라를 따라다니되 텍셀 스냅으로 떨림 완화
      const ax = Math.round(cameraPos.x / 4) * 4;
      const az2 = Math.round(cameraPos.z / 4) * 4;
      this.sun.position.set(ax + this._sunDir.x * 650, Math.max(60, this._sunDir.y * 650), az2 + this._sunDir.z * 650);
      this.sun.target.position.set(ax, 0, az2);
    } else {
      this.sun.position.copy(this._sunDir).multiplyScalar(650);
      this.sun.position.y = Math.max(60, this.sun.position.y);
      this.sun.target.position.set(0, 0, 0);
    }

    // 하늘 IBL 갱신(상태가 움직일 때만, 최대 ~1.5초 간격)
    this._envAge += 0.016;
    if (this._pmrem && (this._envAge > 1.5 && (moved > 0.02 || !this._envRT || flash > 0.05)) || (this._pmrem && this._envAge > 12)) {
      this._refreshEnvironment();
    }
  }

  // 셰이더의 따뜻한 색조 보정과 동일(CPU)
  _warmJS(col, d, sd, s, warmK) {
    if (warmK <= 0) return;
    const low = 1 - THREE.MathUtils.smoothstep(sd.y, 0.08, 0.45);
    const horizW = Math.exp(-Math.max(d.y, 0) * 4.0);
    const mu = d.x * sd.x + d.y * sd.y + d.z * sd.z;
    const sunW = Math.pow(THREE.MathUtils.clamp(mu * 0.5 + 0.5, 0, 1), 2);
    const lum = col.r * 0.299 + col.g * 0.587 + col.b * 0.114;
    const k = warmK * low * horizW * (0.18 + 0.82 * sunW * sunW);
    col.r += (lum * s.warm.r - col.r) * k;
    col.g += (lum * s.warm.g - col.g) * k;
    col.b += (lum * s.warm.b - col.b) * k;
  }

  _refreshEnvironment() {
    if (!this._pmrem || this._disposed) return;
    this._envAge = 0;
    try {
      // 구름/별은 그대로 포함(주변광 색에 기여). 태양 원반은 PMREM 블러로 퍼짐
      const rt = this._pmrem.fromScene(this._envScene, 0.04, 1, SKY_R + 200, { size: 64 });
      const old = this._envRT;
      this._envRT = rt;
      this.scene.environment = rt.texture;
      if (old) old.dispose();
    } catch (e) {
      // 컨텍스트 손실 등 — IBL 없이 진행
      this._pmrem = null;
    }
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    if (this.scene && this.scene.environment && this._envRT && this.scene.environment === this._envRT.texture) this.scene.environment = null;
    this._envRT?.dispose();
    this._envRT = null;
    this._pmrem?.dispose();
    this._pmrem = null;
    this.stars?.geometry?.dispose();
    this.starMat?.dispose();
    this.clouds?.geometry?.dispose();
    this._cloudBaseGeo?.dispose();
    this.cloudMat?.dispose();
    this.rain?.geometry?.dispose();
    this.rainMat?.dispose();
    this.bolt?.geometry?.dispose();
    this.boltMat?.dispose();
    this.sky?.geometry?.dispose();
    this.terrain?.dispose?.();
    this.terrain = null;
    for (const m of this._islands) m.geometry?.dispose();
    this._islands.length = 0;
    this.islandMat?.dispose();
  }
}

