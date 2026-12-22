import { z } from 'zod';
import type { ToolSchema } from '../types';
import type { Tool } from './types';

/** The tool list in the shape the chat API expects (D-022). */
export function toToolSchemas(tools: Tool[]): ToolSchema[] {
  return tools.map((tool) => {
    const { $schema: _drop, ...parameters } = z.toJSONSchema(tool.schema) as Record<string, unknown>;
    return {
      type: 'function',
      function: { name: tool.name, description: tool.description, parameters },
    };
  });
}
