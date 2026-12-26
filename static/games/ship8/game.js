(function () {
  'use strict';

  const canvas = document.getElementById('game-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const ASSETS = canvas.dataset.assetsBase || '/games/ship8/';

  const hudScore = document.getElementById('hud-score');
  const hudLives = document.getElementById('hud-lives');
  const hudBombs = document.getElementById('hud-bombs');
  const hudWeapon = document.getElementById('hud-weapon');
  const hudHint = document.getElementById('hud-hint');
  const statusEl = document.getElementById('game-status');

  const W = 640;
  const H = 480;

  const WEAPON_NAMES = ['Laser', 'Sine Wave', 'Boomerang', 'Constant Beam', 'Spreader', 'Multi-Dir'];
  const DAMAGE_COLORS = ['#ffffff', '#ffff00', '#00ff00', '#00ffff', '#4477ff', '#ff00ff', '#ff2222'];
  const CHEATS = [
    'CATS', 'RASPUTIN', 'SHOOPIT', 'REDDIT', 'DERP',
    'FFFFUUUUUU', 'FTLDRIVE', 'POP', 'SHIELD', 'OVERDRIVE', 'SLOBRO',
  ];

  // ---- Audio ----
  let audioCtx = null;
  let muted = false;
  let masterGain = null;
  const sfxRaw = Object.create(null);
  const sfxDec = Object.create(null);

  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = muted ? 0 : 0.45;
      masterGain.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  async function loadSound(key, relPath) {
    try {
      const r = await fetch(ASSETS + relPath);
      if (r.ok) sfxRaw[key] = await r.arrayBuffer();
    } catch (_) {}
  }

  async function playSound(key) {
    if (muted) return;
    const ac = ensureAudio();
    if (!ac || !sfxRaw[key]) return;
    try {
      if (!sfxDec[key]) {
        sfxDec[key] = await ac.decodeAudioData(sfxRaw[key].slice(0));
      }
      const src = ac.createBufferSource();
      src.buffer = sfxDec[key];
      src.connect(masterGain);
      src.start(0);
    } catch (_) {}
  }

  // ---- Sprites & Custom Bitmap Font Slicer (exact port of MediaUtil.splitImage) ----
  const imgs = Object.create(null);
  const fontGlyphs = [[], [], []]; // 0=blue, 1=green, 2=white

  function loadImage(key, relPath) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => { imgs[key] = img; resolve(img); };
      img.onerror = () => reject(new Error('Failed to load ' + relPath));
      img.src = ASSETS + relPath;
    });
  }

  function splitFontSheet(img) {
    const cols = 10, rows = 4;
    const baseW = Math.floor(img.width / cols);
    const h = Math.floor(img.height / rows);
    const glyphs = [];
    for (let y = 0; y < rows; y++) {
      let w = baseW, offset = 0, offset2 = 0;
      for (let x = 0; x < cols; x++) {
        if (y === 3 && (x === 6 || x === 7)) {
          if (x === 7) {
            offset -= 1;
            offset2 -= 4;
          }
          w += 4;
          offset += 4;
        } else {
          w = baseW;
          offset = 0;
        }
        const sx = Math.max(0, x * (w - offset) + offset2);
        const sy = y * h;
        const sw = Math.min(w, img.width - sx);
        glyphs.push({ img, sx, sy, sw, sh: h });
      }
    }
    return glyphs;
  }

  function writeBitmapText(text, cx, y, colorIdx) {
    const glyphs = fontGlyphs[colorIdx] || fontGlyphs[0];
    const s = String(text).toUpperCase();
    let wm = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s.charCodeAt(i);
      let a = -1;
      if (ch === 77) a = ch - 41;       // 'M' -> 36
      else if (ch === 87) a = ch - 50;  // 'W' -> 37
      else if (ch >= 65 && ch <= 90) a = ch - 55; // 'A'..'Z' -> 10..35
      else if (ch >= 48 && ch <= 57) a = ch - 48; // '0'..'9' -> 0..9
      if (a >= 0 && glyphs[a]) {
        const g = glyphs[a];
        const dx = Math.round(i * 20 + wm + cx - (20 * s.length) / 2);
        ctx.drawImage(g.img, g.sx, g.sy, g.sw, g.sh, dx, Math.round(y), g.sw, g.sh);
      }
      if (ch === 77 || ch === 87) wm += 8;
    }
  }

  // ---- Game State ----
  let highscores = [0, 0, 0, 0, 0];
  try {
    const saved = JSON.parse(localStorage.getItem('ship8_highscores') || 'null');
    if (Array.isArray(saved) && saved.length === 5) highscores = saved.map(Number);
  } catch (_) {}

  function saveHighscores() {
    try { localStorage.setItem('ship8_highscores', JSON.stringify(highscores)); } catch (_) {}
  }

  const stars = Array.from({ length: 20 }, () => ({
    x: Math.floor((Math.random() * W) / 4) * 4,
    y: Math.floor((Math.random() * H) / 4) * 4,
  }));

  const state = {
    menu: true,
    pause: false,
    hsMenu: false,
    options: false,
    passMenu: false,
    credits: false,
    gameOver: false,
    selection: 0,
    passcode: '',
    reddit: false,
    boom: false,
    drawSpeed: 15,

    score: 0,
    lives: 3,
    bombs: 3,
    deathTimer: 0,
    upgradeCountdown: 2400,
    beamCounter: 0,
    fireCooldown: 0,

    ship: null,
    enemies: [],
    ammos: [],
    items: [],
    formations: [],
  };

  const keys = { left: false, right: false, up: false, down: false, fire: false };

  function makeShip() {
    return {
      x: W / 2 - 20,
      y: H - 60,
      w: 40,
      h: 40,
      speed: 2.6,
      laserType: 0,
      damage: 1,
      maxAmmo: 35,
      dead: false,
      invuln: 0,
      shield: false,
    };
  }

  function recordScore(val) {
    if (val <= 0) return;
    highscores.push(val);
    highscores.sort((a, b) => b - a);
    highscores = highscores.slice(0, 5);
    saveHighscores();
  }

  function resetGame(showMenu) {
    recordScore(state.score);
    state.menu = !!showMenu;
    state.pause = false;
    state.hsMenu = false;
    state.options = false;
    state.passMenu = false;
    state.credits = false;
    state.gameOver = false;
    state.selection = 0;

    state.score = 0;
    state.lives = 3;
    state.bombs = 3;
    state.deathTimer = 0;
    state.upgradeCountdown = 1200; // slightly brisker so players see cool powerups quickly
    state.beamCounter = 0;
    state.fireCooldown = 0;
    state.ship = makeShip();
    state.enemies = [];
    state.ammos = [];
    state.items = [];
    state.formations = [];
    updateHud();
  }

  function rectHit(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function createEnemy(type, x, y, inFormation) {
    const e = {
      type, x, y, w: 36, h: 24,
      vx: 0, vy: 0, hp: 50, score: 100,
      delay: 0, spriteKey: 'bad1', inFormation: !!inFormation,
      alive: true,
    };
    if (type === 0) {
      const r = Math.ceil(Math.random() * 3);
      if (r === 1) { e.spriteKey = 'asteroid1'; e.w = 40; e.h = 32; e.score = 350; e.hp = 100; }
      else if (r === 2) { e.spriteKey = 'asteroid2'; e.w = 16; e.h = 24; e.score = 20; e.hp = 50; }
      else { e.spriteKey = 'asteroid3'; e.w = 76; e.h = 56; e.score = 500; e.hp = 120; }
      e.vy = 1;
    } else if (type === 1) {
      e.spriteKey = 'bad1'; e.w = 36; e.h = 24; e.score = 200; e.hp = 100; e.vy = 1;
    } else if (type === 2) {
      e.spriteKey = 'seeker'; e.w = 28; e.h = 28; e.score = 150; e.hp = 50;
    } else if (type === 3) {
      e.w = 40; e.h = 20; e.hp = 40; e.score = 120;
      e.y = Math.random() * (H - 80);
      e.vy = (Math.random() - 0.5) * 3;
      if (Math.random() < 0.5) {
        e.x = -50 - Math.random() * 50;
        e.vx = 3 + Math.random() * 2;
        e.spriteKey = 'rocket';
      } else {
        e.x = W + 50 + Math.random() * 50;
        e.vx = -(3 + Math.random() * 2);
        e.spriteKey = 'rocket2';
      }
    } else if (type === 5) {
      e.w = 4; e.h = 6; e.vy = 4; e.hp = 1; e.score = 0; e.spriteKey = null;
    }
    return e;
  }

  function spawnEnemy(type, x, y) {
    if (state.enemies.length >= 100) return null;
    const ex = x !== undefined ? x : Math.random() * (W - 40);
    const ey = y !== undefined ? y : -50;
    const e = createEnemy(type, ex, ey, false);
    state.enemies.push(e);
    return e;
  }

  function spawnFormation(formNum) {
    if (state.formations.length >= 5) return;
    const f = {
      formNum,
      x: 0,
      y: -160,
      vx: 0,
      vy: 1,
      fireDelay: -1,
      members: [],
    };
    let count = 1, rows = 1, cols = 10, bType = 1, order = 0;
    if (formNum === 90) {
      count = 1; rows = 1; f.x = Math.random() * (W - 60);
      bType = Math.floor(Math.random() * 3);
    } else if (formNum === 91) {
      count = 10; rows = 1; bType = 1; f.x = W / 2 - (40 * 10) / 2;
    } else if (formNum === 92) {
      count = 24; rows = 3; cols = 8; bType = 1; f.x = W / 2 - (44 * 8) / 2; f.fireDelay = 40;
    } else if (formNum === 93) {
      count = 18; rows = 3; cols = 6; bType = 0; f.x = 1; order = 1;
    } else if (formNum === 94) {
      count = 8; bType = 3; order = 2;
    }

    for (let j = 0; j < count && state.enemies.length < 100; j++) {
      const k = Math.floor(j / cols) + 1;
      const col = j % cols;
      let e;
      if (order === 0) e = createEnemy(bType, f.x + 42 * col, f.y + 46 * k, true);
      else if (order === 1) e = createEnemy(bType, Math.random() * (W - 50), f.y + 50 * k + (Math.random() - 0.5) * 30, true);
      else e = createEnemy(bType, 200, 200, false);
      state.enemies.push(e);
      f.members.push(e);
    }
    state.formations.push(f);
  }

  function spawnUpgrade(type) {
    if (state.items.length >= 5) return;
    const defs = {
      60: ['upgrade0', 16, 16],
      61: ['upgrade1', 24, 24],
      62: ['bombUp', 12, 12],
      63: ['life', 12, 16],
      64: ['bombUp', 12, 12],
      65: ['speedUp', 24, 24],
      66: ['shieldIcon', 24, 24],
      67: ['sineIcon', 12, 20],
      68: ['boomerangIcon', 12, 20],
      69: ['spreaderIcon', 12, 20],
      70: ['spreaderIcon', 12, 20],
    };
    const t = type === 62 ? 64 : type;
    const d = defs[t] || defs[61];
    state.items.push({
      type: t,
      spriteKey: d[0],
      w: d[1],
      h: d[2],
      x: 20 + Math.random() * (W - 60),
      y: -40,
      vy: 1.2,
    });
  }

  function spawnAmmo(type, x, y, spriteKey) {
    const isEffect = type === 37 || type === 39;
    if (!isEffect && state.ammos.length >= state.ship.maxAmmo) return;
    const a = {
      type, x, y, w: 4, h: 8,
      vx: 0, vy: -4,
      damage: state.ship.damage * 20,
      damageBase: state.ship.damage,
      startY: y,
      fpsCount: 0,
      timer: -1,
      spriteKey: spriteKey || null,
    };
    if (type === 30) { a.w = 4; a.h = 8; a.vy = -5; a.damage = state.ship.damage * 20; }
    else if (type === 31) { a.w = 4; a.h = 4; a.vy = -2.5; a.damage = state.ship.damage * 15; }
    else if (type === 32) { a.w = 8; a.h = 8; a.vy = -3.5; a.damage = state.ship.damage * 15; }
    else if (type === 33) { a.w = 16; a.h = 32; a.y += 16; a.vy = -3; a.damage = state.ship.damage * 8; }
    else if (type === 34) { a.w = 4; a.h = 4; a.vx = (Math.random() - 0.5) * 6; a.vy = -3.5; a.damage = state.ship.damage * 25; }
    else if (type === 35) {
      a.w = 4; a.h = 4; a.damage = state.ship.damage * 25;
      a.vx = (Math.random() - 0.5) * 7;
      a.vy = (Math.random() - 0.5) * 7;
      if (Math.abs(a.vx) + Math.abs(a.vy) < 1) a.vy = -3;
    } else if (type === 37) { a.w = 12; a.h = 12; a.vx = 0; a.vy = 0; a.timer = 18; a.damage = 10; a.spriteKey = 'tinyExplosion'; }
    else if (type === 38) { a.w = 16; a.h = 16; a.vy = -3; a.damage = 50; a.spriteKey = 'bomb'; }
    else if (type === 39) { a.w = 84; a.h = 68; a.vx = 0; a.vy = 0; a.timer = 28; a.damage = 50; a.spriteKey = 'explosion'; }

    a.x -= a.w / 2;
    a.y -= a.h / 2;
    state.ammos.push(a);
  }

  function firePlayerShot() {
    if (state.menu || state.pause || state.gameOver) return;
    if (state.ship.dead) {
      if (state.deathTimer === 0 && state.lives >= 0) {
        state.ship.x = W / 2 - state.ship.w / 2;
        state.ship.y = H - 60;
        state.ship.dead = false;
        state.ship.invuln = 60;
      } else if (state.lives < 0) {
        state.gameOver = true;
      }
      return;
    }
    const sx = state.ship.x + state.ship.w / 2;
    const sy = state.ship.y;
    const t = state.ship.laserType + 30;
    spawnAmmo(t, sx, sy);
    if (state.ship.laserType === 4) {
      spawnAmmo(t, sx, sy);
      spawnAmmo(t, sx, sy);
    }
    playSound('beam');
  }

  function fireBomb() {
    if (state.menu || state.pause || state.gameOver || state.ship.dead) return;
    if (state.bombs > 0) {
      state.bombs--;
      spawnAmmo(38, state.ship.x + state.ship.w / 2, state.ship.y, 'bomb');
      updateHud();
    }
  }

  function applyUpgrade(u) {
    const s = state.ship;
    switch (u.type) {
      case 60: s.laserType = 3; break;
      case 61: s.damage = Math.min(6, s.damage + 1); break;
      case 63: state.lives++; break;
      case 64: state.bombs++; break;
      case 65: s.speed = Math.min(7, s.speed + 0.6); break;
      case 66: s.shield = true; break;
      case 67: s.laserType = 1; break;
      case 68: s.laserType = 2; break;
      case 69: s.laserType = 4; break;
      case 70: s.laserType = 5; break;
    }
    updateHud();
  }

  function testPasscode() {
    const idx = CHEATS.indexOf(state.passcode);
    if (idx >= 0) {
      switch (idx) {
        case 0: state.lives = 9; break;
        case 1: state.lives = 20; break;
        case 2: state.ship.laserType = 3; state.ship.damage = 3; break;
        case 3: state.reddit = true; break;
        case 4: state.lives = 0; state.bombs = 0; break;
        case 5: state.ship.damage = 127; state.bombs = 127; break;
        case 6: state.ship.speed = 7; break;
        case 7: state.boom = true; break;
        case 8: state.ship.shield = true; break;
        case 9: state.drawSpeed = 10; break;
        case 10: state.drawSpeed = 25; break;
      }
    }
    state.passcode = '';
    updateHud();
  }

  function handleMenuSelect() {
    if (state.gameOver) {
      resetGame(true);
      state.hsMenu = true;
      updateHud();
      return;
    }
    if (state.pause) {
      state.pause = false;
      if (state.selection % 2 === 1) resetGame(true);
    } else if (state.hsMenu) {
      state.hsMenu = false;
    } else if (state.passMenu) {
      state.passMenu = false;
      testPasscode();
    } else if (state.credits) {
      state.credits = false;
    } else if (state.options) {
      const sel = ((state.selection % 3) + 3) % 3;
      if (sel === 0) state.passMenu = true;
      else if (sel === 1) state.credits = true;
      else state.options = false;
    } else if (state.menu) {
      const sel = ((state.selection % 3) + 3) % 3;
      if (sel === 0) state.menu = false;
      else if (sel === 1) state.hsMenu = true;
      else state.options = true;
    } else {
      state.pause = true;
    }
    state.selection = 0;
    updateHud();
  }

  function stepStars() {
    for (let i = 0; i < stars.length; i++) {
      stars[i].y += 1;
      if (stars[i].y > H) {
        stars[i].x = Math.floor((Math.random() * W) / 4) * 4;
        stars[i].y = -Math.floor(Math.random() * 60);
      }
    }
  }

  function stepGame() {
    if (state.menu) {
      stepStars();
      return;
    }
    if (state.pause) return;

    stepStars();

    const s = state.ship;
    if (s.invuln > 0) s.invuln--;
    if (state.deathTimer > 0) state.deathTimer--;

    // Ship movement
    if (!s.dead) {
      if (keys.left && s.x > 0) s.x = Math.max(0, s.x - s.speed);
      if (keys.right && s.x + s.w < W) s.x = Math.min(W - s.w, s.x + s.speed);
      if (keys.up && s.y > 0) s.y = Math.max(0, s.y - s.speed);
      if (keys.down && s.y + s.h < H) s.y = Math.min(H - s.h, s.y + s.speed);
    }

    // Hold-to-fire support (original beam + comfortable arcade fire rate)
    if (state.fireCooldown > 0) state.fireCooldown--;
    if (keys.fire && !s.dead) {
      const cd = s.laserType === 3 ? 6 : 11;
      if (state.fireCooldown <= 0) {
        firePlayerShot();
        state.fireCooldown = cd;
      }
    }

    // Upgrades countdown
    if (state.upgradeCountdown <= 0) {
      spawnUpgrade(Math.round(Math.random() * 9) + 60);
      state.upgradeCountdown = 1100;
    } else {
      state.upgradeCountdown--;
    }

    // Update ammo
    for (let i = state.ammos.length - 1; i >= 0; i--) {
      const a = state.ammos[i];
      if (a.type === 31) {
        a.vx = Math.round(Math.sin((a.startY - a.y) / 15 + 90) * 4);
      } else if (a.type === 32) {
        a.fpsCount++;
        if (a.fpsCount >= 35) { a.vy += 1; a.fpsCount = 0; }
      } else if (a.type === 37 || a.type === 39) {
        a.timer--;
      }
      a.x += a.vx;
      a.y += a.vy;
      if (a.timer === 0 || a.y < -a.h - 20 || a.y > H + 20 || a.x < -a.w - 20 || a.x > W + 20) {
        state.ammos.splice(i, 1);
      }
    }

    // Update items & pickup
    for (let i = state.items.length - 1; i >= 0; i--) {
      const it = state.items[i];
      it.y += it.vy;
      if (!s.dead && rectHit(s, it)) {
        applyUpgrade(it);
        playSound('beam');
        state.items.splice(i, 1);
      } else if (it.y > H + 20) {
        state.items.splice(i, 1);
      }
    }

    // Update formations
    for (let i = state.formations.length - 1; i >= 0; i--) {
      const f = state.formations[i];
      if (f.formNum === 90) f.vy = 3.5;
      else if (f.formNum === 91) f.vy = 1.8;
      else if (f.formNum === 92) {
        if (f.y < 16) f.vy = 1;
        else {
          f.vy = 0;
          if (f.fireDelay > 0) f.fireDelay--;
          if (f.fireDelay === 0) {
            const alive = f.members.filter((m) => m.alive);
            if (alive.length) {
              const shooter = alive[Math.floor(Math.random() * alive.length)];
              spawnEnemy(5, shooter.x + shooter.w / 2 - 2, shooter.y + shooter.h);
              f.fireDelay = 40;
            }
          }
        }
      } else if (f.formNum === 93) f.vy = 1;
      else f.vy = 0;

      f.x += f.vx;
      f.y += f.vy;
      let anyAlive = false;
      for (const m of f.members) {
        if (m.alive) {
          anyAlive = true;
          if (f.formNum !== 94) {
            m.x += f.vx;
            m.y += f.vy;
          }
        }
      }
      if (!anyAlive || f.y > H + 40) state.formations.splice(i, 1);
    }

    // Update enemies + collisions
    for (let i = state.enemies.length - 1; i >= 0; i--) {
      const e = state.enemies[i];
      if (!e.inFormation) {
        if (e.type === 1) {
          if (e.y > 80) {
            e.vy = 0;
            if (s.x - e.x >= 5) e.vx = 1;
            else if (s.x - e.x <= -5) e.vx = -1;
            else if (e.delay >= 24) {
              e.vx = 0;
              if (!s.dead) spawnEnemy(5, e.x + e.w / 2 - 2, e.y + e.h);
              e.delay = 0;
            }
          } else {
            e.vy = 1;
          }
          e.delay++;
        } else if (e.type === 2) {
          const dx = s.x - e.x;
          const dy = s.y - e.y;
          const dist = Math.hypot(dx, dy) || 1;
          e.vx = (dx / dist) * 2;
          e.vy = (dy / dist) * 2;
        }
        e.x += e.vx;
        e.y += e.vy;
      }

      if (e.y > H + 60 || e.x > W + 120 || e.x < -120) {
        e.alive = false;
        state.enemies.splice(i, 1);
        continue;
      }

      // Ship collision
      if (!s.dead && rectHit(s, e)) {
        e.alive = false;
        state.enemies.splice(i, 1);
        if (s.shield) {
          s.shield = false;
          playSound('hit');
        } else if (s.invuln <= 0) {
          spawnAmmo(39, s.x + s.w / 2, s.y + s.h / 2, 'explosion');
          playSound('hit');
          state.lives--;
          state.deathTimer = 30;
          s.dead = true;
          if (state.lives < 0) {
            state.gameOver = true;
            recordScore(state.score);
          }
          updateHud();
        }
        continue;
      }

      // Ammo collision (ignore enemy bullets type 5)
      if (e.type !== 5) {
        for (let j = state.ammos.length - 1; j >= 0; j--) {
          const a = state.ammos[j];
          if (!rectHit(e, a)) continue;
          if (a.type === 38) {
            const cx = a.x + a.w / 2, cy = a.y + a.h / 2;
            state.ammos.splice(j, 1);
            spawnAmmo(39, cx, cy, 'explosion');
            playSound('hit');
          } else {
            e.hp -= a.damage;
            if (a.timer < 0) state.ammos.splice(j, 1);
          }
          if (e.hp <= 0) {
            const cx = e.x + e.w / 2, cy = e.y + e.h / 2;
            spawnAmmo(state.boom ? 39 : 37, cx, cy);
            playSound('hit');
            state.score += e.score;
            e.alive = false;
            state.enemies.splice(i, 1);
            break;
          }
        }
      }
    }

    // Spawn next wave if field empty
    if (state.enemies.length === 0 && !state.gameOver) {
      if (Math.random() < 0.5) {
        spawnEnemy(Math.floor(Math.random() * 4));
      } else {
        spawnFormation(Math.floor(Math.random() * 5) + 90);
      }
    }
  }

  function render() {
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);

    // Stars
    ctx.fillStyle = '#fff';
    for (const st of stars) ctx.fillRect(st.x, st.y, 4, 4);

    if (state.menu) {
      if (state.hsMenu) {
        writeBitmapText('HIGHSCORES', W / 2, H / 4, 2);
        for (let i = 0; i < highscores.length; i++) {
          writeBitmapText(String(highscores[i]), W / 2, 30 * i + (H * 3) / 8, 0);
        }
        if (state.reddit && imgs.alien) {
          ctx.drawImage(imgs.alien, W - 50, H - 50);
        }
      } else if (state.passMenu) {
        writeBitmapText('PASSCODE', W / 2, H / 4, 2);
        writeBitmapText(state.passcode || '_', W / 2, H / 2, 1);
      } else if (state.credits) {
        writeBitmapText('MADE BY', W / 2, H / 4, 1);
        writeBitmapText('BRANDON SURMANSKI', W / 2, H / 2, 1);
        writeBitmapText('2009', W / 2, (H * 3) / 4, 1);
      } else if (state.options) {
        const opts = ['OPTIONS', 'PASSCODE', 'CREDITS', 'BACK'];
        const sel = ((state.selection % 3) + 3) % 3;
        for (let i = 0; i < opts.length; i++) {
          const col = i === 0 ? 2 : (i - 1 === sel ? 1 : 0);
          writeBitmapText(opts[i], W / 2, (H * (i + 1) * 3) / 16, col);
        }
      } else {
        if (imgs.title) ctx.drawImage(imgs.title, W / 2 - imgs.title.width / 2, (H * 3) / 16);
        const menuItems = ['START', 'HIGHSCORES', 'OPTIONS'];
        const sel = ((state.selection % 3) + 3) % 3;
        for (let i = 0; i < menuItems.length; i++) {
          writeBitmapText(menuItems[i], W / 2, (H * (i + 2)) / 6, i === sel ? 1 : 0);
        }
      }
      return;
    }

    // Items
    for (const it of state.items) {
      const im = imgs[it.spriteKey];
      if (im) ctx.drawImage(im, Math.round(it.x), Math.round(it.y), it.w, it.h);
    }

    // Ammo
    for (const a of state.ammos) {
      if (a.type >= 30 && a.type <= 35) {
        ctx.fillStyle = DAMAGE_COLORS[Math.min(DAMAGE_COLORS.length - 1, a.damageBase)] || '#ff2222';
        ctx.fillRect(Math.round(a.x), Math.round(a.y), a.w, a.h);
      }
      if (a.spriteKey && imgs[a.spriteKey]) {
        ctx.drawImage(imgs[a.spriteKey], Math.round(a.x), Math.round(a.y), a.w, a.h);
      }
    }

    // Enemies
    for (const e of state.enemies) {
      if (e.type === 5) {
        ctx.fillStyle = '#ff2a2a';
        ctx.fillRect(Math.round(e.x), Math.round(e.y), e.w, e.h);
      } else if (e.spriteKey && imgs[e.spriteKey]) {
        ctx.drawImage(imgs[e.spriteKey], Math.round(e.x), Math.round(e.y), e.w, e.h);
      }
    }

    // Player ship & shield
    const s = state.ship;
    if (!s.dead && (s.invuln === 0 || (s.invuln & 4) === 0)) {
      ctx.drawImage(imgs.ship, Math.round(s.x), Math.round(s.y), s.w, s.h);
      if (s.shield && imgs.shield) {
        ctx.drawImage(imgs.shield, Math.round(s.x - 8), Math.round(s.y - 8), 56, 56);
      }
    }

    // Classic on-canvas HUD (bitmap score + lives + bombs)
    const sc = String(state.score);
    for (let i = 0; i < sc.length; i++) {
      const g = fontGlyphs[0][sc.charCodeAt(i) - 48];
      if (g) ctx.drawImage(g.img, g.sx, g.sy, g.sw, g.sh, i * 20 + 8, 18, g.sw, g.sh);
    }
    for (let i = 0; i < Math.min(10, Math.max(0, state.lives)); i++) {
      ctx.drawImage(imgs.life, W - (i * 20 + 24), 18, 12, 16);
    }
    for (let i = 0; i < Math.min(10, Math.max(0, state.bombs)); i++) {
      ctx.drawImage(imgs.bomb, W - (i * 20 + 28), 40, 16, 16);
    }
    if (state.deathTimer > 0 && imgs.lifeLoss) {
      ctx.drawImage(imgs.lifeLoss, W - (Math.max(0, state.lives) * 20 + 24), 4, 12, 16);
    }

    if (state.ship.dead && !state.gameOver && state.deathTimer === 0) {
      writeBitmapText('PRESS SPACE', W / 2, H / 2, 1);
    }

    if (state.pause) {
      writeBitmapText('PAUSED', W / 2, H / 4, 2);
      const sel = ((state.selection % 2) + 2) % 2;
      writeBitmapText('CONTINUE', W / 2, H / 2, sel === 0 ? 1 : 0);
      writeBitmapText('EXIT', W / 2, (H * 3) / 4, sel === 1 ? 1 : 0);
    }

    if (state.gameOver && imgs.gameOver) {
      ctx.drawImage(imgs.gameOver, W / 2 - imgs.gameOver.width / 2, H / 2 - imgs.gameOver.height / 2);
      writeBitmapText('PRESS SPACE', W / 2, H / 2 + 48, 1);
    }
  }

  function updateHud() {
    if (hudScore) hudScore.textContent = String(state.score);
    if (hudLives) hudLives.textContent = String(Math.max(0, state.lives));
    if (hudBombs) hudBombs.textContent = String(state.bombs);
    if (hudWeapon && state.ship) {
      hudWeapon.textContent = `${WEAPON_NAMES[state.ship.laserType] || 'Laser'} Lv.${state.ship.damage}`;
    }
    if (hudHint) {
      if (state.menu) hudHint.textContent = state.passMenu ? 'Type passcode (A-Z) + Enter' : '↑/↓ Navigate • Enter / Space / Click Select';
      else if (state.gameOver) hudHint.textContent = `Game Over! Final Score: ${state.score} — Press Space`;
      else if (state.ship.dead) hudHint.textContent = 'Ship destroyed! Press Space to respawn';
      else hudHint.textContent = 'Arrows / WASD Move • Space Fire • B / Shift Bomb • Enter Pause';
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
    ensureAudio();

    if (state.passMenu) {
      if (e.key === 'Backspace') state.passcode = state.passcode.slice(0, -1);
      else if (e.key === 'Enter' || e.key === 'Escape') handleMenuSelect();
      else if (/^[a-zA-Z]$/.test(e.key) && state.passcode.length < 10) {
        state.passcode += e.key.toUpperCase();
      }
      return;
    }

    if (state.menu || state.pause) {
      if (e.code === 'ArrowUp' || e.code === 'KeyW') state.selection--;
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') state.selection++;
      else if (e.code === 'Enter' || e.code === 'Space' || e.code === 'Escape') handleMenuSelect();
      return;
    }

    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = true;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = true;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') keys.up = true;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') keys.down = true;
    if (e.code === 'Space' || e.key === ' ' || e.keyCode === 32) {
      if (!keys.fire) firePlayerShot();
      keys.fire = true;
    }
    if (e.code === 'KeyB' || e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'ControlLeft') {
      fireBomb();
    }
    if (e.code === 'Enter' || e.code === 'Escape') handleMenuSelect();
    if (e.code === 'KeyM') toggleMute();
  }, { capture: true, passive: false });

  window.addEventListener('keypress', (e) => {
    if (isScrollKey(e) && !isEditable()) e.preventDefault();
  }, { capture: true, passive: false });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = false;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = false;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') keys.up = false;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') keys.down = false;
    if (e.code === 'Space' || e.key === ' ' || e.keyCode === 32) keys.fire = false;
  });

  canvas.addEventListener('click', () => {
    canvas.focus();
    ensureAudio();
    if (state.menu || state.gameOver || state.ship.dead) {
      if (state.ship && state.ship.dead && !state.gameOver && !state.menu) firePlayerShot();
      else handleMenuSelect();
    }
  });

  function toggleMute() {
    muted = !muted;
    if (masterGain) masterGain.gain.value = muted ? 0 : 0.45;
    const b = document.getElementById('btn-mute');
    if (b) b.textContent = muted ? '🔇 Sound: Off' : '🔊 Sound: On';
  }

  const btnMute = document.getElementById('btn-mute');
  if (btnMute) btnMute.addEventListener('click', () => { ensureAudio(); toggleMute(); });

  const btnBomb = document.getElementById('btn-bomb');
  if (btnBomb) btnBomb.addEventListener('click', () => { ensureAudio(); fireBomb(); canvas.focus(); });

  const btnRestart = document.getElementById('btn-restart');
  if (btnRestart) btnRestart.addEventListener('click', () => { ensureAudio(); resetGame(false); canvas.focus(); });

  const btnFs = document.getElementById('btn-fullscreen');
  if (btnFs) btnFs.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else canvas.requestFullscreen?.();
  });

  function bindHold(id, prop) {
    const el = document.getElementById(id);
    if (!el) return;
    const down = (e) => {
      e.preventDefault();
      ensureAudio();
      if (state.menu) state.menu = false;
      keys[prop] = true;
      if (prop === 'fire') firePlayerShot();
    };
    const up = (e) => { e.preventDefault(); keys[prop] = false; };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointerleave', up);
    el.addEventListener('pointercancel', up);
  }
  bindHold('touch-left', 'left');
  bindHold('touch-right', 'right');
  bindHold('touch-up', 'up');
  bindHold('touch-down', 'down');
  bindHold('touch-fire', 'fire');

  async function boot() {
    try {
      const spriteList = [
        ['ship', 'Sprites/ship8.gif'],
        ['shield', 'Sprites/shield.gif'],
        ['life', 'Sprites/life.gif'],
        ['lifeLoss', 'Sprites/lifeLoss.gif'],
        ['bomb', 'Sprites/bombIcon.gif'],
        ['explosion', 'Sprites/explosion.gif'],
        ['tinyExplosion', 'Sprites/tiny_explosion.gif'],
        ['title', 'Sprites/titleImg.gif'],
        ['gameOver', 'Sprites/gameOver.gif'],
        ['alien', 'Sprites/alien.gif'],
        ['font0', 'Sprites/font0.gif'],
        ['font1', 'Sprites/font1.gif'],
        ['font2', 'Sprites/font2.gif'],
        ['asteroid1', 'Sprites/asteroid1.gif'],
        ['asteroid2', 'Sprites/asteroid2.gif'],
        ['asteroid3', 'Sprites/asteroid3.gif'],
        ['bad1', 'Sprites/bad1.gif'],
        ['seeker', 'Sprites/seeker.gif'],
        ['rocket', 'Sprites/rocket.gif'],
        ['rocket2', 'Sprites/rocket2.gif'],
        ['upgrade0', 'Sprites/upgrade0.gif'],
        ['upgrade1', 'Sprites/upgrade1.gif'],
        ['bombUp', 'Sprites/bombUp.gif'],
        ['speedUp', 'Sprites/speedUp.gif'],
        ['shieldIcon', 'Sprites/shieldIcon.gif'],
        ['sineIcon', 'Sprites/sineIcon.gif'],
        ['boomerangIcon', 'Sprites/boomerangIcon.gif'],
        ['spreaderIcon', 'Sprites/spreaderIcon.gif'],
      ];
      await Promise.all([
        ...spriteList.map(([k, p]) => loadImage(k, p)),
        loadSound('hit', 'Sounds/hit.wav'),
        loadSound('beam', 'Sounds/sineBeam.wav'),
      ]);

      fontGlyphs[0] = splitFontSheet(imgs.font0);
      fontGlyphs[1] = splitFontSheet(imgs.font1);
      fontGlyphs[2] = splitFontSheet(imgs.font2);

      resetGame(true);
      if (statusEl) statusEl.style.display = 'none';

      let accum = 0;
      let last = performance.now();
      let hudTick = 0;
      function loop(now) {
        const dt = Math.min(100, now - last);
        last = now;
        accum += dt;
        const stepMs = state.drawSpeed;
        while (accum >= stepMs) {
          stepGame();
          accum -= stepMs;
        }
        render();
        if (++hudTick % 6 === 0) updateHud();
        requestAnimationFrame(loop);
      }
      requestAnimationFrame(loop);
    } catch (err) {
      if (statusEl) statusEl.textContent = 'Error loading sprites: ' + err.message;
    }
  }

  boot();
})();
