// hull.js — 선체 loft v2 · 갑판 · PartBag · 공통 부품 빌더 (SPEC2 A절 "선체/부품 빌더")
// joseon.js / wae.js 는 이 파일 상단 주석만 보고 헬퍼를 사용한다.
//
// ══════════════════════════════════════════════════════════════════════════════
// 좌표 규약: 함선 로컬 +Z 전방, +Y 위, **-X = 우현(right/starboard), +X = 좌현(left/port)**.
//           흘수선 y≈0. cannonPoints.side 는 이 규약대로 붙인다(우현 포는 pos.x < 0).
//
// ── PartBag ──────────────────────────────────────────────────────────────────
//   const bag = new PartBag();
//   bag.add(geo, mat, pos=[x,y,z], rot=[rx,ry,rz], scale=1|[sx,sy,sz], color?, opts?)  → bag
//       geo 는 clone 되어 변환·저장된다(원본은 호출자가 dispose). color: 0xrrggbb | [r,g,b] (정점색; SHIP_MAT.painted 등)
//       rot 은 오일러 'YXZ'(yaw 먼저 → 로컬 피치/롤) 또는 THREE.Euler/Quaternion. opts.uvScale={u,v} 이면 월드 실척 UV(널판 박스용).
//   bag.build(group, { shadow=true, ao=null, aoMin=0.22 })  → 재질별로 병합한 Mesh 를 group 에 추가(드로우콜 = 재질 수)
//       ao: fn(x, y, z, nx, ny, nz) → 0..1  : 정점색에 곱하는 가짜 AO(선택). 정점 색은 재질 vertexColors 로 곱해진다.
//           | [fn, fn, ...] (곱) | { st, ...makeHullAO 옵션 } (표준 선체 AO를 build 가 만들어 씀)
//   makeHullAO(st, opts) → fn   ★ 표준 가짜 AO(v2): 갑판 아래 격군실(enclosed)·방패판 뒤(bulwarks)·갑판 접촉 그늘(decks)·
//       선체 하부(bilge)·아래를 보는 면(down) 을 어둡게. opts:
//         { enclosed:[{ y0, y1, dark=0.45, inset=0.15 }],  // y0/y1: number | (z)=>number. 닫힌 공간(격군실 등) 내부 정점
//           bulwarks:[{ y, h, dark=0.6 }],                  // 방패판/난간벽 안쪽(y=밑, h 높이) — 갑판-벽 모서리가 가장 어둡다
//           decks:[{ y, contact=0.18, dark=0.86 }],         // 갑판 바로 위 물체 밑동(접촉 그늘)
//           bilge:{ dark=0.78, from=-0.4 },                 // 선체 만곡부 아래(from 보다 낮은 y)
//           down=0.74, min=0.22, extra=fn|null }
//       옵션을 하나도 안 주면 st 로부터 (주갑판 = gunY-0.3 아래 격군실, 갑판 위 1.4m 방패판) 을 가정한다.
//   combineAO(...fns) → fn   여러 AO 함수의 곱
//   bakeFakeAO(geo, fn)  : 임의 지오메트리 정점색에 fn 적용(bag 외부 메시용)
//
// ── 선체 ─────────────────────────────────────────────────────────────────────
//   buildHull(opts) → { geo, st }
//     opts: { length, beam, draft, freeboard, stations=28, ringPts=9,
//             bowW, sternW (끝단 반폭 비율 0~1), bowLen, sternLen (테이퍼 구간 비율),
//             sheerBow, sheerStern (현호 상승 m), bowKeelUp, sternKeelUp (용골 로커 m),
//             bowRake, sternRake (m, 상단이 앞/뒤로 기움), fullness (0..1 중앙 풍만도),
//             chine (0 둥근 빌지 .. 1 각진 빌지), bottom (평저 폭 비율 0..1), deadrise (V 선저 0..0.5), flare, tumblehome,
//             keelDepth, waterline: { y, color, fade, wet=0.55, wetDark=0.32 } (흘수선 아래 정점색 어둡게 — 타르/이끼;
//               wet: 흘수선 바로 위 젖은 띠 높이(m), wetDark: 그 띠의 최대 어두움 — 0 이면 끔), uvScale: {u,v} (m/타일) }
//     st[i] = { i, t, z, hb, gunY, keelY, ring:[{x,y}...] (x≥0, 뱃전(k=0)→용골 중심(k=last)) }
//     hull 지오메트리에는 color 속성이 이미 있다(waterline). bag.add(geo, SHIP_MAT.hullKor) 로 병합하거나 Mesh 로 직접 써도 됨.
//   sectionAt(st, z) → 보간된 { z, hb, gunY, keelY, ring }
//   hullXAt(st, z, y) → 해당 z, 높이 y 에서의 선체 반폭(x≥0). 표면에 부품을 붙일 때 사용.
//   stationNear(st, z) → 가장 가까운 스테이션. hullPath(st, sign, {i0,i1,yOff,xOut}) → [{x,y,z}] 뱃전 따라가는 경로.
//   buildDeck(st, { drop, camber, inset, i0, i1, cols=7, uvScale, hatches:[{z0,z1,w}] }) → geo (널판 UV: 길이 방향 반복)
//
// ── 부품 헬퍼 (모두 bag 에 add; 반환값 명시된 것만 값 반환) ─────────────────
//   addKeel(bag, st, mat, {w,h,extend})       addRudder(bag, st, mat, {w,h,d,rake})    addStemPost(bag, st, mat, {h,w,d})
//   addWales(bag, st, mat, {yOff,h,w,i0,i1,xOut})           — 뱃전 따라가는 가로 띠(박스 세그먼트)
//   addPlankLines(bag, st, mat, {yOffs:[...],i0,i1,step})   — 선체 표면 얇은 겹널 리본(정점 적음)
//   addBulwark(bag, mat, path, {h,thick,base,merlon:{h,every,len,mat},ports:[{z,w,h,mat}],cap:{h,mat}})  — 방패판/총안
//   addRailing(bag, mat, path, {h,postEvery,postW,rails:[1,0.5],railR,closed})
//   addStairs(bag, mat, {pos,yaw,steps,w,rise,run})   addLadder(bag, mat, {from,to,w})
//   addHatch(bag, mat, {pos,w,d,h,grating})
//   addCannon(bag, pos, side, {barrelMat,woodMat,len,r,carriage}) → { pos:Vector3, side }  (cannonPoints 에 push 할 것)
//   oarPositions(st, {perSide,t0,t1,yOff,xOut}) → [{pos:Vector3, side, phase}]
//   addOars(group, list, {mat,len,r,tilt}) → [{pivot, side, phase, index}]  ★ InstancedMesh 1개 + 노마다 pivot(Object3D, group 자식)
//       pivot 은 뱃전 위치. pivot.rotation 을 돌리면 그 노가 따라 움직인다(onBeforeRender/onBeforeShadow 로 인스턴스 행렬 동기화).
//       노 지오메트리는 좌현이면 +X, 우현이면 -X 로 뻗고 tilt 만큼 아래로 기울어 있다(pivot 로컬 기준).
//       ▶ 젓기 규약(shipAnim): sign = side==='left' ? 1 : -1;  pivot.rotation.y = sign*sweep (양수 = 노 끝이 선미 쪽으로),
//         pivot.rotation.z = sign*lift (양수 = 노 끝 들어올림).  pivot 에 자식 메시는 없다(InstancedMesh 가 그린다).
//   simplifyPath(path, tol)  applyWorldUV(geo, uvScale)  bag.absorb(otherBag, [x,y,z], rotY)  — 보조
//   addMast(bag, {x,z,base,top,r,mat,knobMat}) → { top:Vector3, base:Vector3 }
//   addRigging(bag, from, to, {r,mat,sag,segs})   — from/to: [x,y,z] | Vector3
//   addSail(group, {pos,w,h,kind:'junk'|'square',mat,sparMat,battens,bulge}) → { mesh, rest, w, h, kind, pivot }
//       pivot 은 활대(위쪽 가로대) 중심 = pos, 돛은 pivot 아래로 매달림(y∈[-h,0]). rest 는 로컬 정점 원본(Float32Array).
//       돛/활대 지오메트리는 함선마다 새로 생성(비공유). 접기(sailLevel 0) 는 pivot 하강 + y 스케일로 처리(shipAnim).
//   addFlag(bag, group, {pos,poleH,w,h,mat,kind:'flag'|'nobori',dir,uv,poleMat}) → { mesh, rest, dir, pivot, kind, w, h }
//       pos 는 깃대 밑동. 'flag' 는 깃대 위쪽에 가로로(고정변 x=0, 자유변 x=dir*w), 'nobori' 는 세로 현수막(고정변 위·좌, y∈[-h,0]).
//       pivot 은 깃대 상단(바람 방향 y 회전용), mesh 는 pivot 의 자식.
//   addCrew(bag, pos, {yaw,pose:'stand'|'spear'|'archer'|'gunner'|'drum'|'row'|'point', faction:'joseon'|'wae', seed})  (v1, ~80tri)
//   addCrewV2(bag, pos, {yaw,pose:'archer'|'gunner'|'spear'|'rower'|'officer'|'stand', faction:'joseon'|'wae', seed, scale, mat})  ★ v2 (~200tri)
//       pos = 발바닥(갑판 y). 머리·전립/갓/투구·몸통·허리띠·팔 4토막(자세별 관절)·다리 2·무기(활+시위+화살 / 총통·조총 / 창 / 환도+영기).
//       'rower' 는 앉은 자세(엉덩이 y = pos.y+0.45), 'officer' 는 갓(조선)/마에다테 투구(왜) + 붉은 지휘 영기. 반환 { headY }
//   addGunport(bag, pos, side, {w=0.7,h=0.6,depth=0.5,lid=true,open=1.15,thick=0.16,frameW=0.07,mat,frameMat,innerMat,lidMat,rope=true,yaw})  ★
//       진짜 개구처럼 보이는 포문: 테두리 4박스 + 안쪽 터널(4판, 어둡게) + 안쪽 검은 판 + 위로 젖힌 덮개(+걸이 로프).
//       pos = 바깥 벽면 위 개구 중심. side: 'left'(+X)|'right'(-X)|'bow'(+Z)|'stern'(-Z) 또는 yaw(라디안, 바깥 방향 = (sin,0,cos)).
//       반환 { pos:Vector3, side, yaw, inner:Vector3(안쪽 판 위치) } — 포신은 호출자가 addCannon(pos …) 로 따로 놓는다.
//   addRatlines(bag, from, to, {w=1.4,wTop=0.35,rungs=10,r=0.025,rungR=0.014,mat,sag=0.03})  ★ 줄사다리(슈라우드 2줄 + 가로 줄)
//       from = 밑동 중심 [x,y,z]|Vector3 (또는 [[a],[b]] 두 점), to = 돛대 쪽 끝(또는 두 점). w/wTop = 밑/위 벌어짐(m).
//       두 점 쌍을 주면 그대로 쓰고, 한 점이면 진행 방향에 수직(수평)으로 벌린다. 반환 { a:[Vector3,Vector3], b:[Vector3,Vector3] }
//   addLanternLit(bag, pos, {r=0.2,h=0.34,hang=0,mat=SHIP_MAT.lantern,frameMat,ribs=4,tassel=true})  ★ 발광 등롱(종이 몸통 emissive)
//       pos = 등롱 밑. 반환 { pos, light:Vector3(발광 중심 — PointLight 를 달고 싶으면 이 위치), r, h }
//   addLantern(bag,pos,{r,h,mat})   addAnchor(bag,pos,{size,yaw})   addBarrel(bag,pos,{r,h,mat})
//   addRopeCoil(bag,pos,{r,mat,turns,layers=2,tail=true,yaw})  — v2: 납작한 나선 사림(라테) 2층 + 늘어진 끝단(같은 시그니처)
//   addCrate(bag,pos,{w,h,d,mat})   addShield(bag,pos,{r,yaw,color})   addDrum(bag,pos,{r,h})
//   makeRoofGeometry({w,d,h,ridge,over,curve,upturn,segs}) → geo(기와 UV)      addRoof(bag,{pos,w,d,h,...,tileMat,woodMat})
//   finishShip(group, { type, deckY, cannonPoints, sails, flags, oars, cannons, smokePoint, length, beam }) → group
//       userData 규약(SPEC2) + 레거시 필드(sailPivots, flagMeshes) + bounds 채움.
// ══════════════════════════════════════════════════════════════════════════════
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SHIP_MAT, TEX_SCALE } from './materials.js';

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
export function sm(e0, e1, x) { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); }
const V3 = (p) => (p?.isVector3 ? p : new THREE.Vector3(p[0], p[1], p[2]));
const _c = new THREE.Color();

