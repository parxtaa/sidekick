import type { Message, ToolCall, ToolSchema, Usage } from '../types';

export interface ChatRequest {
  model: string;
  messages: Message[];
  tools: ToolSchema[];
  signal?: AbortSignal;
}

// D-021: text arrives as it streams; at the end come every tool call
// (whole, in index order), then usage if known, then exactly one `done`.
export type StreamEvent =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; call: ToolCall }
  | { type: 'usage'; usage: Usage }
  | { type: 'done'; finishReason: string };

export interface Provider {
  stream(req: ChatRequest): AsyncIterable<StreamEvent>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}
