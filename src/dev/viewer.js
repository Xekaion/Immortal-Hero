// 개발용 함선/이펙트 뷰어 — ?viewer=<shipType>[&preset=day&bg=studio|sea&anim=1]
// 스크린샷 도구(tools/shot.mjs)와 짝을 이룬다. window.__viewer 로 제어.
import * as THREE from 'three';
import { SHIP_SPECS } from '../ships/shipFactory.js';
import { assets } from '../core/assets.js';
import { Ocean } from '../world/ocean.js';
import { Environment } from '../world/environment.js';
import { Ship } from '../ships/ship.js';

export async function startViewer(renderer, params) {
  const type = params.get('viewer');
  const preset = params.get('preset') ?? 'day';
  const bg = params.get('bg') ?? 'sea';
  const animate = params.get('anim') !== '0';

  await assets.init();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 5000);

  const environment = new Environment(scene, renderer);
  environment.setPreset(preset);
  let ocean = null;
  if (bg === 'sea') {
    ocean = new Ocean(scene, { stormLevel: 0.05 });
    ocean.setSunDirection(environment.sunDirection);
  } else {
    scene.background = new THREE.Color(0x8c8c8c);
    scene.fog = null;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(400, 64), new THREE.MeshStandardMaterial({ color: 0x777777, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -1.6; floor.receiveShadow = true;
    scene.add(floor);
  }

  const oceanStub = ocean ?? { getHeightAt: () => 0, currentAt: () => new THREE.Vector2(), setSunDirection() {}, update() {} };
  const types = type === 'all' ? Object.keys(SHIP_SPECS) : [type];
  const ships = [];
  types.forEach((tp, i) => {
    if (!SHIP_SPECS[tp]) return;
    const s = new Ship(scene, oceanStub, tp, { faction: tp === 'panokseon' || tp === 'geobukseon' ? 'joseon' : 'wae', x: (i - (types.length - 1) / 2) * 42, z: 0, heading: 0, sailLevel: 2 });
    ships.push(s);
  });

  const focus = ships[0];
  const spec = focus?.spec ?? { length: 30 };
  const state = { angle: 0.7, elev: 0.28, dist: spec.length * (types.length > 1 ? 4.2 : 2.1), target: new THREE.Vector3(0, spec.length * 0.08, 0), spin: animate ? 0.15 : 0, t: 0 };

  function placeCamera() {
    camera.position.set(
      state.target.x + Math.sin(state.angle) * Math.cos(state.elev) * state.dist,
      state.target.y + Math.sin(state.elev) * state.dist,
      state.target.z + Math.cos(state.angle) * Math.cos(state.elev) * state.dist,
    );
    camera.lookAt(state.target);
  }

  let lastW = 0, lastH = 0;
  function frame(dt) {
    const w = window.innerWidth, h = window.innerHeight;
    if (w !== lastW || h !== lastH) { lastW = w; lastH = h; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
    state.t += dt;
    state.angle += state.spin * dt;
    for (const s of ships) { s.steer(0); s.update(dt, state.t); }
    ocean?.update(state.t, dt, camera.position);
    environment.update(state.t, dt, camera.position);
    ocean?.setSunDirection(environment.sunDirection);
    placeCamera();
    renderer.render(scene, camera);
  }

  const clock = new THREE.Clock();
  let running = true;
  function loop() {
    if (!running) return;
    requestAnimationFrame(loop);
    frame(Math.min(clock.getDelta(), 0.05));
  }
  loop();

  window.__viewer = {
    ships, scene, camera, state,
    setView(angleDeg, elevDeg, distMul = 1) {
      state.spin = 0;
      state.angle = THREE.MathUtils.degToRad(angleDeg);
      state.elev = THREE.MathUtils.degToRad(elevDeg);
      state.dist = spec.length * (types.length > 1 ? 4.2 : 2.1) * distMul;
      placeCamera();
    },
    step(n = 1, dt = 1 / 60) { running = false; for (let i = 0; i < n; i++) frame(dt); },
    resume() { if (!running) { running = true; loop(); } },
    stats() {
      let verts = 0, meshes = 0;
      for (const s of ships) s.group.traverse((o) => { if (o.isMesh) { meshes++; verts += o.geometry.attributes.position?.count ?? 0; } });
      return { verts, meshes, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    },
    snapshot(w = 1280, q = 0.85) {
      const src = renderer.domElement;
      const hh = Math.round((src.height / src.width) * w);
      const c = document.createElement('canvas'); c.width = w; c.height = hh;
      c.getContext('2d').drawImage(src, 0, 0, w, hh);
      return c.toDataURL('image/jpeg', q);
    },
  };
  document.getElementById('ui-root').style.display = 'none';
}
