import * as THREE from 'three';
import { assets } from '../core/assets.js';
import { SHIP_SPECS } from './shipFactory.js';
import { animateShip } from './shipAnim.js';

const _fwd = new THREE.Vector3();
const _side = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

export class Ship {
  constructor(scene, ocean, type, opts = {}) {
    const spec = SHIP_SPECS[type];
    this.scene = scene;
    this.ocean = ocean;
    this.type = type;
    this.spec = spec;
    this.faction = opts.faction ?? 'joseon';
    this.name = opts.name ?? spec.label;

    this.group = assets.getShipMesh(type);
    this.group.userData.ship = this;
    // 규약(SPEC2): 모델 로컬 -X = 우현(right), +X = 좌현(left). 빌더가 라벨을 이 규약으로 직접 붙인다.
    scene.add(this.group);
    this.wind = new THREE.Vector3(0.6, 0, 0.8); // 세계 기준 바람(단위벡터×세기)

    this.pos = this.group.position;
    if (opts.x !== undefined) this.pos.x = opts.x;
    if (opts.z !== undefined) this.pos.z = opts.z;
    this.heading = opts.heading ?? 0;
    this.speed = 0;
    this.sailLevel = opts.sailLevel ?? 1;
    this._steer = 0;
    this.turnVel = 0;

    this.maxHp = opts.hp ?? spec.hp;
    this.hp = this.maxHp;
    this.dead = false;
    this.sinkT = 0;
    this.removed = false;

    this.cannons = {
      left: { count: spec.cannons.left, ready: 1 },
      right: { count: spec.cannons.right, ready: 1 },
      bow: { count: spec.cannons.bow, ready: 1 },
    };

    this.ai = null; // EnemyAI가 attach 시 설정
    this._rollPhase = Math.random() * Math.PI * 2;
    this._boostT = 0;
  }

  get forward() {
    return _fwd.set(Math.sin(this.heading), 0, Math.cos(this.heading));
  }

  side(sign) {
    // sign +1 = 우현(starboard). heading=0(전방 +Z)일 때 우현은 -X.
    return _side.set(-Math.cos(this.heading) * sign, 0, Math.sin(this.heading) * sign);
  }

  steer(v) {
    this._steer = THREE.MathUtils.clamp(v, -1, 1);
  }

  setSail(level) {
    this.sailLevel = THREE.MathUtils.clamp(level | 0, 0, 2);
  }

  boost(power = 1, seconds = 2) {
    this._boostT = Math.max(this._boostT, seconds * power);
  }

  applyDamage(n, worldPoint) {
    if (this.dead) return;
    this.hp -= n;
    this.lastHitPoint = worldPoint || null;
    if (this.hp <= 0) {
      this.hp = 0;
      this.dead = true;
      this.sinkT = 0;
    }
  }

  update(dt, t) {
    const spec = this.spec;

    if (this.dead) {
      // 침몰 연출: 가라앉으며 기울기
      this.sinkT += dt;
      this.pos.y -= dt * 1.4;
      this.group.rotation.x += dt * 0.06;
      this.group.rotation.z += dt * 0.045;
      this.speed = Math.max(0, this.speed - dt * 2);
      this.pos.addScaledVector(this.forward, this.speed * dt);
      animateShip(this, dt, t, this.wind);
      if (this.sinkT > 9 && !this.removed) {
        this.removed = true;
        this.scene.remove(this.group);
      }
      return;
    }
    animateShip(this, dt, t, this.wind);

    // 추진: 돛 단계별 목표 속도
    const boost = this._boostT > 0 ? 1.6 : 1;
    if (this._boostT > 0) this._boostT -= dt;
    const targetSpeed = (this.sailLevel / 2) * spec.maxSpeed * boost;
    const accel = targetSpeed > this.speed ? 0.55 : 1.1;
    this.speed += THREE.MathUtils.clamp(targetSpeed - this.speed, -accel * dt * spec.maxSpeed, accel * dt * spec.maxSpeed);

    // 조타: 속도가 있어야 회전(최소 조타력 30%)
    const steerEff = 0.3 + 0.7 * Math.min(1, this.speed / (spec.maxSpeed * 0.5));
    const targetTurn = this._steer * spec.turnRate * steerEff;
    this.turnVel += (targetTurn - this.turnVel) * Math.min(1, dt * 3);
    this.heading += this.turnVel * dt * -1; // D키(+1) → 우회전(heading 감소)

    this.pos.addScaledVector(this.forward, this.speed * dt);

    // 해류
    const cur = this.ocean.currentAt(this.pos.x, this.pos.z);
    this.pos.x += cur.x * dt;
    this.pos.z += cur.y * dt;

    // 부력/자세: 선수·선미·좌우 4점 샘플
    const f = this.forward.clone();
    const s = this.side(1).clone();
    const hl = spec.length * 0.38;
    const hb = spec.beam * 0.5;
    const hF = this.ocean.getHeightAt(this.pos.x + f.x * hl, this.pos.z + f.z * hl, t);
    const hB = this.ocean.getHeightAt(this.pos.x - f.x * hl, this.pos.z - f.z * hl, t);
    const hR = this.ocean.getHeightAt(this.pos.x + s.x * hb, this.pos.z + s.z * hb, t);
    const hL = this.ocean.getHeightAt(this.pos.x - s.x * hb, this.pos.z - s.z * hb, t);
    const targetY = (hF + hB + hR + hL) / 4;
    this.pos.y += (targetY - this.pos.y) * Math.min(1, dt * 4);

    const pitch = Math.atan2(hB - hF, hl * 2) * 0.8;
    const roll = Math.atan2(hL - hR, hb * 2) * 0.7 + Math.sin(t * 0.6 + this._rollPhase) * 0.012;
    const leanRoll = this.turnVel * 0.55; // 선회 시 기울기
    this.group.rotation.set(0, 0, 0);
    this.group.rotateOnWorldAxis(_up, this.heading);
    this.group.rotateX(pitch);
    this.group.rotateZ(roll + leanRoll);
  }
}
