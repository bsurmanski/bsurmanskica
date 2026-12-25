(function () {
  'use strict';

  const canvas = document.getElementById('game-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const ASSETS = canvas.dataset.assetsBase || '/games/surveillance/';

  const hudForm = document.getElementById('hud-form');
  const hudScale = document.getElementById('hud-scale');
  const hudHint = document.getElementById('hud-hint');
  const statusEl = document.getElementById('game-status');

  const SCREENX = 320;
  const SCREENY = 240;
  const PI = Math.PI;
  const TOP = 3.0 * PI / 2.0;
  const NOISE_RATIO = 0.1;
  const ROUGHNESS = 10;

  // Offscreen 320x240 buffer for crisp pixel rendering
  const off = document.createElement('canvas');
  off.width = SCREENX;
  off.height = SCREENY;
  const octx = off.getContext('2d');
  const imgData = octx.createImageData(SCREENX, SCREENY);

  const STATE = {
    ELEPHANT: 0,
    MAN: 1,
    SNAKE: 2,
    BEE: 3,
    ANT: 4,
    EGG: 5,
    BLANK: 6,
  };
  const STATE_NAMES = ['Elephant', 'Man', 'Snake', 'Bee', 'Ant', 'Egg', 'Ascended'];
  const ANIM_COUNTS = [2, 4, 2, 2, 2, 3, 1];
  const SPRITE_BASES = ['elephant', 'man', 'snake', 'bee', 'ant', 'egg', 'blank'];

  const scaleArr = new Float64Array(7);
  const speedArr = new Float64Array(7);
  scaleArr[0] = 0.025;
  speedArr[0] = 0.005;
  for (let i = 1; i < 7; i++) {
    scaleArr[i] = scaleArr[i - 1] / 8.0;
    speedArr[i] = speedArr[i - 1] / 4.0;
  }

  let seed = (Math.random() * 0x7fffffff) | 0;
  let radius = 40.0;
  let easeRadius = 150.0;
  let angle = 0.0;
  let xoffset = 0.0;
  let yoffset = 0.0;
  let inTitle = true;
  let crtFlicker = false;
  let flickerToggle = 0;

  let player = null;
  let particles = [];
  let sprites = [];
  let titleImg = null;

  const keys = Object.create(null);

  // Faithful port of planet.c deterministic noise
  function randnum(x) {
    x = (x + seed) | 0;
    x = ((x << 13) ^ x) | 0;
    const x2 = Math.imul(x, x);
    const inner = (Math.imul(x2, 15731) + 789221) | 0;
    const n = (Math.imul(x, inner) + 1376312589) & 0x7fffffff;
    return 1.0 - n / 1073741824.0;
  }

  function sCurve(t) {
    return t * t * t * (10.0 + t * (-15.0 + 6.0 * t));
  }

  function noise1(x) {
    const flx = Math.floor(x);
    const dx0 = randnum(flx);
    const dx1 = randnum(flx + 1);
    const t = sCurve(x - flx);
    return dx0 + t * (dx1 - dx0);
  }

  function terb(x, n) {
    let sum = 0.0;
    for (let i = 1 << n; i > 0; i >>= 1) {
      sum += Math.abs(noise1(x * i) / i);
    }
    return sum;
  }

  function noiseLoop(x) {
    // Wrap x into [0, 2*PI) to avoid drift over long walks
    const twoPi = 2.0 * PI;
    let wx = x % twoPi;
    if (wx < 0) wx += twoPi;
    const n0 = terb(wx, ROUGHNESS);
    const n1 = terb(wx - twoPi, ROUGHNESS);
    return (((twoPi - wx) * n0) + (wx * n1)) / twoPi;
  }

  function planetGetRadius(rad) {
    return radius + radius * noiseLoop(rad) * NOISE_RATIO;
  }

  function planetGetSlope(rad) {
    const dr = 5.0 / radius;
    const p0 = noiseLoop(rad - dr) * NOISE_RATIO;
    const p1 = noiseLoop(rad + dr) * NOISE_RATIO;
    const dx = 10.0 * dr;
    const dy = p1 - p0;
    return -Math.atan2(dy, dx);
  }

  function createPlayer(initialState) {
    easeRadius = 1.0 / scaleArr[initialState];
    return {
      state: initialState,
      activeSprite: 0,
      left: false,
      rebirth: true,
      crack: false,
      animate: false,
      life: 1000,
      lastAnimTime: performance.now(),
    };
  }

  function actorKill(p) {
    if (!p.rebirth && p.state !== 0 && p.state !== STATE.BLANK) {
      p.state -= 1;
      p.rebirth = true;
      p.crack = false;
      p.activeSprite = 0;
      easeRadius = 1.0 / scaleArr[p.state];
      p.life = 1000;
      particles.length = 0;
    } else if (p.state === 0 && !p.rebirth) {
      p.state = STATE.BLANK;
      p.life = 1000;
      p.activeSprite = 0;
      particles.length = 0;
    }
  }

  function resetGame(showTitle) {
    seed = (Math.random() * 0x7fffffff) | 0;
    radius = 1.0 / scaleArr[0];
    angle = 0.0;
    particles = [];
    player = createPlayer(STATE.ANT);
    inTitle = !!showTitle;
    updateHud();
  }

  function addParticle(px, py) {
    let theta = 0;
    if (Math.abs(px) > 1e-6 || Math.abs(py) > 1e-6) {
      theta = Math.atan2(py, px);
    }
    particles.push({
      x: px,
      y: py,
      lastX: px,
      lastY: py,
      vx: 0,
      vy: 0,
      ax: -Math.cos(theta) / 500.0,
      ay: -Math.sin(theta) / 500.0,
      life: 1000000,
    });
  }

  function updateParticles() {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      let remove = false;
      if (Math.abs(p.lastX - p.x) > 20 || Math.abs(p.lastY - p.y) > 20) {
        let theta = 0;
        if (Math.abs(p.x) > 1e-6 || Math.abs(p.y) > 1e-6) {
          theta = Math.atan2(p.y, p.x);
          const radsq = radius * radius;
          const px = p.x * radius / 150.0;
          const py = p.y * radius / 150.0;
          if (px * px + py * py < radsq) {
            remove = true;
          }
          p.lastX = p.x;
          p.lastY = p.y;
        }
        p.ax = -Math.cos(theta) / 1000.0;
        p.ay = -Math.sin(theta) / 1000.0;
      }
      p.vx += p.ax;
      p.vy += p.ay;
      p.x += p.vx;
      p.y += p.vy;
      p.life--;
      if (remove || p.life < 0) {
        particles.splice(i, 1);
        actorKill(player);
        // actorKill may clear particles
        if (particles.length === 0) break;
      }
    }
  }

  function updateActor(now) {
    let looplim = ANIM_COUNTS[player.state];
    if (player.rebirth && player.crack) {
      looplim = ANIM_COUNTS[STATE.EGG];
      player.animate = true;
    }
    if (now - player.lastAnimTime > 400 && player.animate) {
      player.lastAnimTime = now;
      player.activeSprite++;
      if (player.activeSprite > looplim) {
        player.activeSprite = 1;
        if (player.rebirth) {
          player.rebirth = false;
          player.crack = false;
        }
      }
    }
    if (!player.animate) {
      player.activeSprite = 0;
    }
    player.animate = false;

    if (player.life <= 0) {
      actorKill(player);
    }
    player.life--;
  }

  function stepGame(now) {
    flickerToggle ^= 1;

    if (inTitle) {
      if (keys['Space'] || keys['Enter']) {
        inTitle = false;
        keys['Space'] = false;
        keys['Enter'] = false;
      }
      return;
    }

    if (keys['KeyQ']) {
      keys['KeyQ'] = false;
      actorKill(player);
    }

    if ((keys['ArrowLeft'] || keys['KeyA']) && !player.rebirth) {
      angle += speedArr[player.state];
      player.left = true;
      player.animate = true;
    }
    if ((keys['ArrowRight'] || keys['KeyD']) && !player.rebirth) {
      angle -= speedArr[player.state];
      player.left = false;
      player.animate = true;
    }
    if (keys['Space']) {
      if (player.rebirth) player.crack = true;
    }

    // Spawn falling sky particle (exact formula from main.c)
    if (player.state !== STATE.BLANK) {
      const ang = angle + (1.0 - 2.0 * Math.random()) * Math.log(scaleArr[player.state]) * -5.0;
      const rad = 175.0 + 250.0 * Math.exp(scaleArr[player.state] / scaleArr[STATE.ELEPHANT]);
      addParticle(Math.cos(TOP - ang) * rad, Math.sin(TOP - ang) * rad);
    }

    updateActor(now);
    updateParticles();
  }

  function setPixel(buf, x, y) {
    const ix = x | 0;
    const iy = y | 0;
    if (ix > 0 && ix < SCREENX && iy > 0 && iy < SCREENY) {
      const idx = (iy * SCREENX + ix) * 4;
      buf[idx] = 255;
      buf[idx + 1] = 255;
      buf[idx + 2] = 255;
      buf[idx + 3] = 255;
    }
  }

  function renderFrame() {
    ctx.imageSmoothingEnabled = false;

    if (inTitle) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (titleImg) {
        ctx.drawImage(titleImg, 0, 0, canvas.width, canvas.height);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.font = '14px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('PRESS SPACE OR CLICK TO BEGIN', canvas.width / 2, canvas.height - 34);
      return;
    }

    // Smooth zoom toward current creature's planet radius
    radius *= 1.0 + (easeRadius / radius - 1.0) * 0.05;

    const topR = planetGetRadius(TOP - angle);
    yoffset = Math.sin(PI / 2.0 + angle) * topR + (2 * SCREENY) / 3;
    xoffset = Math.cos(PI / 2.0 + angle) * -topR + SCREENX / 2;

    // Clear 320x240 pixel buffer to opaque black
    const buf = imgData.data;
    for (let i = 0; i < buf.length; i += 4) {
      buf[i] = 0;
      buf[i + 1] = 0;
      buf[i + 2] = 0;
      buf[i + 3] = 255;
    }

    // Draw planet contour
    let xStart = 0.0;
    let xEnd = 2.0 * PI;
    const dr = 0.5 / radius;
    if (radius > SCREENX) {
      const radOffset = Math.asin(Math.min(1.0, SCREENX / radius));
      xStart = TOP - angle - radOffset;
      xEnd = TOP - angle + radOffset;
    }
    for (let i = xStart; i < xEnd; i += dr) {
      const r = planetGetRadius(i);
      setPixel(buf, xoffset + r * Math.cos(i), yoffset + r * Math.sin(i));
    }

    // Draw falling particles
    const pScale = radius / 150.0;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      setPixel(buf, p.x * pScale + xoffset, p.y * pScale + yoffset);
    }

    octx.putImageData(imgData, 0, 0);

    // Draw rotated actor sprite on offscreen 320x240 canvas
    const spriteSet = player.rebirth ? sprites[STATE.EGG] : sprites[player.state];
    const spriteImg = spriteSet && (spriteSet[player.activeSprite] || spriteSet[0]);
    if (spriteImg) {
      const cosa = Math.cos(PI / 2.0 + angle) * topR;
      const sina = Math.sin(PI / 2.0 + angle) * topR;
      const cx = xoffset + cosa;
      const cy = yoffset - sina;
      const rot = -(planetGetSlope(TOP - angle) + angle);

      octx.save();
      octx.imageSmoothingEnabled = false;
      octx.translate(Math.round(cx), Math.round(cy));
      octx.rotate(rot);
      if (player.left && !player.rebirth) {
        octx.scale(-1, 1);
      }
      octx.drawImage(spriteImg, -spriteImg.width / 2, -spriteImg.height / 2);
      octx.restore();
    }

    // Upscale 320x240 -> 640x480
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(off, 0, 0, canvas.width, canvas.height);

    // Optional authentic 2012 interlace scanline flicker
    if (crtFlicker) {
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      for (let y = flickerToggle; y < canvas.height; y += 2) {
        ctx.fillRect(0, y, canvas.width, 1);
      }
    }
  }

  function updateHud() {
    if (!player) return;
    if (hudForm) {
      if (inTitle) {
        hudForm.textContent = 'Title';
      } else if (player.rebirth) {
        hudForm.textContent = `Egg (${STATE_NAMES[player.state]})`;
      } else {
        hudForm.textContent = STATE_NAMES[player.state];
      }
    }
    if (hudScale) {
      hudScale.textContent = `${Math.round(radius).toLocaleString()} px`;
    }
    if (hudHint) {
      if (inTitle) {
        hudHint.textContent = 'Press Space or Click canvas to start';
      } else if (player.rebirth) {
        hudHint.textContent = player.crack
          ? 'Hatching…'
          : 'Press Space (or click) to crack the egg!';
      } else if (player.state === STATE.BLANK) {
        hudHint.textContent = 'Cycle complete — click Restart to be reborn again';
      } else {
        hudHint.textContent = '← / → Walk around planet • Q Reincarnate early';
      }
    }
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Failed to load ' + src));
      img.src = src;
    });
  }

  async function boot() {
    try {
      titleImg = await loadImage(ASSETS + 'res/title.png');
      sprites = [];
      for (let s = 0; s < SPRITE_BASES.length; s++) {
        const base = SPRITE_BASES[s];
        const count = ANIM_COUNTS[s];
        const list = [await loadImage(`${ASSETS}res/${base}.png`)];
        for (let k = 1; k <= count; k++) {
          list.push(await loadImage(`${ASSETS}res/${base}${k}.png`));
        }
        sprites.push(list);
      }
      if (statusEl) statusEl.style.display = 'none';
      resetGame(true);

      let accum = 0;
      let last = performance.now();
      let hudTick = 0;
      function loop(now) {
        const dt = Math.min(100, now - last);
        last = now;
        accum += dt;
        const step = 1000 / 60;
        while (accum >= step) {
          stepGame(now);
          accum -= step;
        }
        renderFrame();
        if (++hudTick % 6 === 0) updateHud();
        requestAnimationFrame(loop);
      }
      requestAnimationFrame(loop);
    } catch (err) {
      if (statusEl) statusEl.textContent = 'Error loading assets: ' + err.message;
    }
  }

  // Keyboard controls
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
    if (inTitle) {
      inTitle = false;
      updateHud();
    } else if (player && player.rebirth) {
      player.crack = true;
      updateHud();
    }
  });

  // Toolbar buttons
  const btnRestart = document.getElementById('btn-restart');
  if (btnRestart) btnRestart.addEventListener('click', () => { resetGame(false); canvas.focus(); });

  const btnRebirth = document.getElementById('btn-rebirth');
  if (btnRebirth) btnRebirth.addEventListener('click', () => {
    if (!inTitle && player) {
      if (player.rebirth) player.crack = true;
      else actorKill(player);
      updateHud();
    }
    canvas.focus();
  });

  const btnFlicker = document.getElementById('btn-flicker');
  if (btnFlicker) btnFlicker.addEventListener('click', () => {
    crtFlicker = !crtFlicker;
    btnFlicker.textContent = crtFlicker ? '📺 Scanlines: On' : '📺 Scanlines: Off';
  });

  const btnFs = document.getElementById('btn-fullscreen');
  if (btnFs) btnFs.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else canvas.requestFullscreen?.();
  });

  // Mobile touch buttons
  function bindHold(id, code) {
    const el = document.getElementById(id);
    if (!el) return;
    const down = (e) => { e.preventDefault(); keys[code] = true; };
    const up = (e) => { e.preventDefault(); keys[code] = false; };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointerleave', up);
    el.addEventListener('pointercancel', up);
  }
  bindHold('touch-left', 'ArrowLeft');
  bindHold('touch-right', 'ArrowRight');
  const touchAction = document.getElementById('touch-action');
  if (touchAction) {
    touchAction.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (inTitle) inTitle = false;
      else if (player && player.rebirth) player.crack = true;
      else if (player) actorKill(player);
      updateHud();
    });
  }

  boot();
})();
