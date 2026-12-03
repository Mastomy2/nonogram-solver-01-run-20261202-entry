// Nonogram solver: exact line solving (forward/backward DP) + propagation to a
// fixed point + depth-first search branching on whole-line placements.
// Pure and deterministic: work is budgeted by line-solve operations, never by
// the wall clock, so two runs on the same input produce byte-identical output.
//
// Cell states: 0 unknown, 1 filled, 2 empty.
const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

/** One puzzle: width, height, row clues (top to bottom), column clues (left to right). */
type Puzzle = { width: number; height: number; rows: number[][]; cols: number[][] };

/**
 * Solve one line exactly against its clue.
 * `line` holds the current partial assignment (UNKNOWN/FILLED/EMPTY).
 * Writes into `out` every cell forced by the clue (cells already known are kept,
 * cells free in some consistent placement stay UNKNOWN) and returns false when
 * no placement of the blocks is consistent with `line` (a contradiction).
 * Scratch buffers are reused across calls (solveLine is never re-entered).
 */
const scratch = {
  size: 0,
  emptyBefore: new Int32Array(0),
  filledBefore: new Int32Array(0),
  fwd: new Uint8Array(0),
  bwd: new Uint8Array(0),
  canEmpty: new Uint8Array(0),
  fillMark: new Int32Array(0),
};
function scratchFor(L: number): void {
  if (scratch.size < L) {
    scratch.size = L;
    scratch.emptyBefore = new Int32Array(L + 1);
    scratch.filledBefore = new Int32Array(L + 1);
    scratch.fwd = new Uint8Array((L + 1) * (L + 1));
    scratch.bwd = new Uint8Array((L + 1) * (L + 2));
    scratch.canEmpty = new Uint8Array(L);
    scratch.fillMark = new Int32Array(L + 1);
  }
}

function solveLine(line: Int8Array, clue: number[], out: Int8Array): boolean {
  const L = line.length;
  const k = clue.length;
  scratchFor(L);
  const { emptyBefore, filledBefore, fwd, bwd, canEmpty, fillMark } = scratch;
  // Prefix counts so "no EMPTY / no FILLED in [a, b)" is O(1).
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a: number, b: number): boolean => emptyBefore[b]! - emptyBefore[a]! === 0;
  const noFilled = (a: number, b: number): boolean => filledBefore[b]! - filledBefore[a]! === 0;

  // fwd[j * (L + 1) + i]: blocks 0..j-1 fit inside cells [0, i).
  const W1 = L + 1;
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  // fwd[j][0] is 0 for j >= 1 (no block fits in zero cells); the scratch buffer
  // is reused across calls, so this must be written, not assumed zero.
  for (let j = 1; j <= k; j++) fwd[j * W1] = 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1]!;
    const base = j * W1;
    const prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[base + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
      }
      fwd[base + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;

  // bwd[j * (L + 2) + i]: blocks j..k-1 fit inside cells [i, L).
  const W2 = L + 2;
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  // bwd[j][L] is 0 for j < k (blocks cannot fit past the end); write it, the
  // scratch buffer is reused across calls.
  for (let j = 0; j < k; j++) bwd[j * W2 + L] = 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j]!;
    const base = j * W2;
    const next = (j + 1) * W2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[base + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
      }
      bwd[base + i] = ok ? 1 : 0;
    }
  }

  // canEmpty[c]: some consistent placement leaves cell c empty.
  for (let c = 0; c < L; c++) {
    canEmpty[c] = 0;
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  // fillMark: difference array over cells covered by at least one block placement.
  for (let c = 0; c <= L; c++) fillMark[c] = 0;
  for (let j = 0; j < k; j++) {
    const len = clue[j]!;
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right =
        j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]!++;
      fillMark[e]!--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c]!;
    const canFill = run > 0;
    const canEmp = canEmpty[c] === 1;
    if (line[c] !== UNKNOWN) {
      out[c] = line[c]!;
      continue;
    }
    if (!canFill && !canEmp) return false;
    out[c] = canFill && canEmp ? UNKNOWN : canFill ? FILLED : EMPTY;
  }
  return true;
}

