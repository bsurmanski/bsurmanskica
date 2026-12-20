(function () {
  "use strict";

  const CANVAS_W = 920;
  const CANVAS_H = 720;
  const FB_W = CANVAS_W / 4; // 230
  const FB_H = CANVAS_H / 4; // 180
  const FIXED_DT = 0.032; // Matches original 31.25 Hz fixed tick

  const Screen = {
    TITLE: 0,
    INSTRUCTIONS: 1,
    GAME: 2,
    WIN: 3,
    LOSE: 4,
  };

  // --- Column-major 4x4 matrix math (matches nalgebra::Matrix4 & WebGL) ---
  function mat4Identity() {
    return new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]);
  }

  function mat4Multiply(a, b) {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      const b0 = b[c * 4];
      const b1 = b[c * 4 + 1];
      const b2 = b[c * 4 + 2];
      const b3 = b[c * 4 + 3];
      out[c * 4]     = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
      out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
      out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
      out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return out;
  }

  function mat4Perspective(aspect, fovy, near, far) {
    const f = 1.0 / Math.tan(fovy / 2.0);
    const nf = 1.0 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0,
    ]);
  }

  function mat4Translate(x, y, z) {
    return new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      x, y, z, 1,
    ]);
  }

  function mat4Scale(s) {
    return new Float32Array([
      s, 0, 0, 0,
      0, s, 0, 0,
      0, 0, s, 0,
      0, 0, 0, 1,
    ]);
  }

  function mat4RotateX(rad) {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return new Float32Array([
      1, 0, 0, 0,
      0, c, s, 0,
      0, -s, c, 0,
      0, 0, 0, 1,
    ]);
  }

  function mat4RotateY(rad) {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return new Float32Array([
      c, 0, -s, 0,
      0, 1, 0, 0,
      s, 0, c, 0,
      0, 0, 0, 1,
    ]);
  }

  function rotateYVecZ(rad, zVal) {
    return {
      x: Math.sin(rad) * zVal,
      y: 0,
      z: Math.cos(rad) * zVal,
    };
  }

  // --- Axis-aligned 3D hitbox (matches collision.rs) ---
  function boxCollides(a, b) {
    return (
      Math.abs(a.px - b.px) < a.rx + b.rx &&
      Math.abs(a.py - b.py) < a.ry + b.ry &&
      Math.abs(a.pz - b.pz) < a.rz + b.rz
    );
  }

  // --- Original GLSL shaders ported cleanly to WebGL1 ---
  const MESH_VS = `
    uniform mat4 matrix;
    attribute vec3 position;
    attribute vec3 normal;
    attribute vec2 uv;
    varying vec2 fuv;
    void main() {
      gl_Position = matrix * vec4(position, 1.0);
      fuv = uv;
    }
  `;

  const MESH_FS = `
    precision mediump float;
    varying vec2 fuv;
    uniform sampler2D t_color;
    void main() {
      gl_FragColor = texture2D(t_color, fuv);
    }
  `;

  const TITLE_VS = `
    attribute vec3 position;
    attribute vec2 uv;
    uniform mat4 matrix;
    varying vec2 texco;
    void main() {
      gl_Position = matrix * vec4(position, 1.0);
      texco = uv;
    }
  `;

  const TITLE_FS = `
    precision mediump float;
    uniform sampler2D tex;
    uniform float tick;
    uniform bool crazy;
    varying vec2 texco;
    void main() {
      float PI = 3.14159265358979323846;
      vec4 c = texture2D(tex, vec2(texco.x + sin(tick * (8.0 * PI) + texco.y * 10.0) / 100.0, texco.y));
      if (crazy) {
        c = vec4(
          abs(c.x * sin(tick * 19.0 + texco.y * 13.0)),
          abs(c.y * sin(tick * 31.0 + texco.y * 17.0)),
          abs(c.z * sin(tick * 7.0  + texco.y * 23.0)),
          1.0
        );
      } else {
        c = vec4(
          abs(c.x * sin(tick * (19.0 / 40.0) + texco.y * 13.0)),
          abs(c.y * sin(tick * (31.0 / 40.0) + texco.y * 17.0)),
          abs(c.z * sin(tick * (7.0  / 40.0) + texco.y * 23.0)),
          1.0
        );
      }
      float res = sin(tick) * 7.0 + 9.0;
      c = floor(c * res) / res;
      c.a = 1.0;
      gl_FragColor = c;
    }
  `;

  const SIMPLE_VS = `
    attribute vec3 position;
    attribute vec2 uv;
    uniform mat4 matrix;
    varying vec2 texco;
    void main() {
      gl_Position = matrix * vec4(position, 1.0);
      texco = uv;
    }
  `;

  const SIMPLE_FS = `
    precision mediump float;
    uniform sampler2D tex;
    uniform bool crazy;
    uniform bool boring;
    uniform float tick;
    varying vec2 texco;
    void main() {
      float PI = 3.14159265358979323846;
      vec4 c = vec4(1.0);
      float x = texco.x * 2.0 - 1.0;
      float xx = x * x;
      float xxxx = xx * xx;
      float texcox = -xxxx + 1.0;
      if (crazy) {
        c = texture2D(tex, vec2(texco.x + texcox * sin(tick * PI * 16.0 + texco.y * 16.0) / 100.0, texco.y));
        c.r = c.g + c.b;
        c.g = sin(tick * 23.0) * c.r + sin(tick * 5.0) * c.g + sin(tick * 11.0) * c.b;
        if (c.r < 0.5) c.b = 0.2;
        else c.b = 0.7;
      } else if (boring) {
        c = texture2D(tex, texco);
      } else {
        c = texture2D(tex, vec2(texco.x + texcox * sin(tick * 20.0 + texco.y * 20.0) / 100.0, texco.y));
      }
      c.a = 1.0;
      gl_FragColor = c;
    }
  `;

  // --- WebGL Helpers ---
  function compileShader(gl, type, src) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error("Shader compile error: " + gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const prog = gl.createProgram();
    gl.attachShader(prog, compileShader(gl, gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(prog, compileShader(gl, gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error("Program link error: " + gl.getProgramInfoLog(prog));
    }
    return {
      handle: prog,
      attribs: {
        position: gl.getAttribLocation(prog, "position"),
        normal: gl.getAttribLocation(prog, "normal"),
        uv: gl.getAttribLocation(prog, "uv"),
      },
      uniforms: {
        matrix: gl.getUniformLocation(prog, "matrix"),
        t_color: gl.getUniformLocation(prog, "t_color"),
        tex: gl.getUniformLocation(prog, "tex"),
        tick: gl.getUniformLocation(prog, "tick"),
        crazy: gl.getUniformLocation(prog, "crazy"),
        boring: gl.getUniformLocation(prog, "boring"),
      },
    };
  }

  // Binary .mdl loader (32B header + nverts*32B vertices + nfaces*6B triangle indices)
  async function loadMdl(gl, url) {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error("Failed to load mesh: " + url);
    const buf = await resp.arrayBuffer();
    const dv = new DataView(buf);
    if (dv.getUint8(0) !== 77 || dv.getUint8(1) !== 68 || dv.getUint8(2) !== 76) {
      throw new Error("Invalid MDL magic in " + url);
    }
    const nverts = dv.getUint32(4, true);
    const nfaces = dv.getUint32(8, true);

    // Unpack interleaved float32 array [px, py, pz, nx, ny, nz, u, v]
    const vdata = new Float32Array(nverts * 8);
    let offset = 32;
    for (let i = 0; i < nverts; i++) {
      const base = i * 8;
      vdata[base]     = dv.getFloat32(offset, true);
      vdata[base + 1] = dv.getFloat32(offset + 4, true);
      vdata[base + 2] = dv.getFloat32(offset + 8, true);
      vdata[base + 3] = dv.getInt16(offset + 12, true) / 32767.0;
      vdata[base + 4] = dv.getInt16(offset + 14, true) / 32767.0;
      vdata[base + 5] = dv.getInt16(offset + 16, true) / 32767.0;
      vdata[base + 6] = dv.getUint16(offset + 18, true) / 65535.0;
      vdata[base + 7] = dv.getUint16(offset + 20, true) / 65535.0;
      offset += 32;
    }

    const idata = new Uint16Array(nfaces * 3);
    for (let i = 0; i < nfaces * 3; i++) {
      idata[i] = dv.getUint16(offset + i * 2, true);
    }

    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, vdata, gl.STATIC_DRAW);

    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idata, gl.STATIC_DRAW);

    return { vbo, ibo, nelems: nfaces * 3 };
  }

  function isPow2(v) {
    return (v & (v - 1)) === 0;
  }

  function loadTexture(gl, url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        const wrap = isPow2(img.width) && isPow2(img.height) ? gl.REPEAT : gl.CLAMP_TO_EDGE;
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
        resolve(tex);
      };
      img.onerror = () => reject(new Error("Failed to load texture: " + url));
      img.src = url;
    });
  }

  // --- Web Audio Sound Engine ---
  class AudioEngine {
    constructor(baseUrl) {
      this.baseUrl = baseUrl;
      this.ctx = null;
      this.buffers = {};
      this.rawData = {};
      this.muted = false;
      this.musicTimer = 0;
      this.hitCount = 1;
      this.loadingPromise = null;
    }

    async preload() {
      const names = ["hop", "munch", "girldead", "bonk1", "boop1", "boop2", "boop3", "boop4", "boop5"];
      await Promise.all(
        names.map(async (name) => {
          const resp = await fetch(`${this.baseUrl}audio/${name}.wav`);
          if (resp.ok) {
            this.rawData[name] = await resp.arrayBuffer();
          }
        })
      );
    }

    unlock() {
      if (this.muted) return;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this.decodeAll();
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
    }

    async decodeAll() {
      if (!this.ctx || this.loadingPromise) return;
      this.loadingPromise = Promise.all(
        Object.entries(this.rawData).map(async ([name, arr]) => {
          try {
            this.buffers[name] = await this.ctx.decodeAudioData(arr.slice(0));
          } catch (_) {}
        })
      );
      await this.loadingPromise;
    }

    play(name, volume = 0.5) {
      if (this.muted || !this.ctx || this.ctx.state !== "running") return;
      const buf = this.buffers[name];
      if (!buf) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const gain = this.ctx.createGain();
      gain.gain.value = volume;
      src.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(0);
    }

    updateMusic(dt) {
      this.musicTimer -= dt;
      if (this.musicTimer < 0.0) {
        this.hitCount += 1;
        this.musicTimer = 0.5;
        if (this.hitCount % 2 === 0) {
          this.hitCount -= 2;
          this.play("bonk1", 0.35);
        } else {
          const idx = Math.min(5, Math.floor(Math.random() * 5) + 1);
          this.play("boop" + idx, 0.32);
        }
      }
    }

    setMuted(m) {
      this.muted = m;
      if (!m) this.unlock();
    }
  }

  // --- DrawContext (mirrors draw_context.rs) ---
  class DrawContext {
    constructor(gl, quadMesh) {
      this.gl = gl;
      this.quad = quadMesh;
      this.crazy = false;
      this.boring = false;
      this.persp = mat4Perspective(1.0, Math.PI / 2.0, 1.0, 10000.0);

      gl.frontFace(gl.CW);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);

      this.meshProg = createProgram(gl, MESH_VS, MESH_FS);
      this.titleProg = createProgram(gl, TITLE_VS, TITLE_FS);
      this.simpleProg = createProgram(gl, SIMPLE_VS, SIMPLE_FS);

      // Low-res offscreen framebuffer (230 x 180) for authentic chunky retro pixels
      this.fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);

      this.fbColorTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.fbColorTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, FB_W, FB_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fbColorTex, 0);

      this.fbDepth = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.fbDepth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, FB_W, FB_H);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.fbDepth);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    bindMeshAttributes(prog, mesh) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
      if (prog.attribs.position >= 0) {
        gl.enableVertexAttribArray(prog.attribs.position);
        gl.vertexAttribPointer(prog.attribs.position, 3, gl.FLOAT, false, 32, 0);
      }
      if (prog.attribs.normal >= 0) {
        gl.enableVertexAttribArray(prog.attribs.normal);
        gl.vertexAttribPointer(prog.attribs.normal, 3, gl.FLOAT, false, 32, 12);
      }
      if (prog.attribs.uv >= 0) {
        gl.enableVertexAttribArray(prog.attribs.uv);
        gl.vertexAttribPointer(prog.attribs.uv, 2, gl.FLOAT, false, 32, 24);
      }
    }

    cullFaces(enable) {
      if (enable) this.gl.enable(this.gl.CULL_FACE);
      else this.gl.disable(this.gl.CULL_FACE);
    }

    clearBuffer() {
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
      gl.viewport(0, 0, FB_W, FB_H);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    }

    clearDepth() {
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
      gl.viewport(0, 0, FB_W, FB_H);
      gl.clear(gl.DEPTH_BUFFER_BIT);
    }

    runMeshProgram(mesh, tex, mv) {
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
      gl.viewport(0, 0, FB_W, FB_H);
      gl.useProgram(this.meshProg.handle);
      this.bindMeshAttributes(this.meshProg, mesh);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(this.meshProg.uniforms.t_color, 0);
      const mvp = mat4Multiply(this.persp, mv);
      gl.uniformMatrix4fv(this.meshProg.uniforms.matrix, false, mvp);
      gl.drawElements(gl.TRIANGLES, mesh.nelems, gl.UNSIGNED_SHORT, 0);
    }

    runTitleProgram(tex, view, tick) {
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
      gl.viewport(0, 0, FB_W, FB_H);
      gl.useProgram(this.titleProg.handle);
      this.bindMeshAttributes(this.titleProg, this.quad);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(this.titleProg.uniforms.tex, 0);
      gl.uniform1f(this.titleProg.uniforms.tick, tick);
      gl.uniform1i(this.titleProg.uniforms.crazy, this.crazy ? 1 : 0);
      const mvp = mat4Multiply(this.persp, view);
      gl.uniformMatrix4fv(this.titleProg.uniforms.matrix, false, mvp);
      gl.drawElements(gl.TRIANGLES, this.quad.nelems, gl.UNSIGNED_SHORT, 0);
    }

    runDeferredProgram(tick) {
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, CANVAS_W, CANVAS_H);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.simpleProg.handle);
      this.bindMeshAttributes(this.simpleProg, this.quad);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fbColorTex);
      gl.uniform1i(this.simpleProg.uniforms.tex, 0);
      gl.uniform1i(this.simpleProg.uniforms.crazy, this.crazy ? 1 : 0);
      gl.uniform1i(this.simpleProg.uniforms.boring, this.boring ? 1 : 0);
      gl.uniform1f(this.simpleProg.uniforms.tick, tick);
      gl.uniformMatrix4fv(this.simpleProg.uniforms.matrix, false, this.persp);
      gl.drawElements(gl.TRIANGLES, this.quad.nelems, gl.UNSIGNED_SHORT, 0);
    }
  }

  // --- Entities (1:1 port of src/*.rs + wall clamping from man.wl) ---
  function drawEntity(ctx, view, entity, assets) {
    const m = mat4Multiply(
      mat4Multiply(
        mat4Translate(entity.px, entity.py, entity.pz),
        mat4Scale(entity.getScale())
      ),
      mat4RotateY(entity.rotation)
    );
    ctx.runMeshProgram(assets.meshes[entity.meshName], assets.textures[entity.texName], mat4Multiply(view, m));
  }

  class DuckMan {
    constructor(audio) {
      this.audio = audio;
      this.meshName = "pillduck";
      this.texName = "pillduck";
      this.reset();
    }

    reset() {
      this.px = 0;
      this.py = 0;
      this.pz = 0;
      this.rotation = 0;
      this.scale = 0.1;
      this.nummyTimer = 0;
      this.tick = 0;
      this.dead = false;
      this.moved = false;
    }

    getScale() {
      return this.scale;
    }

    getHitbox() {
      return {
        px: this.px,
        py: this.py,
        pz: this.pz,
        rx: 0.9 * this.scale,
        ry: 1.3 * this.scale,
        rz: 0.9 * this.scale,
      };
    }

    rotate(r) {
      this.rotation += r;
    }

    step() {
      let speed = -0.2 * Math.sqrt(this.scale);
      if (this.nummyTimer > 0) speed *= 1.5;
      const dv = rotateYVecZ(this.rotation, speed);
      this.px += dv.x;
      this.pz += dv.z;
      this.moved = true;
    }

    eat(e) {
      this.scale += e.nummies;
      this.nummyTimer += e.yummyNummies;
      this.audio.play("munch", 0.55);
      if (e.isGirl) {
        this.audio.play("girldead", 0.75);
      }
    }

    kill() {
      this.dead = true;
    }

    update(dt) {
      const inflection =
        Math.cos(this.tick * 20.0) < 0.0 && Math.cos((this.tick + dt) * 20.0) > 0.0;
      this.tick += dt;

      const targety = this.moved ? Math.abs(Math.sin(this.tick * 10.0)) / 4.0 : 0.0;
      this.py += (targety - this.py) * 0.6;

      if (inflection && this.moved) {
        this.audio.play("hop", 0.25);
      }
      if (this.nummyTimer > 0) {
        this.nummyTimer = Math.max(0, this.nummyTimer - dt);
      }
      this.moved = false;

      // Room boundary clamp from original man.wl
      const limit = Math.max(1.0, 10.0 - this.scale / 2.0);
      if (this.px > limit) this.px = limit;
      if (this.px < -limit) this.px = -limit;
      if (this.pz > limit) this.pz = limit;
      if (this.pz < -limit) this.pz = -limit;
    }
  }

  class Crumb {
    constructor(pos, rot) {
      this.px = pos.x; this.py = pos.y; this.pz = pos.z;
      this.rotation = rot;
      this.dead = false;
      this.nummies = 0.005;
      this.yummyNummies = 0;
      this.meshName = "crumb";
      this.texName = "crumb";
    }
    getScale() { return 1.0; }
    getHitbox() { return { px: this.px, py: this.py, pz: this.pz, rx: 0.1, ry: 0.1, rz: 0.1 }; }
    update(dt) {
      this.rotation += 3.0 * dt;
      this.py = (Math.sin(this.rotation) / 2.0 + 0.5) / 10.0;
    }
    onCollision(man) {
      if (!this.dead) {
        this.dead = true;
        man.eat(this);
      }
    }
  }

  class Carrot {
    constructor(pos, rot) {
      this.px = pos.x; this.py = pos.y; this.pz = pos.z;
      this.rotation = rot;
      this.dead = false;
      this.nummies = 0.15;
      this.yummyNummies = 0;
      this.meshName = "carrot";
      this.texName = "carrot";
    }
    getScale() { return 1.0; }
    getHitbox() { return { px: this.px, py: this.py, pz: this.pz, rx: 1.0, ry: 0.98, rz: 0.86 }; }
    update() {}
    onCollision(man) {
      if (!this.dead && man.scale * 2.2 > 1.5) {
        this.dead = true;
        man.eat(this);
      }
    }
  }

  class Cliffbar {
    constructor(pos, rot) {
      this.px = pos.x; this.py = pos.y; this.pz = pos.z;
      this.rotation = rot;
      this.dead = false;
      this.nummies = 0.1;
      this.yummyNummies = 10.0;
      this.meshName = "cliffbar";
      this.texName = "cliffbar";
    }
    getScale() { return 1.0; }
    getHitbox() { return { px: this.px, py: this.py, pz: this.pz, rx: 0.5, ry: 0.5, rz: 0.5 }; }
    update(dt) {
      this.rotation += 3.2 * dt;
      this.py = (Math.sin(this.rotation) / 2.0 + 0.5) / 10.0;
    }
    onCollision(man) {
      if (!this.dead && man.scale > 0.4) {
        this.dead = true;
        man.eat(this);
      }
    }
  }

  class Grub {
    constructor(pos, rot) {
      this.px = pos.x; this.py = pos.y; this.pz = pos.z;
      this.rotation = rot;
      this.timer = 0;
      this.scale = 0.5 + Math.random();
      this.state = 0;
      this.spin = 1;
      this.dead = false;
      this.nummies = 0.06;
      this.yummyNummies = 0;
      this.meshName = "grub";
      this.texName = "grub";
    }
    getScale() { return this.scale; }
    getHitbox() { return { px: this.px, py: this.py, pz: this.pz, rx: 0.3, ry: 0.2, rz: 0.3 }; }
    update(dt) {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.state = this.state === 0 ? 1 : 0;
        if (Math.random() > 0.4) this.spin = -this.spin;
        this.timer = Math.random() * 3.0;
      }
      if (this.state === 0) {
        this.rotation += 10.0 * dt * this.spin;
      } else {
        const dv = rotateYVecZ(this.rotation, -6.4 * dt * Math.sqrt(this.scale));
        this.px += dv.x;
        this.pz += dv.z;
        if (this.px < -9 || this.px > 9 || this.pz < -9 || this.pz > 9) {
          if (dv.x * this.px + dv.z * this.pz > 0) {
            this.state = 0;
            this.timer /= 2.0;
          }
        }
      }
    }
    onCollision(man) {
      if (this.dead) return;
      if (man.scale * 2.2 > this.scale * 0.4) {
        this.dead = true;
        man.eat(this);
      } else {
        man.kill();
      }
    }
  }

  class Mouse {
    constructor(pos, rot) {
      this.px = pos.x; this.py = pos.y; this.pz = pos.z;
      this.rotation = rot;
      this.timer = 0;
      this.spin = 1;
      this.dead = false;
      this.nummies = 0.15;
      this.yummyNummies = 0;
      this.meshName = "mouse";
      this.texName = "mouse";
    }
    getScale() { return 1.0; }
    getHitbox() { return { px: this.px, py: this.py, pz: this.pz, rx: 0.9, ry: 0.9, rz: 0.9 }; }
    update(dt) {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.spin = -this.spin;
        this.timer = Math.random() * 3.0;
      }
      this.rotation += 4.8 * dt * this.spin;
      const dv = rotateYVecZ(this.rotation, -3.2 * dt);
      this.px += dv.x;
      this.pz += dv.z;
      if (this.px < -9 || this.px > 9 || this.pz < -9 || this.pz > 9) {
        if (dv.x * this.px + dv.z * this.pz > 0) {
          this.timer /= 2.0;
          this.rotation -= Math.PI;
        }
      }
    }
    onCollision(man) {
      if (this.dead) return;
      if (man.scale * 2.2 > 1.6) {
        this.dead = true;
        man.eat(this);
      } else {
        man.kill();
      }
    }
  }

  class Girl {
    constructor(pos, rot) {
      this.px = pos.x; this.py = pos.y; this.pz = pos.z;
      this.rotation = rot;
      this.tick = 0;
      this.timer = 0;
      this.internalScale = 1.5;
      this.state = 0;
      this.spin = 1;
      this.dead = false;
      this.nummies = 0.07;
      this.yummyNummies = 0;
      this.isGirl = true;
      this.meshName = "pillduck";
      this.texName = "girlduck";
    }
    getScale() { return 1.0; }
    getHitbox() { return { px: this.px, py: this.py, pz: this.pz, rx: 1.2, ry: 2.5, rz: 1.2 }; }
    update(dt) {
      this.tick += dt;
      this.timer -= dt;
      const targety = Math.abs(Math.sin(this.tick * 10.0)) / 4.0;
      if (this.timer <= 0) {
        this.state = this.state === 0 ? 1 : 0;
        if (Math.random() > 0.4) this.spin = -this.spin;
        this.timer = this.state === 0 ? Math.random() * 1.5 : Math.random() * 3.0;
      }
      if (this.state === 0) {
        this.rotation += 8.0 * dt * this.spin;
        if (Math.random() > 0.95) this.spin = -this.spin;
      } else {
        this.rotation += 3.2 * dt * this.spin;
        if (Math.random() > 0.96) this.spin = -this.spin;
        const dv = rotateYVecZ(this.rotation, -1.6 * dt * Math.sqrt(this.internalScale));
        this.px += dv.x;
        this.pz += dv.z;
        this.py += (targety - this.py) * 0.6;
        if (this.px < -9 || this.px > 9 || this.pz < -9 || this.pz > 9) {
          if (dv.x * this.px + dv.z * this.pz > 0) {
            this.state = 0;
            this.timer /= 2.0;
          }
        }
      }
    }
    onCollision(man) {
      if (this.dead) return;
      if (man.scale * 2.2 > 1.5) {
        this.dead = true;
        man.eat(this);
      } else {
        man.kill();
      }
    }
  }

  class Cookie {
    constructor(pos, falls) {
      this.px = pos.x; this.py = pos.y; this.pz = pos.z;
      this.vx = 0; this.vy = 0; this.vz = 0;
      this.tick = 0;
      this.falls = falls;
      this.dead = false;
      this.nummies = 0.01;
      this.yummyNummies = 0;
    }
    getHitbox() { return { px: this.px, py: this.py, pz: this.pz, rx: 0.25, ry: 0.25, rz: 0.25 }; }
    update(dt) {
      this.tick += dt;
      if (this.falls) {
        if (this.py > 1.0) {
          this.vy -= 0.64 * dt;
          this.py += this.vy;
        } else {
          this.vy *= -0.7;
          this.py = 1.01;
        }
      }
    }
    onCollision(man) {
      if (!this.dead) {
        this.dead = true;
        man.eat(this);
      }
    }
    draw(ctx, view, assets) {
      const model = mat4Multiply(
        mat4Multiply(
          mat4Multiply(mat4Scale(2.0), mat4Translate(this.px, this.py, this.pz)),
          mat4RotateY(this.tick * 2.0)
        ),
        mat4RotateX(0.71)
      );
      ctx.runMeshProgram(assets.meshes.cookie, assets.textures.cookie, mat4Multiply(view, model));
    }
  }

  function randomPos(avoidCenter) {
    for (let attempt = 0; attempt < 20; attempt++) {
      const x = Math.random() * 18.0 - 9.0;
      const z = Math.random() * 18.0 - 9.0;
      if (!avoidCenter || x * x + z * z > 12.0) {
        return { x, y: 0, z };
      }
    }
    return { x: 6.0, y: 0, z: -6.0 };
  }

  function randomRot() {
    return Math.random() * 6.0;
  }

  function initEntities() {
    const list = [];
    for (let i = 0; i < 40; i++) list.push(new Crumb(randomPos(false), randomRot()));
    for (let i = 0; i < 3; i++) list.push(new Carrot(randomPos(false), randomRot()));
    for (let i = 0; i < 2; i++) list.push(new Mouse(randomPos(true), randomRot()));
    for (let i = 0; i < 5; i++) list.push(new Grub(randomPos(true), randomRot()));
    list.push(new Girl(randomPos(true), randomRot()));
    for (let i = 0; i < 2; i++) list.push(new Cliffbar(randomPos(false), randomRot()));
    return list;
  }

  // --- Main Bootstrap ---
  async function boot() {
    const canvas = document.getElementById("cookies-canvas");
    if (!canvas) return;
    const baseUrl = canvas.dataset.assetsBase || "/games/who-ate-my-cookies/";
    const statusEl = document.getElementById("cookies-status");
    const hudSize = document.getElementById("hud-size");
    const hudLeft = document.getElementById("hud-left");
    const hudBoost = document.getElementById("hud-boost");
    const hudScreen = document.getElementById("hud-screen");

    const gl = canvas.getContext("webgl", { antialias: false, alpha: false }) ||
               canvas.getContext("experimental-webgl", { antialias: false, alpha: false });
    if (!gl) {
      if (statusEl) statusEl.textContent = "WebGL is not supported in this browser.";
      return;
    }

    const audio = new AudioEngine(baseUrl);

    const meshNames = ["carrot", "cliffbar", "cookie", "crumb", "grub", "house_inside", "mouse", "pillduck", "unit_quad"];
    const texNames = ["carrot", "cliffbar", "cookie", "crumb", "pillduck", "girlduck", "grub", "house_inside", "mouse", "title", "instructions", "win", "lose"];

    const assets = { meshes: {}, textures: {} };
    try {
      await Promise.all([
        ...meshNames.map(async (n) => {
          assets.meshes[n] = await loadMdl(gl, `${baseUrl}models/${n}.mdl`);
        }),
        ...texNames.map(async (n) => {
          assets.textures[n] = await loadTexture(gl, `${baseUrl}textures/${n}.png`);
        }),
        audio.preload(),
      ]);
    } catch (err) {
      if (statusEl) statusEl.textContent = "Failed to load game assets: " + err.message;
      return;
    }

    if (statusEl) statusEl.style.display = "none";

    const draw = new DrawContext(gl, assets.meshes.unit_quad);
    const man = new DuckMan(audio);
    const titleCookie = new Cookie({ x: 0, y: 0, z: 0 }, false);

    let where = Screen.TITLE;
    let entities = [];
    let winCookie = null;
    let view = mat4Identity();
    let tick = 0;

    const keys = { left: false, right: false, up: false };
    let advanceRequested = false;

    function startNewRun() {
      entities = initEntities();
      winCookie = null;
      man.reset();
      where = Screen.GAME;
    }

    function advanceScreen() {
      audio.unlock();
      if (where === Screen.TITLE) {
        where = Screen.INSTRUCTIONS;
      } else if (where === Screen.INSTRUCTIONS) {
        startNewRun();
      } else if (where === Screen.WIN) {
        man.reset();
        where = Screen.TITLE;
      } else if (where === Screen.LOSE) {
        man.reset();
        where = Screen.INSTRUCTIONS;
      }
    }

    // Keyboard input
    window.addEventListener("keydown", (e) => {
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;

      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", " "].includes(e.key) || e.code === "Space") {
        e.preventDefault();
      }
      audio.unlock();

      if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = true;
      if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = true;
      if (e.code === "ArrowUp" || e.code === "KeyW") keys.up = true;
      if ((e.code === "Space" || e.code === "Enter") && !e.repeat) {
        advanceRequested = true;
      }
      if (e.code === "KeyX" && !e.repeat) {
        draw.crazy = !draw.crazy;
        syncButtons();
      }
      if (e.code === "KeyZ" && !e.repeat) {
        draw.boring = !draw.boring;
        syncButtons();
      }
      if (e.code === "KeyM" && !e.repeat) {
        audio.setMuted(!audio.muted);
        syncButtons();
      }
    });

    window.addEventListener("keyup", (e) => {
      if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = false;
      if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = false;
      if (e.code === "ArrowUp" || e.code === "KeyW") keys.up = false;
    });

    window.addEventListener("blur", () => {
      keys.left = keys.right = keys.up = false;
    });

    canvas.addEventListener("click", () => {
      canvas.focus();
      if (where !== Screen.GAME) advanceScreen();
      else audio.unlock();
    });

    // UI toolbar buttons
    const btnMute = document.getElementById("btn-cookies-mute");
    const btnBoring = document.getElementById("btn-cookies-wiggle");
    const btnCrazy = document.getElementById("btn-cookies-crazy");
    const btnRestart = document.getElementById("btn-cookies-restart");
    const btnFullscreen = document.getElementById("btn-cookies-fullscreen");

    function syncButtons() {
      if (btnMute) btnMute.textContent = audio.muted ? "🔇 Sound: Off" : "🔊 Sound: On";
      if (btnBoring) btnBoring.textContent = draw.boring ? "〰️ Wiggle: Off" : "〰️ Wiggle: On";
      if (btnCrazy) btnCrazy.classList.toggle("active", draw.crazy);
    }

    if (btnMute) {
      btnMute.addEventListener("click", () => {
        audio.setMuted(!audio.muted);
        syncButtons();
      });
    }
    if (btnBoring) {
      btnBoring.addEventListener("click", () => {
        draw.boring = !draw.boring;
        syncButtons();
      });
    }
    if (btnCrazy) {
      btnCrazy.addEventListener("click", () => {
        draw.crazy = !draw.crazy;
        syncButtons();
      });
    }
    if (btnRestart) {
      btnRestart.addEventListener("click", () => {
        audio.unlock();
        startNewRun();
      });
    }
    if (btnFullscreen) {
      btnFullscreen.addEventListener("click", () => {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else if (canvas.requestFullscreen) {
          canvas.requestFullscreen().catch(() => {});
        }
      });
    }

    // Touch controls for mobile devices
    function bindHoldButton(id, keyName) {
      const el = document.getElementById(id);
      if (!el) return;
      const down = (e) => { e.preventDefault(); audio.unlock(); keys[keyName] = true; };
      const up = (e) => { e.preventDefault(); keys[keyName] = false; };
      el.addEventListener("pointerdown", down);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
      el.addEventListener("pointerleave", up);
    }
    bindHoldButton("touch-left", "left");
    bindHoldButton("touch-up", "up");
    bindHoldButton("touch-right", "right");
    const touchAction = document.getElementById("touch-action");
    if (touchAction) {
      touchAction.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        advanceScreen();
      });
    }

    syncButtons();

    function stepSimulation(dt) {
      tick += dt;

      if (advanceRequested) {
        advanceRequested = false;
        if (where !== Screen.GAME) advanceScreen();
      }

      if (where === Screen.TITLE) {
        titleCookie.update(dt);
      } else if (where === Screen.GAME) {
        if (keys.left) man.rotate(0.25);
        if (keys.right) man.rotate(-0.25);
        if (keys.up) man.step();

        man.update(dt);
        const manHitbox = man.getHitbox();
        for (let i = 0; i < entities.length; i++) {
          const e = entities[i];
          e.update(dt);
          if (boxCollides(manHitbox, e.getHitbox())) {
            e.onCollision(man);
          }
        }

        if (man.dead) {
          where = Screen.LOSE;
        }

        entities = entities.filter((e) => !e.dead);

        if (entities.length === 0 && where === Screen.GAME) {
          if (!winCookie) {
            winCookie = new Cookie({ x: 0, y: 15, z: 0 }, true);
          }
          winCookie.update(dt);
          if (boxCollides(man.getHitbox(), winCookie.getHitbox())) {
            winCookie.onCollision(man);
          }
          if (winCookie.dead) {
            where = Screen.WIN;
            winCookie = null;
          }
        }

        view = mat4Multiply(
          mat4RotateX(0.5),
          mat4Translate(-man.px, -6.0 * man.scale - 1.0, -8.0 * man.scale - man.pz - 1.0)
        );
      }

      if (!man.dead) {
        audio.updateMusic(man.nummyTimer > 0 ? dt * 2.0 : dt);
      }
    }

    function render() {
      draw.clearBuffer();

      if (where === Screen.TITLE) {
        draw.runTitleProgram(assets.textures.title, mat4Identity(), tick);
        draw.clearDepth();
        titleCookie.draw(draw, mat4Translate(0, 0, -5.0), assets);
      } else if (where === Screen.INSTRUCTIONS) {
        draw.runTitleProgram(assets.textures.instructions, mat4Identity(), tick);
      } else if (where === Screen.GAME) {
        draw.cullFaces(true);
        draw.runMeshProgram(assets.meshes.house_inside, assets.textures.house_inside, view);
        draw.cullFaces(false);

        drawEntity(draw, view, man, assets);
        for (let i = 0; i < entities.length; i++) {
          drawEntity(draw, view, entities[i], assets);
        }
        if (winCookie) {
          winCookie.draw(draw, view, assets);
        }
      } else if (where === Screen.WIN) {
        draw.runTitleProgram(assets.textures.win, mat4Identity(), tick);
      } else if (where === Screen.LOSE) {
        draw.runTitleProgram(assets.textures.lose, mat4Identity(), tick);
      }

      draw.runDeferredProgram(tick);

      // Update external HUD
      if (hudSize) hudSize.textContent = man.scale.toFixed(2);
      if (hudLeft) {
        if (where === Screen.GAME) {
          hudLeft.textContent = entities.length > 0 ? String(entities.length) : "COOKIE!";
        } else {
          hudLeft.textContent = "—";
        }
      }
      if (hudBoost) {
        hudBoost.style.display = where === Screen.GAME && man.nummyTimer > 0 ? "inline-block" : "none";
      }
      if (hudScreen) {
        const labels = {
          [Screen.TITLE]: "Press Space or click canvas to start",
          [Screen.INSTRUCTIONS]: "Press Space or click canvas to play",
          [Screen.GAME]: "Arrow Keys / WASD to move · Eat smaller things!",
          [Screen.WIN]: "You ate everything! Press Space to return to title",
          [Screen.LOSE]: "Too big! Press Space to try again",
        };
        hudScreen.textContent = labels[where] || "";
      }
    }

    let lastTime = performance.now();
    let accumulator = 0;

    function loop(now) {
      const frameDt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      accumulator += frameDt;
      while (accumulator >= FIXED_DT) {
        stepSimulation(FIXED_DT);
        accumulator -= FIXED_DT;
      }
      render();
      requestAnimationFrame(loop);
    }

    render();
    requestAnimationFrame(loop);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
