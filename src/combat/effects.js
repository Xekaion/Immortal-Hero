import * as THREE from 'three';
import { OCEAN_WAVE_GLSL, MAX_ISLANDS } from '../world/ocean.js';

// ─────────────────────────────────────────────────────────────────────────────
// 이펙트 v2 — 라이팅된 연기, 포구 화염+PointLight, 물기둥, InstancedMesh 목재 파편,
// 화재(불꽃·연기·불씨·라이트), 폭발, 리본 항적 메시 + 선수 물보라, 침몰 기포/소용돌이.
// 외부 API(SPEC 계약)는 그대로: cannonBlast/splash/hitWood/explosion/fireOnShip/
// smokeTrail/wakeFor/ballTrail/update. 추가(선택): setWind(v3), setCamera(cam).
// 색은 전부 선형 공간 값 — 셰이더 끝에서 tonemapping/colorspace 청크로 마무리한다.
// v2.1(2라운드): 항적 리본을 3열 quad strip으로(정점마다 파도 높이 추종) + 거리 비례 들어올림으로
//   파도 메시 관통 톱니 제거, 거품색은 바다 셰이더 foamCol 식을 따르되 블룸 문턱 아래로 클램프.
//   리본 행 나이는 effects 자체 단조 시계(_T)를 쓰고 파도 높이만 바다 시각(uTime)을 쓴다
//   (main.js 디버그 step()과 rAF가 서로 다른 시계로 섞여 들어와도 리본이 흔들리지 않게).
//   포연 부피감(알베도 변주·조명 대비·크기·5~9초 잔류), 물기둥 상향, 화재 가시성 상향.
// v2.2(3라운드):
//   · 항적 리본(5열)·수면 데칼(6×6 세분) 정점을 ocean.js가 export한 OCEAN_WAVE_GLSL(oceanDisplace)로 GPU에서
//     변위 — CPU getHeightAt 샘플을 제거하고 바다 메시와 같은 파형(거리 페이드·섬 감쇠 포함)으로 정합.
//     uniform은 setOcean()/wakeFor()에서 ocean.getWaveUniforms()(uTime/uStorm/uIslands/uIslandCount)를 참조 공유.
//   · 포연 난류: 파티클 프래그먼트에서 노이즈 UV를 시간·시드로 회전시키고 3옥타브 fbm으로 알파를
//     침식(erosion) — '큰 공' 실루엣을 깨고 가장자리가 찢어지며 나이 들수록 흩어진다. 노이즈로 라이팅 요철도.
//     퍼프 스폰도 크기·상승·속도 분산을 키워 여러 포의 연기가 합쳐져도 울퉁불퉁한 연기 둑이 되게 함.
//   · 화재 근접: 불꽃 스프라이트 크기 변주(멱분포) + 빠른 깜빡임(정점) + 상승 왜곡(불꽃 혀 UV 흔들림),
//     화재 PointLight를 카메라 근접순으로 동적 재배정(히스테리시스·페이드인). 카메라는 onBeforeRender로 자동 획득.
//   · 침몰: 선체 윤곽을 따라 도는 거품 소용돌이 + 큰 기포(돔+파열 링+물방울) + 부유 파편(널판·잔해) 강화, 화재선은 증기.
// ─────────────────────────────────────────────────────────────────────────────

const DPR = Math.min(window.devicePixelRatio || 1, 2);
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const _sc = new THREE.Vector3();
const _col = new THREE.Color();
const _col2 = new THREE.Color();
const R = (a) => (Math.random() - 0.5) * a;
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

// ─── 절차 텍스처 (모듈 공유, 전투마다 재사용 — dispose 대상 아님) ───────────────
function mkCanvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}
function radial(g, x, y, r, stops, r0 = 0) {
  const gr = g.createRadialGradient(x, y, r0, x, y, r);
  for (const [o, c] of stops) gr.addColorStop(o, c);
  g.fillStyle = gr;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}
// 원형 마스크: r0(불투명)→r1(투명), 셀 경계에서 알파 0 보장
function maskCircle(g, S, r0, r1) {
  g.globalCompositeOperation = 'destination-in';
  const gr = g.createRadialGradient(S / 2, S / 2, S * r0, S / 2, S / 2, S * r1);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'source-over';
}
function cellCanvas(S, draw) {
  const c = mkCanvas(S);
  const g = c.getContext('2d');
  draw(g, S);
  return c;
}
function atlas2x2(cells, S) {
  const c = mkCanvas(S * 2);
  const g = c.getContext('2d');
  cells.forEach((cc, i) => g.drawImage(cc, (i % 2) * S, Math.floor(i / 2) * S));
  const tex = new THREE.CanvasTexture(c);
  tex.flipY = false; // gl_PointCoord(좌상단 원점)와 이미지 좌표를 일치시킴
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.userData.shared = true;
  return tex;
}
// 타일링 값 노이즈(fbm) — 리본 거품/데칼 노이즈용
function tileNoise(size, oct = 4, seed = 7) {
  const lat = 8;
  let s = seed;
  const rand = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  const grid = new Float32Array(lat * lat * oct);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  const out = new Float32Array(size * size);
  const sm = (t) => t * t * (3 - 2 * t);
  for (let o = 0; o < oct; o++) {
    const freq = lat * (1 << o);
    const amp = 1 / (1 << o);
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * freq;
      const y0 = Math.floor(fy), ty = sm(fy - y0);
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * freq;
        const x0 = Math.floor(fx), tx = sm(fx - x0);
        // 격자값: (x0,y0) mod lat + 옥타브별 해시 오프셋
        const gv = (xx, yy) => grid[o * lat * lat + ((yy * 3 + o * 5) % lat) * lat + ((xx * 7 + o * 11) % lat)];
        const a = gv(x0, y0), b = gv(x0 + 1, y0), c = gv(x0, y0 + 1), d = gv(x0 + 1, y0 + 1);
        out[y * size + x] += amp * ((a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty);
      }
    }
  }
  const norm = 1 / (2 - 1 / (1 << (oct - 1)));
  for (let i = 0; i < out.length; i++) out[i] *= norm;
  return out;
}

let TEX = null;
function ensureTextures() {
  if (TEX) return TEX;
  const white = (a) => `rgba(255,255,255,${a})`;

  // 연기 퍼프 4종(뭉게 구조 + 내부 명암 변주)
  const smokeCells = [];
  for (let k = 0; k < 4; k++) {
    smokeCells.push(cellCanvas(256, (g, S) => {
      const cx = S / 2, cy = S / 2;
      const nP = 11 + Math.floor(Math.random() * 6);
      for (let i = 0; i < nP; i++) {
        const a = Math.random() * Math.PI * 2, d = Math.random() * S * 0.23;
        const px = cx + Math.cos(a) * d, py = cy + Math.sin(a) * d;
        const r = S * (0.13 + Math.random() * 0.17);
        const v = 165 + Math.floor(Math.random() * 90);
        const al = 0.5 + Math.random() * 0.4;
        radial(g, px, py, r, [[0, `rgba(${v},${v},${v},${al})`], [0.45, `rgba(${v},${v},${v},${al * 0.5})`], [1, `rgba(${v},${v},${v},0)`]]);
      }
      radial(g, cx, cy, S * 0.3, [[0, 'rgba(235,235,235,0.5)'], [1, 'rgba(235,235,235,0)']]);
      // 노이즈로 밀도 변주(너덜한 가장자리·구멍)
      const nzS = tileNoise(S, 4, 21 + k * 7);
      const id = g.getImageData(0, 0, S, S);
      for (let i = 0; i < S * S; i++) {
        const n = nzS[i];
        const m = 0.45 + 0.55 * clamp01((n - 0.28) / 0.4);
        id.data[i * 4 + 3] = Math.round(id.data[i * 4 + 3] * m);
      }
      g.putImageData(id, 0, 0);
      maskCircle(g, S, 0.16, 0.47);
    }));
  }

  // 화염 아틀라스: 0 소프트 글로우, 1 스타 섬광, 2 불꽃 혀, 3 불씨 코어
  const fireCells = [
    cellCanvas(128, (g, S) => {
      radial(g, S / 2, S / 2, S * 0.48, [[0, white(1)], [0.22, white(0.8)], [0.55, white(0.25)], [1, white(0)]]);
    }),
    cellCanvas(128, (g, S) => {
      const cx = S / 2, cy = S / 2;
      g.globalCompositeOperation = 'lighter';
      const spikes = [[0, 0.5, 0.11], [Math.PI / 2, 0.5, 0.11], [Math.PI / 4, 0.34, 0.09], [-Math.PI / 4, 0.34, 0.09]];
      for (const [a, len, w] of spikes) {
        g.save();
        g.translate(cx, cy);
        g.rotate(a);
        g.scale(1, w);
        radial(g, 0, 0, S * len, [[0, white(1)], [0.3, white(0.55)], [1, white(0)]]);
        g.restore();
      }
      radial(g, cx, cy, S * 0.22, [[0, white(1)], [0.4, white(0.9)], [1, white(0)]]);
      g.globalCompositeOperation = 'source-over';
      maskCircle(g, S, 0.3, 0.49);
    }),
    cellCanvas(128, (g, S) => {
      // 불꽃 혀: 아래(이미지 하단) 넓고 위로 갈수록 가늘게 — flipY=false라 스프라이트 하단이 밑동
      g.globalCompositeOperation = 'lighter';
      const cx = S / 2;
      for (let i = 0; i < 9; i++) {
        const f = i / 8;
        const y = S * (0.72 - f * 0.55);
        const r = S * (0.26 - f * 0.17) * (0.85 + Math.random() * 0.3);
        const x = cx + R(S * 0.1 * f);
        const al = 0.55 - f * 0.3;
        radial(g, x, y, r, [[0, white(al)], [0.5, white(al * 0.5)], [1, white(0)]]);
      }
      radial(g, cx, S * 0.66, S * 0.2, [[0, white(0.9)], [1, white(0)]]);
      g.globalCompositeOperation = 'source-over';
      maskCircle(g, S, 0.2, 0.49);
    }),
    cellCanvas(128, (g, S) => {
      radial(g, S / 2, S / 2, S * 0.48, [[0, white(1)], [0.15, white(0.95)], [0.32, white(0.35)], [0.6, white(0.08)], [1, white(0)]]);
    }),
  ];

  // 물보라: 부드러운 바탕 + 물방울 알갱이
  const sprayCells = [];
  for (let k = 0; k < 4; k++) {
    sprayCells.push(cellCanvas(128, (g, S) => {
      const cx = S / 2, cy = S / 2;
      radial(g, cx, cy, S * 0.42, [[0, white(0.5)], [0.5, white(0.28)], [1, white(0)]]);
      const nd = 34 + Math.floor(Math.random() * 20);
      for (let i = 0; i < nd; i++) {
        const a = Math.random() * Math.PI * 2, d = Math.pow(Math.random(), 0.7) * S * 0.4;
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
        const r = 2 + Math.random() * 6;
        radial(g, x, y, r, [[0, white(0.55 + Math.random() * 0.4)], [0.5, white(0.35)], [1, white(0)]]);
      }
      maskCircle(g, S, 0.2, 0.48);
    }));
  }

  // 항적 거품 노이즈(타일링)
  const foamN = 256;
  const nz = tileNoise(foamN, 5, 3);
  const nz2 = tileNoise(foamN, 3, 11);
  const fc = mkCanvas(foamN);
  const fg = fc.getContext('2d');
  const img = fg.createImageData(foamN, foamN);
  for (let i = 0; i < foamN * foamN; i++) {
    const n = nz[i] * 0.7 + nz2[i] * 0.3;
    const foam = clamp01((n - 0.42) / 0.33);
    const v = Math.round(255 * (foam * foam * (3 - 2 * foam) * 0.85 + n * 0.15));
    img.data[i * 4] = v; img.data[i * 4 + 1] = Math.round(255 * n); img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
  }
  fg.putImageData(img, 0, 0);
  const foam = new THREE.CanvasTexture(fc);
  foam.wrapS = foam.wrapT = THREE.RepeatWrapping;
  foam.userData.shared = true;

  // 수면 데칼 아틀라스: 0 링, 1 거품 패치, 2 소용돌이, 3 얇은 충격 링
  const decalNoise = tileNoise(256, 4, 5);
  const speckle = (g, S, n, rmax) => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.random() * S * 0.46;
      radial(g, S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, rmax * (0.4 + Math.random() * 0.6), [[0, 'rgba(0,0,0,0.5)'], [1, 'rgba(0,0,0,0)']]);
    }
  };
  const decalCells = [
    cellCanvas(256, (g, S) => {
      radial(g, S / 2, S / 2, S * 0.5, [[0.55, white(0)], [0.72, white(0.65)], [0.84, white(1)], [1, white(0)]]);
      g.globalCompositeOperation = 'destination-out';
      speckle(g, S, 26, 14);
      g.globalCompositeOperation = 'source-over';
    }),
    cellCanvas(256, (g, S) => {
      const cx = S / 2, cy = S / 2;
      for (let i = 0; i < 12; i++) {
        const a = Math.random() * Math.PI * 2, d = Math.random() * S * 0.22;
        const r = S * (0.13 + Math.random() * 0.15);
        radial(g, cx + Math.cos(a) * d, cy + Math.sin(a) * d, r, [[0, white(0.7)], [0.5, white(0.35)], [1, white(0)]]);
      }
      // 노이즈로 구멍
      const id = g.getImageData(0, 0, S, S);
      for (let i = 0; i < S * S; i++) {
        const n = decalNoise[i];
        id.data[i * 4 + 3] = Math.round(id.data[i * 4 + 3] * clamp01((n - 0.3) / 0.35));
      }
      g.putImageData(id, 0, 0);
      maskCircle(g, S, 0.15, 0.48);
    }),
    cellCanvas(256, (g, S) => {
      const cx = S / 2, cy = S / 2;
      for (let arm = 0; arm < 2; arm++) {
        for (let k = 0; k < 90; k++) {
          const th = k * 0.09 + arm * Math.PI;
          const rr = S * (0.04 + k * 0.0048);
          const fade = 1 - k / 90;
          radial(g, cx + Math.cos(th) * rr, cy + Math.sin(th) * rr, 5 + k * 0.12, [[0, white(0.55 * fade + 0.15)], [1, white(0)]]);
        }
      }
      maskCircle(g, S, 0.2, 0.48);
    }),
    cellCanvas(256, (g, S) => {
      radial(g, S / 2, S / 2, S * 0.5, [[0.74, white(0)], [0.84, white(1)], [0.94, white(0)]]);
      g.globalCompositeOperation = 'destination-out';
      speckle(g, S, 20, 10);
      g.globalCompositeOperation = 'source-over';
    }),
  ];

  TEX = {
    smoke: atlas2x2(smokeCells, 256),
    fire: atlas2x2(fireCells, 128),
    spray: atlas2x2(sprayCells, 128),
    decal: atlas2x2(decalCells, 256),
    foam,
  };
  return TEX;
}

