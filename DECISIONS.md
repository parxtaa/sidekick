# Decisions

Every design and implementation choice in sidekick, with the reason and the trade-off. It's written for anyone working on the code later, human or agent, who needs to know *why* things are the way they are before changing them.

## How to use this file

- **Add an entry for every choice** that someone could reasonably have made differently: a library, a format, a default value, a file layout, an error behaviour, a scope cut. If you had to pick, it goes here.
- **Write it in the same commit** as the code it explains.
- **Never rewrite an accepted entry.** To change a decision, add a new entry and set the old one's status to `Superseded by D-NNN`. The history of what changed is part of the record.
- **Keep entries short.** Use the template below. "Alternatives" lists only options that were actually weighed.
- **Open questions** go in the list at the end until someone decides them, then they become entries.

```markdown
## D-NNN: <decision as a short statement>
- **Date:** YYYY-MM-DD · **Status:** Accepted | Pending | Superseded by D-NNN · **Area:** <component>
- **Context:** what forced a choice.
- **Decision:** what we do.
- **Alternatives:** what else was weighed, and why not.
- **Trade-off:** what this costs us.
- **In one line:** the decision and its reason, short enough to say out loud.
```

Sources: entries D-001 to D-018 come from the design ([docs/design.md](docs/design.md), 2026-12-21). Entries from D-019 on come from the Milestone 1 plan ([docs/superpowers/plans/2026-12-21-milestone-1-core.md](docs/superpowers/plans/2026-12-21-milestone-1-core.md)) or from implementation.

---

## D-000: Record every decision in this file
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** process
- **Context:** Most of the code is written by agents across many sessions. Without a record, each new session re-argues settled choices or quietly reverses them, and the owner must be able to explain every part.
- **Decision:** One append-only log, `DECISIONS.md`, at the repo root, with numbered entries. `AGENTS.md` tells every agent to read it before changing code and to add entries in the same commit as the code.
- **Alternatives:** One file per decision (ADR folder): better for large teams, more friction for one owner. Comments in code: they get lost and can't hold alternatives.
- **Trade-off:** One file grows long; it stays searchable by `D-NNN` and area.
- **In one line:** Every trade-off has a written reason that the next contributor can find.

## D-001: Build a general terminal coding agent first (approach A)
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** scope
- **Context:** Three directions were weighed: (A) a general coding agent, (B) an agent SDK, (C) a GitHub-issue-to-PR agent.
- **Decision:** Build A. Decide later whether to add C as a `sidekick fix-issue` command on the same harness.
- **Alternatives:** B is hard to demo and shows the harness less directly. C makes a striking demo but needs GitHub integration and a narrower harness.
- **Trade-off:** It's a crowded space, so cost control and safety have to make sidekick stand out.
- **In one line:** The general agent exercises the whole harness: loop, tools, permissions, cost, context.

## D-002: TypeScript on Node.js 20+, strict, ES modules
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** stack
- **Context:** The owner's strongest stack, and the language of most current terminal agents.
- **Decision:** Node.js 20 or newer, `strict` TypeScript, ES modules only.
- **Alternatives:** Python (larger agent ecosystem, weaker for the owner), Go (fast single binary, new to the owner).
- **Trade-off:** Users need Node installed; there's no single binary.
- **In one line:** "Native `fetch`, streams and `parseArgs` in Node 20 meant almost no dependencies."

## D-003: Any OpenAI-compatible chat API, with no vendor SDK
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** providers
- **Context:** Must run on free models (OpenRouter, Ollama), and the owner should understand streaming at the wire level.
- **Decision:** One provider calls `/chat/completions` with native `fetch` and parses the server-sent events (SSE) stream by hand. It has presets for OpenRouter and Ollama, and takes a base URL for anything else.
- **Alternatives:** The OpenAI or Anthropic SDKs hide the stream format. A multi-vendor library like the Vercel AI SDK hides the agent internals the project exists to show.
- **Trade-off:** We own SSE edge cases (split chunks, tool-call deltas), and native Anthropic and Gemini APIs aren't supported directly.
- **In one line:** Tool calls arrive as fragments keyed by index; we assemble them ourselves.

