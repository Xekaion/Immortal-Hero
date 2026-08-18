// shipAnim.js — 함선 애니메이션 (SPEC2 A절 "애니메이션")
// animateShip(ship, dt, t, wind) 를 ship.js 가 매 프레임 호출한다.
//   ship: { group, sailLevel(0~2), speed, dead, sinkT, heading, spec, _boostT }   wind: 세계 기준 Vector3(방향×세기, 세기 1 ≈ 보통 바람)
//   group.userData 규약(hull.js 상단 문서): sails[{mesh,rest,w,h,kind,pivot}], flags[{mesh,rest,dir,pivot,kind,w,h}],
//                                          oars[{pivot,side,phase,index}], cannons[{pivot,side,recoil?}]
//
// ■ 돛: 로컬 바람(heading 기준) → 배부름 계수 k(rest 의 z 부풀림에 곱함) + 잔물결 + 활대(pivot) 미세 요(yaw).
//        한선 돛(junk)은 살대(battens)가 천을 붙잡고 있으므로 전체 배부름은 작게, 대신 살대 사이 판마다 부풀림. 사각돛(square)은 크게 배부름.
//        접기: sailLevel 0 → pivot.scale.y 0.16 (+ junk 는 pivot 하강: 활대가 하활 위로 내려와 천이 겹침) / 1 → 0.62 / 2 → 1.0. 부드럽게 lerp.
//        rest 는 addSail 이 구운 원본(약한 정적 부풀림 포함) 이므로 z = restZ·k + 변위 로 재계산한다(x,y 는 rest 그대로).
// ■ 깃발: 'flag' 는 깃대(x=0) 고정·자유변 x=dir·w 로 갈수록 진폭 커지는 진행파 + 약풍 시 처짐, pivot y 회전으로 바람 방향(겉보기 바람) 정렬.
//        'nobori' 는 위·깃대변 고정, 아래·바깥으로 갈수록 펄럭임 + 바람에 밀리는 기울기. 가로대가 bag 에 구워져 있으므로 요는 ±0.4rad 로 제한.
// ■ 노: 움직이는 중이면 젓기 사이클([느릴수록 긴 멈춤] → 물속에서 선미 쪽으로 당김 → 들어올려 앞으로 복귀). 규약: sign = side==='left'?1:-1,
//        pivot.rotation.y = sign·sweep(양수 = 노 끝이 선미 쪽), pivot.rotation.z = sign·lift(양수 = 들어올림). pivot 자식 참조 금지(InstancedMesh 가 그림).
//        cadence 는 speed/maxSpeed 비례(0.28~0.73/s, 가속 ×1.35). sailLevel 0 으로 정지 중이거나 멈추면 노를 물 밖으로 들어 올린 채 대기, 침몰 시 힘없이 늘어짐.
// ■ 포 반동: cannons[k].pivot 이 있고 combat 이 cannons[k].recoil = 1 로 세팅하면 안쪽(포구 반대)으로 밀렸다가 복귀. (선택 — pivot 없으면 skip)
// ■ 손상(3라운드): damage = 1 - ship.hp/ship.maxHp 를 스무딩(S.dmg, 약 2.5초)해 단계별로 반영.
//        · damage > 0.35 "찢김"(tear = sm(0.35,0.8)): 돛 자유변(한선 = 살대 사이 양옆, 사각돛 = 아랫단)이 정점별 난수만큼 아래로 처지고 안쪽으로 오므라들며
//          너덜거리고(고주파 펄럭임 ↑), 돛에 포탄 구멍이 뚫린다(초기화 때 planHoles 로 뽑아 둔 격자 셀의 삼각형을 퇴화 인덱스로 지움 — 구멍 수는
//          0.35/0.5/0.65 단계마다 1개씩(HOLE_TH), 테두리 정점은 면내 난수 이동으로 비정형 + 헐겁게 펄럭·처짐). 깃발 자유변도 너덜거림.
//        · damage > 0.65 "낙범"(drop = sm(0.65,0.9)): 돛 하나(seed 로 선택, S.dropIdx)가 힘없이 내려온다 — 활대 한쪽 끝은 걸린 채 다른 끝이 떨어져
//          기울고(pivot z 회전 + 고정 끝 위치 보정), pivot 이 조금 내려오며 y 스케일이 줄어 천이 구겨지고 바람을 못 받는다(배부름 0.3, 저주파 처짐 주름).
//          깃발은 반쯤 처지고(깃대에 매달린 채 늘어짐: x 오므라듦 + 깃대에서 먼 천일수록 아래로) 펄럭임 약해짐. 노 일부(drag>0.68)는 힘없이 끌림.
//        · dead: 모든 돛이 축 늘어지고(slack=deadK, 무풍) 깃발이 완전히 처짐, 노는 물에 끌린 채 정지(선미 쪽으로 쓸리고 물속으로 잠김, 아주 느린 흔들림).
//        · 모든 전환은 damp(0.9~1.2/s)로 2~3초에 걸쳐 진행. hp/maxHp 가 없으면 damage 0. hp 가 회복되면 역방향으로 되돌아간다(구멍도 닫힘).
// ■ 성능: 정점 갱신은 돛/깃발 천만. 함선당 예산 600 정점을 넘으면 깃발을 짝/홀 프레임으로 나눠 갱신. 노/포는 Object3D 변환만.
//        손상 항은 정점당 곱셈 몇 개(사전 계산된 fray/loose 가중 배열)뿐이고, 구멍 인덱스는 단계가 바뀔 때만 다시 쓴다.
//        rest 길이가 position 배열과 다르거나 mesh/pivot 이 없으면 그 항목은 안전하게 skip.
import * as THREE from 'three';

const clamp = THREE.MathUtils.clamp;
const sat = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sm = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
const TAU = Math.PI * 2;
function lerpAngle(a, b, k) {
  let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
  return a + d * k;
}
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

const VERT_BUDGET = 600;      // 함선당 프레임 정점 갱신 예산
const SAIL_SCALE = [0.16, 0.62, 1.0]; // sailLevel 0/1/2 → pivot.scale.y
const HOLE_TH = [0.35, 0.5, 0.65];    // 돛 구멍이 하나씩 열리는 손상 단계

