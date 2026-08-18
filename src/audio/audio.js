// 프로시저럴 WebAudio 엔진 — 샘플 파일 없이 전 사운드/음악을 합성한다.

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 계면조(라-도-레-미-솔), 평조(솔-라-도-레-미) 펜타토닉
const SCALES = {
  gyemyeon: [0, 3, 5, 7, 10],
  pyeong: [0, 2, 5, 7, 9],
};

// 트랙별 고정 프레이즈: [박 오프셋, 음계 도수, 길이(박), 세기]
const PH = {
  title: [
    [[0, 2, 2, 0.5], [2, 3, 1, 0.42], [3, 2, 1, 0.4]],
    [[0, 4, 1.5, 0.52], [1.5, 3, 0.5, 0.4], [2, 2, 1.5, 0.46], [3.5, 1, 0.5, 0.35]],
    [[0, 5, 2, 0.55], [2, 4, 1, 0.45], [3, 3, 1, 0.42]],
    [[0, 2, 1, 0.45], [1, 1, 1, 0.4], [2, 0, 2, 0.5]],
  ],
  story: [
    [[0.5, 2, 1.5, 0.35], [2, 1, 2, 0.32]],
    [[0, 3, 2, 0.36], [2.5, 2, 1.5, 0.3]],
    [[1, 0, 3, 0.34]],
  ],
  battle: [
    [[0, 7, 0.5, 0.6], [0.5, 6, 0.5, 0.55], [1, 5, 0.5, 0.58], [1.5, 4, 0.5, 0.5], [2, 5, 1, 0.6], [3, 3, 1, 0.55]],
    [[0, 4, 0.5, 0.58], [0.5, 5, 0.5, 0.55], [1, 4, 0.5, 0.55], [1.5, 3, 0.5, 0.5], [2, 4, 1.5, 0.6], [3.5, 2, 0.5, 0.5]],
    [[0, 5, 1, 0.62], [1, 7, 1, 0.64], [2, 6, 0.5, 0.55], [2.5, 5, 0.5, 0.52], [3, 4, 1, 0.58]],
    [[0, 3, 0.5, 0.55], [0.5, 4, 0.5, 0.52], [1, 3, 0.5, 0.5], [1.5, 2, 0.5, 0.48], [2, 0, 2, 0.6]],
  ],
  tense: [
    [[0, 3, 3, 0.4]],
    [[0.5, 4, 2.5, 0.42]],
    [[0, 0, 3.5, 0.38]],
  ],
  victory: [
    [[0, 0, 0.5, 0.6], [0.5, 1, 0.5, 0.55], [1, 2, 1, 0.62], [2, 4, 2, 0.68]],
    [[0, 4, 0.5, 0.6], [0.5, 5, 0.5, 0.58], [1, 7, 1.5, 0.68], [2.5, 5, 0.5, 0.5], [3, 4, 1, 0.6]],
    [[0, 2, 1, 0.6], [1, 4, 1, 0.62], [2, 7, 2, 0.7]],
    [[0, 5, 1, 0.62], [1, 4, 0.5, 0.55], [1.5, 2, 0.5, 0.5], [2, 0, 2, 0.6]],
  ],
  defeat: [
    [[0, 4, 2, 0.42], [2, 3, 2, 0.38]],
    [[0, 2, 2, 0.4], [2, 1, 2, 0.36]],
    [[0, 3, 1.5, 0.38], [1.5, 1, 1, 0.34], [2.5, 0, 1.5, 0.4]],
  ],
  ending: [
    [[0, 5, 2, 0.46], [2, 4, 1, 0.4], [3, 3, 1, 0.38]],
    [[0, 2, 1.5, 0.42], [1.5, 3, 0.5, 0.36], [2, 2, 2, 0.44]],
    [[0, 4, 2, 0.44], [2, 5, 2, 0.48]],
    [[0, 1, 1, 0.38], [1, 2, 1, 0.36], [2, 0, 2, 0.46]],
  ],
};

// 북 패턴(8분음표 8슬롯): [종류(1=덩/깊은음, 2=따/림), 세기]
const DR = {
  battle: [[1, 0.95], null, [2, 0.5], [1, 0.65], [1, 0.9], null, [2, 0.55], [2, 0.4]],
  battleFill: [[1, 0.95], null, [2, 0.5], [1, 0.7], [2, 0.55], [2, 0.65], [2, 0.8], [1, 0.95]],
  battleGeo: [1, 0, 1, 0, 3, 0, 1, 1],
  victory: [[1, 0.8], null, [2, 0.45], null, [1, 0.6], [1, 0.7], [2, 0.5], null],
};

const TRACK_CFG = {
  title: { seed: 101, bpm: 45, beats: 4, scale: 'gyemyeon', root: 220, level: 0.75, verb: 0.34 },
  story: { seed: 202, bpm: 50, beats: 4, scale: 'gyemyeon', root: 220, level: 0.55, verb: 0.3 },
  battle: { seed: 303, bpm: 138, beats: 4, scale: 'gyemyeon', root: 246.94, level: 0.8, verb: 0.18 },
  tense: { seed: 404, bpm: 55, beats: 4, scale: 'gyemyeon', root: 207.65, level: 0.62, verb: 0.3 },
  victory: { seed: 505, bpm: 92, beats: 4, scale: 'pyeong', root: 196, level: 0.8, verb: 0.26 },
  defeat: { seed: 606, bpm: 44, beats: 4, scale: 'gyemyeon', root: 196, level: 0.6, verb: 0.34 },
  ending: { seed: 707, bpm: 52, beats: 4, scale: 'gyemyeon', root: 164.81, level: 0.7, verb: 0.4 },
};