/** Count the consistent placements of a line, capped at `cap` (returns cap+1 when over). */
function countPlacements(line: Int8Array, clue: number[], cap: number): number {
  const L = line.length;
  const k = clue.length;
  // dp[j][i]: number of ways to place blocks 0..j-1 inside [0, i), capped.
  const W = L + 1;
  const dp = new Float64Array((k + 1) * W);
  const filledBefore = new Int32Array(L + 1);
  const emptyBefore = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
  }
  const noFilled = (a: number, b: number): boolean => filledBefore[b] - filledBefore[a] === 0;
  const noEmpty = (a: number, b: number): boolean => emptyBefore[b] - emptyBefore[a] === 0;
  for (let i = 0; i <= L; i++) dp[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1]!;
    const base = j * W;
    const prev = (j - 1) * W;
    for (let i = 1; i <= L; i++) {
      let v = dp[base + i - 1] && line[i - 1] !== FILLED ? dp[base + i - 1] : 0;
      const s = i - len;
      if (s >= 0 && noEmpty(s, i)) {
        const w =
          j === 1
            ? dp[s]
            : s >= 1 && line[s - 1] !== FILLED
              ? dp[prev + s - 1]
              : 0;
        v += w;
      }
      dp[base + i] = v > cap ? cap + 1 : v;
    }
  }
  return Math.min(dp[k * W + L]!, cap + 1);
}

/**
 * Enumerate the consistent placements of a line as full line assignments.
 * Stops and returns null once more than `cap` placements exist.
 */
function enumPlacements(line: Int8Array, clue: number[], cap: number): Int8Array[] | null {
  const L = line.length;
  const k = clue.length;
  const out: Int8Array[] = [];
  const cur = new Int8Array(L).fill(EMPTY);
  // suffixMin[j]: minimum cells blocks j..k-1 need (lengths + one gap each except last).
  const suffixMin = new Int32Array(k + 1);
  for (let j = k - 1; j >= 0; j--) suffixMin[j] = suffixMin[j + 1] + clue[j]! + (j + 1 < k ? 1 : 0);
  const rec = (j: number, pos: number): boolean => {
    if (out.length > cap) return false;
    if (j === k) {
      // Remaining cells must hold no FILLED.
      for (let i = pos; i < L; i++) if (line[i] === FILLED) return true;
      const snap = cur.slice();
      // A placement is consistent only where it agrees with known cells.
      for (let i = 0; i < L; i++) {
        if (line[i] !== UNKNOWN && line[i] !== snap[i]) return true;
      }
      out.push(snap);
      return out.length <= cap;
    }
    const len = clue[j]!;
    const last = L - suffixMin[j + 1] - len;
    for (let s = pos; s <= last; s++) {
      if (s > pos) {
        // Cells [pos, s) must be empty in the placement: no FILLED allowed there.
        let bad = false;
        for (let i = pos; i < s; i++) if (line[i] === FILLED) { bad = true; break; }
        if (bad) break; // any later start only extends the empty run
        if (line[s - 1] === FILLED) continue;
      } else if (s > 0 && line[s - 1] === FILLED) {
        continue;
      }
      let bad = false;
      for (let i = s; i < s + len; i++) if (line[i] === EMPTY) { bad = true; break; }
      if (bad) continue;
      if (s + len < L && line[s + len] === FILLED) continue;
      for (let i = s; i < s + len; i++) cur[i] = FILLED;
      if (!rec(j + 1, s + len + 1)) return false;
      for (let i = s; i < s + len; i++) cur[i] = EMPTY;
    }
    return true;
  };
  rec(0, 0);
  return out.length > cap ? null : out;
}

/** Work counter: one unit per cell of a solved line; the search budget is in these units. */
class Budget {
  used = 0;
  limit: number;
  constructor(limit: number) {
    this.limit = limit;
  }
  get left(): number {
    return this.limit - this.used;
  }
  get exhausted(): boolean {
    return this.used >= this.limit;
  }
}

/**
 * Propagate line solving to a fixed point on `grid` (changed in place).
 * When `seedRow`/`seedCol` are given, only those lines start dirty (used for
 * single-cell trials); otherwise every line starts dirty.
 * Returns 'solved' | 'stuck' | 'contradiction' | 'out' (budget exhausted).
 */
