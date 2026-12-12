// Ember Atlas — an original lantern-lit maze game.
//
// You are the cartographer of a garden that redraws itself every night.
// Cross each maze, gather its three star-seeds to unchain the gate, and
// escape before the ink sentries snuff your lantern. The atlas panel on the
// right fills in as you walk: every tile you have seen is inked onto the map,
// so the way back is always the map you made.
//
// Controls: arrow keys / WASD to walk, click any tile to pathfind there,
// P pause, R restart the maze, M mute, Enter to begin / continue.
import { makeRng, hash2 } from './random.js';
import { generateMaze, isFloor, findPath, pickLandmarks, farthestTile, floorTiles, DIRS } from './maze.js';
import { sfx, ensureAudio, toggleMute, isMuted } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const W = 1280, H = 720;

const params = new URLSearchParams(location.search);
const baseSeed = Number(params.get('seed')) || Math.floor(Math.random() * 1e9);
const shot = params.get('shot'); // start | play | gate | end — screenshot states

const LEVELS = [
  { name: 'The First Hedge', w: 25, h: 17, sentries: 2, sentrySpeed: 2.1 },
  { name: 'Inkwood Crossing', w: 29, h: 19, sentries: 3, sentrySpeed: 2.5 },
  { name: 'The Atlas Deep', w: 33, h: 21, sentries: 4, sentrySpeed: 2.9 },
];

const state = {
  mode: 'title', // title | play | pause | levelclear | win | lose
  levelIndex: 0,
  grid: [], explored: [], trail: new Set(),
  player: { x: 1, y: 1, px: 1, py: 1, dir: { x: 1, y: 0 }, invuln: 0 },
  exit: { x: 1, y: 1 }, seeds: [], sentries: [],
  path: [], held: [], hover: null,
  hearts: 3, steps: 0, totalSteps: 0, time: 0, totalTime: 0,
  score: 0, message: '', messageUntil: 0, shake: 0, particles: [],
  startedAt: 0, finalStats: null,
};

function announce(text) { statusEl.textContent = text; }
function say(text, seconds = 2.6) {
  state.message = text;
  state.messageUntil = performance.now() / 1000 + seconds;
}
function fmtTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
function seedsLeft() { return state.seeds.filter((s) => !s.taken).length; }
function exploredPct() {
  const floors = floorTiles(state.grid).length || 1;
  let seen = 0;
  for (const row of state.explored) for (const cell of row) if (cell) seen++;
  return Math.min(100, Math.round((seen / floors) * 100));
}

function loadLevel(index, keepRun = true) {
  const level = LEVELS[index];
  const rng = makeRng(baseSeed + index * 7919);
  state.levelIndex = index;
  state.grid = generateMaze(level.w, level.h, rng);
  const start = { x: 1, y: 1 };
  state.exit = farthestTile(state.grid, start);
  state.seeds = pickLandmarks(state.grid, start, state.exit, 3, rng)
    .map((t) => ({ ...t, taken: false }));
  state.explored = state.grid.map((row) => row.map(() => false));
  state.trail = new Set([`${start.x},${start.y}`]);
  state.player = { x: start.x, y: start.y, px: start.x, py: start.y, dir: { x: 1, y: 0 }, invuln: 0 };
  state.path = [];
  state.steps = 0;
  state.time = 0;
  if (!keepRun) { state.hearts = 3; state.score = 0; state.totalSteps = 0; state.totalTime = 0; }
  // Sentries start far from the entrance and wander the ink paths.
  const spots = pickLandmarks(state.grid, start, state.exit, level.sentries + 3, rng)
    .filter((t) => !state.seeds.some((s) => s.x === t.x && s.y === t.y))
    .slice(0, level.sentries);
  state.sentries = spots.map((t) => ({
    x: t.x, y: t.y, px: t.x, py: t.y, path: [], wait: rng() * 1.5, speed: level.sentrySpeed * (0.9 + rng() * 0.25),
  }));
  reveal(start.x, start.y, 3);
  announce(`${level.name}. Gather three star-seeds, then reach the gate.`);
}

function reveal(cx, cy, radius) {
  for (let y = cy - radius; y <= cy + radius; y++) {
    for (let x = cx - radius; x <= cx + radius; x++) {
      if (y < 0 || x < 0 || y >= state.grid.length || x >= state.grid[0].length) continue;
      if (Math.hypot(x - cx, y - cy) <= radius + 0.4 && state.grid[y][x] === 0) state.explored[y][x] = true;
    }
  }
}

function startRun() {
  ensureAudio();
  loadLevel(0, false);
  state.mode = 'play';
  say('Gather the three star-seeds ✦ then find the gate');
  sfx.level();
}

// ---- movement -------------------------------------------------------------
function tryStep(dir) {
  const p = state.player;
  p.dir = dir;
  const nx = p.x + dir.x, ny = p.y + dir.y;
  if (!isFloor(state.grid, nx, ny)) { sfx.bump(); return false; }
  p.x = nx; p.y = ny;
  state.steps++; state.totalSteps++;
  state.trail.add(`${nx},${ny}`);
  reveal(nx, ny, 3);
  sfx.step();
  onEnterTile(nx, ny);
  return true;
}

function burst(x, y, color, n = 16) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 0.6 + Math.random() * 2.2;
    state.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.6, life: 0.7 + Math.random() * 0.5, color });
  }
}