// ───────────────────────── PartBag ─────────────────────────
export class PartBag {
  constructor() { this.byMat = new Map(); }
  // r: [rx, ry, rz] (오일러 순서 'YXZ' — 요(yaw) 먼저 적용된 로컬 피치/롤: 부품을 기울인 뒤 yaw 로 돌리는 직관과 일치) | THREE.Euler | THREE.Quaternion
  // opts.uvScale: {u,v} 를 주면 변환 후 월드 좌표 기준으로 UV 를 다시 계산(박스 판재에 널판 텍스처를 실척으로 입힐 때)
  add(geom, mat, p = [0, 0, 0], r = [0, 0, 0], s = 1, color = null, opts = null) {
    const g = geom.clone();
    const q = r?.isQuaternion ? r : new THREE.Quaternion().setFromEuler(r?.isEuler ? r : new THREE.Euler(r[0], r[1], r[2], 'YXZ'));
    const m = new THREE.Matrix4().compose(
      p?.isVector3 ? p : new THREE.Vector3(p[0], p[1], p[2]),
      q,
      typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(s[0], s[1], s[2]),
    );
    g.applyMatrix4(m);
    if (opts?.uvScale) applyWorldUV(g, opts.uvScale);
    if (color !== null) {
      if (Array.isArray(color)) _c.setRGB(color[0], color[1], color[2]); else _c.set(color);
      const n = g.attributes.position.count;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { arr[i * 3] = _c.r; arr[i * 3 + 1] = _c.g; arr[i * 3 + 2] = _c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }
    if (!this.byMat.has(mat)) this.byMat.set(mat, []);
    this.byMat.get(mat).push(g);
    return this;
  }
  // 다른 bag 의 내용을 [x,y,z] 만큼 이동해 흡수(부품을 로컬 원점에서 만든 뒤 배치할 때)
  absorb(other, offset = [0, 0, 0], rotY = 0) {
    const m = new THREE.Matrix4().makeRotationY(rotY).setPosition(offset[0], offset[1], offset[2]);
    for (const [mat, list] of other.byMat) {
      if (!this.byMat.has(mat)) this.byMat.set(mat, []);
      for (const g of list) { g.applyMatrix4(m); this.byMat.get(mat).push(g); }
    }
    other.byMat.clear();
    return this;
  }
  build(group, { shadow = true, ao = null, aoMin = 0.22 } = {}) {
    // ao: fn | [fn...] | { st, ...makeHullAO 옵션 }
    if (ao && typeof ao !== 'function') {
      if (Array.isArray(ao)) ao = combineAO(...ao);
      else if (ao.st) { const { st, ...o } = ao; ao = makeHullAO(st, o); }
      else ao = null;
    }
    if (ao && aoMin > 0) { const f0 = ao; ao = (x, y, z, nx, ny, nz) => Math.max(aoMin, f0(x, y, z, nx, ny, nz)); }
    for (const [mat, list] of this.byMat) {
      let anyNonIndexed = false;
      for (const g of list) if (!g.index) anyNonIndexed = true;
      const norm = list.map((g0) => {
        let g = g0;
        if (anyNonIndexed && g.index) g = g.toNonIndexed();
        // 속성 통일: position/normal/uv/color 만 남긴다
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
        if (!g.attributes.normal) g.computeVertexNormals();
        const n = g.attributes.position.count;
        if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
        if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
        if (ao) bakeFakeAO(g, ao);
        return g;
      });
      const merged = mergeGeometries(norm, false);
      for (const g of list) g.dispose();
      for (const g of norm) if (!list.includes(g)) g.dispose();
      if (!merged) { console.warn('[hull] 병합 실패', mat.name); continue; }
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = shadow;
      mesh.receiveShadow = shadow;
      group.add(mesh);
    }
    this.byMat.clear();
  }
}

// 월드(함선 로컬) 좌표 기준 UV: 면 법선의 지배축에 따라 (u,v) = 나머지 두 좌표 / uvScale. 널판은 z(길이) 방향으로 흐른다.
export function applyWorldUV(geo, uvScale = TEX_SCALE.woodKor) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  let uv = geo.attributes.uv;
  if (!uv) { uv = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2); geo.setAttribute('uv', uv); }
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    if (ay >= ax && ay >= az) uv.setXY(i, z / uvScale.u, x / uvScale.v);        // 수평면: 널판 길이 = z
    else if (ax >= az) uv.setXY(i, z / uvScale.u, y / uvScale.v);              // 측면: 널판 길이 = z
    else uv.setXY(i, x / uvScale.u, y / uvScale.v);                             // 앞뒤면: 널판 길이 = x
  }
  uv.needsUpdate = true;
  return geo;
}

// 여러 AO 함수의 곱
export function combineAO(...fns) {
  const list = fns.filter((f) => typeof f === 'function');
  if (list.length === 1) return list[0];
  return (x, y, z, nx, ny, nz) => { let f = 1; for (const fn of list) f *= fn(x, y, z, nx, ny, nz); return f; };
}
// 표준 가짜 AO(v2) — 선체 스테이션 정보로부터 닫힌 공간/벽 뒤/갑판 접촉/선체 하부/아래 면을 어둡게 하는 함수를 만든다.
// 옵션 설명은 파일 상단 주석 참조. y 값은 number 또는 (z)=>number.
export function makeHullAO(st, {
  enclosed = null, bulwarks = null, decks = null, bilge = { dark: 0.78, from: -0.4 },
  down = 0.74, min = 0.22, extra = null,
} = {}) {
  const z0 = st[0].z, z1 = st[st.length - 1].z;
  const F = (v) => (typeof v === 'function' ? v : () => v);
  // 기본값: 주갑판(gunY-0.3) 아래 = 격군실, 갑판 위 1.4m = 방패판
  const deckDef = (z) => sectionAt(st, z).gunY - 0.3;
  const enc = (enclosed ?? [{ y0: (z) => sectionAt(st, z).keelY, y1: deckDef }]).map((e) => ({ y0: F(e.y0), y1: F(e.y1), dark: e.dark ?? 0.45, inset: e.inset ?? 0.15 }));
  const bul = (bulwarks ?? [{ y: deckDef, h: 1.4 }]).map((b) => ({ y: F(b.y), h: b.h ?? 1.4, dark: b.dark ?? 0.6 }));
  const dks = (decks ?? (bulwarks ? [] : [{ y: deckDef }])).map((d) => ({ y: F(d.y), contact: d.contact ?? 0.18, dark: d.dark ?? 0.86 }));
  return (x, y, z, nx, ny, nz) => {
    let f = 1;
    const zc = clamp(z, z0, z1);
    const ax = Math.abs(x), sx = Math.sign(x || 1);
    const xh = hullXAt(st, zc, y);
    const outward = nx * sx > 0.5;                       // 바깥을 보는 면(선체 외판·방패판 바깥) 은 건드리지 않는다
    if (z > z0 - 0.6 && z < z1 + 0.6) {
      for (const e of enc) {
        const yb = e.y0(zc), yt = e.y1(zc);
        if (y > yb - 0.05 && y < yt - 0.03 && ax < xh - e.inset && !outward) {
          // 천장(갑판 밑) 쪽이 가장 어둡고 바닥으로 갈수록 살짝 밝아진다(옆 포문/노구멍으로 들어오는 빛)
          f *= e.dark + (1 - e.dark) * 0.35 * clamp((yt - y) / Math.max(0.5, yt - yb), 0, 1);
        }
      }
      for (const b of bul) {
        const yb = b.y(zc);
        if (y > yb - 0.02 && y < yb + b.h && ax > xh - 0.9 && ax < xh + 0.08 && !outward) {
          f *= lerp(b.dark, 1, Math.pow(clamp((y - yb) / b.h, 0, 1), 0.7));
        }
      }
      for (const d of dks) {
        const yd = d.y(zc);
        if (y > yd - 0.02 && y < yd + d.contact && ax < xh + 0.05 && ny < 0.9) f *= lerp(d.dark, 1, clamp((y - yd) / d.contact, 0, 1));
      }
    }
    if (bilge && y < (bilge.from ?? -0.4)) f *= lerp(1, bilge.dark ?? 0.78, clamp(((bilge.from ?? -0.4) - y) / 1.5, 0, 1));
    if (ny < -0.3) f *= down;
    if (extra) f *= extra(x, y, z, nx, ny, nz);
    return Math.max(min, f);
  };
}
// 정점색 × fn(x,y,z,nx,ny,nz)
export function bakeFakeAO(geo, fn) {
  const p = geo.attributes.position, nrm = geo.attributes.normal;
  let col = geo.attributes.color;
  if (!col) { col = new THREE.BufferAttribute(new Float32Array(p.count * 3).fill(1), 3); geo.setAttribute('color', col); }
  for (let i = 0; i < p.count; i++) {
    const f = fn(p.getX(i), p.getY(i), p.getZ(i), nrm ? nrm.getX(i) : 0, nrm ? nrm.getY(i) : 1, nrm ? nrm.getZ(i) : 0);
    col.setXYZ(i, col.getX(i) * f, col.getY(i) * f, col.getZ(i) * f);
  }
  col.needsUpdate = true;
  return geo;
}

// ───────────────────────── 선체 loft v2 ─────────────────────────
// 단면 형상(정규화: x 0..1(+flare), y 0(뱃전)..1(용골 바닥)) → 폴리라인
function sectionProfile({ chine, bottom, deadrise, flare, tumblehome, bilgeStart }, samples = 48) {
  const pts = [];
  // 1) 현측: (1+flare, 0) → (1, bilgeStart)  (텀블홈이면 뱃전이 안으로)
  const topX = 1 + flare - tumblehome;
  const sideN = 6;
  for (let i = 0; i < sideN; i++) { const s = i / sideN; pts.push([lerp(topX, 1, s * s), s * bilgeStart]); }
  // 2) 빌지: 초타원 사분원 (1, bilgeStart) → (bottom, yE)   yE = 1 - deadrise·(1-bilgeStart)  (V 선저면 빌지 끝이 용골보다 얕다)
  const n = 2 + chine * 8;
  const arcN = samples - sideN - 3;
  const yE = 1 - deadrise * (1 - bilgeStart);
  for (let i = 0; i <= arcN; i++) {
    const th = (i / arcN) * Math.PI / 2;
    const cx = Math.pow(Math.cos(th), 2 / n), sy = Math.pow(Math.sin(th), 2 / n);
    pts.push([bottom + (1 - bottom) * cx, bilgeStart + (yE - bilgeStart) * sy]);
  }
  // 3) 선저: (bottom, yE) → (0, 1)
  pts.push([bottom * 0.5, (yE + 1) * 0.5]);
  pts.push([0, 1]);
  return pts;
}
// 폴리라인을 호 길이 균등 N 점으로 리샘플
function resample(pts, N) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = cum[cum.length - 1];
  const out = [];
  let j = 0;
  for (let k = 0; k < N; k++) {
    const d = (k / (N - 1)) * total;
    while (j < pts.length - 2 && cum[j + 1] < d) j++;
    const seg = cum[j + 1] - cum[j] || 1;
    const f = clamp((d - cum[j]) / seg, 0, 1);
    out.push([lerp(pts[j][0], pts[j + 1][0], f), lerp(pts[j][1], pts[j + 1][1], f)]);
  }
  return out;
}