function propagate(
  puzzle: Puzzle,
  grid: Int8Array,
  budget: Budget,
  seedRow = -1,
  seedCol = -1,
): string {
  const { width: W, height: H, rows, cols } = puzzle;
  const rowDirty = new Uint8Array(H);
  const colDirty = new Uint8Array(W);
  if (seedRow < 0 && seedCol < 0) {
    rowDirty.fill(1);
    colDirty.fill(1);
  } else {
    if (seedRow >= 0) rowDirty[seedRow] = 1;
    if (seedCol >= 0) colDirty[seedCol] = 1;
  }
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x]!;
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (budget.exhausted) return 'out';
      budget.used += W;
      if (!solveLine(rowBuf, rows[y]!, rowOut)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x]!;
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x]!;
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (budget.exhausted) return 'out';
      budget.used += H;
      if (!solveLine(colBuf, cols[x]!, colOut)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y]!;
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return verify(puzzle, grid) ? 'solved' : 'contradiction';
}

/** Line solving with one cell set, on a copy: the copy and its status. */
function trial(
  puzzle: Puzzle,
  grid: Int8Array,
  cell: number,
  value: number,
  budget: Budget,
): { grid: Int8Array; status: string } {
  const g = grid.slice();
  g[cell] = value;
  const status = propagate(puzzle, g, budget, (cell / puzzle.width) | 0, cell % puzzle.width);
  return { grid: g, status };
}

/**
 * Probing on `grid` (changed in place): line solving, then each unknown cell
 * tried filled and empty; a value that contradicts is ruled out, the cells
 * both trials agree on are set, until a full pass moves nothing.
 * `probeCap` bounds the work probing may spend (the search budget keeps the
 * rest); probing also stops early when a full pass barely reduces the unknown
 * cells, since then it is not helping this puzzle. Every cell it sets is a
 * sound deduction, so stopping early is always safe.
 * Returns 'solved' | 'stuck' | 'contradiction' | 'out' (budget exhausted).
 */
function probe(puzzle: Puzzle, grid: Int8Array, budget: Budget, probeCap: number): string {
  const countUnknown = (): number => {
    let n = 0;
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) n++;
    return n;
  };
  let status = propagate(puzzle, grid, budget);
  if (status !== 'stuck' || budget.exhausted) return status;
  let unknownBefore = countUnknown();
  for (let moved = true; moved; ) {
    moved = false;
    let tried = 0;
    let lastCheckTried = 0;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      if (budget.used >= probeCap) return 'stuck';
      if (budget.exhausted) return 'out';
      tried++;
      // Mid-pass abort: if probing many cells decides literally nothing, this
      // puzzle does not pay for probing — stop before the pass is spent.
      // (Decisions can cluster late in scan order, so only a zero count aborts.)
      if (tried - lastCheckTried >= 1024) {
        const now = countUnknown();
        if (unknownBefore - now === 0) return 'stuck';
        lastCheckTried = tried;
      }
      const a = trial(puzzle, grid, cell, FILLED, budget);
      if (a.status === 'solved') {
        grid.set(a.grid);
        return 'solved';
      }
      const b = trial(puzzle, grid, cell, EMPTY, budget);
      if (budget.exhausted) return 'out';
      if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
      if (a.status === 'solved' && b.status === 'contradiction') {
        grid.set(a.grid);
        return 'solved';
      }
      if (b.status === 'solved' && a.status === 'contradiction') {
        grid.set(b.grid);
        return 'solved';
      }
      let changed = false;
      if (a.status === 'contradiction') {
        grid.set(b.grid);
        changed = true;
      } else if (b.status === 'contradiction') {
        grid.set(a.grid);
        changed = true;
      } else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i]!;
            changed = true;
          }
        }
        if (changed) {
          status = propagate(puzzle, grid, budget);
          if (status !== 'stuck') return status;
        }
      }
      if (changed) moved = true;
    }
    const unknownAfter = countUnknown();
    // Stop probing when a full pass barely moves the puzzle: a pass that
    // decides under 3% of the unknowns is not paying for itself.
    if (unknownBefore - unknownAfter < Math.max(4, (unknownBefore * 3) / 100)) return 'stuck';
    unknownBefore = unknownAfter;
  }
  return 'stuck';
}