function onEnterTile(x, y) {
  const seed = state.seeds.find((s) => !s.taken && s.x === x && s.y === y);
  if (seed) {
    seed.taken = true;
    const got = 3 - seedsLeft();
    state.score += 250;
    burst(x, y, '#ffd76a', 22);
    if (seedsLeft() === 0) { say('The gate is unchained — escape! ✦'); sfx.unlock(); burst(state.exit.x, state.exit.y, '#7ef0c9', 30); }
    else { say(`Star-seed ${got} of 3 — ${seedsLeft()} to go`); sfx.seed(got); }
    announce(state.message);
  }
  if (x === state.exit.x && y === state.exit.y) {
    if (seedsLeft() > 0) {
      say(`The gate is chained. ${seedsLeft()} star-seed${seedsLeft() > 1 ? 's' : ''} still glow in the dark.`);
      sfx.locked();
    } else {
      finishLevel();
    }
  }
}

function finishLevel() {
  const timeBonus = Math.max(0, 600 - Math.floor(state.time) * 2);
  const mapBonus = exploredPct() * 2;
  state.score += 500 + timeBonus + mapBonus;
  burst(state.exit.x, state.exit.y, '#ffd76a', 42);
  if (state.levelIndex >= LEVELS.length - 1) {
    state.mode = 'win';
    state.finalStats = {
      time: state.totalTime, steps: state.totalSteps, score: state.score,
      stars: state.totalTime < 300 ? 3 : state.totalTime < 540 ? 2 : 1,
    };
    sfx.win();
    announce(`You escaped the Atlas Deep in ${fmtTime(state.totalTime)} with score ${state.score}.`);
  } else {
    state.mode = 'levelclear';
    sfx.level();
    announce(`${LEVELS[state.levelIndex].name} mapped. Press Enter for the next maze.`);
  }
}

function hurt() {
  const p = state.player;
  if (p.invuln > 0 || state.mode !== 'play') return;
  state.hearts--;
  state.shake = 0.45;
  burst(p.x, p.y, '#ff7a8a', 24);
  sfx.hurt();
  if (state.hearts <= 0) {
    state.mode = 'lose';
    sfx.lose();
    announce('Your lantern went out. Press Enter to try again.');
    return;
  }
  say(`A sentry snuffed your lantern! ${state.hearts} ${state.hearts === 1 ? 'flame' : 'flames'} left — back to the entrance.`);
  p.x = 1; p.y = 1; p.px = 1; p.py = 1; p.invuln = 2.5;
  state.path = [];
  reveal(1, 1, 3);
}

// ---- update ---------------------------------------------------------------
let lastTs = 0;
function update(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000 || 0);
  lastTs = ts;
  const now = ts / 1000;
  if (state.mode === 'play') {
    state.time += dt; state.totalTime += dt;
    const p = state.player;
    p.invuln = Math.max(0, p.invuln - dt);
    // Smooth glide toward the logical tile, then take the next step.
    // Holding Shift hurries the cartographer — handy on a mapped way back,
    // risky near a sentry, since your lantern still has to pass it.
    const speed = state.hurry ? 12.5 : 8.5;
    const dx = p.x - p.px, dy = p.y - p.py;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.001) {
      const move = Math.min(dist, speed * dt);
      p.px += (dx / dist) * move; p.py += (dy / dist) * move;
    } else {
      p.px = p.x; p.py = p.y;
      const heldDir = state.held[state.held.length - 1];
      if (heldDir) { state.path = []; tryStep(heldDir); }
      else if (state.path.length) {
        const next = state.path[0];
        if (tryStep({ x: next.x - p.x, y: next.y - p.y })) state.path.shift();
        else state.path = [];
      }
    }
    updateSentries(dt);
  }
  state.shake = Math.max(0, state.shake - dt);
  state.particles = state.particles.filter((pt) => (pt.life -= dt) > 0);
  for (const pt of state.particles) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 2.2 * dt; }
  draw(now);
  requestAnimationFrame(update);
}

function updateSentries(dt) {
  const rngTiles = floorTiles(state.grid);
  for (const s of state.sentries) {
    const dx = s.x - s.px, dy = s.y - s.py;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.001) {
      const move = Math.min(dist, s.speed * dt);
      s.px += (dx / dist) * move; s.py += (dy / dist) * move;
    } else if (s.path.length) {
      const next = s.path.shift();
      s.x = next.x; s.y = next.y;
    } else if ((s.wait -= dt) <= 0) {
      // Wander, but drift toward the cartographer when close — pressure, not pursuit.
      const p = state.player;
      const near = Math.abs(p.x - s.x) + Math.abs(p.y - s.y) <= 7;
      const target = near && Math.random() < 0.55
        ? { x: p.x, y: p.y }
        : rngTiles[Math.floor(Math.random() * rngTiles.length)];
      s.path = findPath(state.grid, { x: s.x, y: s.y }, target) || [];
      s.wait = 0.4 + Math.random();
    }
    if (Math.hypot(s.px - state.player.px, s.py - state.player.py) < 0.55) hurt();
  }
}

// ---- layout ---------------------------------------------------------------
const BOARD = { x: 36, y: 92, w: 832, h: 592 };
function tileSize() {
  return Math.min(BOARD.w / state.grid[0].length, BOARD.h / state.grid.length);
}
function boardOrigin() {
  const t = tileSize();
  return {
    t,
    ox: BOARD.x + (BOARD.w - t * state.grid[0].length) / 2,
    oy: BOARD.y + (BOARD.h - t * state.grid.length) / 2,
  };
}
function tileCenter(x, y) {
  const { t, ox, oy } = boardOrigin();
  return { cx: ox + (x + 0.5) * t, cy: oy + (y + 0.5) * t, t };
}

