import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { ScriptedProvider } from '../../src/providers/scripted';
import type { ChatRequest, StreamEvent } from '../../src/providers/types';

const req: ChatRequest = { model: 'm', messages: [], tools: [] };

async function collect(it: AsyncIterable<StreamEvent>): Promise<StreamEvent[]> {
  const out: StreamEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

test('replays turns in order', async () => {
  const p = new ScriptedProvider({
    turns: [
      { text: 'Hi', usage: { input: 10, output: 2 } },
      { toolCalls: [{ name: 'read_file', arguments: { path: 'a.txt' } }] },
    ],
  });
  expect(await collect(p.stream(req))).toEqual([
    { type: 'text', text: 'Hi' },
    { type: 'usage', usage: { inputTokens: 10, outputTokens: 2 } },
    { type: 'done', finishReason: 'stop' },
  ]);
  expect(await collect(p.stream(req))).toEqual([
    {
      type: 'tool_call',
      call: { id: 'call_1_0', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.txt"}' } },
    },
    { type: 'done', finishReason: 'tool_calls' },
  ]);
  expect(p.requests).toHaveLength(2);
});

test('passes string arguments through unchanged', async () => {
  const p = new ScriptedProvider({ turns: [{ toolCalls: [{ name: 'x', arguments: '{bad' }] }] });
  const [e] = await collect(p.stream(req));
  expect(e).toMatchObject({ call: { function: { arguments: '{bad' } } });
});

test('throws when the script runs out', async () => {
  const p = new ScriptedProvider({ turns: [] });
  await expect(collect(p.stream(req))).rejects.toThrow(/script exhausted/);
});

test('fromFile reads a valid script', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'sk-'));
  const file = path.join(dir, 's.json');
  await writeFile(file, JSON.stringify({ turns: [{ text: 'ok' }] }));
  const p = await ScriptedProvider.fromFile(file);
  expect(await collect(p.stream(req))).toContainEqual({ type: 'text', text: 'ok' });
});

test('fromFile rejects a malformed script', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'sk-'));
  const file = path.join(dir, 's.json');
  await writeFile(file, JSON.stringify({ turns: [{ toolCalls: [{}] }] }));
  await expect(ScriptedProvider.fromFile(file)).rejects.toThrow(/invalid script/);
});
