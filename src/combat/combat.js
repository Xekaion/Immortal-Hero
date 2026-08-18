import * as THREE from 'three';

const G = 19.6;
const BALL_SPEED = 84;
const MAX_RANGE = 350;
const MAX_BALLS = 200;

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();

export class CombatSystem {
  constructor(scene, ocean, effects, audio) {
    this.scene = scene;
    this.ocean = ocean;
    this.effects = effects;
    this.audio = audio;
    this.onShipSunk = null;

    this._ships = [];
    this._pending = [];
    this._pairCd = new Map();
    this._nextId = 1;

    this._balls = [];
    for (let i = 0; i < MAX_BALLS; i++) {
      this._balls.push({ active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), shooter: null, age: 0, trail: 0 });
    }
    const geo = new THREE.SphereGeometry(0.36, 7, 6);
    const mat = new THREE.MeshStandardMaterial({ color: 0x23232a, roughness: 0.5, metalness: 0.4 });
    this._mesh = new THREE.InstancedMesh(geo, mat, MAX_BALLS);
    this._mesh.count = 0;
    this._mesh.frustumCulled = false;
    this._mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this._mesh);
    this._m4 = new THREE.Matrix4();
  }

  registerShip(ship) {
    if (!this._ships.includes(ship)) {
      if (ship._cid === undefined) ship._cid = this._nextId++;
      this._ships.push(ship);
    }
  }

  unregisterShip(ship) {
    const i = this._ships.indexOf(ship);
    if (i >= 0) this._ships.splice(i, 1);
  }

  get ships() {
    return this._ships.filter((s) => !s.dead);
  }

  canFire(ship, side) {
    if (!ship || ship.dead || !ship.cannons) return false;
    const c = ship.cannons[side];
    return !!c && c.count > 0 && c.ready >= 1;
  }

  _points(ship, side) {
    const pts = (ship.group.userData.cannonPoints || []).filter((p) => p.side === side);
    if (pts.length) return pts;
    const spec = ship.spec;
    const n = spec.cannons[side] || 0;
    const out = [];
    if (side === 'bow') {
      for (let i = 0; i < n; i++) out.push({ pos: new THREE.Vector3((i - (n - 1) / 2) * 1.5, 2.4, spec.length * 0.42), side });
      return out;
    }
    const sx = side === 'left' ? -1 : 1;
    const half = spec.length * 0.32;
    for (let i = 0; i < n; i++) {
      out.push({ pos: new THREE.Vector3(sx * spec.beam * 0.45, 2.2, n === 1 ? 0 : -half + (2 * half * i) / (n - 1)), side });
    }
    return out;
  }

  fireBroadside(ship, side, aimPoint) {
    if (!this.canFire(ship, side)) return false;
    const pts = this._points(ship, side);
    if (!pts.length) return false;
    ship.cannons[side].ready = 0;
    const aim = aimPoint ? aimPoint.clone() : null;
    for (const p of pts) {
      this._pending.push({ ship, local: p.pos.clone(), aim, side, delay: Math.random() * 0.15 });
    }
    return true;
  }

  fireBow(ship, aimPoint) {
    return this.fireBroadside(ship, 'bow', aimPoint);
  }

  _fireOne(shot) {
    const ship = shot.ship;
    if (ship.dead || ship.removed) return;
    const muzzle = _v1.copy(shot.local);
    ship.group.localToWorld(muzzle);

    let yaw, theta;
    if (shot.aim) {
      const dx = shot.aim.x - muzzle.x, dz = shot.aim.z - muzzle.z;
      const d = THREE.MathUtils.clamp(Math.hypot(dx, dz), 25, MAX_RANGE);
      yaw = Math.atan2(dx, dz) + (Math.random() - 0.5) * 0.05;
      theta = 0.5 * Math.asin(THREE.MathUtils.clamp((d * G) / (BALL_SPEED * BALL_SPEED), 0, 1));
      theta *= 1 + (Math.random() - 0.5) * 0.08;
    } else {
      const dir = shot.side === 'bow'
        ? _v2.set(Math.sin(ship.heading), 0, Math.cos(ship.heading))
        : ship.side(shot.side === 'right' ? 1 : -1);
      yaw = Math.atan2(dir.x, dir.z) + (Math.random() - 0.5) * 0.07;
      theta = 0.2 + (Math.random() - 0.5) * 0.06;
    }
    const v = BALL_SPEED * (1 + (Math.random() - 0.5) * 0.05);
    const vh = Math.cos(theta) * v;

    const ball = this._balls.find((b) => !b.active);
    if (ball) {
      ball.active = true;
      ball.age = 0;
      ball.trail = 0;
      ball.shooter = ship;
      ball.pos.copy(muzzle);
      ball.vel.set(
        Math.sin(yaw) * vh + Math.sin(ship.heading) * ship.speed * 0.5,
        Math.sin(theta) * v,
        Math.cos(yaw) * vh + Math.cos(ship.heading) * ship.speed * 0.5
      );
    }

    _v2.set(Math.sin(yaw), 0.25, Math.cos(yaw)).normalize();
    this.effects.cannonBlast(muzzle, _v2);
    if (ship.type === 'geobukseon' && shot.side === 'bow') this.effects.smokeTrail(muzzle);
    this.audio.play(ship.faction === 'joseon' ? 'cannon' : 'cannon_far', {
      volume: ship.faction === 'joseon' ? 0.65 : 0.45,
      pitch: 0.9 + Math.random() * 0.25,
      pos: muzzle.clone(),
    });
  }

  _ballHit(b) {
    const sh = b.shooter;
    for (const ship of this._ships) {
      if (ship === sh || ship.dead) continue;
      if (sh && ship.faction === sh.faction) continue;
      const spec = ship.spec;
      const dx = b.pos.x - ship.pos.x, dz = b.pos.z - ship.pos.z;
      const rr = spec.length * 0.75;
      if (dx * dx + dz * dz > rr * rr) continue;
      const dy = b.pos.y - ship.pos.y;
      if (dy < -2.5 || dy > 5.5) continue;
      const sin = Math.sin(ship.heading), cos = Math.cos(ship.heading);
      const lz = dx * sin + dz * cos;
      const lx = dx * cos - dz * sin;
      if (Math.abs(lz) > spec.length * 0.5 || Math.abs(lx) > spec.beam * 0.5 + 0.8) continue;

      ship.applyDamage(15 + Math.random() * 10, b.pos.clone());
      this.effects.hitWood(b.pos);
      this.audio.play('hit', { volume: 0.55, pitch: 0.9 + Math.random() * 0.25, pos: b.pos.clone() });
      if (ship.dead) this._sink(ship, sh);
      return true;
    }
    return false;
  }

  _collidePair(a, b) {
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
    const ra = a.spec.length * 0.45, rb = b.spec.length * 0.45;
    const rr = ra + rb;
    const d2 = dx * dx + dz * dz;
    if (d2 > rr * rr) return;
    const d = Math.sqrt(d2) || 0.001;
    const nx = dx / d, nz = dz / d;
    const ma = a.spec.length * a.spec.beam, mb = b.spec.length * b.spec.beam;
    const overlap = rr - d;
    const wa = mb / (ma + mb), wb = ma / (ma + mb);
    a.pos.x -= nx * overlap * wa; a.pos.z -= nz * overlap * wa;
    b.pos.x += nx * overlap * wb; b.pos.z += nz * overlap * wb;

    const avx = Math.sin(a.heading) * a.speed, avz = Math.cos(a.heading) * a.speed;
    const bvx = Math.sin(b.heading) * b.speed, bvz = Math.cos(b.heading) * b.speed;
    const closing = (avx - bvx) * nx + (avz - bvz) * nz;
    if (closing < 1.1) return;

    const key = a._cid < b._cid ? a._cid * 100000 + b._cid : b._cid * 100000 + a._cid;
    if (this._pairCd.has(key)) return;
    this._pairCd.set(key, 0.8);

    const cx = a.pos.x + nx * ra, cz = a.pos.z + nz * ra;
    _v1.set(cx, Math.max(a.pos.y, b.pos.y) + 1.5, cz);

    if (a.faction === b.faction) {
      a.speed *= 0.8; b.speed *= 0.8;
      if (closing > 2.5) this.audio.play('creak', { volume: 0.35, pos: _v1.clone() });
      return;
    }

    const fa = Math.sin(a.heading) * nx + Math.cos(a.heading) * nz;
    const fb = -(Math.sin(b.heading) * nx + Math.cos(b.heading) * nz);
    const ramA = !!a.spec.ram && a.speed > a.spec.maxSpeed * 0.9 && fa > 0.55;
    const ramB = !!b.spec.ram && b.speed > b.spec.maxSpeed * 0.9 && fb > 0.55;

    let dmgB = closing * 2.2 * Math.sqrt(ma / mb);
    let dmgA = closing * 2.2 * Math.sqrt(mb / ma);
    if (ramA) { dmgB *= 4; dmgA *= 0.12; }
    if (ramB) { dmgA *= 4; dmgB *= 0.12; }
    dmgA = Math.min(dmgA, 240);
    dmgB = Math.min(dmgB, 240);

    a.applyDamage(dmgA, _v1.clone());
    b.applyDamage(dmgB, _v1.clone());
    a.speed *= ramA ? 0.75 : 0.55;
    b.speed *= ramB ? 0.75 : 0.55;

    if (ramA || ramB) {
      this.audio.play('ram', { volume: 0.95, pos: _v1.clone() });
      for (let k = 0; k < 3; k++) {
        _v2.set(cx + (Math.random() - 0.5) * 4, 1.5 + Math.random() * 2.5, cz + (Math.random() - 0.5) * 4);
        this.effects.hitWood(_v2);
      }
      _v2.set(cx, 0.1, cz);
      this.effects.splash(_v2, 1.6);
    } else {
      this.effects.hitWood(_v1);
      this.audio.play('creak', { volume: 0.6, pos: _v1.clone() });
    }
    if (a.dead) this._sink(a, b);
    if (b.dead) this._sink(b, a);
  }

  ramCheck(ship, dt) {
    if (!ship || ship.dead) return;
    for (const other of this._ships) {
      if (other === ship || other.dead) continue;
      this._collidePair(ship, other);
    }
  }

  _sink(ship, killer) {
    if (ship._sunkHandled) return;
    ship._sunkHandled = true;
    _v1.set(ship.pos.x, ship.pos.y + 2, ship.pos.z);
    this.effects.explosion(_v1, Math.max(0.9, ship.spec.length / 24));
    _v1.y = 0.1;
    this.effects.splash(_v1, 2.2);
    if (ship.faction === 'joseon') this.audio.play('explosion', { volume: 0.75, pos: ship.pos.clone() });
    this.unregisterShip(ship);
    if (this.onShipSunk) this.onShipSunk(ship, killer || undefined);
  }

  update(dt, t) {
    // 재장전 (조선 6초, 왜 8초)
    for (const ship of this._ships) {
      if (ship.dead) continue;
      const rate = 1 / (ship.faction === 'joseon' ? 6 : 8);
      for (const key of ['left', 'right', 'bow']) {
        const c = ship.cannons[key];
        if (c && c.count > 0 && c.ready < 1) c.ready = Math.min(1, c.ready + dt * rate);
      }
    }

    // 시간차 포격
    if (this._pending.length) {
      const still = [];
      for (const s of this._pending) {
        s.delay -= dt;
        if (s.delay <= 0) this._fireOne(s);
        else still.push(s);
      }
      this._pending = still;
    }

    // 포탄 탄도/명중/착수
    let ci = 0;
    for (const b of this._balls) {
      if (!b.active) continue;
      b.age += dt;
      if (b.age > 7) { b.active = false; continue; }
      b.vel.y -= G * dt;
      b.pos.addScaledVector(b.vel, dt);
      if (this._ballHit(b)) { b.active = false; continue; }
      if (b.age > 0.25 && b.pos.y <= this.ocean.getHeightAt(b.pos.x, b.pos.z, t)) {
        _v1.set(b.pos.x, this.ocean.getHeightAt(b.pos.x, b.pos.z, t), b.pos.z);
        this.effects.splash(_v1, 1);
        this.audio.play('splash', { volume: 0.35, pitch: 0.85 + Math.random() * 0.3, pos: _v1.clone() });
        b.active = false;
        continue;
      }
      b.trail += dt;
      if (b.trail > 0.12 && b.age < 2.6) {
        b.trail = 0;
        if (this.effects.ballTrail) this.effects.ballTrail(b.pos);
      }
      this._m4.makeTranslation(b.pos.x, b.pos.y, b.pos.z);
      this._mesh.setMatrixAt(ci++, this._m4);
    }
    this._mesh.count = ci;
    this._mesh.instanceMatrix.needsUpdate = true;

    // 함선 충돌
    for (const [k, v] of this._pairCd) {
      const nv = v - dt;
      if (nv <= 0) this._pairCd.delete(k);
      else this._pairCd.set(k, nv);
    }
    const ships = this._ships.slice();
    for (let i = 0; i < ships.length; i++) {
      const a = ships[i];
      if (a.dead) continue;
      for (let j = i + 1; j < ships.length; j++) {
        const b = ships[j];
        if (b.dead) continue;
        this._collidePair(a, b);
      }
    }

    // 화재 발화 / 침몰 정리
    for (const ship of this._ships.slice()) {
      if (!ship.dead && ship.hp <= ship.maxHp * 0.3 && !ship._burning) {
        ship._burning = true;
        this.effects.fireOnShip(ship);
      }
      if (ship.dead && !ship._sunkHandled) this._sink(ship, null);
    }
  }
}
