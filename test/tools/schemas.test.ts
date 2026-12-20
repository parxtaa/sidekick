import { expect, test } from 'vitest';
import { z } from 'zod';
import { toToolSchemas } from '../../src/tools/schemas';
import type { Tool } from '../../src/tools/types';

test('turns a zod schema into an OpenAI tool schema', () => {
  const tool: Tool<{ path: string }> = {
    name: 'demo',
    description: 'd',
    risk: 'safe',
    schema: z.object({ path: z.string().describe('p') }),
    summarize: () => '',
    run: async () => '',
  };
  const [s] = toToolSchemas([tool]);
  expect(s).toMatchObject({
    type: 'function',
    function: {
      name: 'demo',
      description: 'd',
      parameters: { type: 'object', properties: { path: { type: 'string', description: 'p' } }, required: ['path'] },
    },
  });
  expect(s!.function.parameters).not.toHaveProperty('$schema');
});
