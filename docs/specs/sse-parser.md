# Spec: SSE parser

**What:** `parseSSE(body)` turns the raw byte stream of a streaming chat-completions response into the data string of each event, in order, and stops at `data: [DONE]`.

**Why:** Parsing the stream ourselves, rather than through an SDK, keeps sidekick to one small dependency-free provider that works with any OpenAI-compatible endpoint (D-003). The parser knows nothing about JSON; the provider (`openai-compat.ts`) parses each payload.

**Behaviour:**
- Chunks can split lines and multi-byte characters anywhere; the output is the same as if the whole body arrived at once.
- Line endings `\n`, `\r\n` and `\r` are all accepted.
- Comment lines (`: OPENROUTER PROCESSING`) and fields other than `data` are ignored.
- An event with several `data:` lines joins them with `\n`. One space after `data:` is optional and dropped.
- A final event with no trailing blank line is still yielded.

**Out of scope:** `event`, `id` and `retry` fields, and reconnection. Chat APIs don't use them.

Tests: `test/providers/sse.test.ts`.
