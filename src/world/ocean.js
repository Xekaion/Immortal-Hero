// 바다 v3 — SPEC2 C절 + 3라운드
//  · Gerstner 5파(WAVE_DEFS)는 CPU(getHeightAt)와 GPU 정점 셰이더가 같은 상수·같은 식을 공유(정합 절대 유지)
//  · v2: 섬 근처 파고 감쇠(CPU/GPU 동시 반영), 해안 거품띠·쇄파선·얕은 물 색, 반사 벡터 기준 하늘 그라디언트,
//        2옥타브 절차 노멀(+스파클 옥타브), 이방성 Beckmann 태양 글리터, SSS/프레넬, 야코비안 기반 화이트캡,
//        폭풍 스프레이 줄무늬, 함선 그림자 수신(three 그림자맵 청크), 카메라 중심 비균일(가까울수록 촘촘) 격자
//  · v3: 평면 반사(renderReflection(renderer, scene, camera) — 매 프레임 메인 렌더 직전 호출. 반해상도 RGBA8 RT, 미러 카메라 +
//        사교 근평면 클리핑, 뷰공간 노멀 왜곡 + 밉 블러 + 분석 하늘과 블렌드. 옵션 ocean.reflection = { enabled, scale, strength, distort, every }.
//        미호출/비활성 시 uReflOn=0 → 기존 분석적 하늘 반사로 자동 폴백),
//        선체 접촉 거품/그늘(setShips(list) — 최대 24척, 함선 로컬 둥근 박스 SDF, 속도 비례 선수 거품, 침몰 확산 링),
//        파형 GLSL export(OCEAN_WAVE_GLSL / getWaveUniforms() — 항적 리본 등이 정점 셰이더에서 동일 파형을 쓴다)
import * as THREE from 'three';

// Gerstner 파라미터 — CPU(getHeightAt)와 정점 셰이더가 동일 상수를 공유한다.
const G = 9.81;
const NW = 5;
// 첨도(가로 변위) 총합은 반드시 1 미만 — Gerstner 루프 방지 + CPU 역추적 수렴 보장
export const STEEP0 = 0.5;
export const STEEP1 = 0.22;
export const WAVE_DEFS = [
  { dir: 0.35, amp: 0.42, len: 58.0 },
  { dir: 2.2, amp: 0.3, len: 31.0 },
  { dir: 4.3, amp: 0.19, len: 17.5 },
  { dir: 1.1, amp: 0.13, len: 9.6 },
  { dir: 5.3, amp: 0.1, len: 5.3 },
];
const WAVES = WAVE_DEFS.map((w) => {
  const k = (Math.PI * 2) / w.len;
  return {
    dx: Math.cos(w.dir),
    dz: Math.sin(w.dir),
    a: w.amp,
    k,
    o: Math.sqrt(G * k),
    fs: w.len * 13,
    fe: w.len * 32,
  };
});
const AMP_SUM = WAVE_DEFS.reduce((s, w) => s + w.amp, 0);
export const STORM_AMP = 1.6; // amp 배율 = 1 + storm * STORM_AMP (잔잔 ~1.1m, 폭풍 ~3m)
export const MAX_ISLANDS = 16;
export const MAX_SHIPS = 24; // 선체 접촉 거품용 함선 uniform 슬롯
// 섬 파고 감쇠: 중심거리 d 가 r*ATT_IN 이하면 ATT_MIN, r*ATT_OUT 이상이면 1 (smoothstep) — CPU/GPU 동일
const ATT_IN = 0.6;
const ATT_OUT = 1.5;
const ATT_MIN = 0.3;

function waveField(px, pz, t, amp, steep, out) {
  let dx = 0;
  let dy = 0;
  let dz = 0;
  for (let i = 0; i < NW; i++) {
    const w = WAVES[i];
    const ph = w.k * (w.dx * px + w.dz * pz) - w.o * t;
    const s = Math.sin(ph);
    const c = Math.cos(ph);
    const qa = steep / (w.k * NW);
    dx += w.dx * qa * c;
    dz += w.dz * qa * c;
    dy += w.a * amp * s;
  }
  out.x = dx;
  out.y = dy;
  out.z = dz;
}

const f6 = (n) => n.toFixed(6);
const GLSL_WAVES = `
const int NW = ${NW};
const vec2 WD[${NW}] = vec2[${NW}](${WAVES.map((w) => `vec2(${f6(w.dx)},${f6(w.dz)})`).join(',')});
const float WK[${NW}] = float[${NW}](${WAVES.map((w) => f6(w.k)).join(',')});
const float WO[${NW}] = float[${NW}](${WAVES.map((w) => f6(w.o)).join(',')});
const float WA[${NW}] = float[${NW}](${WAVES.map((w) => f6(w.a)).join(',')});
const vec2 WFD[${NW}] = vec2[${NW}](${WAVES.map((w) => `vec2(${f6(w.fs)},${f6(w.fe)})`).join(',')});
const float STEEP0 = ${f6(STEEP0)};
const float STEEP1 = ${f6(STEEP1)};
const float AMPN = ${f6(1 / AMP_SUM)};
const float STORM_AMP = ${f6(STORM_AMP)};
const int MAX_ISLANDS = ${MAX_ISLANDS};
uniform vec4 uIslands[${MAX_ISLANDS}]; // x, z, r, (미사용)
uniform int uIslandCount;
// 섬 근처 파고 감쇠(CPU Ocean._islandAtt 와 동일식)
float islandAtt(vec2 P) {
  float a = 1.0;
  for (int i = 0; i < MAX_ISLANDS; i++) {
    if (i >= uIslandCount) break;
    vec3 il = uIslands[i].xyz;
    a = min(a, smoothstep(il.z * ${f6(ATT_IN)}, il.z * ${f6(ATT_OUT)}, distance(P, il.xy)));
  }
  return ${f6(ATT_MIN)} + ${f6(1 - ATT_MIN)} * a;
}
`;

