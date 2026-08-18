// 지형 v2 — 절차 생성 섬(fbm 변위 극좌표 그리드) + 버텍스 컬러 + InstancedMesh 소나무/바위 + 원경 산 실루엣 링
// SPEC2 B절 terrain.js 인터페이스:
//   const terrain = new Terrain(scene, { seed });
//   terrain.build([{ x, z, r, h }, ...]);   // 여러 번 호출 가능(누적)
//   terrain.heightAt(x, z);                 // 지형 높이(섬 밖이면 -Infinity)
//   terrain.dispose();
// 규약: 외부 리소스 없음(전부 절차 생성), 결정적(시드), 공유 재질/지오메트리는 userData.shared=true.
// 예산: 섬당 정점 ≤ 12k, 소나무 인스턴스 총 ≤ 6000.
import * as THREE from 'three';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ───────────────────────── 상수/예산 ─────────────────────────
// 극좌표 그리드 분할(섬 반지름에 비례, 정점 ≤ 192*58+1 = 11137 < 12k)
const ANGULAR_MIN = 128;
const ANGULAR_MAX = 192;
const RADIAL_MIN = 40;
const RADIAL_MAX = 58;
const OUTER_MUL = 1.45; // 그리드 바깥 반경 = r * 1.45 * 신장률 (해저 -25m 까지)
const SEA_DEPTH = 26; // 섬 가장자리 해저 깊이
const TREE_BUDGET = 6000; // 소나무 인스턴스 총량 상한
const ROCK_BUDGET = 1800;
const FAR_RING_R = [2450, 3100, 3850]; // 원경 실루엣 링 반경 3겹(카메라 far 6000, 하늘돔 4200 안쪽) — 가까울수록 진하고 멀수록 안개에 묻힘

// ───────────────────────── 유틸 ─────────────────────────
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
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
function sstep(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
const lerp = (a, b, t) => a + (b - a) * t;

// fbm(표준) — 결과 대략 [-0.9, 0.9]
function fbm(nz, x, y, oct, lac = 2.03, gain = 0.5) {
  let a = 1;
  let f = 1;
  let s = 0;
  let n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * nz.noise(x * f, y * f);
    n += a;
    a *= gain;
    f *= lac;
    x += 3.17;
    y -= 1.91;
  }
  return s / n;
}
// 능선형(ridged) fbm — 결과 [0, 1], 봉우리 날카로움
function ridged(nz, x, y, oct, lac = 2.1, gain = 0.5) {
  let a = 1;
  let f = 1;
  let s = 0;
  let n = 0;
  for (let i = 0; i < oct; i++) {
    const v = 1 - Math.abs(nz.noise(x * f, y * f));
    s += a * v * v;
    n += a;
    a *= gain;
    f *= lac;
    x += 7.3;
    y += 2.7;
  }
  return s / n;
}

// ───────────────────────── 공유 재질/지오메트리(모듈 레벨) ─────────────────────────
const _shared = {};
function ensureShared() {
  if (_shared.ready) return _shared;
  _shared.ready = true;

  _shared.detailTex = makeDetailTexture();
  _shared.detailTex.userData.shared = true;
  _shared.terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
    flatShading: false,
    bumpMap: _shared.detailTex, // 평면(xz) 매핑 범프 — uv = 월드 xz / 40
    bumpScale: 4.5,
  });
  _shared.terrainMat.userData.shared = true;
  // 픽셀 단위 미세 디테일(삼면 투영 노이즈: 알갱이·암반 층리·틈·초지 얼룩) — 정점 컬러의 저해상도 한계를 보완
  _shared.terrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uDetail = { value: _shared.detailTex };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTWPos;\nvarying vec3 vTWNormal;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvTWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvTWNormal = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uDetail;\nvarying vec3 vTWPos;\nvarying vec3 vTWNormal;')
      .replace('#include <color_fragment>', TERRAIN_DETAIL_GLSL)
      // 젖은 모래/바위 띠(수면 0~1.6m): 거칠기↓ → 햇빛 반사 광택. 물속도 매끈하게
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n{\n  float wetR = 1.0 - smoothstep(0.35, 1.7, vTWPos.y);\n  roughnessFactor = mix(roughnessFactor, 0.42, wetR * 0.85);\n}');
  };
  _shared.terrainMat.customProgramCacheKey = () => 'terrain-detail-v2';

  _shared.treeMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0,
    side: THREE.DoubleSide, // 원뿔 안쪽이 보이는 각도 대비
  });
  _shared.treeMat.userData.shared = true;

  _shared.rockMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0,
    flatShading: true,
  });
  _shared.rockMat.userData.shared = true;

  _shared.treeGeo = makeTreeGeometry();
  _shared.treeGeo.userData.shared = true;
  _shared.rockGeo = makeRockGeometry();
  _shared.rockGeo.userData.shared = true;
  _shared.rockGeo2 = makeSlabRockGeometry();
  _shared.rockGeo2.userData.shared = true;
  return _shared;
}

// 각진 판상 바위: 정20면체 서브디비전 1 → 노이즈 변위 + 층리 방향(수평 슬랩)으로 눌러 계단진 단면. 해안 암초·절벽 밑 낙석용
function makeSlabRockGeometry() {
  const nz = new SimplexNoise({ random: mulberry32(2718) });
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = nz.noise3d(v.x * 1.1 + 5, v.y * 1.1, v.z * 1.1 - 3);
    v.multiplyScalar(1 + n * 0.22);
    // 수평 층으로 양자화(계단진 판상 단면) + 한 축으로 길쭉
    v.y = Math.round(v.y * 3) / 3 * 0.8 + n * 0.05;
    v.x *= 1.35;
    v.z *= 0.9;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  paintGeometry(g, (vv, o) => o.setHex(0x625c55).offsetHSL(0, 0, vv.y * 0.07 + Math.abs(nz.noise(vv.x * 2, vv.z * 2)) * 0.03));
  g.computeVertexNormals();
  return g;
}

// 소나무 한 그루: 줄기(테이퍼 원통) + 3단 원뿔 갓(위로 갈수록 작고 밝음). 단위 높이 ≈ 9
function makeTreeGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.15, 0.36, 4.6, 5, 1, true);
  trunk.translate(0.05, 2.3, 0);
  trunk.rotateZ(0.06); // 살짝 굽은 줄기
  paintGeometry(trunk, (v, o) => o.setHex(0x4a3524).offsetHSL(0, 0, (v.y - 2.3) * 0.02));
  parts.push(trunk);
  // 갓: 해송(곰솔)처럼 옆으로 펑퍼짐한 납작 층 + 둥근 꼭대기 — 침엽수 '크리스마스 트리' 느낌을 피한다
  const tiers = [
    { r: 2.7, h: 1.9, y: 3.7, seg: 8, c: 0x1e3226, ox: 0.35, oz: -0.15 },
    { r: 2.1, h: 1.8, y: 5.0, seg: 8, c: 0x263f2d, ox: -0.25, oz: 0.25 },
    { r: 1.45, h: 1.7, y: 6.2, seg: 7, c: 0x2d4934, ox: 0.1, oz: 0.05 },
  ];
  // 둥근 꼭대기(납작한 구)
  {
    const dome = new THREE.SphereGeometry(1.15, 6, 3);
    dome.scale(1.15, 0.6, 1.0);
    dome.translate(0.05, 7.4, 0.02);
    paintGeometry(dome, (v, o) => o.setHex(0x304f38).offsetHSL(0, 0, (v.y - 7.4) * 0.03));
    parts.push(dome);
  }
  for (const t of tiers) {
    const g = new THREE.ConeGeometry(t.r, t.h, t.seg, 1, true);
    // 원뿔 밑단을 살짝 울퉁불퉁하게(정점 반경 변주)
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y < 0) {
        const s = 0.85 + 0.3 * Math.abs(Math.sin(i * 12.9898));
        p.setX(i, p.getX(i) * s);
        p.setZ(i, p.getZ(i) * s);
      }
    }
    g.translate(t.ox, t.y + t.h * 0.5, t.oz);
    // 갓 색: 위쪽 정점 조금 밝게(햇빛 받는 면), 아래 어둡게
    paintGeometry(g, (v, o) => o.setHex(t.c).offsetHSL(0, 0, (v.y - t.y - t.h * 0.5) * 0.02));
    parts.push(g);
  }
  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  merged.computeVertexNormals();
  return merged;
}

