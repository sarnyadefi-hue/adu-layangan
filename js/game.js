'use strict';
/* ADU LAYANGAN — one-touch kite duels. Vanilla Canvas 2D, procedural everything. */
(function () {
  var stage = document.getElementById('stage');
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var W = 390, H = 844, DPR = 1, S = 1; // logical size + scale unit

  function resize() {
    var r = stage.getBoundingClientRect();
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = Math.max(300, r.width); H = Math.max(480, r.height);
    S = H / 844;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    buildRooftops();
  }
  window.addEventListener('resize', resize);

  // ---------- helpers ----------
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function hexRgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  function mixc(c1, c2, t) {
    var a = hexRgb(c1), b = hexRgb(c2);
    return 'rgb(' + Math.round(lerp(a[0], b[0], t)) + ',' + Math.round(lerp(a[1], b[1], t)) + ',' + Math.round(lerp(a[2], b[2], t)) + ')';
  }
  function segIntersect(p1, p2, p3, p4) {
    var d = (p2.x - p1.x) * (p4.y - p3.y) - (p2.y - p1.y) * (p4.x - p3.x);
    if (Math.abs(d) < 1e-9) return null;
    var t = ((p3.x - p1.x) * (p4.y - p3.y) - (p3.y - p1.y) * (p4.x - p3.x)) / d;
    var u = ((p3.x - p1.x) * (p2.y - p1.y) - (p3.y - p1.y) * (p2.x - p1.x)) / d;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
      return { x: p1.x + t * (p2.x - p1.x), y: p1.y + t * (p2.y - p1.y) };
    }
    return null;
  }
  function ptSegDist(p, a, b) {
    var dx = b.x - a.x, dy = b.y - a.y;
    var L2 = dx * dx + dy * dy || 1;
    var t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / L2, 0, 1);
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  }
  function segSegDist(p1, p2, p3, p4) {
    if (segIntersect(p1, p2, p3, p4)) return 0;
    return Math.min(ptSegDist(p1, p3, p4), ptSegDist(p2, p3, p4),
                    ptSegDist(p3, p1, p2), ptSegDist(p4, p1, p2));
  }

  // ---------- audio (procedural WebAudio) ----------
  var AudioSys = {
    ctx: null, muted: false, windGain: null, humOsc: null, humGain: null, noiseBuf: null,
    init: function () {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      var ac = this.ctx = new AC();
      var len = ac.sampleRate * 2;
      var buf = ac.createBuffer(1, len, ac.sampleRate);
      var ch = buf.getChannelData(0);
      for (var i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
      var src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
      var bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 480; bp.Q.value = 0.6;
      this.windGain = ac.createGain(); this.windGain.gain.value = 0;
      src.connect(bp); bp.connect(this.windGain); this.windGain.connect(ac.destination);
      src.start();
      this.humOsc = ac.createOscillator(); this.humOsc.type = 'triangle'; this.humOsc.frequency.value = 90;
      this.humGain = ac.createGain(); this.humGain.gain.value = 0;
      this.humOsc.connect(this.humGain); this.humGain.connect(ac.destination);
      this.humOsc.start();
    },
    update: function (tension, gust, playing) {
      if (!this.ctx) return;
      var t = this.ctx.currentTime;
      var wind = this.muted ? 0 : (playing ? 0.015 + tension * 0.05 + gust * 0.09 : 0.01);
      this.windGain.gain.setTargetAtTime(wind, t, 0.1);
      this.humOsc.frequency.setTargetAtTime(70 + tension * 260, t, 0.05);
      this.humGain.gain.setTargetAtTime(this.muted || !playing ? 0 : Math.max(0, tension - 0.25) * 0.045, t, 0.06);
    },
    burst: function (freq, dur, gain, type) {
      if (!this.ctx || this.muted) return;
      var ac = this.ctx, t = ac.currentTime;
      var src = ac.createBufferSource(); src.buffer = this.noiseBuf;
      src.playbackRate.value = rand(0.9, 1.15);
      var f = ac.createBiquadFilter(); f.type = type || 'highpass'; f.frequency.value = freq;
      var g = ac.createGain();
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f); f.connect(g); g.connect(ac.destination);
      src.start(t, rand(0, 1)); src.stop(t + dur + 0.05);
    },
    tone: function (freq, dur, gain, type, delay, slideTo) {
      if (!this.ctx || this.muted) return;
      var ac = this.ctx, t = ac.currentTime + (delay || 0);
      var o = ac.createOscillator(); o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      var g = ac.createGain();
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(ac.destination);
      o.start(t); o.stop(t + dur + 0.05);
    },
    cut: function () { this.burst(2400, 0.22, 0.5); this.burst(700, 0.3, 0.25, 'bandpass'); },
    snap: function () { this.burst(3200, 0.35, 0.6); },
    whoosh: function () {
      if (!this.ctx || this.muted) return;
      var ac = this.ctx, t = ac.currentTime;
      var src = ac.createBufferSource(); src.buffer = this.noiseBuf;
      var f = ac.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2.2;
      f.frequency.setValueAtTime(500, t);
      f.frequency.exponentialRampToValueAtTime(2600, t + 0.16);
      f.frequency.exponentialRampToValueAtTime(700, t + 0.34);
      var g = ac.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(0.4, t + 0.14);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      src.connect(f); f.connect(g); g.connect(ac.destination);
      src.start(t, rand(0, 1)); src.stop(t + 0.4);
    },
    // gamelan-ish pluck, pentatonic, rises with combo
    pluck: function (combo) {
      var scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98];
      var f = scale[clamp(combo - 1, 0, scale.length - 1)];
      this.tone(f, 0.55, 0.22, 'triangle');
      this.tone(f * 2, 0.3, 0.07, 'sine');
      this.tone(f * 3.01, 0.16, 0.035, 'sine');
    },
    cheer: function (big) {
      if (!this.ctx || this.muted) return;
      var ac = this.ctx, t = ac.currentTime;
      // crowd swell: bandpassed noise rising then falling
      var src = ac.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      var f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 0.5;
      var g = ac.createGain();
      var peak = big ? 0.34 : 0.18, dur = big ? 1.5 : 0.9;
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.16);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f); f.connect(g); g.connect(ac.destination);
      src.start(t, rand(0, 1)); src.stop(t + dur + 0.05);
      // a few happy whistles / yelps
      var n = big ? 5 : 3;
      for (var i = 0; i < n; i++) {
        var f0 = rand(900, 1500);
        this.tone(f0, 0.22, 0.05, 'sine', rand(0.02, 0.3), f0 * rand(1.25, 1.6));
      }
    },
    fanfare: function () {
      var notes = [523.25, 659.25, 783.99, 1046.5];
      for (var i = 0; i < notes.length; i++) {
        this.tone(notes[i], 0.6, 0.2, 'triangle', i * 0.11);
        this.tone(notes[i] * 2, 0.35, 0.06, 'sine', i * 0.11);
      }
      this.cheer(true);
    },
    chime: function () {
      this.tone(1567.98, 0.8, 0.18, 'sine');
      this.tone(2093, 0.7, 0.12, 'sine', 0.09);
      this.tone(2637, 0.6, 0.08, 'sine', 0.18);
    },
    thock: function () { this.tone(150, 0.32, 0.4, 'sine', 0, 55); },
    pop: function () { this.burst(1200, 0.09, 0.18, 'bandpass'); }
  };

  // ---------- skins / persistence ----------
  var SKINS = { classic: 1, batik: 1, garuda: 1, neon: 1 };
  var skin = localStorage.getItem('adu-layangan.skin') || 'classic';
  if (!SKINS[skin]) skin = 'classic';
  var hard = localStorage.getItem('adu-layangan.hard') === '1';
  var best = parseInt(localStorage.getItem('adu-layangan.best') || '0', 10) || 0;

  // ---------- state ----------
  var mode = 'title'; // title | playing | dying | over
  var holding = false;
  var score = 0, combo = 0, comboTimer = 0, elapsed = 0, cuts = 0, bestComboRun = 0;
  var revived = false, invuln = 0, shake = 0, overTimer = 0, overReason = '';
  var tension = 0.55, danger = 0;
  var theta = 0.25, omega = 0.4, ropeLen = 520, spoolSpin = 0;
  var enemies = [], particles = [], floaters = [], leaves = [], scraps = [], sparkles = [];
  var ambient = []; // distant duelling kites (title + gameplay backdrop)
  var spawnTimer = 1.2, goldenTimer = 14, aceTimer = 24;
  var slowmo = 0, cheerT = 0, heroPop = 0, heroSpin = 0;
  var cam = { x: 0, y: 0, z: 1 };
  var gust = { phase: 'calm', t: rand(5, 8), dir: 1, power: 0 };
  var clouds = [];
  for (var ci = 0; ci < 10; ci++) {
    clouds.push({ x: Math.random(), y: rand(0.03, 0.52), s: rand(0.55, 1.7), layer: ci % 2, v: rand(4, 11) });
  }
  var tail = [];
  for (var ti = 0; ti < 13; ti++) tail.push({ x: 0, y: 0, px: 0, py: 0 });
  var heroTail = [];
  for (var hi = 0; hi < 15; hi++) heroTail.push({ x: 0, y: 0, px: 0, py: 0 });
  var playerFall = null;

  // in-run goals, daily-mission style
  var GOALS = [
    { text: 'Cut 5 kites', test: function () { return cuts >= 5; }, prog: function () { return Math.min(cuts, 5) + '/5'; } },
    { text: 'Reach combo x3', test: function () { return bestComboRun >= 3; }, prog: function () { return 'x' + Math.min(bestComboRun, 3) + '/x3'; } },
    { text: 'Cut 12 kites', test: function () { return cuts >= 12; }, prog: function () { return Math.min(cuts, 12) + '/12'; } },
    { text: 'Survive 75 seconds', test: function () { return elapsed >= 75; }, prog: function () { return Math.min(Math.floor(elapsed), 75) + 's'; } },
    { text: 'Cut 25 kites', test: function () { return cuts >= 25; }, prog: function () { return Math.min(cuts, 25) + '/25'; } },
    { text: 'Reach combo x6', test: function () { return bestComboRun >= 6; }, prog: function () { return 'x' + Math.min(bestComboRun, 6) + '/x6'; } },
    { text: 'Cut 40 kites', test: function () { return cuts >= 40; }, prog: function () { return Math.min(cuts, 40) + '/40'; } }
  ];
  var goalIdx = 0;

  function anchor() { return { x: W / 2, y: H - 104 * S }; }
  function kitePos() {
    var a = anchor();
    return { x: a.x + Math.sin(theta) * ropeLen, y: a.y - Math.cos(theta) * ropeLen };
  }
  function heroPos(time) {
    return {
      x: W / 2 + Math.sin(time * 0.7) * 26 * S,
      y: H * 0.47 + Math.sin(time * 1.15) * 14 * S
    };
  }

  // ---------- rooftops: living kampung strip ----------
  var roofs = [], watchers = [], laundry = [], trees = [];
  function buildRooftops() {
    roofs = []; watchers = []; laundry = []; trees = [];
    var rng = 42;
    function rnd() { rng = (rng * 1103515245 + 12345) % 2147483648; return rng / 2147483648; }
    var wallCols = ['#ffb26b', '#ffd93d', '#7bd5c9', '#ff9fb2', '#a8e063', '#f9a826', '#8ecae6', '#ffb703', '#cdb4f6'];
    var roofCols = ['#e4572e', '#c0392b', '#f27059', '#d1495b', '#e76f51', '#b5651d', '#2a9d8f'];
    var shirtCols = ['#ff2e4d', '#ffd23f', '#118ab2', '#2ee66b', '#ff7b00', '#f472b6', '#ffffff'];
    var x = -10, idx = 0;
    while (x < W + 20) {
      var w = 46 + rnd() * 52, hgt = 34 + rnd() * 40;
      var r = {
        x: x, w: w, h: hgt,
        wall: wallCols[Math.floor(rnd() * wallCols.length)],
        roof: roofCols[Math.floor(rnd() * roofCols.length)],
        antenna: rnd() < 0.55, tank: rnd() < 0.3,
        win: 1 + Math.floor(rnd() * 3)
      };
      roofs.push(r);
      // tiny rooftop kite flyers / watchers on some roofs
      if (rnd() < 0.62 && Math.abs(x + w / 2 - W / 2) > 46) {
        watchers.push({
          x: x + w * (0.3 + rnd() * 0.4), roofH: hgt + 15,
          shirt: shirtCols[Math.floor(rnd() * shirtCols.length)],
          skinTone: pick(['#8d5524', '#a9713a', '#c68642', '#e0ac69']),
          phase: rnd() * 6.28, flyer: rnd() < 0.5, s: 0.85 + rnd() * 0.4
        });
      }
      // laundry line to the next house
      if (idx > 0 && rnd() < 0.55) {
        var prev = roofs[idx - 1];
        laundry.push({
          x1: prev.x + prev.w - 4, h1: prev.h + 20,
          x2: x + 4, h2: hgt + 20,
          cols: [pick(shirtCols), pick(shirtCols), pick(shirtCols), pick(shirtCols)],
          phase: rnd() * 6.28
        });
      }
      x += w + 2 + rnd() * 8;
      idx++;
    }
    trees.push({ x: 12, s: 0.8, phase: 0.4 });
    trees.push({ x: W - 10, s: 0.95, phase: 2.1 });
    trees.push({ x: W * 0.3, s: 0.58, phase: 4.0 });
  }
  function drawPerson(x, y, s, shirt, skinTone, jump, armUp, time, phase) {
    var j = jump > 0 ? Math.abs(Math.sin(time * 11 + phase)) * 9 * s * jump : 0;
    var bob = Math.sin(time * 2.2 + phase) * 1.2 * s;
    var yy = y - j + bob;
    ctx.strokeStyle = '#3a2e4f'; ctx.lineWidth = 3 * s; ctx.lineCap = 'round';
    ctx.beginPath(); // legs
    ctx.moveTo(x, yy - 13 * s); ctx.lineTo(x - 4.5 * s, yy);
    ctx.moveTo(x, yy - 13 * s); ctx.lineTo(x + 4.5 * s, yy);
    ctx.stroke();
    ctx.fillStyle = shirt; // torso
    ctx.beginPath(); ctx.roundRect(x - 5 * s, yy - 26 * s, 10 * s, 14 * s, 3.5 * s); ctx.fill();
    ctx.strokeStyle = skinTone; ctx.lineWidth = 3 * s; // arms
    var wave = Math.sin(time * 9 + phase) * 3 * s;
    ctx.beginPath();
    if (armUp || jump > 0) {
      ctx.moveTo(x - 4 * s, yy - 23 * s); ctx.lineTo(x - 10 * s, yy - 34 * s + wave);
      ctx.moveTo(x + 4 * s, yy - 23 * s); ctx.lineTo(x + 10 * s, yy - 34 * s - wave);
    } else {
      ctx.moveTo(x - 4 * s, yy - 23 * s); ctx.lineTo(x - 8 * s, yy - 14 * s);
      ctx.moveTo(x + 4 * s, yy - 23 * s); ctx.lineTo(x + 11 * s, yy - 30 * s); // holding a string up
    }
    ctx.stroke();
    ctx.fillStyle = skinTone; // head
    ctx.beginPath(); ctx.arc(x, yy - 31 * s, 5 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2b2118'; // hair cap
    ctx.beginPath(); ctx.arc(x, yy - 32.5 * s, 5 * s, Math.PI, Math.PI * 2); ctx.fill();
  }
  function drawRooftops(baseY, time) {
    for (var i = 0; i < roofs.length; i++) {
      var r = roofs[i], top = baseY - r.h;
      ctx.fillStyle = r.wall;
      ctx.fillRect(r.x, top, r.w, r.h + 4);
      ctx.fillStyle = 'rgba(0,0,0,0.10)';
      ctx.fillRect(r.x + r.w - 9, top, 9, r.h + 4);
      ctx.fillStyle = r.roof;
      ctx.beginPath();
      ctx.moveTo(r.x - 4, top + 2);
      ctx.lineTo(r.x + r.w / 2, top - 17 * S);
      ctx.lineTo(r.x + r.w + 4, top + 2);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.moveTo(r.x + r.w / 2, top - 17 * S);
      ctx.lineTo(r.x + r.w + 4, top + 2);
      ctx.lineTo(r.x + r.w / 2, top + 2);
      ctx.closePath(); ctx.fill();
      // roof tile lines
      ctx.strokeStyle = 'rgba(0,0,0,0.14)'; ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(r.x + r.w * 0.24, top - 6 * S); ctx.lineTo(r.x + r.w * 0.76, top - 6 * S);
      ctx.moveTo(r.x + r.w * 0.37, top - 12 * S); ctx.lineTo(r.x + r.w * 0.63, top - 12 * S);
      ctx.stroke();
      ctx.fillStyle = '#fff3b0';
      for (var k = 0; k < r.win; k++) {
        ctx.fillRect(r.x + 7 + k * 16, top + 12, 9, 11);
        ctx.strokeStyle = 'rgba(90,55,20,0.6)'; ctx.lineWidth = 1.2;
        ctx.strokeRect(r.x + 7 + k * 16, top + 12, 9, 11);
      }
      if (r.antenna) {
        ctx.strokeStyle = '#5b4a68'; ctx.lineWidth = 2;
        var ax = r.x + r.w * 0.72;
        ctx.beginPath();
        ctx.moveTo(ax, top - 12 * S); ctx.lineTo(ax, top - 38 * S);
        ctx.moveTo(ax - 8, top - 32 * S); ctx.lineTo(ax + 8, top - 32 * S);
        ctx.moveTo(ax - 6, top - 25 * S); ctx.lineTo(ax + 6, top - 25 * S);
        ctx.stroke();
      }
      if (r.tank) {
        ctx.fillStyle = '#2ec4b6';
        var tx = r.x + 6;
        ctx.fillRect(tx, top - 24 * S, 18, 15 * S);
        ctx.beginPath(); ctx.ellipse(tx + 9, top - 24 * S, 9, 4, 0, Math.PI, 0); ctx.fill();
        ctx.strokeStyle = '#5b4a68'; ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(tx + 2, top - 9 * S); ctx.lineTo(tx + 2, top);
        ctx.moveTo(tx + 16, top - 9 * S); ctx.lineTo(tx + 16, top);
        ctx.stroke();
      }
    }
    // laundry lines fluttering between houses
    for (var li = 0; li < laundry.length; li++) {
      var L = laundry[li];
      var y1 = baseY - L.h1, y2 = baseY - L.h2;
      ctx.strokeStyle = 'rgba(60,45,80,0.75)'; ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(L.x1, y1);
      ctx.quadraticCurveTo((L.x1 + L.x2) / 2, Math.max(y1, y2) + 9, L.x2, y2);
      ctx.stroke();
      for (var c = 0; c < 4; c++) {
        var t = 0.16 + c * 0.22;
        var cx = lerp(L.x1, L.x2, t);
        var cy = lerp(y1, y2, t) + Math.sin(t * Math.PI) * 7;
        var flut = Math.sin(time * 6 + L.phase + c * 1.7) * (2.5 + gust.power * 5);
        ctx.fillStyle = L.cols[c];
        ctx.beginPath();
        ctx.moveTo(cx - 6, cy);
        ctx.lineTo(cx + 6, cy);
        ctx.lineTo(cx + 5 + flut, cy + 13);
        ctx.lineTo(cx - 5 + flut * 0.6, cy + 12);
        ctx.closePath(); ctx.fill();
      }
    }
    // mosque dome + minaret, right of centre
    var mx = W * 0.8, my = baseY;
    ctx.fillStyle = '#ffe8d6';
    ctx.fillRect(mx - 34, my - 46 * S, 68, 46 * S);
    ctx.fillStyle = '#06d6a0';
    ctx.beginPath();
    ctx.moveTo(mx - 30, my - 46 * S);
    ctx.quadraticCurveTo(mx - 30, my - 84 * S, mx, my - 92 * S);
    ctx.quadraticCurveTo(mx + 30, my - 84 * S, mx + 30, my - 46 * S);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.beginPath();
    ctx.moveTo(mx, my - 92 * S);
    ctx.quadraticCurveTo(mx + 30, my - 84 * S, mx + 30, my - 46 * S);
    ctx.lineTo(mx, my - 46 * S);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(mx, my - 92 * S); ctx.lineTo(mx, my - 104 * S); ctx.stroke();
    ctx.beginPath(); ctx.arc(mx + 3, my - 108 * S, 6, Math.PI * 0.4, Math.PI * 1.75); ctx.stroke();
    ctx.fillStyle = '#ffe8d6';
    ctx.fillRect(mx + 44, my - 96 * S, 13, 96 * S);
    ctx.fillStyle = '#06d6a0';
    ctx.beginPath();
    ctx.moveTo(mx + 40, my - 96 * S); ctx.lineTo(mx + 50.5, my - 118 * S); ctx.lineTo(mx + 61, my - 96 * S);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff3b0';
    ctx.fillRect(mx - 8, my - 30 * S, 16, 30 * S);
    // trees swaying
    for (var ti2 = 0; ti2 < trees.length; ti2++) {
      var tr = trees[ti2];
      var sway = Math.sin(time * 1.4 + tr.phase) * (3 + gust.power * gust.dir * 7);
      ctx.strokeStyle = '#7a4a21'; ctx.lineWidth = 6 * tr.s; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tr.x, baseY + 4);
      ctx.quadraticCurveTo(tr.x + sway * 0.3, baseY - 34 * tr.s, tr.x + sway, baseY - 58 * tr.s);
      ctx.stroke();
      var greens = ['#1faa59', '#2ee66b', '#7ed957'];
      for (var gI = 0; gI < 5; gI++) {
        var gx = tr.x + sway + (gI - 2) * 15 * tr.s + Math.sin(time * 2 + gI) * 2;
        var gy = baseY - (66 + (gI % 2) * 16) * tr.s;
        ctx.fillStyle = greens[gI % 3];
        ctx.beginPath(); ctx.arc(gx, gy, 15.5 * tr.s, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#ff9f1c'; // fruit dots
      for (var fI = 0; fI < 4; fI++) {
        ctx.beginPath();
        ctx.arc(tr.x + sway + (fI - 1.5) * 17 * tr.s, baseY - (60 + (fI % 2) * 18) * tr.s, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // rooftop people: flyers hold strings up, everyone cheers on a cut
    for (var wi = 0; wi < watchers.length; wi++) {
      var wp = watchers[wi];
      drawPerson(wp.x, baseY - wp.roofH, wp.s * S + 0.25, wp.shirt, wp.skinTone,
                 cheerT > 0 ? Math.min(1, cheerT) : 0, false, time, wp.phase);
    }
  }

  // ---------- sky: vivid afternoon -> golden sunset -> violet dusk ----------
  var SKY = [
    { at: 0,    top: '#0f7fff', mid: '#12b5ff', hor: '#3fd2ff', sun: '#fff7ae', sunY: 0.15 },
    { at: 2200, top: '#2f7fe0', mid: '#ffb347', hor: '#ffe29a', sun: '#ffd93d', sunY: 0.33 },
    { at: 5500, top: '#5b5bd6', mid: '#ff7e5f', hor: '#feb47b', sun: '#ff9e4f', sunY: 0.5 },
    { at: 11000, top: '#43258f', mid: '#c94b8c', hor: '#ff9a62', sun: '#ff7b54', sunY: 0.62 }
  ];
  function skyPalette() {
    var s = mode === 'title' ? 500 : score;
    for (var i = SKY.length - 1; i > 0; i--) {
      if (s >= SKY[i].at) return { a: SKY[i], b: SKY[i], t: 0 };
      if (s >= SKY[i - 1].at) {
        return { a: SKY[i - 1], b: SKY[i], t: (s - SKY[i - 1].at) / (SKY[i].at - SKY[i - 1].at) };
      }
    }
    return { a: SKY[0], b: SKY[0], t: 0 };
  }
  function drawSky(time) {
    var p = skyPalette();
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, mixc(p.a.top, p.b.top, p.t));
    g.addColorStop(0.52, mixc(p.a.mid, p.b.mid, p.t));
    g.addColorStop(1, mixc(p.a.hor, p.b.hor, p.t));
    ctx.fillStyle = g;
    ctx.fillRect(-40, -40, W + 80, H + 80);
    // early stars at violet dusk
    var dusk = clamp((score - 8000) / 4000, 0, 1);
    if (dusk > 0 && mode !== 'title') {
      ctx.fillStyle = '#ffffff';
      for (var st = 0; st < 40; st++) {
        var sx = (st * 97.3) % W, sy = (st * 61.7) % (H * 0.4);
        ctx.globalAlpha = dusk * (0.35 + 0.65 * Math.abs(Math.sin(time * 2 + st)));
        ctx.beginPath(); ctx.arc(sx, sy, 1.6, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    // sun with pulsing glow + rays
    var sunX = W * 0.8, sunY = H * lerp(p.a.sunY, p.b.sunY, p.t);
    var pulse = 1 + Math.sin(time * 1.6) * 0.05;
    var glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 165 * S * pulse);
    glow.addColorStop(0, 'rgba(255,244,180,0.95)');
    glow.addColorStop(0.35, 'rgba(255,200,90,0.45)');
    glow.addColorStop(1, 'rgba(255,180,80,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sunX - 175 * S, sunY - 175 * S, 350 * S, 350 * S);
    ctx.save();
    ctx.translate(sunX, sunY); ctx.rotate(time * 0.05);
    ctx.fillStyle = 'rgba(255,220,120,0.35)';
    for (var ray = 0; ray < 8; ray++) {
      ctx.rotate(Math.PI / 4);
      ctx.beginPath();
      ctx.moveTo(40 * S, -7 * S); ctx.lineTo(66 * S, 0); ctx.lineTo(40 * S, 7 * S);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = mixc(p.a.sun, p.b.sun, p.t);
    ctx.beginPath(); ctx.arc(sunX, sunY, 34 * S, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.arc(sunX - 10 * S, sunY - 11 * S, 13 * S, 0, Math.PI * 2); ctx.fill();
    // parallax clouds, bright and puffy with warm bellies
    for (var i = 0; i < clouds.length; i++) {
      var c = clouds[i];
      var cx = ((c.x * (W + 300) + time * c.v * (c.layer ? 1.7 : 0.8) + gust.power * gust.dir * time * 16) % (W + 300)) - 150;
      var cy = c.y * H + Math.sin(time * 0.4 + i * 2) * 4;
      var cs = c.s * S * (c.layer ? 1.15 : 0.8);
      ctx.fillStyle = c.layer ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.62)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 48 * cs, 17 * cs, 0, 0, Math.PI * 2);
      ctx.ellipse(cx - 30 * cs, cy + 5 * cs, 31 * cs, 13 * cs, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 32 * cs, cy + 5 * cs, 34 * cs, 14 * cs, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 2 * cs, cy - 12 * cs, 31 * cs, 16 * cs, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,170,110,0.4)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 12 * cs, 44 * cs, 10 * cs, 0, 0, Math.PI);
      ctx.fill();
    }
    // birds crossing in little flocks
    ctx.strokeStyle = 'rgba(35,35,90,0.6)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    for (var b = 0; b < 6; b++) {
      var bx = ((time * (16 + b * 3.5) + b * 150) % (W + 160)) - 80;
      var by = H * (0.1 + (b % 3) * 0.055) + Math.sin(time * 1.8 + b) * 6 + (b > 2 ? 26 : 0);
      var flap = Math.sin(time * 10 + b * 2) * 4.5;
      ctx.beginPath();
      ctx.moveTo(bx - 10, by + flap); ctx.quadraticCurveTo(bx - 3, by - 3.5, bx, by);
      ctx.quadraticCurveTo(bx + 3, by - 3.5, bx + 10, by + flap);
      ctx.stroke();
    }
  }

  function drawFarSkyline(time) {
    // distant city layer for depth, hazy blue-violet
    ctx.fillStyle = 'rgba(70,90,190,0.35)';
    var rng = 7;
    function rnd() { rng = (rng * 1103515245 + 12345) % 2147483648; return rng / 2147483648; }
    var x = -8;
    while (x < W + 10) {
      var w = 26 + rnd() * 34, h = (52 + rnd() * 78) * S;
      ctx.fillRect(x, H - 26 * S - h, w, h + 30 * S);
      if (rnd() < 0.4) ctx.fillRect(x + w * 0.35, H - 26 * S - h - 12 * S, 4, 12 * S);
      x += w + 3 + rnd() * 7;
    }
    ctx.fillStyle = 'rgba(255,240,180,0.5)';
    for (var wi = 0; wi < 26; wi++) {
      var wx = (wi * 53.7) % W, wy = H - (46 + (wi * 37.3) % 84) * S;
      ctx.fillRect(wx, wy, 3.4, 4.6);
    }
  }

  // ---------- kite drawing: shapes, patterns, bamboo frame, paper shading ----------
  function kitePath(shape, size) {
    var w2 = size * 0.62, top = -size, bot = size * 1.25, mid = -size * 0.08;
    ctx.beginPath();
    if (shape === 'delta') {
      ctx.moveTo(0, top); ctx.lineTo(size * 0.95, size * 0.55);
      ctx.lineTo(0, size * 0.3); ctx.lineTo(-size * 0.95, size * 0.55);
    } else if (shape === 'box') {
      ctx.moveTo(-size * 0.55, -size * 0.8); ctx.lineTo(size * 0.55, -size * 0.8);
      ctx.lineTo(size * 0.55, size * 0.15); ctx.lineTo(size * 0.4, size * 0.15);
      ctx.lineTo(size * 0.4, size * 0.95); ctx.lineTo(-size * 0.4, size * 0.95);
      ctx.lineTo(-size * 0.4, size * 0.15); ctx.lineTo(-size * 0.55, size * 0.15);
    } else if (shape === 'bird') {
      ctx.moveTo(0, -size * 0.75);
      ctx.quadraticCurveTo(size * 0.55, -size * 0.95, size * 1.05, -size * 0.25);
      ctx.quadraticCurveTo(size * 0.6, -size * 0.05, size * 0.42, size * 0.25);
      ctx.lineTo(size * 0.3, size * 1.05); ctx.lineTo(0, size * 0.72);
      ctx.lineTo(-size * 0.3, size * 1.05); ctx.lineTo(-size * 0.42, size * 0.25);
      ctx.quadraticCurveTo(-size * 0.6, -size * 0.05, -size * 1.05, -size * 0.25);
      ctx.quadraticCurveTo(-size * 0.55, -size * 0.95, 0, -size * 0.75);
    } else { // diamond
      ctx.moveTo(0, top); ctx.lineTo(w2, mid); ctx.lineTo(0, bot); ctx.lineTo(-w2, mid);
    }
    ctx.closePath();
    return { w2: w2, top: top, bot: bot, mid: mid };
  }
  function shadeKite(size) {
    // paper gradient: bright top-left, warm shade bottom-right + soft sheen
    var g = ctx.createLinearGradient(-size, -size, size, size * 1.2);
    g.addColorStop(0, 'rgba(255,255,255,0.38)');
    g.addColorStop(0.45, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(60,10,60,0.22)');
    ctx.fillStyle = g;
    ctx.fillRect(-size * 1.2, -size * 1.2, size * 2.4, size * 2.6);
  }
  function frameKite(shape, size, m) {
    ctx.strokeStyle = 'rgba(120,72,25,0.85)'; ctx.lineWidth = Math.max(1.6, size * 0.045);
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (shape === 'delta') {
      ctx.moveTo(0, -size); ctx.lineTo(0, size * 0.3);
      ctx.moveTo(-size * 0.95, size * 0.55); ctx.lineTo(size * 0.95, size * 0.55);
      ctx.moveTo(0, -size); ctx.lineTo(-size * 0.95, size * 0.55);
      ctx.moveTo(0, -size); ctx.lineTo(size * 0.95, size * 0.55);
    } else if (shape === 'box') {
      ctx.moveTo(-size * 0.55, -size * 0.8); ctx.lineTo(size * 0.55, size * 0.15);
      ctx.moveTo(size * 0.55, -size * 0.8); ctx.lineTo(-size * 0.55, size * 0.15);
      ctx.moveTo(-size * 0.4, size * 0.15); ctx.lineTo(size * 0.4, size * 0.95);
      ctx.moveTo(size * 0.4, size * 0.15); ctx.lineTo(-size * 0.4, size * 0.95);
    } else if (shape === 'bird') {
      ctx.moveTo(0, -size * 0.75); ctx.lineTo(0, size * 0.72);
      ctx.moveTo(-size * 1.0, -size * 0.28); ctx.quadraticCurveTo(0, size * 0.05, size * 1.0, -size * 0.28);
    } else {
      ctx.moveTo(0, m.top); ctx.lineTo(0, m.bot);
      ctx.moveTo(-m.w2, m.mid); ctx.lineTo(m.w2, m.mid);
      // bowed horizontal spar hint
      ctx.moveTo(-m.w2, m.mid); ctx.quadraticCurveTo(0, m.mid - size * 0.16, m.w2, m.mid);
    }
    ctx.stroke();
    // bridle point
    ctx.fillStyle = '#5a3a00';
    ctx.beginPath(); ctx.arc(0, m.mid, Math.max(2, size * 0.06), 0, Math.PI * 2); ctx.fill();
  }
  function drawKite(x, y, size, rot, skinId, enemy) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    var shape = enemy ? enemy.shape : 'diamond';
    var m = kitePath(shape, size);
    if (enemy && enemy.kind === 'golden') {
      ctx.shadowColor = 'rgba(255,200,40,0.95)';
      ctx.shadowBlur = 26;
      ctx.fillStyle = '#ffc300'; ctx.fill();
      ctx.shadowBlur = 0;
      ctx.save(); kitePath(shape, size); ctx.clip();
      ctx.fillStyle = '#ffe066';
      ctx.beginPath();
      ctx.moveTo(0, m.top); ctx.lineTo(m.w2, m.mid); ctx.lineTo(0, m.mid); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ff9e00';
      ctx.beginPath();
      ctx.moveTo(-m.w2, m.mid); ctx.lineTo(0, m.mid); ctx.lineTo(0, m.bot); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff3b0';
      ctx.font = '900 ' + Math.round(size * 0.85) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('★', 0, m.mid + size * 0.12);
      shadeKite(size);
      ctx.restore();
    } else if (enemy) {
      var cols = enemy.cols;
      ctx.fillStyle = cols[0]; ctx.fill();
      ctx.save(); kitePath(shape, size); ctx.clip();
      if (enemy.pattern === 'stripes') {
        ctx.fillStyle = cols[1];
        for (var sI = -2; sI < 3; sI++) {
          ctx.save(); ctx.rotate(0.6);
          ctx.fillRect(sI * size * 0.55 - size * 0.14, -size * 1.4, size * 0.28, size * 2.8);
          ctx.restore();
        }
        ctx.fillStyle = cols[2];
        ctx.beginPath(); ctx.arc(0, m.mid, size * 0.3, 0, Math.PI * 2); ctx.fill();
      } else if (enemy.pattern === 'dots') {
        ctx.fillStyle = cols[1];
        var dots = [[-0.3, -0.45], [0.3, -0.45], [0, -0.05], [-0.32, 0.35], [0.32, 0.35], [0, 0.75]];
        for (var dI = 0; dI < dots.length; dI++) {
          ctx.beginPath();
          ctx.arc(dots[dI][0] * size, dots[dI][1] * size, size * 0.17, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = cols[2];
        ctx.beginPath(); ctx.arc(0, m.mid, size * 0.2, 0, Math.PI * 2); ctx.fill();
      } else if (enemy.pattern === 'checker') {
        var cell = size * 0.42;
        ctx.fillStyle = cols[1];
        for (var cxI = -2; cxI < 2; cxI++) for (var cyI = -3; cyI < 3; cyI++) {
          if ((cxI + cyI) % 2 === 0) ctx.fillRect(cxI * cell, cyI * cell, cell, cell);
        }
        ctx.fillStyle = cols[2];
        ctx.fillRect(-size, m.mid - size * 0.09, size * 2, size * 0.18);
      } else { // quarters
        ctx.fillStyle = cols[1];
        ctx.beginPath();
        ctx.moveTo(0, m.top); ctx.lineTo(m.w2, m.mid); ctx.lineTo(0, m.mid); ctx.closePath(); ctx.fill();
        ctx.fillStyle = cols[2];
        ctx.beginPath();
        ctx.moveTo(-m.w2, m.mid); ctx.lineTo(0, m.mid); ctx.lineTo(0, m.bot); ctx.closePath(); ctx.fill();
      }
      if (enemy.kind === 'ace') {
        // angry eyes + jagged mouth: this one hunts you
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(-size * 0.22, -size * 0.28, size * 0.16, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(size * 0.22, -size * 0.28, size * 0.16, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1a1a2e';
        ctx.beginPath(); ctx.arc(-size * 0.2, -size * 0.26, size * 0.075, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(size * 0.24, -size * 0.26, size * 0.075, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#1a1a2e'; ctx.lineWidth = size * 0.07; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-size * 0.38, -size * 0.48); ctx.lineTo(-size * 0.1, -size * 0.36);
        ctx.moveTo(size * 0.38, -size * 0.48); ctx.lineTo(size * 0.1, -size * 0.36);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        var teeth = 5;
        ctx.moveTo(-size * 0.3, size * 0.28);
        for (var tI = 0; tI < teeth; tI++) {
          ctx.lineTo(-size * 0.3 + (tI + 0.5) * size * 0.12, size * 0.46);
          ctx.lineTo(-size * 0.3 + (tI + 1) * size * 0.12, size * 0.28);
        }
        ctx.closePath(); ctx.fill();
      }
      shadeKite(size);
      ctx.restore();
    } else if (skinId === 'classic') {
      ctx.fillStyle = '#ff2e4d'; ctx.fill();
      ctx.save(); kitePath(shape, size); ctx.clip();
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath(); ctx.moveTo(0, m.top); ctx.lineTo(m.w2, m.mid); ctx.lineTo(0, m.mid); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.moveTo(-m.w2, m.mid); ctx.lineTo(0, m.mid); ctx.lineTo(0, m.bot); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#118ab2';
      ctx.beginPath(); ctx.moveTo(0, m.mid); ctx.lineTo(m.w2, m.mid); ctx.lineTo(0, m.bot); ctx.closePath(); ctx.fill();
      shadeKite(size);
      ctx.restore();
    } else if (skinId === 'batik') {
      ctx.fillStyle = '#8a4b16'; ctx.fill();
      ctx.save(); kitePath(shape, size); ctx.clip();
      ctx.strokeStyle = '#f5c542'; ctx.lineWidth = Math.max(2, size * 0.06);
      var rings = [[0, -0.35, 0.34], [-0.34, 0.28, 0.24], [0.34, 0.28, 0.24], [0, 0.72, 0.2]];
      for (var i = 0; i < rings.length; i++) {
        ctx.beginPath();
        ctx.arc(rings[i][0] * size, rings[i][1] * size, rings[i][2] * size, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(rings[i][0] * size, rings[i][1] * size, rings[i][2] * size * 0.55, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#ffe8a3';
        ctx.beginPath(); ctx.arc(rings[i][0] * size, rings[i][1] * size, size * 0.07, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#ff5d73';
      for (var d = 0; d < 7; d++) {
        ctx.beginPath();
        ctx.arc(-m.w2 + (d + 0.5) * (2 * m.w2 / 7), m.mid + size * 0.12, size * 0.075, 0, Math.PI * 2);
        ctx.fill();
      }
      shadeKite(size);
      ctx.restore();
    } else if (skinId === 'garuda') {
      ctx.fillStyle = '#ffc300'; ctx.fill();
      ctx.save(); kitePath(shape, size); ctx.clip();
      ctx.fillStyle = '#ff8c00';
      ctx.beginPath(); ctx.moveTo(0, m.top); ctx.lineTo(m.w2, m.mid); ctx.lineTo(0, m.mid); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#5a3a00';
      var u = size / 34;
      ctx.beginPath();
      var pts = [[0, -20], [5, -6], [26, -14], [14, 2], [20, 16], [0, 6], [-20, 16], [-14, 2], [-26, -14], [-5, -6]];
      ctx.moveTo(pts[0][0] * u, pts[0][1] * u);
      for (var pi = 1; pi < pts.length; pi++) ctx.lineTo(pts[pi][0] * u, pts[pi][1] * u);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e63946';
      ctx.beginPath(); ctx.arc(0, -16 * u, 4.4 * u, 0, Math.PI * 2); ctx.fill();
      shadeKite(size);
      ctx.restore();
    } else { // neon
      ctx.shadowColor = 'rgba(34,211,238,0.8)'; ctx.shadowBlur = 16;
      ctx.fillStyle = '#141b4d'; ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 3; kitePath(shape, size); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, m.top * 0.62); ctx.lineTo(m.w2 * 0.62, m.mid); ctx.lineTo(0, m.bot * 0.72); ctx.lineTo(-m.w2 * 0.62, m.mid);
      ctx.closePath();
      ctx.strokeStyle = '#f472b6'; ctx.lineWidth = 2.4; ctx.stroke();
      ctx.fillStyle = '#a5f3fc';
      ctx.beginPath(); ctx.arc(0, m.mid, size * 0.1, 0, Math.PI * 2); ctx.fill();
    }
    // crisp paper edge + bamboo frame
    ctx.strokeStyle = 'rgba(70,35,10,0.55)'; ctx.lineWidth = 1.6;
    kitePath(shape, size); ctx.stroke();
    frameKite(shape, size, m);
    ctx.restore();
  }

  var TAIL_COLS = ['#ff2e4d', '#ffd23f', '#118ab2', '#2ee66b', '#ff7b00', '#f472b6'];
  function drawTail(points, cols, time, scale) {
    scale = scale || 1;
    for (var i = 1; i < points.length; i++) {
      var p = points[i], q = points[i - 1];
      ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      if (i % 2 === 0) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.sin(time * 7 + i * 1.3) * 0.7 + Math.atan2(p.y - q.y, p.x - q.x) + Math.PI / 2);
        ctx.fillStyle = cols[(i / 2) % cols.length | 0];
        var tw = 8 * S * scale, th = 12 * S * scale;
        ctx.beginPath();
        ctx.moveTo(-tw, 0); ctx.lineTo(tw, 0); ctx.lineTo(0, th);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath();
        ctx.moveTo(0, 0); ctx.lineTo(tw, 0); ctx.lineTo(0, th);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }
  }
  function updateTailChain(chain, kx, ky, dt, time, segLen) {
    if (Math.hypot(chain[0].x - kx, chain[0].y - ky) > 260) {
      for (var j = 0; j < chain.length; j++) {
        chain[j].x = chain[j].px = kx;
        chain[j].y = chain[j].py = ky + j * segLen;
      }
    }
    chain[0].x = kx; chain[0].y = ky;
    for (var i = 1; i < chain.length; i++) {
      var p = chain[i];
      var vx = (p.x - p.px) * 0.86, vy = (p.y - p.py) * 0.86;
      p.px = p.x; p.py = p.y;
      p.x += vx + Math.sin(time * 6 + i) * 26 * dt + gust.power * gust.dir * 70 * dt;
      p.y += vy + 140 * dt;
      var q = chain[i - 1];
      var dx = p.x - q.x, dy = p.y - q.y;
      var d = Math.hypot(dx, dy) || 1;
      p.x = q.x + dx / d * segLen;
      p.y = q.y + dy / d * segLen;
    }
  }

  // ---------- ambient distant duels (title scene + gameplay backdrop) ----------
  var AMBIENT_COLS = [
    ['#ff2e88', '#ffd23f', '#118ab2'], ['#06d6a0', '#ffffff', '#ef476f'],
    ['#7b2ff7', '#f7b731', '#22d3ee'], ['#ff7b00', '#ffe8a3', '#06d6a0'],
    ['#118ab2', '#ffd23f', '#ff2e4d'], ['#2ee66b', '#7b2ff7', '#ffffff']
  ];
  function spawnAmbient() {
    var dir = Math.random() < 0.5 ? 1 : -1;
    ambient.push({
      x: dir > 0 ? -40 : W + 40,
      baseY: H * rand(0.1, 0.42),
      dir: dir, vx: dir * rand(26, 52) * S,
      bobA: rand(10, 26) * S, bobF: rand(0.6, 1.2), phase: rand(0, 6.28),
      size: rand(13, 20) * S,
      cols: pick(AMBIENT_COLS),
      shape: pick(['diamond', 'delta', 'bird']),
      pattern: pick(['quarters', 'stripes', 'dots']),
      state: 'fly', vy: 0, rot: 0, vr: 0, y: 0, age: 0
    });
  }
  function seedAmbient() {
    ambient = [];
    for (var i = 0; i < 6; i++) {
      spawnAmbient();
      var a = ambient[ambient.length - 1];
      a.x = W * (0.08 + i * 0.17) + rand(-24, 24);
      a.age = rand(0, 4);
    }
  }
  function updateAmbient(dt, time) {
    var want = mode === 'title' ? 6 : 4;
    if (ambient.length < want && Math.random() < dt * 1.4) spawnAmbient();
    for (var i = ambient.length - 1; i >= 0; i--) {
      var a = ambient[i];
      a.age += dt;
      if (a.state === 'fly') {
        a.x += (a.vx + gust.power * gust.dir * 30 * S) * dt;
        a.y = a.baseY + Math.sin(time * a.bobF * 2 + a.phase) * a.bobA;
        a.rot = Math.sin(time * 2 + a.phase) * 0.3 + (a.dir > 0 ? 0.2 : -0.2);
        if (a.x < -70 || a.x > W + 70) { ambient.splice(i, 1); continue; }
        // occasionally one loses its duel and spirals down
        if (a.age > 3 && Math.random() < dt * 0.045) {
          a.state = 'fall'; a.vy = -16; a.vr = rand(3, 5.5) * (Math.random() < 0.5 ? -1 : 1);
          burst(a.x, a.y, ['#ffffff', a.cols[0]], 7, 130);
        }
      } else {
        a.vy += 230 * S * dt;
        a.y += a.vy * dt;
        a.x += Math.sin(time * 5.5 + a.phase) * 95 * S * dt;
        a.rot += a.vr * dt;
        if (a.y > H + 50) ambient.splice(i, 1);
      }
    }
  }
  function drawAmbient(time) {
    ctx.globalAlpha = mode === 'title' ? 0.92 : 0.6;
    for (var i = 0; i < ambient.length; i++) {
      var a = ambient[i];
      if (a.state === 'fly') {
        drawString({ x: a.x - a.dir * 46 * S, y: H - 30 * S }, a, 30 * S, 'rgba(255,255,255,0.4)', 1.2);
      } else {
        drawString({ x: a.x + 22 * S, y: a.y + 64 * S }, a, 26 * S, 'rgba(255,255,255,0.4)', 1.2);
      }
      drawKite(a.x, a.y, a.size, a.rot, null, a);
      // tiny ribbon tail
      ctx.strokeStyle = a.cols[1]; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y + a.size * 1.1);
      ctx.quadraticCurveTo(
        a.x + Math.sin(time * 5 + a.phase) * 12 * S, a.y + a.size * 1.9,
        a.x + Math.sin(time * 5 + a.phase + 1.2) * 17 * S, a.y + a.size * 2.7);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // ---------- spool + hand + tension meter ----------
  function drawSpool(time) {
    var a = anchor();
    var dangerFlash = danger > 0.25 && Math.sin(time * 26) > 0;
    var jx = danger > 0.25 ? rand(-2, 2) : 0;
    ctx.save();
    ctx.translate(a.x + jx, a.y);
    ctx.fillStyle = '#c68642';
    ctx.beginPath();
    ctx.moveTo(-16 * S, 130 * S); ctx.lineTo(-13 * S, 18 * S);
    ctx.quadraticCurveTo(0, 6 * S, 14 * S, 16 * S);
    ctx.lineTo(20 * S, 130 * S); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ff2e4d'; // sleeve cuff
    ctx.fillRect(-17 * S, 86 * S, 36 * S, 16 * S);
    ctx.fillStyle = '#ffd23f';
    ctx.fillRect(-17 * S, 86 * S, 36 * S, 4 * S);
    ctx.save();
    ctx.rotate(Math.sin(spoolSpin) * 0.06);
    ctx.fillStyle = '#8a4b16';
    ctx.fillRect(-30 * S, -13 * S, 60 * S, 26 * S);
    ctx.fillStyle = '#f8f4e8';
    for (var i = 0; i < 9; i++) ctx.fillRect((-27 + i * 6.4) * S, -11 * S, 3.4 * S, 22 * S);
    ctx.fillStyle = '#e4572e';
    ctx.beginPath(); ctx.ellipse(-31 * S, 0, 7 * S, 19 * S, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(31 * S, 0, 7 * S, 19 * S, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath(); ctx.arc(-31 * S, 0, 4 * S, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(31 * S, 0, 4 * S, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#d99a55';
    for (var f = 0; f < 4; f++) {
      ctx.beginPath();
      ctx.ellipse((-18 + f * 12) * S, 15 * S, 6.5 * S, 10 * S, 0.25, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    if (mode === 'playing' || mode === 'dying') {
      var mx = a.x + 58 * S, my = a.y - 118 * S, mh = 118 * S, mw = 13 * S;
      ctx.fillStyle = 'rgba(8,15,34,0.55)';
      ctx.beginPath(); ctx.roundRect(mx - 4, my - 6, mw + 8, mh + 12, 9); ctx.fill();
      var zones = [
        { from: 0, to: 0.42, col: '#7dd3fc' },
        { from: 0.42, to: 0.82, col: '#2ee66b' },
        { from: 0.82, to: 1, col: '#ff3355' }
      ];
      for (var z = 0; z < zones.length; z++) {
        ctx.fillStyle = zones[z].col;
        ctx.globalAlpha = 0.35;
        ctx.fillRect(mx, my + mh * (1 - zones[z].to), mw, mh * (zones[z].to - zones[z].from));
        ctx.globalAlpha = 1;
      }
      var fillCol = tension > 0.82 ? '#ff3355' : tension >= 0.42 ? '#2ee66b' : '#38bdf8';
      if (dangerFlash) fillCol = '#ffffff';
      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.roundRect(mx, my + mh * (1 - tension), mw, Math.max(4, mh * tension), 5);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(mx - 5, my + mh * (1 - tension) - 2, mw + 10, 4);
      ctx.font = '900 ' + Math.round(15 * S + 4) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      var word = tension > 0.82 ? 'RED!' : tension >= 0.42 ? 'SHARP' : 'SLACK';
      ctx.fillStyle = tension > 0.82 ? '#ff5d73' : tension >= 0.42 ? '#2ee66b' : '#bae6fd';
      ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 4;
      ctx.strokeText(word, mx + mw / 2, my - 14 * S);
      ctx.fillText(word, mx + mw / 2, my - 14 * S);
    }
  }

  // ---------- enemies: normal, GOLDEN bonus, ACE hunter ----------
  var ENEMY_COLS = AMBIENT_COLS;
  function spawnEnemy(kind) {
    var dir = Math.random() < 0.5 ? 1 : -1;
    var diff = Math.min(1.9, 1 + elapsed * 0.008) * (hard ? 1.35 : 1);
    var e = {
      kind: kind || 'normal',
      x: dir > 0 ? -55 : W + 55,
      baseY: H * rand(0.13, 0.46),
      dir: dir,
      vx: dir * rand(58, 112) * diff * S,
      bobA: rand(14, 40) * S, bobF: rand(0.7, 1.5), phase: rand(0, 6.28),
      size: rand(25, 34) * S,
      cols: pick(ENEMY_COLS),
      shape: pick(['diamond', 'diamond', 'delta', 'box', 'bird']),
      pattern: pick(['quarters', 'stripes', 'dots', 'checker']),
      age: 0, state: 'fly', vy: 0, rot: 0, vr: 0, y: 0,
      nearCd: 0, acePhase: 'enter', aceT: 0, diveVx: 0, diveVy: 0, warned: false
    };
    if (e.kind === 'golden') {
      e.baseY = H * rand(0.16, 0.36);
      e.vx = dir * rand(120, 150) * S * (hard ? 1.2 : 1);
      e.size = 32 * S;
      e.shape = 'diamond';
    }
    if (e.kind === 'ace') {
      e.baseY = H * rand(0.18, 0.3);
      e.vx = dir * 95 * S;
      e.size = 38 * S;
      e.shape = 'diamond'; e.pattern = 'quarters';
      e.cols = ['#1a1a2e', '#ff2e4d', '#ffd23f'];
    }
    e.y = e.baseY;
    enemies.push(e);
    return e;
  }
  function enemyAnchor(e) { return { x: e.x - e.dir * 60 * S, y: H + 50 }; }

  // ---------- effects ----------
  function burst(x, y, cols, n, power) {
    for (var i = 0; i < n; i++) {
      var a = rand(0, Math.PI * 2), v = rand(40, power || 220) * S;
      particles.push({
        x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60 * S,
        life: rand(0.35, 0.85), t: 0, size: rand(2.5, 5.5) * S,
        col: pick(cols)
      });
    }
  }
  function scrapBurst(x, y, cols, n) {
    for (var i = 0; i < n; i++) {
      var a = rand(0, Math.PI * 2), v = rand(70, 300) * S;
      scraps.push({
        x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 130 * S,
        rot: rand(0, 6.28), vr: rand(-11, 11),
        w: rand(6, 14) * S, h: rand(4, 9) * S,
        life: rand(0.8, 1.5), t: 0, col: pick(cols), phase: rand(0, 6.28)
      });
    }
  }
  function floater(x, y, text, col, size, shout) {
    floaters.push({ x: clamp(x, 70, W - 70), y: y, text: text, col: col, size: size || 26, t: 0, shout: !!shout });
  }
  function shout(text, col) {
    floater(W / 2, H * 0.3, text, col || '#ffd23f', 40, true);
  }

  // ---------- game flow ----------
  var els = {};
  ['hud', 'scoreVal', 'bestVal', 'combo', 'goal', 'titleScreen', 'overScreen', 'overReason',
   'finalScore', 'finalBest', 'newBest', 'reviveBtn', 'pilot', 'hardToggle', 'mute']
    .forEach(function (id) { els[id] = document.getElementById(id); });
  function syncPlatformUI() {
    var p = window.Platform.getPlayer();
    els.pilot.textContent = 'Pilot: ' + p.name +
      (window.Platform.mode === 'cherry' ? '' : ' \u00b7 preview');
    document.querySelectorAll('.skin').forEach(function (b) {
      var itemId = { batik: 'skin_batik', garuda: 'skin_garuda', neon: 'skin_neon' }[b.dataset.skin];
      var tag = b.querySelector('.price');
      if (tag) tag.textContent = itemId ? window.Platform.priceTag(itemId) : 'FREE';
    });
    syncHardUI();
    els.reviveBtn.textContent = 'REVIVE \u2014 FRESH KITE \u00b7 ' +
      window.Platform.priceTag('revive');
  }
  window.Platform.onPlayer(syncPlatformUI);
  els.bestVal.textContent = best;

  // build bouncing title letters
  (function buildTitle() {
    var h1 = document.getElementById('gameTitle');
    [['ADU', ''], ['LAYANGAN', 'accent']].forEach(function (row) {
      var span = document.createElement('span');
      span.className = 'row ' + row[1];
      row[0].split('').forEach(function (ch, i) {
        var c = document.createElement('span');
        c.className = 'ch';
        c.textContent = ch;
        c.style.animationDelay = (i * 0.09) + 's';
        span.appendChild(c);
      });
      h1.appendChild(span);
    });
  })();

  function syncSkinUI() {
    document.querySelectorAll('.skin').forEach(function (b) {
      b.classList.toggle('sel', b.dataset.skin === skin);
    });
  }
  function syncHardUI() {
    els.hardToggle.textContent = 'STORM MODE: ' + (hard ? 'ON x2'
      : 'OFF \u00b7 ' + window.Platform.priceTag('hard_mode'));
    els.hardToggle.classList.toggle('on', hard);
  }
  function syncGoalUI() {
    if (goalIdx >= GOALS.length) {
      els.goal.innerHTML = '&#9733; <b>ALL GOALS DONE!</b>';
      return;
    }
    var g = GOALS[goalIdx];
    els.goal.innerHTML = '&#127919; ' + g.text + ' &nbsp;<b>' + g.prog() + '</b>';
  }
  syncSkinUI(); syncHardUI(); syncPlatformUI();

  document.querySelectorAll('.skin').forEach(function (b) {
    b.addEventListener('click', function () {
      AudioSys.init();
      var id = b.dataset.skin;
      var itemId = { batik: 'skin_batik', garuda: 'skin_garuda', neon: 'skin_neon' }[id];
      var apply = function () {
        if (skin !== id) { heroPop = 1; heroSpin = 1; }
        skin = id;
        localStorage.setItem('adu-layangan.skin', skin);
        syncSkinUI(); AudioSys.pop();
        var hp = heroPos(performance.now() / 1000);
        burst(hp.x, hp.y, TAIL_COLS, 14, 190);
      };
      if (itemId) window.Platform.purchase(itemId).then(function (ok) { if (ok) apply(); });
      else apply();
    });
  });
  els.hardToggle.addEventListener('click', function () {
    AudioSys.init();
    var flip = function () {
      hard = !hard;
      localStorage.setItem('adu-layangan.hard', hard ? '1' : '0');
      syncHardUI(); AudioSys.pop();
    };
    if (!hard) window.Platform.purchase('hard_mode').then(function (ok) { if (ok) flip(); });
    else flip();
  });
  els.mute.addEventListener('click', function (ev) {
    ev.stopPropagation();
    AudioSys.init();
    AudioSys.muted = !AudioSys.muted;
    els.mute.innerHTML = AudioSys.muted ? '&#128263;' : '&#128266;';
  });

  function resetRun() {
    score = 0; combo = 0; comboTimer = 0; elapsed = 0; cuts = 0; bestComboRun = 0;
    revived = false; invuln = 0; danger = 0; tension = 0.55;
    theta = 0.25; omega = 0.5; ropeLen = H * 0.62;
    enemies = []; particles = []; floaters = []; scraps = []; sparkles = [];
    playerFall = null; slowmo = 0; cheerT = 0; goalIdx = 0;
    spawnTimer = 1.1; goldenTimer = rand(13, 19); aceTimer = rand(22, 30);
    gust = { phase: 'calm', t: rand(5, 8), dir: 1, power: 0 };
    els.scoreVal.textContent = '0';
    els.combo.style.opacity = '0';
    syncGoalUI();
  }
  function startGame() {
    AudioSys.init();
    resetRun();
    mode = 'playing';
    els.titleScreen.classList.add('hidden');
    els.overScreen.classList.add('hidden');
    els.hud.classList.remove('hidden');
    els.goal.classList.remove('hidden');
    floater(W / 2, H * 0.3, 'CUT THEM ALL!', '#7df0ff', 33, true);
  }
  function gameOver(reason) {
    if (mode !== 'playing') return;
    mode = 'dying';
    overTimer = 0;
    overReason = reason;
    var kp = kitePos();
    playerFall = { x: kp.x, y: kp.y, vx: omega * ropeLen * 0.4, vy: -40, rot: theta, vr: rand(2.5, 4.5) * (Math.random() < 0.5 ? -1 : 1) };
    scrapBurst(kp.x, kp.y, ['#ffffff', '#ffd23f', '#ff5d73'], 18);
    burst(kp.x, kp.y, ['#ffffff', '#ffd23f', '#ff5d73'], 22, 260);
    if (reason === 'snap') AudioSys.snap(); else AudioSys.cut();
    AudioSys.thock();
    shake = Math.max(shake, 8);
    shout(reason === 'snap' ? 'SNAPPED!' : 'CUT DOWN!', '#ff5d73');
  }
  function showOver() {
    mode = 'over';
    var final = Math.floor(score);
    var isBest = final > best;
    if (isBest) { best = final; localStorage.setItem('adu-layangan.best', String(best)); }
    els.bestVal.textContent = best;
    els.overReason.textContent = overReason === 'snap'
      ? 'Your string snapped in the red!'
      : 'A rival cut your string!';
    els.finalScore.textContent = final;
    els.finalBest.textContent = 'Best ' + best + '  ·  ' + cuts + ' kites cut  ·  combo x' + Math.max(1, bestComboRun);
    els.newBest.classList.toggle('hidden', !isBest);
    els.reviveBtn.classList.toggle('hidden', revived);
    els.overScreen.classList.remove('hidden');
    els.hud.classList.add('hidden');
    els.goal.classList.add('hidden');
  }
  document.getElementById('startBtn').addEventListener('click', startGame);
  document.getElementById('restartBtn').addEventListener('click', startGame);
  document.getElementById('menuBtn').addEventListener('click', function () {
    mode = 'title';
    els.overScreen.classList.add('hidden');
    els.titleScreen.classList.remove('hidden');
    resetRun();
  });
  els.reviveBtn.addEventListener('click', function () {
    window.Platform.purchase('revive').then(function (ok) {
      if (!ok) return;
      revived = true;
      enemies = [];
      tension = 0.55; danger = 0; theta = 0; omega = 0.45;
      ropeLen = H * 0.62; invuln = 2.5; combo = 0; comboTimer = 0;
      playerFall = null; aceTimer = Math.max(aceTimer, 16);
      mode = 'playing';
      els.overScreen.classList.add('hidden');
      els.hud.classList.remove('hidden');
      els.goal.classList.remove('hidden');
      shout('FRESH KITE!', '#2ee66b');
      AudioSys.pop(); AudioSys.cheer(false);
      cheerT = 1;
    });
  });

  // ---------- input: ONE touch ----------
  function press(on) {
    if (on) AudioSys.init();
    holding = on;
  }
  stage.addEventListener('pointerdown', function (e) {
    if (e.target.closest('button') || e.target.closest('.overlay')) return;
    press(true);
  });
  window.addEventListener('pointerup', function () { press(false); });
  window.addEventListener('pointercancel', function () { press(false); });
  window.addEventListener('keydown', function (e) {
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) press(true); }
  });
  window.addEventListener('keyup', function (e) {
    if (e.code === 'Space') press(false);
  });

  // ---------- cut celebration ----------
  function onCut(e, hit) {
    e.state = 'fall'; e.vy = -34; e.vr = rand(3.5, 6.5) * (Math.random() < 0.5 ? -1 : 1);
    cuts++;
    combo = comboTimer > 0 ? Math.min(9, combo + 1) : 1;
    comboTimer = 3.5;
    bestComboRun = Math.max(bestComboRun, combo);
    var mult = hard ? 2 : 1;
    var pts = 100 * combo * mult;
    if (e.kind === 'golden') pts = 500 * mult + 50 * combo;
    if (e.kind === 'ace') pts = 400 * mult + 50 * combo;
    score += pts;
    floater(hit.x, hit.y - 18, '+' + pts, e.kind === 'golden' ? '#ffe066' : '#ffd23f', 28 + combo * 2);
    if (e.kind === 'golden') {
      shout('GOLDEN KITE!', '#ffe066');
      slowmo = 1.15;
      AudioSys.chime();
      scrapBurst(hit.x, hit.y, ['#ffc300', '#ffe066', '#fff3b0', '#ff9e00'], 34);
      burst(hit.x, hit.y, ['#ffe066', '#ffffff'], 26, 300);
    } else if (e.kind === 'ace') {
      shout('ACE DOWN!', '#ff9f1c');
      scrapBurst(hit.x, hit.y, ['#ff2e4d', '#ffd23f', '#1a1a2e', '#ffffff'], 30);
      burst(hit.x, hit.y, ['#ffffff', '#ff5d73'], 22, 280);
    } else {
      scrapBurst(hit.x, hit.y, [e.cols[0], e.cols[1], e.cols[2], '#ffffff'], 22);
      burst(hit.x, hit.y, ['#ffffff', '#ffd23f', e.cols[0]], 16, 240);
      if (combo >= 6) shout('INSANE!', '#f472b6');
      else if (combo >= 4) shout('NICE!', '#2ee66b');
      else if (combo >= 2) shout('CUT!', '#ffd23f');
      else if (Math.random() < 0.55) shout('CUT!', '#ffd23f');
    }
    if (combo >= 2) {
      els.combo.textContent = 'COMBO x' + combo;
      els.combo.style.opacity = '';
      els.combo.classList.remove('pop');
      void els.combo.offsetWidth;
      els.combo.classList.add('pop');
    }
    if (combo === 3 || combo === 5 || combo === 7) {
      floater(W / 2, H * 0.235, 'COMBO x' + combo + '!', '#7df0ff', 27, true);
    }
    shake = Math.max(shake, e.kind === 'normal' ? 3.5 : 6);
    cheerT = Math.max(cheerT, combo >= 4 || e.kind !== 'normal' ? 1.6 : 0.9);
    AudioSys.cut();
    AudioSys.pluck(combo);
    AudioSys.cheer(combo >= 4 || e.kind !== 'normal');
    syncGoalUI();
  }
  function checkGoal() {
    if (goalIdx >= GOALS.length) return;
    if (GOALS[goalIdx].test()) {
      var bonus = 250 * (hard ? 2 : 1);
      score += bonus;
      goalIdx++;
      shout('GOAL DONE! +' + bonus, '#2ee66b');
      AudioSys.fanfare();
      cheerT = Math.max(cheerT, 1.8);
      scrapBurst(W / 2, H * 0.32, TAIL_COLS, 30);
      els.goal.classList.remove('done');
      void els.goal.offsetWidth;
      els.goal.classList.add('done');
      syncGoalUI();
    }
  }

  // ---------- update ----------
  function update(dt, time) {
    // gusts: calm -> telegraph -> gust
    gust.t -= dt;
    if (gust.phase === 'calm' && gust.t <= 0) {
      gust.phase = 'warn'; gust.t = 1.3;
      gust.dir = Math.random() < 0.5 ? -1 : 1;
    } else if (gust.phase === 'warn' && gust.t <= 0) {
      gust.phase = 'gust'; gust.t = rand(2.2, 3.2);
    } else if (gust.phase === 'gust' && gust.t <= 0) {
      gust.phase = 'calm'; gust.t = rand(5, 10) / (hard ? 1.5 : 1);
    }
    var gustTarget = gust.phase === 'gust' ? (hard ? 1.5 : 1) : 0;
    gust.power = lerp(gust.power, gustTarget, dt * 2.2);
    if ((gust.phase !== 'calm' && Math.random() < dt * 24) || Math.random() < dt * 2.2) {
      leaves.push({
        x: gust.dir > 0 ? -16 : W + 16, y: rand(H * 0.06, H * 0.82),
        vx: gust.dir * rand(150, 420) * S * (gust.phase === 'calm' ? 0.45 : 1),
        vy: rand(-20, 46) * S,
        rot: rand(0, 6.28), vr: rand(-6, 6),
        col: pick(['#7ed957', '#ffd23f', '#ff9f1c', '#2ee66b', '#ff9fb2'])
      });
    }
    for (var li = leaves.length - 1; li >= 0; li--) {
      var lf = leaves[li];
      lf.x += lf.vx * dt; lf.y += lf.vy * dt + Math.sin(time * 5 + li) * 32 * dt;
      lf.rot += lf.vr * dt;
      if (lf.x < -40 || lf.x > W + 40 || lf.y > H + 20) leaves.splice(li, 1);
    }
    cheerT = Math.max(0, cheerT - dt);
    heroPop = Math.max(0, heroPop - dt * 2.4);
    heroSpin = Math.max(0, heroSpin - dt * 1.8);
    updateAmbient(dt, time);

    if (mode === 'title') {
      theta = 0.3 + Math.sin(time * 0.55) * 0.14;
      ropeLen = H * 0.6;
      tension = 0.55 + Math.sin(time * 0.8) * 0.12;
      spoolSpin += dt * 1.6;
      var hp = heroPos(time);
      updateTailChain(heroTail, hp.x, hp.y + 62 * S, dt, time, 19 * S);
      if (Math.random() < dt * 2.4) {
        sparkles.push({ x: hp.x + rand(-70, 70) * S, y: hp.y + rand(-70, 80) * S, t: 0, life: rand(0.5, 1) });
      }
    }

    if (mode === 'playing') {
      elapsed += dt;
      score += dt * 2 * (hard ? 2 : 1);
      invuln = Math.max(0, invuln - dt);
      if (comboTimer > 0) {
        comboTimer -= dt;
        if (comboTimer <= 0) { combo = 0; els.combo.style.opacity = '0'; }
      }
      if (holding) {
        tension += dt * 0.46;
        ropeLen -= 105 * S * dt;
        spoolSpin += dt * 14;
      } else {
        tension -= dt * 0.36;
        ropeLen += 82 * S * dt;
        spoolSpin -= dt * 7;
      }
      tension = clamp(tension, 0, 1);
      ropeLen = clamp(ropeLen, H * 0.36, H * 0.8);
      if (tension > 0.86) danger += dt; else danger = Math.max(0, danger - dt * 1.6);
      if (danger > 1.15) gameOver('snap');
      var pump = holding ? Math.sign(omega || 1) * 0.34 : 0;
      omega += (-2.05 * Math.sin(theta) + gust.power * gust.dir * 1.15 + pump) * dt;
      omega *= Math.exp(-0.14 * dt);
      theta += omega * dt;
      var maxTheta = Math.asin(clamp((W / 2 - 40) / ropeLen, 0.2, 0.92));
      if (theta > maxTheta) { theta = maxTheta; omega = -Math.abs(omega) * 0.55; }
      if (theta < -maxTheta) { theta = -maxTheta; omega = Math.abs(omega) * 0.55; }
      // spawns: regular rivals + golden bonus + ace hunter
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnEnemy('normal');
        var base = Math.max(1.05, 2.7 - elapsed * 0.022);
        spawnTimer = base * rand(0.75, 1.25) * (hard ? 0.78 : 1);
      }
      goldenTimer -= dt;
      if (goldenTimer <= 0) {
        spawnEnemy('golden');
        goldenTimer = rand(20, 32);
        floater(W / 2, H * 0.16, '★ GOLDEN KITE! ★', '#ffe066', 26, true);
        AudioSys.chime();
      }
      aceTimer -= dt;
      if (aceTimer <= 0) {
        spawnEnemy('ace');
        aceTimer = rand(26, 38) / (hard ? 1.3 : 1);
      }
      els.scoreVal.textContent = Math.floor(score);
      if (Math.floor(elapsed * 2) !== Math.floor((elapsed - dt) * 2)) syncGoalUI();
      checkGoal();
      // glass-dust sparkles along a sharp string
      if (tension >= 0.42 && Math.random() < dt * 30) {
        var a0 = anchor(), k0 = kitePos(), tt = Math.random();
        sparkles.push({
          x: lerp(a0.x, k0.x, tt) + rand(-5, 5),
          y: lerp(a0.y, k0.y, tt) + rand(-5, 5),
          t: 0, life: rand(0.3, 0.7)
        });
      }
    }

    if (mode === 'dying') {
      overTimer += dt;
      if (overTimer > 1.15) showOver();
    }
    if (playerFall) {
      playerFall.vy += 330 * S * dt;
      playerFall.x += playerFall.vx * dt + gust.power * gust.dir * 40 * dt;
      playerFall.y += playerFall.vy * dt;
      playerFall.rot += playerFall.vr * dt;
      if (playerFall.y > H + 80) playerFall = null;
    }

    // enemies + duels
    var kp = kitePos(), anch = anchor();
    for (var i = enemies.length - 1; i >= 0; i--) {
      var e = enemies[i];
      e.age += dt;
      e.nearCd = Math.max(0, e.nearCd - dt);
      if (e.state === 'fly') {
        if (e.kind === 'ace' && mode === 'playing') {
          e.aceT += dt;
          if (e.acePhase === 'enter') {
            e.x += e.vx * dt;
            e.y = e.baseY + Math.sin(time * 2.4 + e.phase) * 16 * S;
            if ((e.dir > 0 && e.x > W * 0.3) || (e.dir < 0 && e.x < W * 0.7)) {
              e.acePhase = 'warn'; e.aceT = 0;
              if (!e.warned) {
                e.warned = true;
                floater(e.x, e.y - 56 * S, 'ACE!', '#ff5d73', 32, true);
                AudioSys.whoosh();
              }
            }
          } else if (e.acePhase === 'warn') {
            // hover + shake: the telegraph before the dive
            e.x += Math.sin(time * 30) * 1.6;
            e.y = e.baseY + Math.sin(time * 3 + e.phase) * 10 * S;
            if (e.aceT > 1.15) {
              e.acePhase = 'dive'; e.aceT = 0;
              var midX = (anch.x + kp.x) / 2, midY = (anch.y + kp.y) / 2;
              var dx = midX - e.x, dy = midY - e.y;
              var dist = Math.hypot(dx, dy) || 1;
              var speed = 265 * S * (hard ? 1.2 : 1);
              e.diveVx = dx / dist * speed;
              e.diveVy = dy / dist * speed;
              AudioSys.whoosh();
            }
          } else { // dive straight through where your string was
            e.x += e.diveVx * dt;
            e.y += e.diveVy * dt;
            e.rot = Math.atan2(e.diveVy, e.diveVx) + Math.PI / 2;
            if (Math.random() < dt * 26) {
              sparkles.push({ x: e.x + rand(-14, 14), y: e.y + rand(-14, 14), t: 0, life: 0.4 });
            }
            if (e.y > H * 0.92 || e.x < -90 || e.x > W + 90) { enemies.splice(i, 1); continue; }
          }
          if (e.acePhase !== 'dive') e.rot = Math.sin(time * 3.2 + e.phase) * 0.22;
        } else {
          e.x += (e.vx + gust.power * gust.dir * 46 * S) * dt;
          e.y = e.baseY + Math.sin(time * e.bobF * 2 + e.phase) * e.bobA;
          e.rot = Math.sin(time * 2.2 + e.phase) * 0.28 + (e.dir > 0 ? 0.22 : -0.22);
          if (e.kind === 'golden' && Math.random() < dt * 22) {
            sparkles.push({ x: e.x + rand(-24, 24) * S, y: e.y + rand(-24, 30) * S, t: 0, life: rand(0.4, 0.8) });
          }
          if (e.x < -90 || e.x > W + 90) { enemies.splice(i, 1); continue; }
        }
        if (mode === 'playing' && e.age > 0.6 && invuln <= 0) {
          var eAnch = enemyAnchor(e);
          var hit = segIntersect(anch, kp, eAnch, e);
          if (hit && hit.y < H * 0.66) {
            if (tension >= 0.42) onCut(e, hit);
            else gameOver('cut');
          } else if (tension < 0.42 && e.nearCd <= 0 && e.age > 1) {
            // near miss: their string whips past yours while you are slack
            var dNear = segSegDist(anch, kp, eAnch, e);
            if (dNear < 30 * S && e.y < H * 0.66) {
              e.nearCd = 2.5;
              floater((anch.x + kp.x) / 2, (anch.y + kp.y) / 2 - 30, 'CLOSE!', '#7df0ff', 30, true);
              AudioSys.whoosh();
              score += 15 * (hard ? 2 : 1);
            }
          }
        }
      } else { // cut: tumble down trailing string
        e.vy += 290 * S * dt;
        e.y += e.vy * dt;
        e.x += Math.sin(time * 6 + e.phase) * 135 * S * dt + gust.power * gust.dir * 30 * dt;
        e.rot += e.vr * dt;
        if (Math.random() < dt * 9) {
          scraps.push({
            x: e.x, y: e.y, vx: rand(-40, 40) * S, vy: rand(-10, 50) * S,
            rot: rand(0, 6.28), vr: rand(-8, 8), w: rand(5, 10) * S, h: rand(4, 7) * S,
            life: rand(0.6, 1.1), t: 0, col: pick(e.cols), phase: rand(0, 6.28)
          });
        }
        if (e.y > H + 70) enemies.splice(i, 1);
      }
    }

    // particles, scraps, sparkles, floaters
    for (var pi = particles.length - 1; pi >= 0; pi--) {
      var p = particles[pi];
      p.t += dt;
      p.vy += 340 * S * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.t > p.life) particles.splice(pi, 1);
    }
    for (var si = scraps.length - 1; si >= 0; si--) {
      var sc = scraps[si];
      sc.t += dt;
      sc.vy += 260 * S * dt;
      sc.vx *= Math.exp(-1.6 * dt);
      sc.x += sc.vx * dt + Math.sin(time * 7 + sc.phase) * 46 * dt;
      sc.y += sc.vy * dt;
      sc.rot += sc.vr * dt;
      if (sc.t > sc.life || sc.y > H + 30) scraps.splice(si, 1);
    }
    for (var spi = sparkles.length - 1; spi >= 0; spi--) {
      sparkles[spi].t += dt;
      if (sparkles[spi].t > sparkles[spi].life) sparkles.splice(spi, 1);
    }
    for (var fi = floaters.length - 1; fi >= 0; fi--) {
      var f = floaters[fi];
      f.t += dt;
      f.y -= (f.shout ? 26 : 56) * S * dt;
      if (f.t > (f.shout ? 0.95 : 1.05)) floaters.splice(fi, 1);
    }
    shake = Math.max(0, shake - dt * 26);

    // gentle camera drift/zoom following the action
    var camTx = 0, camTy = 0, camTz = 1;
    if (mode === 'playing' || mode === 'dying') {
      camTx = clamp((kp.x - W / 2) * 0.045, -14, 14);
      camTy = clamp((kp.y - H * 0.34) * 0.03, -10, 10);
      camTz = 1 + tension * 0.028 + (slowmo > 0 ? 0.03 : 0);
    }
    cam.x = lerp(cam.x, camTx, dt * 2.4);
    cam.y = lerp(cam.y, camTy, dt * 2.4);
    cam.z = lerp(cam.z, camTz, dt * 2.4);

    var kpos = kitePos();
    updateTailChain(tail, kpos.x, kpos.y + 32 * S, dt, time, 17 * S);
    AudioSys.update(tension, gust.power, mode === 'playing');
  }

  // ---------- draw ----------
  function drawString(from, to, sagAmt, col, width) {
    var mx = (from.x + to.x) / 2, my = (from.y + to.y) / 2 + sagAmt;
    ctx.strokeStyle = col; ctx.lineWidth = width; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.quadraticCurveTo(mx, my, to.x, to.y);
    ctx.stroke();
  }
  function drawSparkles() {
    for (var i = 0; i < sparkles.length; i++) {
      var s = sparkles[i];
      var a = 1 - s.t / s.life;
      var r = (3.5 + Math.sin(s.t * 22) * 1.6) * S + 1.5;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.t * 6);
      ctx.globalAlpha = a;
      ctx.fillStyle = '#fff7ae';
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.9); ctx.lineTo(r * 0.45, -r * 0.45); ctx.lineTo(r * 1.9, 0);
      ctx.lineTo(r * 0.45, r * 0.45); ctx.lineTo(0, r * 1.9); ctx.lineTo(-r * 0.45, r * 0.45);
      ctx.lineTo(-r * 1.9, 0); ctx.lineTo(-r * 0.45, -r * 0.45);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  function drawEnemyTail(e, time) {
    var cols = e.kind === 'golden' ? ['#ffc300', '#ffe066', '#ff9e00'] : e.cols;
    ctx.lineCap = 'round';
    for (var i = 0; i < 4; i++) {
      var t0 = i / 4, t1 = (i + 1) / 4;
      var x0 = e.x + Math.sin(time * 6 + e.phase + t0 * 3.4) * 15 * S * t0 - e.dir * 8 * S * t0;
      var y0 = e.y + e.size * (1.05 + t0 * 1.7);
      var x1 = e.x + Math.sin(time * 6 + e.phase + t1 * 3.4) * 15 * S * t1 - e.dir * 8 * S * t1;
      var y1 = e.y + e.size * (1.05 + t1 * 1.7);
      ctx.strokeStyle = cols[i % cols.length];
      ctx.lineWidth = 3.4 * S;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    }
  }

  function draw(time) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    // gentle camera
    ctx.translate(W / 2 - cam.x, H / 2 - cam.y);
    ctx.scale(cam.z, cam.z);
    ctx.translate(-W / 2, -H / 2);
    if (shake > 0) ctx.translate(rand(-shake, shake), rand(-shake, shake));
    drawSky(time);
    drawFarSkyline(time);
    drawAmbient(time);

    var anch = anchor(), kp = kitePos();

    // enemy strings + kites
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (e.state === 'fly') {
        var eCol = e.kind === 'ace' ? 'rgba(255,93,115,0.9)' :
                   e.kind === 'golden' ? 'rgba(255,224,102,0.95)' : 'rgba(255,255,255,0.68)';
        drawString(enemyAnchor(e), e, 26 * S, eCol, e.kind === 'normal' ? 1.6 : 2.4);
        if (e.kind === 'ace' && e.acePhase === 'warn') {
          // telegraph: dashed dive line toward your string + flashing ring
          var midX = (anch.x + kp.x) / 2, midY = (anch.y + kp.y) / 2;
          ctx.save();
          ctx.strokeStyle = 'rgba(255,51,85,' + (0.45 + 0.4 * Math.sin(time * 14)) + ')';
          ctx.lineWidth = 2.6; ctx.setLineDash([9, 8]);
          ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(midX, midY); ctx.stroke();
          ctx.restore();
          ctx.strokeStyle = 'rgba(255,51,85,0.85)'; ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(e.x, e.y, e.size * (1.25 + Math.sin(time * 14) * 0.1), 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        drawString({ x: e.x + 30 * S, y: e.y + 95 * S }, e, 36 * S, 'rgba(255,255,255,0.55)', 1.6);
      }
      drawEnemyTail(e, time);
      drawKite(e.x, e.y, e.size, e.rot, null, e);
      if (e.kind === 'ace' && e.state === 'fly') {
        ctx.font = '900 ' + Math.round(15 * S + 4) + 'px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 4;
        ctx.strokeText('ACE', e.x, e.y - e.size - 12 * S);
        ctx.fillStyle = '#ff5d73';
        ctx.fillText('ACE', e.x, e.y - e.size - 12 * S);
      }
    }

    if (mode === 'title') {
      // hero kite centrepiece with the selected skin
      var hp = heroPos(time);
      var sag = 46 * S;
      drawString(anch, hp, sag, 'rgba(255,255,255,0.92)', 2.2);
      drawTail(heroTail, TAIL_COLS, time, 1.25);
      var popScale = 1 + Math.sin(heroPop * Math.PI) * 0.22;
      var spin = heroSpin > 0 ? Math.sin((1 - heroSpin) * Math.PI * 2) * 0.85 : 0;
      ctx.save();
      ctx.translate(hp.x, hp.y);
      ctx.scale(popScale * Math.max(0.25, Math.abs(Math.cos(spin))), popScale);
      ctx.translate(-hp.x, -hp.y);
      drawKite(hp.x, hp.y, 58 * S, Math.sin(time * 0.9) * 0.14 + spin * 0.4, skin, null);
      ctx.restore();
    } else if (mode !== 'over' && !playerFall) {
      var sag2 = lerp(64, 2, tension) * S;
      var col = tension > 0.82 ? '#ff3355' : tension >= 0.42 ? '#ffe45e' : 'rgba(255,255,255,0.92)';
      if (tension >= 0.42 && mode === 'playing') {
        drawString(anch, kp, sag2, 'rgba(255,210,63,0.35)', 7);
      }
      drawString(anch, kp, sag2, col, tension >= 0.42 ? 2.7 : 2);
      if (invuln > 0 && Math.sin(time * 16) > 0) ctx.globalAlpha = 0.45;
      drawTail(tail, TAIL_COLS, time, 1);
      drawKite(kp.x, kp.y, 38 * S, theta * 0.85 + omega * 0.14, skin, null);
      ctx.globalAlpha = 1;
    }
    if (playerFall) {
      drawString({ x: playerFall.x + 26 * S, y: playerFall.y + 84 * S }, playerFall, 42 * S, 'rgba(255,255,255,0.55)', 1.8);
      drawKite(playerFall.x, playerFall.y, 38 * S, playerFall.rot, skin, null);
    }
    drawSparkles();

    // leaves
    for (var li = 0; li < leaves.length; li++) {
      var lf = leaves[li];
      ctx.save();
      ctx.translate(lf.x, lf.y); ctx.rotate(lf.rot);
      ctx.fillStyle = lf.col;
      ctx.beginPath(); ctx.ellipse(0, 0, 7 * S, 3.4 * S, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    drawRooftops(H - 6, time);
    drawSpool(time);

    // speed lines + vignette pulse at high tension
    if (mode === 'playing' && tension > 0.68) {
      var inten = (tension - 0.68) / 0.32;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.32 * inten) + ')';
      ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      for (var sl = 0; sl < 14; sl++) {
        var ang = (sl / 14) * Math.PI * 2 + time * 0.7;
        var r0 = Math.max(W, H) * (0.52 - ((time * 1.7 + sl * 0.37) % 0.3));
        var cx = W / 2, cy = H * 0.42;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
        ctx.lineTo(cx + Math.cos(ang) * (r0 + 44 * S * inten), cy + Math.sin(ang) * (r0 + 44 * S * inten));
        ctx.stroke();
      }
      ctx.restore();
      var vg = ctx.createRadialGradient(W / 2, H * 0.45, H * 0.32, W / 2, H * 0.45, H * 0.72);
      var vCol = tension > 0.86 ? '255,40,70' : '30,20,90';
      vg.addColorStop(0, 'rgba(' + vCol + ',0)');
      vg.addColorStop(1, 'rgba(' + vCol + ',' + (0.34 * inten * (0.8 + 0.2 * Math.sin(time * 9))) + ')');
      ctx.fillStyle = vg;
      ctx.fillRect(-40, -40, W + 80, H + 80);
    }
    if (slowmo > 0) {
      ctx.fillStyle = 'rgba(255,214,80,' + Math.min(0.16, slowmo * 0.16) + ')';
      ctx.fillRect(-40, -40, W + 80, H + 80);
    }

    // wind indicator
    if (gust.phase !== 'calm' && mode === 'playing') {
      var warn = gust.phase === 'warn';
      ctx.save();
      ctx.translate(W / 2, 150 * S + 26);
      ctx.fillStyle = warn ? 'rgba(255,170,0,0.94)' : 'rgba(34,211,238,0.94)';
      ctx.beginPath(); ctx.roundRect(-72, -17, 144, 34, 17); ctx.fill();
      ctx.fillStyle = '#083344';
      ctx.font = '900 15px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(warn ? 'WIND INCOMING' : (gust.dir > 0 ? 'WIND >>>' : '<<< WIND'), 0, 1);
      ctx.restore();
    }

    // particles + paper scraps
    for (var pi = 0; pi < particles.length; pi++) {
      var p = particles[pi];
      ctx.globalAlpha = 1 - p.t / p.life;
      ctx.fillStyle = p.col;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (var si = 0; si < scraps.length; si++) {
      var sc = scraps[si];
      ctx.save();
      ctx.translate(sc.x, sc.y); ctx.rotate(sc.rot);
      ctx.globalAlpha = clamp(1.4 - sc.t / sc.life, 0, 1);
      ctx.fillStyle = sc.col;
      var squash = Math.abs(Math.sin(time * 9 + sc.phase)) * 0.8 + 0.2;
      ctx.fillRect(-sc.w / 2, -sc.h * squash / 2, sc.w, sc.h * squash);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(-sc.w / 2, -sc.h * squash / 2, sc.w / 2, sc.h * squash);
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // floating text: scores rise, shouts pop in with overshoot
    ctx.textAlign = 'center';
    for (var fi = 0; fi < floaters.length; fi++) {
      var f = floaters[fi];
      var life = f.shout ? 0.95 : 1.05;
      var ft = f.t / life;
      ctx.globalAlpha = ft < 0.65 ? 1 : 1 - (ft - 0.65) / 0.35;
      var scale = 1;
      if (f.shout) {
        var pt = Math.min(1, f.t / 0.22);
        scale = 0.4 + 0.85 * pt - 0.25 * pt * pt; // overshoot pop
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(Math.sin(f.t * 9) * 0.03);
        ctx.scale(scale, scale);
        ctx.translate(-f.x, -f.y);
      }
      var fpx = Math.round(f.size * S + 8);
      ctx.font = '900 ' + fpx + 'px system-ui, sans-serif';
      var tw = ctx.measureText(f.text).width;
      if (tw > W - 26) {
        fpx = Math.max(15, Math.floor(fpx * (W - 26) / tw));
        ctx.font = '900 ' + fpx + 'px system-ui, sans-serif';
      }
      ctx.strokeStyle = 'rgba(90,40,0,0.7)'; ctx.lineWidth = 6; ctx.lineJoin = 'round';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.col;
      ctx.fillText(f.text, f.x, f.y);
      if (f.shout) ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  // ---------- main loop ----------
  var last = performance.now(), simTime = 0;
  function frame(now) {
    var rawDt = Math.min(0.033, (now - last) / 1000);
    last = now;
    slowmo = Math.max(0, slowmo - rawDt);
    var dt = rawDt * (slowmo > 0 ? 0.35 : 1);
    simTime += dt;
    update(dt, simTime);
    draw(simTime);
    requestAnimationFrame(frame);
  }
  resize();
  resetRun();
  seedAmbient();
  // tiny hook for headless verification
  window.__aduLayangan = {
    state: function () {
      return {
        mode: mode, tension: tension, score: Math.floor(score),
        enemies: enemies.length, holding: holding, cuts: cuts,
        combo: combo, goal: goalIdx, ambient: ambient.length,
        kinds: enemies.map(function (e) { return e.kind + ':' + e.state; })
      };
    },
    start: startGame,
    press: press,
    spawn: function (kind) { return spawnEnemy(kind || 'normal').kind; },
    setSkin: function (id) { skin = id; heroPop = 1; heroSpin = 1; syncSkinUI(); }
  };
  requestAnimationFrame(frame);
})();
