(function () {
  'use strict';

  const canvas = document.getElementById('game-canvas');
  if (!canvas) return;
  const ASSETS = canvas.dataset.assetsBase || '/games/belonging/';

  const hudAge = document.getElementById('hud-age');
  const hudHome = document.getElementById('hud-home');
  const hudFocus = document.getElementById('hud-focus');
  const hudHint = document.getElementById('hud-hint');
  const statusEl = document.getElementById('game-status');

  const WIDTH = 320;
  const HEIGHT = 240;
  const TICKS_PER_WEEK = 0.06;

  const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
  if (!gl) {
    if (statusEl) statusEl.textContent = 'WebGL is not supported in this browser.';
    return;
  }

  // Exact shaders from ggj2019/assets/deferred.vs, deferred.fs, water.fs (WebGL1 compatible)
  const VS_SRC = `
    attribute vec4 position;
    attribute vec2 uv;
    uniform mat2 transform;
    uniform vec2 offset;
    varying vec2 fuv;
    void main() {
      gl_Position = vec4(transform * position.xy + offset, 0.0, 1.0);
      fuv = uv;
    }
  `;

  const FS_DEFERRED = `
    precision mediump float;
    uniform sampler2D tex;
    uniform float tick;
    uniform vec2 bounce;
    uniform vec2 rtrim;
    uniform vec2 trim;
    uniform vec4 tint;
    varying vec2 fuv;
    void main() {
      float x = fuv.x * 2.0 - 1.0;
      float xx = x * x;
      float xxxx = xx * xx;
      float texcox = -xxxx + 1.0;
      float stexcox = fuv.x + texcox * sin(tick + fuv.y * 5.0) * bounce.x;

      float y = fuv.x * 2.0 - 1.0;
      float yy = y * y;
      float yyyy = yy * yy;
      float texcoy = -yyyy + 1.0;
      float stexcoy = fuv.y + texcoy * sin(tick + fuv.x * 5.0) * bounce.y;

      vec4 c = texture2D(tex, vec2(stexcox, stexcoy));
      if ((1.0 - fuv.x) > rtrim.x) discard;
      if (fuv.y > rtrim.y) discard;
      if (fuv.x > trim.x) discard;
      if ((1.0 - fuv.y) > trim.y) discard;
      if (c.a < 0.1) discard;
      gl_FragColor = vec4(c.r * tint.r, c.g * tint.g, c.b * tint.b, c.a * tint.a);
    }
  `;

  const FS_WATER = `
    precision mediump float;
    uniform sampler2D tex;
    uniform float tick;
    uniform vec2 trim;
    uniform vec2 bounce;
    varying vec2 fuv;
    void main() {
      float x = fuv.x * 2.0 - 1.0;
      float xx = x * x;
      float xxxx = xx * xx;
      float texcox = -xxxx + 1.0;
      float stexcox = fuv.x + texcox * sin(tick + fuv.y * 5.0) * bounce.x;

      float y = fuv.x * 2.0 - 1.0;
      float yy = y * y;
      float yyyy = yy * yy;
      float texcoy = -yyyy + 1.0;
      float stexcoy = fuv.y + texcoy * sin(tick + fuv.x * 5.0) * bounce.y;

      vec4 c = texture2D(tex, vec2(stexcox, stexcoy));
      if (fuv.x > trim.x) discard;
      if (fuv.y > trim.y) discard;
      if (c.a < 0.1) discard;
      gl_FragColor = c;
    }
  `;

  function compileShader(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(sh) || 'Shader compile error');
    }
    return sh;
  }

  function createProgram(vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compileShader(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compileShader(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(p) || 'Program link error');
    }
    return {
      prog: p,
      aPos: gl.getAttribLocation(p, 'position'),
      aUv: gl.getAttribLocation(p, 'uv'),
      uTex: gl.getUniformLocation(p, 'tex'),
      uTransform: gl.getUniformLocation(p, 'transform'),
      uOffset: gl.getUniformLocation(p, 'offset'),
      uTick: gl.getUniformLocation(p, 'tick'),
      uTrim: gl.getUniformLocation(p, 'trim'),
      uRtrim: gl.getUniformLocation(p, 'rtrim'),
      uBounce: gl.getUniformLocation(p, 'bounce'),
      uTint: gl.getUniformLocation(p, 'tint'),
    };
  }

  const progSimple = createProgram(VS_SRC, FS_DEFERRED);
  const progWater = createProgram(VS_SRC, FS_WATER);

  // Fullscreen unit quad matching unit_quad.mdl: (-1,-1)->(0,0) .. (1,1)->(1,1)
  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
    -1, -1, 0, 0,
     1, -1, 1, 0,
     1,  1, 1, 1,
    -1, -1, 0, 0,
     1,  1, 1, 1,
    -1,  1, 0, 1,
  ]), gl.STATIC_DRAW);

  // Low-res 320x240 framebuffer (pixel-art crisp upscaling + modal wobble pass)
  const fb = gl.createFramebuffer();
  const fbTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, fbTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, WIDTH, HEIGHT, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fbTex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  const texMap = Object.create(null);

  function loadTexture(key, relPath) {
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
        texMap[key] = { tex: t, w: img.width, h: img.height };
        resolve();
      };
      img.onerror = () => reject(new Error('Failed to load ' + relPath));
      img.src = ASSETS + relPath;
    });
  }

  function bindQuad(pr) {
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.enableVertexAttribArray(pr.aPos);
    gl.vertexAttribPointer(pr.aPos, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(pr.aUv);
    gl.vertexAttribPointer(pr.aUv, 2, gl.FLOAT, false, 16, 8);
  }

  function drawQuadToFb(texObj, px, py, opts) {
    const tick = opts.tick !== undefined ? opts.tick : state.tick;
    const trim = opts.trim || [1, 1];
    const rtrim = opts.rtrim || [1, 1];
    const bx = (opts.bounce ? opts.bounce[0] : 0) / texObj.w;
    const by = (opts.bounce ? opts.bounce[1] : 0) / texObj.h;
    const tint = opts.tint || [1, 1, 1, 1];
    const centered = !!opts.centered;

    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, WIDTH, HEIGHT);
    gl.useProgram(progSimple.prog);
    bindQuad(progSimple);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texObj.tex);
    gl.uniform1i(progSimple.uTex, 0);
    gl.uniformMatrix2fv(progSimple.uTransform, false, [
      texObj.w / WIDTH, 0,
      0, texObj.h / HEIGHT,
    ]);
    const ox = centered ? px : (2.0 * px / WIDTH - 1.0);
    const oy = centered ? py : (-2.0 * py / HEIGHT + 1.0);
    gl.uniform2f(progSimple.uOffset, ox, oy);
    gl.uniform1f(progSimple.uTick, tick);
    gl.uniform2f(progSimple.uTrim, trim[0], trim[1]);
    gl.uniform2f(progSimple.uRtrim, rtrim[0], rtrim[1]);
    gl.uniform2f(progSimple.uBounce, bx, by);
    gl.uniform4f(progSimple.uTint, tint[0], tint[1], tint[2], tint[3]);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  function drawWater() {
    const texObj = texMap.water;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, WIDTH, HEIGHT);
    gl.useProgram(progWater.prog);
    bindQuad(progWater);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texObj.tex);
    gl.uniform1i(progWater.uTex, 0);
    gl.uniformMatrix2fv(progWater.uTransform, false, [
      texObj.w / WIDTH, 0,
      0, texObj.h / HEIGHT,
    ]);
    gl.uniform2f(progWater.uOffset, 0, 0);
    gl.uniform1f(progWater.uTick, state.tick);
    gl.uniform2f(progWater.uTrim, 1, 1);
    gl.uniform2f(progWater.uBounce, 10.0 / WIDTH, 0.0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  function drawDigit(x, y, digit) {
    const newX = x + 23 - digit * 5;
    drawQuadToFb(texMap.numbers, newX, y, {
      trim: [0.1 * digit + 0.1, 1.0],
      rtrim: [1.0 - 0.1 * digit, 1.0],
    });
  }

  function drawLetter(x, y, ch) {
    let index = -1;
    if (ch === '?') index = 26;
    else {
      const code = ch.toUpperCase().charCodeAt(0);
      if (code >= 65 && code <= 90) index = code - 65;
    }
    if (index < 0 || index > 26) return;
    const newX = x + 81 - index * 6;
    const letterW = 1.0 / 27.0;
    drawQuadToFb(texMap.font, newX, y, {
      trim: [letterW * index + letterW, 1.0],
      rtrim: [1.0 - letterW * index, 1.0],
    });
  }

  function drawString(x, y, text) {
    const lines = text.split('\n');
    let cy = y;
    for (let li = 0; li < lines.length; li++) {
      const l = lines[li];
      for (let i = 0; i < l.length; i++) {
        drawLetter(x + 6 * i - 3 * l.length, cy, l[i]);
      }
      cy += 10;
    }
  }

  function drawBar(x, y, labelTex, value) {
    const v = Math.max(0, Math.min(1, value));
    const negTick = -state.tick;
    drawQuadToFb(texMap.bar_base, x, y, { tick: negTick, bounce: [0, 1] });
    drawQuadToFb(texMap.bar, x, y, {
      tick: negTick,
      trim: [v, 1.0],
      bounce: [0, 1],
      tint: [0.3, v * 0.8, 0.3, 1.0],
    });
    drawQuadToFb(labelTex, x, y, { tick: negTick, bounce: [0, 1] });
  }

  // Game model (exact port from ggj2019/src/main.rs)
  const FOCUS = ['Play', 'Socialize', 'Research', 'Create', 'Work'];
  const BASE_CITIES = [
    { name: 'Toronto', pos: [181, 135], home: true },
    { name: 'Ottawa', pos: [183, 123], home: false },
    { name: 'Montreal', pos: [196, 122], home: false },
    { name: 'SF', pos: [19, 165], home: false },
    { name: 'Seattle', pos: [31, 117], home: false },
    { name: 'Vancouver', pos: [32, 103], home: false },
    { name: 'LA', pos: [29, 183], home: false },
    { name: 'Las Vegas', pos: [48, 173], home: false },
    { name: 'Calgary', pos: [77, 106], home: false },
    { name: 'Miami', pos: [196, 223], home: false },
    { name: 'Chicago', pos: [149, 149], home: false },
    { name: 'NY', pos: [204, 145], home: false },
    { name: 'Halifax', pos: [232, 115], home: false },
    { name: 'Boulder', pos: [92, 166], home: false },
  ];

  let state = null;
  let paused = false;
  let speedMult = 1;

  function makeInitialState(startInTitle) {
    return {
      cities: BASE_CITIES.map((c) => ({ name: c.name, pos: [c.pos[0], c.pos[1]], home: c.home })),
      tick: 0,
      age: 0,
      stats: {
        belonging: 1.0,
        purpose: 1.0,
        pride: 1.0,
        relaxation: 1.0,
        play_exp: 0,
        social_exp: 0,
        research_exp: 0,
        create_exp: 0,
        work_exp: 0,
      },
      focusIdx: 0,
      married: false,
      kids: 0,
      moves: 0,
      arrowY: 17.0,
      planePos: [0, 0],
      currentModal: null,
      modalsDone: new Set(),
      mode: startInTitle ? 'Title' : 'Game',
    };
  }

  function homeCity() {
    return state.cities.find((c) => c.home) || state.cities[0];
  }

  function setHomeCity(name) {
    const target = name.toLowerCase();
    for (const c of state.cities) {
      c.home = c.name.toLowerCase() === target;
    }
  }

  function focusStage(age) {
    if (age === 0) return 0;
    if (age <= 7) return 1;
    if (age <= 14) return 2;
    if (age <= 21) return 3;
    return 4;
  }

  function isFocusUnlocked(idx) {
    if (idx === 0) return true;
    if (idx === 1) return state.age >= 1;
    if (idx === 2) return state.age >= 8;
    if (idx === 3) return state.age >= 15;
    if (idx === 4) return state.age >= 22;
    return false;
  }

  function maybeStartModal(kind, text, choices) {
    const key = text.toLowerCase();
    if (state.modalsDone.has(key)) return false;
    state.currentModal = { kind, text, choices, selection: 0 };
    state.mode = 'Modal';
    updateHud();
    return true;
  }

  function executeModal() {
    const m = state.currentModal;
    if (!m) return;
    const choice = m.choices[m.selection];
    const ch = choice.toLowerCase();
    const s = state.stats;

    if (m.kind === 'Move') {
      const cur = homeCity();
      const notMoving = ch === 'no' || ch === cur.name.toLowerCase();
      state.planePos = [cur.pos[0], cur.pos[1]];
      if (!notMoving) {
        setHomeCity(choice);
        state.moves += 1;
        if (state.moves === 1) {
          s.relaxation -= 0.05;
          s.purpose += 0.1;
          s.belonging += 0.1;
          s.pride += 0.25;
        } else if (state.moves === 2) {
          s.pride += 0.05;
        } else if (state.moves === 3) {
          s.relaxation -= 0.05;
          s.purpose -= 0.1;
        } else {
          s.belonging -= 0.1;
          s.purpose -= 0.1;
        }
      }
      state.mode = 'Fly';
    } else if (m.kind === 'Married') {
      if (ch === 'yes') {
        s.purpose += 0.2;
        s.belonging += 0.1;
        s.relaxation -= 0.1;
        state.married = true;
      }
      state.mode = 'Game';
    } else if (m.kind === 'Kids') {
      if (ch === 'yes') {
        s.pride += 0.3;
        s.purpose += 0.1;
        s.relaxation -= 0.1;
        state.kids += 1;
      }
      state.mode = 'Game';
    } else if (m.kind === 'Divorce') {
      if (ch === 'mend') {
        s.pride += 0.3;
        s.purpose += 0.1;
        s.belonging += 0.1;
        s.relaxation -= 0.2;
      } else if (ch === 'divorce') {
        s.pride -= 0.1;
        s.purpose -= 0.1;
        s.relaxation += 0.1;
        state.married = false;
      } else if (ch === 'suffer') {
        s.pride -= 0.1;
        s.purpose += 0.3;
        s.relaxation -= 0.1;
      }
      state.mode = 'Game';
    } else if (m.kind === 'Tantrum') {
      if (ch === 'yes') {
        s.relaxation += 0.1;
        s.social_exp -= 0.1;
      } else {
        s.relaxation -= 0.1;
        s.social_exp += 0.1;
      }
      state.mode = 'Game';
    } else if (m.kind === 'Die') {
      state.mode = 'GameOver';
    } else {
      state.mode = 'Game';
    }

    state.modalsDone.add(m.text.toLowerCase());
    state.currentModal = null;
    updateHud();
  }

  function clampStat(v) {
    return Math.max(0.0, Math.min(1.1, v));
  }

  function update(dt) {
    if (paused) return;
    const effDt = dt * (state.mode === 'Game' ? speedMult : 1);
    state.tick += effDt;

    if (state.mode === 'Fly') {
      const home = homeCity();
      const dx = home.pos[0] - state.planePos[0];
      const dy = home.pos[1] - state.planePos[1];
      const mag = Math.hypot(dx, dy);
      if (mag < 4.0) {
        state.mode = 'Game';
      } else {
        const step = Math.min(mag, dt * 60.0);
        state.planePos[0] += (dx / mag) * step;
        state.planePos[1] += (dy / mag) * step;
      }
      return;
    }

    if (state.mode !== 'Game') return;

    const dweek = effDt / TICKS_PER_WEEK;
    const focusYOffsets = [17, 28, 39, 50, 62];
    const targetY = focusYOffsets[state.focusIdx];
    state.arrowY += (targetY - state.arrowY) * Math.min(1, dt * 8.0);

    state.age = Math.floor(state.tick / (TICKS_PER_WEEK * 50.0));

    // Life decision modals (exact ages and choices from main.rs)
    if (state.age === 2) {
      maybeStartModal('Tantrum', 'tantrum?', ['yes', 'no']);
    } else if (state.age === 18) {
      maybeStartModal('Move', 'goto university?', ['toronto', 'ottawa', 'montreal', 'no']);
    } else if (state.age === 24) {
      maybeStartModal('Move', 'take job?', [homeCity().name, 'vancouver', 'sf', 'ny']);
    } else if (state.age === 30) {
      maybeStartModal('Married', 'get married?', ['yes', 'no']);
    } else if (state.age === 32 && state.married) {
      maybeStartModal('Kids', 'spouse wants kids', ['yes', 'no']);
    } else if (state.age === 35 && !state.married) {
      maybeStartModal('Move', 'move somewhere\nexciting?', ['seattle', 'calgary', 'boulder', 'la']);
    } else if (state.age === 40 && state.married) {
      maybeStartModal('Divorce', 'failing marriage', ['divorce', 'mend', 'suffer']);
    } else if (state.age === 60) {
      maybeStartModal('Move', 'time to retire?', [homeCity().name, 'miami', 'la']);
    } else if (state.age === 70 && !state.married) {
      maybeStartModal('Die', 'die?', ['if i must']);
    } else if (state.age >= 75) {
      maybeStartModal('Die', 'die?', ['if i must']);
    }

    const s = state.stats;
    const f = state.focusIdx;
    const age = state.age;

    if (age <= 2) {
      s.relaxation -= 0.005 * dweek;
      s.belonging -= 0.005 * dweek;
      if (f === 0) s.relaxation += 0.015 * dweek;
      else s.belonging += 0.015 * dweek;
    } else if (age <= 5) {
      s.relaxation -= 0.005 * dweek;
      s.belonging -= 0.005 * dweek;
      s.pride -= 0.002 * dweek;
      if (s.belonging > 0.99) s.pride += 0.006 * dweek;
      if (f === 0) { s.relaxation += 0.015 * dweek; s.play_exp += 0.005 * dweek; }
      else if (f === 1) { s.belonging += 0.015 * dweek; s.social_exp += 0.005 * dweek; }
      else { s.research_exp += 0.005 * dweek; }
    } else if (age <= 12) {
      s.relaxation -= 0.005 * dweek;
      s.belonging -= 0.005 * dweek;
      s.pride -= 0.005 * dweek;
      s.purpose -= 0.005 * dweek;
      if (f === 0) {
        s.relaxation += 0.020 * dweek;
        s.pride += (s.play_exp * dweek) / 100.0;
        s.play_exp += 0.005 * dweek;
      } else if (f === 2) {
        s.research_exp += 0.005 * dweek;
      } else {
        s.belonging += 0.020 * dweek;
        s.pride += 0.005 * dweek;
        s.social_exp += 0.005 * dweek;
      }
    } else if (age <= 20) {
      s.relaxation -= 0.005 * dweek;
      s.belonging -= 0.005 * dweek;
      s.pride -= 0.005 * dweek;
      s.purpose -= 0.005 * dweek;
      if (f === 0) { s.relaxation += 0.016 * dweek; s.play_exp += 0.001 * dweek; }
      else if (f === 1) { s.belonging += 0.016 * dweek; s.social_exp += 0.001 * dweek; }
      else if (f === 2) {
        s.belonging += 0.001 * dweek;
        s.pride += 0.001 * dweek;
        s.research_exp += 0.001 * dweek;
      } else {
        s.purpose += 0.0010 * dweek;
        s.pride += 0.0008 * dweek;
        s.create_exp += 0.001 * dweek;
      }
    } else {
      const decay = age <= 40 ? 0.005 : 0.003;
      s.relaxation -= decay * dweek;
      s.belonging -= decay * dweek;
      s.pride -= decay * dweek;
      s.purpose -= decay * dweek;
      if (f === 0) { s.relaxation += 0.017 * dweek; s.play_exp += 0.007 * dweek; }
      else if (f === 1) { s.belonging += 0.017 * dweek; s.social_exp += 0.007 * dweek; }
      else if (f === 2) { s.research_exp += 0.002 * dweek; }
      else if (f === 3) {
        s.pride += (s.create_exp / 100.0) * dweek;
        s.create_exp += 0.001 * dweek;
      } else {
        s.pride += 0.02 * dweek;
        s.purpose += 0.01 * dweek;
      }
    }

    s.belonging = clampStat(s.belonging);
    s.purpose = clampStat(s.purpose);
    s.pride = clampStat(s.pride);
    s.relaxation = clampStat(s.relaxation);
  }

  function drawStandard() {
    drawWater();
    drawQuadToFb(texMap.map, 0, 0, { centered: true });

    drawBar(WIDTH - 50, HEIGHT - 20, texMap.relaxation_label, state.stats.relaxation);
    drawBar(WIDTH - 50, HEIGHT - 40, texMap.belonging_label, state.stats.belonging);
    if (state.age > 4) {
      drawBar(WIDTH - 50, HEIGHT - 60, texMap.pride_label, state.stats.pride);
    }
    if (state.age > 13) {
      drawBar(WIDTH - 50, HEIGHT - 80, texMap.purpose_label, state.stats.purpose);
    }

    // Focus box
    const unlock = [0.25, 0.4, 0.6, 0.7, 1.0];
    drawQuadToFb(texMap.focus_box, 265, 40, {});
    drawQuadToFb(texMap.focus_labels, 265, 40, {
      trim: [1.0, unlock[focusStage(state.age)]],
    });
    drawQuadToFb(texMap.arrow, 262, Math.round(state.arrowY), {});

    // Age
    drawQuadToFb(texMap.age_label, 175, 17, {});
    if (state.age >= 100) drawDigit(180, 16, Math.floor(state.age / 100) % 10);
    if (state.age >= 10) drawDigit(185, 16, Math.floor(state.age / 10) % 10);
    drawDigit(190, 16, state.age % 10);

    // Cities
    for (const c of state.cities) {
      if (c.home) {
        const bounceY = Math.abs(Math.sin(state.tick * 4.0)) * 3.0;
        drawQuadToFb(texMap.home_marker, c.pos[0], c.pos[1] + Math.floor(bounceY), {
          tint: [1.0, 0.9, 0.9, 1.0],
        });
      } else {
        drawQuadToFb(texMap.city_marker, c.pos[0], c.pos[1], {});
      }
    }
  }

  function render() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, WIDTH, HEIGHT);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (state.mode === 'Title') {
      const c = Math.max(0.3, Math.cos(state.tick * 3.0) * 0.5 + 0.5);
      drawQuadToFb(texMap.title, WIDTH / 2, HEIGHT / 2, {
        bounce: [10.0, 0.0],
        tint: [0.4, c, 0.4, 1.0],
      });
    } else if (state.mode === 'Modal') {
      drawStandard();
      const m = state.currentModal;
      if (m) {
        drawQuadToFb(texMap.modal_box, WIDTH / 2, HEIGHT / 2, { bounce: [1, 0] });
        drawString(WIDTH / 2, HEIGHT / 2 - 20, m.text);
        for (let i = 0; i < m.choices.length; i++) {
          const y = HEIGHT / 2 + 10 * i;
          const ch = m.choices[i];
          drawString(WIDTH / 2, y, ch);
          if (m.selection === i) {
            drawQuadToFb(texMap.arrow, WIDTH / 2 - ch.length * 5, y, {});
          }
        }
      }
    } else if (state.mode === 'Fly') {
      drawStandard();
      drawQuadToFb(texMap.plane, Math.round(state.planePos[0]), Math.round(state.planePos[1]), {
        bounce: [0, 1],
      });
    } else if (state.mode === 'GameOver') {
      gl.clearColor(0.1, 0.0, 0.1, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      drawString(WIDTH / 2, HEIGHT / 2 - 28, 'the end');
      drawString(WIDTH / 2, HEIGHT / 2 - 6, 'home was ' + homeCity().name.toLowerCase());
      drawString(WIDTH / 2, HEIGHT / 2 + 18, 'press space to replay');
    } else {
      drawStandard();
    }

    // Final blit from 320x240 framebuffer to 960x720 canvas (with modal wobble)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(progSimple.prog);
    bindQuad(progSimple);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fbTex);
    gl.uniform1i(progSimple.uTex, 0);
    gl.uniformMatrix2fv(progSimple.uTransform, false, [1, 0, 0, 1]);
    gl.uniform2f(progSimple.uOffset, 0, 0);
    gl.uniform1f(progSimple.uTick, state.tick);
    gl.uniform2f(progSimple.uTrim, 1, 1);
    gl.uniform2f(progSimple.uRtrim, 1, 1);
    gl.uniform4f(progSimple.uTint, 1, 1, 1, 1);
    if (state.mode === 'Modal') {
      gl.uniform2f(progSimple.uBounce, 5.0 / WIDTH, 0.0);
    } else {
      gl.uniform2f(progSimple.uBounce, 0.0, 0.0);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  function updateHud() {
    if (!state) return;
    if (hudAge) hudAge.textContent = String(state.age);
    if (hudHome) hudHome.textContent = homeCity().name;
    if (hudFocus) hudFocus.textContent = FOCUS[state.focusIdx];
    if (hudHint) {
      if (state.mode === 'Title') hudHint.textContent = 'Press Space or click canvas to begin';
      else if (state.mode === 'Modal') hudHint.textContent = '↑ / ↓ Choose • Enter / Space Confirm';
      else if (state.mode === 'Fly') hudHint.textContent = `Flying to ${homeCity().name}…`;
      else if (state.mode === 'GameOver') hudHint.textContent = `Ended at age ${state.age} in ${homeCity().name} (${state.moves} move${state.moves === 1 ? '' : 's'})`;
      else hudHint.textContent = '↑ / ↓ (or P/S/T/C/W) Switch Focus • New choices unlock as you age';
    }
  }

  function moveFocus(delta) {
    if (state.mode === 'Modal' && state.currentModal) {
      const len = state.currentModal.choices.length;
      state.currentModal.selection = (state.currentModal.selection + delta + len) % len;
      return;
    }
    if (state.mode !== 'Game') return;
    const next = Math.max(0, Math.min(4, state.focusIdx + delta));
    if (isFocusUnlocked(next)) {
      state.focusIdx = next;
      updateHud();
    }
  }

  function confirmAction() {
    if (state.mode === 'Title') {
      state.mode = 'Game';
      state.tick = 0;
      updateHud();
    } else if (state.mode === 'Modal') {
      executeModal();
    } else if (state.mode === 'GameOver') {
      state = makeInitialState(false);
      updateHud();
    }
  }

  window.addEventListener('keypress', (e) => {
    const tag = document.activeElement ? document.activeElement.tagName : '';
    if ((e.code === 'Space' || e.key === ' ' || e.keyCode === 32) && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
      e.preventDefault();
    }
  }, { capture: true, passive: false });

  window.addEventListener('keydown', (e) => {
    if (!state) return;
    const tag = document.activeElement ? document.activeElement.tagName : '';
    const isGameKey = ['ArrowUp', 'ArrowDown', 'Space', 'Enter'].includes(e.code) ||
      ['ArrowUp', 'ArrowDown', ' ', 'Spacebar', 'Enter'].includes(e.key) || e.keyCode === 32;
    if (isGameKey && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
      e.preventDefault();
    }
    if (state.mode === 'Title' && (e.code === 'Space' || e.code === 'Enter')) {
      confirmAction();
      return;
    }
    if (state.mode === 'GameOver' && (e.code === 'Space' || e.code === 'Enter')) {
      confirmAction();
      return;
    }
    if (state.mode === 'Modal') {
      if (e.code === 'ArrowUp' || e.code === 'KeyW') moveFocus(-1);
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') moveFocus(1);
      else if (e.code === 'Enter' || e.code === 'Space') confirmAction();
      return;
    }
    if (state.mode === 'Game') {
      if (e.code === 'ArrowUp') moveFocus(-1);
      else if (e.code === 'ArrowDown') moveFocus(1);
      else if (e.code === 'KeyP') { state.focusIdx = 0; updateHud(); }
      else if (e.code === 'KeyS' && isFocusUnlocked(1)) { state.focusIdx = 1; updateHud(); }
      else if (e.code === 'KeyT' && isFocusUnlocked(2)) { state.focusIdx = 2; updateHud(); }
      else if (e.code === 'KeyC' && isFocusUnlocked(3)) { state.focusIdx = 3; updateHud(); }
      else if (e.code === 'KeyW' && isFocusUnlocked(4)) { state.focusIdx = 4; updateHud(); }
    }
  });

  // Allow clicking canvas for title, focus rows, and modal choices
  canvas.addEventListener('click', (e) => {
    canvas.focus();
    if (!state) return;
    const rect = canvas.getBoundingClientRect();
    const gx = ((e.clientX - rect.left) / rect.width) * WIDTH;
    const gy = ((e.clientY - rect.top) / rect.height) * HEIGHT;

    if (state.mode === 'Title' || state.mode === 'GameOver') {
      confirmAction();
      return;
    }
    if (state.mode === 'Modal' && state.currentModal) {
      const m = state.currentModal;
      for (let i = 0; i < m.choices.length; i++) {
        const cy = HEIGHT / 2 + 10 * i;
        if (Math.abs(gy - cy) <= 6) {
          m.selection = i;
          executeModal();
          return;
        }
      }
      return;
    }
    if (state.mode === 'Game') {
      // Focus box covers roughly x=[219..311], y=[5..75]
      if (gx >= 215 && gx <= 315 && gy >= 8 && gy <= 74) {
        const idx = Math.max(0, Math.min(4, Math.floor((gy - 11) / 11)));
        if (isFocusUnlocked(idx)) {
          state.focusIdx = idx;
          updateHud();
        }
      }
    }
  });

  const btnSpeed = document.getElementById('btn-speed');
  if (btnSpeed) btnSpeed.addEventListener('click', () => {
    speedMult = speedMult === 1 ? 2 : speedMult === 2 ? 4 : 1;
    btnSpeed.textContent = `⏩ Speed: ${speedMult}×`;
  });

  const btnPause = document.getElementById('btn-pause');
  if (btnPause) btnPause.addEventListener('click', () => {
    paused = !paused;
    btnPause.textContent = paused ? '▶ Resume' : '⏸ Pause';
  });

  const btnRestart = document.getElementById('btn-restart');
  if (btnRestart) btnRestart.addEventListener('click', () => {
    paused = false;
    if (btnPause) btnPause.textContent = '⏸ Pause';
    state = makeInitialState(false);
    updateHud();
    canvas.focus();
  });

  const btnFs = document.getElementById('btn-fullscreen');
  if (btnFs) btnFs.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else canvas.requestFullscreen?.();
  });

  const tUp = document.getElementById('touch-up');
  const tDown = document.getElementById('touch-down');
  const tOk = document.getElementById('touch-ok');
  if (tUp) tUp.addEventListener('pointerdown', (e) => { e.preventDefault(); moveFocus(-1); });
  if (tDown) tDown.addEventListener('pointerdown', (e) => { e.preventDefault(); moveFocus(1); });
  if (tOk) tOk.addEventListener('pointerdown', (e) => { e.preventDefault(); confirmAction(); });

  async function boot() {
    try {
      const files = [
        ['water', 'assets/water.png'],
        ['map', 'assets/map.png'],
        ['city_marker', 'assets/city_marker.png'],
        ['home_marker', 'assets/home_marker.png'],
        ['bar', 'assets/bar.png'],
        ['bar_base', 'assets/bar_base.png'],
        ['belonging_label', 'assets/belonging_label.png'],
        ['purpose_label', 'assets/purpose_label.png'],
        ['pride_label', 'assets/pride_label.png'],
        ['relaxation_label', 'assets/relaxation_label.png'],
        ['focus_labels', 'assets/focus_labels.png'],
        ['focus_box', 'assets/focus_box.png'],
        ['numbers', 'assets/numbers.png'],
        ['font', 'assets/font.png'],
        ['age_label', 'assets/age_label.png'],
        ['arrow', 'assets/arrow.png'],
        ['modal_box', 'assets/modal.png'],
        ['title', 'assets/title.png'],
        ['plane', 'assets/airplane.png'],
      ];
      await Promise.all(files.map(([k, p]) => loadTexture(k, p)));

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      state = makeInitialState(true);
      if (statusEl) statusEl.style.display = 'none';
      updateHud();

      let last = performance.now();
      let hudFrames = 0;
      function loop(now) {
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        update(dt);
        render();
        if (++hudFrames % 10 === 0) updateHud();
        requestAnimationFrame(loop);
      }
      requestAnimationFrame(loop);
    } catch (err) {
      if (statusEl) statusEl.textContent = 'Error loading assets: ' + err.message;
    }
  }

  boot();
})();
