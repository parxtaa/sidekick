# sidekick: design

sidekick is a terminal coding agent in TypeScript that you keep a hand on: it works with any OpenAI-compatible model, asks before risky actions, and tracks cost and context. It is built to run at zero cost.

Every choice made while building it is in [DECISIONS.md](../DECISIONS.md). This document says *what* to build; DECISIONS.md says *how* and *why*.

**Success looks like:**

- A public GitHub repo with a clear README, an architecture diagram and a demo GIF.
- Installable with one command from npm.
- Every part is readable and explainable; the agent loop is small enough to rewrite from memory.
- It runs real tasks on free models, end to end.

## Goals, non-goals and anti-goals

**Goals**

- A terminal coding agent that reads, writes and edits files and runs shell commands in a project folder until a task is done.
- Works with any model behind an OpenAI-compatible chat API: OpenRouter, a local Ollama server, or any other compatible endpoint.
- Asks before risky actions, and stays inside the project folder.
- Shows tokens and cost live, and stops at a budget the user sets.
- Keeps long sessions inside the model's context window by trimming and summarizing.
- Saves sessions so they can be resumed.
- Plugs in tools from MCP servers.

**Non-goals (for now)**

- A full-screen terminal interface. Plain streaming output only.
- Turning a GitHub issue into a pull request. The design leaves room for it as a later command.
- An agent framework or SDK for other developers.
- IDE extensions, a desktop app, multiple agents working together, or web search.

**Anti-goals (failure even if it works)**

- Code nobody on the project can explain.
- A clone of an existing agent with nothing of its own.
- Anything that needs paid API keys to build, test or demo.

## Constraints

- **Zero budget.** No paid API keys. Development and tests run against a scripted fake model. Real runs use free options: OpenRouter's free models (about 50 requests a day, 20 a minute) and local models through Ollama.
- **About 4 weeks** to a working, published first version.
- **Agents write most of the code; the owner owns the design.** The owner writes the agent loop and the stream parser by hand (D-005).
- **TypeScript on Node.js.**
- **Public sources only.**

## Approaches

| Approach | What it is | Trade-off |
| --- | --- | --- |
| **A. General coding agent (chosen)** | A terminal agent: chat, file and shell tools, any model, cost control, MCP | Shows harness depth clearly; crowded space, so cost control and safety must make it stand out |
| B. Agent SDK | A library others use to build agents, with a small CLI on top | Shows API design, but hard to demo |
| C. GitHub issue to PR | A focused agent that reads an issue, writes the fix, runs tests and opens a PR | Striking demo; needs GitHub integration and a less general harness |

A comes first. C may come later as a `sidekick fix-issue` command built on the same harness (D-001).

## How it works

![Architecture: the CLI feeds the agent loop, which uses the context manager, cost and budget, the session store, providers, and the permission gate in front of the tools](architecture.png)

The CLI hands each message to the agent loop. Before every model call the loop fits the conversation into the context window and checks the budget. It streams the reply through a provider, sends each tool call through the permission gate, and saves every message to the session store.

## Components

### Agent loop

1. Add the user's message to the conversation.
2. Before each model call, check the budget and the turn limit, then fit the conversation into the context window (see Context).
3. Call the provider with the conversation and the tool list. Print text to the terminal as it streams in. Collect any tool calls and the token usage.
4. If the reply has no tool calls, the task is done: wait for the next message.
5. Otherwise run each tool call in order: check its arguments, ask permission if needed, run it, and add the result to the conversation. Errors and refusals go back to the model as results, so it can recover.
6. Go back to step 2.

The loop stops when the model stops calling tools, the turn limit (default 50) or the budget is reached, or the user presses Ctrl+C. One Ctrl+C cancels the current step (the stream and any running command); a second one exits.

### Providers

One interface: `stream(request)` returns events (text chunk, finished tool call, usage, done). Two implementations:

- **OpenAI-compatible:** calls `/chat/completions` with native `fetch` and parses the streamed reply (server-sent events) by hand, with no SDK. Presets for OpenRouter (key from `OPENROUTER_API_KEY`) and Ollama (`http://localhost:11434/v1`, no key); any other compatible endpoint works through a base URL. It asks the server to include token usage in the stream. Rate-limit and server errors (429, 5xx) are retried up to 3 times with growing waits, honouring `Retry-After`.
- **Scripted:** replays a fixed list of replies and tool calls from a file. Used for tests, and for development at no cost.

### Tools

Each tool has a name, a description, a JSON schema for its arguments, a risk level and a `run` function.

| Tool | What it does | Asks first? |
| --- | --- | --- |
| read\_file | Reads a file, optionally a line range; refuses very large files | No |
| write\_file | Creates or overwrites a file, making folders as needed | Yes, shows the new content or a diff |
| edit\_file | Replaces text that must match exactly once in the file | Yes, shows a diff |
| bash | Runs a shell command in the project folder, 120-second default timeout | Yes, shows the command |
| MCP tools | Tools from configured MCP servers, named `mcp__<server>__<tool>` | Yes, by default |

