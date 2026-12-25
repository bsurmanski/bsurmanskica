(function () {
  'use strict';

  const canvas = document.getElementById('game-canvas');
  if (!canvas) return;
  const ASSETS = canvas.dataset.assetsBase || '/games/conway-on-mars/';

  const hudLat = document.getElementById('hud-lat');
  const hudCells = document.getElementById('hud-cells');
  const hudGen = document.getElementById('hud-gen');
  const hudHint = document.getElementById('hud-hint');
  const statusEl = document.getElementById('game-status');

  const FB_W = 240; // 960 / 4 retro low-res framebuffer
  const FB_H = 180; // 720 / 4
  const GOL_W = 80;
  const GOL_H = 80;
  const MOON_ORBIT1 = 140;
  const MOON_ORBIT2 = 180;

  const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
  if (!gl) {
    if (statusEl) statusEl.textContent = 'WebGL is not supported in this browser.';
    return;
  }

  // ---- Row-major Mat4 & Vec3/Vec4 matching ggj2016/src/geom/{mat,vec}.cpp ----
  function v3(x, y, z) { return [x || 0, y || 0, z || 0]; }
  function vAdd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function vSub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function vScale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function vDot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function vCross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  }
  function vLen(a) { return Math.hypot(a[0], a[1], a[2]); }
  function vNorm(a) {
    const l = vLen(a);
    return l < 1e-6 ? [1, 0, 0] : [a[0] / l, a[1] / l, a[2] / l];
  }
  function vDist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
  function vOrth(v, axis) {
    const d = vDot(axis, axis);
    if (Math.abs(d) < 1e-6) return v.slice();
    const s = vDot(v, axis) / d;
    return [v[0] - axis[0] * s, v[1] - axis[1] * s, v[2] - axis[2] * s];
  }

  function mIdentity() {
    return new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]);
  }
  function mMul(a, b) {
    const out = new Float32Array(16);
    for (let j = 0; j < 4; j++) {
      const j4 = j * 4;
      for (let i = 0; i < 4; i++) {
        out[j4 + i] =
          a[j4] * b[i] +
          a[j4 + 1] * b[4 + i] +
          a[j4 + 2] * b[8 + i] +
          a[j4 + 3] * b[12 + i];
      }
    }
    return out;
  }
  function mMulVec(m, v) {
    return [
      m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
      m[4] * v[0] + m[5] * v[1] + m[6] * v[2],
      m[8] * v[0] + m[9] * v[1] + m[10] * v[2],
    ];
  }
  function mTranspose(m) {
    return new Float32Array([
      m[0], m[4], m[8], m[12],
      m[1], m[5], m[9], m[13],
      m[2], m[6], m[10], m[14],
      m[3], m[7], m[11], m[15],
    ]);
  }
  function mTranslated(m, dv) {
    const t = mIdentity();
    t[3] = dv[0]; t[7] = dv[1]; t[11] = dv[2];
    return mMul(t, m);
  }
  function mScaled(m, x, y, z) {
    const s = mIdentity();
    s[0] = x; s[5] = y; s[10] = z;
    return mMul(s, m);
  }
  function mRotated(m, angle, axis) {
    const r = vNorm(axis);
    const s = Math.sin(angle);
    const c = Math.cos(angle);
    const t = 1 - c;
    const rm = new Float32Array([
      t * r[0] * r[0] + c,        t * r[0] * r[1] - s * r[2], t * r[0] * r[2] + s * r[1], 0,
      t * r[0] * r[1] + s * r[2], t * r[1] * r[1] + c,        t * r[1] * r[2] - s * r[0], 0,
      t * r[0] * r[2] - s * r[1], t * r[1] * r[2] + s * r[0], t * r[2] * r[2] + c,        0,
      0,                          0,                          0,                          1,
    ]);
    return mMul(rm, m);
  }
  function mFrustum(l, r, b, t, n, f) {
    return new Float32Array([
      2 * n / (r - l), 0, (r + l) / (r - l), 0,
      0, 2 * n / (t - b), (t + b) / (t - b), 0,
      0, 0, -(f + n) / (f - n), -(2 * f * n) / (f - n),
      0, 0, -1, 0,
    ]);
  }
  function randomUnitVec() {
    return vNorm([
      (Math.random() - 0.5) * Math.PI * 4,
      (Math.random() - 0.5) * Math.PI * 4,
      (Math.random() - 0.5) * Math.PI * 4,
    ]);
  }
  function basisFromUp(up, useRandom) {
    const ref = useRandom ? randomUnitVec() : [0, 1, 0];
    let fwd = vOrth(ref, up);
    if (vLen(fwd) < 1e-4) fwd = vOrth([1, 0, 0], up);
    fwd = vNorm(fwd);
    const side = vNorm(vCross(fwd, up));
    const u = vNorm(up);
    return new Float32Array([
      side[0], u[0], fwd[0], 0,
      side[1], u[1], fwd[1], 0,
      side[2], u[2], fwd[2], 0,
      0,       0,    0,      1,
    ]);
  }

  // ---- Shaders (WebGL1-compatible port of ggj2016/res/glsl/*) ----
  const SHADERS = {
    simple: {
      vs: `
        attribute vec3 position;
        attribute vec2 uv;
        uniform mat4 mvp;
        varying vec2 texco;
        void main() {
          gl_Position = mvp * vec4(position, 1.0);
          texco = uv;
        }
      `,
      fs: `
        precision mediump float;
        varying vec2 texco;
        uniform sampler2D tex;
        void main() {
          vec4 c = texture2D(tex, texco);
          if (c.a < 0.1) discard;
          gl_FragColor = c;
        }
      `,
    },
    skybox: {
      vs: `
        attribute vec3 position;
        attribute vec2 uv;
        uniform mat4 v_matrix;
        uniform mat4 p_matrix;
        varying vec2 fuv;
        void main() {
          gl_Position = p_matrix * v_matrix * vec4(position, 1.0);
          fuv = uv;
        }
      `,
      fs: `
        precision mediump float;
        varying vec2 fuv;
        uniform sampler2D t_night;
        void main() {
          gl_FragColor = texture2D(t_night, fuv);
        }
      `,
    },
    title: {
      vs: `
        attribute vec3 position;
        attribute vec2 uv;
        varying vec2 fuv;
        void main() {
          gl_Position = vec4(position, 1.0);
          fuv = uv;
        }
      `,
      fs: `
        precision mediump float;
        varying vec2 fuv;
        uniform float tick;
        uniform sampler2D t_title;
        uniform sampler2D t_space;
        void main() {
          mat2 rot1 = mat2(cos(tick), -sin(tick), sin(tick), cos(tick));
          mat2 rot2 = mat2(cos(-tick / 4.0), -sin(-tick / 4.0), sin(-tick / 4.0), cos(-tick / 4.0));
          vec2 off1 = vec2(sin(tick), cos(tick));
          vec2 off2 = vec2(sin(-tick), cos(-tick));
          vec2 uv1 = fract(((fuv + off1) * rot1) + vec2(tick));
          vec2 uv2 = fract(((fuv + off2) * rot2) + vec2(-tick / 3.0));
          vec4 space = texture2D(t_space, uv1) * 0.5 + texture2D(t_space, uv2);
          vec4 titleC = texture2D(t_title, fuv);
          gl_FragColor = vec4(titleC.rgb * titleC.a + space.rgb, 1.0);
        }
      `,
    },
    deferred: {
      vs: `
        attribute vec3 position;
        attribute vec2 uv;
        varying vec2 fuv;
        void main() {
          gl_Position = vec4(position, 1.0);
          fuv = uv;
        }
      `,
      fs: `
        precision mediump float;
        uniform sampler2D t_color;
        uniform float tick;
        uniform float fade;
        uniform float wiggle;
        varying vec2 fuv;
        void main() {
          float x = fuv.x * 2.0 - 1.0;
          float xx = x * x;
          float xxxx = xx * xx;
          float texcox = -xxxx + 1.0;
          float u = fuv.x + wiggle * texcox * sin(tick * 5.0 + fuv.y * 5.0) / 100.0;
          vec4 col = texture2D(t_color, vec2(clamp(u, 0.0, 1.0), fuv.y));
          gl_FragColor = vec4(col.rgb + fade, 1.0);
        }
      `,
    },
  };

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(s) || 'Shader error');
    }
    return s;
  }

  function makeProg(def) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, def.vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, def.fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(p) || 'Link error');
    }
    return {
      prog: p,
      aPos: gl.getAttribLocation(p, 'position'),
      aUv: gl.getAttribLocation(p, 'uv'),
      u: (name) => gl.getUniformLocation(p, name),
    };
  }

  const progs = {
    simple: makeProg(SHADERS.simple),
    skybox: makeProg(SHADERS.skybox),
    title: makeProg(SHADERS.title),
    deferred: makeProg(SHADERS.deferred),
  };

  // Low-res 240x180 FBO with depth renderbuffer
  const fb = gl.createFramebuffer();
  const fbColor = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, fbColor);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, FB_W, FB_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const fbDepth = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, fbDepth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, FB_W, FB_H);

  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fbColor, 0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, fbDepth);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  // ---- MDL / MSH Binary Loader ----
  function parseMdl(buf) {
    const dv = new DataView(buf);
    const nverts = dv.getUint32(4, true);
    const nfaces = dv.getUint32(8, true);
    const vertBytes = new Uint8Array(buf, 32, nverts * 32);
    const faceBytes = new Uint16Array(buf, 32 + nverts * 32, nfaces * 3);

    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, vertBytes, gl.STATIC_DRAW);

    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, faceBytes, gl.STATIC_DRAW);

    return { vbo, ibo, count: nfaces * 3 };
  }

  function drawMesh(mesh, pr) {
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
    if (pr.aPos >= 0) {
      gl.enableVertexAttribArray(pr.aPos);
      gl.vertexAttribPointer(pr.aPos, 3, gl.FLOAT, false, 32, 0);
    }
    if (pr.aUv >= 0) {
      gl.enableVertexAttribArray(pr.aUv);
      gl.vertexAttribPointer(pr.aUv, 2, gl.UNSIGNED_SHORT, true, 32, 18);
    }
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
  }

  const meshes = Object.create(null);
  const textures = Object.create(null);

  async function loadMesh(key, relPath) {
    const resp = await fetch(ASSETS + relPath);
    if (!resp.ok) throw new Error('Failed to fetch ' + relPath);
    meshes[key] = parseMdl(await resp.arrayBuffer());
  }

  function loadTex(key, relPath) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        textures[key] = t;
        resolve();
      };
      img.onerror = () => reject(new Error('Failed to load ' + relPath));
      img.src = ASSETS + relPath;
    });
  }

  // ---- Web Audio ----
  let audioCtx = null;
  let muted = false;
  const audioBufs = Object.create(null);
  let musicNode = null;
  let masterGain = null;

  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = muted ? 0 : 0.7;
      masterGain.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  async function loadAudio(key, relPath) {
    try {
      const resp = await fetch(ASSETS + relPath);
      if (!resp.ok) return;
      audioBufs[key] = { raw: await resp.arrayBuffer(), decoded: null };
    } catch (_) {}
  }

  async function playSfx(key, loop) {
    const ac = ensureAudio();
    if (!ac || !audioBufs[key]) return null;
    try {
      if (!audioBufs[key].decoded) {
        audioBufs[key].decoded = await ac.decodeAudioData(audioBufs[key].raw.slice(0));
      }
      const src = ac.createBufferSource();
      src.buffer = audioBufs[key].decoded;
      src.loop = !!loop;
      src.connect(masterGain);
      src.start(0);
      return src;
    } catch (_) {
      return null;
    }
  }

  function stopMusic() {
    if (musicNode) {
      try { musicNode.stop(); } catch (_) {}
      musicNode = null;
    }
  }

  // ---- RingAutomaton (Conway's Game of Life mapped onto a sphere) ----
  class GOLRing {
    constructor(w, h) {
      this.w = w;
      this.h = h;
      this.grid = new Uint8Array(w * h);
      this.next = new Uint8Array(w * h);
      this.gen = 0;
      this.aliveCount = 0;
      // Precompute cell transforms on radius-100 sphere so rendering is blazing fast
      this.cellMats = new Array(w * h);
      const offset = Math.PI / 8;
      const range = Math.PI - 2 * offset;
      for (let y = 0; y < h; y++) {
        const theta = ((y + 0.5) / h) * range + offset;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        for (let x = 0; x < w; x++) {
          const phi = ((x + 0.5) / w) * 2 * Math.PI;
          const p = [sinT * Math.cos(phi), cosT, sinT * Math.sin(phi)];
          const rot = basisFromUp(p, false);
          this.cellMats[y * w + x] = mTranslated(rot, vScale(p, 100));
        }
      }
    }
    randomize() {
      this.gen = 0;
      let count = 0;
      for (let i = 0; i < this.grid.length; i++) {
        const v = Math.random() < 0.5 ? 1 : 0;
        this.grid[i] = v;
        count += v;
      }
      this.aliveCount = count;
    }
    poll() {
      const w = this.w, h = this.h, g = this.grid, n = this.next;
      let count = 0;
      for (let y = 0; y < h; y++) {
        const yUp = y - 1;
        const yDn = y + 1;
        const row = y * w;
        for (let x = 0; x < w; x++) {
          const xL = x === 0 ? w - 1 : x - 1;
          const xR = x === w - 1 ? 0 : x + 1;
          let nb = g[row + xL] + g[row + xR];
          if (yUp >= 0) {
            const rU = yUp * w;
            nb += g[rU + xL] + g[rU + x] + g[rU + xR];
          }
          if (yDn < h) {
            const rD = yDn * w;
            nb += g[rD + xL] + g[rD + x] + g[rD + xR];
          }
          const alive = nb === 3 || (nb === 2 && g[row + x] === 1) ? 1 : 0;
          n[row + x] = alive;
          count += alive;
        }
      }
      this.grid = n;
      this.next = g;
      this.gen++;
      this.aliveCount = count;
    }
  }

  // ---- Scene & State ----
  const projMat = mFrustum(-1, 1, -1, 1, 2, 1000);
  const life = new GOLRing(GOL_W, GOL_H);

  let mode = 'TITLE'; // TITLE | GAME | END
  let entities = [];
  let moon1, moon2, planet, ship, earth, deathEnt, explode1, explode2;
  let playerVec = [0, 1, 0];
  let playerFwd = [0, 0, 1];
  let everyOneDies = false;
  let endGaze = 0.0;
  let fade = 0.0;
  let tick = 0;
  let titleTick = 1.0;
  let deferredTick = 0.0;
  let wiggleOn = true;

  const keys = Object.create(null);

  function addEntity(meshKey, texKey) {
    const e = {
      meshKey,
      texKey: texKey || meshKey,
      pos: [0, 0, 0],
      scale: [1, 1, 1],
      rot: mIdentity(),
    };
    entities.push(e);
    return e;
  }

  function entityModelMatrix(e) {
    let m = mScaled(mIdentity(), e.scale[0], e.scale[1], e.scale[2]);
    m = mMul(m, e.rot);
    m = mTranslated(m, e.pos);
    return m;
  }

  function resetWorld(showTitle) {
    stopMusic();
    entities = [];
    life.randomize();

    moon1 = addEntity('moon', 'moon');
    moon1.pos = [MOON_ORBIT1, 0, 0];

    moon2 = addEntity('moon', 'moon2');
    moon2.pos = [MOON_ORBIT2, 0, 0];

    planet = addEntity('planet', 'planet');
    planet.scale = [100, 100, 100];

    ship = addEntity('ship', 'ship');
    ship.pos = [0, -100, 0];
    ship.rot = mRotated(mIdentity(), Math.PI, [1, 0, 0]);

    const sh = addEntity('sh', 'sh');
    sh.pos = [0, 97, 0];

    earth = addEntity('earth', 'earth');
    earth.pos = [0, -400, 0];
    earth.rot = mRotated(mIdentity(), Math.PI / 2, [1, 0, 0]);

    for (let i = 0; i < 100; i++) {
      const plant = addEntity('plant', 'plant');
      const up = randomUnitVec();
      plant.pos = vScale(up, 100);
      plant.rot = basisFromUp(up, true);
      plant.scale = [2, 2, 2];
    }

    deathEnt = null;
    explode1 = null;
    explode2 = null;
    playerVec = [0, 1, 0];
    playerFwd = [0, 0, 1];
    everyOneDies = false;
    endGaze = 0.0;
    fade = 0.0;
    tick = 0;
    mode = showTitle ? 'TITLE' : 'GAME';
    if (!showTitle) {
      playSfx('startGame', false);
      playSfx('music', true).then((n) => { musicNode = n; });
    }
    updateHud();
  }

  function startFromTitle() {
    if (mode !== 'TITLE') return;
    mode = 'GAME';
    playSfx('startGame', false);
    playSfx('music', true).then((n) => { musicNode = n; });
    updateHud();
  }

  function step() {
    deferredTick += 0.004;

    if (mode === 'TITLE') {
      titleTick += 0.0005;
      if (keys['Space'] || keys['Enter']) {
        keys['Space'] = false;
        keys['Enter'] = false;
        startFromTitle();
      }
      return;
    }

    if (mode === 'GAME') {
      if (keys['ArrowUp'] || keys['KeyW']) {
        playerVec = vNorm(vSub(playerVec, vScale(playerFwd, 0.010)));
        playerFwd = vNorm(vOrth(playerFwd, playerVec));
      }
      if (keys['ArrowDown'] || keys['KeyS']) {
        playerVec = vNorm(vAdd(playerVec, vScale(playerFwd, 0.007)));
        playerFwd = vNorm(vOrth(playerFwd, playerVec));
      }
      if (keys['ArrowLeft'] || keys['KeyA']) {
        const rot = mRotated(mIdentity(), -0.05, playerVec);
        playerFwd = vNorm(mMulVec(rot, playerFwd));
      }
      if (keys['ArrowRight'] || keys['KeyD']) {
        const rot = mRotated(mIdentity(), 0.05, playerVec);
        playerFwd = vNorm(mMulVec(rot, playerFwd));
      }

      if (vDist(playerVec, [0, -1, 0]) < 0.3) {
        mode = 'END';
        updateHud();
      }
    }

    if (mode === 'END') {
      if (endGaze > -Math.PI / 2) {
        endGaze -= 0.010;
      } else {
        everyOneDies = true;
      }

      if (everyOneDies) {
        if (!deathEnt) {
          deathEnt = addEntity('death', 'death');
          deathEnt.pos = [-100, -100, -100];
          deathEnt.rot = mRotated(mIdentity(), Math.PI, [1, 0, 0]);
        }
        deathEnt.pos = vAdd(deathEnt.pos, vScale(vSub(earth.pos, deathEnt.pos), 0.05));

        if (vDist(deathEnt.pos, earth.pos) < 10) {
          if (!explode1) {
            explode1 = addEntity('death', 'explode');
            explode2 = addEntity('death', 'explode');
            explode1.pos = earth.pos.slice();
            explode2.pos = earth.pos.slice();
            explode1.rot = mRotated(mIdentity(), Math.PI, [1, 0, 0]);
            explode2.rot = mRotated(mIdentity(), Math.PI / 2, [1, 0, 0]);
            playSfx('boom', false);
          }
          explode1.scale = vAdd(explode1.scale, [1, 1, 1]);
          explode2.scale = vAdd(explode2.scale, [2, 2, 2]);
          earth.scale = vScale(earth.scale, 0.5);
          deathEnt.scale = vScale(deathEnt.scale, 0.5);
          fade = Math.min(1.0, fade + 0.03);
        }
      }

      if (fade >= 1.0 && (keys['Space'] || keys['Enter'])) {
        keys['Space'] = false;
        keys['Enter'] = false;
        resetWorld(false);
        return;
      }
    }

    // Orbit moons & step spherical Game of Life every 50 ticks
    tick++;
    if (tick % 50 === 0) {
      life.poll();
    }
    moon1.pos = [
      MOON_ORBIT1 * Math.cos((tick + 20) / 401.0),
      Math.sin((tick + 20) / 97.0) * 5.0,
      MOON_ORBIT1 * Math.sin((tick + 20) / 401.0),
    ];
    moon2.pos = [
      MOON_ORBIT2 * Math.cos(tick / 301.0),
      Math.sin(tick / 47.0) * 5.0,
      MOON_ORBIT2 * Math.sin(tick / 301.0),
    ];
    moon1.rot = mRotated(mIdentity(), tick / 161.0, [0, 1, 0]);
    moon2.rot = mRotated(mIdentity(), -tick / 101.0, [0, 1, 0]);
  }

  function render() {
    // Pass 1: Render scene into 240x180 FBO
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, FB_W, FB_H);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    if (mode === 'TITLE') {
      gl.disable(gl.DEPTH_TEST);
      const pr = progs.title;
      gl.useProgram(pr.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, textures.title);
      gl.uniform1i(pr.u('t_title'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, textures.titleSpace);
      gl.uniform1i(pr.u('t_space'), 1);
      gl.uniform1f(pr.u('tick'), titleTick);
      drawMesh(meshes.quad, pr);
    } else {
      const side = vNorm(vCross(playerFwd, playerVec));
      let vmat = new Float32Array([
        side[0],      side[1],      side[2],      0,
        playerVec[0], playerVec[1], playerVec[2], 0,
        playerFwd[0], playerFwd[1], playerFwd[2], 0,
        0,            0,            0,            1,
      ]);

      const gaze = mRotated(mIdentity(), 0.6 + endGaze, [1, 0, 0]);
      const skyVmat = mMul(gaze, mMul(mScaled(mIdentity(), 10, 10, 10), vmat));
      vmat = mMul(gaze, mTranslated(vmat, [0, -115, 0]));

      // Skybox
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(false);
      {
        const pr = progs.skybox;
        gl.useProgram(pr.prog);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, textures.skyNight);
        gl.uniform1i(pr.u('t_night'), 0);
        gl.uniformMatrix4fv(pr.u('p_matrix'), false, mTranspose(projMat));
        gl.uniformMatrix4fv(pr.u('v_matrix'), false, mTranspose(skyVmat));
        drawMesh(meshes.sky, pr);
      }
      gl.depthMask(true);

      // Entities + Game of Life forest
      const pr = progs.simple;
      gl.useProgram(pr.prog);
      const uMvp = pr.u('mvp');
      const uTex = pr.u('tex');
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(uTex, 0);

      for (let i = 0; i < entities.length; i++) {
        const e = entities[i];
        const mvp = mMul(projMat, mMul(vmat, entityModelMatrix(e)));
        gl.bindTexture(gl.TEXTURE_2D, textures[e.texKey]);
        gl.uniformMatrix4fv(uMvp, false, mTranspose(mvp));
        drawMesh(meshes[e.meshKey], pr);
      }

      // Alive Conway cells rendered as 3D trees on the sphere
      const pv = mMul(projMat, vmat);
      const treeMesh = meshes.tree;
      gl.bindTexture(gl.TEXTURE_2D, textures.tree);
      gl.bindBuffer(gl.ARRAY_BUFFER, treeMesh.vbo);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, treeMesh.ibo);
      gl.enableVertexAttribArray(pr.aPos);
      gl.vertexAttribPointer(pr.aPos, 3, gl.FLOAT, false, 32, 0);
      gl.enableVertexAttribArray(pr.aUv);
      gl.vertexAttribPointer(pr.aUv, 2, gl.UNSIGNED_SHORT, true, 32, 18);

      const g = life.grid;
      const mats = life.cellMats;
      for (let idx = 0; idx < g.length; idx++) {
        if (g[idx]) {
          const mvp = mMul(pv, mats[idx]);
          gl.uniformMatrix4fv(uMvp, false, mTranspose(mvp));
          gl.drawElements(gl.TRIANGLES, treeMesh.count, gl.UNSIGNED_SHORT, 0);
        }
      }
    }

    // Pass 2: Deferred upscale to 960x720 with wave wobble + fade
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.DEPTH_TEST);
    const prOut = progs.deferred;
    gl.useProgram(prOut.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fbColor);
    gl.uniform1i(prOut.u('t_color'), 0);
    gl.uniform1f(prOut.u('tick'), deferredTick);
    gl.uniform1f(prOut.u('fade'), fade);
    gl.uniform1f(prOut.u('wiggle'), wiggleOn ? 1.0 : 0.0);
    drawMesh(meshes.quad, prOut);
  }

  function updateHud() {
    const latDeg = Math.round(Math.asin(Math.max(-1, Math.min(1, playerVec[1]))) * (180 / Math.PI));
    if (hudLat) {
      const hemi = latDeg >= 0 ? 'N' : 'S';
      hudLat.textContent = `${Math.abs(latDeg)}°${hemi}`;
    }
    if (hudCells) hudCells.textContent = String(life.aliveCount);
    if (hudGen) hudGen.textContent = String(life.gen);
    if (hudHint) {
      if (mode === 'TITLE') hudHint.textContent = 'Press Space or click canvas to land on Mars';
      else if (mode === 'END') hudHint.textContent = fade >= 1 ? 'Earth destroyed — Press Space or Restart to play again' : 'South Pole reached — look up at Earth…';
      else hudHint.textContent = '↑/↓/←/→ (or WASD) Explore the Game of Life planet • Head South (90°S) to find the ship';
    }
  }

  function isScrollKey(e) {
    return ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code) ||
      ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'Spacebar'].includes(e.key) ||
      e.keyCode === 32;
  }
  function isEditableFocused() {
    const tag = document.activeElement ? document.activeElement.tagName : '';
    return ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag);
  }
  window.addEventListener('keydown', (e) => {
    if (isScrollKey(e) && !isEditableFocused()) {
      e.preventDefault();
    }
    if (e.code === 'KeyM') {
      toggleMute();
      return;
    }
    keys[e.code] = true;
    if (e.key === ' ' || e.keyCode === 32) keys['Space'] = true;
  }, { capture: true, passive: false });
  window.addEventListener('keypress', (e) => {
    if (isScrollKey(e) && !isEditableFocused()) {
      e.preventDefault();
    }
  }, { capture: true, passive: false });
  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
    if (e.key === ' ' || e.keyCode === 32) keys['Space'] = false;
  });

  canvas.addEventListener('click', () => {
    canvas.focus();
    ensureAudio();
    if (mode === 'TITLE') startFromTitle();
    else if (mode === 'END' && fade >= 1) resetWorld(false);
  });

  function toggleMute() {
    muted = !muted;
    if (masterGain) masterGain.gain.value = muted ? 0 : 0.7;
    const b = document.getElementById('btn-mute');
    if (b) b.textContent = muted ? '🔇 Sound: Off' : '🔊 Sound: On';
  }

  const btnMute = document.getElementById('btn-mute');
  if (btnMute) btnMute.addEventListener('click', () => { ensureAudio(); toggleMute(); });

  const btnWiggle = document.getElementById('btn-wiggle');
  if (btnWiggle) btnWiggle.addEventListener('click', () => {
    wiggleOn = !wiggleOn;
    btnWiggle.textContent = wiggleOn ? '〰️ Wiggle: On' : '〰️ Wiggle: Off';
  });

  const btnReseed = document.getElementById('btn-reseed');
  if (btnReseed) btnReseed.addEventListener('click', () => {
    life.randomize();
    updateHud();
    canvas.focus();
  });

  const btnRestart = document.getElementById('btn-restart');
  if (btnRestart) btnRestart.addEventListener('click', () => {
    ensureAudio();
    resetWorld(false);
    canvas.focus();
  });

  const btnFs = document.getElementById('btn-fullscreen');
  if (btnFs) btnFs.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else canvas.requestFullscreen?.();
  });

  function bindHold(id, code) {
    const el = document.getElementById(id);
    if (!el) return;
    const down = (e) => { e.preventDefault(); ensureAudio(); if (mode === 'TITLE') startFromTitle(); keys[code] = true; };
    const up = (e) => { e.preventDefault(); keys[code] = false; };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointerleave', up);
    el.addEventListener('pointercancel', up);
  }
  bindHold('touch-up', 'ArrowUp');
  bindHold('touch-down', 'ArrowDown');
  bindHold('touch-left', 'ArrowLeft');
  bindHold('touch-right', 'ArrowRight');

  async function boot() {
    try {
      await Promise.all([
        loadMesh('planet', 'res/planet.msh'),
        loadMesh('moon', 'res/moon.msh'),
        loadMesh('plant', 'res/plant.msh'),
        loadMesh('tree', 'res/tree.msh'),
        loadMesh('ship', 'res/ship.msh'),
        loadMesh('death', 'res/death.msh'),
        loadMesh('sh', 'res/stonehenge.msh'),
        loadMesh('earth', 'res/earth.msh'),
        loadMesh('sky', 'res/sky.msh'),
        loadMesh('quad', 'res/unit_quad.mdl'),
        loadTex('planet', 'res/planet_dead.png'),
        loadTex('moon', 'res/moon_tex.png'),
        loadTex('moon2', 'res/moon2.png'),
        loadTex('plant', 'res/plant.png'),
        loadTex('tree', 'res/tree.png'),
        loadTex('ship', 'res/ship.png'),
        loadTex('death', 'res/death.png'),
        loadTex('sh', 'res/stonehenge.png'),
        loadTex('earth', 'res/earth.png'),
        loadTex('explode', 'res/explode.png'),
        loadTex('skyNight', 'res/sky-night.png'),
        loadTex('title', 'res/title.png'),
        loadTex('titleSpace', 'res/title_space.png'),
        loadAudio('boom', 'res/death.wav'),
        loadAudio('startGame', 'res/startGame.wav'),
        loadAudio('music', 'res/music.mp3'),
      ]);

      gl.frontFace(gl.CW);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);

      resetWorld(true);
      if (statusEl) statusEl.style.display = 'none';

      let accum = 0;
      let last = performance.now();
      let hudFrames = 0;
      function loop(now) {
        const dt = Math.min(100, now - last);
        last = now;
        accum += dt;
        const stepMs = 1000 / 60;
        while (accum >= stepMs) {
          step();
          accum -= stepMs;
        }
        render();
        if (++hudFrames % 10 === 0) updateHud();
        requestAnimationFrame(loop);
      }
      requestAnimationFrame(loop);
    } catch (err) {
      if (statusEl) statusEl.textContent = 'Error loading 3D assets: ' + err.message;
    }
  }

  boot();
})();
