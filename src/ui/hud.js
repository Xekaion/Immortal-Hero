import { input } from '../core/input.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

const MAP_SIZE = 180;

export class HUD {
  constructor(rootEl) {
    this.root = rootEl;
    this._c = {}; // 마지막 반영값 캐시 (DOM 쓰기 최소화)
    this._bannerTimer = 0;
    this._controlsTimer = 0;
    this._hitmarkTimer = 0;
    this._build();
  }

  _build() {
    const layer = el('div', 'hud-layer hud-hidden');
    this.layer = layer;

    // ----- 좌하: 함선 상태 -----
    const status = el('div', 'hud-box hud-status');
    const nameRow = el('div', 'hud-ship-name');
    nameRow.appendChild(el('span', null, '대장선 — 내구'));
    this.hpNum = el('span', 'hud-hp-num', '');
    nameRow.appendChild(this.hpNum);
    status.appendChild(nameRow);

    const hpTrack = el('div', 'hud-hp-track');
    this.hpGhost = el('div', 'hud-hp-ghost');
    this.hpFill = el('div', 'hud-hp-fill');
    hpTrack.appendChild(this.hpGhost);
    hpTrack.appendChild(this.hpFill);
    status.appendChild(hpTrack);

    const sailRow = el('div', 'hud-sail-row');
    sailRow.appendChild(el('span', 'hud-label', '돛'));
    const segs = el('div', 'hud-sail-segs');
    this.sailSegs = [];
    for (let i = 0; i < 3; i++) { const seg = el('i'); segs.appendChild(seg); this.sailSegs.push(seg); }
    sailRow.appendChild(segs);
    this.speedEl = el('span', 'hud-speed', '');
    sailRow.appendChild(this.speedEl);
    status.appendChild(sailRow);
    layer.appendChild(status);

    // ----- 우하: 특수 + 재장전 -----
    const guns = el('div', 'hud-guns');
    const special = el('div', 'hud-box hud-special');
    special.appendChild(el('span', 'hud-special-key', 'Shift'));
    this.specialName = el('span', 'hud-special-name', '');
    special.appendChild(this.specialName);
    this.specialState = el('span', 'hud-special-state', '');
    special.appendChild(this.specialState);
    this.specialEl = special;
    guns.appendChild(special);

    const reload = el('div', 'hud-box hud-reload');
    this.gunEls = {};
    for (const [key, label] of [['left', '좌현'], ['right', '우현'], ['bow', '함수']]) {
      const g = el('div', 'hud-gun');
      const track = el('div', 'hud-gun-track');
      const fill = el('div', 'hud-gun-fill');
      track.appendChild(fill);
      g.appendChild(track);
      g.appendChild(el('div', 'hud-gun-label', label));
      reload.appendChild(g);
      this.gunEls[key] = { root: g, fill };
    }
    guns.appendChild(reload);
    layer.appendChild(guns);

    // ----- 좌상: 목표 -----
    const obj = el('div', 'hud-box hud-objective');
    obj.appendChild(el('span', 'hud-label', '작전 목표'));
    this.objText = el('div', 'hud-obj-text', '');
    obj.appendChild(this.objText);
    const counts = el('div', 'hud-counts');
    const ce = el('span', 'c-enemy');
    ce.append('적선 ');
    this.enemyCount = el('b', null, '0');
    ce.appendChild(this.enemyCount);
    ce.append('척');
    const ca = el('span', 'c-ally');
    ca.append('아군 ');
    this.allyCount = el('b', null, '0');
    ca.appendChild(this.allyCount);
    ca.append('척');
    counts.appendChild(ce);
    counts.appendChild(ca);
    obj.appendChild(counts);
    layer.appendChild(obj);

    // ----- 우상: 미니맵 -----
    const mapWrap = el('div', 'hud-minimap');
    this.mapCanvas = document.createElement('canvas');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.mapCanvas.width = MAP_SIZE * dpr;
    this.mapCanvas.height = MAP_SIZE * dpr;
    this._mapDpr = dpr;
    this.mapCtx = this.mapCanvas.getContext('2d');
    mapWrap.appendChild(this.mapCanvas);
    layer.appendChild(mapWrap);

    // ----- 중앙 배너 -----
    this.bannerEl = el('div', 'hud-banner');
    this.bannerMain = el('div', 'hud-banner-main', '');
    this.bannerSub = el('div', 'hud-banner-sub', '');
    this.bannerEl.appendChild(this.bannerMain);
    this.bannerEl.appendChild(this.bannerSub);
    layer.appendChild(this.bannerEl);

    // ----- 토스트 / 비네트 / 명중 표식 / 조작 안내 -----
    this.toastWrap = el('div', 'hud-toasts');
    layer.appendChild(this.toastWrap);

    this.vignette = el('div', 'hud-vignette');
    layer.appendChild(this.vignette);

    this.hitmark = el('div', 'hud-hitmark');
    layer.appendChild(this.hitmark);

    this.controlsEl = el('div', 'hud-box hud-controls');
    layer.appendChild(this.controlsEl);

    this.root.appendChild(layer);
  }

