import * as THREE from 'three';
import { input } from '../core/input.js';
import { Ocean } from '../world/ocean.js';
import { Environment } from '../world/environment.js';
import { Ship } from '../ships/ship.js';
import { CombatSystem } from '../combat/combat.js';
import { Effects } from '../combat/effects.js';
import { EnemyAI } from '../combat/enemyAI.js';
import { audio } from '../audio/audio.js';

const MAX_CONCURRENT_ENEMIES = 14;

export class Battle {
  constructor(renderer, mission, hud, postfx = null) {
    this.renderer = renderer;
    this.mission = mission;
    this.hud = hud;
    this.postfx = postfx;
    this.state = 'running'; // 'running' | 'victory' | 'defeat'
    this.stats = { sunk: 0, time: 0 };

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.5, 6000);
    this.camMode = 'chase'; // 'chase' | 'tactical'
    this.camShake = 0;
    this.introT = 0; // 시네마틱 인트로(대사 중 카메라 선회)

    const env = mission.environment;
    this.ocean = new Ocean(this.scene, { stormLevel: env.stormLevel ?? 0 });
    this.environment = new Environment(this.scene, renderer);
    this.environment.setPreset(env.preset ?? 'day');
    if (env.islands?.length) this.environment.addIslands(env.islands);
    if (env.current) this.ocean.setCurrent(env.current.x, env.current.z);
    this.ocean.setIslands?.(env.islands ?? []);
    this.ocean.setSunDirection(this.environment.sunDirection);
    this.ocean.setStormLevel(env.stormLevel ?? 0);
    this.environment.setWeather?.({ storm: env.stormLevel ?? 0, snap: true });
    postfx?.setPreset?.(env.preset ?? 'day', { snap: true });
    postfx?.setEnvironment?.(this.environment);
    audio.startAmbience(env.stormLevel ?? 0.15);

    this.islands = (env.islands ?? []).map((i) => ({ x: i.x, z: i.z, r: i.r }));

    this.effects = new Effects(this.scene);
    this.combat = new CombatSystem(this.scene, this.ocean, this.effects, audio);
    this.ai = new EnemyAI(this.combat, this.ocean);
    this.ai.setAggression(mission.id === 'okpo' ? 0.5 : mission.id === 'noryang' ? 0.95 : 0.75);

    this.combat.onShipSunk = (ship, killer) => this._onSunk(ship, killer);

    // 플레이어
    this.player = new Ship(this.scene, this.ocean, mission.playerShip, {
      faction: 'joseon', name: '이순신 — 대장선', x: 0, z: 0, heading: 0,
    });
    this.combat.registerShip(this.player);
    this.effects.wakeFor(this.player);
    // 야간·황혼: 기함 갑판 등불(따뜻한 포인트라이트 2개) — 실루엣만 보이는 것을 방지
    // 라이트는 씬 직속(기함 침몰로 group이 제거돼도 라이트 수가 변하지 않아 셰이더 재컴파일 없음), 위치는 매 프레임 추종
    this.lanterns = [];
    if (['night', 'dusk', 'dawn'].includes(env.preset)) {
      const deckY = this.player.group.userData.deckY ?? 4;
      const L = this.player.spec.length;
      for (const [x, z] of [[0, L * 0.18], [0, -L * 0.28]]) {
        const light = new THREE.PointLight(0xffb060, 14, 26, 1.6);
        light.userData.local = new THREE.Vector3(x, deckY + 3.2, z);
        this.scene.add(light);
        this.lanterns.push(light);
      }
    }

    // 아군
    this.allies = [];
    let ai = 0;
    for (const a of mission.allies ?? []) {
      for (let i = 0; i < a.count; i++) {
        const ally = new Ship(this.scene, this.ocean, a.type, {
          faction: 'joseon',
          name: a.name ? `${a.name}` : '조선 수군',
          // 기함 양옆으로 벌린 쐐기 편대(추격 카메라 시야를 가리지 않도록 후방 40m 이상·측방 60m 이상)
          x: (ai % 2 === 0 ? -1 : 1) * (62 + 26 * Math.floor(ai / 2)),
          z: -40 - 34 * Math.floor(ai / 2),
          heading: 0,
        });
        this.combat.registerShip(ally);
        this.ai.attach(ally, 'gunner');
        this.effects.wakeFor(ally);
        this.allies.push(ally);
        ai++;
      }
    }