// 포탄 구멍 계획: 격자 돛(cols×rows 정점, PlaneGeometry 인덱스)에서 서로 떨어진 셀 묶음 3개를 미리 뽑는다.
//   반환 { cells: [[cellIdx,...] ×3], rim: [Float32Array(n) ×3] (구멍 테두리 정점 가중), idx0: 원본 인덱스 사본 } / 격자가 아니면 null
//   셀 c = iy·(cols-1)+ix, 인덱스 오프셋 c·6 (a,b,d, b,c,d — three PlaneGeometry 순서). 구멍은 6개 인덱스를 첫 정점으로 퇴화시켜 지운다.
//   pw: 정점별 판 내 위치 가중(한선 돛 — 살대 행이면 0) → 테두리 정점이 살대에 붙어 있으면 덜 헐겁게.
function planHoles(e, seed, pw) {
  const cols = e.cols, rows = e.rows, idx = e.geo.index;
  if (!idx || cols < 5 || rows < 5) return null;
  const cw = cols - 1, ch = rows - 1;
  if (idx.count !== cw * ch * 6) return null;
  const cells = [], rim = [];
  const taken = new Set();
  const cellOk = (ix, iy) => ix >= 1 && ix <= cw - 2 && iy >= 1 && iy <= ch - 2 && !taken.has(iy * cw + ix);
  for (let hIdx = 0; hIdx < 3 && cells.length < 3; hIdx++) {
    let placed = null;
    for (let tries = 0; tries < 12 && !placed; tries++) {
      const r1 = hash(seed * 13.1 + hIdx * 7.7 + tries * 1.91), r2 = hash(seed * 29.3 + hIdx * 3.1 + tries * 2.37);
      const ix = 1 + Math.floor(r1 * (cw - 2)), iy = 1 + Math.floor(r2 * (ch - 2));
      if (!cellOk(ix, iy)) continue;
      // 이웃 셀과 최소 1칸 간격(구멍끼리 붙지 않게)
      let near = false;
      for (const c of taken) { const cx = c % cw, cy = (c - cx) / cw; if (Math.abs(cx - ix) <= 1 && Math.abs(cy - iy) <= 1) { near = true; break; } }
      if (near) continue;
      const group = [iy * cw + ix];
      // 두 번째 구멍은 2셀(찢어진 긴 구멍), 나머지는 1셀
      if (hIdx === 1) {
        const dx = hash(seed * 5.5 + hIdx) < 0.5 ? 1 : 0, dy = 1 - dx;
        if (cellOk(ix + dx, iy + dy)) group.push((iy + dy) * cw + ix + dx);
      }
      placed = group;
    }
    if (!placed) break;
    for (const c of placed) taken.add(c);
    cells.push(placed);
    // 테두리 정점(희소 목록): 구멍 셀의 4정점 가중 1.0 + 면내 난수 이동(구멍이 너덜너덜한 비정형이 되도록, 살짝 바깥으로 벌어짐),
    //   그 8이웃 정점 0.35 + 작은 이동. 살대 행 정점(pw=0)은 y 이동을 거의 안 한다(살대에 붙어 있음)
    const cellW = e.w / cw, cellH = e.h / ch;
    const ent = new Map();   // vi → {w,dx,dy}
    let gx = 0, gy = 0;
    for (const c of placed) { gx += (c % cw) + 0.5; gy += (c - (c % cw)) / cw + 0.5; }
    gx /= placed.length; gy /= placed.length;   // 구멍 중심(셀 좌표)
    for (const c of placed) {
      const cx = c % cw, cy = (c - cx) / cw;
      for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 2; dx++) {
        const vx = cx + dx, vy = cy + dy;
        if (vx < 1 || vx >= cols - 1 || vy < 1 || vy >= rows - 1) continue;   // 돛 외곽 정점은 건드리지 않음
        const own = dx >= 0 && dx <= 1 && dy >= 0 && dy <= 1;
        const vi = vy * cols + vx;
        const pk = pw ? 0.3 + 0.7 * pw[vi] : 1;
        const k = (own ? 1 : 0.35) * pk;
        const r1 = hash(seed * 3.3 + vi * 0.517 + 1.1) - 0.5, r2 = hash(seed * 7.9 + vi * 0.371 + 2.2) - 0.5;
        // 바깥 방향(중심에서 정점으로) 단위 벡터 — 격자 행(vy)은 아래로 갈수록 커지므로 y 성분은 gy - vy
        let ox = vx - gx, oy = gy - vy; const ol = Math.hypot(ox, oy) || 1; ox /= ol; oy /= ol;
        const amp = own ? 0.34 : 0.12, out = own ? 0.12 : 0.04;
        const mx = (r1 * amp + ox * out) * cellW;
        const my = (r2 * amp + oy * out) * cellH * pk;
        const prev = ent.get(vi);
        if (!prev || k > prev.w) ent.set(vi, { w: k, dx: mx, dy: my });
      }
    }
    rim.push([...ent.entries()].map(([vi, o]) => ({ vi, w: o.w, dx: o.dx, dy: o.dy })));
  }
  if (!cells.length) return null;
  return { cells, rim, idx0: idx.array.slice() };
}
// 구멍 on 개수 적용: 인덱스를 원본에서 다시 쓰고 활성 셀을 퇴화, loose 가중·테두리 면내 이동 재계산(단계가 바뀔 때만 호출)
function applyHoles(e, on) {
  const H = e.holes, idx = e.geo.index, arr = idx.array;
  arr.set(H.idx0);
  const loose = e.loose, hdx = e.hdx, hdy = e.hdy;
  loose.fill(0); hdx.fill(0); hdy.fill(0);
  for (let hIdx = 0; hIdx < on; hIdx++) {
    for (const c of H.cells[hIdx]) { const o = c * 6, a = H.idx0[o]; for (let k = 1; k < 6; k++) arr[o + k] = a; }
    for (const r of H.rim[hIdx]) if (r.w > loose[r.vi]) { loose[r.vi] = r.w; hdx[r.vi] = r.dx; hdy[r.vi] = r.dy; }
  }
  idx.needsUpdate = true;
  e.holeOn = on;
}

