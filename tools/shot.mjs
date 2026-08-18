// 헤드리스 Chrome 스크린샷 도구
// 사용:
//   node tools/shot.mjs viewer <shipType|all> [--views=front,side,quarter,top,stern,detail] [--preset=day] [--bg=sea|studio] [--out=shots/name]
//   node tools/shot.mjs game  [--mission=okpo] [--sim=600] [--out=shots/game]   (전투 진입 후 sim 프레임 진행하고 캡처)
//   node tools/shot.mjs title [--out=shots/title]
// 출력: PNG 파일 경로 목록 + 통계(JSON) — 에이전트가 자기 결과를 눈으로 확인하는 데 쓴다.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const cmd = args[0] ?? 'viewer';
const positional = args.filter((a) => !a.startsWith('--')).slice(1);
const opt = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v ?? '1']; }));

const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
if (!CHROME) { console.error('Chrome/Edge 실행 파일을 찾지 못했습니다.'); process.exit(1); }
const BASE = process.env.SHOT_BASE ?? 'http://localhost:5173';
const W = Number(opt.w ?? 1280), H = Number(opt.h ?? 720);
const outDir = path.resolve(opt.out ?? `shots/${cmd}`);
fs.mkdirSync(outDir, { recursive: true });

const VIEWS = {
  front: [8, 10, 0.95], quarter: [42, 16, 1], side: [90, 8, 1], stern: [160, 14, 1],
  top: [30, 62, 0.95], detail: [60, 12, 0.5], low: [120, 3, 0.9], aft_quarter: [225, 18, 1],
};

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-angle=default', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', `--window-size=${W},${H}`, '--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('[page error]', e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.error('[console]', m.type(), m.text().slice(0, 300)); });

const results = { files: [], stats: null, errors: [] };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function save(name) {
  const file = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: file });
  results.files.push(file);
}

try {
  if (cmd === 'viewer') {
    const type = positional[0] ?? 'panokseon';
    const url = `${BASE}/?viewer=${type}&preset=${opt.preset ?? 'day'}&bg=${opt.bg ?? 'sea'}&anim=0`;
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => !!window.__viewer, { timeout: 30000 });
    await page.evaluate(() => window.__viewer.step(30));
    const views = (opt.views ?? 'quarter,side,front,stern,top,detail').split(',');
    for (const v of views) {
      const [a, e, d] = VIEWS[v] ?? VIEWS.quarter;
      await page.evaluate((a, e, d) => { window.__viewer.setView(a, e, d); window.__viewer.step(3); }, a, e, d);
      await wait(60);
      await save(`${type}_${v}`);
    }
    results.stats = await page.evaluate(() => window.__viewer.stats());
  } else if (cmd === 'title') {
    await page.goto(`${BASE}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => !!window.__game, { timeout: 30000 });
    await page.evaluate(() => window.__game.step(Number(240)));
    await wait(100);
    await save('title');
  } else if (cmd === 'game') {
    const mission = opt.mission ?? 'okpo';
    const sim = Number(opt.sim ?? 600);
    await page.goto(`${BASE}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => !!window.__game, { timeout: 30000 });
    const ok = await page.evaluate(async (mission, sim) => {
      const menu = document.getElementById('menu-root');
      const overlay = () => document.querySelector('#dialogue-root .dlg-overlay');
      const esc = () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', cancelable: true }));
      const clickBtn = (t) => { const b = [...menu.querySelectorAll('button')].find((b) => b.textContent.includes(t) && b.offsetParent !== null); b?.click(); return !!b; };
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const order = ['okpo', 'hansan', 'myeongnyang', 'noryang'];
      localStorage.setItem('leesunshin_save', JSON.stringify({ cleared: order.slice(0, order.indexOf(mission)) }));
      location.reload();
      return true;
    }, mission, sim);
    await page.waitForFunction(() => !!window.__game && document.getElementById('menu-root').innerText.length > 0, { timeout: 30000 });
    await wait(500);
    const entered = await page.evaluate(async (mission, sim) => {
      const menu = document.getElementById('menu-root');
      const overlay = () => document.querySelector('#dialogue-root .dlg-overlay');
      const esc = () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', cancelable: true }));
      const clickBtn = (t) => { const b = [...menu.querySelectorAll('button')].find((b) => b.textContent.includes(t) && b.offsetParent !== null); b?.click(); return !!b; };
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const titles = { okpo: '옥포 해전', hansan: '한산도 대첩', myeongnyang: '명량 해전', noryang: '노량 해전' };
      if (!clickBtn('이어하기')) clickBtn('새 항해');
      for (let i = 0; i < 40; i++) { if (overlay()?.classList.contains('dlg-on') || menu.innerText.includes('작전 해역')) break; await sleep(100); }
      if (overlay()?.classList.contains('dlg-on')) esc();
      for (let i = 0; i < 30 && !menu.innerText.includes('작전 해역'); i++) await sleep(150);
      const card = [...menu.querySelectorAll('*')].filter((e) => e.textContent.includes(titles[mission]) && e.offsetParent !== null).sort((a, b) => a.textContent.length - b.textContent.length)[0];
      card?.click();
      await sleep(400);
      clickBtn('출전');
      for (let i = 0; i < 80 && window.__game.mode !== 'battle'; i++) await sleep(150);
      for (let i = 0; i < 80; i++) { if (overlay()?.classList.contains('dlg-on')) break; await sleep(100); }
      esc();
      await sleep(300);
      window.__game.step(sim);
      return window.__game.mode === 'battle';
    }, mission, sim);
    if (!entered) results.errors.push('전투 진입 실패');
    await wait(100);
    await save(`${mission}_${sim}`);
    if (opt.extra) {
      // 적 하나를 우현 근처로 끌어와 일제사격 장면
      await page.evaluate(() => {
        const b = window.__game.battle; if (!b) return;
        const foe = b.enemies.find((e) => !e.dead);
        if (foe) { const s = b.player.side(1).clone(); foe.pos.set(b.player.pos.x + s.x * 110, foe.pos.y, b.player.pos.z + s.z * 110); }
        window.__game.step(10);
        b.combat.fireBroadside(b.player, 'right', foe ? foe.pos.clone() : null);
        window.__game.step(30);
      });
      await save(`${mission}_broadside`);
      await page.evaluate(() => window.__game.step(90));
      await save(`${mission}_broadside_late`);
    }
    // 실시간 렌더 성능 측정(rAF 3초) — 헤드리스 GPU 기준 참고치
    const perf = await page.evaluate(() => new Promise((resolve) => {
      let frames = 0; const t0 = performance.now();
      const tick = () => { frames++; if (performance.now() - t0 < 3000) requestAnimationFrame(tick); else resolve({ fps: Math.round(frames / 3), calls: window.__game.postfx?.renderer?.info?.render?.calls ?? null }); };
      requestAnimationFrame(tick);
    }));
    results.stats = await page.evaluate((perf) => { const b = window.__game.battle; return b ? { t: Math.round(b.stats.time), enemies: b.enemies.length, ...perf } : null; }, perf);
  }
} catch (e) {
  results.errors.push(String(e?.message ?? e));
} finally {
  await browser.close();
}
console.log(JSON.stringify(results, null, 1));
process.exit(results.errors.length ? 1 : 0);