  show() { this.layer.classList.remove('hud-hidden'); }
  hide() { this.layer.classList.add('hud-hidden'); }

  _set(key, value, apply) {
    if (this._c[key] === value) return;
    this._c[key] = value;
    apply(value);
  }

  update(s) {
    const c = this._c;

    // HP
    const hpFrac = s.maxHp > 0 ? Math.max(0, Math.min(1, s.hp / s.maxHp)) : 0;
    const hpQ = Math.round(hpFrac * 400) / 400;
    this._set('hp', hpQ, (v) => {
      this.hpFill.style.transform = `scaleX(${v})`;
      this.hpGhost.style.transform = `scaleX(${v})`;
      this.hpFill.classList.toggle('hp-low', v <= 0.3);
    });
    this._set('hpText', `${Math.max(0, Math.ceil(s.hp))} / ${Math.round(s.maxHp)}`, (v) => { this.hpNum.textContent = v; });

    // 돛 / 속도
    this._set('sail', s.sail | 0, (v) => {
      for (let i = 0; i < 3; i++) this.sailSegs[i].classList.toggle('on', i < v);
    });
    this._set('speed', Math.round(s.speedKts), (v) => { this.speedEl.textContent = `${v} 노트`; });

    // 재장전 게이지
    for (const key of ['left', 'right', 'bow']) {
      const raw = s.reload?.[key] ?? 0;
      const q = Math.round(Math.max(0, Math.min(1, raw)) * 100) / 100;
      this._set(`rel_${key}`, q, (v) => {
        const g = this.gunEls[key];
        g.fill.style.transform = `scaleX(${v})`;
        g.root.classList.toggle('ready', v >= 1);
      });
    }

    // 목표 / 수량
    this._set('objective', s.objective ?? '', (v) => { this.objText.textContent = v; });
    this._set('enemies', s.enemiesLeft ?? 0, (v) => { this.enemyCount.textContent = String(v); });
    this._set('allies', s.alliesLeft ?? 0, (v) => { this.allyCount.textContent = String(v); });

    // 특수 (학익진 등)
    const sp = s.special;
    this._set('spVisible', !!sp, (v) => { this.specialEl.classList.toggle('visible', v); });
    if (sp) {
      this._set('spName', sp.name, (v) => { this.specialName.textContent = v; });
      this._set('spReady', !!sp.ready, (v) => {
        this.specialEl.classList.toggle('ready', v);
        this.specialState.textContent = v ? '준비 완료' : '사용됨';
      });
    }

    // 미니맵 (캔버스는 매 프레임 다시 그림 — DOM 비용 없음)
    if (s.minimap) this._drawMinimap(s.minimap);
  }

  _drawMinimap(m) {
    const ctx = this.mapCtx;
    const dpr = this._mapDpr;
    const S = MAP_SIZE;
    const half = S / 2;
    const R = half - 4;
    const scale = R / (m.range || 700);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, S, S);

    // 바다 배경
    const bg = ctx.createRadialGradient(half, half * 0.8, 10, half, half, half);
    bg.addColorStop(0, 'rgba(23, 40, 62, 0.92)');
    bg.addColorStop(1, 'rgba(8, 13, 22, 0.95)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(half, half, half, 0, Math.PI * 2);
    ctx.fill();

    // 원형 클리핑
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, R, 0, Math.PI * 2);
    ctx.clip();