// 공유 지오메트리
let SHARED_GEO = null;
function ensureGeo() {
  if (SHARED_GEO) return SHARED_GEO;
  const chip = new THREE.BoxGeometry(1, 0.28, 0.14);
  chip.userData.shared = true;
  const quad = new THREE.PlaneGeometry(2, 2);
  quad.rotateX(-Math.PI / 2);
  quad.userData.shared = true;
  SHARED_GEO = { chip, quad };
  return SHARED_GEO;
}

// ─── 셰이더 ──────────────────────────────────────────────────────────────────
// OCEAN_WAVE_GLSL 이 요구하는 uniform 기본값(바다가 바인딩되면 ocean.getWaveUniforms() 참조로 교체된다)
function makeWaveUniforms() {
  return {
    uTime: { value: 0 },
    uStorm: { value: 0 },
    uIslands: { value: Array.from({ length: MAX_ISLANDS }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uIslandCount: { value: 0 },
  };
}
const FOG_GLSL = /* glsl */ `
uniform vec3 fogColor;
uniform float fogNear;
uniform float fogFar;
`;
const LIGHT_UNIFORMS_GLSL = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbSky;
uniform vec3 uAmbGround;
`;

const P_VERT = /* glsl */ `
attribute float aFrac;
attribute vec2 aSize;
attribute vec3 aCol0;
attribute vec3 aCol1;
attribute float aAlpha;
attribute vec2 aRot;
attribute float aCell;
attribute float aLit;
uniform float uScale;
uniform float uTime;
uniform float uFlick;   // 화재 풀: 빠른 크기·알파 깜빡임 세기(0이면 없음)
uniform vec3 uSunDir;
uniform vec4 uPL[6];   // xyz 위치, w 세기(0이면 비활성)
uniform vec3 uPLc[6];  // 색
varying vec3 vPL;
varying vec3 vCol;
varying float vAlpha;
varying float vRot;
varying float vCell;
varying float vLit;
varying vec3 vL;
varying float vDist;
varying float vFrac;
varying float vSeed;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float f = aFrac;
  vFrac = f;
  vCol = mix(aCol0, aCol1, f);
  float fin = smoothstep(0.0, 0.03, f);
  float fout = 1.0 - smoothstep(0.42, 1.0, f);
  float dist = max(1.0, -mv.z);
  vDist = dist;
  // 카메라 코앞의 거대 스프라이트는 화면을 덮으므로 근접 페이드
  vAlpha = aAlpha * fin * fout * smoothstep(3.0, 14.0, dist);
  vRot = aRot.x + aRot.y * f;
  vCell = aCell;
  vLit = aLit;
  // 파티클 시드(초기 회전각을 재활용 — 0~2π 균일 난수; upright 파티클은 ±0.125 → 별도 해시로 흩뜨림)
  float seed = aRot.x + fract(sin(aRot.x * 91.7 + aSize.x * 13.1 + aSize.y * 7.7 + aAlpha * 3.1) * 43758.5453) * 6.2831;
  vSeed = seed;
  // 화재 깜빡임: 두 주파수 합(파티클마다 위상 다름) — 크기와 알파가 함께 흔들려 '살아있는' 불꽃
  float flick = 1.0;
  if (uFlick > 0.0) {
    flick = 1.0 + uFlick * (0.16 * sin(uTime * 23.0 + seed * 7.1) + 0.09 * sin(uTime * 41.0 + seed * 3.3));
    vAlpha *= 0.86 + 0.14 * flick;
  }
  vL = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
  // 포인트라이트(포구 섬광·화재·폭발)가 연기/물보라를 비추는 근사 — 파티클 중심에서 계산
  vec3 pl = vec3(0.0);
  if (aLit > 0.001) {
    for (int i = 0; i < 6; i++) {
      float I = uPL[i].w;
      if (I <= 0.0) continue;
      vec3 dv = uPL[i].xyz - position;
      float d2 = dot(dv, dv);
      pl += uPLc[i] * (I / (d2 + 6.0));
    }
  }
  vPL = pl;
  // 크기: 초반에 빠르게 커지고 이후 완만(ease-out)
  float fe = 1.0 - (1.0 - f) * (1.0 - f);
  float sz = mix(aSize.x, aSize.y, fe);
  gl_PointSize = min(sz * uScale / dist, 900.0);
  gl_Position = projectionMatrix * mv;
}`;

const P_FRAG = /* glsl */ `
uniform sampler2D uTex;
uniform sampler2D uNoise;  // 타일링 fbm(거품 노이즈 g채널) — 연기 침식/요철
uniform float uCells;
uniform float uAdditive;
uniform float uErode;      // 알파 침식 세기(연기 1, 물보라 약간, 화염 0)
uniform float uWarp;       // 불꽃 혀 상승 왜곡(화재 풀만)
uniform float uTime;
${LIGHT_UNIFORMS_GLSL}
${FOG_GLSL}
varying vec3 vCol;
varying float vAlpha;
varying float vRot;
varying float vCell;
varying float vLit;
varying vec3 vL;
varying vec3 vPL;
varying float vDist;
varying float vFrac;
varying float vSeed;
void main() {
  if (vAlpha < 0.003) discard;
  vec2 p = gl_PointCoord - 0.5;
  float c = cos(vRot), s = sin(vRot);
  vec2 uv = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  float ci = floor(vCell + 0.5);
  // 불꽃 혀(셀 2, upright): 밑동은 고정한 채 위로 갈수록 좌우로 흔들리고(상승 난류), 나이 들수록 가늘고 길게 늘어난다.
  // flipY=false 라 스프라이트 하단(uv.y=+0.5)이 밑동, 상단(uv.y=-0.5)이 끝.
  if (uWarp > 0.0 && ci == 2.0) {
    float h = clamp(0.5 - uv.y, 0.0, 1.0);
    float sway = sin(h * 6.5 - uTime * 11.0 + vSeed * 2.3) * 0.075 + sin(h * 13.0 - uTime * 19.0 + vSeed * 5.1) * 0.03;
    float narrow = 1.0 + 0.6 * vFrac * h;                 // 끝으로 갈수록·늙을수록 가늘게
    float stretch = 1.0 + 0.4 * vFrac;                   // 늙을수록 위로 늘어남(밑동 고정)
    uv.x = uv.x * narrow + sway * h * uWarp;
    uv.y = 0.5 - h / stretch;
  }
  vec2 cellO = vec2(mod(ci, uCells), floor(ci / uCells));
  vec2 tuv = (clamp(uv + 0.5, 0.004, 0.996) + cellO) / uCells;
  vec4 t = texture2D(uTex, tuv);
  float a = t.a * vAlpha;
  if (a < 0.003) discard;
  vec3 col = vCol * t.rgb;
  vec2 nOff = vec2(0.0);
  // 화재 풀(uWarp>0)은 글로우(0)·혀(2)만 침식 — 섬광 스타·불씨는 그대로
  if (uErode > 0.0 && (uWarp <= 0.0 || ci == 0.0 || ci == 2.0)) {
    // 난류 침식: 노이즈 UV 를 시드·시간으로 회전(스프라이트 자체 회전과 다른 속도 → 내부가 휘도는 느낌)시키고
    // 3옥타브 fbm 으로 알파를 깎는다. 문턱은 나이·반경에 비례 → 신선한 중심은 짙고, 가장자리는 찢어지며 늙을수록 흩어진다.
    float dirS = mod(vSeed, 2.0) < 1.0 ? 1.0 : -1.0;
    float ang = vSeed * 1.7 + uTime * (0.10 + 0.08 * fract(vSeed * 0.37)) * dirS;
    float ca = cos(ang), sa = sin(ang);
    vec2 q = vec2(ca * p.x - sa * p.y, sa * p.x + ca * p.y);
    vec2 so = vec2(fract(vSeed * 0.618), fract(vSeed * 0.318));
    float n1 = texture2D(uNoise, q * 0.75 + so).g;
    float n2 = texture2D(uNoise, q * 1.8 - so.yx * 1.3 + uTime * 0.012).g;
    float n3 = texture2D(uNoise, q * 3.9 + so * 2.0 - uTime * 0.025).g;
    float nz = n1 * 0.5 + n2 * 0.32 + n3 * 0.18;
    float rad = length(p) * 2.0;
    float er = uErode * (0.28 + 0.6 * vFrac);
    float thr = er * (0.5 + 1.1 * rad);
    a *= smoothstep(thr, thr + 0.32, nz + t.a * 0.42);
    if (a < 0.003) discard;
    nOff = (vec2(n1, n2) - 0.5) * (0.55 * uErode);
  }
  if (vLit > 0.001) {
    // 스프라이트를 구로 간주한 노멀(노이즈로 요철) → 태양 방향 래핑 디퓨즈 + 하늘/바닥 앰비언트 + 역광 투과
    vec2 q = p * 2.0;
    q.y = -q.y;
    float r2 = dot(q, q);
    vec3 n = normalize(vec3(q + nOff, sqrt(max(0.04, 1.0 - r2))));
    float d = dot(n, vL) * 0.5 + 0.5;
    d = pow(d, 2.0);
    vec3 amb = mix(uAmbGround, uAmbSky, n.y * 0.5 + 0.5) * 0.95;
    float back = max(0.0, -vL.z) * pow(1.0 - n.z, 1.6);
    float thin = 1.0 - t.a * 0.75;
    // 짙은 중심부는 빛이 덜 스며든다(부피감)
    float dense = 1.0 - 0.28 * t.a;
    vec3 light = (amb + uSunCol * (0.08 + 0.9 * d + back * 0.7 * thin)) * dense + vPL;
    col *= mix(vec3(1.0), light, vLit);
  }
  float ff = smoothstep(fogNear, fogFar, vDist);
  if (uAdditive > 0.5) col *= 1.0 - ff;
  else col = mix(col, fogColor, ff);
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// 항적 리본 — 정점은 CPU가 격자점(y=0)만 두고, 정점 셰이더가 바다와 같은 OCEAN_WAVE_GLSL(oceanDisplace:
// 거리 페이드·섬 감쇠 포함)로 변위한다 → 수면 메시와 같은 파형. 삼각분할 차이로 인한 미세 관통은 거리 비례 소량 들어올림.
const WAVE_UNIFORMS_GLSL = /* glsl */ `
uniform float uTime;
uniform float uStorm;
`;
const RIB_VERT = /* glsl */ `
${OCEAN_WAVE_GLSL}
${WAVE_UNIFORMS_GLSL}
attribute vec2 aInfo; // x 알파, y 신선도(선미 1 → 꼬리 0)
varying vec2 vUv;
varying vec2 vInfo;
varying float vDist;
void main() {
  vUv = uv;
  vInfo = aInfo;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec3 d = oceanDisplace(wp.xz, uTime, uStorm);
  wp.xyz = vec3(wp.x + d.x, d.y, wp.z + d.z);
  float dist = distance(cameraPosition, wp.xyz);
  wp.y += 0.14 + dist * 0.003;
  vec4 mv = viewMatrix * wp;
  vDist = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const RIB_FRAG = /* glsl */ `
uniform sampler2D uTex;
uniform float uTime;
uniform vec3 uCol;
uniform float uLight;
${FOG_GLSL}
varying vec2 vUv;
varying vec2 vInfo;
varying float vDist;
void main() {
  float a0 = vInfo.x;
  if (a0 < 0.004) discard;
  float fresh = vInfo.y;
  float dv = abs(vUv.y - 0.5) * 2.0;             // 0 중앙 → 1 가장자리
  float edge = 1.0 - smoothstep(0.55, 1.0, dv);   // 폭 방향 부드러운 페이드
  // 도메인 워프된 2겹 fbm 거품 — 길이 방향(u)으로 늘어진 줄무늬(항적 거품은 뒤로 길게 끌린다).
  // u는 항로에 고정되어 함선이 지나가도 거품이 미끄러지지 않고, 시간에 따라 천천히 흩어진다.
  float n3 = texture2D(uTex, vec2(vUv.x * 0.15 + 0.7, vUv.y * 0.5 + 0.4)).g;
  vec2 warp = vec2(n3 - 0.5) * 0.28;
  float n1 = texture2D(uTex, vec2(vUv.x * 0.55, vUv.y * 1.7 + uTime * 0.008) + warp).r;
  float n2 = texture2D(uTex, vec2(vUv.x * 0.3 + 0.31, vUv.y * 1.0 - uTime * 0.011) - warp * 0.6).g;
  float n4 = texture2D(uTex, vec2(vUv.x * 2.1 + 0.13, vUv.y * 3.6) - warp * 0.5).r; // 잔거품 디테일
  float nz = n1 * 0.6 + n2 * 0.4;
  // 중앙 난류 거품: 선미 바로 뒤는 좁고 짙게, 뒤로 갈수록 넓어지며 구멍이 많아진다(부드러운 문턱)
  float cw = mix(0.86, 0.42, fresh);
  float center = 1.0 - smoothstep(cw * 0.35, cw, dv);
  float thr = mix(0.5, 0.26, fresh);
  float centerFoam = smoothstep(thr, thr + 0.5, nz) * center;
  centerFoam *= (0.65 + 0.35 * n2) * (0.74 + 0.26 * smoothstep(0.15, 0.75, n4));
  // 양쪽 V자 팔: 가장자리 안쪽의 얇은 거품 띠(신선할수록 뚜렷)
  float arm = smoothstep(0.58, 0.76, dv) * (1.0 - smoothstep(0.82, 0.98, dv));
  float armFoam = arm * smoothstep(0.38, 0.78, n2 * 0.65 + n1 * 0.35) * (0.3 + 0.7 * fresh);
  // 정돈된 물(아주 옅은 밝은 안개) — 리본이 한 덩어리로 읽히게
  float haze = center * (0.09 + 0.12 * fresh) * (0.6 + 0.4 * n1);
  float a = (centerFoam * (0.85 + 0.45 * fresh) + armFoam * 0.75 + haze * 1.25) * edge * a0;
  a = min(a, 0.95);
  a *= smoothstep(4.0, 12.0, vDist);
  vec3 col = uCol * uLight;
  float ff = smoothstep(fogNear, fogFar, vDist);
  col = mix(col, fogColor, ff);
  gl_FragColor = vec4(col, a * (1.0 - ff * 0.6));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// 수면 데칼(인스턴스 쿼드, 6×6 세분) — 정점을 GPU 파형으로 변위해 큰 링/거품 패치도 파도를 따라 휜다.
const DEC_VERT = /* glsl */ `
${OCEAN_WAVE_GLSL}
${WAVE_UNIFORMS_GLSL}
attribute vec3 aInfo; // alpha, cell, spin
varying vec2 vUv;
varying float vA;
varying float vCell;
varying float vDist;
void main() {
  vUv = uv;
  vA = aInfo.x;
  vCell = aInfo.y;
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vec3 d = oceanDisplace(wp.xz, uTime, uStorm);
  wp.xyz = vec3(wp.x + d.x, d.y, wp.z + d.z);
  float dist = distance(cameraPosition, wp.xyz);
  wp.y += 0.1 + dist * 0.003; // 삼각분할 차이 관통 방지(리본과 동일 규칙)
  vec4 mv = viewMatrix * wp;
  vDist = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const DEC_FRAG = /* glsl */ `
uniform sampler2D uTex;
uniform vec3 uCol;
uniform float uLight;
${FOG_GLSL}
varying vec2 vUv;
varying float vA;
varying float vCell;
varying float vDist;
void main() {
  if (vA < 0.004) discard;
  float ci = floor(vCell + 0.5);
  vec2 cellO = vec2(mod(ci, 2.0), floor(ci / 2.0));
  vec4 t = texture2D(uTex, (clamp(vUv, 0.004, 0.996) + cellO) * 0.5);
  float a = t.a * vA;
  if (a < 0.003) discard;
  vec3 col = uCol * uLight;
  float ff = smoothstep(fogNear, fogFar, vDist);
  col = mix(col, fogColor, ff);
  gl_FragColor = vec4(col, a * (1.0 - ff * 0.6));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ─── 파티클 풀 ───────────────────────────────────────────────────────────────
class Pool {
  // fx: { erode(알파 침식 세기), warp(불꽃 왜곡), flick(정점 깜빡임), noise(타일링 노이즈 텍스처) }
  constructor(scene, cap, texture, cells, blending, renderOrder, defLit, lightU, fx = {}) {
    this.cap = cap;
    this.n = 0;
    this.dirty = false;
    this.defLit = defLit;
    this.pos = new Float32Array(cap * 3);
    this.vel = new Float32Array(cap * 3);
    this.frac = new Float32Array(cap);
    this.size = new Float32Array(cap * 2);
    this.col0 = new Float32Array(cap * 3);
    this.col1 = new Float32Array(cap * 3);
    this.alpha = new Float32Array(cap);
    this.rot = new Float32Array(cap * 2);
    this.cell = new Float32Array(cap);
    this.lit = new Float32Array(cap);
    this.age = new Float32Array(cap);
    this.life = new Float32Array(cap);
    this.grav = new Float32Array(cap);
    this.drag = new Float32Array(cap);
    this.windK = new Float32Array(cap);
    this.turb = new Float32Array(cap);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aFrac', new THREE.BufferAttribute(this.frac, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 2).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aCol0', new THREE.BufferAttribute(this.col0, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aCol1', new THREE.BufferAttribute(this.col1, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aRot', new THREE.BufferAttribute(this.rot, 2).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aCell', new THREE.BufferAttribute(this.cell, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aLit', new THREE.BufferAttribute(this.lit, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);

    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uTex: { value: null }, uNoise: { value: null }, uScale: { value: 1000 }, uCells: { value: cells }, uAdditive: { value: blending === THREE.AdditiveBlending ? 1 : 0 },
        uTime: { value: 0 }, uErode: { value: fx.erode ?? 0 }, uWarp: { value: fx.warp ?? 0 }, uFlick: { value: fx.flick ?? 0 },
      }]),
      vertexShader: P_VERT,
      fragmentShader: P_FRAG,
      blending,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: true,
    });
    mat.uniforms.uTex.value = texture;
    mat.uniforms.uNoise.value = fx.noise ?? null;
    // 조명 유니폼은 Effects 전체가 공유
    Object.assign(mat.uniforms, lightU);
    this.mat = mat;

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = renderOrder;
    scene.add(this.points);
  }

  // cell<0 → 랜덤 셀. upright → 회전 0(불꽃 혀처럼 위아래가 있는 스프라이트)
  spawn(px, py, pz, vx, vy, vz, life, s0, s1, r0, g0, b0, r1, g1, b1, al,
    grav = 0, drag = 0, spin = 0, cell = -1, lit = this.defLit, upright = false, windK = 0, turb = 0) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    const i3 = i * 3, i2 = i * 2;
    this.pos[i3] = px; this.pos[i3 + 1] = py; this.pos[i3 + 2] = pz;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.frac[i] = 0;
    this.age[i] = 0;
    this.life[i] = Math.max(0.05, life);
    this.size[i2] = s0; this.size[i2 + 1] = s1;
    this.col0[i3] = r0; this.col0[i3 + 1] = g0; this.col0[i3 + 2] = b0;
    this.col1[i3] = r1; this.col1[i3 + 1] = g1; this.col1[i3 + 2] = b1;
    this.alpha[i] = al;
    this.grav[i] = grav;
    this.drag[i] = drag;
    this.rot[i2] = upright ? R(0.25) : Math.random() * Math.PI * 2;
    this.rot[i2 + 1] = upright ? 0 : spin * (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.8);
    this.cell[i] = cell < 0 ? Math.floor(Math.random() * 4) : cell;
    this.lit[i] = lit;
    this.windK[i] = windK;
    this.turb[i] = turb;
    this.dirty = true;
  }

  _move(src, dst) {
    const s3 = src * 3, d3 = dst * 3, s2 = src * 2, d2 = dst * 2;
    for (let k = 0; k < 3; k++) {
      this.pos[d3 + k] = this.pos[s3 + k];
      this.vel[d3 + k] = this.vel[s3 + k];
      this.col0[d3 + k] = this.col0[s3 + k];
      this.col1[d3 + k] = this.col1[s3 + k];
    }
    this.size[d2] = this.size[s2]; this.size[d2 + 1] = this.size[s2 + 1];
    this.rot[d2] = this.rot[s2]; this.rot[d2 + 1] = this.rot[s2 + 1];
    this.frac[dst] = this.frac[src];
    this.age[dst] = this.age[src];
    this.life[dst] = this.life[src];
    this.grav[dst] = this.grav[src];
    this.drag[dst] = this.drag[src];
    this.alpha[dst] = this.alpha[src];
    this.cell[dst] = this.cell[src];
    this.lit[dst] = this.lit[src];
    this.windK[dst] = this.windK[src];
    this.turb[dst] = this.turb[src];
  }

  update(dt, T, wind) {
    let n = this.n;
    const pos = this.pos, vel = this.vel;
    const wx = wind.x, wz = wind.z;
    for (let i = 0; i < n; i++) {
      const a = this.age[i] + dt;
      if (a >= this.life[i]) {
        n--;
        if (i !== n) { this._move(n, i); i--; }
        this.dirty = true;
        continue;
      }
      this.age[i] = a;
      this.frac[i] = a / this.life[i];
      const i3 = i * 3;
      const k = this.drag[i] * dt;
      const wk = this.windK[i];
      // 항력은 (바람 속도×windK)를 목표로 수렴 → 연기가 바람에 실려 흐른다
      vel[i3] += (wx * wk - vel[i3]) * k;
      vel[i3 + 1] += (0 - vel[i3 + 1]) * k - this.grav[i] * dt;
      vel[i3 + 2] += (wz * wk - vel[i3 + 2]) * k;
      const tb = this.turb[i];
      if (tb > 0) {
        const ph = this.rot[i * 2] * 3.1 + T * 2.3;
        vel[i3] += Math.sin(ph + pos[i3 + 1] * 0.35) * tb * dt;
        vel[i3 + 1] += Math.sin(ph * 1.31 + 1.7) * tb * 0.5 * dt;
        vel[i3 + 2] += Math.cos(ph * 0.83 + pos[i3] * 0.2) * tb * dt;
      }
      pos[i3] += vel[i3] * dt;
      pos[i3 + 1] += vel[i3 + 1] * dt;
      pos[i3 + 2] += vel[i3 + 2] * dt;
    }
    this.n = n;
    const g = this.points.geometry;
    g.setDrawRange(0, n);
    g.attributes.position.needsUpdate = true;
    g.attributes.aFrac.needsUpdate = true;
    if (this.dirty) {
      g.attributes.aSize.needsUpdate = true;
      g.attributes.aCol0.needsUpdate = true;
      g.attributes.aCol1.needsUpdate = true;
      g.attributes.aAlpha.needsUpdate = true;
      g.attributes.aRot.needsUpdate = true;
      g.attributes.aCell.needsUpdate = true;
      g.attributes.aLit.needsUpdate = true;
      this.dirty = false;
    }
    this.points.visible = n > 0;
  }
}

