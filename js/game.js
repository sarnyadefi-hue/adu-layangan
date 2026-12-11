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

  // ---------- audio (procedural WebAudio) ----------
  var AudioSys = {
    ctx: null, muted: false, windGain: null, humOsc: null, humGain: null,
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
      // wind: looped noise through a bandpass
      var src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
      var bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 480; bp.Q.value = 0.6;
      this.windGain = ac.createGain(); this.windGain.gain.value = 0;
      src.connect(bp); bp.connect(this.windGain); this.windGain.connect(ac.destination);
      src.start();
      // string hum
      this.humOsc = ac.createOscillator(); this.humOsc.type = 'triangle'; this.humOsc.frequency.value = 90;
      this.humGain = ac.createGain(); this.humGain.gain.value = 0;
      this.humOsc.connect(this.humGain); this.humGain.connect(ac.destination);
      this.humOsc.start();
    },
    update: function (tension, gust, playing) {
      if (!this.ctx) return;
      var t = this.ctx.currentTime;
      var wind = this.muted ? 0 : (playing ? 0.015 + tension * 0.05 + gust * 0.09 : 0.008);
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
    cut: function () { this.burst(2400, 0.22, 0.5); this.burst(700, 0.3, 0.25, 'bandpass'); },
    snap: function () { this.burst(3200, 0.35, 0.6); },
    thock: function () {
      if (!this.ctx || this.muted) return;
      var ac = this.ctx, t = ac.currentTime;
      var o = ac.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(55, t + 0.28);
      var g = ac.createGain();
      g.gain.setValueAtTime(0.4, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
      o.connect(g); g.connect(ac.destination);
      o.start(t); o.stop(t + 0.35);
    },
    pop: function () { this.burst(1200, 0.09, 0.18, 'bandpass'); }
  };

  // ---------- skins ----------
  var SKINS = {
    classic: { name: 'Classic' },
    batik: { name: 'Batik' },
    garuda: { name: 'Garuda' },
    neon: { name: 'Neon Night' }
  };
  var skin = localStorage.getItem('adu-layangan.skin') || 'classic';
  if (!SKINS[skin]) skin = 'classic';
  var hard = localStorage.getItem('adu-layangan.hard') === '1';
  var best = parseInt(localStorage.getItem('adu-layangan.best') || '0', 10) || 0;

  // ---------- state ----------
  var mode = 'title'; // title | playing | dying | over
  var holding = false;
  var score = 0, combo = 0, comboTimer = 0, elapsed = 0, cuts = 0;
  var revived = false, invuln = 0, shake = 0, overTimer = 0, overReason = '';
  var tension = 0.55, danger = 0;
  var theta = 0.25, omega = 0.4, ropeLen = 520, spoolSpin = 0;
  var enemies = [], particles = [], floaters = [], leaves = [];
  var spawnTimer = 1.2;
  var gust = { phase: 'calm', t: rand(5, 8), dir: 1, power: 0 };
  var clouds = [];
  for (var ci = 0; ci < 9; ci++) {
    clouds.push({ x: Math.random(), y: rand(0.03, 0.5), s: rand(0.6, 1.6), layer: ci % 2, v: rand(4, 11) });
  }
  var tail = [];
  for (var ti = 0; ti < 11; ti++) tail.push({ x: 0, y: 0, px: 0, py: 0 });
  var playerFall = null;

  function anchor() { return { x: W / 2, y: H - 104 * S }; }
  function kitePos() {
    var a = anchor();
    return { x: a.x + Math.sin(theta) * ropeLen, y: a.y - Math.cos(theta) * ropeLen };
  }

  // ---------- rooftops (cheerful kampung strip) ----------
  var roofs = [];
  function buildRooftops() {
    roofs = [];
    var rng = 42;
    function rnd() { rng = (rng * 1103515245 + 12345) % 2147483648; return rng / 2147483648; }
    var wallCols = ['#ffb26b', '#ffd93d', '#7bd5c9', '#ff9fb2', '#a8e063', '#f9a826', '#8ecae6', '#ffb703'];
    var roofCols = ['#e4572e', '#c0392b', '#f27059', '#d1495b', '#e76f51', '#b5651d'];
    var x = -10;
    while (x < W + 20) {
      var w = 46 + rnd() * 52, hgt = 34 + rnd() * 40;
      roofs.push({
        x: x, w: w, h: hgt,
        wall: wallCols[Math.floor(rnd() * wallCols.length)],
        roof: roofCols[Math.floor(rnd() * roofCols.length)],
        antenna: rnd() < 0.55, tank: rnd() < 0.3,
        win: 1 + Math.floor(rnd() * 3)
      });
      x += w + 2 + rnd() * 8;
    }
  }
  function drawRooftops(baseY) {
    for (var i = 0; i < roofs.length; i++) {
      var r = roofs[i], top = baseY - r.h;
      ctx.fillStyle = r.wall;
      ctx.fillRect(r.x, top, r.w, r.h + 4);
      // pitched roof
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
      // windows (warm lit)
      ctx.fillStyle = '#fff3b0';
      for (var k = 0; k < r.win; k++) {
        ctx.fillRect(r.x + 7 + k * 16, top + 12, 9, 11);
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
  }

  // ---------- sky ----------
  // Vivid tropical palettes: bright afternoon -> golden sunset -> glowing dusk.
  var SKY = [
    { at: 0,    top: '#1e90ff', mid: '#1fb6ff', hor: '#6fe3ff', sun: '#fff7ae', sunY: 0.16 },
    { at: 1500, top: '#2f7fe0', mid: '#ffb347', hor: '#ffe29a', sun: '#ffd93d', sunY: 0.34 },
    { at: 4000, top: '#5b5bd6', mid: '#ff7e5f', hor: '#feb47b', sun: '#ff9e4f', sunY: 0.52 },
    { at: 9000, top: '#3a3a8c', mid: '#c94b8c', hor: '#ff9a62', sun: '#ff7b54', sunY: 0.64 }
  ];
  function skyPalette() {
    var s = mode === 'title' ? 350 : score;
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
    g.addColorStop(0.55, mixc(p.a.mid, p.b.mid, p.t));
    g.addColorStop(1, mixc(p.a.hor, p.b.hor, p.t));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // sun with a warm glow
    var sunX = W * 0.78, sunY = H * lerp(p.a.sunY, p.b.sunY, p.t);
    var glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 150 * S);
    glow.addColorStop(0, 'rgba(255,240,170,0.95)');
    glow.addColorStop(0.35, 'rgba(255,200,90,0.45)');
    glow.addColorStop(1, 'rgba(255,180,80,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sunX - 160 * S, sunY - 160 * S, 320 * S, 320 * S);
    ctx.fillStyle = mixc(p.a.sun, p.b.sun, p.t);
    ctx.beginPath(); ctx.arc(sunX, sunY, 34 * S, 0, Math.PI * 2); ctx.fill();
    // parallax clouds, bright and puffy
    for (var i = 0; i < clouds.length; i++) {
      var c = clouds[i];
      var cx = ((c.x * (W + 260) + time * c.v * (c.layer ? 1.6 : 0.8) + gust.power * gust.dir * time * 14) % (W + 260)) - 130;
      var cy = c.y * H, cs = c.s * S * (c.layer ? 1.15 : 0.8);
      ctx.fillStyle = c.layer ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.6)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 46 * cs, 17 * cs, 0, 0, Math.PI * 2);
      ctx.ellipse(cx - 28 * cs, cy + 5 * cs, 30 * cs, 13 * cs, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 30 * cs, cy + 5 * cs, 33 * cs, 14 * cs, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 2 * cs, cy - 11 * cs, 30 * cs, 15 * cs, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,183,120,0.35)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 12 * cs, 42 * cs, 10 * cs, 0, 0, Math.PI);
      ctx.fill();
    }
    // distant birds
    ctx.strokeStyle = 'rgba(40,40,90,0.55)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    for (var b = 0; b < 4; b++) {
      var bx = ((time * (14 + b * 4) + b * 190) % (W + 120)) - 60;
      var by = H * (0.14 + b * 0.05) + Math.sin(time * 2 + b) * 5;
      var flap = Math.sin(time * 9 + b * 2) * 4;
      ctx.beginPath();
      ctx.moveTo(bx - 9, by + flap); ctx.quadraticCurveTo(bx - 3, by - 3, bx, by);
      ctx.quadraticCurveTo(bx + 3, by - 3, bx + 9, by + flap);
      ctx.stroke();
    }
  }

  // ---------- kite drawing ----------
  function drawKite(x, y, size, rot, skinId, enemyCols) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    var w2 = size * 0.62, top = -size, bot = size * 1.25, mid = -size * 0.08;
    function diamond() {
      ctx.beginPath();
      ctx.moveTo(0, top); ctx.lineTo(w2, mid); ctx.lineTo(0, bot); ctx.lineTo(-w2, mid);
      ctx.closePath();
    }
    if (enemyCols) {
      diamond(); ctx.fillStyle = enemyCols[0]; ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, top); ctx.lineTo(w2, mid); ctx.lineTo(0, mid); ctx.closePath();
      ctx.fillStyle = enemyCols[1]; ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-w2, mid); ctx.lineTo(0, mid); ctx.lineTo(0, bot); ctx.closePath();
      ctx.fillStyle = enemyCols[2]; ctx.fill();
    } else if (skinId === 'classic') {
      diamond(); ctx.fillStyle = '#ff2e4d'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, top); ctx.lineTo(w2, mid); ctx.lineTo(0, mid); ctx.closePath();
      ctx.fillStyle = '#ffd23f'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(-w2, mid); ctx.lineTo(0, mid); ctx.lineTo(0, bot); ctx.closePath();
      ctx.fillStyle = '#ffffff'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(w2, mid); ctx.lineTo(0, bot); ctx.closePath();
      ctx.fillStyle = '#118ab2'; ctx.fill();
    } else if (skinId === 'batik') {
      diamond(); ctx.fillStyle = '#8a4b16'; ctx.fill();
      ctx.save(); diamond(); ctx.clip();
      ctx.strokeStyle = '#f5c542'; ctx.lineWidth = 2.4;
      var rings = [[0, -0.35, 0.34], [-0.34, 0.28, 0.24], [0.34, 0.28, 0.24], [0, 0.72, 0.2]];
      for (var i = 0; i < rings.length; i++) {
        ctx.beginPath();
        ctx.arc(rings[i][0] * size, rings[i][1] * size, rings[i][2] * size, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#ffe8a3';
        ctx.beginPath(); ctx.arc(rings[i][0] * size, rings[i][1] * size, 3, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#d1495b';
      for (var d = 0; d < 7; d++) {
        ctx.beginPath();
        ctx.arc(-w2 + (d + 0.5) * (2 * w2 / 7), mid + size * 0.1, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (skinId === 'garuda') {
      diamond(); ctx.fillStyle = '#ffc300'; ctx.fill();
      ctx.save(); diamond(); ctx.clip();
      ctx.fillStyle = '#5a3a00';
      var u = size / 34;
      ctx.beginPath();
      var pts = [[0, -20], [5, -6], [26, -14], [14, 2], [20, 16], [0, 6], [-20, 16], [-14, 2], [-26, -14], [-5, -6]];
      ctx.moveTo(pts[0][0] * u, pts[0][1] * u);
      for (var pi = 1; pi < pts.length; pi++) ctx.lineTo(pts[pi][0] * u, pts[pi][1] * u);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e63946';
      ctx.beginPath(); ctx.arc(0, -16 * u, 4.4 * u, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else { // neon
      diamond(); ctx.fillStyle = '#141b4d'; ctx.fill();
      ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 3; diamond(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, top * 0.62); ctx.lineTo(w2 * 0.62, mid); ctx.lineTo(0, bot * 0.72); ctx.lineTo(-w2 * 0.62, mid);
      ctx.closePath();
      ctx.strokeStyle = '#f472b6'; ctx.lineWidth = 2.4; ctx.stroke();
      ctx.fillStyle = '#a5f3fc';
      ctx.beginPath(); ctx.arc(0, mid, 4, 0, Math.PI * 2); ctx.fill();
    }
    // spars
    ctx.strokeStyle = 'rgba(90,55,20,0.75)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, top); ctx.lineTo(0, bot);
    ctx.moveTo(-w2, mid); ctx.lineTo(w2, mid);
    ctx.stroke();
    ctx.restore();
  }

  function drawTail(points, cols, time) {
    for (var i = 1; i < points.length; i++) {
      var p = points[i], q = points[i - 1];
      ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      if (i % 2 === 0) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.sin(time * 7 + i * 1.3) * 0.7 + Math.atan2(p.y - q.y, p.x - q.x) + Math.PI / 2);
        ctx.fillStyle = cols[(i / 2) % cols.length | 0];
        ctx.beginPath();
        ctx.moveTo(-7 * S, 0); ctx.lineTo(7 * S, 0); ctx.lineTo(0, 11 * S);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }
  }

  function updateTail(kx, ky, dt, time) {
    if (Math.hypot(tail[0].x - kx, tail[0].y - ky) > 240) {
      for (var j = 0; j < tail.length; j++) {
        tail[j].x = tail[j].px = kx;
        tail[j].y = tail[j].py = ky + 30 * S + j * 16 * S;
      }
    }
    tail[0].x = kx; tail[0].y = ky + 30 * S;
    for (var i = 1; i < tail.length; i++) {
      var p = tail[i];
      var vx = (p.x - p.px) * 0.86, vy = (p.y - p.py) * 0.86;
      p.px = p.x; p.py = p.y;
      p.x += vx + Math.sin(time * 6 + i) * 22 * dt + gust.power * gust.dir * 60 * dt;
      p.y += vy + 130 * dt;
      var q = tail[i - 1];
      var dx = p.x - q.x, dy = p.y - q.y;
      var d = Math.hypot(dx, dy) || 1, want = 17 * S;
      p.x = q.x + dx / d * want;
      p.y = q.y + dy / d * want;
    }
  }

  // ---------- spool + hand + tension meter ----------
  function drawSpool(time) {
    var a = anchor();
    var dangerFlash = danger > 0.25 && Math.sin(time * 26) > 0;
    var jx = danger > 0.25 ? rand(-2, 2) : 0;
    ctx.save();
    ctx.translate(a.x + jx, a.y);
    // forearm from bottom
    ctx.fillStyle = '#c68642';
    ctx.beginPath();
    ctx.moveTo(-16 * S, 130 * S); ctx.lineTo(-13 * S, 18 * S);
    ctx.quadraticCurveTo(0, 6 * S, 14 * S, 16 * S);
    ctx.lineTo(20 * S, 130 * S); ctx.closePath(); ctx.fill();
    // spool barrel with wound string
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
    // fingers gripping
    ctx.fillStyle = '#d99a55';
    for (var f = 0; f < 4; f++) {
      ctx.beginPath();
      ctx.ellipse((-18 + f * 12) * S, 15 * S, 6.5 * S, 10 * S, 0.25, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // tension meter: slim vertical bar right of the spool
    if (mode === 'playing' || mode === 'dying') {
      var mx = a.x + 58 * S, my = a.y - 118 * S, mh = 118 * S, mw = 13 * S;
      ctx.fillStyle = 'rgba(8,15,34,0.55)';
      ctx.beginPath(); ctx.roundRect(mx - 4, my - 6, mw + 8, mh + 12, 9); ctx.fill();
      // zones: slack grey-blue, sharp green-gold, red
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
      // fill up to current tension
      var fillCol = tension > 0.82 ? '#ff3355' : tension >= 0.42 ? '#2ee66b' : '#38bdf8';
      if (dangerFlash) fillCol = '#ffffff';
      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.roundRect(mx, my + mh * (1 - tension), mw, mh * tension, 5);
      ctx.fill();
      // needle
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(mx - 5, my + mh * (1 - tension) - 2, mw + 10, 4);
      // state word
      ctx.font = '900 ' + Math.round(15 * S + 4) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      var word = tension > 0.82 ? 'RED!' : tension >= 0.42 ? 'SHARP' : 'SLACK';
      ctx.fillStyle = tension > 0.82 ? '#ff5d73' : tension >= 0.42 ? '#2ee66b' : '#bae6fd';
      ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 4;
      ctx.strokeText(word, mx + mw / 2, my - 14 * S);
      ctx.fillText(word, mx + mw / 2, my - 14 * S);
    }
  }

  // ---------- enemies ----------
  var ENEMY_COLS = [
    ['#ff2e88', '#ffd23f', '#118ab2'],
    ['#06d6a0', '#ffffff', '#ef476f'],
    ['#7b2ff7', '#f7b731', '#22d3ee'],
    ['#ff7b00', '#ffe8a3', '#06d6a0'],
    ['#118ab2', '#ffd23f', '#ff2e4d'],
    ['#2ee66b', '#7b2ff7', '#ffffff']
  ];
  function spawnEnemy() {
    var dir = Math.random() < 0.5 ? 1 : -1;
    var diff = Math.min(1.9, 1 + elapsed * 0.008) * (hard ? 1.35 : 1);
    var e = {
      x: dir > 0 ? -50 : W + 50,
      baseY: H * rand(0.13, 0.46),
      dir: dir,
      vx: dir * rand(58, 112) * diff * S,
      bobA: rand(14, 40) * S, bobF: rand(0.7, 1.5), phase: rand(0, 6.28),
      size: rand(24, 33) * S,
      cols: ENEMY_COLS[Math.floor(Math.random() * ENEMY_COLS.length)],
      age: 0, state: 'fly', vy: 0, rot: 0, vr: 0, y: 0
    };
    e.y = e.baseY;
    enemies.push(e);
  }
  function enemyAnchor(e) { return { x: e.x - e.dir * 60 * S, y: H + 50 }; }

  function burst(x, y, cols, n, power) {
    for (var i = 0; i < n; i++) {
      var a = rand(0, Math.PI * 2), v = rand(40, power || 220) * S;
      particles.push({
        x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60 * S,
        life: rand(0.35, 0.8), t: 0, size: rand(2.5, 5.5) * S,
        col: cols[Math.floor(Math.random() * cols.length)]
      });
    }
  }
  function floater(x, y, text, col, size) {
    floaters.push({ x: x, y: y, text: text, col: col, size: size || 26, t: 0 });
  }

  // ---------- game flow ----------
  var els = {};
  ['hud', 'scoreVal', 'bestVal', 'combo', 'titleScreen', 'overScreen', 'overReason',
   'finalScore', 'finalBest', 'newBest', 'reviveBtn', 'pilot', 'hardToggle', 'mute']
    .forEach(function (id) { els[id] = document.getElementById(id); });
  els.pilot.textContent = 'Pilot: ' + window.Platform.getPlayer().name;
  els.bestVal.textContent = best;

  function syncSkinUI() {
    var btns = document.querySelectorAll('.skin');
    btns.forEach(function (b) { b.classList.toggle('sel', b.dataset.skin === skin); });
  }
  function syncHardUI() {
    els.hardToggle.textContent = 'ANGIN BADAI: ' + (hard ? 'ON x2' : 'OFF');
    els.hardToggle.classList.toggle('on', hard);
  }
  syncSkinUI(); syncHardUI();

  document.querySelectorAll('.skin').forEach(function (b) {
    b.addEventListener('click', function () {
      AudioSys.init();
      var id = b.dataset.skin;
      var itemId = { batik: 'skin_batik', garuda: 'skin_garuda', neon: 'skin_neon' }[id];
      var apply = function () {
        skin = id;
        localStorage.setItem('adu-layangan.skin', skin);
        syncSkinUI(); AudioSys.pop();
      };
      if (itemId) window.Platform.purchase(itemId).then(apply); else apply();
    });
  });
  els.hardToggle.addEventListener('click', function () {
    AudioSys.init();
    var flip = function () {
      hard = !hard;
      localStorage.setItem('adu-layangan.hard', hard ? '1' : '0');
      syncHardUI(); AudioSys.pop();
    };
    if (!hard) window.Platform.purchase('hard_mode').then(flip); else flip();
  });
  els.mute.addEventListener('click', function (ev) {
    ev.stopPropagation();
    AudioSys.init();
    AudioSys.muted = !AudioSys.muted;
    els.mute.innerHTML = AudioSys.muted ? '&#128263;' : '&#128266;';
  });

  function resetRun() {
    score = 0; combo = 0; comboTimer = 0; elapsed = 0; cuts = 0;
    revived = false; invuln = 0; danger = 0; tension = 0.55;
    theta = 0.25; omega = 0.5; ropeLen = H * 0.62;
    enemies = []; particles = []; floaters = []; playerFall = null;
    spawnTimer = 1.1;
    gust = { phase: 'calm', t: rand(5, 8), dir: 1, power: 0 };
    els.scoreVal.textContent = '0';
    els.combo.style.opacity = '0';
  }
  function startGame() {
    AudioSys.init();
    resetRun();
    mode = 'playing';
    els.titleScreen.classList.add('hidden');
    els.overScreen.classList.add('hidden');
    els.hud.classList.remove('hidden');
  }
  function gameOver(reason) {
    if (mode !== 'playing') return;
    mode = 'dying';
    overTimer = 0;
    overReason = reason;
    var kp = kitePos();
    playerFall = { x: kp.x, y: kp.y, vx: omega * ropeLen * 0.4, vy: -40, rot: theta, vr: rand(2.5, 4.5) * (Math.random() < 0.5 ? -1 : 1) };
    burst(kp.x, kp.y, ['#ffffff', '#ffd23f', '#ff5d73'], 22, 260);
    if (reason === 'snap') AudioSys.snap(); else AudioSys.cut();
    AudioSys.thock();
    shake = Math.max(shake, 7);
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
    els.finalBest.textContent = 'Best ' + best + '  ·  ' + cuts + ' kites cut';
    els.newBest.classList.toggle('hidden', !isBest);
    els.reviveBtn.classList.toggle('hidden', revived);
    els.overScreen.classList.remove('hidden');
    els.hud.classList.add('hidden');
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
    window.Platform.purchase('revive').then(function () {
      revived = true;
      enemies = [];
      tension = 0.55; danger = 0; theta = 0; omega = 0.45;
      ropeLen = H * 0.62; invuln = 2.5; combo = 0; comboTimer = 0;
      playerFall = null;
      mode = 'playing';
      els.overScreen.classList.add('hidden');
      els.hud.classList.remove('hidden');
      floater(W / 2, H * 0.4, 'FRESH KITE!', '#2ee66b', 32);
      AudioSys.pop();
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
    if (gust.phase !== 'calm' && Math.random() < dt * 22) {
      leaves.push({
        x: gust.dir > 0 ? -16 : W + 16, y: rand(H * 0.08, H * 0.8),
        vx: gust.dir * rand(240, 420) * S, vy: rand(-24, 40) * S,
        rot: rand(0, 6.28), vr: rand(-6, 6),
        col: ['#7ed957', '#ffd23f', '#ff9f1c', '#2ee66b'][Math.floor(Math.random() * 4)]
      });
    }
    for (var li = leaves.length - 1; li >= 0; li--) {
      var lf = leaves[li];
      lf.x += lf.vx * dt; lf.y += lf.vy * dt + Math.sin(time * 5 + li) * 30 * dt;
      lf.rot += lf.vr * dt;
      if (lf.x < -40 || lf.x > W + 40) leaves.splice(li, 1);
    }

    if (mode === 'title') {
      // ambient idle swing behind the title
      theta = 0.3 + Math.sin(time * 0.55) * 0.14;
      ropeLen = H * 0.6;
      tension = 0.55 + Math.sin(time * 0.8) * 0.12;
      if (Math.random() < dt * 0.35 && enemies.length < 3) spawnEnemy();
    }

    if (mode === 'playing') {
      elapsed += dt;
      score += dt * 2 * (hard ? 2 : 1);
      invuln = Math.max(0, invuln - dt);
      if (comboTimer > 0) {
        comboTimer -= dt;
        if (comboTimer <= 0) { combo = 0; els.combo.style.opacity = '0'; }
      }
      // tension + rope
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
      // red-zone danger
      if (tension > 0.86) danger += dt; else danger = Math.max(0, danger - dt * 1.6);
      if (danger > 1.15) { gameOver('snap'); }
      // pendulum
      var pump = holding ? Math.sign(omega || 1) * 0.34 : 0;
      omega += (-2.05 * Math.sin(theta) + gust.power * gust.dir * 1.15 + pump) * dt;
      omega *= Math.exp(-0.14 * dt);
      theta += omega * dt;
      if (theta > 0.88) { theta = 0.88; omega = -Math.abs(omega) * 0.55; }
      if (theta < -0.88) { theta = -0.88; omega = Math.abs(omega) * 0.55; }
      // spawning
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnEnemy();
        var base = Math.max(1.05, 2.7 - elapsed * 0.022);
        spawnTimer = base * rand(0.75, 1.25) * (hard ? 0.78 : 1);
      }
      els.scoreVal.textContent = Math.floor(score);
    }

    if (mode === 'dying') {
      overTimer += dt;
      if (overTimer > 1.05) showOver();
    }
    if (playerFall) {
      playerFall.vy += 330 * S * dt;
      playerFall.x += playerFall.vx * dt + gust.power * gust.dir * 40 * dt;
      playerFall.y += playerFall.vy * dt;
      playerFall.rot += playerFall.vr * dt;
      if (playerFall.y > H + 80) playerFall = null;
    }

    // enemies
    var kp = kitePos(), anch = anchor();
    for (var i = enemies.length - 1; i >= 0; i--) {
      var e = enemies[i];
      e.age += dt;
      if (e.state === 'fly') {
        e.x += (e.vx + gust.power * gust.dir * 46 * S) * dt;
        e.y = e.baseY + Math.sin(time * e.bobF * 2 + e.phase) * e.bobA;
        e.rot = Math.sin(time * 2.2 + e.phase) * 0.28 + (e.dir > 0 ? 0.22 : -0.22);
        if (e.x < -90 || e.x > W + 90) { enemies.splice(i, 1); continue; }
        // string-crossing duel
        if (mode === 'playing' && e.age > 0.6 && invuln <= 0) {
          var hit = segIntersect(anch, kp, enemyAnchor(e), e);
          if (hit && hit.y < H * 0.66) {
            if (tension >= 0.42) {
              e.state = 'fall'; e.vy = -30; e.vr = rand(3, 6) * (Math.random() < 0.5 ? -1 : 1);
              cuts++;
              combo = comboTimer > 0 ? Math.min(9, combo + 1) : 1;
              comboTimer = 3.5;
              var pts = 100 * combo * (hard ? 2 : 1);
              score += pts;
              floater(hit.x, hit.y - 14, '+' + pts, '#ffd23f', 27 + combo * 2);
              if (combo >= 2) {
                els.combo.textContent = 'COMBO x' + combo;
                els.combo.style.opacity = '';
                els.combo.classList.remove('pop');
                void els.combo.offsetWidth;
                els.combo.classList.add('pop');
              }
              burst(hit.x, hit.y, ['#ffffff', '#ffd23f', e.cols[0], e.cols[1]], 20, 250);
              shake = Math.max(shake, 3.5);
              AudioSys.cut();
            } else {
              gameOver('cut');
            }
          }
        }
      } else { // falling, spiralling down
        e.vy += 300 * S * dt;
        e.y += e.vy * dt;
        e.x += Math.sin(time * 6 + e.phase) * 130 * S * dt + gust.power * gust.dir * 30 * dt;
        e.rot += e.vr * dt;
        if (e.y > H + 70) enemies.splice(i, 1);
      }
    }

    // particles + floaters
    for (var pi = particles.length - 1; pi >= 0; pi--) {
      var p = particles[pi];
      p.t += dt;
      p.vy += 340 * S * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.t > p.life) particles.splice(pi, 1);
    }
    for (var fi = floaters.length - 1; fi >= 0; fi--) {
      var f = floaters[fi];
      f.t += dt; f.y -= 56 * S * dt;
      if (f.t > 1.05) floaters.splice(fi, 1);
    }
    shake = Math.max(0, shake - dt * 26);

    var kpos = kitePos();
    updateTail(kpos.x, kpos.y, dt, time);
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

  function draw(time) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (shake > 0) ctx.translate(rand(-shake, shake), rand(-shake, shake));
    drawSky(time);

    var anch = anchor(), kp = kitePos();

    // enemy strings + kites
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (e.state === 'fly') {
        drawString(enemyAnchor(e), e, 26 * S, 'rgba(255,255,255,0.65)', 1.6);
      } else {
        drawString({ x: e.x + 30 * S, y: e.y + 90 * S }, e, 34 * S, 'rgba(255,255,255,0.5)', 1.6);
      }
      drawKite(e.x, e.y, e.size, e.rot, null, e.cols);
    }

    // player string: sag + colour follow tension
    if (mode !== 'over' && !playerFall) {
      var sag = lerp(64, 2, tension) * S;
      var col = tension > 0.82 ? '#ff3355' : tension >= 0.42 ? '#ffe45e' : 'rgba(255,255,255,0.9)';
      if (tension >= 0.42 && mode === 'playing') {
        drawString(anch, kp, sag, 'rgba(255,210,63,0.35)', 6);
      }
      drawString(anch, kp, sag, col, tension >= 0.42 ? 2.6 : 2);
      if (invuln > 0 && Math.sin(time * 16) > 0) ctx.globalAlpha = 0.45;
      drawTail(tail, ['#ff2e4d', '#ffd23f', '#118ab2', '#2ee66b'], time);
      drawKite(kp.x, kp.y, 37 * S, theta * 0.85 + omega * 0.14, skin, null);
      ctx.globalAlpha = 1;
    }
    if (playerFall) {
      drawString({ x: playerFall.x + 26 * S, y: playerFall.y + 80 * S }, playerFall, 40 * S, 'rgba(255,255,255,0.55)', 1.8);
      drawKite(playerFall.x, playerFall.y, 37 * S, playerFall.rot, skin, null);
    }

    // leaves
    for (var li = 0; li < leaves.length; li++) {
      var lf = leaves[li];
      ctx.save();
      ctx.translate(lf.x, lf.y); ctx.rotate(lf.rot);
      ctx.fillStyle = lf.col;
      ctx.beginPath(); ctx.ellipse(0, 0, 7 * S, 3.4 * S, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    drawRooftops(H - 6);
    drawSpool(time);

    // wind indicator
    if (gust.phase !== 'calm' && mode === 'playing') {
      var warn = gust.phase === 'warn';
      ctx.save();
      ctx.translate(W / 2, 118 * S + 26);
      ctx.fillStyle = warn ? 'rgba(255,170,0,0.92)' : 'rgba(34,211,238,0.92)';
      ctx.beginPath(); ctx.roundRect(-64, -17, 128, 34, 17); ctx.fill();
      ctx.fillStyle = '#083344';
      ctx.font = '900 16px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      var arrows = gust.dir > 0 ? 'WIND >>>' : '<<< WIND';
      ctx.fillText(warn ? 'WIND INCOMING' : arrows, 0, 1);
      ctx.restore();
    }

    // particles
    for (var pi = 0; pi < particles.length; pi++) {
      var p = particles[pi];
      ctx.globalAlpha = 1 - p.t / p.life;
      ctx.fillStyle = p.col;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // floating score text
    ctx.textAlign = 'center';
    for (var fi = 0; fi < floaters.length; fi++) {
      var f = floaters[fi];
      ctx.globalAlpha = 1 - f.t / 1.05;
      ctx.font = '900 ' + Math.round(f.size * S + 8) + 'px system-ui, sans-serif';
      ctx.strokeStyle = 'rgba(90,40,0,0.65)'; ctx.lineWidth = 5;
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.col;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;
  }

  // ---------- main loop ----------
  var last = performance.now(), simTime = 0;
  function frame(now) {
    var dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    simTime += dt;
    update(dt, simTime);
    draw(simTime);
    requestAnimationFrame(frame);
  }
  resize();
  resetRun();
  // expose a tiny hook for headless verification
  window.__aduLayangan = {
    state: function () {
      return { mode: mode, tension: tension, score: Math.floor(score), enemies: enemies.length, holding: holding, cuts: cuts, combo: combo };
    },
    start: startGame,
    press: press
  };
  requestAnimationFrame(frame);
})();
