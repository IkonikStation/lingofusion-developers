import test from 'node:test';
import assert from 'node:assert/strict';
import { completedMusicUrl, toggleMusicPlayback } from '../shared/musicPlayback.mjs';
test('only a complete track becomes a playable source', () => {
  for (const status of ['processing', 'streaming']) assert.equal(completedMusicUrl({status, audio_url:'partial.mp3'}), null);
  assert.equal(completedMusicUrl({status:'completed'}), null);
  assert.equal(completedMusicUrl({status:'completed',audio_url:'full.mp3'}), 'full.mp3');
  assert.throws(() => completedMusicUrl({status:'failed',error:'Provider failed'}), /Provider failed/);
});
test('replay resets an ended track; pause and resume preserve position', async () => {
  const audio = {paused:true,ended:true,currentTime:180,play:async function(){this.paused=false;this.ended=false;},pause(){this.paused=true;}};
  await toggleMusicPlayback(audio);
  assert.equal(audio.currentTime,0); assert.equal(audio.paused,false);
  audio.currentTime=42;
  await toggleMusicPlayback(audio); assert.equal(audio.paused,true);
  await toggleMusicPlayback(audio); assert.equal(audio.currentTime,42); assert.equal(audio.paused,false);
});
test('playback rejection propagates without claiming playback started', async () => {
  await assert.rejects(toggleMusicPlayback({paused:true,ended:false,play:async()=>{throw new Error('blocked');}}), /blocked/);
});
