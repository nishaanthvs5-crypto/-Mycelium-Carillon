/* ==========================================================================
   Mycelium Carillon — 2D HTML5 Canvas Adventure
   Pure HTML/CSS/JS game engine with procedural Web Audio SFX & ambient music,
   SVG sprite loading + pixel-art Canvas rendering, 4 levels, puzzles & bosses.
   ========================================================================== */
(function (global) {
  "use strict";

  const VIEW_W = 960;
  const VIEW_H = 540;
  const GRAVITY = 1550;
  const MOVE_SPEED = 275;
  const JUMP_VY = -610;
  const MAX_FALL = 760;

  // --------------------------------------------------------------------------
  // Audio Engine (Web Audio API + optional WAV preload fallback)
  // --------------------------------------------------------------------------
  class SoundEngine {
    constructor() {
      this.enabled = true;
      this.ctx = null;
      this.musicTimer = null;
      this.musicStep = 0;
      this.activeTheme = null;
    }

    ensureContext() {
      if (!this.enabled || typeof window === "undefined") return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    toggle() {
      this.enabled = !this.enabled;
      if (!this.enabled) {
        this.stopMusic();
      } else if (this.activeTheme !== null) {
        this.startMusic(this.activeTheme);
      }
      return this.enabled;
    }

    playTone(freq, duration, type = "sine", gainPeak = 0.14, slideTo = null, delay = 0) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playJump() {
      this.playTone(250, 0.16, "triangle", 0.14, 540);
    }

    playBounce() {
      this.playTone(210, 0.22, "sine", 0.18, 690);
    }

    playSpore() {
      this.playTone(659.25, 0.11, "sine", 0.13);
      this.playTone(987.77, 0.18, "triangle", 0.12, null, 0.06);
    }

    playCheckpoint() {
      this.playTone(440, 0.14, "triangle", 0.12);
      this.playTone(554.37, 0.16, "triangle", 0.12, null, 0.08);
      this.playTone(659.25, 0.28, "sine", 0.14, null, 0.16);
    }

    playRune() {
      this.playTone(392, 0.16, "triangle", 0.14);
      this.playTone(587.33, 0.28, "sine", 0.15, null, 0.09);
    }

    playHurt() {
      this.playTone(210, 0.24, "sawtooth", 0.12, 85);
    }

    playBossHit() {
      this.playTone(170, 0.18, "square", 0.13, 95);
      this.playTone(520, 0.14, "triangle", 0.11, null, 0.04);
    }

    playBossDefeat() {
      const notes = [330, 440, 554.37, 659.25, 880];
      notes.forEach((n, idx) => this.playTone(n, 0.26, "triangle", 0.13, null, idx * 0.07));
    }

    playCarillonBell(levelIndex) {
      const chords = [
        [523.25, 659.25, 783.99, 1046.5], // C major
        [587.33, 739.99, 880.0, 1174.66], // D major
        [659.25, 830.61, 987.77, 1318.51], // E major
        [523.25, 659.25, 783.99, 987.77, 1318.51], // Radiant Cmaj9
      ];
      const chord = chords[levelIndex % chords.length];
      chord.forEach((freq, i) => {
        this.playTone(freq, 1.15, "sine", 0.12, null, i * 0.07);
        this.playTone(freq * 2, 0.65, "triangle", 0.04, null, i * 0.07);
      });
    }

    startMusic(themeIndex) {
      this.activeTheme = themeIndex;
      if (this.musicTimer) {
        clearInterval(this.musicTimer);
        this.musicTimer = null;
      }
      if (!this.enabled || typeof window === "undefined") return;

      const scales = [
        [261.63, 293.66, 329.63, 392.0, 440.0, 523.25], // Woods (pentatonic C)
        [220.0, 261.63, 293.66, 329.63, 392.0, 440.0], // Caves (A minor)
        [196.0, 233.08, 261.63, 293.66, 349.23, 392.0], // Swamp (G minor)
        [261.63, 329.63, 392.0, 493.88, 523.25, 659.25], // Bell Tower (maj7)
      ];
      const patterns = [
        [0, 2, 3, 4, 2, 5, 3, 1],
        [0, 1, 3, 2, 4, 3, 1, 0],
        [0, 2, 1, 3, 4, 2, 1, 5],
        [0, 2, 4, 5, 3, 4, 2, 1],
      ];
      const scale = scales[themeIndex % scales.length];
      const pattern = patterns[themeIndex % patterns.length];
      this.musicStep = 0;

      this.musicTimer = setInterval(() => {
        if (!this.enabled || !this.ctx || this.ctx.state !== "running") return;
        const note = scale[pattern[this.musicStep % pattern.length]];
        this.playTone(note, 0.42, "sine", 0.032);
        if (this.musicStep % 4 === 0) {
          this.playTone(note * 0.5, 0.65, "triangle", 0.028);
        }
        this.musicStep++;
      }, 480);
    }

    stopMusic() {
      if (this.musicTimer) {
        clearInterval(this.musicTimer);
        this.musicTimer = null;
      }
    }
  }

  // --------------------------------------------------------------------------
  // Sprite Asset Loader (gracefully enhances canvas art with SVGs)
  // --------------------------------------------------------------------------
  function loadSprites() {
    if (typeof Image === "undefined") return {};
    const manifest = {
      player: "assets/player/forest-guardian.svg",
      spore: "assets/mushrooms/magical-spore.svg",
      bell: "assets/mushrooms/carillon-bell.svg",
      poison: "assets/enemies/poison-mushroom.svg",
      spider: "assets/enemies/cave-spider.svg",
      swamp: "assets/enemies/swamp-monster.svg",
      darkGuardian: "assets/enemies/dark-guardian.svg",
      bg0: "assets/backgrounds/whispering-woods.svg",
      bg1: "assets/backgrounds/fungal-caves.svg",
      bg2: "assets/backgrounds/toxic-swamp.svg",
      bg3: "assets/backgrounds/bell-tower.svg",
    };
    const loaded = {};
    for (const [key, src] of Object.entries(manifest)) {
      const img = new Image();
      img.src = src;
      loaded[key] = img;
    }
    return loaded;
  }

  // --------------------------------------------------------------------------
  // Collision & Geometry Helpers
  // --------------------------------------------------------------------------
  function aabbOverlap(a, b) {
    return (
      a.x < b.x + b.w &&
      a.x + a.w > b.x &&
      a.y < b.y + b.h &&
      a.y + a.h > b.y
    );
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  // --------------------------------------------------------------------------
  // Level Definitions (4 Distinct Hand-Crafted Realms)
  // --------------------------------------------------------------------------
  function buildLevelDefinitions() {
    return [
      // LEVEL 1 – THE WHISPERING WOODS (Easy)
      {
        id: 0,
        name: "The Whispering Woods",
        difficulty: "Easy",
        width: 3200,
        requiredSpores: 10,
        story:
          "The forest canopy has grown eerily quiet. Gather 10 magical spores, leap over woodland pits, avoid purple poison caps, and defeat the Giant Mushroom Creature guarding the first Carillon bell.",
        objectives: [
          "Collect 10 magical spores",
          "Jump over small forest holes",
          "Avoid poisonous mushrooms",
          "Defeat the Giant Mushroom Creature & ring Bell I",
        ],
        rewardText: "First Magical Bell Awakened!",
        palette: {
          skyTop: "#0d222b",
          skyBot: "#183a3f",
          hillFar: "#122f33",
          hillNear: "#1b443e",
          groundTop: "#36b37e",
          groundBody: "#2d1f26",
          accent: "#6ef3c5",
          hazard: "#9c36b5",
        },
        spawn: { x: 64, y: 370 },
        checkpoint: { x: 1520, y: 390 },
        platforms: [
          // Ground segments separated by small holes (95-115px)
          { x: 0, y: 440, w: 460, h: 120, kind: "ground" },
          { x: 560, y: 440, w: 410, h: 120, kind: "ground" },
          { x: 1080, y: 440, w: 620, h: 120, kind: "ground" },
          { x: 1810, y: 440, w: 440, h: 120, kind: "ground" },
          { x: 2350, y: 440, w: 850, h: 120, kind: "ground" }, // Boss + Bell terrace
          // Elevated mushroom/moss ledges
          { x: 240, y: 356, w: 130, h: 20, kind: "ledge" },
          { x: 660, y: 350, w: 140, h: 20, kind: "ledge" },
          { x: 840, y: 280, w: 120, h: 20, kind: "ledge" },
          { x: 1230, y: 355, w: 140, h: 20, kind: "ledge" },
          { x: 1450, y: 285, w: 130, h: 20, kind: "ledge" },
          { x: 1930, y: 350, w: 150, h: 20, kind: "ledge" },
          { x: 2120, y: 285, w: 120, h: 20, kind: "ledge" },
          { x: 2560, y: 345, w: 120, h: 20, kind: "ledge" },
        ],
        bouncers: [{ x: 1370, y: 422, w: 44, h: 18 }],
        spores: [
          { x: 190, y: 398 },
          { x: 295, y: 315 },
          { x: 615, y: 398 },
          { x: 720, y: 308 },
          { x: 890, y: 238 },
          { x: 1290, y: 312 },
          { x: 1505, y: 242 },
          { x: 1995, y: 308 },
          { x: 2170, y: 242 },
          { x: 2610, y: 302 },
        ],
        enemies: [
          { type: "poison", x: 620, y: 408, minX: 575, maxX: 740, speed: 65 },
          { type: "poison", x: 1180, y: 408, minX: 1100, maxX: 1340, speed: 75 },
          { type: "poison", x: 1920, y: 408, minX: 1830, maxX: 2060, speed: 80 },
          { type: "poison", x: 2145, y: 253, minX: 2125, maxX: 2210, speed: 45 },
        ],
        boss: {
          type: "giantMushroom",
          name: "Giant Mushroom Creature",
          x: 2740,
          y: 356,
          w: 76,
          h: 84,
          hp: 3,
          arenaMinX: 2410,
          arenaMaxX: 2940,
          triggerX: 2370,
        },
        bell: { x: 3040, y: 360, w: 52, h: 80 },
      },

      // LEVEL 2 – THE FUNGAL CAVES (Medium)
      {
        id: 1,
        name: "The Fungal Caves",
        difficulty: "Medium",
        width: 3500,
        requiredSpores: 15,
        story:
          "Beneath the roots lies a crystal cavern echoing with dripping water. Collect 15 glowing spores, dodge falling cave rocks, cross crumbling ledges, and best the Cave Spider.",
        objectives: [
          "Collect 15 magical spores",
          "Avoid falling stalactite rocks",
          "Cross moving & crumbling platforms",
          "Defeat the Cave Spider & ring Bell II",
        ],
        rewardText: "Second Magical Bell Awakened!",
        palette: {
          skyTop: "#100b21",
          skyBot: "#21153b",
          hillFar: "#1a1130",
          hillNear: "#281b47",
          groundTop: "#7950f2",
          groundBody: "#1e1633",
          accent: "#9775fa",
          hazard: "#ff4d6d",
        },
        spawn: { x: 64, y: 370 },
        checkpoint: { x: 1710, y: 390 },
        platforms: [
          { x: 0, y: 440, w: 430, h: 120, kind: "ground" },
          { x: 540, y: 420, w: 140, h: 22, kind: "crumble" },
          { x: 790, y: 440, w: 360, h: 120, kind: "ground" },
          { x: 1250, y: 385, w: 130, h: 22, kind: "moving", axis: "x", range: 130, speed: 85 },
          { x: 1620, y: 440, w: 410, h: 120, kind: "ground" },
          { x: 2140, y: 410, w: 135, h: 22, kind: "crumble" },
          { x: 2380, y: 370, w: 135, h: 22, kind: "moving", axis: "y", range: 55, speed: 65 },
          { x: 2630, y: 440, w: 870, h: 120, kind: "ground" },
          // Upper crystal ledges
          { x: 210, y: 356, w: 130, h: 20, kind: "ledge" },
          { x: 350, y: 280, w: 120, h: 20, kind: "ledge" },
          { x: 870, y: 352, w: 150, h: 20, kind: "ledge" },
          { x: 1030, y: 278, w: 120, h: 20, kind: "ledge" },
          { x: 1760, y: 350, w: 140, h: 20, kind: "ledge" },
          { x: 1920, y: 282, w: 110, h: 20, kind: "ledge" },
          { x: 2840, y: 345, w: 125, h: 20, kind: "ledge" },
        ],
        bouncers: [{ x: 190, y: 422, w: 44, h: 18 }],
        fallingRocks: [
          { x: 310, interval: 2.8, delay: 0.4 },
          { x: 920, interval: 2.5, delay: 1.1 },
          { x: 1100, interval: 2.6, delay: 0.2 },
          { x: 1850, interval: 2.4, delay: 0.9 },
          { x: 2440, interval: 2.9, delay: 1.4 },
        ],
        spores: [
          { x: 150, y: 398 },
          { x: 265, y: 315 },
          { x: 400, y: 238 },
          { x: 605, y: 375 },
          { x: 840, y: 398 },
          { x: 935, y: 310 },
          { x: 1085, y: 236 },
          { x: 1315, y: 340 },
          { x: 1435, y: 335 },
          { x: 1680, y: 398 },
          { x: 1820, y: 308 },
          { x: 1965, y: 240 },
          { x: 2200, y: 365 },
          { x: 2440, y: 280 },
          { x: 2895, y: 302 },
        ],
        enemies: [
          { type: "spider", x: 880, y: 408, minX: 810, maxX: 1110, speed: 95 },
          { type: "poison", x: 1810, y: 408, minX: 1750, maxX: 1990, speed: 85 },
          { type: "spider", x: 1940, y: 250, minX: 1922, maxX: 2005, speed: 55 },
        ],
        boss: {
          type: "caveSpider",
          name: "Cave Spider",
          x: 3020,
          y: 372,
          w: 84,
          h: 68,
          hp: 4,
          arenaMinX: 2690,
          arenaMaxX: 3250,
          triggerX: 2660,
        },
        bell: { x: 3355, y: 360, w: 52, h: 80 },
      },

      // LEVEL 3 – THE TOXIC SWAMP (Hard)
      {
        id: 2,
        name: "The Toxic Swamp",
        difficulty: "Hard",
        width: 3800,
        requiredSpores: 20,
        story:
          "Acidic pools bubble beneath gnarled marsh roots. Leap across floating lily platforms, evade swift swamp monsters, gather 20 spores, and defeat the Toxic Swamp Monster.",
        objectives: [
          "Collect 20 magical spores",
          "Jump across floating swamp platforms",
          "Stay out of poisonous water",
          "Defeat the Toxic Swamp Monster & ring Bell III",
        ],
        rewardText: "Third Magical Bell Awakened!",
        palette: {
          skyTop: "#0c1b12",
          skyBot: "#1a3421",
          hillFar: "#142919",
          hillNear: "#1e3d26",
          groundTop: "#66a80f",
          groundBody: "#1b2817",
          accent: "#a9e34b",
          hazard: "#94d82d",
        },
        spawn: { x: 64, y: 370 },
        checkpoint: { x: 1880, y: 390 },
        toxicPools: [
          { x: 400, y: 472, w: 690, h: 72 },
          { x: 1410, y: 472, w: 420, h: 72 },
          { x: 2170, y: 472, w: 720, h: 72 },
        ],
        platforms: [
          { x: 0, y: 440, w: 410, h: 120, kind: "ground" },
          // Floating lily / raft chain 1
          { x: 485, y: 415, w: 115, h: 22, kind: "moving", axis: "y", range: 26, speed: 55 },
          { x: 690, y: 390, w: 120, h: 22, kind: "moving", axis: "x", range: 95, speed: 80 },
          { x: 925, y: 415, w: 115, h: 22, kind: "crumble" },
          { x: 1090, y: 440, w: 330, h: 120, kind: "ground" },
          // Floating chain 2
          { x: 1495, y: 400, w: 120, h: 22, kind: "moving", axis: "x", range: 85, speed: 95 },
          { x: 1715, y: 410, w: 110, h: 22, kind: "ledge" },
          { x: 1830, y: 440, w: 350, h: 120, kind: "ground" },
          // Floating chain 3
          { x: 2255, y: 405, w: 115, h: 22, kind: "moving", axis: "y", range: 34, speed: 70 },
          { x: 2450, y: 380, w: 120, h: 22, kind: "crumble" },
          { x: 2660, y: 410, w: 125, h: 22, kind: "moving", axis: "x", range: 95, speed: 90 },
          // Boss marsh island
          { x: 2890, y: 440, w: 910, h: 120, kind: "ground" },
          // Extra spore shelves
          { x: 220, y: 355, w: 120, h: 20, kind: "ledge" },
          { x: 560, y: 315, w: 110, h: 20, kind: "ledge" },
          { x: 1170, y: 352, w: 140, h: 20, kind: "ledge" },
          { x: 1310, y: 280, w: 110, h: 20, kind: "ledge" },
          { x: 1940, y: 350, w: 140, h: 20, kind: "ledge" },
          { x: 2070, y: 278, w: 110, h: 20, kind: "ledge" },
          { x: 3120, y: 345, w: 130, h: 20, kind: "ledge" },
        ],
        bouncers: [
          { x: 1110, y: 422, w: 44, h: 18 },
          { x: 1900, y: 422, w: 44, h: 18 },
        ],
        spores: [
          { x: 155, y: 398 },
          { x: 275, y: 312 },
          { x: 350, y: 398 },
          { x: 540, y: 365 },
          { x: 615, y: 272 },
          { x: 745, y: 345 },
          { x: 840, y: 345 },
          { x: 980, y: 372 },
          { x: 1235, y: 308 },
          { x: 1365, y: 236 },
          { x: 1550, y: 355 },
          { x: 1640, y: 355 },
          { x: 1765, y: 365 },
          { x: 2005, y: 306 },
          { x: 2120, y: 235 },
          { x: 2310, y: 352 },
          { x: 2505, y: 335 },
          { x: 2720, y: 362 },
          { x: 2950, y: 398 },
          { x: 3180, y: 302 },
        ],
        enemies: [
          { type: "swamp", x: 1190, y: 404, minX: 1115, maxX: 1380, speed: 105 },
          { type: "swamp", x: 1970, y: 404, minX: 1885, maxX: 2140, speed: 110 },
          { type: "spider", x: 1975, y: 318, minX: 1945, maxX: 2055, speed: 65 },
        ],
        boss: {
          type: "swampMonster",
          name: "Toxic Swamp Monster",
          x: 3320,
          y: 354,
          w: 86,
          h: 86,
          hp: 5,
          arenaMinX: 2960,
          arenaMaxX: 3540,
          triggerX: 2925,
        },
        bell: { x: 3655, y: 360, w: 52, h: 80 },
      },

      // LEVEL 4 – THE ANCIENT BELL TOWER (Final Level)
      {
        id: 3,
        name: "The Ancient Bell Tower",
        difficulty: "Final Level",
        width: 4200,
        requiredSpores: 25,
        story:
          "At the spire's summit sleeps the final Carillon. Gather 25 spores, unlock the rune gates with [E], evade thorn traps, defeat the Dark Forest Guardian, and restore the forest!",
        objectives: [
          "Collect 25 magical spores",
          "Activate Ancient Chime Runes [E] to open gates",
          "Avoid thorn traps & falling dark orbs",
          "Defeat the Dark Forest Guardian & ring Bell IV",
        ],
        rewardText: "Forest Melody Restored!",
        palette: {
          skyTop: "#140e26",
          skyBot: "#2a1b47",
          hillFar: "#1e1436",
          hillNear: "#302052",
          groundTop: "#f59f00",
          groundBody: "#211936",
          accent: "#ffd43b",
          hazard: "#ff6b6b",
        },
        spawn: { x: 64, y: 370 },
        checkpoint: { x: 2060, y: 390 },
        platforms: [
          { x: 0, y: 440, w: 620, h: 120, kind: "ground" },
          { x: 720, y: 440, w: 460, h: 120, kind: "ground" },
          { x: 1280, y: 410, w: 130, h: 22, kind: "moving", axis: "x", range: 110, speed: 100 },
          { x: 1580, y: 440, w: 660, h: 120, kind: "ground" },
          { x: 2345, y: 405, w: 125, h: 22, kind: "crumble" },
          { x: 2575, y: 380, w: 125, h: 22, kind: "moving", axis: "y", range: 50, speed: 75 },
          { x: 2810, y: 440, w: 300, h: 120, kind: "ground" },
          { x: 3210, y: 440, w: 990, h: 120, kind: "ground" }, // Final Boss Arena
          // Tower walkways & puzzle perches
          { x: 210, y: 356, w: 130, h: 20, kind: "ledge" },
          { x: 375, y: 282, w: 140, h: 20, kind: "ledge" }, // Holds Rune 1
          { x: 820, y: 352, w: 140, h: 20, kind: "ledge" },
          { x: 995, y: 280, w: 130, h: 20, kind: "ledge" },
          { x: 1700, y: 352, w: 130, h: 20, kind: "ledge" },
          { x: 1865, y: 278, w: 140, h: 20, kind: "ledge" }, // Holds Rune 2
          { x: 2910, y: 350, w: 130, h: 20, kind: "ledge" },
          { x: 3440, y: 345, w: 130, h: 20, kind: "ledge" },
          { x: 3680, y: 345, w: 130, h: 20, kind: "ledge" },
        ],
        bouncers: [
          { x: 170, y: 422, w: 44, h: 18 },
          { x: 1650, y: 422, w: 44, h: 18 },
        ],
        runes: [
          { id: "rune1", x: 430, y: 244, w: 32, h: 38, gateId: "gate1", label: "Dawn Rune" },
          { id: "rune2", x: 1920, y: 240, w: 32, h: 38, gateId: "gate2", label: "Twilight Rune" },
        ],
        gates: [
          { id: "gate1", x: 560, y: 310, w: 28, h: 130, open: false },
          { id: "gate2", x: 2180, y: 310, w: 28, h: 130, open: false },
        ],
        traps: [
          { x: 785, y: 424, w: 48, h: 16, period: 2.4, phase: 0 },
          { x: 1010, y: 424, w: 48, h: 16, period: 2.4, phase: 1.2 },
          { x: 1765, y: 424, w: 48, h: 16, period: 2.2, phase: 0.4 },
          { x: 2935, y: 424, w: 52, h: 16, period: 2.1, phase: 0.8 },
        ],
        fallingRocks: [
          { x: 900, interval: 2.6, delay: 0.3 },
          { x: 2635, interval: 2.7, delay: 1.0 },
        ],
        spores: [
          { x: 130, y: 398 },
          { x: 270, y: 314 },
          { x: 330, y: 398 },
          { x: 485, y: 238 },
          { x: 510, y: 398 },
          { x: 760, y: 398 },
          { x: 885, y: 310 },
          { x: 940, y: 398 },
          { x: 1055, y: 238 },
          { x: 1125, y: 398 },
          { x: 1345, y: 365 },
          { x: 1455, y: 365 },
          { x: 1620, y: 398 },
          { x: 1760, y: 310 },
          { x: 1850, y: 398 },
          { x: 1975, y: 238 },
          { x: 2120, y: 398 },
          { x: 2405, y: 360 },
          { x: 2635, y: 295 },
          { x: 2860, y: 398 },
          { x: 2970, y: 308 },
          { x: 3060, y: 398 },
          { x: 3330, y: 398 },
          { x: 3500, y: 302 },
          { x: 3740, y: 302 },
        ],
        enemies: [
          { type: "poison", x: 880, y: 408, minX: 840, maxX: 985, speed: 85 },
          { type: "spider", x: 1860, y: 408, minX: 1820, maxX: 2020, speed: 105 },
          { type: "swamp", x: 2890, y: 404, minX: 2825, maxX: 3075, speed: 100 },
        ],
        boss: {
          type: "darkGuardian",
          name: "Dark Forest Guardian",
          x: 3680,
          y: 344,
          w: 84,
          h: 96,
          hp: 6,
          arenaMinX: 3260,
          arenaMaxX: 3910,
          triggerX: 3230,
        },
        bell: { x: 4040, y: 360, w: 52, h: 80 },
      },
    ];
  }

  // --------------------------------------------------------------------------
  // Game Engine
  // --------------------------------------------------------------------------
  class MyceliumGame {
    constructor(canvas, ui) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.ui = ui;
      this.sound = new SoundEngine();
      this.sprites = loadSprites();
      this.levels = buildLevelDefinitions();

      this.state = "menu"; // menu | intro | playing | paused | levelComplete | gameOver | victory
      this.currentLevelIdx = 0;
      this.totalScore = 0;
      this.totalSporesCollected = 0;
      this.bellsAwakened = [false, false, false, false];

      this.keys = {};
      this.justPressed = {};
      this.lastTime = 0;
      this.elapsed = 0;
      this.cameraX = 0;
      this.shakeTimer = 0;

      // Ambient menu fireflies
      this.ambientParticles = Array.from({ length: 42 }, (_, i) => ({
        x: (i * 97) % VIEW_W,
        y: (i * 61) % VIEW_H,
        r: 1.5 + (i % 3),
        speed: 10 + (i % 5) * 6,
        phase: i * 0.7,
      }));

      this.levelState = null;
      this.player = null;
      this.particles = [];
      this.projectiles = [];
      this.fallingRocks = [];
    }

    initLevel(levelIdx, keepTotalScore = true) {
      this.currentLevelIdx = levelIdx;
      const def = this.levels[levelIdx];
      if (!keepTotalScore) {
        this.totalScore = 0;
        this.totalSporesCollected = 0;
        this.bellsAwakened = [false, false, false, false];
      }

      this.levelState = {
        def,
        spores: def.spores.map((s, idx) => ({
          id: idx,
          x: s.x,
          y: s.y,
          w: 22,
          h: 22,
          collected: false,
          bobOffset: idx * 0.6,
        })),
        platforms: def.platforms.map((p) => ({
          ...p,
          baseX: p.x,
          baseY: p.y,
          dx: 0,
          dy: 0,
          crumbleState: "idle", // idle | shaking | fallen
          crumbleTimer: 0,
        })),
        enemies: def.enemies.map((e) => ({
          ...e,
          w: 34,
          h: 32,
          dir: 1,
          alive: true,
        })),
        runes: (def.runes || []).map((r) => ({ ...r, activated: false })),
        gates: (def.gates || []).map((g) => ({ ...g, open: false })),
        traps: (def.traps || []).map((t) => ({ ...t })),
        rockSpawners: (def.fallingRocks || []).map((r) => ({
          ...r,
          timer: r.delay || 0,
          warningTimer: 0,
        })),
        checkpoint: {
          x: def.checkpoint.x,
          y: def.checkpoint.y,
          w: 36,
          h: 50,
          activated: false,
        },
        boss: {
          ...def.boss,
          maxHp: def.boss.hp,
          vx: 0,
          vy: 0,
          dir: -1,
          active: false,
          defeated: false,
          state: "idle",
          stateTimer: 1.0,
          hurtTimer: 0,
          vulnerable: true,
        },
        bell: {
          ...def.bell,
          rung: false,
          pulse: 0,
        },
        sporesCollected: 0,
        levelScore: 0,
      };

      this.player = {
        x: def.spawn.x,
        y: def.spawn.y,
        w: 30,
        h: 38,
        vx: 0,
        vy: 0,
        facing: 1,
        onGround: false,
        coyoteTimer: 0,
        jumpBuffer: 0,
        lives: 3,
        invulnTimer: 0,
        safeX: def.spawn.x,
        safeY: def.spawn.y,
        walkPhase: 0,
      };

      this.particles = [];
      this.projectiles = [];
      this.fallingRocks = [];
      this.cameraX = 0;
      this.shakeTimer = 0;

      this.updateHUD();
    }

    respawnAtCheckpoint() {
      const ls = this.levelState;
      const p = this.player;
      p.lives = 3;
      p.vx = 0;
      p.vy = 0;
      p.invulnTimer = 1.4;
      if (ls.checkpoint.activated) {
        p.x = ls.checkpoint.x;
        p.y = ls.checkpoint.y - p.h;
      } else {
        p.x = ls.def.spawn.x;
        p.y = ls.def.spawn.y;
      }
      p.safeX = p.x;
      p.safeY = p.y;
      this.projectiles = [];
      this.fallingRocks = [];
      // Reset crumbling platforms so player cannot be softlocked
      ls.platforms.forEach((plat) => {
        if (plat.kind === "crumble") {
          plat.crumbleState = "idle";
          plat.crumbleTimer = 0;
        }
      });
      // Reset boss if active and not defeated
      if (!ls.boss.defeated) {
        ls.boss.hp = ls.boss.maxHp;
        ls.boss.active = false;
        ls.boss.state = "idle";
        ls.boss.stateTimer = 1.0;
      }
      this.state = "playing";
      this.sound.startMusic(this.currentLevelIdx);
      this.updateHUD();
      this.syncOverlays();
    }

    startNewAdventure(levelIdx = 0) {
      this.sound.ensureContext();
      this.initLevel(levelIdx, levelIdx > 0);
      this.showLevelIntro();
    }

    showLevelIntro() {
      const def = this.levels[this.currentLevelIdx];
      this.state = "intro";
      this.ui.introDifficulty.textContent = def.difficulty;
      this.ui.introTitle.textContent = `Level ${def.id + 1} – ${def.name}`;
      this.ui.introStory.textContent = def.story;
      this.ui.introObjectives.innerHTML = def.objectives
        .map((obj) => `<li>${obj}</li>`)
        .join("");
      this.syncOverlays();
    }

    beginGameplay() {
      this.sound.ensureContext();
      this.state = "playing";
      this.sound.startMusic(this.currentLevelIdx);
      this.syncOverlays();
      this.updateHUD();
    }

    togglePause() {
      if (this.state === "playing") {
        this.state = "paused";
        this.sound.stopMusic();
        this.syncOverlays();
      } else if (this.state === "paused") {
        this.state = "playing";
        this.sound.startMusic(this.currentLevelIdx);
        this.syncOverlays();
      }
    }

    syncOverlays() {
      const map = {
        menu: this.ui.startMenu,
        intro: this.ui.levelIntro,
        paused: this.ui.pauseMenu,
        levelComplete: this.ui.levelCompleteMenu,
        gameOver: this.ui.gameOverMenu,
        victory: this.ui.victoryMenu,
      };
      Object.values(map).forEach((el) => el.classList.remove("active"));
      if (map[this.state]) {
        map[this.state].classList.add("active");
      }
      const showHud = this.state === "playing" || this.state === "paused";
      this.ui.hud.classList.toggle("hidden", !showHud);
      if (!showHud) {
        this.ui.bossBar.classList.add("hidden");
        this.ui.promptToast.classList.add("hidden");
      }
    }

    updateHUD() {
      if (!this.levelState || !this.player) return;
      const ls = this.levelState;
      const p = this.player;

      this.ui.hudLevelTag.textContent = `Level ${ls.def.id + 1}`;
      this.ui.hudLevelName.textContent = ls.def.name;
      this.ui.hudSpores.textContent = `${ls.sporesCollected} / ${ls.def.requiredSpores}`;
      this.ui.hudScore.textContent = String(this.totalScore);

      let heartsHtml = "";
      for (let i = 0; i < 3; i++) {
        heartsHtml += `<span class="heart ${i < p.lives ? "" : "lost"}">❤️</span>`;
      }
      this.ui.hudLives.innerHTML = heartsHtml;

      this.ui.hudCheckpoint.classList.toggle("saved", ls.checkpoint.activated);
      this.ui.hudCheckpointText.textContent = ls.checkpoint.activated ? "Saved" : "Start";

      const pips = this.ui.hudBells.querySelectorAll(".bell-pip");
      pips.forEach((pip, idx) => {
        pip.classList.toggle("active", this.bellsAwakened[idx]);
      });

      const showBoss = this.state === "playing" && ls.boss.active && !ls.boss.defeated;
      this.ui.bossBar.classList.toggle("hidden", !showBoss);
      if (showBoss) {
        this.ui.bossName.textContent = ls.boss.name;
        this.ui.bossHpText.textContent = `${ls.boss.hp} / ${ls.boss.maxHp}`;
        this.ui.bossHpFill.style.width = `${(ls.boss.hp / ls.boss.maxHp) * 100}%`;
      }

      const audioLabel = this.sound.enabled ? "🔊" : "🔇";
      this.ui.btnAudio.textContent = audioLabel;
      this.ui.btnPauseAudio.textContent = `Sound: ${this.sound.enabled ? "On" : "Off"}`;
    }

    spawnParticles(x, y, color, count = 10, speed = 130) {
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5;
        const mag = speed * (0.4 + Math.random() * 0.7);
        this.particles.push({
          x,
          y,
          vx: Math.cos(angle) * mag,
          vy: Math.sin(angle) * mag - 40,
          life: 0.45 + Math.random() * 0.35,
          maxLife: 0.8,
          size: 3 + Math.random() * 3,
          color,
        });
      }
    }

    damagePlayer(fromFall = false) {
      const p = this.player;
      if (p.invulnTimer > 0 && !fromFall) return;

      p.lives -= 1;
      p.invulnTimer = 1.45;
      this.shakeTimer = 0.25;
      this.sound.playHurt();
      this.spawnParticles(p.x + p.w / 2, p.y + p.h / 2, "#ff5c8a", 14, 150);

      if (p.lives <= 0) {
        this.state = "gameOver";
        this.sound.stopMusic();
        this.ui.btnGameOverCheckpoint.classList.toggle(
          "hidden",
          !this.levelState.checkpoint.activated
        );
        this.syncOverlays();
        this.updateHUD();
        return;
      }

      if (fromFall) {
        p.x = p.safeX;
        p.y = p.safeY - 4;
        p.vx = 0;
        p.vy = 0;
      } else {
        p.vy = -310;
        p.vx = -p.facing * 180;
      }
      this.updateHUD();
    }

    update(dt) {
      this.elapsed += dt;
      if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);

      // Update ambient particles even on menu
      for (const ap of this.ambientParticles) {
        ap.y -= ap.speed * dt;
        ap.x += Math.sin(this.elapsed * 1.4 + ap.phase) * 12 * dt;
        if (ap.y < -10) {
          ap.y = VIEW_H + 10;
          ap.x = Math.random() * VIEW_W;
        }
      }

      if (this.state !== "playing") {
        this.justPressed = {};
        return;
      }

      const ls = this.levelState;
      const p = this.player;

      // 1. Update platforms (moving & crumbling)
      for (const plat of ls.platforms) {
        plat.dx = 0;
        plat.dy = 0;
        if (plat.kind === "moving") {
          const prevX = plat.x;
          const prevY = plat.y;
          const offset = Math.sin(this.elapsed * (plat.speed / 55)) * plat.range;
          if (plat.axis === "x") {
            plat.x = plat.baseX + offset;
          } else {
            plat.y = plat.baseY + offset;
          }
          plat.dx = plat.x - prevX;
          plat.dy = plat.y - prevY;
        } else if (plat.kind === "crumble") {
          if (plat.crumbleState === "shaking") {
            plat.crumbleTimer -= dt;
            if (plat.crumbleTimer <= 0) {
              plat.crumbleState = "fallen";
              plat.crumbleTimer = 2.6;
              this.spawnParticles(plat.x + plat.w / 2, plat.y + 10, "#b197fc", 8, 90);
            }
          } else if (plat.crumbleState === "fallen") {
            plat.crumbleTimer -= dt;
            if (plat.crumbleTimer <= 0) {
              plat.crumbleState = "idle";
            }
          }
        }
      }

      // 2. Player horizontal & vertical input
      const moveLeft = this.keys["ArrowLeft"] || this.keys["KeyA"];
      const moveRight = this.keys["ArrowRight"] || this.keys["KeyD"];
      const jumpHeld = this.keys["Space"] || this.keys["ArrowUp"] || this.keys["KeyW"];
      const jumpTapped =
        this.justPressed["Space"] || this.justPressed["ArrowUp"] || this.justPressed["KeyW"];
      const interactTapped = this.justPressed["KeyE"];

      let targetVx = 0;
      if (moveLeft) {
        targetVx -= MOVE_SPEED;
        p.facing = -1;
      }
      if (moveRight) {
        targetVx += MOVE_SPEED;
        p.facing = 1;
      }

      const accel = p.onGround ? 18 : 11;
      p.vx += (targetVx - p.vx) * Math.min(1, accel * dt);
      if (Math.abs(targetVx) < 1 && Math.abs(p.vx) < 8) p.vx = 0;

      if (p.onGround) {
        p.coyoteTimer = 0.11;
      } else {
        p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
      }

      if (jumpTapped) {
        p.jumpBuffer = 0.12;
      } else {
        p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);
      }

      if (p.jumpBuffer > 0 && p.coyoteTimer > 0) {
        p.vy = JUMP_VY;
        p.onGround = false;
        p.coyoteTimer = 0;
        p.jumpBuffer = 0;
        this.sound.playJump();
        this.spawnParticles(p.x + p.w / 2, p.y + p.h, "#96f2d7", 6, 75);
      }

      // Variable jump height cut
      if (!jumpHeld && p.vy < -210) {
        p.vy += GRAVITY * 1.4 * dt;
      }

      p.vy = Math.min(MAX_FALL, p.vy + GRAVITY * dt);

      // Solid geometry list = active platforms + closed gates
      const solids = ls.platforms.filter((pl) => pl.crumbleState !== "fallen");
      for (const gate of ls.gates) {
        if (!gate.open) solids.push(gate);
      }

      // Horizontal move + collision
      p.x += p.vx * dt;
      p.x = clamp(p.x, 0, ls.def.width - p.w);
      for (const s of solids) {
        if (s.kind === "ledge") continue; // One-way ledges only block from above
        if (aabbOverlap(p, s)) {
          if (p.vx > 0) p.x = s.x - p.w;
          else if (p.vx < 0) p.x = s.x + s.w;
          p.vx = 0;
        }
      }

      // Vertical move + collision
      const prevBottom = p.y + p.h;
      p.y += p.vy * dt;
      p.onGround = false;

      for (const s of solids) {
        if (!aabbOverlap(p, s)) continue;

        if (s.kind === "ledge" || s.kind === "moving" || s.kind === "crumble") {
          // One-way top landing if falling onto top surface
          if (p.vy >= 0 && prevBottom <= s.y + 16) {
            p.y = s.y - p.h;
            p.vy = 0;
            p.onGround = true;
            if (s.dx) p.x = clamp(p.x + s.dx, 0, ls.def.width - p.w);
            if (s.kind === "crumble" && s.crumbleState === "idle") {
              s.crumbleState = "shaking";
              s.crumbleTimer = 0.65;
            }
            if (s.kind === "ground" || s.kind === "ledge") {
              p.safeX = clamp(p.x, s.x + 6, s.x + s.w - p.w - 6);
              p.safeY = s.y - p.h;
            }
          }
        } else {
          // Full solid ground/gate
          if (p.vy > 0 && prevBottom <= s.y + 18) {
            p.y = s.y - p.h;
            p.vy = 0;
            p.onGround = true;
            if (s.kind === "ground") {
              p.safeX = clamp(p.x, s.x + 8, s.x + s.w - p.w - 8);
              p.safeY = s.y - p.h;
            }
          } else if (p.vy < 0) {
            p.y = s.y + s.h;
            p.vy = 0;
          }
        }
      }

      if (p.onGround && Math.abs(p.vx) > 25) {
        p.walkPhase += dt * 11;
      }
      if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);

      // Bouncy mushrooms
      for (const b of ls.def.bouncers || []) {
        if (aabbOverlap(p, b) && p.vy >= -40) {
          p.vy = -790;
          p.onGround = false;
          this.sound.playBounce();
          this.spawnParticles(b.x + b.w / 2, b.y, "#e599f7", 10, 110);
        }
      }

      // Fall into pit or toxic pool
      for (const pool of ls.def.toxicPools || []) {
        if (aabbOverlap(p, pool)) {
          this.damagePlayer(true);
          break;
        }
      }
      if (p.y > VIEW_H + 35) {
        this.damagePlayer(true);
      }

      // 3. Collectibles (Magical Spores)
      for (const sp of ls.spores) {
        if (!sp.collected && aabbOverlap(p, sp)) {
          sp.collected = true;
          ls.sporesCollected += 1;
          this.totalSporesCollected += 1;
          ls.levelScore += 100;
          this.totalScore += 100;
          this.sound.playSpore();
          this.spawnParticles(sp.x + 11, sp.y + 11, "#6ef3c5", 12, 130);
          this.updateHUD();
        }
      }

      // 4. Checkpoint lantern
      if (!ls.checkpoint.activated && aabbOverlap(p, ls.checkpoint)) {
        ls.checkpoint.activated = true;
        this.totalScore += 150;
        this.sound.playCheckpoint();
        this.spawnParticles(
          ls.checkpoint.x + 18,
          ls.checkpoint.y + 15,
          "#ffd43b",
          16,
          140
        );
        this.updateHUD();
      }

      // 5. Runes & Gates (Level 4 puzzle)
      let promptMessage = "";
      for (const rune of ls.runes) {
        const nearRune =
          Math.abs(p.x + p.w / 2 - (rune.x + rune.w / 2)) < 54 &&
          Math.abs(p.y + p.h / 2 - (rune.y + rune.h / 2)) < 54;
        if (!rune.activated && nearRune) {
          promptMessage = `Press [E] to activate ${rune.label}`;
          if (interactTapped) {
            rune.activated = true;
            const gate = ls.gates.find((g) => g.id === rune.gateId);
            if (gate) gate.open = true;
            this.totalScore += 200;
            this.sound.playRune();
            this.spawnParticles(rune.x + 16, rune.y + 16, "#ffd43b", 18, 150);
            this.updateHUD();
          }
        }
      }

      // 6. Traps (Level 4 rhythmic spikes)
      for (const trap of ls.traps) {
        const cycle = (this.elapsed + trap.phase) % trap.period;
        const active = cycle < trap.period * 0.45;
        trap.active = active;
        if (active && aabbOverlap(p, trap)) {
          this.damagePlayer(false);
        }
      }

      // 7. Falling Rocks (Levels 2 & 4)
      for (const spawner of ls.rockSpawners) {
        spawner.timer += dt;
        const nearPlayer = Math.abs(p.x - spawner.x) < 420;
        if (nearPlayer && spawner.timer >= spawner.interval - 0.65 && spawner.warningTimer <= 0) {
          spawner.warningTimer = 0.65;
        }
        if (spawner.warningTimer > 0) {
          spawner.warningTimer -= dt;
        }
        if (spawner.timer >= spawner.interval) {
          spawner.timer = 0;
          spawner.warningTimer = 0;
          if (nearPlayer) {
            this.fallingRocks.push({
              x: spawner.x,
              y: -20,
              w: 24,
              h: 24,
              vy: 260,
            });
          }
        }
      }

      for (let i = this.fallingRocks.length - 1; i >= 0; i--) {
        const r = this.fallingRocks[i];
        r.vy = Math.min(480, r.vy + 420 * dt);
        r.y += r.vy * dt;
        if (aabbOverlap(p, r)) {
          this.damagePlayer(false);
          this.fallingRocks.splice(i, 1);
          continue;
        }
        if (r.y > VIEW_H) {
          this.fallingRocks.splice(i, 1);
        }
      }

      // 8. Patrol Enemies
      for (const en of ls.enemies) {
        if (!en.alive) continue;
        en.x += en.dir * en.speed * dt;
        if (en.x <= en.minX) {
          en.x = en.minX;
          en.dir = 1;
        } else if (en.x + en.w >= en.maxX) {
          en.x = en.maxX - en.w;
          en.dir = -1;
        }

        if (aabbOverlap(p, en)) {
          // Stomp non-poison enemies from above; poison mushrooms must be avoided
          const stomping = en.type !== "poison" && p.vy > 40 && p.y + p.h - p.vy * dt <= en.y + 14;
          if (stomping) {
            en.alive = false;
            p.vy = -460;
            this.totalScore += 150;
            this.sound.playBossHit();
            this.spawnParticles(en.x + en.w / 2, en.y + en.h / 2, "#b197fc", 12, 130);
            this.updateHUD();
          } else {
            this.damagePlayer(false);
          }
        }
      }

      // 9. Boss AI & Combat
      const boss = ls.boss;
      if (!boss.defeated) {
        if (!boss.active && p.x >= boss.triggerX) {
          boss.active = true;
          this.updateHUD();
        }
        if (boss.active) {
          this.updateBoss(dt, boss, p);
        }
      }

      // 10. Projectiles (boss hazards)
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const pr = this.projectiles[i];
        pr.x += pr.vx * dt;
        pr.y += pr.vy * dt;
        if (pr.gravity) pr.vy += pr.gravity * dt;
        pr.life -= dt;
        if (aabbOverlap(p, pr)) {
          this.damagePlayer(false);
          this.projectiles.splice(i, 1);
          continue;
        }
        if (pr.life <= 0 || pr.y > VIEW_H + 20) {
          this.projectiles.splice(i, 1);
        }
      }

      // 11. Carillon Bell Activation
      const bell = ls.bell;
      const nearBell =
        Math.abs(p.x + p.w / 2 - (bell.x + bell.w / 2)) < 68 &&
        Math.abs(p.y + p.h / 2 - (bell.y + bell.h / 2)) < 85;
      if (nearBell && !bell.rung) {
        if (!boss.defeated) {
          promptMessage = `Defeat ${boss.name} to unseal the Carillon Bell!`;
        } else if (ls.sporesCollected < ls.def.requiredSpores) {
          const left = ls.def.requiredSpores - ls.sporesCollected;
          promptMessage = `Collect ${left} more magical spore${left > 1 ? "s" : ""} to ring the bell!`;
        } else {
          promptMessage = "Press [E] to ring the Ancient Carillon Bell!";
          if (interactTapped) {
            this.activateBell();
          }
        }
      }

      // Update contextual prompt
      if (promptMessage) {
        this.ui.promptToast.textContent = promptMessage;
        this.ui.promptToast.classList.remove("hidden");
      } else {
        this.ui.promptToast.classList.add("hidden");
      }

      // 12. Particles
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vy += 180 * dt;
        pt.life -= dt;
        if (pt.life <= 0) this.particles.splice(i, 1);
      }

      // 13. Smooth camera follow
      const targetCam = clamp(p.x - VIEW_W * 0.36, 0, ls.def.width - VIEW_W);
      this.cameraX += (targetCam - this.cameraX) * Math.min(1, 7.5 * dt);

      this.justPressed = {};
    }

    updateBoss(dt, boss, p) {
      if (boss.hurtTimer > 0) boss.hurtTimer = Math.max(0, boss.hurtTimer - dt);
      boss.stateTimer -= dt;

      const groundY = 440 - boss.h;
      const centerBoss = boss.x + boss.w / 2;
      const centerPlayer = p.x + p.w / 2;
      boss.dir = centerPlayer < centerBoss ? -1 : 1;

      if (boss.type === "giantMushroom") {
        // Patrol + periodic hop + spore puff
        if (boss.state === "idle") {
          boss.x += boss.dir * 80 * dt;
          if (boss.stateTimer <= 0) {
            boss.state = "hop";
            boss.vy = -440;
            boss.stateTimer = 1.6;
          }
        } else if (boss.state === "hop") {
          boss.x += boss.dir * 135 * dt;
          boss.vy += 1150 * dt;
          boss.y += boss.vy * dt;
          if (boss.y >= groundY) {
            boss.y = groundY;
            boss.vy = 0;
            boss.state = "idle";
            boss.stateTimer = 1.45;
            this.projectiles.push(
              { x: centerBoss - 12, y: boss.y + 30, w: 16, h: 16, vx: -155, vy: -80, gravity: 180, life: 2.0, color: "#e599f7" },
              { x: centerBoss + 4, y: boss.y + 30, w: 16, h: 16, vx: 155, vy: -80, gravity: 180, life: 2.0, color: "#e599f7" }
            );
          }
        }
      } else if (boss.type === "caveSpider") {
        if (boss.state === "idle") {
          boss.x += boss.dir * 105 * dt;
          if (boss.stateTimer <= 0) {
            boss.state = "lunge";
            boss.vx = boss.dir * 290;
            boss.stateTimer = 0.7;
          }
        } else if (boss.state === "lunge") {
          boss.x += boss.vx * dt;
          if (boss.stateTimer <= 0) {
            boss.state = "recover";
            boss.stateTimer = 1.1;
            this.projectiles.push({
              x: centerBoss,
              y: boss.y + 20,
              w: 14,
              h: 14,
              vx: boss.dir * 190,
              vy: 0,
              gravity: 0,
              life: 1.8,
              color: "#ff6b6b",
            });
          }
        } else {
          if (boss.stateTimer <= 0) {
            boss.state = "idle";
            boss.stateTimer = 1.1;
          }
        }
      } else if (boss.type === "swampMonster") {
        if (boss.state === "idle") {
          boss.x += boss.dir * 95 * dt;
          if (boss.stateTimer <= 0) {
            boss.state = "slam";
            boss.vy = -380;
            boss.stateTimer = 1.5;
          }
        } else if (boss.state === "slam") {
          boss.x += boss.dir * 115 * dt;
          boss.vy += 1200 * dt;
          boss.y += boss.vy * dt;
          if (boss.y >= groundY) {
            boss.y = groundY;
            boss.vy = 0;
            boss.state = "recover";
            boss.stateTimer = 1.25;
            this.shakeTimer = 0.16;
            // Toxic ground waves left & right
            this.projectiles.push(
              { x: boss.x, y: 418, w: 24, h: 22, vx: -220, vy: 0, gravity: 0, life: 1.8, color: "#94d82d" },
              { x: boss.x + boss.w - 24, y: 418, w: 24, h: 22, vx: 220, vy: 0, gravity: 0, life: 1.8, color: "#94d82d" }
            );
          }
        } else if (boss.stateTimer <= 0) {
          boss.state = "idle";
          boss.stateTimer = 1.2;
        }
      } else if (boss.type === "darkGuardian") {
        if (boss.state === "idle") {
          boss.x += boss.dir * 120 * dt;
          if (boss.stateTimer <= 0) {
            boss.state = "dash";
            boss.vx = boss.dir * 320;
            boss.stateTimer = 0.65;
          }
        } else if (boss.state === "dash") {
          boss.x += boss.vx * dt;
          if (boss.stateTimer <= 0) {
            boss.state = "cast";
            boss.stateTimer = 1.35;
            // Summon 3 falling dark orbs
            [-140, 0, 140].forEach((offset) => {
              this.projectiles.push({
                x: clamp(centerPlayer + offset, boss.arenaMinX, boss.arenaMaxX),
                y: 80,
                w: 18,
                h: 18,
                vx: 0,
                vy: 230,
                gravity: 80,
                life: 2.2,
                color: "#b197fc",
              });
            });
          }
        } else if (boss.stateTimer <= 0) {
          boss.state = "idle";
          boss.stateTimer = 1.0;
        }
      }

      boss.x = clamp(boss.x, boss.arenaMinX, boss.arenaMaxX - boss.w);

      // Boss <-> Player collision
      if (aabbOverlap(p, boss)) {
        const playerStomp =
          p.vy > 30 && p.y + p.h - p.vy * dt <= boss.y + 26;
        if (playerStomp && boss.hurtTimer <= 0) {
          boss.hp -= 1;
          boss.hurtTimer = 0.75;
          p.vy = -530;
          this.shakeTimer = 0.2;
          this.sound.playBossHit();
          this.spawnParticles(centerBoss, boss.y + 12, "#ffd43b", 16, 160);
          if (boss.hp <= 0) {
            boss.defeated = true;
            this.totalScore += 500;
            this.sound.playBossDefeat();
            this.spawnParticles(centerBoss, boss.y + boss.h / 2, "#6ef3c5", 34, 210);
          }
          this.updateHUD();
        } else if (boss.hurtTimer <= 0) {
          this.damagePlayer(false);
        }
      }
    }

    activateBell() {
      const ls = this.levelState;
      ls.bell.rung = true;
      this.bellsAwakened[this.currentLevelIdx] = true;
      this.totalScore += 500 + this.player.lives * 100;
      this.sound.playCarillonBell(this.currentLevelIdx);
      this.sound.stopMusic();
      this.spawnParticles(ls.bell.x + 26, ls.bell.y + 28, "#ffd43b", 40, 220);
      this.updateHUD();

      if (this.currentLevelIdx >= this.levels.length - 1) {
        this.state = "victory";
        this.ui.victoryStats.innerHTML = `
          <div class="stat-box"><span>Total Score</span><strong>${this.totalScore}</strong></div>
          <div class="stat-box"><span>Total Spores</span><strong>${this.totalSporesCollected}</strong></div>
          <div class="stat-box"><span>Bells Awakened</span><strong>4 / 4</strong></div>
        `;
      } else {
        this.state = "levelComplete";
        this.ui.completeTitle.textContent = ls.def.rewardText;
        this.ui.completeText.textContent = `The harmonic chime of ${ls.def.name} echoes through the mycelium roots!`;
        this.ui.completeStats.innerHTML = `
          <div class="stat-box"><span>Spores</span><strong>${ls.sporesCollected} / ${ls.def.requiredSpores}</strong></div>
          <div class="stat-box"><span>Lives Left</span><strong>${this.player.lives} / 3</strong></div>
          <div class="stat-box"><span>Total Score</span><strong>${this.totalScore}</strong></div>
        `;
      }
      this.syncOverlays();
    }

    // ------------------------------------------------------------------------
    // Rendering
    // ------------------------------------------------------------------------
    render() {
      const ctx = this.ctx;
      ctx.save();
      ctx.imageSmoothingEnabled = false;

      if (!this.levelState || this.state === "menu") {
        this.renderMenuBackdrop(ctx);
        ctx.restore();
        return;
      }

      if (this.shakeTimer > 0) {
        const mag = 5;
        ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
      }

      const ls = this.levelState;
      const pal = ls.def.palette;

      // 1. Sky gradient + SVG backdrop
      const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
      grad.addColorStop(0, pal.skyTop);
      grad.addColorStop(1, pal.skyBot);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);

      const bgImg = this.sprites[`bg${this.currentLevelIdx}`];
      if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
        ctx.globalAlpha = 0.45;
        ctx.drawImage(bgImg, 0, 0, VIEW_W, VIEW_H);
        ctx.globalAlpha = 1;
      }

      // Parallax glowing moon & distant mushroom silhouettes
      ctx.fillStyle = pal.accent;
      ctx.globalAlpha = 0.16;
      ctx.beginPath();
      ctx.arc(760 - this.cameraX * 0.05, 96, 46, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      this.drawParallaxMushrooms(ctx, pal);

      // Ambient drifting spores
      for (const ap of this.ambientParticles) {
        ctx.fillStyle = pal.accent;
        ctx.globalAlpha = 0.42;
        ctx.fillRect(Math.round(ap.x), Math.round(ap.y), ap.r, ap.r);
      }
      ctx.globalAlpha = 1;

      // World space camera transform
      ctx.save();
      ctx.translate(-Math.round(this.cameraX), 0);

      // 2. Toxic Water Pools
      for (const pool of ls.def.toxicPools || []) {
        ctx.fillStyle = "#5c940d";
        ctx.fillRect(pool.x, pool.y, pool.w, pool.h);
        ctx.fillStyle = "#a9e34b";
        for (let bx = pool.x + 12; bx < pool.x + pool.w - 12; bx += 42) {
          const wave = Math.sin(this.elapsed * 3 + bx * 0.05) * 4;
          ctx.fillRect(bx, pool.y + 4 + wave, 22, 5);
        }
      }

      // 3. Platforms
      for (const plat of ls.platforms) {
        if (plat.crumbleState === "fallen") continue;
        const shakeX =
          plat.crumbleState === "shaking" ? Math.sin(this.elapsed * 48) * 3 : 0;
        const px = Math.round(plat.x + shakeX);
        const py = Math.round(plat.y);

        if (plat.kind === "ground") {
          ctx.fillStyle = pal.groundBody;
          ctx.fillRect(px, py, plat.w, plat.h);
          ctx.fillStyle = pal.groundTop;
          ctx.fillRect(px, py, plat.w, 12);
          ctx.fillStyle = pal.accent;
          ctx.globalAlpha = 0.35;
          ctx.fillRect(px, py + 12, plat.w, 4);
          ctx.globalAlpha = 1;
        } else if (plat.kind === "moving") {
          ctx.fillStyle = "#2b4238";
          ctx.fillRect(px, py, plat.w, plat.h);
          ctx.fillStyle = pal.accent;
          ctx.fillRect(px, py, plat.w, 6);
        } else if (plat.kind === "crumble") {
          ctx.fillStyle = plat.crumbleState === "shaking" ? "#ff8787" : "#4e3966";
          ctx.fillRect(px, py, plat.w, plat.h);
          ctx.fillStyle = "#d0bfff";
          ctx.fillRect(px, py, plat.w, 5);
        } else {
          // Mushroom/moss ledge
          ctx.fillStyle = "#2d2236";
          ctx.fillRect(px + 6, py + 6, plat.w - 12, plat.h - 6);
          ctx.fillStyle = pal.groundTop;
          ctx.fillRect(px, py, plat.w, 10);
        }
      }

      // 4. Bouncers
      for (const b of ls.def.bouncers || []) {
        ctx.fillStyle = "#e8e8e8";
        ctx.fillRect(b.x + 14, b.y + 8, 16, 10);
        ctx.fillStyle = "#da77f2";
        ctx.fillRect(b.x, b.y, b.w, 10);
        ctx.fillStyle = "#fff0f6";
        ctx.fillRect(b.x + 8, b.y + 2, 8, 4);
        ctx.fillRect(b.x + 28, b.y + 2, 8, 4);
      }

      // 5. Runes & Gates
      for (const gate of ls.gates) {
        if (gate.open) continue;
        ctx.fillStyle = "#3a2c5e";
        ctx.fillRect(gate.x, gate.y, gate.w, gate.h);
        ctx.fillStyle = "#ffd43b";
        ctx.fillRect(gate.x + 10, gate.y + 18, 8, gate.h - 36);
      }

      for (const rune of ls.runes) {
        ctx.fillStyle = rune.activated ? "#ffd43b" : "#5c5470";
        ctx.fillRect(rune.x, rune.y, rune.w, rune.h);
        ctx.fillStyle = rune.activated ? "#fff9db" : "#b197fc";
        ctx.fillRect(rune.x + 10, rune.y + 10, 12, 16);
      }

      // 6. Thorn Traps
      for (const trap of ls.traps) {
        ctx.fillStyle = "#3b2d4a";
        ctx.fillRect(trap.x, trap.y + 10, trap.w, 6);
        if (trap.active) {
          ctx.fillStyle = "#ff6b6b";
          for (let sx = trap.x + 2; sx < trap.x + trap.w - 4; sx += 12) {
            ctx.beginPath();
            ctx.moveTo(sx, trap.y + 12);
            ctx.lineTo(sx + 5, trap.y - 6);
            ctx.lineTo(sx + 10, trap.y + 12);
            ctx.fill();
          }
        }
      }

      // 7. Checkpoint Lantern
      const cp = ls.checkpoint;
      ctx.fillStyle = "#5c4b51";
      ctx.fillRect(cp.x + 14, cp.y + 14, 8, cp.h - 14);
      ctx.fillStyle = cp.activated ? "#ffd43b" : "#495057";
      ctx.fillRect(cp.x + 6, cp.y, 24, 20);
      if (cp.activated) {
        ctx.fillStyle = "rgba(255, 212, 59, 0.25)";
        ctx.beginPath();
        ctx.arc(cp.x + 18, cp.y + 10, 26 + Math.sin(this.elapsed * 5) * 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // 8. Magical Spores
      for (const sp of ls.spores) {
        if (sp.collected) continue;
        const bob = Math.sin(this.elapsed * 4 + sp.bobOffset) * 4;
        ctx.fillStyle = "rgba(110, 243, 197, 0.25)";
        ctx.beginPath();
        ctx.arc(sp.x + 11, sp.y + 11 + bob, 15, 0, Math.PI * 2);
        ctx.fill();
        if (this.sprites.spore && this.sprites.spore.complete) {
          ctx.drawImage(this.sprites.spore, sp.x - 2, sp.y - 2 + bob, 26, 26);
        } else {
          ctx.fillStyle = "#6ef3c5";
          ctx.beginPath();
          ctx.arc(sp.x + 11, sp.y + 11 + bob, 8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 9. Falling Rock Warnings & Rocks
      for (const spawner of ls.rockSpawners) {
        if (spawner.warningTimer > 0) {
          ctx.fillStyle = "rgba(255, 107, 107, 0.65)";
          ctx.fillRect(spawner.x + 6, 12, 12, 18);
        }
      }
      for (const r of this.fallingRocks) {
        ctx.fillStyle = "#868e96";
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.fillStyle = "#ced4da";
        ctx.fillRect(r.x + 4, r.y + 4, 8, 8);
      }

      // 10. Enemies
      for (const en of ls.enemies) {
        if (!en.alive) continue;
        const spriteKey = en.type === "poison" ? "poison" : en.type === "spider" ? "spider" : "swamp";
        const img = this.sprites[spriteKey];
        if (img && img.complete && img.naturalWidth > 0) {
          ctx.drawImage(img, Math.round(en.x), Math.round(en.y), en.w, en.h);
        } else {
          ctx.fillStyle = pal.hazard;
          ctx.fillRect(en.x, en.y, en.w, en.h);
        }
      }

      // 11. Boss
      const boss = ls.boss;
      if (!boss.defeated) {
        const flash = boss.hurtTimer > 0 && Math.floor(this.elapsed * 20) % 2 === 0;
        if (!flash) {
          const bossSpriteMap = {
            giantMushroom: "poison",
            caveSpider: "spider",
            swampMonster: "swamp",
            darkGuardian: "darkGuardian",
          };
          const bImg = this.sprites[bossSpriteMap[boss.type]];
          if (bImg && bImg.complete && bImg.naturalWidth > 0) {
            ctx.drawImage(bImg, Math.round(boss.x), Math.round(boss.y), boss.w, boss.h);
          } else {
            ctx.fillStyle = "#ff4d6d";
            ctx.fillRect(boss.x, boss.y, boss.w, boss.h);
          }
          // Glowing crown indicator showing stomp weak spot
          ctx.fillStyle = "rgba(255, 212, 59, 0.45)";
          ctx.fillRect(boss.x + 14, boss.y - 6, boss.w - 28, 4);
        }
      }

      // 12. Carillon Bell Shrine
      const bell = ls.bell;
      ctx.fillStyle = "#493b32";
      ctx.fillRect(bell.x - 6, bell.y - 12, 10, bell.h + 12);
      ctx.fillRect(bell.x + bell.w - 4, bell.y - 12, 10, bell.h + 12);
      ctx.fillRect(bell.x - 10, bell.y - 16, bell.w + 20, 12);
      const bellReady = boss.defeated && ls.sporesCollected >= ls.def.requiredSpores;
      if (bellReady) {
        ctx.fillStyle = "rgba(255, 212, 59, 0.28)";
        ctx.beginPath();
        ctx.arc(bell.x + bell.w / 2, bell.y + 28, 36 + Math.sin(this.elapsed * 5) * 5, 0, Math.PI * 2);
        ctx.fill();
      }
      if (this.sprites.bell && this.sprites.bell.complete) {
        ctx.drawImage(this.sprites.bell, bell.x + 4, bell.y + 4, 44, 44);
      }

      // 13. Projectiles
      for (const pr of this.projectiles) {
        ctx.fillStyle = pr.color || "#ff6b6b";
        ctx.beginPath();
        ctx.arc(pr.x + pr.w / 2, pr.y + pr.h / 2, pr.w / 2, 0, Math.PI * 2);
        ctx.fill();
      }

      // 14. Player (Forest Guardian)
      const p = this.player;
      const pFlash = p.invulnTimer > 0 && Math.floor(this.elapsed * 18) % 2 === 0;
      if (!pFlash) {
        const bobY = p.onGround ? Math.abs(Math.sin(p.walkPhase)) * -3 : 0;
        ctx.save();
        ctx.translate(Math.round(p.x + p.w / 2), Math.round(p.y + bobY));
        ctx.scale(p.facing, 1);
        if (this.sprites.player && this.sprites.player.complete && this.sprites.player.naturalWidth > 0) {
          ctx.drawImage(this.sprites.player, -p.w / 2 - 4, -4, p.w + 8, p.h + 6);
        } else {
          ctx.fillStyle = "#d94f6d";
          ctx.fillRect(-p.w / 2, 0, p.w, p.h);
        }
        ctx.restore();
      }

      // 15. Particles
      for (const pt of this.particles) {
        ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
        ctx.fillStyle = pt.color;
        ctx.fillRect(Math.round(pt.x), Math.round(pt.y), pt.size, pt.size);
      }
      ctx.globalAlpha = 1;

      ctx.restore();
      ctx.restore();
    }

    drawParallaxMushrooms(ctx, pal) {
      const scroll = this.cameraX * 0.25;
      ctx.fillStyle = pal.hillNear;
      for (let i = -1; i < 9; i++) {
        const mx = Math.round(((i * 180 - scroll) % 1440 + 1440) % 1440 - 120);
        const h = 75 + (i % 3) * 28;
        ctx.fillRect(mx + 22, VIEW_H - h, 18, h);
        ctx.beginPath();
        ctx.arc(mx + 31, VIEW_H - h, 36, Math.PI, 0);
        ctx.fill();
      }
    }

    renderMenuBackdrop(ctx) {
      const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
      grad.addColorStop(0, "#0b1e26");
      grad.addColorStop(1, "#16353a");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);

      for (const ap of this.ambientParticles) {
        ctx.fillStyle = "#6ef3c5";
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        ctx.arc(ap.x, ap.y, ap.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    startLoop() {
      const step = (ts) => {
        if (!this.lastTime) this.lastTime = ts;
        const dt = Math.min(0.035, (ts - this.lastTime) / 1000);
        this.lastTime = ts;
        this.update(dt);
        this.render();
        if (typeof window !== "undefined") {
          window.requestAnimationFrame(step);
        }
      };
      if (typeof window !== "undefined") {
        window.requestAnimationFrame(step);
      }
    }
  }

  // --------------------------------------------------------------------------
  // Browser Bootstrapping
  // --------------------------------------------------------------------------
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    window.addEventListener("DOMContentLoaded", () => {
      const canvas = document.getElementById("gameCanvas");
      if (!canvas) return;

      const ui = {
        hud: document.getElementById("hud"),
        hudLevelTag: document.getElementById("hudLevelTag"),
        hudLevelName: document.getElementById("hudLevelName"),
        hudLives: document.getElementById("hudLives"),
        hudCheckpoint: document.getElementById("hudCheckpoint"),
        hudCheckpointText: document.getElementById("hudCheckpointText"),
        hudSpores: document.getElementById("hudSpores"),
        hudScore: document.getElementById("hudScore"),
        hudBells: document.getElementById("hudBells"),
        bossBar: document.getElementById("bossBar"),
        bossName: document.getElementById("bossName"),
        bossHpText: document.getElementById("bossHpText"),
        bossHpFill: document.getElementById("bossHpFill"),
        promptToast: document.getElementById("promptToast"),
        btnAudio: document.getElementById("btnAudio"),
        btnPause: document.getElementById("btnPause"),
        startMenu: document.getElementById("startMenu"),
        levelIntro: document.getElementById("levelIntro"),
        pauseMenu: document.getElementById("pauseMenu"),
        levelCompleteMenu: document.getElementById("levelCompleteMenu"),
        gameOverMenu: document.getElementById("gameOverMenu"),
        victoryMenu: document.getElementById("victoryMenu"),
        introDifficulty: document.getElementById("introDifficulty"),
        introTitle: document.getElementById("introTitle"),
        introStory: document.getElementById("introStory"),
        introObjectives: document.getElementById("introObjectives"),
        completeTitle: document.getElementById("completeTitle"),
        completeText: document.getElementById("completeText"),
        completeStats: document.getElementById("completeStats"),
        victoryStats: document.getElementById("victoryStats"),
        btnPauseAudio: document.getElementById("btnPauseAudio"),
        btnGameOverCheckpoint: document.getElementById("btnGameOverCheckpoint"),
      };

      const game = new MyceliumGame(canvas, ui);
      game.syncOverlays();
      game.startLoop();

      // Keyboard controls
      window.addEventListener("keydown", (e) => {
        if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) {
          e.preventDefault();
        }
        if (!game.keys[e.code]) {
          game.justPressed[e.code] = true;
        }
        game.keys[e.code] = true;

        if (e.code === "Escape") {
          game.togglePause();
        }
      });

      window.addEventListener("keyup", (e) => {
        game.keys[e.code] = false;
      });

      // Menu Buttons
      const levelPanel = document.getElementById("levelSelectPanel");
      const controlsPanel = document.getElementById("controlsPanel");

      document.getElementById("btnStartGame").addEventListener("click", () => {
        game.startNewAdventure(0);
      });

      document.getElementById("btnOpenLevels").addEventListener("click", () => {
        levelPanel.classList.toggle("hidden");
        controlsPanel.classList.add("hidden");
      });

      document.getElementById("btnOpenControls").addEventListener("click", () => {
        controlsPanel.classList.toggle("hidden");
        levelPanel.classList.add("hidden");
      });

      document.querySelectorAll(".level-choice").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.dataset.level) || 0;
          game.startNewAdventure(idx);
        });
      });

      document.getElementById("btnBeginLevel").addEventListener("click", () => {
        game.beginGameplay();
      });

      ui.btnPause.addEventListener("click", () => game.togglePause());

      const toggleSound = () => {
        game.sound.toggle();
        game.updateHUD();
      };
      ui.btnAudio.addEventListener("click", toggleSound);
      ui.btnPauseAudio.addEventListener("click", toggleSound);

      document.getElementById("btnResume").addEventListener("click", () => game.togglePause());
      document.getElementById("btnRetryCheckpoint").addEventListener("click", () => {
        game.respawnAtCheckpoint();
      });
      document.getElementById("btnRestartLevel").addEventListener("click", () => {
        game.initLevel(game.currentLevelIdx, true);
        game.beginGameplay();
      });
      document.getElementById("btnPauseToMenu").addEventListener("click", () => {
        game.sound.stopMusic();
        game.state = "menu";
        game.syncOverlays();
      });

      document.getElementById("btnNextLevel").addEventListener("click", () => {
        game.initLevel(game.currentLevelIdx + 1, true);
        game.showLevelIntro();
      });
      document.getElementById("btnCompleteToMenu").addEventListener("click", () => {
        game.state = "menu";
        game.syncOverlays();
      });

      ui.btnGameOverCheckpoint.addEventListener("click", () => {
        game.respawnAtCheckpoint();
      });
      document.getElementById("btnGameOverRestart").addEventListener("click", () => {
        game.initLevel(game.currentLevelIdx, true);
        game.beginGameplay();
      });
      document.getElementById("btnGameOverMenu").addEventListener("click", () => {
        game.state = "menu";
        game.syncOverlays();
      });

      document.getElementById("btnPlayAgain").addEventListener("click", () => {
        game.startNewAdventure(0);
      });
      document.getElementById("btnVictoryMenu").addEventListener("click", () => {
        game.state = "menu";
        game.syncOverlays();
      });
    });
  }

  // Export for Node verification tests
  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      VIEW_W,
      VIEW_H,
      GRAVITY,
      MOVE_SPEED,
      JUMP_VY,
      buildLevelDefinitions,
      MyceliumGame,
    };
  } else {
    global.MyceliumCarillon = { buildLevelDefinitions, MyceliumGame };
  }
})(typeof window !== "undefined" ? window : globalThis);
