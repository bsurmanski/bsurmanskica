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
      function reset() {
        c.fillStyle = '#090b0f';
        c.fillRect(0, 0, W, H);
        tracers = [{ x: W / 2, y: H - 10, a: 0, life: H * 0.74 }];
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
              t.x += Math.sin(t.a) + Math.sin(t.y * 0.12) * 0.35;
              t.life--;
              c.fillStyle = t.life < 12 ? '#d89a3e' : '#e6ece8';
              c.fillRect(t.x | 0, t.y | 0, 1, 1);
              if (tracers.length < 180 && Math.random() < 0.13 && t.y < H * 0.68) {
                tracers.push({ x: t.x, y: t.y, a: t.a + (Math.random() - 0.5) * 1.4, life: t.life * Math.random() });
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