// 함선의 현재 손상도(0~1). hp/maxHp 없으면 0, dead 면 1
function damageOf(ship) {
  if (ship?.dead) return 1;
  const mh = ship?.maxHp;
  if (!(mh > 0)) return 0;
  return sat(1 - (ship.hp ?? mh) / mh);
}

// ───────────────────────── 상태 초기화(함선당 1회) ─────────────────────────
function initState(ship, u) {
  const dmg0 = damageOf(ship);
  const S = {
    seed: hash((ship?.spec?.length ?? 20) * 3.7 + Math.random() * 97),
    frame: 0,
    open: clamp(ship?.sailLevel ?? 2, 0, 2),   // 부드럽게 따라가는 돛 단계
    lwx: 0, lwz: 1, str: 1,                     // 스무딩된 로컬(겉보기) 바람
    dmg: dmg0,                                  // 스무딩된 손상도
    tear: sm(0.35, 0.8, dmg0),                  // 찢김 강도(0.35~0.8)
    drop: sm(0.65, 0.9, dmg0),                  // 낙범 강도(0.65~0.9)
    deadK: ship?.dead ? 1 : 0,                  // 사망 후 늘어짐(2~3초 램프)
    ph1: 0, ph2: 0, ph3: 0,                     // 돛 잔물결/찢김 위상 누산기(주파수를 매끄럽게 바꾸기 위해 t 대신 누산)
    sails: [], flags: [], oars: null, cannons: [],
    splitFlags: false, sailVerts: 0, flagVerts: 0,
  };
  // 돛
  for (const s of u.sails ?? []) {
    const e = clothEntry(s); if (!e) continue;
    const n = e.n, w = s.w || 1, h = s.h || 1;
    const si = S.sails.length;
    e.w = w; e.h = h; e.kind = s.kind === 'square' ? 'square' : 'junk';
    e.py0 = s.pivot.position.y; e.px0 = s.pivot.position.x; e.yaw0 = s.pivot.rotation.y; e.rz0 = s.pivot.rotation.z; e.yaw = 0; e.sy = 1;
    e.slack = 0;                                                        // 0 = 팽팽 / 1 = 힘없이 늘어짐(낙범·사망)
    e.tiltSign = hash(S.seed * 41 + si * 5.3) < 0.5 ? 1 : -1;           // 낙범 시 어느 쪽 활대 끝이 떨어지나
    e.u = new Float32Array(n); e.v = new Float32Array(n); e.panel = new Float32Array(n); e.foot = new Float32Array(n); e.edge = new Float32Array(n);
    e.fray = new Float32Array(n); e.rnd = new Float32Array(n);          // 찢김: 자유변 너덜거림 가중 / 정점별 난수 위상
    e.loose = new Float32Array(n); e.hdx = new Float32Array(n); e.hdy = new Float32Array(n);   // 포탄 구멍 테두리 헐거움·면내 이동(applyHoles 가 채움)
    const pwArr = e.kind === 'junk' ? new Float32Array(n) : null;       // 판 내 위치 가중(planHoles 용, 초기화 후 버림)
    // 살대(battens) y 위치: 활대 메시(sailSpars)에서 y 군집 검출 → 실패하면 등간격 6판
    let battenYs = null;
    if (e.kind === 'junk') battenYs = detectBattens(s.pivot, h);
    for (let i = 0; i < n; i++) {
      const x = e.rest[i * 3], y = e.rest[i * 3 + 1];
      const uu = sat(x / w + 0.5), vv = sat(-y / h);
      e.u[i] = uu; e.v[i] = vv;
      // 판(살대 사이) 내 위치 → sin(π·pv)
      let pw = 0;
      if (e.kind === 'junk') {
        if (battenYs) {
          let y0 = 0, y1 = -h;
          for (let b = 0; b < battenYs.length - 1; b++) if (y <= battenYs[b] + 1e-3 && y >= battenYs[b + 1] - 1e-3) { y0 = battenYs[b]; y1 = battenYs[b + 1]; break; }
          const pv = y0 === y1 ? 0 : sat((y0 - y) / (y0 - y1));
          pw = Math.sin(Math.PI * pv);
        } else pw = Math.sin(Math.PI * ((vv * 6) % 1));
        pwArr[i] = pw;
      }
      const su = Math.sin(Math.PI * uu);
      e.panel[i] = pw * (0.4 + 0.6 * su);                                  // 판 부풀림 가중(가로 중앙이 큼)
      e.foot[i] = e.kind === 'square' ? vv * vv * (0.45 + 0.55 * su) : 0;  // 사각돛 아랫단 날림 가중
      // 가장자리 가중(잔물결이 가장자리·아랫단에서 큼)
      const ex = 1 - su;
      e.edge[i] = e.kind === 'square' ? 0.25 + 0.45 * ex + 0.6 * vv * vv : 0.35 + 0.65 * ex * (0.4 + 0.6 * vv);
      // 찢김 가중: 한선 돛은 살대 사이 판의 양옆(활대·하활 행은 0), 사각돛은 아랫단(+양옆 약간). 정점별 난수로 들쭉날쭉
      const rn = hash(S.seed * 91 + si * 13.7 + i * 0.731);
      e.rnd[i] = rn;
      const jag = 0.35 + 0.65 * hash(rn * 53 + i * 1.13);
      const lowfreq = 0.55 + 0.45 * Math.sin(uu * 11.3 + vv * 7.1 + S.seed * 20 + si);
      if (e.kind === 'junk') e.fray[i] = Math.pow(ex, 1.6) * (0.25 + 0.75 * pw) * jag * lowfreq;
      else e.fray[i] = (vv * vv * vv * (0.5 + 0.5 * jag) + 0.5 * ex * ex * (0.3 + 0.7 * vv) * jag) * lowfreq;
    }
    // 포탄 구멍: 격자 돛이고 인덱스가 있으면 셀 3개를 미리 뽑아 둔다(활성화는 손상 단계별)
    e.holes = null; e.holeOn = 0;
    if (e.cols && e.geo.index) e.holes = planHoles(e, S.seed * 7 + si * 3.3, pwArr);
    // 손상 상태로 생성된 함선(중간 합류 등)은 구멍을 즉시 반영
    if (e.holes) { const on0 = Math.min(HOLE_TH.filter((th) => dmg0 > th).length, e.holes.cells.length); if (on0) applyHoles(e, on0); }
    // 배부름·손상 처짐으로 커지는 바운딩 구 미리 확장(컬링 오류 방지)
    growBounds(e.mesh, Math.max(w * 0.3, h * 0.2));
    S.sails.push(e); S.sailVerts += n;
  }
  S.dropIdx = S.sails.length ? Math.floor(hash(S.seed * 3.3 + 0.7) * S.sails.length) % S.sails.length : -1;  // 낙범 돛(seed 선택)
  // 깃발
  for (const f of u.flags ?? []) {
    const e = clothEntry(f); if (!e) continue;
    const n = e.n, w = f.w || 1, h = f.h || 1;
    e.w = w; e.h = h; e.kind = f.kind === 'nobori' ? 'nobori' : 'flag';
    e.dir = f.dir === -1 ? -1 : 1;
    e.yaw0 = f.pivot.rotation.y; e.yaw = null; e.seed = hash(S.seed * 31 + S.flags.length * 7.3) * TAU;
    e.ph = e.seed;                                                    // 진행파 위상 누산기
    e.f = new Float32Array(n); e.g = new Float32Array(n); e.env = new Float32Array(n); e.env2 = new Float32Array(n);
    e.fray = new Float32Array(n); e.rnd = new Float32Array(n);        // 찢김: 자유변 너덜거림 가중 / 정점별 난수 위상
    e.droop = Math.max(0.55 * S.drop, S.deadK);                       // 스무딩된 손상 처짐(0~1)
    for (let i = 0; i < n; i++) {
      const x = e.rest[i * 3], y = e.rest[i * 3 + 1];
      let f, g;
      e.rnd[i] = hash(S.seed * 47 + S.flags.length * 5.9 + i * 0.617);
      if (e.kind === 'nobori') { f = sat(-y / h); g = sat(Math.abs(x) / w); e.env[i] = Math.pow(f, 1.2) * (0.35 + 0.65 * g); e.env2[i] = Math.pow(f, 1.5) * (0.3 + 0.7 * g); }
      else { f = sat(Math.abs(x) / w); g = sat(y / h + 0.5); e.env[i] = Math.pow(f, 1.3) * (1 + 0.3 * (g - 0.5)); e.env2[i] = f * f; }
      e.f[i] = f; e.g[i] = g;
      const jag = 0.3 + 0.7 * hash(S.seed * 77 + S.flags.length * 9.1 + i * 0.913);
      // flag: 자유변(f→1) 특히 위·아래 모서리, nobori: 아랫단(f→1) 바깥쪽(g→1)
      e.fray[i] = e.kind === 'nobori' ? Math.pow(f, 4) * (0.4 + 0.6 * g) * jag : Math.pow(f, 3) * (0.5 + 0.5 * Math.abs(2 * g - 1)) * jag;
    }
    growBounds(e.mesh, Math.max(w, h) * 0.9);   // 손상 처짐(자유변이 w 만큼 아래로)까지 포함
    S.flags.push(e); S.flagVerts += n;
  }
  S.splitFlags = (S.sailVerts + S.flagVerts > VERT_BUDGET || S.flags.length > 4) && S.flags.length > 1; // 예산 초과/깃발 많음 → 짝·홀 프레임 분할(30Hz)
  // 노
  const oars = (u.oars ?? []).filter((o) => o && o.pivot && o.pivot.isObject3D);
  if (oars.length) {
    S.oars = {
      list: oars.map((o, i) => ({
        pivot: o.pivot, sign: o.side === 'left' ? 1 : -1,
        phase: (o.phase ?? 0) * 0.35 + (hash(S.seed * 17 + i * 3.1) - 0.5) * 0.07,
        amp: 0.9 + 0.2 * hash(S.seed * 23 + i * 1.7),
        drag: hash(S.seed * 29 + i * 2.3),                       // 사망 시 물에 끌리는 정도의 개체차
        ry0: o.pivot.rotation.y, rz0: o.pivot.rotation.z,
      })),
      cyc: hash(S.seed * 5) , blend: 0, idleLift: 0.32, rate: 0, wob: hash(S.seed * 11) * TAU,
    };
  }
  // 포(반동) — pivot 있는 항목만
  for (const c of u.cannons ?? []) {
    if (!c || !c.pivot || !c.pivot.isObject3D) continue;
    const dir = c.dir?.isVector3 ? c.dir.clone().normalize() : new THREE.Vector3(c.side === 'left' ? -1 : c.side === 'right' ? 1 : 0, 0, c.side === 'bow' ? -1 : 0);
    S.cannons.push({ src: c, pivot: c.pivot, dir, rest: c.pivot.position.clone(), tt: -1 });
  }
  return S;
}

