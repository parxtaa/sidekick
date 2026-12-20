# Milestone 1 (the core) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Read [AGENTS.md](../../../AGENTS.md) and [DECISIONS.md](../../../DECISIONS.md) before starting any task.**

**Goal:** A working `sidekick` CLI that runs a chat or one-shot task against the scripted fake model or a real OpenAI-compatible model, using four file and shell tools and a yes/no permission prompt. Milestone 1 is done when a scripted session and one real free-model task both edit a file correctly.

**Architecture:** `cli/main.ts` collects the user's message and calls `agent/loop.ts` `runTurn`. `runTurn` calls a `Provider` (OpenAI-compatible over `fetch` + a hand-written SSE parser, or the scripted fake), streams its text out, and runs each tool call through a permission check and a `Tool` (path-guarded file tools and `bash`). Every error inside a tool goes back to the model as a result.

**Tech Stack:** Node.js ≥ 20, TypeScript (strict, ESM), zod v4, tsup, vitest. No other dependencies.

**Spec:** [docs/design.md](../../design.md). Decisions this plan relies on: D-019 to D-040 in [DECISIONS.md](../../../DECISIONS.md).

## Global Constraints

- Node.js 20 or newer, strict TypeScript, ES modules. `"engines": { "node": ">=20" }`.
- Dependencies: runtime `zod` (v4) only; dev `typescript`, `tsup`, `vitest`, `@types/node`. The MCP SDK is added in Milestone 3, not now. Any other package needs a DECISIONS.md entry.
- Arguments are parsed with `node:util` `parseArgs` and input is read with `node:readline`.
- No paid API keys. Automated tests use only the scripted fake and injected `fetch`; no test touches the network.
- API keys come only from environment variables (`OPENROUTER_API_KEY`, `SIDEKICK_API_KEY`) and are never written to files.
- **The owner writes the implementations of `src/agent/loop.ts` (Task 7) and `src/providers/sse.ts` (Task 3).** Agents write those tests only and then stop for the owner.
- Package name `sidekick-agent`, binary `sidekick`, MIT license.
- Default turn limit 50; `bash` default timeout 120 seconds.
- **Every task ends with a "record decisions" step.** Any choice not already in DECISIONS.md gets a new entry in the same commit.

## Review Focus

1. **A symlink inside the project pointing outside it** must be refused by every file tool, just like `../` (test in Task 4).
2. **`edit_file` with `$&`, `$1` or `$$` in `new_text`** must insert those characters literally. `String.prototype.replace` treats them as special patterns (test in Task 5).
3. **A `bash` command that leaves a background child holding stdout** (`sleep 30 & wait`) must still time out on time (test in Task 6).
4. **A stream that drops before `finish_reason`, or sends an `{"error":…}` object mid-stream** (OpenRouter does this on rate limits), must raise `ProviderError`, never pass as an empty reply (test in Task 3).
5. **A reply with both text and tool calls** must keep both in one assistant message, so the next request is valid (test in Task 7).

---

## File Structure

```
package.json  tsconfig.json  tsup.config.ts  .gitignore  LICENSE
src/types.ts                     Message, ToolCall, ToolSchema, Usage (D-020)
src/providers/types.ts           Provider, ChatRequest, StreamEvent, ProviderError (D-021)
src/providers/scripted.ts        ScriptedProvider (D-031)
src/providers/sse.ts             parseSSE: OWNER WRITES
src/providers/openai-compat.ts   OpenAICompatProvider (D-003, D-029, D-030, D-035)
src/providers/presets.ts         resolveProvider, DEFAULT_OPENROUTER_MODEL (D-033, D-034, D-040)
src/tools/types.ts               Tool, ToolContext, ToolError
src/tools/paths.ts               resolveInProject (D-025)
src/tools/schemas.ts             toToolSchemas (D-022)
src/tools/read-file.ts  write-file.ts  edit-file.ts  bash.ts
src/tools/index.ts               builtinTools()
src/agent/loop.ts                runTurn: OWNER WRITES
src/agent/system-prompt.ts       buildSystemPrompt, loadProjectNotes
src/cli/args.ts                  parseCliArgs
src/cli/main.ts                  entry point: chat and -p modes
test/…                           mirrors src/; fixtures in test/fixtures/
docs/smoke-test.md               manual live-test procedure
```

---

### Task 1: Project scaffold and the scripted fake model

**Files:**
- Create: `package.json`, `tsconfig.json`, `tsup.config.ts`, `.gitignore`, `LICENSE`, `src/types.ts`, `src/providers/types.ts`, `src/providers/scripted.ts`
- Test: `test/providers/scripted.test.ts`

