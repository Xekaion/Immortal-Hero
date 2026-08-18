import * as THREE from 'three';

const PROFILES = new Set(['boarder', 'gunner', 'flagship', 'runner']);
const HYSTERESIS = 1.5;
const _SEP = { x: 0, z: 0 };

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export class EnemyAI {
  constructor(combat, ocean) {
    this.combat = combat;
    this.ocean = ocean;
    this.aggression = 0.7;
    this.brains = new Map();
  }

  setAggression(v) {
    this.aggression = THREE.MathUtils.clamp(v, 0, 1);
  }

  attach(ship, profile) {
    if (!PROFILES.has(profile)) profile = 'gunner';
    const brain = {
      ship,
      profile,
      state: profile === 'boarder' ? 'charge' : profile === 'runner' ? 'flee' : 'approach',
      stateT: HYSTERESIS,
      target: null,
      retargetT: Math.random() * 0.8,
      fireT: 1.5 + Math.random() * 3,
      orbitDir: Math.random() < 0.5 ? -1 : 1,
      orbitT: 7 + Math.random() * 9,
      phase: Math.random() * Math.PI * 2,
    };
    this.brains.set(ship, brain);
    ship.ai = brain;
  }

  detach(ship) {
    if (this.brains.delete(ship) && ship.ai) ship.ai = null;
  }

  update(dt, t, playerShip) {
    for (const [ship, brain] of this.brains) {
      if (ship.dead || ship.removed) {
        this.brains.delete(ship);
        if (ship.ai === brain) ship.ai = null;
        continue;
      }
      brain.stateT += dt;
      brain.retargetT -= dt;
      if (brain.retargetT <= 0 || !brain.target || brain.target.dead) {
        brain.target = this._pickTarget(brain, playerShip);
        brain.retargetT = 1.1 + Math.random() * 0.9;
      }
      if (!brain.target) {
        ship.setSail(1);
        ship.steer(0);
        continue;
      }
      if (brain.profile === 'flagship' && ship.hp < ship.maxHp * 0.32) {
        brain.profile = 'runner';
        this._setState(brain, 'flee', true);
      }
      switch (brain.profile) {
        case 'boarder': this._boarder(brain, dt); break;
        case 'gunner': this._gunner(brain, dt, 165 + (1 - this.aggression) * 70, false); break;
        case 'flagship': this._gunner(brain, dt, 300 - this.aggression * 40, true); break;
        case 'runner': this._runner(brain, dt, t); break;
      }
    }
  }

  _setState(brain, s, force) {
    if (brain.state === s) return;
    if (!force && brain.stateT < HYSTERESIS) return;
    brain.state = s;
    brain.stateT = 0;
  }

  _pickTarget(brain, playerShip) {
    const my = brain.ship;
    let best = null, bs = Infinity;
    for (const s of this.combat.ships) {
      if (s.faction === my.faction || s.dead) continue;
      let d = s.pos.distanceTo(my.pos);
      // 왜군 등선육박: 대장선(플레이어)을 우선 노린다
      if (my.faction === 'wae' && s === playerShip && !s.dead) {
        d *= brain.profile === 'boarder' ? 0.45 : 0.8;
      }
      if (d < bs) { bs = d; best = s; }
    }
    return best;
  }

  _steerDir(ship, dx, dz) {
    const desired = Math.atan2(dx, dz);
    const diff = wrapAngle(desired - ship.heading);
    ship.steer(THREE.MathUtils.clamp(-diff * 2.2, -1, 1));
    return diff;
  }

  _sep(ship) {
    _SEP.x = 0; _SEP.z = 0;
    for (const s of this.combat.ships) {
      if (s === ship || s.faction !== ship.faction) continue;
      const dx = ship.pos.x - s.pos.x, dz = ship.pos.z - s.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 6400 || d2 < 1e-4) continue; // 80m
      const d = Math.sqrt(d2);
      const w = (1 - d / 80) / d;
      _SEP.x += dx * w;
      _SEP.z += dz * w;
    }
    return _SEP;
  }

  _boarder(brain, dt) {
    const ship = brain.ship, tgt = brain.target;
    const dx = tgt.pos.x - ship.pos.x, dz = tgt.pos.z - ship.pos.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    if (brain.state === 'charge' && dist < 95) this._setState(brain, 'press');
    else if (brain.state === 'press' && dist > 140) this._setState(brain, 'charge');

    let ax, az;
    if (brain.state === 'charge') {
      const lead = Math.min(dist / Math.max(3, ship.speed + 1), 4) * 0.8;
      ax = tgt.pos.x + Math.sin(tgt.heading) * tgt.speed * lead - ship.pos.x;
      az = tgt.pos.z + Math.cos(tgt.heading) * tgt.speed * lead - ship.pos.z;
    } else {
      ax = dx; az = dz;
    }
    const sep = this._sep(ship);
    const sw = dist < 60 ? 18 : 55; // 육박 직전엔 분리 조향 약화
    this._steerDir(ship, ax + sep.x * sw, az + sep.z * sw);
    ship.setSail(2);
    this._tryFire(brain, dt, dist < 170, false);
  }

  _gunner(brain, dt, prefer, precise) {
    const ship = brain.ship, tgt = brain.target;
    const dx = tgt.pos.x - ship.pos.x, dz = tgt.pos.z - ship.pos.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    if (brain.state === 'approach' && dist < prefer + 25) this._setState(brain, 'broadside');
    else if (brain.state === 'broadside' && dist > prefer + 130) this._setState(brain, 'approach');

    brain.orbitT -= dt;
    if (brain.orbitT <= 0) {
      brain.orbitDir *= -1;
      brain.orbitT = 8 + Math.random() * 9;
    }

    let ax, az, sail;
    if (brain.state === 'approach') {
      const lead = Math.min(dist / 40, 5);
      ax = tgt.pos.x + Math.sin(tgt.heading) * tgt.speed * lead - ship.pos.x;
      az = tgt.pos.z + Math.cos(tgt.heading) * tgt.speed * lead - ship.pos.z;
      sail = 2;
    } else {
      // 궤도 유지: 접선 + 반경 보정 → 현측이 자연히 표적을 향한다
      const ux = dx / dist, uz = dz / dist;
      const radial = THREE.MathUtils.clamp((dist - prefer) / 80, -1, 1);
      ax = uz * brain.orbitDir + ux * radial;
      az = -ux * brain.orbitDir + uz * radial;
      sail = Math.abs(dist - prefer) > 95 ? 2 : 1;
    }
    const sep = this._sep(ship);
    this._steerDir(ship, ax + sep.x * 55, az + sep.z * 55);
    ship.setSail(sail);
    this._tryFire(brain, dt, true, precise);
  }

  _runner(brain, dt, t) {
    const ship = brain.ship, tgt = brain.target;
    let ax = ship.pos.x - tgt.pos.x, az = ship.pos.z - tgt.pos.z;
    const d = Math.hypot(ax, az) || 1;
    ax /= d; az /= d;
    const wob = Math.sin(t * 0.45 + brain.phase) * 0.35;
    const c = Math.cos(wob), s = Math.sin(wob);
    const rx = ax * c - az * s, rz = ax * s + az * c;
    const sep = this._sep(ship);
    this._steerDir(ship, rx + sep.x * 40, rz + sep.z * 40);
    ship.setSail(2);
    this._tryFire(brain, dt, d < 220, false); // 도주 중 응사
  }

  _tryFire(brain, dt, allowed, precise) {
    brain.fireT -= dt;
    if (brain.fireT > 0 || !allowed) return;
    const ship = brain.ship, tgt = brain.target;
    const dx = tgt.pos.x - ship.pos.x, dz = tgt.pos.z - ship.pos.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    if (dist > 330) { brain.fireT = 0.5; return; }

    const sin = Math.sin(ship.heading), cos = Math.cos(ship.heading);
    // side(1)=우현과의 내적 (ship.side 규약: heading=0일 때 우현=-X)
    const sideDot = (dz * sin - dx * cos) / dist;
    const fwdDot = (dx * sin + dz * cos) / dist;
    const aggr = this.aggression;
    const cool = THREE.MathUtils.lerp(8, 2.6, aggr);
    const tof = dist / 84;
    const err = (precise ? 0.35 : 1) * (1.05 - aggr) * dist * 0.12;
    const aim = new THREE.Vector3(
      tgt.pos.x + Math.sin(tgt.heading) * tgt.speed * tof * 0.9 + (Math.random() - 0.5) * err,
      0,
      tgt.pos.z + Math.cos(tgt.heading) * tgt.speed * tof * 0.9 + (Math.random() - 0.5) * err
    );

    if (Math.abs(sideDot) > 0.7) {
      const side = sideDot > 0 ? 'right' : 'left';
      if (this.combat.canFire(ship, side) && this.combat.fireBroadside(ship, side, aim)) {
        brain.fireT = cool * (0.8 + Math.random() * 0.5);
        return;
      }
    }
    if (fwdDot > 0.93 && dist < 260 && this.combat.canFire(ship, 'bow') && this.combat.fireBow(ship, aim)) {
      brain.fireT = cool * 0.55;
      return;
    }
    brain.fireT = 0.3 + Math.random() * 0.35;
  }
}
