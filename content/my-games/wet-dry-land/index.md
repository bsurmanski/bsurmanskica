---
title: "Wet-Dry Land"
subtitle: "Ludum Dare 30 — cross a volcanic lake where gravity flips upside-down underwater."
description: "Play Wet-Dry Land (Ludum Dare 30) directly in your browser. Ported from the experimental Owl (wlc) programming language and SDL to HTML5 Canvas."
layout: "ld30-game"
repoUrl: "https://github.com/bsurmanski/ld30"
---

## How to Play

Created for **Ludum Dare 30** (theme: *Connected Worlds*). Cross the wet-dry volcanic lake while outrunning the chasing wall of red spikes on your left:

- **Gravity flips at the waterline:** On land, gravity pulls you down (`W` / `↑` to jump). Dive into the water and gravity flips **upside-down**, letting you walk along the underside of floating debris (`S` / `↓` to jump downward — or press `Space` to jump automatically in either world).
- **Avoid spikes & the killwall:** Touching any red spike or falling behind the advancing spike wall ends the run.

| Control | Action |
| :--- | :--- |
| `A` / `D` or `←` / `→` | Run left / right |
| `W` / `↑` | Jump upward (on land) |
| `S` / `↓` | Jump downward (underwater) |
| `Space` | Start / smart jump (either gravity) |

## About the Game

*Wet-Dry Land* was written in 48 hours as a live test of new object-oriented features in my custom programming language [Owl (`wlc`)](https://github.com/bsurmanski/wlc) + SDL 1.2 ([source on GitHub](https://github.com/bsurmanski/ld30)). All 5 level chunks are decoded directly from the original pixel-colored `res/chunks/*.png` maps.
