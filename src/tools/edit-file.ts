import { readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { notFound } from './fs-errors';
import { resolveInProject } from './paths';
import { ToolError, type Tool } from './types';

const schema = z.object({
  path: z.string().describe('File path, relative to the project folder'),
  old_text: z.string().describe('Exact text to replace; must appear exactly once in the file'),
  new_text: z.string().describe('Text to put in its place'),
});

export const editFileTool: Tool<z.infer<typeof schema>> = {
  name: 'edit_file',
  description:
    'Replace one exact piece of text in a file. old_text must match exactly once, including whitespace; ' +
    'include a few surrounding lines to make it unique. Read the file first.',
  schema,
  risk: 'ask',
  summarize: (a) => `edit ${a.path}`,
  async run(args, ctx) {
    if (args.old_text === '') throw new ToolError('old_text is empty; use write_file to create a file');
    const file = await resolveInProject(ctx.root, args.path);
    const content = await readFile(file, 'utf8').catch((err) => notFound(err, args.path));

    const matches = content.split(args.old_text).length - 1;
    if (matches === 0) {
      throw new ToolError(`old_text not found in ${args.path}; read the file and copy the text exactly`);
    }
    if (matches > 1) {
      throw new ToolError(
        `old_text matches ${matches} times in ${args.path}; include more surrounding lines so it matches once`,
      );
    }

    // Slice instead of String.replace: replace() treats $&, $1 and $$ in new_text as patterns.
    const i = content.indexOf(args.old_text);
    await writeFile(file, content.slice(0, i) + args.new_text + content.slice(i + args.old_text.length));
    return `Edited ${args.path}`;
  },
};
