import * as THREE from 'three';
import { assets } from './core/assets.js';
import { input } from './core/input.js';
import { loadSave, saveProgress, clearSave } from './core/save.js';
import { CAMPAIGN, PROLOGUE, ENDING } from './story/campaign.js';
import { DialogueUI } from './story/dialogue.js';
import { Menus } from './ui/menus.js';
import { HUD } from './ui/hud.js';
import { audio } from './audio/audio.js';
import { Battle } from './battle/battle.js';
import { Ocean } from './world/ocean.js';
import { Environment } from './world/environment.js';
import { Ship } from './ships/ship.js';
import { PostFX } from './world/postfx.js';

const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const postfx = new PostFX(renderer);

const TITLE_ISLANDS = [
  { x: -420, z: 620, r: 130, h: 90 }, { x: 380, z: 780, r: 190, h: 120 }, { x: 60, z: 1050, r: 260, h: 150 },
];

class TitleScene {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.5, 6000);
    this.ocean = new Ocean(this.scene, { stormLevel: 0.12 });
    this.environment = new Environment(this.scene, renderer);
    this.environment.setPreset('sunset');
    this.environment.addIslands(TITLE_ISLANDS);
    this.ocean.setIslands?.(TITLE_ISLANDS);
    this.ocean.setSunDirection(this.environment.sunDirection);
    postfx.setScene(this.scene, this.camera);
    postfx.setPreset('sunset', { snap: true });
    postfx.setEnvironment?.(this.environment);
    // 노을을 등지고 항진하는 함대 — 기함(거북선)을 중심으로 편대
    const fleet = [
      ['geobukseon', 0, 160], ['panokseon', -48, 205], ['panokseon', 52, 215],
      ['panokseon', -95, 265], ['panokseon', 100, 275], ['panokseon', -30, 320], ['panokseon', 40, 330],
    ];
    this.ships = fleet.map(([type, x, z]) => new Ship(this.scene, this.ocean, type, { x, z, heading: 0.35, sailLevel: 1 }));
    this.t0 = null;
    this._camPos = new THREE.Vector3();
  }
  update(dt, t) {
    if (this.t0 === null) this.t0 = t;
    for (const s of this.ships) { s.steer(0); s.update(dt, t); }
    this.ocean.update(t, dt, this.camera.position);
    this.environment.update(t, dt, this.camera.position);
    this.ocean.setSunDirection(this.environment.sunDirection);
    this.ocean.setSky?.(this.environment);
    this.ocean.setShips?.(this.ships);
    postfx.setSunDirection(this.environment.sunDirection);
    // 느린 크레인 샷: 기함 뒤쪽 낮은 곳에서 시작해 옆으로 돌며 살짝 상승
    const e = t - this.t0;
    const a = 2.9 + e * 0.028;
    const r = 105 + Math.sin(e * 0.07) * 10;
    const focus = this.ships[0].pos;
    const target = this._camPos.set(focus.x + Math.sin(a) * r, 9 + Math.min(14, e * 0.6) + Math.sin(e * 0.13) * 1.5, focus.z + Math.cos(a) * r);
    this.camera.position.copy(target);
    this.camera.lookAt(focus.x + 6, focus.y + 7, focus.z + 55);
  }
  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  dispose() {
    this.ocean.dispose?.();
    this.environment.dispose?.();
    this.scene.traverse((o) => {
      if (o.isLight) { o.dispose?.(); return; }
      if (o.isMesh || o.isPoints) {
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

const menuRoot = document.getElementById('menu-root');
const hudRoot = document.getElementById('hud-root');
const dialogueRoot = document.getElementById('dialogue-root');

const hud = new HUD(hudRoot);
const dialogue = new DialogueUI(dialogueRoot);

let mode = 'boot'; // 'boot' | 'title' | 'battle'
let titleScene = null;
let battle = null;
let paused = false;
let progress = { cleared: [] };

const menus = new Menus(menuRoot, {
  onNewGame: () => { audio.init(); clearSave(); progress = { cleared: [] }; startNewGame(); },
  onContinue: () => { audio.init(); openMissionSelect(); },
  onSelectMission: (id) => { audio.init(); openBriefing(id); },
  onStartBattle: () => {},
  onRetry: () => {},
  onNext: () => {},
  onToTitle: () => { audio.init(); toTitle(); },
  onResume: () => { paused = false; menus.hidePause(); },
});

function currentMission() {
  return CAMPAIGN.find((m) => !progress.cleared.includes(m.id)) ?? CAMPAIGN[CAMPAIGN.length - 1];
}

async function startNewGame() {
  menus.hideAll();
  audio.music('story');
  await dialogue.play(PROLOGUE);
  openMissionSelect();
}

function openMissionSelect() {
  ensureTitleScene();
  audio.music('title');
  menus.showMissionSelect(CAMPAIGN, progress);
}

function openBriefing(id) {
  const mission = CAMPAIGN.find((m) => m.id === id);
  if (!mission) return;
  audio.music('story');
  menus.showBriefing(mission);
  menus.cb.onStartBattle = () => startBattle(mission);
}

async function startBattle(mission) {
  await menus.fadeBlack(0.7);
  menus.hideAll();
  if (titleScene) { titleScene.dispose(); titleScene = null; }
  if (battle) { battle.dispose(); battle = null; }

  battle = new Battle(renderer, mission, hud, postfx);
  const myBattle = battle;
  battle.introHold = true; // 페이드인~대사 종료까지 전투 로직 보류(배너·조작 안내가 대사 뒤에 나오도록)
  mode = 'battle';
  paused = false;
  await menus.fadeIn(0.9);

  audio.music('story');
  await dialogue.play(mission.dialogueBefore);
  if (battle !== myBattle) return; // 대사 중 이탈(본진으로 등) 시 좀비 코루틴 차단
  battle.introHold = false;
  audio.music(mission.id === 'myeongnyang' ? 'tense' : 'battle');

  await waitForBattleEnd(myBattle);
  if (battle !== myBattle) return;

  if (battle.state === 'victory') {
    audio.music('story');
    await delay(1.6);
    await dialogue.play(mission.dialogueAfter);
    if (!progress.cleared.includes(mission.id)) progress.cleared.push(mission.id);
    saveProgress(progress.cleared);
    const isLast = mission.id === CAMPAIGN[CAMPAIGN.length - 1].id;
    if (isLast) {
      audio.music('ending');
      await dialogue.play(ENDING);
      await menus.fadeBlack(1.2);
      endBattleScene();
      menus.showEnding();
      await menus.fadeIn(0.8);
      menus.cb.onToTitle = () => toTitle();
    } else {
      audio.music('victory');
      menus.showVictory(mission, { sunk: battle.stats.sunk, time: Math.round(battle.stats.time), hpLeft: Math.round((battle.player.hp / battle.player.maxHp) * 100) });
      menus.cb.onNext = async () => { await menus.fadeBlack(0.6); endBattleScene(); openMissionSelect(); await menus.fadeIn(0.6); };
      menus.cb.onToTitle = async () => { await menus.fadeBlack(0.6); endBattleScene(); toTitle(); await menus.fadeIn(0.6); };
    }
  } else {
    audio.music('defeat');
    menus.showDefeat(mission);
    menus.cb.onRetry = async () => { menus.hideAll(); await startBattle(mission); };
    menus.cb.onToTitle = async () => { await menus.fadeBlack(0.6); endBattleScene(); toTitle(); await menus.fadeIn(0.6); };
  }
}

function endBattleScene() {
  if (battle) { battle.dispose(); battle = null; }
  mode = 'title';
  ensureTitleScene();
}

function waitForBattleEnd(b) {
  return new Promise((resolve) => {
    const check = () => {
      if (battle !== b || b.state !== 'running') resolve();
      else setTimeout(check, 200);
    };
    check();
  });
}

function delay(s) { return new Promise((r) => setTimeout(r, s * 1000)); }

function ensureTitleScene() {
  if (!titleScene) titleScene = new TitleScene();
  mode = 'title';
}

function toTitle() {
  paused = false;
  menus.hidePause();
  if (battle) { battle.dispose(); battle = null; }
  menus.hideAll();
  ensureTitleScene();
  audio.music('title');
  menus.showTitle(progress.cleared.length > 0);
}

// 메인 루프
const clock = new THREE.Clock();
let lastW = 0, lastH = 0;
function checkResize() {
  const w = window.innerWidth, h = window.innerHeight;
  if (w > 0 && h > 0 && (w !== lastW || h !== lastH)) {
    lastW = w; lastH = h;
    renderer.setSize(w, h);
    postfx.resize(w, h);
    titleScene?.resize(w, h);
    battle?.resize(w, h);
  }
}
function renderFrame(dt) {
  const active = (mode === 'battle' && battle) ? battle : titleScene;
  if (!active) return;
  // 수면 평면 반사(반해상도) — ocean이 지원하면 메인 렌더 전에 갱신
  active.ocean?.renderReflection?.(renderer, active.scene, active.camera);
  postfx.setScene(active.scene, active.camera);
  postfx.render(dt);
}
function loop() {
  requestAnimationFrame(loop);
  checkResize();
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  if (mode === 'battle' && battle) {
    if (!paused && input.pressed('Escape') && battle.state === 'running' && !dialogue.active) {
      paused = true;
      menus.showPause();
    }
    if (!paused) {
      if (dialogue.active || battle.introHold) battle.updateAmbient(dt, t);
      else battle.update(dt, t);
    }
  } else if (titleScene) {
    titleScene.update(dt, t);
  }
  renderFrame(dt);
  input.endFrame();
}

// 개발용 디버그 핸들(숨겨진 탭에서도 수동 스텝/캡처 가능)
if (import.meta.env.DEV) {
  let debugT = null;
  window.__game = {
    get mode() { return mode; },
    get battle() { return battle; },
    get titleScene() { return titleScene; },
    get paused() { return paused; },
    menus,
    dialogue,
    step(steps = 1, dt = 1 / 60) {
      if (debugT === null) debugT = clock.elapsedTime || 0;
      for (let i = 0; i < steps; i++) {
        debugT += dt;
        checkResize();
        if (mode === 'battle' && battle) {
          if (dialogue.active || battle.introHold) battle.updateAmbient(dt, debugT);
          else battle.update(dt, debugT);
        } else if (titleScene) {
          titleScene.update(dt, debugT);
        }
        input.endFrame();
      }
      renderFrame(dt);
      return debugT;
    },
    postfx,
    snapshot(w = 640, q = 0.7) {
      const src = renderer.domElement;
      const h = Math.round((src.height / src.width) * w) || Math.round(w * 0.5625);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(src, 0, 0, w, h);
      return c.toDataURL('image/jpeg', q);
    },
  };
}

async function boot() {
  const params = new URLSearchParams(location.search);
  if (import.meta.env.DEV && params.get('viewer')) {
    const { startViewer } = await import('./dev/viewer.js');
    await startViewer(renderer, params);
    return;
  }
  menus.showLoading();
  const saved = loadSave();
  if (saved) progress = saved;
  await assets.init();
  ensureTitleScene();
  menus.hideAll();
  menus.showTitle(progress.cleared.length > 0);
  loop();
}

boot();
