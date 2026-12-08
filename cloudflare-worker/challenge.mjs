import { CHALLENGE_DESCRIPTION, CHALLENGE_REWARD_USD, CHALLENGE_VERSION, certification, newGame, playMove, validSize, verifyVictory } from '../shared/challenge.mjs';

const emptyScore = () => ({ attempts: 0, wins: 0, losses: 0, draws: 0 });
export function challengeConfig(size = 3) {
  if (!validSize(size)) throw new Error('Choose a board size from 3 to 100.');
  return { description: CHALLENGE_DESCRIPTION, rewardUsd: CHALLENGE_REWARD_USD, minSize: 3, maxSize: 100, streak: size, proof: certification(size), version: CHALLENGE_VERSION };
}
const reject = (message, status = 409) => Response.json({ message }, { status });
const publicGame = game => game ? { ...game, moves: undefined } : null;
export async function challengeLedger(ledger, payload) {
  const { action, owner, authenticated, size, first, gameId, cell, revision } = payload;
  if (typeof owner !== 'string' || !owner || owner.length > 320) return reject('Invalid challenge identity.', 400);
  const storage = ledger.state.storage;
  const prefix = `challenge:${encodeURIComponent(owner)}`;
  const activeKey = `${prefix}:active`, scoreKey = `${prefix}:score`;
  const gameKey = id => `${prefix}:game:${id}`;
  const scoreboard = (await storage.get(scoreKey)) || emptyScore();
  const activeId = await storage.get(activeKey);
  if (action === 'challengeStatus') {
    return Response.json({ ...challengeConfig(size), scoreboard, game: publicGame(activeId ? await storage.get(gameKey(activeId)) : null) });
  }
  if (action === 'challengeStart') {
    const game = newGame(size, first, authenticated);
    scoreboard.attempts++;
    await storage.transaction(async txn => {
      if (activeId) {
        const previous = await txn.get(gameKey(activeId));
        if (previous?.status === 'playing') await txn.put(gameKey(activeId), { ...previous, status: 'abandoned', finishedAt: Date.now() });
      }
      await txn.put(gameKey(game.id), game);
      await txn.put(activeKey, game.id);
      await txn.put(scoreKey, scoreboard);
    });
    return Response.json({ game: publicGame(game), scoreboard, proof: certification(size) });
  }
  if (!/^[a-f0-9-]{36}$/.test(gameId || '')) return reject('Invalid game ID.', 400);
  const game = await storage.get(gameKey(gameId));
  if (!game) return reject('Game not found for this player.', 404);
  if (action === 'challengeMove') {
    if (activeId !== gameId) return reject('This attempt is no longer active.');
    let next;
    try { next = playMove(game, cell, revision); } catch (error) { return reject(error.message); }
    if (next.status === 'victory') scoreboard.wins++;
    if (next.status === 'defeat') scoreboard.losses++;
    if (next.status === 'draw') scoreboard.draws++;
    await storage.transaction(async txn => { await txn.put(gameKey(gameId), next); await txn.put(scoreKey, scoreboard); });
    return Response.json({ game: publicGame(next), scoreboard, proof: certification(game.size) });
  }
  if (action === 'challengeClaim') {
    if (!authenticated || !verifyVictory(game)) return reject('A server-verified, prize-eligible victory is required.');
    const claimKey = `challengeClaim:${gameId}`;
    const previous = await storage.get(claimKey);
    if (previous) return Response.json({ claim: previous });
    let url;
    try { url = new URL(payload.recordingUrl); } catch { return reject('Provide a recording link.', 400); }
    if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 2000 || payload.unedited !== true || payload.screenCapture !== true || payload.facecam !== true || payload.handcam !== true) return reject('An unedited HTTPS recording with screen capture, facecam and handcam is required.', 400);
    const claim = { id: gameId, owner, status: 'pending_recording_review', recordingUrl: url.href, submittedAt: Date.now(), rewardUsd: CHALLENGE_REWARD_USD, version: game.version };
    await storage.transaction(async txn => {
      await txn.put(claimKey, claim);
      await txn.put('challengePending', [...((await txn.get('challengePending')) || []), gameId]);
    });
    return Response.json({ claim });
  }
  return reject('Unknown challenge operation.', 400);
}

// Only the gateway's explicitly configured reviewer can reach this action.
// Credit, receipt and approval are committed atomically by the billing ledger.
export async function reviewChallenge(ledger, payload) {
  const { gameId, approve, reviewer, note } = payload;
  if (!/^[a-f0-9-]{36}$/.test(gameId || '') || typeof approve !== 'boolean' || typeof reviewer !== 'string' || typeof note !== 'string' || !note.trim() || note.length > 2000) return reject('A game ID, decision and review note are required.', 400);
  const claimKey = `challengeClaim:${gameId}`, receiptKey = `challengeReward:${gameId}`;
  const claim = await ledger.state.storage.get(claimKey);
  if (!claim) return reject('Claim not found.', 404);
  const receipt = await ledger.state.storage.get(receiptKey);
  if (receipt) return Response.json({ claim, receipt, replay: true });
  if (claim.status !== 'pending_recording_review') return reject('Claim has already been reviewed.');
  const reviewed = { ...claim, status: approve ? 'approved' : 'rejected', reviewer, reviewNote: note.trim(), reviewedAt: Date.now() };
  if (!approve) { await ledger.state.storage.put(claimKey, reviewed); return Response.json({ claim: reviewed }); }
  if (payload.recordingVerified !== true) return reject('Confirm all required recording views were verified.', 400);
  const game = await ledger.state.storage.get(`challenge:${encodeURIComponent(claim.owner)}:game:${gameId}`);
  if (!verifyVictory(game)) return reject('Victory replay verification failed.');
  const balance = (Math.round((await ledger.initial(claim.owner)) * 1e6) + CHALLENGE_REWARD_USD * 1e6) / 1e6;
  const awarded = { gameId, credited_usd: CHALLENGE_REWARD_USD, balance_usd: balance, awardedAt: Date.now() };
  await ledger.write({ [claimKey]: reviewed, [receiptKey]: awarded }, { [claim.owner]: balance });
  return Response.json({ claim: reviewed, receipt: awarded });
}