## D-004: Zero budget, so a scripted fake model drives development and tests
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** testing
- **Context:** No paid API keys. OpenRouter's free tier allows about 50 requests a day and 20 a minute.
- **Decision:** A scripted provider replays fixed replies from a file. All automated tests use it. Real runs use OpenRouter free models or local Ollama. The live smoke test is run by hand before releases, never in automated runs.
- **Alternatives:** Recording and replaying real API traffic: brittle, and it needs paid traffic to record.
- **Trade-off:** Scripted tests can't catch how real models misbehave; the manual smoke test covers that partly.
- **In one line:** "The fake model makes loop tests deterministic and free."

## D-005: The owner writes the agent loop and the stream parser by hand
- **Date:** 2026-12-21 · **Status:** Superseded by D-047 · **Area:** process
- **Context:** The loop and the parser are the heart of the harness; the maintainer must know them line by line.
- **Decision:** The agent loop (`src/agent/loop.ts`) and the SSE parser (`src/providers/sse.ts`) are written by the owner. Agents may write their tests and review them, but never their implementation. No code is merged until the owner can explain it out loud.
- **Alternatives:** Agents write everything: faster, but the owner would then maintain a core they didn't write.
- **Trade-off:** Those two tasks are slower and block on the owner.
- **In one line:** Agents write the tests first, so the owner codes the core against a spec.

## D-006: Ask before risky actions, with no skip-everything flag
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** permissions
- **Decision:** Risky tools ask first. Answers: yes, no, always (this tool, this session), or no with a note that goes back to the model. `--auto-edits` approves file edits but still asks before shell commands. There is deliberately no flag that skips every prompt.
- **Alternatives:** A "yolo" flag like other agents have: convenient, but it contradicts the safety pitch.
- **Trade-off:** More prompts in long sessions.
- **In one line:** "Denials and notes are returned to the model as tool results, so it adapts instead of crashing."

## D-007: Every path must stay inside the project folder
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** tools
- **Decision:** File tools resolve each path and refuse any that end up outside the project folder. Long tool outputs are cut in the middle, with a note saying how much was removed.
- **Trade-off:** `bash` can still reach outside the folder, which is why it always asks first.
- **In one line:** See D-025 for the symlink detail.

## D-008: Cost tracking from OpenRouter's public price list
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** cost
- **Decision:** Token usage comes from each reply. Prices come from OpenRouter's model list, cached on disk for a day, and local models cost 0. A status line runs after each turn and `/cost` gives the full breakdown. `--max-cost <usd>` stops the agent before the next call; `--price-as <model>` shows what the session would have cost on a paid model.
- **Trade-off:** Prices for custom endpoints are unknown and are treated as 0.
- **In one line:** "`--price-as` keeps cost tracking meaningful on free models."

## D-009: Context management in two stages
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** context
- **Decision:** Estimate size at about 4 characters per token, corrected by the last real usage figure. Above 60% of the window, old tool outputs become one-line stubs. Still above 80%, the oldest part of the conversation is summarized by the model; the system prompt and recent turns are kept as they are. The user sees a note each time, and `/compact` forces the summary.
- **Trade-off:** A summary costs one request from the free quota.

## D-010: Sessions saved as JSONL in `~/.sidekick/sessions/`
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** sessions
- **Decision:** One file per session, one message per line. `--resume` continues the latest session for the current folder.
- **Trade-off:** Files can hold code and command output; they stay local and are never uploaded.

## D-011: MCP servers over stdio, using the official SDK
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** mcp
- **Decision:** `mcpServers` in config uses the same shape as other tools (command, args, env). Tools are named `mcp__<server>__<tool>` and ask before running by default.