class AudioEngine {
  constructor() {
    this.ctx = null;
    this._current = null;
    this._wantMusic = null;
    this._tracks = [];
    this._timer = null;
    this._amb = null;
    this._ambLevel = 0;
    this._wantAmb = false;
    this._voices = 0;
    this._last = new Map();
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) || null;
    if (!AC) return;
    let ctx = null;
    try { ctx = new AC(); } catch { return; }
    this.ctx = ctx;

    const len = Math.floor(ctx.sampleRate * 4);
    this._noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = this._noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;

    // 마스터 체인: master gain → compressor → destination
    this.masterGain = this._g(0.9);
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14;
    this.comp.knee.value = 18;
    this.comp.ratio.value = 5;
    this.comp.attack.value = 0.003;
    this.comp.release.value = 0.24;
    this.masterGain.connect(this.comp);
    this.comp.connect(ctx.destination);

    // 리버브: 2탭 크로스 피드백 딜레이
    this.verbIn = this._g(1);
    const dA = ctx.createDelay(1); dA.delayTime.value = 0.149;
    const dB = ctx.createDelay(1); dB.delayTime.value = 0.223;
    const lpA = this._f('lowpass', 2600, 0.5);
    const lpB = this._f('lowpass', 2000, 0.5);
    const fbA = this._g(0.36);
    const fbB = this._g(0.33);
    this.verbIn.connect(dA); this.verbIn.connect(dB);
    dA.connect(lpA); dB.connect(lpB);
    lpA.connect(fbA); fbA.connect(dB);
    lpB.connect(fbB); fbB.connect(dA);
    const verbOut = this._g(0.55);
    lpA.connect(verbOut); lpB.connect(verbOut);
    verbOut.connect(this.masterGain);

