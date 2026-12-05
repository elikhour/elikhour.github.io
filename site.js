/* Line Racer site: shop tabs, levels grid, garage, video, and the road the buggy drives down the page. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- shop-style tabs ----
  var tabs = [].slice.call(document.querySelectorAll('.stabs [role=tab]'));
  function pick(t, focus) {
    tabs.forEach(function (b) {
      var on = b === t; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1;
      $(b.getAttribute('aria-controls')).hidden = !on;
    });
    if (focus) t.focus();
  }
  tabs.forEach(function (b, i) {
    b.tabIndex = i ? -1 : 0;
    b.addEventListener('click', function () { pick(b); });
    b.addEventListener('keydown', function (e) {
      var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { e.preventDefault(); pick(tabs[(i + d + tabs.length) % tabs.length], true); }
    });
  });

  // ---- levels grid, like the game's Levels screen ----
  var grid = $('lvgrid');
  if (grid) {
    var html = '<div class="t tut">Tutorial</div>';
    for (var n = 1; n <= 36; n++) {
      if (n === 1) html += '<div class="t">1<i><span style="color:#d5d9df">★★★</span></i></div>';
      else html += '<div class="t lock" aria-hidden="true">' + n + '</div>';
    }
    grid.innerHTML = html;
  }

  // ---- garage carousel ----
  // Each car as its prefab builds it (metres, y up): body sprite 2.56 m wide, h tall, centred at
  // (0.033, -0.259); both tyres the game's monster-truck-90 (0.9 m at scale 1) at wx, wy, scale s,
  // drawn behind the body.
  var cars = [
    { n: 'Buggy', ch: 'buggy', h: 1.29, wx: [-0.88, 1.0], wy: -0.94, s: 0.95 },
    { n: 'Monster Car', ch: 'monster-car', h: 1.19, wx: [-0.721, 1.0], wy: -1.05, s: 1 },
    { n: 'Jungle Taxi', ch: 'jungle-taxi', h: 1.17, wx: [-0.59, 0.965], wy: -1.06, s: 0.95 },
    { n: 'Car', ch: 'normal-car', h: 1.19, wx: [-0.849, 0.911], wy: -1.0, s: 0.9 }
  ];
  var ci = 0, paint = 'none', car = $('carousel');
  function carHtml(c, main) {
    var r = 0.45 * c.s, bx = 0.033, by = -0.259;
    var x0 = Math.min(bx - 1.28, c.wx[0] - r), x1 = Math.max(bx + 1.28, c.wx[1] + r);
    var y1 = by + c.h / 2, y0 = Math.min(by - c.h / 2, c.wy - r), W = x1 - x0, H = y1 - y0;
    function box(x, y, w, h) { // centre x, y; size w, h (metres) -> % of the car's box
      return 'left:' + ((x - w / 2 - x0) / W * 100) + '%;top:' + ((y1 - y - h / 2) / H * 100) + '%;width:' + (w / W * 100) + '%;height:' + (h / H * 100) + '%';
    }
    var tyre = function (x, k) { return '<img class="w ' + k + '" src="/assets/game/monster-truck-90.png" width="90" height="90" alt="" style="' + box(x, c.wy, 2 * r, 2 * r) + '">'; };
    return '<div class="car" style="aspect-ratio:' + W + '/' + H + '">' + tyre(c.wx[0], 'b') + tyre(c.wx[1], 'f') +
      '<img class="ch" src="/assets/cars/' + c.ch + '.png" width="256" height="' + Math.round(c.h * 100) + '" alt="' + (main ? c.n : '') + '" style="' + box(bx, by, 2.56, c.h) + (main ? ';filter:' + paint : '') + '"></div>';
  }
  function drawCars(spin) {
    if (!car) return;
    var p = cars[(ci + cars.length - 1) % cars.length], m = cars[ci], x = cars[(ci + 1) % cars.length];
    car.innerHTML = '<div class="ccard side" data-d="-1" aria-hidden="true">' + carHtml(p) + '</div>' +
      '<div class="ccard main' + (spin ? ' spin' : '') + '">' + carHtml(m, 1) + '</div>' +
      '<div class="ccard side" data-d="1" aria-hidden="true">' + carHtml(x) + '</div>';
    $('carname').textContent = m.n;
  }
  function go(d) { ci = (ci + d + cars.length) % cars.length; drawCars(true); }
  if (car) {
    drawCars();
    car.addEventListener('click', function (e) { var s = e.target.closest('.side'); if (s) go(+s.dataset.d); else { var mm = car.querySelector('.main'); mm.classList.remove('spin'); void mm.offsetWidth; mm.classList.add('spin'); } });
    $('prev').addEventListener('click', function () { go(-1); });
    $('next').addEventListener('click', function () { go(1); });
    var sx = null;
    car.addEventListener('pointerdown', function (e) { sx = e.clientX; });
    car.addEventListener('pointerup', function (e) { if (sx !== null && Math.abs(e.clientX - sx) > 40) go(e.clientX < sx ? 1 : -1); sx = null; });
    [].forEach.call(document.querySelectorAll('.paints button'), function (b) {
      b.addEventListener('click', function () {
        paint = b.dataset.f;
        [].forEach.call(document.querySelectorAll('.paints button'), function (o) { o.setAttribute('aria-pressed', o === b); });
        $('paintname').textContent = b.dataset.n;
        var img = car.querySelector('.main .ch'); if (img) img.style.filter = paint;
      });
    });
  }

  // ---- video: YouTube loads only on click ----
  var yt = $('yt');
  if (yt) {
    var id = yt.dataset.id;
    yt.style.backgroundImage = 'url(https://i.ytimg.com/vi/' + id + '/hqdefault.jpg)';
    yt.addEventListener('click', function () {
      var d = document.createElement('div'); d.className = 'yt';
      var f = document.createElement('iframe');
      f.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0';
      f.title = 'Line Racer gameplay video'; f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'; f.allowFullscreen = true;
      d.appendChild(f); yt.replaceWith(d);
    }, { once: true });
  }

  // ---- the road: a line drawn down the page, the buggy drives it as you scroll ----
  var run = $('run'), svg = $('road');
  if (!run || !svg) return;
  var ghost = $('road-ghost'), drawn = $('road-drawn'), carG = $('road-car'), coinsG = $('road-coins');
  var wheelsImg = carG.querySelectorAll('.rw');
  var samples = [], total = 0, roadCoins = [], on = false, ticking = false;
  var NS = 'http://www.w3.org/2000/svg';

  function build() {
    on = window.innerWidth >= 1100;
    svg.style.display = on ? '' : 'none';
    if (!on) return;
    var rr = run.getBoundingClientRect(), W = rr.width, Ht = run.offsetHeight, top0 = rr.top + scrollY;
    svg.setAttribute('width', W); svg.setAttribute('height', Ht); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + Ht);
    var wrap = run.querySelector('.wrap').getBoundingClientRect();
    var left = wrap.left - rr.left + 18 + 95, right = wrap.right - rr.left - 18 - 95;
    var blocks = [].slice.call(run.querySelectorAll('.blk'));
    var d = '', x = W / 2, y = 6, legW = 150, drop = 78, pts = [[x, y]];
    blocks.forEach(function (b, i) {
      var p = b.querySelector('.panel').getBoundingClientRect();
      var pt = p.top + scrollY - top0, pb = p.bottom + scrollY - top0;
      var g = i % 2 === 0 ? right : left;           // the panel's free side
      // cross over to this gutter in the gap above the panel
      pts.push([g - (i % 2 === 0 ? -legW / 2 : legW / 2) * 0, pt + 10]);
      // switchbacks down the gutter
      var dir = 1, yy = pt + 10, xx = g;
      while (yy + drop < pb - 20) { xx = g + dir * legW / 2; yy += drop; pts.push([xx, yy]); dir = -dir; }
      pts.push([g, pb + 10]);
    });
    pts.push([W / 2, Ht - 10]);
    // smooth corners
    d = 'M' + pts[0][0] + ' ' + pts[0][1];
    for (var i = 1; i < pts.length - 1; i++) {
      var a = pts[i], nx = pts[i + 1];
      d += ' Q' + a[0] + ' ' + a[1] + ' ' + ((a[0] + nx[0]) / 2) + ' ' + ((a[1] + nx[1]) / 2);
    }
    d += ' L' + pts[pts.length - 1][0] + ' ' + pts[pts.length - 1][1];
    ghost.setAttribute('d', d); drawn.setAttribute('d', d);
    total = drawn.getTotalLength();
    samples = [];
    for (var L = 0; L <= total; L += 6) { var q = drawn.getPointAtLength(L); samples.push([L, q.x, q.y]); }
    drawn.style.strokeDasharray = total + ' ' + total;
    // coins along the road
    coinsG.innerHTML = ''; roadCoins = [];
    for (var c = 400; c < total - 200; c += 520) {
      for (var k = 0; k < 3; k++) {
        var cl = c + k * 34, cp = drawn.getPointAtLength(cl);
        var im = document.createElementNS(NS, 'image');
        im.setAttribute('href', '/assets/game/coin.png'); im.setAttribute('width', 20); im.setAttribute('height', 20);
        im.setAttribute('x', cp.x - 10); im.setAttribute('y', cp.y - 42); im.setAttribute('class', 'rc');
        coinsG.appendChild(im); roadCoins.push({ l: cl, el: im, got: false });
      }
    }
    if (reduce) { drawn.style.strokeDashoffset = 0; carG.style.display = 'none'; return; }
    place();
  }

  function lenAtY(y) {
    var lo = 0, hi = samples.length - 1;
    if (!samples.length) return 0;
    if (y <= samples[0][2]) return 0;
    // the road only goes down, so search by height
    while (lo < hi) { var mid = (lo + hi) >> 1; if (samples[mid][2] < y) lo = mid + 1; else hi = mid; }
    return samples[lo][0];
  }
  var lastL = 0, navCoins = $('nav-coins');
  function place() {
    ticking = false;
    if (!on || !samples.length) return;
    var rr = run.getBoundingClientRect(), y = innerHeight * 0.55 - rr.top;
    var L = Math.max(0, Math.min(total, lenAtY(y)));
    drawn.style.strokeDashoffset = Math.max(0, total - L - 60);
    var p = drawn.getPointAtLength(L), p2 = drawn.getPointAtLength(Math.min(total, L + 2));
    var dx = p2.x - p.x, dy = p2.y - p.y, dir = dx < -0.01 ? -1 : 1;
    var ang = Math.atan2(dy * dir, Math.abs(dx) || 0.001) * 180 / Math.PI;
    if (Math.abs(ang) > 32) ang = Math.sign(ang) * 32;
    carG.setAttribute('transform', 'translate(' + p.x + ' ' + p.y + ') scale(' + dir + ' 1) rotate(' + ang + ') translate(0 -3)');
    var spin = (L / 16.03) * 180 / Math.PI; // rolls without slipping
    wheelsImg[0].setAttribute('transform', 'rotate(' + spin + ' -33 -16.03)');
    wheelsImg[1].setAttribute('transform', 'rotate(' + spin + ' 37.5 -16.03)');
    carG.style.opacity = L <= 0 || L >= total ? 0 : 1;
    roadCoins.forEach(function (c) {
      if (!c.got && L >= c.l) { c.got = true; c.el.classList.add('got'); if (navCoins) navCoins.textContent = (+navCoins.textContent || 0) + 1; }
      else if (c.got && L < c.l - 300) { c.got = false; c.el.classList.remove('got'); }
    });
    lastL = L;
  }
  function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(place); } }
  addEventListener('scroll', onScroll, { passive: true });
  var rt; addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(build, 150); });
  if (document.readyState === 'complete') build(); else addEventListener('load', build);
  // images and tabs change heights: rebuild when the run's size changes
  if ('ResizeObserver' in window) { var lastH = 0; new ResizeObserver(function () { var h = run.offsetHeight; if (Math.abs(h - lastH) > 4) { lastH = h; clearTimeout(rt); rt = setTimeout(build, 120); } }).observe(run); }
})();