// 파형 GLSL(export) — 바다 정점 셰이더와 외부(항적 리본 등)가 같은 문자열을 써서 정합을 보장한다.
//  · oceanWave(P, t, storm, camDist, out disp, out nrm, out crest, out J, out att): 전체 평가
//      disp = (dx, y, dz) 변위 → 수면 점 = vec3(P.x + dx, y, P.y + dz)
//      nrm  = 큰 파도 3개의 해석 노멀(비정규화; 작은 파도 2개는 픽셀에서 더한다) / crest = 마루 지표(-1~1) / J = 야코비안
//  · oceanDisplaceD(xz, t, storm, camDist) → vec3 변위 (거리 페이드 포함 — 수면 메시와 정확히 일치)
//  · oceanDisplace(xz, t, storm) → vec3 변위 (camDist = cameraPosition 기준 자동)
//  · oceanHeight(xz, t, storm) → float 높이
//  요구 uniform: uIslands[MAX_ISLANDS](vec4 x,z,r,-), uIslandCount(int) — Ocean.getWaveUniforms() 로 같은 객체를 공유하면 됨.
//  cameraPosition 은 three ShaderMaterial 이 자동 선언한다.
export const OCEAN_WAVE_GLSL = `${GLSL_WAVES}
void oceanWave(vec2 P, float t, float storm, float camDist, out vec3 disp, out vec3 nrm, out float crest, out float J, out float att) {
  att = islandAtt(P);
  float amp = (1.0 + storm * STORM_AMP) * att;
  float steep = (STEEP0 + STEEP1 * storm) * att;
  vec2 hd = vec2(0.0);
  float y = 0.0;
  vec2 ng = vec2(0.0);
  float ny = 0.0;
  float cr = 0.0;
  float jxx = 0.0;
  float jzz = 0.0;
  float jxz = 0.0;
  for (int i = 0; i < NW; i++) {
    float fade = 1.0 - smoothstep(WFD[i].x, WFD[i].y, camDist);
    float ph = WK[i] * dot(WD[i], P) - WO[i] * t;
    float s = sin(ph);
    float c = cos(ph);
    float A = WA[i] * amp * fade;
    float qa = steep * fade / (WK[i] * float(NW));
    hd += WD[i] * (qa * c);
    y += A * s;
    // 작은 파도 2개(i>=3)의 노멀은 픽셀 셰이더에서 정확히 계산(격자 앨리어싱 방지)
    if (i < 3) {
      ng += WD[i] * (WK[i] * A * c);
      ny += WK[i] * qa * s;
    }
    cr += s * fade * WA[i] * AMPN;
    float qk = qa * WK[i] * s;
    jxx += WD[i].x * WD[i].x * qk;
    jzz += WD[i].y * WD[i].y * qk;
    jxz += WD[i].x * WD[i].y * qk;
  }
  disp = vec3(hd.x, y, hd.y);
  nrm = vec3(-ng.x, 1.0 - ny, -ng.y);
  crest = cr;
  J = (1.0 - jxx) * (1.0 - jzz) - jxz * jxz;
}
vec3 oceanDisplaceD(vec2 xz, float t, float storm, float camDist) {
  vec3 d; vec3 n; float c; float j; float a;
  oceanWave(xz, t, storm, camDist, d, n, c, j, a);
  return d;
}
vec3 oceanDisplace(vec2 xz, float t, float storm) {
  return oceanDisplaceD(xz, t, storm, distance(xz, cameraPosition.xz));
}
float oceanHeight(vec2 xz, float t, float storm) {
  return oceanDisplace(xz, t, storm).y;
}
`;

// 정점: Gerstner 변위(5파 전부) + 큰 파도 3개의 해석 노멀 + 야코비안(마루 압축→화이트캡) + 그림자 좌표 + 반사 텍스처 좌표
const VERT = `
#include <common>
#include <shadowmap_pars_vertex>
${OCEAN_WAVE_GLSL}
uniform float uTime;
uniform float uStorm;
uniform mat4 uReflMatrix;
varying vec3 vWorld;
varying vec3 vNorm;
varying float vCrest;
varying float vFogDepth;
varying float vJ;
varying float vAtt;
varying vec4 vReflCoord;

void main() {
  vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
  vec2 P = wp.xz;
  float cd = distance(P, cameraPosition.xz);

  vec3 disp;
  vec3 nrm;
  float crest;
  float J;
  float att;
  oceanWave(P, uTime, uStorm, cd, disp, nrm, crest, J, att);

  vec3 dp = vec3(wp.x + disp.x, disp.y, wp.z + disp.z);
  vNorm = nrm;
  vCrest = crest;
  vJ = J;
  vAtt = att;
  vWorld = dp;
  // 평면 반사 텍스처 좌표(미러 카메라 투영·투영 텍스처링) — 파도로 들린 점을 그대로 투영해 자연스러운 시차
  vReflCoord = uReflMatrix * vec4(dp, 1.0);

  // three 그림자맵 청크가 요구하는 이름들
  vec4 worldPosition = vec4(dp, 1.0);
  vec3 transformedNormal = (viewMatrix * vec4(normalize(vNorm), 0.0)).xyz;
  #include <shadowmap_vertex>

  vec4 mv = viewMatrix * worldPosition;
  vFogDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const FRAG = `
#include <common>
#include <packing>
#include <shadowmap_pars_fragment>
${GLSL_WAVES}
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uSSSCol;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uSkySun;
uniform vec3 uSunLight;
uniform vec3 uBodyLight;
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uStorm;
uniform vec2 uFlow;
uniform float uTime;
// 평면 반사(renderReflection) — uReflOn=0 이면 분석적 하늘색만 사용(뷰어 등 폴백)
uniform sampler2D uReflMap;
uniform float uReflOn;
uniform float uReflStrength;
uniform float uReflDistort;
// 선체 접촉 거품(setShips)
const int MAX_SHIPS = ${MAX_SHIPS};
uniform vec4 uShips[${MAX_SHIPS}];    // x, z, sin(heading), cos(heading)
uniform vec4 uShipDim[${MAX_SHIPS}];  // 흘수선 반길이, 반폭, 속도(m/s), 침몰 경과초(0=생존)
uniform int uShipCount;
varying vec3 vWorld;
varying vec3 vNorm;
varying float vCrest;
varying float vFogDepth;
varying float vJ;
varying float vAtt;
varying vec4 vReflCoord;

const vec2 WIND = WD[0];                     // 주풍향 = 가장 큰 파도 방향
const vec2 PERP = vec2(-WD[0].y, WD[0].x);   // 풍향의 수직

float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 fr = fract(p);
  fr = fr * fr * (3.0 - 2.0 * fr);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, fr.x), mix(c, d, fr.x), fr.y);
}
// 값 노이즈 + 해석적 기울기(x: 값, yz: d/dp) — 노멀 생성용
vec3 noised(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec2 du = 6.0 * f * (1.0 - f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  float k1 = b - a;
  float k2 = c - a;
  float k3 = a - b - c + d;
  return vec3(a + k1 * u.x + k2 * u.y + k3 * u.x * u.y, du * vec2(k1 + k3 * u.y, k2 + k3 * u.x));
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p = p * 2.13 + vec2(17.31, 9.27);
    a *= 0.5;
  }
  return v;
}
// 풍향 기준 비등방 좌표(잔물결 마루가 바람에 가로로 길게 늘어지도록)
vec2 aniso(vec2 P, float sw, float sp) {
  return vec2(dot(P, WIND) * sw, dot(P, PERP) * sp);
}
vec2 back(vec2 g, float sw, float sp) {
  return WIND * (sw * g.x) + PERP * (sp * g.y);
}
// 반사 벡터 방향의 하늘색: 수평선→천정 그라디언트 + 방위 변주(태양 반대편 수평선은 차갑고 어둡게) + 태양 주변 광륜
vec3 skyAt(vec3 d) {
  float up = pow(clamp(d.y, 0.0, 1.0), 0.42);
  vec2 dh = normalize(d.xz + vec2(1e-4, 0.0));
  vec2 sh = normalize(uSunDir.xz + vec2(1e-4, 0.0));
  float toSun = dot(dh, sh) * 0.5 + 0.5;                       // 1: 태양 쪽 수평선, 0: 반대편
  float lowSun = 1.0 - clamp(uSunDir.y * 2.5, 0.0, 1.0);        // 태양이 낮을수록 방위 대비 큼
  vec3 awayHz = mix(uSkyHorizon, uSkyZenith, 0.55) * 0.9;
  vec3 hz = mix(uSkyHorizon, awayHz, (1.0 - toSun * toSun) * (0.35 + 0.5 * lowSun));
  vec3 c = mix(hz, uSkyZenith, up);
  float sa = pow(max(dot(d, uSunDir), 0.0), 18.0);
  return c + uSkySun * sa * 0.5;
}

