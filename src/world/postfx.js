// 포스트프로세싱 v3 — SPEC2 D절
// 체인: ScenePass(MSAA×4, HalfFloat, 깊이 텍스처) → AO(GTAO, 1/2 해상도: 씬 깊이만 사용 — 노멀 G버퍼 재렌더 없음, 깊이 가중 블러)
//       → GodRays(1/2 해상도 방사 블러, additive; 씬 복사 + AO 합성(깊이 가중 업샘플) + NaN/Inf 정화 겸함)
//       → UnrealBloom(1/2 해상도, 소프트 니) → 컬러 그레이딩(프리셋별: 색온도·lift/gain·로그 콘트라스트·스플릿토닝·채도·비네트·그레인·가장자리 색수차·샤픈)
//       → OutputPass(ACES 톤매핑 + sRGB)
// 중간 패스는 전부 리니어 HDR. 톤매핑/색공간 변환은 OutputPass 한 곳에서만(renderer.toneMapping 사용).
// 컴포저 핑퐁 버퍼는 MSAA 없는 HalfFloat 2장(씬은 별도 MSAA 타깃에 그린다 → 리졸브 1회/프레임).
// 사용(main.js): setScene(scene, camera) → setPreset(name) → setEnvironment(env) → 매 프레임 setSunDirection(v3) + render(dt), 창 크기 변경 시 resize(w, h).
// 개발용: postfx.enabled=false(직접 렌더), postfx.debugRays=1|2(광선 버퍼 보기), postfx.sharpen(0~1), postfx.bloom.enabled 등 패스별 토글 가능.
//         postfx.ao = { enabled, quality:'half'|'full', radius, strength, fadeStart, fadeEnd, debug } — debug=1이면 AO 버퍼만 표시.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOShader, generateMagicSquareNoise } from 'three/addons/shaders/GTAOShader.js';

// ---------------------------------------------------------------------------
// 프리셋별 그레이딩/갓레이/블룸 파라미터
//   exposure   : 톤매핑 전 노출 배율(전체 밝기는 renderer.toneMappingExposure가 주도 — 여기선 미세 조정만)
//   contrast   : 0.18 회색 기준 로그 콘트라스트
//   saturation : 채도
//   temp       : 색온도(+따뜻 / -차가움)
//   lift/gain  : CDL 유사(리니어 공간) — lift는 어두운 곳에 더해지는 틴트, gain은 곱
//   shadowTint/highTint/split : 스플릿 토닝(그림자/하이라이트 색 배율, split=강도)
//   vignette   : 비네트 강도, grain: 필름 그레인, aberration: 가장자리 색수차
//   godray     : { intensity, decay, tint } — 갓레이 강도/감쇠/색
//   bloom      : { threshold, knee, strength, radius } — knee: 소프트 니 폭(임계 ~ 임계+knee 사이에서 서서히 기여; 달 원반처럼
//                임계 근처의 넓은 광원이 통째로 하얗게 날아가는 것을 막고, 등불/화염/포구 화염 같은 강한 광원만 완전히 블룸)
// ---------------------------------------------------------------------------
function P(o) {
  return {
    exposure: o.exposure ?? 1.0,
    contrast: o.contrast ?? 1.0,
    saturation: o.saturation ?? 1.0,
    temp: o.temp ?? 0.0,
    lift: new THREE.Vector3(...(o.lift ?? [0, 0, 0])),
    gain: new THREE.Vector3(...(o.gain ?? [1, 1, 1])),
    shadowTint: new THREE.Vector3(...(o.shadowTint ?? [1, 1, 1])),
    highTint: new THREE.Vector3(...(o.highTint ?? [1, 1, 1])),
    split: o.split ?? 0.0,
    vignette: o.vignette ?? 0.3,
    grain: o.grain ?? 0.5,
    aberration: o.aberration ?? 0.4,
    godray: o.godray ?? 0.5,
    godrayDecay: o.godrayDecay ?? 0.96,
    godrayThreshold: o.godrayThreshold ?? 0.6,
    godrayTint: new THREE.Vector3(...(o.godrayTint ?? [1, 1, 1])),
    bloomThreshold: o.bloomThreshold ?? 0.85,
    bloomKnee: o.bloomKnee ?? 0.01,
    bloomStrength: o.bloomStrength ?? 0.4,
    bloomRadius: o.bloomRadius ?? 0.55,
  };
}