/** Whether a complete grid satisfies every clue. */
function verify(puzzle: Puzzle, grid: Int8Array): boolean {
  const { width: W, height: H, rows, cols } = puzzle;
  for (let y = 0; y < H; y++) {
    const line = grid.subarray(y * W, (y + 1) * W);
    if (!cluesEqual(lineClueOf(line), rows[y]!)) return false;
  }
  for (let x = 0; x < W; x++) {
    const line = new Int8Array(H);
    for (let y = 0; y < H; y++) line[y] = grid[y * W + x]!;
    if (!cluesEqual(lineClueOf(line), cols[x]!)) return false;
  }
  return true;
}

function lineClueOf(line: Int8Array | Uint8Array): number[] {
  const out: number[] = [];
  let run = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === FILLED) run++;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

function cluesEqual(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** Max placements enumerated for a branch line before falling back to one cell. */
const PLACEMENT_CAP = 48;
/** Count cap used when choosing the branch line (anything above is "many"). */
const COUNT_CAP = 64;

/** Pick the branch line: the row/column with the fewest consistent placements (> 1). */
function chooseBranch(
  puzzle: Puzzle,
  grid: Int8Array,
): { isRow: boolean; index: number; count: number; placements: Int8Array[] | null } | null {
  const { width: W, height: H, rows, cols } = puzzle;
  let best: { isRow: boolean; index: number; count: number } | null = null;
  const lineBuf = new Int8Array(Math.max(W, H));
  for (let y = 0; y < H; y++) {
    let unknown = 0;
    for (let x = 0; x < W; x++) {
      lineBuf[x] = grid[y * W + x]!;
      if (lineBuf[x] === UNKNOWN) unknown++;
    }
    if (unknown === 0) continue;
    const c = countPlacements(lineBuf.subarray(0, W), rows[y]!, COUNT_CAP);
    if (c > 1 && (best === null || c < best.count)) best = { isRow: true, index: y, count: c };
    if (best !== null && best.count <= 2) break;
  }
  if (best === null || best.count > 2) {
    for (let x = 0; x < W; x++) {
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        lineBuf[y] = grid[y * W + x]!;
        if (lineBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      const c = countPlacements(lineBuf.subarray(0, H), cols[x]!, COUNT_CAP);
      if (c > 1 && (best === null || c < best.count)) best = { isRow: false, index: x, count: c };
      if (best !== null && best.count <= 2) break;
    }
  }
  if (best === null) return null;
  let placements: Int8Array[] | null = null;
  if (best.count <= PLACEMENT_CAP) {
    const len = best.isRow ? W : H;
    const buf = new Int8Array(len);
    if (best.isRow) {
      for (let x = 0; x < W; x++) buf[x] = grid[best.index * W + x]!;
      placements = enumPlacements(buf, rows[best.index]!, PLACEMENT_CAP);
    } else {
      for (let y = 0; y < H; y++) buf[y] = grid[y * W + best.index]!;
      placements = enumPlacements(buf, cols[best.index]!, PLACEMENT_CAP);
    }
  }
  return { ...best, placements };
}

/** Number of unknown cells in a grid. */
function unknownCount(grid: Int8Array): number {
  let n = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) n++;
  return n;
}

/**
 * Depth-first search for one solution. `grid` is changed in place on success;
 * on failure it keeps the best partial grid found (most cells decided).
 * Returns true when a full solution was found within the budget.
 */
function search(puzzle: Puzzle, grid: Int8Array, budget: Budget): boolean {
  const { width: W, height: H } = puzzle;
  let bestPartial: Int8Array | null = null;
  let bestKnown = -1;
  let nodes = 0;
  let nullBranch = 0;
  const track = (g: Int8Array): void => {
    let known = 0;
    for (let i = 0; i < g.length; i++) if (g[i] !== UNKNOWN) known++;
    if (known > bestKnown) {
      bestKnown = known;
      bestPartial = g.slice();
    }
  };
  const visit = (g: Int8Array, depth: number): boolean => {
    nodes++;
    if (budget.exhausted) {
      track(g);
      return false;
    }
    // Root: full probing (bounded by its own allowance). Deeper nodes: probe
    // again once the search has narrowed the puzzle down — a guess often
    // unlocks a cascade that plain propagation misses.
    const status =
      depth === 0
        ? probe(
            puzzle,
            g,
            budget,
            budget.used + Math.min(4500 * (W * H), (budget.limit * 7) / 10),
          )
        : depth <= 3 && unknownCount(g) <= 2500
          ? probe(puzzle, g, budget, budget.used + 400_000)
          : propagate(puzzle, g, budget);
    if (status === 'solved') {
      grid.set(g);
      return true;
    }
    if (status !== 'stuck') {
      track(g);
      return false;
    }
    track(g);
    const branch = chooseBranch(puzzle, g);
    if (branch === null) {
      nullBranch++;
      track(g);
      return false;
    }
    if (branch.placements !== null && branch.placements.length > 0) {
      // Branch on whole-line placements of the most constrained line.
      for (const p of branch.placements) {
        const child = g.slice();
        if (branch.isRow) {
          for (let x = 0; x < W; x++) child[branch.index * W + x] = p[x]!;
        } else {
          for (let y = 0; y < H; y++) child[y * W + branch.index] = p[y]!;
        }
        if (visit(child, depth + 1)) {
          // The winning descendant already copied itself into the top grid.
          return true;
        }
        if (budget.exhausted) return false;
      }
      return false;
    }
    // Too many placements: branch on a single unknown cell of that line.
    let cell = -1;
    if (branch.isRow) {
      for (let x = 0; x < W; x++) {
        if (g[branch.index * W + x] === UNKNOWN) {
          cell = branch.index * W + x;
          break;
        }
      }
    } else {
      for (let y = 0; y < H; y++) {
        if (g[y * W + branch.index] === UNKNOWN) {
          cell = y * W + branch.index;
          break;
        }
      }
    }
    if (cell < 0) return false;
    for (const v of [FILLED, EMPTY]) {
      const child = g.slice();
      child[cell] = v;
      if (visit(child, depth + 1)) {
        // The winning descendant already copied itself into the top grid.
        return true;
      }
      if (budget.exhausted) return false;
    }
    return false;
  };
  const solved = visit(grid, 0);
  if (!solved && bestPartial !== null) grid.set(bestPartial);
  return solved;
}

/** Parse a puzzle.txt: "<w> <h>", then one clue line per row, then one per column. */
function parsePuzzle(text: string): Puzzle {
  const lines = text.split('\n');
  const [width, height] = lines[0]!.trim().split(/\s+/).map(Number);
  const clue = (s: string | undefined): number[] => {
    const t = (s ?? '').trim();
    if (t === '' || t === '0') return [];
    return t.split(/\s+/).map(Number);
  };
  const rows: number[][] = [];
  const cols: number[][] = [];
  for (let y = 0; y < height!; y++) rows.push(clue(lines[1 + y]));
  for (let x = 0; x < width!; x++) cols.push(clue(lines[1 + height! + x]));
  return { width: width!, height: height!, rows, cols };
}

/** Work budget for one puzzle, by size: larger grids get more search work.
 * Large grids (60-70 a side) get 6,000,000 units: measured on local sets, a
 * 63x66 puzzle solves at ~4.05M units, just above the old 4M cap, while the
 * whole set still runs in ~15s locally, far under the 60s wall. */
function puzzleBudget(puzzle: Puzzle): number {
  const cells = puzzle.width * puzzle.height;
  if (cells <= 900) return 400_000 + 900 * cells;
  if (cells <= 2500) return 1_500_000 + 2500 * cells;
  return 6_000_000;
}

// ---- driver: answer every instance of the set in one run. ----
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

for (const id of readdirSync(INPUT_DIR).sort()) {
  const puzzle = parsePuzzle(readFileSync(join(INPUT_DIR, id, 'puzzle.txt'), 'utf8'));
  const grid = new Int8Array(puzzle.width * puzzle.height);
  const budget = new Budget(puzzleBudget(puzzle));
  search(puzzle, grid, budget);
  // Any undecided cell is written empty: the answer stays in the stated format
  // (a full grid of '#' / '.'), so the instance is answered even if unsolved.
  const outLines: string[] = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    outLines.push(row);
  }
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), outLines.join('\n') + '\n');
}