## D-012: Configuration precedence, and API keys only from the environment
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** config
- **Decision:** Settings apply in this order, highest first: flags, then the project's `.sidekick.json`, then `~/.sidekick/config.json`, then defaults. API keys come only from environment variables and are never written to files.

## D-013: Minimal dependencies
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** stack
- **Decision:** Runtime dependencies are the official MCP SDK and zod. Dev dependencies are TypeScript, tsup, vitest and `@types/node`. Arguments are parsed with `node:util` `parseArgs` and input is read with `node:readline`. Any new dependency needs its own entry here.
- **In one line:** Fewer dependencies, fewer things nobody can explain.

## D-014: Plain streaming output, no full-screen interface
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** cli
- **Decision:** Print text as it streams. No TUI framework.
- **Trade-off:** Less polished than Ink-based agents; much simpler.

## D-015: Turn limit of 50 by default, and two-stage Ctrl+C
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** agent loop
- **Decision:** The loop stops at 50 model calls (see D-032 for what counts). The first Ctrl+C cancels the current step (the stream and any running command); a second Ctrl+C exits.

## D-016: MIT license, published on npm as `sidekick-agent`
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** release
- **Decision:** MIT license. The npm package is `sidekick-agent` and the binary is `sidekick`.

## D-017: Shell commands run through the system's default shell
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** tools
- **Decision:** `bash` uses `spawn(command, { shell: true })`, so it works on Linux, macOS and Windows. The default timeout is 120 seconds.
- **Trade-off:** The tool is named `bash`, but on Windows it runs `cmd.exe`.

## D-018: Default context window of 32,000 tokens for non-OpenRouter models
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** context
- **Decision:** For OpenRouter, read the window from the model list. For Ollama and custom endpoints, use the config value, defaulting to 32,000 tokens.

---

## D-019: Plan and build one milestone at a time
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** process
- **Context:** The design spans four weekly milestones covering separate subsystems.
- **Decision:** Each milestone gets its own plan in `docs/superpowers/plans/`. The Milestone 1 plan covers setup, providers, the four tools, the loop and a minimal CLI.
- **Alternatives:** One plan for everything: too long to review, and later weeks would be planned before week 1 teaches anything.
- **Trade-off:** Later plans must re-read the earlier code; this file keeps them consistent.

## D-020: Messages are stored internally in OpenAI chat format
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** types
- **Context:** The only real provider speaks the OpenAI chat format.
- **Decision:** `Message` in `src/types.ts` mirrors the OpenAI shape: `system`, `user`, `assistant` with optional `tool_calls`, and `tool` with `tool_call_id`. Tool-call `arguments` stay a JSON string until the loop parses them.
- **Alternatives:** A neutral internal format with adapters: needed only if a native non-OpenAI provider is added (YAGNI).
- **Trade-off:** Adding a native Anthropic provider later means writing a translation layer then.
- **In one line:** "No translation layer until a second wire format exists."

## D-021: Providers emit a small event union, and tool calls arrive whole
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** providers
- **Decision:** `Provider.stream(req)` returns an `AsyncIterable<StreamEvent>`, where `StreamEvent` is `text | tool_call | usage | done`. Text events come as they arrive. At the end of the stream, in order: every assembled `tool_call` (sorted by index), then `usage` if the server sent it, then exactly one `done`.
- **Alternatives:** Emitting tool-call argument fragments: the loop would then have to do the assembly, mixing two jobs.
- **Trade-off:** No live display of tool arguments while they stream.

## D-022: Tool arguments defined once in zod v4, with JSON Schema generated from it
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** tools
- **Decision:** Each tool defines a zod schema. The JSON Schema sent to the model comes from `z.toJSONSchema()` (with the `$schema` key removed), and the same zod schema checks the model's arguments.
- **Alternatives:** Writing JSON Schema by hand and checking it with ajv: two sources of truth and one more dependency.
- **Trade-off:** Ties us to zod v4's JSON Schema output.

