import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { OpenAICompatProvider } from '../../src/providers/openai-compat';
import { ProviderError, type ChatRequest, type StreamEvent } from '../../src/providers/types';

const fixture = (name: string) => readFileSync(path.join(__dirname, '../fixtures/sse', `${name}.sse`), 'utf8');

const req: ChatRequest = {
  model: 'm',
  messages: [{ role: 'user', content: 'hi' }],
  tools: [{ type: 'function', function: { name: 't', description: 'd', parameters: { type: 'object' } } }],
};

/** A fetch stand-in that records the request and replies with fixed text (D-035). */
function fakeFetch(text: string, status = 200) {
  const seen: { url?: string; headers?: Record<string, string>; body?: any } = {};
  const fn = (async (url: string, init: RequestInit) => {
    seen.url = url;
    seen.headers = init.headers as Record<string, string>;
    seen.body = JSON.parse(init.body as string);
    return new Response(text, { status });
  }) as unknown as typeof fetch;
  return { fn, seen };
}

async function collect(it: AsyncIterable<StreamEvent>): Promise<StreamEvent[]> {
  const out: StreamEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

const run = (name: string, request = req) =>
  collect(new OpenAICompatProvider({ baseUrl: 'https://x/v1', fetch: fakeFetch(fixture(name)).fn }).stream(request));

test('sends a streaming request with usage enabled', async () => {
  const f = fakeFetch(fixture('text-and-usage'));
  await collect(new OpenAICompatProvider({ baseUrl: 'https://x/v1/', apiKey: 'k', fetch: f.fn }).stream(req));
  expect(f.seen.url).toBe('https://x/v1/chat/completions');
  expect(f.seen.headers!['authorization']).toBe('Bearer k');
  expect(f.seen.body).toMatchObject({
    model: 'm',
    messages: req.messages,
    tools: req.tools,
    stream: true,
    stream_options: { include_usage: true },
  });
});

test('sends no authorization header without a key', async () => {
  const f = fakeFetch(fixture('text-and-usage'));
  await collect(new OpenAICompatProvider({ baseUrl: 'https://x/v1', fetch: f.fn }).stream(req));
  expect(f.seen.headers).not.toHaveProperty('authorization');
});

test('omits tools when the list is empty', async () => {
  const f = fakeFetch(fixture('text-and-usage'));
  await collect(new OpenAICompatProvider({ baseUrl: 'https://x/v1', fetch: f.fn }).stream({ ...req, tools: [] }));
  expect(f.seen.body).not.toHaveProperty('tools');
});

test('streams text, then usage, then done', async () => {
  expect(await run('text-and-usage')).toEqual([
    { type: 'text', text: 'Hel' },
    { type: 'text', text: 'lo' },
    { type: 'usage', usage: { inputTokens: 12, outputTokens: 3 } },
    { type: 'done', finishReason: 'stop' },
  ]);
});

test('assembles two tool calls split across chunks', async () => {
  const events = await run('tool-calls-split');
  const calls = events.flatMap((e) => (e.type === 'tool_call' ? [e.call] : []));
  expect(calls.map((c) => c.id)).toEqual(['call_a', 'call_b']);
  expect(calls.map((c) => c.function.name)).toEqual(['read_file', 'bash']);
  expect(calls.map((c) => JSON.parse(c.function.arguments))).toEqual([{ path: 'a.txt' }, { command: 'ls -la' }]);
  expect(events.at(-1)).toEqual({ type: 'done', finishReason: 'tool_calls' });
});

test('normalizes empty arguments to {}', async () => {
  const [e] = await run('empty-args');
  expect(e).toMatchObject({ type: 'tool_call', call: { function: { name: 'list', arguments: '{}' } } });
});

test('throws ProviderError with status and body on non-2xx', async () => {
  const f = fakeFetch('{"error":{"message":"No auth credentials found"}}', 401);
  const p = new OpenAICompatProvider({ baseUrl: 'https://x/v1', fetch: f.fn });
  const err = await collect(p.stream(req)).catch((e) => e);
  expect(err).toBeInstanceOf(ProviderError);
  expect(err.status).toBe(401);
  expect(err.message).toMatch(/No auth credentials found/);
});

test('throws on an error object mid-stream', async () => {
  await expect(run('error-midstream')).rejects.toThrow(/Rate limit exceeded/);
});

test('throws on a malformed data line', async () => {
  await expect(run('malformed')).rejects.toThrow(/malformed/);
});

test('throws when the stream ends before finish_reason', async () => {
  await expect(run('dropped')).rejects.toThrow(/ended early/);
});

test('passes the abort signal to fetch', async () => {
  let got: AbortSignal | undefined;
  const fn = (async (_url: string, init: RequestInit) => {
    got = init.signal ?? undefined;
    return new Response(fixture('text-and-usage'));
  }) as unknown as typeof fetch;
  const ac = new AbortController();
  await collect(new OpenAICompatProvider({ baseUrl: 'https://x/v1', fetch: fn }).stream({ ...req, signal: ac.signal }));
  expect(got).toBe(ac.signal);
});

test('turns a failed connection into ProviderError with the cause', async () => {
  const fn = (async () => {
    throw new TypeError('fetch failed', { cause: Object.assign(new Error('connect'), { code: 'ECONNREFUSED' }) });
  }) as unknown as typeof fetch;
  const err = await collect(new OpenAICompatProvider({ baseUrl: 'http://localhost:11434/v1', fetch: fn }).stream(req)).catch((e) => e);
  expect(err).toBeInstanceOf(ProviderError);
  expect(err.message).toMatch(/ECONNREFUSED/);
  expect(err.message).toMatch(/localhost:11434/);
});

test('turns a connection dropped mid-stream into ProviderError', async () => {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(enc.encode('data: {"choices":[{"index":0,"delta":{"content":"Hi"}}]}\n\n'));
      c.error(new TypeError('terminated'));
    },
  });
  const fn = (async () => new Response(body)) as unknown as typeof fetch;
  const err = await collect(new OpenAICompatProvider({ baseUrl: 'https://x/v1', fetch: fn }).stream(req)).catch((e) => e);
  expect(err).toBeInstanceOf(ProviderError);
  expect(err.message).toMatch(/connection/);
});

test('lets a cancellation through unchanged', async () => {
  const fn = (async () => {
    throw new DOMException('This operation was aborted', 'AbortError');
  }) as unknown as typeof fetch;
  const err = await collect(new OpenAICompatProvider({ baseUrl: 'https://x/v1', fetch: fn }).stream(req)).catch((e) => e);
  expect(err).not.toBeInstanceOf(ProviderError);
  expect(err.name).toBe('AbortError');
});
