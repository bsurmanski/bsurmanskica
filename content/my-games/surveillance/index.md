---
title: "Surveillance"
subtitle: "Global Game Jam 2012 — hatch, wander a fractal planet, and reincarnate across scales."
description: "Play Surveillance (Global Game Jam 2012) directly in your browser. Ported from C and SDL to HTML5 Canvas."
layout: "surveillance-game"
repoUrl: "https://github.com/bsurmanski/GGJ2012"
---

## How to Play

Created for **Global Game Jam 2012** (theme: *Ouroboros*). You begin life as an egg on a tiny patch of a massive fractal-noise planet. Hatch into an **ant**, explore the terrain, and as falling meteors strike the planet (or your life timer runs out), reincarnate up the scale chain: **Ant → Bee → Snake → Man → Elephant** — watching the entire planet zoom out by 8× with each rebirth.

| Control | Action |
| :--- | :--- |
| `Space` / `Enter` / Click | Start game / crack egg to hatch |
| `←` / `→` or `A` / `D` | Walk around the planet |
| `Q` | Reincarnate to the next form early |

## About the Game

*Surveillance* was originally written in **C + SDL 1.2** in 48 hours for Global Game Jam 2012 ([source on GitHub](https://github.com/bsurmanski/GGJ2012)). This browser port preserves the exact 10-octave looping turbulence planet generator, particle gravity math, and original pixel sprites.
