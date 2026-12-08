import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { certification, defensivePairs, aiMove, newGame, playMove, verifyVictory, winningLines } from '../shared/challenge.mjs';
import { harness } from './billing-test-harness.mjs';

// Independent winner detector: does not call the engine's outcome or lines.
function winner(board, n) {
  for (const mark of [1, 2]) {
    for (let r = 0; r < n; r++) {
      if (Array.from({ length: n }, (_, c) => board[r * n + c]).every(v => v === mark)) return mark;
      if (Array.from({ length: n }, (_, c) => board[c * n + r]).every(v => v === mark)) return mark;
    }
    if (Array.from({ length: n }, (_, i) => board[i * (n + 1)]).every(v => v === mark)) return mark;
    if (Array.from({ length: n }, (_, i) => board[(i + 1) * (n - 1)]).every(v => v === mark)) return mark;
  }
  return 0;
}
test('independent exhaustive traversal: 3x3 and 4x4 cannot lose, in either order', () => {
  for (const n of [3, 4]) {
    const board = Array(n * n).fill(0), seen = new Set();
    function visit(turn) {
      const won = winner(board, n);
      assert.notEqual(won, 1, `Human victory on ${n}: ${board}`);
      if (won || !board.includes(0)) return;
      const key = `${turn}:${board.join('')}`;
      if (seen.has(key)) return;
      seen.add(key);
      if (turn === 2) {
        const cell = aiMove(board, n); assert.equal(board[cell], 0);
        board[cell] = 2; visit(1); board[cell] = 0;
      } else for (let cell = 0; cell < board.length; cell++) if (!board[cell]) {
        board[cell] = 1; visit(2); board[cell] = 0;
      }
    }
    visit(1); visit(2);
    assert.equal(seen.size, certification(n).states);
  }
});
test('all 96 large sizes have disjoint private pairs on EVERY legal winning line', () => {
  for (let n = 5; n <= 100; n++) {
    const expected = [];
    for (let r = 0; r < n; r++) { expected.push(Array.from({ length: n }, (_, c) => r * n + c)); expected.push(Array.from({ length: n }, (_, c) => c * n + r)); }
    expected.push(Array.from({ length: n }, (_, i) => i * (n + 1)));
    expected.push(Array.from({ length: n }, (_, i) => (i + 1) * (n - 1)));
    assert.deepEqual(winningLines(n), expected);
    const pairs = defensivePairs(n), used = new Set();
    for (const [a, b] of pairs) {
      assert.ok(a !== b && a >= 0 && b >= 0 && a < n * n && b < n * n);
      assert.ok(!used.has(a) && !used.has(b)); used.add(a); used.add(b);
      for (const [human, reply] of [[a, b], [b, a]]) {
        const board = Array(n * n).fill(0); board[human] = 1;
        assert.equal(aiMove(board, n, human), reply);
      }
    }
    for (const line of expected) assert.ok(pairs.some(([a, b]) => line.includes(a) && line.includes(b)));
    assert.equal(certification(n).verified, true);
  }
});
test('large-board play preserves the defensive invariant for every size and move order', () => {
  for (let n = 5; n <= 100; n++) for (const first of ['human', 'ai']) {
    let game = newGame(n, first, true);
    const targets = defensivePairs(n).flat().reverse();
    if (n <= 8 || n === 100) targets.push(...Array.from({ length: n * n }, (_, i) => i));
    for (const cell of targets) {
      if (game.status !== 'playing') break;
      if (game.board[cell]) continue;
      game = playMove(game, cell, game.revision);
      assert.notEqual(game.status, 'victory');
      for (const [a, b] of defensivePairs(n)) assert.ok(!(game.board[a] === 1 && game.board[b] === 1));
    }
  }
});
const headers = { 'X-LingoFusion-Challenge-Token': '00000000-1111-4222-8333-444444444444' };
test('server owns board and identity; invalid, stale and concurrent moves cannot be replayed', async () => {
  const h = harness(), email = 'alice@example.com';
  const call = (body, who = email) => h.api('/api/challenge', body, who, headers);
  for (const size of [2, 101, 3.5, '3', null]) assert.notEqual((await call({ action: 'start', size, first: 'human' })).status, 200);
  const start = await call({ action: 'start', size: 3, first: 'human', eligible: true, owner: 'victim@example.com', board: Array(9).fill(1) });
  assert.equal(start.status, 200); assert.equal(start.headers.get('cache-control'), 'no-store');
  const { game } = await start.json(); assert.deepEqual(game.board, Array(9).fill(0)); assert.equal(game.eligible, true);
  assert.equal((await call({ action: 'move', gameId: game.id, cell: 0, revision: 0 }, 'bob@example.com')).status, 404);
  for (const cell of [-1, 9, 0.5, '0', null]) assert.equal((await call({ action: 'move', gameId: game.id, cell, revision: 0 })).status, 409);
  const replies = await Promise.all(Array.from({ length: 5 }, () => call({ action: 'move', gameId: game.id, cell: 0, revision: 0 })));
  assert.equal(replies.filter(r => r.status === 200).length, 1);
  const current = await (await call()).json();
  assert.equal(current.game.board.filter(Boolean).length, 2); assert.equal(current.game.revision, 1);
  assert.equal(current.scoreboard.attempts, 1);
  assert.equal((await call({ action: 'move', gameId: game.id, cell: 0, revision: 1 })).status, 409);
  await call({ action: 'start', size: 100, first: 'ai' });
  assert.equal((await call({ action: 'move', gameId: game.id, cell: 1, revision: 1 })).status, 409);
  assert.equal(h.records.get('user_balance:alice@example.com'), undefined);
});
test('guest games are validated but never prize eligible; guest and signed-in scores are separate', async () => {
  const h = harness();
  assert.equal((await h.api('/api/challenge', { action: 'start', size: 3, first: 'human' })).status, 401);
  const start = await h.api('/api/challenge', { action: 'start', size: 3, first: 'human', authenticated: true, eligible: true }, undefined, headers);
  const { game } = await start.json(); assert.equal(game.eligible, false);
  assert.equal((await h.api('/api/challenge', { action: 'claim', gameId: game.id }, undefined, headers)).status, 401);
  assert.equal((await (await h.api('/api/challenge', undefined, undefined, headers)).json()).scoreboard.attempts, 1);
  assert.equal((await (await h.api('/api/challenge', undefined, 'alice@example.com', headers)).json()).game, null);
  assert.equal(verifyVictory({ ...game, eligible: true, status: 'victory', board: Array(9).fill(1) }), false);
});
test('terminal states score once; games recover and attempts remain unlimited', async () => {
  const h = harness(), who = 'alice@example.com';
  let result = await (await h.api('/api/challenge', { action: 'start', size: 3, first: 'human' }, who)).json();
  while (result.game.status === 'playing') {
    const { game } = result;
    result = await (await h.api('/api/challenge', { action: 'move', gameId: game.id, cell: game.board.indexOf(0), revision: game.revision }, who)).json();
  }
  assert.notEqual(result.game.status, 'victory');
  assert.equal(result.scoreboard.losses + result.scoreboard.draws, 1);
  assert.equal((await h.api('/api/challenge', { action: 'move', gameId: result.game.id, cell: 8, revision: result.game.revision }, who)).status, 409);
  assert.equal((await h.api('/api/challenge', { action: 'claim', gameId: result.game.id, recordingUrl: 'https://example.com/movie', unedited: true, screenCapture: true, facecam: true, handcam: true }, who)).status, 409);
  const recovered = await (await h.api('/api/challenge', undefined, who)).json(); assert.deepEqual(recovered.game, result.game);
  for (let i = 0; i < 30; i++) assert.equal((await h.api('/api/challenge', { action: 'start', size: 3, first: 'ai' }, who)).status, 200);
  assert.equal((await (await h.api('/api/challenge', undefined, who)).json()).scoreboard.attempts, 31);
});
test('forged claims and unauthorized reviews never issue credits', async () => {
  const h = harness(), who = 'alice@example.com';
  const { game } = await (await h.api('/api/challenge', { action: 'start', size: 3, first: 'human' }, who)).json();
  const review = { gameId: game.id, approve: true, recordingVerified: true, note: 'All views checked.' };
  assert.equal((await h.api('/api/challenge/review', review, who)).status, 403);
  h.env.CHALLENGE_REVIEWER_EMAIL_SHA256 = createHash('sha256').update('reviewer@example.com').digest('hex');
  assert.equal((await h.api('/api/challenge/review', review, who)).status, 403);
  assert.equal((await h.api('/api/challenge/review', review, 'reviewer@example.com')).status, 404);
  const store = h.objects.get('billing:ledger-v1').data;
  store.set(`challenge:${encodeURIComponent(who)}:game:${game.id}`, { ...game, status: 'victory', board: [1,1,1,2,2,0,0,0,0], moves: [0,3,1,4,2] });
  store.set(`challengeClaim:${game.id}`, { id: game.id, owner: who, status: 'pending_recording_review', recordingUrl: 'https://example.com/movie' });
  assert.equal((await h.api('/api/challenge/review', review, 'reviewer@example.com')).status, 409);
  assert.equal(h.records.get(`user_balance:${who}`), undefined);
  assert.equal(store.get(`challengeReward:${game.id}`), undefined);
});
