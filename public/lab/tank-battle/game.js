/* ============================================================
   钢铁前线 · STEEL FRONT
   A self-contained, offline canvas tank battle.
   ============================================================ */
(() => {
  'use strict';

  /* ------------------------------------------------------------
     Constants
     ------------------------------------------------------------ */
  const COLS = 28;
  const ROWS = 19;
  const TILE = 32;
  const W = COLS * TILE;   // 896
  const H = ROWS * TILE;   // 608
  const TAU = Math.PI * 2;

  const T = {
    EMPTY: 0,
    BRICK: 1,
    STEEL: 2,
    WATER: 3,
    GRASS: 4,
    BASE: 5
  };

  const BASE_COL = 13;
  const BASE_ROW = 17;
  const BASE_X = BASE_COL * TILE;
  const BASE_Y = BASE_ROW * TILE;
  const BASE_CENTER = { x: BASE_X + TILE, y: BASE_Y + TILE };
  const PLAYER_SPAWN = { x: 8 * TILE + TILE / 2, y: 16 * TILE + TILE / 2 };
  const ENEMY_SPAWNS = [
    { col: 2, row: 0 },
    { col: 13, row: 0 },
    { col: 25, row: 0 }
  ];
  const STAGE_MAPS = [0, 1, 2, 1, 2];
  const MAX_STAGE = 5;

  const FONT_UI = '"Avenir Next","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif';
  const FONT_MONO = '"SFMono-Regular","Cascadia Code","Roboto Mono",Menlo,Consolas,monospace';

  const DIFFS = {
    rookie: {
      name: '新兵',
      lives: 5,
      enemySpeed: 0.87,
      enemyFire: 1.28,
      spawnRate: 1.12,
      scoreMul: 1,
      desc: '充裕装甲配额 · 敌军火力放缓'
    },
    veteran: {
      name: '老兵',
      lives: 3,
      enemySpeed: 1,
      enemyFire: 1,
      spawnRate: 1,
      scoreMul: 1,
      desc: '标准装甲配额 · 标准敌军火力'
    },
    elite: {
      name: '精英',
      lives: 2,
      enemySpeed: 1.13,
      enemyFire: 0.76,
      spawnRate: 0.88,
      scoreMul: 1.35,
      desc: '精简装甲配额 · 高危敌军火力'
    }
  };

  const ENEMY_TYPES = {
    scout: {
      name: '侦察兵',
      hp: 1,
      speed: 112,
      fireRate: 1.38,
      bulletSpeed: 326,
      score: 120,
      body: '#e9a04a',
      dark: '#633b12',
      light: '#ffd28c',
      barrel: 19
    },
    grunt: {
      name: '突击兵',
      hp: 2,
      speed: 79,
      fireRate: 1.22,
      bulletSpeed: 304,
      score: 190,
      body: '#e06260',
      dark: '#5e1d1e',
      light: '#ffb0a4',
      barrel: 21
    },
    heavy: {
      name: '重装兵',
      hp: 4,
      speed: 54,
      fireRate: 1.78,
      bulletSpeed: 264,
      score: 380,
      body: '#a984e8',
      dark: '#39245f',
      light: '#e4d1ff',
      barrel: 23
    }
  };

  const STAGE_CONFIGS = [
    { total: 8, maxAlive: 3, interval: 1.95, mix: [0.58, 0.38, 0.04], label: '外围防线' },
    { total: 10, maxAlive: 4, interval: 1.72, mix: [0.42, 0.48, 0.10], label: '河道前线' },
    { total: 12, maxAlive: 4, interval: 1.55, mix: [0.30, 0.52, 0.18], label: '钢铁城区' },
    { total: 14, maxAlive: 5, interval: 1.38, mix: [0.22, 0.50, 0.28], label: '地下回廊' },
    { total: 16, maxAlive: 6, interval: 1.20, mix: [0.14, 0.46, 0.40], label: '最终堡垒' }
  ];

  const POWER_TYPES = {
    rapid: { name: '速射弹链', en: 'RAPID FEED', color: '#73d7e8', icon: 'bolt' },
    shield: { name: '能量护盾', en: 'ENERGY SHIELD', color: '#63d7a4', icon: 'shield' },
    life: { name: '备用装甲', en: 'EXTRA ARMOR', color: '#f0b35b', icon: 'life' },
    fortify: { name: '基地力场', en: 'BASE FORTIFY', color: '#b58aff', icon: 'base' },
    strike: { name: '轨道打击', en: 'ORBITAL STRIKE', color: '#ff655a', icon: 'strike' }
  };

  const POWER_TABLE = [
    ['rapid', 30],
    ['shield', 23],
    ['strike', 18],
    ['fortify', 15],
    ['life', 14]
  ];

  /* ------------------------------------------------------------
     Map data — 28 columns x 19 rows
     . empty / B brick / S steel / W water / G grass / H base
     ------------------------------------------------------------ */
  const MAP_DATA = [
    {
      name: '废墟',
      en: 'RUINED DISTRICT',
      rows: [
        '............................',
        '..BB..BB..SS....SS..BB..BB..',
        '..BB..BB..SS....SS..BB..BB..',
        '............................',
        '.BBBB..GGGG....GGGG..BBBB...',
        '.B......................B...',
        '.B..BB..BB....BB..BB..B...B.',
        '....B..............B........',
        '.WW.B..BBBB..BBBB..B.WW.....',
        '.WW....B........B....WW.....',
        '....B..B........B..B........',
        '.B..BB..SS....SS..BB..B.....',
        '.B......................B...',
        '.BBBB..GGGG....GGGG..BBBB...',
        '............................',
        '..BB..BB..SS....SS..BB..BB..',
        '............BBBB............',
        '............BHHB............',
        '............BHHB............'
      ]
    },
    {
      name: '水泽',
      en: 'FLOODLINE',
      rows: [
        '............................',
        '..SS..BB....WWWW....BB..SS..',
        '..SS..BB....WWWW....BB..SS..',
        '............................',
        '.BBBB..GGGG..WW..GGGG..BBBB.',
        '.B...........WW...........B.',
        '.B..BB..BB...WW...BB..BB..B.',
        '....B........WW........B....',
        '.WW.B..BBBB......BBBB..B.WW.',
        '.WW....B............B....WW.',
        '....B..B............B..B....',
        '.B..BB..SS....SS..BB..B.....',
        '.B......................B...',
        '.BBBB..GGGG....GGGG..BBBB...',
        '............................',
        '..BB..BB..SS....SS..BB..BB..',
        '............BBBB............',
        '............BHHB............',
        '............BHHB............'
      ]
    },
    {
      name: '钢铁城',
      en: 'IRON CITADEL',
      rows: [
        '............................',
        '..S...BBBB......BBBB...S....',
        '..S...B..............B...S..',
        '......B..SS......SS..B......',
        '.BBB..B..SS......SS..B..BBB.',
        '.B......................B...',
        '.B..GGGG..BBBBBB..GGGG..B...',
        '....G..............G........',
        '.WW.G..BB........BB..G.WW...',
        '.WW....B..........B....WW...',
        '....G..B..........B..G......',
        '.BBB.G..BBBB..BBBB..G.BBB...',
        '.B......................B...',
        '.B..GGGG..SS....SS..GGGG.B..',
        '............................',
        '..BB..BB..SS....SS..BB..BB..',
        '............BBBB............',
        '............BHHB............',
        '............BHHB............'
      ]
    }
  ];

  /* ------------------------------------------------------------
     DOM & canvas
     ------------------------------------------------------------ */
  const $ = (id) => document.getElementById(id);

  const canvas = $('game');
  const ctx = canvas.getContext('2d');
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = W * DPR;
  canvas.height = H * DPR;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.imageSmoothingEnabled = true;

  const terrainCanvas = document.createElement('canvas');
  terrainCanvas.width = W * DPR;
  terrainCanvas.height = H * DPR;
  const terrainCtx = terrainCanvas.getContext('2d');
  terrainCtx.setTransform(DPR, 0, 0, DPR, 0, 0);

  const ui = {
    overlay: $('overlay'),
    panels: Array.from(document.querySelectorAll('[data-panel]')),
    score: $('hudScore'),
    stage: $('hudStage'),
    enemies: $('hudEnemies'),
    best: $('hudBest'),
    lives: $('hudLives'),
    base: $('hudBase'),
    difficultyBadge: $('difficultyBadge'),
    btnStart: $('btnStart'),
    btnResume: $('btnResume'),
    btnPause: $('btnPause'),
    btnPauseRestart: $('btnPauseRestart'),
    btnPauseMenu: $('btnPauseMenu'),
    btnNext: $('btnNext'),
    btnAgain: $('btnAgain'),
    btnMenu: $('btnMenu'),
    btnVictoryAgain: $('btnVictoryAgain'),
    btnVictoryMenu: $('btnVictoryMenu'),
    btnSound: $('btnSound'),
    btnFullscreen: $('btnFullscreen'),
    difficultyPicker: $('difficultyPicker'),
    diffDesc: $('diffDesc'),
    startBest: $('startBest'),
    pauseMeta: $('pauseMeta'),
    clearSub: $('clearSub'),
    clearBonus: $('clearBonus'),
    nextCount: $('nextCount'),
    overTitle: $('overTitle'),
    overSub: $('overSub'),
    overScore: $('overScore'),
    overKills: $('overKills'),
    overStage: $('overStage'),
    overAcc: $('overAcc'),
    overRecord: $('overRecord'),
    winScore: $('winScore'),
    winKills: $('winKills'),
    winAcc: $('winAcc'),
    winDiff: $('winDiff'),
    winRecord: $('winRecord'),
    touchControls: $('touchControls'),
    btnFire: $('btnFire'),
    console: $('console')
  };

  /* ------------------------------------------------------------
     Utilities
     ------------------------------------------------------------ */
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (min = 0, max = 1) => min + Math.random() * (max - min);
  const randInt = (min, max) => Math.floor(rand(min, max + 1));
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);
  const pad = (n, len = 2) => String(Math.max(0, Math.floor(n))).padStart(len, '0');

  function angleDiff(from, to) {
    return Math.atan2(Math.sin(to - from), Math.cos(to - from));
  }

  function approachAngle(from, to, maxStep) {
    const d = angleDiff(from, to);
    return from + clamp(d, -maxStep, maxStep);
  }

  function rr(c, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + radius, y);
    c.arcTo(x + w, y, x + w, y + h, radius);
    c.arcTo(x + w, y + h, x, y + h, radius);
    c.arcTo(x, y + h, x, y, radius);
    c.arcTo(x, y, x + w, y, radius);
    c.closePath();
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash2(x, y) {
    const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  }

  function readBest() {
    try {
      const n = parseInt(localStorage.getItem('steelFront.best') || '0', 10);
      return Number.isFinite(n) ? n : 0;
    } catch (err) {
      return 0;
    }
  }

  function writeBest(value) {
    try {
      localStorage.setItem('steelFront.best', String(value));
    } catch (err) {
      /* localStorage can be unavailable on file:// — the game still works. */
    }
  }

  function readMuted() {
    try {
      return localStorage.getItem('steelFront.muted') === '1';
    } catch (err) {
      return false;
    }
  }

  function writeMuted(value) {
    try {
      localStorage.setItem('steelFront.muted', value ? '1' : '0');
    } catch (err) {
      /* no-op */
    }
  }

  function pointerToGame(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H
    };
  }

  /* ------------------------------------------------------------
     Sound — tiny synthesized arcade kit, no external files
     ------------------------------------------------------------ */
  const Sound = {
    ctx: null,
    out: null,
    noiseBuffer: null,
    muted: readMuted(),

    init() {
      if (this.ctx) {
        this.resume();
        return;
      }
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return;
      try {
        this.ctx = new AudioCtor();
        this.out = this.ctx.createGain();
        this.out.gain.value = this.muted ? 0 : 0.32;
        this.out.connect(this.ctx.destination);

        const length = Math.floor(this.ctx.sampleRate * 0.8);
        const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
        this.noiseBuffer = buffer;
      } catch (err) {
        this.ctx = null;
      }
    },

    resume() {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    },

    setMuted(value) {
      this.muted = value;
      if (this.out && this.ctx) {
        this.out.gain.setTargetAtTime(value ? 0 : 0.32, this.ctx.currentTime, 0.01);
      }
    },

    tone(freq, endFreq, duration, type = 'square', volume = 0.06, delay = 0) {
      if (!this.ctx || this.muted) return;
      const t0 = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, freq), t0);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), t0 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.connect(gain);
      gain.connect(this.out);
      osc.start(t0);
      osc.stop(t0 + duration + 0.02);
    },

    noise(duration, volume, filterType = 'lowpass', frequency = 800, delay = 0) {
      if (!this.ctx || this.muted || !this.noiseBuffer) return;
      const t0 = this.ctx.currentTime + delay;
      const source = this.ctx.createBufferSource();
      source.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(frequency, t0);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(Math.max(0.0002, volume), t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.out);
      source.start(t0);
      source.stop(t0 + duration + 0.02);
    },

    play(name) {
      if (!this.ctx || this.muted) return;
      switch (name) {
        case 'shoot':
          this.tone(520, 160, 0.07, 'square', 0.055);
          this.noise(0.035, 0.025, 'highpass', 1300);
          break;
        case 'shootEnemy':
          this.tone(250, 95, 0.11, 'sawtooth', 0.035);
          this.noise(0.05, 0.02, 'lowpass', 1100);
          break;
        case 'brick':
          this.noise(0.13, 0.075, 'lowpass', 950);
          this.tone(130, 70, 0.06, 'triangle', 0.025);
          break;
        case 'steel':
          this.tone(1240, 490, 0.09, 'triangle', 0.045);
          this.noise(0.04, 0.025, 'highpass', 2400);
          break;
        case 'explode':
          this.noise(0.36, 0.16, 'lowpass', 560);
          this.tone(92, 32, 0.33, 'sine', 0.13);
          break;
        case 'playerHit':
          this.noise(0.6, 0.2, 'lowpass', 680);
          this.tone(120, 24, 0.6, 'sawtooth', 0.14);
          break;
        case 'baseHit':
          this.noise(0.85, 0.24, 'lowpass', 380);
          this.tone(68, 18, 0.9, 'sawtooth', 0.16);
          this.tone(240, 60, 0.5, 'square', 0.05, 0.12);
          break;
        case 'pickup':
          this.tone(660, 660, 0.07, 'sine', 0.06);
          this.tone(990, 990, 0.1, 'sine', 0.055, 0.075);
          this.tone(1320, 1320, 0.14, 'sine', 0.04, 0.16);
          break;
        case 'shield':
          this.tone(280, 980, 0.22, 'sine', 0.055);
          this.tone(1400, 2000, 0.12, 'triangle', 0.025, 0.04);
          break;
        case 'spawn':
          this.tone(80, 210, 0.18, 'sine', 0.035);
          break;
        case 'strike':
          this.tone(900, 70, 0.7, 'sawtooth', 0.07);
          this.noise(0.7, 0.12, 'lowpass', 1100);
          break;
        case 'clear':
          [523, 659, 784, 1046].forEach((f, i) => {
            this.tone(f, f, 0.16, 'sine', 0.055, i * 0.11);
          });
          break;
        case 'victory':
          [523, 659, 784, 1046, 1318, 1568].forEach((f, i) => {
            this.tone(f, f, 0.22, 'triangle', 0.05, i * 0.12);
          });
          break;
        case 'gameover':
          this.tone(300, 220, 0.3, 'sawtooth', 0.05);
          this.tone(220, 160, 0.34, 'sawtooth', 0.05, 0.24);
          this.tone(160, 80, 0.5, 'sawtooth', 0.06, 0.5);
          break;
        case 'ui':
          this.tone(720, 600, 0.045, 'square', 0.025);
          break;
        case 'empty':
          this.tone(110, 80, 0.05, 'square', 0.02);
          break;
        default:
          break;
      }
    }
  };

  /* ------------------------------------------------------------
     Terrain pre-render
     ------------------------------------------------------------ */
  let terrainSeed = 1;

  function parseMap(rows) {
    const map = new Uint8Array(COLS * ROWS);
    for (let y = 0; y < ROWS; y += 1) {
      const row = rows[y] || '';
      for (let x = 0; x < COLS; x += 1) {
        const ch = row[x] || '.';
        let value = T.EMPTY;
        if (ch === 'B') value = T.BRICK;
        else if (ch === 'S') value = T.STEEL;
        else if (ch === 'W') value = T.WATER;
        else if (ch === 'G') value = T.GRASS;
        else if (ch === 'H') value = T.BASE;
        map[y * COLS + x] = value;
      }
    }
    return map;
  }

  function drawFloor(c, seed) {
    const rng = mulberry32(seed);
    const grad = c.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#0b141a');
    grad.addColorStop(0.55, '#0d171e');
    grad.addColorStop(1, '#0a1217');
    c.fillStyle = grad;
    c.fillRect(0, 0, W, H);

    const glow = c.createRadialGradient(W / 2, 70, 20, W / 2, 70, 520);
    glow.addColorStop(0, 'rgba(95, 154, 170, 0.075)');
    glow.addColorStop(0.55, 'rgba(70, 122, 136, 0.025)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    c.fillStyle = glow;
    c.fillRect(0, 0, W, H);

    c.strokeStyle = 'rgba(130, 170, 181, 0.065)';
    c.lineWidth = 1;
    for (let x = 0; x <= COLS; x += 1) {
      c.beginPath();
      c.moveTo(x * TILE + 0.5, 0);
      c.lineTo(x * TILE + 0.5, H);
      c.stroke();
    }
    for (let y = 0; y <= ROWS; y += 1) {
      c.beginPath();
      c.moveTo(0, y * TILE + 0.5);
      c.lineTo(W, y * TILE + 0.5);
      c.stroke();
    }

    for (let i = 0; i < 90; i += 1) {
      const x = rng() * W;
      const y = rng() * H;
      const size = rng() * 14 + 2;
      c.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.13)';
      c.fillRect(x, y, size, rng() * 1.5 + 0.5);
    }

    for (let i = 0; i < 18; i += 1) {
      const x = rng() * W;
      const y = rng() * H;
      c.strokeStyle = 'rgba(0,0,0,0.22)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x, y);
      let px = x;
      let py = y;
      for (let n = 0; n < 3; n += 1) {
        px += (rng() - 0.5) * 24;
        py += rng() * 12;
        c.lineTo(px, py);
      }
      c.stroke();
    }

    c.strokeStyle = 'rgba(143, 190, 201, 0.09)';
    c.strokeRect(0.5, 0.5, W - 1, H - 1);
  }

  function drawBrickTile(c, x, y, rng) {
    c.save();
    c.beginPath();
    c.rect(x, y, TILE, TILE);
    c.clip();

    c.fillStyle = '#4a271c';
    c.fillRect(x, y, TILE, TILE);

    const shades = ['#8f4d35', '#82442f', '#9a573d', '#743b29', '#945039'];
    for (let row = 0; row < 4; row += 1) {
      const by = y + row * 8;
      const offset = row % 2 === 0 ? 0 : -8;
      for (let col = -1; col < 3; col += 1) {
        const bx = x + offset + col * 16;
        const shade = shades[Math.floor(rng() * shades.length)];
        c.fillStyle = shade;
        c.fillRect(bx + 0.7, by + 0.7, 15.2, 7.1);
        c.fillStyle = 'rgba(255, 228, 196, 0.10)';
        c.fillRect(bx + 1, by + 1, 14, 1);
        c.fillStyle = 'rgba(43, 19, 12, 0.42)';
        c.fillRect(bx + 1, by + 6.6, 14, 1);
      }
    }

    c.strokeStyle = 'rgba(32, 13, 8, 0.65)';
    c.lineWidth = 1;
    c.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
    c.fillStyle = 'rgba(255, 255, 255, 0.035)';
    c.fillRect(x + 1, y + 1, TILE - 2, 1);
    c.restore();
  }

  function drawSteelTile(c, x, y) {
    c.save();
    const g = c.createLinearGradient(x, y, x + TILE, y + TILE);
    g.addColorStop(0, '#748591');
    g.addColorStop(0.45, '#556570');
    g.addColorStop(1, '#3a4852');
    c.fillStyle = '#2b3740';
    c.fillRect(x, y, TILE, TILE);
    c.fillStyle = g;
    c.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);

    c.strokeStyle = 'rgba(205, 224, 232, 0.28)';
    c.lineWidth = 1;
    c.strokeRect(x + 3.5, y + 3.5, TILE - 7, TILE - 7);
    c.strokeStyle = 'rgba(15, 25, 31, 0.7)';
    c.strokeRect(x + 8.5, y + 8.5, TILE - 17, TILE - 17);

    const rivets = [
      [x + 6, y + 6], [x + TILE - 6, y + 6],
      [x + 6, y + TILE - 6], [x + TILE - 6, y + TILE - 6]
    ];
    for (const [rx, ry] of rivets) {
      c.fillStyle = '#aabac3';
      c.beginPath();
      c.arc(rx, ry, 1.6, 0, TAU);
      c.fill();
      c.fillStyle = 'rgba(20, 28, 34, 0.7)';
      c.beginPath();
      c.arc(rx + 0.5, ry + 0.7, 0.8, 0, TAU);
      c.fill();
    }

    c.fillStyle = 'rgba(255, 255, 255, 0.06)';
    c.fillRect(x + 3, y + 3, TILE - 6, 1);
    c.restore();
  }

  function buildTerrain() {
    if (!game.map) return;
    terrainSeed = (game.stage || 1) * 101 + (game.mapName ? game.mapName.length : 3) * 13 + 7;
    const c = terrainCtx;
    c.save();
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    c.clearRect(0, 0, W, H);
    drawFloor(c, terrainSeed);

    const rng = mulberry32(terrainSeed + 19);
    for (let row = 0; row < ROWS; row += 1) {
      for (let col = 0; col < COLS; col += 1) {
        const type = game.map[row * COLS + col];
        const x = col * TILE;
        const y = row * TILE;
        if (type === T.BRICK) {
          drawBrickTile(c, x, y, rng);
        } else if (type === T.STEEL) {
          drawSteelTile(c, x, y);
        } else if (type === T.WATER) {
          const wg = c.createLinearGradient(x, y, x, y + TILE);
          wg.addColorStop(0, '#0a3242');
          wg.addColorStop(1, '#071f2b');
          c.fillStyle = wg;
          c.fillRect(x, y, TILE, TILE);
        }
      }
    }
    c.restore();
  }

  /* ------------------------------------------------------------
     Runtime state
     ------------------------------------------------------------ */
  let selectedDiff = 'veteran';
  let game = null;
  let touchMode = window.matchMedia('(pointer: coarse)').matches;

  const keys = new Set();
  const touch = { up: false, down: false, left: false, right: false, fire: false };
  const pointer = { x: W / 2, y: H / 2, inside: false, down: false, aimTimer: 0 };
  const hudCache = {};

  function blankState() {
    return {
      state: 'menu',
      diffKey: selectedDiff,
      diff: DIFFS[selectedDiff],
      stage: 1,
      score: 0,
      best: readBest(),
      lives: DIFFS[selectedDiff].lives,
      kills: 0,
      shots: 0,
      hits: 0,
      stageKills: 0,
      stageStart: 0,
      stageTime: 0,
      map: null,
      mapName: '废墟',
      mapEn: 'RUINED DISTRICT',
      baseAlive: true,
      baseShield: 0,
      player: null,
      enemies: [],
      bullets: [],
      pickups: [],
      particles: [],
      effects: [],
      texts: [],
      toSpawn: 0,
      maxAlive: 3,
      spawnTimer: 0,
      spawnInterval: 2,
      banner: null,
      toast: null,
      shake: 0,
      time: 0,
      clearTimer: 0,
      clearBonus: 0,
      lastNext: -1,
      overTimer: 0,
      deathReason: '',
      newRecord: false,
      enemyId: 0,
      autoTarget: null
    };
  }

  function createPlayer() {
    return {
      isPlayer: true,
      x: PLAYER_SPAWN.x,
      y: PLAYER_SPAWN.y,
      size: 26,
      speed: 154,
      hullAngle: -Math.PI / 2,
      turretAngle: -Math.PI / 2,
      fireCooldown: 0,
      rapid: 0,
      shield: 0,
      invuln: 2.4,
      trackPhase: 0,
      recoil: 0,
      dead: false,
      respawnTimer: 0,
      autoTarget: null,
      hitFlash: 0
    };
  }

  function initMenu() {
    commitBest();
    const m = blankState();
    m.state = 'menu';
    m.map = parseMap(MAP_DATA[0].rows);
    m.mapName = MAP_DATA[0].name;
    m.mapEn = MAP_DATA[0].en;
    m.player = createPlayer();
    m.player.invuln = 0;
    m.player.shield = 0;
    m.lives = DIFFS[selectedDiff].lives;
    game = m;
    buildTerrain();
    showOverlay('start');
    updateDifficultyUI();
    updateSoundUI();
    updateHUD(true);
  }

  function startGame(diffKey = selectedDiff) {
    commitBest();
    selectedDiff = DIFFS[diffKey] ? diffKey : 'veteran';
    Sound.init();
    Sound.resume();
    Sound.play('ui');

    const m = blankState();
    m.state = 'playing';
    m.diffKey = selectedDiff;
    m.diff = DIFFS[selectedDiff];
    m.lives = m.diff.lives;
    m.best = readBest();
    game = m;
    startStage(1);
  }

  function startStage(stage) {
    game.stage = stage;
    const mapIndex = STAGE_MAPS[stage - 1] || 0;
    const data = MAP_DATA[mapIndex];
    const config = STAGE_CONFIGS[stage - 1];

    game.mapName = data.name;
    game.mapEn = data.en;
    game.map = parseMap(data.rows);
    game.baseAlive = true;
    game.baseShield = 0;
    game.enemies = [];
    game.bullets = [];
    game.pickups = [];
    game.particles = [];
    game.effects = [];
    game.texts = [];
    game.toSpawn = config.total;
    game.maxAlive = config.maxAlive;
    game.spawnInterval = config.interval * game.diff.spawnRate;
    game.spawnTimer = 1.45;
    game.stageKills = 0;
    game.stageStart = game.time;
    game.stageTime = 0;
    game.clearTimer = 0;
    game.clearBonus = 0;
    game.lastNext = -1;
    game.overTimer = 0;
    game.deathReason = '';
    game.newRecord = false;
    game.autoTarget = null;
    game.player = createPlayer();
    game.player.invuln = 2.4;
    game.banner = {
      title: `STAGE ${pad(stage, 2)}`,
      sub: `${data.name}  /  ${config.label}`,
      t: 0,
      dur: 2.45
    };
    game.toast = null;
    game.state = 'playing';

    buildTerrain();
    showOverlay(null);
    updateHUD(true);
  }

  function advanceStage() {
    if (!game || game.state !== 'clearing') return;
    if (game.stage >= MAX_STAGE) {
      winGame();
      return;
    }
    startStage(game.stage + 1);
  }

  function togglePause(force) {
    if (!game) return;
    const shouldPause = typeof force === 'boolean' ? force : game.state === 'playing';
    if (shouldPause && game.state === 'playing') {
      game.state = 'paused';
      Sound.play('ui');
      ui.pauseMeta.textContent = `第 ${pad(game.stage)} 关 · ${game.mapName}`;
      showOverlay('pause');
    } else if (!shouldPause && game.state === 'paused') {
      game.state = 'playing';
      Sound.resume();
      Sound.play('ui');
      showOverlay(null);
    }
    updateHUD(true);
  }

  function triggerGameOver(reason) {
    if (!game || game.state !== 'playing') return;
    game.state = 'dying';
    game.deathReason = reason;
    game.overTimer = 1.25;
    game.shake = Math.max(game.shake, 18);
    canvas.classList.remove('is-aiming');
    if (game.player) {
      game.player.dead = true;
      game.player.respawnTimer = 0;
    }
    Sound.play('gameover');
    updateHUD(true);
  }

  function finalizeGameOver() {
    if (!game) return;
    game.state = 'gameover';
    const record = game.score > game.best;
    if (record) {
      game.best = game.score;
      writeBest(game.best);
      game.newRecord = true;
    }

    const baseLost = game.deathReason === '基地陷落';
    ui.overTitle.textContent = baseLost ? '基地陷落' : '装甲耗尽';
    ui.overSub.textContent = baseLost
      ? '防线核心已被摧毁。下一次，把炮口对准它们。'
      : '最后一台装甲失去战斗能力。';
    ui.overScore.textContent = pad(game.score, 6);
    ui.overKills.textContent = String(game.kills);
    ui.overStage.textContent = pad(game.stage, 2);
    ui.overAcc.textContent = `${accuracy()}%`;
    ui.overRecord.hidden = !game.newRecord;

    showOverlay('gameover');
    updateHUD(true);
    saveStartBest();
  }

  function winGame() {
    if (!game) return;
    game.state = 'victory';
    const record = game.score > game.best;
    if (record) {
      game.best = game.score;
      writeBest(game.best);
      game.newRecord = true;
    }

    ui.winScore.textContent = pad(game.score, 6);
    ui.winKills.textContent = String(game.kills);
    ui.winAcc.textContent = `${accuracy()}%`;
    ui.winDiff.textContent = game.diff.name;
    ui.winRecord.hidden = !game.newRecord;

    Sound.play('victory');
    showOverlay('victory');
    updateHUD(true);
    saveStartBest();
  }

  function accuracy() {
    if (!game || !game.shots) return 0;
    return Math.round((game.hits / game.shots) * 100);
  }

  function commitBest() {
    if (game && game.score > game.best) {
      game.best = game.score;
      writeBest(game.best);
    }
  }

  function destroyBase() {
    if (!game || !game.baseAlive) return;
    game.baseAlive = false;
    for (let row = BASE_ROW; row < BASE_ROW + 2; row += 1) {
      for (let col = BASE_COL; col < BASE_COL + 2; col += 1) {
        game.map[row * COLS + col] = T.EMPTY;
      }
    }
    buildTerrain();
    spawnExplosion(BASE_CENTER.x, BASE_CENTER.y, 2.4, '#ffb35f');
    game.shake = 24;
    Sound.play('baseHit');
    triggerGameOver('基地陷落');
  }

  function hitPlayer() {
    if (!game || game.state !== 'playing' || !game.player) return;
    const p = game.player;
    if (p.dead) return;

    if (p.shield > 0 || p.invuln > 0) {
      sparkBurst(p.x, p.y, p.shield > 0 ? '#73d7e8' : '#dff9f0', 9);
      game.effects.push({
        type: 'ring',
        x: p.x,
        y: p.y,
        r: 10,
        maxR: 27,
        life: 0.28,
        maxLife: 0.28,
        color: p.shield > 0 ? '#73d7e8' : '#dff9f0'
      });
      Sound.play('shield');
      return;
    }

    p.dead = true;
    p.respawnTimer = 1.55;
    game.lives -= 1;
    game.shake = 17;
    spawnExplosion(p.x, p.y, 1.35, '#8dffd0');
    Sound.play('playerHit');
    updateHUD(true);

    if (game.lives <= 0) {
      triggerGameOver('装甲耗尽');
    } else {
      showToast(`装甲损毁 · 剩余 ${game.lives}`, '#ff9d92', 1.7);
    }
  }

  function respawnPlayer() {
    const p = game.player;
    p.dead = false;
    p.x = PLAYER_SPAWN.x;
    p.y = PLAYER_SPAWN.y;
    p.hullAngle = -Math.PI / 2;
    p.turretAngle = -Math.PI / 2;
    p.invuln = 2.5;
    p.fireCooldown = 0.4;
    p.recoil = 0;
    p.autoTarget = null;
    game.effects.push({
      type: 'ring',
      x: p.x,
      y: p.y,
      r: 6,
      maxR: 34,
      life: 0.5,
      maxLife: 0.5,
      color: '#63d7a4'
    });
    Sound.play('spawn');
  }

  /* ------------------------------------------------------------
     HUD, overlay & difficulty
     ------------------------------------------------------------ */
  function baseExposure() {
    if (!game || !game.map) return 0;
    const cells = [
      [12, 16], [13, 16], [14, 16], [15, 16],
      [12, 17], [12, 18], [15, 17], [15, 18]
    ];
    let missing = 0;
    for (const [col, row] of cells) {
      if (game.map[row * COLS + col] !== T.BRICK) missing += 1;
    }
    return missing;
  }

  function updateHUD(force = false) {
    if (!game) return;
    const alive = game.enemies.reduce((n, e) => n + (e.dead ? 0 : 1), 0);
    const enemyCount = game.state === 'menu' ? 0 : game.toSpawn + alive;
    const best = Math.max(game.best, game.score);
    const shieldText = game.baseShield > 0 ? Math.ceil(game.baseShield) : 0;
    const exposure = game.baseAlive ? baseExposure() : 0;

    const key = [
      game.score, game.stage, enemyCount, best, game.lives,
      game.baseAlive, shieldText, exposure, game.state, game.diffKey,
      game.player ? Math.ceil(game.player.rapid) : 0
    ].join('|');

    if (!force && hudCache.key === key) {
      ui.btnPause.classList.toggle('is-paused', game.state === 'paused');
      ui.btnPause.disabled = game.state !== 'playing' && game.state !== 'paused';
      return;
    }
    hudCache.key = key;

    ui.score.textContent = pad(game.score, 6);
    ui.stage.innerHTML = `${pad(game.stage)}<i>/${pad(MAX_STAGE)}</i>`;
    ui.enemies.textContent = pad(enemyCount);
    ui.best.textContent = pad(best, 6);
    ui.difficultyBadge.textContent = game.diff.name;

    const pipCount = clamp(game.lives, 0, 9);
    let pips = '';
    for (let i = 0; i < pipCount; i += 1) pips += '<span class="life-pip"></span>';
    if (pipCount === 0) pips = '<span class="life-empty">—</span>';
    if (ui.lives.dataset.pips !== String(pipCount)) {
      ui.lives.innerHTML = pips;
      ui.lives.dataset.pips = String(pipCount);
    }

    ui.base.classList.remove('is-alert', 'is-shielded');
    if (!game.baseAlive) {
      ui.base.classList.add('is-alert');
      ui.base.innerHTML = '<i></i>基地失守';
    } else if (game.baseShield > 0) {
      ui.base.classList.add('is-shielded');
      ui.base.innerHTML = `<i></i>基地力场 ${shieldText}s`;
    } else if (exposure > 0) {
      ui.base.classList.add('is-alert');
      ui.base.innerHTML = '<i></i>基地暴露';
    } else {
      ui.base.innerHTML = '<i></i>基地安全';
    }

    ui.btnPause.classList.toggle('is-paused', game.state === 'paused');
    ui.btnPause.disabled = game.state !== 'playing' && game.state !== 'paused';
    saveStartBest();
  }

  function updateDifficultyUI() {
    const buttons = ui.difficultyPicker.querySelectorAll('[data-diff]');
    buttons.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.diff === selectedDiff);
      btn.setAttribute('aria-pressed', btn.dataset.diff === selectedDiff ? 'true' : 'false');
    });
    ui.diffDesc.textContent = DIFFS[selectedDiff].desc;
    ui.difficultyBadge.textContent = DIFFS[selectedDiff].name;
    if (game && game.state === 'menu') {
      game.diffKey = selectedDiff;
      game.diff = DIFFS[selectedDiff];
      game.lives = DIFFS[selectedDiff].lives;
      updateHUD(true);
    }
    saveStartBest();
  }

  function saveStartBest() {
    const best = game ? Math.max(game.best, game.score) : readBest();
    ui.startBest.textContent = pad(best, 6);
  }

  function showOverlay(name) {
    if (!name) {
      ui.overlay.hidden = true;
      canvas.classList.remove('is-idle');
      return;
    }
    ui.overlay.hidden = false;
    ui.panels.forEach((panel) => {
      panel.hidden = panel.dataset.panel !== name;
    });
    canvas.classList.add('is-idle');
  }

  function updateSoundUI() {
    ui.btnSound.dataset.muted = Sound.muted ? 'true' : 'false';
    ui.btnSound.setAttribute('aria-label', Sound.muted ? '取消静音' : '静音');
  }

  function toggleSound() {
    Sound.init();
    Sound.resume();
    Sound.setMuted(!Sound.muted);
    writeMuted(Sound.muted);
    updateSoundUI();
    if (!Sound.muted) Sound.play('ui');
  }

  function showToast(text, color = '#f0b35b', duration = 1.7) {
    if (!game) return;
    game.toast = { text, color, t: 0, dur: duration };
  }

  /* ------------------------------------------------------------
     Input
     ------------------------------------------------------------ */
  function isTouchCoarse() {
    return touchMode || window.matchMedia('(pointer: coarse)').matches;
  }

  function releaseAllInputs() {
    keys.clear();
    pointer.down = false;
    touch.up = touch.down = touch.left = touch.right = touch.fire = false;
    document.querySelectorAll('.dpad-btn.is-down, .fire-btn.is-down').forEach((btn) => {
      btn.classList.remove('is-down');
    });
  }

  window.addEventListener('keydown', (e) => {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }
    if (e.repeat) return;

    keys.add(code);

    if (code === 'KeyM') {
      toggleSound();
      return;
    }

    if (code === 'KeyF') {
      toggleFullscreen();
      return;
    }

    if (code === 'KeyP' || code === 'Escape') {
      if (game && (game.state === 'playing' || game.state === 'paused')) {
        e.preventDefault();
        togglePause();
      } else if (code === 'Escape' && game && (game.state === 'gameover' || game.state === 'victory')) {
        initMenu();
      }
      return;
    }

    if (code === 'Enter') {
      if (!game) return;
      if (game.state === 'menu') {
        e.preventDefault();
        startGame(selectedDiff);
      } else if (game.state === 'paused') {
        e.preventDefault();
        togglePause(false);
      } else if (game.state === 'clearing') {
        e.preventDefault();
        advanceStage();
      } else if (game.state === 'gameover' || game.state === 'victory') {
        e.preventDefault();
        startGame(game.diffKey || selectedDiff);
      }
      return;
    }

    if (code === 'KeyR') {
      if (game && (game.state === 'gameover' || game.state === 'victory')) {
        startGame(game.diffKey || selectedDiff);
      } else if (game && game.state === 'paused') {
        startGame(game.diffKey || selectedDiff);
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  window.addEventListener('blur', () => {
    releaseAllInputs();
    if (game && game.state === 'playing') togglePause(true);
  });

  window.addEventListener('beforeunload', commitBest);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      releaseAllInputs();
      if (game && game.state === 'playing') togglePause(true);
    }
  });

  function updatePointerFromEvent(e) {
    const p = pointerToGame(e);
    pointer.x = clamp(p.x, 0, W);
    pointer.y = clamp(p.y, 0, H);
    pointer.inside = p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H;
    pointer.aimTimer = 6;
    if (e.pointerType === 'touch') touchMode = true;
  }

  canvas.addEventListener('pointermove', (e) => {
    updatePointerFromEvent(e);
    if (pointer.inside) canvas.classList.add('is-aiming');
  });

  canvas.addEventListener('pointerenter', (e) => {
    updatePointerFromEvent(e);
    if (pointer.inside) canvas.classList.add('is-aiming');
  });

  canvas.addEventListener('pointerleave', () => {
    pointer.inside = false;
    pointer.down = false;
    canvas.classList.remove('is-aiming');
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (!game || game.state !== 'playing') return;
    e.preventDefault();
    updatePointerFromEvent(e);
    pointer.inside = true;
    pointer.down = true;
    pointer.aimTimer = 6;
    canvas.setPointerCapture?.(e.pointerId);
  });

  window.addEventListener('pointerup', () => {
    pointer.down = false;
  });

  canvas.addEventListener('pointercancel', () => {
    pointer.down = false;
  });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  function bindTouchButton(btn, onDown, onUp) {
    const down = (e) => {
      e.preventDefault();
      touchMode = true;
      btn.setPointerCapture?.(e.pointerId);
      btn.classList.add('is-down');
      onDown();
    };
    const up = (e) => {
      if (e) e.preventDefault();
      btn.classList.remove('is-down');
      onUp();
    };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('lostpointercapture', up);
  }

  document.querySelectorAll('.dpad-btn').forEach((btn) => {
    const dir = btn.dataset.dir;
    bindTouchButton(btn, () => { touch[dir] = true; }, () => { touch[dir] = false; });
  });

  bindTouchButton(
    ui.btnFire,
    () => { touch.fire = true; },
    () => { touch.fire = false; }
  );

  /* ------------------------------------------------------------
     UI bindings
     ------------------------------------------------------------ */
  ui.btnStart.addEventListener('click', () => {
    startGame(selectedDiff);
  });

  ui.difficultyPicker.querySelectorAll('[data-diff]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedDiff = btn.dataset.diff;
      Sound.init();
      Sound.resume();
      Sound.play('ui');
      updateDifficultyUI();
    });
  });

  ui.btnResume.addEventListener('click', () => togglePause(false));
  ui.btnPause.addEventListener('click', () => togglePause());
  ui.btnPauseRestart.addEventListener('click', () => startGame(game.diffKey || selectedDiff));
  ui.btnPauseMenu.addEventListener('click', () => initMenu());
  ui.btnNext.addEventListener('click', () => advanceStage());
  ui.btnAgain.addEventListener('click', () => startGame(game.diffKey || selectedDiff));
  ui.btnMenu.addEventListener('click', () => initMenu());
  ui.btnVictoryAgain.addEventListener('click', () => startGame(game.diffKey || selectedDiff));
  ui.btnVictoryMenu.addEventListener('click', () => initMenu());
  ui.btnSound.addEventListener('click', () => toggleSound());
  ui.btnFullscreen.addEventListener('click', () => toggleFullscreen());

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (ui.console.requestFullscreen) {
        await ui.console.requestFullscreen();
      } else if (ui.console.webkitRequestFullscreen) {
        ui.console.webkitRequestFullscreen();
      }
    } catch (err) {
      /* Fullscreen is a bonus, not a requirement. */
    }
  }

  /* ------------------------------------------------------------
     Map collision helpers
     ------------------------------------------------------------ */
  function tileAt(x, y) {
    if (x < 0 || y < 0 || x >= W || y >= H) return T.STEEL;
    const col = Math.floor(x / TILE);
    const row = Math.floor(y / TILE);
    return game.map[row * COLS + col];
  }

  function solidForTank(type) {
    return type === T.BRICK || type === T.STEEL || type === T.WATER || type === T.BASE;
  }

  function tanksOverlap(a, ax, ay, b) {
    if (!b || b === a || b.dead) return false;
    const pad = 3;
    return Math.abs(ax - b.x) < (a.size + b.size) / 2 - pad &&
           Math.abs(ay - b.y) < (a.size + b.size) / 2 - pad;
  }

  function tankBlocked(entity, x, y) {
    const half = entity.size / 2 - 0.6;
    if (x - half < 0 || y - half < 0 || x + half > W || y + half > H) return true;

    const c0 = Math.floor((x - half) / TILE);
    const c1 = Math.floor((x + half - 0.01) / TILE);
    const r0 = Math.floor((y - half) / TILE);
    const r1 = Math.floor((y + half - 0.01) / TILE);

    for (let row = r0; row <= r1; row += 1) {
      for (let col = c0; col <= c1; col += 1) {
        if (solidForTank(game.map[row * COLS + col])) return true;
      }
    }

    if (game.player && game.player !== entity && !game.player.dead) {
      if (tanksOverlap(entity, x, y, game.player)) return true;
    }

    for (const enemy of game.enemies) {
      if (enemy === entity || enemy.dead || enemy.spawning > 0) continue;
      if (tanksOverlap(entity, x, y, enemy)) return true;
    }

    return false;
  }

  function moveTank(entity, dx, dy) {
    let moved = false;
    if (dx !== 0) {
      const nx = entity.x + dx;
      if (!tankBlocked(entity, nx, entity.y)) {
        entity.x = nx;
        moved = true;
      }
    }
    if (dy !== 0) {
      const ny = entity.y + dy;
      if (!tankBlocked(entity, entity.x, ny)) {
        entity.y = ny;
        moved = true;
      }
    }
    return moved;
  }

  function lineOfSight(x1, y1, x2, y2, endGap = 10) {
    const d = dist(x1, y1, x2, y2);
    if (d < 2) return true;
    for (let s = 8; s < d - endGap; s += 9) {
      const t = s / d;
      const type = tileAt(lerp(x1, x2, t), lerp(y1, y2, t));
      if (type === T.BRICK || type === T.STEEL || type === T.BASE) return false;
    }
    return true;
  }

  function brickAhead(x, y, angle, maxDistance = 150) {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    for (let s = 20; s <= maxDistance; s += 8) {
      const type = tileAt(x + dx * s, y + dy * s);
      if (type === T.BRICK) return true;
      if (type === T.STEEL || type === T.BASE) return false;
    }
    return false;
  }

  function circleHitsRect(cx, cy, radius, rx, ry, rw, rh) {
    const nx = clamp(cx, rx, rx + rw);
    const ny = clamp(cy, ry, ry + rh);
    return (cx - nx) * (cx - nx) + (cy - ny) * (cy - ny) <= radius * radius;
  }

  /* ------------------------------------------------------------
     Enemies
     ------------------------------------------------------------ */
  function pickEnemyType(stage) {
    const mix = STAGE_CONFIGS[stage - 1].mix;
    const roll = Math.random();
    if (roll < mix[0]) return 'scout';
    if (roll < mix[0] + mix[1]) return 'grunt';
    return 'heavy';
  }

  function spawnPointClear(x, y) {
    if (dist(x, y, PLAYER_SPAWN.x, PLAYER_SPAWN.y) < 50) return false;
    if (game.player && !game.player.dead && dist(x, y, game.player.x, game.player.y) < 44) return false;
    for (const enemy of game.enemies) {
      if (!enemy.dead && dist(x, y, enemy.x, enemy.y) < 42) return false;
    }
    return true;
  }

  function chooseSpawnPoint() {
    const points = ENEMY_SPAWNS
      .map((s) => ({ x: s.col * TILE + TILE / 2, y: s.row * TILE + TILE / 2 }))
      .sort(() => Math.random() - 0.5);
    return points.find((p) => spawnPointClear(p.x, p.y)) || null;
  }

  function spawnEnemy(point) {
    const type = pickEnemyType(game.stage);
    const cfg = ENEMY_TYPES[type];
    game.enemies.push({
      id: ++game.enemyId,
      type,
      x: point.x,
      y: point.y,
      size: 26,
      hp: cfg.hp,
      maxHp: cfg.hp,
      speed: cfg.speed * game.diff.enemySpeed,
      fireRate: cfg.fireRate * game.diff.enemyFire,
      bulletSpeed: cfg.bulletSpeed,
      fireCooldown: rand(1.1, 1.9) * game.diff.enemyFire,
      hullAngle: Math.PI / 2,
      turretAngle: Math.PI / 2,
      dirAngle: Math.PI / 2,
      thinkTimer: rand(0.2, 0.8),
      trackPhase: 0,
      spawning: 0.72,
      spawnTotal: 0.72,
      invuln: 0,
      hitFlash: 0,
      recoil: 0,
      dead: false
    });

    game.effects.push({
      type: 'ring',
      x: point.x,
      y: point.y,
      r: 2,
      maxR: 27,
      life: 0.55,
      maxLife: 0.55,
      color: '#e9a04a'
    });
    Sound.play('spawn');
  }

  function updateSpawning(dt) {
    if (game.toSpawn <= 0) return;
    game.spawnTimer -= dt;
    if (game.spawnTimer > 0) return;

    const active = game.enemies.reduce((n, e) => n + (e.dead ? 0 : 1), 0);
    if (active >= game.maxAlive) {
      game.spawnTimer = 0.35;
      return;
    }

    const point = chooseSpawnPoint();
    if (!point) {
      game.spawnTimer = 0.5;
      return;
    }

    spawnEnemy(point);
    game.toSpawn -= 1;
    game.spawnTimer = game.spawnInterval * rand(0.82, 1.18);
    updateHUD();
  }

  function chooseEnemyDirection(enemy) {
    const dirs = [[0, 1], [1, 0], [-1, 0], [0, -1]];
    const player = game.player;
    const usePlayer = player && !player.dead;
    const targetX = usePlayer ? player.x : BASE_CENTER.x;
    const targetY = usePlayer ? player.y : BASE_CENTER.y;
    const toTarget = Math.atan2(targetY - enemy.y, targetX - enemy.x);

    let best = null;
    let bestScore = -Infinity;

    for (const [dx, dy] of dirs) {
      if (tankBlocked(enemy, enemy.x + dx * 18, enemy.y + dy * 18)) continue;
      let score = Math.random() * 1.25;
      if (dx === 0 && dy === 1) score += 2.35;
      if (dx === 0 && dy === -1) score -= 1.25;
      score += (Math.cos(toTarget) * dx + Math.sin(toTarget) * dy) * 1.1;
      const dir = Math.atan2(dy, dx);
      if (Math.abs(angleDiff(enemy.dirAngle, dir)) < 0.1) score += 0.38;
      if (score > bestScore) {
        bestScore = score;
        best = dir;
      }
    }

    if (best !== null) enemy.dirAngle = best;
  }

  function enemyTarget(enemy) {
    const player = game.player;
    if (player && !player.dead && dist(enemy.x, enemy.y, player.x, player.y) < 570) {
      if (lineOfSight(enemy.x, enemy.y, player.x, player.y, 11)) {
        return { x: player.x, y: player.y, type: 'player' };
      }
    }
    return { x: BASE_CENTER.x, y: BASE_CENTER.y, type: 'base' };
  }

  function updateEnemies(dt) {
    for (const enemy of game.enemies) {
      if (enemy.dead) continue;
      enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
      enemy.recoil = Math.max(0, enemy.recoil - dt * 5);

      if (enemy.spawning > 0) {
        enemy.spawning -= dt;
        if (enemy.spawning <= 0) {
          enemy.spawning = 0;
          enemy.invuln = 0.2;
        }
        continue;
      }

      enemy.invuln = Math.max(0, enemy.invuln - dt);
      enemy.fireCooldown -= dt;

      const target = enemyTarget(enemy);
      const desired = Math.atan2(target.y - enemy.y, target.x - enemy.x);
      enemy.turretAngle = approachAngle(enemy.turretAngle, desired, 3.5 * dt);

      enemy.thinkTimer -= dt;
      if (enemy.thinkTimer <= 0) {
        chooseEnemyDirection(enemy);
        enemy.thinkTimer = rand(0.55, 1.05);
      }

      const step = enemy.speed * dt;
      const moved = moveTank(
        enemy,
        Math.cos(enemy.dirAngle) * step,
        Math.sin(enemy.dirAngle) * step
      );

      if (moved) {
        enemy.hullAngle = approachAngle(enemy.hullAngle, enemy.dirAngle, 9 * dt);
        enemy.trackPhase += step * 0.34;
      } else {
        enemy.thinkTimer = 0;
      }

      if (enemy.fireCooldown <= 0 && Math.abs(angleDiff(enemy.turretAngle, desired)) < 0.16) {
        let clear = false;
        if (target.type === 'player') {
          clear = lineOfSight(enemy.x, enemy.y, target.x, target.y, 11);
        } else {
          clear = lineOfSight(enemy.x, enemy.y, BASE_CENTER.x, BASE_CENTER.y, 27);
        }
        // Close to the objective, enemies carve through the brickwork.
        const closeToBase = dist(enemy.x, enemy.y, BASE_CENTER.x, BASE_CENTER.y) < 300;
        const closeToPlayer = game.player && !game.player.dead &&
          dist(enemy.x, enemy.y, game.player.x, game.player.y) < 220;
        if (clear || ((closeToBase || closeToPlayer) && brickAhead(enemy.x, enemy.y, enemy.turretAngle, 165))) {
          fireEnemy(enemy);
        }
      }
    }
  }

  function fireEnemy(enemy) {
    if (!game || game.state !== 'playing' || enemy.dead || enemy.spawning > 0) return;
    const angle = enemy.turretAngle + rand(-0.028, 0.028);
    const cfg = ENEMY_TYPES[enemy.type];
    const muzzle = 20;
    const bx = enemy.x + Math.cos(angle) * muzzle;
    const by = enemy.y + Math.sin(angle) * muzzle;
    const heavy = enemy.type === 'heavy';

    game.bullets.push({
      x: bx,
      y: by,
      px: bx,
      py: by,
      vx: Math.cos(angle) * enemy.bulletSpeed,
      vy: Math.sin(angle) * enemy.bulletSpeed,
      radius: heavy ? 4.2 : 3.1,
      owner: 'enemy',
      damage: 1,
      life: 3,
      color: heavy ? '#d9b9ff' : '#ffb06e',
      glow: heavy ? '#a984e8' : '#ff655a',
      dead: false
    });

    enemy.fireCooldown = enemy.fireRate * rand(0.86, 1.22);
    enemy.recoil = 1;
    muzzleFlash(bx, by, angle, heavy ? '#d9b9ff' : '#ffb06e');
    Sound.play('shootEnemy');
  }

  /* ------------------------------------------------------------
     Player
     ------------------------------------------------------------ */
  function findAutoTarget() {
    const player = game.player;
    if (!player || player.dead) return null;
    let best = null;
    let bestD = Infinity;
    for (const enemy of game.enemies) {
      if (enemy.dead || enemy.spawning > 0) continue;
      const d = dist(player.x, player.y, enemy.x, enemy.y);
      if (d < bestD && d < 620) {
        bestD = d;
        best = enemy;
      }
    }
    return best;
  }

  function updatePlayer(dt) {
    const p = game.player;
    if (!p) return;

    p.invuln = Math.max(0, p.invuln - dt);
    p.shield = Math.max(0, p.shield - dt);
    p.rapid = Math.max(0, p.rapid - dt);
    p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    p.recoil = Math.max(0, p.recoil - dt * 6);
    p.hitFlash = Math.max(0, p.hitFlash - dt);

    if (p.dead) {
      p.respawnTimer -= dt;
      if (p.respawnTimer <= 0 && game.state === 'playing') respawnPlayer();
      return;
    }

    let dx = 0;
    let dy = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp') || touch.up) dy -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown') || touch.down) dy += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft') || touch.left) dx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight') || touch.right) dx += 1;

    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy);
      dx /= len;
      dy /= len;
      const step = p.speed * dt;
      const moved = moveTank(p, dx * step, dy * step);
      if (moved) {
        const targetAngle = Math.atan2(dy, dx);
        p.hullAngle = approachAngle(p.hullAngle, targetAngle, 17 * dt);
        p.trackPhase += step * 0.35;
      }
    }

    const auto = findAutoTarget();
    p.autoTarget = auto;

    let aimAngle = p.hullAngle;
    if (pointer.inside && pointer.aimTimer > 0) {
      aimAngle = Math.atan2(pointer.y - p.y, pointer.x - p.x);
    } else if (isTouchCoarse() && auto) {
      aimAngle = Math.atan2(auto.y - p.y, auto.x - p.x);
    }
    p.turretAngle = approachAngle(p.turretAngle, aimAngle, 14 * dt);

    const firing = keys.has('Space') || keys.has('KeyJ') || pointer.down || touch.fire;
    if (firing && p.fireCooldown <= 0) firePlayer();
  }

  function firePlayer() {
    const p = game.player;
    if (!p || p.dead || game.state !== 'playing') return;
    const angle = p.turretAngle;
    const muzzle = 21;
    const bx = p.x + Math.cos(angle) * muzzle;
    const by = p.y + Math.sin(angle) * muzzle;
    const rapid = p.rapid > 0;

    game.bullets.push({
      x: bx,
      y: by,
      px: bx,
      py: by,
      vx: Math.cos(angle) * 560,
      vy: Math.sin(angle) * 560,
      radius: rapid ? 3.4 : 3.1,
      owner: 'player',
      damage: 1,
      life: 2.4,
      color: rapid ? '#b8fbff' : '#d6ffe9',
      glow: rapid ? '#73d7e8' : '#63d7a4',
      dead: false
    });

    p.fireCooldown = rapid ? 0.105 : 0.285;
    p.recoil = 1;
    game.shots += 1;
    game.shake = Math.max(game.shake, 0.7);
    muzzleFlash(bx, by, angle, rapid ? '#b8fbff' : '#d6ffe9');
    Sound.play('shoot');
  }

  /* ------------------------------------------------------------
     Bullets
     ------------------------------------------------------------ */
  function updateBullets(dt) {
    for (const b of game.bullets) {
      if (b.dead) continue;
      b.life -= dt;
      if (b.life <= 0) {
        b.dead = true;
        continue;
      }

      b.px = b.x;
      b.py = b.y;
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      if (b.x < -4 || b.x > W + 4 || b.y < -4 || b.y > H + 4) {
        b.dead = true;
        continue;
      }

      const col = Math.floor(b.x / TILE);
      const row = Math.floor(b.y / TILE);
      const idx = row * COLS + col;
      const type = game.map[idx];

      if (type === T.BRICK) {
        game.map[idx] = T.EMPTY;
        buildTerrain();
        brickBurst(col * TILE + TILE / 2, row * TILE + TILE / 2);
        Sound.play('brick');
        if (b.owner === 'player') game.score += 5;
        b.dead = true;
        continue;
      }

      if (type === T.STEEL) {
        sparkBurst(b.x, b.y, '#d8e8ed', 7);
        game.effects.push({
          type: 'ring',
          x: b.x,
          y: b.y,
          r: 2,
          maxR: 13,
          life: 0.22,
          maxLife: 0.22,
          color: '#d8e8ed'
        });
        Sound.play('steel');
        b.dead = true;
        continue;
      }

      if (type === T.BASE) {
        b.dead = true;
        if (b.owner === 'player') {
          sparkBurst(b.x, b.y, '#f7d28d', 8);
          Sound.play('steel');
        } else if (game.baseShield > 0) {
          sparkBurst(b.x, b.y, '#b58aff', 10);
          game.effects.push({
            type: 'ring',
            x: b.x,
            y: b.y,
            r: 4,
            maxR: 26,
            life: 0.3,
            maxLife: 0.3,
            color: '#b58aff'
          });
          Sound.play('shield');
        } else {
          destroyBase();
        }
        continue;
      }

      if (b.owner === 'player') {
        for (const enemy of game.enemies) {
          if (enemy.dead || enemy.spawning > 0 || enemy.invuln > 0) continue;
          if (circleHitsRect(b.x, b.y, b.radius, enemy.x - enemy.size / 2, enemy.y - enemy.size / 2, enemy.size, enemy.size)) {
            b.dead = true;
            game.hits += 1;
            damageEnemy(enemy, b.damage);
            break;
          }
        }
      } else {
        const p = game.player;
        if (p && !p.dead && circleHitsRect(b.x, b.y, b.radius, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size)) {
          b.dead = true;
          hitPlayer();
        }
      }
    }

    for (let i = 0; i < game.bullets.length; i += 1) {
      const a = game.bullets[i];
      if (a.dead) continue;
      for (let j = i + 1; j < game.bullets.length; j += 1) {
        const b = game.bullets[j];
        if (b.dead || a.owner === b.owner) continue;
        if (dist(a.x, a.y, b.x, b.y) < 8) {
          a.dead = true;
          b.dead = true;
          sparkBurst((a.x + b.x) / 2, (a.y + b.y) / 2, '#fff1c2', 8);
          Sound.play('steel');
          break;
        }
      }
    }
  }

  function damageEnemy(enemy, amount) {
    if (!enemy || enemy.dead || enemy.spawning > 0 || enemy.invuln > 0) return;
    enemy.hp -= amount;
    enemy.hitFlash = 0.13;
    if (enemy.hp <= 0) {
      killEnemy(enemy);
    } else {
      sparkBurst(enemy.x, enemy.y, ENEMY_TYPES[enemy.type].light, 6);
      Sound.play('steel');
    }
  }

  function killEnemy(enemy, options = {}) {
    if (!enemy || enemy.dead) return;
    const { drop = true, silent = false } = options;
    enemy.dead = true;
    const cfg = ENEMY_TYPES[enemy.type];
    const points = Math.round(cfg.score * game.diff.scoreMul);
    game.score += points;
    game.kills += 1;
    game.stageKills += 1;

    spawnExplosion(enemy.x, enemy.y, enemy.type === 'heavy' ? 1.45 : 1.05, cfg.light);
    game.texts.push({
      x: enemy.x,
      y: enemy.y - 16,
      text: `+${points}`,
      color: '#ffe1a0',
      life: 0.9,
      maxLife: 0.9,
      vy: -28
    });

    if (!silent) Sound.play('explode');
    if (drop && Math.random() < (enemy.type === 'heavy' ? 0.3 : 0.19)) {
      dropPowerup(enemy.x, enemy.y);
    }
    updateHUD();
  }

  function cleanupEntities() {
    if (game.enemies.some((e) => e.dead)) game.enemies = game.enemies.filter((e) => !e.dead);
    if (game.bullets.some((b) => b.dead)) game.bullets = game.bullets.filter((b) => !b.dead);
    if (game.pickups.some((p) => p.dead)) game.pickups = game.pickups.filter((p) => !p.dead);
  }

  /* ------------------------------------------------------------
     Pickups
     ------------------------------------------------------------ */
  function pickPowerType() {
    const total = POWER_TABLE.reduce((sum, item) => sum + item[1], 0);
    let roll = Math.random() * total;
    for (const [type, weight] of POWER_TABLE) {
      roll -= weight;
      if (roll <= 0) return type;
    }
    return 'rapid';
  }

  function dropPowerup(x, y) {
    const type = pickPowerType();
    game.pickups.push({
      x: clamp(x, 24, W - 24),
      y: clamp(y, 24, H - 24),
      type,
      phase: rand(0, TAU),
      ttl: 14,
      dead: false
    });
  }

  function updatePickups(dt) {
    const p = game.player;
    for (const pickup of game.pickups) {
      if (pickup.dead) continue;
      pickup.ttl -= dt;
      if (pickup.ttl <= 0) {
        pickup.dead = true;
        continue;
      }
      if (p && !p.dead && Math.abs(pickup.x - p.x) < 23 && Math.abs(pickup.y - p.y) < 23) {
        pickup.dead = true;
        applyPowerup(pickup.type, pickup.x, pickup.y);
      }
    }
  }

  function applyPowerup(type, x, y) {
    const p = game.player;
    const data = POWER_TYPES[type];
    game.score += Math.round(50 * game.diff.scoreMul);
    game.effects.push({
      type: 'ring',
      x,
      y,
      r: 4,
      maxR: 38,
      life: 0.45,
      maxLife: 0.45,
      color: data.color
    });

    if (type === 'rapid') {
      p.rapid = Math.min(20, p.rapid + 9);
      showToast(`${data.name} // ${data.en}`, data.color, 1.85);
      Sound.play('pickup');
    } else if (type === 'shield') {
      p.shield = Math.min(20, p.shield + 9);
      showToast(`${data.name} // ${data.en}`, data.color, 1.85);
      Sound.play('shield');
    } else if (type === 'life') {
      game.lives = Math.min(9, game.lives + 1);
      showToast(`${data.name} // ${data.en}`, data.color, 1.85);
      Sound.play('pickup');
    } else if (type === 'fortify') {
      game.baseShield = Math.min(30, game.baseShield + 14);
      showToast(`${data.name} // ${data.en}`, data.color, 1.85);
      Sound.play('shield');
    } else if (type === 'strike') {
      orbitalStrike();
    }

    game.shake = Math.max(game.shake, 2.5);
    updateHUD(true);
  }

  function orbitalStrike() {
    const targets = game.enemies.filter((e) => !e.dead && e.spawning <= 0);
    for (const target of targets) {
      game.effects.push({
        type: 'beam',
        x: target.x,
        y: target.y,
        life: 0.42,
        maxLife: 0.42,
        color: '#ff8d78'
      });
      killEnemy(target, { drop: false, silent: true });
    }

    for (const b of game.bullets) {
      if (!b.dead && b.owner === 'enemy') {
        b.dead = true;
        sparkBurst(b.x, b.y, '#ffd6a0', 3);
      }
    }

    game.shake = 18;
    Sound.play('strike');
    showToast('轨道打击 // ORBITAL STRIKE', '#ff8d78', 2);
    if (targets.length === 0) {
      game.effects.push({
        type: 'ring',
        x: W / 2,
        y: H / 2,
        r: 10,
        maxR: 90,
        life: 0.5,
        maxLife: 0.5,
        color: '#ff8d78'
      });
    }
  }

  /* ------------------------------------------------------------
     Particles, effects, floating text
     ------------------------------------------------------------ */
  function addParticles(x, y, count, options = {}) {
    const {
      color = '#fff1c2',
      speed = 140,
      spread = TAU,
      angle = 0,
      life = 0.5,
      size = 2.4,
      gravity = 0,
      drag = 0.92,
      kind = 'spark'
    } = options;

    for (let i = 0; i < count; i += 1) {
      const a = angle + (Math.random() - 0.5) * spread;
      const v = speed * rand(0.25, 1);
      game.particles.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        life: life * rand(0.65, 1.2),
        maxLife: life,
        size: size * rand(0.65, 1.15),
        color,
        gravity,
        drag,
        kind,
        rot: rand(0, TAU),
        spin: rand(-7, 7)
      });
    }
    if (game.particles.length > 480) {
      game.particles.splice(0, game.particles.length - 480);
    }
  }

  function sparkBurst(x, y, color, count) {
    addParticles(x, y, count, {
      color,
      speed: 145,
      life: 0.38,
      size: 2.2,
      drag: 0.9,
      gravity: 40
    });
  }

  function brickBurst(x, y) {
    addParticles(x, y, 14, {
      color: '#b86a49',
      speed: 130,
      life: 0.65,
      size: 3.4,
      gravity: 240,
      drag: 0.97,
      kind: 'debris'
    });
    addParticles(x, y, 6, {
      color: '#5e3828',
      speed: 60,
      life: 0.45,
      size: 3.8,
      kind: 'smoke',
      drag: 0.94
    });
    game.shake = Math.max(game.shake, 1.6);
  }

  function muzzleFlash(x, y, angle, color) {
    addParticles(x, y, 5, {
      color,
      speed: 180,
      spread: 0.55,
      angle,
      life: 0.16,
      size: 2.3,
      drag: 0.84,
      gravity: 0
    });
    game.effects.push({
      type: 'flash',
      x,
      y,
      life: 0.11,
      maxLife: 0.11,
      color
    });
  }

  function spawnExplosion(x, y, scale, color) {
    addParticles(x, y, Math.round(20 * scale), {
      color: '#ffcf7a',
      speed: 230 * scale,
      life: 0.55,
      size: 3.1 * scale,
      drag: 0.91,
      gravity: 50
    });
    addParticles(x, y, Math.round(12 * scale), {
      color,
      speed: 150 * scale,
      life: 0.5,
      size: 2.4 * scale,
      drag: 0.9,
      gravity: 30
    });
    addParticles(x, y, Math.round(8 * scale), {
      color: '#2b2d2d',
      speed: 55 * scale,
      life: 0.9,
      size: 5 * scale,
      drag: 0.93,
      gravity: -30,
      kind: 'smoke'
    });
    game.effects.push({
      type: 'flash',
      x,
      y,
      life: 0.2,
      maxLife: 0.2,
      color: '#ffe1a0'
    });
    game.effects.push({
      type: 'ring',
      x,
      y,
      r: 6,
      maxR: 44 * scale,
      life: 0.4,
      maxLife: 0.4,
      color: '#ffba69'
    });
    game.shake = Math.max(game.shake, 6 * scale);
  }

  function updateParticles(dt) {
    for (const p of game.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += p.gravity * dt;
      p.vx *= Math.pow(p.drag, dt * 60);
      p.vy *= Math.pow(p.drag, dt * 60);
      p.rot += p.spin * dt;
    }
    game.particles = game.particles.filter((p) => p.life > 0);

    for (const e of game.effects) {
      e.life -= dt;
    }
    game.effects = game.effects.filter((e) => e.life > 0);

    for (const t of game.texts) {
      t.life -= dt;
      t.y += t.vy * dt;
    }
    game.texts = game.texts.filter((t) => t.life > 0);

    game.shake = Math.max(0, game.shake - dt * 27);
  }

  function updateToastAndBanner(dt) {
    if (game.toast) {
      game.toast.t += dt;
      if (game.toast.t >= game.toast.dur) game.toast = null;
    }
    if (game.banner) {
      game.banner.t += dt;
      if (game.banner.t > game.banner.dur + 0.6) game.banner = null;
    }
  }

  /* ------------------------------------------------------------
     Stage flow
     ------------------------------------------------------------ */
  function checkStageClear() {
    if (!game || game.state !== 'playing' || !game.baseAlive) return;
    if (game.toSpawn > 0) return;
    if (game.enemies.some((e) => !e.dead)) return;

    const bonus = Math.round((240 + game.stage * 130) * game.diff.scoreMul);
    game.score += bonus;
    game.clearBonus = bonus;
    game.clearTimer = 4.2;
    game.lastNext = -1;
    game.state = 'clearing';

    if (game.stage >= MAX_STAGE) {
      winGame();
      return;
    }

    ui.clearSub.textContent = `第 ${pad(game.stage)} 关 · ${game.mapName} 已完成`;
    ui.clearBonus.textContent = String(bonus);
    ui.nextCount.textContent = '4';
    Sound.play('clear');
    showOverlay('clear');
    updateHUD(true);
  }

  function updateClearing(dt) {
    game.clearTimer -= dt;
    const sec = Math.max(0, Math.ceil(game.clearTimer));
    if (sec !== game.lastNext) {
      game.lastNext = sec;
      ui.nextCount.textContent = String(sec);
    }
    if (game.clearTimer <= 0) advanceStage();
  }

  function updateDying(dt) {
    game.overTimer -= dt;
    if (game.overTimer <= 0) finalizeGameOver();
  }

  function updatePlaying(dt) {
    game.stageTime += dt;
    game.baseShield = Math.max(0, game.baseShield - dt);

    updatePlayer(dt);
    updateEnemies(dt);
    updateSpawning(dt);
    updateBullets(dt);

    if (game.state !== 'playing') {
      cleanupEntities();
      return;
    }

    updatePickups(dt);
    cleanupEntities();
    checkStageClear();
  }

  function update(dt) {
    if (!game) return;
    game.time += dt;
    pointer.aimTimer = Math.max(0, pointer.aimTimer - dt);
    updateToastAndBanner(dt);

    switch (game.state) {
      case 'menu':
        if (game.player) {
          game.player.hullAngle = -Math.PI / 2;
          game.player.turretAngle = -Math.PI / 2 + Math.sin(game.time * 0.8) * 0.42;
        }
        break;
      case 'playing':
        updatePlaying(dt);
        break;
      case 'dying':
        updateDying(dt);
        break;
      case 'clearing':
        updateClearing(dt);
        break;
      case 'paused':
      case 'gameover':
      case 'victory':
      default:
        break;
    }

    if (game.state !== 'paused') {
      updateParticles(dt);
    }
    updateHUD();
  }

  /* ------------------------------------------------------------
     Rendering — world
     ------------------------------------------------------------ */
  function drawWater(t) {
    const c = ctx;
    for (let row = 0; row < ROWS; row += 1) {
      for (let col = 0; col < COLS; col += 1) {
        if (game.map[row * COLS + col] !== T.WATER) continue;
        const x = col * TILE;
        const y = row * TILE;
        c.save();
        c.beginPath();
        c.rect(x, y, TILE, TILE);
        c.clip();

        const g = c.createLinearGradient(x, y, x, y + TILE);
        g.addColorStop(0, '#0a3a4b');
        g.addColorStop(1, '#062330');
        c.fillStyle = g;
        c.fillRect(x, y, TILE, TILE);

        const phase = t * 1.25 + col * 0.65 + row * 0.85;
        for (let band = 0; band < 3; band += 1) {
          const by = y + 9 + band * 9 + Math.sin(phase + band * 1.6) * 1.8;
          c.beginPath();
          for (let xx = 0; xx <= TILE; xx += 4) {
            const yy = by + Math.sin(phase * 1.4 + xx * 0.24 + band) * 1.3;
            if (xx === 0) c.moveTo(x + xx, yy);
            else c.lineTo(x + xx, yy);
          }
          c.strokeStyle = band === 1 ? 'rgba(111, 204, 222, 0.3)' : 'rgba(67, 151, 176, 0.22)';
          c.lineWidth = band === 1 ? 1.2 : 0.8;
          c.stroke();
        }

        const glint = (Math.sin(phase * 0.7) + 1) * 0.5;
        c.fillStyle = `rgba(177, 235, 242, ${0.04 + glint * 0.05})`;
        c.fillRect(x + 4 + glint * 10, y + 6, 9, 1);
        c.restore();
      }
    }
  }

  function drawGrass(t) {
    const c = ctx;
    for (let row = 0; row < ROWS; row += 1) {
      for (let col = 0; col < COLS; col += 1) {
        if (game.map[row * COLS + col] !== T.GRASS) continue;
        const x = col * TILE;
        const y = row * TILE;
        c.save();
        c.beginPath();
        c.rect(x, y, TILE, TILE);
        c.clip();

        c.fillStyle = 'rgba(20, 72, 43, 0.91)';
        c.fillRect(x, y, TILE, TILE);
        c.fillStyle = 'rgba(9, 42, 25, 0.35)';
        c.fillRect(x, y + 19, TILE, 13);

        for (let i = 0; i < 13; i += 1) {
          const seed = hash2(col * 17 + i, row * 23 + 3);
          const seed2 = hash2(col * 31 + 7, row * 19 + i);
          const bx = x + seed * TILE;
          const by = y + 12 + seed2 * 20;
          const length = 5 + seed2 * 10;
          const sway = Math.sin(t * 1.3 + seed * 8 + row) * 2.2;
          c.strokeStyle = i % 4 === 0
            ? 'rgba(111, 185, 111, 0.68)'
            : i % 3 === 0
              ? 'rgba(74, 146, 87, 0.62)'
              : 'rgba(43, 110, 65, 0.75)';
          c.lineWidth = i % 4 === 0 ? 1.4 : 1;
          c.beginPath();
          c.moveTo(bx, by);
          c.quadraticCurveTo(bx + sway * 0.35, by - length * 0.55, bx + sway, by - length);
          c.stroke();
        }

        c.fillStyle = 'rgba(143, 211, 139, 0.12)';
        c.fillRect(x, y, TILE, 1);
        c.restore();
      }
    }
  }

  function starPath(c, cx, cy, spikes, outer, inner) {
    c.beginPath();
    for (let i = 0; i < spikes * 2; i += 1) {
      const radius = i % 2 === 0 ? outer : inner;
      const angle = -Math.PI / 2 + (i * Math.PI) / spikes;
      const x = cx + Math.cos(angle) * radius;
      const y = cy + Math.sin(angle) * radius;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
  }

  function drawBase(t) {
    const c = ctx;
    const x = BASE_X;
    const y = BASE_Y;
    const cx = BASE_CENTER.x;
    const cy = BASE_CENTER.y;

    if (!game.baseAlive) {
      c.save();
      const scorch = c.createRadialGradient(cx, cy, 2, cx, cy, 46);
      scorch.addColorStop(0, 'rgba(3, 5, 6, 0.94)');
      scorch.addColorStop(0.7, 'rgba(10, 7, 5, 0.6)');
      scorch.addColorStop(1, 'rgba(0, 0, 0, 0)');
      c.fillStyle = scorch;
      c.fillRect(x - 10, y - 10, 84, 84);
      c.fillStyle = '#161716';
      c.fillRect(x + 8, y + 16, 26, 20);
      c.fillStyle = '#39281e';
      c.fillRect(x + 19, y + 27, 22, 16);
      c.fillStyle = '#5b3a28';
      c.fillRect(x + 34, y + 20, 16, 10);
      c.fillStyle = 'rgba(255, 126, 60, ' + (0.22 + Math.sin(t * 4) * 0.08) + ')';
      c.fillRect(x + 26, y + 36, 8, 4);
      c.restore();
      return;
    }

    c.save();
    const pad = c.createLinearGradient(x, y, x + 64, y + 64);
    pad.addColorStop(0, '#2b3a3f');
    pad.addColorStop(1, '#111b20');
    c.fillStyle = pad;
    c.fillRect(x + 2, y + 2, 60, 60);

    c.strokeStyle = 'rgba(145, 176, 180, 0.28)';
    c.lineWidth = 1;
    c.strokeRect(x + 4.5, y + 4.5, 55, 55);
    c.fillStyle = 'rgba(0, 0, 0, 0.22)';
    c.fillRect(x + 7, y + 7, 50, 50);

    const glow = 0.12 + (Math.sin(t * 2.2) + 1) * 0.09;
    const halo = c.createRadialGradient(cx, cy, 2, cx, cy, 34);
    halo.addColorStop(0, `rgba(255, 200, 112, ${glow + 0.15})`);
    halo.addColorStop(0.55, `rgba(240, 179, 91, ${glow})`);
    halo.addColorStop(1, 'rgba(240, 179, 91, 0)');
    c.fillStyle = halo;
    c.fillRect(x, y, 64, 64);

    c.save();
    c.translate(cx, cy);

    c.strokeStyle = 'rgba(240, 179, 91, 0.6)';
    c.fillStyle = 'rgba(240, 179, 91, 0.09)';
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(0, -22);
    c.lineTo(18, -13);
    c.lineTo(15, 8);
    c.lineTo(0, 22);
    c.lineTo(-15, 8);
    c.lineTo(-18, -13);
    c.closePath();
    c.fill();
    c.stroke();

    c.strokeStyle = 'rgba(240, 179, 91, 0.5)';
    c.lineWidth = 1;
    for (let i = 0; i < 3; i += 1) {
      const yy = -6 + i * 5;
      c.beginPath();
      c.moveTo(-17 - i * 3, yy);
      c.lineTo(-8, yy + 2);
      c.moveTo(17 + i * 3, yy);
      c.lineTo(8, yy + 2);
      c.stroke();
    }

    starPath(c, 0, -1, 5, 11, 4.6);
    c.fillStyle = '#f5c370';
    c.shadowColor = 'rgba(255, 203, 112, 0.75)';
    c.shadowBlur = 12;
    c.fill();
    c.shadowBlur = 0;
    c.strokeStyle = 'rgba(71, 47, 20, 0.8)';
    c.lineWidth = 1;
    c.stroke();

    c.fillStyle = 'rgba(255, 240, 199, 0.52)';
    c.font = `600 6px ${FONT_MONO}`;
    c.textAlign = 'center';
    c.fillText('HQ', 0, 18);
    c.restore();

    if (game.baseShield > 0) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.strokeStyle = 'rgba(181, 138, 255, 0.72)';
      c.lineWidth = 1.6;
      c.setLineDash([5, 6]);
      c.lineDashOffset = -t * 24;
      c.beginPath();
      c.arc(cx, cy, 47, 0, TAU);
      c.stroke();
      c.setLineDash([]);
      c.strokeStyle = 'rgba(181, 138, 255, 0.28)';
      c.lineWidth = 0.8;
      c.beginPath();
      c.arc(cx, cy, 51, 0, TAU);
      c.stroke();
      c.fillStyle = 'rgba(181, 138, 255, 0.055)';
      c.beginPath();
      c.arc(cx, cy, 48, 0, TAU);
      c.fill();
      c.restore();
    }

    c.restore();
  }

  function drawSpawnPortals(t) {
    for (const enemy of game.enemies) {
      if (enemy.dead || enemy.spawning <= 0) continue;
      const cfg = ENEMY_TYPES[enemy.type];
      const progress = 1 - enemy.spawning / enemy.spawnTotal;
      const alpha = 1 - progress * 0.3;
      ctx.save();
      ctx.translate(enemy.x, enemy.y);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha;

      const beam = ctx.createLinearGradient(0, -42, 0, 18);
      beam.addColorStop(0, 'rgba(240, 179, 91, 0)');
      beam.addColorStop(0.45, `${cfg.body}66`);
      beam.addColorStop(1, 'rgba(240, 179, 91, 0)');
      ctx.fillStyle = beam;
      ctx.fillRect(-7, -42, 14, 60);

      ctx.strokeStyle = cfg.light;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 5]);
      ctx.lineDashOffset = -t * 36;
      ctx.beginPath();
      ctx.arc(0, 0, 12 + progress * 13, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = alpha * 0.35;
      ctx.fillStyle = cfg.body;
      ctx.beginPath();
      ctx.arc(0, 0, 18 + progress * 9, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPowerIcon(type, x, y, color) {
    const c = ctx;
    c.save();
    c.translate(x, y);
    c.strokeStyle = color;
    c.fillStyle = color;
    c.lineWidth = 1.7;
    c.lineJoin = 'round';
    c.lineCap = 'round';

    if (type === 'bolt') {
      c.beginPath();
      c.moveTo(1, -7);
      c.lineTo(-5, 1);
      c.lineTo(-1, 1);
      c.lineTo(-3, 7);
      c.lineTo(5, -2);
      c.lineTo(1, -2);
      c.closePath();
      c.fill();
    } else if (type === 'shield') {
      c.beginPath();
      c.moveTo(0, -7);
      c.lineTo(6, -4);
      c.lineTo(5, 2);
      c.lineTo(0, 7);
      c.lineTo(-5, 2);
      c.lineTo(-6, -4);
      c.closePath();
      c.stroke();
    } else if (type === 'life') {
      c.beginPath();
      c.moveTo(0, -6);
      c.lineTo(0, 6);
      c.moveTo(-6, 0);
      c.lineTo(6, 0);
      c.stroke();
      c.lineWidth = 2.5;
      c.beginPath();
      c.moveTo(-6, -6);
      c.lineTo(6, -6);
      c.stroke();
    } else if (type === 'base') {
      c.beginPath();
      c.moveTo(-6, 0);
      c.lineTo(0, -6);
      c.lineTo(6, 0);
      c.moveTo(-5, 1);
      c.lineTo(-5, 6);
      c.lineTo(5, 6);
      c.lineTo(5, 1);
      c.stroke();
    } else {
      c.beginPath();
      c.arc(0, 0, 2, 0, TAU);
      c.fill();
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * TAU;
        c.beginPath();
        c.moveTo(Math.cos(a) * 4, Math.sin(a) * 4);
        c.lineTo(Math.cos(a) * 7.5, Math.sin(a) * 7.5);
        c.stroke();
      }
    }
    c.restore();
  }

  function drawPickups(t) {
    for (const pickup of game.pickups) {
      if (pickup.dead) continue;
      const data = POWER_TYPES[pickup.type];
      const bob = Math.sin(t * 3.1 + pickup.phase) * 2.4;
      const blink = pickup.ttl < 3 && Math.sin(t * 15) > 0 ? 0.35 : 1;
      const x = pickup.x;
      const y = pickup.y + bob;

      ctx.save();
      ctx.globalAlpha = blink;
      ctx.translate(x, y);

      const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, 28);
      halo.addColorStop(0, `${data.color}33`);
      halo.addColorStop(1, `${data.color}00`);
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, 28, 0, TAU);
      ctx.fill();

      ctx.rotate(Math.sin(t * 1.2 + pickup.phase) * 0.1);
      ctx.fillStyle = 'rgba(5, 10, 13, 0.9)';
      ctx.strokeStyle = data.color;
      ctx.lineWidth = 1.4;
      ctx.shadowColor = data.color;
      ctx.shadowBlur = 9;
      ctx.beginPath();
      ctx.arc(0, 0, 13.5, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      ctx.setLineDash([2, 4]);
      ctx.lineDashOffset = -t * 18;
      ctx.strokeStyle = `${data.color}99`;
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);

      drawPowerIcon(data.icon, 0, 0, data.color);
      ctx.restore();
    }
  }

  function drawTankTrack(side, trackPhase, dark) {
    const c = ctx;
    const y = side < 0 ? -12 : 6;
    c.fillStyle = '#161d21';
    rr(c, -13.5, y, 27, 6, 2.2);
    c.fill();
    c.strokeStyle = 'rgba(168, 193, 198, 0.12)';
    c.lineWidth = 0.7;
    c.stroke();

    const offset = ((trackPhase % 5) + 5) % 5;
    c.strokeStyle = dark;
    c.lineWidth = 1.2;
    for (let x = -12 + offset; x < 13; x += 5) {
      c.beginPath();
      c.moveTo(x, y + 0.8);
      c.lineTo(x, y + 5.2);
      c.stroke();
    }
  }

  function drawTank(tank, isPlayer, t) {
    const cfg = isPlayer ? null : ENEMY_TYPES[tank.type];
    const body = isPlayer ? '#2f8c67' : cfg.body;
    const dark = isPlayer ? '#133a2d' : cfg.dark;
    const light = isPlayer ? '#b7f6d8' : cfg.light;
    const typeScale = tank.type === 'heavy' ? 1.24 : 1.14;
    let alpha = 1;
    let scale = typeScale;

    if (tank.spawning > 0) {
      const progress = 1 - tank.spawning / tank.spawnTotal;
      alpha = 0.22 + progress * 0.78;
      scale *= 0.72 + progress * 0.28;
    }

    if (tank.invuln > 0 && tank.spawning <= 0) {
      alpha *= 0.65 + 0.35 * Math.abs(Math.sin(t * 16));
    }

    const c = ctx;
    c.save();
    c.globalAlpha = alpha;
    c.translate(tank.x, tank.y);

    if (isPlayer) {
      const underGlow = c.createRadialGradient(0, 2, 2, 0, 2, 24);
      underGlow.addColorStop(0, 'rgba(99, 215, 164, 0.16)');
      underGlow.addColorStop(1, 'rgba(99, 215, 164, 0)');
      c.fillStyle = underGlow;
      c.beginPath();
      c.arc(0, 2, 24, 0, TAU);
      c.fill();
    }

    c.fillStyle = 'rgba(0, 0, 0, 0.42)';
    c.beginPath();
    c.ellipse(2.5, 3.5, 16 * typeScale, 14 * typeScale, 0, 0, TAU);
    c.fill();

    c.save();
    c.scale(scale, scale);

    c.save();
    c.rotate(tank.hullAngle);
    drawTankTrack(-1, tank.trackPhase, dark);
    drawTankTrack(1, tank.trackPhase, dark);

    const hullGrad = c.createLinearGradient(0, -8, 0, 8);
    hullGrad.addColorStop(0, light);
    hullGrad.addColorStop(0.18, body);
    hullGrad.addColorStop(1, dark);
    c.beginPath();
    c.moveTo(-13, -7);
    c.lineTo(7, -8);
    c.lineTo(13, -4);
    c.lineTo(13, 4);
    c.lineTo(7, 8);
    c.lineTo(-13, 7);
    c.closePath();
    c.fillStyle = hullGrad;
    c.fill();
    c.strokeStyle = 'rgba(4, 9, 11, 0.72)';
    c.lineWidth = 1;
    c.stroke();

    c.fillStyle = 'rgba(255, 255, 255, 0.09)';
    rr(c, -9, -5, 15, 3, 1.5);
    c.fill();

    c.fillStyle = 'rgba(0, 0, 0, 0.2)';
    rr(c, -12, 2, 21, 4, 1.5);
    c.fill();

    if (isPlayer) {
      c.fillStyle = 'rgba(226, 255, 242, 0.62)';
      c.beginPath();
      c.moveTo(7, 0);
      c.lineTo(1, -3.5);
      c.lineTo(1, 3.5);
      c.closePath();
      c.fill();
    } else if (tank.type === 'heavy') {
      c.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      c.lineWidth = 1;
      c.strokeRect(-10, -5.5, 18, 11);
    }

    c.restore();

    c.save();
    c.rotate(tank.turretAngle);
    const recoil = tank.recoil * 2.2;
    const barrel = isPlayer ? 21 : cfg.barrel;

    if (!isPlayer && tank.type === 'heavy') {
      c.fillStyle = dark;
      rr(c, -2 - recoil, -4.8, barrel, 3.2, 1);
      c.fill();
      rr(c, -2 - recoil, 1.6, barrel, 3.2, 1);
      c.fill();
      c.fillStyle = 'rgba(255, 255, 255, 0.2)';
      c.fillRect(2 - recoil, -4.2, barrel - 4, 0.8);
      c.fillRect(2 - recoil, 2.2, barrel - 4, 0.8);
    } else {
      c.fillStyle = dark;
      rr(c, -2 - recoil, -2.2, barrel, 4.4, 1.4);
      c.fill();
      c.fillStyle = 'rgba(255, 255, 255, 0.22)';
      c.fillRect(2 - recoil, -1.6, barrel - 5, 0.9);
      c.fillStyle = light;
      c.fillRect(barrel - 4 - recoil, -2.5, 2.5, 5);
    }

    c.fillStyle = dark;
    c.beginPath();
    c.arc(0, 0, 8.4, 0, TAU);
    c.fill();
    c.fillStyle = body;
    c.beginPath();
    c.arc(0, 0, 6.6, 0, TAU);
    c.fill();
    c.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    c.lineWidth = 1;
    c.beginPath();
    c.arc(-1.2, -1.2, 4.2, 0, TAU);
    c.stroke();

    c.fillStyle = light;
    c.beginPath();
    c.arc(2.2, -2.3, 1.25, 0, TAU);
    c.fill();
    c.restore();

    if (!isPlayer && tank.hp < tank.maxHp) {
      const w = 24;
      c.fillStyle = 'rgba(0, 0, 0, 0.65)';
      c.fillRect(-w / 2 - 1, -21, w + 2, 4);
      c.fillStyle = tank.hp / tank.maxHp > 0.5 ? '#7de0b2' : tank.hp / tank.maxHp > 0.25 ? '#f0b35b' : '#ff655a';
      c.fillRect(-w / 2, -20, w * (tank.hp / tank.maxHp), 2);
    }

    if (tank.hitFlash > 0) {
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = `rgba(255, 255, 255, ${tank.hitFlash * 3.5})`;
      c.beginPath();
      c.arc(0, 0, 15, 0, TAU);
      c.fill();
      c.globalCompositeOperation = 'source-over';
    }

    if (isPlayer && tank.shield > 0) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.strokeStyle = 'rgba(115, 215, 232, 0.8)';
      c.lineWidth = 1.4;
      c.setLineDash([3, 5]);
      c.lineDashOffset = -t * 22;
      c.beginPath();
      c.arc(0, 0, 20.5, 0, TAU);
      c.stroke();
      c.setLineDash([]);
      c.fillStyle = 'rgba(115, 215, 232, 0.06)';
      c.beginPath();
      c.arc(0, 0, 20.5, 0, TAU);
      c.fill();
      c.restore();
    }

    c.restore();
    c.restore();
  }

  function drawBullets() {
    const c = ctx;
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const b of game.bullets) {
      if (b.dead) continue;
      c.globalAlpha = 0.35;
      c.strokeStyle = b.glow;
      c.lineWidth = b.radius * 2.2;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(b.px, b.py);
      c.lineTo(b.x, b.y);
      c.stroke();

      c.globalAlpha = 0.95;
      c.shadowColor = b.glow;
      c.shadowBlur = 11;
      c.fillStyle = b.color;
      c.beginPath();
      c.arc(b.x, b.y, b.radius, 0, TAU);
      c.fill();
      c.shadowBlur = 0;

      c.fillStyle = 'rgba(255, 255, 255, 0.92)';
      c.beginPath();
      c.arc(b.x, b.y, b.radius * 0.38, 0, TAU);
      c.fill();
    }
    c.restore();
  }

  function drawParticles() {
    const c = ctx;
    for (const p of game.particles) {
      const a = clamp(p.life / p.maxLife, 0, 1);
      if (p.kind === 'smoke') {
        c.save();
        c.globalAlpha = a * 0.25;
        c.fillStyle = p.color;
        c.beginPath();
        c.arc(p.x, p.y, p.size * (1.8 - a * 0.7), 0, TAU);
        c.fill();
        c.restore();
      } else if (p.kind === 'debris') {
        c.save();
        c.globalAlpha = a;
        c.translate(p.x, p.y);
        c.rotate(p.rot);
        c.fillStyle = p.color;
        c.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.72);
        c.restore();
      } else {
        c.save();
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = a;
        c.fillStyle = p.color;
        c.shadowColor = p.color;
        c.shadowBlur = 5;
        c.beginPath();
        c.arc(p.x, p.y, p.size * (0.45 + a * 0.55), 0, TAU);
        c.fill();
        c.restore();
      }
    }
  }

  function drawEffects() {
    const c = ctx;
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const e of game.effects) {
      const progress = 1 - e.life / e.maxLife;
      if (e.type === 'ring') {
        c.globalAlpha = (1 - progress) * 0.8;
        c.strokeStyle = e.color;
        c.lineWidth = 2 * (1 - progress) + 0.6;
        c.beginPath();
        c.arc(e.x, e.y, lerp(e.r, e.maxR, 1 - Math.pow(1 - progress, 2)), 0, TAU);
        c.stroke();
      } else if (e.type === 'flash') {
        c.globalAlpha = (1 - progress) * 0.7;
        const g = c.createRadialGradient(e.x, e.y, 1, e.x, e.y, 34);
        g.addColorStop(0, e.color);
        g.addColorStop(0.35, `${e.color}88`);
        g.addColorStop(1, `${e.color}00`);
        c.fillStyle = g;
        c.beginPath();
        c.arc(e.x, e.y, 34, 0, TAU);
        c.fill();
      } else if (e.type === 'beam') {
        c.globalAlpha = (1 - progress) * 0.85;
        const g = c.createLinearGradient(0, e.y - 180, 0, e.y);
        g.addColorStop(0, 'rgba(255, 141, 120, 0)');
        g.addColorStop(0.7, 'rgba(255, 141, 120, 0.62)');
        g.addColorStop(1, 'rgba(255, 238, 200, 0.95)');
        c.fillStyle = g;
        c.fillRect(e.x - 4, e.y - 180, 8, 180);
        c.fillStyle = 'rgba(255, 255, 255, 0.85)';
        c.fillRect(e.x - 1, e.y - 180, 2, 180);
      }
    }
    c.restore();
  }

  function drawTexts() {
    const c = ctx;
    c.save();
    c.textAlign = 'center';
    c.font = `700 12px ${FONT_MONO}`;
    for (const t of game.texts) {
      c.globalAlpha = clamp(t.life / t.maxLife, 0, 1);
      c.fillStyle = t.color;
      c.shadowColor = 'rgba(0, 0, 0, 0.8)';
      c.shadowBlur = 4;
      c.fillText(t.text, t.x, t.y);
    }
    c.restore();
  }

  /* ------------------------------------------------------------
     Rendering — overlays on the battlefield
     ------------------------------------------------------------ */
  function drawVignette() {
    const c = ctx;
    const vignette = c.createRadialGradient(W / 2, H / 2, H * 0.28, W / 2, H / 2, H * 0.75);
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(1, 'rgba(0, 0, 0, 0.42)');
    c.fillStyle = vignette;
    c.fillRect(0, 0, W, H);

    const top = c.createLinearGradient(0, 0, 0, 58);
    top.addColorStop(0, 'rgba(2, 6, 9, 0.34)');
    top.addColorStop(1, 'rgba(2, 6, 9, 0)');
    c.fillStyle = top;
    c.fillRect(0, 0, W, 58);
  }

  function drawBanner() {
    if (!game.banner) return;
    const { t, dur, title, sub } = game.banner;
    if (t > dur) return;
    const fadeIn = clamp(t / 0.3, 0, 1);
    const fadeOut = clamp((dur - t) / 0.45, 0, 1);
    const alpha = Math.min(fadeIn, fadeOut);
    if (alpha <= 0) return;

    const c = ctx;
    const width = 428;
    const x = (W - width) / 2;
    const y = 48;
    c.save();
    c.globalAlpha = alpha;
    c.fillStyle = 'rgba(4, 9, 13, 0.82)';
    c.fillRect(x, y, width, 57);
    c.strokeStyle = 'rgba(240, 179, 91, 0.55)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(x + 22, y + 0.5);
    c.lineTo(x + width - 22, y + 0.5);
    c.moveTo(x + 22, y + 56.5);
    c.lineTo(x + width - 22, y + 56.5);
    c.stroke();

    c.fillStyle = '#f0b35b';
    c.font = `600 9px ${FONT_MONO}`;
    c.textAlign = 'center';
    c.letterSpacing = '0.22em';
    c.fillText(title, W / 2, y + 20);
    c.fillStyle = '#edf3f4';
    c.font = `800 16px ${FONT_UI}`;
    c.fillText(sub, W / 2, y + 41);
    c.restore();
  }

  function drawToast() {
    if (!game.toast) return;
    const { t, dur, text, color } = game.toast;
    const alpha = Math.min(clamp(t / 0.16, 0, 1), clamp((dur - t) / 0.35, 0, 1));
    if (alpha <= 0) return;
    const c = ctx;
    c.save();
    c.globalAlpha = alpha;
    c.font = `600 11px ${FONT_MONO}`;
    const width = Math.min(c.measureText(text).width + 40, W - 60);
    const x = (W - width) / 2;
    const y = 116;
    c.fillStyle = 'rgba(4, 9, 13, 0.82)';
    rr(c, x, y, width, 30, 3);
    c.fill();
    c.strokeStyle = `${color}aa`;
    c.lineWidth = 1;
    c.stroke();
    c.fillStyle = color;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, W / 2, y + 15);
    c.restore();
  }

  function drawCrosshair(t) {
    if (!game || game.state !== 'playing' || !game.player || game.player.dead) return;
    const c = ctx;
    const p = game.player;
    const autoTarget = p.autoTarget;

    if (pointer.inside) {
      const color = p.rapid > 0 ? '#73d7e8' : '#f0b35b';
      const x = pointer.x;
      const y = pointer.y;
      c.save();
      c.translate(x, y);
      c.globalAlpha = 0.9;
      c.strokeStyle = color;
      c.lineWidth = 1.2;
      c.beginPath();
      c.arc(0, 0, 7 + Math.sin(t * 4) * 0.8, 0, TAU);
      c.stroke();
      c.globalAlpha = 0.55;
      c.beginPath();
      c.moveTo(-14, 0); c.lineTo(-9, 0);
      c.moveTo(14, 0); c.lineTo(9, 0);
      c.moveTo(0, -14); c.lineTo(0, -9);
      c.moveTo(0, 14); c.lineTo(0, 9);
      c.stroke();
      c.globalAlpha = 0.9;
      c.fillStyle = color;
      c.beginPath();
      c.arc(0, 0, 1.4, 0, TAU);
      c.fill();
      c.restore();
    }

    if (autoTarget && !autoTarget.dead && isTouchCoarse()) {
      const size = 19;
      c.save();
      c.translate(autoTarget.x, autoTarget.y);
      c.rotate(t * 0.9);
      c.strokeStyle = 'rgba(255, 186, 105, 0.8)';
      c.lineWidth = 1.2;
      c.setLineDash([5, 5]);
      c.beginPath();
      c.arc(0, 0, size, 0, TAU);
      c.stroke();
      c.setLineDash([]);
      for (let i = 0; i < 4; i += 1) {
        c.rotate(Math.PI / 2);
        c.beginPath();
        c.moveTo(size + 2, 0);
        c.lineTo(size + 6, 0);
        c.stroke();
      }
      c.restore();
    }
  }

  function drawWorld(t) {
    if (!game.map) return;
    ctx.drawImage(terrainCanvas, 0, 0, W, H);
    drawWater(t);
    drawBase(t);
    drawSpawnPortals(t);

    for (const enemy of game.enemies) {
      if (!enemy.dead) drawTank(enemy, false, t);
    }
    if (game.player && !game.player.dead) drawTank(game.player, true, t);

    drawBullets();
    drawGrass(t);
    drawPickups(t);
    drawParticles();
    drawEffects();
    drawTexts();
  }

  function render() {
    if (!game) return;
    const shake = game.shake;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#071015';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    if (shake > 0.15) {
      ctx.translate(rand(-1, 1) * shake * 0.45, rand(-1, 1) * shake * 0.45);
    }
    drawWorld(game.time);
    ctx.restore();

    drawVignette();
    drawBanner();
    drawToast();
    drawCrosshair(game.time);
  }

  /* ------------------------------------------------------------
     Main loop & boot
     ------------------------------------------------------------ */
  const STEP = 1 / 60;
  let lastTime = performance.now();
  let accumulator = 0;

  function frame(now) {
    const elapsed = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    accumulator += elapsed;
    let steps = 0;
    while (accumulator >= STEP && steps < 4) {
      update(STEP);
      accumulator -= STEP;
      steps += 1;
    }
    if (steps === 4) accumulator = 0;
    render();
    requestAnimationFrame(frame);
  }

  initMenu();
  updateSoundUI();
  requestAnimationFrame(frame);

  /* A tiny read-only handle for curious tinkerers and local smoke tests. */
  window.SteelFront = {
    start: (diff) => startGame(diff),
    state: () => game,
    pause: togglePause,
    mute: (value) => {
      Sound.setMuted(Boolean(value));
      updateSoundUI();
    }
  };
})();
