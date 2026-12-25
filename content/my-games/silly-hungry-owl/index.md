---
title: "Fly, You Silly Hungry Owl"
subtitle: "Global Game Jam 2014 — roast mice with burning owl pellets in the pitch-black woods."
description: "Play Fly, You Silly Hungry Owl (Global Game Jam 2014) directly in your browser. Ported from Owl (wlc) and SDL to HTML5 Canvas."
layout: "owl-game"
repoUrl: "https://github.com/bsurmanski/GGJ2014"
---

## How to Play

Created for **Global Game Jam 2014** (theme: *"We don't see things as they are, we see them as we are"*). Fly through a dark forest hunting mice before you starve.

- **Vision vs. Hunger:** When you're full, your circle of vision shrinks tight around your owl; as you get hungrier, your night vision expands dramatically!
- **Cook Your Food:** Shoot burning owl pellets (`A` or `Space`) to ignite bushes for light and roast mice:
  - **Raw mouse:** +10 pts, +75 fullness
  - **Cooked mouse:** +50 pts, +200 fullness *(stops moving once cooked — grab it before it burns!)*
  - **Burnt mouse:** +5 pts, +20 fullness

| Control | Action |
| :--- | :--- |
| `↑` `↓` `←` `→` (or `I`/`J`/`K`/`L`) | Fly around the forest |
| `A` or `Space` | Shoot burning owl pellet / advance screens |

## About the Game

*Fly, You Silly Hungry Owl* was written in 48 hours using an early version of my custom programming language [Owl (`wlc`)](https://github.com/bsurmanski/wlc) + SDL 1.2 ([source on GitHub](https://github.com/bsurmanski/GGJ2014)). This browser port reproduces the exact multiplicative halo lightmap, fire/cooking timers, and pixel art sprites.
