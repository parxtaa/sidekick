# sidekick: notes for agents

sidekick is a terminal coding agent in TypeScript. It works with any OpenAI-compatible model, asks before risky actions, and tracks cost and context. **Every part must be explainable by the owner** (the maintainer), and every choice must be written down.

## Read these first

| File | What it holds |
| --- | --- |
| [docs/design.md](docs/design.md) | The design: goals, components, milestones. The source of truth for *what* to build. |
| [DECISIONS.md](DECISIONS.md) | Every choice made so far, and why. The source of truth for *how* and *why*. Check it before changing anything. |
| `docs/superpowers/plans/` | One implementation plan per milestone, with checkbox progress. |
| `docs/specs/` | The owner's short per-feature specs (what and why), written before each feature. |

## Rule 1: Document every decision

Whenever you choose something someone could reasonably have chosen differently (a library, a default, a format, a file layout, an error behaviour, a scope cut), **add an entry to [DECISIONS.md](DECISIONS.md) in the same commit**, using the template at the top of that file.

- Never edit an accepted entry. Add a new one and mark the old one `Superseded by D-NNN`.
- If a plan or the design leaves something to the builder, deciding it counts as a decision.
- If you change behaviour that an entry describes, you need a superseding entry. If there isn't one, the change is wrong.
- Refer to decisions by number in commit messages and code comments where it helps, for example `// D-025: resolve symlinks`.
- Questions you can't decide go in **Open questions** at the end of DECISIONS.md. Don't guess.

## Rule 2: Keep code plain enough for the owner to explain

The owner reviews all code and must be able to explain it (D-047; this replaces D-005, under which the owner hand-wrote the loop and the parser). Keep code plain: no clever abstractions, no needless generics, and comments that say *why*. This matters most in `src/agent/loop.ts` and `src/providers/sse.ts`, the core of the harness.

## Hard constraints

- Node.js 20 or newer, strict TypeScript, ES modules (D-002).
- No paid API keys anywhere. Automated tests use only the scripted fake model (D-004). Never call a real model from tests.
- API keys come only from environment variables. Never write them to files, logs or session files (D-012).
- New runtime or dev dependencies need a DECISIONS.md entry (D-013).
- Build only from public documentation and our own work.
- Keep personal information out of the repo: no career goals, plans or reasons in committed files (D-041). `.claude/plan/` is private and git-ignored.
- Small commits. Commit messages say what changed and cite D-numbers where relevant.

## Commands

```bash
npm install
npm test            # vitest, scripted fake only, no network
npm run typecheck   # tsc --noEmit
npm run build       # tsup -> dist/cli.js
node dist/cli.js --provider scripted --script <file.json> -p "task"
```

## Layout

```
src/
  types.ts                  shared message / tool-call types (D-020)
  providers/                Provider interface, SSE parser, OpenAI-compatible, scripted fake, presets
  tools/                    Tool interface, path guard, read_file, write_file, edit_file, bash
  agent/                    agent loop, system prompt
  cli/                      argument parsing and the chat / one-shot entry point
test/                       mirrors src/; fixtures in test/fixtures/
```