**Interfaces:**
- Produces (`src/types.ts`):
  ```ts
  export type ToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };
  export type Message =
    | { role: 'system'; content: string }
    | { role: 'user'; content: string }
    | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
    | { role: 'tool'; tool_call_id: string; content: string };
  export type ToolSchema = { type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } };
  export type Usage = { inputTokens: number; outputTokens: number };
  ```
- Produces (`src/providers/types.ts`):
  ```ts
  export interface ChatRequest { model: string; messages: Message[]; tools: ToolSchema[]; signal?: AbortSignal }
  export type StreamEvent =
    | { type: 'text'; text: string }
    | { type: 'tool_call'; call: ToolCall }
    | { type: 'usage'; usage: Usage }
    | { type: 'done'; finishReason: string };
  export interface Provider { stream(req: ChatRequest): AsyncIterable<StreamEvent> }
  export class ProviderError extends Error { constructor(message: string, public status?: number) }
  ```
- Produces (`src/providers/scripted.ts`): `class ScriptedProvider implements Provider` with `constructor(script: Script)`, `static fromFile(path: string): Promise<ScriptedProvider>`, `readonly requests: ChatRequest[]` (every request received, for test assertions), and exported `type Script` (the D-031 shape).

- [ ] **Step 1: Install dependencies** (the repo already exists, on branch `milestone-1-core`)

```bash
npm init -y
npm i zod@^4
npm i -D typescript tsup vitest @types/node
```
Then edit `package.json`: `"name": "sidekick-agent"`, `"type": "module"`, `"bin": { "sidekick": "dist/cli.js" }`, `"files": ["dist"]`, `"engines": { "node": ">=20" }`, `"license": "MIT"`, scripts `build: tsup`, `test: vitest run`, `typecheck: tsc --noEmit`.
`tsconfig.json`: `target ES2022`, `module preserve`, `moduleResolution bundler`, `strict`, `noUncheckedIndexedAccess`, `noEmit`, `types: ["node"]`, include `src` and `test` (D-036).
`tsup.config.ts`: entry `{ cli: 'src/cli/main.ts' }`, format `esm`, target `node20`, `banner: { js: '#!/usr/bin/env node' }`, `clean: true`.
`.gitignore`: already created with the first commit (`node_modules/`, `dist/`, `*.log`, `.claude/plan/`, `.claude/settings.local.json`, `.superpowers/`).
`LICENSE`: MIT, copyright 2026 Parthasarathy.

- [ ] **Step 2: Write the failing test**

```ts
// test/providers/scripted.test.ts
const req = { model: 'm', messages: [], tools: [] };
const collect = async (it: AsyncIterable<StreamEvent>) => { const out = []; for await (const e of it) out.push(e); return out; };

test('replays turns in order', async () => {
  const p = new ScriptedProvider({ turns: [
    { text: 'Hi', usage: { input: 10, output: 2 } },
    { toolCalls: [{ name: 'read_file', arguments: { path: 'a.txt' } }] },
  ]});
  expect(await collect(p.stream(req))).toEqual([
    { type: 'text', text: 'Hi' },
    { type: 'usage', usage: { inputTokens: 10, outputTokens: 2 } },
    { type: 'done', finishReason: 'stop' },
  ]);
  expect(await collect(p.stream(req))).toEqual([
    { type: 'tool_call', call: { id: 'call_1_0', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.txt"}' } } },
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

test('fromFile rejects a malformed script', async () => {
  // write {"turns":[{"toolCalls":[{}]}]} to a temp file
  await expect(ScriptedProvider.fromFile(file)).rejects.toThrow(/invalid script/);
});
```

- [ ] **Step 3: Run it and confirm it fails.** Run: `npx vitest run test/providers/scripted.test.ts`. Expected: FAIL, module `src/providers/scripted` not found.

- [ ] **Step 4: Implement `src/types.ts`, `src/providers/types.ts` and `src/providers/scripted.ts`** as given in Interfaces. Event order per turn: text (if any), tool calls, usage (if any), done (D-021, D-031). Validate the script with a zod schema; `fromFile` wraps zod's message in `invalid script: …`.

- [ ] **Step 5: Run the tests and typecheck.** Run: `npm test && npm run typecheck`. Expected: 4 passed, no type errors.

- [ ] **Step 6: Record decisions.** Add an entry for anything you chose that isn't in D-019 to D-040 (for example the exact zod or vitest version, if that mattered).

- [ ] **Step 7: Commit** (include `AGENTS.md`, `CLAUDE.md`, `DECISIONS.md`, `docs/` in this first commit)

```bash
git add -A && git commit -m "scaffold project and scripted fake model (D-031, D-036)"
```

---

### Task 2: Tool interface, path guard and schema generation

