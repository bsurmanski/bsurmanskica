(function () {
  'use strict';

  const canvas = document.getElementById('sketch-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  const tabsEl = document.getElementById('sketch-tabs');
  const controlsEl = document.getElementById('sketch-controls');
  const titleEl = document.getElementById('sketch-title');
  const descEl = document.getElementById('sketch-desc');
  const repoEl = document.getElementById('sketch-repo');
  const hintEl = document.getElementById('sketch-hint');
  const btnPause = document.getElementById('btn-sketch-pause');
  const btnReset = document.getElementById('btn-sketch-reset');
  const btnSave = document.getElementById('btn-sketch-save');

  const W = 320;
  const H = 240;

  // Offscreen 320x240 buffer scaled crisply 2x to 640x480
  const off = document.createElement('canvas');
  off.width = W;
  off.height = H;
  const octx = off.getContext('2d');
  let imgData = octx.createImageData(W, H);

  let paused = false;
  let activeId = 'treeTrace';
  let pointerDown = false;
  let pointerX = W / 2;
  let pointerY = H / 2;

  // ---- Shared deterministic noise helpers matching SDLDemos/noise & treeTrace/noise.c ----
  let noiseSeed = 1337;
  function hash1(x, seedOffset) {
    x = (x + noiseSeed + (seedOffset || 0)) | 0;
    x = ((x << 13) ^ x) | 0;
    const x2 = Math.imul(x, x);
    const n = (Math.imul(x, (Math.imul(x2, 15731) + 789221) | 0) + 1376312589) & 0x7fffffff;
    return 1.0 - n / 1073741824.0;
  }
  function sCurve(t) { return t * t * t * (10 + t * (-15 + 6 * t)); }
  function value1(x, seedOffset) {
    const fx = Math.floor(x);
    const t = sCurve(x - fx);
    const a = hash1(fx, seedOffset);
    const b = hash1(fx + 1, seedOffset);
    return a + t * (b - a);
  }
  function perlin1(x, seedOffset) {
    const fx = Math.floor(x);
    const dx0 = hash1(fx, seedOffset);
    const dx1 = hash1(fx + 1, seedOffset);
    const frac = x - fx;
    const u = frac * dx0;
    const v = (frac - 1) * dx1;
    return u + sCurve(frac) * (v - u);
  }
  function fracPerlin1(x, octaves) {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += value1(x * freq) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / (norm || 1);
  }
  function hash2(x, y) {
    return hash1((x | 0) + Math.imul(y | 0, 57));
  }
  function perlin2(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = sCurve(x - ix), fy = sCurve(y - iy);
    const n00 = hash2(ix, iy), n10 = hash2(ix + 1, iy);
    const n01 = hash2(ix, iy + 1), n11 = hash2(ix + 1, iy + 1);
    const nx0 = n00 + fx * (n10 - n00);
    const nx1 = n01 + fx * (n11 - n01);
    return nx0 + fy * (nx1 - nx0);
  }
  function fracPerlin2(x, y, octaves) {
    let sum = 0, amp = 1, freq = 1, norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += perlin2(x * freq, y * freq) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / (norm || 1);
  }

  function clearPixels(r, g, b) {
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
    }
  }
  function putPx(x, y, r, g, b) {
    const ix = x | 0, iy = y | 0;
    if (ix < 0 || ix >= W || iy < 0 || iy >= H) return;
    const idx = (iy * W + ix) * 4;
    const d = imgData.data;
    d[idx] = r; d[idx + 1] = g; d[idx + 2] = b; d[idx + 3] = 255;
  }
  function blitToMain() {
    octx.putImageData(imgData, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
  }

  // =========================================================================
  // 1. treeTrace (bsurmanski/treeTrace, Dec 2011)
  // =========================================================================
  const treeTrace = {
    id: 'treeTrace',
    label: 'Tree Tracer',
    year: 'Dec 2011',
    repo: 'https://github.com/bsurmanski/treeTrace',
    desc: 'Fractal particle tracers climb upward with Perlin wind sway and probabilistically fork into recursive branches.',
    hint: 'Click anywhere on the canvas to plant another tree!',
    params: { branchChance: 15, wind: 1.0, style: 'classic' },
    tracers: [],
    controls: [
      { key: 'branchChance', label: 'Branch %', type: 'range', min: 4, max: 30, step: 1 },
      { key: 'wind', label: 'Noise Sway', type: 'range', min: 0, max: 2.2, step: 0.1 },
      { key: 'style', label: 'Palette', type: 'select', options: [
        ['classic', 'Classic Mono'],
        ['canopy', 'Bark & Leaves'],
        ['cherry', 'Sakura'],
      ]},
    ],
    spawnRoot(x, y) {
      this.tracers.push({
        x: x !== undefined ? x : W / 2,
        y: y !== undefined ? y : (H * 7) / 8,
        angle: 0,
        life: Math.round((H * 6) / 8),
        maxLife: Math.round((H * 6) / 8),
        depth: 0,
        seed: (Math.random() * 1e7) | 0,
      });
    },
    init() {
      noiseSeed = (Math.random() * 1e6) | 0;
      clearPixels(8, 10, 14);
      this.tracers = [];
      this.spawnRoot(W / 2, (H * 7) / 8);
      blitToMain();
    },
    onClick(x, y) {
      this.spawnRoot(x, Math.max(40, y));
    },
    step() {
      const chance = this.params.branchChance / 100;
      const wind = this.params.wind;
      const style = this.params.style;

      for (let i = this.tracers.length - 1; i >= 0; i--) {
        const t = this.tracers[i];
        t.y -= Math.cos(t.angle);
        t.x += Math.sin(t.angle) + perlin1(t.y / 10, t.seed) * wind;
        t.life--;

        if (style === 'classic') {
          putPx(t.x, t.y, 255, 255, 255);
        } else {
          const frac = Math.max(0, t.life / t.maxLife);
          const r = Math.round(92 + 55 * (1 - frac));
          const g = Math.round(64 + 38 * (1 - frac));
          const b = Math.round(42 + 20 * (1 - frac));
          putPx(t.x, t.y, r, g, b);
          if (t.depth === 0 && frac > 0.45) {
            putPx(t.x + 1, t.y, r - 15, g - 12, b - 8);
          }
        }

        if (this.tracers.length < 700 && Math.random() < chance && t.y < (H * 5) / 8) {
          this.tracers.push({
            x: t.x,
            y: t.y,
            angle: t.angle + 1.0 - Math.random() * 2.0,
            life: Math.floor(t.life * Math.random()),
            maxLife: t.maxLife,
            depth: t.depth + 1,
            seed: (Math.random() * 1e7) | 0,
          });
        }

        if (t.life <= 0) {
          if (style === 'canopy') {
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                if (Math.random() < 0.65) {
                  putPx(t.x + dx, t.y + dy, 65 + ((Math.random() * 45) | 0), 170 + ((Math.random() * 65) | 0), 75);
                }
              }
            }
          } else if (style === 'cherry') {
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                if (Math.random() < 0.7) {
                  putPx(t.x + dx, t.y + dy, 245, 145 + ((Math.random() * 60) | 0), 185 + ((Math.random() * 50) | 0));
                }
              }
            }
          }
          this.tracers.splice(i, 1);
        }
      }
      blitToMain();
    },
  };

  // =========================================================================
  // 2. fire (SDLDemos/fire, Nov 2011)
  // =========================================================================
  const fireDemo = {
    id: 'fire',
    label: 'Cellular Fire',
    year: 'Nov 2011',
    repo: 'https://github.com/bsurmanski/SDLDemos/tree/master/fire',
    desc: 'Classic bottom-up 4-neighbor cellular fire diffusion written in 90 lines of C + SDL.',
    hint: 'Click and drag across the flames to paint extra embers!',
    params: { density: 80, heat: 215, cool: 1 },
    controls: [
      { key: 'density', label: 'Fuel %', type: 'range', min: 25, max: 100, step: 5 },
      { key: 'heat', label: 'Heat', type: 'range', min: 140, max: 255, step: 5 },
      { key: 'cool', label: 'Cooling', type: 'range', min: 0, max: 4, step: 1 },
    ],
    init() {
      clearPixels(0, 0, 0);
      blitToMain();
    },
    step() {
      const d = imgData.data;
      const density = this.params.density;
      const heat = this.params.heat;
      const cool = this.params.cool;

      // Clear bottom row & randomly ignite row H-2 (exact fire/main.c algorithm)
      const lastRow = (H - 1) * W * 4;
      for (let i = 0; i < W * 4; i += 4) {
        d[lastRow + i] = 0; d[lastRow + i + 1] = 0; d[lastRow + i + 2] = 0; d[lastRow + i + 3] = 255;
      }
      const fuelRow = (H - 2) * W * 4;
      for (let x = 0; x < W; x++) {
        const idx = fuelRow + x * 4;
        if (Math.random() * 100 < density) {
          d[idx] = heat;
          d[idx + 1] = (Math.random() * heat) | 0;
          d[idx + 2] = 0;
        } else {
          d[idx] = 0; d[idx + 1] = 0; d[idx + 2] = 0;
        }
        d[idx + 3] = 255;
      }

      if (pointerDown) {
        for (let dy = -4; dy <= 4; dy++) {
          for (let dx = -4; dx <= 4; dx++) {
            if (dx * dx + dy * dy <= 16) {
              putPx(pointerX + dx, pointerY + dy, 255, 190 + ((Math.random() * 65) | 0), 30);
            }
          }
        }
      }

      for (let y = 1; y < H - 2; y++) {
        for (let x = 1; x < W - 1; x++) {
          const i0 = (y * W + x) * 4;
          const i1 = ((y + 1) * W + (x + 1)) * 4;
          const i2 = ((y + 1) * W + (x - 1)) * 4;
          const i3 = ((y + 2) * W + x) * 4;
          d[i0]     = Math.max(0, (d[i1]     + d[i2]     + d[i3]     + d[i0]     - cool) >> 2);
          d[i0 + 1] = Math.max(0, (d[i1 + 1] + d[i2 + 1] + d[i3 + 1] + d[i0 + 1] - cool) >> 2);
          d[i0 + 2] = Math.max(0, (d[i1 + 2] + d[i2 + 2] + d[i3 + 2] + d[i0 + 2] - cool) >> 2);
        }
      }
      blitToMain();
    },
  };

  // =========================================================================
  // 3. fire-plasma (SDLDemos/fire-plasma, Nov 2011)
  // =========================================================================
  const plasmaDemo = {
    id: 'fire-plasma',
    label: 'Fire Plasma',
    year: 'Nov 2011',
    repo: 'https://github.com/bsurmanski/SDLDemos/tree/master/fire-plasma',
    desc: 'A happy bug in cellular fire: averaging packed 32-bit RGB integers directly (*(int*)p /= 5) creates psychedelic rainbow bit-bleed waves.',
    hint: 'Click and drag to inject glowing plasma ribbons!',
    params: { density: 60, divisor: 5 },
    buf32: new Uint32Array(W * H),
    controls: [
      { key: 'density', label: 'Spark %', type: 'range', min: 15, max: 95, step: 5 },
      { key: 'divisor', label: 'Bit Divisor', type: 'range', min: 4, max: 7, step: 1 },
    ],
    init() {
      this.buf32.fill(0);
      clearPixels(0, 0, 0);
      blitToMain();
    },
    step() {
      const b = this.buf32;
      // Shift entire frame up 1 row
      b.copyWithin(0, W, W * H);
      b.fill(0, (H - 1) * W);

      const dens = this.params.density;
      for (let x = 0; x < W; x++) {
        if (Math.random() * 100 < dens) {
          b[(H - 1) * W + x] = 0x00ff0000; // packed 0x00RRGGBB like SDL 32-bit RGB
        }
      }

      if (pointerDown) {
        const px = Math.max(2, Math.min(W - 3, pointerX | 0));
        const py = Math.max(2, Math.min(H - 3, pointerY | 0));
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            b[(py + dy) * W + (px + dx)] = 0x00ff0000;
          }
        }
      }

      const div = this.params.divisor;
      for (let y = 1; y < H - 1; y++) {
        const row = y * W;
        for (let x = 1; x < W - 1; x++) {
          const i = row + x;
          // Exact packed-int carry-bleed from fire-plasma/main.c!
          const sum = (b[i] + b[i + 1] + b[i - 1] + b[i + W] + b[i - W]) >>> 0;
          b[i] = (sum / div) >>> 0;
        }
      }

      const d = imgData.data;
      for (let i = 0; i < b.length; i++) {
        const v = b[i];
        const o = i * 4;
        d[o]     = (v >>> 16) & 255;
        d[o + 1] = (v >>> 8) & 255;
        d[o + 2] = v & 255;
        d[o + 3] = 255;
      }
      blitToMain();
    },
  };

  // =========================================================================
  // 4. voronoi / landmass (SDLDemos/voronoi & landmass, Nov 2011)
  // =========================================================================
  const voronoiDemo = {
    id: 'voronoi',
    label: 'Voronoi Plates',
    year: 'Nov 2011',
    repo: 'https://github.com/bsurmanski/SDLDemos/tree/master/voronoi',
    desc: 'Voronoi cell & tectonic plate generator using F2−F1 border distance shading and Perlin domain warping.',
    hint: 'Click anywhere to drop a new Voronoi seed point!',
    params: { mode: 'plates', cells: 65, plates: 12, warp: 6 },
    points: [],
    dirty: true,
    palette: [
      [38, 70, 83], [42, 157, 143], [233, 196, 106], [244, 162, 97],
      [231, 111, 81], [109, 89, 122], [181, 101, 118], [82, 183, 136],
      [69, 123, 157], [168, 218, 220], [142, 202, 230], [255, 183, 3],
      [131, 56, 236], [58, 134, 255], [251, 86, 7],
    ],
    controls: [
      { key: 'mode', label: 'Mode', type: 'select', options: [
        ['plates', 'Tectonic Plates (F2-F1)'],
        ['cells', 'Voronoi Cells (F2-F1)'],
        ['landmass', 'Warped Continents'],
      ]},
      { key: 'cells', label: 'Cells', type: 'range', min: 15, max: 120, step: 5 },
      { key: 'plates', label: 'Plates', type: 'range', min: 4, max: 15, step: 1 },
      { key: 'warp', label: 'Noise Warp', type: 'range', min: 0, max: 14, step: 1 },
    ],
    init() {
      noiseSeed = (Math.random() * 1e6) | 0;
      const nCells = this.params.cells;
      const nPlates = Math.min(this.params.plates, nCells);
      this.points = [];
      for (let i = 0; i < nCells; i++) {
        const x = Math.random() * W;
        const y = Math.random() * H;
        let plateId = i;
        if (i >= nPlates) {
          let bestD = Infinity;
          for (let j = 0; j < this.points.length; j++) {
            const dx = this.points[j].x - x;
            const dy = this.points[j].y - y;
            const d2 = dx * dx + dy * dy;
            if (d2 < bestD) { bestD = d2; plateId = this.points[j].plate; }
          }
        }
        this.points.push({ x, y, plate: plateId });
      }
      this.dirty = true;
      this.renderNow();
    },
    onParamChange(key) {
      if (key === 'cells' || key === 'plates') this.init();
      else { this.dirty = true; this.renderNow(); }
    },
    onClick(x, y) {
      const plate = (Math.random() * this.params.plates) | 0;
      this.points.push({ x, y, plate });
      this.dirty = true;
      this.renderNow();
    },
    renderNow() {
      const pts = this.points;
      const n = pts.length;
      const mode = this.params.mode;
      const warp = this.params.warp;
      const d = imgData.data;

      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          let sx = x, sy = y;
          if (warp > 0) {
            sx += fracPerlin2(x / 32, y / 32, 3) * warp;
            sy += fracPerlin2((W - x) / 32, (H - y) / 32, 3) * warp;
          }

          let d1 = Infinity, d2 = Infinity;
          let p1 = 0;
          let dOtherPlate = Infinity;

          for (let k = 0; k < n; k++) {
            const dx = pts[k].x - sx;
            const dy = pts[k].y - sy;
            const dd = dx * dx + dy * dy;
            if (dd < d1) {
              d2 = d1; d1 = dd; p1 = pts[k].plate;
            } else if (dd < d2) {
              d2 = dd;
            }
          }

          const idx = (y * W + x) * 4;
          if (mode === 'cells') {
            const f = Math.min(255, Math.max(0, (Math.sqrt(d2) - Math.sqrt(d1)) * 6.0)) | 0;
            d[idx] = f; d[idx + 1] = f; d[idx + 2] = f; d[idx + 3] = 255;
          } else {
            for (let k = 0; k < n; k++) {
              if (pts[k].plate === p1) continue;
              const dx = pts[k].x - sx;
              const dy = pts[k].y - sy;
              const dd = dx * dx + dy * dy;
              if (dd < dOtherPlate) dOtherPlate = dd;
            }
            const edge = Math.min(1, (Math.sqrt(dOtherPlate) - Math.sqrt(d1)) / 28.0);
            if (mode === 'plates') {
              const shade = (edge * 245) | 0;
              const col = this.palette[p1 % this.palette.length];
              d[idx]     = Math.round((col[0] * 0.45 + shade * 0.55));
              d[idx + 1] = Math.round((col[1] * 0.45 + shade * 0.55));
              d[idx + 2] = Math.round((col[2] * 0.45 + shade * 0.55));
              d[idx + 3] = 255;
            } else {
              // Landmass continent elevation
              const elev = edge * 0.75 + (fracPerlin2(x / 40, y / 40, 4) * 0.5 + 0.5) * 0.45;
              const isLandPlate = (p1 % 2 === 0);
              const h = isLandPlate ? elev : elev * 0.45;
              if (h < 0.45) {
                d[idx] = 24; d[idx + 1] = 68 + ((h * 110) | 0); d[idx + 2] = 135 + ((h * 90) | 0);
              } else if (h < 0.50) {
                d[idx] = 214; d[idx + 1] = 196; d[idx + 2] = 140;
              } else if (h < 0.78) {
                d[idx] = 62; d[idx + 1] = 138 + (((h - 0.5) * 140) | 0); d[idx + 2] = 66;
              } else {
                const s = Math.min(255, 170 + (((h - 0.78) * 350) | 0));
                d[idx] = s; d[idx + 1] = s; d[idx + 2] = s;
              }
              d[idx + 3] = 255;
            }
          }
        }
      }
      this.dirty = false;
      blitToMain();
    },
    step() {
      if (this.dirty) this.renderNow();
    },
  };

  // =========================================================================
  // 5. TriangleSquare / Diamond-Square Terrain (SDLDemos/TriangleSquare, Dec 2011)
  // =========================================================================
  const diamondDemo = {
    id: 'diamond-square',
    label: 'Diamond-Square Terrain',
    year: 'Dec 2011',
    repo: 'https://github.com/bsurmanski/SDLDemos/tree/master/TriangleSquare',
    desc: 'Recursive Diamond-Square midpoint displacement fractal heightmap generator (map_initDiamondSquare).',
    hint: 'Click the map or press Regenerate for a brand-new island!',
    params: { roughness: 1.0, seaLevel: 0.45, colorMode: 'topo' },
    heightmap: null,
    size: 257,
    controls: [
      { key: 'roughness', label: 'Roughness', type: 'range', min: 0.3, max: 2.0, step: 0.1 },
      { key: 'seaLevel', label: 'Sea Level', type: 'range', min: 0.15, max: 0.75, step: 0.05 },
      { key: 'colorMode', label: 'Shading', type: 'select', options: [
        ['topo', 'Topographic Map'],
        ['gray', 'Classic Heightmap'],
      ]},
    ],
    generate() {
      const N = 257; // 2^8 + 1
      this.size = N;
      const a = new Float32Array(N * N);
      const maxz = this.params.roughness;
      const jitter = (d, h) => h + maxz * (Math.random() - 0.5) * (d / 64);

      a[0] = Math.random();
      a[N - 1] = Math.random();
      a[(N - 1) * N] = Math.random();
      a[(N - 1) * N + (N - 1)] = Math.random();

      let step = N - 1;
      while (step > 1) {
        const half = step >> 1;
        // Square step
        for (let y = half; y < N; y += step) {
          for (let x = half; x < N; x += step) {
            const avg = (
              a[(y - half) * N + (x - half)] +
              a[(y - half) * N + (x + half)] +
              a[(y + half) * N + (x - half)] +
              a[(y + half) * N + (x + half)]
            ) * 0.25;
            a[y * N + x] = jitter(step, avg);
          }
        }
        // Diamond step
        for (let y = 0; y < N; y += half) {
          const xStart = (y % step === 0) ? half : 0;
          for (let x = xStart; x < N; x += step) {
            let sum = 0, cnt = 0;
            if (x - half >= 0) { sum += a[y * N + (x - half)]; cnt++; }
            if (x + half < N)  { sum += a[y * N + (x + half)]; cnt++; }
            if (y - half >= 0) { sum += a[(y - half) * N + x]; cnt++; }
            if (y + half < N)  { sum += a[(y + half) * N + x]; cnt++; }
            a[y * N + x] = jitter(step, sum / cnt);
          }
        }
        step = half;
      }

      // Normalize to [0, 1]
      let mn = Infinity, mx = -Infinity;
      for (let i = 0; i < a.length; i++) {
        if (a[i] < mn) mn = a[i];
        if (a[i] > mx) mx = a[i];
      }
      const span = mx - mn || 1;
      for (let i = 0; i < a.length; i++) a[i] = (a[i] - mn) / span;
      this.heightmap = a;
      this.renderNow();
    },
    renderNow() {
      const a = this.heightmap;
      if (!a) return;
      const N = this.size;
      const sea = this.params.seaLevel;
      const topo = this.params.colorMode === 'topo';
      const d = imgData.data;

      for (let y = 0; y < H; y++) {
        const sy = Math.min(N - 1, Math.floor((y / H) * N));
        for (let x = 0; x < W; x++) {
          const sx = Math.min(N - 1, Math.floor((x / W) * N));
          const v = a[sy * N + sx];
          const idx = (y * W + x) * 4;
          if (!topo) {
            const c = Math.max(0, Math.min(255, (v * 255) | 0));
            d[idx] = c; d[idx + 1] = c; d[idx + 2] = c; d[idx + 3] = 255;
          } else {
            // Subtle hillshade from NW neighbor
            const vL = a[sy * N + Math.max(0, sx - 1)];
            const vU = a[Math.max(0, sy - 1) * N + sx];
            const shade = Math.max(0.7, Math.min(1.25, 1.0 + (v - (vL + vU) * 0.5) * 6.0));
            let r, g, b;
            if (v < sea - 0.12)      { r = 18; g = 54; b = 112; }
            else if (v < sea)        { r = 34; g = 104; b = 168; }
            else if (v < sea + 0.04) { r = 218; g = 202; b = 148; }
            else if (v < sea + 0.22) { r = 68; g = 146; b = 74; }
            else if (v < sea + 0.36) { r = 114; g = 104; b = 88; }
            else                     { r = 238; g = 242; b = 248; }
            const s = v < sea ? 1.0 : shade;
            d[idx]     = Math.min(255, (r * s) | 0);
            d[idx + 1] = Math.min(255, (g * s) | 0);
            d[idx + 2] = Math.min(255, (b * s) | 0);
            d[idx + 3] = 255;
          }
        }
      }
      blitToMain();
    },
    init() { this.generate(); },
    onClick() { this.generate(); },
    onParamChange(key) {
      if (key === 'roughness') this.generate();
      else this.renderNow();
    },
    step() {},
  };

  // =========================================================================
  // 6. polar (SDLDemos/polar, Nov 2011)
  // =========================================================================
  const polarDemo = {
    id: 'polar',
    label: 'Polar Planet Ring',
    year: 'Nov 2011',
    repo: 'https://github.com/bsurmanski/SDLDemos/tree/master/polar',
    desc: 'Seamless looping 1D fractional Perlin noise wrapped in polar coordinates — the direct prototype for GGJ 2012’s Surveillance planet engine.',
    hint: 'Click to re-seed the asteroid profile, or tweak zoom & octaves.',
    params: { radius: 52, octaves: 5, spin: 0.4 },
    rot: 0,
    controls: [
      { key: 'radius', label: 'Radius', type: 'range', min: 20, max: 140, step: 2 },
      { key: 'octaves', label: 'Octaves', type: 'range', min: 1, max: 8, step: 1 },
      { key: 'spin', label: 'Spin', type: 'range', min: 0, max: 1.5, step: 0.1 },
    ],
    init() {
      noiseSeed = (Math.random() * 1e6) | 0;
      this.rot = 0;
    },
    onClick() {
      noiseSeed = (Math.random() * 1e6) | 0;
    },
    step() {
      this.rot += this.params.spin * 0.015;
      clearPixels(6, 8, 16);
      const r = this.params.radius;
      const oct = this.params.octaves;
      const twoPi = Math.PI * 2;
      const dc = 0.45 / Math.max(10, r);
      const cx = W / 2;
      const cy = H / 2;

      for (let i = 0; i < twoPi; i += dc) {
        const n0 = fracPerlin1(i, oct);
        const n1 = fracPerlin1(i - twoPi, oct);
        let dr = (((twoPi - i) * n0) + (i * n1)) / twoPi;
        dr = (dr + 1) * 0.5 * (r * 0.55) + r * 0.75;
        const ang = i + this.rot;
        const x = cx + dr * Math.cos(ang);
        const y = cy + dr * Math.sin(ang);
        putPx(x, y, 255, 255, 255);
      }
      blitToMain();
    },
  };

  // =========================================================================
  // 7. life (SDLDemos/life, Nov 2011)
  // =========================================================================
  const lifeDemo = {
    id: 'life',
    label: "Conway's Life",
    year: 'Nov 2011',
    repo: 'https://github.com/bsurmanski/SDLDemos/tree/master/life',
    desc: 'Toroidal 320×240 Conway’s Game of Life with freehand pixel painting.',
    hint: 'Click and drag directly on the grid to paint live cells!',
    params: { density: 12, speed: 2 },
    grid: new Uint8Array(W * H),
    next: new Uint8Array(W * H),
    frameSkip: 0,
    controls: [
      { key: 'density', label: 'Seed %', type: 'range', min: 5, max: 45, step: 5 },
      { key: 'speed', label: 'Speed', type: 'range', min: 1, max: 4, step: 1 },
    ],
    init() {
      const p = this.params.density / 100;
      for (let i = 0; i < this.grid.length; i++) {
        this.grid[i] = Math.random() < p ? 1 : 0;
      }
      this.draw();
    },
    paintAt(x, y) {
      const cx = x | 0, cy = y | 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = (cx + dx + W) % W;
          const ny = (cy + dy + H) % H;
          this.grid[ny * W + nx] = 1;
        }
      }
      this.draw();
    },
    onClick(x, y) { this.paintAt(x, y); },
    draw() {
      const d = imgData.data;
      const g = this.grid;
      for (let i = 0; i < g.length; i++) {
        const alive = g[i];
        const o = i * 4;
        d[o]     = alive ? 240 : 12;
        d[o + 1] = alive ? 250 : 14;
        d[o + 2] = alive ? 235 : 18;
        d[o + 3] = 255;
      }
      blitToMain();
    },
    step() {
      if (pointerDown) this.paintAt(pointerX, pointerY);
      this.frameSkip++;
      const interval = Math.max(1, 5 - this.params.speed);
      if (this.frameSkip % interval !== 0) return;

      const g = this.grid, n = this.next;
      for (let y = 0; y < H; y++) {
        const yU = (y === 0 ? H - 1 : y - 1) * W;
        const y0 = y * W;
        const yD = (y === H - 1 ? 0 : y + 1) * W;
        for (let x = 0; x < W; x++) {
          const xL = x === 0 ? W - 1 : x - 1;
          const xR = x === W - 1 ? 0 : x + 1;
          const nb =
            g[yU + xL] + g[yU + x] + g[yU + xR] +
            g[y0 + xL] +             g[y0 + xR] +
            g[yD + xL] + g[yD + x] + g[yD + xR];
          n[y0 + x] = (nb === 3 || (nb === 2 && g[y0 + x])) ? 1 : 0;
        }
      }
      this.grid = n;
      this.next = g;
      this.draw();
    },
  };

  const SKETCHES = [
    treeTrace,
    fireDemo,
    plasmaDemo,
    voronoiDemo,
    diamondDemo,
    polarDemo,
    lifeDemo,
  ];
  const SKETCH_BY_ID = Object.fromEntries(SKETCHES.map((s) => [s.id, s]));

  function renderTabs() {
    tabsEl.innerHTML = '';
    for (const sk of SKETCHES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sketch-tab-btn' + (sk.id === activeId ? ' active' : '');
      btn.textContent = sk.label;
      btn.addEventListener('click', () => selectSketch(sk.id));
      tabsEl.appendChild(btn);
    }
  }

  function renderControls(sk) {
    controlsEl.innerHTML = '';
    for (const c of sk.controls) {
      const wrap = document.createElement('label');
      wrap.className = 'sketch-control-item';

      const span = document.createElement('span');
      span.className = 'sketch-control-label';
      span.textContent = c.label;
      wrap.appendChild(span);

      if (c.type === 'range') {
        const inp = document.createElement('input');
        inp.type = 'range';
        inp.min = c.min;
        inp.max = c.max;
        inp.step = c.step;
        inp.value = sk.params[c.key];
        inp.className = 'sketch-range';

        const valEl = document.createElement('span');
        valEl.className = 'sketch-control-val';
        valEl.textContent = String(sk.params[c.key]);

        inp.addEventListener('input', () => {
          const v = Number(inp.value);
          sk.params[c.key] = v;
          valEl.textContent = String(v);
          if (sk.onParamChange) sk.onParamChange(c.key);
        });
        wrap.appendChild(inp);
        wrap.appendChild(valEl);
      } else if (c.type === 'select') {
        const sel = document.createElement('select');
        sel.className = 'sketch-select';
        for (const [val, label] of c.options) {
          const opt = document.createElement('option');
          opt.value = val;
          opt.textContent = label;
          if (sk.params[c.key] === val) opt.selected = true;
          sel.appendChild(opt);
        }
        sel.addEventListener('change', () => {
          sk.params[c.key] = sel.value;
          if (sk.onParamChange) sk.onParamChange(c.key);
          else sk.init();
        });
        wrap.appendChild(sel);
      }
      controlsEl.appendChild(wrap);
    }
  }

  function selectSketch(id) {
    const sk = SKETCH_BY_ID[id] || SKETCHES[0];
    activeId = sk.id;
    paused = false;
    if (btnPause) btnPause.textContent = '⏸ Pause';
    if (titleEl) titleEl.textContent = `${sk.label} (${sk.year})`;
    if (descEl) descEl.textContent = sk.desc;
    if (repoEl) repoEl.href = sk.repo;
    if (hintEl) hintEl.textContent = sk.hint;
    renderTabs();
    renderControls(sk);
    sk.init();
  }

  function getCanvasCoords(e) {
    const r = canvas.getBoundingClientRect();
    return [
      ((e.clientX - r.left) / r.width) * W,
      ((e.clientY - r.top) / r.height) * H,
    ];
  }

  canvas.addEventListener('pointerdown', (e) => {
    pointerDown = true;
    [pointerX, pointerY] = getCanvasCoords(e);
    const sk = SKETCH_BY_ID[activeId];
    if (sk && sk.onClick) sk.onClick(pointerX, pointerY);
  });
  canvas.addEventListener('pointermove', (e) => {
    [pointerX, pointerY] = getCanvasCoords(e);
  });
  window.addEventListener('pointerup', () => { pointerDown = false; });

  if (btnPause) {
    btnPause.addEventListener('click', () => {
      paused = !paused;
      btnPause.textContent = paused ? '▶ Resume' : '⏸ Pause';
    });
  }
  if (btnReset) {
    btnReset.addEventListener('click', () => {
      const sk = SKETCH_BY_ID[activeId];
      if (sk) sk.init();
    });
  }
  if (btnSave) {
    btnSave.addEventListener('click', () => {
      const a = document.createElement('a');
      a.download = `sketchbook-${activeId}.png`;
      a.href = canvas.toDataURL('image/png');
      a.click();
    });
  }

  // Support deep link hash e.g. #voronoi
  const hashId = (window.location.hash || '').replace('#', '');
  selectSketch(SKETCH_BY_ID[hashId] ? hashId : 'treeTrace');

  function loop() {
    if (!paused) {
      const sk = SKETCH_BY_ID[activeId];
      if (sk && sk.step) sk.step();
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