const PRESETS = {
  // 새벽: 차가운 청회 그림자 + 주황 하이라이트
  dawn: P({
    exposure: 1.0, contrast: 1.06, saturation: 0.96, temp: -0.08,
    lift: [0.004, 0.006, 0.010], gain: [1.02, 0.99, 0.97],
    shadowTint: [0.90, 0.95, 1.10], highTint: [1.10, 1.00, 0.88], split: 0.6,
    vignette: 0.30, grain: 0.5, aberration: 0.4,
    godray: 0.30, godrayDecay: 0.955, godrayThreshold: 0.8, godrayTint: [1.0, 0.85, 0.65],
    bloomThreshold: 0.88, bloomStrength: 0.35, bloomRadius: 0.5,
  }),
  // 낮: 맑고 약간 채도↑
  day: P({
    exposure: 1.0, contrast: 1.05, saturation: 1.06, temp: 0.0,
    lift: [0.0, 0.0, 0.0], gain: [1.0, 1.0, 1.0],
    shadowTint: [0.96, 0.98, 1.04], highTint: [1.02, 1.00, 0.97], split: 0.4,
    vignette: 0.22, grain: 0.35, aberration: 0.3,
    godray: 0.16, godrayDecay: 0.95, godrayThreshold: 0.95, godrayTint: [1.0, 0.97, 0.9],
    bloomThreshold: 1.0, bloomStrength: 0.25, bloomRadius: 0.5,
  }),
  // 노을: 따뜻한 금빛, 강한 갓레이
  sunset: P({
    exposure: 1.0, contrast: 1.05, saturation: 1.04, temp: 0.08,
    lift: [0.004, 0.003, 0.006], gain: [1.03, 0.99, 0.94],
    shadowTint: [0.94, 0.94, 1.06], highTint: [1.08, 1.00, 0.90], split: 0.5,
    vignette: 0.35, grain: 0.5, aberration: 0.5,
    godray: 0.55, godrayDecay: 0.965, godrayThreshold: 0.85, godrayTint: [1.0, 0.72, 0.42],
    bloomThreshold: 1.0, bloomStrength: 0.28, bloomRadius: 0.5,
  }),
  // 황혼: 보라·남색
  dusk: P({
    exposure: 0.98, contrast: 1.06, saturation: 0.95, temp: -0.05,
    lift: [0.006, 0.004, 0.012], gain: [0.98, 0.95, 1.05],
    shadowTint: [0.95, 0.90, 1.12], highTint: [1.08, 0.95, 1.00], split: 0.6,
    vignette: 0.40, grain: 0.6, aberration: 0.45,
    godray: 0.28, godrayDecay: 0.955, godrayThreshold: 0.55, godrayTint: [1.0, 0.7, 0.6],
    bloomThreshold: 0.8, bloomStrength: 0.4, bloomRadius: 0.55,
  }),
  // 밤: 청록 틴트, 어두운 비네트, 달빛
  //   달 원반의 리니어 휘도는 약 0.65~1.0(하늘 0.25) — 블룸 임계를 원반 위로 올리고 소프트 니를 넓게 잡아 원반 표면(바다/크레이터)이
  //   하얗게 날아가지 않게 한다. 등불(수 배 이상)·화염·포구 화염은 그대로 블룸. 갓레이 임계도 원반이 통째로 광원이 되지 않는 값으로.
  night: P({
    exposure: 1.0, contrast: 1.04, saturation: 0.85, temp: -0.12,
    lift: [0.002, 0.007, 0.012], gain: [0.86, 1.0, 1.10],
    shadowTint: [0.85, 1.00, 1.10], highTint: [0.95, 1.00, 1.05], split: 0.5,
    vignette: 0.50, grain: 0.8, aberration: 0.35,
    godray: 0.18, godrayDecay: 0.95, godrayThreshold: 0.5, godrayTint: [0.75, 0.85, 1.0],
    bloomThreshold: 0.85, bloomKnee: 0.65, bloomStrength: 0.45, bloomRadius: 0.6,
  }),
  // 폭풍: 탈채도, 콘트라스트↑
  storm: P({
    exposure: 0.96, contrast: 1.12, saturation: 0.72, temp: -0.06,
    lift: [0.004, 0.004, 0.005], gain: [0.98, 1.0, 1.02],
    shadowTint: [0.95, 0.97, 1.03], highTint: [1.0, 1.0, 1.0], split: 0.3,
    vignette: 0.45, grain: 0.9, aberration: 0.5,
    godray: 0.06, godrayDecay: 0.94, godrayThreshold: 0.9, godrayTint: [1, 1, 1],
    bloomThreshold: 0.90, bloomStrength: 0.30, bloomRadius: 0.5,
  }),
};

const NUM_KEYS = ['exposure', 'contrast', 'saturation', 'temp', 'split', 'vignette', 'grain', 'aberration', 'godray', 'godrayDecay', 'godrayThreshold', 'bloomThreshold', 'bloomKnee', 'bloomStrength', 'bloomRadius'];
const VEC_KEYS = ['lift', 'gain', 'shadowTint', 'highTint', 'godrayTint'];

function cloneParams(p) {
  const s = {};
  for (const k of NUM_KEYS) s[k] = p[k];
  for (const k of VEC_KEYS) s[k] = p[k].clone();
  return s;
}

// ---------------------------------------------------------------------------
// 공용 정점 셰이더
// ---------------------------------------------------------------------------
const FS_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// NaN/Inf/과대값 정화 — 씬의 어떤 픽셀 하나라도 NaN/Inf면 블룸 블러가 화면 전체로 퍼뜨려 검은 화면이 되므로 입구에서 차단
const SANITIZE_GLSL = /* glsl */`
vec3 sanitize(vec3 c) {
  bvec3 bad = bvec3(isnan(c.x) || isinf(c.x), isnan(c.y) || isinf(c.y), isnan(c.z) || isinf(c.z));
  c = mix(c, vec3(0.0), vec3(bad));
  return clamp(c, 0.0, 64.0);
}
`;

// 갓레이 1단계: 밝기·깊이 마스크(1/2 해상도)
//   - 하늘(깊이가 먼 곳)의 밝은 픽셀이 광원, 함선/섬은 실루엣으로 가림
//   - 하늘이 아닌 밝은 픽셀(수면 글리터 등)은 약하게만 기여
const MASK_FRAG = /* glsl */`
${SANITIZE_GLSL}
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uSun;
uniform float uAspect;
uniform float uNear;
uniform float uFar;
uniform float uThreshold;
uniform float uRadius;
uniform float uUseDepth;
uniform float uHorizonY;
uniform vec2 uTexel;
varying vec2 vUv;

float linDepth(float d) {
  float z = d * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
}

void main() {
  vec3 c = sanitize(texture2D(tColor, vUv).rgb);
  // 최소 필터(십자 4탭): 별·스파클 같은 1~3px 점광원은 제거하고 태양 원반/후광 같은 넓은 광원만 남김(점광원 줄무늬 방지)
  vec2 px = uTexel * 2.0;
  vec3 c1 = sanitize(texture2D(tColor, vUv + vec2(px.x, 0.0)).rgb);
  vec3 c2 = sanitize(texture2D(tColor, vUv - vec2(px.x, 0.0)).rgb);
  vec3 c3 = sanitize(texture2D(tColor, vUv + vec2(0.0, px.y)).rgb);
  vec3 c4 = sanitize(texture2D(tColor, vUv - vec2(0.0, px.y)).rgb);
  vec3 W = vec3(0.2126, 0.7152, 0.0722);
  float lum = min(dot(c, W), min(min(dot(c1, W), dot(c2, W)), min(dot(c3, W), dot(c4, W))));
  vec2 dv = (vUv - uSun) * vec2(uAspect, 1.0);
  float r = length(dv);
  float rad = 1.0 - smoothstep(uRadius * 0.3, uRadius, r);
  float sky = 1.0;
  if (uUseDepth > 0.5) {
    float ld = linDepth(texture2D(tDepth, vUv).x);
    sky = smoothstep(uFar * 0.30, uFar * 0.55, ld);
  }
  // 수평선 아래(원거리 수면 글리터)는 광원에서 제외 — 하늘만 광원
  sky *= smoothstep(uHorizonY - 0.012, uHorizonY + 0.004, vUv.y);
  // 하늘: 태양 주변 반경 안의 하늘은 기본 광원(가림 실루엣이 광선을 만든다), 임계 이상 밝은 곳(원반/후광)은 더 강하게
  float wSky = sky * (0.30 + 0.70 * smoothstep(uThreshold, uThreshold * 2.2, lum));
  // 하늘이 아닌 밝은 픽셀(수면 글리터, 화염)은 거의 제외(세로 기둥 아티팩트 방지)
  float wObj = (1.0 - sky) * smoothstep(uThreshold * 2.5, uThreshold * 5.0, lum) * 0.03;
  float w = rad * (wSky + wObj);
  // 색은 유지하되 밝기는 압축 — 하늘이 얼마나 밝든 광선 기여가 폭주하지 않게(합성에서 강도로 스케일)
  vec3 col = c / (1.0 + lum);
  gl_FragColor = vec4(col * w, 1.0);
}
`;

