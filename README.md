# sidekick

A terminal coding agent you keep a hand on. It reads, edits and runs code in your project with any OpenAI-compatible model, asks before every edit and command, and keeps its file tools inside the project folder. It is built to run at zero cost: on free OpenRouter models, on a local Ollama model, or on a scripted fake model for development.

![sidekick fixing a bug: it reads calc.js, asks before editing it, asks before running the test, then reports the fix](docs/screenshots/fix-bug.png)

> **Status: early (Milestone 1 of 4).** The agent loop, the four tools, permission prompts and the OpenAI-compatible provider work and are tested. Cost tracking, context management, saved sessions and MCP tools are planned ([roadmap](#roadmap)). It is not on npm yet.

## What it does

- **Works with any OpenAI-compatible chat API.** Presets for OpenRouter and Ollama, or any other endpoint by URL. Streaming is parsed by hand with `fetch`; there is no vendor SDK.
- **Asks before it acts.** Reading files is free; writing, editing and shell commands each need a `y`. A "no" goes back to the model as a result, so it changes course instead of crashing. There is no flag to skip every prompt.
- **Keeps its file tools in the project folder.** Every path they get is resolved, symlinks included, and anything that leads outside the folder is refused. Shell commands start in the project folder but are not confined to it, so read each one before you approve it.
- **Keeps your keys to itself.** API keys come only from environment variables, are never written to disk, and are removed from the environment of the commands it runs.
- **Recovers from its own mistakes.** Unknown tools, bad arguments, edits that don't match and failed commands all go back to the model as readable errors.

## Safety in practice

The project folder limit and the permission prompt, in a scripted session:

![The model tries to write ../notes.txt and is refused as outside the project folder; it then asks to run rm -rf build, the user answers n, and the model asks how to proceed](docs/screenshots/safety.png)

## Install

sidekick runs on Node.js 20 or newer. Until it is published, install it from source, which needs Node.js 22.18 or newer for the build tools (D-058):

```bash
git clone https://github.com/parxtaa/sidekick.git
cd sidekick
npm install
npm run build
npm link          # puts `sidekick` on your PATH
```

## Use

With a free OpenRouter key (from <https://openrouter.ai/keys>):

```bash
export OPENROUTER_API_KEY=...
cd your-project
sidekick                                  # start a chat; /exit to quit
sidekick -p "Fix the failing test in src/math.test.ts"   # one task, then exit
```

With a local model through Ollama:

```bash
sidekick --provider ollama --model qwen3-coder
```

With any other OpenAI-compatible endpoint (an optional key goes in `SIDEKICK_API_KEY`):

```bash
sidekick --provider custom --base-url http://localhost:8080/v1 --model my-model
```

Without any model at all, replaying a script. This is how the screenshots above were made:

```bash
sidekick --provider scripted --script docs/demo/fix-bug.json -p "Fix the bug in calc.js"
```

![sidekick --help output listing the options](docs/screenshots/help.png)

The default OpenRouter model is `z-ai/glm-5.3:free`; pick another with `--model`. Model text goes to stdout and everything else (tool lines, prompts, errors) to stderr, so `sidekick -p "..." > answer.txt` keeps only the answer.

**Exit codes for `-p`:** `0` done, `1` provider or runtime error, `2` bad arguments, `3` turn limit reached, `130` interrupted with Ctrl+C.

## Tools

| Tool | What it does | Asks first? |
| --- | --- | --- |
| `read_file` | Reads a text file, or a range of lines; refuses binary files and files over 256 KB | No |
| `write_file` | Creates or replaces a file, making folders as needed | Yes |
| `edit_file` | Replaces text that must match exactly once in the file | Yes |
| `bash` | Runs a shell command in the project folder; 120-second default timeout, which also stops anything the command started | Yes |

## How it works

![Architecture: the CLI feeds the agent loop, which uses the context manager, cost and budget, the session store, providers, and the permission gate in front of the tools](docs/architecture.png)

The CLI hands each message to the agent loop ([src/agent/loop.ts](src/agent/loop.ts)). The loop sends the conversation and the tool list to a provider, prints the reply as it streams in, runs each tool call through the permission check, adds the results to the conversation, and repeats until the model answers without calling a tool or the turn limit (50 by default) is reached. The diagram also shows the parts still to come: the context manager, cost and budget, and the session store.

- [docs/design.md](docs/design.md): the full design.
- [DECISIONS.md](DECISIONS.md): every design choice so far, with its reason and trade-off.

## Develop

```bash
npm test            # 110 tests; scripted fake model only, no network, no keys
npm run typecheck
npm run build
```

Building and testing need Node.js 22.18 or newer (D-058).

Before changing anything, read [AGENTS.md](AGENTS.md) (the working rules) and [DECISIONS.md](DECISIONS.md). Every choice that someone could reasonably have made differently gets an entry in DECISIONS.md, in the same commit as the code.

A live check against a real free model is described in [docs/smoke-test.md](docs/smoke-test.md). It is run by hand and never by the automated tests.

## Roadmap

1. **The core** (done): providers, the four tools, the agent loop, the CLI.
2. **Safe and usable:** diffs in permission prompts, "always allow" and "no, with a note", `--auto-edits`, output limits, retries, two-stage Ctrl+C, saved sessions and `--resume`, chat commands.
3. **Cost and context:** live token and cost tracking, `--max-cost` and `--price-as`, trimming and summarizing long conversations, MCP tools.
4. **Release:** publish to npm as `sidekick-agent`.

## License

MIT. See [LICENSE](LICENSE).