export function buildHull(o) {
  const L = o.length, NS = o.stations ?? 28, RP = o.ringPts ?? 9;
  const bowLen = o.bowLen ?? 0.36, sternLen = o.sternLen ?? 0.3;
  const bowW = o.bowW ?? 0.3, sternW = o.sternW ?? 0.5;
  const fullness = o.fullness ?? 0.5;
  const keelDepth = o.keelDepth ?? 0.15;
  const uvS = o.uvScale ?? TEX_SCALE.woodKor;
  const wl = o.waterline ?? { y: 0.25, color: 0x2a2620, fade: 0.9 };
  const wlc = new THREE.Color(wl.color ?? 0x2a2620);
  const R = RP * 2 + 1;

  const st = [];
  const pos = [], uv = [], col = [], idx = [];

  for (let i = 0; i < NS; i++) {
    const t = i / (NS - 1);
    const z = -L / 2 + L * t;
    // 평면형(반폭): 양끝 테이퍼 + 중앙 풍만도
    const kb = sm(1, 1 - bowLen, t), ks = sm(0, sternLen, t);
    const taper = Math.pow(kb * ks, lerp(1.5, 0.6, fullness));
    const endW = t < 0.5 ? sternW : bowW;
    const hb = Math.max(0.02, (o.beam / 2) * lerp(endW, 1, taper));
    const keelY = -o.draft
      + (o.bowKeelUp ?? 0.9) * Math.pow(sm(1 - bowLen, 1, t), 1.7)
      + (o.sternKeelUp ?? 0.6) * Math.pow(sm(sternLen, 0, t), 1.7);
    const gunY = o.freeboard
      + (o.sheerBow ?? 0.8) * Math.pow(sm(1 - bowLen * 1.2, 1, t), 1.5)
      + (o.sheerStern ?? 0.55) * Math.pow(sm(sternLen * 1.2, 0, t), 1.5);
    // 끝단으로 갈수록 단면이 날카로워짐(선수 진입각)
    const wb = Math.pow(sm(1 - bowLen, 1, t), 1.5), ws = Math.pow(sm(sternLen, 0, t), 1.5);
    const prof = resample(sectionProfile({
      chine: (o.chine ?? 0.6) * (1 - 0.6 * wb - 0.3 * ws),
      bottom: (o.bottom ?? 0.6) * (1 - 0.7 * wb - 0.35 * ws),
      deadrise: (o.deadrise ?? 0) + 0.35 * wb + 0.12 * ws,
      flare: (o.flare ?? 0.06) * (1 + 1.5 * wb),
      tumblehome: o.tumblehome ?? 0,
      bilgeStart: o.bilgeStart ?? 0.45,
    }), RP);
    // 레이크: 상단이 앞/뒤로 기움
    const rakeB = (o.bowRake ?? 0) * Math.pow(sm(1 - bowLen, 1, t), 2.2);
    const rakeS = (o.sternRake ?? 0) * Math.pow(sm(sternLen, 0, t), 2.2);
    const ring = prof.map(([px, py]) => ({ x: px * hb, y: lerp(gunY, keelY, py), dz: (rakeB - rakeS) * (1 - py) }));
    st.push({ i, t, z, hb, gunY, keelY, ring });

    // 링 정점: 좌현(+X) 뱃전 → 용골 → 우현(-X) 뱃전   (u = z 방향 널판 반복, v = 호 길이)
    const arc = [0];
    for (let k = 1; k < RP; k++) arc.push(arc[k - 1] + Math.hypot(ring[k].x - ring[k - 1].x, ring[k].y - ring[k - 1].y));
    const keelArc = arc[RP - 1] + keelDepth;
    const wet = wl.wet ?? 0.55, wetDark = wl.wetDark ?? 0.32;
    const pushV = (x, y, zz, a) => {
      pos.push(x, y, zz);
      uv.push(zz / uvS.u, a / uvS.v);
      // 흘수선 아래 어둡게(타르/이끼) + 바로 위 젖은 띠(물기 — 위로 갈수록 마름)
      const below = 1 - sm(wl.y - (wl.fade ?? 0.9), wl.y + 0.15, y);
      const wetK = wet > 0 ? (1 - sm(wl.y - 0.05, wl.y + wet, y)) * wetDark : 0;
      col.push(lerp(1, wlc.r, below) * (1 - wetK), lerp(1, wlc.g, below) * (1 - wetK), lerp(1, wlc.b, below) * (1 - wetK));
    };
    for (let k = 0; k < RP; k++) pushV(ring[k].x, ring[k].y, z + ring[k].dz, arc[k]);
    pushV(0, keelY - keelDepth, z, keelArc);
    for (let k = RP - 1; k >= 0; k--) pushV(-ring[k].x, ring[k].y, z + ring[k].dz, 2 * keelArc - arc[k]);
  }
  // 링 순서가 좌현(+X)→용골→우현(-X) 이므로 바깥을 향하도록 (a,b,c),(a,c,d) 감김
  for (let i = 0; i < NS - 1; i++) {
    for (let k = 0; k < R - 1; k++) {
      const a = i * R + k, b = (i + 1) * R + k, c = (i + 1) * R + k + 1, d = i * R + k + 1;
      idx.push(a, b, c, a, c, d);
    }
  }
  // 선수/선미 캡(트랜섬): 널판 UV 는 가로
  const cap = (i, zoff, flip) => {
    const s0 = st[i];
    const base = pos.length / 3;
    // 링 복사(캡 전용 정점 — 하드 엣지)
    let zSum = 0;
    for (let k = 0; k < R; k++) {
      const p = i * R + k;
      pos.push(pos[p * 3], pos[p * 3 + 1], pos[p * 3 + 2] + zoff);
      zSum += pos[p * 3 + 2];
      uv.push(pos[p * 3] / uvS.u, pos[p * 3 + 1] / uvS.v);
      col.push(col[p * 3], col[p * 3 + 1], col[p * 3 + 2]);
    }
    pos.push(0, (s0.gunY + s0.keelY) / 2, zSum / R + zoff);
    uv.push(0, (s0.gunY + s0.keelY) / 2 / uvS.v);
    col.push(0.9, 0.9, 0.9);
    const c = pos.length / 3 - 1;
    for (let k = 0; k < R - 1; k++) { if (flip) idx.push(c, base + k + 1, base + k); else idx.push(c, base + k, base + k + 1); }
    if (flip) idx.push(c, base, base + R - 1); else idx.push(c, base + R - 1, base);
  };
  if (sternW > 0.06 && (o.transom ?? true)) cap(0, -0.005, false);
  if (bowW > 0.06 && (o.stemCap ?? true)) cap(NS - 1, 0.005, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return { geo, st };
}

export function stationNear(st, z) {
  let best = st[0];
  for (const s of st) if (Math.abs(s.z - z) < Math.abs(best.z - z)) best = s;
  return best;
}
export function sectionAt(st, z) {
  if (z <= st[0].z) return st[0];
  if (z >= st[st.length - 1].z) return st[st.length - 1];
  let i = 0;
  while (i < st.length - 2 && st[i + 1].z < z) i++;
  const a = st[i], b = st[i + 1];
  const f = (z - a.z) / (b.z - a.z);
  return {
    z, hb: lerp(a.hb, b.hb, f), gunY: lerp(a.gunY, b.gunY, f), keelY: lerp(a.keelY, b.keelY, f), t: lerp(a.t, b.t, f),
    ring: a.ring.map((p, k) => ({ x: lerp(p.x, b.ring[k].x, f), y: lerp(p.y, b.ring[k].y, f), dz: lerp(p.dz ?? 0, b.ring[k].dz ?? 0, f) })),
  };
}
// 링(위→아래)에서 높이 y 의 {x, dz} 보간
function ringAtY(r, y) {
  if (y >= r[0].y) return { x: r[0].x, dz: r[0].dz ?? 0 };
  for (let k = 0; k < r.length - 1; k++) {
    if (y <= r[k].y && y >= r[k + 1].y) {
      const f = (r[k].y - y) / Math.max(1e-6, r[k].y - r[k + 1].y);
      return { x: lerp(r[k].x, r[k + 1].x, f), dz: lerp(r[k].dz ?? 0, r[k + 1].dz ?? 0, f) };
    }
  }
  return { x: 0, dz: 0 };
}
// 높이 y 에서 선체 반폭(x≥0). 선수/선미 레이크(상단이 z 로 밀림)를 보정해 실제 표면 위치를 돌려준다.
export function hullXAt(st, z, y) {
  const s0 = sectionAt(st, z);
  const dz = ringAtY(s0.ring, y).dz;
  if (Math.abs(dz) < 1e-3) return ringAtY(s0.ring, y).x;
  // 레이크가 있으면 표면점 (x, y, z) 는 스테이션 z' = z - dz(y) 의 링에서 온다(1회 반복 보정)
  const s1 = sectionAt(st, z - dz);
  const r1 = ringAtY(s1.ring, y);
  const s2 = sectionAt(st, z - r1.dz);
  return ringAtY(s2.ring, y).x;
}
// 뱃전을 따라가는 경로(부품 배치용). sign: +1 좌현(+X), -1 우현(-X)
export function hullPath(st, sign, { i0 = 0, i1 = st.length - 1, yOff = 0, xOut = 0 } = {}) {
  const out = [];
  for (let i = i0; i <= i1; i++) {
    const s = st[i];
    const y = s.gunY + yOff;
    out.push({ x: sign * (hullXAt(st, s.z, y) + xOut), y, z: s.z });
  }
  return out;
}

// ───────────────────────── 갑판 ─────────────────────────
export function buildDeck(st, opts = {}) {
  const drop = opts.drop ?? 0.22, camber = opts.camber ?? 0.1, inset = opts.inset ?? 0.985;
  const i0 = opts.i0 ?? 0, i1 = opts.i1 ?? st.length - 1;
  const cols = opts.cols ?? 7;
  const uvS = opts.uvScale ?? TEX_SCALE.deckKor;
  const hatches = opts.hatches ?? [];
  const yAt = typeof drop === 'function' ? drop : (s) => s.gunY - drop;
  const pos = [], uv = [], idx = [];
  const rows = [];
  for (let i = i0; i <= i1; i++) {
    const s = st[i];
    const w = s.hb * inset, y0 = yAt(s);
    const row = [];
    for (let c = 0; c < cols; c++) {
      const f = c / (cols - 1), x = -w + 2 * w * f;
      const y = y0 + camber * (1 - Math.pow((f - 0.5) * 2, 2));
      row.push(pos.length / 3);
      pos.push(x, y, s.z);
      // 널판 길이 방향 = z (v), 폭 방향 = x (u)
      uv.push(s.z / uvS.u, x / uvS.v);
    }
    rows.push({ row, z: s.z, w });
  }
  const inHatch = (x, z) => hatches.some((h) => z > h.z0 && z < h.z1 && Math.abs(x - (h.x ?? 0)) < h.w / 2);
  for (let r = 0; r < rows.length - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = rows[r].row[c], b = rows[r + 1].row[c], cc = rows[r + 1].row[c + 1], d = rows[r].row[c + 1];
      const cx = (pos[a * 3] + pos[cc * 3]) / 2, cz = (rows[r].z + rows[r + 1].z) / 2;
      if (hatches.length && inHatch(cx, cz)) continue;
      idx.push(a, b, cc, a, cc, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// ───────────────────────── 공통 소형 지오메트리 캐시 ─────────────────────────
const _box = new THREE.BoxGeometry(1, 1, 1);
const _cyl6 = new THREE.CylinderGeometry(1, 1, 1, 6);
const _cyl8 = new THREE.CylinderGeometry(1, 1, 1, 8);
const _sph = new THREE.SphereGeometry(1, 7, 5);
const _cone = new THREE.ConeGeometry(1, 1, 6);
const _cyl6o = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);   // 뚜껑 없는 원통(로프·막대 — 12tri)
const _sphLo = new THREE.SphereGeometry(1, 6, 4);                  // 저폴리 구(머리 — 36tri)
// 두 점을 잇는 원통(로프/막대). 반환: [pos, rot(euler), len]
function between(a, b) {
  const A = V3(a), B = V3(b);
  const d = new THREE.Vector3().subVectors(B, A);
  const len = d.length();
  const mid = new THREE.Vector3().addVectors(A, B).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  // bag.add 는 배열 회전을 'YXZ' 로 해석하므로 같은 순서의 Euler 객체를 돌려준다(끝점이 정확히 맞도록)
  const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
  return [[mid.x, mid.y, mid.z], e, len];
}
// 박스를 a→b 로 눕혀 배치(가로 부재)
function boxBetween(bag, mat, a, b, w, h, color = null) {
  const [p, r, len] = between(a, b);
  bag.add(_box, mat, p, r, [w, len, h], color);
}

// ───────────────────────── 선체 부속 ─────────────────────────
export function addKeel(bag, st, mat, { w = 0.32, h = 0.35, extend = 0.2 } = {}) {
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i], b = st[i + 1];
    boxBetween(bag, mat, [0, a.keelY - h * 0.35, a.z - (i === 0 ? extend : 0)], [0, b.keelY - h * 0.35, b.z + (i === st.length - 2 ? extend : 0)], w, h);
  }
}
export function addRudder(bag, st, mat, { w = 0.22, h = 2.6, d = 1.1, rake = 0.25, y = null } = {}) {
  const s = st[0];
  const yy = y ?? (s.keelY + s.gunY) * 0.5 - 0.6;
  bag.add(_box, mat, [0, yy, s.z - d * 0.45], [rake, 0, 0], [w, h, d]);
  // 타두(舵頭) 기둥 + 키손잡이
  bag.add(_cyl6, mat, [0, s.gunY + 0.4, s.z - 0.15], [rake, 0, 0], [0.12, s.gunY - yy + 1.2, 0.12]);
  bag.add(_cyl6, mat, [0, s.gunY + 0.95, s.z + 0.6], [Math.PI / 2, 0, 0], [0.06, 1.6, 0.06]);
}
export function addStemPost(bag, st, mat, { h = 2.4, w = 0.3, d = 0.5, rake = 0.3, y = null } = {}) {
  const s = st[st.length - 1];
  // 선수재: 뒤로 갈수록 두꺼워지는 쐐기(박스 2개) — 얇은 판이 아니라 두툼한 부재로 보이도록
  bag.add(_box, mat, [0, y ?? s.gunY - 0.1, s.z - d * 0.15], [rake, 0, 0], [w, h, d * 0.7]);
  bag.add(_box, mat, [0, (y ?? s.gunY - 0.1) - h * 0.1, s.z - d * 0.5], [rake, 0, 0], [w * 1.4, h * 0.8, d * 0.6]);
}

// 폴리라인 단순화: 방향 변화가 tol(rad) 미만인 연속 구간을 합친다(직선 구간의 박스 수를 줄임)
export function simplifyPath(path, tol = 0.035) {
  if (path.length < 3) return path.slice();
  const out = [path[0]];
  let start = 0;
  for (let i = 1; i < path.length - 1; i++) {
    const a = path[start], b = path[i], c = path[i + 1];
    const d1 = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z).normalize();
    const d2 = new THREE.Vector3(c.x - b.x, c.y - b.y, c.z - b.z).normalize();
    if (d1.angleTo(d2) > tol) { out.push(b); start = i; }
  }
  out.push(path[path.length - 1]);
  return out;
}
// 경로를 따라 직사각 단면(w 바깥 방향 × h 세로)을 로프트한 띠(웨일·난간·테두리용). sign: 바깥이 +X(1)/-X(-1).
// 각 정점은 면마다 분리(하드 엣지). 안쪽 면은 만들지 않는다(선체에 붙음).
export function loftRect(path, w, h, sign, { uvScale = TEX_SCALE.woodKor } = {}) {
  const pos = [], uv = [], idx = [];
  const n = path.length;
  const N = new THREE.Vector3(), T = new THREE.Vector3();
  const corners = [];
  for (let i = 0; i < n; i++) {
    const p = path[i], a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)];
    T.set(b.x - a.x, 0, b.z - a.z).normalize();
    N.set(T.z * sign, 0, -T.x * sign);            // 수평 바깥 법선
    const yTop = p.y + h / 2, yBot = p.y - h / 2;
    corners.push([
      [p.x - N.x * 0.02, yTop, p.z - N.z * 0.02], [p.x + N.x * w, yTop, p.z + N.z * w],   // 위 안/바깥
      [p.x + N.x * w, yBot, p.z + N.z * w], [p.x - N.x * 0.02, yBot, p.z - N.z * 0.02],   // 아래 바깥/안
    ]);
  }
  // 면: 위(0→1), 바깥(1→2), 아래(2→3)
  const faces = [[0, 1], [1, 2], [2, 3]];
  let base = 0;
  for (const [ca, cb] of faces) {
    for (let i = 0; i < n; i++) {
      const A = corners[i][ca], B = corners[i][cb];
      pos.push(A[0], A[1], A[2], B[0], B[1], B[2]);
      const u = path[i].z / uvScale.u;
      uv.push(u, 0, u, 0.08);
      if (i > 0) {
        const p0 = base + (i - 1) * 2, p1 = base + i * 2;
        idx.push(p0, p1, p1 + 1, p0, p1 + 1, p0 + 1);
      }
    }
    base += n * 2;
  }
  // 양끝 마감(작은 사각)
  for (const i of [0, n - 1]) {
    const c = corners[i]; const b0 = pos.length / 3;
    for (const k of [0, 1, 2, 3]) { pos.push(c[k][0], c[k][1], c[k][2]); uv.push(0, 0); }
    if (i === 0) idx.push(b0, b0 + 2, b0 + 1, b0, b0 + 3, b0 + 2); else idx.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  orientOutward(g, sign);
  return g;
}
export function addWales(bag, st, mat, { yOff = -0.15, h = 0.3, w = 0.22, i0 = 0, i1 = st.length - 1, xOut = 0.06, color = null } = {}) {
  for (const sign of [-1, 1]) {
    const path = hullPath(st, sign, { i0, i1, yOff, xOut: xOut - 0.02 });
    const g = loftRect(path, w, h, sign);
    bag.add(g, mat, [0, 0, 0], [0, 0, 0], 1, color);
    g.dispose();
  }
}
// 얇은 겹널 리본: 선체 표면에서 step 만큼 튀어나온 띠(아래쪽 그림자 선을 만든다)
export function addPlankLines(bag, st, mat, { yOffs = [-0.6, -1.0, -1.4], i0 = 0, i1 = st.length - 1, step = 0.035, band = 0.09, color = 0xbbbbbb } = {}) {
  for (const sign of [-1, 1]) {
    for (const yOff of yOffs) {
      const pos = [], uv = [], idx = [];
      for (let i = i0; i <= i1; i++) {
        const s = st[i];
        const y = s.gunY + yOff;
        const x0 = hullXAt(st, s.z, y), x1 = hullXAt(st, s.z, y - band);
        pos.push(sign * (x0 + step), y, s.z, sign * (x1 + step), y - band, s.z, sign * x1, y - band - 0.01, s.z);
        uv.push(s.z / 8, 0, s.z / 8, 0.05, s.z / 8, 0.06);
        if (i > i0) {
          const b = (i - i0) * 3, a = b - 3;
          // 좌현(+X)은 바깥이 +X 가 되도록, 우현은 -X 가 되도록 감김 방향을 뒤집는다
          const q = sign > 0 ? [a, b + 1, a + 1, a, b, b + 1, a + 1, b + 2, a + 2, a + 1, b + 1, b + 2] : [a, a + 1, b + 1, a, b + 1, b, a + 1, a + 2, b + 2, a + 1, b + 2, b + 1];
          idx.push(...q);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeVertexNormals();
      orientOutward(g, sign);
      bag.add(g, mat, [0, 0, 0], [0, 0, 0], 1, color);
      g.dispose();
    }
  }
}

// 지오메트리 평균 법선의 x 부호가 sign 과 다르면 삼각형 감김을 뒤집는다(리본류 바깥 방향 보정)
function orientOutward(g, sign) {
  const n = g.attributes.normal; let sx = 0;
  for (let i = 0; i < n.count; i++) sx += n.getX(i);
  if (sx * sign < 0) {
    const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
    g.computeVertexNormals();
  }
}

// 방패판/방벽 — path(폴리라인) 를 따라 패널을 세운다. merlon: 凸 요철, ports: 포문(어두운 개구 + 덮개), cap: 상단 마감재
export function addBulwark(bag, mat, path, { h = 1.4, thick = 0.16, base = 0, merlon = null, ports = [], cap = null, uvScale = TEX_SCALE.woodKor } = {}) {
  const uvo = uvScale ? { uvScale } : null;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const ry = Math.atan2(dx, dz);
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2 + base, cz = (a.z + b.z) / 2;
    // 이 세그먼트에 '진짜 구멍' 포문(through) 이 있으면 벽 박스를 구멍 둘레 4조각으로 나눠 놓는다
    const holes = ports.filter((pt) => pt.through && !(pt.z < Math.min(a.z, b.z) || pt.z >= Math.max(a.z, b.z)));
    if (!holes.length) bag.add(_box, mat, [cx, cy + h / 2, cz], [0, ry, 0], [thick, h, len + 0.03], null, uvo);
    else {
      // 세그먼트 로컬 s∈[0,len] (a→b). 구멍 구간을 뺀 나머지 + 구멍 위/아래 띠
      const dirx = dx / len, dirz = dz / len;
      const seg = (s0, s1, y0, y1) => {
        if (s1 - s0 < 0.01 || y1 - y0 < 0.01) return;
        const sm_ = (s0 + s1) / 2;
        bag.add(_box, mat, [a.x + dirx * sm_, cy + (y0 + y1) / 2, a.z + dirz * sm_], [0, ry, 0], [thick, y1 - y0, s1 - s0 + 0.01], null, uvo);
      };
      const spans = holes.map((pt) => {
        const s = ((pt.z - a.z) * dirz + (lerp(a.x, b.x, (pt.z - a.z) / (b.z - a.z || 1)) - a.x) * dirx);
        const pw = (pt.w ?? 0.7) + 0.02, ph = (pt.h ?? 0.6) + 0.02, py = pt.y ?? h * 0.5;
        return { s0: s - pw / 2, s1: s + pw / 2, y0: py - ph / 2, y1: py + ph / 2 };
      }).sort((p, q) => p.s0 - q.s0);
      let cur = -0.015;
      for (const sp of spans) {
        seg(cur, sp.s0, 0, h);
        seg(sp.s0, sp.s1, 0, sp.y0);      // 구멍 아래
        seg(sp.s0, sp.s1, sp.y1, h);      // 구멍 위
        cur = sp.s1;
      }
      seg(cur, len + 0.015, 0, h);
    }
    if (merlon && ((i % (merlon.every ?? 2)) === (merlon.offset ?? 0))) {
      bag.add(_box, merlon.mat ?? mat, [cx, cy + h + (merlon.h ?? 0.4) / 2, cz], [0, ry, 0], [thick + 0.05, merlon.h ?? 0.4, len * (merlon.len ?? 0.6)], null, uvo);
    }
    if (cap) bag.add(_box, cap.mat ?? mat, [cx, cy + h + (cap.h ?? 0.08) / 2, cz], [0, ry, 0], [thick + (cap.over ?? 0.08), cap.h ?? 0.08, len + 0.05]);
    for (const pt of ports) {
      if (pt.z < Math.min(a.z, b.z) || pt.z >= Math.max(a.z, b.z)) continue;
      const f = (pt.z - a.z) / (b.z - a.z || 1);
      const px = lerp(a.x, b.x, f), pz = pt.z, py = cy + (pt.y ?? h * 0.5);
      const pw = pt.w ?? 0.7, ph = pt.h ?? 0.6;
      const outSign = Math.sign(px || 1);
      if (pt.through || pt.gunport) {
        // v2 포문(addGunport): through 면 벽에 실제 구멍이 뚫려 있으므로 터널+안판을 안쪽 깊이에 놓는다
        // 바깥 방향 = 세그먼트 접선(ry) 에 수직 중 선체 바깥쪽(x 부호, 가로벽이면 z 부호)
        let yawOut = ry + Math.PI / 2;
        let nx = Math.sin(yawOut), nz = Math.cos(yawOut);
        const flip = Math.abs(nx) > 0.1 ? nx * outSign < 0 : nz * Math.sign(pz || 1) < 0;
        if (flip) { yawOut += Math.PI; nx = -nx; nz = -nz; }
        addGunport(bag, [px + nx * thick / 2, py, pz + nz * thick / 2], yawOut, {
          w: pw, h: ph, depth: pt.depth ?? (pt.through ? thick + 0.35 : 0.12), through: !!pt.through, lid: pt.lid !== false, open: pt.open ?? 1.15,
          thick, mat: pt.frameMat ?? mat, frameMat: pt.frameMat ?? mat, innerMat: pt.mat ?? SHIP_MAT.black, lidMat: pt.lidMat ?? mat, rope: pt.rope !== false,
        });
        continue;
      }
      // 개구(검은 판) 바깥면 + 테두리 + 위로 젖힌 덮개
      bag.add(_box, pt.mat ?? SHIP_MAT.black, [px + outSign * (thick / 2 + 0.005), py, pz], [0, ry, 0], [0.02, ph, pw]);
      bag.add(_box, pt.frameMat ?? mat, [px + outSign * (thick / 2 + 0.02), py + ph / 2 + 0.03, pz], [0, ry, 0], [0.06, 0.06, pw + 0.16]);
      bag.add(_box, pt.frameMat ?? mat, [px + outSign * (thick / 2 + 0.02), py - ph / 2 - 0.03, pz], [0, ry, 0], [0.06, 0.06, pw + 0.16]);
      if (pt.lid !== false) bag.add(_box, pt.lidMat ?? mat, [px + outSign * (thick / 2 + 0.22), py + ph / 2 + 0.28, pz], [0, ry, outSign * 1.15], [0.05, ph * 0.9, pw]);
    }
  }
}

export function addRailing(bag, mat, path, { h = 1.0, postEvery = 1, postW = 0.09, rails = [1, 0.5], railR = 0.035, closed = false, base = 0, postMat = null } = {}) {
  const pts = closed ? [...path, path[0]] : path;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (i % postEvery === 0 && (closed ? i < pts.length - 1 : true)) bag.add(_box, postMat ?? mat, [p.x, p.y + base + h / 2, p.z], [0, 0, 0], [postW, h, postW]);
    if (i < pts.length - 1) {
      const q = pts[i + 1];
      for (const f of rails) {
        const [pp, rr, len] = between([p.x, p.y + base + h * f, p.z], [q.x, q.y + base + h * f, q.z]);
        bag.add(_box, mat, pp, rr, [railR * 2, len + postW, railR * 1.6]);
      }
    }
  }
}

