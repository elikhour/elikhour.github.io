/* Line Racer mini demo: draw a line, the car drives on it. Original code, no libraries. */
(function () {
  'use strict';
  var canvas = document.getElementById('game');
  if (!canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');
  var stage = canvas.parentNode;
  var $ = function (id) { return document.getElementById(id); };
  var elDist = $('dist'), elCoins = $('coins'), elInk = $('inkbar'), elMeter = $('meter'), elTip = $('tip'),
      elOver = $('over'), elOverTitle = $('over-title'), elOverText = $('over-text'), btnBoost = $('boost'), btnFlip = $('flip');

  // ---- constants (world units; the view is VIEW_H units tall) ----
  var VIEW_H = 470, G = 980, H = 1 / 240;
  var R = 13, BASE = 54, K = BASE / 154;          // wheel radius, wheelbase, sprite scale
  var INK_MAX = 100, INK_COST = 0.06, INK_REFILL = 2.5, CAN_INK = 40;
  var PX_PER_M = 30;

  var carImg = new Image(), wheelImg = new Image();
  carImg.src = '/assets/cars/buggy.png'; wheelImg.src = '/assets/wheels/wheel-truck.png';

  // ---- state ----
  var segs, coins, cans, wheels, cam, gen, ink, state, stroke, input, best, score, coinCount, air, popsLayer,
      wheelSpin, guide, lastTip, flipAcc, lastAngle, startX, crashReason, tipTimer;
  best = +(safeGet('lr_best') || 0);

  function safeGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function safeSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  function rand(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function addSeg(x1, y1, x2, y2, type) {
    if (x1 === x2 && y1 === y2) return;
    segs.push({ x1: x1, y1: y1, x2: x2, y2: y2, t: type, a: Math.min(x1, x2), b: Math.max(x1, x2) });
  }
  function addPath(pts, type) { for (var i = 1; i < pts.length; i++) addSeg(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], type); }

  // ---- track generator: short islands with gaps you have to draw over ----
  function island(x, y, kind) {
    var len, pts = [], i, n;
    if (kind === 'jelly') {
      addSeg(x, y, x + 110, y, 'jelly');
      return { x: x + 110, y: y };
    }
    len = kind === 'start' ? 330 : rand(140, 260);
    if (kind === 'hill') {
      var hgt = rand(-60, 50); n = 12;
      for (i = 0; i <= n; i++) pts.push([x + len * i / n, y + hgt * (1 - Math.cos(Math.PI * i / n)) / 2]);
      addPath(pts, 'g');
      return { x: x + len, y: y + hgt };
    }
    if (kind === 'ramp') {
      n = 10; len = rand(150, 200);
      for (i = 0; i <= n; i++) { var u = i / n; pts.push([x + len * u, y - 46 * u * u]); }
      addPath(pts, 'g');
      return { x: x + len, y: y - 46 };
    }
    addSeg(x, y, x + len, y, 'g');
    return { x: x + len, y: y };
  }

  function coinArc(x1, y1, x2, y2, lift) {
    var n = Math.max(3, Math.round((x2 - x1) / 55));
    for (var i = 1; i < n; i++) {
      var u = i / n;
      coins.push({ x: x1 + (x2 - x1) * u, y: y1 + (y2 - y1) * u - lift * 4 * u * (1 - u) - 20, got: false });
    }
  }

  function generate(untilX) {
    while (gen.x < untilX) {
      gen.n++;
      var d = (gen.x - startX) / PX_PER_M, kind, gap, dy, end;
      var r = Math.random();
      if (gen.n === 1) { kind = 'flat'; gap = 150; dy = 0; }
      else if (gen.n === 2) { kind = 'ramp'; gap = 190; dy = 10; }
      else if (gen.n > 3 && r < 0.2 && gen.last !== 'jelly') kind = 'jelly';
      else kind = r < 0.5 ? 'flat' : r < 0.75 ? 'hill' : 'ramp';
      if (gen.n > 2) {
        gap = kind === 'jelly' ? rand(90, 130) : rand(150, 230) + Math.min(110, d * 0.35);
        dy = kind === 'jelly' ? rand(120, 160) : rand(-70, 80);
        if (gen.last === 'jelly') { dy = -rand(70, 130); gap = rand(210, 280); }
      }
      var nx = gen.x + gap, ny = clamp(gen.y + dy, -420, 260);
      if (kind !== 'jelly') coinArc(gen.x, gen.y, nx, ny, gen.last === 'jelly' ? 140 : 24);
      if (gen.n === 1) guide = { x1: gen.x, y1: gen.y, x2: nx, y2: ny, done: false };
      end = island(nx, ny, kind);
      if (kind !== 'jelly' && gen.n % 3 === 0) cans.push({ x: nx + (end.x - nx) * 0.6, y: end.y - 26, got: false });
      gen.x = end.x; gen.y = end.y; gen.last = kind;
    }
  }

  // ---- reset ----
  function reset() {
    segs = []; coins = []; cans = []; popsLayer && popsLayer.forEach(function (p) { p.remove(); });
    popsLayer = [];
    startX = 0;
    island(-260, 0, 'start');
    gen = { x: 70, y: 0, n: 0, last: 'flat' };
    wheels = [
      { x: 20 - BASE / 2, y: -R - 1, px: 20 - BASE / 2, py: -R - 1, c: null, ct: '' },
      { x: 20 + BASE / 2, y: -R - 1, px: 20 + BASE / 2, py: -R - 1, c: null, ct: '' }
    ];
    cam = { x: 20 - 260, y: -VIEW_H * 0.6 };
    ink = INK_MAX; state = 'ready'; stroke = null; score = 0; coinCount = 0;
    air = 0; wheelSpin = 0; flipAcc = 0; lastAngle = 0; crashReason = '';
    input = { boost: false, flip: false, kBoost: false, kFlip: false };
    tipShown = {};
    generate(1600);
    elOver.hidden = true;
    setTip('Draw a line in front of the car');
    updateHud(true);
  }

  // ---- HUD ----
  var shownDist = -1, shownCoins = -1, shownInk = -1;
  function updateHud(force) {
    var m = Math.max(0, Math.floor(score));
    if (force || m !== shownDist) { elDist.textContent = m + ' m'; shownDist = m; }
    if (force || coinCount !== shownCoins) { elCoins.textContent = coinCount; shownCoins = coinCount; }
    var i = Math.round(ink);
    if (force || i !== shownInk) {
      elInk.style.transform = 'scaleX(' + (ink / INK_MAX).toFixed(3) + ')';
      elMeter.classList.toggle('low', ink < 20);
      shownInk = i;
    }
  }
  function setTip(t) {
    if (t === lastTip) return;
    lastTip = t;
    if (t) { elTip.textContent = t; elTip.classList.remove('off'); } else elTip.classList.add('off');
  }
  function tipFor(t, ms) {
    setTip(t); clearTimeout(tipTimer);
    tipTimer = setTimeout(function () { if (lastTip === t) setTip(''); }, ms);
  }
  function pop(text, wx, wy) {
    var s = toScreen(wx, wy), el = document.createElement('div');
    el.className = 'pop'; el.textContent = text;
    el.style.left = (s[0] / dpr) + 'px'; el.style.top = (s[1] / dpr) + 'px';
    stage.appendChild(el); popsLayer.push(el);
    setTimeout(function () { el.remove(); }, 1300);
  }

  // ---- geometry helpers ----
  function closest(px, py, s) {
    var dx = s.x2 - s.x1, dy = s.y2 - s.y1, l2 = dx * dx + dy * dy;
    var t = l2 ? clamp(((px - s.x1) * dx + (py - s.y1) * dy) / l2, 0, 1) : 0;
    return [s.x1 + dx * t, s.y1 + dy * t];
  }
  // push a circle out of all segments; returns the last contact
  function collide(p, rad) {
    var hit = null;
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i];
      if (p.x < s.a - rad || p.x > s.b + rad) continue;
      var c = closest(p.x, p.y, s), dx = p.x - c[0], dy = p.y - c[1], d2 = dx * dx + dy * dy;
      if (d2 < rad * rad) {
        var d = Math.sqrt(d2) || 0.0001, nx = dx / d, ny = dy / d;
        if (d2 === 0) { nx = 0; ny = -1; }
        p.x += nx * (rad - d); p.y += ny * (rad - d);
        hit = { nx: nx, ny: ny, t: s.t };
      }
    }
    return hit;
  }
  function touches(x, y, rad) {
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i];
      if (x < s.a - rad || x > s.b + rad) continue;
      var c = closest(x, y, s), dx = x - c[0], dy = y - c[1];
      if (dx * dx + dy * dy < rad * rad) return true;
    }
    return false;
  }

  // ---- physics step ----
  function step() {
    var a = wheels[0], b = wheels[1], i, p, it;
    var boost = input.boost || input.kBoost, flip = input.flip || input.kFlip;
    var grounded = a.c || b.c;
    var running = state === 'run';

    for (i = 0; i < 2; i++) {
      p = wheels[i];
      var vx = p.x - p.px, vy = p.y - p.py;
      p.px = p.x; p.py = p.y;
      p.x += vx * 0.9997; p.y += vy * 0.9997 + G * H * H;
    }
    // tip back / forward in the air (Boost tips back, Flip tips forward)
    if (!grounded && running && (boost || flip)) {
      var ax = b.x - a.x, ay = b.y - a.y, al = Math.hypot(ax, ay), nx = -ay / al, ny = ax / al;
      var T = (boost ? -1 : 1) * 420 * H * H;
      b.x += nx * T; b.y += ny * T; a.x -= nx * T; a.y -= ny * T;
    }
    for (it = 0; it < 3; it++) {
      // wheelbase constraint
      var dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, k = (d - BASE) / d / 2;
      a.x += dx * k; a.y += dy * k; b.x -= dx * k; b.y -= dy * k;
      a.c = collide(a, R) || (it ? a.c : null);
      b.c = collide(b, R) || (it ? b.c : null);
    }
    // contact response: no sinking, drive along the surface, jelly bounces
    var speed = (225 + Math.min(130, score * 0.5)) * (boost ? 1.6 : 1), jelly = null;
    for (i = 0; i < 2; i++) {
      p = wheels[i];
      if (!p.c) continue;
      var n = p.c, tx = -n.ny, ty = n.nx;
      if (tx < 0) { tx = -tx; ty = -ty; }
      var ux = p.x - p.px, uy = p.y - p.py, vn = ux * n.nx + uy * n.ny, vt = ux * tx + uy * ty;
      if (n.t === 'jelly') {
        if (vn < -1.2 * H * 60) { vn = Math.max(-vn * 1.25, 640 * H); jelly = { nx: n.nx, ny: n.ny, v: vn }; if (running && !p.bounced) { pop('Boing!', p.x, p.y - 40); } p.bounced = 1; }
        else vn = Math.max(vn, 0);
      } else { vn = Math.max(vn, 0); p.bounced = 0; }
      if (running) {
        var target = (flip ? -90 : speed) * H, acc = (boost ? 900 : 520) * H * H;
        if (vt < target) vt = Math.min(target, vt + acc);
        else if (flip) vt = Math.max(target, vt - acc * 1.5);
        else vt -= (vt - target) * 0.0015;
      } else vt *= 0.9;
      p.px = p.x - (vt * tx + vn * n.nx); p.py = p.y - (vt * ty + vn * n.ny);
    }
    // a jelly bounce lifts the whole car evenly, so it flies level instead of spinning
    if (jelly) for (i = 0; i < 2; i++) {
      p = wheels[i];
      var wx = p.x - p.px, wy = p.y - p.py, wn = wx * jelly.nx + wy * jelly.ny;
      p.px -= (jelly.v - wn) * jelly.nx; p.py -= (jelly.v - wn) * jelly.ny; p.bounced = 1;
    }
    wheelSpin += (Math.hypot(b.x - b.px, b.y - b.py)) / R * Math.sign((b.x - b.px) || 1);
  }

  // ---- per-frame game logic ----
  function carFrame() {
    var a = wheels[0], b = wheels[1], ax = b.x - a.x, ay = b.y - a.y, al = Math.hypot(ax, ay) || 1;
    return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, ux: ax / al, uy: ay / al, ang: Math.atan2(ay, ax) };
  }

  function update(dt) {
    var steps = Math.min(12, Math.round(dt / H));
    for (var s = 0; s < steps; s++) {
      step();
      if (state === 'run' && checkCrash()) break;
    }
    var f = carFrame(), grounded = wheels[0].c || wheels[1].c;
    if (state === 'run') {
      score = Math.max(score, (f.mx - 20) / PX_PER_M);
      ink = Math.min(INK_MAX, ink + INK_REFILL * dt);
      // flips: count rotation while in the air
      var da = f.ang - lastAngle;
      if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
      if (!grounded) { air += dt; flipAcc += da; }
      else {
        if (air > 0.25) {
          var flips = Math.floor((Math.abs(flipAcc) + 1.0) / (2 * Math.PI));
          if (flips > 0) {
            var label = (flips > 1 ? flips + 'x ' : '') + (flipAcc < 0 ? 'Backflip!' : 'Front flip!');
            coinCount += 5 * flips; pop(label + ' +' + 5 * flips, f.mx, f.my - 60);
          } else if (air > 1.3) { coinCount += 2; pop('Big air! +2', f.mx, f.my - 60); }
        }
        air = 0; flipAcc = 0;
      }
      if (guide && !guide.done && f.mx > guide.x2 + 10) { guide.done = true; setTip(''); }
      if (!grounded && air > 0.5 && !tipShown.air) { tipShown.air = 1; tipFor('In the air: hold Boost to tip back', 2600); }
      if (ink < 15 && !tipShown.ink) { tipShown.ink = 1; tipFor('Low ink! Grab the fuel cans', 2600); }
    }
    lastAngle = f.ang;
    // pickups, around the middle of the car body
    var bx = f.mx + f.uy * 16, by = f.my - f.ux * 16;
    for (var i = 0; i < coins.length; i++) {
      var c = coins[i];
      if (!c.got && Math.abs(c.x - bx) < 32 && Math.abs(c.y - by) < 30) { c.got = true; coinCount++; }
    }
    for (i = 0; i < cans.length; i++) {
      var k = cans[i];
      if (!k.got && Math.abs(k.x - bx) < 34 && Math.abs(k.y - by) < 34) { k.got = true; ink = Math.min(INK_MAX, ink + CAN_INK); pop('+Ink', k.x, k.y - 20); }
    }
    // camera
    var vw = viewW();
    var tx = f.mx - vw * 0.3, ty = f.my - VIEW_H * 0.58;
    cam.x += (tx - cam.x) * Math.min(1, dt * 4);
    cam.y += (ty - cam.y) * Math.min(1, dt * 2.5);
    // stream the track
    generate(cam.x + vw + 700);
    var cut = cam.x - 400;
    if (segs.length > 400 || (segs[0] && segs[0].b < cut)) segs = segs.filter(function (s) { return s.b > cut; });
    if (coins.length > 80) coins = coins.filter(function (c) { return c.x > cut && !c.got; });
    if (cans.length > 20) cans = cans.filter(function (c) { return c.x > cut && !c.got; });
    // falling off
    if (state === 'run' && f.my > gen.y + 900 && f.my > cam.y + VIEW_H + 200) crash('Fell off the road');
    updateHud();
  }
  var tipShown = {};

  function checkCrash() {
    var f = carFrame(), nx = f.uy, ny = -f.ux; // "up" of the car
    var rx = f.mx + nx * 32, ry = f.my + ny * 32;
    if (touches(rx, ry, 10)) { crash('Landed on the roof'); return true; }
    return false;
  }

  function crash(why) {
    if (state !== 'run') return;
    state = 'over'; crashReason = why; stroke = null;
    var m = Math.floor(score), nb = m > best;
    if (nb) { best = m; safeSet('lr_best', String(m)); }
    setTimeout(function () {
      elOverTitle.textContent = nb && m > 0 ? 'New best: ' + m + ' m!' : 'Crashed!';
      elOverText.textContent = why + ' · ' + m + ' m · ' + coinCount + ' coins · best ' + best + ' m';
      elOver.hidden = false;
      setTip('');
    }, 650);
  }

  // ---- drawing input ----
  var pointers = new Map();
  function worldFromEvent(e) {
    var r = canvas.getBoundingClientRect(), s = (r.height / VIEW_H);
    return [cam.x + (e.clientX - r.left) / s, cam.y + (e.clientY - r.top) / s];
  }
  function syncMulti() {
    var n = pointers.size;
    input.boost = n === 2 || btnBoost.getAttribute('aria-pressed') === 'true';
    input.flip = n >= 3 || btnFlip.getAttribute('aria-pressed') === 'true';
  }
  canvas.addEventListener('pointerdown', function (e) {
    if (state === 'over') return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    pointers.set(e.pointerId, 1);
    if (pointers.size > 1) { stroke = null; syncMulti(); return; }
    if (state === 'ready') { state = 'run'; if (guide && !guide.done) setTip('Draw over the gap: dot to dot'); }
    var w = worldFromEvent(e);
    stroke = { id: e.pointerId, x: w[0], y: w[1] };
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!stroke || stroke.id !== e.pointerId || state !== 'run') return;
    var w = worldFromEvent(e), dx = w[0] - stroke.x, dy = w[1] - stroke.y, d = Math.hypot(dx, dy);
    if (d < 7) return;
    if (ink <= 0.5) { tipFor('Out of ink! Wait a moment or grab a fuel can', 2000); return; }
    var use = Math.min(d, ink / INK_COST);
    var ex = stroke.x + dx * use / d, ey = stroke.y + dy * use / d;
    addSeg(stroke.x, stroke.y, ex, ey, 'd');
    ink -= use * INK_COST;
    stroke.x = ex; stroke.y = ey;
  });
  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (stroke && stroke.id === e.pointerId) stroke = null;
    syncMulti();
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  function holdButton(btn) {
    var on = function (e) { e.preventDefault(); btn.setAttribute('aria-pressed', 'true'); if (state === 'ready') state = 'run'; syncMulti(); };
    var off = function () { btn.setAttribute('aria-pressed', 'false'); syncMulti(); };
    btn.addEventListener('pointerdown', on);
    btn.addEventListener('pointerup', off); btn.addEventListener('pointerleave', off); btn.addEventListener('pointercancel', off);
    btn.addEventListener('keydown', function (e) { if (e.key === ' ' || e.key === 'Enter') on(e); });
    btn.addEventListener('keyup', function (e) { if (e.key === ' ' || e.key === 'Enter') off(); });
    btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }
  holdButton(btnBoost); holdButton(btnFlip);

  var keyMap = { ArrowUp: 'kBoost', w: 'kBoost', ArrowDown: 'kFlip', s: 'kFlip' };
  window.addEventListener('keydown', function (e) {
    if (!visible || e.target.closest && e.target.closest('input,textarea,select')) return;
    if ((e.key === 'r' || e.key === 'R') && state !== 'ready') { reset(); return; }
    var k = keyMap[e.key];
    if (k && state === 'run') { input[k] = true; e.preventDefault(); }
  });
  window.addEventListener('keyup', function (e) { var k = keyMap[e.key]; if (k) input[k] = false; });
  $('retry').addEventListener('click', reset);

  // ---- rendering ----
  var dpr = 1, W = 0, Hh = 0, scale = 1;
  function viewW() { return W / scale; }
  function toScreen(x, y) { return [(x - cam.x) * scale, (y - cam.y) * scale]; }
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    var r = stage.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width * dpr)); Hh = Math.max(1, Math.round(r.height * dpr));
    canvas.width = W; canvas.height = Hh; scale = Hh / VIEW_H;
  }

  function drawBackground() {
    ctx.fillStyle = '#e6eef8'; ctx.fillRect(0, 0, W, Hh);
    var layers = [[0.15, 0.62, 46, '#d6e2f1', 260], [0.3, 0.74, 34, '#c7d7ec', 180], [0.5, 0.86, 22, '#b7cbe4', 120]];
    for (var l = 0; l < layers.length; l++) {
      var L = layers[l], off = cam.x * L[0];
      ctx.fillStyle = L[3]; ctx.beginPath(); ctx.moveTo(0, Hh);
      for (var x = 0; x <= W + 20; x += 16) {
        var wx = (x / scale + off) / L[4];
        ctx.lineTo(x, Hh * L[1] + (Math.sin(wx) + 0.5 * Math.sin(wx * 2.3 + 1)) * L[2] * scale);
      }
      ctx.lineTo(W, Hh); ctx.fill();
    }
    // waves at the bottom, like the game
    var wy = Hh - 10 * scale, ww = 22 * scale, o = -((cam.x * 0.8 * scale) % ww);
    ctx.fillStyle = '#4d6684'; ctx.beginPath(); ctx.moveTo(0, Hh);
    for (var x2 = o - ww; x2 < W + ww; x2 += ww) ctx.arc(x2 + ww / 2, wy + ww * 0.45, ww / 2, Math.PI, 0);
    ctx.lineTo(W, Hh); ctx.fill();
  }

  function drawSegs() {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    var vw = viewW(), x0 = cam.x - 40, x1 = cam.x + vw + 40;
    // jelly pads under the ink
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i];
      if (s.t !== 'jelly' || s.b < x0 || s.a > x1) continue;
      var p = toScreen(s.x1, s.y1), q = toScreen(s.x2, s.y2);
      ctx.strokeStyle = '#c4527f'; ctx.lineWidth = 17 * scale; ctx.beginPath(); ctx.moveTo(p[0], p[1] + 4 * scale); ctx.lineTo(q[0], q[1] + 4 * scale); ctx.stroke();
      ctx.strokeStyle = '#f7a6c9'; ctx.lineWidth = 13 * scale; ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 3 * scale; ctx.beginPath(); ctx.moveTo(p[0] + 6 * scale, p[1] + 1 * scale); ctx.lineTo(q[0] - 10 * scale, q[1] + 1 * scale); ctx.stroke();
    }
    // ink lines: track and player lines
    ctx.strokeStyle = '#161c24';
    for (var pass = 0; pass < 2; pass++) {
      ctx.lineWidth = (pass ? 5 : 6) * scale;
      ctx.beginPath();
      for (i = 0; i < segs.length; i++) {
        s = segs[i];
        if ((pass ? s.t !== 'd' : s.t !== 'g') || s.b < x0 || s.a > x1) continue;
        p = toScreen(s.x1, s.y1); q = toScreen(s.x2, s.y2);
        ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]);
      }
      ctx.stroke();
    }
  }

  function drawGuide(t) {
    if (!guide || guide.done) return;
    var p = toScreen(guide.x1, guide.y1), q = toScreen(guide.x2, guide.y2);
    ctx.save();
    ctx.setLineDash([8 * scale, 8 * scale]); ctx.lineDashOffset = -t * 30 * scale;
    ctx.strokeStyle = 'rgba(55,130,220,.55)'; ctx.lineWidth = 3 * scale;
    ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke();
    ctx.setLineDash([]);
    var pulse = 1 + 0.2 * Math.sin(t * 5);
    ctx.fillStyle = '#3d8be0';
    [p, q].forEach(function (pt) { ctx.beginPath(); ctx.arc(pt[0], pt[1], 6 * scale * pulse, 0, 7); ctx.fill(); });
    ctx.restore();
  }

  function drawPickups(t) {
    var vw = viewW();
    for (var i = 0; i < coins.length; i++) {
      var c = coins[i];
      if (c.got || c.x < cam.x - 20 || c.x > cam.x + vw + 20) continue;
      var s = toScreen(c.x, c.y), sq = Math.abs(Math.cos(t * 3 + c.x * 0.02));
      ctx.fillStyle = '#f6c330'; ctx.strokeStyle = '#c8921a'; ctx.lineWidth = 2 * scale;
      ctx.beginPath(); ctx.ellipse(s[0], s[1], 7 * scale * (0.35 + 0.65 * sq), 7 * scale, 0, 0, 7); ctx.fill(); ctx.stroke();
    }
    for (i = 0; i < cans.length; i++) {
      var k = cans[i];
      if (k.got || k.x < cam.x - 30 || k.x > cam.x + vw + 30) continue;
      var p = toScreen(k.x, k.y + Math.sin(t * 3 + k.x) * 3), u = scale;
      ctx.fillStyle = '#f08a24'; ctx.strokeStyle = '#7a3c08'; ctx.lineWidth = 2 * u;
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(p[0] - 10 * u, p[1] - 12 * u, 20 * u, 24 * u, 4 * u) : ctx.rect(p[0] - 10 * u, p[1] - 12 * u, 20 * u, 24 * u);
      ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p[0] - 5 * u, p[1] + 6 * u); ctx.lineTo(p[0] + 5 * u, p[1] - 4 * u); ctx.lineWidth = 3 * u; ctx.stroke();
    }
  }

  function drawCar() {
    var f = carFrame(), s = toScreen(f.mx, f.my), u = scale;
    ctx.save(); ctx.translate(s[0], s[1]); ctx.rotate(f.ang);
    if (carImg.complete && carImg.naturalWidth) ctx.drawImage(carImg, -127 * K * u, -133 * K * u, 256 * K * u, 129 * K * u);
    else { ctx.fillStyle = '#f08a24'; ctx.fillRect(-30 * u, -26 * u, 60 * u, 16 * u); }
    for (var i = -1; i <= 1; i += 2) {
      ctx.save(); ctx.translate(i * BASE / 2 * u, 0); ctx.rotate(wheelSpin);
      if (wheelImg.complete && wheelImg.naturalWidth) ctx.drawImage(wheelImg, -R * u, -R * u, 2 * R * u, 2 * R * u);
      else { ctx.fillStyle = '#333'; ctx.beginPath(); ctx.arc(0, 0, R * u, 0, 7); ctx.fill(); }
      ctx.restore();
    }
    ctx.restore();
    // boost streaks
    if ((input.boost || input.kBoost) && state === 'run') {
      var g = ctx.createLinearGradient(s[0] - 70 * u, 0, s[0] - 20 * u, 0);
      g.addColorStop(0, 'rgba(63,211,245,0)'); g.addColorStop(1, 'rgba(238,63,210,.8)');
      ctx.strokeStyle = g; ctx.lineWidth = 3 * u; ctx.lineCap = 'round';
      for (var j = -1; j <= 1; j++) { ctx.beginPath(); ctx.moveTo(s[0] - 70 * u, s[1] + j * 9 * u); ctx.lineTo(s[0] - 34 * u, s[1] + j * 9 * u); ctx.stroke(); }
    }
  }

  function render(t) {
    drawBackground();
    drawGuide(t);
    drawSegs();
    drawPickups(t);
    drawCar();
  }

  // ---- loop, only while on screen ----
  var visible = false, raf = 0, last = 0;
  function frame(now) {
    raf = 0;
    var dt = Math.min(1 / 30, (now - last) / 1000 || 0); last = now;
    update(dt);
    render(now / 1000);
    if (visible && !document.hidden) raf = requestAnimationFrame(frame);
  }
  function wake() { if (!raf && visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } }

  resize(); reset(); render(0);
  if ('ResizeObserver' in window) new ResizeObserver(function () { resize(); if (!raf) render(performance.now() / 1000); }).observe(stage);
  else window.addEventListener('resize', resize);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { visible = es[0].isIntersecting; wake(); }).observe(canvas);
  } else { visible = true; wake(); }
  document.addEventListener('visibilitychange', wake);
})();