// ─── 수면 데칼 풀(링/거품 패치/소용돌이/충격 링) ────────────────────────────────
class DecalPool {
  constructor(scene, cap, texture, fogU) {
    this.cap = cap;
    this.items = [];
    // 인스턴스 속성이 지오메트리에 붙으므로 풀마다 고유 쿼드 사용(비공유). 6×6 세분 → GPU 파형 변위로 파도를 따라 휨
    const geo = new THREE.PlaneGeometry(2, 2, 6, 6);
    geo.rotateX(-Math.PI / 2);
    this.info = new Float32Array(cap * 3);
    geo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(this.info, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTex: { value: null }, uCol: { value: new THREE.Color(0.9, 0.95, 1) }, uLight: { value: 1 } }, makeWaveUniforms()]),
      vertexShader: DEC_VERT,
      fragmentShader: DEC_FRAG,
      transparent: true,
      depthWrite: false,
      fog: true,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    mat.uniforms.uTex.value = texture;
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.count = 0;
    scene.add(this.mesh);
    for (let i = 0; i < cap; i++) this.items.push({ active: false, x: 0, y: 0, z: 0, age: 0, life: 1, r0: 1, r1: 2, o0: 0.5, cell: 0, rot: 0, spin: 0, ease: 1, sink: 0 });
  }

  // ease: 1 = 빠르게 퍼짐(ease-out), 0 = 선형. sink: 수명 동안 아래로 내려가는 양(y)
  spawn(x, y, z, r0, r1, life, opacity, cell = 0, spin = 0, ease = 1) {
    let it = this.items.find((i) => !i.active);
    if (!it) {
      // 가장 오래된 것을 재사용
      it = this.items.reduce((a, b) => (a.age / a.life > b.age / b.life ? a : b));
    }
    it.active = true; it.age = 0; it.life = life; it.r0 = r0; it.r1 = r1; it.o0 = opacity;
    it.x = x; it.y = y; it.z = z; it.cell = cell; it.rot = Math.random() * Math.PI * 2; it.spin = spin; it.ease = ease;
    return it;
  }

  update(dt, light, ocean, T) {
    let ci = 0;
    for (const it of this.items) {
      if (!it.active) continue;
      it.age += dt;
      const f = it.age / it.life;
      if (f >= 1) { it.active = false; continue; }
      const e = it.ease > 0.5 ? 1 - (1 - f) * (1 - f) : f;
      const r = it.r0 + (it.r1 - it.r0) * e;
      it.rot += it.spin * dt;
      // 높이는 정점 셰이더가 파형으로 결정(y 무시) — CPU 파도 샘플 없음
      _q.setFromEuler(_e.set(0, it.rot, 0));
      _m.compose(_v.set(it.x, 0, it.z), _q, _sc.set(r, 1, r));
      this.mesh.setMatrixAt(ci, _m);
      const fade = it.cell === 1 ? (1 - f) * Math.min(1, f * 6) : (1 - f) * (1 - f);
      this.info[ci * 3] = it.o0 * fade;
      this.info[ci * 3 + 1] = it.cell;
      this.info[ci * 3 + 2] = 0;
      ci++;
    }
    this.mesh.count = ci;
    this.mesh.visible = ci > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.geometry.attributes.aInfo.needsUpdate = true;
    this.mesh.material.uniforms.uLight.value = light;
  }
}