export function addStairs(bag, mat, { pos, yaw = 0, steps = 5, w = 1.0, rise = 0.28, run = 0.3, stringer = true } = {}) {
  const p = V3(pos);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  for (let i = 0; i < steps; i++) {
    const dz = i * run, dy = i * rise + rise / 2;
    bag.add(_box, mat, [p.x + sy * dz, p.y + dy, p.z + cy * dz], [0, yaw, 0], [w, 0.06, run + 0.05]);
    bag.add(_box, mat, [p.x + sy * (dz - run / 2), p.y + dy - rise / 2, p.z + cy * (dz - run / 2)], [0, yaw, 0], [w - 0.1, rise, 0.05]);
  }
  if (stringer) {
    const L = Math.hypot(steps * run, steps * rise);
    const ang = Math.atan2(steps * rise, steps * run);
    for (const s of [-1, 1]) {
      const ox = cy * s * w / 2, oz = -sy * s * w / 2;
      bag.add(_box, mat, [p.x + ox + sy * steps * run / 2, p.y + steps * rise / 2, p.z + oz + cy * steps * run / 2], [-ang, yaw, 0], [0.06, 0.28, L]);
    }
  }
}
export function addLadder(bag, mat, { from, to, w = 0.5, rungs = 5 } = {}) {
  const A = V3(from), B = V3(to);
  const d = new THREE.Vector3().subVectors(B, A);
  const side = new THREE.Vector3(-d.z, 0, d.x).normalize().multiplyScalar(w / 2);
  if (side.lengthSq() < 1e-6) side.set(w / 2, 0, 0);
  boxBetween(bag, mat, A.clone().add(side), B.clone().add(side), 0.06, 0.06);
  boxBetween(bag, mat, A.clone().sub(side), B.clone().sub(side), 0.06, 0.06);
  for (let i = 1; i <= rungs; i++) {
    const p = A.clone().lerp(B, i / (rungs + 1));
    boxBetween(bag, mat, p.clone().add(side), p.clone().sub(side), 0.04, 0.04);
  }
}
export function addHatch(bag, mat, { pos, w = 1.6, d = 2.0, h = 0.3, grating = true, gratingMat = null } = {}) {
  const p = V3(pos);
  const t = 0.12;
  bag.add(_box, mat, [p.x - w / 2, p.y + h / 2, p.z], [0, 0, 0], [t, h, d]);
  bag.add(_box, mat, [p.x + w / 2, p.y + h / 2, p.z], [0, 0, 0], [t, h, d]);
  bag.add(_box, mat, [p.x, p.y + h / 2, p.z - d / 2], [0, 0, 0], [w + t, h, t]);
  bag.add(_box, mat, [p.x, p.y + h / 2, p.z + d / 2], [0, 0, 0], [w + t, h, t]);
  if (grating) {
    const gm = gratingMat ?? mat;
    const nx = Math.max(2, Math.round(w / 0.25)), nz = Math.max(2, Math.round(d / 0.25));
    for (let i = 1; i < nx; i++) bag.add(_box, gm, [p.x - w / 2 + (w / nx) * i, p.y + h - 0.03, p.z], [0, 0, 0], [0.05, 0.06, d]);
    for (let i = 1; i < nz; i++) bag.add(_box, gm, [p.x, p.y + h - 0.03, p.z - d / 2 + (d / nz) * i], [0, 0, 0], [w, 0.06, 0.05]);
  } else {
    bag.add(_box, mat, [p.x, p.y + h - 0.02, p.z], [0, 0, 0], [w, 0.04, d]);
  }
}

