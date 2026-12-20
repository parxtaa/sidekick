import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { resolveInProject } from './paths';
import type { Tool } from './types';

const schema = z.object({
  path: z.string().describe('File path, relative to the project folder'),
  content: z.string().describe('The complete new contents of the file'),
});

export const writeFileTool: Tool<z.infer<typeof schema>> = {
  name: 'write_file',
  description:
    'Create a file, or replace a whole file, with the given contents. Creates folders as needed. ' +
    'To change part of an existing file, use edit_file instead.',
  schema,
  risk: 'ask',
  summarize: (a) => `write ${a.path} (${Buffer.byteLength(a.content)} bytes)`,
  async run(args, ctx) {
    const file = await resolveInProject(ctx.root, args.path);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, args.content);
    return `Wrote ${Buffer.byteLength(args.content)} bytes to ${args.path}`;
  },
};
