'use strict';
/* ================= 3D brand mark: the AASIOM knot in plain WebGL =================
   No 3D library. One canvas is kept for the life of the page and moved into whichever [data-knot]
   placeholder is on screen. The still picture shows until the first frame, and stays when WebGL is missing or
   the person prefers reduced motion. Drawing stops when the mark is off screen, the tab is hidden,
   or nothing has happened for a while, so it costs nothing while people work. */
const Knot = (() => {
  const REST_AFTER = 14000;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let gl, canvas, count, loc, host = null, raf = 0, wakeAt = 0, dead = false, visible = true;
  let px = 0, py = 0, rx = 0, ry = 0;

  const VS = `attribute vec3 p;attribute vec3 n;uniform vec2 r;uniform float a;varying vec3 N;varying vec3 P;varying vec3 V;
    void main(){float cx=cos(r.x),sx=sin(r.x),cy=cos(r.y),sy=sin(r.y);
    mat3 m=mat3(cy,sx*sy,-cx*sy, 0.,cx,sx, sy,-sx*cy,cx*cy);
    vec3 q=m*p;N=m*n;P=p;V=q;gl_Position=vec4(q.x*.262*a,q.y*.262-.06,-q.z*.12,1.-q.z*.045);}`;
  // Brand colours: mint at the crown, teal on the left, navy on the right
  const FS = `precision mediump float;varying vec3 N;varying vec3 P;varying vec3 V;
    void main(){vec3 n=normalize(N);if(n.z<0.)n=-n;
    float up=smoothstep(-1.2,3.,P.y),side=smoothstep(-2.4,2.4,P.x);
    vec3 c=mix(mix(vec3(.13,.55,.53),vec3(.11,.24,.50),side),vec3(.38,.80,.74),up);
    vec3 l=normalize(vec3(-.45,.75,.85)),h=normalize(l+vec3(0.,0.,1.));
    float d=max(dot(n,l),0.),s=pow(max(dot(n,h),0.),38.),rim=pow(1.-n.z,2.5);
    gl_FragColor=vec4(c*(.42+.78*d)+vec3(.85,1.,.97)*s*.38+vec3(.25,.65,.75)*rim*.28,1.);}`;

  function mesh() {
    const SEG = 220, W = .47, H = .3, B = .13;
    // Bevelled rectangular section, like the folded band in the logo; each face keeps its own normal
    const pts = [[W, H - B], [W - B, H], [B - W, H], [-W, H - B], [-W, B - H], [B - W, -H], [W - B, -H], [W, B - H]];
    const pos = [], nor = [], idx = [];
    const at = (t) => [Math.sin(t) + 2 * Math.sin(2 * t), 2 * Math.cos(2 * t) - Math.cos(t), -1.05 * Math.sin(3 * t)];
    const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    for (let i = 0; i <= SEG; i++) {
      const t = i / SEG * Math.PI * 2, c = at(t), a = at(t - .01), b = at(t + .01);
      const T = unit(b.map((v, k) => v - a[k])), S = unit(cross(T, [0, 0, 1])), U = cross(S, T);
      for (let f = 0; f < 8; f++) {
        const p = pts[f], q = pts[(f + 1) % 8], fn = unit([p[1] - q[1], q[0] - p[0], 0]).map((v) => -v);
        for (const e of [p, q]) {
          pos.push(...c.map((v, k) => v + S[k] * e[0] + U[k] * e[1]));
          nor.push(...S.map((v, k) => v * fn[0] + U[k] * fn[1]));
        }
        if (i < SEG) { const o = (i * 8 + f) * 2, n = o + 16; idx.push(o, o + 1, n, o + 1, n + 1, n); }
      }
    }
    return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx: new Uint16Array(idx) };
  }

  function init() {
    canvas = document.createElement('canvas'); canvas.setAttribute('aria-hidden', 'true');
    gl = canvas.getContext('webgl', { alpha: true, antialias: true, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true });
    if (!gl) return false;
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    gl.useProgram(prog);
    const m = mesh(); count = m.idx.length;
    for (const [name, data] of [['p', m.pos], ['n', m.nor]]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const l = gl.getAttribLocation(prog, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 0, 0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
    loc = { r: gl.getUniformLocation(prog, 'r'), a: gl.getUniformLocation(prog, 'a') };
    gl.enable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 0);
    canvas.addEventListener('webglcontextlost', () => { dead = true; stop(); host?.classList.remove('live'); canvas.remove(); });
    new IntersectionObserver((es) => { visible = es.at(-1).isIntersecting; visible ? wake() : stop(); }).observe(canvas);
    return true;
  }
  function size() {
    const d = Math.min(devicePixelRatio || 1, 2), w = Math.round(host.clientWidth * d), h = Math.round(host.clientHeight * d);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
    return h / (w || 1);
  }
  function frame(now) {
    raf = 0;
    if (!host?.isConnected || document.hidden || !visible) return;
    const left = REST_AFTER - (now - wakeAt), ease = Math.min(1, Math.max(0, left / 2500));
    // A slow sway keeps the mark readable; it glides back to rest before stopping
    const ty = ease * (Math.sin(now / 2600) * .5 + px * .5), tx = ease * (Math.sin(now / 3700) * .12 + py * .3);
    ry += (ty - ry) * .06; rx += (tx - rx) * .06;
    const a = size();
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform2f(loc.r, rx, ry); gl.uniform1f(loc.a, a);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
    host.classList.add('live');
    if (left > 0 || Math.abs(ry) + Math.abs(rx) > .004) raf = requestAnimationFrame(frame);
  }
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const wake = () => { wakeAt = performance.now(); if (!raf && host && !dead) raf = requestAnimationFrame(frame); };

  /** put the live mark into the placeholder that is on screen, if there is one */
  function mount() {
    const next = [...document.querySelectorAll('[data-knot]')].at(-1);
    if (!next || dead || still.matches || navigator.connection?.saveData) { stop(); host = null; return; }
    if (next === host && canvas?.parentNode === host) return;
    host = next;
    if (!gl && !init()) { dead = true; host = null; return; }
    host.appendChild(canvas); wake();
  }
  document.addEventListener('pointermove', (e) => {
    if (!host || !host.isConnected || dead) return;
    const r = host.getBoundingClientRect(), dx = (e.clientX - r.left - r.width / 2) / innerWidth, dy = (e.clientY - r.top - r.height / 2) / innerHeight;
    if (Math.hypot(dx, dy) > .45) { px = py = 0; return; }
    px = dx * 2; py = dy * 2; wake();
  }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && host) wake(); });

  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 200));
  return {
    html: (cls = '') => `<div class="knot ${cls}" data-knot><img src="assets/knot.webp" alt="" width="220" height="220"></div>`,
    mount: () => idle(mount, { timeout: 1200 }),
  };
})();
