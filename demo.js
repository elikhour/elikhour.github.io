/* Line Racer mini demo. Draw a line and the car drives on it.
   Original code, no libraries. The car is built like the one in the game: a chassis on two
   sprung wheels (7 Hz suspension), motor torque on the wheels, tyre friction, a fixed spin
   rate in the air, landing assist, and the ground at the bottom of the screen ends the run. */
(function () {
  'use strict';
  var canvas = document.getElementById('game');
  if (!canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');
  var stage = canvas.parentNode;
  var $ = function (id) { return document.getElementById(id); };
  var el = {
    dist: $('hud-dist'), coins: $('hud-coins'), ink: $('hud-ink'), air: $('hud-air'), style: $('hud-style'),
    tip: $('hud-tip'), tipText: $('hud-tip-text'), tipHand: $('hud-tip-hand'),
    over: $('over'), overTitle: $('over-title'), overDist: $('over-dist'), overCoins: $('over-coins'), overBest: $('over-best'), overWhy: $('over-why'),
    boost: $('btn-boost'), flip: $('btn-flip'), restart: $('btn-restart'), navCoins: $('nav-coins')
  };

  // ---------- the game's numbers (metres, seconds, kg; y points up) ----------
  var G = 9.81 * 1.2;                 // gravity scale 1.2
  var AIR_RISE = 1.0, AIR_FALL = 1.2; // air gravity factors
  var H = 1 / 240, ITER = 10;
  var BODY_M = 100, BODY_I = 100 * (2.56 * 2.56 + 1.29 * 1.29) / 12, BODY_ANG_DAMP = 3;
  var WHEEL_M = 10, WHEEL_R = 0.45, WHEEL_I = 0.5 * 10 * 0.45 * 0.45;
  var ANCHORS = [[-0.88, -0.94], [1.0, -0.94]];       // back, front
  var SUSP_F = 7, SUSP_Z = 0.55, SUSP_TRAVEL = 0.28;
  var MU = 1.4, LINE_R = 0.15;
  var BASE_V = 50 / 3.6, BOOST_V = 90 / 3.6, OVERSPEED = 0.35;
  var T_BASE = 165, T_BOOST = 740;                     // wheel torque, N·m
  var AIR_SPIN = 800 * Math.PI / 180, AIR_STOP = 3000 * Math.PI / 180;
  var ASSIST_RANGE = 2.6, ASSIST_MAX = 50 * Math.PI / 180, ASSIST_RATE = 240 * Math.PI / 180;
  var INK_MAX = 100, INK_PER_M = 1.6, INK_REFILL = 4, CAN_INK = 35;
  // upper hull of the chassis (local): touching a line here ends the run, as in the game
  var HULL = [[-1.24, -0.5], [-1.15, -0.1], [-0.85, 0.12], [-0.55, 0.36], [0, 0.36], [0.55, 0.36], [0.95, 0.12], [1.3, -0.12], [1.3, -0.5]];

  var img = {};
  ['car:/assets/cars/buggy.png', 'wheel:/assets/game/monster-truck-90.png', 'coin:/assets/game/coin.png',
   'can:/assets/fuel-canister.png', 'crate:/assets/game/crate.png', 'hand:/assets/game/one-finger.png'].forEach(function (s) {
    var k = s.split(':')[0]; img[k] = new Image(); img[k].src = s.slice(k.length + 1);
  });
  function ready(i) { return i && i.complete && i.naturalWidth > 0; }

  // ---------- state ----------
  var segs, strokes, coins, cans, crates, body, wheels, cam, gen, ink, state, stroke, input,
      score, coinCount, styleScore, best, air, flipAcc, lastAng, wasAir, stopT, guide, tipShown, trail, firstGap, t0;
  best = +(load('lr_best') || 0);
  var totalCoins = +(load('lr_coins') || 0);
  function load(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function save(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function addSeg(x1, y1, x2, y2, t, owner) {
    if (x1 === x2 && y1 === y2) return;
    segs.push({ x1: x1, y1: y1, x2: x2, y2: y2, t: t, a: Math.min(x1, x2) - LINE_R, b: Math.max(x1, x2) + LINE_R, o: owner || null });
  }
  function addPath(p, t) { for (var i = 1; i < p.length; i++) addSeg(p[i - 1][0], p[i - 1][1], p[i][0], p[i][1], t); }

  // ---------- track: short islands floating over the ground, gaps to draw over ----------
  function island(x, y, kind) {
    var p = [], i, n, len;
    if (kind === 'jelly') { addSeg(x, y, x + 4.2, y, 'jelly'); return [x + 4.2, y]; }
    if (kind === 'kicker') {
      len = rand(6, 8); n = 10;
      for (i = 0; i <= n; i++) { var u = i / n; p.push([x + len * u, y + 1.4 * Math.pow(u, 2.2)]); }
      addPath(p, 'g'); return [x + len, y + 1.4];
    }
    if (kind === 'hill') {
      len = rand(9, 13); n = 14; var h = rand(-2, 1.6);
      for (i = 0; i <= n; i++) p.push([x + len * i / n, y + h * (1 - Math.cos(Math.PI * i / n)) / 2]);
      addPath(p, 'g'); return [x + len, y + h];
    }
    len = kind === 'start' ? 22 : kind === 'crate' ? rand(13, 16) : rand(7, 12);
    addSeg(x, y, x + len, y, 'g');
    if (kind === 'crate') addCrate(x + len * 0.55, y);
    return [x + len, y];
  }
  function addCrate(cx, y) {
    var s = 1.1, c = { x: cx, y: y + LINE_R, s: s };
    crates.push(c);
    var x0 = cx - s / 2, x1 = cx + s / 2, y0 = y + LINE_R, y1 = y0 + s;
    addSeg(x0, y0, x0, y1, 'crate'); addSeg(x0, y1, x1, y1, 'crate'); addSeg(x1, y1, x1, y0, 'crate');
  }
  function coinArc(x1, y1, x2, y2, lift) {
    var n = Math.max(3, Math.round((x2 - x1) / 2.2));
    for (var i = 1; i < n; i++) { var u = i / n; coins.push({ x: x1 + (x2 - x1) * u, y: y1 + (y2 - y1) * u + 1.3 + lift * 4 * u * (1 - u), got: 0 }); }
  }
  function generate(untilX) {
    while (gen.x < untilX) {
      gen.n++;
      var d = gen.x / 6, r = Math.random(), kind, gap, dy;
      if (gen.n === 1) { kind = 'flat'; gap = 7; dy = 0; }
      else if (gen.n === 2) { kind = 'kicker'; gap = 8; dy = 0.5; }
      else if (gen.last === 'kicker') { kind = 'flat'; gap = rand(9, 12); dy = rand(-1.5, 0); }
      else if (gen.n > 3 && r < 0.17 && gen.last !== 'jelly') { kind = 'jelly'; gap = rand(4, 5); dy = -rand(2.6, 3.4); }
      else if (gen.last === 'jelly') { kind = 'flat'; gap = rand(10, 13); dy = rand(1.5, 3); }
      else { kind = r < 0.42 ? 'flat' : r < 0.62 ? 'hill' : r < 0.8 ? 'crate' : 'kicker'; gap = rand(6, 9.5) + Math.min(3, d / 120); dy = rand(-2, 2.2); }
      var nx = gen.x + gap, ny = clamp(gen.y + dy, 2.6, 10);
      if (kind !== 'jelly') coinArc(gen.x, gen.y, nx, ny, gen.last === 'jelly' ? 4 : gen.last === 'kicker' ? 2.2 : 0.6);
      if (gen.n === 1) firstGap = { x1: gen.x, y1: gen.y, x2: nx, y2: ny, done: false };
      var e = island(nx, ny, kind);
      if (gen.n % 3 === 0 && kind !== 'jelly') cans.push({ x: nx + (e[0] - nx) * 0.3, y: Math.max(ny, e[1]) + 1.4, got: 0 });
      gen.x = e[0]; gen.y = e[1]; gen.last = kind;
    }
  }

  // ---------- reset ----------
  function reset() {
    segs = []; strokes = []; coins = []; cans = []; crates = []; trail = [];
    island(-14, 5, 'start');
    gen = { x: 8, y: 5, n: 0, last: 'flat' };
    body = { x: 0, y: 5 + LINE_R + WHEEL_R + 0.94 + 0.02, vx: 0, vy: 0, a: 0, w: 0 };
    wheels = ANCHORS.map(function (an) {
      return { x: body.x + an[0], y: body.y + an[1], vx: 0, vy: 0, om: 0, spin: 0, ax: an[0], ay: an[1], c: [], grounded: false };
    });
    var asp = W / Hh || 1.6;
    cam = { x: 0, h: Math.max(20, 27 / asp) };
    cam.x = -cam.h * asp * 0.28;
    ink = INK_MAX; state = 'ready'; stroke = null; score = 0; coinCount = 0; styleScore = 0;
    air = 0; flipAcc = 0; lastAng = 0; wasAir = false; stopT = 0; tipShown = {};
    input = { boost: false, flip: false, kb: false, kf: false, tb: false, tf: false };
    generate(140);
    el.over.hidden = true;
    setTip('Draw a line for the car to drive on', 1);
    el.air.hidden = true; el.style.hidden = true;
    hud(true);
    t0 = performance.now();
  }

  // ---------- HUD ----------
  var shown = {};
  function hud(force) {
    var m = Math.max(0, Math.floor(score));
    if (force || shown.d !== m) { el.dist.textContent = m + 'm'; shown.d = m; }
    if (force || shown.c !== coinCount) { el.coins.textContent = coinCount; shown.c = coinCount; }
    var i = Math.round(ink);
    if (force || shown.i !== i) { el.ink.style.transform = 'scaleX(' + (ink / INK_MAX).toFixed(3) + ')'; el.ink.parentNode.classList.toggle('low', ink < 20); shown.i = i; }
    if (force || shown.s !== styleScore) { el.style.textContent = 'Style ' + styleScore; el.style.hidden = !styleScore; shown.s = styleScore; }
  }
  var tipTimer;
  function setTip(text, hand, ms) {
    clearTimeout(tipTimer);
    if (!text) { el.tip.classList.add('off'); return; }
    el.tipText.textContent = text;
    el.tipHand.className = 'hand h' + (hand || 1);
    el.tip.classList.remove('off');
    if (ms) tipTimer = setTimeout(function () { el.tip.classList.add('off'); }, ms);
  }
  function pop(text, wx, wy, coin) {
    var s = toScreen(wx, wy), d = document.createElement('div');
    d.className = 'pop' + (coin ? ' coin' : ''); d.textContent = text;
    d.style.left = (s[0] / dpr) + 'px'; d.style.top = (s[1] / dpr) + 'px';
    stage.appendChild(d); setTimeout(function () { d.remove(); }, 1400);
  }
  function bumpNavCoins(n) {
    totalCoins += n; save('lr_coins', String(totalCoins));
    if (el.navCoins) el.navCoins.textContent = totalCoins;
  }

  // ---------- geometry ----------
  function closest(px, py, s) {
    var dx = s.x2 - s.x1, dy = s.y2 - s.y1, l2 = dx * dx + dy * dy;
    var t = l2 ? clamp(((px - s.x1) * dx + (py - s.y1) * dy) / l2, 0, 1) : 0;
    return [s.x1 + dx * t, s.y1 + dy * t];
  }
  function hitsLine(x, y, r) {
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i]; if (x < s.a - r || x > s.b + r) continue;
      var c = closest(x, y, s), dx = x - c[0], dy = y - c[1];
      if (dx * dx + dy * dy < (r + LINE_R) * (r + LINE_R)) return s;
    }
    return null;
  }
  // first surface straight below (x, y) within range: returns its angle, or null
  function surfaceBelow(x, y, range) {
    var bestY = -1e9, ang = null;
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i]; if (s.t === 'crate') continue;
      var lo = Math.min(s.x1, s.x2), hi = Math.max(s.x1, s.x2);
      if (x < lo || x > hi || lo === hi) continue;
      var sy = s.y1 + (s.y2 - s.y1) * (x - s.x1) / (s.x2 - s.x1);
      if (sy <= y && sy >= y - range && sy > bestY) { bestY = sy; ang = Math.atan2(s.y2 - s.y1, s.x2 - s.x1); if (s.x2 < s.x1) ang = Math.atan2(s.y1 - s.y2, s.x1 - s.x2); }
    }
    return ang;
  }
  function bodyPoint(lx, ly) {
    var c = Math.cos(body.a), s = Math.sin(body.a);
    return [body.x + lx * c - ly * s, body.y + lx * s + ly * c];
  }

  // ---------- physics ----------
  function findContacts(w) {
    var list = [];
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i]; if (w.x < s.a - WHEEL_R || w.x > s.b + WHEEL_R) continue;
      var c = closest(w.x, w.y, s), dx = w.x - c[0], dy = w.y - c[1], d2 = dx * dx + dy * dy, R = WHEEL_R + LINE_R;
      if (d2 >= R * R) continue;
      var d = Math.sqrt(d2) || 1e-6, nx = dx / d, ny = dy / d;
      var dup = false;
      for (var k = 0; k < list.length; k++) {
        if (list[k].nx * nx + list[k].ny * ny > 0.95) { dup = true; if (R - d > list[k].pen) { list[k].pen = R - d; list[k].nx = nx; list[k].ny = ny; list[k].t = s.t; } break; }
      }
      if (!dup && list.length < 3) list.push({ nx: nx, ny: ny, pen: R - d, t: s.t, jn: 0, jt: 0, bounce: 0 });
    }
    return list;
  }

  function step() {
    var i, k, w, running = state === 'run';
    var boost = input.boost || input.kb || input.tb, flip = input.flip || input.kf || input.tf;
    var grounded = wheels[0].grounded || wheels[1].grounded, both = wheels[0].grounded && wheels[1].grounded;
    if (both) wasAir = false;

    // gravity (lighter on the way up than on the way down, like the game)
    var gs = grounded ? 1 : (body.vy > 0 ? AIR_RISE : AIR_FALL);
    body.vy -= G * gs * H;
    for (i = 0; i < 2; i++) wheels[i].vy -= G * gs * H;

    // drag
    var drag = 1 / (1 + H * (grounded ? 0.1 : 0.05));
    body.vx *= drag; body.vy *= drag;
    for (i = 0; i < 2; i++) { wheels[i].vx *= drag; wheels[i].vy *= drag; }

    // engine: torque on the wheels toward the target speed, coasting in the momentum zone
    if (running) {
      var vT = (boost ? BOOST_V : BASE_V) * (1 + Math.min(0.2, score / 2500));
      var reverse = flip && grounded && !boost;
      if (reverse) vT = -BASE_V * 0.6;
      var vx = body.vx, tq = 0, Tmax = (boost || reverse) ? T_BOOST : T_BASE;
      var ceil = Math.abs(vT) * (1 + OVERSPEED);
      if (vT > 0 && vx < -0.15 || vT < 0 && vx > 0.15) tq = -Math.sign(vT) * Tmax;          // braking the other way
      else if (Math.abs(vx) > ceil) tq = Math.sign(vx) * Tmax * Math.min(1, (Math.abs(vx) - ceil) / 1.4) * 2;
      else if (vT > 0 ? vx > vT : vx < vT) tq = 0;                                              // coasting
      else tq = -Math.sign(vT) * Tmax * clamp(Math.abs(vT - vx) / 0.55, 0, 1);
      var tb = tq, tf = tq;
      if (wheels[0].grounded !== wheels[1].grounded) { if (wheels[0].grounded) { tb = tq * 2; tf = 0; } else { tf = tq * 2; tb = 0; } }
      wheels[0].om += tb * H / WHEEL_I; wheels[1].om += tf * H / WHEEL_I;
      // a wheelie: the grounded wheel's torque pushes back on the body
      if (wheels[0].grounded !== wheels[1].grounded) body.w -= (wheels[0].grounded ? tb : tf) * H / BODY_I;
    } else { for (i = 0; i < 2; i++) wheels[i].om *= 0.98; }

    // air control: a fixed spin rate while held, else landing assist, else the spin stops.
    // Like the game's ground rays, a wheel just above a line still counts as on the ground.
    var near = grounded || !!hitsLine(wheels[0].x, wheels[0].y - 0.3, WHEEL_R) || !!hitsLine(wheels[1].x, wheels[1].y - 0.3, WHEEL_R);
    if (!near && running && (boost || flip)) body.w = boost ? AIR_SPIN : -AIR_SPIN;
    else {
      var assisted = false;
      if (!near) {
        var sa = surfaceBelow(body.x, body.y, ASSIST_RANGE);
        if (sa !== null) {
          var delta = Math.atan2(Math.sin(sa - body.a), Math.cos(sa - body.a));
          if (Math.abs(delta) <= ASSIST_MAX) { body.w = clamp(delta * 6, -ASSIST_RATE, ASSIST_RATE); assisted = true; }
        }
      }
      if (!assisted && !(both && Math.abs(body.a) > Math.PI / 4)) {
        var dw = AIR_STOP * H; body.w = Math.abs(body.w) <= dw ? 0 : body.w - Math.sign(body.w) * dw;
      }
    }
    body.w /= (1 + H * BODY_ANG_DAMP);
    // landing on one wheel after a jump: a pull down along the body, so the other wheel follows
    if (wasAir && wheels[0].grounded !== wheels[1].grounded) {
      var ux0 = -Math.sin(body.a), uy0 = Math.cos(body.a);
      body.vx -= ux0 * 12 * H; body.vy -= uy0 * 12 * H;
    }

    // suspension springs (explicit) along the body's up axis
    var c = Math.cos(body.a), s = Math.sin(body.a), ux = -s, uy = c, nx = c, ny = s;
    var kEff = 1 / (1 / WHEEL_M + 1 / BODY_M), om2 = 2 * Math.PI * SUSP_F;
    var K = kEff * om2 * om2, D = 2 * kEff * SUSP_Z * om2;
    for (i = 0; i < 2; i++) {
      w = wheels[i];
      var px = body.x + w.ax * c - w.ay * s, py = body.y + w.ax * s + w.ay * c;
      var rx = w.x - body.x, ry = w.y - body.y;
      var vbx = body.vx - body.w * ry, vby = body.vy + body.w * rx;
      var sd = (w.x - px) * ux + (w.y - py) * uy, sv = (w.vx - vbx) * ux + (w.vy - vby) * uy;
      var j = -(K * sd + D * sv) * H;
      w.vx += j * ux / WHEEL_M; w.vy += j * uy / WHEEL_M;
      body.vx -= j * ux / BODY_M; body.vy -= j * uy / BODY_M;
      body.w -= j * (rx * uy - ry * ux) / BODY_I;
    }

    // contacts
    for (i = 0; i < 2; i++) {
      w = wheels[i]; w.c = findContacts(w);
      for (k = 0; k < w.c.length; k++) {
        var ct = w.c[k], rcx = -ct.nx * WHEEL_R, rcy = -ct.ny * WHEEL_R;
        var vn0 = (w.vx - w.om * rcy) * ct.nx + (w.vy + w.om * rcx) * ct.ny;
        if (ct.t === 'jelly' && vn0 < -2) ct.bounce = Math.max(-vn0 * 1.05, 11);
      }
    }

    // solve: wheel joints (rigid across the axis, limited along it) and tyre contacts
    for (var it = 0; it < ITER; it++) {
      for (i = 0; i < 2; i++) {
        w = wheels[i];
        var px2 = body.x + w.ax * c - w.ay * s, py2 = body.y + w.ax * s + w.ay * c;
        var rx2 = w.x - body.x, ry2 = w.y - body.y;
        var vbx2 = body.vx - body.w * ry2, vby2 = body.vy + body.w * rx2;
        // across the axis
        var C1 = (w.x - px2) * nx + (w.y - py2) * ny, v1 = (w.vx - vbx2) * nx + (w.vy - vby2) * ny;
        var sA = rx2 * ny - ry2 * nx, K1 = 1 / WHEEL_M + 1 / BODY_M + sA * sA / BODY_I;
        var l1 = -(v1 + 0.2 * C1 / H) / K1;
        w.vx += l1 * nx / WHEEL_M; w.vy += l1 * ny / WHEEL_M;
        body.vx -= l1 * nx / BODY_M; body.vy -= l1 * ny / BODY_M; body.w -= l1 * sA / BODY_I;
        // travel limit along the axis
        var C2 = (w.x - px2) * ux + (w.y - py2) * uy;
        if (Math.abs(C2) > SUSP_TRAVEL) {
          vbx2 = body.vx - body.w * ry2; vby2 = body.vy + body.w * rx2;
          var v2 = (w.vx - vbx2) * ux + (w.vy - vby2) * uy, sB = rx2 * uy - ry2 * ux;
          var K2 = 1 / WHEEL_M + 1 / BODY_M + sB * sB / BODY_I, err = C2 - Math.sign(C2) * SUSP_TRAVEL;
          var l2 = -(v2 + 0.2 * err / H) / K2;
          if (C2 > 0 ? l2 < 0 : l2 > 0) {
            w.vx += l2 * ux / WHEEL_M; w.vy += l2 * uy / WHEEL_M;
            body.vx -= l2 * ux / BODY_M; body.vy -= l2 * uy / BODY_M; body.w -= l2 * sB / BODY_I;
          }
        }
        // tyre contacts
        for (k = 0; k < w.c.length; k++) {
          var q = w.c[k], rcx2 = -q.nx * WHEEL_R, rcy2 = -q.ny * WHEEL_R;
          var cvx = w.vx - w.om * rcy2, cvy = w.vy + w.om * rcx2;
          var vn = cvx * q.nx + cvy * q.ny;
          var target = q.bounce || Math.max(0, q.pen - 0.01) * 0.2 / H;
          var dn = -(vn - target) * WHEEL_M, old = q.jn;
          q.jn = Math.max(0, old + dn); dn = q.jn - old;
          w.vx += dn * q.nx / WHEEL_M; w.vy += dn * q.ny / WHEEL_M;
          var tx = -q.ny, ty = q.nx;
          cvx = w.vx - w.om * rcy2; cvy = w.vy + w.om * rcx2;
          var vt = cvx * tx + cvy * ty, rct = rcx2 * ty - rcy2 * tx;
          var Kt = 1 / WHEEL_M + rct * rct / WHEEL_I, dt = -vt / Kt, oldt = q.jt, mx = MU * q.jn;
          q.jt = clamp(oldt + dt, -mx, mx); dt = q.jt - oldt;
          w.vx += dt * tx / WHEEL_M; w.vy += dt * ty / WHEEL_M; w.om += rct * dt / WHEEL_I;
        }
      }
    }
    // a jelly bounce throws the whole car up evenly
    for (i = 0; i < 2; i++) for (k = 0; k < wheels[i].c.length; k++) {
      var b = wheels[i].c[k];
      if (b.bounce) {
        var bv = (body.vx * b.nx + body.vy * b.ny);
        body.vx += (b.bounce * 0.95 - bv) * b.nx; body.vy += (b.bounce * 0.95 - bv) * b.ny;
        var o = wheels[1 - i], ov = o.vx * b.nx + o.vy * b.ny;
        o.vx += (b.bounce * 0.95 - ov) * b.nx; o.vy += (b.bounce * 0.95 - ov) * b.ny;
        if (running && !b.popped) { pop('Boing!', body.x, body.y + 2.2); }
        b.bounce = 0; i = 2; break;
      }
    }

    // integrate
    body.x += body.vx * H; body.y += body.vy * H; body.a += body.w * H;
    for (i = 0; i < 2; i++) {
      w = wheels[i];
      w.x += w.vx * H; w.y += w.vy * H; w.spin += w.om * H;
      w.grounded = false;
      for (k = 0; k < w.c.length; k++) {
        var p2 = w.c[k]; if (p2.jn > 0 || p2.pen > 0.02) w.grounded = true;
        if (p2.pen > 0.03) { w.x += p2.nx * (p2.pen - 0.03) * 0.5; w.y += p2.ny * (p2.pen - 0.03) * 0.5; }
      }
    }
    if (!(wheels[0].grounded || wheels[1].grounded)) wasAir = true;
  }

  // ---------- per frame ----------
  function update(dt) {
    var n = Math.min(10, Math.max(1, Math.round(dt / H)));
    for (var i = 0; i < n; i++) {
      step();
      if (state === 'run' && checkCrash()) break;
    }
    var grounded = wheels[0].grounded || wheels[1].grounded;
    if (state === 'run') {
      score = Math.max(score, body.x / 1.0 * 1);
      ink = Math.min(INK_MAX, ink + INK_REFILL * dt);
      var da = body.a - lastAng; da = Math.atan2(Math.sin(da), Math.cos(da));
      if (!grounded) {
        air += dt; flipAcc += da;
        if (air > 0.35) { el.air.hidden = false; el.air.textContent = 'Air ' + air.toFixed(1) + 's · ' + Math.round(airStartX === null ? 0 : body.x - airStartX) + 'm'; }
        if (airStartX === null) airStartX = body.x;
        if (air > 0.6 && !tipShown.air) { tipShown.air = 1; setTip('In the air: hold Boost to tip back, Flip to tip forward', 2, 3200); }
      } else {
        if (air > 0.35) landed();
        air = 0; flipAcc = 0; airStartX = null;
      }
      if (firstGap && !firstGap.done && body.x > firstGap.x2 + 1) { firstGap.done = true; setTip('Nice! Keep drawing ahead', 1, 1800); }
      if (ink < 18 && !tipShown.ink) { tipShown.ink = 1; setTip('Low ink! Grab the fuel cans', 1, 2600); }
      // stopped for 2 seconds
      if (grounded && Math.abs(body.vx) < 1.1 && !(input.boost || input.kb || input.tb || input.flip || input.kf || input.tf)) { stopT += dt; if (stopT > 2) crash('Car stopped'); }
      else stopT = 0;
    }
    lastAng = body.a;
    // pickups
    var bc = bodyPoint(0.05, -0.2);
    for (i = 0; i < coins.length; i++) {
      var c = coins[i];
      if (!c.got && Math.abs(c.x - bc[0]) < 1.5 && Math.abs(c.y - bc[1]) < 1.3) { c.got = 1; coinCount++; bumpNavCoins(1); }
    }
    for (i = 0; i < cans.length; i++) {
      var k = cans[i];
      if (!k.got && Math.abs(k.x - bc[0]) < 1.5 && Math.abs(k.y - bc[1]) < 1.5) { k.got = 1; ink = Math.min(INK_MAX, ink + CAN_INK); pop('+Ink', k.x, k.y + 1); }
    }
    // white trail behind the car
    var tp = bodyPoint(-1.25, -0.35);
    trail.push([tp[0], tp[1]]); if (trail.length > 26) trail.shift();
    // camera: the ground stays at the bottom; higher up, the view zooms out
    var aspect = W / Hh;
    var wantH = clamp((body.y + 7) * 1.5, 20, 46);
    wantH = Math.max(wantH, 27 / aspect);
    cam.h += (wantH - cam.h) * Math.min(1, dt * 1.6);
    var vw = cam.h * aspect, tx = body.x - vw * 0.28;
    cam.x += (tx - cam.x) * Math.min(1, dt * 5);
    // stream the track
    generate(cam.x + vw + 40);
    var cut = cam.x - 20;
    if (segs.length > 600 || (segs[0] && segs[0].b < cut)) segs = segs.filter(function (s) { return s.b > cut; });
    if (strokes.length > 30) strokes = strokes.filter(function (st) { return st.p[st.p.length - 1][0] > cut || st === stroke; });
    if (coins.length > 120) coins = coins.filter(function (q) { return q.x > cut && !q.got; });
    if (cans.length > 20) cans = cans.filter(function (q) { return q.x > cut && !q.got; });
    if (crates.length > 20) crates = crates.filter(function (q) { return q.x > cut; });
    if (state === 'run' && body.y < 0.9) crash('Hit the ground');
    hud();
  }
  var airStartX = null;

  function landed() {
    var flips = Math.floor((Math.abs(flipAcc) + 0.9) / (2 * Math.PI));
    var gain = Math.round(air * 10) + flips * 50;
    styleScore += gain;
    if (flips > 0) {
      var name = (flips > 1 ? flips + 'x ' : '') + (flipAcc > 0 ? 'Backflip!' : 'Frontflip!');
      coinCount += 2 * flips; bumpNavCoins(2 * flips);
      pop(name + ' +' + 2 * flips, body.x, body.y + 2.4, true);
    } else if (air > 1.4) pop('Big air!', body.x, body.y + 2.4);
    setTimeout(function () { if (air === 0) el.air.hidden = true; }, 1200);
  }

  function checkCrash() {
    for (var i = 0; i < HULL.length; i++) {
      var p = bodyPoint(HULL[i][0], HULL[i][1]), s = hitsLine(p[0], p[1], 0.04);
      if (s) { crash(s.t === 'crate' ? 'Hit a crate' : 'Hit a line'); return true; }
    }
    return false;
  }

  function crash(why) {
    if (state !== 'run') return;
    state = 'over'; stroke = null;
    var m = Math.floor(score), nb = m > best;
    if (nb) { best = m; save('lr_best', String(m)); var b = $('best-endless'); if (b) b.textContent = m + 'm'; }
    setTimeout(function () {
      el.overTitle.textContent = nb && m > 5 ? 'New best!' : 'Game over';
      el.overWhy.textContent = why;
      el.overDist.textContent = m + 'm'; el.overCoins.textContent = coinCount; el.overBest.textContent = best + 'm';
      el.over.hidden = false; setTip('');
    }, 700);
  }

  // ---------- drawing ----------
  var pointers = new Map();
  function toWorld(e) {
    var r = canvas.getBoundingClientRect(), sc = r.height / cam.h;
    return [cam.x + (e.clientX - r.left) / sc, (r.bottom - e.clientY) / sc];
  }
  function syncTouch() {
    var n = pointers.size;
    input.tb = n === 2; input.tf = n >= 3;
  }
  function begin() { if (state === 'ready') { state = 'run'; setTip(firstGap && !firstGap.done ? 'Draw over the gap, dot to dot' : '', 1); } }
  canvas.addEventListener('pointerdown', function (e) {
    if (state === 'over') return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    pointers.set(e.pointerId, 1);
    if (pointers.size > 1) { stroke = null; syncTouch(); return; }
    begin();
    var w = toWorld(e);
    stroke = { id: e.pointerId, p: [w], last: w };
    strokes.push(stroke);
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!stroke || stroke.id !== e.pointerId || state !== 'run') return;
    var w = toWorld(e), l = stroke.last, dx = w[0] - l[0], dy = w[1] - l[1], d = Math.hypot(dx, dy);
    if (d < 0.3) return;
    if (ink <= 0.3) { if (!tipShown.out) { tipShown.out = 1; setTip('Out of ink! It refills, and fuel cans help', 1, 2400); } return; }
    var use = Math.min(d, ink / INK_PER_M), ex = l[0] + dx * use / d, ey = Math.max(0.4, l[1] + dy * use / d);
    addSeg(l[0], l[1], ex, ey, 'd', stroke);
    ink -= use * INK_PER_M;
    stroke.last = [ex, ey]; stroke.p.push(stroke.last);
  });
  function end(e) { pointers.delete(e.pointerId); if (stroke && stroke.id === e.pointerId) stroke = null; syncTouch(); }
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  function holdBtn(btn, key) {
    if (!btn) return;
    var on = function (e) { e.preventDefault(); btn.classList.add('down'); input[key] = true; begin(); };
    var off = function () { btn.classList.remove('down'); input[key] = false; };
    btn.addEventListener('pointerdown', on);
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { btn.addEventListener(ev, off); });
    btn.addEventListener('keydown', function (e) { if (e.key === ' ' || e.key === 'Enter') on(e); });
    btn.addEventListener('keyup', function (e) { if (e.key === ' ' || e.key === 'Enter') off(); });
    btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }
  holdBtn(el.boost, 'boost'); holdBtn(el.flip, 'flip');
  if (el.restart) el.restart.addEventListener('click', reset);
  $('over-retry').addEventListener('click', reset);
  var keys = { ArrowUp: 'kb', w: 'kb', ArrowRight: 'kb', ArrowDown: 'kf', s: 'kf', ArrowLeft: 'kf' };
  window.addEventListener('keydown', function (e) {
    if (!visible) return;
    if ((e.key === 'r' || e.key === 'R') && state !== 'ready') { reset(); return; }
    var k = keys[e.key]; if (k && state === 'run') { input[k] = true; e.preventDefault(); }
  });
  window.addEventListener('keyup', function (e) { var k = keys[e.key]; if (k) input[k] = false; });

  // ---------- rendering ----------
  var dpr = 1, W = 1, Hh = 1, bg = document.createElement('canvas'), bgx = bg.getContext('2d');
  function scale() { return Hh / cam.h; }
  function toScreen(x, y) { var sc = scale(); return [(x - cam.x) * sc, Hh - y * sc]; }
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    var r = stage.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width * dpr)); Hh = Math.max(1, Math.round(r.height * dpr));
    canvas.width = W; canvas.height = Hh;
    bg.width = Math.ceil(W / (3 * dpr)); bg.height = Math.ceil(Hh / (3 * dpr));
  }

  // pixel-art desert, like the game's scene: far pyramids, cacti, rolling dunes, waves on the ground
  function hash(n) { var x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); }
  function drawBackground() {
    var bw = bg.width, bh = bg.height, m = bh / cam.h; // background pixels per metre
    bgx.fillStyle = '#e4edf8'; bgx.fillRect(0, 0, bw, bh);
    // three dune layers; the far one has pyramids, the nearer ones cacti standing on the sand
    var layers = [
      { f: 0.1, base: 0.6, amp: 0.035, col: '#d5e1f0', shade: '#cad8ea', per: 95, pyr: 1 },
      { f: 0.25, base: 0.71, amp: 0.04, col: '#c4d4e9', per: 38, cac: 2.2 },
      { f: 0.5, base: 0.83, amp: 0.04, col: '#afc3dd', per: 30, cac: 3.2 }
    ];
    function dune(L, l, x, off) { var wx = (x + off) / (m * 11); return Math.round(bh * (L.base + L.amp * (Math.sin(wx) + 0.6 * Math.sin(wx * 2.3 + l * 1.7)))); }
    for (var l = 0; l < layers.length; l++) {
      var L = layers[l], off = cam.x * L.f * m, tile = L.per * m, first = Math.floor(off / tile) - 1, t, sx, gy;
      if (L.pyr) for (t = first; t < first + bw / tile + 3; t++) {
        sx = Math.round(t * tile - off + hash(t) * tile * 0.5); gy = dune(L, l, sx, off) + 2;
        var ph = Math.round(bh * (0.22 + hash(t + 3) * 0.12));
        for (var r = 0; r < ph; r++) {
          var half = Math.round(ph * 1.05 * r / ph);
          bgx.fillStyle = L.shade; bgx.fillRect(sx - half, gy - ph + r, half + 1, 1);
          bgx.fillStyle = L.col; bgx.fillRect(sx + 1, gy - ph + r, half, 1);
        }
      }
      bgx.fillStyle = L.col;
      for (var x = 0; x < bw; x++) { var y = dune(L, l, x, off); bgx.fillRect(x, y, 1, bh - y); }
      if (L.cac) for (t = first; t < first + bw / tile + 3; t++) {
        if (hash(t * 7 + l) < 0.4) continue;
        sx = Math.round(t * tile - off + hash(t + l * 31) * tile * 0.6); gy = dune(L, l, sx, off) + 2;
        var ch = Math.round(m * L.cac * (0.8 + hash(t * 3) * 0.4)), cw = Math.max(2, Math.round(ch / 5));
        bgx.fillRect(sx, gy - ch, cw, ch);
        bgx.fillRect(sx - cw * 2, gy - Math.round(ch * 0.55), cw * 2, cw); bgx.fillRect(sx - cw * 2, gy - Math.round(ch * 0.85), cw, Math.round(ch * 0.3));
        bgx.fillRect(sx + cw, gy - Math.round(ch * 0.4), cw * 2, cw); bgx.fillRect(sx + cw * 2, gy - Math.round(ch * 0.72), cw, Math.round(ch * 0.32));
      }
    }
    // the ground: a band of waves
    var gyp = bh - Math.max(3, Math.round(0.9 * m)), wv = Math.max(4, Math.round(1.1 * m)), wo = Math.round((cam.x * m) % wv);
    bgx.fillStyle = '#5c7698'; bgx.fillRect(0, gyp + 2, bw, bh - gyp);
    bgx.fillStyle = '#425b7c';
    for (var x2 = -wo - wv; x2 < bw + wv; x2 += wv) for (var yy = 0; yy < wv / 2; yy++) {
      var half2 = Math.round(Math.sqrt(Math.max(0, (wv / 2) * (wv / 2) - (wv / 2 - yy) * (wv / 2 - yy))));
      bgx.fillRect(x2 + wv / 2 - half2, gyp + yy, half2 * 2, 1);
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(bg, 0, 0, bw, bh, 0, 0, W, Hh);
    ctx.imageSmoothingEnabled = true;
  }

  function line(p, q) { ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); }
  function drawWorld(t) {
    var sc = scale(), vw = W / sc, x0 = cam.x - 2, x1 = cam.x + vw + 2, i, s, p, q;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // jelly pads
    for (i = 0; i < segs.length; i++) {
      s = segs[i]; if (s.t !== 'jelly' || s.b < x0 || s.a > x1) continue;
      p = toScreen(s.x1, s.y1); q = toScreen(s.x2, s.y2);
      ctx.strokeStyle = '#b8486f'; ctx.lineWidth = 0.62 * sc; ctx.beginPath(); line([p[0], p[1] + 0.12 * sc], [q[0], q[1] + 0.12 * sc]); ctx.stroke();
      ctx.strokeStyle = '#f59bc0'; ctx.lineWidth = 0.5 * sc; ctx.beginPath(); line(p, q); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 0.1 * sc; ctx.beginPath(); line([p[0] + 0.3 * sc, p[1] - 0.1 * sc], [q[0] - 0.5 * sc, q[1] - 0.1 * sc]); ctx.stroke();
    }
    // track lines (ink)
    ctx.strokeStyle = '#141414'; ctx.lineWidth = LINE_R * 2 * sc; ctx.beginPath();
    for (i = 0; i < segs.length; i++) {
      s = segs[i]; if (s.t !== 'g' || s.b < x0 || s.a > x1) continue;
      line(toScreen(s.x1, s.y1), toScreen(s.x2, s.y2));
    }
    ctx.stroke();
    // crates
    for (i = 0; i < crates.length; i++) {
      var cr = crates[i]; if (cr.x < x0 || cr.x > x1) continue;
      p = toScreen(cr.x - cr.s / 2, cr.y + cr.s);
      if (ready(img.crate)) ctx.drawImage(img.crate, p[0], p[1], cr.s * sc, cr.s * sc);
      else { ctx.fillStyle = '#3b3029'; ctx.fillRect(p[0], p[1], cr.s * sc, cr.s * sc); }
    }
    // the first gap: dashed guide with dots, as in the tutorial
    if (firstGap && !firstGap.done) {
      p = toScreen(firstGap.x1, firstGap.y1); q = toScreen(firstGap.x2, firstGap.y2);
      ctx.save(); ctx.setLineDash([0.4 * sc, 0.4 * sc]); ctx.lineDashOffset = -t * 1.2 * sc;
      ctx.strokeStyle = 'rgba(61,139,224,.6)'; ctx.lineWidth = 0.12 * sc; ctx.beginPath(); line(p, q); ctx.stroke(); ctx.restore();
      var pulse = 1 + 0.15 * Math.sin(t * 5); ctx.fillStyle = '#3d8be0';
      [p, q].forEach(function (pt) { ctx.beginPath(); ctx.arc(pt[0], pt[1], 0.26 * sc * pulse, 0, 7); ctx.fill(); });
      if (state === 'ready' && ready(img.hand)) {
        var u = (t * 0.6) % 1, e = u < 0.75 ? u / 0.75 : 1, hx = p[0] + (q[0] - p[0]) * e, hy = p[1] + (q[1] - p[1]) * e;
        if (u < 0.75) { ctx.strokeStyle = 'rgba(20,20,20,.55)'; ctx.lineWidth = 0.3 * sc; ctx.beginPath(); line(p, [hx, hy]); ctx.stroke(); }
        var hw = 1.5 * sc, hh = hw * 230 / 159;
        ctx.save(); ctx.globalAlpha = u < 0.85 ? 1 : (1 - u) / 0.15; ctx.filter = 'brightness(0)';
        ctx.drawImage(img.hand, hx - hw * 0.3, hy - 0.1 * sc, hw, hh); ctx.restore();
      }
    }
    // player lines: smooth strokes in the neon line colour
    for (i = 0; i < strokes.length; i++) {
      var st = strokes[i], pts = st.p; if (pts.length < 2) continue;
      var a = toScreen(pts[0][0], pts[0][1]), z = toScreen(pts[pts.length - 1][0], pts[pts.length - 1][1]);
      if (Math.max(a[0], z[0]) < -50 || Math.min(a[0], z[0]) > W + 50) continue;
      var gr = ctx.createLinearGradient(a[0], a[1], z[0] + 1, z[1]);
      gr.addColorStop(0, '#36cff4'); gr.addColorStop(0.5, '#8d7cf0'); gr.addColorStop(1, '#ef3fd0');
      ctx.strokeStyle = gr; ctx.lineWidth = LINE_R * 2 * sc;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]);
      for (var j = 1; j < pts.length - 1; j++) {
        var m1 = toScreen(pts[j][0], pts[j][1]), m2 = toScreen((pts[j][0] + pts[j + 1][0]) / 2, (pts[j][1] + pts[j + 1][1]) / 2);
        ctx.quadraticCurveTo(m1[0], m1[1], m2[0], m2[1]);
      }
      ctx.lineTo(z[0], z[1]); ctx.stroke();
    }
    // coins and fuel cans
    for (i = 0; i < coins.length; i++) {
      var c = coins[i]; if (c.got || c.x < x0 || c.x > x1) continue;
      p = toScreen(c.x, c.y); var cs = 0.62 * sc, sq = Math.max(0.15, Math.abs(Math.cos(t * 3 + c.x * 0.4)));
      if (ready(img.coin)) ctx.drawImage(img.coin, p[0] - cs * sq / 2, p[1] - cs / 2, cs * sq, cs);
    }
    for (i = 0; i < cans.length; i++) {
      var k = cans[i]; if (k.got || k.x < x0 || k.x > x1) continue;
      p = toScreen(k.x, k.y + Math.sin(t * 3 + k.x) * 0.12); var kh = 0.95 * sc, kw = kh * 85 / 96;
      if (ready(img.can)) ctx.drawImage(img.can, p[0] - kw / 2, p[1] - kh / 2, kw, kh);
    }
  }

  function drawCar() {
    var sc = scale(), i;
    // trail
    if (trail.length > 2) {
      ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineCap = 'round';
      for (i = 1; i < trail.length; i++) {
        var a = toScreen(trail[i - 1][0], trail[i - 1][1]), b = toScreen(trail[i][0], trail[i][1]);
        ctx.lineWidth = 0.16 * sc * i / trail.length; ctx.beginPath(); line(a, b); ctx.stroke();
      }
    }
    // wheels
    for (i = 0; i < 2; i++) {
      var w = wheels[i], p = toScreen(w.x, w.y), r = 0.4275 * sc; // the game's tyre: 90 px at 100 px/m, scale 0.95
      ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(-w.spin);
      if (ready(img.wheel)) ctx.drawImage(img.wheel, -r, -r, 2 * r, 2 * r);
      else { ctx.fillStyle = '#333'; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill(); }
      ctx.restore();
    }
    // chassis (sprite 2.56 x 1.29 m, centred at (0.033, -0.259) in the body)
    var bp = toScreen(body.x, body.y);
    ctx.save(); ctx.translate(bp[0], bp[1]); ctx.rotate(-body.a);
    if (ready(img.car)) ctx.drawImage(img.car, (0.033 - 1.28) * sc, (0.259 - 0.645) * sc, 2.56 * sc, 1.29 * sc);
    ctx.restore();
  }

  function render(t) {
    drawBackground();
    drawWorld(t);
    drawCar();
  }

  // ---------- loop (only while on screen) ----------
  var visible = false, raf = 0, last = 0;
  var schedule = function (cb) { return requestAnimationFrame(cb); };
  function frame(now) {
    raf = 0;
    var dt = Math.min(1 / 30, (now - last) / 1000 || 0); last = now;
    update(dt); render(now / 1000);
    if (visible && !document.hidden) raf = schedule(frame);
  }
  function wake() { if (!raf && visible && !document.hidden) { last = performance.now(); raf = schedule(frame); } }

  resize(); reset(); render(0);
  if (el.navCoins) el.navCoins.textContent = totalCoins;
  var be = $('best-endless'); if (be && best) be.textContent = best + 'm';
  if ('ResizeObserver' in window) new ResizeObserver(function () { resize(); if (!raf) render(performance.now() / 1000); }).observe(stage);
  else window.addEventListener('resize', resize);
  if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { visible = es[0].isIntersecting; wake(); }).observe(canvas);
  else { visible = true; wake(); }
  document.addEventListener('visibilitychange', wake);
})();
