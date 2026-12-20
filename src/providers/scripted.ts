// A fake model that replays a fixed script. Used by every automated test
// and for development at no cost (D-004). File format: D-031.
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import type { ChatRequest, Provider, StreamEvent } from './types';

const scriptSchema = z.object({
  turns: z.array(
    z.object({
      text: z.string().optional(),
      toolCalls: z
        .array(
          z.object({
            name: z.string(),
            // An object is sent as JSON; a raw string is sent as is, to test bad JSON.
            arguments: z.union([z.record(z.string(), z.unknown()), z.string()]),
          }),
        )
        .optional(),
      usage: z.object({ input: z.number(), output: z.number() }).optional(),
    }),
  ),
});

export type Script = z.infer<typeof scriptSchema>;

export class ScriptedProvider implements Provider {
  /** Every request received, in order, so tests can inspect them. */
  readonly requests: ChatRequest[] = [];
  private next = 0;

  constructor(private script: Script) {}

  static async fromFile(file: string): Promise<ScriptedProvider> {
    const raw: unknown = JSON.parse(await readFile(file, 'utf8'));
    const parsed = scriptSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`invalid script ${file}: ${z.prettifyError(parsed.error)}`);
    }
    return new ScriptedProvider(parsed.data);
  }

  async *stream(req: ChatRequest): AsyncIterable<StreamEvent> {
    this.requests.push(req);
    const turnIndex = this.next++;
    const turn = this.script.turns[turnIndex];
    if (!turn) throw new Error(`script exhausted after ${this.script.turns.length} turns`);

    if (turn.text) yield { type: 'text', text: turn.text };

    const calls = turn.toolCalls ?? [];
    for (const [i, c] of calls.entries()) {
      const args = typeof c.arguments === 'string' ? c.arguments : JSON.stringify(c.arguments);
      yield {
        type: 'tool_call',
        call: { id: `call_${turnIndex}_${i}`, type: 'function', function: { name: c.name, arguments: args } },
      };
    }

    if (turn.usage) {
      yield { type: 'usage', usage: { inputTokens: turn.usage.input, outputTokens: turn.usage.output } };
    }
    yield { type: 'done', finishReason: calls.length > 0 ? 'tool_calls' : 'stop' };
  }
}
