// The agent loop: the heart of sidekick. One call to runTurn handles one user
// message, following the six steps in docs/design.md ("Agent loop"):
//
//   1. add the user's message
//   2. check the turn limit                         (budget and context come in Milestone 3)
//   3. call the model, stream its text, collect tool calls and usage
//   4. no tool calls? the task is done
//   5. run each tool call in order; every result, error or refusal goes back to the model
//   6. go back to step 2
import { z } from 'zod';
import type { Provider } from '../providers/types';
import { toToolSchemas } from '../tools/schemas';
import type { Tool } from '../tools/types';
import type { Message, ToolCall, Usage } from '../types';

export interface AgentUI {
  /** Model text, as it streams in. */
  text(chunk: string): void;
  toolStart(call: ToolCall, summary: string): void;
  toolEnd(call: ToolCall, result: string): void;
}

/** Asks the user whether a risky tool may run (D-024). */
export type Approver = (tool: Tool, summary: string) => Promise<boolean>;

export interface AgentOptions {
  provider: Provider;
  model: string;
  tools: Tool[];
  root: string;
  approve: Approver;
  ui: AgentUI;
  /** Model calls allowed for this one message (D-032). Default 50. */
  maxTurns?: number;
  signal?: AbortSignal;
}

export interface TurnResult {
  stop: 'done' | 'max_turns';
  usage: Usage;
}

const DEFAULT_MAX_TURNS = 50; // D-015

/** Run one user message to completion. Appends every new message to `messages`. */
export async function runTurn(messages: Message[], userText: string, opts: AgentOptions): Promise<TurnResult> {
  const maxTurns = opts.maxTurns ?? DEFAULT_MAX_TURNS;
  const toolSchemas = toToolSchemas(opts.tools);
  const usage: Usage = { inputTokens: 0, outputTokens: 0 };

  // Step 1
  messages.push({ role: 'user', content: userText });

  for (let turn = 0; turn < maxTurns; turn++) {
    // Step 3: call the model. Provider errors are not caught: they end the turn.
    let text = '';
    const calls: ToolCall[] = [];
    const stream = opts.provider.stream({
      model: opts.model,
      messages: [...messages], // a snapshot: later pushes must not change what was sent
      tools: toolSchemas,
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
    for await (const event of stream) {
      if (event.type === 'text') {
        text += event.text;
        opts.ui.text(event.text);
      } else if (event.type === 'tool_call') {
        calls.push(event.call);
      } else if (event.type === 'usage') {
        usage.inputTokens += event.usage.inputTokens;
        usage.outputTokens += event.usage.outputTokens;
      }
    }

    // Text and tool calls from one reply belong in one assistant message,
    // or the next request is invalid. Content may be null only next to tool
    // calls; an empty reply is stored as '' (D-053).
    const reply: Message = { role: 'assistant', content: text === '' && calls.length > 0 ? null : text };
    if (calls.length > 0) reply.tool_calls = calls;
    messages.push(reply);

    // Step 4
    if (calls.length === 0) return { stop: 'done', usage };

    // Step 5: in order, one result per call.
    for (const call of calls) {
      const result = await runToolCall(call, opts);
      messages.push({ role: 'tool', tool_call_id: call.id, content: result });
    }
    // Step 6: loop.
  }

  // Step 2: the turn limit was reached.
  return { stop: 'max_turns', usage };
}

/** Run one tool call and return its result. Never throws: failures become
 *  "Error: ..." text, so the model can see its mistake and recover (D-027). */
async function runToolCall(call: ToolCall, opts: AgentOptions): Promise<string> {
  const name = call.function.name;
  const tool = opts.tools.find((t) => t.name === name);
  if (!tool) {
    return report(call, opts, name, `Error: unknown tool "${name}". Available tools: ${opts.tools.map((t) => t.name).join(', ')}`);
  }

  // Check the arguments: first that they are JSON, then that they fit the schema.
  let raw: unknown;
  try {
    raw = JSON.parse(call.function.arguments);
  } catch (err) {
    return report(call, opts, name, `Error: arguments are not valid JSON: ${(err as Error).message}`);
  }
  const parsed = tool.schema.safeParse(raw);
  if (!parsed.success) {
    return report(call, opts, name, `Error: invalid arguments for ${name}: ${z.prettifyError(parsed.error)}`);
  }
  const args = parsed.data;
  const summary = tool.summarize(args);
  opts.ui.toolStart(call, summary);

  // Risky tools need the user's yes.
  if (tool.risk === 'ask' && !(await opts.approve(tool, summary))) {
    return done(call, opts, 'Error: the user denied this action');
  }

  try {
    const ctx = opts.signal ? { root: opts.root, signal: opts.signal } : { root: opts.root };
    return done(call, opts, await tool.run(args, ctx));
  } catch (err) {
    return done(call, opts, `Error: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** A call that failed before it could start: show it, then its error. */
function report(call: ToolCall, opts: AgentOptions, summary: string, error: string): string {
  opts.ui.toolStart(call, summary);
  return done(call, opts, error);
}

function done(call: ToolCall, opts: AgentOptions, result: string): string {
  opts.ui.toolEnd(call, result);
  return result;
}
