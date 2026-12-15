/* 迷你 WebGL 引擎：節點樹、基本幾何、卡通分級光照、描邊、霧、點精靈。
 * 不依賴任何外部函式庫。 */
(function (root) {
  'use strict';

  const hex = h => {
    const n = parseInt(h.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  };

  // ───────── 數學（column-major） ─────────
  const tmp16 = new Float32Array(16);
  function mul(a, b, o) {
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        tmp16[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
    }
    o.set(tmp16);
    return o;
  }
  function perspective(fovy, aspect, near, far, o) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    o.fill(0);
    o[0] = f / aspect; o[5] = f; o[10] = (far + near) * nf; o[11] = -1; o[14] = 2 * far * near * nf;
    return o;
  }
  function lookAt(e, t, o) {
    let zx = e[0] - t[0], zy = e[1] - t[1], zz = e[2] - t[2];
    let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
    let xx = zz, xy = 0, xz = -zx;                 // up(0,1,0) × z
    l = Math.hypot(xx, xz) || 1; xx /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    o[0] = xx; o[1] = yx; o[2] = zx; o[3] = 0;
    o[4] = xy; o[5] = yy; o[6] = zy; o[7] = 0;
    o[8] = xz; o[9] = yz; o[10] = zz; o[11] = 0;
    o[12] = -(xx * e[0] + xy * e[1] + xz * e[2]);
    o[13] = -(yx * e[0] + yy * e[1] + yz * e[2]);
    o[14] = -(zx * e[0] + zy * e[1] + zz * e[2]);
    o[15] = 1;
    return o;
  }
  // 平移 * Ry * Rx * Rz * 縮放
  function trs(p, r, s, o) {
    const cx = Math.cos(r[0]), sx = Math.sin(r[0]);
    const cy = Math.cos(r[1]), sy = Math.sin(r[1]);
    const cz = Math.cos(r[2]), sz = Math.sin(r[2]);
    const r00 = cy * cz + sy * sx * sz, r01 = -cy * sz + sy * sx * cz, r02 = sy * cx;
    const r10 = cx * sz, r11 = cx * cz, r12 = -sx;
    const r20 = -sy * cz + cy * sx * sz, r21 = sy * sz + cy * sx * cz, r22 = cy * cx;
    o[0] = r00 * s[0]; o[1] = r10 * s[0]; o[2] = r20 * s[0]; o[3] = 0;
    o[4] = r01 * s[1]; o[5] = r11 * s[1]; o[6] = r21 * s[1]; o[7] = 0;
    o[8] = r02 * s[2]; o[9] = r12 * s[2]; o[10] = r22 * s[2]; o[11] = 0;
    o[12] = p[0]; o[13] = p[1]; o[14] = p[2]; o[15] = 1;
    return o;
  }
  function normalMat(W, o) {
    const a = W[0], b = W[4], c = W[8], d = W[1], e = W[5], f = W[9], g = W[2], h = W[6], i = W[10];
    const c00 = e * i - f * h, c01 = -(d * i - f * g), c02 = d * h - e * g;
    const c10 = -(b * i - c * h), c11 = a * i - c * g, c12 = -(a * h - b * g);
    const c20 = b * f - c * e, c21 = -(a * f - c * d), c22 = a * e - b * d;
    const det = a * c00 + b * c01 + c * c02 || 1;
    const k = 1 / det;
    o[0] = c00 * k; o[1] = c01 * k; o[2] = c02 * k;
    o[3] = c10 * k; o[4] = c11 * k; o[5] = c12 * k;
    o[6] = c20 * k; o[7] = c21 * k; o[8] = c22 * k;
    return o;
  }

  // ───────── 幾何（皆為逆時針外向，頂點格式 pos3 + normal3） ─────────
  const G = (() => {
    const cache = {};
    const memo = (k, f) => cache[k] || (cache[k] = f());
    const mk = (v, i) => ({ v: new Float32Array(v), i: new Uint16Array(i) });

    function sphere(seg, ring) {
      seg = seg || 18; ring = ring || 12;
      return memo('s' + seg + '_' + ring, () => {
        const v = [], idx = [];
        for (let y = 0; y <= ring; y++) {
          const ph = y / ring * Math.PI;
          for (let x = 0; x <= seg; x++) {
            const th = x / seg * Math.PI * 2;
            const nx = Math.sin(ph) * Math.cos(th), ny = Math.cos(ph), nz = Math.sin(ph) * Math.sin(th);
            v.push(nx, ny, nz, nx, ny, nz);
          }
        }
        for (let y = 0; y < ring; y++) {
          for (let x = 0; x < seg; x++) {
            const a = y * (seg + 1) + x, b = a + seg + 1;
            idx.push(a, a + 1, b, b, a + 1, b + 1);
          }
        }
        return mk(v, idx);
      });
    }

    function cyl(rt, rb, h, seg) {
      seg = seg || 20;
      return memo(['c', rt, rb, h, seg].join('_'), () => {
        const v = [], idx = [], hh = h / 2, sl = (rb - rt) / h;
        for (let r = 0; r < 2; r++) {
          const y = r ? -hh : hh, rad = r ? rb : rt;
          for (let x = 0; x <= seg; x++) {
            const th = x / seg * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
            const l = Math.hypot(c, sl, s);
            v.push(rad * c, y, rad * s, c / l, sl / l, s / l);
          }
        }
        for (let x = 0; x < seg; x++) {
          const a = x, b = x + seg + 1;
          idx.push(a, a + 1, b, b, a + 1, b + 1);
        }
        if (rt > 0) {
          const c0 = v.length / 6;
          v.push(0, hh, 0, 0, 1, 0);
          for (let x = 0; x <= seg; x++) { const th = x / seg * Math.PI * 2; v.push(rt * Math.cos(th), hh, rt * Math.sin(th), 0, 1, 0); }
          for (let x = 0; x < seg; x++) idx.push(c0, c0 + x + 2, c0 + x + 1);
        }
        if (rb > 0) {
          const c0 = v.length / 6;
          v.push(0, -hh, 0, 0, -1, 0);
          for (let x = 0; x <= seg; x++) { const th = x / seg * Math.PI * 2; v.push(rb * Math.cos(th), -hh, rb * Math.sin(th), 0, -1, 0); }
          for (let x = 0; x < seg; x++) idx.push(c0, c0 + x + 1, c0 + x + 2);
        }
        return mk(v, idx);
      });
    }

    function box() {
      return memo('box', () => {
        const faces = [
          [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
          [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
          [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]
        ];
        const v = [], idx = [];
        faces.forEach(([n, u, w], k) => {
          [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => {
            v.push(n[0] * .5 + u[0] * a * .5 + w[0] * b * .5, n[1] * .5 + u[1] * a * .5 + w[1] * b * .5, n[2] * .5 + u[2] * a * .5 + w[2] * b * .5, n[0], n[1], n[2]);
          });
          const o = k * 4;
          idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
        });
        return mk(v, idx);
      });
    }

    function disc(seg) {
      seg = seg || 32;
      return memo('d' + seg, () => {
        const v = [0, 0, 0, 0, 1, 0], idx = [];
        for (let x = 0; x <= seg; x++) { const th = x / seg * Math.PI * 2; v.push(Math.cos(th), 0, Math.sin(th), 0, 1, 0); }
        for (let x = 0; x < seg; x++) idx.push(0, x + 2, x + 1);
        return mk(v, idx);
      });
    }

    function ring(r0, seg) {
      seg = seg || 40;
      return memo('r' + r0 + '_' + seg, () => {
        const v = [], idx = [];
        for (let x = 0; x <= seg; x++) {
          const th = x / seg * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
          v.push(c * r0, 0, s * r0, 0, 1, 0, c, 0, s, 0, 1, 0);
        }
        for (let x = 0; x < seg; x++) {
          const A = 2 * x, B = A + 1, C = A + 2, D = A + 3;
          idx.push(A, C, B, B, C, D);
        }
        return mk(v, idx);
      });
    }
    return { sphere, cyl, box, disc, ring, reset() { Object.keys(cache).forEach(k => { cache[k].vbo = null; cache[k].ibo = null; }); } };
  })();

  // ───────── 節點 ─────────
  class Node {
    constructor(g) {
      this.g = g || null;
      this.p = [0, 0, 0]; this.r = [0, 0, 0]; this.s = [1, 1, 1];
      this.color = [1, 1, 1]; this.emis = [0, 0, 0];
      this.alpha = 1; this.glow = 0; this.unlit = 0; this.outline = 0; this.dim = 0; this.ground = 0;
      this.vis = true;
      this.kids = [];
      this.W = new Float32Array(16); this.L = new Float32Array(16);
      this._dim = 0;
    }
    add(n) { this.kids.push(n); return n; }
  }

  // ───────── 著色器 ─────────
  const VS = `
attribute vec3 aP; attribute vec3 aN;
uniform mat4 uM; uniform mat4 uVP; uniform mat3 uNM; uniform float uOut;
varying vec3 vN; varying vec3 vW;
void main(){
  vec4 w = uM * vec4(aP, 1.0);
  vec3 n = normalize(uNM * aN);
  w.xyz += n * uOut;
  vN = n; vW = w.xyz;
  gl_Position = uVP * w;
}`;
  const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec3 vN; varying vec3 vW;
uniform vec3 uColor; uniform vec3 uEmis; uniform vec3 uCam; uniform vec3 uAmb; uniform vec3 uLD; uniform vec3 uLC;
uniform vec3 uFogC; uniform vec3 uRimC;
uniform vec3 uPLp[4]; uniform vec3 uPLc[4];
uniform float uAlpha; uniform float uDim; uniform float uUnlit; uniform float uGround; uniform float uFogD;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec3 col = uColor;
  if (uGround > 0.5) {
    float h = hash(floor(vW.xz * 7.0));
    col *= 0.88 + 0.24 * h;
    float b = hash(floor(vW.xz * 16.0));
    col += vec3(0.02, 0.045, 0.02) * step(0.9, b);
  }
  float gr = dot(col, vec3(0.3, 0.59, 0.11));
  col = mix(col, vec3(gr) * 0.6, uDim);
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCam - vW);
  vec3 c;
  if (uUnlit > 0.5) {
    c = col;
  } else {
    float d = dot(N, uLD) * 0.5 + 0.5;
    float band = d < 0.38 ? 0.5 : (d < 0.68 ? 0.78 : 1.0);
    band = mix(band, d, 0.3);
    vec3 light = uAmb + uLC * band;
    for (int i = 0; i < 4; i++) {
      vec3 L = uPLp[i] - vW;
      float dist = length(L);
      L /= max(dist, 0.001);
      float nd = dot(N, L) * 0.5 + 0.5;
      nd = nd < 0.45 ? 0.35 : (nd < 0.7 ? 0.75 : 1.0);
      light += uPLc[i] * nd / (1.0 + dist * dist * 0.28);
    }
    float rim = pow(1.0 - max(dot(N, V), 0.0), 2.6);
    light += uRimC * rim * 0.9;
    light = min(light, vec3(1.25));
    c = col * light;
  }
  c += uEmis;
  if (uUnlit < 1.5) {
    float dd = length(uCam - vW);
    float f = 1.0 - exp(-dd * dd * uFogD * uFogD);
    c = mix(c, uFogC, clamp(f, 0.0, 1.0));
  }
  gl_FragColor = vec4(c, uAlpha);
}`;
  const PVS = `
attribute vec3 aP; attribute float aS;
uniform mat4 uVP; uniform float uT; uniform float uMode; uniform float uSize; uniform float uDPR;
varying float vA;
void main(){
  vec3 p = aP;
  float sz = uSize * uDPR;
  if (uMode > 0.5) {
    p.x += sin(uT * 0.4 + aS * 6.28) * 0.6;
    p.y += sin(uT * 0.7 + aS * 12.0) * 0.35;
    p.z += cos(uT * 0.3 + aS * 9.0) * 0.6;
    vA = 0.5 + 0.5 * sin(uT * 2.0 + aS * 20.0);
  } else {
    vA = 0.55 + 0.45 * sin(uT * 1.5 + aS * 40.0);
  }
  vec4 c = uVP * vec4(p, 1.0);
  gl_Position = c;
  gl_PointSize = uMode > 0.5 ? sz * 14.0 / max(c.w, 0.5) * (0.6 + 0.8 * aS) : sz * (0.6 + 0.8 * aS);
}`;
  const PFS = `
precision mediump float;
varying float vA; uniform vec3 uColor;
void main(){
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.0, r) * vA;
  gl_FragColor = vec4(uColor * a, a);
}`;

  function link(gl, vs, fs, attribs) {
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    attribs.forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }
  function locs(gl, p, names) {
    const o = {};
    names.forEach(n => { o[n] = gl.getUniformLocation(p, n); });
    return o;
  }

  // ───────── 渲染器 ─────────
  const IDENT = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  class Renderer {
    // opts.allowSoftware：允許軟體渲染（預設拒絕，改走 2D 備援，避免在沒有 GPU 的裝置上卡死）
    constructor(canvas, opts) {
      opts = opts || {};
      const attrs = { antialias: opts.antialias !== false, alpha: false, failIfMajorPerformanceCaveat: !opts.allowSoftware };
      const gl = canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs);
      if (!gl) throw new Error('WebGL unavailable');
      this.gl = gl; this.canvas = canvas;
      this.w = 1; this.h = 1; this.dpr = 1; this.cssW = 1; this.cssH = 1;
      this.lost = false; this.failed = false;
      this.proj = new Float32Array(16); this.view = new Float32Array(16); this.vp = new Float32Array(16);
      this.nm = new Float32Array(9);
      this.list = []; this.opaque = []; this.trans = []; this.pointSets = [];
      this._setup();
      canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
      canvas.addEventListener('webglcontextrestored', () => {
        try { G.reset(); this.pointSets.forEach(s => { s.vbo = null; }); this._setup(); this.lost = false; } catch (err) { this.failed = true; }
      });
    }

    _setup() {
      const gl = this.gl;
      this.prog = link(gl, VS, FS, ['aP', 'aN']);
      this.pprog = link(gl, PVS, PFS, ['aP', 'aS']);
      this.u = locs(gl, this.prog, ['uM', 'uVP', 'uNM', 'uOut', 'uColor', 'uEmis', 'uCam', 'uAmb', 'uLD', 'uLC', 'uFogC', 'uRimC',
        'uPLp[0]', 'uPLc[0]', 'uAlpha', 'uDim', 'uUnlit', 'uGround', 'uFogD']);
      this.pu = locs(gl, this.pprog, ['uVP', 'uT', 'uMode', 'uSize', 'uDPR', 'uColor']);
      gl.enableVertexAttribArray(0);
      gl.enableVertexAttribArray(1);
    }

    resize(cssW, cssH, dpr) {
      this.dpr = dpr;
      this.cssW = cssW; this.cssH = cssH;
      const w = Math.max(1, Math.round(cssW * dpr)), h = Math.max(1, Math.round(cssH * dpr));
      if (w === this.w && h === this.h && this.canvas.width === w) return;
      this.w = w; this.h = h;
      this.canvas.width = w; this.canvas.height = h;
    }

    upload(g) {
      if (g.vbo) return;
      const gl = this.gl;
      g.vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, g.vbo); gl.bufferData(gl.ARRAY_BUFFER, g.v, gl.STATIC_DRAW);
      g.ibo = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.i, gl.STATIC_DRAW);
    }

    // data: Float32Array，每點 x,y,z,seed（緩衝區延遲建立，context 恢復後自動重建）
    points(data) { const s = { data, count: data.length / 4, vbo: null }; this.pointSets.push(s); return s; }
    _ptsUpload(set) {
      if (set.vbo) return;
      const gl = this.gl;
      set.vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, set.vbo); gl.bufferData(gl.ARRAY_BUFFER, set.data, gl.STATIC_DRAW);
    }

    _walk(n, pW, pDim) {
      if (!n.vis) return;
      trs(n.p, n.r, n.s, n.L);
      mul(pW, n.L, n.W);
      const dim = Math.max(pDim, n.dim);
      n._dim = dim;
      if (n.g) { this.upload(n.g); this.list.push(n); }
      for (let i = 0; i < n.kids.length; i++) this._walk(n.kids[i], n.W, dim);
    }

    _draw(n, outline) {
      const gl = this.gl, u = this.u, g = n.g;
      gl.bindBuffer(gl.ARRAY_BUFFER, g.vbo);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.ibo);
      gl.uniformMatrix4fv(u.uM, false, n.W);
      normalMat(n.W, this.nm);
      gl.uniformMatrix3fv(u.uNM, false, this.nm);
      if (outline) {
        const c = n.color, k = 1 - n._dim * 0.5;
        gl.uniform3f(u.uColor, c[0] * 0.2 * k + 0.01, c[1] * 0.2 * k + 0.01, c[2] * 0.2 * k + 0.015);
        gl.uniform3f(u.uEmis, 0, 0, 0);
        gl.uniform1f(u.uUnlit, 1); gl.uniform1f(u.uAlpha, 1); gl.uniform1f(u.uDim, 0); gl.uniform1f(u.uGround, 0);
        gl.uniform1f(u.uOut, n.outline);
      } else {
        gl.uniform3fv(u.uColor, n.color);
        gl.uniform3fv(u.uEmis, n.emis);
        gl.uniform1f(u.uUnlit, n.unlit); gl.uniform1f(u.uAlpha, n.alpha);
        gl.uniform1f(u.uDim, n._dim); gl.uniform1f(u.uGround, n.ground);
        gl.uniform1f(u.uOut, 0);
      }
      gl.drawElements(gl.TRIANGLES, g.i.length, gl.UNSIGNED_SHORT, 0);
    }

    // env: {fog, fogD, amb, ld, lc, rimC, plp, plc, stars, flies, fliesColor}；回傳 false 表示這一幀沒畫
    render(root, cam, env, t) {
      const gl = this.gl, u = this.u;
      if (this.lost || this.failed || gl.isContextLost()) return false;
      gl.viewport(0, 0, this.w, this.h);
      gl.clearColor(env.fog[0], env.fog[1], env.fog[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      perspective(cam.fov, this.w / this.h, 0.1, 90, this.proj);
      lookAt(cam.pos, cam.look, this.view);
      mul(this.proj, this.view, this.vp);

      this.list.length = 0;
      this._walk(root, IDENT, 0);

      // 星空
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.pprog);
      const pu = this.pu;
      gl.uniformMatrix4fv(pu.uVP, false, this.vp);
      gl.uniform1f(pu.uT, t); gl.uniform1f(pu.uDPR, this.dpr);
      const drawPts = (set, mode, size, color) => {
        this._ptsUpload(set);
        gl.bindBuffer(gl.ARRAY_BUFFER, set.vbo);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
        gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);
        gl.uniform1f(pu.uMode, mode); gl.uniform1f(pu.uSize, size); gl.uniform3fv(pu.uColor, color);
        gl.drawArrays(gl.POINTS, 0, set.count);
      };
      if (env.stars) drawPts(env.stars, 0, 2.4, env.starColor);

      // 不透明物件
      gl.useProgram(this.prog);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
      gl.uniformMatrix4fv(u.uVP, false, this.vp);
      gl.uniform3fv(u.uCam, cam.pos); gl.uniform3fv(u.uAmb, env.amb); gl.uniform3fv(u.uLD, env.ld);
      gl.uniform3fv(u.uLC, env.lc); gl.uniform3fv(u.uFogC, env.fog); gl.uniform3fv(u.uRimC, env.rimC);
      gl.uniform1f(u.uFogD, env.fogD);
      gl.uniform3fv(u['uPLp[0]'], env.plp); gl.uniform3fv(u['uPLc[0]'], env.plc);

      const opaque = this.opaque, trans = this.trans;
      opaque.length = 0; trans.length = 0;
      for (let i = 0; i < this.list.length; i++) { const n = this.list[i]; (n.alpha < 1 || n.glow ? trans : opaque).push(n); }
      for (let i = 0; i < opaque.length; i++) this._draw(opaque[i], false);

      gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT);
      for (let i = 0; i < opaque.length; i++) if (opaque[i].outline > 0) this._draw(opaque[i], true);
      gl.disable(gl.CULL_FACE);

      // 螢火蟲
      gl.useProgram(this.pprog);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
      if (env.flies) drawPts(env.flies, 1, 6, env.fliesColor);

      // 半透明 / 發光
      gl.useProgram(this.prog);
      const cx = cam.pos[0], cy = cam.pos[1], cz = cam.pos[2];
      const dist = n => (n.W[12] - cx) ** 2 + (n.W[13] - cy) ** 2 + (n.W[14] - cz) ** 2;
      trans.sort((a, b) => dist(b) - dist(a));
      for (let i = 0; i < trans.length; i++) {
        const n = trans[i];
        if (n.glow) gl.blendFunc(gl.SRC_ALPHA, gl.ONE); else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        this._draw(n, false);
      }
      gl.depthMask(true);
      return true;
    }

    project(x, y, z) {
      const m = this.vp;
      const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
      const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
      const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
      return { x: (cx / cw * 0.5 + 0.5) * this.cssW, y: (1 - (cy / cw * 0.5 + 0.5)) * this.cssH, ok: cw > 0.1 };
    }
  }

  root.Engine3D = { hex, G, Node, Renderer };
})(window);
