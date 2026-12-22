import type { z } from 'zod';

export interface ToolContext {
  /** The project folder. Every path a tool touches must stay inside it (D-007). */
  root: string;
  signal?: AbortSignal;
}

export interface Tool<A = any> {
  /** snake_case, as the model sees it (D-023). */
  name: string;
  description: string;
  /** Checks the model's arguments, and is the source of the JSON Schema (D-022). */
  schema: z.ZodType<A>;
  /** 'ask' tools need the user's approval before they run. */
  risk: 'safe' | 'ask';
  /** One line for the permission prompt and the tool log. */
  summarize(args: A): string;
  run(args: A, ctx: ToolContext): Promise<string>;
}

/** An expected failure; its message goes back to the model as the result (D-027). */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolError';
  }
}