// ---- drawing --------------------------------------------------------------
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function draw(now) {
  // Night-garden backdrop with a soft vignette and drifting spores.
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#101527'); bg.addColorStop(0.6, '#0b0e1a'); bg.addColorStop(1, '#070912');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 70; i++) {
    const sx = hash2(i, 7, baseSeed) * W;
    const sy = (hash2(i, 13, baseSeed) * H + now * (4 + hash2(i, 3) * 7)) % H;
    ctx.fillStyle = `rgba(255,214,140,${0.1 + 0.14 * Math.sin(now * 1.6 + i)})`;
    ctx.beginPath(); ctx.arc(sx, sy, 1.4, 0, Math.PI * 2); ctx.fill();
  }

  ctx.save();
  if (state.shake > 0) ctx.translate((Math.random() - 0.5) * 10 * state.shake, (Math.random() - 0.5) * 8 * state.shake);
  drawHeader(now);
  drawBoard(now);
  drawPanel(now);
  ctx.restore();

  if (state.mode === 'title') drawTitle(now);
  else if (state.mode === 'pause') drawOverlay('Paused', 'The garden holds its breath.', 'P or Enter — resume');
  else if (state.mode === 'levelclear') drawLevelClear(now);
  else if (state.mode === 'win') drawWin(now);
  else if (state.mode === 'lose') drawOverlay('The lantern went out', `You mapped ${exploredPct()}% of ${LEVELS[state.levelIndex].name} in ${fmtTime(state.time)}.`, 'Enter — light it again');
}

