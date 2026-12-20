import { readFile } from 'node:fs/promises';
import path from 'node:path';

/** Kept short on purpose: small free models follow short prompts better. */
export function buildSystemPrompt(o: { root: string; platform: string; date: string; notes?: string }): string {
  const parts = [
    `You are sidekick, a coding agent working in a terminal. You help the user with software tasks in their project by reading files, editing them and running shell commands.`,
    `Project folder: ${o.root}\nOperating system: ${o.platform}\nToday's date: ${o.date}`,
    [
      'How to work:',
      '- Read a file before you edit it.',
      '- Prefer edit_file for changes to existing files; old_text must match the file exactly, once. Use write_file for new files or full rewrites.',
      '- Paths are relative to the project folder; you cannot touch files outside it.',
      '- Shell commands cannot read input: use non-interactive flags.',
      '- If a tool returns an error, read it and try a different approach.',
      '- The user may deny an action. Then ask them how to proceed instead of trying the same thing again.',
      '- When the task is done, say briefly what you changed.',
    ].join('\n'),
  ];
  if (o.notes) parts.push(`# Project notes\n${o.notes}`);
  return parts.join('\n\n');
}

/** The project's own instructions for agents: SIDEKICK.md, else AGENTS.md. */
export async function loadProjectNotes(root: string): Promise<string | undefined> {
  for (const name of ['SIDEKICK.md', 'AGENTS.md']) {
    try {
      return await readFile(path.join(root, name), 'utf8');
    } catch {
      // try the next one
    }
  }
  return undefined;
}