**Files:**
- Create: `src/tools/types.ts`, `src/tools/paths.ts`, `src/tools/schemas.ts`
- Test: `test/tools/paths.test.ts`, `test/tools/schemas.test.ts`

**Interfaces:**
- Consumes: `ToolSchema` from `src/types.ts`.
- Produces:
  ```ts
  // src/tools/types.ts
  export interface ToolContext { root: string; signal?: AbortSignal }
  export interface Tool<A = any> {
    name: string; description: string; schema: z.ZodType<A>;
    risk: 'safe' | 'ask';
    summarize(args: A): string;            // one line, shown in the prompt and the tool log
    run(args: A, ctx: ToolContext): Promise<string>;
  }
  export class ToolError extends Error {}
  // src/tools/paths.ts
  export function resolveInProject(root: string, p: string): Promise<string>;  // absolute path, or throws ToolError
  // src/tools/schemas.ts
  export function toToolSchemas(tools: Tool[]): ToolSchema[];
  ```

- [ ] **Step 1: Write the failing tests** (each test makes a fresh `fs.mkdtemp` root)

```ts
// test/tools/paths.test.ts
test('allows relative and absolute paths inside the root', async () => {
  expect(await resolveInProject(root, 'src/a.ts')).toBe(path.join(realRoot, 'src/a.ts'));
  expect(await resolveInProject(root, path.join(root, 'b.txt'))).toBe(path.join(realRoot, 'b.txt'));
  expect(await resolveInProject(root, '.')).toBe(realRoot);
});
test('allows a new file in folders that do not exist yet', async () => {
  expect(await resolveInProject(root, 'new/deep/c.txt')).toBe(path.join(realRoot, 'new/deep/c.txt'));
});
test('refuses paths that escape the root', async () => {
  await expect(resolveInProject(root, '../x')).rejects.toThrow(ToolError);
  await expect(resolveInProject(root, '/etc/passwd')).rejects.toThrow(/outside the project/);
});
test('refuses a sibling folder whose name starts with the root name', async () => {
  // root = /tmp/abc, target = /tmp/abc-evil/x
  await expect(resolveInProject(root, root + '-evil/x')).rejects.toThrow(/outside the project/);
});
test('refuses a symlink that points outside the root', async () => {   // Review Focus 1
  await fs.symlink(outsideDir, path.join(root, 'link'));
  await expect(resolveInProject(root, 'link/secret.txt')).rejects.toThrow(/outside the project/);
});

// test/tools/schemas.test.ts
test('turns a zod schema into an OpenAI tool schema', () => {
  const tool = { name: 'demo', description: 'd', risk: 'safe', schema: z.object({ path: z.string().describe('p') }), summarize: () => '', run: async () => '' };
  const [s] = toToolSchemas([tool]);
  expect(s).toMatchObject({ type: 'function', function: { name: 'demo', description: 'd',
    parameters: { type: 'object', properties: { path: { type: 'string', description: 'p' } }, required: ['path'] } } });
  expect(s.function.parameters).not.toHaveProperty('$schema');
});
```
(`realRoot = await fs.realpath(root)`: on macOS `/tmp` is a symlink.)

- [ ] **Step 2: Run and confirm failure.** Run: `npx vitest run test/tools`. Expected: FAIL, modules not found.

- [ ] **Step 3: Implement.** `resolveInProject` follows D-025: `path.resolve(root, p)`, walk up to the nearest existing ancestor, `fs.realpath` it, re-append the remaining segments, and compare with `fs.realpath(root)` using `=== realRoot || startsWith(realRoot + path.sep)`. The error message is `path "<p>" is outside the project folder`. `toToolSchemas` uses `z.toJSONSchema(tool.schema)` and deletes `$schema` (D-022).

- [ ] **Step 4: Run the tests and typecheck.** Run: `npm test && npm run typecheck`. Expected: all pass.

- [ ] **Step 5: Record decisions, then commit.** `git commit -m "add tool interface, path guard and schema generation (D-022, D-025)"`

---

### Task 3: SSE parser (the owner writes the implementation)

**Files:**
- Create: `src/providers/sse.ts` (**owner**), `docs/specs/sse-parser.md` (**owner**, short: what and why)
- Test: `test/providers/sse.test.ts` (agent)

**Interfaces:**
- Produces: `export function parseSSE(body: ReadableStream<Uint8Array>): AsyncGenerator<string>`. It yields the payload of each event (multiple `data:` lines joined with `\n`), skips comment lines (`:` prefix) and other fields, and stops at `[DONE]`.

- [ ] **Step 1 (agent): Write the failing tests.** Helper `streamOf(...chunks: (string | Uint8Array)[])` builds a `ReadableStream` that sends each chunk separately.

