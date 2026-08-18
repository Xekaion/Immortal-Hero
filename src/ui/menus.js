function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

const CONTROL_HINT = [
  ['W/S', '돛'], ['A/D', '조타'], ['클릭', '포격'], ['Q/E', '현측 일제사격'], ['Space', '함수포·충각'], ['Esc', '정지'],
];

export class Menus {
  constructor(rootEl, cb) {
    this.root = rootEl;
    this.cb = cb;
    this._pauseEl = null;
    this._lastCampaign = null;
    this._lastProgress = null;

    this._fade = document.createElement('div');
    this._fade.id = 'ui-fade-overlay';
    document.body.appendChild(this._fade);
  }

  _clear() {
    this.hidePause();
    this.root.innerHTML = '';
  }

  _screen(cls) {
    const s = el('div', `menu-screen ${cls || ''}`);
    this.root.appendChild(s);
    return s;
  }

  _btn(label, cls, onClick) {
    const b = el('button', `ui-btn ${cls || ''}`, label);
    b.addEventListener('click', (e) => { e.stopPropagation(); onClick?.(); });
    return b;
  }

  // ---------- 로딩 ----------
  showLoading() {
    this._clear();
    const s = this._screen('menu-loading');
    s.appendChild(el('div', 'loading-logo', '불멸의 바다'));
    s.appendChild(el('div', 'loading-sub', '李舜臣 — 壬辰倭亂 年代記'));
    const dots = el('div', 'loading-dots');
    for (let i = 0; i < 5; i++) dots.appendChild(el('i'));
    s.appendChild(dots);
  }

  // ---------- 타이틀 ----------
  showTitle(hasSave) {
    this._clear();
    const s = this._screen('menu-title');

    const wrap = el('div', 'title-logo-wrap');
    const logo = el('h1', 'title-logo');
    logo.append('불멸의 ');
    logo.appendChild(el('b', null, '바다'));
    wrap.appendChild(logo);
    wrap.appendChild(el('div', 'title-sub', '李舜臣 — 임진왜란 연대기'));
    wrap.appendChild(el('div', 'title-rule'));
    s.appendChild(wrap);

    const btns = el('div', 'title-buttons');
    btns.appendChild(this._btn('새 항해', 'ui-btn-primary', () => this.cb.onNewGame()));
    if (hasSave) btns.appendChild(this._btn('이어하기', '', () => this.cb.onContinue()));
    s.appendChild(btns);

    const hint = el('div', 'title-hint');
    hint.innerHTML = CONTROL_HINT.map(([k, v]) => `<b>${k}</b> ${v}`).join('&ensp;·&ensp;');
    s.appendChild(hint);
  }

  // ---------- 미션 선택 (세로 타임라인) ----------
  showMissionSelect(campaign, progress) {
    this._clear();
    this._lastCampaign = campaign;
    this._lastProgress = progress;
    const s = this._screen('menu-missions');

    const panel = el('div', 'ui-panel mission-panel ui-anim-scale');
    panel.appendChild(el('h2', 'mission-head', '작전 해역'));
    panel.appendChild(el('div', 'mission-head-sub', '전라좌수영 — 출전할 해전을 고르십시오'));

    const cleared = progress?.cleared ?? [];
    const nextId = campaign.find((m) => !cleared.includes(m.id))?.id ?? null;

    const list = el('div', 'mission-list');
    for (const m of campaign) {
      const isCleared = cleared.includes(m.id);
      const isNext = m.id === nextId;
      const item = el('div', `mission-item ${isCleared ? 'is-cleared' : isNext ? 'is-next' : 'is-locked'}`);

      item.appendChild(el('div', 'mission-year', m.year ?? ''));
      item.appendChild(el('div', 'mission-node'));
      const titles = el('div', 'mission-titles');
      titles.appendChild(el('div', 'mission-title', m.title));
      if (m.subtitle) titles.appendChild(el('div', 'mission-subtitle', m.subtitle));
      item.appendChild(titles);
      item.appendChild(el('div', 'mission-mark', isCleared ? '✔' : isNext ? '➤' : '🔒'));

      if (isNext || isCleared) item.addEventListener('click', () => this.cb.onSelectMission(m.id));
      list.appendChild(item);
    }
    panel.appendChild(list);

    const foot = el('div', 'mission-foot');
    foot.appendChild(this._btn('본진으로', 'ui-btn-small', () => this.cb.onToTitle()));
    panel.appendChild(foot);
    s.appendChild(panel);
  }

