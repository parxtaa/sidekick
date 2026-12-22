# Spec: agent loop

**What:** `runTurn(messages, userText, opts)` takes one user message, calls the model and runs its tool calls again and again until the model answers without calling a tool, or until the turn limit. It appends every new message to `messages`, and returns why it stopped and the tokens used.

**Why:** This is the whole agent. Everything else (providers, tools, permissions, and later cost and context) plugs into this one loop, so it must stay small and readable.

**Behaviour:**
- One assistant message per model reply, holding both its text (or `null`) and its tool calls.
- Tool calls run in the order the model sent them. Each gets exactly one `tool` message with the matching `tool_call_id`.
- Unknown tools, bad JSON, schema failures, thrown errors and user denials become results that start with `Error: ` (D-027). Only provider errors end the turn.
- Tools with `risk: 'ask'` run only after `approve` returns true.
- The turn limit counts model calls for this message, 50 by default (D-032), and ends with `stop: 'max_turns'`.
- Usage is summed over every model call in the turn.

**Later milestones:** the budget check and context trimming go before each model call (step 2), and Ctrl+C cancels through `signal`.

Tests: `test/agent/loop.test.ts`.