    // 웨이브
    this.waves = (mission.waves ?? []).map((w) => ({ ...w, spawned: false, pending: [] }));
    this.enemies = [];
    this._spawnAngle = Math.random() * Math.PI * 2;

    // 특수 메커니즘
    this.special = { name: mission.special, used: false, ready: mission.special === 'hakikjin', cd: 0, shiftT: mission.special === 'current_shift' ? 75 : 0, shifted: false };

    this._aimPoint = new THREE.Vector3(0, 0, 200);
    this._ray = new THREE.Raycaster();
    this._seaPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this._camPos = new THREE.Vector3(0, 30, -60);
    this._tmp = new THREE.Vector3();
    this._banners = new Set();

    this.hud.show();
    // 배너·조작 안내는 전투 전 대사가 끝나고 첫 update 때 표시
    this._introPending = [
      { key: 'W/S', label: '돛 조절' }, { key: 'A/D', label: '조타' },
      { key: '클릭', label: '조준 사격' }, { key: 'Q/E', label: '좌/우현 일제사격' },
      { key: 'Space', label: mission.playerShip === 'geobukseon' ? '충각 돌진' : '함수포' },
      ...(mission.special === 'hakikjin' ? [{ key: 'Shift', label: '학익진 전개' }] : []),
      { key: 'C', label: '시점 전환' },
    ];
  }

  _spawnEnemy(type, profile) {
    const aliveEnemies = this.enemies.filter((e) => !e.dead).length;
    let x = 0, z = 0;
    for (let attempt = 0; attempt < 12; attempt++) {
      const d = 430 + Math.random() * 180;
      const ang = this._spawnAngle + (Math.random() - 0.5) * 1.5;
      x = this.player.pos.x + Math.sin(ang) * d;
      z = this.player.pos.z + Math.cos(ang) * d;
      const blocked = this.islands.some((i) => (x - i.x) ** 2 + (z - i.z) ** 2 < (i.r + 60) ** 2);
      if (!blocked) break;
      this._spawnAngle = Math.random() * Math.PI * 2;
    }
    const ship = new Ship(this.scene, this.ocean, type, {
      faction: 'wae', x, z,
      heading: Math.atan2(this.player.pos.x - x, this.player.pos.z - z),
      sailLevel: 2,
    });
    this.combat.registerShip(ship);
    this.ai.attach(ship, profile);
    this.effects.wakeFor(ship);
    this.enemies.push(ship);
    return aliveEnemies + 1;
  }

  _onSunk(ship, killer) {
    this._lastSunk = ship;
    if (ship.faction === 'wae') {
      this.stats.sunk++;
      if (killer === this.player) this.hud.hitMarker();
      audio.play('explosion', { volume: 0.8 });
    } else if (ship === this.player) {
      this._endBattle('defeat');
    } else {
      this.hud.toast(`${ship.name} 침몰!`);
    }
  }

  _endBattle(result) {
    if (this.state !== 'running') return;
    this.state = result;
    this.hud.hide();
    // 종전 시네마틱: 마지막으로 침몰한 함선(승리) 또는 기함(패배)을 느리게 선회
    this.cine = { t: 0, target: result === 'victory' ? (this._lastSunk ?? this.player) : this.player };
  }

  // 종전 후: 전투 로직은 멈추되 세계는 계속 흐르고 카메라는 시네마틱 선회
  updateAfterEnd(dt, t) {
    for (const s of this.combat.ships) { s.steer(0); s.setSail(0); s.update(dt, t); }
    for (const e of this.enemies) if (e.dead && !e.removed) e.update(dt, t);
    for (const a of this.allies) if (a.dead && !a.removed) a.update(dt, t);
    if (this.player.dead && !this.player.removed) this.player.update(dt, t);
    this._islandCollisions(dt);
    this.combat.update(dt, t);
    this.effects.update(dt);
    this.ocean.update(t, dt, this.camera.position);
    this.environment.update(t, dt, this.camera.position);
    this._syncWorld();
    const c = this.cine;
    if (!c) return;
    c.t += dt;
    const tp = c.target.pos;
    const a = 0.8 + c.t * 0.16;
    const r = 60 + Math.min(40, c.t * 6);
    const target = this._tmp.set(tp.x + Math.sin(a) * r, Math.max(tp.y + 10, 8) + c.t * 1.2, tp.z + Math.cos(a) * r);
    this._camPos.lerp(target, Math.min(1, dt * 1.2));
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(tp.x, Math.max(tp.y, -2) + 3, tp.z);
  }

  _updateWaves(dt) {
    let allDone = true;
    for (const w of this.waves) {
      if (!w.spawned) {
        allDone = false;
        w.delay -= dt;
        if (w.delay <= 0) {
          w.spawned = true;
          this._spawnAngle = Math.random() * Math.PI * 2;
          if (w.announce) { this.hud.banner(w.announce, null, 2400); audio.play('drum', { volume: 0.7 }); }
          for (const s of w.ships) for (let i = 0; i < s.count; i++) w.pending.push({ type: s.type, profile: s.profile });
        }
      }
      if (w.pending.length) {
        allDone = false;
        const alive = this.enemies.filter((e) => !e.dead).length;
        if (alive < MAX_CONCURRENT_ENEMIES) {
          const next = w.pending.shift();
          this._spawnEnemy(next.type, next.profile);
        }
      }
    }
    return allDone;
  }

  _updateSpecial(dt) {
    const sp = this.special;
    if (sp.name === 'hakikjin' && sp.ready && input.pressed('ShiftLeft')) {
      sp.ready = false; sp.used = true;
      this.hud.banner('학익진 전개!', '전 함대, 일제사격 준비', 3000);
      audio.play('drum', { volume: 1 });
      // 아군 전원 즉시 재장전 + 강화 일제사격
      for (const ally of this.allies) {
        if (ally.dead) continue;
        ally.cannons.left.ready = 1; ally.cannons.right.ready = 1;
      }
      this._hakikjinT = 1.2;
    }
    if (this._hakikjinT !== undefined && this._hakikjinT > 0) {
      this._hakikjinT -= dt;
      if (this._hakikjinT <= 0) {
        for (const ally of [...this.allies, this.player]) {
          if (ally.dead) continue;
          const target = this._nearestEnemy(ally);
          if (target) {
            const toT = this._tmp.subVectors(target.pos, ally.pos);
            const sideSign = toT.dot(ally.side(1)) > 0 ? 'right' : 'left';
            this.combat.fireBroadside(ally, sideSign, target.pos);
          }
        }
      }
    }
    if (sp.name === 'current_shift' && !sp.shifted) {
      sp.shiftT -= dt;
      if (sp.shiftT <= 0) {
        sp.shifted = true;
        const c = this.mission.environment.current ?? { x: 3.5, z: 0 };
        this.ocean.setCurrent(-c.x * 1.2, -c.z * 1.2);
        this.hud.banner('조류가 바뀌었다!', '울돌목의 물길이 아군의 편이 되었다', 3600);
        audio.play('banner', { volume: 0.9 });
        this.ai.setAggression(0.55); // 왜선들이 조류에 밀려 흔들림
      }
    }
  }

  // 섬 원형 충돌: 흘수선 기준 밀어내기 + 좌초 감속
  _islandCollisions(dt) {
    for (const s of this.combat.ships) {
      for (const i of this.islands) {
        const dx = s.pos.x - i.x, dz = s.pos.z - i.z;
        // 지형 해안선 ≈ r (terrain/ocean 거품/스폰 규약과 동일)
        const minD = i.r * 1.0 + s.spec.length * 0.35;
        const d2 = dx * dx + dz * dz;
        if (d2 < minD * minD && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const push = (minD - d);
          s.pos.x += (dx / d) * push;
          s.pos.z += (dz / d) * push;
          s.speed *= Math.max(0, 1 - dt * 3);
          if (s === this.player && push > 0.5 && !this._groundToastT) {
            this.hud.toast('좌초 주의! 얕은 해역이다');
            this._groundToastT = 5;
          }
        }
      }
    }
    if (this._groundToastT > 0) this._groundToastT -= dt;
  }

  _nearestEnemy(fromShip) {
    let best = null, bd = Infinity;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = e.pos.distanceToSquared(fromShip.pos);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  _updatePlayerControls(dt) {
    const p = this.player;
    if (p.dead) return;
    p.steer(input.axis('turn'));
    if (input.pressed('KeyW')) p.setSail(p.sailLevel + 1);
    if (input.pressed('KeyS')) p.setSail(p.sailLevel - 1);
    if (input.pressed('ArrowUp')) p.setSail(p.sailLevel + 1);
    if (input.pressed('ArrowDown')) p.setSail(p.sailLevel - 1);

    // 마우스 조준점(해수면)
    this._ray.setFromCamera(input.mouse.ndc, this.camera);
    const hit = this._ray.ray.intersectPlane(this._seaPlane, this._tmp);
    if (hit) this._aimPoint.copy(hit);

    if (input.clicked()) {
      const toAim = this._tmp.subVectors(this._aimPoint, p.pos);
      const sideSign = toAim.dot(p.side(1)) > 0 ? 'right' : 'left';
      if (this.combat.fireBroadside(p, sideSign, this._aimPoint.clone())) this.camShake = Math.max(this.camShake, 0.5);
    }
    if (input.pressed('KeyQ') && this.combat.fireBroadside(p, 'left')) this.camShake = Math.max(this.camShake, 0.5);
    if (input.pressed('KeyE') && this.combat.fireBroadside(p, 'right')) this.camShake = Math.max(this.camShake, 0.5);
    if (input.pressed('Space')) {
      if (this.player.type === 'geobukseon') {
        p.boost(1, 2.2);
        audio.play('ram', { volume: 0.6 });
        this.effects.smokeTrail(p.pos.clone().addScaledVector(p.forward, p.spec.length * 0.45).setY(3.5));
      } else if (this.combat.fireBow(p, this._aimPoint.clone())) {
        this.camShake = Math.max(this.camShake, 0.3);
      }
    }
    if (input.pressed('KeyC')) this.camMode = this.camMode === 'chase' ? 'tactical' : 'chase';
  }

  _updateCamera(dt, t) {
    const p = this.player;
    const back = p.forward.clone().multiplyScalar(this.camMode === 'chase' ? -52 : -95);
    const height = this.camMode === 'chase' ? 24 : 85;
    const target = this._tmp.set(p.pos.x + back.x, height + p.pos.y, p.pos.z + back.z);
    this._camPos.lerp(target, Math.min(1, dt * (this.camMode === 'chase' ? 2.2 : 1.6)));

    if (this.camShake > 0.01) {
      this.camShake *= Math.pow(0.02, dt);
      this._camPos.x += (Math.random() - 0.5) * this.camShake * 2;
      this._camPos.y += (Math.random() - 0.5) * this.camShake * 1.2;
    }
    this.camera.position.copy(this._camPos);
    const lookAhead = p.pos.clone().addScaledVector(p.forward, this.camMode === 'chase' ? 40 : 10);
    lookAhead.y = p.pos.y + 6;
    this.camera.lookAt(lookAhead);
  }

  _updateHUD() {
    const p = this.player;
    const aliveE = this.enemies.filter((e) => !e.dead);
    const pending = this.waves.reduce((n, w) => n + w.pending.length + (w.spawned ? 0 : w.ships.reduce((m, s) => m + s.count, 0)), 0);
    const cur = this.ocean.currentAt(p.pos.x, p.pos.z);
    this.hud.update({
      hp: p.hp, maxHp: p.maxHp,
      sail: p.sailLevel,
      speedKts: Math.round(p.speed * 1.94),
      reload: { left: p.cannons.left.ready, right: p.cannons.right.ready, bow: p.cannons.bow.ready },
      objective: this.mission.objectives.main,
      enemiesLeft: aliveE.length + pending,
      alliesLeft: this.allies.filter((a) => !a.dead).length + 1,
      special: this.special.name === 'hakikjin' ? { name: '학익진', ready: this.special.ready, cd: this.special.ready ? 1 : 0 } : null,
      compass: p.heading,
      minimap: {
        px: p.pos.x, pz: p.pos.z, heading: p.heading,
        allies: this.allies.filter((a) => !a.dead).map((a) => ({ x: a.pos.x, z: a.pos.z })),
        enemies: aliveE.map((e) => ({ x: e.pos.x, z: e.pos.z })),
        range: 700,
        current: (cur.x || cur.y) ? { x: cur.x, z: cur.y } : null,
      },
    });
  }

  // 대사 재생 중: 전투 로직은 멈추고 바다/하늘/이펙트만 갱신 + 시네마틱 선회 카메라
  updateAmbient(dt, t) {
    if (this.state !== 'running') { this.updateAfterEnd(dt, t); return; } // 종전 후 대사 중에는 종전 시네마틱 유지
    this.introT += dt;
    // 대사 중 함대는 제자리(부력·애니메이션만) — 조류에 밀려 섬으로 들어가는 것을 방지
    for (const s of this.combat.ships) {
      const x = s.pos.x, z = s.pos.z;
      s.steer(0); s.update(dt, t);
      s.pos.x = x; s.pos.z = z; s.speed = 0;
    }
    this.effects.update(dt);
    this.ocean.update(t, dt, this.camera.position);
    this.environment.update(t, dt, this.camera.position);
    this._syncWorld();
    // 기함 주위를 천천히 도는 인트로 카메라
    const p = this.player;
    const a = 2.6 + this.introT * 0.11;
    const r = 70 + Math.sin(this.introT * 0.2) * 12;
    const target = this._tmp.set(p.pos.x + Math.sin(a) * r, p.pos.y + 14 + Math.sin(this.introT * 0.35) * 3, p.pos.z + Math.cos(a) * r);
    this._camPos.lerp(target, Math.min(1, dt * 1.5));
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(p.pos.x, p.pos.y + 5, p.pos.z);
  }

  _syncWorld() {
    // 등불: 기함 갑판 위치 추종 + 깜빡임, 침몰 시 서서히 꺼짐
    if (this.lanterns?.length) {
      const tt = performance.now() * 0.001;
      const p = this.player;
      const fade = p.dead ? Math.max(0, 1 - p.sinkT / 6) : 1;
      this.lanterns.forEach((l, i) => {
        l.position.copy(l.userData.local);
        p.group.localToWorld(l.position);
        l.intensity = (12 + Math.sin(tt * 7.3 + i * 2.1) * 1.4 + Math.sin(tt * 13.7 + i) * 0.8) * fade;
      });
    }
    this.ocean.setSunDirection(this.environment.sunDirection);
    this.ocean.setSky?.(this.environment);
    // 선체 접촉 거품/그늘용 함선 목록(생존 + 침몰 중)
    if (this.ocean.setShips) {
      const list = [];
      for (const s of this.combat.ships) list.push(s);
      for (const e of this.enemies) if (e.dead && !e.removed) list.push(e);
      for (const a of this.allies) if (a.dead && !a.removed) list.push(a);
      if (this.player.dead && !this.player.removed) list.push(this.player);
      this.ocean.setShips(list);
    }
    this.postfx?.setSunDirection?.(this.environment.sunDirection);
  }

  update(dt, t) {
    if (this.state !== 'running') { this.updateAfterEnd(dt, t); return; }
    if (this._introPending) {
      this.hud.banner(this.mission.title, this.mission.subtitle, 3200);
      this.hud.showControls(this._introPending);
      this._introPending = null;
    }
    this.stats.time += dt;

    this._updatePlayerControls(dt);
    this._updateSpecial(dt);
    this.ai.update(dt, t, this.player);

    for (const s of this.combat.ships) s.update(dt, t);
    // 침몰 중 함선도 애니메이션 갱신
    for (const e of this.enemies) if (e.dead && !e.removed) e.update(dt, t);
    for (const a of this.allies) if (a.dead && !a.removed) a.update(dt, t);
    if (this.player.dead && !this.player.removed) this.player.update(dt, t);

    this._islandCollisions(dt);
    this.combat.update(dt, t);
    this.effects.update(dt);
    this.ocean.update(t, dt, this.camera.position);
    this.environment.update(t, dt, this.camera.position);
    this._syncWorld();

    const wavesDone = this._updateWaves(dt);
    if (wavesDone && this.enemies.every((e) => e.dead)) this._endBattle('victory');
    if (this.player.dead) this._endBattle('defeat');

    if (this.player.lastHitPoint) {
      this.hud.damageFlash();
      this.camShake = Math.max(this.camShake, 0.7);
      this.player.lastHitPoint = null;
    }

    this._updateCamera(dt, t);
    this._updateHUD();
  }

  resize(w, h) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    this.hud.hide();
    // 씬 그래프 밖 자원(반사 RT·파티클 풀·PMREM 등)은 소유 모듈이 직접 해제
    this.ocean.dispose?.();
    this.effects.dispose?.();
    this.environment.dispose?.();
    // 침몰 연출 후 scene에서 이미 제거된 함선의 고유 지오메트리도 정리
    for (const s of [this.player, ...this.allies, ...this.enemies]) {
      if (s.removed) {
        s.group.traverse((o) => {
          if (o.isMesh && !o.geometry?.userData?.shared) o.geometry?.dispose?.();
        });
      }
    }
    this.scene.traverse((o) => {
      if (o.isLight) { o.dispose?.(); return; } // 섀도맵 렌더타깃 해제
      if (o.isMesh || o.isPoints || o.isLine) {
        if (!o.geometry?.userData?.shared) o.geometry?.dispose?.();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (m && !m.userData?.shared) { m.map?.dispose?.(); m.dispose?.(); }
        }
      }
    });
    this.scene.clear();
  }
}