  // ---------- 브리핑 ----------
  showBriefing(mission) {
    this._clear();
    const s = this._screen('menu-briefing');
    const panel = el('div', 'ui-panel briefing-panel ui-anim-up');

    panel.appendChild(el('div', 'briefing-year', mission.year ?? ''));
    panel.appendChild(el('h2', 'briefing-title', mission.title));
    if (mission.subtitle) panel.appendChild(el('div', 'briefing-subtitle', mission.subtitle));

    const body = el('div', 'briefing-body');
    for (const para of mission.briefing ?? []) body.appendChild(el('p', null, para));

    const obj = el('div', 'briefing-objectives');
    obj.appendChild(el('h4', null, '작전 목표'));
    if (mission.objectives?.main) obj.appendChild(el('div', null, `— ${mission.objectives.main}`));
    if (mission.objectives?.sub) obj.appendChild(el('div', 'obj-sub', `— ${mission.objectives.sub}`));
    body.appendChild(obj);

    if (mission.diaryQuote) {
      const diary = el('div', 'briefing-diary');
      diary.appendChild(el('p', null, mission.diaryQuote));
      body.appendChild(diary);
    }
    panel.appendChild(body);

    const actions = el('div', 'briefing-actions');
    actions.appendChild(this._btn('물러나기', 'ui-btn-small', () => {
      if (this._lastCampaign) this.showMissionSelect(this._lastCampaign, this._lastProgress);
      else this.cb.onToTitle();
    }));
    actions.appendChild(this._btn('출전', 'ui-btn-primary', () => this.cb.onStartBattle()));
    panel.appendChild(actions);
    s.appendChild(panel);
  }

  // ---------- 일시정지 ----------
  showPause() {
    if (this._pauseEl) return;
    const p = el('div', 'pause-screen');
    p.appendChild(el('div', 'pause-title', '일시 정지'));
    const btns = el('div', 'pause-buttons');
    btns.appendChild(this._btn('전투 계속', 'ui-btn-primary', () => this.cb.onResume()));
    btns.appendChild(this._btn('본진으로', 'ui-btn-danger', () => {
      this.hidePause();
      this.cb.onToTitle();
    }));
    p.appendChild(btns);
    this.root.appendChild(p);
    this._pauseEl = p;
  }

  hidePause() {
    if (this._pauseEl) { this._pauseEl.remove(); this._pauseEl = null; }
  }

  // ---------- 승전 ----------
  showVictory(mission, stats) {
    this._clear();
    const s = this._screen('menu-victory');
    const panel = el('div', 'ui-panel result-panel result-victory ui-anim-scale');

    panel.appendChild(el('div', 'result-seal', '승 전'));
    panel.appendChild(el('div', 'result-mission', `— ${mission.title} —`));
    if (mission.victoryText) panel.appendChild(el('p', 'result-flavor', mission.victoryText));

    const grid = el('div', 'result-stats');
    const stat = (v, label) => {
      const d = el('div', 'result-stat');
      d.appendChild(el('b', null, String(v)));
      d.appendChild(el('span', null, label));
      return d;
    };
    const mm = Math.floor((stats.time ?? 0) / 60);
    const ss = String(Math.max(0, Math.round((stats.time ?? 0) % 60))).padStart(2, '0');
    grid.appendChild(stat(`${stats.sunk ?? 0}척`, '격침'));
    grid.appendChild(stat(`${mm}:${ss}`, '소요 시간'));
    grid.appendChild(stat(`${stats.hpLeft ?? 0}%`, '기함 내구'));
    panel.appendChild(grid);

    const actions = el('div', 'result-actions');
    actions.appendChild(this._btn('다음', 'ui-btn-primary', () => this.cb.onNext()));
    actions.appendChild(this._btn('본진으로', 'ui-btn-small', () => this.cb.onToTitle()));
    panel.appendChild(actions);
    s.appendChild(panel);
  }