```ts
const all = async (s: ReadableStream<Uint8Array>) => { const out: string[] = []; for await (const d of parseSSE(s)) out.push(d); return out; };
test('joins events split across chunks', async () =>
  expect(await all(streamOf('data: {"a"', ':1}\n\ndata: {"b":2}\n\n'))).toEqual(['{"a":1}', '{"b":2}']));
test('ignores comments and blank lines', async () =>
  expect(await all(streamOf(': OPENROUTER PROCESSING\n\n\ndata: x\n\n'))).toEqual(['x']));
test('handles CRLF line endings', async () =>
  expect(await all(streamOf('data: x\r\n\r\n'))).toEqual(['x']));
test('stops at [DONE]', async () =>
  expect(await all(streamOf('data: a\n\ndata: [DONE]\n\ndata: b\n\n'))).toEqual(['a']));
test('flushes a final event with no trailing blank line', async () =>
  expect(await all(streamOf('data: a'))).toEqual(['a']));
test('joins multi-line data with \\n', async () =>
  expect(await all(streamOf('data: a\ndata: b\n\n'))).toEqual(['a\nb']));
test('decodes a UTF-8 character split across chunks', async () => {
  const bytes = new TextEncoder().encode('data: é\n\n');   // é is 2 bytes, at index 6–7
  expect(await all(streamOf(bytes.slice(0, 7), bytes.slice(7)))).toEqual(['é']);
});
```

- [ ] **Step 2 (agent): Run and confirm failure, commit the tests, then STOP.** Run: `npx vitest run test/providers/sse.test.ts`. Expected: FAIL. Commit with `git commit -m "add SSE parser tests (owner implements, D-005)"`, then hand over to the owner.

- [ ] **Step 3 (owner): Write `docs/specs/sse-parser.md` and implement `parseSSE`.** Hint, not code: use `TextDecoder` with `{ stream: true }`, keep a line buffer, and dispatch on a blank line.

- [ ] **Step 4: Run the tests.** Run: `npx vitest run test/providers/sse.test.ts`. Expected: 7 passed.

- [ ] **Step 5 (agent): Review the owner's code** against the tests and the SSE spec (field `data:` with an optional single space after the colon). Report findings; don't rewrite it.

- [ ] **Step 6: Record decisions, then commit.** `git commit -m "implement SSE parser"`

---

### Task 4: OpenAI-compatible provider and presets

**Files:**
- Create: `src/providers/openai-compat.ts`, `src/providers/presets.ts`, `test/fixtures/sse/text-and-usage.sse`, `tool-calls-split.sse`, `empty-args.sse`, `error-midstream.sse`, `malformed.sse`, `dropped.sse`
- Test: `test/providers/openai-compat.test.ts`, `test/providers/presets.test.ts`

**Interfaces:**
- Consumes: `parseSSE` (Task 3), `Provider`/`StreamEvent`/`ProviderError` (Task 1), `ScriptedProvider.fromFile` (Task 1).
- Produces:
  ```ts
  export class OpenAICompatProvider implements Provider {
    constructor(opts: { baseUrl: string; apiKey?: string; fetch?: typeof fetch; headers?: Record<string, string> });
  }
  export const DEFAULT_OPENROUTER_MODEL: string;   // placeholder now; Task 9 picks the real id (D-034)
  export type ProviderName = 'openrouter' | 'ollama' | 'custom' | 'scripted';
  export function resolveProvider(o: { provider: ProviderName; model?: string; baseUrl?: string; script?: string; env: NodeJS.ProcessEnv }):
    Promise<{ provider: Provider; model: string }>;
  ```

- [ ] **Step 1: Write the fixtures.** These are real-shaped OpenRouter streams.
  - `text-and-usage.sse`: deltas `"Hel"`, `"lo"`; a chunk with `finish_reason: "stop"`; then a chunk with `choices: []` and `usage: { prompt_tokens: 12, completion_tokens: 3 }`; then `[DONE]`.
  - `tool-calls-split.sse`: two tool calls at index 0 and 1, interleaved, each split across at least 3 argument fragments; `id` and `name` only on the first fragment; `finish_reason: "tool_calls"`.
  - `empty-args.sse`: one call with `arguments: ""`.
  - `error-midstream.sse`: one text delta, then `data: {"error":{"message":"Rate limit exceeded","code":429}}`.
  - `malformed.sse`: `data: {not json`.
  - `dropped.sse`: one text delta and no `finish_reason`, no `[DONE]`.

- [ ] **Step 2: Write the failing tests.** `fakeFetch(fixture, status = 200)` records `(url, init)` and returns `new Response(text, { status })`.