// 천 항목 검증: mesh/geometry/rest 길이 일치. 실패하면 null
function clothEntry(s) {
  const mesh = s?.mesh, geo = mesh?.geometry, pos = geo?.attributes?.position, rest = s?.rest, pivot = s?.pivot;
  if (!mesh || !pos || !rest || !pivot || !pivot.isObject3D) return null;
  if (rest.length !== pos.array.length || pos.itemSize !== 3) return null;
  // PlaneGeometry 격자면 빠른 법선 계산(중앙차분) 사용, 아니면 computeVertexNormals
  const pr = geo.parameters;
  const cols = (pr?.widthSegments ?? 0) + 1, rows = (pr?.heightSegments ?? 0) + 1;
  const grid = pr && cols > 1 && rows > 1 && cols * rows === pos.count && !!geo.attributes.normal;
  return { mesh, geo, pos, rest, pivot, n: pos.count, cols: grid ? cols : 0, rows: grid ? rows : 0 };
}
// 격자 천 법선: 이웃 정점 중앙차분 외적(+x 방향 × +y 방향 = +z). computeVertexNormals 보다 수 배 빠르다.
function clothNormals(e) {
  if (!e.cols) { e.geo.computeVertexNormals(); return; }
  const P = e.pos.array, N = e.geo.attributes.normal.array, cols = e.cols, rows = e.rows;
  for (let iy = 0; iy < rows; iy++) {
    const ya = iy > 0 ? iy - 1 : iy, yb = iy < rows - 1 ? iy + 1 : iy;   // ya = 위(y 큼), yb = 아래
    for (let ix = 0; ix < cols; ix++) {
      const xa = ix > 0 ? ix - 1 : ix, xb = ix < cols - 1 ? ix + 1 : ix;
      const i0 = (iy * cols + xa) * 3, i1 = (iy * cols + xb) * 3, j0 = (yb * cols + ix) * 3, j1 = (ya * cols + ix) * 3;
      const ax = P[i1] - P[i0], ay = P[i1 + 1] - P[i0 + 1], az = P[i1 + 2] - P[i0 + 2];   // +x 방향
      const bx = P[j1] - P[j0], by = P[j1 + 1] - P[j0 + 1], bz = P[j1 + 2] - P[j0 + 2];   // +y 방향
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const l = Math.hypot(nx, ny, nz) || 1;
      const o = (iy * cols + ix) * 3;
      N[o] = nx / l; N[o + 1] = ny / l; N[o + 2] = nz / l;
    }
  }
  e.geo.attributes.normal.needsUpdate = true;
}
function growBounds(mesh, r) {
  const g = mesh.geometry;
  if (!g.boundingSphere) g.computeBoundingSphere();
  if (g.boundingSphere) g.boundingSphere.radius += r;
  if (g.boundingBox) g.boundingBox.expandByScalar(r);
}
// 활대 메시(sailSpars)의 정점 y 를 군집화해 살대 y 목록(내림차순, 활대 0 → 하활 -h) 반환
function detectBattens(pivot, h) {
  const spars = pivot.children?.find((c) => c.name === 'sailSpars' && c.geometry?.attributes?.position);
  if (!spars) return null;
  const p = spars.geometry.attributes.position;
  const ys = [];
  for (let i = 0; i < p.count; i += 3) ys.push(p.getY(i));
  ys.sort((a, b) => b - a);
  const out = [];
  let sum = 0, cnt = 0, last = Infinity;
  for (const y of ys) {
    if (cnt && last - y > 0.2) { out.push(sum / cnt); sum = 0; cnt = 0; }
    sum += y; cnt++; last = y;
  }
  if (cnt) out.push(sum / cnt);
  if (out.length < 3 || out.length > 12) return null;
  // 양끝은 정확히 0, -h 로 맞춤
  out[0] = Math.max(out[0], 0); out[out.length - 1] = Math.min(out[out.length - 1], -h);
  return out;
}