// ─── 목재 파편(InstancedMesh) ────────────────────────────────────────────────
class ChipPool {
  constructor(scene, cap) {
    this.cap = cap;
    this.n = 0;
    this.pos = new Float32Array(cap * 3);
    this.vel = new Float32Array(cap * 3);
    this.rot = new Float32Array(cap * 3);
    this.ang = new Float32Array(cap * 3);
    this.scl = new Float32Array(cap * 3);
    this.age = new Float32Array(cap);
    this.life = new Float32Array(cap);
    this.floatT = new Float32Array(cap); // 착수 후 경과
    this.floatLife = new Float32Array(cap); // 착수 후 부유 시간(초) — 침몰 잔해는 길게
    const geo = ensureGeo().chip;
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 });
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    scene.add(this.mesh);
  }

  // floatLife: 착수 후 부유 유지 시간(초, 기본 2.5~5). floating=true 면 처음부터 수면에 떠 있는 잔해(침몰)
  spawn(x, y, z, vx, vy, vz, len, life, shade, floatLife = -1, floating = false) {
    if (this.n >= this.cap) return;
    const i = this.n++, i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.rot[i3] = Math.random() * 6.28; this.rot[i3 + 1] = Math.random() * 6.28; this.rot[i3 + 2] = Math.random() * 6.28;
    this.ang[i3] = R(14); this.ang[i3 + 1] = R(14); this.ang[i3 + 2] = R(14);
    this.scl[i3] = len; this.scl[i3 + 1] = rnd(0.5, 1.2); this.scl[i3 + 2] = rnd(0.5, 1.4);
    this.age[i] = 0; this.life[i] = life; this.floatT[i] = -1;
    this.floatLife[i] = floatLife > 0 ? floatLife : rnd(2.5, 5);
    if (floating) {
      this.floatT[i] = 0;
      this.life[i] = this.floatLife[i];
      this.ang[i3] = R(1.2); this.ang[i3 + 1] = R(2); this.ang[i3 + 2] = R(1.2);
      this.rot[i3] = R(0.4); this.rot[i3 + 2] = R(0.4);
    }
    // 참나무 색조(선형): 밝은 절단면 ~ 어두운 표면
    const c = this.mesh.instanceColor.array;
    c[i3] = 0.3 * shade; c[i3 + 1] = 0.21 * shade; c[i3 + 2] = 0.13 * shade;
  }

  _move(s, d) {
    const s3 = s * 3, d3 = d * 3;
    for (let k = 0; k < 3; k++) {
      this.pos[d3 + k] = this.pos[s3 + k]; this.vel[d3 + k] = this.vel[s3 + k];
      this.rot[d3 + k] = this.rot[s3 + k]; this.ang[d3 + k] = this.ang[s3 + k];
      this.scl[d3 + k] = this.scl[s3 + k];
      this.mesh.instanceColor.array[d3 + k] = this.mesh.instanceColor.array[s3 + k];
    }
    this.age[d] = this.age[s]; this.life[d] = this.life[s]; this.floatT[d] = this.floatT[s]; this.floatLife[d] = this.floatLife[s];
  }

  update(dt, ocean, T) {
    let n = this.n;
    for (let i = 0; i < n; i++) {
      const a = this.age[i] + dt;
      if (a >= this.life[i]) { n--; if (i !== n) { this._move(n, i); i--; } continue; }
      this.age[i] = a;
      const i3 = i * 3;
      const p = this.pos, v = this.vel;
      if (this.floatT[i] < 0) {
        v[i3 + 1] -= 19.6 * dt;
        v[i3] *= 1 - 0.35 * dt; v[i3 + 2] *= 1 - 0.35 * dt;
        p[i3] += v[i3] * dt; p[i3 + 1] += v[i3 + 1] * dt; p[i3 + 2] += v[i3 + 2] * dt;
        this.rot[i3] += this.ang[i3] * dt; this.rot[i3 + 1] += this.ang[i3 + 1] * dt; this.rot[i3 + 2] += this.ang[i3 + 2] * dt;
        const h = ocean ? ocean.getHeightAt(p[i3], p[i3 + 2], T) : 0;
        if (v[i3 + 1] < 0 && p[i3 + 1] <= h + 0.05) {
          // 착수: 수면에 뜬 채 잠시 부유
          this.floatT[i] = 0;
          p[i3 + 1] = h + 0.05;
          v[i3 + 1] = 0; v[i3] *= 0.3; v[i3 + 2] *= 0.3;
          this.ang[i3] = R(1.5); this.ang[i3 + 1] = R(2); this.ang[i3 + 2] = R(1.5);
          this.rot[i3] = R(0.5); this.rot[i3 + 2] = R(0.5);
          this.life[i] = Math.min(this.life[i], a + this.floatLife[i]);
        }
      } else {
        this.floatT[i] += dt;
        v[i3] *= 1 - 1.5 * dt; v[i3 + 2] *= 1 - 1.5 * dt;
        p[i3] += v[i3] * dt; p[i3 + 2] += v[i3 + 2] * dt;
        const h = ocean ? ocean.getHeightAt(p[i3], p[i3 + 2], T) : 0;
        // 파도에 실려 까딱이는 부유(작은 흔들림 + 느린 요동)
        p[i3 + 1] = h + 0.06 + Math.sin(T * 2.1 + i) * 0.03;
        this.rot[i3] += this.ang[i3] * dt * 0.3 + Math.sin(T * 1.7 + i * 0.7) * 0.25 * dt;
        this.rot[i3 + 1] += this.ang[i3 + 1] * dt;
        this.rot[i3 + 2] += this.ang[i3 + 2] * dt * 0.3 + Math.cos(T * 1.3 + i * 1.1) * 0.25 * dt;
        this.ang[i3] *= 1 - 0.8 * dt; this.ang[i3 + 1] *= 1 - 0.8 * dt; this.ang[i3 + 2] *= 1 - 0.8 * dt;
      }
      // 소멸 직전 축소
      const rem = this.life[i] - a;
      const k = rem < 0.6 ? rem / 0.6 : 1;
      _q.setFromEuler(_e.set(this.rot[i3], this.rot[i3 + 1], this.rot[i3 + 2]));
      _m.compose(_v.set(p[i3], p[i3 + 1], p[i3 + 2]), _q, _sc.set(this.scl[i3] * k, this.scl[i3 + 1] * k, this.scl[i3 + 2] * k));
      this.mesh.setMatrixAt(i, _m);
    }
    this.n = n;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}

// ─── PointLight 풀(≤6, 항상 씬에 존재 → 셰이더 재컴파일 없음) ────────────────
class LightPool {
  constructor(scene, count = 6) {
    this.items = [];
    for (let i = 0; i < count; i++) {
      const light = new THREE.PointLight(0xffa54d, 0, 140, 2);
      light.position.set(0, -500, 0);
      scene.add(light);
      this.items.push({ light, mode: 0, age: 0, life: 0.3, i0: 0, owner: null, phase: Math.random() * 10 }); // mode 0 idle, 1 flash, 2 fire
    }
  }

  flash(x, y, z, intensity, life, color, distance = 140) {
    let it = this.items.find((i) => i.mode === 0);
    if (!it) {
      // 진행이 가장 많이 된 섬광을 빼앗는다(화재 라이트는 유지)
      let best = null, bf = -1;
      for (const i of this.items) if (i.mode === 1) { const f = i.age / i.life; if (f > bf) { bf = f; best = i; } }
      it = best;
    }
    if (!it) return;
    it.mode = 1; it.age = 0; it.life = life; it.i0 = intensity;
    it.light.position.set(x, y, z);
    it.light.color.setHex(color);
    it.light.distance = distance;
    it.light.intensity = intensity;
  }

  // 화재 라이트 슬롯: 6개 중 최대 fireSlots(4) — 나머지는 포구 섬광/폭발용으로 남긴다
  get fireSlots() { return 4; }
  get fireCount() { let n = 0; for (const i of this.items) if (i.mode === 2) n++; return n; }
  acquireFire(owner) {
    if (this.fireCount >= this.fireSlots) return null;
    const it = this.items.find((i) => i.mode === 0) || this.items.find((i) => i.mode === 1);
    if (!it) return null;
    it.mode = 2; it.owner = owner; it.age = 0; it.i0 = 0;
    it.light.color.setHex(0xff8a3a);
    it.light.distance = 110;
    it.light.intensity = 0;
    return it;
  }

  release(it) {
    if (!it) return;
    it.mode = 0; it.owner = null; it.light.intensity = 0;
    it.light.position.set(0, -500, 0);
  }

  update(dt, T) {
    for (const it of this.items) {
      if (it.mode === 1) {
        it.age += dt;
        const f = it.age / it.life;
        if (f >= 1) { this.release(it); continue; }
        it.light.intensity = it.i0 * (1 - f) * (1 - f);
      } else if (it.mode === 2) {
        it.age += dt;
        // 화재 깜빡임: 두 주파수 합
        const fl = 0.78 + 0.14 * Math.sin(T * 11 + it.phase) + 0.08 * Math.sin(T * 27.3 + it.phase * 2.1);
        it.light.intensity = it.i0 * fl;
      }
    }
  }
}

// ─── 항적 리본(함선당 quad strip: 길이 RIB_N행 × 폭 RIB_C열) ─────────────────
// 정점은 격자점(y=0)만 CPU가 배치하고 높이·수평 변위는 정점 셰이더(OCEAN_WAVE_GLSL)가 바다와 동일하게 계산한다.
// 폭 방향 5열 → 폭 10m 리본도 파도 곡률을 따라 휜다(CPU 파도 샘플 0회).
const RIB_N = 40;
const RIB_C = 5;
class WakeRibbon {
  constructor(scene, mat) {
    this.n = 0;
    this.x = new Float32Array(RIB_N);
    this.z = new Float32Array(RIB_N);
    this.sx = new Float32Array(RIB_N); // 좌우 방향(단위)
    this.sz = new Float32Array(RIB_N);
    this.t0 = new Float32Array(RIB_N);
    this.sp = new Float32Array(RIB_N);
    this.d = new Float32Array(RIB_N); // 누적 거리(u)
    this.baseW = 4;

    const geo = new THREE.BufferGeometry();
    const NV = RIB_N * RIB_C;
    this.posArr = new Float32Array(NV * 3);
    this.uvArr = new Float32Array(NV * 2);
    this.infoArr = new Float32Array(NV * 2);
    geo.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(this.uvArr, 2).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aInfo', new THREE.BufferAttribute(this.infoArr, 2).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let i = 0; i < RIB_N - 1; i++) {
      for (let c = 0; c < RIB_C - 1; c++) {
        const a = i * RIB_C + c, b = a + 1, cc = a + RIB_C, dd = cc + 1;
        idx.push(a, cc, b, b, cc, dd);
      }
    }
    geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  _copyRow(src, dst) {
    this.x[dst] = this.x[src]; this.z[dst] = this.z[src];
    this.sx[dst] = this.sx[src]; this.sz[dst] = this.sz[src];
    this.t0[dst] = this.t0[src]; this.sp[dst] = this.sp[src]; this.d[dst] = this.d[src];
  }

  _shift() {
    const m = Math.min(this.n, RIB_N - 1);
    for (let i = m; i >= 2; i--) this._copyRow(i - 1, i);
    if (this.n < RIB_N) this.n++;
  }

  _setRow(i, hx, hz, sx, sz, speed, T, d) {
    this.x[i] = hx; this.z[i] = hz; this.sx[i] = sx; this.sz[i] = sz; this.t0[i] = T; this.sp[i] = speed; this.d[i] = d;
  }

  // 매 프레임: 선미 위치(hx,hz), 좌우 단위벡터(sx,sz), 속도, 나이 시계 T(effects 단조 시계), moving.
  // 파도 높이는 GPU 가 바다 시각(uTime, 공유 uniform)으로 계산하므로 여기서는 나이 시계만 쓴다
  // (디버그 스텝 등으로 게임 시계가 되돌아가도 행 나이·만료가 흔들리지 않는다).
  update(hx, hz, sx, sz, speed, T, moving) {
    if (moving && this.n === 0) {
      this.n = 2;
      for (let i = 0; i < 2; i++) this._setRow(i, hx, hz, sx, sz, speed, T, 0);
    }
    if (this.n === 0) { this.mesh.visible = false; return; }
    if (moving) {
      // 헤드 = 항상 선미
      const dx = hx - this.x[1], dz = hz - this.z[1];
      let dist = Math.hypot(dx, dz);
      // 순간이동(스폰 재배치·디버그)이면 긴 띠가 생기지 않도록 리본을 새로 시작
      if (dist > 25) {
        this.n = 2;
        for (let i = 0; i < 2; i++) this._setRow(i, hx, hz, sx, sz, speed, T, 0);
        dist = 0;
      }
      const spacing = Math.max(1.4, speed * 0.28);
      this._setRow(0, hx, hz, sx, sz, speed, T, this.d[1] + dist);
      if (dist > spacing) {
        this._shift();
        this._copyRow(0, 1);
      }
    }
    // 꼬리 만료
    while (this.n > 0 && T - this.t0[this.n - 1] > 8 + this.sp[this.n - 1] * 0.8) this.n--;
    if (this.n < 2) {
      if (!moving) { this.n = 0; this.mesh.visible = false; return; }
      // 헤드만 남음 → 헤드 복제로 최소 2행 유지
      this.n = 2;
      this._copyRow(0, 1);
    }

    const P = this.posArr, U = this.uvArr, I = this.infoArr;
    for (let i = 0; i < this.n; i++) {
      const age = T - this.t0[i];
      const sp = this.sp[i];
      const life = 8 + sp * 0.8;
      // 폭: 선미 폭(baseW≈반선폭)에서 시작해 점진 확장(난류 항적)
      const w = Math.min(this.baseW * 1.9, this.baseW * 0.62 + age * (0.3 + sp * 0.11));
      const spF = Math.min(1, Math.max(0, (sp - 0.4) / 2.6));
      const af = Math.max(0, 1 - age / life);
      const alpha = spF * Math.pow(af, 1.4) * (0.7 + 0.3 * Math.min(1, sp / 5));
      const fresh = Math.max(0, 1 - age / (life * 0.42));
      const u = this.d[i] / 10;
      for (let c = 0; c < RIB_C; c++) {
        const t = (c / (RIB_C - 1)) * 2 - 1;
        const hi = i * RIB_C + c;
        const o = hi * 3;
        // 격자점(y=0) — 높이·수평 변위는 정점 셰이더의 oceanDisplace 가 결정
        P[o] = this.x[i] + this.sx[i] * w * t; P[o + 1] = 0; P[o + 2] = this.z[i] + this.sz[i] * w * t;
        U[hi * 2] = u; U[hi * 2 + 1] = c / (RIB_C - 1);
        I[hi * 2] = alpha; I[hi * 2 + 1] = fresh;
      }
    }
    const g = this.mesh.geometry;
    g.setDrawRange(0, (this.n - 1) * (RIB_C - 1) * 6);
    g.attributes.position.needsUpdate = true;
    g.attributes.uv.needsUpdate = true;
    g.attributes.aInfo.needsUpdate = true;
    this.mesh.visible = true;
  }

