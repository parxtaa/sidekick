// Tests for the SSE parser. The owner writes src/providers/sse.ts by hand (D-005);
// agents may change these tests but never the implementation.
import { expect, test } from 'vitest';
import { parseSSE } from '../../src/providers/sse';
import { streamOf } from '../helpers/streams';

async function all(s: ReadableStream<Uint8Array>): Promise<string[]> {
  const out: string[] = [];
  for await (const d of parseSSE(s)) out.push(d);
  return out;
}

test('joins events split across chunks', async () => {
  expect(await all(streamOf('data: {"a"', ':1}\n\ndata: {"b":2}\n\n'))).toEqual(['{"a":1}', '{"b":2}']);
});

test('ignores comments and blank lines', async () => {
  expect(await all(streamOf(': OPENROUTER PROCESSING\n\n\ndata: x\n\n'))).toEqual(['x']);
});

test('handles CRLF line endings', async () => {
  expect(await all(streamOf('data: x\r\n\r\n'))).toEqual(['x']);
});

test('handles a CRLF split between two chunks', async () => {
  expect(await all(streamOf('data: x\r', '\n\r\n'))).toEqual(['x']);
});

test('stops at [DONE]', async () => {
  expect(await all(streamOf('data: a\n\ndata: [DONE]\n\ndata: b\n\n'))).toEqual(['a']);
});

test('flushes a final event with no trailing blank line', async () => {
  expect(await all(streamOf('data: a'))).toEqual(['a']);
});

test('joins multi-line data with \\n', async () => {
  expect(await all(streamOf('data: a\ndata: b\n\n'))).toEqual(['a\nb']);
});

test('accepts data: with no space after the colon', async () => {
  expect(await all(streamOf('data:x\n\n'))).toEqual(['x']);
});

test('ignores fields other than data', async () => {
  expect(await all(streamOf('event: message\nid: 7\ndata: x\n\n'))).toEqual(['x']);
});

test('decodes a UTF-8 character split across chunks', async () => {
  const bytes = new TextEncoder().encode('data: é\n\n'); // é is 2 bytes, at index 6–7
  expect(await all(streamOf(bytes.slice(0, 7), bytes.slice(7)))).toEqual(['é']);
});
