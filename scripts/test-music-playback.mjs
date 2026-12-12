import test from 'node:test';
import assert from 'node:assert/strict';
import { availableMusicSeconds, completedMusicUrl, streamingMusicUrl, toggleMusicPlayback } from '../shared/musicPlayback.mjs';
test('only a complete track becomes the permanent source', () => {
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

test('a preview is available only when the provider signals streaming readiness', () => {
  const result = { stream_url: 'preview.mp3', audio_url: 'alternate.mp3' };
  for (const status of ['processing', 'completed', 'failed']) {
    assert.equal(streamingMusicUrl({ ...result, status }), null);
  }
  assert.equal(streamingMusicUrl({ ...result, status: 'streaming' }), 'preview.mp3');
  assert.equal(streamingMusicUrl({ status: 'streaming', audio_url: 'partial.mp3' }), 'partial.mp3');
  assert.equal(streamingMusicUrl({ status: 'streaming' }), null);
});

test('the preview clock follows buffered audio even when native duration is infinite', () => {
  const audio = { currentTime: 0, duration: Infinity, buffered: { length: 0 } };
  assert.equal(availableMusicSeconds(audio), 0);
  audio.buffered = { length: 1, end: () => 4.1 };
  assert.equal(availableMusicSeconds(audio), 4.1);
  audio.buffered = { length: 2, end: i => [4.1, 12.5][i] };
  assert.equal(availableMusicSeconds(audio), 12.5);
  audio.currentTime = 13;
  assert.equal(availableMusicSeconds(audio), 13);
});