// ───────────────────────── 포 ─────────────────────────
const _cannonCache = new Map();
function cannonGeos(len, r) {
  const key = `${len.toFixed(2)}_${r.toFixed(3)}`;
  if (_cannonCache.has(key)) return _cannonCache.get(key);
  // 포신: 포구(z=0) → 포미(z=-len). +Z 가 전방.
  const parts = [];
  const rotX = new THREE.Matrix4().makeRotationX(Math.PI / 2);
  const seg = (r0, r1, l, z, open = false) => { const c = new THREE.CylinderGeometry(r0, r1, l, 8, 1, open); c.applyMatrix4(rotX); c.translate(0, 0, z); parts.push(c); };
  seg(r * 0.78, r * 0.92, len * 0.38, -len * 0.19);        // 포구쪽 가는 부분(앞면 = 포구 검은 원)
  seg(r * 0.92, r * 1.1, len * 0.64, -len * 0.7, true);    // 중간~약실
  seg(r * 0.98, r * 0.98, r * 0.5, -r * 0.2, true);        // 포구 링
  seg(r * 1.2, r * 1.2, r * 0.35, -len * 0.42, true);      // 보강 링
  const knob = new THREE.SphereGeometry(r * 0.55, 6, 4); knob.translate(0, 0, -len - r * 0.4); parts.push(knob); // 포미 구
  const tr = new THREE.CylinderGeometry(r * 0.35, r * 0.35, r * 3.0, 6); tr.rotateZ(Math.PI / 2); tr.translate(0, 0, -len * 0.62); parts.push(tr); // 포이(축)
  const barrel = mergeGeometries(parts, false); for (const p of parts) p.dispose();
  // 포가: 좌우 볼(cheek) + 바닥판 + 차축 + 바퀴 4
  const wood = [];
  const cw = r * 3.4, cheekH = r * 2.6, cl = len * 0.72;
  for (const s of [-1, 1]) {
    const c = new THREE.BoxGeometry(r * 0.7, cheekH, cl); c.translate(s * cw / 2, -r * 1.3 - cheekH * 0.15, -len * 0.62); wood.push(c);
  }
  const bed = new THREE.BoxGeometry(cw + r * 0.7, r * 0.5, cl); bed.translate(0, -r * 1.3 - cheekH * 0.6, -len * 0.62); wood.push(bed);
  const axl = new THREE.CylinderGeometry(r * 0.35, r * 0.35, cw + r * 2.4, 6); axl.rotateZ(Math.PI / 2);
  const a1 = axl.clone(); a1.translate(0, -r * 1.3 - cheekH * 0.7, -len * 0.4); wood.push(a1);
  const a2 = axl.clone(); a2.translate(0, -r * 1.3 - cheekH * 0.7, -len * 0.86); wood.push(a2);
  axl.dispose();
  const wheel = new THREE.CylinderGeometry(r * 1.05, r * 1.05, r * 0.5, 8); wheel.rotateZ(Math.PI / 2);
  for (const s of [-1, 1]) for (const zz of [-len * 0.4, -len * 0.86]) { const w = wheel.clone(); w.translate(s * (cw / 2 + r * 0.7), -r * 1.3 - cheekH * 0.7, zz); wood.push(w); }
  wheel.dispose();
  const carriage = mergeGeometries(wood, false); for (const p of wood) p.dispose();
  const out = { barrel, carriage };
  _cannonCache.set(key, out);
  return out;
}
// pos: 포구 위치(=cannonPoint). side: 'left'|'right'|'bow' — 우현('right') 은 -X 로 향한다.
export function addCannon(bag, pos, side, { barrelMat = SHIP_MAT.black, woodMat = SHIP_MAT.hullKorDark, len = 1.9, r = 0.17, carriage = true, yaw = null } = {}) {
  const p = V3(pos);
  const ry = yaw ?? (side === 'bow' ? 0 : side === 'right' ? -Math.PI / 2 : Math.PI / 2);
  const g = cannonGeos(len, r);
  bag.add(g.barrel, barrelMat, [p.x, p.y, p.z], [0, ry, 0]);
  if (carriage) bag.add(g.carriage, woodMat, [p.x, p.y, p.z], [0, ry, 0]);
  return { pos: p.clone(), side };
}

// ───────────────────────── 노(InstancedMesh + pivot) ─────────────────────────
export function oarPositions(st, { perSide = 8, t0 = 0.2, t1 = 0.78, yOff = -0.4, xOut = 0.08 } = {}) {
  const out = [];
  for (const [side, sign] of [['left', 1], ['right', -1]]) {
    for (let i = 0; i < perSide; i++) {
      const t = perSide === 1 ? (t0 + t1) / 2 : t0 + (t1 - t0) * (i / (perSide - 1));
      const z = st[0].z + (st[st.length - 1].z - st[0].z) * t;
      const s = sectionAt(st, z);
      const y = s.gunY + yOff;
      out.push({ pos: new THREE.Vector3(sign * (hullXAt(st, z, y) + xOut), y, z), side, phase: (i / perSide) * 0.6 });
    }
  }
  return out;
}
export function addOars(group, list, { mat = SHIP_MAT.hullKorDark, len = 6.0, r = 0.07, tilt = 0.6, bladeW = null, bladeL = null, handle = 0.18 } = {}) {
  if (!list.length) return [];
  // 노 지오메트리: pivot(0,0,0) 에서 +X 로 뻗음. 손잡이는 -X 쪽으로 handle*len.
  const shaft = new THREE.CylinderGeometry(r * 0.75, r, len * (1 + handle), 6);
  shaft.rotateZ(-Math.PI / 2); shaft.translate(len * (1 - handle) / 2, 0, 0);
  const bl = bladeL ?? len * 0.24, bw = bladeW ?? r * 4.5;
  const blade = new THREE.BoxGeometry(bl, r * 0.6, bw); blade.translate(len - bl / 2, 0, 0);
  const grip = new THREE.CylinderGeometry(r * 1.4, r * 1.4, r * 5, 6); grip.rotateZ(-Math.PI / 2); grip.translate(-len * handle, 0, 0);
  const geo = mergeGeometries([shaft, blade, grip], false); shaft.dispose(); blade.dispose(); grip.dispose();
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  im.castShadow = true; im.receiveShadow = false; im.frustumCulled = false;
  im.name = 'oars';
  const entries = [];
  const bases = [];
  const _m = new THREE.Matrix4();
  list.forEach((o, i) => {
    const pivot = new THREE.Object3D();
    pivot.position.copy(V3(o.pos));
    pivot.name = `oar_${o.side}_${i}`;
    group.add(pivot);
    const base = new THREE.Matrix4().makeRotationZ(-tilt);
    if (o.side === 'right') base.premultiply(new THREE.Matrix4().makeRotationY(Math.PI));
    bases.push(base);
    entries.push({ pivot, side: o.side, phase: o.phase ?? 0, index: i });
    pivot.updateMatrix();
    im.setMatrixAt(i, _m.multiplyMatrices(pivot.matrix, base));
  });
  im.instanceMatrix.needsUpdate = true;
  const sync = () => {
    for (let i = 0; i < entries.length; i++) {
      const pv = entries[i].pivot;
      pv.updateMatrix();
      im.setMatrixAt(i, _m.multiplyMatrices(pv.matrix, bases[i]));
    }
    im.instanceMatrix.needsUpdate = true;
  };
  im.onBeforeRender = sync;
  im.onBeforeShadow = sync;
  im.userData.oarEntries = entries;
  group.add(im);
  return entries;
}

