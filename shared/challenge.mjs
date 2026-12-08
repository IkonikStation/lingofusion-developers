import { SMALL_POLICY } from './challengePolicy.mjs';
import { CHALLENGE_VERSION } from './challengeRules.mjs';
export { CHALLENGE_VERSION, CHALLENGE_REWARD_USD, CHALLENGE_DESCRIPTION } from './challengeRules.mjs';

export function validSize(size) { return Number.isInteger(size) && size >= 3 && size <= 100; }
const lineCache = new Map(), pairCache = new Map(), proofCache = new Map();
export function winningLines(size) {
  if (!validSize(size)) throw new Error('Choose a board size from 3 to 100.');
  if (!lineCache.has(size)) {
    const lines = [];
    for (let r = 0; r < size; r++) {
      lines.push(Array.from({ length: size }, (_, c) => r * size + c));
      lines.push(Array.from({ length: size }, (_, c) => c * size + r));
    }
    lines.push(Array.from({ length: size }, (_, i) => i * size + i));
    lines.push(Array.from({ length: size }, (_, i) => i * size + size - 1 - i));
    lineCache.set(size, lines);
  }
  return lineCache.get(size);
}
export function outcome(board, size) {
  for (const line of winningLines(size)) {
    const mark = board[line[0]];
    if (mark && line.every(i => board[i] === mark)) return { status: mark === 1 ? 'victory' : 'defeat', line };
  }
  return { status: board.includes(0) ? 'playing' : 'draw', line: [] };
}
// Find two distinct, private cells per line by bipartite matching. Only the
// 5x5/6x6 bases need search; extending by an outer border preserves diagonals.
function basePairs(size) {
  const slots = winningLines(size).flatMap(line => [line, line]);
  const assigned = new Map();
  const augment = (slot, seen) => {
    for (const cell of slots[slot]) {
      if (seen.has(cell)) continue;
      seen.add(cell);
      if (!assigned.has(cell) || augment(assigned.get(cell), seen)) {
        assigned.set(cell, slot); return true;
      }
    }
    return false;
  };
  for (let i = 0; i < slots.length; i++) if (!augment(i, new Set())) throw new Error('Pairing proof failed.');
  const grouped = Array.from({ length: slots.length / 2 }, () => []);
  for (const [cell, slot] of assigned) grouped[Math.floor(slot / 2)].push(cell);
  return grouped;
}
export function defensivePairs(size) {
  if (!validSize(size) || size < 5) throw new Error('Pairing requires size >= 5.');
  if (!pairCache.has(size)) {
    let pairs;
    if (size <= 6) pairs = basePairs(size);
    else {
      const inner = size - 2;
      pairs = defensivePairs(inner).map(pair => pair.map(i => (Math.floor(i / inner) + 1) * size + i % inner + 1));
      pairs.push([1, 2], [(size - 1) * size + 1, (size - 1) * size + 2], [size, size * 2], [size * 2 - 1, size * 3 - 1]);
    }
    pairCache.set(size, pairs);
  }
  return pairCache.get(size);
}
export function smallMove(board, size) {
  let ai = 0, human = 0;
  board.forEach((mark, i) => { if (mark === 2) ai += 2 ** i; if (mark === 1) human += 2 ** i; });
  const move = SMALL_POLICY[size]?.[ai + human * 2 ** (size * size)];
  if (!Number.isInteger(move) || board[move] !== 0) throw new Error('No certified Minimax move for this position.');
  return move;
}
export function aiMove(board, size, lastHuman = -1) {
  if (size <= 4) return smallMove(board, size);
  const pair = defensivePairs(size).find(pair => pair.includes(lastHuman));
  if (pair) {
    const partner = pair[0] === lastHuman ? pair[1] : pair[0];
    if (board[partner] === 0) return partner;
    if (board[partner] === 1) throw new Error('Defensive invariant failed.');
  }
  // A spare move may occupy any empty cell: this only strengthens the invariant.
  return board.indexOf(0);
}
// Independent exhaustive AND/OR policy checker: ALL human choices, the exact
// deployed AI move, both orders. No sampled games or depth limit.
export function verifySmallPolicy(size) {
  const board = Array(size * size).fill(0), seen = new Set();
  let terminals = 0;
  const visit = turn => {
    const result = outcome(board, size);
    if (result.status === 'victory') throw new Error(`${size}x${size} policy can lose.`);
    if (result.status !== 'playing') { terminals++; return; }
    const key = `${board.join('')}:${turn}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (turn === 2) {
      const move = smallMove(board, size);
      board[move] = 2; visit(1); board[move] = 0;
    } else for (let i = 0; i < board.length; i++) if (!board[i]) {
      board[i] = 1; visit(2); board[i] = 0;
    }
  };
  visit(1); visit(2);
  return { states: seen.size, terminals };
}
export function verifyPairing(size) {
  const pairs = defensivePairs(size), used = new Set();
  for (const pair of pairs) {
    if (pair.length !== 2) throw new Error('Invalid pair.');
    for (const cell of pair) {
      if (!Number.isInteger(cell) || cell < 0 || cell >= size * size || used.has(cell)) throw new Error('Pairs must be disjoint and in bounds.');
      used.add(cell);
    }
  }
  const lines = winningLines(size);
  if (!lines.every(line => { const cells = new Set(line); return pairs.some(([a, b]) => cells.has(a) && cells.has(b)); })) throw new Error('An unprotected winning line exists.');
  return { pairs: pairs.length, lines: lines.length };
}
export function certification(size) {
  if (!validSize(size)) throw new Error('Invalid board size.');
  if (!proofCache.has(size)) {
    try {
      const evidence = size <= 4 ? verifySmallPolicy(size) : verifyPairing(size);
      proofCache.set(size, { verified: true, method: size <= 4 ? 'Exhaustive Minimax' : 'Disjoint-pair proof', version: CHALLENGE_VERSION, ...evidence });
    } catch {
      proofCache.set(size, { verified: false, method: 'Verification failed', version: CHALLENGE_VERSION });
    }
  }
  return proofCache.get(size);
}
export function newGame(size, first, eligible, id = crypto.randomUUID()) {
  if (!validSize(size) || !['human', 'ai'].includes(first)) throw new Error('Invalid game settings.');
  const proof = certification(size);
  if (!proof.verified) throw new Error('This board has not passed non-loss verification.');
  const game = { id, size, first, version: CHALLENGE_VERSION, eligible: eligible === true, board: Array(size * size).fill(0), moves: [], status: 'playing', line: [], createdAt: Date.now(), revision: 0 };
  if (first === 'ai') { const move = aiMove(game.board, size); game.board[move] = 2; game.moves.push(move); }
  return game;
}
export function playMove(game, cell, revision) {
  if (game.version !== CHALLENGE_VERSION || !certification(game.size).verified) throw new Error('Game version is no longer certified. Start a new game.');
  if (game.status !== 'playing' || revision !== game.revision || !Number.isInteger(cell) || cell < 0 || cell >= game.board.length || game.board[cell]) throw new Error('Invalid, occupied or stale move. Refresh the game.');
  const next = structuredClone(game);
  next.board[cell] = 1; next.moves.push(cell);
  Object.assign(next, outcome(next.board, next.size));
  if (next.status === 'playing') {
    const reply = aiMove(next.board, next.size, cell);
    if (reply < 0 || next.board[reply]) throw new Error('AI validation failed.');
    next.board[reply] = 2; next.moves.push(reply);
    Object.assign(next, outcome(next.board, next.size));
  }
  next.revision++;
  if (next.status !== 'playing') next.finishedAt = Date.now();
  return next;
}
export function verifyVictory(game) {
  if (!game?.eligible || game.version !== CHALLENGE_VERSION || !certification(game.size).verified || game.status !== 'victory') return false;
  if (!Array.isArray(game.moves) || !Array.isArray(game.board) || game.board.length !== game.size * game.size || game.moves.length > game.board.length) return false;
  // Replay human legality, AI policy, stop-on-win and final board from scratch.
  try {
  let replay = newGame(game.size, game.first, true, game.id);
  let cursor = replay.moves.length;
  while (cursor < game.moves.length) {
    replay = playMove(replay, game.moves[cursor], replay.revision);
    for (let i = 0; i < replay.moves.length; i++) if (replay.moves[i] !== game.moves[i]) return false;
    cursor = replay.moves.length;
  }
  return replay.moves.length === game.moves.length && replay.status === 'victory' && replay.board.every((v, i) => v === game.board[i]);
  } catch { return false; }
}
