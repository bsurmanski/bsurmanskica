---
title: "Conway on Mars"
subtitle: "Global Game Jam 2016 — wander a low-res 3D Mars covered in a live spherical Conway's Game of Life."
description: "Play Conway on Mars (Global Game Jam 2016) directly in your browser. Ported from C++ and OpenGL to native WebGL + Web Audio."
layout: "conway-game"
repoUrl: "https://github.com/bsurmanski/ggj2016"
---

## How to Play

Created for **Global Game Jam 2016** with **J. Sharf** (theme: *Ritual*). You begin at the **North Pole (90°N)** of Mars beside a mysterious Stonehenge monument while an 80×80 **Conway's Game of Life** cellular automaton evolves a living forest across the entire planet beneath two orbiting moons.

Explore the spherical world and make your way to the **South Pole (90°S)** to find the crashed ship — and watch what happens in the sky above.

| Control | Action |
| :--- | :--- |
| `Space` / `Enter` / Click | Start game / replay after ending |
| `↑` / `↓` or `W` / `S` | Walk forward / backward across the planet |
| `←` / `→` or `A` / `D` | Turn left / right |
| `M` | Mute / unmute audio |

## About the Game

*Conway on Mars* was written in **C++11 + OpenGL + SDL_mixer** ([source on GitHub](https://github.com/bsurmanski/ggj2016)). This browser port loads the original binary `.msh` Blender exports, renders at the original 240×180 chunky pixel framebuffer with the wave-distortion post-process shader (`deferred.fs`), and plays the original soundtrack and sound effects via Web Audio.