  dispose(scene) {
    scene.remove(this.mesh);
    this.mesh.geometry.dispose();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
export class Effects {
  constructor(scene) {
    this.scene = scene;
    const tex = ensureTextures();
    ensureGeo();
    this.wind = new THREE.Vector3(0.6, 0, 0.8); // 세계 바람(ship.js 기본값과 동일)
    this.camera = null;      // setCamera 로 명시(선택) — 없으면 렌더 시 onBeforeRender 로 자동 획득(_autoCam)
    this._autoCam = null;
    this._camPos = new THREE.Vector3(0, 40, -120);
    this._ocean = null;
    this._waveBound = false; // 리본/데칼 파형 uniform 이 ocean 과 참조 공유 중인지
    this._T = 0;
    this._Tw = 0;
    this._lightScanT = 1;
    this._lightAssignT = 0;

    // 공유 조명 유니폼(연기 라이팅)
    this._lightU = {
      uSunDir: { value: new THREE.Vector3(0.3, 0.6, 0.4).normalize() },
      uSunCol: { value: new THREE.Color(1.5, 1.4, 1.25) },
      uAmbSky: { value: new THREE.Color(0.45, 0.55, 0.7) },
      uAmbGround: { value: new THREE.Color(0.18, 0.22, 0.28) },
      uPL: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, -500, 0, 0)) },
      uPLc: { value: Array.from({ length: 6 }, () => new THREE.Color(1, 0.6, 0.3)) },
    };
    this._surfLight = 1;

    // 화염: 정점 깜빡임 + 혀 상승 왜곡 / 연기: 강한 난류 침식 / 물보라: 약한 침식(가장자리만 찢김)
    this.fire = new Pool(scene, 2400, tex.fire, 2, THREE.AdditiveBlending, 4, 0, this._lightU, { flick: 1, warp: 1, erode: 0.45, noise: tex.foam });
    this.smoke = new Pool(scene, 3600, tex.smoke, 2, THREE.NormalBlending, 3, 1, this._lightU, { erode: 1, noise: tex.foam });
    this.spray = new Pool(scene, 3200, tex.spray, 2, THREE.NormalBlending, 2, 0.75, this._lightU, { erode: 0.4, noise: tex.foam });
    this.chips = new ChipPool(scene, 360);
    this.decals = new DecalPool(scene, 180, tex.decal);
    this.lights = new LightPool(scene, 6);
    // 렌더 카메라 자동 획득(반사 패스의 미러 카메라는 수면 아래 → 제외). 어떤 풀이든 그려질 때 한 번 잡힌다.
    const grab = (renderer, scene, camera) => {
      if (camera && camera.isPerspectiveCamera && camera.matrixWorld.elements[13] >= 0) this._autoCam = camera;
    };
    // 점 크기 스케일은 '지금 그리는 타깃'의 높이 기준 — 반해상도 반사 패스에서 파티클이 2배로 커지는 것을 방지
    const _sz = new THREE.Vector2();
    const scaleFor = (P) => (renderer, scene, camera) => {
      grab(renderer, scene, camera);
      const rt = renderer.getRenderTarget();
      const h = rt ? rt.height : renderer.getDrawingBufferSize(_sz).y;
      const fov = camera && camera.fov ? camera.fov : 55;
      P.mat.uniforms.uScale.value = (h * 0.5) / Math.tan(THREE.MathUtils.degToRad(fov * 0.5));
    };
    this.smoke.points.onBeforeRender = scaleFor(this.smoke);
    this.spray.points.onBeforeRender = scaleFor(this.spray);
    this.fire.points.onBeforeRender = scaleFor(this.fire);
    this.decals.mesh.onBeforeRender = grab;