Every path must resolve inside the project folder. Long outputs are cut in the middle with a note saying how much was removed.

### Permissions

When a tool asks, the user answers **yes**, **no**, **always** (for this tool, this session) or **no, with a note** that goes back to the model as feedback. The `--auto-edits` flag approves file edits but still asks before shell commands. There is no flag that skips every prompt.

### Cost and budget

- Token usage comes from each model reply. Prices come from OpenRouter's public model list, cached on disk for a day; local models cost 0.
- After each turn, a status line shows tokens in and out, session cost and how full the context window is. `/cost` shows the full breakdown.
- `--max-cost <usd>` stops the agent before the next call once the budget is used up.
- `--price-as <model>` shows what the session would have cost on a paid model. On free models this keeps the cost feature meaningful.

### Context

Before each call, sidekick estimates the conversation's size (about 4 characters per token, corrected by the last real usage figure) against the model's context window.

1. Above 60%: old tool outputs are replaced by a one-line stub.
2. Still above 80%: the oldest part of the conversation is summarized by the model into one message. The system prompt and the most recent turns are kept as they are.

The user sees a note whenever either happens, and `/compact` runs step 2 on demand.

### Sessions

Each session is a JSONL file in `~/.sidekick/sessions/`, one line per message. `sidekick --resume` continues the latest session for the current folder, and `sidekick sessions` lists them.

### MCP

MCP servers are listed under `mcpServers` in the config (command, arguments, environment), in the same shape other tools use. sidekick starts them over stdio with the official MCP SDK, and adds their tools to the list it sends the model.

### CLI

- `sidekick` starts a chat; `sidekick -p "task"` runs one task and exits.
- Flags: `--provider`, `--model`, `--max-cost`, `--max-turns`, `--price-as`, `--auto-edits`, `--resume`.
- Commands inside a chat: `/cost`, `/model`, `/compact`, `/clear`, `/help`, `/exit`.
- The system prompt is short: the project folder, operating system, date and tool guidance. If the project has a `SIDEKICK.md` or `AGENTS.md`, it is added.

### Configuration

Flags override the project's `.sidekick.json`, which overrides `~/.sidekick/config.json`, which overrides the defaults. API keys come only from environment variables and are never written to files.

### Stack

Node.js 20 or newer, strict TypeScript, ES modules. Few dependencies: the official MCP SDK, zod to check tool arguments and config, tsup to build and vitest to test. Arguments are parsed with Node's built-in `parseArgs`, and input is read with Node's `readline`.

## Testing

Almost everything is tested against the scripted fake model, so tests are free, fast and give the same result every run.

- **Loop tests:** scripted conversations check that tool calls run in order, errors go back to the model, and the loop stops on no tool calls, the turn limit, the budget and cancellation.
- **Stream parser tests:** recorded streamed replies, including tool calls split across many chunks, a usage chunk and broken lines.
- **Tool tests:** run in a temporary folder. They check edits that match zero or several times, paths that escape the project, timeouts and cut-off output.
- **Permission, cost and context tests:** with fake answers, fixed prices and small context windows.
- **Live smoke test:** a short real task against an OpenRouter free model, run by hand before each release, never in automated runs, to save the daily free quota.

## Milestones

1. **Week 1, the core:** project setup, the provider interface with the scripted fake and the OpenAI-compatible provider, the four tools, and the agent loop. Done when a scripted session and one real free-model task both edit a file correctly.
2. **Week 2, safe and usable:** permissions with diffs, project-folder limits, output cut-offs, retries, Ctrl+C handling, sessions and resume, and the chat commands.
3. **Week 3, what stands out:** cost and token tracking, `--max-cost` and `--price-as`, context trimming and summarizing, and MCP servers.
4. **Week 4, shipping:** README with the architecture diagram and a demo GIF, and publish to npm as `sidekick-agent`.

**Working rules**

- The owner writes the agent loop and the stream parser by hand. Agents write their tests and can review them.
- Before each feature, the owner writes a short spec in `docs/specs/`: what it does and why.
- No code is merged until the owner can explain it.
- Each design choice and its trade-off goes in [DECISIONS.md](../DECISIONS.md).
- Small commits, most days.

## Left to the builder

These are decided in DECISIONS.md as they come up:

- **Default model:** a free OpenRouter model that supports tool calling (D-034).
- **Context window size:** read from OpenRouter's model list; for Ollama and custom endpoints, set in config, with a default of 32,000 tokens (D-018).
- **Shell:** commands run through the system's default shell (D-017).
- **Details:** the scripted fake's file format (D-031), how diffs are coloured, the status line's layout, and the exact retry timings.
- **License:** MIT (D-016).

Summarizing old context uses one model request, which counts against the free daily quota. Session files can hold code and command output, so they stay on the user's machine and are never uploaded.
