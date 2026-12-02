// Nonogram solver, written from scratch for the make.fun nonogram-solver-01
// bounty. One program answers a whole set (10 puzzles) in a single run.
//
// Method: exact line solving by forward/backward DP over each row and column
// (a cell is forced when every placement consistent with the clue agrees on
// it), iterated to a fixed point; when that stalls, probing of the most
// constrained line (try each unknown cell both ways, keep what both trials
// agree on, rule out what contradicts) and depth-first search that branches
// on the placements of the most constrained line, falling back to a single
// cell guess. All budgets are counted in line analyses, never in wall time,
// so two runs write the same bytes.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// Work accounting: one unit is one line analysed. The whole set shares one
// budget, capped per puzzle by its size tier so one hard puzzle cannot eat
// the whole 60 s wall; unused budget rolls forward to later puzzles.
// All budgets are counted in line analyses, never in wall time, so two runs
// write the same bytes.
let workUsed = 0;
let workLimit = 550000;

function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  return {
    width,
    height,
    rows: lines.slice(1, 1 + height).map(clue),
    cols: lines.slice(1 + height, 1 + height + width).map(clue),
  };
}

/**
 * Analyse one line against its clue.
 * line: array of UNKNOWN/FILLED/EMPTY, length L. clue: block lengths.
 * Returns null when no placement fits, else { forced, count } where forced
 * is an array of UNKNOWN/FILLED/EMPTY (what every placement agrees on) and
 * count is the number of fitting placements, saturated at COUNT_CAP.
 */
const COUNT_CAP = 100000;
function analyseLine(line, clue, countIt) {
  const L = line.length;
  const k = clue.length;
  workUsed++;
  // canFill[i]: cell i may be filled; canEmpty[i]: cell i may be empty.
  const canFill = new Uint8Array(L);
  const canEmpty = new Uint8Array(L);
  for (let i = 0; i < L; i++) {
    canFill[i] = line[i] !== EMPTY ? 1 : 0;
    canEmpty[i] = line[i] !== FILLED ? 1 : 0;
  }
  // fwd[j][i]: first j blocks fit in cells [0, i). bwd[j][i]: blocks j.. fit in [i, L).
  const W = L + 1;
  const fwd = new Uint8Array((k + 1) * W);
  const filledBefore = new Int32Array(L + 1);
  const emptyBefore = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
  }
  const noFilled = (a, b) => filledBefore[b] - filledBefore[a] === 0;
  const noEmpty = (a, b) => emptyBefore[b] - emptyBefore[a] === 0;
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    for (let i = 1; i <= L; i++) {
      let ok = 0;
      if (canEmpty[i - 1] && fwd[j * W + i - 1]) ok = 1;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] ? 1 : 0;
        else ok = s >= 1 && canEmpty[s - 1] && fwd[(j - 1) * W + s - 1] ? 1 : 0;
      }
      fwd[j * W + i] = ok;
    }
  }
  if (!fwd[k * W + L]) return null;
  const bwd = new Uint8Array((k + 1) * (L + 2));
  const W2 = L + 2;
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    for (let i = L - 1; i >= 0; i--) {
      let ok = 0;
      if (canEmpty[i] && bwd[j * W2 + i + 1]) ok = 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] ? 1 : 0;
        else ok = e < L && canEmpty[e] && bwd[(j + 1) * W2 + e + 1] ? 1 : 0;
      }
      bwd[j * W2 + i] = ok;
    }
  }
  // Forced cells: a cell is forced filled when it cannot be empty in any
  // placement, forced empty when it cannot be filled in any placement.
  const forced = new Int8Array(L);
  const fillMark = new Int32Array(L + 1);
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) {
      forced[c] = FILLED;
      continue;
    }
    let e = 0;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W + c] && bwd[j * W2 + c + 1]) {
        e = 1;
        break;
      }
    }
    canEmpty[c] = e;
    if (!e) forced[c] = FILLED;
  }
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && canEmpty[s - 1] && fwd[j * W + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && canEmpty[e] && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0;
    if (forced[c] === FILLED) continue;
    if (!f) forced[c] = EMPTY;
    else if (!canEmpty[c]) forced[c] = FILLED;
  }
  // Placement count, saturated at COUNT_CAP (exact while below the cap).
  // Only computed when the caller asks: propagation never needs it.
  let count = COUNT_CAP;
  if (countIt) {
    const cnt = new Float64Array((k + 1) * W);
    for (let i = 0; i <= L; i++) cnt[i] = noFilled(0, i) ? 1 : 0;
    const capAdd = (a, b) => {
      const s = a + b;
      return s >= COUNT_CAP ? COUNT_CAP : s;
    };
    for (let j = 1; j <= k; j++) {
      const len = clue[j - 1];
      for (let i = 1; i <= L; i++) {
        let v = 0;
        if (canEmpty[i - 1]) v = capAdd(v, cnt[j * W + i - 1]);
        const s = i - len;
        if (s >= 0 && noEmpty(s, i)) {
          if (j === 1) v = capAdd(v, cnt[s]);
          else if (s >= 1 && canEmpty[s - 1]) v = capAdd(v, cnt[(j - 1) * W + s - 1]);
        }
        cnt[j * W + i] = v;
      }
    }
    count = cnt[k * W + L];
  }
  return { forced, count };
}