// ───────────────────────── 메인 ─────────────────────────
export function animateShip(ship, dt, t, wind) {
  const group = ship?.group;
  if (!group) return;
  const u = group.userData;
  if (!u) return;
  const S = u._anim ?? (u._anim = initState(ship, u));
  dt = clamp(dt || 0, 0, 0.1);
  t = t || 0;
  S.frame++;

  // 로컬(겉보기) 바람: 세계 바람을 heading 으로 회전 + 전진 속도만큼 선미 방향 성분 추가
  const hd = ship.heading ?? 0, ch = Math.cos(hd), sh = Math.sin(hd);
  const wx = wind?.x ?? 0, wz = wind?.z ?? 0;
  const speed = ship.speed ?? 0;
  const dead = !!ship.dead;
  const sinkF = dead ? sat((ship.sinkT ?? 0) / 6) : 0;
  let lwx = wx * ch - wz * sh;
  let lwz = wx * sh + wz * ch - speed * 0.06;
  const kill = 1 - sinkF * 0.85; // 침몰하면 바람 영향 약해짐(천이 축 늘어짐)
  lwx *= kill; lwz *= kill;
  S.lwx = damp(S.lwx, lwx, 4, dt); S.lwz = damp(S.lwz, lwz, 4, dt);
  S.str = Math.hypot(S.lwx, S.lwz);

  // 돛 단계 스무딩(올리기/내리기 수 초)
  const targetOpen = dead ? Math.min(S.open, 2) : clamp(ship.sailLevel ?? 2, 0, 2);
  S.open = damp(S.open, targetOpen, 1.4, dt);

  // 손상도 스무딩(약 2.5초) → 단계 계수. dead 는 별도 램프(deadK)로 모든 천을 늘어뜨린다
  S.dmg = damp(S.dmg, damageOf(ship), 1.2, dt);
  S.tear = sm(0.35, 0.8, S.dmg);
  S.drop = sm(0.65, 0.9, S.dmg);
  S.deadK = damp(S.deadK, dead ? 1 : 0, 0.9, dt);
  // 위상 누산(주파수가 바람 세기에 따라 매끄럽게 변하도록 t 대신 누산)
  const s1 = sat(S.str);
  S.ph1 += dt * (3.2 + 2.5 * s1); S.ph2 += dt * (5.1 + 3 * s1); S.ph3 += dt * (9 + 6 * s1);

  if (S.sails.length) animSails(S, t, dt);
  if (S.flags.length) animFlags(S, t, dt);
  if (S.oars) animOars(S, ship, dt, dead, sinkF, t);
  if (S.cannons.length) animCannons(S, dt);
}