// 갓레이 2단계: 태양 방향 방사 블러(2회 반복, 조밀도 다르게)
const RADIAL_FRAG = /* glsl */`
${SANITIZE_GLSL}
uniform sampler2D tInput;
uniform vec2 uSun;
uniform float uDensity;
uniform float uDecay;
uniform float uWeight;
varying vec2 vUv;
const int N = 16;

void main() {
  vec2 dir = (vUv - uSun) * uDensity / float(N);
  vec2 uv = vUv;
  vec3 acc = vec3(0.0);
  float illum = 1.0;
  float wsum = 0.0;
  for (int i = 0; i < N; i++) {
    // 화면 밖 탭은 0(가장자리 픽셀 반복으로 생기는 줄무늬 방지)
    float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
    acc += texture2D(tInput, uv).rgb * (illum * inside);
    wsum += illum;
    illum *= uDecay;
    uv -= dir;
  }
  gl_FragColor = vec4(sanitize(acc / wsum * uWeight), 1.0);
}
`;

// ---------------------------------------------------------------------------
// 앰비언트 오클루전(GTAO) — three/addons GTAOShader를 씬 깊이 텍스처만으로 구동(노멀은 깊이 미분으로 복원 → G버퍼 재렌더 없음)
//   출력: r = AO(거리 페이드 적용), g = 선형 뷰 깊이(m). 하늘(깊이 1)은 (1, 1e4).
//   거리 페이드: uFadeStart~uFadeEnd(m) 사이에서 1로 수렴 → 근접 함선 갑판의 접촉 그늘만 남고 원경 바다/섬엔 영향 없음.
// ---------------------------------------------------------------------------
function buildAOFragment() {
  let src = GTAOShader.fragmentShader;
  // 하늘 픽셀: discard 대신 (AO=1, 깊이=먼 곳)을 기록 → 별도 클리어 없이도 버퍼가 항상 유효
  const re = /if\s*\(\s*depth\s*>=\s*1\.0\s*\)\s*\{\s*discard;\s*return;\s*\}/;
  if (!re.test(src)) throw new Error('GTAOShader 소스 형태가 예상과 다름(하늘 분기)');
  src = src.replace(re, 'if (depth >= 1.0) { gl_FragColor = vec4(1.0, 1.0e4, 0.0, 1.0); return; }');
  return `uniform float uFadeStart;\nuniform float uFadeEnd;\n${src}`;
}

// AO 깊이 가중 분리 블러(1/2 해상도, 5탭 가우시안 × 깊이 유사도) — GTAO의 5×5 매직스퀘어 노이즈 패턴을 한 주기만큼 평활
const AO_BLUR_FRAG = /* glsl */`
uniform sampler2D tAO;
uniform vec2 uDir; // 텍셀 단위 방향((1/w,0) 또는 (0,1/h))
varying vec2 vUv;
void main() {
  vec2 c = texture2D(tAO, vUv).rg;
  float tol = 0.04 * c.g + 0.15; // 깊이 허용 오차: 거리 비례 + 최소값(m)
  float wsum = 6.0;
  float acc = c.r * 6.0;
  for (int i = 1; i <= 2; i++) {
    float wi = (i == 1) ? 4.0 : 1.0; // 가우시안 [1 4 6 4 1]
    vec2 o = uDir * float(i);
    vec2 a = texture2D(tAO, vUv + o).rg;
    vec2 b = texture2D(tAO, vUv - o).rg;
    float wa = wi * exp(-abs(a.g - c.g) / tol);
    float wb = wi * exp(-abs(b.g - c.g) / tol);
    acc += a.r * wa + b.r * wb;
    wsum += wa + wb;
  }
  gl_FragColor = vec4(acc / wsum, c.g, 0.0, 1.0);
}
`;