## D-023: Names the model sees use snake_case
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** tools
- **Decision:** Tool names and argument names are snake_case (`read_file`, `old_text`, `start_line`, `timeout_seconds`). TypeScript code stays camelCase.
- **Trade-off:** Small mapping inside each tool's `run`.

## D-024: A minimal yes/no gate and the path guard move into week 1
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** permissions
- **Context:** The design puts permissions in week 2, but week 1 is only done when a real free model edits a real file, and an unguarded `bash` run is unacceptable.
- **Decision:** Week 1 ships the path guard and a plain `[y/N]` prompt for tools with `risk: 'ask'`. Week 2 adds diffs, "always", "no, with a note" and `--auto-edits` on top of the same `Approver` interface.
- **Trade-off:** About a day of week-2 work moves earlier.

## D-025: The path guard resolves symlinks
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** tools
- **Context:** A symlink inside the project can point outside it; a plain `path.resolve` check misses that.
- **Decision:** `resolveInProject` resolves the path, takes the `realpath` of its nearest existing ancestor (the file itself may not exist yet), and requires the result to equal the project root's realpath or start with it plus a path separator.
- **Trade-off:** One extra filesystem call per tool use.
- **In one line:** "The `startsWith(root + sep)` check also stops `/proj-evil` from passing as inside `/proj`."

## D-026: `read_file` returns raw text without line numbers, and refuses files over 256 KB and binary files
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** tools
- **Decision:** It returns the exact text (or a 1-based, inclusive line range). It refuses files over 256 KB, and files with a NUL byte in their first 8 KB (treated as binary). Error messages suggest using `bash` with `head` or `sed` instead.
- **Alternatives:** `cat -n`-style line numbers help the model cite lines, but models copy the prefixes into `edit_file`'s `old_text`, which then fails to match.
- **Trade-off:** The model has to count lines itself when it asks for ranges.

## D-027: Tool failures are returned to the model as results
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** agent loop
- **Decision:** Unknown tools, invalid JSON, schema failures, thrown errors and user denials all become a `tool` message whose content starts with `Error: `. Only provider errors end the turn.
- **In one line:** "The model can recover from its own mistakes only if it sees them."

## D-028: How `bash` reports results and timeouts
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** tools
- **Decision:** Output is stdout and stderr combined in arrival order, in the form `exit code N` + newline + output (`(no output)` when empty). A non-zero exit is a normal result, not an error. `timeout_seconds` is optional, defaults to 120 and is capped at 600. On POSIX the command is spawned `detached` and the timeout kills the whole process group (`process.kill(-pid)`), so background children don't keep the pipe open. On Windows it calls `child.kill()`.
- **Trade-off:** Process-tree cleanup on Windows is weaker.

## D-029: Malformed streams and mid-stream errors throw `ProviderError`
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** providers
- **Decision:** A non-2xx response, a `data:` line that isn't valid JSON, an `{"error": ...}` object in the stream, or a stream that ends with no `finish_reason` all throw `ProviderError`. Nothing is silently skipped.
- **Alternatives:** Skipping bad lines: it could silently drop half a tool call.
- **Trade-off:** One glitchy chunk fails the request (retries come in week 2).

## D-030: Empty tool-call arguments are normalized to `{}`
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** providers
- **Context:** Some models send `""` as the arguments for tools that take none.
- **Decision:** The OpenAI-compatible provider replaces empty or whitespace-only argument strings with `"{}"`.