```ts
test('sends a streaming request with usage enabled', async () => {
  await collect(new OpenAICompatProvider({ baseUrl: 'https://x/v1', apiKey: 'k', fetch: f }).stream(req));
  expect(f.url).toBe('https://x/v1/chat/completions');
  expect(f.headers.authorization).toBe('Bearer k');
  expect(f.body).toMatchObject({ model: 'm', stream: true, stream_options: { include_usage: true } });
});
test('omits tools when the list is empty', …expect(f.body).not.toHaveProperty('tools'));
test('streams text, then usage, then done', async () =>
  expect(await collect(p('text-and-usage'))).toEqual([
    { type: 'text', text: 'Hel' }, { type: 'text', text: 'lo' },
    { type: 'usage', usage: { inputTokens: 12, outputTokens: 3 } }, { type: 'done', finishReason: 'stop' }]));
test('assembles two tool calls split across chunks', async () => {
  const calls = (await collect(p('tool-calls-split'))).filter(e => e.type === 'tool_call');
  expect(calls.map(c => c.call.function.name)).toEqual(['read_file', 'bash']);
  expect(calls.map(c => JSON.parse(c.call.function.arguments))).toEqual([{ path: 'a.txt' }, { command: 'ls -la' }]);
});
test('normalizes empty arguments to {}', …arguments === '{}');                         // D-030
test('throws ProviderError with status and body on non-2xx', …status 401, message contains the body);
test('throws on an error object mid-stream', …rejects /Rate limit exceeded/);           // Review Focus 4
test('throws on a malformed data line', …rejects /malformed/);                        // D-029
test('throws when the stream ends before finish_reason', …rejects /ended early/);     // Review Focus 4

// test/providers/presets.test.ts
test('openrouter needs OPENROUTER_API_KEY', …rejects /OPENROUTER_API_KEY/);
test('openrouter defaults the model', …model === DEFAULT_OPENROUTER_MODEL);
test('ollama needs --model', …rejects /ollama list/);                                 // D-033
test('custom needs --base-url', …rejects /--base-url/);
test('scripted needs --script', …rejects /--script/);
```

- [ ] **Step 3: Run and confirm failure.** Run: `npx vitest run test/providers`. Expected: the new tests fail.

- [ ] **Step 4: Implement.** In `OpenAICompatProvider.stream`: POST JSON, passing `req.signal` to `fetch`; on `!res.ok`, throw `ProviderError(\`HTTP ${status}: ${body}\`, status)`. Then `for await (const data of parseSSE(res.body))`:
  - Parse the JSON (`malformed stream data: …` on failure) and throw if it has `.error`.
  - For each choice delta, yield text as it arrives and merge `tool_calls` fragments into a `Map<index, {id, name, args}>`.
  - Remember `finish_reason` and `usage`.

  After the loop, if there was no `finish_reason`, throw `stream ended early`. Otherwise yield the calls sorted by index (empty args become `{}`), then usage, then done (D-021).

  Presets: OpenRouter's base is `https://openrouter.ai/api/v1` with key `OPENROUTER_API_KEY`, plus the header `X-Title: sidekick` (add `HTTP-Referer` with the GitHub URL once the repo is public). Ollama's base is `http://localhost:11434/v1` with no key. Custom uses `--base-url` with optional key `SIDEKICK_API_KEY` (D-040). Scripted uses `ScriptedProvider.fromFile`, with model `scripted`. Set `DEFAULT_OPENROUTER_MODEL` to a placeholder for now; Task 9 replaces it.

- [ ] **Step 5: Run the tests and typecheck.** Expected: all pass.

- [ ] **Step 6: Record decisions** (for example the attribution headers, if you keep them), **then commit.** `git commit -m "add OpenAI-compatible provider and presets (D-021, D-029, D-030)"`

---

### Task 5: `read_file`, `write_file`, `edit_file`

**Files:**
- Create: `src/tools/read-file.ts`, `src/tools/write-file.ts`, `src/tools/edit-file.ts`
- Test: `test/tools/file-tools.test.ts`

**Interfaces:**
- Consumes: `Tool`, `ToolError`, `resolveInProject` (Task 2).
- Produces: `export const readFileTool: Tool<{ path: string; start_line?: number; end_line?: number }>` (risk `safe`); `writeFileTool: Tool<{ path: string; content: string }>` (risk `ask`, summary `write <path> (<n> bytes)`); `editFileTool: Tool<{ path: string; old_text: string; new_text: string }>` (risk `ask`, summary `edit <path>`).

- [ ] **Step 1: Write the failing tests** (temp root; `ctx = { root }`)

