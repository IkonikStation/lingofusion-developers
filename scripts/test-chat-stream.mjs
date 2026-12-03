import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readChatStream } from '../shared/chatStream.mjs';
const stream = chunks => new ReadableStream({ start(controller) { for (const chunk of chunks) controller.enqueue(chunk); controller.close(); } });
const encode = text => new TextEncoder().encode(text);
test('streams split UTF-8 and CRLF frames, ignores comments, and delivers final usage', async () => {
  const bytes = encode(': ping\r\n\r\ndata: {"choices":[{"delta":{"content":"你好"}}]}\r\n\r\ndata: {"usage":{"completion_tokens":2}}\n\ndata: [DONE]\n\n');
  const events = [];
  await readChatStream(stream([...bytes].map(byte => Uint8Array.of(byte))), data => events.push(data));
  assert.equal(events[0].choices[0].delta.content, '你好');
  assert.equal(events[1].usage.completion_tokens, 2);
});
test('does not silently accept truncated streams', async () => {
  await assert.rejects(readChatStream(stream([encode('data: {"choices":[]}\n\n')]), () => {}), /interrupted/);
});
test('propagates malformed frames and gateway errors', async () => {
  await assert.rejects(readChatStream(stream([encode('data: invalid\n\n')]), () => {}), SyntaxError);
  await assert.rejects(readChatStream(stream([encode('data: {"error":"reconciliation"}\n\n')]), data => { if (data.error) throw new Error(data.error); }), /reconciliation/);
});
test('handles a final done marker without trailing newline', async () => {
  await readChatStream(stream([encode('data: [DONE]')]), () => assert.fail());
});