// 갓레이 3단계: 원본 + 광선(additive) — 전체 해상도, 이 패스가 씬 버퍼 복사와 AO 합성(깊이 가중 업샘플)도 겸한다
const RAY_COMPOSITE_FRAG = /* glsl */`
${SANITIZE_GLSL}
uniform sampler2D tScene;
uniform sampler2D tRays;
uniform sampler2D tAO;     // r: AO, g: 선형 깊이(m) — 1/2 해상도
uniform sampler2D tDepth;
uniform vec2 uAoTexel;
uniform float uAoStrength; // 0이면 AO 끔
uniform float uAoDebug;
uniform float uNear;
uniform float uFar;
uniform vec3 uTint;
uniform vec2 uSun;
uniform float uAspect;
uniform float uIntensity;
uniform float uDebug;
varying vec2 vUv;

float linDepth(float d) {
  float z = d * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
}

// 1/2 해상도 AO를 전체 해상도 깊이로 가중 업샘플(양방향) — 돛대/난간 가장자리의 번짐(헤일로) 방지
float sampleAO() {
  float d = texture2D(tDepth, vUv).x;
  if (d >= 1.0) return 1.0;
  float ld = linDepth(d);
  vec2 st = vUv / uAoTexel - 0.5;
  vec2 f = fract(st);
  vec2 base = (floor(st) + 0.5) * uAoTexel;
  vec2 s0 = texture2D(tAO, base).rg;
  vec2 s1 = texture2D(tAO, base + vec2(uAoTexel.x, 0.0)).rg;
  vec2 s2 = texture2D(tAO, base + vec2(0.0, uAoTexel.y)).rg;
  vec2 s3 = texture2D(tAO, base + uAoTexel).rg;
  vec4 w = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  float tol = 0.04 * ld + 0.15;
  vec4 dz = abs(vec4(s0.g, s1.g, s2.g, s3.g) - ld);
  vec4 wd = w * exp(-dz / tol);
  float ws = dot(wd, vec4(1.0));
  if (ws < 1e-4) return dot(w, vec4(s0.r, s1.r, s2.r, s3.r)); // 전부 불일치(얇은 물체) → 일반 이중선형
  return dot(wd, vec4(s0.r, s1.r, s2.r, s3.r)) / ws;
}

void main() {
  vec3 scene = sanitize(texture2D(tScene, vUv).rgb);
  if (uAoStrength > 0.001) {
    float ao = clamp(sampleAO(), 0.0, 1.0);
    if (uAoDebug > 0.5) { gl_FragColor = vec4(vec3(ao), 1.0); return; }
    scene *= mix(1.0, ao, uAoStrength);
  }
  // 태양에서 멀어질수록 광선 감쇠(화면 전체로 번지지 않게)
  float dist = length((vUv - uSun) * vec2(uAspect, 1.0));
  float fall = 1.0 - smoothstep(0.12, 1.05, dist);
  vec3 r0 = texture2D(tRays, vUv).rgb;
  // 상한 압축(강도 이상으로 더해지지 않음) → 하늘 밝기와 무관하게 안정적인 세기
  vec3 rays = (r0 / (0.35 + r0)) * uTint * (uIntensity * fall);
  // 이미 매우 밝은 곳(태양 주변 하늘)엔 덜 더해 백색 포화 방지 — 광선은 어두운 배경(산·안개·돛) 위에서 보이도록
  float sl = dot(scene, vec3(0.2126, 0.7152, 0.0722));
  rays *= 1.0 - 0.65 * smoothstep(0.5, 1.5, sl);
  if (uDebug > 1.5) { gl_FragColor = vec4(rays, 1.0); return; }
  if (uDebug > 0.5) { gl_FragColor = vec4(texture2D(tRays, vUv).rgb, 1.0); return; }
  gl_FragColor = vec4(scene + rays, 1.0);
}
`;

// 컬러 그레이딩(리니어 HDR 입력 → 리니어 HDR 출력, 톤매핑은 OutputPass에서)
const GRADE_SHADER = {
  name: 'ColorGradeShader',
  uniforms: {
    tDiffuse: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uExposure: { value: 1 },
    uContrast: { value: 1 },
    uSaturation: { value: 1 },
    uTemp: { value: 0 },
    uLift: { value: new THREE.Vector3(0, 0, 0) },
    uGain: { value: new THREE.Vector3(1, 1, 1) },
    uShadowTint: { value: new THREE.Vector3(1, 1, 1) },
    uHighTint: { value: new THREE.Vector3(1, 1, 1) },
    uSplit: { value: 0 },
    uVignette: { value: 0.3 },
    uGrain: { value: 0.5 },
    uAberration: { value: 0.4 },
    uSharpen: { value: 0.3 },
  },
  vertexShader: FS_VERT,
  fragmentShader: /* glsl */`
uniform sampler2D tDiffuse;
uniform vec2 uRes;
uniform float uTime;
uniform float uExposure;
uniform float uContrast;
uniform float uSaturation;
uniform float uTemp;
uniform vec3 uLift;
uniform vec3 uGain;
uniform vec3 uShadowTint;
uniform vec3 uHighTint;
uniform float uSplit;
uniform float uVignette;
uniform float uGrain;
uniform float uAberration;
uniform float uSharpen;
varying vec2 vUv;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 uv = vUv;
  vec2 cc = uv - 0.5;
  float r2 = dot(cc, cc);

  // 가장자리 색수차(미세) — 화면 중앙 ~35%는 정확히 0, 모서리로 갈수록 R/B 분리(모서리 최대 ~2px)
  vec2 ab = cc * r2 * smoothstep(0.05, 0.4, r2) * uAberration * 0.012;
  vec3 col;
  col.r = texture2D(tDiffuse, uv + ab).r;
  col.g = texture2D(tDiffuse, uv).g;
  col.b = texture2D(tDiffuse, uv - ab).b;

  // 미세 샤픈(언샤프 마스크, 십자 4탭) — 블룸/하프해상도 합성으로 물러진 디테일 복원. HDR 스파이크 증폭 방지용 클램프
  if (uSharpen > 0.001) {
    vec2 px = 1.0 / uRes;
    vec3 avg = texture2D(tDiffuse, uv + vec2(px.x, 0.0)).rgb + texture2D(tDiffuse, uv - vec2(px.x, 0.0)).rgb
             + texture2D(tDiffuse, uv + vec2(0.0, px.y)).rgb + texture2D(tDiffuse, uv - vec2(0.0, px.y)).rgb;
    avg *= 0.25;
    col += clamp(col - avg, -0.08, 0.08) * uSharpen;
  }

  col *= uExposure;

  // 색온도
  col *= vec3(1.0 + 0.18 * uTemp, 1.0 + 0.02 * uTemp, 1.0 - 0.22 * uTemp);

  // lift / gain (리니어)
  col = max(col * uGain + uLift, 0.0);

  // 로그 콘트라스트(0.18 회색 피벗) — HDR 값에도 안전
  col = 0.18 * pow(col / 0.18 + 1e-5, vec3(uContrast));

  // 스플릿 토닝: 압축 휘도로 그림자/하이라이트 가중
  float lum = dot(col, LUMA);
  float lt = lum / (1.0 + lum);
  float wS = 1.0 - smoothstep(0.0, 0.45, lt);
  float wH = smoothstep(0.30, 0.85, lt);
  col *= mix(vec3(1.0), uShadowTint, wS * uSplit);
  col *= mix(vec3(1.0), uHighTint, wH * uSplit);

  // 채도
  lum = dot(col, LUMA);
  col = mix(vec3(lum), col, uSaturation);

  // 비네트(부드럽고 넓게 — 가독성 유지)
  float vd = length(cc * vec2(1.15, 1.0));
  float vig = 1.0 - uVignette * smoothstep(0.28, 0.98, vd);
  col *= vig;

  // 필름 그레인(미세, 시간에 따라 변화, 중간톤에서 가장 눈에 띔)
  float n = hash12(uv * uRes + vec2(fract(uTime * 13.7) * 71.0, fract(uTime * 7.3) * 37.0)) - 0.5;
  float gl = clamp(lum, 0.0, 1.0);
  col += n * uGrain * (0.006 + 0.022 * gl * (1.0 - gl * 0.6));

  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`,
};

