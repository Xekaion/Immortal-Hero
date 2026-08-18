import { input } from '../core/input.js';

const SIL = '#07090c';

const SPEAKERS = {
  yi: { name: '이순신', tag: '조선 수군 대장', accent: '#c9a227', bg: '#232b36' },
  gwon: { name: '권준', tag: '순천부사', accent: '#3f6b8e', bg: '#1f2833' },
  eo: { name: '어영담', tag: '광양현감', accent: '#4a7a52', bg: '#20302a' },
  song: { name: '송희립', tag: '군관', accent: '#a2683a', bg: '#2b2620' },
  won: { name: '원균', tag: '경상우수사', accent: '#7a2f2f', bg: '#2d2020' },
  king: { name: '선조', tag: '조선 국왕', accent: '#b5892f', bg: '#2e2230' },
  ryu: { name: '류성룡', tag: '영의정', accent: '#31518a', bg: '#202a38' },
  wakizaka: { name: '와키자카 야스하루', tag: '왜 수군장', accent: '#8a2b2b', bg: '#342222' },
  kurushima: { name: '구루시마 미치후사', tag: '왜 수군 선봉장', accent: '#5b3a7a', bg: '#2c2233' },
  '준사': { name: '준사', tag: '항왜', accent: '#5a7a8a', bg: '#252e33' },
};

const MOODS = {
  calm: '#c9a227',
  grim: '#6f7f8f',
  resolve: '#e3b94e',
  fury: '#b03a2e',
};

function svgWrap(id, bg, accent, inner) {
  return (
    '<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    `<defs><radialGradient id="dlg-g-${id}" cx="50%" cy="35%" r="78%">` +
    `<stop offset="0%" stop-color="${bg}"/><stop offset="100%" stop-color="#0d0f13"/>` +
    '</radialGradient></defs>' +
    `<rect width="120" height="120" fill="url(#dlg-g-${id})"/>` +
    inner +
    `<rect x="1.5" y="1.5" width="117" height="117" fill="none" stroke="${accent}" stroke-opacity="0.35" stroke-width="1.5"/>` +
    '</svg>'
  );
}

function baseBody(accent, wide = false) {
  const shoulders = wide
    ? 'M8 120 C18 84 40 74 60 74 C80 74 102 84 112 120 Z'
    : 'M14 120 C22 88 42 76 60 76 C78 76 98 88 106 120 Z';
  return (
    `<path d="${shoulders}" fill="${SIL}" stroke="${accent}" stroke-opacity="0.5" stroke-width="1.4"/>` +
    `<circle cx="60" cy="52" r="15" fill="${SIL}" stroke="${accent}" stroke-opacity="0.4" stroke-width="1.1"/>`
  );
}

function studs(accent) {
  const pts = [
    [44, 92], [52, 88], [60, 86], [68, 88], [76, 92],
    [42, 102], [51, 98], [60, 96], [69, 98], [78, 102],
  ];
  return pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.7" fill="${accent}" fill-opacity="0.85"/>`).join('');
}