```ts
test('read_file returns raw text', …'a\nb\nc\nd' → 'a\nb\nc\nd');
test('read_file returns a 1-based inclusive line range', …{ start_line: 2, end_line: 3 } → 'b\nc');
test('read_file refuses files over 256 KB', …rejects /256 KB/);                       // D-026
test('read_file refuses binary files', …file with a \0 byte → rejects /binary/);
test('read_file reports a missing file', …rejects /not found/);
test('write_file creates folders and reports bytes', …'a/b/c.txt', 'hello' → 'Wrote 5 bytes to a/b/c.txt', file content 'hello');
test('write_file overwrites', …);
test('edit_file replaces exactly one match', …'x = 1\ny = 2' old 'y = 2' new 'y = 3' → file 'x = 1\ny = 3', result 'Edited a.txt');
test('edit_file refuses zero matches', …rejects /not found in a.txt/);
test('edit_file refuses several matches', …'aa' old 'a' → rejects /matches 2 times/);
test('edit_file inserts $ patterns literally', async () => {                           // Review Focus 2
  // file 'cost = X', old 'X', new "$& $1 $$" → file 'cost = $& $1 $$'
});
test('file tools refuse paths outside the project', …'../x' → rejects /outside the project/);
```

- [ ] **Step 2: Run and confirm failure.**

- [ ] **Step 3: Implement.** Every tool calls `resolveInProject` first. `read_file` uses `fs.stat` for the size check, then checks the first 8 KB for `\0` (D-026). `edit_file` counts matches with `split(old_text).length - 1`, and replaces with `content.slice(0, i) + new_text + content.slice(i + old_text.length)`, never `String.replace`. Error messages say what to do next, for example: `old_text matches 2 times in a.txt; include more surrounding lines so it matches once`.

- [ ] **Step 4: Run the tests and typecheck.** Expected: all pass.

- [ ] **Step 5: Record decisions, then commit.** `git commit -m "add read_file, write_file and edit_file (D-026)"`

---

### Task 6: `bash` and the built-in tool list

**Files:**
- Create: `src/tools/bash.ts`, `src/tools/index.ts`
- Test: `test/tools/bash.test.ts`

**Interfaces:**
- Produces: `bashTool: Tool<{ command: string; timeout_seconds?: number }>` (risk `ask`, summary = the command). `export function builtinTools(): Tool[]` returns `[readFileTool, writeFileTool, editFileTool, bashTool]`.

- [ ] **Step 1: Write the failing tests** (POSIX-only tests use `test.skipIf(process.platform === 'win32')`)

```ts
test('returns the exit code and combined output', …'echo out; echo err 1>&2; exit 3' → starts with 'exit code 3\n', contains 'out' and 'err');
test('runs in the project folder', …'pwd' → contains realRoot);
test('says (no output) when there is none', …'true' → 'exit code 0\n(no output)');
test('times out and kills the command', …{ command: 'sleep 30', timeout_seconds: 1 } → /timed out after 1s/, takes < 5 s);
test('timeout also kills background children holding stdout', …'sleep 30 & wait', timeout 1 → returns in < 5 s);  // Review Focus 3
test('stops when the signal aborts', …abort after 200 ms → /cancelled/);
test('rejects timeout_seconds above 600', …bashTool.schema.safeParse({ command: 'x', timeout_seconds: 601 }).success === false);
test('builtinTools lists the four tools', …names ['read_file','write_file','edit_file','bash']);
```

- [ ] **Step 2: Run and confirm failure.**

- [ ] **Step 3: Implement as D-017 and D-028 describe:** `spawn(command, { shell: true, cwd: root, detached: process.platform !== 'win32' })`. Collect stdout and stderr chunks into one array in arrival order. On timeout or abort, kill the group (`process.kill(-child.pid, 'SIGKILL')` on POSIX, `child.kill()` on Windows) and resolve on `close`.

- [ ] **Step 4: Run the tests and typecheck.** Expected: all pass.

- [ ] **Step 5: Record decisions, then commit.** `git commit -m "add bash tool and built-in tool list (D-017, D-028)"`

---

### Task 7: Agent loop (the owner writes the implementation)

**Files:**
- Create: `src/agent/loop.ts` (**owner**), `docs/specs/agent-loop.md` (**owner**)
- Test: `test/agent/loop.test.ts` (agent)

**Interfaces:**
- Consumes: `Provider`, `ScriptedProvider` (Task 1), `Tool`, `ToolError`, `toToolSchemas` (Task 2).
- Produces:
  ```ts
  export interface AgentUI { text(chunk: string): void; toolStart(call: ToolCall, summary: string): void; toolEnd(call: ToolCall, result: string): void }
  export type Approver = (tool: Tool, summary: string) => Promise<boolean>;
  export interface AgentOptions { provider: Provider; model: string; tools: Tool[]; root: string; approve: Approver; ui: AgentUI; maxTurns?: number; signal?: AbortSignal }
  export interface TurnResult { stop: 'done' | 'max_turns'; usage: Usage }
  export function runTurn(messages: Message[], userText: string, opts: AgentOptions): Promise<TurnResult>;  // appends to messages
  ```

