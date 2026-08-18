// 함선 팩토리 — SHIP_SPECS(게임 수치, SPEC v1 계약) + buildShipMesh(type) 디스패치.
// 실제 조형은 joseon.js(판옥선·거북선) / wae.js(세키부네·아타케부네·고바야), 공통 헬퍼는 hull.js, 재질은 materials.js.
import { SHIP_MAT, ensureShipTextures } from './materials.js';
import { buildPanokseon, buildGeobukseon } from './joseon.js';
import { buildSekibune, buildAtakebune, buildKobaya } from './wae.js';

export const SHIP_SPECS = {
  panokseon:  { length: 32, beam: 9,  maxSpeed: 6,  turnRate: 0.28, hp: 400, cannons: { left: 6, right: 6, bow: 2 }, label: '판옥선' },
  geobukseon: { length: 26, beam: 9,  maxSpeed: 5.5,turnRate: 0.30, hp: 550, cannons: { left: 6, right: 6, bow: 1 }, label: '거북선', ram: true },
  sekibune:   { length: 20, beam: 5,  maxSpeed: 7,  turnRate: 0.40, hp: 120, cannons: { left: 1, right: 1, bow: 0 }, label: '세키부네' },
  atakebune:  { length: 30, beam: 8,  maxSpeed: 5,  turnRate: 0.22, hp: 320, cannons: { left: 3, right: 3, bow: 1 }, label: '아타케부네' },
  kobaya:     { length: 12, beam: 3,  maxSpeed: 8.5,turnRate: 0.55, hp: 50,  cannons: { left: 0, right: 0, bow: 0 }, label: '고바야' },
};

const BUILDERS = {
  panokseon: buildPanokseon,
  geobukseon: buildGeobukseon,
  sekibune: buildSekibune,
  atakebune: buildAtakebune,
  kobaya: buildKobaya,
};

// 개발용 계약 검사: 포문 수/방향(우현 = -X), userData 필드. 위반 시 console.warn (게임은 계속 진행)
function checkContract(group, type) {
  const spec = SHIP_SPECS[type];
  const u = group.userData || {};
  const pts = u.cannonPoints || [];
  const n = { left: 0, right: 0, bow: 0 };
  const bad = [];
  for (const p of pts) {
    n[p.side] = (n[p.side] || 0) + 1;
    if (p.side === 'right' && p.pos.x > -0.01) bad.push(`right 포 x=${p.pos.x.toFixed(2)} (우현은 -X)`);
    if (p.side === 'left' && p.pos.x < 0.01) bad.push(`left 포 x=${p.pos.x.toFixed(2)} (좌현은 +X)`);
    if (p.side === 'bow' && p.pos.z < 0) bad.push(`bow 포 z=${p.pos.z.toFixed(2)} (함수는 +Z)`);
  }
  for (const k of ['left', 'right', 'bow']) if (n[k] !== spec.cannons[k]) bad.push(`${k} 포 ${n[k]} ≠ ${spec.cannons[k]}`);
  for (const k of ['sails', 'flags', 'oars', 'cannonPoints', 'bounds']) if (!u[k]) bad.push(`userData.${k} 없음`);
  if (u.deckY === undefined) bad.push('userData.deckY 없음');
  if (bad.length) console.warn(`[shipFactory] ${type} 계약 위반:`, bad.join('; '));
}

export function buildShipMesh(type) {
  const build = BUILDERS[type];
  if (!build) throw new Error(`알 수 없는 함선 종류: ${type}`);
  ensureShipTextures();
  const group = build(SHIP_SPECS[type]);
  group.name = `ship_${type}`;
  checkContract(group, type);
  return group;
}

export { SHIP_MAT };

/*
자체 검증(브라우저 콘솔):
for (const t of Object.keys(SHIP_SPECS)) {
  const g = buildShipMesh(t);
  const c = SHIP_SPECS[t].cannons;
  const n = g.userData.cannonPoints.length;
  console.assert(n === c.left + c.right + c.bow, t, '포문 수 불일치', n);
  console.assert(g.userData.sails && g.userData.flags && g.userData.oars && g.userData.deckY !== undefined, t, 'userData 규약');
}
*/
