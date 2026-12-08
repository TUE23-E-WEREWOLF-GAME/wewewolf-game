/* 3D 墓園場景與立體人物。對外只有 Scene3D 這個介面。 */
(function (root) {
  'use strict';
  const { hex, G, Node, Renderer } = root.Engine3D;

  const S3 = { ok: false };
  let R, box, tagsEl, world, cam, camTarget, figs = [], env, mood, moodCur, moodTgt, desc = { shot: 'wide' }, ptr = 0;
  let moonN, moonGlow = [], groundN, mists = [], lanterns = [], last = 0;
  let running = false, raf = 0, visible = true, dprCap = 2, fail = 0, slow = 0, perfN = 0, perfSum = 0;
  const mistCol = [1, 1, 1];
  const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp01 = x => Math.max(0, Math.min(1, x));

  // ───────── 情境色調 ─────────
  const MOODS = {
    night: { fog: '#0b1424', fogD: 0.048, amb: [0.2, 0.25, 0.38], lc: [0.5, 0.62, 0.95], rim: [0.28, 0.46, 0.85], ground: '#1d3026', moon: '#d6e4ff', glow: '#6f93e0' },
    day: { fog: '#46312b', fogD: 0.044, amb: [0.4, 0.29, 0.23], lc: [1.0, 0.72, 0.45], rim: [1.0, 0.6, 0.3], ground: '#34301f', moon: '#ffc27a', glow: '#ff9a4a' },
    blood: { fog: '#2b0d12', fogD: 0.052, amb: [0.32, 0.15, 0.17], lc: [0.95, 0.36, 0.33], rim: [0.95, 0.28, 0.22], ground: '#2b1a1e', moon: '#ff8c7a', glow: '#ff4a3a' },
    gold: { fog: '#3b301b', fogD: 0.044, amb: [0.44, 0.35, 0.21], lc: [1.0, 0.86, 0.52], rim: [1.0, 0.8, 0.4], ground: '#333219', moon: '#fff0b0', glow: '#ffd060' }
  };
  const packMood = m => ({
    fog: hex(m.fog), fogD: [m.fogD], amb: m.amb.slice(), lc: m.lc.slice(), rim: m.rim.slice(),
    ground: hex(m.ground), moon: hex(m.moon), glow: hex(m.glow)
  });
  const MOOD = {}; Object.keys(MOODS).forEach(k => { MOOD[k] = packMood(MOODS[k]); });
  const copyMood = m => { const o = {}; for (const k in m) o[k] = m[k].slice(); return o; };
  function lerpMood(a, b, k) { for (const key in a) for (let i = 0; i < a[key].length; i++) a[key][i] += (b[key][i] - a[key][i]) * k; }

  const RING_COL = { gold: [1, 0.78, 0.35], red: [1, 0.25, 0.2], green: [0.4, 1, 0.55], violet: [0.72, 0.45, 1] };
  const ROLE_COL = { '狼人': [0.4, 0.7, 1], '女巫': [0.7, 0.5, 1], '平民': [1, 0.85, 0.5] };

  // ───────── 建構小幫手 ─────────
  const SPH = () => G.sphere(), BOX = () => G.box();
  function P(parent, geom, col, p, s, o) {
    const n = new Node(geom);
    n.color = hex(col);
    if (p) n.p = p;
    if (s) n.s = s;
    n.outline = 0.02;
    if (o) Object.assign(n, o);
    parent.add(n);
    return n;
  }
  function grp(parent, p) { const n = new Node(); if (p) n.p = p; parent.add(n); return n; }

  const SKIN = '#e2d9e3';
  function face(head, eyeCol, es, glow) {
    [-1, 1].forEach(sx => {
      P(head, SPH(), eyeCol, [sx * 0.18, -0.02, 0.462], [es[0], es[1], 0.045], { outline: 0, emis: glow || [0, 0, 0] });
      P(head, SPH(), '#e8a9bb', [sx * 0.29, -0.14, 0.385], [0.095, 0.055, 0.035], { outline: 0 });
    });
  }

  // ───────── 人物 ─────────
  // 未揭曉：披著斗篷的黑影人偶，胸前有牌背上的金色星芒
  function buildUnknown() {
    const g = new Node(), ex = {};
    P(g, G.cyl(0, 0.62, 1.05), '#262a38', [0, 0.52, 0]);
    P(g, G.cyl(0.64, 0.66, 0.07), '#7a6128', [0, 0.05, 0]);
    P(g, SPH(), '#262a38', [0, 1.02, 0], [0.38, 0.26, 0.32]);
    const head = ex.head = grp(g, [0, 1.5, 0]);
    P(head, SPH(), '#171821', [0, 0, 0], [0.5, 0.5, 0.5]);
    P(head, SPH(), '#2a2e3d', [0, 0.04, -0.1], [0.56, 0.55, 0.55]);
    P(head, G.cyl(0, 0.3, 0.55), '#2a2e3d', [0, 0.56, -0.24], null, { r: [-0.55, 0, 0] });
    [-1, 1].forEach(sx => P(head, SPH(), '#ffffff', [sx * 0.17, 0.0, 0.475], [0.06, 0.085, 0.04], { outline: 0, emis: hex('#aab8ff'), unlit: 1 }));
    const gold = [1, 0.8, 0.35];
    const s1 = P(g, BOX(), '#ffd479', [0, 0.78, 0.2], [0.04, 0.36, 0.04], { outline: 0, unlit: 1 });
    const s2 = P(g, BOX(), '#ffd479', [0, 0.78, 0.2], [0.36, 0.04, 0.04], { outline: 0, unlit: 1 });
    s1.color = s2.color = gold;
    return { g, ex };
  }

  function buildWolf() {
    const g = new Node(), ex = {};
    P(g, G.cyl(0, 0.6, 1.05), '#202733', [0, 0.52, 0]);
    P(g, G.cyl(0.2, 0.52, 0.5), '#2a3646', [0, 0.98, 0]);
    P(g, SPH(), '#33505a', [0, 1.12, 0.3], [0.2, 0.08, 0.06]);
    ex.tail = grp(g, [0.15, 0.4, -0.5]);
    P(ex.tail, SPH(), '#8a5a30', [0.18, 0.05, -0.28], [0.2, 0.2, 0.55], { r: [0, 0.35, 0] });
    P(ex.tail, SPH(), '#d9b78a', [0.3, 0.08, -0.7], [0.14, 0.14, 0.2], { r: [0, 0.35, 0] });
    const head = ex.head = grp(g, [0, 1.5, 0]);
    P(head, SPH(), SKIN, [0, 0, 0], [0.5, 0.5, 0.5]);
    P(head, SPH(), '#12151f', [0, 0.06, -0.1], [0.54, 0.54, 0.54]);
    P(head, SPH(), '#12151f', [0, 0.3, 0.2], [0.52, 0.27, 0.3]);
    P(head, SPH(), '#12151f', [-0.3, 0.08, 0.3], [0.2, 0.34, 0.17]);
    [-1, 1].forEach(sx => {
      P(head, SPH(), '#12151f', [sx * 0.47, -0.3, 0], [0.15, 0.6, 0.17]);
      P(head, G.cyl(0, 0.17, 0.42), '#12151f', [sx * 0.3, 0.6, -0.03], null, { r: [0, 0, -sx * 0.4] });
      P(head, G.cyl(0, 0.09, 0.26), '#b87a7a', [sx * 0.3, 0.58, 0.04], null, { r: [0, 0, -sx * 0.4], outline: 0 });
    });
    P(head, SPH(), '#12151f', [0, -0.35, -0.36], [0.46, 0.7, 0.2]);
    face(head, '#0f1119', [0.062, 0.09], hex('#04100f'));
    return { g, ex };
  }

  function buildWitch() {
    const g = new Node(), ex = {};
    P(g, G.cyl(0, 0.66, 1.05), '#25202f', [0, 0.52, 0]);
    P(g, G.cyl(0.68, 0.7, 0.06), '#6a46a6', [0, 0.04, 0]);
    P(g, G.cyl(0.18, 0.5, 0.45), '#2d2740', [0, 0.98, 0]);
    P(g, BOX(), '#6a46a6', [0, 1.1, 0.32], [0.22, 0.09, 0.05]);
    P(g, SPH(), '#8b63d0', [0, 1.1, 0.35], [0.06, 0.06, 0.05], { outline: 0 });
    // 手臂與碗
    [-1, 1].forEach(sx => {
      P(g, G.cyl(0.11, 0.16, 0.5), '#25202f', [sx * 0.4, 0.78, 0.33], null, { r: [1.15, 0, sx * 0.25] });
      P(g, SPH(), SKIN, [sx * 0.25, 0.64, 0.6], [0.11, 0.11, 0.11]);
    });
    P(g, G.cyl(0.36, 0.2, 0.24), '#aab0bd', [0, 0.6, 0.62]);
    P(g, SPH(), '#f3f1f8', [0, 0.72, 0.62], [0.33, 0.07, 0.33], { outline: 0 });
    ex.spoon = P(g, G.cyl(0.02, 0.02, 0.5), '#cfd3dc', [0.1, 0.9, 0.62], null, { r: [0, 0, 0.5], outline: 0.01 });
    const head = ex.head = grp(g, [0, 1.5, 0]);
    P(head, SPH(), SKIN, [0, 0, 0], [0.5, 0.5, 0.5]);
    P(head, SPH(), '#aeadd0', [0, 0.06, -0.1], [0.54, 0.54, 0.54]);
    P(head, SPH(), '#aeadd0', [0, 0.3, 0.2], [0.52, 0.27, 0.3]);
    [-1, 1].forEach(sx => {
      P(head, SPH(), '#aeadd0', [sx * 0.5, -0.3, 0], [0.17, 0.36, 0.17]);
      P(head, SPH(), '#6a46a6', [sx * 0.46, -0.02, 0.04], [0.1, 0.07, 0.08], { outline: 0 });
    });
    face(head, '#5a3fa0', [0.07, 0.1], hex('#2a1a55'));
    // 帽子
    const hat = ex.hat = grp(head, [0, 0.4, -0.04]);
    P(hat, G.cyl(0.95, 0.95, 0.06), '#1b1726', [0, 0, 0], null, { r: [-0.08, 0, 0] });
    P(hat, G.cyl(0.78, 0.8, 0.03), '#5a3f96', [0, -0.04, 0], null, { outline: 0, r: [-0.08, 0, 0] });
    P(hat, G.cyl(0.05, 0.5, 0.85), '#241f33', [0, 0.45, -0.1], null, { r: [-0.2, 0, 0] });
    P(hat, G.cyl(0.0, 0.14, 0.36), '#241f33', [0, 0.98, -0.34], null, { r: [-0.9, 0, 0] });
    P(hat, G.cyl(0.52, 0.56, 0.15), '#6a46a6', [0, 0.1, -0.03], null, { r: [-0.1, 0, 0], outline: 0.015 });
    P(hat, SPH(), '#f1eef8', [0.28, 0.12, 0.42], [0.1, 0.09, 0.08], { outline: 0.012 });
    return { g, ex };
  }

  function buildVillager() {
    const g = new Node(), ex = {};
    const navy = '#33447a', white = '#ece9f1';
    [-1, 1].forEach(sx => P(g, SPH(), '#1b1c24', [sx * 0.17, 0.07, 0.1], [0.17, 0.1, 0.26]));
    P(g, G.cyl(0.44, 0.5, 0.5), navy, [0, 0.3, 0]);
    P(g, G.cyl(0.4, 0.44, 0.62), white, [0, 0.82, 0]);
    P(g, BOX(), navy, [0, 0.72, 0.4], [0.5, 0.5, 0.08]);
    P(g, BOX(), '#27355f', [0, 0.66, 0.45], [0.22, 0.14, 0.02], { outline: 0.01 });
    [-1, 1].forEach(sx => {
      P(g, BOX(), navy, [sx * 0.2, 1.05, 0.34], [0.07, 0.5, 0.06], { r: [-0.15, 0, 0], outline: 0.01 });
      P(g, SPH(), '#e1b24e', [sx * 0.2, 0.95, 0.46], [0.045, 0.045, 0.03], { outline: 0 });
      ex[sx < 0 ? 'armL' : 'armR'] = P(g, G.cyl(0.13, 0.17, 0.55), white, [sx * 0.52, 0.88, 0.0], null, { r: [0, 0, sx * 0.3] });
      P(g, SPH(), '#f4eff5', [sx * 0.64, 0.6, 0.05], [0.15, 0.15, 0.15]);
    });
    const head = ex.head = grp(g, [0, 1.42, 0]);
    P(head, SPH(), '#efe9f1', [0, 0, 0], [0.5, 0.5, 0.5]);
    P(head, SPH(), '#1b2349', [0, 0.06, -0.08], [0.54, 0.54, 0.54]);
    P(head, SPH(), '#1b2349', [0, 0.33, 0.2], [0.34, 0.22, 0.3]);
    P(head, SPH(), '#1b2349', [-0.3, 0.28, 0.2], [0.2, 0.2, 0.18]);
    P(head, SPH(), '#1b2349', [0.3, 0.26, 0.2], [0.2, 0.2, 0.18]);
    [-1, 1].forEach(sx => P(head, SPH(), '#1b2349', [sx * 0.47, -0.08, 0], [0.13, 0.3, 0.2]));
    P(head, G.cyl(0, 0.05, 0.34), '#1b2349', [0.06, 0.64, 0], null, { r: [0, 0, -0.35], outline: 0.012 });
    [-1, 1].forEach(sx => {
      P(head, SPH(), '#20222c', [sx * 0.18, -0.03, 0.455], [0.1, 0.135, 0.05], { outline: 0 });
      P(head, SPH(), '#ffffff', [sx * 0.15, 0.01, 0.5], [0.03, 0.03, 0.02], { outline: 0, unlit: 1 });
      P(head, SPH(), '#e8a9bb', [sx * 0.29, -0.15, 0.385], [0.095, 0.055, 0.035], { outline: 0 });
    });
    return { g, ex };
  }

  const BUILDERS = { '狼人': buildWolf, '女巫': buildWitch, '平民': buildVillager };
  const POS = [[-2.7, 0, 0.55], [-0.95, 0, -0.1], [0.95, 0, -0.1], [2.7, 0, 0.55]];

  function buildFigure(i, role) {
    const f = { i, role: role || '平民', alive: true, deadT: 0, revealed: false, popT: 1, popDelay: 0, flash: 0, burst: 0, ph: i * 1.7,
      hl: { col: [1, 1, 1], amt: 0, tgtAmt: 0, tgtCol: [1, 1, 1] }, name: '' };
    const rt = f.root = new Node();
    rt.p = POS[i].slice(); rt.r = [0, -POS[i][0] * 0.07, 0];
    P(rt, G.disc(), '#000000', [0, 0.02, 0], [0.82, 1, 0.82], { alpha: 0.5, unlit: 1, outline: 0 });
    const rig = f.rig = grp(rt);
    const u = buildUnknown(), r = (BUILDERS[f.role] || buildVillager)();
    f.unk = u; f.real = r;
    rig.add(u.g); rig.add(r.g);
    r.g.vis = false;
    f.ring = P(rt, G.ring(0.72), '#ffffff', [0, 0.04, 0], [1.2, 1, 1.2], { glow: 1, unlit: 2, outline: 0, alpha: 0 });
    f.beam = P(rt, G.cyl(0.52, 0.62, 3.4), '#ffffff', [0, 1.7, 0], null, { glow: 1, unlit: 2, outline: 0, alpha: 0 });
    f.burstN = P(rt, G.ring(0.8), '#ffffff', [0, 0.06, 0], [1, 1, 1], { glow: 1, unlit: 2, outline: 0, alpha: 0 });
    const c = f.cross = grp(rt, [0, 0, -0.95]);
    P(c, BOX(), '#6b6f7d', [0, 0.5, 0], [0.13, 1.0, 0.11]);
    P(c, BOX(), '#6b6f7d', [0, 0.72, 0], [0.5, 0.13, 0.11]);
    c.vis = false;
    f.side = i % 2 ? 1 : -1;
    return f;
  }

  // ───────── 場景 ─────────
  function buildWorld() {
    world = new Node();
    groundN = P(world, G.disc(48), '#1d3026', [0, 0, 0], [20, 1, 20], { ground: 1, outline: 0 });
    // 遠山
    [[-13, -0.8, -17, 14, 3.4, 5], [11, -0.6, -19, 15, 3.0, 5], [0, -1.2, -24, 26, 4.5, 6]].forEach(h =>
      P(world, SPH(), '#0f1622', [h[0], h[1], h[2]], [h[3], h[4], h[5]], { outline: 0 }));
    // 月亮與光暈
    moonN = P(world, SPH(), '#ffffff', [-5.2, 6.6, -17], [1.15, 1.15, 1.15], { unlit: 2, outline: 0 });
    [1.9, 3.0, 4.6].forEach((s, i) => moonGlow.push(P(world, SPH(), '#ffffff', [-5.2, 6.6, -17.5], [s, s, s], { unlit: 2, glow: 1, outline: 0, alpha: [0.14, 0.08, 0.045][i] })));
    // 墓碑
    const stone = '#575d6d', dark = '#3a3f4c';
    const tomb = (x, z, ry, tilt, sc) => {
      const g = grp(world, [x, 0, z]); g.r = [0, ry, tilt]; g.s = [sc, sc, sc];
      P(g, BOX(), stone, [0, 0.48, 0], [0.74, 0.96, 0.22]);
      P(g, G.cyl(0.37, 0.37, 0.22), stone, [0, 0.96, 0], null, { r: [Math.PI / 2, 0, 0] });
      P(g, BOX(), dark, [0, 0.66, 0.115], [0.4, 0.04, 0.02], { outline: 0 });
      P(g, BOX(), dark, [0, 0.54, 0.115], [0.3, 0.04, 0.02], { outline: 0 });
      P(g, BOX(), dark, [0, 0.42, 0.115], [0.34, 0.04, 0.02], { outline: 0 });
      P(g, SPH(), '#2a3a2c', [0, 0.04, 0.35], [0.5, 0.12, 0.8], { outline: 0.012 });
    };
    const cross = (x, z, ry, tilt, sc) => {
      const g = grp(world, [x, 0, z]); g.r = [0, ry, tilt]; g.s = [sc, sc, sc];
      P(g, BOX(), '#4b4f5d', [0, 0.75, 0], [0.16, 1.5, 0.14]);
      P(g, BOX(), '#4b4f5d', [0, 1.05, 0], [0.7, 0.16, 0.14]);
    };
    tomb(-5.6, -1.2, 0.35, 0.05, 1.0); tomb(-4.0, -4.6, 0.15, -0.06, 1.1); tomb(5.4, -2.2, -0.3, 0.04, 1.05);
    tomb(4.2, -5.2, -0.12, -0.05, 1.15); tomb(-7.8, -6.5, 0.4, 0.07, 1.2); tomb(8.2, -7.0, -0.35, -0.04, 1.25);
    tomb(-1.2, -8.5, 0.05, 0.03, 1.3); tomb(2.4, -10.5, -0.1, -0.05, 1.4);
    cross(-3.2, -7.0, 0.2, 0.12, 1.1); cross(6.8, -4.0, -0.4, -0.1, 1.0); cross(-6.8, -3.4, 0.5, 0.08, 1.15); cross(0.8, -13, 0, 0.05, 1.5);
    // 枯樹
    const tree = (x, z, sc) => {
      const g = grp(world, [x, 0, z]); g.s = [sc, sc, sc];
      P(g, G.cyl(0.1, 0.3, 4.2), '#1a1620', [0, 2.1, 0], null, { outline: 0.03 });
      [[0.9, 3.0, 0.9, 1.8], [-0.8, 3.4, -0.8, 1.6], [0.5, 3.9, 0.5, 1.1], [-0.3, 2.4, -1.0, 1.3]].forEach(b => {
        P(g, G.cyl(0.03, 0.1, b[3]), '#1a1620', [b[0] * 0.5, b[1], 0], null, { r: [0, 0, -b[2]], outline: 0.025 });
      });
    };
    tree(-7.2, -5.5, 1.1); tree(8.0, -8.5, 1.3); tree(-2.5, -15, 1.5);
    // 提燈
    [-3.9, 3.9].forEach((x, i) => {
      const g = grp(world, [x, 0, 1.3]);
      P(g, G.cyl(0.04, 0.05, 1.7), '#2a2630', [0, 0.85, 0]);
      P(g, BOX(), '#2a2630', [0, 1.78, 0], [0.34, 0.06, 0.34]);
      const bulb = P(g, SPH(), '#ffcf7a', [0, 1.62, 0], [0.13, 0.17, 0.13], { unlit: 2, outline: 0, emis: [0.3, 0.2, 0.05] });
      P(g, SPH(), '#ffcf7a', [0, 1.62, 0], [0.42, 0.42, 0.42], { unlit: 2, glow: 1, outline: 0, alpha: 0.1 });
      lanterns.push({ bulb, x, y: 1.62, z: 1.3, i });
    });
    // 薄霧
    [[0.1, 7, 0.07], [0.3, 9.5, 0.055], [0.55, 6, 0.04]].forEach(m => {
      mists.push(P(world, G.disc(40), '#9fb2d0', [0, m[0], -0.5], [m[1], 1, m[1]], { alpha: m[2], unlit: 2, outline: 0 }));
    });
    // 小墳丘
    [[-1.8, 1.8], [2.2, 2.1], [0, 2.8]].forEach(m => P(world, SPH(), '#223127', [m[0], 0, m[1]], [0.55, 0.1, 0.4], { outline: 0 }));
  }

  function makePoints(n, fn) {
    const a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { const p = fn(i); a[i * 4] = p[0]; a[i * 4 + 1] = p[1]; a[i * 4 + 2] = p[2]; a[i * 4 + 3] = Math.random(); }
    return R.points(a);
  }

  // ───────── 公開介面 ─────────
  S3.init = function (boxEl) {
    try {
      box = boxEl;
      const canvas = box.querySelector('canvas');
      tagsEl = box.querySelector('.tags');
      const dpr0 = window.devicePixelRatio || 1;
      R = new Renderer(canvas, { antialias: dpr0 < 2, allowSoftware: !!window.__WW_TEST });
      dprCap = dpr0 > 2 ? 1.75 : 2;
      buildWorld();
      env = {
        fog: [0, 0, 0], fogD: 0.05, amb: [0, 0, 0], ld: [-0.36, 0.66, 0.66], lc: [0, 0, 0], rimC: [0, 0, 0],
        plp: new Float32Array(12), plc: new Float32Array(12), starColor: [0.75, 0.82, 1], fliesColor: [1, 0.82, 0.4]
      };
      env.stars = makePoints(150, () => {
        const a = Math.random() * Math.PI * 2, y = 0.18 + Math.random() * 0.8;
        const r = Math.sqrt(1 - y * y);
        return [Math.cos(a) * r * 50, y * 50 + 2, Math.sin(a) * r * 50 - 10];
      });
      env.flies = makePoints(38, () => [(Math.random() - 0.5) * 13, 0.4 + Math.random() * 2.6, 2.5 - Math.random() * 9]);
      moodCur = copyMood(MOOD.night); moodTgt = copyMood(MOOD.night);
      cam = { fov: 0.73, pos: [0, 2.6, 8.5], look: [0, 1.2, 0] };
      camTarget = { pos: [0, 2.6, 8.5], look: [0, 1.2, 0] };
      mood = 'night';
      const ro = new ResizeObserver(resize);
      ro.observe(box);
      resize();
      box.addEventListener('pointermove', e => {
        const r = box.getBoundingClientRect();
        ptr = ((e.clientX - r.left) / r.width - 0.5) * 2;
      });
      box.addEventListener('pointerleave', () => { ptr = 0; });
      if (window.IntersectionObserver) new IntersectionObserver(es => { visible = es[0].isIntersecting; }).observe(box);
      S3.ok = true;
      start();
    } catch (err) {
      console.warn('3D 場景無法啟動：', err);
      S3.ok = false; running = false;
    }
    return S3.ok;
  };

  function start() { running = true; last = performance.now() / 1000; if (!raf) raf = requestAnimationFrame(frame); }
  function kill(reason, err) {
    if (err) console.warn('3D 已關閉（' + reason + '）：', err);
    const was = S3.ok;
    running = false; S3.ok = false; S3.reason = reason;
    if (was && S3.onDisable) S3.onDisable(reason);
  }
  S3.disable = function () { kill('user'); };
  S3.enable = function () {
    if (!R) return S3.init(box);
    if (R.failed) return false;
    S3.ok = true; S3.reason = null; fail = 0; slow = 0; resize(); start();
    return true;
  };

  function resize() {
    const r = box.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    R.resize(r.width, r.height, Math.min(window.devicePixelRatio || 1, dprCap));
  }

  S3.setPlayers = function (names, roles) {
    if (!S3.ok) return;
    try { setPlayers(names, roles); } catch (err) { kill('error', err); }
  };
  function setPlayers(names, roles) {
    figs.forEach(f => world.kids.splice(world.kids.indexOf(f.root), 1));
    figs = []; tagsEl.innerHTML = '';
    for (let i = 0; i < 4; i++) {
      const f = buildFigure(i, roles ? roles[i] : ['狼人', '女巫', '平民', '平民'][i]);
      f.name = names[i];
      f.tag = document.createElement('div'); f.tag.className = 'tag'; f.tag.textContent = names[i];
      tagsEl.appendChild(f.tag);
      f.bub = document.createElement('div'); f.bub.className = 'bubble'; f.bub.appendChild(document.createElement('span'));
      tagsEl.appendChild(f.bub);
      world.add(f.root);
      figs.push(f);
    }
  }

  function setRevealed(f, v, burst, delay) {
    if (v && !f.revealed) { f.popT = 0; f.popDelay = delay || 0; f.flash = burst ? 1 : 0; f.burst = burst ? 1 : 0; }
    f.revealed = v;
    f.unk.g.vis = !v; f.real.g.vis = v;
  }

  // desc: {mood, shot:'wide'|{focus,loose}, ring:{idx:color}, speak, cheer:[], reveal:[], revealAll, alive:[bool]}
  S3.apply = function (d) {
    if (!S3.ok) return;
    try { apply(d); } catch (err) { kill('error', err); }
  };
  function apply(d) {
    desc = d;
    mood = d.mood || 'night';
    moodTgt = copyMood(MOOD[mood] || MOOD.night);
    figs.forEach((f, i) => {
      f.alive = d.alive ? d.alive[i] !== false : true;
      const want = !!(d.revealAll || (d.reveal && d.reveal.includes(i)));
      if (want !== f.revealed) setRevealed(f, want, false, d.revealAll ? i * 0.18 : 0);
      const c = d.ring && d.ring[i];
      f.hl.tgtAmt = c && f.alive ? 1 : 0;
      if (c) f.hl.tgtCol = RING_COL[c];
      f.speaking = d.speak === i;
      f.cheer = !!(d.cheer && d.cheer.includes(i));
      const say = d.say && d.say[i];
      f.bub.firstChild.textContent = say || '';
      f.bub.classList.toggle('on', !!say);
      f.tag.classList.toggle('dead', !f.alive);
      f.tag.textContent = f.name + (f.alive ? '' : '（出局）');
    });
  }

  S3.reveal = function (i) {
    if (!S3.ok || !figs[i]) return;
    try { setRevealed(figs[i], true, true, 0); } catch (err) { kill('error', err); }
  };

  // ───────── 每幀更新 ─────────
  function shot() {
    const asp = R.w / R.h, th = Math.tan(cam.fov / 2) * asp;
    const fit = hw => hw / th;
    if (desc.shot && desc.shot.focus != null && figs[desc.shot.focus]) {
      const f = figs[desc.shot.focus], p = f.root.p, loose = desc.shot.loose;
      const dist = Math.max(fit(loose ? 3.0 : 1.9), loose ? 5.2 : 4.0);
      camTarget.pos = [p[0] + (loose ? 0 : 0.35), loose ? 2.0 : 1.75, p[2] + dist];
      camTarget.look = [p[0], loose ? 1.2 : 1.25, p[2]];
    } else {
      const dist = Math.max(fit(3.85), 6.4);
      camTarget.pos = [0, 2.5, dist + 0.2];
      camTarget.look = [0, 1.15, 0];
    }
  }

  function update(dt, t) {
    shot();
    const kc = reduced ? 1 : 1 - Math.exp(-dt * 2.8);
    for (let k = 0; k < 3; k++) {
      cam.pos[k] += (camTarget.pos[k] - cam.pos[k]) * kc;
      cam.look[k] += (camTarget.look[k] - cam.look[k]) * kc;
    }
    // 色調
    lerpMood(moodCur, moodTgt, reduced ? 1 : 1 - Math.exp(-dt * 2.2));
    env.fog = moodCur.fog; env.fogD = moodCur.fogD[0]; env.amb = moodCur.amb; env.lc = moodCur.lc; env.rimC = moodCur.rim;
    groundN.color = moodCur.ground;
    moonN.emis = moodCur.moon; moonN.color = [0, 0, 0];
    moonGlow.forEach(m => { m.color = moodCur.glow; });
    env.starColor = [0.75 * (mood === 'night' ? 1 : 0.4), 0.82 * (mood === 'night' ? 1 : 0.4), 1 * (mood === 'night' ? 1 : 0.4)];
    for (let k = 0; k < 3; k++) mistCol[k] = 0.5 + moodCur.glow[k] * 0.5;
    mists.forEach((m, i) => { m.r[1] = t * 0.02 * (i + 1); m.color = mistCol; });

    // 提燈 / 光源
    const pl = env.plp, pc = env.plc;
    pc.fill(0);
    lanterns.forEach((l, i) => {
      const fl = 0.88 + 0.12 * Math.sin(t * 7 + i * 3) * Math.sin(t * 3.1 + i);
      pl[(i + 1) * 3] = l.x; pl[(i + 1) * 3 + 1] = l.y; pl[(i + 1) * 3 + 2] = l.z;
      pc[(i + 1) * 3] = 1.15 * fl; pc[(i + 1) * 3 + 1] = 0.7 * fl; pc[(i + 1) * 3 + 2] = 0.32 * fl;
    });

    let best = null, flash = null;
    figs.forEach((f, i) => {
      const rt = f.root, rig = f.rig;
      // 死亡
      f.deadT += ((f.alive ? 0 : 1) - f.deadT) * (reduced ? 1 : 1 - Math.exp(-dt * 3.2));
      rig.r[2] = f.deadT * 1.5 * f.side;
      rig.p[1] = f.deadT * 0.52;
      rig.dim = f.deadT * 0.85;
      f.cross.vis = f.deadT > 0.4;
      const cs = clamp01((f.deadT - 0.4) / 0.6); f.cross.s = [cs, cs, cs];
      // 姿態
      const alive = f.alive && !reduced;
      const bob = alive ? Math.sin(t * 1.6 + f.ph) * 0.035 : 0;
      const jump = f.cheer && alive ? Math.abs(Math.sin(t * 5 + f.ph)) * 0.32 : 0;
      rt.p[1] = bob + jump;
      const cur = f.revealed ? f.real : f.unk;
      const head = cur.ex.head;
      const nod = f.speaking && alive ? Math.sin(t * 7.5) * 0.07 : 0;
      head.r = [nod + (alive ? Math.sin(t * 0.9 + f.ph) * 0.03 : 0), 0, alive ? Math.sin(t * 1.1 + f.ph) * 0.045 : 0];
      if (f.real.ex.tail) f.real.ex.tail.r[1] = alive ? Math.sin(t * 2.2 + f.ph) * 0.25 : 0;
      if (f.real.ex.spoon) { f.real.ex.spoon.p[0] = 0.1 + Math.cos(t * 3) * 0.1; f.real.ex.spoon.p[2] = 0.62 + Math.sin(t * 3) * 0.1; }
      if (f.real.ex.hat) f.real.ex.hat.r[2] = alive ? Math.sin(t * 1.3) * 0.03 : 0;
      // 揭曉彈跳
      if (f.popDelay > 0) f.popDelay -= dt;
      else if (f.popT < 1) f.popT = Math.min(1, f.popT + dt / 0.75);
      const pk = f.popDelay > 0 ? 0 : 0.24 * Math.sin(f.popT * Math.PI) * (1 - f.popT * 0.4);
      rig.s = [1 + pk, 1 + pk, 1 + pk];
      f.flash = Math.max(0, f.flash - dt * 1.3);
      if (f.flash > (flash ? flash.flash : 0)) flash = f;
      // 爆發環
      if (f.burst > 0) f.burst = Math.max(0, f.burst - dt * 1.2);
      const bc = ROLE_COL[f.role] || [1, 1, 1];
      f.burstN.color = bc; f.burstN.alpha = f.burst * 0.9;
      const bs = 0.6 + (1 - f.burst) * 3.2; f.burstN.s = [bs, 1, bs]; f.burstN.vis = f.burst > 0.01;
      // 高亮
      const h = f.hl;
      h.amt += (h.tgtAmt - h.amt) * (1 - Math.exp(-dt * 6));
      for (let k = 0; k < 3; k++) h.col[k] += (h.tgtCol[k] - h.col[k]) * (1 - Math.exp(-dt * 8));
      const pulse = 0.75 + 0.25 * Math.sin(t * 3.2);
      const on = h.amt > 0.02;
      f.ring.vis = f.beam.vis = on;
      if (on) {
        f.ring.color = h.col; f.ring.alpha = h.amt * pulse; const rs = 1.2 + Math.sin(t * 3.2) * 0.05; f.ring.s = [rs, 1, rs];
        f.beam.color = h.col; f.beam.alpha = h.amt * 0.11 * pulse;
        if (!best || h.amt > best.hl.amt) best = f;
      }
      // 標籤
      const p = R.project(rt.p[0], 2.5 + (f.revealed && f.role === '女巫' ? 0.7 : 0.05) - f.deadT * 1.2, rt.p[2]);
      f.tag.style.transform = p.ok ? `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-100%)` : 'translate(-9999px,-9999px)';
      f.bub.style.transform = p.ok ? `translate(${p.x.toFixed(1)}px,${(p.y - 30).toFixed(1)}px) translate(-50%,-100%)` : 'translate(-9999px,-9999px)';
    });
    // 聚焦光 / 揭曉閃光
    if (best) {
      const f = best, a = f.hl.amt * 0.7;
      pl[0] = f.root.p[0]; pl[1] = 1.4; pl[2] = f.root.p[2] + 1.1;
      pc[0] = f.hl.col[0] * a; pc[1] = f.hl.col[1] * a; pc[2] = f.hl.col[2] * a;
    }
    if (flash) {
      const bc = ROLE_COL[flash.role] || [1, 1, 1], a = flash.flash * 3;
      pl[9] = flash.root.p[0]; pl[10] = 1.5; pl[11] = flash.root.p[2] + 1.2;
      pc[9] = bc[0] * a; pc[10] = bc[1] * a; pc[11] = bc[2] * a;
    }
  }

  function frame(ts) {
    raf = 0;
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const t = ts / 1000, raw = t - last;
    last = t;
    if (document.hidden || !visible || !R.w) return;
    try {
      const dt = Math.min(0.05, Math.max(0.001, raw));
      update(dt, t);
      const sway = reduced ? 0 : 1;
      const c = {
        fov: cam.fov,
        pos: [cam.pos[0] + (Math.sin(t * 0.25) * 0.25 + ptr * 0.45) * sway, cam.pos[1] + Math.sin(t * 0.19) * 0.07 * sway, cam.pos[2]],
        look: cam.look
      };
      R.render(world, c, env, t);
      if (R.failed) return kill('lost');
      fail = 0;
      // 效能監看：連續太慢就先降畫質，仍然太慢就關閉 3D，改用穩定的 2D 介面
      if (raw < 0.5 && !window.__WW_TEST) {
        perfSum += raw; perfN++;
        if (perfN >= 90) {
          const avg = perfSum / perfN;
          perfN = 0; perfSum = 0;
          if (avg > 0.055) {
            if (dprCap > 1) { dprCap = 1; resize(); } else if (++slow >= 2) kill('slow');
          } else slow = 0;
        }
      }
    } catch (err) {
      if (++fail >= 3) kill('error', err);
    }
  }

  root.Scene3D = S3;
})(window);