function drawHeader(now) {
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffd76a';
  ctx.font = '700 34px Georgia, "Times New Roman", serif';
  ctx.fillText('✦ Ember Atlas', 36, 42);
  ctx.fillStyle = '#aeb8d8';
  ctx.font = '16px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(`${LEVELS[state.levelIndex].name}  ·  Maze ${state.levelIndex + 1} of ${LEVELS.length}`, 300, 44);
  // Timed and counted, always on screen.
  const stats = [
    ['⏱ TIME', fmtTime(state.time)],
    ['👣 STEPS', String(state.steps)],
    ['✦ SEEDS', `${3 - seedsLeft()} / 3`],
    ['★ SCORE', String(state.score)],
  ];
  stats.forEach(([label, value], i) => {
    const x = 700 + i * 142;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    roundRect(x, 16, 130, 52, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(255,215,106,0.25)'; ctx.stroke();
    ctx.fillStyle = '#8fa0c8'; ctx.font = '700 11px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(label, x + 14, 32);
    ctx.fillStyle = '#fff3d6'; ctx.font = '700 22px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(value, x + 14, 54);
  });
  // Lantern flames = hearts.
  for (let i = 0; i < 3; i++) {
    const x = 52 + i * 34, y = 72;
    const lit = i < state.hearts;
    const flicker = lit ? Math.sin(now * 9 + i * 2) * 1.6 : 0;
    ctx.fillStyle = lit ? '#ffb84d' : 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.moveTo(x, y - 11 + flicker);
    ctx.quadraticCurveTo(x + 8, y + 2, x, y + 9);
    ctx.quadraticCurveTo(x - 8, y + 2, x, y - 11 + flicker);
    ctx.fill();
    if (lit) { ctx.fillStyle = '#fff0c0'; ctx.beginPath(); ctx.arc(x, y + 3, 3.2, 0, Math.PI * 2); ctx.fill(); }
  }
  if (state.message && now < state.messageUntil) {
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(10,13,26,0.82)';
    const w = ctx.measureText(state.message).width + 90;
    roundRect(452 - w / 2, 66, w, 34, 17); ctx.fill();
    ctx.strokeStyle = 'rgba(255,215,106,0.4)'; ctx.stroke();
    ctx.fillStyle = '#ffe9b0'; ctx.font = '600 16px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(state.message, 452, 84);
    ctx.textAlign = 'left';
  }
}

function drawBoard(now) {
  const { t, ox, oy } = boardOrigin();
  const gw = state.grid[0].length, gh = state.grid.length;
  // Parchment board frame.
  ctx.fillStyle = '#141a2e';
  roundRect(ox - 12, oy - 12, gw * t + 24, gh * t + 24, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(255,215,106,0.35)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.lineWidth = 1;

  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const px = ox + x * t, py = oy + y * t;
      if (state.grid[y][x] === 1) {
        // Ink-hedge wall: layered greens/blues with per-tile variation and moss.
        const v = hash2(x, y, baseSeed + state.levelIndex);
        const grad = ctx.createLinearGradient(px, py, px, py + t);
        grad.addColorStop(0, v > 0.5 ? '#2c4a63' : '#27455e');
        grad.addColorStop(1, '#16283d');
        ctx.fillStyle = grad;
        roundRect(px + 0.7, py + 0.7, t - 1.4, t - 1.4, Math.min(6, t * 0.24)); ctx.fill();
        ctx.fillStyle = 'rgba(140,220,190,0.20)';
        ctx.beginPath(); ctx.arc(px + t * (0.25 + v * 0.5), py + t * 0.3, t * 0.09, 0, Math.PI * 2); ctx.fill();
        if (v > 0.78) { // a tiny night flower on some hedges
          ctx.fillStyle = '#ff9ecb';
          ctx.beginPath(); ctx.arc(px + t * 0.7, py + t * 0.68, t * 0.1, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#fff3d6';
          ctx.beginPath(); ctx.arc(px + t * 0.7, py + t * 0.68, t * 0.045, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        const seen = state.explored[y][x];
        const checker = (x + y) % 2 === 0;
        ctx.fillStyle = seen ? (checker ? '#2a2f4a' : '#252a44') : (checker ? '#1a1f36' : '#171c30');
        ctx.fillRect(px, py, t, t);
        if (state.trail.has(`${x},${y}`)) {
          ctx.fillStyle = 'rgba(255,215,106,0.35)';
          ctx.beginPath(); ctx.arc(px + t / 2, py + t / 2, Math.max(1.6, t * 0.07), 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  }

  // Click-path preview.
  if (state.path.length) {
    ctx.strokeStyle = 'rgba(126,240,201,0.75)'; ctx.lineWidth = Math.max(2, t * 0.12);
    ctx.setLineDash([t * 0.28, t * 0.2]); ctx.lineDashOffset = -now * 26;
    ctx.beginPath();
    const start = tileCenter(state.player.px, state.player.py);
    ctx.moveTo(start.cx, start.cy);
    for (const step of state.path) { const c = tileCenter(step.x, step.y); ctx.lineTo(c.cx, c.cy); }
    ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1;
  }
  if (state.hover && isFloor(state.grid, state.hover.x, state.hover.y)) {
    const c = tileCenter(state.hover.x, state.hover.y);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2;
    roundRect(c.cx - t / 2 + 2, c.cy - t / 2 + 2, t - 4, t - 4, 6); ctx.stroke(); ctx.lineWidth = 1;
  }

  drawGate(now);
  for (const seed of state.seeds) if (!seed.taken) drawSeed(seed, now);
  for (const s of state.sentries) drawSentry(s, now);
  drawPlayer(now);

  // Lantern glow over everything.
  const pc = tileCenter(state.player.px, state.player.py);
  const glow = ctx.createRadialGradient(pc.cx, pc.cy, t * 0.4, pc.cx, pc.cy, t * 5.2);
  glow.addColorStop(0, 'rgba(255,190,90,0.30)');
  glow.addColorStop(0.55, 'rgba(255,170,80,0.10)');
  glow.addColorStop(1, 'rgba(255,170,80,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(ox - 12, oy - 12, gw * t + 24, gh * t + 24);

  for (const pt of state.particles) {
    const c = tileCenter(pt.x, pt.y);
    ctx.globalAlpha = Math.max(0, Math.min(1, pt.life));
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(c.cx, c.cy, 3.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawGate(now) {
  const { cx, cy, t } = tileCenter(state.exit.x, state.exit.y);
  const open = seedsLeft() === 0;
  const pulse = 1 + Math.sin(now * 3.2) * 0.06;
  ctx.save(); ctx.translate(cx, cy); ctx.scale(pulse, pulse);
  // Arch.
  ctx.strokeStyle = open ? '#7ef0c9' : '#8a93b8'; ctx.lineWidth = Math.max(3, t * 0.16);
  ctx.beginPath(); ctx.arc(0, t * 0.18, t * 0.36, Math.PI, 0); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-t * 0.36, t * 0.18); ctx.lineTo(-t * 0.36, t * 0.46);
  ctx.moveTo(t * 0.36, t * 0.18); ctx.lineTo(t * 0.36, t * 0.46);
  ctx.stroke(); ctx.lineWidth = 1;
  if (open) {
    const portal = ctx.createRadialGradient(0, 0, 2, 0, 0, t * 0.42);
    portal.addColorStop(0, 'rgba(255,243,214,0.95)');
    portal.addColorStop(0.55, 'rgba(126,240,201,0.65)');
    portal.addColorStop(1, 'rgba(126,240,201,0)');
    ctx.fillStyle = portal;
    ctx.beginPath(); ctx.arc(0, t * 0.08, t * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0b3d2e'; ctx.font = `700 ${Math.round(t * 0.5)}px Georgia, serif`;
    ctx.textAlign = 'center'; ctx.fillText('➜', 0, t * 0.12);
  } else {
    // Chains across a locked gate, with the seed count still owed.
    ctx.strokeStyle = '#c8cede'; ctx.lineWidth = Math.max(2, t * 0.09);
    ctx.beginPath();
    ctx.moveTo(-t * 0.36, -t * 0.05); ctx.lineTo(t * 0.36, t * 0.3);
    ctx.moveTo(t * 0.36, -t * 0.05); ctx.lineTo(-t * 0.36, t * 0.3);
    ctx.stroke(); ctx.lineWidth = 1;
    ctx.fillStyle = '#ffd76a';
    ctx.beginPath(); ctx.arc(0, t * 0.13, t * 0.17, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3a2a05'; ctx.font = `700 ${Math.round(t * 0.3)}px "Segoe UI", sans-serif`;
    ctx.textAlign = 'center'; ctx.fillText(String(seedsLeft()), 0, t * 0.15);
  }
  ctx.restore();
  ctx.fillStyle = open ? '#7ef0c9' : '#aeb8d8';
  ctx.font = '700 11px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(open ? 'EXIT — GO!' : 'LOCKED GATE', cx, cy - t * 0.62);
  ctx.textAlign = 'left';
}

function drawSeed(seed, now) {
  const { cx, cy, t } = tileCenter(seed.x, seed.y);
  const bob = Math.sin(now * 2.6 + seed.x) * t * 0.07;
  const halo = ctx.createRadialGradient(cx, cy + bob, 1, cx, cy + bob, t * 0.85);
  halo.addColorStop(0, 'rgba(255,215,106,0.55)'); halo.addColorStop(1, 'rgba(255,215,106,0)');
  ctx.fillStyle = halo;
  ctx.beginPath(); ctx.arc(cx, cy + bob, t * 0.85, 0, Math.PI * 2); ctx.fill();
  ctx.save(); ctx.translate(cx, cy + bob); ctx.rotate(now * 1.4 + seed.x);
  ctx.fillStyle = '#ffd76a';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? t * 0.34 : t * 0.15;
    const a = (i / 8) * Math.PI * 2;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#fff7dd';
  ctx.beginPath(); ctx.arc(cx, cy + bob, t * 0.1, 0, Math.PI * 2); ctx.fill();
}

function drawSentry(s, now) {
  const { cx, cy, t } = tileCenter(s.px, s.py);
  const wob = Math.sin(now * 5 + s.x * 2) * t * 0.05;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(cx, cy + t * 0.34, t * 0.3, t * 0.1, 0, 0, Math.PI * 2); ctx.fill();
  const body = ctx.createRadialGradient(cx - t * 0.1, cy - t * 0.15 + wob, 2, cx, cy + wob, t * 0.46);
  body.addColorStop(0, '#5b4a8a'); body.addColorStop(1, '#241b45');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(cx - t * 0.34, cy + t * 0.36);
  ctx.quadraticCurveTo(cx - t * 0.4, cy - t * 0.34 + wob, cx, cy - t * 0.42 + wob);
  ctx.quadraticCurveTo(cx + t * 0.4, cy - t * 0.34 + wob, cx + t * 0.34, cy + t * 0.36);
  for (let i = 0; i < 4; i++) {
    const x = cx + t * 0.34 - (i + 0.5) * t * 0.17;
    ctx.quadraticCurveTo(x, cy + t * (0.2 + 0.1 * Math.sin(now * 7 + i)), x - t * 0.085, cy + t * 0.36);
  }
  ctx.closePath(); ctx.fill();
  // Two ember eyes that track the cartographer.
  const look = Math.atan2(state.player.py - s.py, state.player.px - s.px);
  for (const side of [-1, 1]) {
    const ex = cx + side * t * 0.14 + Math.cos(look) * t * 0.05;
    const ey = cy - t * 0.08 + wob + Math.sin(look) * t * 0.04;
    ctx.fillStyle = '#ff7a8a';
    ctx.beginPath(); ctx.arc(ex, ey, t * 0.075, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(ex + 1, ey - 1, t * 0.025, 0, Math.PI * 2); ctx.fill();
  }
}

function drawPlayer(now) {
  const p = state.player;
  const { cx, cy, t } = tileCenter(p.px, p.py);
  const moving = Math.hypot(p.x - p.px, p.y - p.py) > 0.02;
  const bob = moving ? Math.abs(Math.sin(now * 14)) * t * 0.06 : Math.sin(now * 2.4) * t * 0.03;
  if (p.invuln > 0 && Math.floor(now * 10) % 2 === 0) ctx.globalAlpha = 0.45;
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath(); ctx.ellipse(cx, cy + t * 0.38, t * 0.3, t * 0.1, 0, 0, Math.PI * 2); ctx.fill();
  // Cloak.
  const cloak = ctx.createLinearGradient(cx, cy - t * 0.5, cx, cy + t * 0.42);
  cloak.addColorStop(0, '#e86a4e'); cloak.addColorStop(1, '#b23c2a');
  ctx.fillStyle = cloak;
  ctx.beginPath();
  ctx.moveTo(cx, cy - t * 0.52 - bob);
  ctx.quadraticCurveTo(cx + t * 0.38, cy - t * 0.1 - bob, cx + t * 0.3, cy + t * 0.4);
  ctx.quadraticCurveTo(cx, cy + t * 0.28, cx - t * 0.3, cy + t * 0.4);
  ctx.quadraticCurveTo(cx - t * 0.38, cy - t * 0.1 - bob, cx, cy - t * 0.52 - bob);
  ctx.fill();
  // Hood and face.
  ctx.fillStyle = '#f2c49b';
  ctx.beginPath(); ctx.arc(cx, cy - t * 0.26 - bob, t * 0.2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8a2f20'; ctx.lineWidth = Math.max(2, t * 0.1);
  ctx.beginPath(); ctx.arc(cx, cy - t * 0.28 - bob, t * 0.24, Math.PI * 0.95, Math.PI * 2.05); ctx.stroke();
  ctx.lineWidth = 1;
  ctx.fillStyle = '#2b1a12';
  const lookX = p.dir.x * t * 0.05, lookY = p.dir.y * t * 0.04;
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.arc(cx + side * t * 0.08 + lookX, cy - t * 0.26 - bob + lookY, t * 0.032, 0, Math.PI * 2); ctx.fill();
  }
  // The lantern, held toward the way you face.
  const lx = cx + (p.dir.x || 0.7) * t * 0.42, ly = cy + t * 0.08 - bob + p.dir.y * t * 0.18;
  ctx.strokeStyle = '#6b4a1f'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(cx + p.dir.x * t * 0.18, cy - bob); ctx.lineTo(lx, ly - t * 0.16); ctx.stroke();
  ctx.lineWidth = 1;
  ctx.fillStyle = '#3a2a10';
  roundRect(lx - t * 0.13, ly - t * 0.18, t * 0.26, t * 0.36, 4); ctx.fill();
  const flame = ctx.createRadialGradient(lx, ly, 1, lx, ly, t * 0.2);
  flame.addColorStop(0, '#fff7dd'); flame.addColorStop(0.5, '#ffd76a'); flame.addColorStop(1, 'rgba(255,150,50,0.15)');
  ctx.fillStyle = flame;
  roundRect(lx - t * 0.09, ly - t * 0.13, t * 0.18, t * 0.26, 4); ctx.fill();
  ctx.globalAlpha = 1;
}

function drawPanel(now) {
  const x = 896, w = 348;
  ctx.fillStyle = 'rgba(18,23,42,0.92)';
  roundRect(x, 92, w, 592, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(255,215,106,0.3)'; ctx.stroke();

  ctx.fillStyle = '#ffd76a'; ctx.font = '700 20px Georgia, serif'; ctx.textAlign = 'left';
  ctx.fillText('🗺  Your Atlas', x + 22, 126);
  ctx.fillStyle = '#aeb8d8'; ctx.font = '13px "Segoe UI", sans-serif';
  ctx.fillText('The map inks itself as you walk.', x + 22, 150);

  // Minimap: only explored floor is inked; the gate and seeds appear once seen.
  const gw = state.grid[0].length, gh = state.grid.length;
  const mt = Math.min((w - 44) / gw, 238 / gh);
  const mx = x + (w - mt * gw) / 2, my = 166;
  ctx.fillStyle = '#0d1122';
  roundRect(mx - 8, my - 8, mt * gw + 16, mt * gh + 16, 10); ctx.fill();
  for (let yy = 0; yy < gh; yy++) {
    for (let xx = 0; xx < gw; xx++) {
      if (state.grid[yy][xx] === 1) {
        // Hedge outlines are sketched faintly so the maze shape reads.
        ctx.fillStyle = 'rgba(70,110,140,0.5)';
        ctx.fillRect(mx + xx * mt, my + yy * mt, mt - 0.5, mt - 0.5);
      } else if (state.explored[yy][xx]) {
        ctx.fillStyle = state.trail.has(`${xx},${yy}`) ? '#c9a44e' : '#e8dcc0';
        ctx.fillRect(mx + xx * mt, my + yy * mt, mt - 0.5, mt - 0.5);
      }
    }
  }
  for (const seed of state.seeds) {
    if (!seed.taken && state.explored[seed.y][seed.x]) {
      ctx.fillStyle = '#ffb703';
      ctx.beginPath(); ctx.arc(mx + (seed.x + 0.5) * mt, my + (seed.y + 0.5) * mt, Math.max(3, mt * 0.42), 0, Math.PI * 2); ctx.fill();
    }
  }
  if (state.explored[state.exit.y][state.exit.x] || seedsLeft() === 0) {
    ctx.fillStyle = seedsLeft() === 0 ? '#2ee6a8' : '#ff7a8a';
    const ex = mx + (state.exit.x + 0.5) * mt, ey = my + (state.exit.y + 0.5) * mt;
    ctx.beginPath();
    ctx.moveTo(ex, ey - mt * 0.7); ctx.lineTo(ex + mt * 0.55, ey + mt * 0.45); ctx.lineTo(ex - mt * 0.55, ey + mt * 0.45);
    ctx.closePath(); ctx.fill();
  }
  const pxx = mx + (state.player.px + 0.5) * mt, pyy = my + (state.player.py + 0.5) * mt;
  ctx.fillStyle = '#e86a4e';
  ctx.beginPath(); ctx.arc(pxx, pyy, Math.max(4, mt * 0.55), 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#fff3d6'; ctx.lineWidth = 2; ctx.stroke(); ctx.lineWidth = 1;

  const pct = exploredPct();
  const barY = my + mt * gh + 30;
  ctx.fillStyle = '#aeb8d8'; ctx.font = '700 12px "Segoe UI", sans-serif';
  ctx.fillText(`MAPPED  ${pct}%`, x + 22, barY);
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  roundRect(x + 22, barY + 10, w - 44, 12, 6); ctx.fill();
  ctx.fillStyle = '#7ef0c9';
  if (pct > 0) { roundRect(x + 22, barY + 10, (w - 44) * pct / 100, 12, 6); ctx.fill(); }

  const questY = barY + 52;
  ctx.fillStyle = '#ffd76a'; ctx.font = '700 16px Georgia, serif';
  ctx.fillText('Tonight’s chart', x + 22, questY);
  ctx.font = '15px "Segoe UI", sans-serif';
  const quests = [
    [`Gather star-seeds  ${3 - seedsLeft()} / 3`, seedsLeft() === 0],
    ['Reach the unchained gate', false],
    [`Keep your lantern lit  ${'🔥'.repeat(state.hearts)}`, state.hearts === 3],
  ];
  quests.forEach(([text, done], i) => {
    ctx.fillStyle = done ? '#7ef0c9' : '#dbe2f5';
    ctx.fillText(`${done ? '☑' : '☐'}  ${text}`, x + 22, questY + 28 + i * 26);
  });

  const helpY = questY + 122;
  ctx.fillStyle = '#8fa0c8'; ctx.font = '13.5px "Segoe UI", sans-serif';
  [
    '← ↑ ↓ → / WASD — walk',
    'Click a tile — walk there (path preview)',
    'P pause · R restart maze · M ' + (isMuted() ? 'unmute' : 'mute'),
    'Sentries drift toward your light.',
    'Loops in the hedge are your escape.',
  ].forEach((line, i) => ctx.fillText(line, x + 22, helpY + i * 22));
}

function drawOverlay(title, sub, action) {
  ctx.fillStyle = 'rgba(5,7,14,0.68)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd76a'; ctx.font = '700 52px Georgia, serif';
  ctx.fillText(title, W / 2, 300);
  ctx.fillStyle = '#dbe2f5'; ctx.font = '20px "Segoe UI", sans-serif';
  ctx.fillText(sub, W / 2, 350);
  ctx.fillStyle = '#7ef0c9'; ctx.font = '700 19px "Segoe UI", sans-serif';
  ctx.fillText(action, W / 2, 410);
  ctx.textAlign = 'left';
}

function drawTitle(now) {
  ctx.fillStyle = 'rgba(5,7,14,0.58)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd76a'; ctx.font = '700 84px Georgia, serif';
  ctx.fillText('✦ Ember Atlas', W / 2, 196);
  ctx.fillStyle = '#ffe9b0'; ctx.font = 'italic 23px Georgia, serif';
  ctx.fillText('The garden redraws itself every night. Chart it before dawn.', W / 2, 244);
  ctx.fillStyle = 'rgba(13,17,34,0.88)';
  roundRect(W / 2 - 330, 282, 660, 196, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(255,215,106,0.45)'; ctx.stroke();
  ctx.fillStyle = '#eef1ff'; ctx.font = '19px "Segoe UI", sans-serif';
  [
    '✦  Gather 3 star-seeds to unchain the gate',
    '🗺  Your atlas inks in every tile you explore',
    '👁  Ink sentries drift toward your lantern — keep it lit',
    '⏱  Three mazes, timed and counted, fastest chart wins',
  ].forEach((line, i) => ctx.fillText(line, W / 2, 326 + i * 38));
  const pulse = 0.75 + Math.sin(now * 3.4) * 0.25;
  ctx.globalAlpha = pulse;
  ctx.fillStyle = '#7ef0c9'; ctx.font = '700 26px "Segoe UI", sans-serif';
  ctx.fillText('Press Enter or click to light the lantern', W / 2, 548);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#aeb8d8'; ctx.font = '15px "Segoe UI", sans-serif';
  ctx.fillText('Arrow keys / WASD to walk · click a tile to pathfind · P pause · R restart · M mute', W / 2, 592);
  ctx.textAlign = 'left';
}

function drawLevelClear(now) {
  drawOverlay(
    `${LEVELS[state.levelIndex].name} — charted!`,
    `Time ${fmtTime(state.time)} · Steps ${state.steps} · Mapped ${exploredPct()}% · Score ${state.score}`,
    `Enter — enter ${LEVELS[state.levelIndex + 1].name}`,
  );
}

function drawWin(now) {
  const f = state.finalStats || { time: state.totalTime, steps: state.totalSteps, score: state.score, stars: 1 };
  ctx.fillStyle = 'rgba(5,7,14,0.62)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd76a'; ctx.font = '700 64px Georgia, serif';
  ctx.fillText('✦ Dawn — the atlas is complete', W / 2, 210);
  ctx.font = '52px "Segoe UI", sans-serif';
  ctx.fillText('★'.repeat(f.stars) + '☆'.repeat(3 - f.stars), W / 2, 282);
  ctx.fillStyle = 'rgba(13,17,34,0.9)';
  roundRect(W / 2 - 300, 322, 600, 176, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(255,215,106,0.45)'; ctx.stroke();
  ctx.fillStyle = '#eef1ff'; ctx.font = '22px "Segoe UI", sans-serif';
  ctx.fillText(`Total time   ${fmtTime(f.time)}`, W / 2, 366);
  ctx.fillText(`Total steps   ${f.steps}`, W / 2, 406);
  ctx.fillText(`Final score   ${f.score}`, W / 2, 446);
  ctx.fillStyle = '#7ef0c9'; ctx.font = '700 22px "Segoe UI", sans-serif';
  ctx.fillText('Enter — chart a new garden', W / 2, 556);
  ctx.textAlign = 'left';
}

// ---- input ----------------------------------------------------------------
const KEY_DIRS = {
  ArrowRight: { x: 1, y: 0 }, KeyD: { x: 1, y: 0 },
  ArrowLeft: { x: -1, y: 0 }, KeyA: { x: -1, y: 0 },
  ArrowDown: { x: 0, y: 1 }, KeyS: { x: 0, y: 1 },
  ArrowUp: { x: 0, y: -1 }, KeyW: { x: 0, y: -1 },
};

window.addEventListener('keydown', (event) => {
  if (KEY_DIRS[event.code]) {
    event.preventDefault();
    ensureAudio();
    if (state.mode === 'title') startRun();
    const dir = KEY_DIRS[event.code];
    if (!state.held.some((d) => d.x === dir.x && d.y === dir.y)) state.held.push(dir);
    return;
  }
  if (event.code === 'Enter' || event.code === 'Space') {
    event.preventDefault();
    ensureAudio(); sfx.click();
    if (state.mode === 'title' || state.mode === 'win' || state.mode === 'lose') startRun();
    else if (state.mode === 'levelclear') { loadLevel(state.levelIndex + 1); state.mode = 'play'; say(LEVELS[state.levelIndex].name); }
    else if (state.mode === 'pause') state.mode = 'play';
  } else if (event.code === 'KeyP' || event.code === 'Escape') {
    if (state.mode === 'play') state.mode = 'pause';
    else if (state.mode === 'pause') state.mode = 'play';
  } else if (event.code === 'KeyR' && (state.mode === 'play' || state.mode === 'pause')) {
    const score = state.score, hearts = state.hearts;
    loadLevel(state.levelIndex);
    state.score = score; state.hearts = hearts;
    state.mode = 'play';
    say('The hedge regrows — chart it again');
  } else if (event.code === 'KeyM') {
    say(toggleMute() ? 'Sound off' : 'Sound on', 1.4);
  }
});
window.addEventListener('keyup', (event) => {
  const dir = KEY_DIRS[event.code];
  if (dir) state.held = state.held.filter((d) => !(d.x === dir.x && d.y === dir.y));
  if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') state.hurry = false;
});
window.addEventListener('keydown', (event) => {
  if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') state.hurry = true;
});
// A hidden tab should not let the sentries hunt an absent cartographer:
// pause the run, and clear held keys so nobody walks into a wall on return.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.mode === 'play') {
    state.mode = 'pause';
    state.held = [];
    state.hurry = false;
  }
});

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (W / rect.width),
    y: (event.clientY - rect.top) * (H / rect.height),
  };
}
function tileAt(point) {
  const { t, ox, oy } = boardOrigin();
  return { x: Math.floor((point.x - ox) / t), y: Math.floor((point.y - oy) / t) };
}
canvas.addEventListener('pointermove', (event) => { state.hover = tileAt(canvasPoint(event)); });
canvas.addEventListener('pointerdown', (event) => {
  ensureAudio();
  if (state.mode === 'title' || state.mode === 'win' || state.mode === 'lose') { startRun(); return; }
  if (state.mode === 'levelclear') { loadLevel(state.levelIndex + 1); state.mode = 'play'; return; }
  if (state.mode !== 'play') return;
  const tile = tileAt(canvasPoint(event));
  const path = findPath(state.grid, { x: state.player.x, y: state.player.y }, tile);
  if (path && path.length) { state.path = path; sfx.click(); }
  else if (isFloor(state.grid, tile.x, tile.y)) say('Already there — pick a farther tile', 1.6);
});

// ---- screenshot states ------------------------------------------------------
// Real renders of this same code, staged so the cover shots show the title,
// mid-maze exploration with the atlas filling in, the unchained gate, and dawn.
function stageShot(name) {
  if (name === 'start') {
    loadLevel(0, false);
    state.mode = 'title';
    return;
  }
  if (name === 'play') {
    loadLevel(1, false);
    state.mode = 'play';
    state.score = 740; state.time = 83; state.totalTime = 83; state.hearts = 3;
    // Walk the true shortest route toward the second seed, inking the atlas.
    const target = state.seeds[1];
    const route = findPath(state.grid, { x: 1, y: 1 }, target) || [];
    const walked = route.slice(0, Math.max(6, Math.floor(route.length * 0.62)));
    for (const step of walked) {
      state.trail.add(`${step.x},${step.y}`);
      reveal(step.x, step.y, 3);
    }
    const here = walked[walked.length - 1] || { x: 1, y: 1 };
    state.player.x = here.x; state.player.y = here.y;
    state.player.px = here.x; state.player.py = here.y;
    state.steps = walked.length + 14; state.totalSteps = state.steps;
    state.seeds[0].taken = true;
    reveal(state.seeds[2].x, state.seeds[2].y, 1);
    state.path = route.slice(walked.length, walked.length + 7);
    say('Star-seed 1 of 3 — the atlas fills as you walk', 999);
    return;
  }
  if (name === 'gate') {
    loadLevel(2, false);
    state.mode = 'play';
    state.score = 2180; state.time = 141; state.totalTime = 342; state.hearts = 2;
    state.seeds.forEach((s) => { s.taken = true; });
    const route = findPath(state.grid, { x: 1, y: 1 }, state.exit) || [];
    const walked = route.slice(0, Math.max(6, route.length - 4));
    for (const step of walked) { state.trail.add(`${step.x},${step.y}`); reveal(step.x, step.y, 3); }
    const here = walked[walked.length - 1] || { x: 1, y: 1 };
    state.player.x = here.x; state.player.y = here.y;
    state.player.px = here.x; state.player.py = here.y;
    state.steps = walked.length + 22; state.totalSteps = state.steps;
    state.path = route.slice(walked.length);
    reveal(state.exit.x, state.exit.y, 3);
    say('The gate is unchained — escape! ✦', 999);
    return;
  }
  if (name === 'end') {
    loadLevel(2, false);
    state.mode = 'win';
    state.score = 3420; state.time = 128; state.totalTime = 286; state.steps = 164; state.totalSteps = 431;
    state.seeds.forEach((s) => { s.taken = true; });
    const route = findPath(state.grid, { x: 1, y: 1 }, state.exit) || [];
    for (const step of route) { state.trail.add(`${step.x},${step.y}`); reveal(step.x, step.y, 3); }
    state.player.x = state.exit.x; state.player.y = state.exit.y;
    state.player.px = state.exit.x; state.player.py = state.exit.y;
    state.finalStats = { time: 286, steps: 431, score: 3420, stars: 3 };
  }
}

if (shot) stageShot(shot);
else loadLevel(0, false);
requestAnimationFrame(update);