// ───────────────────────── 돛대·로프·돛·깃발 ─────────────────────────
export function addMast(bag, { x = 0, z, base, top, r = 0.22, mat = SHIP_MAT.hullKorDark, knobMat = SHIP_MAT.gold, bands = 2, bandMat = SHIP_MAT.black } = {}) {
  const h = top - base;
  bag.add(_cyl8, mat, [x, base + h / 2, z], [0, 0, 0], [r * 0.6, h, r * 0.6]);
  // 밑동 굵게 + 쐐기
  bag.add(_cyl8, mat, [x, base + h * 0.12, z], [0, 0, 0], [r, h * 0.24, r]);
  bag.add(_cyl8, mat, [x, base + 0.15, z], [0, 0, 0], [r * 1.5, 0.3, r * 1.5]);
  for (let i = 0; i < bands; i++) bag.add(_cyl8, bandMat, [x, base + h * (0.35 + 0.25 * i), z], [0, 0, 0], [r * 0.7, 0.12, r * 0.7]);
  bag.add(_sph, knobMat, [x, top, z], [0, 0, 0], r * 0.9);
  return { top: new THREE.Vector3(x, top, z), base: new THREE.Vector3(x, base, z) };
}
export function addRigging(bag, from, to, { r = 0.03, mat = SHIP_MAT.rope, sag = 0, segs = 1 } = {}) {
  const A = V3(from), B = V3(to);
  if (sag <= 0 || segs <= 1) { const [p, rr, len] = between(A, B); bag.add(_cyl6, mat, p, rr, [r, len, r]); return; }
  let prev = A.clone();
  for (let i = 1; i <= segs; i++) {
    const f = i / segs;
    const p = A.clone().lerp(B, f); p.y -= sag * Math.sin(Math.PI * f);
    const [pp, rr, len] = between(prev, p); bag.add(_cyl6, mat, pp, rr, [r, len + 0.02, r]);
    prev = p;
  }
}
export function addSail(group, { pos, w, h, kind = 'junk', mat = null, sparMat = SHIP_MAT.hullKorDark, battens = 5, bulge = 0.06, segsW = 8, segsH = 12, mirror = null } = {}) {
  const sailMat = mat ?? (kind === 'junk' ? SHIP_MAT.sailKor : SHIP_MAT.sailWae);
  const pivot = new THREE.Object3D();
  pivot.position.copy(V3(pos));
  pivot.name = `sail_${kind}`;
  const geo = new THREE.PlaneGeometry(w, h, segsW, segsH);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / w + 0.5, v = 0.5 - p.getY(i) / h; // v: 0 위(활대) → 1 아래
    p.setY(i, p.getY(i) - h / 2);
    p.setZ(i, Math.sin(Math.PI * u) * Math.sin(Math.PI * clamp(v, 0, 1)) * w * bulge);
  }
  // 천 텍스처(돛 1장 = 텍스처 1장)의 기운 자국·얼룩이 돛마다 같은 자리에 오지 않도록 크기 해시로 좌우 반전
  const mir = mirror ?? ((Math.round(w * 7 + h * 3) % 2) === 1);
  if (mir) { const a = geo.attributes.uv; for (let i = 0; i < a.count; i++) a.setX(i, 1 - a.getX(i)); }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, sailMat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.name = 'sailCloth';
  pivot.add(mesh);
  // 활대(위) + 대나무 살대 + 하활 — 한 메시
  const rotZ = new THREE.Matrix4().makeRotationZ(Math.PI / 2);
  const spar = (r, len, y, z) => { const c = new THREE.CylinderGeometry(r, r, len, 6); c.applyMatrix4(rotZ); c.translate(0, y, z); return c; };
  const spars = [spar(0.075, w * 1.1, 0, 0)];
  if (kind === 'junk') {
    for (let b = 1; b <= battens; b++) {
      const v = b / (battens + 1);
      spars.push(spar(0.035, w * 1.03, -h * v, Math.sin(Math.PI * v) * w * bulge * 0.95));
    }
    spars.push(spar(0.06, w * 1.05, -h, 0));
  } else {
    // 서양/왜식 사각돛: 하단은 자유(시트) — 활대 끝 매듭만
    for (const s of [-1, 1]) spars.push((() => { const g = new THREE.SphereGeometry(0.11, 6, 4); g.translate(s * w * 0.55, 0, 0); return g; })());
  }
  const sparGeo = mergeGeometries(spars, false); for (const s of spars) s.dispose();
  const sparMesh = new THREE.Mesh(sparGeo, sparMat);
  sparMesh.castShadow = true;
  sparMesh.name = 'sailSpars';
  pivot.add(sparMesh);
  group.add(pivot);
  return { mesh, rest: Float32Array.from(p.array), w, h, kind, pivot };
}
export function addFlag(bag, group, { pos, poleH = 3, poleR = 0.04, poleMat = SHIP_MAT.hullKorDark, w = 2, h = 1.3, mat = SHIP_MAT.flagSu, kind = 'flag', dir = 1, uv = null, knob = true } = {}) {
  const p = V3(pos);
  bag.add(_cyl6, poleMat, [p.x, p.y + poleH / 2, p.z], [0, 0, 0], [poleR, poleH, poleR]);
  if (knob) bag.add(_sph, SHIP_MAT.gold, [p.x, p.y + poleH + 0.04, p.z], [0, 0, 0], poleR * 2.2);
  const pivot = new THREE.Object3D();
  pivot.name = `flag_${kind}`;
  let geo;
  if (kind === 'nobori') {
    geo = new THREE.PlaneGeometry(w, h, 4, 12);
    geo.translate(dir * w / 2, -h / 2, 0);
    pivot.position.set(p.x, p.y + poleH - 0.05, p.z);
    // 가로대
    bag.add(_cyl6, poleMat, [p.x + dir * w / 2, p.y + poleH - 0.03, p.z], [0, 0, Math.PI / 2], [0.025, w + 0.1, 0.025]);
  } else {
    geo = new THREE.PlaneGeometry(w, h, 10, 4);
    geo.translate(dir * w / 2, 0, 0);
    pivot.position.set(p.x, p.y + poleH - h / 2 - 0.05, p.z);
  }
  if (uv) {
    const a = geo.attributes.uv;
    for (let i = 0; i < a.count; i++) a.setXY(i, lerp(uv[0], uv[2], a.getX(i)), lerp(uv[1], uv[3], a.getY(i)));
  }
  // 정적 물결(anim 이 덮어씀)
  const pa = geo.attributes.position;
  for (let i = 0; i < pa.count; i++) {
    const f = kind === 'nobori' ? -pa.getY(i) / h : Math.abs(pa.getX(i)) / w;
    pa.setZ(i, Math.sin(f * 5.5) * 0.06 * (kind === 'nobori' ? h : w) * f);
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.name = 'flagCloth';
  pivot.add(mesh);
  group.add(pivot);
  return { mesh, rest: Float32Array.from(pa.array), dir, pivot, kind, w, h };
}

// ───────────────────────── 병사(로우폴리) ─────────────────────────
const CREW_COL = {
  joseon: { coat: 0x2b3a55, coat2: 0x3d4a5e, trim: 0x8a2a24, hat: 0x141210, skin: 0xc79a70, weapon: 0x4a3620, metal: 0x777c82 },
  wae: { coat: 0x3a2f28, coat2: 0x5a4030, trim: 0x8f2a22, hat: 0x2c2a28, skin: 0xd0a678, weapon: 0x4a3620, metal: 0x6d7076 },
};
export function addCrew(bag, pos, { yaw = 0, pose = 'stand', faction = 'joseon', seed = 0, mat = SHIP_MAT.painted, scale = 1 } = {}) {
  const C = CREW_COL[faction] ?? CREW_COL.joseon;
  const p = V3(pos);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  // 로컬(정면 +Z) → 월드
  const P = (lx, ly, lz) => [p.x + (cy * lx + sy * lz) * scale, p.y + ly * scale, p.z + (-sy * lx + cy * lz) * scale];
  const S = (s) => Array.isArray(s) ? s.map((v) => v * scale) : s * scale;
  const rnd = (k) => { const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  const coat = rnd(1) < 0.5 ? C.coat : C.coat2;
  const sitting = pose === 'row';
  const legH = sitting ? 0.35 : 0.78, torsoY = legH + 0.28;
  // 다리/치마
  bag.add(_box, mat, P(0, legH / 2, 0), [0, yaw, 0], S([0.34, legH, 0.22]), coat);
  // 몸통
  bag.add(_box, mat, P(0, torsoY, 0), [0, yaw, 0], S([0.4, 0.56, 0.24]), coat);
  // 어깨 띠/허리띠
  bag.add(_box, mat, P(0, torsoY - 0.2, 0), [0, yaw, 0], S([0.42, 0.07, 0.26]), C.trim);
  // 머리
  const headY = torsoY + 0.28 + 0.15;
  bag.add(_sph, mat, P(0, headY, 0), [0, yaw, 0], S(0.13), C.skin);
  // 모자: 전립(조선) / 진가사(왜)
  if (faction === 'joseon') {
    bag.add(_cone, mat, P(0, headY + 0.11, 0), [0, yaw, 0], S([0.27, 0.06, 0.27]), C.hat);
    bag.add(_cyl6, mat, P(0, headY + 0.17, 0), [0, yaw, 0], S([0.09, 0.09, 0.09]), C.hat);
    bag.add(_sph, mat, P(0, headY + 0.24, 0), [0, 0, 0], S(0.03), C.trim);
  } else {
    if (rnd(2) < 0.5) bag.add(_cone, mat, P(0, headY + 0.13, 0), [0, yaw, 0], S([0.24, 0.16, 0.24]), C.hat);
    else { bag.add(_sph, mat, P(0, headY + 0.06, 0), [0, yaw, 0], S([0.15, 0.13, 0.15]), C.metal); bag.add(_box, mat, P(0, headY - 0.02, -0.1), [0.5, yaw, 0], S([0.28, 0.14, 0.05]), C.hat); }
  }
  // 팔 + 무기(자세)
  const armL = 0.5, ay = torsoY + 0.2;
  // rx<0 → 팔이 앞(+Z)으로 올라감. 어깨를 기준으로 회전한 박스 중심 위치를 계산.
  const arm = (side, rx, rz, dz = 0) => bag.add(_box, mat, P(side * 0.25, ay - armL * 0.5 * Math.cos(rx), dz - armL * 0.5 * Math.sin(rx)), [rx, yaw, rz], S([0.11, armL, 0.11]), coat);
  const wp = C.weapon;
  switch (pose) {
    case 'spear':
      arm(1, 0.3, 0); arm(-1, -0.2, 0.15);
      bag.add(_cyl6, mat, P(0.28, torsoY + 0.5, 0.15), [0.05, yaw, 0], S([0.02, 2.4, 0.02]), wp);
      bag.add(_cone, mat, P(0.28, torsoY + 1.75, 0.2), [0.05, yaw, 0], S([0.05, 0.28, 0.02]), C.metal);
      break;
    case 'archer':
      arm(1, -1.4, 0); arm(-1, -1.5, 0.1);
      bag.add(_cyl6, mat, P(0.05, ay, 0.45), [0.35, yaw, 0.0], S([0.018, 1.25, 0.018]), wp);
      bag.add(_cyl6, mat, P(0.05, ay, 0.28), [0.0, yaw, 0.0], S([0.005, 1.1, 0.005]), 0xdddddd);
      break;
    case 'gunner':
      arm(1, -1.3, 0); arm(-1, -1.35, 0.25);
      bag.add(_box, mat, P(0.12, ay + 0.02, 0.4), [0.05, yaw, 0], S([0.06, 0.07, 1.1]), 0x3a2b1a);
      bag.add(_cyl6, mat, P(0.12, ay + 0.06, 0.62), [Math.PI / 2, yaw, 0], S([0.02, 0.85, 0.02]), C.metal);
      break;
    case 'drum':
      arm(1, -1.0, 0); arm(-1, -0.7, 0);
      bag.add(_cyl6, mat, P(0.28, ay - 0.05, 0.4), [-0.9, yaw, 0.2], S([0.015, 0.5, 0.015]), 0xdcc9a0);
      bag.add(_cyl6, mat, P(-0.28, ay - 0.05, 0.4), [-0.9, yaw, -0.2], S([0.015, 0.5, 0.015]), 0xdcc9a0);
      break;
    case 'point':
      arm(1, -1.5, -0.3); arm(-1, 0.1, 0.1);
      break;
    case 'row':
      arm(1, -1.1, 0); arm(-1, -1.1, 0);
      break;
    default:
      arm(1, 0.15, 0.1); arm(-1, -0.15, -0.1);
  }
}

// ───────────────────────── 병사 v2(세분화, ~200tri) ─────────────────────────
// 로컬 정면 +Z. 팔은 위팔/아래팔 2토막(어깨·팔꿈치 관절 각: rx<0 = 앞으로, rz = 옆으로 벌림).
export function addCrewV2(bag, pos, { yaw = 0, pose = 'stand', faction = 'joseon', seed = 0, mat = SHIP_MAT.painted, scale = 1 } = {}) {
  const C = CREW_COL[faction] ?? CREW_COL.joseon;
  const p = V3(pos);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const P = (lx, ly, lz) => [p.x + (cy * lx + sy * lz) * scale, p.y + ly * scale, p.z + (-sy * lx + cy * lz) * scale];
  const S = (s) => Array.isArray(s) ? s.map((v) => v * scale) : s * scale;
  const rnd = (k) => { const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  const officer = pose === 'officer', sitting = pose === 'rower';
  const isW = faction === 'wae';
  // 색: 병졸은 두 가지 겉옷 중 하나, 장교는 붉은 철릭(조선)/붉은 진바오리(왜)
  const coat = officer ? (isW ? 0x7a2622 : 0x8a2a24) : (rnd(1) < 0.5 ? C.coat : C.coat2);
  const trim = officer ? (isW ? 0xd0a83a : 0x2b3a55) : C.trim;
  const skin = C.skin;
  // ── 다리/치마
  const legH = sitting ? 0.42 : 0.72;
  const hipY = sitting ? 0.45 : legH;
  if (sitting) {
    // 앉음: 허벅지 앞으로, 정강이 아래로
    for (const s of [-1, 1]) {
      bag.add(_box, mat, P(s * 0.1, hipY - 0.07, 0.2), [0, yaw, 0], S([0.15, 0.15, 0.42]), coat);
      bag.add(_box, mat, P(s * 0.1, hipY - 0.32, 0.4), [0, yaw, 0], S([0.14, 0.4, 0.14]), coat);
    }
  } else {
    const spread = pose === 'archer' || pose === 'spear' ? 0.13 : 0.09;
    const stride = pose === 'archer' || pose === 'spear' ? 0.12 : 0.0;
    for (const s of [-1, 1]) bag.add(_box, mat, P(s * spread, legH / 2, s * stride), [0, yaw, 0], S([0.15, legH, 0.17]), coat);
  }
  // 엉덩이/치마 자락
  bag.add(_box, mat, P(0, hipY + 0.12, 0), [0, yaw, 0], S([0.42, 0.26, 0.28]), coat);
  // ── 몸통 + 허리띠
  const torsoH = 0.5, torsoY = hipY + 0.05 + torsoH / 2;
  bag.add(_box, mat, P(0, torsoY, 0), [0, yaw, 0], S([0.42, torsoH, 0.26]), coat);
  bag.add(_box, mat, P(0, hipY + 0.2, 0), [0, yaw, 0], S([0.44, 0.06, 0.28]), trim);
  const shoulderY = hipY + 0.05 + torsoH;
  // 어깨 갑(왜병 소데 / 장교) — 붉은/검은 어깨판
  if (isW || officer) for (const s of [-1, 1]) bag.add(_box, mat, P(s * 0.25, shoulderY - 0.03, 0), [0, yaw, s * 0.25], S([0.14, 0.09, 0.22]), isW ? C.hat : trim);
  // ── 머리 + 모자
  const headY = shoulderY + 0.06 + 0.12;
  bag.add(_sphLo, mat, P(0, headY, 0), [0, yaw, 0], S(0.12), skin);
  if (!isW) {
    if (officer) {
      // 갓: 넓은 챙 + 높은 원통 갓모자 + 갓끈
      bag.add(_cone, mat, P(0, headY + 0.11, 0), [0, yaw, 0], S([0.31, 0.03, 0.31]), C.hat);
      bag.add(_cyl6, mat, P(0, headY + 0.20, 0), [0, yaw, 0], S([0.10, 0.17, 0.10]), C.hat);
      bag.add(_box, mat, P(0, headY - 0.02, 0.1), [0, yaw, 0], S([0.2, 0.02, 0.02]), 0x3a3230);
    } else {
      // 전립: 둥근 챙 + 낮은 크라운 + 붉은 상모/공작 깃 자리(작은 붉은 술)
      bag.add(_cone, mat, P(0, headY + 0.11, 0), [0, yaw, 0], S([0.27, 0.06, 0.27]), C.hat);
      bag.add(_cyl6, mat, P(0, headY + 0.17, 0), [0, yaw, 0], S([0.09, 0.09, 0.09]), C.hat);
      bag.add(_box, mat, P(0, headY + 0.25, 0), [0, yaw, 0], S([0.03, 0.05, 0.03]), C.trim);
    }
  } else {
    if (officer || rnd(2) < 0.5) {
      // 가부토: 반구 투구 + 시코로(목가리개) + 마에다테(장교 금장식)
      bag.add(_sphLo, mat, P(0, headY + 0.06, 0), [0, yaw, 0], S([0.155, 0.13, 0.155]), C.metal);
      bag.add(_box, mat, P(0, headY - 0.02, -0.11), [0.55, yaw, 0], S([0.3, 0.14, 0.05]), C.hat);
      if (officer) bag.add(_box, mat, P(0, headY + 0.2, 0.1), [0.15, yaw, 0], S([0.02, 0.16, 0.08]), 0xd0a83a);
    } else {
      // 진가사(원뿔 삿갓 투구)
      bag.add(_cone, mat, P(0, headY + 0.13, 0), [0, yaw, 0], S([0.24, 0.16, 0.24]), C.hat);
    }
  }
  // ── 팔: 어깨에서 위팔(rx1,rz1) → 팔꿈치에서 아래팔(rx2,rz2). 아래팔 각은 절대각.
  const UA = 0.27, FA = 0.26;
  const dirOf = (rx, rz) => [Math.sin(rz), -Math.cos(rz) * Math.cos(rx), -Math.cos(rz) * Math.sin(rx)];
  const hands = {};
  const arm = (side, rx1, rz1, rx2, rz2) => {
    const s0 = [side * 0.25, shoulderY - 0.04, 0];
    const d1 = dirOf(rx1, rz1 * side);
    bag.add(_box, mat, P(s0[0] + d1[0] * UA / 2, s0[1] + d1[1] * UA / 2, s0[2] + d1[2] * UA / 2), [rx1, yaw, rz1 * side], S([0.11, UA, 0.11]), coat);
    const e = [s0[0] + d1[0] * UA, s0[1] + d1[1] * UA, s0[2] + d1[2] * UA];
    const d2 = dirOf(rx2, rz2 * side);
    bag.add(_box, mat, P(e[0] + d2[0] * FA / 2, e[1] + d2[1] * FA / 2, e[2] + d2[2] * FA / 2), [rx2, yaw, rz2 * side], S([0.10, FA, 0.10]), coat);
    hands[side] = [e[0] + d2[0] * FA, e[1] + d2[1] * FA, e[2] + d2[2] * FA];
  };
  const wp = C.weapon, metal = C.metal;
  // 오른손 = -X(정면 +Z 기준), 왼손 = +X
  const R = -1, Lf = 1;
  switch (pose) {
    case 'archer': {
      // 왼팔 앞으로 쭉(활 잡음), 오른팔 당김(팔꿈치 뒤·손은 뺨)
      arm(Lf, -1.45, 0.05, -1.5, 0.0);
      arm(R, -1.2, 0.85, -0.05, -0.55);
      const hl = hands[Lf];
      bag.add(_cyl6o, mat, P(hl[0], hl[1] + 0.02, hl[2] + 0.02), [0.12, yaw, 0.0], S([0.017, 1.3, 0.017]), wp);
      // 시위(활 끝 2점 → 오른손)
      const hr = hands[R];
      for (const s of [-1, 1]) {
        const tip = [hl[0], hl[1] + s * 0.62, hl[2] - 0.05];
        const [pp, rr, len] = between(P(tip[0], tip[1], tip[2]), P(hr[0], hr[1], hr[2]));
        bag.add(_cyl6o, mat, pp, rr, [0.004 * scale, len, 0.004 * scale], 0xe6e0d0);
      }
      // 화살
      const [pa, ra, la] = between(P(hr[0], hr[1], hr[2]), P(hl[0], hl[1], hl[2] + 0.35));
      bag.add(_cyl6o, mat, pa, ra, [0.007 * scale, la, 0.007 * scale], 0xd8c39a);
      break;
    }
    case 'gunner': {
      // 견착: 오른손 개머리, 왼손 총열 받침
      arm(R, -1.05, 0.25, -1.55, -0.2);
      arm(Lf, -1.4, 0.15, -1.6, -0.15);
      const y0 = shoulderY - 0.02;
      if (isW) {
        // 조총(화승총): 긴 총열 + 개머리
        bag.add(_box, mat, P(-0.1, y0 - 0.02, 0.28), [0.05, yaw, 0], S([0.06, 0.08, 0.55]), 0x3a2b1a);
        bag.add(_cyl6o, mat, P(-0.1, y0 + 0.03, 0.62), [Math.PI / 2 + 0.05, yaw, 0], S([0.017, 0.95, 0.017]), metal);
        bag.add(_box, mat, P(-0.1, y0 - 0.06, 0.55), [0.05, yaw, 0], S([0.03, 0.05, 0.05]), metal); // 화승 집게
      } else {
        // 승자총통: 짧고 굵은 청동 총신 + 나무 자루
        bag.add(_cyl6o, mat, P(-0.1, y0 + 0.02, 0.5), [Math.PI / 2 + 0.05, yaw, 0], S([0.03, 0.55, 0.03]), 0x6b5a2e);
        bag.add(_cyl6o, mat, P(-0.1, y0 - 0.02, 0.05), [Math.PI / 2 + 0.05, yaw, 0], S([0.02, 0.5, 0.02]), wp);
        for (const zz of [0.32, 0.55]) bag.add(_cyl6o, mat, P(-0.1, y0 + 0.02, zz), [Math.PI / 2 + 0.05, yaw, 0], S([0.038, 0.04, 0.038]), 0x5a4a22);
      }
      break;
    }
    case 'spear': {
      // 두 손 창(앞으로 기울인 찌르기 대기): 오른손 뒤·위, 왼손 앞·아래
      arm(R, -0.35, 0.15, -1.15, -0.1);
      arm(Lf, -1.3, 0.1, -1.35, -0.05);
      const hr = hands[R], hl = hands[Lf];
      const dir = [hl[0] - hr[0], hl[1] - hr[1], hl[2] - hr[2]];
      const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1;
      const nrm = dir.map((v) => v / dl);
      const back = [hr[0] - nrm[0] * 0.5, hr[1] - nrm[1] * 0.5, hr[2] - nrm[2] * 0.5];
      const tip = [hr[0] + nrm[0] * 2.1, hr[1] + nrm[1] * 2.1, hr[2] + nrm[2] * 2.1];
      const [pp, rr, len] = between(P(back[0], back[1], back[2]), P(tip[0], tip[1], tip[2]));
      bag.add(_cyl6o, mat, pp, rr, [0.02 * scale, len, 0.02 * scale], wp);
      const tip2 = [tip[0] + nrm[0] * 0.14, tip[1] + nrm[1] * 0.14, tip[2] + nrm[2] * 0.14];
      bag.add(_cone, mat, P(tip2[0], tip2[1], tip2[2]), rr, S([0.045, 0.28, 0.02]), metal);
      // 붉은 술(창날 밑)
      bag.add(_box, mat, P(tip[0], tip[1] - 0.05, tip[2]), rr, S([0.05, 0.1, 0.05]), 0x9a2a22);
      break;
    }
    case 'rower': {
      arm(R, -1.35, 0.1, -1.1, 0.0);
      arm(Lf, -1.35, 0.1, -1.1, 0.0);
      break;
    }
    case 'officer': {
      // 왼손 환도 자루(허리), 오른팔 앞으로 들어 영기(작은 붉은 깃발) 지휘
      arm(Lf, 0.25, 0.25, -0.9, -0.75);
      arm(R, -1.75, 0.2, -1.9, 0.0);
      const hr = hands[R];
      bag.add(_cyl6o, mat, P(hr[0], hr[1] + 0.35, hr[2]), [0.1, yaw, 0], S([0.014, 1.0, 0.014]), 0xd8c39a);
      bag.add(_box, mat, P(hr[0] + 0.12, hr[1] + 0.68, hr[2] + 0.02), [0.1, yaw, 0], S([0.24, 0.2, 0.01]), isW ? 0xefe7d6 : 0xb0322c);
      // 환도: 왼쪽 허리, 칼끝 뒤·아래
      bag.add(_box, mat, P(0.22, hipY + 0.05, -0.05), [-0.75, yaw, 0.15], S([0.03, 0.8, 0.05]), 0x1c1410);
      bag.add(_box, mat, P(0.22, hipY + 0.32, 0.12), [-0.75, yaw, 0.15], S([0.05, 0.03, 0.10]), 0xd0a83a); // 코등이
      break;
    }
    default:
      arm(R, 0.15, 0.1, 0.1, 0.05); arm(Lf, -0.15, 0.1, -0.35, 0.05);
  }
  return { headY: p.y + (headY + 0.25) * scale };
}

// ───────────────────────── 소품 ─────────────────────────
export function addLantern(bag, pos, { r = 0.22, h = 0.34, mat = SHIP_MAT.lantern, frameMat = SHIP_MAT.black, hang = 0 } = {}) {
  const p = V3(pos);
  if (hang > 0) bag.add(_cyl6, SHIP_MAT.rope, [p.x, p.y + h + hang / 2, p.z], [0, 0, 0], [0.012, hang, 0.012]);
  bag.add(_cyl8, mat, [p.x, p.y + h / 2, p.z], [0, 0, 0], [r, h, r]);
  bag.add(_cyl8, frameMat, [p.x, p.y + h + 0.02, p.z], [0, 0, 0], [r * 0.7, 0.05, r * 0.7]);
  bag.add(_cyl8, frameMat, [p.x, p.y - 0.02, p.z], [0, 0, 0], [r * 0.7, 0.05, r * 0.7]);
}
export function addAnchor(bag, pos, { size = 1.4, yaw = 0, mat = SHIP_MAT.iron, woodMat = SHIP_MAT.hullKorDark, tilt = 0 } = {}) {
  const p = V3(pos);
  const s = size;
  // 사각 4발 닻(조선 나무 닻 느낌): 샹크 + 팔 2 + 스톡(가로 목재)
  bag.add(_box, woodMat, [p.x, p.y, p.z], [tilt, yaw, 0], [0.1 * s, s, 0.1 * s]);
  bag.add(_box, woodMat, [p.x, p.y + s * 0.42, p.z], [tilt, yaw + Math.PI / 2, 0], [0.08 * s, 0.08 * s, s * 0.7]);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  for (const d of [-1, 1]) {
    bag.add(_box, mat, [p.x + sy * d * s * 0.22, p.y - s * 0.42, p.z + cy * d * s * 0.22], [0, yaw, d * 0.9], [0.06 * s, s * 0.55, 0.06 * s]);
    bag.add(_cone, mat, [p.x + sy * d * s * 0.36, p.y - s * 0.28, p.z + cy * d * s * 0.36], [0, yaw, d * 0.6], [0.07 * s, 0.22 * s, 0.07 * s]);
  }
  bag.add(_cyl6, mat, [p.x, p.y + s * 0.53, p.z], [Math.PI / 2, yaw, 0], [0.09 * s, 0.05 * s, 0.09 * s]);
}
// 밧줄 사림 v2: 납작한 나선(라테 프로파일에 turns 개 굴곡) 을 layers 층 쌓고, 끝단 한 가닥이 갑판에 늘어져 있다.
export function addRopeCoil(bag, pos, { r = 0.32, mat = SHIP_MAT.rope, turns = 3, layers = 2, tail = true, yaw = null, hole = 0.3 } = {}) {
  const p = V3(pos);
  const ry = yaw ?? ((Math.abs(p.x * 7.13 + p.z * 3.71 + p.y * 1.7)) % (Math.PI * 2));
  const r0 = r * hole;                       // 가운데 구멍 반경
  const d = (r - r0) / turns;                // 밧줄 굵기(한 바퀴 폭)
  let y = 0;
  for (let L = 0; L < layers; L++) {
    const shrink = 1 - L * 0.12;             // 위층은 조금 작게
    const rr0 = r0 * shrink + d * 0.5 * (L % 2), rr = r * shrink;
    const nT = Math.max(1, Math.round((rr - rr0) / d));
    const dd = (rr - rr0) / nT;
    const pts = [new THREE.Vector2(rr0, y)];
    for (let k = 0; k < nT; k++) {
      pts.push(new THREE.Vector2(rr0 + dd * (k + 0.5), y + dd * 0.85));
      pts.push(new THREE.Vector2(rr0 + dd * (k + 1), y + (k === nT - 1 ? 0 : dd * 0.06)));
    }
    // LatheGeometry 는 프로파일 진행 방향의 왼쪽이 법선 → 바깥→안쪽 순서로 넣어야 윗면이 위를 본다
    pts.reverse();
    const g = new THREE.LatheGeometry(pts, 12);
    // UV: 밧줄 텍스처(v = 길이 방향 나선) 가 둘레를 따라 흐르도록 u/v 를 바꿔 스케일
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 2, uv.getX(i) * 6);
    bag.add(g, mat, [p.x, p.y, p.z], [0, ry + L * 0.7, 0]);
    g.dispose();
    y += dd * 0.72;
  }
  if (tail) {
    // 끝단: 사림 가장자리에서 바깥으로 갑판 위에 늘어진 한 가닥(살짝 굽음 — 2토막)
    const t0 = new THREE.Vector3(p.x + Math.sin(ry) * r * 0.85, p.y + d * 0.45, p.z + Math.cos(ry) * r * 0.85);
    const t1 = new THREE.Vector3(p.x + Math.sin(ry + 0.35) * r * 1.9, p.y + d * 0.42, p.z + Math.cos(ry + 0.35) * r * 1.9);
    const t2 = new THREE.Vector3(p.x + Math.sin(ry + 0.9) * r * 2.6, p.y + d * 0.42, p.z + Math.cos(ry + 0.9) * r * 2.6);
    for (const [a, b] of [[t0, t1], [t1, t2]]) { const [pp, rr, len] = between(a, b); bag.add(_cyl6o, mat, pp, rr, [d * 0.42, len + 0.02, d * 0.42]); }
  }
}
// 발광 등롱: 종이 몸통(볼록한 3단 원통, emissive 재질) + 위아래 검은 틀 + 세로 살 + 매다는 줄 + 술(붉은 장식)
export function addLanternLit(bag, pos, { r = 0.2, h = 0.34, hang = 0, mat = SHIP_MAT.lantern, frameMat = SHIP_MAT.black, ribs = 4, tassel = true, tasselColor = 0x9a2a22, ropeMat = SHIP_MAT.rope, tasselMat = SHIP_MAT.painted } = {}) {
  const p = V3(pos);
  const yaw = (Math.abs(p.x * 3.3 + p.z * 5.1)) % 1.0;
  // 종이 몸통: 아래 벌어짐 → 가운데 원통 → 위 좁아짐 (뚜껑 없음)
  const lo = new THREE.CylinderGeometry(r, r * 0.82, h * 0.3, 8, 1, true);
  const mid = new THREE.CylinderGeometry(r, r, h * 0.42, 8, 1, true);
  const hi = new THREE.CylinderGeometry(r * 0.82, r, h * 0.3, 8, 1, true);
  bag.add(lo, mat, [p.x, p.y + h * 0.15, p.z], [0, yaw, 0]);
  bag.add(mid, mat, [p.x, p.y + h * 0.5, p.z], [0, yaw, 0]);
  bag.add(hi, mat, [p.x, p.y + h * 0.85, p.z], [0, yaw, 0]);
  lo.dispose(); mid.dispose(); hi.dispose();
  // 틀: 위/아래 검은 테 + 꼭지
  bag.add(_cyl8, frameMat, [p.x, p.y + h + 0.02, p.z], [0, yaw, 0], [r * 0.86, 0.045, r * 0.86]);
  bag.add(_cyl8, frameMat, [p.x, p.y - 0.015, p.z], [0, yaw, 0], [r * 0.86, 0.04, r * 0.86]);
  bag.add(_cyl6, frameMat, [p.x, p.y + h + 0.07, p.z], [0, yaw, 0], [r * 0.22, 0.06, r * 0.22]);
  // 세로 살(검은 대나무 살)
  for (let k = 0; k < ribs; k++) {
    const a = yaw + (k / ribs) * Math.PI * 2 + Math.PI / 8;
    bag.add(_box, frameMat, [p.x + Math.sin(a) * r * 0.97, p.y + h * 0.5, p.z + Math.cos(a) * r * 0.97], [0, a, 0], [0.018, h * 0.86, 0.018]);
  }
  // 매다는 줄
  if (hang > 0) bag.add(_cyl6o, ropeMat, [p.x, p.y + h + 0.1 + hang / 2, p.z], [0, 0, 0], [0.011, hang, 0.011]);
  // 술
  if (tassel) {
    bag.add(_cyl6, tasselMat, [p.x, p.y - 0.035 - 0.05, p.z], [0, 0, 0], [0.028, 0.10, 0.028], tasselColor);
    bag.add(_sphLo, tasselMat, [p.x, p.y - 0.035, p.z], [0, 0, 0], 0.03, 0xd0a83a);
  }
  return { pos: p.clone(), light: new THREE.Vector3(p.x, p.y + h * 0.5, p.z), r, h };
}
// 포문(진짜 개구): 테두리 4박스 + 안쪽 터널 4판(어둡게) + 검은 안판 + 위로 젖힌 덮개(+걸이 로프)
//   through=true: 벽에 실제 구멍이 있을 때(addBulwark ports[].through 가 자동으로 뚫음) — 터널이 안쪽 depth 까지 들어가고 안판이 그 끝에 놓인다.
//   through=false(기본): 벽이 막혀 있어도 되는 안전 모드 — 안판을 벽면에 붙이고 테두리를 바깥으로 두껍게(depth, 기본 0.12) 내밀어 오목함을 흉내낸다.
export function addGunport(bag, pos, side, {
  w = 0.7, h = 0.6, depth = null, through = false, lid = true, open = 1.15, thick = 0.16, frameW = 0.07,
  mat = SHIP_MAT.hullKorDark, frameMat = null, innerMat = SHIP_MAT.black, lidMat = null, rope = true, ropeMat = SHIP_MAT.rope, yaw = null,
} = {}) {
  const p = V3(pos);
  const ry = yaw ?? (typeof side === 'number' ? side : side === 'left' ? Math.PI / 2 : side === 'right' ? -Math.PI / 2 : side === 'stern' ? Math.PI : 0);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  // 로컬(lx: 접선, ly: 위, lz: 바깥) → 월드
  const P = (lx, ly, lz) => [p.x + cy * lx + sy * lz, p.y + ly, p.z - sy * lx + cy * lz];
  const fm = frameMat ?? mat, lm = lidMat ?? mat;
  const f = frameW;
  const dp = depth ?? (through ? thick + 0.35 : 0.12);
  // 터널 구간(로컬 z): through 면 [-dp, +0.03], 아니면 [0, +dp](바깥으로 내민 틀 안쪽)
  const zIn = through ? -dp : 0.005, zOut = through ? 0.03 : dp;
  const t = zOut - zIn, zc = (zIn + zOut) / 2;
  // 테두리(벽보다 튀어나옴)
  const ft = through ? thick + 0.06 : dp + 0.02, fz = through ? 0.01 : dp / 2 + 0.005;
  bag.add(_box, fm, P(0, h / 2 + f / 2, fz), [0, ry, 0], [w + f * 2, f, ft]);
  bag.add(_box, fm, P(0, -h / 2 - f / 2, fz), [0, ry, 0], [w + f * 2, f, ft]);
  bag.add(_box, fm, P(w / 2 + f / 2, 0, fz), [0, ry, 0], [f, h, ft]);
  bag.add(_box, fm, P(-w / 2 - f / 2, 0, fz), [0, ry, 0], [f, h, ft]);
  // 터널(안쪽 4판) — 정점색으로 어둡게(깊이 그늘; 아래판은 빛을 받으니 덜 어둡게)
  const shade = 0x5e5a55;
  bag.add(_box, mat, P(0, h / 2 - 0.015, zc), [0, ry, 0], [w, 0.03, t], shade);
  bag.add(_box, mat, P(0, -h / 2 + 0.015, zc), [0, ry, 0], [w, 0.03, t], 0x8a8680);
  bag.add(_box, mat, P(w / 2 - 0.015, 0, zc), [0, ry, 0], [0.03, h, t], shade);
  bag.add(_box, mat, P(-w / 2 + 0.015, 0, zc), [0, ry, 0], [0.03, h, t], shade);
  // 안쪽 검은 판
  bag.add(_box, innerMat, P(0, 0, zIn), [0, ry, 0], [w, h, 0.03]);
  // 덮개: 위 테두리에 경첩, open(rad) 만큼 바깥·위로 젖힘
  if (lid) {
    const hy = h / 2 + f, hz = zOut + 0.02;                        // 경첩 위치(로컬)
    const lh = h * 0.95;
    const c = [0, hy - (lh / 2) * Math.cos(open), hz + (lh / 2) * Math.sin(open)];
    bag.add(_box, lm, P(c[0], c[1], c[2]), [-open, ry, 0], [w + 0.04, lh, 0.05]);
    // 경첩 쇠 2개
    for (const s of [-1, 1]) bag.add(_box, SHIP_MAT.black, P(s * w * 0.3, hy + 0.01, hz), [0, ry, 0], [0.08, 0.04, 0.06]);
    // 걸이 로프: 덮개 아래끝(바깥으로 젖혀진 끝) → 위쪽 벽
    if (rope) {
      const tip = P(0, hy - lh * Math.cos(open), hz + lh * Math.sin(open));
      const anchor = P(0, hy + 0.55, 0.06);
      const [pp, rr, len] = between(tip, anchor);
      bag.add(_cyl6o, ropeMat, pp, rr, [0.014, len, 0.014]);
    }
  }
  return { pos: p.clone(), side, yaw: ry, inner: new THREE.Vector3(...P(0, 0, zIn)) };
}
// 줄사다리(래트라인): 슈라우드 2줄 + 가로 줄. from/to = 한 점(중심) 또는 두 점 [[a],[b]].
export function addRatlines(bag, from, to, { w = 1.4, wTop = 0.35, rungs = 10, r = 0.025, rungR = 0.014, mat = SHIP_MAT.rope, sag = 0.03 } = {}) {
  const pair = (v, width, other) => {
    if (Array.isArray(v) && v.length === 2 && (Array.isArray(v[0]) || v[0]?.isVector3)) return [V3(v[0]).clone(), V3(v[1]).clone()];
    const c = V3(v).clone(), o = V3(Array.isArray(other) && other.length === 2 && (Array.isArray(other[0]) || other[0]?.isVector3) ? other[0] : other);
    const dir = new THREE.Vector3().subVectors(o, c); dir.y = 0;
    let side;
    if (dir.lengthSq() < 1e-6) side = new THREE.Vector3(0, 0, 1);
    else side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    return [c.clone().addScaledVector(side, -width / 2), c.clone().addScaledVector(side, width / 2)];
  };
  const [A1, A2] = pair(from, w, to);
  const [B1, B2] = pair(to, wTop, from);
  for (const [a, b] of [[A1, B1], [A2, B2]]) { const [pp, rr, len] = between(a, b); bag.add(_cyl6o, mat, pp, rr, [r, len, r]); }
  for (let i = 1; i <= rungs; i++) {
    const f = i / (rungs + 1);
    const p1 = A1.clone().lerp(B1, f), p2 = A2.clone().lerp(B2, f);
    if (sag > 0) {
      const m = p1.clone().lerp(p2, 0.5); m.y -= sag;
      for (const [a, b] of [[p1, m], [m, p2]]) { const [pp, rr, len] = between(a, b); bag.add(_cyl6o, mat, pp, rr, [rungR, len + 0.01, rungR]); }
    } else { const [pp, rr, len] = between(p1, p2); bag.add(_cyl6o, mat, pp, rr, [rungR, len, rungR]); }
  }
  return { a: [A1, A2], b: [B1, B2] };
}
export function addBarrel(bag, pos, { r = 0.32, h = 0.8, mat = SHIP_MAT.hullKorDark, hoopMat = SHIP_MAT.black, lying = false, yaw = 0 } = {}) {
  const p = V3(pos);
  const rot = lying ? [Math.PI / 2, yaw, 0] : [0, yaw, 0];
  const c = lying ? [p.x, p.y + r, p.z] : [p.x, p.y + h / 2, p.z];
  const g = new THREE.CylinderGeometry(r * 0.88, r * 0.88, h, 10);
  bag.add(g, mat, c, rot, 1);
  const bulge = new THREE.CylinderGeometry(r, r * 0.9, h * 0.5, 10);
  bag.add(bulge, mat, [c[0], c[1] + (lying ? 0 : h * 0.13), c[2] + (lying ? -Math.cos(yaw) * h * 0.13 : 0)], rot, 1);
  const bulge2 = new THREE.CylinderGeometry(r * 0.9, r, h * 0.5, 10);
  bag.add(bulge2, mat, [c[0], c[1] - (lying ? 0 : h * 0.13), c[2] + (lying ? Math.cos(yaw) * h * 0.13 : 0)], rot, 1);
  g.dispose(); bulge.dispose(); bulge2.dispose();
  const hoop = new THREE.CylinderGeometry(r * 1.02, r * 1.02, 0.05, 10);
  for (const f of [-0.32, 0.32]) {
    const off = h * f;
    bag.add(hoop, hoopMat, lying ? [c[0], c[1], c[2] + off] : [c[0], c[1] + off, c[2]], rot, 1);
  }
  hoop.dispose();
}
export function addCrate(bag, pos, { w = 0.8, h = 0.6, d = 0.8, mat = SHIP_MAT.hullKorDark, yaw = 0, bandMat = SHIP_MAT.black } = {}) {
  const p = V3(pos);
  bag.add(_box, mat, [p.x, p.y + h / 2, p.z], [0, yaw, 0], [w, h, d]);
  bag.add(_box, bandMat, [p.x, p.y + h / 2, p.z], [0, yaw, 0], [w + 0.02, h * 0.12, d + 0.02]);
  bag.add(_box, bandMat, [p.x, p.y + h * 0.5, p.z], [0, yaw, 0], [w * 0.12, h + 0.02, d + 0.02]);
}
export function addShield(bag, pos, { r = 0.42, yaw = 0, color = 0x8a2a24, mat = SHIP_MAT.painted, boss = 0xd0a83a } = {}) {
  const p = V3(pos);
  const g = new THREE.CylinderGeometry(r, r, 0.05, 12);
  bag.add(g, mat, [p.x, p.y, p.z], [Math.PI / 2, yaw, 0], 1, color);
  bag.add(_sph, mat, [p.x + Math.cos(yaw) * 0.04, p.y, p.z - Math.sin(yaw) * 0.04], [0, 0, 0], [0.09, 0.09, 0.05], boss);
  g.dispose();
}
export function addDrum(bag, pos, { r = 0.5, h = 0.7, mat = SHIP_MAT.painted, standMat = SHIP_MAT.hullKorDark, yaw = 0 } = {}) {
  const p = V3(pos);
  const g = new THREE.CylinderGeometry(r, r, h, 12);
  bag.add(g, mat, [p.x, p.y + 0.55 + r, p.z], [Math.PI / 2, yaw, 0], 1, 0x9a3a2f);
  const skin = new THREE.CylinderGeometry(r * 0.9, r * 0.9, h + 0.03, 12);
  bag.add(skin, mat, [p.x, p.y + 0.55 + r, p.z], [Math.PI / 2, yaw, 0], 1, 0xd8c39a);
  g.dispose(); skin.dispose();
  // 받침대(X자)
  for (const s of [-1, 1]) bag.add(_box, standMat, [p.x + s * 0.4, p.y + 0.4, p.z], [0, 0, s * 0.35], [0.08, 0.9, 0.08]);
  bag.add(_box, standMat, [p.x, p.y + 0.06, p.z], [0, 0, 0], [1.1, 0.1, 0.5]);
}

// ───────────────────────── 지붕(팔작지붕 근사, 처마 곡선) ─────────────────────────
// w: x 폭, d: z 깊이(용마루 방향 = z), h: 높이, ridge: 용마루 길이 비율(0..1), over: 처마 내밈, curve: 처마 처짐(0..1), upturn: 추녀 들림
export function makeRoofGeometry({ w = 4, d = 4, h = 1.2, ridge = 0.35, over = 0.6, curve = 0.45, upturn = 0.22, segs = 6, tileScale = TEX_SCALE.tile } = {}) {
  const w2 = w / 2 + over, d2 = d / 2 + over, r2 = (d / 2) * ridge;
  const pos = [], uv = [], idx = [];
  const p = 1 + curve * 1.4;
  const yAt = (m, s, corner) => h * Math.pow(1 - m, p) + upturn * Math.pow(m, 3) * corner;
  // 면 4개: +x, -x 측면(사다리꼴), +z, -z 끝면(삼각)
  const face = (ridgeA, ridgeB, eaveA, eaveB, flip) => {
    const base = pos.length / 3;
    const slope = Math.hypot(w2, h);
    for (let i = 0; i <= segs; i++) {
      const s = i / segs;
      const rx = lerp(ridgeA[0], ridgeB[0], s), rz = lerp(ridgeA[1], ridgeB[1], s);
      const ex = lerp(eaveA[0], eaveB[0], s), ez = lerp(eaveA[1], eaveB[1], s);
      const corner = Math.pow(Math.abs(s - 0.5) * 2, 3); // 모서리 근처 들림
      for (let j = 0; j <= segs; j++) {
        const m = j / segs;
        pos.push(lerp(rx, ex, m), yAt(m, s, corner), lerp(rz, ez, m));
        uv.push(s * Math.hypot(eaveB[0] - eaveA[0], eaveB[1] - eaveA[1]) / tileScale.u, (1 - m) * slope / tileScale.v);
        if (i < segs && j < segs) {
          const a = base + i * (segs + 1) + j, b = a + segs + 1;
          if (flip) idx.push(a, b + 1, b, a, a + 1, b + 1); else idx.push(a, b, b + 1, a, b + 1, a + 1);
        }
      }
    }
  };
  face([0, -r2], [0, r2], [w2, -d2], [w2, d2], false);     // +x
  face([0, -r2], [0, r2], [-w2, -d2], [-w2, d2], true);    // -x
  face([0, r2], [0, r2], [-w2, d2], [w2, d2], false);      // +z (삼각)
  face([0, -r2], [0, -r2], [-w2, -d2], [w2, -d2], true);   // -z
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
export function addRoof(bag, { pos, w = 4, d = 4, h = 1.2, ridge = 0.35, over = 0.6, curve = 0.45, upturn = 0.22, tileMat = SHIP_MAT.tile, woodMat = SHIP_MAT.woodRed, ridgeMat = SHIP_MAT.black, thick = 0.12, eaveMat = null } = {}) {
  const p = V3(pos);
  const geo = makeRoofGeometry({ w, d, h, ridge, over, curve, upturn });
  bag.add(geo, tileMat, [p.x, p.y, p.z]);
  // 지붕 아랫면(서까래 판) — 살짝 아래 같은 형상 축소판(어두운 나무)
  const under = makeRoofGeometry({ w: w + over * 2 - 0.05, d: d + over * 2 - 0.05, h: h * 0.98, ridge, over: 0, curve, upturn, segs: 4 });
  // 법선 뒤집기(아래에서 보이도록)
  const ix = under.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
  under.computeVertexNormals();
  bag.add(under, eaveMat ?? woodMat, [p.x, p.y - thick, p.z]);
  geo.dispose(); under.dispose();
  // 용마루 + 양 끝 치미
  const r2 = (d / 2) * ridge;
  bag.add(_box, ridgeMat, [p.x, p.y + h + 0.06, p.z], [0, 0, 0], [0.34, 0.16, Math.max(0.4, r2 * 2 + 0.3)]);
  for (const s of [-1, 1]) bag.add(_box, ridgeMat, [p.x, p.y + h + 0.2, p.z + s * (r2 + 0.1)], [s * 0.4, 0, 0], [0.3, 0.3, 0.16]);
  // 처마 끝 평고대(가로 판) — 4변
  const w2 = w / 2 + over, d2 = d / 2 + over;
  bag.add(_box, woodMat, [p.x + w2, p.y - thick / 2, p.z], [0, 0, 0], [0.06, thick * 1.4, d2 * 2]);
  bag.add(_box, woodMat, [p.x - w2, p.y - thick / 2, p.z], [0, 0, 0], [0.06, thick * 1.4, d2 * 2]);
  bag.add(_box, woodMat, [p.x, p.y - thick / 2, p.z + d2], [0, 0, 0], [w2 * 2, thick * 1.4, 0.06]);
  bag.add(_box, woodMat, [p.x, p.y - thick / 2, p.z - d2], [0, 0, 0], [w2 * 2, thick * 1.4, 0.06]);
}

// ───────────────────────── 마무리(userData 규약) ─────────────────────────
export function finishShip(group, { type, deckY, cannonPoints = [], sails = [], flags = [], oars = [], cannons = [], smokePoint = null, length = 0, beam = 0 } = {}) {
  const box = new THREE.Box3().setFromObject(group);
  group.userData = {
    type, deckY, cannonPoints, sails, flags, oars, cannons, smokePoint,
    bounds: { length: length || (box.max.z - box.min.z), beam: beam || (box.max.x - box.min.x), height: box.max.y },
    // v1 호환
    sailPivots: sails.map((s) => s.pivot),
    flagMeshes: flags.map((f) => f.mesh),
  };
  return group;
}
