import { beforeEach, expect, test } from 'vitest';
import { z } from 'zod';
import { runTurn, type AgentOptions, type AgentUI } from '../../src/agent/loop';
import { ScriptedProvider, type Script } from '../../src/providers/scripted';
import { toToolSchemas } from '../../src/tools/schemas';
import { ToolError, type Tool } from '../../src/tools/types';
import type { Message, ToolCall } from '../../src/types';

// --- fakes -------------------------------------------------------------------
let echoed: string[];
let dangerRan: boolean;
let approvals: { tool: string; summary: string }[];
let approveAnswer: boolean;

const echo: Tool<{ x: string }> = {
  name: 'echo',
  description: 'echo x',
  schema: z.object({ x: z.string() }),
  risk: 'safe',
  summarize: (a) => `echo ${a.x}`,
  run: async (a) => {
    echoed.push(a.x);
    return `echo:${a.x}`;
  },
};
const danger: Tool<{}> = {
  name: 'danger',
  description: 'risky',
  schema: z.object({}),
  risk: 'ask',
  summarize: () => 'do something risky',
  run: async () => {
    dangerRan = true;
    return 'did it';
  },
};
const boom: Tool<{}> = {
  name: 'boom',
  description: 'fails',
  schema: z.object({}),
  risk: 'safe',
  summarize: () => 'boom',
  run: async () => {
    throw new ToolError('boom');
  },
};
const crash: Tool<{}> = {
  name: 'crash',
  description: 'fails unexpectedly',
  schema: z.object({}),
  risk: 'safe',
  summarize: () => 'crash',
  run: async () => {
    throw new Error('unexpected');
  },
};
const tools = [echo, danger, boom, crash];

type Recorded = { text: string[]; started: string[]; ended: string[] };
let ui: AgentUI & { rec: Recorded };

function setup(script: Script, extra: Partial<AgentOptions> = {}) {
  const provider = new ScriptedProvider(script);
  const messages: Message[] = [{ role: 'system', content: 'sys' }];
  const opts: AgentOptions = {
    provider,
    model: 'test-model',
    tools,
    root: '/tmp',
    approve: async (tool, summary) => {
      approvals.push({ tool: tool.name, summary });
      return approveAnswer;
    },
    ui,
    ...extra,
  };
  return { provider, messages, opts };
}

const toolMessages = (messages: Message[]) =>
  messages.filter((m): m is Extract<Message, { role: 'tool' }> => m.role === 'tool');

beforeEach(() => {
  echoed = [];
  dangerRan = false;
  approvals = [];
  approveAnswer = true;
  const rec: Recorded = { text: [], started: [], ended: [] };
  ui = {
    rec,
    text: (t) => rec.text.push(t),
    toolStart: (call: ToolCall, summary: string) => rec.started.push(`${call.function.name}: ${summary}`),
    toolEnd: (call: ToolCall, result: string) => rec.ended.push(result),
  };
});