    // 버스: 음악/앰비언스는 duck 노드를 거친다
    this.duckGain = this._g(1);
    this.duckGain.connect(this.masterGain);
    this.musicBus = this._g(0.8);
    this.musicBus.connect(this.duckGain);
    this.ambBus = this._g(1);
    this.ambBus.connect(this.duckGain);
    this.sfxBus = this._g(1);
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(257);
    for (let i = 0; i < 257; i++) {
      const x = i / 128 - 1;
      curve[i] = Math.tanh(x * 1.6) / Math.tanh(1.6);
    }
    shaper.curve = curve;
    this.sfxBus.connect(shaper);
    shaper.connect(this.masterGain);

    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    if (this._wantAmb) { this._wantAmb = false; this._buildAmbience(this._ambLevel); }
    if (this._wantMusic) { const n = this._wantMusic; this._wantMusic = null; this._startTrack(n); }
  }

  // ---------- 공용 헬퍼 ----------
  _g(v = 1) { const n = this.ctx.createGain(); n.gain.value = v; return n; }

  _f(type, freq, q = 1) {
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    return f;
  }

  _noise(t, dur) {
    const s = this.ctx.createBufferSource();
    s.buffer = this._noiseBuf;
    s.loop = true;
    s.start(t, Math.random() * 2);
    if (dur) s.stop(t + dur);
    return s;
  }

  _env(p, t, a, peak, d) {
    p.setValueAtTime(0.0001, t);
    p.linearRampToValueAtTime(Math.max(peak, 0.0002), t + a);
    p.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  _voice(dur, vol = 1, verb = 0, pan = 0) {
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = vol;
    let tail = out;
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      out.connect(p);
      tail = p;
    }
    tail.connect(this.sfxBus);
    let vs = null;
    if (verb > 0) { vs = this._g(verb); out.connect(vs); vs.connect(this.verbIn); }
    this._voices++;
    setTimeout(() => {
      this._voices--;
      try { out.disconnect(); } catch {}
      try { if (tail !== out) tail.disconnect(); } catch {}
      try { if (vs) vs.disconnect(); } catch {}
    }, (dur + 0.4) * 1000);
    return out;
  }

  // ---------- SFX ----------
  play(name, opts = {}) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this._voices > 40) return;
    const last = this._last.get(name);
    if (last !== undefined && now - last < 0.035) return;
    this._last.set(name, now);
    const vol = opts.volume ?? 1;
    const pitch = opts.pitch ?? 1;
    const t = now + 0.002;
    try {
      switch (name) {
        case 'cannon': this._sfxCannon(t, vol, pitch, false); break;
        case 'cannon_far': this._sfxCannon(t, vol, pitch, true); break;
        case 'hit': this._sfxHit(t, vol, pitch); break;
        case 'splash': this._sfxSplash(t, vol, pitch); break;
        case 'explosion': this._sfxExplosion(t, vol, pitch); break;
        case 'ram': this._sfxRam(t, vol, pitch); break;
        case 'creak': this._sfxCreak(t, vol, pitch); break;
        case 'sail': this._sfxSail(t, vol, pitch); break;
        case 'drum': this._sfxDrum(t, vol, pitch); break;
        case 'click': this._sfxClick(t, vol, pitch); break;
        case 'banner': this._sfxBanner(t, vol, pitch); break;
      }
    } catch {}
  }

  _sfxCannon(t, vol, pitch, far) {
    const ctx = this.ctx;
    const p = pitch * (0.93 + Math.random() * 0.14);
    const pan = (Math.random() - 0.5) * (far ? 0.7 : 0.35);
    const out = this._voice(far ? 2.4 : 1.3, vol * (far ? 0.45 : 0.9), far ? 0.55 : 0.25, pan);

    const n = this._noise(t, far ? 1.6 : 0.7);
    const lp = this._f('lowpass', (far ? 900 : 5200) * p, 0.8);
    lp.frequency.setValueAtTime((far ? 900 : 5200) * p, t);
    lp.frequency.exponentialRampToValueAtTime(far ? 110 : 240, t + (far ? 1.3 : 0.5));
    const ng = ctx.createGain();
    this._env(ng.gain, t, 0.003, far ? 0.5 : 0.95, far ? 1.3 : 0.5);
    n.connect(lp); lp.connect(ng); ng.connect(out);

    const o = ctx.createOscillator();
    o.type = 'sine';
    const f0 = (far ? 52 : 76) * p;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.5, t + (far ? 0.9 : 0.5));
    const og = ctx.createGain();
    this._env(og.gain, t, 0.005, far ? 0.7 : 1.1, far ? 1.6 : 0.7);
    o.connect(og); og.connect(out);
    o.start(t); o.stop(t + (far ? 1.9 : 1));

    if (!far) {
      const c = this._noise(t, 0.05);
      const hp = this._f('highpass', 2600, 0.7);
      const cg = ctx.createGain();
      this._env(cg.gain, t, 0.001, 0.5, 0.045);
      c.connect(hp); hp.connect(cg); cg.connect(out);
    }
  }

  _sfxHit(t, vol, pitch) {
    const ctx = this.ctx;
    const p = pitch * (0.9 + Math.random() * 0.2);
    const out = this._voice(0.5, vol * 0.8, 0.15, (Math.random() - 0.5) * 0.5);

    const n = this._noise(t, 0.16);
    const bp = this._f('bandpass', 1700 * p, 1.1);
    const ng = ctx.createGain();
    this._env(ng.gain, t, 0.002, 0.9, 0.13);
    n.connect(bp); bp.connect(ng); ng.connect(out);

    for (const [df, dt2, pk] of [[210, 0, 0.7], [330, 0.025, 0.45], [150, 0.05, 0.5]]) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(df * p, t + dt2);
      o.frequency.exponentialRampToValueAtTime(df * p * 0.7, t + dt2 + 0.1);
      const og = ctx.createGain();
      this._env(og.gain, t + dt2, 0.002, pk, 0.1);
      o.connect(og); og.connect(out);
      o.start(t + dt2); o.stop(t + dt2 + 0.15);
    }
  }

  _sfxSplash(t, vol, pitch) {
    const ctx = this.ctx;
    const out = this._voice(1.1, vol * 0.75, 0.2, (Math.random() - 0.5) * 0.5);

    const n = this._noise(t, 0.9);
    const lp = this._f('lowpass', 3600 * pitch, 0.7);
    lp.frequency.setValueAtTime(3600 * pitch, t);
    lp.frequency.exponentialRampToValueAtTime(260, t + 0.7);
    const ng = ctx.createGain();
    this._env(ng.gain, t, 0.03, 0.8, 0.7);
    n.connect(lp); lp.connect(ng); ng.connect(out);

    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(260 * pitch, t);
    o.frequency.exponentialRampToValueAtTime(90, t + 0.12);
    const og = ctx.createGain();
    this._env(og.gain, t, 0.004, 0.35, 0.12);
    o.connect(og); og.connect(out);
    o.start(t); o.stop(t + 0.2);

    const s = this._noise(t + 0.05, 0.5);
    const hp = this._f('highpass', 1800, 0.7);
    const sg = ctx.createGain();
    this._env(sg.gain, t + 0.05, 0.05, 0.18, 0.4);
    s.connect(hp); hp.connect(sg); sg.connect(out);
  }

  _sfxExplosion(t, vol, pitch) {
    const ctx = this.ctx;
    const out = this._voice(3.2, vol, 0.6, (Math.random() - 0.5) * 0.3);

    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(62 * pitch, t);
    o.frequency.exponentialRampToValueAtTime(26, t + 1.5);
    const og = ctx.createGain();
    this._env(og.gain, t, 0.004, 1.25, 1.8);
    o.connect(og); og.connect(out);
    o.start(t); o.stop(t + 2.2);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = 34 * pitch;
    const subG = ctx.createGain();
    this._env(subG.gain, t, 0.01, 0.8, 2.2);
    sub.connect(subG); subG.connect(out);
    sub.start(t); sub.stop(t + 2.6);

    const n = this._noise(t, 2.2);
    const lp = this._f('lowpass', 2800, 0.7);
    lp.frequency.setValueAtTime(2800, t);
    lp.frequency.exponentialRampToValueAtTime(80, t + 2);
    const ng = ctx.createGain();
    this._env(ng.gain, t, 0.004, 0.95, 1.9);
    n.connect(lp); lp.connect(ng); ng.connect(out);

    const c = this._noise(t + 0.05, 1);
    const bp = this._f('bandpass', 1500, 0.6);
    const cg = ctx.createGain();
    this._env(cg.gain, t + 0.05, 0.01, 0.3, 0.8);
    c.connect(bp); bp.connect(cg); cg.connect(out);
  }

  _sfxRam(t, vol, pitch) {
    const ctx = this.ctx;
    const out = this._voice(1.6, vol * 0.9, 0.3, (Math.random() - 0.5) * 0.3);

    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(60 * pitch, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.4);
    const og = ctx.createGain();
    this._env(og.gain, t, 0.004, 1, 0.6);
    o.connect(og); og.connect(out);
    o.start(t); o.stop(t + 0.8);

    const n = this._noise(t, 0.5);
    const lp = this._f('lowpass', 420, 0.8);
    lp.frequency.setValueAtTime(420, t);
    lp.frequency.exponentialRampToValueAtTime(120, t + 0.4);
    const ng = ctx.createGain();
    this._env(ng.gain, t, 0.005, 0.7, 0.5);
    n.connect(lp); lp.connect(ng); ng.connect(out);

    const cr = ctx.createOscillator();
    cr.type = 'sawtooth';
    cr.frequency.setValueAtTime(130 * pitch, t + 0.05);
    cr.frequency.exponentialRampToValueAtTime(70, t + 0.55);
    const bp = this._f('bandpass', 340, 6);
    const cg = ctx.createGain();
    this._env(cg.gain, t + 0.05, 0.06, 0.3, 0.5);
    cr.connect(bp); bp.connect(cg); cg.connect(out);
    cr.start(t + 0.05); cr.stop(t + 0.7);

    const ck = this._noise(t, 0.06);
    const kb = this._f('bandpass', 2300, 1);
    const kg = ctx.createGain();
    this._env(kg.gain, t, 0.001, 0.5, 0.05);
    ck.connect(kb); kb.connect(kg); kg.connect(out);
  }

  _sfxCreak(t, vol, pitch) {
    const ctx = this.ctx;
    const p = pitch * (0.85 + Math.random() * 0.3);
    const out = this._voice(0.9, vol * 0.35, 0.12, (Math.random() - 0.5) * 0.6);
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    const steps = 9;
    const curve = new Float32Array(steps);
    let f = 125 * p;
    for (let i = 0; i < steps; i++) {
      curve[i] = f;
      f *= 0.9 + Math.random() * 0.06;
    }
    o.frequency.setValueCurveAtTime(curve, t, 0.7);
    const bp = this._f('bandpass', 280 + Math.random() * 220, 7);
    const g = ctx.createGain();
    this._env(g.gain, t, 0.08, 1, 0.6);
    o.connect(bp); bp.connect(g); g.connect(out);
    o.start(t); o.stop(t + 0.75);
  }

  _sfxSail(t, vol, pitch) {
    const ctx = this.ctx;
    const out = this._voice(0.6, vol * 0.5, 0.08, (Math.random() - 0.5) * 0.4);
    let tt = t;
    for (let i = 0; i < 4; i++) {
      const n = this._noise(tt, 0.08);
      const bp = this._f('bandpass', (500 + Math.random() * 700) * pitch, 1.2);
      const g = ctx.createGain();
      this._env(g.gain, tt, 0.004, Math.max(0.1, 0.7 - i * 0.14), 0.06);
      n.connect(bp); bp.connect(g); g.connect(out);
      tt += 0.085 + Math.random() * 0.03;
    }
  }

  _sfxDrum(t, vol, pitch) {
    const ctx = this.ctx;
    const out = this._voice(1.5, vol, 0.3, 0);
    const hit = (tt, k) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(92 * pitch, tt);
      o.frequency.exponentialRampToValueAtTime(46 * pitch, tt + 0.18);
      const og = ctx.createGain();
      this._env(og.gain, tt, 0.003, 1.05 * k, 0.5);
      o.connect(og); og.connect(out);
      o.start(tt); o.stop(tt + 0.8);
      const n = this._noise(tt, 0.03);
      const lp = this._f('lowpass', 850, 0.8);
      const ng = ctx.createGain();
      this._env(ng.gain, tt, 0.001, 0.45 * k, 0.03);
      n.connect(lp); lp.connect(ng); ng.connect(out);
    };
    hit(t, 1);
    hit(t + 0.34, 0.75);
  }

  _sfxClick(t, vol, pitch) {
    const ctx = this.ctx;
    const out = this._voice(0.15, vol * 0.35, 0.05, 0);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = 1250 * pitch;
    const og = ctx.createGain();
    this._env(og.gain, t, 0.002, 0.6, 0.06);
    o.connect(og); og.connect(out);
    o.start(t); o.stop(t + 0.1);
    const n = this._noise(t, 0.02);
    const hp = this._f('highpass', 2500, 0.7);
    const ng = ctx.createGain();
    this._env(ng.gain, t, 0.001, 0.3, 0.018);
    n.connect(hp); hp.connect(ng); ng.connect(out);
  }

  _sfxBanner(t, vol, pitch) {
    const out = this._voice(4.8, vol * 0.8, 0.7, 0);
    this._gongTone(t, 145 * pitch, 0.9, out, 4.2, 0.5);
  }

  _gongTone(t, base, vel, dest, dur = 3.5, swell = 0.4) {
    const ctx = this.ctx;
    const g = this._g(1);
    g.connect(dest);
    const ratios = [1, 1.478, 1.94, 2.53, 3.61];
    const amps = [1, 0.62, 0.44, 0.3, 0.18];
    const shimmer = ctx.createOscillator();
    shimmer.frequency.value = 3.1;
    const shg = this._g(5);
    shimmer.connect(shg);
    shimmer.start(t); shimmer.stop(t + dur);
    let first = null;
    for (let i = 0; i < ratios.length; i++) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = base * ratios[i] * (1 + (Math.random() - 0.5) * 0.004);
      if (i >= 1) shg.connect(o.detune);
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0.0001, t);
      pg.gain.linearRampToValueAtTime(vel * amps[i], t + swell * (1 + i * 0.2));
      pg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(pg); pg.connect(g);
      o.start(t); o.stop(t + dur + 0.05);
      if (!first) first = o;
    }
    first.onended = () => { try { g.disconnect(); } catch {} };
  }

  // ---------- 앰비언스(바람+파도) ----------
  startAmbience(level) {
    this._ambLevel = clamp01(level);
    if (!this.ctx) { this._wantAmb = true; return; }
    if (this._amb) this._rampAmbience(this._ambLevel, 1.4);
    else this._buildAmbience(this._ambLevel);
  }

  setStorm(v) {
    this._ambLevel = clamp01(v);
    if (this._amb) this._rampAmbience(this._ambLevel, 0.8);
  }

  _buildAmbience(level) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this._g(0.0001);
    out.connect(this.ambBus);

    // 바람: 대역필터 노이즈 + 돌풍 LFO
    const wn = this._noise(t);
    const wf = this._f('bandpass', 500, 0.35);
    const wg = this._g(0.5);
    wn.connect(wf); wf.connect(wg); wg.connect(out);
    const gust = ctx.createOscillator();
    gust.frequency.value = 0.06 + Math.random() * 0.04;
    const gustG = this._g(0.22);
    gust.connect(gustG); gustG.connect(wg.gain);
    const gust2 = ctx.createOscillator();
    gust2.frequency.value = 0.21;
    const gust2G = this._g(0.1);
    gust2.connect(gust2G); gust2G.connect(wg.gain);
    const wfl = ctx.createOscillator();
    wfl.frequency.value = 0.13;
    const wflG = this._g(160);
    wfl.connect(wflG); wflG.connect(wf.frequency);

    // 파도: 저역 노이즈의 느린 스웰
    const sn = this._noise(t);
    const sf = this._f('lowpass', 420, 0.6);
    const sg = this._g(0.55);
    sn.connect(sf); sf.connect(sg); sg.connect(out);
    const swell = ctx.createOscillator();
    swell.frequency.value = 0.09;
    const swellG = this._g(0.26);
    swell.connect(swellG); swellG.connect(sg.gain);
    const swell2 = ctx.createOscillator();
    swell2.frequency.value = 0.143;
    const swell2G = this._g(0.16);
    swell2.connect(swell2G); swell2G.connect(sg.gain);

    // 물보라 히스
    const hn = this._noise(t);
    const hf = this._f('highpass', 1600, 0.7);
    const hg = this._g(0.06);
    hn.connect(hf); hf.connect(hg); hg.connect(out);
    const hlfo = ctx.createOscillator();
    hlfo.frequency.value = 0.05;
    const hlfoG = this._g(0.04);
    hlfo.connect(hlfoG); hlfoG.connect(hg.gain);

    for (const o of [gust, gust2, wfl, swell, swell2, hlfo]) o.start(t);
    this._amb = {
      out, wf, wg, sf, sg, hg, gustG,
      nodes: [wn, sn, hn, gust, gust2, wfl, swell, swell2, hlfo],
    };
    this._rampAmbience(level, 1.6);
  }

  _rampAmbience(level, sec) {
    const a = this._amb;
    if (!a) return;
    const now = this.ctx.currentTime;
    const k = clamp01(level);
    const T = (p, v) => {
      p.cancelScheduledValues(now);
      p.setTargetAtTime(v, now, Math.max(0.1, sec / 3));
    };
    T(a.out.gain, 0.12 + 0.4 * k);
    T(a.wf.frequency, 380 + 1500 * k);
    T(a.wg.gain, 0.45 + 0.55 * k);
    T(a.sf.frequency, 360 + 520 * k);
    T(a.sg.gain, 0.5 + 0.5 * k);
    T(a.hg.gain, 0.05 + 0.18 * k);
    T(a.gustG.gain, 0.15 + 0.3 * k);
  }

  // ---------- 음악 ----------
  music(track) {
    if (track === this._current) return;
    this._current = track;
    if (!this.ctx) { this._wantMusic = track; return; }
    for (const tr of this._tracks) if (!tr.stopping) this._stopTrack(tr, 2);
    if (track && TRACK_CFG[track]) this._startTrack(track);
  }

  _startTrack(name) {
    const cfg = TRACK_CFG[name];
    if (!cfg || !this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const tr = {
      name, cfg,
      gain: ctx.createGain(),
      verb: null,
      rng: mulberry32(cfg.seed),
      varRng: mulberry32(cfg.seed * 7 + 13),
      barIndex: 0,
      nextBarTime: now + 0.08,
      nodes: [],
      stopping: false,
    };
    tr.gain.gain.setValueAtTime(0.0001, now);
    tr.gain.gain.linearRampToValueAtTime(cfg.level, now + 2);
    tr.gain.connect(this.musicBus);
    tr.verb = this._g(cfg.verb);
    tr.gain.connect(tr.verb);
    tr.verb.connect(this.verbIn);
    this._initSustain(tr);
    this._tracks.push(tr);
    if (!this._timer) this._timer = setInterval(() => this._tick(), 30);
  }

  _stopTrack(tr, fade) {
    tr.stopping = true;
    const now = this.ctx.currentTime;
    const g = tr.gain.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(Math.max(g.value, 0.0001), now);
    g.linearRampToValueAtTime(0.0001, now + fade);
    setTimeout(() => this._teardownTrack(tr), (fade + 0.15) * 1000);
  }

  _teardownTrack(tr) {
    for (const n of tr.nodes) {
      try { n.stop?.(); } catch {}
      try { n.disconnect?.(); } catch {}
    }
    try { tr.gain.disconnect(); } catch {}
    try { tr.verb.disconnect(); } catch {}
    const i = this._tracks.indexOf(tr);
    if (i >= 0) this._tracks.splice(i, 1);
  }

  _tick() {
    if (!this.ctx) return;
    const ahead = (typeof document !== 'undefined' && document.hidden) ? 2.2 : 0.12;
    const now = this.ctx.currentTime;
    for (const tr of [...this._tracks]) {
      if (tr.stopping) continue;
      const barDur = (60 / tr.cfg.bpm) * tr.cfg.beats;
      while (tr.nextBarTime < now + ahead) {
        if (tr.nextBarTime < now - 0.05) tr.nextBarTime = now + 0.05;
        try { this._composeBar(tr, tr.nextBarTime); } catch {}
        tr.barIndex++;
        tr.nextBarTime += barDur;
      }
    }
    if (!this._tracks.length && this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  _degFreq(scaleName, root, deg) {
    const sc = SCALES[scaleName] || SCALES.gyemyeon;
    const n = sc.length;
    const oct = Math.floor(deg / n);
    const s = sc[((deg % n) + n) % n] + oct * 12;
    return root * Math.pow(2, s / 12);
  }

  _initSustain(tr) {
    switch (tr.name) {
      case 'title': this._drone(tr, 110, 0.05, { fifth: true }); break;
      case 'story': this._drone(tr, 110, 0.045, {}); break;
      case 'tense': this._drone(tr, 103.83, 0.055, { b2: true }); break;
      case 'defeat': this._drone(tr, 98, 0.05, {}); break;
      case 'ending': this._drone(tr, 82.41, 0.05, { fifth: true }); break;
      case 'battle': this._drone(tr, 61.74, 0.028, {}); break;
    }
  }

  _drone(tr, freq, gainVal, opts) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainVal, t + 3);
    const lp = this._f('lowpass', 620, 0.5);
    lp.connect(g);
    g.connect(tr.gain);
    const mk = (f, type, v) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const og = this._g(v);
      o.connect(og); og.connect(lp);
      o.start(t);
      tr.nodes.push(o, og);
    };
    mk(freq * 0.997, 'triangle', 0.5);
    mk(freq * 1.004, 'triangle', 0.5);
    mk(freq * 0.5, 'sine', 0.35);
    if (opts.fifth) mk(freq * 1.498, 'sine', 0.22);
    if (opts.b2) mk(freq * Math.pow(2, 1 / 12), 'sine', 0.12);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.05 + Math.random() * 0.03;
    const lg = this._g(gainVal * 0.35);
    lfo.connect(lg); lg.connect(g.gain);
    lfo.start(t);
    tr.nodes.push(lfo, lg, g, lp);
  }

  _daegeum(t, freq, dur, vel, tr, opt = {}) {
    const ctx = this.ctx;
    if (t < ctx.currentTime) t = ctx.currentTime + 0.01;
    if (dur < 0.15) dur = 0.15;
    const g = ctx.createGain();
    g.connect(tr.gain);
    const e = g.gain;
    const a = Math.min(0.09, dur * 0.3);
    e.setValueAtTime(0.0001, t);
    e.linearRampToValueAtTime(vel, t + a);
    e.linearRampToValueAtTime(vel * 0.82, t + dur * 0.75);
    e.linearRampToValueAtTime(0.0001, t + dur);

    const o1 = ctx.createOscillator(); o1.type = 'sine';
    const o2 = ctx.createOscillator(); o2.type = 'sine';
    const o3 = ctx.createOscillator(); o3.type = 'triangle';
    if (opt.slide) {
      o1.frequency.setValueAtTime(freq * 0.944, t);
      o1.frequency.linearRampToValueAtTime(freq, t + Math.min(0.3, dur * 0.35));
    } else {
      o1.frequency.setValueAtTime(freq * 0.965, t);
      o1.frequency.exponentialRampToValueAtTime(freq, t + 0.07);
    }
    o2.frequency.value = freq * 1.995;
    o3.frequency.value = freq * 3.02;
    const g2 = this._g(0.32);
    const g3 = this._g(0.06);
    o1.connect(g);
    o2.connect(g2); g2.connect(g);
    o3.connect(g3); g3.connect(g);

    // 지연 비브라토(농음)
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 4.5 + Math.random();
    const lg = ctx.createGain();
    lg.gain.setValueAtTime(0.001, t);
    lg.gain.setValueAtTime(0.001, t + dur * 0.35);
    lg.gain.linearRampToValueAtTime(16 + Math.random() * 8, t + dur * 0.75);
    lfo.connect(lg);
    lg.connect(o1.detune); lg.connect(o2.detune); lg.connect(o3.detune);

    // 취구 브레스 노이즈
    const n = this._noise(t, dur + 0.05);
    const bf = this._f('bandpass', Math.min(4000, freq * 2.3), 1.6);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.linearRampToValueAtTime(vel * 0.07, t + a);
    bg.gain.linearRampToValueAtTime(0.0001, t + dur);
    n.connect(bf); bf.connect(bg); bg.connect(g);

    const end = t + dur + 0.08;
    for (const o of [o1, o2, o3, lfo]) { o.start(t); o.stop(end); }
    o1.onended = () => { try { g.disconnect(); } catch {} };
  }

  _geomungo(t, freq, vel, tr) {
    const ctx = this.ctx;
    if (t < ctx.currentTime) t = ctx.currentTime + 0.01;
    const g = ctx.createGain();
    g.connect(tr.gain);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vel, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(freq * 1.012, t);
    o.frequency.exponentialRampToValueAtTime(freq, t + 0.07);
    const lp = this._f('lowpass', freq * 6, 1.8);
    lp.frequency.setValueAtTime(freq * 6, t);
    lp.frequency.exponentialRampToValueAtTime(freq * 1.7, t + 0.35);
    o.connect(lp); lp.connect(g);
    const n = this._noise(t, 0.025);
    const pf = this._f('bandpass', 1100, 1);
    const pg = ctx.createGain();
    this._env(pg.gain, t, 0.001, vel * 0.5, 0.03);
    n.connect(pf); pf.connect(pg); pg.connect(g);
    o.start(t); o.stop(t + 0.85);
    o.onended = () => { try { g.disconnect(); } catch {} };
  }

  _buk(t, vel, tr, kind) {
    const ctx = this.ctx;
    if (t < ctx.currentTime) t = ctx.currentTime + 0.01;
    const g = this._g(1);
    g.connect(tr.gain);
    if (kind === 'rim') {
      const n = this._noise(t, 0.05);
      const bf = this._f('bandpass', 2500, 1.4);
      const ng = ctx.createGain();
      this._env(ng.gain, t, 0.001, vel * 0.7, 0.06);
      n.connect(bf); bf.connect(ng); ng.connect(g);
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(620, t);
      o.frequency.exponentialRampToValueAtTime(300, t + 0.04);
      const og = ctx.createGain();
      this._env(og.gain, t, 0.001, vel * 0.25, 0.045);
      o.connect(og); og.connect(g);
      o.start(t); o.stop(t + 0.12);
      o.onended = () => { try { g.disconnect(); } catch {} };
    } else {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(88, t);
      o.frequency.exponentialRampToValueAtTime(44, t + 0.17);
      const og = ctx.createGain();
      this._env(og.gain, t, 0.004, vel * 1.1, 0.42);
      o.connect(og); og.connect(g);
      o.start(t); o.stop(t + 0.7);
      const n = this._noise(t, 0.025);
      const lp = this._f('lowpass', 600, 0.8);
      const ng = ctx.createGain();
      this._env(ng.gain, t, 0.001, vel * 0.5, 0.03);
      n.connect(lp); lp.connect(ng); ng.connect(g);
      o.onended = () => { try { g.disconnect(); } catch {} };
    }
  }

  _phraseBar(tr, t, phrase, spb, opt = {}) {
    for (const nt of phrase) {
      const off = nt[0], deg = nt[1], dur = nt[2], vel = nt[3] ?? 0.5;
      const hum = (tr.varRng() - 0.5) * 0.02;
      const time = t + off * spb + hum;
      const freq = this._degFreq(tr.cfg.scale, tr.cfg.root, deg + (opt.shift ?? 0));
      if (off > 0.4 && tr.varRng() < 0.18) {
        const gf = this._degFreq(tr.cfg.scale, tr.cfg.root, deg + 1);
        this._daegeum(time - 0.13, gf, 0.13, vel * 0.5 * (opt.vel ?? 1), tr);
      }
      this._daegeum(time, freq, dur * spb * 0.96, vel * (opt.vel ?? 1), tr, { slide: opt.slide });
    }
  }

  _composeBar(tr, t) {
    const cfg = tr.cfg;
    const spb = 60 / cfg.bpm;
    const i = tr.barIndex;
    const vr = tr.varRng;
    switch (tr.name) {
      case 'title': {
        const m = i % 8;
        if (m !== 3 && m !== 7) this._phraseBar(tr, t, PH.title[i % 4], spb);
        if (i % 2 === 0) this._buk(t + 0.01, 0.18 + vr() * 0.06, tr, 'deep');
        if (m === 4) this._gongTone(t, 130, 0.05, tr.gain, 4.5, 0.6);
        if (m === 2 && vr() < 0.7) this._geomungo(t + spb * 2, this._degFreq(cfg.scale, cfg.root / 4, 0), 0.24, tr);
        break;
      }
      case 'story': {
        const m = i % 4;
        if (m === 1 || (m === 2 && vr() < 0.6)) this._phraseBar(tr, t, PH.story[i % 3], spb);
        if (i % 2 === 0) this._geomungo(t + 0.02, this._degFreq(cfg.scale, cfg.root / 4, i % 8 === 0 ? 0 : 2), 0.2 + vr() * 0.08, tr);
        break;
      }
      case 'battle': {
        const e8 = spb / 2;
        const pat = i % 4 === 3 ? DR.battleFill : DR.battle;
        for (let s = 0; s < pat.length; s++) {
          const hit = pat[s];
          if (!hit) continue;
          this._buk(t + s * e8, hit[1] * (0.8 + vr() * 0.35), tr, hit[0] === 2 ? 'rim' : 'deep');
        }
        for (let s = 0; s < DR.battleGeo.length; s++) {
          const d = DR.battleGeo[s];
          if (!d) continue;
          this._geomungo(t + s * e8, this._degFreq(cfg.scale, cfg.root / 2, d - 1), 0.3, tr);
        }
        if (i % 4 !== 0) this._phraseBar(tr, t, PH.battle[(i >> 1) % 4], spb, { vel: 0.95 });
        if (i % 8 === 7) this._gongTone(t + spb * 3, 150, 0.07, tr.gain, 2, 0.15);
        break;
      }
      case 'tense': {
        const hits = 1 + (vr() < 0.45 ? 1 : 0);
        for (let h = 0; h < hits; h++) {
          this._buk(t + vr() * spb * 3.4, 0.16 + vr() * 0.28, tr, vr() < 0.25 ? 'rim' : 'deep');
        }
        if (i % 2 === 1) this._phraseBar(tr, t, PH.tense[i % 3], spb, { slide: true });
        if (vr() < 0.3) this._geomungo(t + spb * (1 + vr() * 2), (cfg.root / 2) * Math.pow(2, 1 / 12), 0.16, tr);
        break;
      }
      case 'victory': {
        const e8 = spb / 2;
        for (let s = 0; s < DR.victory.length; s++) {
          const hit = DR.victory[s];
          if (!hit) continue;
          this._buk(t + s * e8, hit[1], tr, hit[0] === 2 ? 'rim' : 'deep');
        }
        this._phraseBar(tr, t, PH.victory[i % 4], spb);
        if (i % 4 === 0) this._gongTone(t, 160, 0.1, tr.gain, 3, 0.1);
        this._geomungo(t, this._degFreq(cfg.scale, cfg.root / 2, 0), 0.3, tr);
        this._geomungo(t + spb * 2, this._degFreq(cfg.scale, cfg.root / 2, 2), 0.26, tr);
        break;
      }
      case 'defeat': {
        this._phraseBar(tr, t, PH.defeat[i % 3], spb);
        if (i % 2 === 0) this._buk(t + 0.02, 0.24, tr, 'deep');
        if (i % 6 === 4) this._gongTone(t, 98, 0.05, tr.gain, 5, 0.8);
        break;
      }
      case 'ending': {
        const m = i % 8;
        if (m !== 6) this._phraseBar(tr, t, PH.ending[i % 4], spb);
        if (m === 0) this._gongTone(t, 110, 0.06, tr.gain, 5.5, 0.7);
        if (i % 4 === 2) {
          const degs = [0, 2, 4];
          for (let k = 0; k < degs.length; k++) {
            this._geomungo(t + spb * (2 + k * 0.5), this._degFreq(cfg.scale, cfg.root / 4, degs[k]), 0.2, tr);
          }
        }
        if (i % 2 === 1) this._buk(t + 0.02, 0.14, tr, 'deep');
        break;
      }
    }
  }

  // ---------- 덕킹 ----------
  duck(sec = 1.2) {
    if (!this.ctx || !this.duckGain) return;
    const now = this.ctx.currentTime;
    const g = this.duckGain.gain;
    const hold = Math.max(0.15, sec);
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0.4, now + 0.1); // -8dB
    g.setValueAtTime(0.4, now + hold);
    g.linearRampToValueAtTime(1, now + hold + 0.7);
  }
}

export const audio = new AudioEngine();
