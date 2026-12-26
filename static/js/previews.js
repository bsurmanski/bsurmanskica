(function () {
  'use strict';

  // Live procedural card previews (auto-pause when scrolled offscreen via IntersectionObserver)
  const canvases = document.querySelectorAll('canvas[data-preview]');
  if (!canvases.length) return;

  const visibleSet = new Set();
  const io = 'IntersectionObserver' in window
    ? new IntersectionObserver((entries) => {
        for (const en of entries) {
          if (en.isIntersecting) visibleSet.add(en.target);
          else visibleSet.delete(en.target);
        }
      }, { rootMargin: '80px' })
    : null;

  const runners = [];

  canvases.forEach((cv) => {
    if (io) io.observe(cv);
    else visibleSet.add(cv);

    const kind = cv.dataset.preview;
    const c = cv.getContext('2d');
    const W = cv.width;
    const H = cv.height;

    if (kind === 'tree') {
      let tracers = [];
      let pause = 0;
      function hash1(x, seed) {
        x = (x + seed) | 0;
        x = ((x << 13) ^ x) | 0;
        const x2 = Math.imul(x, x);
        const n = (Math.imul(x, (Math.imul(x2, 15731) + 789221) | 0) + 1376312589) & 0x7fffffff;
        return 1.0 - n / 1073741824.0;
      }
      function perlin1(x, seed) {
        const fx = Math.floor(x);
        const frac = x - fx;
        const s = frac * frac * frac * (10 + frac * (-15 + 6 * frac));
        const u = frac * hash1(fx, seed);
        const v = (frac - 1) * hash1(fx + 1, seed);
        return u + s * (v - u);
      }
      function reset() {
        c.fillStyle = '#090b0f';
        c.fillRect(0, 0, W, H);
        tracers = [{ x: W / 2, y: H - 10, a: 0, life: H * 0.74, seed: (Math.random() * 1e7) | 0 }];
      }
      reset();
      runners.push({
        cv,
        step() {
          if (tracers.length === 0) {
            if (++pause > 140) { pause = 0; reset(); }
            return;
          }
          for (let s = 0; s < 2; s++) {
            for (let i = tracers.length - 1; i >= 0; i--) {
              const t = tracers[i];
              t.y -= Math.cos(t.a);
              t.x += Math.sin(t.a) + perlin1(t.y / 8, t.seed);
              t.life--;
              c.fillStyle = t.life < 12 ? '#d89a3e' : '#e6ece8';
              c.fillRect(t.x | 0, t.y | 0, 1, 1);
              if (tracers.length < 180 && Math.random() < 0.13 && t.y < H * 0.68) {
                tracers.push({
                  x: t.x,
                  y: t.y,
                  a: t.a + (Math.random() - 0.5) * 1.4,
                  life: t.life * Math.random(),
                  seed: (Math.random() * 1e7) | 0,
                });
              }
              if (t.life <= 0) tracers.splice(i, 1);
            }
          }
        },
      });
    } else if (kind === 'mars') {
      const stars = Array.from({ length: 44 }, () => [Math.random() * W, Math.random() * H * 0.72, 0.35 + Math.random() * 0.65]);
      let t = 0;
      runners.push({
        cv,
        step() {
          t += 0.014;
          c.fillStyle = '#0d0914';
          c.fillRect(0, 0, W, H);
          for (const [sx, sy, a] of stars) {
            c.fillStyle = `rgba(215,200,240,${a})`;
            c.fillRect(sx | 0, sy | 0, 2, 2);
          }
          // Two orbiting moons
          const m1x = W * 0.5 + Math.cos(t) * (W * 0.34);
          const m1y = H * 0.23 + Math.sin(t * 1.4) * 8;
          c.fillStyle = '#d4cbb8';
          c.beginPath(); c.arc(m1x, m1y, 9, 0, Math.PI * 2); c.fill();

          const m2x = W * 0.5 + Math.cos(-t * 0.7 + 1.8) * (W * 0.42);
          const m2y = H * 0.32 + Math.sin(t * 0.9) * 6;
          c.fillStyle = '#9b938c';
          c.beginPath(); c.arc(m2x, m2y, 5, 0, Math.PI * 2); c.fill();

          // Rusty Mars sphere horizon
          const R = W * 0.58;
          const cy = H + R * 0.55;
          c.fillStyle = '#8b4730';
          c.beginPath(); c.arc(W / 2, cy, R, Math.PI * 1.12, Math.PI * 1.88); c.fill();

          // Conway pixel trees evolving along the Martian horizon
          for (let i = -9; i <= 9; i++) {
            const ang = -Math.PI / 2 + i * 0.08 + Math.sin(t * 0.3) * 0.03;
            if (((Math.floor(t * 0.85) + i * 7) & 3) === 0) continue;
            const tx = W / 2 + Math.cos(ang) * R;
            const ty = cy + Math.sin(ang) * R;
            c.fillStyle = '#4e7d44';
            c.fillRect((tx - 3) | 0, (ty - 10) | 0, 6, 8);
            c.fillStyle = '#5d3e28';
            c.fillRect((tx - 1) | 0, (ty - 3) | 0, 2, 5);
          }
        },
      });
    } else if (kind === 'surveillance') {
      let rot = 0;
      runners.push({
        cv,
        step() {
          rot += 0.008;
          c.fillStyle = '#060708';
          c.fillRect(0, 0, W, H);
          const cx = W / 2;
          const cy = H * 0.64;
          const baseR = H * 0.42;
          c.fillStyle = '#ffffff';
          for (let i = 0; i < 240; i++) {
            const a = (i / 240) * Math.PI * 2;
            const n = Math.abs(Math.sin(a * 4) * 3.5 + Math.cos(a * 9) * 2.1 + Math.sin(a * 17) * 1.1);
            const r = baseR + n;
            c.fillRect((cx + Math.cos(a + rot) * r) | 0, (cy + Math.sin(a + rot) * r) | 0, 1, 1);
          }
          // Falling star particles
          for (let k = 0; k < 10; k++) {
            const prog = ((rot * 1.4 + k * 0.13) % 1);
            const ang = -Math.PI / 2 + Math.sin(k * 2.1) * 1.1;
            const pr = baseR + (1 - prog) * (H * 0.52);
            c.fillStyle = 'rgba(255,255,255,0.75)';
            c.fillRect((cx + Math.cos(ang) * pr) | 0, (cy + Math.sin(ang) * pr) | 0, 2, 2);
          }
          // Tiny glowing egg at top crest
          c.fillStyle = '#f2e8b8';
          c.fillRect((cx - 3) | 0, (cy - baseR - 9) | 0, 6, 8);
        },
      });
    } else if (kind === 'bighead') {
      let t = 0;
      runners.push({
        cv,
        step() {
          t += 0.04;
          c.fillStyle = '#182430';
          c.fillRect(0, 0, W, H);
          // Ground & platforms (classic PNG-map platformer vibe)
          c.fillStyle = '#2d5a3c';
          c.fillRect(0, H - 28, W, 28);
          c.fillRect(W * 0.25, H - 62, W * 0.28, 10);
          c.fillRect(W * 0.6, H - 88, W * 0.26, 10);
          // Cake goal
          const gx = W * 0.72, gy = H - 102;
          c.fillStyle = '#f3d28f';
          c.fillRect(gx, gy + 4, 14, 10);
          c.fillStyle = '#d85a4a';
          c.fillRect(gx, gy + 2, 14, 4);
          // Hopping Bighead sprite
          const px = ((t * 16) % (W - 30)) + 15;
          const hop = Math.abs(Math.sin(t * 2.2)) * 22;
          const py = H - 42 - hop;
          c.fillStyle = '#f2c79b';
          c.fillRect(px | 0, py | 0, 12, 12);
          c.fillStyle = '#181a1b';
          c.fillRect((px + 3) | 0, (py + 4) | 0, 2, 2);
          c.fillRect((px + 8) | 0, (py + 4) | 0, 2, 2);
        },
      });
    } else if (kind === 'ld30') {
      let t = 0;
      const splashes = [];
      const waterY = Math.round(H * 0.54);
      const blocks = [
        { x: 40, y: waterY - 26, w: 54, h: 14, spike: 18 },
        { x: 126, y: waterY + 26, w: 62, h: 14, spike: 26 },
        { x: 215, y: waterY - 34, w: 52, h: 14, spike: -1 },
        { x: 295, y: waterY + 18, w: 58, h: 14, spike: 14 },
      ];
      let prevUnderwater = false;
      runners.push({
        cv,
        step() {
          t += 0.032;
          // Volcanic twilight sky
          c.fillStyle = '#23171d';
          c.fillRect(0, 0, W, waterY);
          c.fillStyle = '#3b2126';
          c.fillRect(0, waterY - 26, W, 26);

          // Distant volcanic peaks
          c.fillStyle = '#191115';
          for (let i = 0; i < 6; i++) {
            const mx = ((i * 58 - (t * 10) % 58) + W + 58) % (W + 58) - 58;
            c.beginPath();
            c.moveTo(mx, waterY);
            c.lineTo(mx + 26, waterY - 34 - (i % 2) * 12);
            c.lineTo(mx + 56, waterY);
            c.fill();
          }

          // Deep underwater backdrop
          c.fillStyle = '#0d2236';
          c.fillRect(0, waterY, W, H - waterY);

          // Scrolling PNG-chunk rock platforms + red spikes
          const scroll = (t * 28) % 340;
          for (const b of blocks) {
            for (const offset of [0, 340]) {
              const bx = b.x - scroll + offset;
              if (bx + b.w < -10 || bx > W + 10) continue;
              c.fillStyle = '#181a1c';
              c.fillRect(bx | 0, b.y | 0, b.w, b.h);
              c.fillStyle = '#383d42';
              c.fillRect(bx | 0, b.y | 0, b.w, 3);
              if (b.spike >= 0) {
                const sx = (bx + b.spike) | 0;
                const sy = b.y < waterY ? b.y - 6 : b.y + b.h;
                c.fillStyle = '#d9483b';
                c.fillRect(sx, sy, 6, 6);
                c.fillStyle = '#ff8b7b';
                c.fillRect(sx + 2, sy + 1, 2, 3);
              }
            }
          }

          // Player diving across the waterline (inverted gravity underwater)
          const px = Math.round(W * 0.48);
          const py = waterY + Math.sin(t * 1.45) * 34;
          const underwater = py >= waterY;
          if (underwater !== prevUnderwater) {
            prevUnderwater = underwater;
            for (let k = 0; k < 10; k++) {
              splashes.push({
                x: px + (Math.random() - 0.5) * 10,
                y: waterY,
                vx: (Math.random() - 0.5) * 1.8 - 0.4,
                vy: (underwater ? -1 : 1) * (0.7 + Math.random() * 1.6),
                life: 24 + Math.random() * 14,
              });
            }
          }

          // Runner sprite (upright in air, flipped underwater)
          c.fillStyle = underwater ? '#89e0ff' : '#f2d399';
          c.fillRect(px - 4, (py - 6) | 0, 8, 12);
          c.fillStyle = '#d8643a';
          c.fillRect(px - 4, (underwater ? py + 2 : py - 6) | 0, 8, 4);

          // Translucent shimmering water surface overlay
          c.fillStyle = 'rgba(46, 134, 206, 0.34)';
          c.fillRect(0, waterY, W, H - waterY);
          c.fillStyle = 'rgba(155, 222, 255, 0.72)';
          for (let wx = 0; wx < W; wx += 4) {
            const wy = waterY + Math.sin(wx * 0.08 + t * 3.4) * 1.8;
            c.fillRect(wx, wy | 0, 4, 2);
          }

          // Splash pixels
          for (let i = splashes.length - 1; i >= 0; i--) {
            const s = splashes[i];
            s.x += s.vx;
            s.y += s.vy;
            s.vy += (s.y < waterY ? 0.07 : -0.07);
            s.life--;
            c.fillStyle = `rgba(190, 236, 255, ${Math.max(0, s.life / 36)})`;
            c.fillRect(s.x | 0, s.y | 0, 2, 2);
            if (s.life <= 0) splashes.splice(i, 1);
          }

          // Chasing red spike Killwall on the left edge
          const wallX = 12 + Math.sin(t * 2.1) * 3;
          c.fillStyle = '#240b0e';
          c.fillRect(0, 0, wallX | 0, H);
          c.fillStyle = '#e04238';
          for (let ky = 4; ky < H; ky += 12) {
            c.fillRect(wallX | 0, ky, 5, 6);
            c.fillRect((wallX + 5) | 0, ky + 2, 3, 2);
          }
        },
      });
    } else if (kind === 'ship8') {
      const stars = Array.from({ length: 48 }, () => ({
        x: Math.random() * W,
        y: Math.random() * H,
        v: 0.4 + Math.random() * 1.5,
      }));
      const bullets = [];
      const enemies = Array.from({ length: 6 }, (_, i) => ({
        x: 34 + i * 34,
        y: 26 + (i % 2) * 16,
        phase: i * 0.9,
        kind: i % 3,
      }));
      const pops = [];
      let t = 0;
      let fireCd = 0;
      runners.push({
        cv,
        step() {
          t += 0.04;
          c.fillStyle = '#07090f';
          c.fillRect(0, 0, W, H);

          // Scrolling starfield
          for (const s of stars) {
            s.y += s.v;
            if (s.y > H) { s.y = 0; s.x = Math.random() * W; }
            c.fillStyle = s.v > 1.2 ? 'rgba(220,235,255,0.85)' : 'rgba(130,155,195,0.5)';
            c.fillRect(s.x | 0, s.y | 0, s.v > 1.3 ? 2 : 1, s.v > 1.3 ? 2 : 1);
          }

          // Player Ship8 weaving along the bottom
          const sx = W * 0.5 + Math.sin(t * 0.95) * (W * 0.34);
          const sy = H - 24;

          if (--fireCd <= 0) {
            fireCd = 11;
            bullets.push({ x: sx - 5, y: sy - 8, c: '#4be3ff' });
            bullets.push({ x: sx + 5, y: sy - 8, c: '#4be3ff' });
            if ((Math.floor(t * 3) % 3) === 0) {
              bullets.push({ x: sx, y: sy - 11, c: '#ff6bd6', wave: true, baseX: sx, age: 0 });
            }
          }

          // Enemy formation drifting & looping
          for (const e of enemies) {
            const ex = ((e.x + Math.sin(t * 0.8 + e.phase) * 18) + W) % W;
            const ey = (e.y + (t * 8) % (H * 0.55));
            const drawY = ey > H * 0.62 ? ey - H * 0.55 : ey;
            e._x = ex;
            e._y = drawY;
            c.fillStyle = e.kind === 0 ? '#e8524a' : e.kind === 1 ? '#57d478' : '#b8946e';
            c.fillRect((ex - 5) | 0, (drawY - 4) | 0, 10, 8);
            c.fillStyle = '#07090f';
            c.fillRect((ex - 3) | 0, (drawY - 1) | 0, 2, 2);
            c.fillRect((ex + 1) | 0, (drawY - 1) | 0, 2, 2);
          }

          // Lasers & hit sparks
          for (let i = bullets.length - 1; i >= 0; i--) {
            const b = bullets[i];
            b.y -= 3.6;
            if (b.wave) {
              b.age += 0.35;
              b.x = b.baseX + Math.sin(b.age) * 10;
            }
            c.fillStyle = b.c;
            c.fillRect((b.x - 1) | 0, b.y | 0, 2, 7);

            let hit = false;
            for (const e of enemies) {
              if (Math.abs(b.x - e._x) < 7 && Math.abs(b.y - e._y) < 7) {
                hit = true;
                pops.push({ x: e._x, y: e._y, life: 14 });
                break;
              }
            }
            if (hit || b.y < -8) bullets.splice(i, 1);
          }

          // Retro pixel explosions
          for (let i = pops.length - 1; i >= 0; i--) {
            const p = pops[i];
            const r = (15 - p.life) * 0.7;
            c.fillStyle = p.life > 7 ? '#ffe875' : '#ff6b3d';
            c.fillRect((p.x - r) | 0, (p.y - r) | 0, 2, 2);
            c.fillRect((p.x + r) | 0, (p.y - r) | 0, 2, 2);
            c.fillRect((p.x - r) | 0, (p.y + r) | 0, 2, 2);
            c.fillRect((p.x + r) | 0, (p.y + r) | 0, 2, 2);
            if (--p.life <= 0) pops.splice(i, 1);
          }

          // Ship8 pixel silhouette + thruster glow
          c.fillStyle = '#ff9c38';
          c.fillRect((sx - 2) | 0, (sy + 7) | 0, 4, (t * 10 | 0) % 2 === 0 ? 5 : 3);
          c.fillStyle = '#dce8f5';
          c.fillRect((sx - 2) | 0, (sy - 8) | 0, 4, 14);
          c.fillStyle = '#4e9af5';
          c.fillRect((sx - 8) | 0, (sy - 1) | 0, 16, 6);
          c.fillStyle = '#8ef0ff';
          c.fillRect((sx - 1) | 0, (sy - 5) | 0, 2, 4);
        },
      });
    }
  });

  function frame() {
    for (let i = 0; i < runners.length; i++) {
      if (visibleSet.has(runners[i].cv)) {
        runners[i].step();
      }
    }
    requestAnimationFrame(frame);
  }
  if (runners.length) requestAnimationFrame(frame);
})();