    this._ribMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTex: { value: null }, uCol: { value: new THREE.Color(0.85, 0.9, 0.95) }, uLight: { value: 1 } }, makeWaveUniforms()]),
      vertexShader: RIB_VERT,
      fragmentShader: RIB_FRAG,
      transparent: true,
      depthWrite: false,
      fog: true,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this._ribMat.uniforms.uTex.value = tex.foam;

    this._fires = new Map();
    this._wakes = new Map();
    // 호환용(이전 API 이름 유지)
    this.rings = { spawn: (x, y, z, r0, r1, life, o) => this.decals.spawn(x, y, z, r0, r1, life, o, 0) };
    this.flash = { spawn: (x, y, z, i, life, c) => this.lights.flash(x, y, z, i, life, c ?? 0xffa54d) };
  }

  setWind(v) { if (v) this.wind.copy(v); }
  setCamera(cam) { this.camera = cam || null; }
  // 바다 바인딩(선택 — wakeFor(ship) 이 ship.ocean 으로 자동 호출). 리본/데칼의 파형 uniform 을 ocean 과 참조 공유한다.
  setOcean(ocean) {
    if (!ocean || this._ocean === ocean) return;
    this._ocean = ocean;
    const wu = ocean.getWaveUniforms ? ocean.getWaveUniforms() : null;
    if (wu && wu.uTime && wu.uStorm && wu.uIslands && wu.uIslandCount) {
      Object.assign(this._ribMat.uniforms, wu);
      Object.assign(this.decals.mesh.material.uniforms, wu);
      this._waveBound = true;
    } else {
      this._waveBound = false;
    }
  }
  // 현재 카메라 위치(명시 카메라 > 자동 획득 카메라 > 마지막 값)
  _cam() {
    const c = this.camera || this._autoCam;
    if (c) this._camPos.setFromMatrixPosition(c.matrixWorld);
    return this._camPos;
  }

  // ── 포구 화염: 스타 섬광 + 코어 + 화염 혀 + 불티 + PointLight + 크고 느린 포연 ──
  cannonBlast(pos, dir) {
    _v.copy(dir);
    if (_v.lengthSq() < 1e-6) _v.set(0, 1, 0);
    _v.normalize();
    const dx = _v.x, dy = _v.y, dz = _v.z;
    const fire = this.fire, smoke = this.smoke;
    // 섬광(스타) — 노랑-흰, 아주 짧게 두 겹
    fire.spawn(pos.x + dx * 1.4, pos.y + 0.2, pos.z + dz * 1.4, dx * 7, 0.5, dz * 7,
      0.08, 6, 10, 3.2, 2.7, 1.9, 3, 1.3, 0.4, 1, 0, 0, 0, 1, 0);
    fire.spawn(pos.x + dx * 0.7, pos.y, pos.z + dz * 0.7, dx * 3, 0.3, dz * 3,
      0.13, 3.6, 6, 4, 2.8, 1.2, 2.2, 0.7, 0.15, 1, 0, 0, 3, 0, 0);
    // 화구: 포구 앞에서 부풀어 오르는 둥근 불덩이(노랑 코어 → 주황, 0.2s 남짓)
    for (let i = 0; i < 3; i++) {
      const f = i / 3;
      fire.spawn(pos.x + dx * (1.6 + f * 3) + R(0.5), pos.y + 0.2 + f * 0.5, pos.z + dz * (1.6 + f * 3) + R(0.5),
        dx * (10 - f * 4), 1.5, dz * (10 - f * 4),
        0.16 + f * 0.08, 2.2 + f * 1.3, 3.8 + f * 2,
        2.7, 1.5, 0.4, 1.4, 0.32, 0.03, 0.72, 0, 4, 0.6, 0, 0, false, 0, 0);
    }
    // 화염 혀(포구 방향으로 길게)
    for (let i = 0; i < 10; i++) {
      const sp = 15 + Math.random() * 18;
      const f = i / 10;
      fire.spawn(pos.x + dx * f * 2.2, pos.y + dy * f * 2.2, pos.z + dz * f * 2.2,
        dx * sp + R(3.5), dy * sp + R(2) + 0.6, dz * sp + R(3.5),
        0.12 + Math.random() * 0.15, 1.7 + Math.random() * 1.5, 0.35,
        2.8, 1.7, 0.6, 1.6, 0.4, 0.05, 0.95, 0, 6, 0.5, 2, 0);
    }
    // 불티(빠르고 작게, 중력)
    for (let i = 0; i < 12; i++) {
      const sp = 22 + Math.random() * 28;
      fire.spawn(pos.x, pos.y, pos.z,
        dx * sp + R(10), dy * sp + R(6) + 1.5, dz * sp + R(10),
        0.25 + Math.random() * 0.4, 0.45, 0.1,
        3, 2.2, 1.2, 2, 0.8, 0.15, 0.95, 16, 0.9, 0, 3, 0);
    }
    // 포구 라이트
    this.lights.flash(pos.x + dx * 2, pos.y + 0.5, pos.z + dz * 2, 560, 0.14, 0xffb35a, 95);
    // 포연: 처음엔 밀도 높은 회백 덩어리가 앞으로 뿜어지고, 크게 부풀며 바람에 실려 6~9초 남는다.
    // 퍼프마다 알베도를 다르게 해 겹칠 때 명암(부피감)이 생기게 한다.
    // 퍼프 수는 줄이고(12) 크기·상승·속도의 분산을 키워 여러 포의 연기가 합쳐져도 매끈한 공이 아니라
    // 울퉁불퉁한 연기 둑(bank)이 되게 한다(일부는 열기둥처럼 높이 솟고, 일부는 낮게 깔린다).
    for (let i = 0; i < 12; i++) {
      const f = i / 12;
      const sp = (7 + Math.random() * 18 * (1 - f * 0.5)) * (0.7 + 0.6 * Math.random());
      const g0 = 0.33 + Math.random() * 0.3;
      const g1 = 0.53 + Math.random() * 0.2;
      const big = Math.pow(Math.random(), 1.5);
      const rise = 0.6 + Math.pow(Math.random(), 2.4) * 6.5;
      smoke.spawn(pos.x + dx * (0.8 + f * 4) + R(1.6), pos.y + 0.3 + f * 1.2 + R(0.6), pos.z + dz * (0.8 + f * 4) + R(1.6),
        dx * sp + R(7), dy * sp * 0.4 + rise, dz * sp + R(7),
        6 + Math.random() * 3.5, 2.4 + Math.random() * 2, 8 + big * 11,
        g0, g0 * 0.99, g0 * 0.97, g1, g1, g1 * 1.02, 0.6, -0.35 - rise * 0.05, 1.4, 0.7, -1, 1, false, 1.4, 2.2);
    }
    // 포구 근접 농연(작고 진함, 곧 커짐)
    for (let i = 0; i < 3; i++) {
      const g0 = 0.38;
      smoke.spawn(pos.x + dx * 1.2 + R(0.8), pos.y + 0.2 + R(0.6), pos.z + dz * 1.2 + R(0.8),
        dx * 5 + R(1.5), 1.4 + Math.random(), dz * 5 + R(1.5),
        4 + Math.random() * 1.5, 1.6, 8 + Math.random() * 2,
        g0, g0, g0, 0.56, 0.56, 0.58, 0.9, -0.3, 2, 0.8, -1, 1, false, 1.1, 0.6);
    }
    // 뒤따르는 옅은 연무(크고 느림, 가장 오래 남아 바람에 흘러감)
    for (let i = 0; i < 4; i++) {
      const g0 = 0.52;
      smoke.spawn(pos.x + dx * 3.5 + R(2.5), pos.y + 0.6 + R(1.2), pos.z + dz * 3.5 + R(2.5),
        dx * 3.5 + R(1.2), 1.1 + Math.random(), dz * 3.5 + R(1.2),
        7.5 + Math.random() * 2.5, 4, 17 + Math.random() * 8,
        g0, g0, g0, 0.64, 0.64, 0.66, 0.34, -0.22, 1.2, 0.35, -1, 1, false, 1.3, 0.8);
    }
    // 포구 폭풍이 수면을 때리는 교란: 얇은 링 + 낮은 물보라(포가 수면 가까이 있을 때만)
    if (pos.y < 7 && (dx * dx + dz * dz) > 0.2) {
      const wx = pos.x + dx * 5, wz = pos.z + dz * 5;
      const h = this._ocean ? this._ocean.getHeightAt(wx, wz, this._Tw) : 0;
      this.decals.spawn(wx, h + 0.05, wz, 1.5, 6.5, 0.8, 0.13, 3, 0, 1);
      for (let i = 0; i < 4; i++) {
        this.spray.spawn(wx + R(2), h + 0.2, wz + R(2), dx * 3 + R(2), 0.8 + Math.random() * 1.2, dz * 3 + R(2),
          0.5 + Math.random() * 0.4, 0.8, 2.4, 0.8, 0.85, 0.9, 0.7, 0.76, 0.82, 0.35, 4, 1.5, 0.4, -1, 0.7, false, 0, 0);
      }
    }
  }

  // ── 물기둥: 원뿔형 분출 + 낙하 + 수면 링 + 거품 잔류 ──
  splash(pos, scale = 1) {
    const ss = Math.sqrt(Math.max(0.2, scale));
    const spray = this.spray;
    // 중심 기둥: 높이 솟구치는 가는 물기둥(포탄 착탄 → 15~20m) — 코어 밝고 위로 갈수록 가늘어짐
    const nCol = Math.round(10 * Math.min(2.5, scale)) + 4;
    for (let i = 0; i < nCol; i++) {
      const a = Math.random() * Math.PI * 2, rad = Math.random() * 0.8 * ss;
      const up = (17 + Math.random() * 10) * ss;
      spray.spawn(pos.x + Math.cos(a) * rad, pos.y + 0.3, pos.z + Math.sin(a) * rad,
        Math.cos(a) * rad * 1.2, up, Math.sin(a) * rad * 1.2,
        1.3 + Math.random() * 0.7, 1.6 * ss, (4.5 + Math.random() * 2) * ss,
        0.82, 0.86, 0.9, 0.7, 0.77, 0.84, 0.9, 20, 0.5, 0.4, -1, 0.7, false, 0, 0);
    }
    // 기둥 몸통(굵은 물 덩어리가 솟았다 무너짐 — 아래쪽일수록 굵게)
    for (let i = 0; i < 6; i++) {
      const f = i / 6;
      spray.spawn(pos.x + R(1 * ss), pos.y + 0.4 + f * 1.5 * ss, pos.z + R(1 * ss),
        R(0.8), (7 + Math.random() * 6 + f * 6) * ss, R(0.8),
        1.1 + Math.random() * 0.5, (2.6 - f * 0.8) * ss, (5 - f * 1.2) * ss,
        0.84, 0.88, 0.92, 0.72, 0.78, 0.85, 0.95, 16, 1.1, 0.3, -1, 0.7, false, 0, 0);
    }
    // 바깥 원뿔 물보라(넓게 흩어져 낙하)
    const n = Math.round(20 * Math.min(2.5, scale)) + 6;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const rad = 1.5 + Math.random() * 4;
      spray.spawn(pos.x + Math.cos(a) * 0.4 * ss, pos.y + 0.2, pos.z + Math.sin(a) * 0.4 * ss,
        Math.cos(a) * rad * ss, (7 + Math.random() * 9) * ss, Math.sin(a) * rad * ss,
        0.8 + Math.random() * 0.7, 0.6 * ss, 2.6 * ss,
        0.85, 0.9, 0.95, 0.74, 0.8, 0.88, 0.8, 21, 0.4, 0.8, -1, 0.7, false, 0, 0);
    }
    // 잔물방울(작고 반짝, 높이 튐)
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2, rad = 3 + Math.random() * 6;
      spray.spawn(pos.x, pos.y + 0.5, pos.z,
        Math.cos(a) * rad * ss, (10 + Math.random() * 12) * ss, Math.sin(a) * rad * ss,
        0.8 + Math.random() * 0.7, 0.28 * ss, 0.5 * ss,
        1, 1, 1, 0.9, 0.95, 1, 0.9, 22, 0.2, 0, 3, 0.4, false, 0, 0);
    }
    // 수면 안개(느리게 퍼지는 미스트 — 기둥이 무너진 뒤에도 잠시 남음)
    for (let i = 0; i < 4; i++) {
      spray.spawn(pos.x + R(1.6 * ss), pos.y + 0.6, pos.z + R(1.6 * ss),
        R(1.4), 1 + Math.random() * 1.2, R(1.4),
        1.8 + Math.random() * 1, 2.2 * ss, 7 * ss,
        0.8, 0.85, 0.9, 0.74, 0.8, 0.86, 0.26, 1.2, 1.3, 0.35, -1, 0.7, false, 0.4, 0);
    }
    // 수면 충격 링(빠르게 퍼짐) + 얇은 2차 링 + 거품 패치 잔류(3~4초)
    this.decals.spawn(pos.x, pos.y + 0.05, pos.z, 1.2 * ss, (9 + Math.random() * 3) * ss, 1.5, 0.5, 0, 0, 1);
    this.decals.spawn(pos.x, pos.y + 0.05, pos.z, 0.6 * ss, (13 + Math.random() * 3) * ss, 2.2, 0.3, 3, 0, 1);
    this.decals.spawn(pos.x + R(1), pos.y + 0.05, pos.z + R(1), 1.6 * ss, 5 * ss, 3.4 + Math.random() * 0.8, 0.6, 1, R(0.4), 1);
    this.decals.spawn(pos.x + R(2 * ss), pos.y + 0.05, pos.z + R(2 * ss), 1 * ss, 3.5 * ss, 2.6 + Math.random() * 0.8, 0.45, 1, R(0.4), 1);
  }

  // ── 목재 명중: 파편(InstancedMesh) + 먼지 + 불티 ──
  hitWood(pos) {
    const nChip = 7 + Math.floor(Math.random() * 6);
    for (let i = 0; i < nChip; i++) {
      const a = Math.random() * Math.PI * 2, sp = 4 + Math.random() * 10;
      this.chips.spawn(pos.x + R(0.6), pos.y + R(0.6), pos.z + R(0.6),
        Math.cos(a) * sp, 4 + Math.random() * 9, Math.sin(a) * sp,
        0.35 + Math.random() * 1.1, 4 + Math.random() * 3, 0.7 + Math.random() * 0.6);
    }
    // 잔 파편(파티클, 어두운 갈색)
    for (let i = 0; i < 10; i++) {
      this.spray.spawn(pos.x, pos.y, pos.z, R(14), 2 + Math.random() * 9, R(14),
        0.6 + Math.random() * 0.6, 0.35, 0.18,
        0.3, 0.2, 0.1, 0.2, 0.13, 0.07, 0.95, 19, 0.5, 6, 3, 0.4, false, 0, 0);
    }
    // 먼지·연기(갈색빛, 라이팅)
    for (let i = 0; i < 6; i++) {
      this.smoke.spawn(pos.x + R(1.2), pos.y + R(1), pos.z + R(1.2),
        R(3), 1 + Math.random() * 2.5, R(3),
        0.8 + Math.random() * 0.7, 0.9, 3.4 + Math.random(),
        0.42, 0.35, 0.26, 0.48, 0.42, 0.34, 0.45, -0.2, 2.2, 1, -1, 1, false, 0.5, 0.6);
    }
    for (let i = 0; i < 5; i++) {
      this.fire.spawn(pos.x, pos.y, pos.z, R(14), 2 + Math.random() * 7, R(14),
        0.2 + Math.random() * 0.2, 0.4, 0.08,
        3, 2.2, 1, 2, 0.8, 0.2, 0.9, 15, 1, 0, 3, 0);
    }
    this.lights.flash(pos.x, pos.y + 1, pos.z, 260, 0.1, 0xffc070, 40);
  }

  // ── 폭발: 섬광 + 화구 + 파편 + 연기 기둥 + 수면 충격 링 + 물보라 ──
  explosion(pos, scale = 1) {
    const ss = Math.sqrt(Math.max(0.3, scale));
    const fire = this.fire, smoke = this.smoke;
    this.lights.flash(pos.x, pos.y + 3, pos.z, 4200 * scale, 0.55, 0xffa050, 220);
    // 섬광
    fire.spawn(pos.x, pos.y + 1, pos.z, 0, 2, 0, 0.14, 8 * ss, 16 * ss, 4, 3.6, 3, 3, 1.4, 0.5, 1, 0, 2, 0, 1, 0);
    fire.spawn(pos.x, pos.y + 1, pos.z, 0, 1, 0, 0.3, 5 * ss, 12 * ss, 3, 2, 1, 1.5, 0.4, 0.05, 1, 0, 2, 0.5, 0, 0);
    // 화구(여러 덩이가 위로 부풀며 식어감)
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 2.2 * ss;
      fire.spawn(pos.x + Math.cos(a) * r, pos.y + 0.5 + Math.random() * 2, pos.z + Math.sin(a) * r,
        Math.cos(a) * (2 + Math.random() * 6) * ss, 4 + Math.random() * 9 * ss, Math.sin(a) * (2 + Math.random() * 6) * ss,
        0.5 + Math.random() * 0.6, (2.6 + Math.random() * 1.6) * ss, (7 + Math.random() * 3) * ss,
        2.6, 1.5, 0.5, 0.9, 0.18, 0.02, 0.9, -1, 2.6, 0.9, 2, 0, true, 0, 3);
    }
    // 폭발 검은 연기 기둥(솟구쳐 상승, 바람에 기움) — 겹치도록 크게, 상승은 완만
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 3.5 * ss;
      const up = 2.5 + Math.random() * 7;
      const g0 = 0.05 + Math.random() * 0.05, g1 = 0.2 + Math.random() * 0.08;
      smoke.spawn(pos.x + Math.cos(a) * r, pos.y + 0.5 + Math.random() * 3.5, pos.z + Math.sin(a) * r,
        Math.cos(a) * (1.5 + Math.random() * 3.5), up * ss, Math.sin(a) * (1.5 + Math.random() * 3.5),
        4 + Math.random() * 3.5, (3.5 + Math.random() * 2) * ss, (11 + Math.random() * 6) * ss,
        g0, g0 * 0.95, g0 * 0.9, g1, g1, g1, 0.8, -0.9, 1.3, 0.6, -1, 1, false, 1, 1.4);
    }
    // 밑동의 낮은 연기(수평으로 퍼짐)
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const g0 = 0.1 + Math.random() * 0.06, g1 = 0.28;
      smoke.spawn(pos.x + Math.cos(a) * 2 * ss, pos.y + 0.5, pos.z + Math.sin(a) * 2 * ss,
        Math.cos(a) * (5 + Math.random() * 6) * ss, 1 + Math.random() * 2, Math.sin(a) * (5 + Math.random() * 6) * ss,
        2.5 + Math.random() * 2, (2.5 + Math.random() * 1.5) * ss, (8 + Math.random() * 3) * ss,
        g0, g0, g0, g1, g1, g1, 0.7, -0.2, 2.2, 0.8, -1, 1, false, 1, 0.8);
    }
    // 불티/파편
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2, sp = (8 + Math.random() * 20) * ss;
      fire.spawn(pos.x, pos.y + 1, pos.z,
        Math.cos(a) * sp, 8 + Math.random() * 16 * ss, Math.sin(a) * sp,
        0.7 + Math.random() * 0.9, 0.5, 0.12,
        3, 2.2, 1, 2, 0.6, 0.1, 0.95, 14, 0.5, 0, 3, 0);
    }
    const nChip = Math.round(18 * ss);
    for (let i = 0; i < nChip; i++) {
      const a = Math.random() * Math.PI * 2, sp = (5 + Math.random() * 16) * ss;
      this.chips.spawn(pos.x + R(2 * ss), pos.y + 1 + R(2), pos.z + R(2 * ss),
        Math.cos(a) * sp, 8 + Math.random() * 16 * ss, Math.sin(a) * sp,
        0.4 + Math.random() * 1.6, 5 + Math.random() * 3, 0.5 + Math.random() * 0.8);
    }
    if (pos.y < 6) {
      this.decals.spawn(pos.x, 0.06, pos.z, 2 * ss, 22 * ss, 1.6, 0.6, 3, 0, 1);
      this.decals.spawn(pos.x, 0.06, pos.z, 1 * ss, 12 * ss, 1.1, 0.5, 0, 0, 1);
      this.decals.spawn(pos.x, 0.06, pos.z, 4 * ss, 9 * ss, 6, 0.55, 1, R(0.3), 0);
    }
  }

  fireOnShip(ship) {
    if (!ship || this._fires.has(ship)) return;
    const L = ship.spec.length, B = ship.spec.beam;
    // 함선 로컬 발화점 2~3곳(선체 길이에 비례) — 불이 특정 위치에서 타오르는 느낌
    const nS = L > 24 ? 3 : 2;
    const spots = [];
    for (let i = 0; i < nS; i++) {
      spots.push({ x: R(B * 0.5), z: (i - (nS - 1) / 2) * L * 0.28 + R(L * 0.12), ph: Math.random() * 10, s: 0.8 + Math.random() * 0.5 });
    }
    this._fires.set(ship, { deadT: 0, accF: 0, accS: 0, accE: 0, accL: 0, spots, light: null, fade: 0, out: false, d2: 0 });
  }

  // 화재 PointLight 재배정: 카메라 근접순으로 fireSlots(4)개만 실제 라이트를 받는다.
  // 히스테리시스(새 후보가 보유자보다 확실히 가까울 때만 교체) + 페이드아웃 후 인계 → 깜빡거리는 재배정 없음.
  _assignFireLights(dt) {
    const cam = this._cam();
    let holders = 0;
    for (const [ship, st] of this._fires) {
      const dx = ship.pos.x - cam.x, dy = ship.pos.y - cam.y, dz = ship.pos.z - cam.z;
      st.d2 = dx * dx + dy * dy + dz * dz;
      if (st.light) holders++;
      // 페이드(획득 0.5s 인, 인계 0.3s 아웃)
      if (st.light && !st.out) st.fade = Math.min(1, st.fade + dt * 2);
      else if (st.light && st.out) {
        st.fade -= dt * 3.3;
        if (st.fade <= 0) { this.lights.release(st.light); st.light = null; st.out = false; st.fade = 0; holders--; }
      }
    }
    this._lightAssignT += dt;
    if (this._lightAssignT < 0.3) return;
    this._lightAssignT = 0;
    // 후보(라이트 없음)를 가까운 순으로, 보유자를 먼 순으로
    const cands = [], held = [];
    for (const [ship, st] of this._fires) {
      if (ship.removed) continue;
      if (st.light) { if (!st.out) held.push(st); } else cands.push(st);
    }
    if (!cands.length) return;
    cands.sort((a, b) => a.d2 - b.d2);
    held.sort((a, b) => b.d2 - a.d2);
    const slots = this.lights.fireSlots;
    let free = slots - holders;
    let hi = 0;
    for (const st of cands) {
      if (free > 0) {
        st.light = this.lights.acquireFire(st);
        if (st.light) { st.fade = 0; st.out = false; free--; }
        continue;
      }
      // 슬롯이 없으면 가장 먼 보유자보다 확실히 가까울 때만(거리 0.7배 이하) 인계 시작
      const far = held[hi];
      if (far && st.d2 < far.d2 * 0.5) { far.out = true; hi++; }
      else break;
    }
  }

  // 거북선 용머리 연기(짙은 유황 연기 + 불씨)
  smokeTrail(pos) {
    for (let i = 0; i < 5; i++) {
      const g0 = 0.16 + Math.random() * 0.06, g1 = 0.34;
      this.smoke.spawn(pos.x + R(0.8), pos.y + R(0.5), pos.z + R(0.8),
        R(1.4), 1 + Math.random() * 1.6, R(1.4),
        1.6 + Math.random() * 1.4, 0.8 + Math.random() * 0.5, 3.6 + Math.random() * 1.6,
        g0, g0 * 0.9, g0 * 0.8, g1, g1, g1, 0.6, -0.4, 1.4, 0.9, -1, 1, false, 0.8, 0.8);
    }
    this.fire.spawn(pos.x, pos.y, pos.z, R(0.6), 1.5, R(0.6),
      0.3, 1.2, 0.3, 3, 1.6, 0.5, 1.5, 0.4, 0.08, 0.8, 0, 2, 0, 0, 0);
    for (let i = 0; i < 3; i++) {
      this.fire.spawn(pos.x, pos.y, pos.z, R(3), 1 + Math.random() * 3, R(3),
        0.5 + Math.random() * 0.5, 0.25, 0.06, 3, 2, 0.9, 2, 0.6, 0.1, 0.9, 5, 0.6, 0, 3, 0);
    }
  }

  // 포탄 궤적: 얇고 옅은 회색 연기가 잠시 공중에 남는다
  ballTrail(pos) {
    const g0 = 0.46 + Math.random() * 0.08;
    this.smoke.spawn(pos.x + R(0.3), pos.y + R(0.3), pos.z + R(0.3), R(0.4), 0.5 + Math.random() * 0.4, R(0.4),
      1.2 + Math.random() * 0.6, 0.6, 2.8 + Math.random() * 0.8,
      g0, g0, g0, 0.56, 0.56, 0.58, 0.3, -0.05, 0.9, 0.5, -1, 1, false, 0.6, 0.15);
  }

  wakeFor(ship) {
    if (!ship || this._wakes.has(ship)) return;
    if (!this._ocean && ship.ocean) this.setOcean(ship.ocean);
    const rib = new WakeRibbon(this.scene, this._ribMat);
    rib.baseW = ship.spec.beam * 0.5;
    this._wakes.set(ship, { bow: 0, bub: 0, swirl: 0, sideFoam: 0, rib });
  }

  // 씬의 태양/반구광을 읽어 연기 라이팅 유니폼 갱신(0.25초마다)
  _syncLighting(dt) {
    this._lightScanT += dt;
    if (this._lightScanT < 0.25) return;
    this._lightScanT = 0;
    let sun = null, hemi = null;
    for (const o of this.scene.children) {
      if (!sun && o.isDirectionalLight) sun = o;
      else if (!hemi && o.isHemisphereLight) hemi = o;
      if (sun && hemi) break;
    }
    const u = this._lightU;
    if (sun) {
      _v.copy(sun.position);
      if (sun.target) _v.sub(sun.target.position);
      if (_v.lengthSq() > 1e-4) u.uSunDir.value.copy(_v.normalize());
      u.uSunCol.value.copy(sun.color).multiplyScalar(sun.intensity * 0.85);
    }
    if (hemi) {
      u.uAmbSky.value.copy(hemi.color).multiplyScalar(hemi.intensity * 0.9 + 0.1);
      u.uAmbGround.value.copy(hemi.groundColor).multiplyScalar(hemi.intensity * 0.9 + 0.05);
    }
    // 수면 거품색: 바다 셰이더의 foamCol과 같은 식(하늘 반사 + 태양광)으로 맞추되,
    // 블룸 문턱(≈0.85) 아래로 클램프해 항적/데칼이 번쩍이지 않게 한다.
    const oc = this._ocean && this._ocean.uniforms;
    if (oc && oc.uSkyHorizon && oc.uSkyZenith && oc.uSunLight && oc.uSunDir) {
      _col.copy(oc.uSkyHorizon.value).multiplyScalar(0.55 * 0.9);
      _col.add(_col2.copy(oc.uSkyZenith.value).multiplyScalar(0.45 * 0.9));
      _col.add(_col2.copy(oc.uSunLight.value).multiplyScalar(0.5 * Math.max(0, oc.uSunDir.value.y)));
    } else {
      const sunY = Math.max(0, u.uSunDir.value.y);
      _col.copy(u.uSunCol.value).multiplyScalar(sunY * 0.6).add(u.uAmbSky.value).multiplyScalar(0.9);
    }
    const mx = Math.max(_col.r, _col.g, _col.b, 1e-3);
    if (mx > 0.78) _col.multiplyScalar(0.78 / mx);
    this._ribMat.uniforms.uCol.value.copy(_col);
    this._ribMat.uniforms.uLight.value = 1;
    this.decals.mesh.material.uniforms.uCol.value.copy(_col);
    this._surfLight = 1;
  }

  _updateFires(dt, T) {
    for (const [ship, st] of this._fires) {
      if (ship.removed) { this.lights.release(st.light); this._fires.delete(ship); continue; }
      let k = 1;
      if (ship.dead) {
        st.deadT += dt;
        k = 1 - st.deadT / 3.2;
        if (k <= 0) { this.lights.release(st.light); this._fires.delete(ship); continue; }
      }
      const deckY = (ship.group.userData && ship.group.userData.deckY) || 2.5;
      const spots = st.spots;
      // 라이트 추적(배정은 _assignFireLights — 카메라 근접순)
      if (st.light) {
        _v.set(0, deckY + 3, 0);
        ship.group.localToWorld(_v);
        st.light.light.position.copy(_v);
        st.light.i0 = 240 * k * (spots.length / 3 + 0.4) * st.fade;
      }
      const rate = k * (0.7 + spots.length * 0.3);
      st.accF += dt * 34 * rate;
      st.accS += dt * 9 * rate;
      st.accE += dt * 10 * rate;
      st.accL += dt * 12 * rate;
      st.accG = (st.accG || 0) + dt * 7 * rate;
      while (st.accF >= 1) {
        st.accF -= 1;
        const sp = spots[Math.floor(Math.random() * spots.length)];
        const flick = 0.75 + 0.35 * Math.sin(T * 9 + sp.ph) * Math.sin(T * 3.7 + sp.ph * 2);
        _v.set(sp.x + R(2.2 * sp.s), deckY + 0.1, sp.z + R(2.8 * sp.s));
        ship.group.localToWorld(_v);
        // 불꽃 혀: 위로 가속, 뜨거운 노랑→주황→어두운 적색. 크기는 멱분포(대부분 2~4m, 가끔 6.5m 큰 혀) —
        // 균일 크기의 '같은 방울 열'을 깨고, 셰이더가 나이에 따라 가늘고 길게 늘리며 흔든다(uWarp).
        const big = Math.pow(Math.random(), 1.7);
        const s0 = (2.2 + 4.4 * big) * sp.s * flick;
        this.fire.spawn(_v.x, _v.y + 0.8, _v.z, R(1), 2.2 + Math.random() * 2.6 + big * 1.5, R(1),
          0.5 + Math.random() * 0.6 + big * 0.3, s0, s0 * 0.3,
          2.9, 1.55, 0.35, 1.4, 0.26, 0.02, 0.85, -6.5, 1.6, 0, 2, 0, true, 0.15, 1.7);
      }
      while (st.accL >= 1) {
        st.accL -= 1;
        // 짧은 혀(lick): 작고 빠르게 솟았다 사라지는 불꽃 — 근접에서 불길이 '핥는' 잔움직임
        const sp = spots[Math.floor(Math.random() * spots.length)];
        _v.set(sp.x + R(2.6 * sp.s), deckY + 0.3, sp.z + R(3.2 * sp.s));
        ship.group.localToWorld(_v);
        const s0 = (1.2 + Math.random() * 1.6) * sp.s;
        this.fire.spawn(_v.x, _v.y + 0.5, _v.z, R(0.8), 3.5 + Math.random() * 3, R(0.8),
          0.22 + Math.random() * 0.25, s0, s0 * 0.4,
          3, 1.9, 0.6, 1.8, 0.5, 0.06, 0.75, -8, 1.2, 0, 2, 0, true, 0.1, 2.5);
      }
      while (st.accG >= 1) {
        st.accG -= 1;
        // 불덩이 글로우(부드러운 주황 코어, 짧게) — 불꽃 밑동을 채우고 멀리서 밝은 덩어리로 읽힌다
        const sp = spots[Math.floor(Math.random() * spots.length)];
        _v.set(sp.x + R(1.4 * sp.s), deckY + 1, sp.z + R(1.8 * sp.s));
        ship.group.localToWorld(_v);
        this.fire.spawn(_v.x, _v.y, _v.z, R(0.4), 1 + Math.random() * 1.2, R(0.4),
          0.45 + Math.random() * 0.35, (5 + Math.random() * 3.5) * sp.s, (3 + Math.random()) * sp.s,
          2.4, 1, 0.22, 1.5, 0.38, 0.05, 0.42, -1, 2, 0.4, 0, 0, false, 0, 0);
      }
      while (st.accS >= 1) {
        st.accS -= 1;
        const sp = spots[Math.floor(Math.random() * spots.length)];
        _v.set(sp.x + R(2 * sp.s), deckY + 2.5, sp.z + R(2.4 * sp.s));
        ship.group.localToWorld(_v);
        // 검은 연기 기둥: 크게 부풀며 높이 올라가 바람에 기운다(5~8초)
        const g0 = 0.05 + Math.random() * 0.03, g1 = 0.2 + Math.random() * 0.06;
        this.smoke.spawn(_v.x, _v.y, _v.z, R(1.4), 3 + Math.random() * 2.2, R(1.4),
          5 + Math.random() * 3, (2.2 + Math.random() * 1.4) * sp.s, (12 + Math.random() * 5) * sp.s,
          g0, g0, g0, g1, g1, g1, 0.75 * k, -0.75, 0.75, 0.55, -1, 1, false, 1.1, 1.3);
      }
      while (st.accE >= 1) {
        st.accE -= 1;
        const sp = spots[Math.floor(Math.random() * spots.length)];
        _v.set(sp.x + R(1.5), deckY + 0.6, sp.z + R(2));
        ship.group.localToWorld(_v);
        // 불씨: 작은 밝은 점, 상승+난류, 수명 짧음
        this.fire.spawn(_v.x, _v.y, _v.z, R(2.5), 3.5 + Math.random() * 5, R(2.5),
          1 + Math.random() * 1.4, 0.45, 0.08,
          3, 1.9, 0.7, 2, 0.5, 0.05, 0.9, -1.5, 0.8, 0, 3, 0, false, 0.6, 3.5);
      }
    }
  }

  _updateWakes(dt, T) {
    const ocean = this._ocean;
    for (const [ship, st] of this._wakes) {
      if (ship.removed) { st.rib.dispose(this.scene); this._wakes.delete(ship); continue; }
      const L = ship.spec.length, B = ship.spec.beam;
      const sinH = Math.sin(ship.heading), cosH = Math.cos(ship.heading);
      const px = ship.pos.x, py = ship.pos.y, pz = ship.pos.z;
      const sp = ship.speed;

      if (ship.dead) {
        st.rib.update(px - sinH * L * 0.48, pz - cosH * L * 0.48, cosH, -sinH, 0, this._T, false);
        // 침몰: 선체 윤곽을 도는 거품 소용돌이 + 기포 + 큰 기포 파열 + 부유 잔해 + 링 (+ 화재선 증기)
        if (ship.sinkT < 8.5) {
          const k = 1 - ship.sinkT / 9;
          const sT = ship.sinkT;
          const burning = this._fires.has(ship);
          // (a) 잔거품: 선체 안쪽에서 보글보글 올라와 터지는 작은 기포
          st.bub += dt * 22 * k;
          while (st.bub >= 1) {
            st.bub -= 1;
            const u = R(L * 0.85), lat = R(B * 1.1);
            const x = px + sinH * u + cosH * lat;
            const z = pz + cosH * u - sinH * lat;
            const h = ocean ? ocean.getHeightAt(x, z, T) : 0;
            this.spray.spawn(x, h + 0.25, z, R(0.6), 1.2 + Math.random() * 1.6, R(0.6),
              0.7 + Math.random() * 0.7, 0.6, 2.2,
              0.9, 0.94, 0.98, 0.85, 0.9, 0.95, 0.7, 3, 1.5, 0.5, -1, 0.7, false, 0, 0);
          }
          // (b) 선체 윤곽 소용돌이: 흘수선 타원을 따라 도는 낮은 거품(접선 속도) — 침몰이 진행될수록 안쪽으로 조여든다
          st.vort = (st.vort || 0) + dt * 16 * (0.6 + 0.4 * k);
          st.vAng = (st.vAng || 0);
          while (st.vort >= 1) {
            st.vort -= 1;
            st.vAng += 2.399; // 황금각 — 고르게 흩어지되 회전 방향은 유지
            const th = st.vAng;
            const shrink = Math.max(0.35, 1 - sT * 0.06);
            const ru = L * 0.5 * shrink * (0.92 + Math.random() * 0.2), rl = B * 0.62 * shrink * (0.9 + Math.random() * 0.25);
            const u = Math.cos(th) * ru, lat = Math.sin(th) * rl;
            const x = px + sinH * u + cosH * lat;
            const z = pz + cosH * u - sinH * lat;
            // 접선 방향(반시계) + 약간 안쪽으로 빨려듦
            const tu = -Math.sin(th) * ru, tl = Math.cos(th) * rl;
            const tn = Math.hypot(tu, tl) || 1;
            const vs = 1.1 + Math.random() * 0.8;
            const vu = (tu / tn) * vs - Math.cos(th) * 0.35, vl = (tl / tn) * vs - Math.sin(th) * 0.35;
            const h = ocean ? ocean.getHeightAt(x, z, T) : 0;
            this.spray.spawn(x, h + 0.15, z, sinH * vu + cosH * vl, 0.15 + Math.random() * 0.25, cosH * vu - sinH * vl,
              1.7 + Math.random() * 1.3, 1.3, 3 + Math.random() * 1,
              0.86, 0.9, 0.95, 0.78, 0.84, 0.9, 0.55, 0.25, 0.9, 0.35, -1, 0.7, false, 0, 0);
          }
          // 큰 소용돌이 데칼(선체 중심, 회전) — 3.2초마다 갱신해 침몰 내내 유지
          st.bigSwirl = (st.bigSwirl || 0) - dt;
          if (st.bigSwirl <= 0 && sT < 7.5) {
            st.bigSwirl = 3.2;
            const r0 = Math.max(4, L * 0.32), r1 = Math.max(6, L * 0.55);
            this.decals.spawn(px, 0, pz, r0, r1, 4.2, 0.34 * (0.5 + 0.5 * k), 2, 0.42, 0);
          }
          st.swirl += dt * 3 * k;
          while (st.swirl >= 1) {
            st.swirl -= 1;
            const u = R(L * 0.7), lat = R(B * 0.8);
            const x = px + sinH * u + cosH * lat;
            const z = pz + cosH * u - sinH * lat;
            const r = 3 + Math.random() * 4;
            if (Math.random() < 0.5) this.decals.spawn(x, 0, z, r, r * 1.6, 3.5, 0.5, 2, (Math.random() < 0.5 ? -1 : 1) * 0.5, 0);
            else this.decals.spawn(x, 0, z, r * 0.7, r * 1.4, 2.8, 0.45, 1, 0, 0);
          }
          // (c) 큰 기포 파열: 갇힌 공기가 덩어리로 올라와 수면을 돔처럼 밀어올리고 터진다 — 돔 + 얇은 링 + 물방울 + 잔거품
          st.bigBub = (st.bigBub || 0) + dt * (0.9 + 0.9 * Math.min(1, sT / 3)) * (sT > 0.6 ? 1 : 0);
          while (st.bigBub >= 1) {
            st.bigBub -= 1;
            const u = R(L * 0.7), lat = R(B * 0.9);
            const x = px + sinH * u + cosH * lat;
            const z = pz + cosH * u - sinH * lat;
            const h = ocean ? ocean.getHeightAt(x, z, T) : 0;
            const bs = 1.4 + Math.random() * 1.6;
            // 돔(밝은 물덩어리가 솟았다 주저앉음)
            this.spray.spawn(x, h + 0.2, z, 0, 1.6 + bs * 0.4, 0, 0.42 + Math.random() * 0.15, bs * 0.9, bs * 2.2,
              0.92, 0.95, 0.98, 0.84, 0.9, 0.95, 0.85, 3, 0.6, 0, 0, 0.7, false, 0, 0);
            // 파열 링(얇은 링이 빠르게 퍼짐) + 거품 패치 잔류
            this.decals.spawn(x, 0, z, bs * 0.5, bs * 2.6, 0.9, 0.55, 3, 0, 1);
            this.decals.spawn(x + R(0.5), 0, z + R(0.5), bs * 0.6, bs * 1.6, 2.4, 0.5, 1, R(0.3), 1);
            // 물방울(튀어오름)
            for (let i = 0; i < 6; i++) {
              const a = Math.random() * Math.PI * 2, rr = 0.6 + Math.random() * 1.6;
              this.spray.spawn(x, h + 0.3, z, Math.cos(a) * rr * bs, (2.5 + Math.random() * 3) * Math.sqrt(bs), Math.sin(a) * rr * bs,
                0.5 + Math.random() * 0.4, 0.28, 0.5, 1, 1, 1, 0.9, 0.95, 1, 0.9, 14, 0.3, 0, 3, 0.4, false, 0, 0);
            }
            // 함께 올라오는 잔거품 무리
            for (let i = 0; i < 4; i++) {
              this.spray.spawn(x + R(bs), h + 0.2, z + R(bs), R(0.5), 0.6 + Math.random() * 0.8, R(0.5),
                0.7 + Math.random() * 0.5, 0.5, 1.6, 0.9, 0.94, 0.98, 0.85, 0.9, 0.95, 0.6, 2, 1.2, 0.5, -1, 0.7, false, 0, 0);
            }
          }
          // (d) 부유 잔해: 침몰 시작 때 선체 주위로 널판·잔해가 흩어지고, 이후에도 안에서 떠오른다(길게 부유)
          if (!st.debris) {
            st.debris = true;
            const nD = Math.round(10 + L * 0.35);
            for (let i = 0; i < nD; i++) {
              const u = R(L * 1.0), lat = R(B * 1.6);
              const x = px + sinH * u + cosH * lat;
              const z = pz + cosH * u - sinH * lat;
              const h = ocean ? ocean.getHeightAt(x, z, T) : 0;
              // 바깥쪽으로 천천히 밀려나감
              const ox = cosH * lat, oz = -sinH * lat;
              const on = Math.hypot(ox, oz) || 1;
              this.chips.spawn(x, h + 0.05, z, (ox / on) * 0.5 + R(0.3), 0, (oz / on) * 0.5 + R(0.3),
                1.2 + Math.random() * 2.6, 60, 0.55 + Math.random() * 0.6, 9 + Math.random() * 7, true);
            }
          }
          st.debrisT = (st.debrisT || 0) + dt * 1.1 * k;
          while (st.debrisT >= 1) {
            st.debrisT -= 1;
            const u = R(L * 0.7), lat = R(B * 0.9);
            const x = px + sinH * u + cosH * lat;
            const z = pz + cosH * u - sinH * lat;
            const h = ocean ? ocean.getHeightAt(x, z, T) : 0;
            // 아래에서 솟구쳐 올라와 착수 후 부유
            this.chips.spawn(x, h - 0.4, z, R(0.6), 2.2 + Math.random() * 2, R(0.6),
              0.9 + Math.random() * 2, 30, 0.6 + Math.random() * 0.6, 7 + Math.random() * 6, false);
          }
          // (e) 불타던 배: 물이 닿는 곳에서 흰 증기가 쉭 올라온다
          if (burning && sT < 5) {
            st.steam = (st.steam || 0) + dt * 6 * k;
            while (st.steam >= 1) {
              st.steam -= 1;
              const u = R(L * 0.6), lat = R(B * 0.7);
              const x = px + sinH * u + cosH * lat;
              const z = pz + cosH * u - sinH * lat;
              const h = ocean ? ocean.getHeightAt(x, z, T) : 0;
              const g0 = 0.62 + Math.random() * 0.1;
              this.smoke.spawn(x, h + 0.4, z, R(0.8), 2.2 + Math.random() * 2, R(0.8),
                1.6 + Math.random() * 1.2, 1.2, 4.5 + Math.random() * 2,
                g0, g0, g0 * 1.02, 0.7, 0.7, 0.72, 0.5, -0.5, 1.4, 0.7, -1, 1, false, 0.9, 1);
            }
          }
          if (ship.sinkT < 3 && Math.random() < dt * 1.5) {
            this.decals.spawn(px, 0, pz, B * 0.6, L * 0.9, 2.5, 0.4, 0, 0, 1);
          }
          // 침몰 지점의 큰 거품 패치(지속)
          if (Math.random() < dt * 0.8) this.decals.spawn(px + R(L * 0.4), 0, pz + R(L * 0.4), B * 0.8, B * 1.4, 4, 0.5, 1, R(0.2), 0);
        }
        continue;
      }

      // 리본 항적(선미)
      const stX = px - sinH * L * 0.48, stZ = pz - cosH * L * 0.48;
      st.rib.update(stX, stZ, cosH, -sinH, sp, this._T, sp > 0.3);

      // 선미 중앙 거품 교란: 낮게 깔린 흰 물보라가 선미에서 떨어져 나와 잠시 남는다(리본 중앙 밝은 띠에 부피감)
      if (sp > 1) {
        st.stern = (st.stern || 0) + dt * (sp - 0.8) * 2.4;
        while (st.stern >= 1) {
          st.stern -= 1;
          const lat = R(B * 0.6);
          const x = stX + cosH * lat, z = stZ - sinH * lat;
          const h = ocean ? ocean.getHeightAt(x, z, T) : py;
          this.spray.spawn(x, h + 0.2, z,
            -sinH * 0.6 + R(0.4), 0.25 + Math.random() * 0.4, -cosH * 0.6 + R(0.4),
            1.4 + Math.random() * 1, 1.4, 3 + Math.random() * 1.2,
            0.82, 0.87, 0.92, 0.72, 0.79, 0.86, 0.26, 0.5, 1.2, 0.3, -1, 0.7, false, 0, 0);
        }
      }

      // 선수 물보라: 속도 비례, 좌우로 갈라져 뒤로 흐름
      if (sp > 1.2) {
        st.bow += dt * (sp - 1.2) * (4.5 + B * 0.2);
        while (st.bow >= 1) {
          st.bow -= 1;
          const sgn = Math.random() < 0.5 ? -1 : 1;
          const u = L * (0.36 + Math.random() * 0.1), lat = sgn * B * (0.38 + Math.random() * 0.1);
          const x = px + sinH * u + cosH * lat;
          const z = pz + cosH * u - sinH * lat;
          const vlat = sgn * (1.2 + Math.random() * 2.2) * Math.min(1.5, sp / 4);
          this.spray.spawn(x, py + 0.35, z,
            sinH * sp * 0.25 + cosH * vlat, 1.4 + Math.random() * 2.6 * Math.min(1.5, sp / 4), cosH * sp * 0.25 - sinH * vlat,
            0.5 + Math.random() * 0.45, 0.7, 2.6,
            0.86, 0.9, 0.94, 0.78, 0.84, 0.9, 0.7, 9, 0.6, 0.6, -1, 0.7, false, 0, 0);
        }
        // 선수파 거품 패치(수면 데칼, 짧게 남아 뒤로 흘러가는 흰 파도)
        st.bowFoam = (st.bowFoam || 0) + dt * (sp - 1) * 0.9;
        while (st.bowFoam >= 1) {
          st.bowFoam -= 1;
          const sgn = Math.random() < 0.5 ? -1 : 1;
          const u = L * (0.3 + Math.random() * 0.12), lat = sgn * B * (0.5 + Math.random() * 0.2);
          const x = px + sinH * u + cosH * lat;
          const z = pz + cosH * u - sinH * lat;
          this.decals.spawn(x, py + 0.05, z, B * 0.25, B * (0.45 + 0.1 * Math.min(1, sp / 5)), 1.6, 0.55, 1, 0, 1);
        }
        // 뱃전 거품띠(선체 옆으로 흘러가는 낮은 흰 거품)
        st.sideFoam += dt * (sp - 1) * 2.2;
        while (st.sideFoam >= 1) {
          st.sideFoam -= 1;
          const sgn = Math.random() < 0.5 ? -1 : 1;
          const u = L * (R(0.6)), lat = sgn * B * (0.55 + Math.random() * 0.15);
          const x = px + sinH * u + cosH * lat;
          const z = pz + cosH * u - sinH * lat;
          this.spray.spawn(x, py + 0.15, z,
            -sinH * 0.5, 0.05, -cosH * 0.5,
            1.2 + Math.random() * 0.8, 1, 3,
            0.84, 0.88, 0.93, 0.76, 0.82, 0.88, 0.4, 0.2, 1, 0.3, -1, 0.7, false, 0, 0);
        }
      }
    }
  }

  update(dt) {
    dt = Math.min(dt, 0.05);
    this._T += dt;
    const ocean = this._ocean;
    const T = ocean && ocean.uniforms && ocean.uniforms.uTime ? ocean.uniforms.uTime.value : this._T;
    this._Tw = T; // 바다 시각(getHeightAt용)
    this._syncLighting(dt);
    // 점 크기 스케일(uScale)은 각 풀의 onBeforeRender 가 타깃별로 설정
    for (const P of [this.fire, this.smoke, this.spray]) {
      P.mat.uniforms.uTime.value = this._T; // 셰이더 난류/깜빡임 시계(단조)
    }
    if (!this._waveBound) {
      // 바다 미바인딩: 파형 uniform 을 직접 채움(uTime 만 — 폭풍/섬은 0)
      this._ribMat.uniforms.uTime.value = T;
      this.decals.mesh.material.uniforms.uTime.value = T;
    }

    this._assignFireLights(dt);
    this._updateFires(dt, T);
    this._updateWakes(dt, T);
    this.fire.update(dt, T, this.wind);
    this.smoke.update(dt, T, this.wind);
    this.spray.update(dt, T, this.wind);
    this.chips.update(dt, ocean, T);
    this.decals.update(dt, this._surfLight, ocean, T);
    this.lights.update(dt, T);
    // 파티클 셰이더용 포인트라이트 유니폼
    const pl = this._lightU.uPL.value, plc = this._lightU.uPLc.value;
    for (let i = 0; i < 6; i++) {
      const it = this.lights.items[i];
      const L = it.light;
      pl[i].set(L.position.x, L.position.y, L.position.z, it.mode === 0 ? 0 : L.intensity * 0.12);
      plc[i].copy(L.color);
    }
  }

  // 선택: 씬에서 제거하고 고유 지오메트리를 해제(공유 텍스처/지오메트리는 유지)
  dispose() {
    for (const [, st] of this._wakes) st.rib.dispose(this.scene);
    this._wakes.clear();
    this._fires.clear();
    for (const P of [this.fire, this.smoke, this.spray]) { this.scene.remove(P.points); P.points.geometry.dispose(); P.mat.dispose(); }
    this.scene.remove(this.chips.mesh); this.chips.mesh.material.dispose();
    this.scene.remove(this.decals.mesh); this.decals.mesh.geometry.dispose(); this.decals.mesh.material.dispose();
    for (const it of this.lights.items) { this.scene.remove(it.light); it.light.dispose?.(); }
    this._ribMat.dispose();
  }

  // 통계(디버그): 활성 파티클/파편/데칼 수
  get stats() {
    return { fire: this.fire.n, smoke: this.smoke.n, spray: this.spray.n, chips: this.chips.n, decals: this.decals.mesh.count, ribbons: this._wakes.size };
  }
}
