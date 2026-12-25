(function () {
  'use strict';

  const canvas = document.getElementById('game-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const ASSETS = canvas.dataset.assetsBase || '/games/silly-hungry-owl/';

  const hudScore = document.getElementById('hud-score');
  const hudBest = document.getElementById('hud-best');
  const hudHunger = document.getElementById('hud-hunger');
  const hudHint = document.getElementById('hud-hint');
  const statusEl = document.getElementById('game-status');

  const W = 320;
  const H = 240;

  // Offscreen color buffer & lighting map (320x240)
  const buf = document.createElement('canvas');
  buf.width = W;
  buf.height = H;
  const bctx = buf.getContext('2d');

  const light = document.createElement('canvas');
  light.width = W;
  light.height = H;
  const lctx = light.getContext('2d');

  const MODE = {
    TITLE: 0,
    HOWTO: 1,
    PLAY: 2,
    HIGHSCORE: 3,
  };

  let mode = MODE.TITLE;
  let screenCooldown = 0;

  let score = 0;
  let bestScore = Number(localStorage.getItem('ggj2014_best') || '0') || 0;
  let hunger = 1500;
  let fireballPower = 100;
  let fireballTimer = 5;
  let bgY = -240;

  let isHungerBlink = false;
  let hungerBlinkTimer = 20;

  const owl = { x: 160, y: 200 };
  let fireballs = [];
  let frags = [];
  let mice = [];
  let bushes = [];
  let miceTimer = 50;
  let bushTimer = 50;

  const keys = Object.create(null);
  const imgs = Object.create(null);

  const HALO_SIZES = [16, 32, 48, 64, 80, 96, 112, 128, 160, 192, 256];

  function loadImage(key, relPath) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => { imgs[key] = img; resolve(img); };
      img.onerror = () => reject(new Error('Failed to load ' + relPath));
      img.src = ASSETS + relPath;
    });
  }

  async function loadAllAssets() {
    const manifest = [
      ['title', 'res/title.png'],
      ['howto', 'res/instructions.png'],
      ['highscore', 'res/highscore.png'],
      ['bg', 'res/bg.png'],
      ['owlhead', 'res/owlhead.png'],
      ['owlbody', 'res/owlbody.png'],
      ['owlwingl', 'res/owlwingl.png'],
      ['owlwingr', 'res/owlwingr.png'],
      ['owltail', 'res/owltail.png'],
      ['fireball', 'res/fireball.png'],
      ['fire0', 'res/fire16_1.png'],
      ['fire1', 'res/fire16_2.png'],
      ['fire2', 'res/fire32_1.png'],
      ['fire3', 'res/fire32_2.png'],
      ['mouse0', 'res/mouse.png'],
      ['mouse1', 'res/mousecooked.png'],
      ['mouse2', 'res/mouseburnt.png'],
      ['bush', 'res/bush.png'],
      ['bushburnt', 'res/bushburnt.png'],
      ['scoreLabel', 'res/score.png'],
      ['hunger0b', 'res/hunger0b.png'],
      ['hungermask', 'res/hungermask.png'],
    ];
    for (let i = 0; i < 10; i++) {
      manifest.push([`num${i}`, `res/number${i}.png`]);
      manifest.push([`hunger${i}`, `res/hunger${i}.png`]);
    }
    for (let i = 0; i < HALO_SIZES.length; i++) {
      manifest.push([`halo${i}`, `res/halo${HALO_SIZES[i]}.png`]);
    }
    await Promise.all(manifest.map(([k, p]) => loadImage(k, p)));
  }

  function resetPlay() {
    score = 0;
    hunger = 1500;
    fireballPower = 100;
    fireballTimer = 5;
    bgY = -240;
    owl.x = 160;
    owl.y = 200;
    fireballs = [];
    frags = [];
    mice = [];
    bushes = [];
    miceTimer = 50;
    bushTimer = 50;
    mode = MODE.PLAY;
    updateHud();
  }

  function drawCentered(targetCtx, img, x, y) {
    if (!img) return;
    targetCtx.drawImage(img, Math.round(x - img.width / 2), Math.round(y - img.height / 2));
  }

  function drawHalo(idx, x, y) {
    const img = imgs[`halo${idx}`];
    if (!img) return;
    lctx.save();
    lctx.globalCompositeOperation = 'lighter';
    drawCentered(lctx, img, x, y);
    lctx.restore();
  }

  function drawFire(n, x, y) {
    drawCentered(bctx, imgs[`fire${n}`], x, y);
    if (n === 0 || n === 1) {
      drawHalo(6, x, y);
    } else {
      drawHalo(9, x, y);
    }
  }

  function drawScoreOffset(targetCtx, lightCtx, x, y) {
    const label = imgs.scoreLabel;
    if (label) {
      targetCtx.drawImage(label, x, y);
      if (lightCtx) lightCtx.drawImage(label, x, y);
    }
    const digits = String(score);
    for (let i = 0; i < digits.length; i++) {
      const d = digits.charCodeAt(i) - 48;
      const img = imgs[`num${d}`];
      const dx = 48 + x + i * 8;
      if (img) {
        targetCtx.drawImage(img, dx, y);
        if (lightCtx) lightCtx.drawImage(img, dx, y);
      }
    }
  }

  function distSq(ax, ay, bx, by) {
    const dx = ax - bx;
    const dy = ay - by;
    return dx * dx + dy * dy;
  }

  function spawnFrag(x, y) {
    frags.push({
      x,
      y,
      vx: Math.random() - 0.5,
      vy: -Math.random() - 0.5,
      timeout: Math.max(1, (150 * Math.random()) | 0),
    });
  }

  function addFireball() {
    if (fireballPower > 20) {
      fireballPower -= 20;
      fireballs.push({ x: owl.x, y: owl.y - 24 });
    }
  }

  function advanceScreen() {
    if (screenCooldown > 0) return;
    if (mode === MODE.TITLE) {
      mode = MODE.HOWTO;
      screenCooldown = 15;
    } else if (mode === MODE.HOWTO) {
      resetPlay();
      screenCooldown = 15;
    } else if (mode === MODE.HIGHSCORE) {
      mode = MODE.TITLE;
      screenCooldown = 20;
    }
    updateHud();
  }

  function stepGame() {
    if (screenCooldown > 0) screenCooldown--;

    if (mode !== MODE.PLAY) {
      if ((keys['KeyA'] || keys['Space'] || keys['Enter']) && screenCooldown === 0) {
        advanceScreen();
      }
      return;
    }

    // Input (Arrows move owl, A or Space shoots burning pellets)
    const speed = 2.0;
    if (keys['ArrowUp'] || keys['KeyI']) owl.y -= speed;
    if (keys['ArrowDown'] || keys['KeyK']) owl.y += speed;
    if (keys['ArrowRight'] || keys['KeyL']) owl.x += speed;
    if (keys['ArrowLeft'] || keys['KeyJ']) owl.x -= speed;
    if (owl.x < 0) owl.x = 0;
    if (owl.x > W) owl.x = W;
    if (owl.y < 0) owl.y = 0;
    if (owl.y > H) owl.y = H;

    if ((keys['KeyA'] || keys['Space']) && fireballTimer === 0) {
      addFireball();
      fireballTimer = 10;
    }
    if (fireballTimer > 0) fireballTimer--;

    // Hunger & pellet energy
    hunger--;
    if (hunger <= 0) {
      hunger = 0;
      if (score > bestScore) {
        bestScore = score;
        try { localStorage.setItem('ggj2014_best', String(bestScore)); } catch (_) {}
      }
      mode = MODE.HIGHSCORE;
      screenCooldown = 30;
      updateHud();
      return;
    }
    if (fireballPower < 200) fireballPower++;

    // Background scroll
    bgY += 1;
    if (bgY >= 0) bgY -= 240;

    // Bushes
    bushTimer--;
    if (bushes.length < 6 && bushTimer <= 0) {
      bushes.push({
        x: Math.random() * W,
        y: -10,
        timer: -1,
        burnTimer: 100,
        burning: false,
      });
    }
    if (bushTimer <= 0) bushTimer = 50;

    for (let i = bushes.length - 1; i >= 0; i--) {
      const b = bushes[i];
      b.y += 1;
      b.timer--;
      if (b.burning && b.burnTimer > 0) b.burnTimer--;
      if (b.timer < 0) b.timer = 100;
      if (b.y > 300) bushes.splice(i, 1);
    }

    // Mice
    miceTimer--;
    if (miceTimer <= 0) {
      mice.push({
        x: Math.random() * W,
        y: -20,
        vx: Math.random() - 0.5,
        vy: 0.1,
        timer: 0,
        cook: 0,
        flaming: false,
      });
      miceTimer = 50;
    }

    for (let i = mice.length - 1; i >= 0; i--) {
      const m = mice[i];
      m.y += 1 + m.vy;
      m.x += m.vx;
      if (m.timer === 0) {
        if (m.flaming) {
          if (m.cook === 0) {
            m.cook = 1;
            m.timer = 50;
          } else if (m.cook === 1) {
            m.cook = 2;
            m.flaming = false;
            m.timer = 50;
          } else {
            m.timer = 50;
          }
          m.vx = 0;
          m.vy = 0;
        } else if (m.cook === 0) {
          m.timer = 100;
          m.vx = Math.random() - 0.5;
          m.vy = Math.random() * 2.0 - 0.5;
        }
      }
      m.timer--;
      if (m.y > 300) mice.splice(i, 1);
    }

    // Fireballs
    for (let i = fireballs.length - 1; i >= 0; i--) {
      const fb = fireballs[i];
      fb.y -= 5.0;
      if (Math.random() < 0.1) spawnFrag(fb.x, fb.y);
      if (fb.y > 300 || fb.y < -50 || fb.x < -50 || fb.x > 350) {
        fireballs.splice(i, 1);
      }
    }

    // Ember fragments
    for (let i = frags.length - 1; i >= 0; i--) {
      const p = frags[i];
      p.x += p.vx;
      p.y += p.vy;
      p.timeout--;
      if (p.timeout <= 0) frags.splice(i, 1);
    }

    // burnify()
    for (let i = 0; i < fireballs.length; i++) {
      const fb = fireballs[i];
      for (let j = 0; j < mice.length; j++) {
        const ms = mice[j];
        if (!ms.flaming && ms.cook < 2 && distSq(ms.x, ms.y, fb.x, fb.y) < 75) {
          ms.flaming = true;
          ms.timer = 30;
        }
      }
      for (let j = 0; j < bushes.length; j++) {
        const b = bushes[j];
        if (!b.burning && distSq(b.x, b.y, fb.x, fb.y) < 120) {
          b.burning = true;
          b.timer = 100;
          b.burnTimer = 100;
        }
      }
    }

    // eatifyMice()
    const headX = owl.x;
    const headY = owl.y - 20;
    for (let i = mice.length - 1; i >= 0; i--) {
      const ms = mice[i];
      if (distSq(ms.x, ms.y, headX, headY) < 75) {
        if (ms.cook === 0) {
          score += 10;
          hunger += 75;
        } else if (ms.cook === 1) {
          score += 50;
          hunger += 200;
        } else {
          score += 5;
          hunger += 20;
        }
        if (hunger > 2200) hunger = 2200;
        mice.splice(i, 1);
      }
    }
  }

  function getHungerLevel() {
    if (hunger >= 2000) return 9;
    if (hunger >= 1800) return 8;
    if (hunger >= 1600) return 7;
    if (hunger >= 1400) return 6;
    if (hunger >= 1200) return 5;
    if (hunger >= 1000) return 4;
    if (hunger >= 800) return 3;
    if (hunger >= 600) return 2;
    if (hunger >= 400) return 1;
    return 0;
  }

  function renderFrame() {
    bctx.imageSmoothingEnabled = false;
    lctx.imageSmoothingEnabled = false;
    ctx.imageSmoothingEnabled = false;

    if (mode === MODE.TITLE) {
      bctx.fillStyle = '#000';
      bctx.fillRect(0, 0, W, H);
      bctx.drawImage(imgs.title, 0, 0);
      ctx.drawImage(buf, 0, 0, canvas.width, canvas.height);
      return;
    }

    if (mode === MODE.HOWTO) {
      bctx.fillStyle = '#000';
      bctx.fillRect(0, 0, W, H);
      bctx.drawImage(imgs.howto, 0, 0);
      ctx.drawImage(buf, 0, 0, canvas.width, canvas.height);
      return;
    }

    if (mode === MODE.HIGHSCORE) {
      bctx.fillStyle = '#000';
      bctx.fillRect(0, 0, W, H);
      bctx.drawImage(imgs.highscore, 0, 0);
      drawScoreOffset(bctx, null, 112, 128);
      ctx.drawImage(buf, 0, 0, canvas.width, canvas.height);
      return;
    }

    // Clear buffers
    bctx.fillStyle = '#000';
    bctx.fillRect(0, 0, W, H);
    lctx.fillStyle = '#000';
    lctx.fillRect(0, 0, W, H);

    // 1. Background
    bctx.drawImage(imgs.bg, 0, Math.round(bgY));

    // 2. Mice
    for (let i = 0; i < mice.length; i++) {
      const m = mice[i];
      drawCentered(bctx, imgs[`mouse${m.cook}`], m.x, m.y);
      if (m.flaming) {
        const frame = (Math.floor(m.timer / 10) % 2 === 0) ? 0 : 1;
        drawFire(frame, m.x, m.y);
      }
    }

    // 3. Bushes
    for (let i = 0; i < bushes.length; i++) {
      const b = bushes[i];
      drawCentered(bctx, b.burnTimer === 0 ? imgs.bushburnt : imgs.bush, b.x, b.y);
      if (b.burning) {
        const frame = (Math.floor(b.timer / 10) % 2) ? 2 : 3;
        drawFire(frame, b.x, b.y);
      }
    }

    // 4. Owl (articulated parts + inverse-hunger vision halo!)
    drawCentered(bctx, imgs.owlbody, owl.x, owl.y);
    drawCentered(bctx, imgs.owlhead, owl.x, owl.y - 20);
    drawCentered(bctx, imgs.owlwingl, owl.x - 20, owl.y);
    drawCentered(bctx, imgs.owlwingr, owl.x + 20, owl.y);
    drawCentered(bctx, imgs.owltail, owl.x, owl.y + 20);

    let owlHalo = 9;
    if (hunger >= 1800) owlHalo = 2;
    else if (hunger >= 1400) owlHalo = 3;
    else if (hunger >= 1000) owlHalo = 4;
    else if (hunger >= 800) owlHalo = 5;
    else if (hunger >= 600) owlHalo = 6;
    else if (hunger >= 400) owlHalo = 7;
    else if (hunger >= 200) owlHalo = 8;
    drawHalo(owlHalo, owl.x, owl.y);

    // 5. Fireballs
    for (let i = 0; i < fireballs.length; i++) {
      const fb = fireballs[i];
      drawCentered(bctx, imgs.fireball, fb.x, fb.y);
      drawHalo(4, fb.x, fb.y);
    }

    // 6. Ember particles
    bctx.fillStyle = 'rgb(200, 128, 128)';
    for (let i = 0; i < frags.length; i++) {
      const p = frags[i];
      bctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
      drawHalo(1, p.x, p.y);
    }

    // 7. Score & Hunger HUD (drawn onto both color and light maps so always visible)
    drawScoreOffset(bctx, lctx, 0, 0);

    const lvl = getHungerLevel();
    let hungerImg = imgs[`hunger${lvl}`];
    if (lvl === 0) {
      hungerBlinkTimer--;
      if (hungerBlinkTimer <= 0) {
        hungerBlinkTimer = 20;
        isHungerBlink = !isHungerBlink;
      }
      if (isHungerBlink) hungerImg = imgs.hunger0b;
    }
    if (hungerImg) bctx.drawImage(hungerImg, 0, 16);
    if (imgs.hungermask) lctx.drawImage(imgs.hungermask, 0, 16);

    // 8. Multiply light map over color buffer (dolight())
    bctx.save();
    bctx.globalCompositeOperation = 'multiply';
    bctx.drawImage(light, 0, 0);
    bctx.restore();

    // 9. Scale 2x to 640x480
    ctx.drawImage(buf, 0, 0, canvas.width, canvas.height);
  }

  function updateHud() {
    if (hudScore) hudScore.textContent = String(score);
    if (hudBest) hudBest.textContent = String(Math.max(bestScore, score));
    if (hudHunger) hudHunger.textContent = `${Math.round((hunger / 2000) * 100)}%`;
    if (hudHint) {
      if (mode === MODE.TITLE) hudHint.textContent = 'Press A / Space or click canvas to continue';
      else if (mode === MODE.HOWTO) hudHint.textContent = 'Press A / Space or click canvas to fly!';
      else if (mode === MODE.HIGHSCORE) hudHint.textContent = `Starved! Score: ${score} — Press A / Space to play again`;
      else hudHint.textContent = 'Arrows: Fly • A / Space: Burning Owl Pellet (Cook mice for +50!)';
    }
  }

  async function boot() {
    try {
      await loadAllAssets();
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
      if (statusEl) statusEl.textContent = 'Error loading sprites: ' + err.message;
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
    if (mode !== MODE.PLAY) {
      advanceScreen();
    } else {
      addFireball();
    }
  });

  const btnRestart = document.getElementById('btn-restart');
  if (btnRestart) btnRestart.addEventListener('click', () => { resetPlay(); canvas.focus(); });

  const btnFs = document.getElementById('btn-fullscreen');
  if (btnFs) btnFs.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else canvas.requestFullscreen?.();
  });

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
  bindHold('touch-up', 'ArrowUp');
  bindHold('touch-down', 'ArrowDown');
  bindHold('touch-left', 'ArrowLeft');
  bindHold('touch-right', 'ArrowRight');
  const touchFire = document.getElementById('touch-fire');
  if (touchFire) {
    touchFire.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (mode !== MODE.PLAY) advanceScreen();
      else keys['KeyA'] = true;
    });
    const stopFire = () => { keys['KeyA'] = false; };
    touchFire.addEventListener('pointerup', stopFire);
    touchFire.addEventListener('pointerleave', stopFire);
    touchFire.addEventListener('pointercancel', stopFire);
  }

  boot();
})();