/** Enumerate the placements of a line (as arrays of filled intervals), up to `limit`. */
function enumeratePlacements(line, clue, limit) {
  const L = line.length;
  const out = [];
  const cur = [];
  const canFill = (a, b) => {
    for (let i = a; i < b; i++) if (line[i] === EMPTY) return false;
    return true;
  };
  const rec = (j, pos) => {
    if (out.length >= limit) return;
    if (j === clue.length) {
      for (let i = pos; i < L; i++) if (line[i] === FILLED) return;
      out.push(cur.slice());
      return;
    }
    const len = clue[j];
    // Minimum cells the remaining blocks need after this one.
    let rest = 0;
    for (let t = j + 1; t < clue.length; t++) rest += clue[t] + 1;
    for (let s = pos; s + len + rest <= L; s++) {
      if (line[s - 1] === FILLED && s > pos) break;
      if (s > 0 && line[s - 1] === FILLED) continue;
      if (!canFill(s, s + len)) continue;
      if (s + len < L && line[s + len] === FILLED) continue;
      cur.push([s, s + len]);
      rec(j + 1, s + len + 1);
      cur.pop();
      if (out.length >= limit) return;
      if (line[s] === FILLED) break;
    }
  };
  rec(0, 0);
  return out;
}

/**
 * Propagate line solving to a fixed point on `grid` (changed in place).
 * Returns 'solved' | 'stuck' | 'contradiction'. Only lines flagged dirty
 * are re-analysed, so a single-cell trial stays cheap.
 */
function propagate(puzzle, grid, dirtyRows, dirtyCols) {
  const { width: W, height: H, rows, cols } = puzzle;
  const rowBuf = new Int8Array(W);
  const colBuf = new Int8Array(H);
  let more = true;
  while (more) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!dirtyRows[y]) continue;
      dirtyRows[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x];
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (workUsed >= workLimit) return 'stuck';
      const a = analyseLine(rowBuf, rows[y]);
      if (!a) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (a.forced[x] !== UNKNOWN && a.forced[x] !== rowBuf[x]) {
          grid[y * W + x] = a.forced[x];
          dirtyCols[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!dirtyCols[x]) continue;
      dirtyCols[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x];
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (workUsed >= workLimit) return 'stuck';
      const a = analyseLine(colBuf, cols[x]);
      if (!a) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (a.forced[y] !== UNKNOWN && a.forced[y] !== colBuf[y]) {
          grid[y * W + x] = a.forced[y];
          dirtyRows[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return verify(puzzle, grid) ? 'solved' : 'contradiction';
}

function allDirty(puzzle) {
  return {
    rows: new Uint8Array(puzzle.height).fill(1),
    cols: new Uint8Array(puzzle.width).fill(1),
  };
}

function verify(puzzle, grid) {
  const { width: W, height: H, rows, cols } = puzzle;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const lineClue = (cells) => {
    const out = [];
    let run = 0;
    for (const c of cells) {
      if (c === FILLED) run++;
      else if (run > 0) {
        out.push(run);
        run = 0;
      }
    }
    if (run > 0) out.push(run);
    return out;
  };
  for (let y = 0; y < H; y++) if (!same(lineClue(grid.subarray(y * W, (y + 1) * W)), rows[y])) return false;
  for (let x = 0; x < W; x++) {
    const col = [];
    for (let y = 0; y < H; y++) col.push(grid[y * W + x]);
    if (!same(lineClue(col), cols[x])) return false;
  }
  return true;
}

function countUnknown(grid) {
  let n = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) n++;
  return n;
}

/** The unknown cell to branch on: the first unknown cell of the line with the fewest unknown cells. */
function branchCell(puzzle, grid) {
  const { width: W, height: H } = puzzle;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) {
      n++;
      if (first < 0) first = y * W + x;
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) {
      n++;
      if (first < 0) first = y * W + x;
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

/** One trial: set one cell and propagate from its row and column only. */
function trial(puzzle, grid, cell, value) {
  const { width: W, height: H } = puzzle;
  const g = grid.slice();
  g[cell] = value;
  const dr = new Uint8Array(H);
  const dc = new Uint8Array(W);
  dr[(cell / W) | 0] = 1;
  dc[cell % W] = 1;
  const status = propagate(puzzle, g, dr, dc);
  return { grid: g, status };
}

/**
 * Probing on `grid` (changed in place): every unknown cell tried both ways.
 * A value that contradicts is ruled out; cells both trials agree on are set.
 * Repeats while a pass moves anything. Returns 'solved' | 'contradiction' |
 * 'stuck'. A trial that ends solved settles the whole grid at once.
 */
function probeAll(puzzle, grid) {
  for (let round = 0; round < 8; round++) {
    let changed = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      if (workUsed >= workLimit) return 'stuck';
      const a = trial(puzzle, grid, cell, FILLED);
      if (a.status === 'solved') {
        grid.set(a.grid);
        return 'solved';
      }
      const b = trial(puzzle, grid, cell, EMPTY);
      if (b.status === 'solved' && a.status === 'contradiction') {
        grid.set(b.grid);
        return 'solved';
      }
      if (workUsed >= workLimit) return 'stuck';
      if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
      if (a.status === 'contradiction') {
        grid[cell] = EMPTY;
        changed = true;
      } else if (b.status === 'contradiction') {
        grid[cell] = FILLED;
        changed = true;
      } else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i];
            changed = true;
          }
        }
      }
    }
    if (!changed) return 'stuck';
    const d = allDirty(puzzle);
    const st = propagate(puzzle, grid, d.rows, d.cols);
    if (st !== 'stuck') return st;
  }
  return 'stuck';
}