  // ---------- 패전 ----------
  showDefeat(mission) {
    this._clear();
    const s = this._screen('menu-defeat');
    const panel = el('div', 'ui-panel result-panel result-defeat ui-anim-scale');

    panel.appendChild(el('div', 'result-seal', '패 전'));
    panel.appendChild(el('div', 'result-mission', `— ${mission.title} —`));
    panel.appendChild(el('p', 'result-flavor', mission.defeatText ?? '기함이 침몰하였다. 바다는 아직 우리의 것이 아니다.'));

    const actions = el('div', 'result-actions');
    actions.appendChild(this._btn('재도전', 'ui-btn-primary', () => this.cb.onRetry()));
    actions.appendChild(this._btn('본진으로', 'ui-btn-small', () => this.cb.onToTitle()));
    panel.appendChild(actions);
    s.appendChild(panel);
  }

  // ---------- 엔딩 ----------
  showEnding() {
    this._clear();
    const s = this._screen('menu-ending');
    const panel = el('div', 'ui-panel ending-panel ui-anim-scale');

    panel.appendChild(el('h2', 'ending-title', '칠 년 전쟁의 끝'));

    const scroll = el('div', 'ending-scroll');
    const tl = el('div', 'ending-timeline');
    const rows = [
      ['1592. 4.', '왜군, 부산포 상륙. 임진왜란 발발.'],
      ['1592. 5.', '옥포 해전 — 조선 수군 첫 승전. 적선 26척 격파.'],
      ['1592. 7.', '한산도 대첩 — 학익진으로 왜 수군 주력을 섬멸.'],
      ['1597. 2.', '이순신, 모함으로 파직되어 백의종군.'],
      ['1597. 9.', '명량 해전 — 열세 척으로 백삼십여 척을 물리치다.'],
      ['1598.11.', '노량 해전 — 마지막 싸움. 통제사, 관음포에서 전사.'],
      ['1598.12.', '왜군 철수. 칠 년의 전쟁이 끝나다.'],
    ];
    for (const [y, t] of rows) {
      const row = el('div', 'ending-tl-row');
      row.appendChild(el('b', null, y));
      row.appendChild(el('span', null, t));
      tl.appendChild(row);
    }
    scroll.appendChild(tl);

    const ded = el('p', 'ending-dedication');
    ded.innerHTML =
      '『싸움이 급하니, 나의 죽음을 알리지 마라.』<br>' +
      '<em>戰方急 愼勿言我死</em><br><br>' +
      '스물세 번 싸워 스물세 번 이긴 바다.<br>' +
      '그 바다를 지킨 모든 이름 없는 수군에게 이 항해를 바칩니다.';
    scroll.appendChild(ded);
    panel.appendChild(scroll);

    const actions = el('div', 'result-actions');
    actions.appendChild(this._btn('처음으로', 'ui-btn-primary', () => this.cb.onToTitle()));
    panel.appendChild(actions);
    s.appendChild(panel);
  }

  hideAll() {
    this._clear();
  }

  // ---------- 페이드 전환 ----------
  _fadeTo(opacity, seconds) {
    return new Promise((resolve) => {
      const f = this._fade;
      f.style.transition = `opacity ${seconds}s ease`;
      f.style.pointerEvents = opacity > 0.5 ? 'auto' : 'none';
      // 강제 리플로우로 트랜지션 보장
      void f.offsetWidth;
      f.style.opacity = String(opacity);
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        f.removeEventListener('transitionend', finish);
        resolve();
      };
      f.addEventListener('transitionend', finish);
      setTimeout(finish, seconds * 1000 + 120);
    });
  }

  fadeBlack(seconds = 0.6) { return this._fadeTo(1, seconds); }
  fadeIn(seconds = 0.6) { return this._fadeTo(0, seconds); }
}
