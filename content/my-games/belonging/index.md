---
title: "Belonging"
subtitle: "Global Game Jam 2019 — balance life, career, and home across North America from age 0 to 75."
description: "Play Belonging (Global Game Jam 2019) directly in your browser. Ported from Rust and WebGL2 to native browser WebGL."
layout: "belonging-game"
repoUrl: "https://github.com/bsurmanski/ggj2019"
---

## How to Play

Created for **Global Game Jam 2019** (theme: *"What Home Means to You"*). Starting in Toronto at age 0, guide a lifetime across North America:

- **Manage Your Focus:** Switch between **Play**, **Socialize**, **Research**, **Create**, and **Work** as each stage unlocks with age to keep **Relaxation**, **Belonging**, **Pride**, and **Purpose** balanced.
- **Make Life Choices:** At key milestones (university at 18, job offers at 24, marriage at 30, moving, retirement at 60), decide whether to stay put or fly to a new city — and watch how every move shapes your sense of home.

| Control | Action |
| :--- | :--- |
| `Space` / `Enter` / Click | Start game / confirm modal choice |
| `↑` / `↓` (or click focus box) | Switch focus or navigate modal choices |
| `P` / `S` / `T` / `C` / `W` | Quick-select Play / Socialize / Research / Create / Work |

## About the Game

*Belonging* was written in **Rust + SDL2/OpenGL** for Global Game Jam 2019 ([source on GitHub](https://github.com/bsurmanski/ggj2019)). This browser port runs all original pixel art sprites, animated wave-wobble GLSL shaders (`water.fs` and `deferred.fs`), and life-event logic directly in native WebGL.
