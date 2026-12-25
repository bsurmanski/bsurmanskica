---
title: "Generative Sketchbook"
subtitle: "A browser gallery of my 2011 C & SDL procedural graphics experiments."
description: "Interactive browser ports of Brandon Surmanski's 2011 C/SDL generative graphics demos: fractal Tree Tracer, Cellular Fire, Fire Plasma, Voronoi Tectonic Plates, Diamond-Square Terrain, Polar Planet Rings, and Conway's Life."
layout: "sketchbook"
---

## About These Sketches

Back in late 2011 I spent a few months writing tiny software-rendered graphics toys in **C and SDL 1.2** — exploring Perlin noise, fractal branching, cellular automata, Voronoi diagrams, and midpoint-displacement terrain directly in raw 320×240 pixel buffers ([`SDLDemos`](https://github.com/bsurmanski/SDLDemos) and [`treeTrace`](https://github.com/bsurmanski/treeTrace)).

Every sketch above is a direct port of the original C pixel algorithms running at native 320×240 resolution, with interactive mouse input and live parameters added so you can poke at them:

- **Tree Tracer** — Noise-swayed upward tracers that randomly fork into recursive trees (click to plant more).
- **Cellular Fire & Fire Plasma** — Classic 4-neighbor fire diffusion, plus the accidental packed-integer RGB averaging version (`*(int*)p /= 5`) whose carry bits bloom into psychedelic plasma ribbons.
- **Voronoi Plates** — Tectonic plate boundaries using `F2 − F1` distance fields and Perlin domain warping.
- **Diamond-Square Terrain** — Recursive midpoint-displacement island heightmaps.
- **Polar Planet Ring** — Seamless looping 1D fractional Perlin noise wrapped in polar coordinates (the direct prototype for [Surveillance](/my-games/surveillance/)).
- **Conway's Life** — Toroidal 320×240 cellular automaton with freehand painting.