- [ ] **Step 1 (agent): Write the failing tests.** The test file defines an `echo` tool (`risk: 'safe'`, schema `{ x: string }`, returns `echo:<x>` and records calls), a `danger` tool (`risk: 'ask'`), and a `boom` tool that throws `new ToolError('boom')`. `ui` is a recorder.

```ts
test('stops when the reply has no tool calls', …turns [{ text: 'Hi' }] → stop 'done'; roles ['system','user','assistant']; last content 'Hi'; ui.text got 'Hi');
test('runs tool calls in order and feeds results back', …turn 0 calls echo {x:'a'}, echo {x:'b'}; turn 1 text 'ok'
  → echo order ['a','b']; tool messages { tool_call_id: 'call_0_0', content: 'echo:a' }, { tool_call_id: 'call_0_1', content: 'echo:b' }; stop 'done');
test('keeps text and tool calls in one assistant message', …turn 0 { text: 'Let me look', toolCalls: [echo] }
  → that assistant message has content 'Let me look' and tool_calls.length 1);                   // Review Focus 5
test('stores content null when the reply is tool calls only', …);
test('returns an unknown tool as an error result', …/^Error: unknown tool "nope"/; the loop continues to the final text);
test('returns invalid JSON arguments as an error', …arguments '{bad' → /^Error: arguments are not valid JSON/);
test('returns schema failures as an error', …echo {x: 5} → /^Error: invalid arguments/);
test('returns thrown errors as results', …boom → 'Error: boom');                              // D-027
test('asks before risky tools and reports a denial', …approve → false: content 'Error: the user denied this action', danger not run, approve called with (dangerTool, its summary));
test('does not ask for safe tools', …approve never called for echo);
test('stops at the turn limit', …maxTurns 2, script of 3 tool-calling turns → stop 'max_turns', provider.requests.length 2);   // D-032
test('sends the tool schemas on every call', …provider.requests[0].tools equals toToolSchemas(tools));
test('sums usage across model calls', …usages {10,2} + {20,3} → { inputTokens: 30, outputTokens: 5 });
```
Seed `messages` with `[{ role: 'system', content: 'sys' }]` in each test.

- [ ] **Step 2 (agent): Run and confirm failure, commit the tests, then STOP for the owner.** `git commit -m "add agent loop tests (owner implements, D-005)"`

- [ ] **Step 3 (owner): Write `docs/specs/agent-loop.md`, then implement `runTurn`.** Follow the six steps in the design's "Agent loop" section, the result strings above, and D-027 and D-032.

- [ ] **Step 4: Run the tests and typecheck.** Expected: 13 passed.

- [ ] **Step 5 (agent): Review the owner's code.** Report findings only.

- [ ] **Step 6: Record decisions, then commit.** `git commit -m "implement agent loop"`

---

### Task 8: System prompt and the CLI

**Files:**
- Create: `src/agent/system-prompt.ts`, `src/cli/args.ts`, `src/cli/main.ts`
- Test: `test/agent/system-prompt.test.ts`, `test/cli/args.test.ts`

**Interfaces:**
- Consumes: `runTurn`, `AgentUI`, `Approver` (Task 7), `resolveProvider` (Task 4), `builtinTools` (Task 6).
- Produces:
  ```ts
  export function buildSystemPrompt(o: { root: string; platform: string; date: string; notes?: string }): string;
  export function loadProjectNotes(root: string): Promise<string | undefined>;   // SIDEKICK.md, else AGENTS.md
  export interface CliOptions { provider: ProviderName; model?: string; baseUrl?: string; script?: string; maxTurns: number; prompt?: string }
  export function parseCliArgs(argv: string[]): CliOptions;   // throws UsageError
  export class UsageError extends Error {}
  ```

- [ ] **Step 1: Write the failing tests**

```ts
test('system prompt names the folder, platform and date', …contains root, 'linux', '2026-12-21');
test('system prompt appends project notes', …notes 'Use pnpm' → contains '# Project notes\nUse pnpm');
test('loadProjectNotes prefers SIDEKICK.md over AGENTS.md', …);
test('loadProjectNotes returns undefined when neither exists', …);
test('parses -p and defaults', …['-p','fix it'] → { provider: 'openrouter', maxTurns: 50, prompt: 'fix it' });
test('parses provider flags', …['--provider','ollama','--model','qwen','--max-turns','5'] → …);
test('rejects a bad --max-turns', …'0' and 'x' → throws /--max-turns/);
test('rejects an unknown provider', …throws /--provider/);
test('rejects unknown flags', …['--yolo'] → throws UsageError);
```