    // 거리 링 + 십자선
    ctx.strokeStyle = 'rgba(201, 162, 39, 0.14)';
    ctx.lineWidth = 1;
    for (const rr of [R * 0.33, R * 0.66]) {
      ctx.beginPath();
      ctx.arc(half, half, rr, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(half, 4); ctx.lineTo(half, S - 4);
    ctx.moveTo(4, half); ctx.lineTo(S - 4, half);
    ctx.stroke();

    const toMap = (x, z) => [half + (x - m.px) * scale, half - (z - m.pz) * scale];

    // 조류 화살표 (배경 위, 함선 아래)
    if (m.current) {
      const len = Math.hypot(m.current.x, m.current.z);
      if (len > 0.05) {
        const dx = m.current.x / len, dz = m.current.z / len;
        ctx.save();
        ctx.translate(half, half);
        // 화면 방향: +x → 오른쪽, +z → 위
        ctx.rotate(Math.atan2(dx, dz));
        ctx.strokeStyle = 'rgba(120, 190, 230, 0.55)';
        ctx.fillStyle = 'rgba(120, 190, 230, 0.55)';
        ctx.lineWidth = 2;
        const L = R * 0.52;
        // 흐름 줄기 3개
        for (const off of [-14, 0, 14]) {
          ctx.beginPath();
          ctx.moveTo(off, L * 0.45);
          ctx.quadraticCurveTo(off + 4, 0, off, -L * 0.45);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(off, -L * 0.45 - 6);
          ctx.lineTo(off - 4.5, -L * 0.45 + 3);
          ctx.lineTo(off + 4.5, -L * 0.45 + 3);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // 아군 (청점)
    ctx.fillStyle = '#6ea3d8';
    ctx.shadowColor = 'rgba(110, 163, 216, 0.8)';
    ctx.shadowBlur = 4;
    for (const a of m.allies ?? []) {
      const [x, y] = toMap(a.x, a.z);
      ctx.beginPath();
      ctx.arc(x, y, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // 적선 (홍점)
    ctx.fillStyle = '#d8544f';
    ctx.shadowColor = 'rgba(216, 84, 79, 0.8)';
    for (const e of m.enemies ?? []) {
      const [x, y] = toMap(e.x, e.z);
      const dxx = x - half, dyy = y - half;
      const d = Math.hypot(dxx, dyy);
      if (d > R - 3) {
        // 링 가장자리에 방향 표식
        const k = (R - 5) / d;
        ctx.globalAlpha = 0.65;
        ctx.beginPath();
        ctx.arc(half + dxx * k, half + dyy * k, 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else {
        ctx.beginPath();
        ctx.arc(x, y, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.shadowBlur = 0;

    // 플레이어 (금색 삼각형, heading 반영 — north-up)
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(m.heading ?? 0);
    ctx.fillStyle = '#e8cf7a';
    ctx.strokeStyle = '#c9a227';
    ctx.lineWidth = 1;
    ctx.shadowColor = 'rgba(232, 207, 122, 0.9)';
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(4.6, 5.4);
    ctx.lineTo(0, 2.6);
    ctx.lineTo(-4.6, 5.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore(); // clip 해제

    // 북쪽 표식
    ctx.fillStyle = 'rgba(233, 224, 203, 0.75)';
    ctx.font = `600 10px 'Noto Sans KR', 'Malgun Gothic', sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('北', half, 14);
  }

  banner(main, sub, ms = 2800) {
    clearTimeout(this._bannerTimer);
    this.bannerMain.textContent = main ?? '';
    this.bannerSub.textContent = sub ?? '';
    this.bannerSub.style.display = sub ? '' : 'none';
    // 애니메이션 재시작
    this.bannerEl.classList.remove('visible');
    void this.bannerEl.offsetWidth;
    this.bannerEl.classList.add('visible');
    this._bannerTimer = setTimeout(() => this.bannerEl.classList.remove('visible'), ms);
  }

  toast(text, ms = 2400) {
    const t = el('div', 'hud-toast', text);
    this.toastWrap.appendChild(t);
    while (this.toastWrap.children.length > 4) this.toastWrap.firstChild.remove();
    setTimeout(() => {
      t.classList.add('fading');
      setTimeout(() => t.remove(), 520);
    }, ms);
  }

  damageFlash() {
    this.vignette.classList.remove('flash');
    void this.vignette.offsetWidth;
    this.vignette.classList.add('flash');
  }

  hitMarker() {
    clearTimeout(this._hitmarkTimer);
    // 조준점(마우스) 부근에 표시
    const jx = (Math.random() - 0.5) * 12;
    const jy = (Math.random() - 0.5) * 12;
    this.hitmark.style.left = `${(input.mouse.x || window.innerWidth / 2) + jx}px`;
    this.hitmark.style.top = `${(input.mouse.y || window.innerHeight / 2) + jy}px`;
    this.hitmark.classList.remove('show');
    void this.hitmark.offsetWidth;
    this.hitmark.classList.add('show');
    this._hitmarkTimer = setTimeout(() => this.hitmark.classList.remove('show'), 520);
  }

  showControls(list) {
    clearTimeout(this._controlsTimer);
    this.controlsEl.innerHTML = '';
    this.controlsEl.appendChild(el('span', 'hud-label', '조 작'));
    for (const item of list ?? []) {
      const row = el('div', 'hud-ctrl-row');
      row.appendChild(el('span', 'hud-ctrl-key', item.key));
      row.appendChild(el('span', 'hud-ctrl-label', item.label));
      this.controlsEl.appendChild(row);
    }
    this.controlsEl.classList.add('visible');
    this._controlsTimer = setTimeout(() => this.controlsEl.classList.remove('visible'), 6000);
  }
}
