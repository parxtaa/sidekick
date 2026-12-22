import { open, stat } from 'node:fs/promises';
import { z } from 'zod';
import { notFound } from './fs-errors';
import { resolveInProject } from './paths';
import { ToolError, type Tool } from './types';

const MAX_BYTES = 256 * 1024; // D-026
const BINARY_SNIFF_BYTES = 8 * 1024;

const schema = z.object({
  path: z.string().describe('File path, relative to the project folder'),
  start_line: z.number().int().positive().optional().describe('First line to return, counted from 1'),
  end_line: z.number().int().positive().optional().describe('Last line to return, inclusive'),
});

export const readFileTool: Tool<z.infer<typeof schema>> = {
  name: 'read_file',
  description:
    'Read a text file in the project. Returns the exact contents (no line numbers). ' +
    'Use start_line/end_line for part of a file.',
  schema,
  risk: 'safe',
  summarize: (a) => `read ${a.path}`,
  async run(args, ctx) {
    const file = await resolveInProject(ctx.root, args.path);
    const info = await stat(file).catch((err) => notFound(err, args.path));
    if (info.isDirectory()) throw new ToolError(`${args.path} is a folder; use bash with ls to list it`);
    if (info.size > MAX_BYTES) {
      throw new ToolError(
        `${args.path} is ${Math.ceil(info.size / 1024)} KB, over the 256 KB limit; use bash with head, tail or sed to read part of it`,
      );
    }

    const handle = await open(file);
    let buf: Buffer;
    try {
      buf = await handle.readFile();
    } finally {
      await handle.close();
    }
    if (buf.subarray(0, BINARY_SNIFF_BYTES).includes(0)) {
      throw new ToolError(`${args.path} looks like a binary file; read_file only reads text`);
    }

    const text = buf.toString('utf8');
    if (args.start_line === undefined && args.end_line === undefined) return text;

    const lines = text.split('\n');
    const start = args.start_line ?? 1;
    const end = Math.min(args.end_line ?? lines.length, lines.length);
    if (start > lines.length) throw new ToolError(`${args.path} has only ${lines.length} lines`);
    if (end < start) throw new ToolError('end_line must not be before start_line');
    return lines.slice(start - 1, end).join('\n');
  },
};