// 바위: 정20면체 서브디비전 1 + 노이즈 변위, 비인덱스(각진 면) — 회갈색 버텍스 컬러
function makeRockGeometry() {
  const nz = new SimplexNoise({ random: mulberry32(9137) });
  const g = new THREE.IcosahedronGeometry(1, 1); // 이미 비인덱스
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = nz.noise3d(v.x * 1.3, v.y * 1.3, v.z * 1.3);
    const s = 1 + n * 0.28;
    v.multiplyScalar(s);
    v.y *= 0.72; // 납작하게
    p.setXYZ(i, v.x, v.y, v.z);
  }
  paintGeometry(g, (vv, o) => o.setHex(0x6b655d).offsetHSL(0, 0, vv.y * 0.06));
  g.computeVertexNormals();
  return g;
}

// 타일링 디테일 텍스처(256², RGBA): R=fbm 알갱이, G=능선형(틈), B=큰 얼룩. 4D 노이즈로 토러스 샘플 → 이음새 없음
function makeDetailTexture() {
  const N = 256;
  const nz = new SimplexNoise({ random: mulberry32(4421) });
  const data = new Uint8Array(N * N * 4);
  const TAU = Math.PI * 2;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const u = (i / N) * TAU;
      const v = (j / N) * TAU;
      const cu = Math.cos(u);
      const su = Math.sin(u);
      const cv = Math.cos(v);
      const sv = Math.sin(v);
      let r = 0;
      let a = 0.5;
      let f = 1;
      let g = 0;
      for (let o = 0; o < 4; o++) {
        const n = nz.noise4d(cu * f, su * f, cv * f, sv * f);
        r += n * a;
        g += (1 - Math.abs(n)) * a;
        a *= 0.5;
        f *= 2;
      }
      const b = nz.noise4d(cu * 0.5 + 3.3, su * 0.5, cv * 0.5, sv * 0.5 + 1.1) * 0.7 + nz.noise4d(cu + 9.1, su, cv, sv + 4.4) * 0.3;
      const k = (j * N + i) * 4;
      data[k] = THREE.MathUtils.clamp(128 + r * 150, 0, 255);
      data[k + 1] = THREE.MathUtils.clamp(g * 1.05 * 255 - 20, 0, 255);
      data[k + 2] = THREE.MathUtils.clamp(128 + b * 140, 0, 255);
      data[k + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function paintGeometry(geo, fn) {
  const p = geo.attributes.position;
  const col = new Float32Array(p.count * 3);
  const v = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    fn(v, c);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

// 지형 재질 프래그먼트 주입 코드(color_fragment 뒤)
const TERRAIN_DETAIL_GLSL = /* glsl */ `#include <color_fragment>
{
  vec3 wn = normalize(vTWNormal);
  vec3 bw = pow(abs(wn), vec3(4.0));
  bw /= (bw.x + bw.y + bw.z);
  float sc = 1.0 / 46.0;
  vec4 d = texture2D(uDetail, vTWPos.zy * sc) * bw.x + texture2D(uDetail, vTWPos.xz * sc) * bw.y + texture2D(uDetail, vTWPos.xy * sc) * bw.z;
  float sc2 = sc * 5.7;
  vec4 d2 = texture2D(uDetail, vTWPos.zy * sc2 + 0.31) * bw.x + texture2D(uDetail, vTWPos.xz * sc2 + 0.31) * bw.y + texture2D(uDetail, vTWPos.xy * sc2 + 0.31) * bw.z;
  float steep = smoothstep(0.72, 0.42, wn.y);
  // 알갱이/얼룩
  float grain = (d.r - 0.5) * 0.36 + (d2.r - 0.5) * 0.26;
  // 암반 층리(경사면 수평 띠): 2주파 정현파를 날카롭게 → 층 경계가 또렷한 퇴적암 느낌. 노이즈로 살짝 굴곡
  float warp = (d.g - 0.5) * 3.5 + (d2.g - 0.5) * 1.2;
  // 지층은 살짝 기울고(위치에 따라 경사 방향 변화) 일부 구역만 뚜렷(괴상 암반과 층상 암반이 섞임)
  float tilt = (d.b - 0.5) * 0.35 * (vTWPos.x * 0.03 + vTWPos.z * 0.02);
  // 층 두께가 자리마다 다르고(주파수 변조) 위상도 노이즈로 흔들려 규칙적인 줄무늬가 되지 않게
  float fq = 1.6 + (d.b - 0.5) * 1.6;
  float ph = vTWPos.y * fq + tilt + warp + (d2.r - 0.5) * 2.8 + (d.r - 0.5) * 1.6;
  float s1 = sin(ph);
  // 두 번째 층 계열(굵고 성긴 층, 다른 위상): 구역에 따라 가는 층↔굵은 층이 바뀌어 등간격 줄무늬가 이어지지 않는다
  float s1b = sin(vTWPos.y * (0.85 + (d2.b - 0.5) * 0.7) + warp * 0.7 + (d.r - 0.5) * 2.2 + 2.1);
  s1 = mix(s1, s1b, smoothstep(0.42, 0.58, d.r));
  float s2 = sin(vTWPos.y * 0.62 * (0.8 + 0.5 * d.b) + warp * 0.5 + 1.3);
  // 일부 구역만 층리가 뚜렷(괴상 암반 vs 층상 암반) — 세 스케일 노이즈로 얼룩덜룩, 층이 수평으로 끊기게
  float strataMask = (0.3 + 0.7 * smoothstep(0.35, 0.65, d.b)) * (0.5 + 0.5 * smoothstep(0.3, 0.7, d2.b)) * (0.55 + 0.45 * smoothstep(0.35, 0.6, d2.r));
  float strata = ((smoothstep(-0.2, 0.7, s1) - 0.5) * 0.7 + s2 * 0.3) * strataMask;
  // 층 경계 어두운 선
  float seam = smoothstep(0.55, 0.9, -s1) * 0.28 * strataMask;
  float crack = smoothstep(0.62, 0.9, d2.g) * 0.35 + smoothstep(0.66, 0.92, d.g) * 0.3;
  float rockMod = steep * (strata * 0.15 - seam - crack);
  diffuseColor.rgb *= 1.0 + grain + rockMod;
  // 층리 밝은 턱은 살짝 누렇게(풍화면), 어두운 틈은 푸르스름하게
  diffuseColor.rgb *= mix(vec3(1.0), vec3(1.05, 1.02, 0.94), steep * smoothstep(0.0, 0.5, strata));
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.94, 0.97, 1.03), steep * (seam + crack * 0.6));
  // 초지: 큰 얼룩으로 누런/푸른 변주
  float blot = (d.b - 0.5) * (1.0 - steep);
  diffuseColor.rgb *= mix(vec3(1.0), vec3(1.08, 1.04, 0.86), clamp(blot * 1.2, 0.0, 1.0));
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.9, 0.98, 1.0), clamp(-blot * 0.8, 0.0, 1.0));
}`;

// ───────────────────────── 원경 실루엣 링 셰이더 ─────────────────────────
// 안개색과 산 색을 높이·링 거리에 따라 섞어 "겹겹이 흐려지는 섬" 느낌. 씬 안개색을 onBeforeRender에서 읽는다.
const FAR_VERT = /* glsl */ `
attribute float aH;      // 0(수면) ~ 1(그 지점의 봉우리)
attribute float aShade;  // 좌우 능선 음영(-1~1)
varying float vH;
varying float vShade;
void main() {
  vH = aH;
  vShade = aShade;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const FAR_FRAG = /* glsl */ `
uniform vec3 uFog;
uniform vec3 uMtn;
uniform float uDensity;  // 링이 안개에 묻히는 정도(가까울수록 큼 = 산 색이 진함)
uniform vec3 uAerial;    // 대기 원근 색조(멀수록 푸르스름·밝게)
uniform float uContrast; // 능선 좌우 음영 대비(가까울수록 큼)
varying float vH;
varying float vShade;
void main() {
  // 아래(수면 근처)는 안개에 거의 묻히고, 위로 갈수록 산 색이 드러난다
  float k = uDensity * mix(0.16, 1.0, pow(vH, 0.55));
  // 밤(어두운 안개)에는 산이 하늘보다 어두운 실루엣이어야 함 → 안개 휘도가 낮으면 안개색보다 어두운 색으로
  float fl = dot(uFog, vec3(0.299, 0.587, 0.114));
  float dark = 1.0 - smoothstep(0.02, 0.15, fl);
  // 산 색 = 프리셋 안개색과 산 고유색의 혼합에 거리별 대기 색조를 곱함(먼 링일수록 한색·밝음)
  vec3 mtnBase = mix(mix(uMtn, uFog, 0.3) * uAerial, uFog * 0.55, dark);
  // 능선 음영: 한쪽 비탈은 밝고 반대는 어둡게(형태감), 봉우리 쪽은 살짝 밝게(햇빛/역광 헤이즈)
  vec3 mtn = mtnBase * (0.92 + uContrast * vShade + 0.06 * vH);
  vec3 col = mix(uFog, mtn, k);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ───────────────────────── 섬 높이 필드 ─────────────────────────
// 섬 하나의 해석적 높이 필드. 메시 정점·heightAt·식생 배치가 모두 같은 함수를 쓴다.
class IslandField {
  constructor(spec, index, nz, rng) {
    this.cx = spec.x;
    this.cz = spec.z;
    this.r = Math.max(30, spec.r);
    this.h = Math.max(8, spec.h ?? spec.r * 0.5);
    this.outer = this.r * OUTER_MUL;
    this.nz = nz;
    this.no = 37.1 * index + rng() * 900; // 노이즈 도메인 오프셋(섬마다 다른 모양)
    this.coastAmp = 0.28 + rng() * 0.14; // 해안선 들쭉날쭉 정도(만·곶)
    // 타원 신장: 한 축으로 늘리고 다른 축은 줄여 면적 유지(장축 방향 해안이 r 을 조금 넘을 수 있음 → 충돌 반경 r+60 안)
    const el = 1.05 + rng() * 0.2;
    const ea = rng() * Math.PI;
    this.elCos = Math.cos(ea);
    this.elSin = Math.sin(ea);
    this.elA = 1 / el;
    this.elB = el * 0.92;
    this.outer = this.r * OUTER_MUL * el; // 장축 방향까지 그리드가 덮도록
    this.rockiness = 0.45 + rng() * 0.5; // 계단식 암반 성향
    this.sandiness = 0.45 + rng() * 0.4; // 모래 해안 비율
    // 봉우리(lobe) 2~3개
    const lobeN = rng() < 0.55 ? 3 : 2;
    this.lobes = [];
    const a0 = rng() * Math.PI * 2;
    for (let i = 0; i < lobeN; i++) {
      const ang = a0 + (i / lobeN) * Math.PI * 2 + (rng() - 0.5) * 1.2;
      const dist = (i === 0 ? 0.08 + rng() * 0.18 : 0.26 + rng() * 0.22) * this.r;
      this.lobes.push({
        x: Math.cos(ang) * dist,
        z: Math.sin(ang) * dist,
        rad: (i === 0 ? 0.28 + rng() * 0.12 : 0.18 + rng() * 0.12) * this.r,
        hgt: (i === 0 ? 1.0 : 0.68 + rng() * 0.27) * this.h * 0.78,
      });
    }
    // 주 능선: lobe0 ↔ lobe1
    const A = this.lobes[0];
    const B = this.lobes[1];
    this.ridge = { ax: A.x, az: A.z, bx: B.x, bz: B.z, w: this.r * (0.09 + rng() * 0.05), hgt: this.h * (0.28 + rng() * 0.16) };
    this.terraceStep = THREE.MathUtils.clamp(this.h * 0.075, 4.5, 11);
    // 보정 계수: 격자 샘플로 최고점을 찾아 spec.h 에 맞춘다
    this.k = 1;
    let mx = 1;
    const G = 36;
    for (let i = 0; i <= G; i++) {
      for (let j = 0; j <= G; j++) {
        const px = this.cx + ((i / G) * 2 - 1) * this.r * 1.1;
        const pz = this.cz + ((j / G) * 2 - 1) * this.r * 1.1;
        const y = this.smooth(px, pz);
        if (y > mx) mx = y;
      }
    }
    this.k = THREE.MathUtils.clamp(this.h / mx, 0.55, 1.6);
  }

  // 섬 몸통 마스크(1: 중심, 0: 바다) — 해안선은 fbm으로 들쭉날쭉
  mask(dx, dz) {
    const r = this.r;
    // 타원 좌표계로 변환
    const ex = (dx * this.elCos + dz * this.elSin) * this.elA;
    const ez = (-dx * this.elSin + dz * this.elCos) * this.elB;
    const dn = Math.hypot(ex, ez) / r;
    if (dn > 1.7) return 0;
    const sn = fbm(this.nz, ex / r * 1.35 + this.no, ez / r * 1.35 - this.no, 4);
    const spur = Math.pow(Math.abs(Math.sin(Math.atan2(ez, ex) * 2.5 + this.no)), 6) * 0.14; // 곶(串) 두어 개
    const edge = dn + sn * this.coastAmp - spur;
    return (1 - sstep(0.3, 1.18, edge)) * (1 - sstep(1.2, 1.4, dn)); // 바깥 하드 컷(그리드 밖으로 육지가 나가지 않게)
  }

  // 계단화·해안 다듬기 이전의 매끈한 필드
  smooth(px, pz) {
    const dx = px - this.cx;
    const dz = pz - this.cz;
    const r = this.r;
    const h = this.h;
    const m = this.mask(dx, dz);
    if (m <= 0) {
      // 섬 바깥: 완만한 해저 경사(-SEA_DEPTH 향해)
      const dn = Math.hypot(dx, dz) / r;
      return -SEA_DEPTH * Math.min(1, 0.6 + dn * 0.3);
    }
    // 도메인 워프(봉우리 배치를 유기적으로)
    const wx = dx + fbm(this.nz, dx / r * 0.9 + 11.3 + this.no, dz / r * 0.9 - 4.2, 2) * r * 0.16;
    const wz = dz + fbm(this.nz, dx / r * 0.9 - 6.7, dz / r * 0.9 + 9.1 + this.no, 2) * r * 0.16;

    // 몸통(넓고 낮은 돔)
    let y = h * 0.22 * Math.pow(m, 1.5);
    // 봉우리(lobe): 4-norm으로 부드러운 max
    let ps = 0;
    for (const L of this.lobes) {
      const d = Math.hypot(wx - L.x, wz - L.z) / L.rad;
      const v = L.hgt * Math.exp(-d * d);
      ps += v * v * v * v;
    }
    const peaks = Math.pow(ps, 0.25);
    const upper = sstep(0.12, 0.55, m);
    y += peaks * upper;
    // 주 능선(선분 거리 가우시안)
    {
      const R = this.ridge;
      const vx = R.bx - R.ax;
      const vz = R.bz - R.az;
      const len2 = vx * vx + vz * vz || 1;
      const t = clamp01(((wx - R.ax) * vx + (wz - R.az) * vz) / len2);
      const qx = R.ax + vx * t - wx;
      const qz = R.az + vz * t - wz;
      const d = Math.hypot(qx, qz) / R.w;
      y += R.hgt * Math.exp(-d * d) * upper * (0.7 + 0.3 * Math.sin(t * Math.PI));
    }
    // 능선형 노이즈(작은 지릉·골짜기)
    const rg = ridged(this.nz, px / (r * 0.42) + this.no, pz / (r * 0.42) - this.no * 0.5, 4);
    y += (rg - 0.45) * h * 0.30 * Math.pow(m, 1.2);
    // 상부 잔능선(고도가 높을수록 강함)
    const rg2 = ridged(this.nz, px / (r * 0.16) - this.no * 0.3, pz / (r * 0.16) + this.no * 0.7, 3);
    y += (rg2 - 0.5) * h * 0.09 * upper * m;
    // 저지대 암반 노두(작은 바위 언덕)
    const rg3 = ridged(this.nz, px / (r * 0.085) + this.no * 2.1, pz / (r * 0.085) - this.no * 1.3, 2);
    y += sstep(0.6, 0.9, rg3) * h * 0.04 * m * (1 - upper * 0.6);
    // 골(gully): 능선형 노이즈가 낮은 곳을 살짝 파서 비탈에 침식 골 형성
    y -= sstep(0.5, 0.15, rg3) * h * 0.022 * m;
    // 중간 디테일 + 암석 질감
    y += fbm(this.nz, px / (r * 0.13) - this.no, pz / (r * 0.13) + this.no, 3) * h * 0.085 * Math.pow(m, 0.8);
    y += fbm(this.nz, px / 9.5 + this.no, pz / 9.5, 2) * 0.9 * Math.pow(m, 0.5);
    // 봉우리 최고점이 spec.h 근처가 되도록 보정(양수 구간만 스케일)
    if (y > 0) y *= this.k;
    // 해저로 내려가는 항: 마스크가 0에 가까울수록 깊게
    y -= SEA_DEPTH * Math.pow(1 - m, 2.0);
    return y;
  }

  // 최종 샘플: { y, slope, rock, sandy, m }
  // slope: 매끈 필드의 기울기(≈tan), rock: 계단식 암반 강도(0~1), sandy: 모래 해안 성향(0~1)
  sample(px, pz, out) {
    const eps = 7; // 기울기는 미세 노이즈를 평균하도록 넓게 차분
    const y0 = this.smooth(px, pz);
    const yx = this.smooth(px + eps, pz);
    const yz = this.smooth(px, pz + eps);
    const slope = Math.hypot(yx - y0, yz - y0) / eps;
    const dx = px - this.cx;
    const dz = pz - this.cz;
    const m = this.mask(dx, dz);
    // 암반 구역(저주파 노이즈) × 급경사 → 계단화
    const rockZone = sstep(-0.05, 0.4, fbm(this.nz, px / (this.r * 0.5) + this.no * 1.7, pz / (this.r * 0.5) - 3.3, 2) + 0.2) * this.rockiness;
    const steep = sstep(0.42, 1.05, slope);
    let rock = steep * (0.4 + 0.6 * rockZone);
    // 급경사 침식 질감(작은 골)
    let y = y0 + fbm(this.nz, px / (this.r * 0.04) + this.no, pz / (this.r * 0.04), 2) * this.h * 0.02 * steep;
    if (y0 > 1.5) {
      const st = this.terraceStep;
      const k = y0 / st;
      const f = Math.floor(k);
      const fr = k - f;
      const yt = (f + sstep(0.2, 0.8, fr)) * st;
      const amt = rock * 0.9;
      y = lerp(y, yt, amt);
    }
    // 해안 다듬기: 모래 해안은 수면 근처를 눌러 완만한 모래턱(0~1.5m) 형성, 절벽 해안은 그대로
    // 모래/절벽 구역: 저주파(섬 반경의 ~0.55배) 노이즈 → 만(灣) 하나가 통째로 모래 해변이 되도록 길게 이어지고, 전이는 짧게(모래 아니면 절벽)
    const cn = fbm(this.nz, px / (this.r * 0.55) - this.no * 0.8, pz / (this.r * 0.55) + 5.5, 2);
    // 섬 해안은 대체로 가파르므로(중앙값 경사 ≈0.8) 아주 급한 곳(>1.0~1.5)만 절벽으로 남기고 나머지는 모래 구역 노이즈가 결정
    const sandy = sstep(-0.02, 0.22, cn + this.sandiness - 0.55) * (1 - sstep(1.0, 1.5, slope));
    // 모래턱: |y0-0.5|<13m 구간을 완만하게 눌러(기울기 ≈0.2) 원경에서도 읽히는 폭 15~30m 해변. 뒤쪽(육지 쪽)은 사구 턱으로 이어짐
    const near = sstep(15.0, 6.0, Math.abs(y0 - 0.5));
    const flat = near * sstep(0.25, 0.7, sandy);
    y = lerp(y, 0.55 + (y0 - 0.5) * 0.18, flat * 0.9);
    // 절벽 해안: 모래가 아닌 해안 저지대의 경사면은 암반 강도↑(색·배치 판정용)
    rock = Math.min(1, rock + (1 - sandy) * sstep(0.35, 0.75, slope) * sstep(this.h * 0.3, this.h * 0.03, y0) * 0.5);
    // 물속 완만한 턱(수심 0~-3m 구간을 조금 더 얕게)
    if (y < 0 && y > -6) y = lerp(y, y * 0.55, sandy * 0.6 * (1 - sstep(-6, -2, y)));

    out.y = y;
    out.slope = slope;
    out.rock = rock;
    out.sandy = sandy;
    out.m = m;
    return out;
  }
}

// ───────────────────────── Terrain ─────────────────────────
export class Terrain {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.seed = opts.seed ?? 20260818;
    this.opts = opts;
    this.group = new THREE.Group();
    this.group.name = 'terrain';
    scene.add(this.group);
    this.fields = [];
    this._geos = []; // 비공유 지오메트리(dispose 대상)
    this._far = null;
    this._treeCount = 0;
    this._rockCount = 0;
    this._buildIndex = 0;
    this._islandIndex = 0;
    this._nz = new SimplexNoise({ random: mulberry32(this.seed) });
    this._tmp = { y: 0, slope: 0, rock: 0, sandy: 0, m: 0 };
    ensureShared();
  }

  // 섬 목록 [{x,z,r,h}] → 지형 메시 + 식생 + (첫 호출 시) 원경 링
  build(islands) {
    if (!islands || !islands.length) return;
    const bi = this._buildIndex++;
    const rng = mulberry32(this.seed ^ (bi * 0x9e3779b9));
    const S = ensureShared();

    const newFields = islands.map((spec) => new IslandField(spec, this._islandIndex++, this._nz, rng));
    this.fields.push(...newFields);

    // ── 섬 메시(섬마다 하나 — 프러스텀 컬링 이득) ──
    for (const f of newFields) {
      const geo = this._buildIslandGeometry(f, rng);
      this._geos.push(geo);
      const mesh = new THREE.Mesh(geo, S.terrainMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'island';
      this.group.add(mesh);
    }

    // ── 식생/바위 인스턴스 ──
    if (this.opts.trees !== false) this._buildVegetation(newFields, rng);

    // ── 원경 링(한 번만) ──
    if (this.opts.far !== false && !this._far) this._buildFarRing(rng);
  }

  // 지형 높이(가장 높은 섬 값). 어떤 섬 범위에도 없으면 -Infinity
  heightAt(x, z) {
    let best = -Infinity;
    const t = this._tmp;
    for (const f of this.fields) {
      const dx = x - f.cx;
      const dz = z - f.cz;
      if (dx * dx + dz * dz > f.outer * f.outer) continue;
      const y = f.sample(x, z, t).y;
      if (y > best) best = y;
    }
    return best;
  }

  dispose() {
    if (this.group.parent) this.group.parent.remove(this.group);
    this.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose(); // 인스턴스 버퍼 해제(공유 지오메트리/재질은 유지)
      if ((o.isMesh || o.isInstancedMesh) && o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
      if (o.isMesh && o.material && !o.material.userData?.shared) o.material.dispose();
    });
    this._geos.length = 0;
    this.fields.length = 0;
    this._far = null;
  }

  // ── 섬 지오메트리: 극좌표 그리드(각 ANGULAR × 반경 RADIAL) + 중심 정점 ──
  _buildIslandGeometry(f, rng) {
    const A = THREE.MathUtils.clamp(Math.round(f.r * 0.6), ANGULAR_MIN, ANGULAR_MAX);
    const R = THREE.MathUtils.clamp(Math.round(f.r * 0.18), RADIAL_MIN, RADIAL_MAX);
    const vCount = A * R + 1;
    const pos = new Float32Array(vCount * 3);
    const col = new Float32Array(vCount * 3);
    const aux = new Float32Array(vCount * 4); // rock, sandy, m, y0
    const s = this._tmp;
    const jitter = mulberry32((f.no * 1000) | 0);

    // 중심 정점
    f.sample(f.cx, f.cz, s);
    pos[0] = f.cx;
    pos[1] = s.y;
    pos[2] = f.cz;
    aux[0] = s.rock;
    aux[1] = s.sandy;
    aux[2] = s.m;
    aux[3] = s.y;

    for (let j = 1; j <= R; j++) {
      const u = j / R;
      // 반경 분포: 해안 근처(u≈0.55~0.8)를 촘촘하게
      const rad = f.outer * (u - 0.07 * Math.sin(u * Math.PI * 2));
      const last = j === R;
      for (let a = 0; a < A; a++) {
        const jit = last ? 0 : 0.35;
        const ang = ((a + (jitter() - 0.5) * jit) / A) * Math.PI * 2;
        const rr = rad * (1 + (last ? 0 : (jitter() - 0.5) * 0.06 * (1 - u)));
        const px = f.cx + Math.cos(ang) * rr;
        const pz = f.cz + Math.sin(ang) * rr;
        f.sample(px, pz, s);
        const i = 1 + (j - 1) * A + a;
        pos[i * 3] = px;
        pos[i * 3 + 1] = last ? Math.min(s.y, -SEA_DEPTH * 0.7) : s.y;
        pos[i * 3 + 2] = pz;
        aux[i * 4] = s.rock;
        aux[i * 4 + 1] = s.sandy;
        aux[i * 4 + 2] = s.m;
        aux[i * 4 + 3] = s.y;
      }
    }

    // 인덱스: 중심 팬 + 링 사이 쿼드
    const idx = new Uint32Array(A * 3 + (R - 1) * A * 6);
    let k = 0;
    for (let a = 0; a < A; a++) {
      const a1 = (a + 1) % A;
      idx[k++] = 0;
      idx[k++] = 1 + a1;
      idx[k++] = 1 + a;
    }
    for (let j = 0; j < R - 1; j++) {
      for (let a = 0; a < A; a++) {
        const a1 = (a + 1) % A;
        const i00 = 1 + j * A + a;
        const i01 = 1 + j * A + a1;
        const i10 = 1 + (j + 1) * A + a;
        const i11 = 1 + (j + 1) * A + a1;
        // 대각선을 번갈아 → 격자 무늬 완화
        if ((a + j) & 1) {
          idx[k++] = i00; idx[k++] = i11; idx[k++] = i10;
          idx[k++] = i00; idx[k++] = i01; idx[k++] = i11;
        } else {
          idx[k++] = i00; idx[k++] = i01; idx[k++] = i10;
          idx[k++] = i01; idx[k++] = i11; idx[k++] = i10;
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    // uv = 월드 xz 평면 매핑(범프맵용)
    const uv = new Float32Array(vCount * 2);
    for (let i = 0; i < vCount; i++) {
      uv[i * 2] = pos[i * 3] / 40;
      uv[i * 2 + 1] = pos[i * 3 + 2] / 40;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();

    // 버텍스 컬러: 높이·경사·노이즈·오목함(AO 근사)
    this._colorize(f, geo, aux, col, A, R);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeBoundingSphere();
    // 식생/바위 배치 후보용 정점 데이터(위치·법선·aux·격자 간격)
    f.mesh = { pos, nrm: geo.attributes.normal.array, aux, A, R, spacing: (f.outer / R + (2 * Math.PI * f.r * 0.8) / A) * 0.5 };
    return geo;
  }

  _colorize(f, geo, aux, col, A, R) {
    const pos = geo.attributes.position;
    const nrm = geo.attributes.normal;
    const nz = this._nz;
    const h = f.h;
    const c = new THREE.Color();
    const t = new THREE.Color();
    // 팔레트(sRGB → 선형 변환은 setHex가 수행)
    const C_DEEP = new THREE.Color(0x232a28); // 깊은 물속 바닥
    const C_WET = new THREE.Color(0x3d3a35); // 절벽 해안 물때·이끼 낀 검은 바위(조간대)
    const C_WETSAND = new THREE.Color(0xa89470); // 젖은 모래(중간 톤 황갈)
    const C_SAND = new THREE.Color(0xe6d6ac); // 마른 모래(밝게 — 원경에서 절벽과 구분)
    const C_SANDHI = new THREE.Color(0xf0e4c4); // 해변 뒤쪽 마른 모래(가장 밝음)
    const C_CLIFFBASE = new THREE.Color(0x34312d); // 절벽 밑 어두운 낙석·검은 암반
    const C_GRASS = new THREE.Color(0x6c8047); // 초지
    const C_GRASS2 = new THREE.Color(0x968f5c); // 마른 풀(황갈)
    const C_PINE = new THREE.Color(0x2c4a35); // 송림 바닥(짙은 청록)
    const C_PINE2 = new THREE.Color(0x24402d);
    const C_ROCK = new THREE.Color(0x6a6259); // 암반
    const C_ROCK2 = new THREE.Color(0x857d70); // 밝은 암반(볕 받는 턱)
    const C_CREV = new THREE.Color(0x36322e); // 틈/그늘
    const C_PEAK = new THREE.Color(0x7d776f);

    // 오목함(AO 근사)용 이웃 높이: 필드를 4방향으로 샘플
    const s = this._tmp;
    // 오목함(AO 근사): 격자 이웃(반경 ±1, 각 ±1)의 평균 높이와 비교 — 필드 재샘플 없이 저렴하게
    const yAt = (i) => pos.getY(i);
    const nbAvg = (i) => {
      if (i === 0) {
        let sum = 0;
        for (let a = 0; a < A; a++) sum += yAt(1 + a);
        return sum / A;
      }
      const j = Math.floor((i - 1) / A);
      const a = (i - 1) - j * A;
      const a0 = 1 + j * A + ((a + A - 1) % A);
      const a1 = 1 + j * A + ((a + 1) % A);
      const jm = j === 0 ? 0 : 1 + (j - 1) * A + a;
      const jp = j >= R - 1 ? i : 1 + (j + 1) * A + a;
      return (yAt(a0) + yAt(a1) + yAt(jm) + yAt(jp)) * 0.25;
    };
    const rNorm = f.outer / R; // 반경 방향 이웃 간격(대략)
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const y = pos.getY(i);
      const pz = pos.getZ(i);
      const ny = nrm.getY(i);
      const rock = aux[i * 4];
      const sandy = aux[i * 4 + 1];
      const m = aux[i * 4 + 2];
      const n1 = fbm(nz, px / 23 + 4.4, pz / 23 - 8.8, 2); // 색 변주(중간)
      const n2 = nz.noise(px / 6.5, pz / 6.5); // 미세 변주
      const forestN = fbm(nz, px / (f.r * 0.3) + f.no, pz / (f.r * 0.3) - f.no, 3);

      // 오목함: 주변 평균이 자신보다 높으면 골짜기 → 어둡게
      const avg = m > 0.02 ? nbAvg(i) : y;
      const concave = clamp01((avg - y) / (rNorm * 0.45));
      const convex = clamp01((y - avg) / (rNorm * 0.45));

      // 기본: 초지(높이에 따라 마른 풀 섞음)
      c.copy(C_GRASS).lerp(C_GRASS2, clamp01(0.2 + n1 * 0.9 + (y / h) * 0.3));
      // 송림 바닥(중간 고도, 노이즈 군락)
      const forest = sstep(2.5, 6, y) * (1 - sstep(h * 0.74, h * 0.92, y)) * sstep(-0.32, 0.18, forestN);
      t.copy(C_PINE).lerp(C_PINE2, clamp01(0.5 + n1));
      c.lerp(t, forest * 0.85);
      // 암반: 급경사 + 계단 구역 + 고지대
      const steepA = sstep(0.74, 0.5, ny);
      // 정상부 암반 노출: 고도 + 볼록부(능선 마루) 강조, 노이즈로 얼룩덜룩
      const peakRock = sstep(h * 0.68, h * 0.95, y) * (0.55 + 0.45 * sstep(-0.3, 0.3, n1 + convex * 1.5));
      const rockA = clamp01(steepA * 0.9 + rock * 0.9 + peakRock * 0.85 + convex * 0.35 * rock);
      t.copy(C_ROCK).lerp(C_ROCK2, clamp01(0.3 + n1 * 0.7 + (ny > 0.9 ? 0.35 : 0))); // 위를 보는 턱은 밝게
      t.lerp(C_PEAK, sstep(h * 0.75, h * 1.05, y) * 0.7);
      c.lerp(t, rockA);
      // 틈/그늘
      c.lerp(C_CREV, concave * 0.65 * (0.45 + rockA * 0.55));
      // 절벽 해안 밑: 모래가 아닌 저지대(0~6m) 급경사·암반은 어두운 바위(원경에서 밝은 모래 해변과 대비)
      const cliffBase = (1 - sandy) * sstep(7.5, 1.5, y) * clamp01(steepA * 0.7 + rock * 0.8 + 0.15) * (0.7 + 0.3 * sstep(0.3, -0.3, n1));
      c.lerp(C_CLIFFBASE, cliffBase * 0.85);
      // 모래 해안(낮고 평평) — 폭 넓게, 밝게. 물가에서 멀어질수록(높을수록) 더 밝은 마른 모래
      const sandA = sstep(5.5, 3.0, y) * sstep(0.45, 0.75, ny) * (0.1 + 0.9 * sandy);
      t.copy(C_SAND).lerp(C_SANDHI, sstep(0.9, 2.2, y) * 0.7).offsetHSL(0, 0, n1 * 0.04 + n2 * 0.02);
      c.lerp(t, sandA);
      // 젖은 띠(수면 부근): 모래는 좁고 중간 톤(0~0.7m), 바위 해안은 넓고 어두운 조간대(0~1.5m)
      const wetTop = lerp(1.5, 0.45, sandy);
      const wet = sstep(wetTop, -0.25, y) * (0.75 + 0.25 * sstep(0.4, -0.8, y));
      t.copy(C_WET).lerp(C_WETSAND, sandy * sandA);
      c.lerp(t, wet * 0.9);
      // 깊은 물속
      c.lerp(C_DEEP, sstep(-2.5, -12, y));
      // 미세 변주 + 경사 하이라이트(비탈 상단)
      const lum = 1 + n2 * 0.06 + n1 * 0.05 + convex * 0.06;
      c.multiplyScalar(lum);
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
  }

  // ── 소나무/바위 인스턴스 배치 ──
  _buildVegetation(fields, rng) {
    const S = ensureShared();
    // 예산 배분: 섬 면적(r²) 비례, 남은 예산 내
    const want = fields.map((f) => THREE.MathUtils.clamp(Math.round(f.r * f.r * 0.038), 240, 2300));
    const sumWant = want.reduce((a, b) => a + b, 0);
    const treeLeft = Math.max(0, TREE_BUDGET - this._treeCount);
    const treeScale = sumWant > treeLeft ? treeLeft / sumWant : 1;
    const wantRock = fields.map((f) => Math.round(70 + f.r * 0.75));
    const rockLeft = Math.max(0, ROCK_BUDGET - this._rockCount);
    const sumRock = wantRock.reduce((a, b) => a + b, 0);
    const rockScale = sumRock > rockLeft ? rockLeft / sumRock : 1;

    const trees = [];
    const rocks = [];
    const rocks2 = [];
    const s = this._tmp;
    const nz = this._nz;
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const c = new THREE.Color();

    fields.forEach((f, fi) => {
      const nTree = Math.round(want[fi] * treeScale);
      const nRock = Math.round(wantRock[fi] * rockScale);
      const h = f.h;
      // 후보 = 섬 메시 정점(이미 높이/법선/암반/모래 정보가 있음) → 조건 통과 시 격자 간격 안에서 지터 후 필드 1회 샘플
      const M = f.mesh;
      const nV = M.pos.length / 3;
      const order = new Uint32Array(nV);
      for (let i = 0; i < nV; i++) order[i] = i;
      for (let i = nV - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }
      const jit = M.spacing * 0.3; // 정점에서 크게 벗어나면 메시(보간면)와 필드가 어긋나 떠 보일 수 있어 작게

      // 소나무: 완만한 경사·중간 고도·군락 노이즈
      let placed = 0;
      for (let pass = 0; pass < 6 && placed < nTree; pass++) {
        for (let oi = 0; oi < nV && placed < nTree; oi++) {
          const vi = order[oi];
          const vy = M.pos[vi * 3 + 1];
          if (vy < 2.2 || vy > h * 0.88) continue;
          const ny = M.nrm[vi * 3 + 1];
          const vrock = M.aux[vi * 4];
          if (ny < 0.5 || vrock > 0.7) continue;
          const px = M.pos[vi * 3] + (rng() - 0.5) * 2 * jit;
          const pz = M.pos[vi * 3 + 2] + (rng() - 0.5) * 2 * jit;
          const clump = fbm(nz, px / (f.r * 0.3) + f.no, pz / (f.r * 0.3) - f.no, 3); // 색칠 forestN과 동일 도메인
          // 소규모 군락(작은 스케일): 숲 안에서도 빽빽한 무리와 성긴 빈터가 갈린다
          const clump2 = fbm(nz, px / (f.r * 0.09) - f.no * 0.6, pz / (f.r * 0.09) + f.no * 1.4, 2);
          const slopeV = Math.sqrt(Math.max(0, 1 - ny * ny)) / Math.max(0.2, ny);
          const density = sstep(-0.38, 0.22, clump) * (0.3 + 0.7 * sstep(-0.32, 0.28, clump2)) * (0.45 + 0.55 * (1 - Math.min(1, slopeV)));
          if (rng() > density * 0.95) continue;
          f.sample(px, pz, s);
          if (s.y < 2.0 || s.slope > 1.8 || s.rock > 0.75) continue;
          // 크기: 낮은 곳 크게, 고지대 작게, 군락 중심부(clump 높음)일수록 크게. 가끔 노거수. 단위 높이 9 → 실제 5~15m
          const alt = s.y / h;
          const inner = sstep(-0.1, 0.45, clump) * sstep(-0.2, 0.4, clump2);
          const old = rng() < 0.05 ? 1.45 : 1;
          const scale = (0.55 + rng() * 0.75) * (1.25 - alt * 0.5) * (0.85 + 0.4 * inner) * old;
          const lean = (rng() - 0.5) * 0.16 + s.slope * 0.08;
          e.set(lean, rng() * Math.PI * 2, (rng() - 0.5) * 0.16);
          q.setFromEuler(e);
          // 메시 정점 높이와 필드 높이 중 낮은 쪽 - 경사 비례 침하(비탈에서 뿌리가 떠 보이지 않게)
          const gy = Math.min(vy, s.y);
          v.set(px, gy - 0.45 * scale - Math.min(2.5, s.slope * 1.6), pz);
          sc.set(scale * (0.85 + rng() * 0.3), scale, scale * (0.85 + rng() * 0.3));
          m4.compose(v, q, sc);
          // 색 변주: 밝기 ± / 살짝 황록 또는 청록
          const tone = rng();
          const bright = 0.8 + rng() * 0.4;
          c.setRGB(bright * (0.85 + tone * 0.4), bright * (0.92 + rng() * 0.2), bright * (0.8 + (1 - tone) * 0.35));
          trees.push({ m: m4.clone(), c: c.clone() });
          placed++;
        }
      }
      // 바위: 해안선(y -1.5~3) 위주 + 물속 바위(수면 위로 살짝) + 암반 비탈 + 정상부 노출암
      let placedR = 0;
      for (let pass = 0; pass < 6 && placedR < nRock; pass++) {
        for (let oi = 0; oi < nV && placedR < nRock; oi++) {
          const vi = order[(oi + pass * 977) % nV];
          const vy = M.pos[vi * 3 + 1];
          const ny = M.nrm[vi * 3 + 1];
          const vrock = M.aux[vi * 4];
          const vsandy = M.aux[vi * 4 + 1];
          const coastal = vy > -1.8 && vy < 3.5;
          const sea = vy > -5.5 && vy <= -1.8; // 물속(수면 위로 머리만)
          const summit = vy > h * 0.72 && ny > 0.55;
          const slopeRock = vy >= 3 && !summit && (vrock > 0.25 || ny < 0.85);
          if (!coastal && !slopeRock && !sea && !summit) continue;
          // 절벽 해안(모래 아님)에 바위가 더 많다
          const pCoast = 0.13 + 0.25 * (1 - vsandy);
          if (rng() > (coastal ? pCoast : sea ? 0.1 : summit ? 0.14 : 0.06)) continue;
          const px = M.pos[vi * 3] + (rng() - 0.5) * 2 * jit;
          const pz = M.pos[vi * 3 + 2] + (rng() - 0.5) * 2 * jit;
          f.sample(px, pz, s);
          if (coastal && (s.y < -2.5 || s.y > 4)) continue;
          if (sea && (s.y < -6 || s.y > -1.2)) continue;
          const big = rng() < (coastal ? 0.2 : 0.12);
          let scale;
          let yOff;
          let sy;
          if (sea) {
            // 물속 바위: 크고 위로 솟아 머리가 수면 위 0.5~2.5m
            scale = 3.5 + rng() * 4.5;
            sy = 0.9 + rng() * 0.7;
            yOff = -s.y + 0.6 + rng() * 2.2 - scale * sy * 0.72; // 상단이 수면 위로
          } else if (coastal) {
            scale = (1.6 + rng() * 3.2) * (big ? 2.1 : 1);
            sy = 0.6 + rng() * 0.5;
            yOff = -scale * 0.45 - Math.min(2.5, s.slope * 1.4);
          } else if (summit) {
            scale = (1.8 + rng() * 2.8) * (big ? 1.8 : 1);
            sy = 0.7 + rng() * 0.6;
            yOff = -scale * 0.4;
          } else {
            scale = (1.6 + rng() * 2.6) * (big ? 2.0 : 1);
            sy = 0.6 + rng() * 0.5;
            yOff = -scale * 0.45 - Math.min(2.5, s.slope * 1.4);
          }
          e.set((rng() - 0.5) * (sea ? 0.4 : 0.7), rng() * Math.PI * 2, (rng() - 0.5) * (sea ? 0.4 : 0.7));
          q.setFromEuler(e);
          v.set(px, Math.min(vy, s.y) + yOff, pz);
          sc.set(scale * (0.7 + rng() * 0.6), scale * sy, scale * (0.7 + rng() * 0.6));
          m4.compose(v, q, sc);
          const g = 0.8 + rng() * 0.4;
          // 물속·해안 바위는 어둡고 살짝 푸른/갈색 물때, 정상 바위는 밝은 회색
          // 절벽 해안(모래 아님)의 낙석은 물때 낀 검은 바위, 모래 해변의 바위는 밝은 회갈
          const dark = sea ? 0.62 : coastal ? 0.6 + 0.35 * vsandy : summit ? 1.08 : 1;
          c.setRGB(g * dark * (0.95 + rng() * 0.1), g * dark, g * dark * (0.92 + rng() * 0.12));
          // 두 가지 형태 중 하나(둥근 바위 / 각진 판상 바위)
          (rng() < 0.4 || sea ? rocks2 : rocks).push({ m: m4.clone(), c: c.clone() });
          placedR++;
        }
      }
    });

    if (trees.length) {
      const im = new THREE.InstancedMesh(S.treeGeo, S.treeMat, trees.length);
      trees.forEach((t, i) => {
        im.setMatrixAt(i, t.m);
        im.setColorAt(i, t.c);
      });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = true;
      im.receiveShadow = true;
      im.name = 'pines';
      im.computeBoundingSphere();
      this.group.add(im);
      this._treeCount += trees.length;
    }
    const addRocks = (list, geo, name) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, S.rockMat, list.length);
      list.forEach((t, i) => {
        im.setMatrixAt(i, t.m);
        im.setColorAt(i, t.c);
      });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = true;
      im.receiveShadow = true;
      im.name = name;
      im.computeBoundingSphere();
      this.group.add(im);
      this._rockCount += list.length;
    };
    addRocks(rocks, S.rockGeo, 'rocks');
    addRocks(rocks2, S.rockGeo2, 'rocksSlab');
  }

  // ── 원경 산 실루엣 링(2겹) — 한려수도의 겹겹이 섬 ──
  _buildFarRing(rng) {
    const far = new THREE.Group();
    far.name = 'farIslands';
    const nz = this._nz;
    // 링별 파라미터: [가까운 링] 낮고 작은 섬·진한 색·큰 음영 대비 → [먼 링] 높은 산·안개에 묻힘·푸른 색조
    const RING = [
      { blobs: 10, wMul: 0.6, hBase: 110, density: 0.9, mtn: 0x46525a, aerial: [1.0, 1.0, 1.0], contrast: 0.16 },
      { blobs: 15, wMul: 0.85, hBase: 190, density: 0.62, mtn: 0x4c5a62, aerial: [0.98, 1.0, 1.04], contrast: 0.1 },
      { blobs: 17, wMul: 1.15, hBase: 270, density: 0.42, mtn: 0x5a6670, aerial: [0.96, 1.0, 1.08], contrast: 0.06 },
    ];
    FAR_RING_R.forEach((R, ring) => {
      const P = RING[ring];
      const N = 900;
      const pos = new Float32Array(N * 2 * 3);
      const aH = new Float32Array(N * 2);
      const aSh = new Float32Array(N * 2);
      const idx = new Uint32Array(N * 6);
      // 섬 덩어리들: 각도 구간에 산 덩어리 배치, 사이는 바다(높이 0)
      const blobs = [];
      const nb = P.blobs + Math.floor(rng() * 5);
      for (let i = 0; i < nb; i++) {
        blobs.push({
          a: rng() * Math.PI * 2,
          w: (0.06 + rng() * 0.16) * P.wMul, // 각도 폭(rad)
          h: (0.5 + rng() * 0.5) * P.hBase * (0.7 + rng() * 0.6),
          sk: (rng() - 0.5) * 0.8, // 비대칭(한쪽 완만)
        });
      }
      const heights = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        const ang = (i / N) * Math.PI * 2;
        let hgt = 0;
        for (const b of blobs) {
          let d = ang - b.a;
          d = Math.atan2(Math.sin(d), Math.cos(d)); // 최단 각도차
          const w = b.w * (d > 0 ? 1 + b.sk : 1 - b.sk);
          const u = Math.abs(d) / w;
          if (u < 1) {
            const prof = Math.pow(1 - u * u, 1.6);
            hgt = Math.max(hgt, b.h * prof);
          }
        }
        // 능선 노이즈(봉우리 여러 개)
        const rn = ridged(nz, Math.cos(ang) * 6 + ring * 13.7, Math.sin(ang) * 6, 3);
        hgt *= 0.6 + rn * 0.7;
        hgt += (fbm(nz, ang * 40 + ring * 5, ring * 3, 2)) * 12 * (hgt > 5 ? 1 : 0);
        heights[i] = Math.max(0, hgt);
      }
      for (let i = 0; i < N; i++) {
        const ang = (i / N) * Math.PI * 2;
        const cx = Math.cos(ang) * R;
        const cz = Math.sin(ang) * R;
        const hgt = heights[i];
        // 좌우 능선 기울기 → 음영(태양 방향 무관한 형태 음영)
        const hl = heights[(i + N - 2) % N];
        const hr = heights[(i + 2) % N];
        const shade = THREE.MathUtils.clamp((hr - hl) / 60, -1, 1);
        pos[(i * 2) * 3] = cx;
        pos[(i * 2) * 3 + 1] = -4;
        pos[(i * 2) * 3 + 2] = cz;
        pos[(i * 2 + 1) * 3] = cx;
        pos[(i * 2 + 1) * 3 + 1] = hgt;
        pos[(i * 2 + 1) * 3 + 2] = cz;
        aH[i * 2] = 0;
        aH[i * 2 + 1] = hgt > 1 ? Math.min(1, hgt / 220) * 0.7 + 0.3 : 0;
        aSh[i * 2] = shade;
        aSh[i * 2 + 1] = shade;
        const i0 = i * 2;
        const j0 = ((i + 1) % N) * 2;
        idx[i * 6] = i0; idx[i * 6 + 1] = i0 + 1; idx[i * 6 + 2] = j0;
        idx[i * 6 + 3] = i0 + 1; idx[i * 6 + 4] = j0 + 1; idx[i * 6 + 5] = j0;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('aH', new THREE.BufferAttribute(aH, 1));
      geo.setAttribute('aShade', new THREE.BufferAttribute(aSh, 1));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      this._geos.push(geo);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uFog: { value: new THREE.Color(0xc6dcea) },
          uMtn: { value: new THREE.Color(P.mtn) },
          uDensity: { value: P.density },
          uAerial: { value: new THREE.Color().setRGB(P.aerial[0], P.aerial[1], P.aerial[2], THREE.LinearSRGBColorSpace) },
          uContrast: { value: P.contrast },
        },
        vertexShader: FAR_VERT,
        fragmentShader: FAR_FRAG,
        side: THREE.DoubleSide,
        fog: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = -50; // 하늘 뒤, 바다/섬 앞
      mesh.name = `farRing${ring}`;
      // 씬 안개색을 매 프레임 반영(안개가 없으면 기본값 유지)
      mesh.onBeforeRender = (renderer, scene) => {
        const fog = scene.fog;
        if (fog && fog.color) mat.uniforms.uFog.value.copy(fog.color);
      };
      far.add(mesh);
    });
    this.group.add(far);
    this._far = far;
  }
}
