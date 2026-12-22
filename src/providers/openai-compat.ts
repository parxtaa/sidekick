// Talks to any OpenAI-compatible /chat/completions endpoint (D-003):
// OpenRouter, Ollama, or anything else that speaks the format.
import type { ToolCall, Usage } from '../types';
import { parseSSE } from './sse';
import { ProviderError, type ChatRequest, type Provider, type StreamEvent } from './types';

export interface OpenAICompatOptions {
  baseUrl: string;
  apiKey?: string;
  /** Injected in tests (D-035); defaults to the global fetch. */
  fetch?: typeof fetch;
  headers?: Record<string, string>;
}

/** The parts of a streamed chunk we read. Everything else is ignored. */
interface Chunk {
  error?: { message?: string; code?: number | string };
  choices?: {
    delta?: {
      content?: string | null;
      tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[];
    };
    finish_reason?: string | null;
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

export class OpenAICompatProvider implements Provider {
  constructor(private opts: OpenAICompatOptions) {}

  async *stream(req: ChatRequest): AsyncIterable<StreamEvent> {
    const doFetch = this.opts.fetch ?? fetch;
    const headers: Record<string, string> = { 'content-type': 'application/json', ...this.opts.headers };
    if (this.opts.apiKey) headers['authorization'] = `Bearer ${this.opts.apiKey}`;

    const body: Record<string, unknown> = {
      model: req.model,
      messages: req.messages,
      stream: true,
      stream_options: { include_usage: true }, // ask for token counts at the end
    };
    if (req.tools.length > 0) body.tools = req.tools; // some servers reject an empty list

    const url = `${this.opts.baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const res = await doFetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: req.signal });
    if (!res.ok || !res.body) {
      const text = (await res.text().catch(() => '')).slice(0, 2000);
      throw new ProviderError(`HTTP ${res.status}: ${text || res.statusText}`, res.status);
    }

    // Tool calls arrive as fragments keyed by `index`: the first fragment has
    // the id and name, later ones add pieces of the JSON arguments.
    const calls = new Map<number, { id: string; name: string; args: string }>();
    let finishReason: string | undefined;
    let usage: Usage | undefined;

    for await (const data of parseSSE(res.body)) {
      let chunk: Chunk;
      try {
        chunk = JSON.parse(data) as Chunk;
      } catch {
        throw new ProviderError(`malformed stream data: ${data.slice(0, 200)}`); // D-029
      }
      if (chunk.error) {
        throw new ProviderError(`provider error: ${chunk.error.message ?? JSON.stringify(chunk.error)}`);
      }

      for (const choice of chunk.choices ?? []) {
        const delta = choice.delta ?? {};
        if (delta.content) yield { type: 'text', text: delta.content };
        for (const frag of delta.tool_calls ?? []) {
          const call = calls.get(frag.index) ?? { id: '', name: '', args: '' };
          if (frag.id) call.id = frag.id;
          if (frag.function?.name) call.name += frag.function.name;
          if (frag.function?.arguments) call.args += frag.function.arguments;
          calls.set(frag.index, call);
        }
        if (choice.finish_reason) finishReason = choice.finish_reason;
      }

      if (chunk.usage) {
        usage = { inputTokens: chunk.usage.prompt_tokens ?? 0, outputTokens: chunk.usage.completion_tokens ?? 0 };
      }
    }

    if (!finishReason) throw new ProviderError('stream ended early, before the model finished'); // D-029

    // D-021: whole tool calls in index order, then usage, then done.
    for (const index of [...calls.keys()].sort((a, b) => a - b)) {
      const c = calls.get(index)!;
      const call: ToolCall = {
        id: c.id || `call_${index}`,
        type: 'function',
        function: { name: c.name, arguments: c.args.trim() === '' ? '{}' : c.args }, // D-030
      };
      yield { type: 'tool_call', call };
    }
    if (usage) yield { type: 'usage', usage };
    yield { type: 'done', finishReason };
  }
}