- [ ] **Step 2: Run and confirm failure.**

- [ ] **Step 3: Implement.**
  - The system prompt is short: who sidekick is, the project folder, platform and date, and tool guidance (read before editing, `edit_file` needs an exact unique match, prefer `edit_file` to rewriting whole files, keep commands non-interactive). Project notes go last.
  - `parseCliArgs` uses `parseArgs` with `strict: true` and these options: `provider`, `model`, `base-url`, `script`, `max-turns`, `p` (prompt, alias `--prompt`), `help`.
  - `main.ts` does the wiring:
    - Build the provider, tools and system prompt.
    - The UI writes model text to stdout and tool lines (`→ <summary>`) to stderr (D-037).
    - The approver asks `Allow <tool>: <summary>? [y/N] ` on stderr through one shared `readline` interface; anything but `y` or `yes`, and end of input, means no (D-039).
    - Chat mode loops on `> `, with `/exit` or end of input ending it.
    - `-p` runs one turn and exits with the D-038 code.
    - `ProviderError` prints `error: <message>` to stderr, and in chat mode the chat goes on.

- [ ] **Step 4: Run the tests, typecheck and build.** Run: `npm test && npm run typecheck && npm run build`. Expected: all pass; `dist/cli.js` exists and starts with `#!/usr/bin/env node`.

- [ ] **Step 5: Record decisions** (for example the exact wording of the system prompt, if you deviate), **then commit.** `git commit -m "add system prompt and CLI (D-037, D-038, D-039)"`

---

### Task 9: End-to-end check, live smoke test, default model

**Files:**
- Create: `test/e2e/cli.test.ts`, `test/fixtures/scripts/write-hello.json`, `docs/smoke-test.md`
- Modify: `src/providers/presets.ts` (`DEFAULT_OPENROUTER_MODEL`), `DECISIONS.md` (D-034 → Accepted)

- [ ] **Step 1: Write the end-to-end test.** `beforeAll` runs `npm run build`. The script `write-hello.json` is turn 0 `write_file { path: 'hello.txt', content: 'hi\n' }`, then turn 1 text `Done.`.

```ts
test('scripted session writes a file after approval', …spawn node dist/cli.js --provider scripted --script <abs> -p "make hello"
  with cwd = temp dir, stdin 'y\n' → exit 0, hello.txt === 'hi\n', stdout contains 'Done.', stderr contains 'Allow write_file');
test('denied write leaves no file', …stdin 'n\n' → exit 0, hello.txt absent);
test('closed stdin counts as no', …stdin ends immediately → hello.txt absent);              // D-039
test('bad flag exits 2', …['--nope'] → exit 2);                                            // D-038
```

- [ ] **Step 2: Run it.** Run: `npx vitest run test/e2e`. Expected: 4 passed. This proves the first half of the milestone's done criterion.

- [ ] **Step 3: Pick the default model (D-034).** Run: `curl -s https://openrouter.ai/api/v1/models | jq -r '.data[] | select(.id|endswith(":free")) | select(.supported_parameters|index("tools")) | "\(.id)\t\(.context_length)"'`. Pick a coding-capable model with the largest context, set `DEFAULT_OPENROUTER_MODEL`, and update the `presets.test.ts` expectation if it hard-codes the id.

- [ ] **Step 4 (owner, by hand): Live smoke test.** Write `docs/smoke-test.md` with this procedure and run it once:
  ```bash
  mkdir -p /tmp/sk-smoke && cd /tmp/sk-smoke && printf 'def add(a, b):\n    return a - b\n' > calc.py
  OPENROUTER_API_KEY=… node ~/Projects/sidekick/dist/cli.js -p "Fix the bug in calc.py so add returns the sum."
  ```
  Expected: the model reads `calc.py`, asks to edit it, and after `y` the file says `return a + b`. If the model fails, try the next candidate from Step 3. This costs a few of the 50 free daily requests.

- [ ] **Step 5: Record decisions.** Mark D-034 Accepted with the chosen model id and the date. Record anything the smoke test taught you (for example a model that ignored tools), and note the result in `docs/smoke-test.md`.

- [ ] **Step 6: Commit.** `git commit -m "add end-to-end test, smoke test procedure and default model (D-034)"`

Milestone 1 is done when both halves of the done criterion pass. The next plan (Milestone 2: safe and usable) starts from DECISIONS.md D-024, the week-2 additions to the `Approver`.