void main() {
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / max(dist, 1e-3);
  vec3 L = uSunDir;
  vec2 P = vWorld.xz;
  float amp = (1.0 + uStorm * STORM_AMP) * vAtt;
  float steep = (STEEP0 + STEEP1 * uStorm) * vAtt;
  float sunUp = clamp(L.y * 3.0 + 0.15, 0.0, 1.0);

  // 1) 기하 노멀: 정점(큰 파도 3개) + 픽셀에서 작은 파도 2개를 해석적으로 추가
  vec3 Ng = vNorm;
  for (int i = 3; i < NW; i++) {
    float fade = 1.0 - smoothstep(WFD[i].x, WFD[i].y, dist);
    float ph = WK[i] * dot(WD[i], P) - WO[i] * uTime;
    float A = WA[i] * amp * fade;
    float qa = steep * fade / (WK[i] * float(NW));
    Ng.xz -= WD[i] * (WK[i] * A * cos(ph));
    Ng.y -= WK[i] * qa * sin(ph);
  }
  Ng = normalize(Ng);

  // 2) 절차 디테일 노멀 — 2옥타브(스크롤 방향 다름) + 스파클용 미세 옥타브, 거리 페이드
  float f1 = 1.0 - smoothstep(120.0, 750.0, dist);
  float f2 = 1.0 - smoothstep(25.0, 240.0, dist);
  float f3 = 1.0 - smoothstep(8.0, 130.0, dist);
  float gust = fbm(P * 0.006 + WIND * uTime * 0.025);            // 돌풍 패치(거칠기 변주)
  float dAmp = (0.7 + 0.7 * gust) * (1.0 + 0.9 * uStorm);
  vec2 Pd = P - uFlow * uTime * 0.55;
  vec2 g = vec2(0.0);
  // 옥타브 1(파장 3~5m): 바람 가로로 약간 길쭉한 잔물결 + 사선 방향 등방 노이즈(줄무늬 반복감 억제)
  {
    vec2 p = aniso(Pd, 0.36, 0.24) + vec2(uTime * 0.55, uTime * 0.06);
    g += back(noised(p).yz, 0.36, 0.24) * (0.28 * f1);
  }
  {
    vec2 p = vec2(dot(Pd, vec2(0.83, -0.56)), dot(Pd, vec2(0.56, 0.83))) * 0.29 + vec2(-uTime * 0.31, uTime * 0.27) + vec2(17.3, 5.1);
    vec2 gg = noised(p).yz * 0.29;
    g += (vec2(0.83, 0.56) * gg.x + vec2(-0.56, 0.83) * gg.y) * (0.24 * f1);
  }
  // 옥타브 2(파장 ~1m): 반대·사선 스크롤
  {
    vec2 p = aniso(Pd, 1.25, 0.8) + vec2(uTime * 1.15, -uTime * 0.42);
    g += back(noised(p).yz, 1.25, 0.8) * (0.075 * f2);
  }
  {
    vec2 p = vec2(dot(Pd, vec2(0.6, 0.8)), dot(Pd, vec2(-0.8, 0.6))) * 1.05 + vec2(-uTime * 0.7, uTime * 0.95) + vec2(3.3, 8.8);
    vec2 gg = noised(p).yz * 1.05;
    g += (vec2(0.6, -0.8) * gg.x + vec2(0.8, 0.6) * gg.y) * (0.065 * f2);
  }
  // 옥타브 2b: 위상을 노이즈로 흐트러뜨린 짧은 방향성 잔물결(파장 1.2~1.8m) — 노이즈만으로는 뭉개지는 결을 또렷하게
  {
    float nz = vnoise(Pd * 0.45 + uTime * 0.2);
    float ph1 = dot(Pd, WIND) * 4.6 + nz * 3.0 - uTime * 4.2;
    float ph2 = dot(Pd, vec2(0.71, -0.71)) * 3.6 + nz * 2.0 - uTime * 3.1;
    g += (WIND * (cos(ph1) * 4.6 * 0.017) + vec2(0.71, -0.71) * (cos(ph2) * 3.6 * 0.013)) * f2 * (0.6 + 0.8 * gust);
  }
  g *= dAmp;
  vec3 N = normalize(vec3(Ng.x - g.x, Ng.y, Ng.z - g.y));
  vec2 g3;
  {
    vec2 p = Pd * 3.1 + vec2(uTime * 1.7, uTime * 0.9);
    g3 = noised(p).yz * (3.1 * 0.014 * f3 * (0.8 + 0.5 * gust));
  }
  vec3 N3 = normalize(vec3(N.x - g3.x, N.y, N.z - g3.y));

  float ndv = max(dot(N, V), 0.0);
  float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);

  // 3) 그림자(함선 그림자가 물 위에 드리움)
  float shadow = 1.0;
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
  shadow = getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, directionalLightShadows[0].shadowIntensity,
    directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0]);
  #endif

  // 4) 해안 거리(음수=섬 안쪽) — 노이즈로 해안선 요철
  float shore = 1e5;
  for (int i = 0; i < MAX_ISLANDS; i++) {
    if (i >= uIslandCount) break;
    vec3 il = uIslands[i].xyz;
    shore = min(shore, distance(P, il.xy) - il.z);
  }
  float sn = 0.0;
  if (uIslandCount > 0 && shore < 400.0) sn = fbm(P * 0.03) - 0.5;   // 해안 근처에서만 계산
  float shoreN = shore + sn * 34.0;
  float shallow = 1.0 - smoothstep(-25.0, 95.0, shoreN);

  // 5) 물 본색(굴절/산란) + 마루 SSS
  float crest01 = clamp(vCrest * 0.5 + 0.5, 0.0, 1.0);
  vec3 body = mix(uDeep, uShallow, shallow * 0.85);
  body *= uBodyLight * (0.78 + 0.44 * crest01) * (1.0 - 0.3 * uStorm);
  body *= 1.0 - 0.55 * (1.0 - shadow) * sunUp;
  vec3 sssDir = normalize(L + N * 0.4);
  float sssV = pow(max(dot(V, -sssDir), 0.0), 3.0);
  float sss = sssV * pow(crest01, 1.6) * sunUp * (1.0 - fres);
  vec3 sssTint = uSSSCol * uSunLight;
  body += sssTint * (sss * 1.3 + 0.10 * crest01 * crest01 * sunUp) * (0.4 + 0.6 * shadow);

  // 6) 하늘 반사(반사 벡터 기준 그라디언트) + 프레넬 혼합
  vec3 R = reflect(-V, N);
  R.y = max(R.y, 0.012);
  R = normalize(R);
  vec3 sky = skyAt(R);
  // 돌풍 패치: 거친 곳은 더 높은(어두운) 하늘을 반사 → 원거리 명암 변주(cat's paw)
  sky *= 1.0 - 0.14 * gust * (1.0 - 0.6 * f2);
  // 6b) 평면 반사 텍스처(함선·섬·구름): 화면 UV로 샘플 + 뷰공간 노멀 왜곡(가까울수록·폭풍일수록 큼)
  //     텍스처가 유효한 영역(alpha>0, 화면 안쪽)만 분석 하늘색과 블렌드. 클리핑(RGBA8 포화)된 밝은 곳은 분석색으로 폴백.
  if (uReflOn > 0.5) {   // uniform 분기(밉 선택용 미분이 정의되도록 텍스처 샘플은 균일 제어흐름 안에서)
    float valid = step(1e-4, vReflCoord.w);
    vec2 ruv = vReflCoord.xy / max(vReflCoord.w, 1e-4);
    // 뷰공간에서 '평평한 수면 노멀 대비 기울기'만 왜곡에 사용(세로 성분을 더 크게 — 실제 반사는 세로로 늘어져 깨진다)
    vec2 tiltV = (viewMatrix * vec4(N - vec3(0.0, 1.0, 0.0), 0.0)).xy;
    float nearK = 1.0 - smoothstep(15.0, 420.0, dist);
    float dk = uReflDistort * (0.04 + 0.13 * nearK) * (1.0 + 1.6 * uStorm + 0.3 * gust);
    ruv += tiltV * vec2(0.65, 0.9) * dk;
    // 화면 밖으로 밀리면 페이드(가장자리 6~10%)
    float edge = smoothstep(0.0, 0.06, ruv.x) * smoothstep(0.0, 0.06, 1.0 - ruv.x) * smoothstep(0.0, 0.05, ruv.y) * smoothstep(0.0, 0.10, 1.0 - ruv.y);
    // 거칠기 블러: 가까울수록·폭풍일수록 높은 밉 레벨(잔물결로 흐려진 반사)
    float lodB = 0.7 + 0.9 * nearK + 1.5 * uStorm;
    vec4 rt = texture2D(uReflMap, clamp(ruv, 0.0, 1.0), lodB);
    float clipK = 1.0 - smoothstep(0.82, 0.99, max(rt.r, max(rt.g, rt.b)));    // 포화 픽셀(태양·광륜) 제외
    // 가파르게 내려다보는 곳(ndv↑)은 잔물결이 반사를 흩뜨려 분석 하늘색 위주, 스치는 각(함선·섬 원경)에서 텍스처 비중↑
    float grazeK = smoothstep(0.0, 0.5, 1.0 - ndv);
    float w = valid * uReflStrength * edge * rt.a * clipK * grazeK * (1.0 - 0.35 * uStorm) * (1.0 - 0.25 * (1.0 - nearK));
    sky = mix(sky, rt.rgb, w);
  }
  // 반사광은 살짝 탈채도(AAA 톤: 채도↓ 대비↑)
  sky = mix(sky, vec3(dot(sky, vec3(0.3, 0.59, 0.11))), 0.12) * 0.94;
  vec3 col = mix(body, sky, fres);

  // 7) 태양 글리터: 이방성 Beckmann(풍향 거칠기 > 가로 거칠기) → 태양 방향으로 늘어진 광로 + 미세 스파클
  vec3 H = normalize(V + L);
  float ndl = max(dot(N, L), 0.0);
  float vdh = max(dot(V, H), 0.0);
  float alpha = mix(0.075, 0.24, uStorm) * (0.8 + 0.4 * gust) + dist * 0.00012;
  vec3 T = normalize(vec3(WIND.x, 0.0, WIND.y) - N * dot(N, vec3(WIND.x, 0.0, WIND.y)));
  vec3 B = cross(N, T);
  float aT = alpha * 1.3;
  float aB = alpha * 0.8;
  float hT = dot(H, T) / aT;
  float hB = dot(H, B) / aB;
  float hN = max(dot(H, N), 1e-3);
  float hN2 = hN * hN;
  float D = exp(-(hT * hT + hB * hB) / hN2) / (PI * aT * aB * hN2 * hN2);
  float Fs = 0.02 + 0.98 * pow(1.0 - vdh, 5.0);
  float spec = D * Fs / (4.0 * max(ndv, 0.08)) * smoothstep(0.0, 0.08, ndl);
  spec = min(spec, 12.0);
  float ndh3 = max(dot(N3, H), 0.0);
  float spark = pow(ndh3, 1200.0) * f3 * (2.5 + 3.0 * gust) * Fs * 8.0;
  // 낮은 태양은 대기 감쇠로 주황 — 광로 가장자리가 금빛으로 남도록 틴트
  vec3 glitterTint = mix(vec3(1.0, 0.62, 0.34), vec3(1.0), clamp(L.y * 3.5, 0.0, 1.0));
  col += uSunLight * glitterTint * (spec + spark) * shadow;

  // 8) 화이트캡: 야코비안(마루 압축) × 거품 노이즈(큰 덩어리 + 미세 기포), 폭풍에서 대폭 증가 + 바람 방향 스프레이 줄무늬
  float jt = mix(0.60, 0.98, uStorm);
  float jf = smoothstep(jt + 0.12, jt - 0.24, vJ);
  float bub = fbm(Pd * 0.33 + WIND * uTime * 0.12);                       // 큰 거품 덩어리(~10m)
  float bub2 = fbm(Pd * 1.35 - WIND.yx * uTime * 0.35 + 7.7);              // 기포 결(~2m)
  float foamTex = smoothstep(0.34, 0.66, bub * 0.55 + bub2 * 0.45 + 0.05);
  float nearF = 1.0 - smoothstep(180.0, 620.0, dist);
  float farF = 1.0 - smoothstep(300.0, 900.0, dist);
  float foam = jf * mix(smoothstep(0.42, 0.62, bub) * 0.7, foamTex, nearF) * farF;
  // 잔잔할 때도 드물게 부서지는 마루(큰 파도 마루 + 큰 덩어리 노이즈)
  foam += smoothstep(0.93, 1.0, crest01 * 0.55 + bub * 0.42) * 0.45 * farF;
  if (uStorm > 0.03) {   // 폭풍에서만 스프레이 줄무늬 계산(uniform 분기)
    vec2 sp = aniso(Pd, 0.045, 0.7) + vec2(uTime * 0.45, 0.0);
    float streak = fbm(sp) * 0.65 + fbm(sp * 2.7 + 4.4) * 0.35;
    foam += uStorm * uStorm * smoothstep(0.55, 0.82, streak) * (0.3 + 0.7 * crest01) * (0.5 + 0.5 * foamTex) * farF;
  }
  // 해안 거품띠 + 밀려오는 쇄파선
  float surfPh = sin(shoreN * 0.30 - uTime * 1.6 + sn * 5.0);
  float shoreFoam = (1.0 - smoothstep(-6.0, 22.0, shoreN)) * smoothstep(0.25, 0.7, bub * 0.5 + bub2 * 0.5);
  shoreFoam += smoothstep(0.55, 0.95, surfPh) * (1.0 - smoothstep(10.0, 52.0, shoreN)) * smoothstep(0.3, 0.6, bub2) * 0.85;

  // 8b) 선체 접촉(setShips): 함선 로컬 둥근 박스 SDF(선수·선미로 폭 감소) 기준
  //     · 흘수선 둘레 얇은 거품 띠(노이즈로 끊김) · 선체 옆 물색 어둡게(가짜 접촉 그늘) · 속도 비례 선수 거품 강조
  //     · 침몰 중(sink>0): 확산 링 + 선체 위 소용돌이 거품, 9초에 걸쳐 소멸
  float hullFoam = 0.0;
  float hullShade = 0.0;
  if (uShipCount > 0 && dist < 700.0) {
    float hn = fbm(P * 0.55 + vec2(uTime * 0.35, -uTime * 0.2));
    float hn2 = vnoise(P * 2.3 - vec2(uTime * 0.9, uTime * 0.6));
    for (int i = 0; i < MAX_SHIPS; i++) {
      if (i >= uShipCount) break;
      vec4 sh = uShips[i];
      vec4 dm = uShipDim[i];
      vec2 d = P - sh.xy;
      float lz = d.x * sh.z + d.y * sh.w;    // 전방(+Z) 성분  (forward = (sin h, cos h))
      float lx = d.x * sh.w - d.y * sh.z;    // 좌현(+X) 성분  (port = (cos h, -sin h))
      float sink = dm.w;
      float reach = 7.0 + dm.z * 1.2 + sink * 3.0;
      if (abs(lz) > dm.x + reach || abs(lx) > dm.y + reach) continue;
      // 흘수선 반폭: 선수(0.32)·선미(0.5)로 좁아짐(hull.js loft 테이퍼 근사)
      float tz = clamp(lz / dm.x, -1.0, 1.0);
      float endW = tz > 0.0 ? 0.32 : 0.5;
      float hw = dm.y * (1.0 - (1.0 - endW) * pow(smoothstep(0.2, 1.0, abs(tz)), 1.5));
      vec2 q = vec2(abs(lx) - hw, abs(lz) - dm.x);
      float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.3;   // 0 = 흘수선(둥근 모서리)
      float spd = clamp(dm.z / 6.0, 0.0, 1.4);
      float bowK = smoothstep(0.1, 1.0, tz) * spd;
      // 얇은 띠(선수·속도에 따라 넓어짐) — 노이즈 문턱으로 끊김, 마루에서 살짝 더
      float bw = 1.3 + 2.4 * bowK + 0.6 * spd;
      float core = (1.0 - smoothstep(0.0, 0.5, sd)) * (0.55 + 0.45 * hn2);       // 흘수선에 붙은 얇은 연속 띠
      float th = 0.44 - 0.22 * bowK - 0.10 * spd;
      float outer = (1.0 - smoothstep(0.15, bw, sd)) * smoothstep(th, th + 0.26, hn * 0.7 + hn2 * 0.3 + 0.08 * crest01);
      float band = max(core, outer) * smoothstep(-0.9, 0.15, sd);
      // 선수 바로 앞: 밀리는 물(속도 비례) — 짧고 진하게
      band += bowK * (1.0 - smoothstep(0.0, 1.6 + 1.5 * spd, sd)) * smoothstep(0.85, 1.0, tz) * smoothstep(0.3, 0.55, hn2) * 0.7;
      if (sink > 0.0) {
        float ringR = sink * 2.2;
        float ring = (1.0 - smoothstep(0.0, 1.8 + sink * 0.5, abs(sd - ringR))) * smoothstep(0.32, 0.6, hn2 * 0.5 + hn * 0.5);
        float swirl = (1.0 - smoothstep(-2.5, 2.5, sd)) * smoothstep(0.36, 0.6, hn + 0.08 * sin(uTime * 3.0 + hn2 * 6.0));
        band = max(band, (ring * 0.85 + swirl * 0.7) * (1.0 - smoothstep(5.0, 9.0, sink)));
      }
      hullFoam = max(hullFoam, band);
      hullShade = max(hullShade, (1.0 - smoothstep(-1.0, 3.0, sd)) * (1.0 - smoothstep(0.0, 6.0, sink)));
    }
    float hf = 1.0 - smoothstep(220.0, 700.0, dist);
    hullFoam = clamp(hullFoam, 0.0, 1.0) * hf;
    hullShade *= hf;
  }
  col *= 1.0 - 0.3 * hullShade;

  foam = clamp(foam + shoreFoam + hullFoam, 0.0, 1.0);
  vec3 foamCol = (uSkyHorizon * 0.55 + uSkyZenith * 0.45) * 0.9 + uSunLight * (0.55 * max(dot(Ng, L), 0.0) * shadow);
  col = mix(col, foamCol, foam * 0.92);

  // 9) 안개(scene.fog 값을 uniform으로 복사받아 수동 적용) — 원거리 안개 정합
  float fogF = smoothstep(uFogNear, uFogFar, vFogDepth);
  col = mix(col, uFogColor, fogF);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const _skyBlue = new THREE.Color(0x3f6f9e);