// ───────────────────────── 돛 ─────────────────────────
function animSails(S, t, dt) {
  const str = S.str, sn = str > 1e-4 ? 1 / str : 0;
  const nz = S.lwz * sn, nx = S.lwx * sn;         // 바람 방향(단위)
  const tail = clamp(S.lwz, -1.2, 1.5);            // +: 뒤바람(선미→선수)
  const cross = clamp(S.lwx, -1.2, 1.2);
  const levelF = sat(S.open / 2);
  const gust = 1 + 0.12 * Math.sin(t * 0.7 + S.seed * 9) + 0.06 * Math.sin(t * 1.9 + S.seed * 3); // 돌풍 맥동
  const tear = S.tear, deadK = S.deadK;
  let holeN = 0; for (const th of HOLE_TH) if (S.dmg > th) holeN++;      // 열린 구멍 수(스무딩된 손상도 기준)
  const flutK = (0.55 + 0.45 * sat(str));                                 // 찢긴 천 펄럭임(무풍이어도 조금)
  for (let si = 0; si < S.sails.length; si++) {
    const e = S.sails[si];
    const { pos, rest, n, w, h, pivot } = e;
    // 낙범(seed 로 고른 돛 하나) / 사망: slack = 늘어짐(바람 못 받음)
    const drop = si === S.dropIdx ? S.drop : 0;
    const slack = Math.max(drop, deadK);
    e.slack = slack;
    // 접기/펼치기: pivot y 스케일 (+ junk 는 하강). 낙범·사망이면 천이 구겨져 y 가 더 줄어든다
    const o = S.open;
    let sy = o < 1 ? THREE.MathUtils.lerp(SAIL_SCALE[0], SAIL_SCALE[1], sm(0, 1, o)) : THREE.MathUtils.lerp(SAIL_SCALE[1], SAIL_SCALE[2], sm(1, 2, o));
    sy *= 1 - 0.22 * drop - 0.16 * deadK * (1 - drop);
    e.sy = sy;
    pivot.scale.y = sy;
    // 낙범 기울기: 활대가 걸린 쪽 끝 근처(x0 = 끝에서 1/4 지점)를 축으로 다른 끝이 떨어진다 → z 회전 + 축점이 제자리에 있도록 위치 보정
    //   (끝점 고정보다 떨어지는 끝의 하강이 작아 갑판·누각 관통이 덜하고, 걸린 끝은 살짝 들린다)
    const th = 0.34 * drop, a = -e.tiltSign * th, x0 = -e.tiltSign * w * 0.25;
    pivot.rotation.z = e.rz0 + a;
    pivot.position.x = e.px0 + x0 * (1 - Math.cos(a));
    let py = e.kind === 'junk' ? e.py0 - h * (1 - sy) : e.py0;
    py -= x0 * Math.sin(a) + h * 0.03 * drop;
    pivot.position.y = py;
    const foldK = sm(0.15, 0.85, sy);            // 접힌 천은 부풀지 않는다
    // 활대 요(바람 쪽으로 살짝 돌아감) — 리깅이 구워져 있어 ±0.2rad 제한. 늘어진 돛은 정렬 안 함
    const yawT = clamp(Math.atan2(nx, Math.abs(nz) + 0.35) * 0.45, -0.2, 0.2) * sat(str) * levelF * (1 - slack);
    e.yaw = damp(e.yaw, yawT, 1.5, dt);
    pivot.rotation.y = e.yaw0 + e.yaw + (0.01 + 0.02 * slack) * Math.sin(t * (0.9 - 0.4 * slack) + si);
    // 배부름 계수
    const drive = 0.35 + 0.65 * levelF;
    let k;
    if (e.kind === 'square') k = 1 + 1.15 * tail * drive * gust;       // 사각돛: 크게 배부름(뒤바람 1 → 2.15)
    else k = 1 + 0.65 * tail * drive * gust;                            // 한선 돛: 살대가 잡아 전체 배부름은 작게(뒤바람 1 → 1.65)
    k = k * foldK + (1 - foldK) * 0.15;
    k = k * (1 - slack) + 0.3 * slack;                                    // 늘어진 천: 배부름 거의 없음
    const panelAmp = e.kind === 'junk' ? w * 0.06 * sat(Math.max(0, tail) * 1.2) * drive * gust * foldK * (1 - slack) : 0;
    // 사각돛 아랫단(자유): 뒤바람에 앞으로 크게 날린다
    const footAmp = e.kind === 'square' ? w * 0.13 * sat(tail) * drive * gust * foldK * (1 - slack) : 0;
    const luff = sat(-tail * 1.5);                                       // 맞바람 → 펄럭임 커짐
    const rippleAmp = w * (0.006 + 0.012 * sat(str)) * (1 + 1.6 * luff) * (0.4 + 0.6 * levelF) * foldK * (1 + 0.8 * tear) * (1 - 0.6 * slack);
    const skew = 0.35 * cross * (1 - slack);                              // 옆바람 → 배부름 정점이 바람 아래쪽으로 이동
    // 늘어짐: 중력에 처진 큰 저주파 주름(z) + 판/아랫단 처짐(y)
    const sagAmp = w * 0.06 * slack * foldK, sagY = h * 0.04 * slack;
    // 찢김: 자유변·구멍 테두리 정점이 아래로 처지고(y) 고주파로 펄럭인다(z)
    const tearY = h * 0.09 * tear, tearZ = w * 0.04 * tear * flutK * (1 - 0.5 * slack);
    const tearX = e.kind === 'junk' ? w * 0.05 * tear : w * 0.02 * tear;   // 찢긴 옆단이 살대 끝에서 떨어져 안쪽으로 오므라듦
    const ph1 = S.ph1 + si * 1.7, ph2 = S.ph2 + si * 0.9, ph3 = S.ph3 + si * 2.3;
    if (e.holes) { const on = Math.min(holeN, e.holes.cells.length); if (on !== e.holeOn) applyHoles(e, on); }
    const arr = pos.array, U = e.u, V = e.v, P = e.panel, F = e.foot, E = e.edge, FR = e.fray, LO = e.loose, RN = e.rnd, HDX = e.hdx, HDY = e.hdy;
    const anyTear = tear > 0.002, anySlack = slack > 0.002, anyHole = e.holeOn > 0;
    for (let i = 0; i < n; i++) {
      const j = i * 3;
      const uu = U[i], vv = V[i];
      let x = rest[j], y = rest[j + 1];
      let z = rest[j + 2] * k * (1 + skew * (2 * uu - 1));
      z += panelAmp * P[i] + footAmp * F[i];
      z += rippleAmp * E[i] * (Math.sin(uu * 7.3 + vv * 2.6 + ph1) + 0.55 * Math.sin(uu * 3.1 - vv * 5.4 + ph2));
      if (anySlack) {
        z += sagAmp * (0.4 + 0.6 * E[i]) * Math.sin(uu * 4.7 + vv * 3.3 + ph1 * 0.35 + si);
        y -= sagY * (P[i] + F[i] + 0.5 * E[i] * vv);
      }
      if (anyHole && LO[i] > 0) { x += HDX[i]; y += HDY[i]; }   // 구멍 테두리 비정형(면내 이동)
      if (anyTear) {
        const fr = FR[i], tw = fr + 0.9 * LO[i];
        if (tw > 0.001) {
          const rn = RN[i];
          x += tearX * fr * (1 - 2 * uu) * (0.5 + 0.5 * rn);
          y -= tearY * tw * (0.6 + 0.4 * rn);
          z += tearZ * tw * Math.sin(ph3 * (0.8 + 0.7 * rn) + rn * TAU);
        }
      }
      arr[j] = x;
      arr[j + 1] = y;
      arr[j + 2] = z;
    }
    pos.needsUpdate = true;
    clothNormals(e);
  }
}

