(function () {
  'use strict';

  const canvas = document.getElementById('game-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const ASSETS = canvas.dataset.assetsBase || '/games/wet-dry-land/';

  const hudDist = document.getElementById('hud-dist');
  const hudBest = document.getElementById('hud-best');
  const hudZone = document.getElementById('hud-zone');
  const hudHint = document.getElementById('hud-hint');
  const statusEl = document.getElementById('game-status');

  const W = 640;
  const H = 480;
  const MAX_XSPEED = 10;
  const MAX_YSPEED = 8;
  const Y_ACCEL = 0.2;
  const WATERLINE_Y = 260;

  const BLOCK_EMPTY = 0;
  const BLOCK_ROCK = 1;
  const BLOCK_SPIKE = 2;

  const STATE_FALLING = 0;
  const STATE_STANDING = 1;
  const STATE_DEAD = 2;

  const MODE = { TITLE: 0, PLAY: 1, SCORE: 2 };
  let mode = MODE.TITLE;
  let screenCooldown = 0;
  let deathTimeout = 200;
  let bestScore = Number(localStorage.getItem('ld30_best') || '0') || 0;

  const imgs = Object.create(null);
  const chunks = []; // array of { w, h, blocks: Uint8Array }

  let mapTimer = 0;
  const cam = { x: 0, y: 0, focusx: 0, focusy: 0 };
  const killwall = { timeout: 200, x: -128, vx: 0.1 };
  const player = {
    x: 0, y: 0, vx: 0, vy: 0,
    blocksPassed: 0,
    state: STATE_FALLING,
    upside: true,
    topBlocked: false,
  };
  let particles = [];
  const keys = Object.create(null);

  function loadImage(key, relPath) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => { imgs[key] = img; resolve(img); };
      img.onerror = () => reject(new Error('Failed to load ' + relPath));
      img.src = ASSETS + relPath;
    });
  }

  function decodeChunk(img) {
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const data = g.getImageData(0, 0, img.width, img.height).data;
    const blocks = new Uint8Array(img.width * img.height);
    for (let i = 0; i < blocks.length; i++) {
      const r = data[i * 4];
      const gr = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      if (r < 50 && gr < 50 && b < 50) blocks[i] = BLOCK_ROCK;
      else if (r > 200 && gr < 50 && b < 50) blocks[i] = BLOCK_SPIKE;
      else blocks[i] = BLOCK_EMPTY;
    }
    return { w: img.width, h: img.height, blocks };
  }

  function getChunk(chunkBlockX) {
    if (chunkBlockX > 0) {
      return chunks[Math.floor(chunkBlockX / 64) % chunks.length];
    }
    return chunks[0];
  }

  function getBlock(px, py) {
    if (px <= 0 || py <= 0) return BLOCK_EMPTY;
    const bx = Math.floor(px / 16);
    const by = Math.floor(py / 16);
    const ch = getChunk(bx);
    const lx = bx % 64;
    const ly = by % 64;
    if (lx < 0 || lx >= ch.w || ly < 0 || ly >= ch.h) return BLOCK_EMPTY;
    return ch.blocks[lx + ly * ch.w];
  }

  function isSolid(id) { return id === BLOCK_ROCK; }
  function isDeadly(id) { return id === BLOCK_SPIKE; }
  function rightSide() { return player.y < WATERLINE_Y; }
  function isAlive() { return player.state !== STATE_DEAD; }

  function resetRun(toMode) {
    player.x = 16;
    player.y = 0;
    player.vx = 0;
    player.vy = 0;
    player.blocksPassed = 0;
    player.state = STATE_FALLING;
    player.upside = true;
    player.topBlocked = false;

    cam.x = 0; cam.y = 0; cam.focusx = 0; cam.focusy = 0;
    killwall.timeout = 200;
    killwall.x = -128;
    killwall.vx = 0.1;
    particles = [];
    deathTimeout = 140;
    mapTimer = 0;
    mode = toMode;
    screenCooldown = 16;
    updateHud();
  }

  function spawnSplash(downward) {
    for (let i = 0; i < 20; i++) {
      particles.push({
        x: player.x + 8,
        y: player.y + 8,
        vx: (0.5 - Math.random()) * 3.0,
        vy: (0.5 - Math.random()) + (downward ? -player.vy : player.vy),
      });
    }
  }

  function stepGame() {
    if (screenCooldown > 0) screenCooldown--;

    if (mode === MODE.TITLE) {
      if ((keys['Space'] || keys['Enter']) && screenCooldown === 0) {
        resetRun(MODE.PLAY);
      }
      return;
    }
    if (mode === MODE.SCORE) {
      if ((keys['Space'] || keys['Enter']) && screenCooldown === 0) {
        resetRun(MODE.PLAY);
      }
      return;
    }

    // Input (A/D or Left/Right, W/Up on land, S/Down underwater, Space smart-jumps!)
    const left = keys['KeyA'] || keys['ArrowLeft'];
    const right = keys['KeyD'] || keys['ArrowRight'];
    const jumpUp = keys['KeyW'] || keys['ArrowUp'] || keys['Space'];
    const jumpDown = keys['KeyS'] || keys['ArrowDown'] || keys['Space'];

    if (isAlive()) {
      if (left && player.vx > -MAX_XSPEED) player.vx -= 0.2;
      if (right && player.vx < MAX_XSPEED) player.vx += 0.2;
      if ((!left && !right) || (left && right)) player.vx *= 0.94;

      if (jumpUp && player.state === STATE_STANDING && !player.topBlocked && rightSide()) {
        player.vy = -5.2;
      }
      if (jumpDown && player.state === STATE_STANDING && !player.topBlocked && !rightSide()) {
        player.vy = 5.2;
      }
    } else {
      player.vx *= 0.95;
    }

    // Gravity flips across the waterline (y = 260)
    if (player.vy < MAX_YSPEED && rightSide()) player.vy += Y_ACCEL;
    if (player.vy > -MAX_YSPEED && !rightSide()) player.vy -= Y_ACCEL;

    // Killwall update
    if (killwall.timeout === 0) {
      if (cam.x - killwall.x > -80) {
        killwall.vx += 0.1 * (1 + (cam.x - killwall.x) / 100);
      } else {
        killwall.vx -= 0.1;
      }
      killwall.timeout = 100;
      if (killwall.vx > 2) killwall.vx = 2;
      if (killwall.vx < 0) killwall.vx = 0.1;
    }
    if (cam.x - killwall.x > 0) killwall.x += 1.5;
    killwall.timeout--;
    killwall.x += killwall.vx;

    if (player.x < killwall.x) player.state = STATE_DEAD;
    if (isAlive()) {
      const dist = Math.max(0, Math.floor(player.x / 16));
      if (dist > player.blocksPassed) player.blocksPassed = dist;
    }

    // Waterline splash particles
    const rs = rightSide();
    if (player.upside && !rs) spawnSplash(true);
    else if (!player.upside && rs) spawnSplash(false);
    player.upside = rs;

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.vy += Y_ACCEL;
      p.x += p.vx;
      p.y += p.vy;
      if (isSolid(getBlock(p.x, p.y)) || p.y > 900 || p.y < -300) {
        particles.splice(i, 1);
      }
    }

    // Collision detection (faithful to player.wl)
    const bl = getBlock(player.x + 3, player.y + 16);
    const br = getBlock(player.x + 12, player.y + 16);
    if (isSolid(bl) || isSolid(br)) {
      if (player.vy > 0) {
        player.vy = 0;
        player.y = Math.floor(player.y / 16) * 16;
      }
      if (rightSide() && isAlive()) player.state = STATE_STANDING;
    } else if (rightSide() && isAlive()) {
      player.state = STATE_FALLING;
    }

    const tl = getBlock(player.x + 3, player.y);
    const tr = getBlock(player.x + 12, player.y);
    if (isSolid(tl) || isSolid(tr)) {
      if (player.vy < 0) {
        player.vy = 0;
        player.y = (Math.floor(player.y / 16) + 1) * 16;
      }
      if (!rightSide() && isAlive()) player.state = STATE_STANDING;
    } else if (!rightSide() && isAlive()) {
      player.state = STATE_FALLING;
    }

    if (rightSide()) {
      const ttl = getBlock(player.x + 3, player.y - 5);
      const ttr = getBlock(player.x + 12, player.y - 5);
      player.topBlocked = isSolid(ttl) || isSolid(ttr);
    } else {
      const bbl = getBlock(player.x + 3, player.y + 20);
      const bbr = getBlock(player.x + 12, player.y + 20);
      player.topBlocked = isSolid(bbl) || isSolid(bbr);
    }

    const lt = getBlock(player.x, player.y + 3);
    const lb = getBlock(player.x, player.y + 12);
    if (isSolid(lt) || isSolid(lb)) {
      if (player.vx < 0) {
        player.vx = 0;
        player.x = (Math.floor(player.x / 16) + 1) * 16;
      }
    }

    const rt = getBlock(player.x + 16, player.y + 3);
    const rb = getBlock(player.x + 16, player.y + 12);
    if (isSolid(rt) || isSolid(rb)) {
      if (player.vx > 0) {
        player.vx = 0;
        player.x = Math.floor(player.x / 16) * 16;
      }
    }

    if (isDeadly(bl) || isDeadly(br) || isDeadly(tl) || isDeadly(tr) ||
        isDeadly(lt) || isDeadly(lb) || isDeadly(rt) || isDeadly(rb)) {
      player.state = STATE_DEAD;
    }

    player.x += player.vx;
    player.y += player.vy;

    // Camera smooth follow
    cam.focusx = player.x - 320;
    cam.focusy = player.y - 240;
    cam.x += (cam.focusx - cam.x) / 20;
    cam.y += (cam.focusy - cam.y) / 20;

    mapTimer++;

    if (!isAlive()) {
      deathTimeout--;
      if (deathTimeout <= 0) {
        if (player.blocksPassed > bestScore) {
          bestScore = player.blocksPassed;
          try { localStorage.setItem('ld30_best', String(bestScore)); } catch (_) {}
        }
        mode = MODE.SCORE;
        screenCooldown = 20;
        updateHud();
      }
    }
  }

  function drawChunk(ch, worldBlockX) {
    const startI = Math.max(0, Math.floor((cam.x / 16) - worldBlockX) - 1);
    const endI = Math.min(ch.w, Math.ceil(((cam.x + W) / 16) - worldBlockX) + 1);
    for (let j = 0; j < ch.h; j++) {
      const sy = Math.round(j * 16 - cam.y);
      if (sy < -16 || sy > H) continue;
      for (let i = startI; i < endI; i++) {
        const id = ch.blocks[i + j * ch.w];
        if (id === BLOCK_EMPTY) continue;
        const sx = Math.round((worldBlockX + i) * 16 - cam.x);
        ctx.drawImage(imgs[`block${id}`], sx, sy);
      }
    }
  }

  function renderFrame() {
    ctx.imageSmoothingEnabled = false;

    if (mode === MODE.TITLE) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(imgs.title, 0, 0, W, H);
      return;
    }

    if (mode === MODE.SCORE) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(imgs.score, 0, 0, W, H);
      const digits = String(Math.max(0, player.blocksPassed));
      for (let i = 0; i < digits.length; i++) {
        const d = digits.charCodeAt(i) - 48;
        ctx.drawImage(imgs[`font${d}`], 300 + i * 32, 220);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.font = '14px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('PRESS SPACE OR CLICK TO PLAY AGAIN', W / 2, H - 36);
      return;
    }

    // Volcanic tiling background
    ctx.fillStyle = '#1b1514';
    ctx.fillRect(0, 0, W, H);
    const bgOffX = -((cam.x % 512) + 512) % 512;
    const bgY = Math.round(-256 - cam.y);
    for (let k = -1; k <= 2; k++) {
      ctx.drawImage(imgs.bg, Math.round(bgOffX + k * 512), bgY);
    }

    // Visible chunks
    const camChunkIdx = Math.floor(cam.x / (64 * 16));
    for (let ci = Math.max(0, camChunkIdx); ci <= Math.max(0, camChunkIdx + 1); ci++) {
      const ch = chunks[ci % chunks.length];
      drawChunk(ch, ci * 64);
    }

    // Killwall of red spikes
    const kwX = Math.round(killwall.x - cam.x);
    if (kwX > -24 && kwX < W + 24) {
      for (let i = -32; i < 64; i++) {
        const sy = Math.round(i * 16 - cam.y);
        if (sy >= -16 && sy <= H) {
          ctx.drawImage(imgs.block2, kwX, sy);
        }
      }
    }

    // Player & splash particles
    const psprite = !isAlive() ? imgs.xplayer : (rightSide() ? imgs.player : imgs.uplayer);
    ctx.drawImage(psprite, Math.round(player.x - cam.x), Math.round(player.y - cam.y));

    ctx.fillStyle = '#5a8cff';
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      ctx.fillRect(Math.round(p.x - cam.x), Math.round(p.y - cam.y), 2, 2);
    }

    // Translucent sine-waving water overlay
    const waterOffX = -((cam.x % 640) + 640) % 640 + Math.sin(mapTimer / 100.0) * 64;
    const waterY = Math.round(272 - cam.y);
    for (let k = -1; k <= 1; k++) {
      ctx.drawImage(imgs.water, Math.round(waterOffX + k * 640), waterY);
    }
  }

  function updateHud() {
    if (hudDist) hudDist.textContent = `${player.blocksPassed} blocks`;
    if (hudBest) hudBest.textContent = String(Math.max(bestScore, player.blocksPassed));
    if (hudZone) {
      if (mode !== MODE.PLAY) hudZone.textContent = mode === MODE.TITLE ? 'Title' : 'Game Over';
      else if (!isAlive()) hudZone.textContent = 'Splat!';
      else hudZone.textContent = rightSide() ? 'Land (↓)' : 'Underwater (↑)';
    }
    if (hudHint) {
      if (mode === MODE.TITLE) hudHint.textContent = 'Press Space or click canvas to start';
      else if (mode === MODE.SCORE) hudHint.textContent = `Passed ${player.blocksPassed} blocks — Press Space or click to retry`;
      else hudHint.textContent = 'A/D (or ←/→) Run • W/↑ Jump on land • S/↓ Jump underwater (Space works in both!)';
    }
  }

  function isScrollKey(e) {
    return ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code) ||
      ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'Spacebar'].includes(e.key) ||
      e.keyCode === 32;
  }
  function isEditable() {
    const tag = document.activeElement ? document.activeElement.tagName : '';
    return ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag);
  }
  window.addEventListener('keydown', (e) => {
    if (isScrollKey(e) && !isEditable()) e.preventDefault();
    keys[e.code] = true;
    if (e.key === ' ' || e.keyCode === 32) keys['Space'] = true;
  }, { capture: true, passive: false });
  window.addEventListener('keypress', (e) => {
    if (isScrollKey(e) && !isEditable()) e.preventDefault();
  }, { capture: true, passive: false });
  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
    if (e.key === ' ' || e.keyCode === 32) keys['Space'] = false;
  });

  canvas.addEventListener('click', () => {
    canvas.focus();
    if (mode !== MODE.PLAY && screenCooldown === 0) {
      resetRun(MODE.PLAY);
    }
  });

  const btnRestart = document.getElementById('btn-restart');
  if (btnRestart) btnRestart.addEventListener('click', () => { resetRun(MODE.PLAY); canvas.focus(); });

  const btnFs = document.getElementById('btn-fullscreen');
  if (btnFs) btnFs.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else canvas.requestFullscreen?.();
  });

  function bindHold(id, code) {
    const el = document.getElementById(id);
    if (!el) return;
    const down = (e) => {
      e.preventDefault();
      if (mode !== MODE.PLAY && screenCooldown === 0) resetRun(MODE.PLAY);
      keys[code] = true;
    };
    const up = (e) => { e.preventDefault(); keys[code] = false; };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointerleave', up);
    el.addEventListener('pointercancel', up);
  }
  bindHold('touch-left', 'ArrowLeft');
  bindHold('touch-right', 'ArrowRight');
  bindHold('touch-jump', 'Space');

  async function boot() {
    try {
      const list = [
        ['title', 'res/title.png'],
        ['score', 'res/score.png'],
        ['bg', 'res/background.png'],
        ['water', 'res/water.png'],
        ['player', 'res/player.png'],
        ['uplayer', 'res/uplayer.png'],
        ['xplayer', 'res/xplayer.png'],
        ['block0', 'res/blocks/0.png'],
        ['block1', 'res/blocks/1.png'],
        ['block2', 'res/blocks/2.png'],
      ];
      for (let i = 0; i < 10; i++) list.push([`font${i}`, `res/font/${i}.png`]);
      for (let i = 0; i < 5; i++) list.push([`chunk${i}`, `res/chunks/${i}.png`]);
      await Promise.all(list.map(([k, p]) => loadImage(k, p)));

      for (let i = 0; i < 5; i++) chunks.push(decodeChunk(imgs[`chunk${i}`]));
      if (statusEl) statusEl.style.display = 'none';
      updateHud();

      let accum = 0;
      let last = performance.now();
      let hudTick = 0;
      function loop(now) {
        const dt = Math.min(100, now - last);
        last = now;
        accum += dt;
        const step = 1000 / 60;
        while (accum >= step) {
          stepGame();
          accum -= step;
        }
        renderFrame();
        if (++hudTick % 6 === 0) updateHud();
        requestAnimationFrame(loop);
      }
      requestAnimationFrame(loop);
    } catch (err) {
      if (statusEl) statusEl.textContent = 'Error loading level chunks: ' + err.message;
    }
  }

  boot();
})();