const _c0 = new THREE.Color();
const _c1 = new THREE.Color();
const _sunWarm = new THREE.Color(1.0, 0.55, 0.28);
const _sunWhite = new THREE.Color(1.0, 0.96, 0.86);
// 반사 렌더용 임시 객체
const _rSize = new THREE.Vector2();
const _rCamPos = new THREE.Vector3();
const _rRot = new THREE.Matrix4();
const _rLook = new THREE.Vector3();
const _rTarget = new THREE.Vector3();
const _rUp = new THREE.Vector3();
const _rPlane = new THREE.Plane();
const _rClip = new THREE.Vector4();
const _rQ = new THREE.Vector4();
const _rClear = new THREE.Color();
const _upY = new THREE.Vector3(0, 1, 0);
const _rPlanePt = new THREE.Vector3();

export class Ocean {
  constructor(scene, opts = {}) {
    this.scene = scene;
    const size = opts.size ?? 4000;
    const seg = 384;
    this._cell = size / seg;

    this._stormTarget = THREE.MathUtils.clamp(opts.stormLevel ?? 0, 0, 1);
    this._storm = this._stormTarget;
    this._current = new THREE.Vector2(0, 0);
    this._d = new THREE.Vector3();
    this._islandList = [];
    this._skySet = false;

    // 평면 반사 옵션 — enabled:false 또는 renderReflection 미호출(뷰어) 시 분석적 하늘 반사만 사용
    //  scale: 렌더타깃 해상도 배율(0.5 = 반해상도, 성능 저하 시 0.35), strength: 텍스처 블렌드 비율, distort: 노멀 왜곡 배율
    //  every: N프레임마다 1회 갱신(2 = 격프레임; 텍스처와 행렬이 같이 유지되므로 자기 일관성은 지켜짐)
    this.reflection = { enabled: true, scale: 0.5, strength: 0.62, distort: 1.0, clipBias: 0.0, every: 1 };
    this._reflRT = null;
    this._reflCam = new THREE.PerspectiveCamera();
    this._reflAge = 99;
    this._reflFrame = 0;
    this._camPos = new THREE.Vector3();

    const own = {
      uTime: { value: 0 },
      uStorm: { value: this._storm },
      uDeep: { value: new THREE.Color(opts.color ?? 0x0b2f47) },
      uShallow: { value: new THREE.Color(0x1d7f80) },
      uSSSCol: { value: new THREE.Color(0x2fb08e) },
      uSkyZenith: { value: new THREE.Color(0x3f6f9e) },
      uSkyHorizon: { value: new THREE.Color(0xc6dcea) },
      uSkySun: { value: new THREE.Color(0xffe6c0) },
      uSunLight: { value: new THREE.Color(1.5, 1.42, 1.3) },
      uBodyLight: { value: new THREE.Color(1, 1, 1) },
      uSunDir: { value: new THREE.Vector3(0.3, 0.55, 0.35).normalize() },
      uFogColor: { value: new THREE.Color(0xc6dcea) },
      uFogNear: { value: 380 },
      uFogFar: { value: 2200 },
      uFlow: { value: new THREE.Vector2(0, 0) },
      uIslands: { value: Array.from({ length: MAX_ISLANDS }, () => new THREE.Vector4(0, 0, 0, 0)) },
      uIslandCount: { value: 0 },
      uReflMap: { value: null },
      uReflMatrix: { value: new THREE.Matrix4() },
      uReflOn: { value: 0 },
      uReflStrength: { value: 0.62 },
      uReflDistort: { value: 1.0 },
      uShips: { value: Array.from({ length: MAX_SHIPS }, () => new THREE.Vector4(0, 0, 0, 1)) },
      uShipDim: { value: Array.from({ length: MAX_SHIPS }, () => new THREE.Vector4(1, 1, 0, 0)) },
      uShipCount: { value: 0 },
    };
    // lights:true → three 가 그림자맵 uniform(directionalShadowMap 등)을 채워준다
    this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.lights, own]);
    // merge 는 값을 clone 하므로 배열 uniform 은 원본을 다시 잡아둔다
    this.uniforms.uIslands.value = own.uIslands.value;
    this.uniforms.uShips.value = own.uShips.value;
    this.uniforms.uShipDim.value = own.uShipDim.value;
    this.uniforms.uReflMatrix.value = own.uReflMatrix.value;

    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      lights: true,
    });

    // 카메라 중심 비균일 격자: 중심(카메라 아래)일수록 촘촘(≈2.5m), 가장자리 ≈21m
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    {
      const pa = geo.attributes.position;
      const half = size / 2;
      for (let i = 0; i < pa.count; i++) {
        const u = pa.getX(i) / half;
        const v = pa.getY(i) / half;
        pa.setX(i, Math.sign(u) * u * u * half);
        pa.setY(i, Math.sign(v) * v * v * half);
      }
      pa.needsUpdate = true;
    }
    geo.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;

    // 수평선까지 물이 이어지도록 저해상 스커트 링
    const skirt = new THREE.RingGeometry(size * 0.49, size * 1.2, 48, 3);
    skirt.rotateX(-Math.PI / 2);
    this.skirt = new THREE.Mesh(skirt, this.material);
    this.skirt.frustumCulled = false;
    this.skirt.receiveShadow = true;

    this.group = new THREE.Group();
    this.group.add(this.mesh);
    this.group.add(this.skirt);
    scene.add(this.group);
  }

  setSunDirection(v) {
    this.uniforms.uSunDir.value.copy(v).normalize();
  }

  setStormLevel(v) {
    this._stormTarget = THREE.MathUtils.clamp(v, 0, 1);
  }

  setCurrent(x, z) {
    this._current.set(x, z);
  }

  currentAt(x, z) {
    return this._current;
  }

  // 섬 목록([{x,z,r}] 최대 16개) → 해안 거품띠·얕은 물 색·파고 감쇠(CPU/GPU 동시)
  setIslands(list) {
    const arr = (list ?? []).filter((it) => it && Number.isFinite(it.x) && Number.isFinite(it.z) && it.r > 0).slice(0, MAX_ISLANDS);
    this._islandList = arr.map((it) => ({ x: it.x, z: it.z, r: it.r }));
    const u = this.uniforms.uIslands.value;
    for (let i = 0; i < MAX_ISLANDS; i++) {
      const it = arr[i];
      if (it) u[i].set(it.x, it.z, it.r, 0);
      else u[i].set(0, 0, 0, 0);
    }
    this.uniforms.uIslandCount.value = arr.length;
  }

  // 함선 목록(Ship 인스턴스: { pos:{x,y,z}, heading, spec:{length,beam}, speed, dead, sinkT }) → 선체 접촉 거품/그늘 uniform.
  // 최대 24척(초과 시 카메라에 가까운 순). 매 프레임 호출해도 됨(배열 채우기만).
  setShips(list) {
    const u = this.uniforms;
    const A = u.uShips.value;
    const D = u.uShipDim.value;
    let src = list ?? [];
    if (src.length > MAX_SHIPS) {
      const c = this._camPos;
      src = src.slice().sort((a, b) => {
        const da = a?.pos ? (a.pos.x - c.x) ** 2 + (a.pos.z - c.z) ** 2 : 1e12;
        const db = b?.pos ? (b.pos.x - c.x) ** 2 + (b.pos.z - c.z) ** 2 : 1e12;
        return da - db;
      });
    }
    let n = 0;
    for (let i = 0; i < src.length && n < MAX_SHIPS; i++) {
      const s = src[i];
      if (!s || s.removed || !s.pos) continue;
      const spec = s.spec ?? {};
      const b = s.group?.userData?.bounds;
      const L = spec.length ?? b?.length ?? 20;
      const B = spec.beam ?? b?.beam ?? 6;
      const h = s.heading ?? 0;
      A[n].set(s.pos.x, s.pos.z, Math.sin(h), Math.cos(h));
      // 흘수선은 갑판 치수보다 조금 작다(선체 loft 의 빌지/테이퍼) — 반길이·반폭
      D[n].set(L * 0.5 * 0.97, B * 0.5 * 0.9, Math.max(0, s.speed ?? 0), s.dead ? Math.max(0.01, s.sinkT ?? 0.01) : 0);
      n++;
    }
    u.uShipCount.value = n;
  }

  // 외부(항적 리본 등)가 OCEAN_WAVE_GLSL 을 쓸 때 같이 넘길 uniform 객체(참조 공유 — 값이 자동 동기화됨)
  getWaveUniforms() {
    const u = this.uniforms;
    return { uTime: u.uTime, uStorm: u.uStorm, uIslands: u.uIslands, uIslandCount: u.uIslandCount };
  }

  // 평면 반사 — main.js 가 매 프레임 메인 렌더 직전에 호출. 카메라를 y=0 평면에 대해 미러링해 반해상도 RT에 씬을 그린다.
  //  · 사교 투영(oblique projection)으로 반사 카메라의 near-plane 을 수면에 맞춤(수면 아래 기하 클리핑)
  //  · 렌더 중 ocean 메시 숨김, 그림자맵 자동 갱신 중지(직전 프레임 그림자맵 재사용), scene.fog 유지, 톤매핑 없음(선형)
  //  · 클리어 alpha 0 → 셰이더가 alpha 로 유효 영역 판정(하늘 돔이 있으면 전부 1)
  renderReflection(renderer, scene, camera) {
    const u = this.uniforms;
    const opt = this.reflection;
    if (!opt.enabled || !renderer || !scene || !camera || !camera.isPerspectiveCamera) {
      u.uReflOn.value = 0;
      return;
    }
    if (!camera.parent) camera.updateMatrixWorld();
    _rCamPos.setFromMatrixPosition(camera.matrixWorld);
    // 카메라가 수면 아래(또는 거의 수면)면 반사 생략
    if (_rCamPos.y < 0.4) {
      u.uReflOn.value = 0;
      return;
    }
    // 프레임 건너뛰기(every>1): 직전 텍스처·행렬을 그대로 유지(자기 일관성 유지) — 유효 플래그만 갱신
    const every = Math.max(1, opt.every | 0);
    this._reflFrame++;
    if (this._reflRT && u.uReflOn.value > 0.5 && this._reflFrame % every !== 0) {
      this._reflAge = 0;
      return;
    }

    // 렌더타깃(해상도 배율 반영, 크기 변화 시 재생성)
    renderer.getDrawingBufferSize(_rSize);
    const scale = THREE.MathUtils.clamp(opt.scale ?? 0.5, 0.15, 1);
    const w = Math.max(8, Math.round(_rSize.x * scale));
    const h = Math.max(8, Math.round(_rSize.y * scale));
    let rt = this._reflRT;
    if (!rt || rt.width !== w || rt.height !== h) {
      rt?.dispose();
      rt = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.UnsignedByteType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearMipmapLinearFilter,   // 밉맵 + LOD 바이어스로 거칠기 블러(잔물결이 반사를 흐린다)
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
        generateMipmaps: true,
      });
      rt.texture.colorSpace = THREE.NoColorSpace;
      rt.texture.name = 'oceanReflection';
      this._reflRT = rt;
    }

    // 미러 카메라: 위치·시선·업 벡터를 y=0 평면에 대해 반사(고유 회전 행렬 유지 → 컬링 방향 그대로)
    const rc = this._reflCam;
    _rRot.extractRotation(camera.matrixWorld);
    _rLook.set(0, 0, -1).applyMatrix4(_rRot).add(_rCamPos);
    _rTarget.set(_rLook.x, -_rLook.y, _rLook.z);
    _rUp.set(0, 1, 0).applyMatrix4(_rRot);
    _rUp.y = -_rUp.y;
    rc.position.set(_rCamPos.x, -_rCamPos.y, _rCamPos.z);
    rc.up.copy(_rUp);
    rc.lookAt(_rTarget);
    rc.near = camera.near;
    rc.far = camera.far;
    rc.layers.mask = camera.layers.mask;
    rc.updateMatrixWorld(true);
    rc.projectionMatrix.copy(camera.projectionMatrix);

    // 텍스처 행렬(투영 텍스처링: 월드 → [0,1] uv) — 사교 투영 적용 전의 투영행렬 사용
    u.uReflMatrix.value.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0,
    ).multiply(rc.projectionMatrix).multiply(rc.matrixWorldInverse);

    // 사교 근평면: 수면(y = -0.5, 파도 골에서 드러나는 선체 하부를 조금 남김) → 반사 카메라 뷰공간 → 투영행렬 3행 교체
    _rPlanePt.set(0, -0.5, 0);
    _rPlane.setFromNormalAndCoplanarPoint(_upY, _rPlanePt).applyMatrix4(rc.matrixWorldInverse);
    _rClip.set(_rPlane.normal.x, _rPlane.normal.y, _rPlane.normal.z, _rPlane.constant);
    const pm = rc.projectionMatrix;
    const e = pm.elements;
    _rQ.x = (Math.sign(_rClip.x) + e[8]) / e[0];
    _rQ.y = (Math.sign(_rClip.y) + e[9]) / e[5];
    _rQ.z = -1.0;
    _rQ.w = (1.0 + e[10]) / e[14];
    _rClip.multiplyScalar(2.0 / _rClip.dot(_rQ));
    e[2] = _rClip.x;
    e[6] = _rClip.y;
    e[10] = _rClip.z + 1.0 - (opt.clipBias ?? 0);
    e[14] = _rClip.w;
    rc.projectionMatrixInverse.copy(pm).invert();

    // 렌더(상태 저장/복구)
    const prevRT = renderer.getRenderTarget();
    const prevXR = renderer.xr.enabled;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevShadowNeeds = renderer.shadowMap.needsUpdate;
    const prevAlpha = renderer.getClearAlpha();
    renderer.getClearColor(_rClear);
    const prevVisible = this.group.visible;
    this.group.visible = false;
    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = false;
    renderer.setRenderTarget(rt);
    renderer.setClearColor(_rClear, 0);
    renderer.state.buffers.depth.setMask(true);
    if (renderer.autoClear === false) renderer.clear();
    try {
      renderer.render(scene, rc);
    } finally {
      renderer.setClearColor(_rClear, prevAlpha);
      renderer.setRenderTarget(prevRT);
      renderer.xr.enabled = prevXR;
      renderer.shadowMap.autoUpdate = prevShadowAuto;
      renderer.shadowMap.needsUpdate = prevShadowNeeds;
      this.group.visible = prevVisible;
    }

    u.uReflMap.value = rt.texture;
    u.uReflStrength.value = opt.strength ?? 0.62;
    u.uReflDistort.value = opt.distort ?? 1.0;
    u.uReflOn.value = 1;
    this._reflAge = 0;
  }

  // 하늘/조명 연동. environment.skyColors({zenith,horizon,sun})가 있으면 사용, 없으면 sky uniform → 안개색 순으로 폴백
  setSky(env) {
    if (!env) return;
    const u = this.uniforms;
    const sc = env.skyColors;
    if (sc && sc.zenith && sc.horizon) {
      u.uSkyZenith.value.copy(sc.zenith);
      u.uSkyHorizon.value.copy(sc.horizon);
      if (sc.sun) u.uSkySun.value.copy(sc.sun);
    } else if (env.skyUniforms?.uTop?.value && env.skyUniforms?.uHorizon?.value) {
      u.uSkyZenith.value.copy(env.skyUniforms.uTop.value);
      u.uSkyHorizon.value.copy(env.skyUniforms.uHorizon.value);
      if (env.skyUniforms.uSunColor?.value) u.uSkySun.value.copy(env.skyUniforms.uSunColor.value);
    } else {
      this._fallbackSky();
    }
    // 조명: 실제 씬 라이트(DirectionalLight/HemisphereLight)에서 태양광·물속 산란광을 유도
    const sunY = THREE.MathUtils.clamp(u.uSunDir.value.y, 0, 1);
    const sun = env.sun;
    const hemi = env.hemi;
    if (sun?.color && Number.isFinite(sun.intensity)) {
      const horizonFade = THREE.MathUtils.clamp((u.uSunDir.value.y + 0.04) * 12, 0, 1);
      u.uSunLight.value.copy(sun.color).multiplyScalar(sun.intensity * 1.15 * horizonFade);
    } else {
      this._fallbackSunLight(sunY);
    }
    const body = u.uBodyLight.value.set(0, 0, 0);
    if (hemi?.color && Number.isFinite(hemi.intensity)) {
      body.add(_c0.copy(hemi.color).multiplyScalar(hemi.intensity * 1.0));
    }
    // 하늘빛(수평선색)도 물속으로 들어온다
    body.add(_c0.copy(u.uSkyHorizon.value).multiplyScalar(0.28));
    body.add(_c0.copy(u.uSunLight.value).multiplyScalar(0.5 * sunY));
    this._skySet = true;
  }

  _fallbackSky() {
    const u = this.uniforms;
    // 반사 하늘색은 안개색(수평선색)에서 유도하되 푸른 기와 어둡기를 더해 물맛을 유지
    const sunY = THREE.MathUtils.clamp(u.uSunDir.value.y, 0, 1);
    u.uSkyHorizon.value.copy(u.uFogColor.value);
    u.uSkyZenith.value.copy(u.uFogColor.value).lerp(_skyBlue, 0.6).multiplyScalar(0.7 + 0.25 * sunY);
    u.uSkySun.value.copy(_sunWarm).lerp(_sunWhite, THREE.MathUtils.clamp(sunY * 2.2, 0, 1)).multiplyScalar(0.8);
  }

  _fallbackSunLight(sunY) {
    const u = this.uniforms;
    _c1.copy(_sunWarm).lerp(_sunWhite, THREE.MathUtils.clamp(sunY * 2.2, 0, 1));
    u.uSunLight.value.copy(_c1).multiplyScalar(THREE.MathUtils.clamp(sunY * 4.0 + 0.35, 0.05, 1.2) * 1.5);
  }

  _islandAtt(x, z) {
    // GLSL islandAtt 와 동일식
    let a = 1;
    const list = this._islandList;
    for (let i = 0; i < list.length; i++) {
      const il = list[i];
      const d = Math.hypot(x - il.x, z - il.z);
      const t = THREE.MathUtils.clamp((d - il.r * ATT_IN) / (il.r * (ATT_OUT - ATT_IN)), 0, 1);
      const s = t * t * (3 - 2 * t);
      if (s < a) a = s;
    }
    return ATT_MIN + (1 - ATT_MIN) * a;
  }

  getHeightAt(x, z, t) {
    // 셰이더와 동일한 Gerstner 합. 수평 변위를 역추적(고정점 반복)해 정확한 높이를 얻는다.
    const att = this._islandList.length ? this._islandAtt(x, z) : 1;
    const amp = (1 + this._storm * STORM_AMP) * att;
    const steep = (STEEP0 + STEEP1 * this._storm) * att;
    const o = this._d;
    let px = x;
    let pz = z;
    for (let i = 0; i < 5; i++) {
      waveField(px, pz, t, amp, steep, o);
      px = x - o.x;
      pz = z - o.z;
    }
    waveField(px, pz, t, amp, steep, o);
    return o.y;
  }

  dispose() {
    this.group.parent?.remove(this.group);
    this.mesh.geometry.dispose();
    this.skirt.geometry.dispose();
    this.material.dispose();
    this._reflRT?.dispose();
    this._reflRT = null;
    this.uniforms.uReflMap.value = null;
    this.uniforms.uReflOn.value = 0;
  }

  update(t, dt, cameraPos) {
    const u = this.uniforms;
    u.uTime.value = t;

    this._storm += (this._stormTarget - this._storm) * (1 - Math.exp(-(dt || 0.016) * 0.9));
    u.uStorm.value = this._storm;
    u.uFlow.value.copy(this._current);

    if (cameraPos) {
      // 비균일 격자는 카메라를 연속 추적(높이는 월드 좌표로 계산되므로 위치 이동은 형상에 영향 없음)
      this.group.position.set(cameraPos.x, 0, cameraPos.z);
      this._camPos.copy(cameraPos);
    }
    // renderReflection 이 몇 프레임 이상 호출되지 않으면(뷰어·비활성) 분석적 하늘 반사로 폴백
    if (++this._reflAge > 3) u.uReflOn.value = 0;

    const fog = this.scene.fog;
    if (fog && fog.isFog) {
      u.uFogColor.value.copy(fog.color);
      u.uFogNear.value = fog.near;
      u.uFogFar.value = fog.far;
    }
    if (!this._skySet) {
      // setSky 가 호출되지 않는 씬(뷰어 등): 안개색·태양고도에서 유도
      const sunY = THREE.MathUtils.clamp(u.uSunDir.value.y, 0, 1);
      this._fallbackSky();
      this._fallbackSunLight(sunY);
      const daylight = THREE.MathUtils.clamp(sunY * 2.6 + 0.3, 0.1, 1);
      u.uBodyLight.value.setScalar(daylight * 1.1);
    }
  }
}