// ───────────────────────── 깃발 ─────────────────────────
function animFlags(S, t, dt) {
  const str = S.str, s1 = sat(str);
  const nx = str > 1e-4 ? S.lwx / str : 0, nz = str > 1e-4 ? S.lwz / str : 1;
  const half = S.splitFlags ? (S.frame & 1) : -1;
  // 손상 처짐: 낙범 단계에서 반쯤(0.55), 사망이면 완전히. 찢김은 자유변 너덜거림
  const droopT = Math.max(0.55 * S.drop, S.deadK), tear = S.tear;
  const flutK = 0.55 + 0.45 * s1;
  for (let fi = 0; fi < S.flags.length; fi++) {
    const e = S.flags[fi];
    e.droop = damp(e.droop, droopT, 1.2, dt);
    const dr = e.droop, live = 1 - dr;                 // live: 바람에 반응하는 정도
    // 요 정렬(플래그는 완전 정렬, 노보리는 제한) — 갱신 프레임과 무관하게 매 프레임 회전만은 스무딩. 늘어진 깃발은 느리게 따라감
    let yawT = Math.atan2(-e.dir * nz, e.dir * nx);
    if (e.kind === 'nobori') yawT = clamp(yawT, -0.4, 0.4);
    if (e.yaw === null) e.yaw = str > 0.05 ? yawT : 0;
    else if (str > 0.05) e.yaw = lerpAngle(e.yaw, yawT, 1 - Math.exp(-(1.5 + 2.5 * s1) * (0.25 + 0.75 * live) * dt));
    const wob = (0.05 + 0.04 * s1) * (0.3 + 0.7 * live) * Math.sin(t * (1.3 + s1 * live) + e.seed) * (e.kind === 'nobori' ? 0.5 : 1);
    e.pivot.rotation.y = e.yaw0 + e.yaw + wob;
    // 진행파 위상 누산(주파수가 바람·처짐에 따라 매끄럽게 변함) — 분할 프레임에도 누산은 매 프레임
    const om = (e.kind === 'flag' ? 5 + 9 * s1 : (4 + 7 * s1) * 0.9) * (0.35 + 0.65 * live);
    e.ph -= dt * om;
    if (half >= 0 && (fi & 1) !== half) continue;   // 예산 초과 시 짝/홀 프레임 분할

    const { pos, rest, n, w, h } = e;
    const arr = pos.array;
    const FR = e.fray, RN = e.rnd, anyTear = tear > 0.002;
    const ph3 = S.ph3 + fi * 1.9;
    if (e.kind === 'flag') {
      // 처짐 모델: 약풍 처짐 = 자유변이 h 기준 f² 로 내려옴 / 손상 처짐(dr) = 깃대에 매달려 늘어짐(깃대에서 x 만큼 떨어진 천이 그만큼 아래로, x 는 깃대 쪽으로 오므라듦)
      const A = w * (0.05 + 0.10 * s1) * (1 - 0.65 * dr);
      const droopW = 0.6 * Math.pow(1 - s1, 1.6) * (1 - dr);
      const ph0 = e.ph;
      const shrink = 0.09 * s1 * live, hangX = 1 - 0.68 * dr, dhW = droopW * h, dhD = 0.85 * dr * w, ry = 0.025 * w * (1 - 0.5 * dr);
      const tearY = h * 0.09 * tear, tearZ = w * 0.045 * tear * flutK * (1 - 0.5 * dr);
      const Fa = e.f, G = e.g, ENV = e.env, F2 = e.env2;
      for (let i = 0; i < n; i++) {
        const j = i * 3, f = Fa[i], g = G[i];
        const ph = f * 7.5 + ph0 + g * 0.6;
        const wave = Math.sin(ph) + 0.4 * Math.sin(2.1 * ph + 1.3 + g * 1.8) + 0.15 * f * Math.sin(3.7 * ph + g * 0.9);
        let y = rest[j + 1] - dhW * F2[i] - dhD * f * (0.85 + 0.15 * g) + ry * f * Math.sin(ph * 0.7 + g * 2.0 + 0.5);
        let z = A * ENV[i] * wave + dr * w * 0.04 * f * Math.sin(g * 6.3 + f * 4.1 + e.seed);   // 늘어진 천의 정적 주름
        if (anyTear) { const tw = FR[i]; if (tw > 0.001) { const rn = RN[i]; y -= tearY * tw * (0.6 + 0.4 * rn); z += tearZ * tw * Math.sin(ph3 * (0.8 + 0.7 * rn) + rn * TAU); } }
        arr[j] = rest[j] * (1 - shrink * f) * hangX;
        arr[j + 1] = y;
        arr[j + 2] = z;
      }
    } else {
      // 노보리: 위·깃대변 고정. 아래로 진행하는 파 + 바람에 밀리는 기울기. 늘어지면 기울기 사라지고 잔주름만
      const A = h * (0.035 + 0.06 * s1) * (1 - 0.5 * dr);
      const ph0 = e.ph;
      const lean = clamp(S.lwz, -1, 1) * 0.22 * h * live;      // 로컬 z 바람이 면을 민다(면 법선 ≈ z)
      const away = e.dir * S.lwx;                              // + 면 바깥쪽으로 펴짐, - 깃대 쪽으로 오므라듦
      const shrink = 0.35 * sat(-away) * live + 0.12 * dr;
      const ry = 0.02 * h;
      const tearY = h * 0.05 * tear, tearZ = h * 0.03 * tear * flutK * (1 - 0.5 * dr);
      const Fa = e.f, G = e.g, ENV = e.env, L2 = e.env2;
      for (let i = 0; i < n; i++) {
        const j = i * 3, f = Fa[i], g = G[i], env = ENV[i];
        const ph = f * 6.9 + ph0 + g * 1.2;
        const wave = Math.sin(ph) + 0.4 * Math.sin(2 * ph + g * 2 + 0.7);
        let y = rest[j + 1] + ry * env * Math.sin(ph * 0.8 + 1.1);
        let z = A * env * wave + lean * L2[i];
        if (anyTear) { const tw = FR[i]; if (tw > 0.001) { const rn = RN[i]; y -= tearY * tw * (0.6 + 0.4 * rn); z += tearZ * tw * Math.sin(ph3 * (0.8 + 0.7 * rn) + rn * TAU); } }
        arr[j] = rest[j] * (1 - shrink * f * g);
        arr[j + 1] = y;
        arr[j + 2] = z;
      }
    }
    pos.needsUpdate = true;
    clothNormals(e);
  }
}