## D-031: Format of the scripted fake model
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** testing
- **Decision:** It reads a JSON file `{ "turns": [ { "text"?, "toolCalls"?: [{ "name", "arguments" }], "usage"?: { "input", "output" } } ] }`, checked with zod. `arguments` is an object (stringified for the model) or a raw string (to test invalid JSON). Call ids are `call_<turnIndex>_<callIndex>`, counted from 0. `finishReason` is `tool_calls` when the turn has calls and `stop` otherwise. When the turns run out, it throws `script exhausted`.
- **Alternatives:** YAML (needs a dependency), or a TypeScript module (can't be passed with `--script`).

## D-032: The turn limit counts model calls per user message
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** agent loop
- **Decision:** `maxTurns` (default 50) counts provider calls inside a single `runTurn`, and resets with each new user message. Reaching it ends with `stop: 'max_turns'`.

## D-033: Ollama needs an explicit `--model`
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** providers
- **Decision:** There is no default Ollama model. The CLI errors with a hint to run `ollama list`.
- **Alternatives:** A hard-coded default such as a 7B coder model, which may not be installed.

## D-034: Default OpenRouter model: `z-ai/glm-5.3:free`
- **Date:** 2026-12-21, decided 2026-12-22 · **Status:** Accepted (live smoke test still to be run; see `docs/smoke-test.md`) · **Area:** providers
- **Context:** The default must be free and support tool calling.
- **Decision:** `z-ai/glm-5.3:free`. On 2026-12-22, `https://openrouter.ai/api/v1/models` listed 14 free models with `tools` in `supported_parameters`. GLM is a model family built for coding and tool use, and this one has a 1M-token context.
- **Alternatives:** `~z-ai/glm-latest:free` (an alias that can change under us, so we use a fixed version); `nvidia/nemotron-3-ultra-550b-a55b:free` and `google/gemma-4-31b-it:free` (fallbacks if the smoke test fails); `scaledown/toolcall:free` (tuned for tool calls, unknown at coding).
- **Trade-off:** Free models come and go. If this one disappears or fails the smoke test, record a new entry that replaces this one.
- **In one line:** A pinned, coding-focused free model, chosen from the live list and not from memory.

## D-035: Provider tests use an injected `fetch` and recorded SSE fixtures
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** testing
- **Decision:** `OpenAICompatProvider` accepts an optional `fetch` in its constructor. Tests pass a fake that returns a `Response` built from fixture text in `test/fixtures/sse/`.
- **Alternatives:** A local HTTP server or `msw`: more moving parts, or a new dependency.

## D-036: tsup bundles, and TypeScript uses `moduleResolution: "bundler"`
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** stack
- **Decision:** tsup bundles `src/cli/main.ts` into `dist/cli.js` with a `#!/usr/bin/env node` banner. tsconfig uses `module: "preserve"` and `moduleResolution: "bundler"`, so imports need no `.js` extensions. `tsc --noEmit` is used only for type checking.
- **Alternatives:** `NodeNext` with `.js` extensions in every import: correct for unbundled output, but noisy.

## D-037: Model text goes to stdout; everything else goes to stderr
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** cli
- **Decision:** Streamed model text is written to stdout. Tool lines, permission prompts, notes and errors go to stderr, so `sidekick -p "..." > out.txt` captures only the answer.

## D-038: Exit codes for one-shot mode
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** cli
- **Decision:** `0` when done, `1` on a provider or runtime error, `2` on bad flags, `3` when the turn limit is reached.

## D-039: End of input at a permission prompt counts as "no"
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** permissions
- **Decision:** If stdin closes while sidekick is asking, the answer is no. Piped input such as `printf 'y\n'` still works, which is how the end-to-end test approves actions.

## D-040: A custom endpoint's key comes from `SIDEKICK_API_KEY`
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** config
- **Decision:** `--provider custom --base-url <url>` reads an optional key from `SIDEKICK_API_KEY`. OpenRouter uses `OPENROUTER_API_KEY`. Ollama needs no key.

---

## D-041: The private design doc stays out of the repo; `docs/design.md` is the public design
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** process
- **Context:** The original design doc (`.claude/plan/`) mixes the technical design with the owner's personal reasons for the project. The repo should hold only project information.
- **Decision:** `.claude/plan/` is git-ignored. `docs/design.md` is a copy with only the technical content (goals, components, testing, milestones), and is the spec that plans and agents cite. Committed files must not mention the owner's personal or career goals.
- **Alternatives:** Committing the original as it is (exposes personal intent), or no design doc in the repo (future agents would lose the spec).
- **Trade-off:** Two copies can drift. `docs/design.md` is the one that's maintained; the private copy is history.
- **In one line:** The repo carries the project, not the person's plans.

---

## Open questions

- None right now. (Q-1, about committing the design doc, was resolved by D-041.)

## D-042: `@types/node` is pinned to Node 20's types
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** stack
- **Context:** Development happens on a newer Node (26), but the floor is Node 20 (D-002). Types for the newest Node would let APIs that don't exist on Node 20 pass the type check.
- **Decision:** `@types/node@^20`. Raise it only together with `engines.node`.
- **Trade-off:** Newer Node APIs aren't available in types, which is the point.
- **In one line:** The type checker enforces the minimum Node version.

## D-043: Toolchain versions at project start
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** stack
- **Decision:** The latest major versions at setup: TypeScript 7, tsup 9, vitest 5, zod 4. `skipLibCheck` is on, so a type bug inside a dependency can't block our type check.
- **Trade-off:** Newer majors have fewer examples online. They were the current releases, and nothing older was needed.

## D-044: File tools refuse unclear input instead of guessing
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** tools
- **Decision:** `edit_file` refuses an empty `old_text` (it would "match" everywhere) and points to `write_file`. `read_file` refuses a folder (pointing to `bash` with `ls`), a `start_line` past the end of the file, and an `end_line` before `start_line`. An `end_line` past the end is cut to the last line. `write_file` reports its size in bytes, not characters. Missing files become `file not found: <path>` through a shared `notFound` helper.
- **Alternatives:** Treating an empty `old_text` as "insert at the start", or returning an empty string for out-of-range lines: both hide the model's mistake.
- **In one line:** Every refusal says what to do instead, so the model can correct itself (D-027).

## D-045: `bash` details: no stdin, a 2-second grace after killing, no exit code once stopped
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** tools
- **Decision:** Commands get no stdin (`stdio: 'ignore'`), so anything that waits for input sees end-of-file instead of hanging; the description tells the model to use non-interactive flags. After a timeout or cancel, the tool waits for the pipes to close, but at most 2 seconds, in case a process escaped the group (for example with `setsid`). A stopped command returns `timed out after Ns` or `cancelled`, then whatever it printed, with no exit code.
- **Alternatives:** Passing the terminal's stdin through: commands like `git commit` would open an editor and freeze the agent.
- **Trade-off:** Commands that need input can't be run; that is intended.
- **In one line:** A tool call must always come back, even if the command misbehaves.

## D-046: CLI arguments and system prompt details
- **Date:** 2026-12-21 · **Status:** Accepted · **Area:** cli
- **Decision:**
  - Provider names live in `src/providers/names.ts`, so parsing arguments doesn't load the network code. `presets.ts` imports them from there.
  - Stray positional arguments are refused: a task must be given with `-p`, so a mistyped flag can't quietly become a prompt.
  - `--help` / `-h` print usage.
  - The system prompt has three short parts (role, environment, eight working rules), with project notes last under `# Project notes`.
- **Alternatives:** `sidekick "task"` as a shortcut for `-p`: handy, but it hides mistyped flags.
- **Trade-off:** Typing `-p` every time.
- **In one line:** Short prompts suit small free models; strict arguments fail loudly.

## D-047: Agents write the loop and the parser too; the owner reviews them
- **Date:** 2026-12-22 · **Status:** Accepted · **Area:** process
- **Context:** D-005 kept `src/agent/loop.ts` and `src/providers/sse.ts` for the owner to write by hand. The owner decided to drop that rule.
- **Decision:** Agents may write every file, including those two. The owner reviews them. "No code is merged until the owner can explain it" still holds, so these files must stay especially plain and well commented.
- **Alternatives:** Keep D-005 (slower, owner writes both), or the owner writes only the loop.
- **Trade-off:** The owner learns the core by reading and reviewing instead of writing.
- **In one line:** The owner reviews everything; nobody's hand is reserved for a file.

## D-048: Provider wiring details
- **Date:** 2026-12-22 · **Status:** Accepted · **Area:** providers
- **Decision:**
  - `--base-url` also overrides the OpenRouter and Ollama defaults, for example Ollama on another machine.
  - `--provider custom` needs `--model` as well as `--base-url`: there's no sensible default.
  - OpenRouter requests carry `X-Title: sidekick`, so usage shows up under the app name in its dashboard.
  - Tool-call names are joined from fragments, like arguments, because some servers split names too.
  - A missing call id falls back to `call_<index>`.
  - Error bodies are cut to 2,000 characters.
- **Trade-off:** None worth noting; these are small defaults.

## D-049: Each model request gets a snapshot of the conversation
- **Date:** 2026-12-22 · **Status:** Accepted · **Area:** agent loop
- **Context:** The loop keeps adding to one `messages` array. Passing that same array to the provider meant a recorded request changed after it was sent (a test caught this).
- **Decision:** `runTurn` passes `[...messages]` in each request. The copy is shallow: messages themselves are never changed after they're added.
- **Trade-off:** One array copy per model call, which costs nothing next to a network call.
- **In one line:** A request is a record of what was sent, so it must not change afterwards.

## D-050: How the loop shows tool calls that fail before they start
- **Date:** 2026-12-22 · **Status:** Accepted · **Area:** agent loop
- **Decision:** For unknown tools, bad JSON and schema failures, the UI still gets `toolStart` (with the tool's name as the summary) followed by `toolEnd` with the error, so the user sees every call the model tried. Unknown-tool errors list the available tools to help the model recover. A summary comes from `tool.summarize`, and only after the arguments are valid.

## D-051: How the CLI shows a session
- **Date:** 2026-12-22 · **Status:** Accepted · **Area:** cli
- **Decision:**
  - Each tool call prints `→ <summary>` on stderr. Only failed results are shown to the user, as their first line; successful results go to the model only.
  - Before any stderr line, a half-finished stdout line is ended with a newline.
  - When stdin isn't a terminal, each answer read is echoed to stderr, so a piped session's log reads like a typed one.
  - Chat mode prints one header line (model and folder) and the prompt `> `. `/exit` or end of input quits.
  - A provider error in chat mode is printed, and the chat goes on.
  - Unexpected crashes print the stack trace and exit 1.
- **Alternatives:** Printing every tool result: noisy, and file contents would scroll past.
- **Trade-off:** Users can't see what a successful `read_file` or `bash` returned (week 2's diffs and output display can revisit this).
- **In one line:** The terminal shows what the agent is doing, not everything it reads.

## D-052: `bash` commands don't get sidekick's API keys
- **Date:** 2026-12-22 · **Status:** Accepted · **Area:** tools
- **Context:** Final review: commands inherited `OPENROUTER_API_KEY` and `SIDEKICK_API_KEY`. A prompt injection in a repo file could get the model to print or send them, for example `env > notes.txt`, or the same thing disguised.
- **Decision:** `bash` runs with our environment minus the variables in `SECRET_ENV_VARS`. Everything else (`PATH`, `HOME`, other tools' variables) is passed through.
- **Alternatives:** An empty or minimal environment: safer, but breaks ordinary commands like `npm test`.
- **Trade-off:** A command can't call OpenRouter with our key, and shouldn't need to.
- **In one line:** The agent's own credentials never reach the code the model writes.

## D-053: An empty model reply is stored as `''`
- **Date:** 2026-12-22 · **Status:** Accepted · **Area:** agent loop
- **Context:** Final review: free models sometimes reply with nothing. We stored `content: null` without `tool_calls`, which the chat format doesn't allow, so every later request in the chat could fail with HTTP 400.
- **Decision:** `content` is `null` only when the reply has tool calls and no text. Otherwise it's the text, even if empty.

## D-054: Network failures become `ProviderError` with their cause
- **Date:** 2026-12-22 · **Status:** Accepted · **Area:** providers
- **Context:** Final review: a refused connection showed only `error: fetch failed`, and a dropped stream escaped as a plain `TypeError`.
- **Decision:** Failures from `fetch` become `ProviderError("could not reach <url>: … (CODE)")`. Failures while reading the stream become `ProviderError("connection lost while streaming the reply: …")`. Our own `ProviderError`s and `AbortError` (cancellation) pass through unchanged. Week-2 retries can rely on `ProviderError` for every provider failure.

## D-055: Minimal Ctrl+C for Milestone 1: stop everything and exit 130
- **Date:** 2026-12-22 · **Status:** Accepted · **Area:** cli
- **Context:** Final review: in a terminal, readline swallowed Ctrl+C, so the agent kept going, and `bash` commands, being in their own process group (D-028), would be left running after sidekick exited.
- **Decision:** Ctrl+C (readline's `SIGINT` in a terminal, the process's `SIGINT` otherwise) kills every running command's process group, prints `interrupted` and exits with 130. `bash` keeps a set of running commands for this, and `killRunningCommands()` also runs on process exit.
- **Alternatives:** The design's two-stage Ctrl+C (first press cancels the step, second exits) is still the goal for week 2 (D-015); this is the safe minimum until then.
- **Trade-off:** One Ctrl+C ends the whole session for now.
- **In one line:** Interrupting the agent must never leave a process behind.

## D-056: Dangling symlinks are refused by the path guard
- **Date:** 2026-12-22 · **Status:** Accepted · **Area:** tools
- **Context:** Final review: `realpath` reports a dangling symlink as missing, so D-025's "nearest existing ancestor" walk accepted `link -> /outside/new.txt`, and `write_file` then created a file outside the project.
- **Decision:** While walking up past missing parts, `resolveInProject` checks each with `lstat`. If one is a symlink, its target doesn't exist and the path is refused. This adds to D-025 without replacing it.
- **Trade-off:** A dangling link that points inside the project is refused too; that's rare and harmless.
- **In one line:** If we can't see where a link leads, we don't follow it.

## D-057: README screenshots are real output of scripted sessions
- **Date:** 2026-12-22 · **Status:** Accepted · **Area:** docs
- **Context:** The README needs pictures of sidekick at work, but no paid key is allowed (D-004) and a free model's output changes from run to run.
- **Decision:** The screenshots in `docs/screenshots/` are the verbatim terminal output of the built CLI running the scripts in `docs/demo/` with `--provider scripted`. Only colour is added, by line type (tool lines, prompts, errors). The README says that the sessions are scripted, and anyone can reproduce them.
- **Alternatives:** A real free-model session: more convincing, but not reproducible and not possible without a key on the build machine. Hand-drawn mock-ups: they could drift from what the program prints.
- **Trade-off:** The screenshots show what the harness does, not how well a particular model codes. A real-model GIF is planned for the release (design, week 4).
- **In one line:** Every picture in the README is something the program actually printed.

## D-058: Public repository; `main` changes only through pull requests
- **Date:** 2026-12-22 · **Status:** Accepted · **Area:** process
- **Context:** GitHub only allows branch protection on private repositories for paid accounts, and nothing stopped a direct or force push to `main`.
- **Decision:** The repository is public. `main` is protected. Every change arrives through a pull request, and the rule applies to admins too. Force pushes and deleting the branch are blocked. Merging needs no approving review, because GitHub doesn't let an author approve their own pull request and the project has one maintainer. No status checks are required yet, because there's no CI.
- **Alternatives:** GitHub Pro to keep the repository private: costs money for no project benefit. Requiring one approval: would block the sole maintainer from merging.
- **Trade-off:** Code and history are visible to everyone (private files stay git-ignored, D-041). Without CI, a pull request can be merged with failing tests. Add a required check once CI exists.
- **In one line:** `main` only changes through a pull request, and the repository is public because that's what makes free protection possible.