// ---------------------------------------------------------------------------
// 씬 패스: MSAA 렌더타깃(깊이 텍스처 포함)에 씬을 그린다. 컴포저 버퍼는 건드리지 않음.
// ---------------------------------------------------------------------------
class ScenePass extends Pass {
  constructor(target) {
    super();
    this.target = target;
    this.scene = null;
    this.camera = null;
    this.needsSwap = false;
  }
  render(renderer) {
    if (!this.scene || !this.camera) return;
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
  }
  setSize(w, h) { this.target.setSize(w, h); }
  dispose() { this.target.dispose(); }
}

// ---------------------------------------------------------------------------
// AO 패스: 씬 깊이 → GTAO(1/2 또는 전체 해상도) → 깊이 가중 분리 블러(가로/세로). 결과는 this.texture(r=AO, g=깊이).
// 컴포저 버퍼는 건드리지 않고(needsSwap=false) 갓레이 합성 패스가 tAO로 읽어 씬에 곱한다.
// ---------------------------------------------------------------------------
class AOPass extends Pass {
  constructor(sceneTarget, width, height, opts) {
    super();
    this.sceneTarget = sceneTarget;
    this.opts = opts;
    this.camera = null;
    this.needsSwap = false;
    this._w = width; this._h = height;
    this._scale = 0.5;
    const rtOpts = { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    const [aw, ah] = this._aoSize(width, height);
    this.rtA = new WebGLRT(aw, ah, rtOpts, 'PostFX.ao.a');
    this.rtB = new WebGLRT(aw, ah, rtOpts, 'PostFX.ao.b');
    this.aoW = aw; this.aoH = ah;
    this.noise = generateMagicSquareNoise();

    this.aoMat = new THREE.ShaderMaterial({
      defines: Object.assign({}, GTAOShader.defines, {
        PERSPECTIVE_CAMERA: 1, SAMPLES: 12, NORMAL_VECTOR_TYPE: 0, DEPTH_SWIZZLING: 'x', SCREEN_SPACE_RADIUS: 0, SCENE_CLIP_BOX: 0,
        // 출력: r = 거리 페이드 적용 AO(clamp — 비정상값이 블러/블룸으로 번지지 않게), g = 선형 깊이(m)
        FRAGMENT_OUTPUT: 'vec4(mix(clamp(ao, 0.0, 1.0), 1.0, smoothstep(uFadeStart, uFadeEnd, -viewPos.z)), -viewPos.z, 0.0, 1.0)',
      }),
      uniforms: Object.assign(THREE.UniformsUtils.clone(GTAOShader.uniforms), { uFadeStart: { value: 60 }, uFadeEnd: { value: 140 } }),
      vertexShader: FS_VERT,
      fragmentShader: buildAOFragment(),
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    });
    const au = this.aoMat.uniforms;
    au.tNoise.value = this.noise;
    au.tDepth.value = sceneTarget.depthTexture;
    au.tNormal.value = null;
    au.resolution.value.set(aw, ah);
    au.distanceExponent.value = 1.0;
    au.distanceFallOff.value = 1.0;

    this.blurMat = new THREE.ShaderMaterial({
      uniforms: { tAO: { value: null }, uDir: { value: new THREE.Vector2(1 / aw, 0) } },
      vertexShader: FS_VERT, fragmentShader: AO_BLUR_FRAG, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    });
    this.quad = new FullScreenQuad(this.aoMat);
    this.texture = this.rtA.texture;
  }

  _aoSize(w, h) {
    const s = this.opts?.quality === 'full' ? 1 : 0.5;
    this._scale = s;
    return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
  }

  setSize(w, h) {
    this._w = w; this._h = h;
    this._applySize();
  }

  _applySize() {
    const [aw, ah] = this._aoSize(this._w, this._h);
    if (aw === this.aoW && ah === this.aoH) return;
    this.aoW = aw; this.aoH = ah;
    this.rtA.setSize(aw, ah);
    this.rtB.setSize(aw, ah);
    this.aoMat.uniforms.resolution.value.set(aw, ah);
  }

  render(renderer) {
    const cam = this.camera;
    const o = this.opts;
    if (!cam || !o?.enabled || !this.sceneTarget.depthTexture) return;
    this._applySize(); // quality 변경 반영
    const au = this.aoMat.uniforms;
    au.tDepth.value = this.sceneTarget.depthTexture;
    au.cameraNear.value = cam.near;
    au.cameraFar.value = cam.far;
    au.cameraProjectionMatrix.value.copy(cam.projectionMatrix);
    au.cameraProjectionMatrixInverse.value.copy(cam.projectionMatrixInverse);
    au.cameraWorldMatrix.value.copy(cam.matrixWorld);
    au.radius.value = o.radius;
    au.thickness.value = o.thickness;
    au.scale.value = o.power;
    au.uFadeStart.value = o.fadeStart;
    au.uFadeEnd.value = o.fadeEnd;
    // 1) GTAO → A
    this.quad.material = this.aoMat;
    renderer.setRenderTarget(this.rtA);
    this.quad.render(renderer);
    // 2) 깊이 가중 블러 가로(A→B) / 세로(B→A)
    const bu = this.blurMat.uniforms;
    this.quad.material = this.blurMat;
    bu.tAO.value = this.rtA.texture; bu.uDir.value.set(1 / this.aoW, 0);
    renderer.setRenderTarget(this.rtB);
    this.quad.render(renderer);
    bu.tAO.value = this.rtB.texture; bu.uDir.value.set(0, 1 / this.aoH);
    renderer.setRenderTarget(this.rtA);
    this.quad.render(renderer);
    this.texture = this.rtA.texture;
  }

  dispose() {
    this.rtA.dispose(); this.rtB.dispose();
    this.aoMat.dispose(); this.blurMat.dispose();
    this.noise.dispose();
    this.quad.dispose();
  }
}

// ---------------------------------------------------------------------------
// 갓레이 패스: 마스크(1/2) → 방사 블러 ×2(1/2) → 합성(전체). 씬 텍스처를 읽어 writeBuffer에 씀(needsSwap).
// ---------------------------------------------------------------------------
class GodRaysPass extends Pass {
  constructor(sceneTarget, width, height) {
    super();
    this.sceneTarget = sceneTarget;
    this.needsSwap = true;
    const half = { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    const hw = Math.max(1, Math.round(width / 2));
    const hh = Math.max(1, Math.round(height / 2));
    this.rtMask = new WebGLRT(hw, hh, half, 'PostFX.godray.mask');
    this.rtA = new WebGLRT(hw, hh, half, 'PostFX.godray.a');
    this.rtB = new WebGLRT(hw, hh, half, 'PostFX.godray.b');

    this.maskMat = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: null }, tDepth: { value: null },
        uSun: { value: new THREE.Vector2(0.5, 0.5) }, uAspect: { value: 1 },
        uNear: { value: 0.5 }, uFar: { value: 6000 },
        uThreshold: { value: 0.5 }, uRadius: { value: 0.75 }, uUseDepth: { value: 1 }, uHorizonY: { value: 0.5 }, uTexel: { value: new THREE.Vector2(1 / 960, 1 / 540) },
      },
      vertexShader: FS_VERT, fragmentShader: MASK_FRAG, depthTest: false, depthWrite: false,
    });
    this.radialMat = new THREE.ShaderMaterial({
      uniforms: { tInput: { value: null }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uDensity: { value: 1 }, uDecay: { value: 0.96 }, uWeight: { value: 1 } },
      vertexShader: FS_VERT, fragmentShader: RADIAL_FRAG, depthTest: false, depthWrite: false,
    });
    this.compMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null }, tRays: { value: null }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uAspect: { value: 1 }, uIntensity: { value: 0 }, uDebug: { value: 0 },
        tAO: { value: null }, tDepth: { value: null }, uAoTexel: { value: new THREE.Vector2(1 / 640, 1 / 360) }, uAoStrength: { value: 0 }, uAoDebug: { value: 0 }, uNear: { value: 0.5 }, uFar: { value: 6000 },
      },
      vertexShader: FS_VERT, fragmentShader: RAY_COMPOSITE_FRAG, depthTest: false, depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.maskMat);

    // AO 합성 입력(PostFX가 매 프레임 세팅): { texture, texelW, texelH, strength, debug }
    this.ao = { texture: null, texelW: 1 / 640, texelH: 1 / 360, strength: 0, debug: 0 };
    this.sunUv = new THREE.Vector2(0.5, 0.5);
    this.intensity = 0; // 프리셋 강도 × 화면 내 태양 페이드
    this.decay = 0.96;
    this.tint = new THREE.Vector3(1, 1, 1);
    this.threshold = 0.5;
    this.radius = 0.6;
    this.near = 0.5;
    this.far = 6000;
    this.horizonY = 0.5; // 수평선의 화면 uv y(카메라 롤 없음 가정)
    this.debug = 0;
    this._w = width; this._h = height;
  }

  setSize(w, h) {
    this._w = w; this._h = h;
    const hw = Math.max(1, Math.round(w / 2));
    const hh = Math.max(1, Math.round(h / 2));
    this.rtMask.setSize(hw, hh);
    this.rtA.setSize(hw, hh);
    this.rtB.setSize(hw, hh);
  }

  render(renderer, writeBuffer /*, readBuffer */) {
    const active = this.intensity > 0.002;
    if (active) {
      // 1) 마스크
      const mu = this.maskMat.uniforms;
      mu.tColor.value = this.sceneTarget.texture;
      mu.tDepth.value = this.sceneTarget.depthTexture;
      mu.uUseDepth.value = this.sceneTarget.depthTexture ? 1 : 0;
      mu.uSun.value.copy(this.sunUv);
      mu.uAspect.value = this._w / Math.max(1, this._h);
      mu.uNear.value = this.near;
      mu.uFar.value = this.far;
      mu.uThreshold.value = this.threshold;
      mu.uRadius.value = this.radius;
      mu.uTexel.value.set(1 / Math.max(1, this._w), 1 / Math.max(1, this._h));
      mu.uHorizonY.value = this.horizonY;
      this.quad.material = this.maskMat;
      renderer.setRenderTarget(this.rtMask);
      this.quad.render(renderer);

      // 2) 방사 블러 2회(거친 → 조밀)
      const ru = this.radialMat.uniforms;
      ru.uSun.value.copy(this.sunUv);
      ru.uDecay.value = this.decay;
      this.quad.material = this.radialMat;
      ru.tInput.value = this.rtMask.texture; ru.uDensity.value = 1.0; ru.uWeight.value = 1.0;
      renderer.setRenderTarget(this.rtA);
      this.quad.render(renderer);
      ru.tInput.value = this.rtA.texture; ru.uDensity.value = 1.0 / 16.0; ru.uWeight.value = 1.0;
      renderer.setRenderTarget(this.rtB);
      this.quad.render(renderer);
    }
    // 3) 합성(씬 복사 + AO 곱 겸함)
    const cu = this.compMat.uniforms;
    cu.tScene.value = this.sceneTarget.texture;
    cu.tRays.value = this.rtB.texture;
    cu.uTint.value.copy(this.tint);
    cu.uSun.value.copy(this.sunUv);
    cu.uAspect.value = this._w / Math.max(1, this._h);
    cu.uIntensity.value = active ? this.intensity : 0;
    cu.uDebug.value = active ? this.debug : 0;
    const ao = this.ao;
    const aoOn = ao.texture && ao.strength > 0.001 && this.sceneTarget.depthTexture;
    cu.tAO.value = aoOn ? ao.texture : null;
    cu.tDepth.value = this.sceneTarget.depthTexture ?? null;
    cu.uAoTexel.value.set(ao.texelW, ao.texelH);
    cu.uAoStrength.value = aoOn ? ao.strength : 0;
    cu.uAoDebug.value = aoOn ? ao.debug : 0;
    cu.uNear.value = this.near;
    cu.uFar.value = this.far;
    this.quad.material = this.compMat;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() {
    this.rtMask.dispose(); this.rtA.dispose(); this.rtB.dispose();
    this.maskMat.dispose(); this.radialMat.dispose(); this.compMat.dispose();
    this.quad.dispose();
  }
}