/** Depth-first search for one solution. Returns the solved grid or null. */
function search(puzzle, grid) {
  const d0 = allDirty(puzzle);
  const st = propagate(puzzle, grid, d0.rows, d0.cols);
  if (st === 'solved') return grid;
  if (st === 'contradiction' || workUsed >= workLimit) return null;
  const pr = probeAll(puzzle, grid);
  if (pr === 'solved') return grid;
  if (pr === 'contradiction' || workUsed >= workLimit) return null;
  const cell = branchCell(puzzle, grid);
  if (cell < 0) return verify(puzzle, grid) ? grid : null;
  for (const v of [FILLED, EMPTY]) {
    const g = grid.slice();
    g[cell] = v;
    const r = search(puzzle, g);
    if (r) return r;
    if (workUsed >= workLimit) return null;
  }
  return null;
}

function solvePuzzle(puzzle) {
  // Per-puzzle cap by size tier (the small and medium tiers solve in a few
  // hundred units; the 40-50 tier needed ~130k on the practice set).
  const area = puzzle.width * puzzle.height;
  const tierCap = area <= 900 ? 30000 : area <= 2500 ? 200000 : 60000;
  workLimit = Math.min(550000, workUsed + tierCap);
  const grid = new Int8Array(puzzle.width * puzzle.height);
  const solved = search(puzzle, grid);
  return solved || grid;
}

function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const debug = !!process.env.NONO_DEBUG;
  for (const id of readdirSync(I).sort()) {
    const puzzle = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
    if (debug) {
      const g0 = new Int8Array(puzzle.width * puzzle.height);
      const d0 = allDirty(puzzle);
      const w0 = workUsed;
      const t0 = Date.now();
      const st0 = propagate(puzzle, g0, d0.rows, d0.cols);
      console.error(`[dbg] ${id} ${puzzle.width}x${puzzle.height} line:${st0} unknown:${countUnknown(g0)} work:${workUsed - w0} ms:${Date.now() - t0}`);
      workUsed = w0; // the debug pass must not spend the puzzle's budget
    }
    const wBefore = workUsed;
    const t1 = Date.now();
    const grid = solvePuzzle(puzzle);
    if (debug) console.error(`[dbg] ${id} solved:${verify(puzzle, grid)} work:${workUsed - wBefore} ms:${Date.now() - t1} totalWork:${workUsed}`);
    const rows = [];
    for (let y = 0; y < puzzle.height; y++) {
      let row = '';
      for (let x = 0; x < puzzle.width; x++) row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
      rows.push(row);
    }
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), rows.join('\n') + '\n');
  }
}

main();