function jeonrip(accent, knob = true, plume = false) {
  let s =
    `<ellipse cx="60" cy="41" rx="30" ry="6" fill="${SIL}" stroke="${accent}" stroke-opacity="0.6" stroke-width="1.2"/>` +
    `<path d="M45 41 C45 25 75 25 75 41 Z" fill="${SIL}" stroke="${accent}" stroke-opacity="0.5" stroke-width="1.1"/>` +
    `<path d="M48 46 L54 66 M72 46 L66 66" stroke="${accent}" stroke-opacity="0.4" stroke-width="1.1" fill="none"/>`;
  if (knob) s += `<circle cx="60" cy="23" r="3" fill="${accent}"/>`;
  if (plume) s += `<path d="M60 23 C65 14 71 11 76 11" stroke="${accent}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
  return s;
}

function kabuto(accent) {
  return (
    `<path d="M42 44 C42 27 78 27 78 44 Z" fill="${SIL}" stroke="${accent}" stroke-opacity="0.6" stroke-width="1.2"/>` +
    `<path d="M42 44 C33 40 29 33 31 26 C38 31 42 34 45 39 Z" fill="${SIL}" stroke="${accent}" stroke-opacity="0.5" stroke-width="1"/>` +
    `<path d="M78 44 C87 40 91 33 89 26 C82 31 78 34 75 39 Z" fill="${SIL}" stroke="${accent}" stroke-opacity="0.5" stroke-width="1"/>` +
    `<rect x="20" y="84" width="15" height="18" rx="2" fill="${SIL}" stroke="${accent}" stroke-opacity="0.5" stroke-width="1"/>` +
    `<rect x="85" y="84" width="15" height="18" rx="2" fill="${SIL}" stroke="${accent}" stroke-opacity="0.5" stroke-width="1"/>`
  );
}

const PORTRAITS = {
  yi(a, bg) {
    return svgWrap('yi', bg, a,
      baseBody(a) + studs(a) + jeonrip(a, true, true) +
      `<path d="M52 108 L60 100 L68 108 L60 116 Z" fill="none" stroke="${a}" stroke-opacity="0.9" stroke-width="1.4"/>`
    );
  },
  gwon(a, bg) {
    return svgWrap('gwon', bg, a,
      baseBody(a) +
      `<path d="M38 84 L84 116" stroke="${a}" stroke-opacity="0.55" stroke-width="5"/>` +
      jeonrip(a, false) +
      `<rect x="57" y="28" width="6" height="6" transform="rotate(45 60 31)" fill="${a}"/>`
    );
  },
  eo(a, bg) {
    return svgWrap('eo', bg, a,
      baseBody(a) +
      `<path d="M53 63 C55 77 65 77 67 63 C63 69 57 69 53 63 Z" fill="${SIL}" stroke="${a}" stroke-opacity="0.35" stroke-width="0.8"/>` +
      `<ellipse cx="60" cy="44" rx="31" ry="4.5" fill="${SIL}" stroke="${a}" stroke-opacity="0.6" stroke-width="1.1"/>` +
      `<path d="M51 44 L53 24 L67 24 L69 44 Z" fill="${SIL}" stroke="${a}" stroke-opacity="0.5" stroke-width="1"/>` +
      `<path d="M50 92 Q60 84 70 92 M46 102 Q60 92 74 102" stroke="${a}" stroke-opacity="0.5" stroke-width="1.2" fill="none"/>`
    );
  },
  song(a, bg) {
    return svgWrap('song', bg, a,
      baseBody(a) +
      `<rect x="45" y="39" width="30" height="6" rx="3" fill="${SIL}" stroke="${a}" stroke-opacity="0.6" stroke-width="1.1"/>` +
      `<circle cx="79" cy="42" r="3" fill="${SIL}" stroke="${a}" stroke-opacity="0.6" stroke-width="1"/>` +
      `<path d="M84 96 L104 108 M104 96 L84 108" stroke="${a}" stroke-opacity="0.85" stroke-width="2.4" stroke-linecap="round"/>`
    );
  },
  won(a, bg) {
    return svgWrap('won', bg, a,
      baseBody(a, true) +
      `<path d="M40 84 L80 112 M80 84 L40 112" stroke="${a}" stroke-opacity="0.5" stroke-width="3.4"/>` +
      `<g transform="rotate(-6 60 40)">${jeonrip(a, true)}</g>`
    );
  },
  king(a, bg) {
    return svgWrap('king', bg, a,
      baseBody(a) +
      `<ellipse cx="49" cy="26" rx="5" ry="9" fill="${SIL}" stroke="${a}" stroke-opacity="0.6" stroke-width="1"/>` +
      `<ellipse cx="71" cy="26" rx="5" ry="9" fill="${SIL}" stroke="${a}" stroke-opacity="0.6" stroke-width="1"/>` +
      `<path d="M46 44 C46 29 74 29 74 44 Z" fill="${SIL}" stroke="${a}" stroke-opacity="0.55" stroke-width="1.1"/>` +
      `<rect x="44" y="40" width="32" height="7" rx="2" fill="${SIL}" stroke="${a}" stroke-opacity="0.6" stroke-width="1"/>` +
      `<circle cx="60" cy="98" r="13" fill="none" stroke="${a}" stroke-opacity="0.85" stroke-width="1.4"/>` +
      `<path d="M60 91 c7 1 9 8 3 12 c-5 3 -11 -1 -9 -6" fill="none" stroke="${a}" stroke-opacity="0.8" stroke-width="1.3"/>`
    );
  },
  ryu(a, bg) {
    return svgWrap('ryu', bg, a,
      baseBody(a) +
      `<ellipse cx="33" cy="42" rx="10" ry="4" fill="${SIL}" stroke="${a}" stroke-opacity="0.6" stroke-width="1"/>` +
      `<ellipse cx="87" cy="42" rx="10" ry="4" fill="${SIL}" stroke="${a}" stroke-opacity="0.6" stroke-width="1"/>` +
      `<path d="M47 44 C47 30 73 30 73 44 Z" fill="${SIL}" stroke="${a}" stroke-opacity="0.55" stroke-width="1.1"/>` +
      `<rect x="46" y="41" width="28" height="5" rx="2" fill="${SIL}" stroke="${a}" stroke-opacity="0.55" stroke-width="1"/>` +
      `<path d="M60 78 L60 112 M50 86 Q60 80 70 86" stroke="${a}" stroke-opacity="0.45" stroke-width="1.2" fill="none"/>`
    );
  },
  wakizaka(a, bg) {
    return svgWrap('wakizaka', bg, a,
      baseBody(a) + kabuto(a) +
      `<path d="M49 26 C53 17 67 17 71 26 C66 21 54 21 49 26 Z" fill="${a}" fill-opacity="0.95"/>`
    );
  },
  kurushima(a, bg) {
    return svgWrap('kurushima', bg, a,
      baseBody(a) + kabuto(a) +
      `<path d="M52 28 C48 18 42 12 35 9 C41 18 46 24 50 29 Z" fill="${a}" fill-opacity="0.9"/>` +
      `<path d="M68 28 C72 18 78 12 85 9 C79 18 74 24 70 29 Z" fill="${a}" fill-opacity="0.9"/>` +
      `<circle cx="94" cy="99" r="11" fill="none" stroke="${a}" stroke-opacity="0.8" stroke-width="1.3"/>` +
      `<path d="M86 101 q4 -6 8 0 q4 -6 8 0" fill="none" stroke="${a}" stroke-opacity="0.8" stroke-width="1.3"/>`
    );
  },
  '준사'(a, bg) {
    return svgWrap('junsa', bg, a,
      baseBody(a) +
      `<circle cx="60" cy="31" r="4.5" fill="${SIL}" stroke="${a}" stroke-opacity="0.6" stroke-width="1"/>` +
      `<path d="M56 36 L64 36" stroke="${a}" stroke-opacity="0.6" stroke-width="1.4"/>` +
      `<path d="M46 88 L74 88 M44 96 L76 96 M44 104 L76 104" stroke="${a}" stroke-opacity="0.5" stroke-width="1.4"/>`
    );
  },
};

function portraitFor(speaker) {
  const s = SPEAKERS[speaker];
  const accent = s?.accent ?? '#c9a227';
  const bg = s?.bg ?? '#22262e';
  const fn = PORTRAITS[speaker];
  if (fn) return fn(accent, bg);
  return svgWrap('gen', bg, accent, baseBody(accent) + `<circle cx="60" cy="96" r="10" fill="none" stroke="${accent}" stroke-opacity="0.7" stroke-width="1.3"/>`);
}

const CSS = `
.dlg-overlay{position:fixed;inset:0;z-index:60;opacity:0;pointer-events:none;transition:opacity .35s ease;user-select:none;-webkit-user-select:none;font-family:'Noto Sans KR','Malgun Gothic',sans-serif;}
.dlg-overlay.dlg-on{opacity:1;pointer-events:auto;}
.dlg-dim{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 42%,rgba(0,0,0,.06) 0%,rgba(0,0,0,.34) 100%);}
.dlg-bar{position:absolute;left:0;right:0;height:0;background:linear-gradient(#000,#000);transition:height .5s cubic-bezier(.4,0,.2,1);}
.dlg-bar-top{top:0;background:linear-gradient(rgba(0,0,0,.96),rgba(0,0,0,.7));}
.dlg-bar-bottom{bottom:0;background:linear-gradient(rgba(0,0,0,.7),rgba(0,0,0,.96));}
.dlg-on .dlg-bar{height:64px;}
.dlg-skip{position:absolute;top:76px;right:26px;font-size:12px;letter-spacing:.08em;color:rgba(233,224,205,.55);text-shadow:0 1px 3px rgba(0,0,0,.8);}
.dlg-skip b{color:rgba(226,197,110,.8);font-weight:600;}

.dlg-box{position:absolute;left:50%;bottom:88px;transform:translateX(-50%) translateY(14px);width:min(940px,92vw);display:flex;gap:18px;align-items:stretch;padding:16px 22px 14px 16px;border-radius:4px;
  background:linear-gradient(163deg,rgba(16,13,9,.93),rgba(28,22,14,.9) 55%,rgba(14,12,9,.94));
  border:1px solid var(--dlg-accent,#c9a227);
  box-shadow:0 8px 40px rgba(0,0,0,.65),0 0 22px -6px var(--dlg-glow,rgba(201,162,39,.28)),inset 0 0 60px rgba(0,0,0,.5);
  opacity:0;transition:opacity .3s ease,transform .3s ease,border-color .4s ease,box-shadow .4s ease;}
.dlg-box::before{content:'';position:absolute;inset:4px;border:1px solid var(--dlg-accent,#c9a227);opacity:.28;border-radius:2px;pointer-events:none;}
.dlg-box.dlg-vis{opacity:1;transform:translateX(-50%) translateY(0);}
.dlg-box::after{content:'';position:absolute;left:14px;right:14px;top:0;height:1px;background:linear-gradient(90deg,transparent,var(--dlg-accent,#c9a227),transparent);opacity:.5;}

.dlg-portrait{flex:0 0 92px;width:92px;height:92px;align-self:center;border:1px solid var(--dlg-accent,#c9a227);border-radius:2px;overflow:hidden;box-shadow:0 0 14px -3px var(--dlg-glow,rgba(201,162,39,.35)),inset 0 0 10px rgba(0,0,0,.6);background:#0d0f13;}
.dlg-portrait svg{display:block;width:100%;height:100%;}
.dlg-portrait.dlg-pop{animation:dlgPop .32s ease;}
@keyframes dlgPop{0%{transform:scale(.92);filter:brightness(1.7);}100%{transform:scale(1);filter:brightness(1);}}

.dlg-body{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center;padding:2px 0;}
.dlg-namerow{display:flex;align-items:baseline;gap:10px;margin-bottom:7px;}
.dlg-name{font-family:'Noto Serif KR','Nanum Myeongjo','Batang',serif;font-size:19px;font-weight:700;letter-spacing:.06em;color:var(--dlg-accent,#c9a227);text-shadow:0 1px 4px rgba(0,0,0,.8);}
.dlg-tag{font-size:11.5px;letter-spacing:.12em;color:rgba(226,215,190,.5);}
.dlg-namerow::after{content:'';flex:1;height:1px;align-self:center;background:linear-gradient(90deg,var(--dlg-accent,#c9a227),transparent);opacity:.35;}
.dlg-text{font-size:16.5px;line-height:1.72;color:#ece4d2;min-height:3.5em;text-shadow:0 1px 3px rgba(0,0,0,.7);word-break:keep-all;}

.dlg-narr{position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);width:min(880px,90vw);text-align:center;opacity:0;transition:opacity .35s ease;pointer-events:none;}
.dlg-narr.dlg-vis{opacity:1;}
.dlg-narr-text{font-family:'Noto Serif KR','Nanum Myeongjo','Batang',serif;font-size:21px;line-height:1.9;letter-spacing:.03em;color:#eee6d4;text-shadow:0 2px 10px rgba(0,0,0,.9),0 0 26px rgba(0,0,0,.7);word-break:keep-all;min-height:2em;}
.dlg-narr-orn{margin:0 auto 16px;width:150px;height:10px;opacity:.6;background:
  radial-gradient(circle at 50% 50%,var(--dlg-accent,#c9a227) 0 2px,transparent 2.5px),
  linear-gradient(90deg,transparent,var(--dlg-accent,#c9a227) 30%,var(--dlg-accent,#c9a227) 70%,transparent) 50% 50%/100% 1px no-repeat;}

.dlg-hint{position:absolute;right:20px;bottom:10px;font-size:12px;color:var(--dlg-accent,#c9a227);opacity:0;transition:opacity .2s;}
.dlg-hint.dlg-vis{opacity:.9;animation:dlgBlink 1.1s ease-in-out infinite;}
@keyframes dlgBlink{0%,100%{opacity:.9;}50%{opacity:.25;}}
.dlg-narr .dlg-hint{position:static;display:block;margin-top:14px;text-align:center;}
`;

export class DialogueUI {
  constructor(rootEl) {
    this.root = rootEl;
    this._active = false;
    this._lines = [];
    this._idx = -1;
    this._typing = false;
    this._timer = 0;
    this._resolve = null;
    this._lastSpeaker = null;

    if (!document.getElementById('dlg-style')) {
      const st = document.createElement('style');
      st.id = 'dlg-style';
      st.textContent = CSS;
      document.head.appendChild(st);
    }

    this.overlay = document.createElement('div');
    this.overlay.className = 'dlg-overlay';
    this.overlay.innerHTML = `
      <div class="dlg-dim"></div>
      <div class="dlg-bar dlg-bar-top"></div>
      <div class="dlg-bar dlg-bar-bottom"></div>
      <div class="dlg-skip">Space·클릭 <b>진행</b> &nbsp;│&nbsp; Esc <b>건너뛰기</b></div>
      <div class="dlg-narr">
        <div class="dlg-narr-orn"></div>
        <div class="dlg-narr-text"></div>
        <div class="dlg-hint">▼</div>
      </div>
      <div class="dlg-box">
        <div class="dlg-portrait"></div>
        <div class="dlg-body">
          <div class="dlg-namerow"><span class="dlg-name"></span><span class="dlg-tag"></span></div>
          <div class="dlg-text"></div>
        </div>
        <div class="dlg-hint">▼</div>
      </div>`;
    this.root.appendChild(this.overlay);

    this.box = this.overlay.querySelector('.dlg-box');
    this.narr = this.overlay.querySelector('.dlg-narr');
    this.narrText = this.overlay.querySelector('.dlg-narr-text');
    this.portraitEl = this.overlay.querySelector('.dlg-portrait');
    this.nameEl = this.overlay.querySelector('.dlg-name');
    this.tagEl = this.overlay.querySelector('.dlg-tag');
    this.textEl = this.overlay.querySelector('.dlg-text');
    this.hints = [...this.overlay.querySelectorAll('.dlg-hint')];

    this.overlay.addEventListener('click', (e) => {
      if (!this._active) return;
      e.stopPropagation();
      this._advance();
    });

    this._onKey = (e) => {
      if (!this._active) return;
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        input.pressed(e.code); // 전투/메뉴로 키 에지가 새지 않도록 소비
        this._advance();
      } else if (e.code === 'Escape') {
        e.preventDefault();
        input.pressed('Escape');
        this._skipAll();
      }
    };
    window.addEventListener('keydown', this._onKey);
  }

  get active() {
    return this._active;
  }

  play(lines) {
    if (!lines || lines.length === 0) return Promise.resolve();
    if (this._active) this._finish();
    return new Promise((resolve) => {
      this._resolve = resolve;
      this._lines = lines;
      this._idx = -1;
      this._active = true;
      this._lastSpeaker = null;
      this.overlay.classList.add('dlg-on');
      this._advance();
    });
  }

  _advance() {
    if (this._typing) {
      this._completeLine();
      return;
    }
    this._idx++;
    if (this._idx >= this._lines.length) {
      this._finish();
      return;
    }
    this._showLine(this._lines[this._idx]);
  }

  _showLine(line) {
    clearTimeout(this._timer);
    const isNarr = line.speaker === 'narrator';
    const mood = MOODS[line.mood] ?? MOODS.calm;
    this.overlay.style.setProperty('--dlg-accent', mood);
    this.overlay.style.setProperty('--dlg-glow', mood + '55');
    this._setHints(false);

    if (isNarr) {
      this.box.classList.remove('dlg-vis');
      this.narr.classList.add('dlg-vis');
      this._target = this.narrText;
      this._lastSpeaker = null;
    } else {
      this.narr.classList.remove('dlg-vis');
      this.box.classList.add('dlg-vis');
      this._target = this.textEl;
      const info = SPEAKERS[line.speaker] ?? { name: line.speaker, tag: '', accent: '#c9a227' };
      this.nameEl.textContent = info.name;
      this.tagEl.textContent = info.tag ?? '';
      if (this._lastSpeaker !== line.speaker) {
        this._lastSpeaker = line.speaker;
        this.portraitEl.innerHTML = portraitFor(line.speaker);
        this.portraitEl.classList.remove('dlg-pop');
        void this.portraitEl.offsetWidth;
        this.portraitEl.classList.add('dlg-pop');
      }
    }
    this._typeText(line.text);
  }

  _typeText(text) {
    const chars = Array.from(text);
    this._fullText = text;
    this._target.textContent = '';
    this._typing = true;
    let i = 0;
    const step = () => {
      if (!this._typing) return;
      if (i >= chars.length) {
        this._typing = false;
        this._setHints(true);
        return;
      }
      const ch = chars[i++];
      this._target.textContent += ch;
      let d = 22;
      if ('….。!?！？'.includes(ch)) d = 190;
      else if (',—;:、'.includes(ch)) d = 90;
      this._timer = setTimeout(step, d);
    };
    step();
  }

  _completeLine() {
    clearTimeout(this._timer);
    this._typing = false;
    if (this._target) this._target.textContent = this._fullText ?? '';
    this._setHints(true);
  }

  _setHints(on) {
    for (const h of this.hints) h.classList.toggle('dlg-vis', on);
  }

  _skipAll() {
    this._finish();
  }

  _finish() {
    clearTimeout(this._timer);
    this._typing = false;
    this._active = false;
    this.overlay.classList.remove('dlg-on');
    this.box.classList.remove('dlg-vis');
    this.narr.classList.remove('dlg-vis');
    this._setHints(false);
    const r = this._resolve;
    this._resolve = null;
    if (r) r();
  }
}