function WebGLRT(w, h, opts, name) {
  const rt = new THREE.WebGLRenderTarget(w, h, opts);
  rt.texture.name = name;
  return rt;
}

// ---------------------------------------------------------------------------
// PostFX 본체
// ---------------------------------------------------------------------------
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector4();

export class PostFX {
  constructor(renderer) {
    this.renderer = renderer;
    this.enabled = true;
    this.scene = null;
    this.camera = null;
    this.env = null;
    this._sunDir = new THREE.Vector3(0.3, 0.6, 0.4).normalize();
    this._presetName = 'day';
    this._tgt = PRESETS.day;
    this._cur = cloneParams(PRESETS.day);
    this._snapped = false;
    this._time = 0;
    this._failed = false;
    this.debugRays = 0; // 1: 광선 버퍼만, 2: 광선×틴트×강도만 (개발용)
    this.sharpen = 0.3; // 언샤프 마스크 강도(0=끔)
    // 앰비언트 오클루전(GTAO) 옵션 — 런타임에 필드를 바꾸면 다음 프레임부터 반영
    //   quality: 'half'(1/2 해상도, 기본) | 'full'   radius: 월드 반경(m)   thickness: 두께 휴리스틱(m; 이보다 깊이 차가 큰 표본은 무시 → 원경 헤일로 방지)
    //   power: AO 지수(클수록 진함)   strength: 씬에 곱하는 비율(0~1)   fadeStart/fadeEnd: 카메라 거리(m) 페이드 — 근접 갑판만 그늘, 원경 바다/섬 영향 없음
    this.ao = { enabled: true, quality: 'half', radius: 2.0, thickness: 1.6, power: 2.4, strength: 1.0, fadeStart: 90, fadeEnd: 200, debug: 0 };

    const size = renderer.getSize(new THREE.Vector2());
    const pr = renderer.getPixelRatio();
    const w = Math.max(1, Math.round(size.width * pr));
    const h = Math.max(1, Math.round(size.height * pr));

    // 씬 타깃: MSAA×4 + HalfFloat + 깊이 텍스처(갓레이 하늘 마스크용)
    const depthTex = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    depthTex.format = THREE.DepthFormat;
    depthTex.minFilter = THREE.NearestFilter;
    depthTex.magFilter = THREE.NearestFilter;
    this.sceneTarget = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType, samples: 4, depthBuffer: true, stencilBuffer: false, depthTexture: depthTex,
    });
    this.sceneTarget.texture.name = 'PostFX.scene';

    // 컴포저 핑퐁 버퍼는 MSAA 없는 HalfFloat(씬은 위 타깃에 그리므로)
    const pingpong = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false });
    pingpong.texture.name = 'PostFX.pp1';
    this.composer = new EffectComposer(renderer, pingpong);

    this.scenePass = new ScenePass(this.sceneTarget);
    // AO는 선택 기능 — 셰이더 구성 실패 시 끄고 계속(나머지 체인은 그대로)
    this.aoPass = null;
    try {
      this.aoPass = new AOPass(this.sceneTarget, w, h, this.ao);
    } catch (e) {
      console.warn('[postfx] AO 패스 생성 실패 → AO 끔', e);
      this.ao.enabled = false;
    }
    this.godRays = new GodRaysPass(this.sceneTarget, w, h);
    // UnrealBloomPass는 주어진 해상도를 내부에서 1/2로 다운샘플한다 → 전체 해상도를 넘겨 1/2 해상도 블룸
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.4, 0.55, 0.85);
    this.grade = new ShaderPass(GRADE_SHADER);
    this.output = new OutputPass();

    this.composer.addPass(this.scenePass);
    if (this.aoPass) this.composer.addPass(this.aoPass);
    this.composer.addPass(this.godRays);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.grade);
    this.composer.addPass(this.output);

    this.grade.uniforms.uRes.value.set(w, h);
    this._applyParams();
  }

  // 매 프레임 호출될 수 있음(같으면 무시)
  setScene(scene, camera) {
    if (this.scene === scene && this.camera === camera) return;
    this.scene = scene;
    this.camera = camera;
    this.scenePass.scene = scene;
    this.scenePass.camera = camera;
    if (this.aoPass) this.aoPass.camera = camera;
  }

  setPreset(name, { snap = false } = {}) {
    const p = PRESETS[name] ?? PRESETS.day;
    this._presetName = PRESETS[name] ? name : 'day';
    this._tgt = p;
    if (!this._snapped || snap) {
      this._snapped = true;
      this._cur = cloneParams(p);
      this._applyParams();
    }
  }

  get preset() { return this._presetName; }

  setSunDirection(v3) {
    if (v3) this._sunDir.copy(v3).normalize();
  }

  setEnvironment(env) {
    this.env = env ?? null;
  }

  resize(w, h) {
    if (!(w > 0 && h > 0)) return;
    const pr = this.renderer.getPixelRatio();
    if (this.composer._pixelRatio !== pr) this.composer.setPixelRatio(pr); // DPR 변경(모니터 이동) 대응
    this.composer.setSize(w, h);
    this.grade.uniforms.uRes.value.set(Math.round(w * pr), Math.round(h * pr));
  }

  render(dt) {
    if (!this.scene || !this.camera) return;
    if (!this.enabled || this._failed) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
      return;
    }
    const d = Math.min(Math.max(dt || 0.016, 0), 0.1);
    this._time += d;
    this._lerpParams(d);
    this._updateSun();
    this._applyParams();
    this._updateAO();
    try {
      this.composer.render(d);
    } catch (e) {
      // 컴포저가 어떤 이유로 실패하면 이후 프레임부터 직접 렌더로 폴백
      console.error('[postfx] composer 실패 → 직접 렌더로 폴백', e);
      this._failed = true;
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose() {
    this.scenePass.dispose();
    this.aoPass?.dispose();
    this.godRays.dispose();
    this.bloom.dispose();
    this.grade.dispose();
    this.output.dispose();
    this.composer.renderTarget1.dispose();
    this.composer.renderTarget2.dispose();
    this.composer.copyPass?.dispose?.();
  }

  // ---- 내부 ---------------------------------------------------------------
  _lerpParams(dt) {
    const k = 1 - Math.exp(-dt * 2.2);
    const c = this._cur;
    const t = this._tgt;
    for (const key of NUM_KEYS) c[key] += (t[key] - c[key]) * k;
    for (const key of VEC_KEYS) c[key].lerp(t[key], k);
  }

  // 태양의 화면 좌표(uv)와 화면 안/밖 페이드
  _updateSun() {
    const cam = this.camera;
    const gr = this.godRays;
    const p = this._cur;
    let fade = 0;
    if (cam) {
      cam.updateMatrixWorld();
      // 환경이 태양 월드 위치를 주면 그것을, 아니면 카메라 기준 먼 위치를 사용
      const sp = this.env?.sunWorldPosition;
      if (sp && sp.isVector3) _v3.copy(sp);
      else _v3.copy(this._sunDir).multiplyScalar(4000).add(cam.position);
      _v4.set(_v3.x, _v3.y, _v3.z, 1).applyMatrix4(cam.matrixWorldInverse).applyMatrix4(cam.projectionMatrix);
      if (_v4.w > 1e-4) {
        const nx = _v4.x / _v4.w;
        const ny = _v4.y / _v4.w;
        gr.sunUv.set(nx * 0.5 + 0.5, ny * 0.5 + 0.5);
        // 화면 밖으로 나가면 서서히 사라짐(0.45 밖에서 0)
        const edge = Math.max(0, -gr.sunUv.x, gr.sunUv.x - 1, -gr.sunUv.y, gr.sunUv.y - 1);
        fade = 1 - THREE.MathUtils.smoothstep(edge, 0.0, 0.45);
        // 지평선 아래면 0
        fade *= THREE.MathUtils.smoothstep(this._sunDir.y, -0.03, 0.02);
      }
      gr.near = cam.near;
      gr.far = cam.far;
      // 수평선 화면 y: 카메라 전방의 수평 성분 방향 먼 점을 투영(롤 없는 카메라 가정)
      cam.getWorldDirection(_v3);
      _v3.y = 0;
      if (_v3.lengthSq() > 1e-6) {
        _v3.normalize().multiplyScalar(5000).add(cam.position);
        _v4.set(_v3.x, _v3.y, _v3.z, 1).applyMatrix4(cam.matrixWorldInverse).applyMatrix4(cam.projectionMatrix);
        if (Math.abs(_v4.w) > 1e-4) gr.horizonY = THREE.MathUtils.clamp((_v4.y / _v4.w) * 0.5 + 0.5, -1, 2);
      }
    }
    gr.intensity = fade * p.godray;
    gr.decay = p.godrayDecay;
    gr.threshold = p.godrayThreshold;
    gr.tint.copy(p.godrayTint);
    gr.debug = this.debugRays;
  }

  _applyParams() {
    const p = this._cur;
    const u = this.grade.uniforms;
    u.uTime.value = this._time;
    u.uExposure.value = p.exposure;
    u.uContrast.value = p.contrast;
    u.uSaturation.value = p.saturation;
    u.uTemp.value = p.temp;
    u.uLift.value.copy(p.lift);
    u.uGain.value.copy(p.gain);
    u.uShadowTint.value.copy(p.shadowTint);
    u.uHighTint.value.copy(p.highTint);
    u.uSplit.value = p.split;
    u.uVignette.value = p.vignette;
    u.uGrain.value = p.grain;
    u.uAberration.value = p.aberration;
    u.uSharpen.value = this.sharpen;
    this.bloom.threshold = p.bloomThreshold;
    this.bloom.strength = p.bloomStrength;
    this.bloom.radius = p.bloomRadius;
    // 소프트 니(임계~임계+knee 구간에서 서서히 기여) — UnrealBloomPass 하이패스의 smoothWidth
    const hp = this.bloom.highPassUniforms?.smoothWidth;
    if (hp) hp.value = Math.max(0.01, p.bloomKnee);
  }

  // AO 패스 on/off와 합성 입력 동기화(옵션 객체는 런타임에 자유롭게 수정 가능)
  _updateAO() {
    const ap = this.aoPass;
    const o = this.ao;
    const on = !!(ap && o.enabled && this.sceneTarget.depthTexture);
    if (ap) ap.enabled = on;
    const g = this.godRays.ao;
    if (on) {
      ap._applySize(); // quality 변경을 합성 텍셀 크기에 즉시 반영
      g.texture = ap.texture;
      g.texelW = 1 / Math.max(1, ap.aoW);
      g.texelH = 1 / Math.max(1, ap.aoH);
      g.strength = THREE.MathUtils.clamp(o.strength, 0, 1);
      g.debug = o.debug;
    } else {
      g.texture = null;
      g.strength = 0;
      g.debug = 0;
    }
  }
}