// ───────────────────────── 노 ─────────────────────────
// 노 젓기: 스트로크 = [멈춤(캐치 전, 날을 물 위에 들고 대기 — 느릴수록 김)] → 물속 당김(선수→선미) → 들어 올려 앞으로 복귀.
//   cadence 는 speed/maxSpeed 에 비례(0.28~0.73 스트로크/s, 가속(boost) 시 ×1.35)하고 damp 로 매끄럽게 변한다.
//   젓는 조건: 살아 있고 움직이는 중(speed>0.05)이며 돛 명령이 있거나(sailLevel>0) 아직 꽤 빠르거나(>0.5) 가속 중. sailLevel 0 으로 정지 중이면 노를 들고 쉰다.
//   대기: 물 밖으로 들어 올림(0.32rad). 사망(deadK): 선미 쪽으로 쓸린 채 물에 잠겨 아주 느리게 흔들림. 낙범 단계(drop)에서는 노 일부(drag>0.68)가 힘없이 끌린다.
function animOars(S, ship, dt, dead, sinkF, t) {
  const O = S.oars;
  const speed = ship.speed ?? 0;
  const maxSpeed = ship.spec?.maxSpeed ?? 6;
  const lvl = ship.sailLevel ?? 2, boostOn = (ship._boostT ?? 0) > 0;
  const rowing = !dead && speed > 0.05 && (lvl > 0 || speed > 0.5 || boostOn);
  O.blend = damp(O.blend, rowing ? 1 : 0, rowing ? 1.6 : 1.1, dt);
  const sr = sat(speed / maxSpeed);
  const freqT = rowing ? (0.28 + 0.45 * sr) * (boostOn ? 1.35 : 1) : 0.3;   // 스트로크/초
  O.rate = O.rate > 0 ? damp(O.rate, freqT, 2.5, dt) : freqT;
  if (O.blend > 0.001) O.cyc = (O.cyc + dt * O.rate) % 1;
  const hold = boostOn ? 0 : 0.22 * Math.pow(1 - sr, 1.5);              // 느릴 때 캐치 전 멈춤 비율
  const A = 0.34 * (0.9 + 0.1 * sr) + (boostOn ? 0.04 : 0), L = 0.26;    // 스윕/들기 진폭(rad)
  const HOLD_LIFT = 0.08;                                                // 멈춤 자세: 날이 물 바로 위
  const idleLift = 0.32, idleSweep = 0;
  const B = O.blend, sB = B * B * (3 - 2 * B);
  const deadK = S.deadK, drop = S.drop;
  const wobT = t * 0.7 + O.wob;
  for (let i = 0; i < O.list.length; i++) {
    const o = O.list[i];
    let c = O.cyc + o.phase; c -= Math.floor(c);
    let sweep, lift;
    if (c < hold) {                    // 캐치 전 멈춤(노 들고 대기)
      sweep = -A; lift = HOLD_LIFT;
    } else {
      const cc = (c - hold) / (1 - hold);
      if (cc < 0.52) {                 // 물속 당김(선수→선미), 날 살짝 잠김
        const s = cc / 0.52, e = s * s * (3 - 2 * s);
        sweep = -A + 2 * A * e;
        lift = HOLD_LIFT * (1 - e) - 0.04 * Math.sin(Math.PI * s);
      } else {                         // 들어 올려 앞으로 복귀(끝에서 멈춤 자세로)
        const s = (cc - 0.52) / 0.48, e = s * s * (3 - 2 * s);
        sweep = A - 2 * A * e;
        lift = L * Math.pow(Math.sin(Math.PI * s), 0.75) + HOLD_LIFT * e;
      }
    }
    let sw = idleSweep + (sweep * o.amp - idleSweep) * sB;
    let lf = idleLift + (lift * o.amp - idleLift) * sB;
    // 힘없이 끌림(사망 전체 / 낙범 단계 일부 노): 선미 쪽으로 쓸리고 물속으로, 아주 느린 흔들림. 침몰이 진행될수록 더 잠김
    const limp = Math.max(deadK, o.drag > 0.68 ? drop : 0);
    if (limp > 0.001) {
      const dSweep = 0.22 + 0.2 * o.drag + 0.1 * sinkF + 0.03 * Math.sin(wobT + i * 1.3);
      const dLift = -0.1 - 0.08 * o.drag - 0.06 * sinkF + 0.02 * Math.sin(wobT * 1.3 + i * 0.7);
      sw += (dSweep - sw) * limp;
      lf += (dLift - lf) * limp;
    }
    o.pivot.rotation.y = o.ry0 + o.sign * sw;
    o.pivot.rotation.z = o.rz0 + o.sign * lf;
  }
}

// ───────────────────────── 포 반동 ─────────────────────────
function animCannons(S, dt) {
  for (const c of S.cannons) {
    if (c.src.recoil > 0) { c.tt = 0; c.src.recoil = 0; }
    if (c.tt < 0) continue;
    c.tt += dt;
    const T = c.tt;
    let d;
    if (T < 0.08) d = T / 0.08;
    else if (T < 1.0) { const s = (T - 0.08) / 0.92; d = 1 - (s * s * (3 - 2 * s)); }
    else { d = 0; c.tt = -1; }
    c.pivot.position.copy(c.rest).addScaledVector(c.dir, d * 0.45);
  }
}