// --- tests -------------------------------------------------------------------
test('stops when the reply has no tool calls', async () => {
  const { messages, opts } = setup({ turns: [{ text: 'Hi' }] });
  const result = await runTurn(messages, 'hello', opts);
  expect(result.stop).toBe('done');
  expect(messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant']);
  expect(messages[1]).toEqual({ role: 'user', content: 'hello' });
  expect(messages[2]).toMatchObject({ role: 'assistant', content: 'Hi' });
  expect(messages[2]).not.toHaveProperty('tool_calls');
  expect(ui.rec.text.join('')).toBe('Hi');
});

test('runs tool calls in order and feeds results back', async () => {
  const { messages, opts } = setup({
    turns: [
      { toolCalls: [{ name: 'echo', arguments: { x: 'a' } }, { name: 'echo', arguments: { x: 'b' } }] },
      { text: 'ok' },
    ],
  });
  const result = await runTurn(messages, 'go', opts);
  expect(result.stop).toBe('done');
  expect(echoed).toEqual(['a', 'b']);
  expect(toolMessages(messages)).toEqual([
    { role: 'tool', tool_call_id: 'call_0_0', content: 'echo:a' },
    { role: 'tool', tool_call_id: 'call_0_1', content: 'echo:b' },
  ]);
  expect(messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool', 'tool', 'assistant']);
  expect(ui.rec.started).toEqual(['echo: echo a', 'echo: echo b']);
  expect(ui.rec.ended).toEqual(['echo:a', 'echo:b']);
});

test('sends the whole conversation and the tool schemas on every call', async () => {
  const { provider, messages, opts } = setup({
    turns: [{ toolCalls: [{ name: 'echo', arguments: { x: 'a' } }] }, { text: 'ok' }],
  });
  await runTurn(messages, 'go', opts);
  expect(provider.requests).toHaveLength(2);
  expect(provider.requests[0]!.model).toBe('test-model');
  expect(provider.requests[0]!.tools).toEqual(toToolSchemas(tools));
  expect(provider.requests[1]!.messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool']);
});

test('keeps text and tool calls in one assistant message', async () => {
  const { messages, opts } = setup({
    turns: [{ text: 'Let me look', toolCalls: [{ name: 'echo', arguments: { x: 'a' } }] }, { text: 'done' }],
  });
  await runTurn(messages, 'go', opts);
  const first = messages[2] as Extract<Message, { role: 'assistant' }>;
  expect(first.content).toBe('Let me look');
  expect(first.tool_calls).toHaveLength(1);
  expect(first.tool_calls![0]!.id).toBe('call_0_0');
});

test('stores content null when the reply is tool calls only', async () => {
  const { messages, opts } = setup({
    turns: [{ toolCalls: [{ name: 'echo', arguments: { x: 'a' } }] }, { text: 'done' }],
  });
  await runTurn(messages, 'go', opts);
  expect(messages[2]).toMatchObject({ role: 'assistant', content: null });
});

test('returns an unknown tool as an error result and continues', async () => {
  const { messages, opts } = setup({
    turns: [{ toolCalls: [{ name: 'nope', arguments: {} }] }, { text: 'sorry' }],
  });
  const result = await runTurn(messages, 'go', opts);
  expect(toolMessages(messages)[0]!.content).toMatch(/^Error: unknown tool "nope"/);
  expect(result.stop).toBe('done');
  expect(messages.at(-1)).toMatchObject({ role: 'assistant', content: 'sorry' });
});

test('returns invalid JSON arguments as an error', async () => {
  const { messages, opts } = setup({ turns: [{ toolCalls: [{ name: 'echo', arguments: '{bad' }] }, { text: 'x' }] });
  await runTurn(messages, 'go', opts);
  expect(toolMessages(messages)[0]!.content).toMatch(/^Error: arguments are not valid JSON/);
  expect(echoed).toEqual([]);
});

test('returns schema failures as an error', async () => {
  const { messages, opts } = setup({ turns: [{ toolCalls: [{ name: 'echo', arguments: { x: 5 } }] }, { text: 'x' }] });
  await runTurn(messages, 'go', opts);
  expect(toolMessages(messages)[0]!.content).toMatch(/^Error: invalid arguments/);
  expect(echoed).toEqual([]);
});

test('returns thrown errors as results', async () => {
  const { messages, opts } = setup({
    turns: [{ toolCalls: [{ name: 'boom', arguments: {} }, { name: 'crash', arguments: {} }] }, { text: 'x' }],
  });
  await runTurn(messages, 'go', opts);
  expect(toolMessages(messages).map((m) => m.content)).toEqual(['Error: boom', 'Error: unexpected']);
});

test('asks before risky tools and reports a denial', async () => {
  approveAnswer = false;
  const { messages, opts } = setup({ turns: [{ toolCalls: [{ name: 'danger', arguments: {} }] }, { text: 'ok' }] });
  await runTurn(messages, 'go', opts);
  expect(approvals).toEqual([{ tool: 'danger', summary: 'do something risky' }]);
  expect(dangerRan).toBe(false);
  expect(toolMessages(messages)[0]!.content).toBe('Error: the user denied this action');
});

test('runs risky tools once approved', async () => {
  const { messages, opts } = setup({ turns: [{ toolCalls: [{ name: 'danger', arguments: {} }] }, { text: 'ok' }] });
  await runTurn(messages, 'go', opts);
  expect(dangerRan).toBe(true);
  expect(toolMessages(messages)[0]!.content).toBe('did it');
});

test('does not ask for safe tools', async () => {
  const { messages, opts } = setup({ turns: [{ toolCalls: [{ name: 'echo', arguments: { x: 'a' } }] }, { text: 'ok' }] });
  await runTurn(messages, 'go', opts);
  expect(approvals).toEqual([]);
});

test('stops at the turn limit', async () => {
  const call = { toolCalls: [{ name: 'echo', arguments: { x: 'a' } }] };
  const { provider, messages, opts } = setup({ turns: [call, call, call] }, { maxTurns: 2 });
  const result = await runTurn(messages, 'go', opts);
  expect(result.stop).toBe('max_turns');
  expect(provider.requests).toHaveLength(2);
});

test('the turn limit defaults to 50', async () => {
  const call = { toolCalls: [{ name: 'echo', arguments: { x: 'a' } }] };
  const { provider, messages, opts } = setup({ turns: Array.from({ length: 51 }, () => call) });
  const result = await runTurn(messages, 'go', opts);
  expect(result.stop).toBe('max_turns');
  expect(provider.requests).toHaveLength(50);
});

test('sums usage across model calls', async () => {
  const { messages, opts } = setup({
    turns: [
      { toolCalls: [{ name: 'echo', arguments: { x: 'a' } }], usage: { input: 10, output: 2 } },
      { text: 'ok', usage: { input: 20, output: 3 } },
    ],
  });
  const result = await runTurn(messages, 'go', opts);
  expect(result.usage).toEqual({ inputTokens: 30, outputTokens: 5 });
});

test('lets provider errors end the turn', async () => {
  const { messages, opts } = setup({ turns: [] }); // the script is exhausted at once
  await expect(runTurn(messages, 'go', opts)).rejects.toThrow(/script exhausted/);
});

test('stores an empty reply as empty text, not null', async () => {
  // The chat format allows null content only next to tool_calls; a stored
  // null without them makes every later request fail.
  const { messages, opts } = setup({ turns: [{}] });
  const result = await runTurn(messages, 'go', opts);
  expect(result.stop).toBe('done');
  expect(messages.at(-1)).toEqual({ role: 'assistant', content: '' });
});
