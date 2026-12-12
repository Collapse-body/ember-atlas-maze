// Maze generation and pathfinding for Ember Atlas.
// A recursive-backtracker carve makes the perfect maze, then a few walls are
// knocked through so the map has loops to escape a sentry through — a maze
// with only dead ends is a corridor, a maze with loops is a place.
import { shuffle } from './random.js';

export const DIRS = [
  { x: 1, y: 0, name: 'right' },
  { x: -1, y: 0, name: 'left' },
  { x: 0, y: 1, name: 'down' },
  { x: 0, y: -1, name: 'up' },
];

// grid[y][x] is 1 for wall, 0 for floor. Width and height are odd.
export function generateMaze(width, height, rng, loopChance = 0.09) {
  const grid = Array.from({ length: height }, () => Array(width).fill(1));
  const stack = [{ x: 1, y: 1 }];
  grid[1][1] = 0;
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const options = DIRS
      .map((d) => ({ x: cur.x + d.x * 2, y: cur.y + d.y * 2, wx: cur.x + d.x, wy: cur.y + d.y }))
      .filter((n) => n.x > 0 && n.y > 0 && n.x < width - 1 && n.y < height - 1 && grid[n.y][n.x] === 1);
    if (!options.length) { stack.pop(); continue; }
    const next = options[Math.floor(rng() * options.length)];
    grid[next.wy][next.wx] = 0;
    grid[next.y][next.x] = 0;
    stack.push({ x: next.x, y: next.y });
  }
  // Knock loops: remove an interior wall that joins two floors.
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (grid[y][x] !== 1) continue;
      const joins = (grid[y][x - 1] === 0 && grid[y][x + 1] === 0) ||
                    (grid[y - 1][x] === 0 && grid[y + 1][x] === 0);
      if (joins && rng() < loopChance) grid[y][x] = 0;
    }
  }
  return grid;
}

export function isFloor(grid, x, y) {
  return y >= 0 && y < grid.length && x >= 0 && x < grid[0].length && grid[y][x] === 0;
}

export function floorTiles(grid) {
  const tiles = [];
  for (let y = 0; y < grid.length; y++)
    for (let x = 0; x < grid[0].length; x++)
      if (grid[y][x] === 0) tiles.push({ x, y });
  return tiles;
}

// Breadth-first distances from a tile; -1 where unreachable.
export function distances(grid, from) {
  const h = grid.length, w = grid[0].length;
  const dist = Array.from({ length: h }, () => Array(w).fill(-1));
  const queue = [from];
  dist[from.y][from.x] = 0;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    for (const d of DIRS) {
      const nx = cur.x + d.x, ny = cur.y + d.y;
      if (isFloor(grid, nx, ny) && dist[ny][nx] === -1) {
        dist[ny][nx] = dist[cur.y][cur.x] + 1;
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return dist;
}

// Shortest path as a list of tiles after `from`, ending at `to` (or null).
export function findPath(grid, from, to) {
  if (!isFloor(grid, to.x, to.y)) return null;
  const h = grid.length, w = grid[0].length;
  const prev = new Map();
  const seen = new Set([from.y * w + from.x]);
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (cur.x === to.x && cur.y === to.y) {
      const path = [];
      let node = cur;
      while (!(node.x === from.x && node.y === from.y)) {
        path.unshift({ x: node.x, y: node.y });
        node = prev.get(node.y * w + node.x);
      }
      return path;
    }
    for (const d of DIRS) {
      const nx = cur.x + d.x, ny = cur.y + d.y;
      const key = ny * w + nx;
      if (isFloor(grid, nx, ny) && !seen.has(key)) {
        seen.add(key);
        prev.set(key, cur);
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return null;
}

// Pick spread-out landmark tiles: far from the start and from each other,
// preferring dead ends and far corners so seeds are worth finding.
export function pickLandmarks(grid, start, exit, count, rng) {
  const dist = distances(grid, start);
  const candidates = floorTiles(grid).filter((t) =>
    dist[t.y][t.x] >= 8 &&
    !(t.x === exit.x && t.y === exit.y) &&
    Math.abs(t.x - exit.x) + Math.abs(t.y - exit.y) > 3);
  shuffle(candidates, rng);
  candidates.sort((a, b) => dist[b.y][b.x] - dist[a.y][a.x]);
  const picked = [];
  for (const tile of candidates) {
    if (picked.length >= count) break;
    if (picked.every((p) => Math.abs(p.x - tile.x) + Math.abs(p.y - tile.y) >= 7)) picked.push(tile);
  }
  // Relax the spacing if the maze is too small to satisfy it.
  for (const tile of candidates) {
    if (picked.length >= count) break;
    if (!picked.includes(tile)) picked.push(tile);
  }
  return picked;
}

// The exit is the floor tile farthest from the start by walking distance,
// so escaping always means crossing the maze you just mapped.
export function farthestTile(grid, start) {
  const dist = distances(grid, start);
  let best = start, bestDist = -1;
  for (const tile of floorTiles(grid)) {
    if (dist[tile.y][tile.x] > bestDist) { bestDist = dist[tile.y][tile.x]; best = tile; }
  }
  return best;
}
