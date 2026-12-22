// sidekick's entry point: a chat (default) or one task with -p.
// Model text goes to stdout; tool lines, prompts and errors go to stderr (D-037).
import { createInterface } from 'node:readline';
import { runTurn, type AgentUI, type Approver } from '../agent/loop';
import { buildSystemPrompt, loadProjectNotes } from '../agent/system-prompt';
import { resolveProvider } from '../providers/presets';
import { killRunningCommands } from '../tools/bash';
import { builtinTools } from '../tools/index';
import type { Message } from '../types';
import { parseCliArgs, UsageError, USAGE, type CliOptions } from './args';

// Exit codes (D-038)
const EXIT_OK = 0;
const EXIT_ERROR = 1;
const EXIT_USAGE = 2;
const EXIT_TURN_LIMIT = 3;

async function main(argv: string[]): Promise<number> {
  let opts: CliOptions;
  try {
    opts = parseCliArgs(argv);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    process.stderr.write(`error: ${err.message}\n\n${USAGE}\n`);
    return EXIT_USAGE;
  }
  if (opts.help) {
    process.stdout.write(`${USAGE}\n`);
    return EXIT_OK;
  }

  const root = process.cwd();
  let provider, model: string;
  try {
    ({ provider, model } = await resolveProvider({ ...opts, env: process.env }));
  } catch (err) {
    process.stderr.write(`error: ${(err as Error).message}\n`);
    return EXIT_ERROR;
  }

  const notes = await loadProjectNotes(root);
  const system = buildSystemPrompt({
    root,
    platform: process.platform,
    date: new Date().toISOString().slice(0, 10),
    ...(notes ? { notes } : {}),
  });
  const messages: Message[] = [{ role: 'system', content: system }];

  // One reader for both chat input and permission answers. Reading through the
  // async iterator buffers lines, so piped input (`printf 'y\n' | sidekick`) works.
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: process.stdin.isTTY ?? false });
  const lines = rl[Symbol.asyncIterator]();

  // Ctrl+C: stop any running command (with its children) and exit 130 (D-055).
  // In a terminal, readline catches Ctrl+C; otherwise it arrives as SIGINT.
  const interrupt = () => {
    killRunningCommands();
    process.stderr.write('\ninterrupted\n');
    process.exit(130);
  };
  rl.on('SIGINT', interrupt);
  process.on('SIGINT', interrupt);
  const ask = async (prompt: string): Promise<string | undefined> => {
    process.stderr.write(prompt);
    const next = await lines.next();
    if (next.done) return undefined;
    // A terminal echoes what the user typed; piped input doesn't, so echo it ourselves.
    if (!process.stdin.isTTY) process.stderr.write(`${next.value}\n`);
    return next.value;
  };

  const out = new Output();
  const approve: Approver = async (tool, summary) => {
    out.endLine();
    const answer = await ask(`Allow ${tool.name}: ${summary}? [y/N] `);
    if (answer === undefined) process.stderr.write('\n'); // end of input counts as no (D-039)
    return ['y', 'yes'].includes(answer?.trim().toLowerCase() ?? '');
  };

  const agent = { provider, model, tools: builtinTools(), root, approve, ui: out, maxTurns: opts.maxTurns };

  /** Run one message; returns the exit code it would give in -p mode. */
  const handle = async (text: string): Promise<number> => {
    try {
      const result = await runTurn(messages, text, agent);
      out.endLine();
      if (result.stop === 'max_turns') {
        process.stderr.write(`note: stopped at the turn limit (${opts.maxTurns} model calls); raise it with --max-turns\n`);
        return EXIT_TURN_LIMIT;
      }
      return EXIT_OK;
    } catch (err) {
      out.endLine();
      process.stderr.write(`error: ${(err as Error).message}\n`);
      return EXIT_ERROR;
    }
  };

  try {
    if (opts.prompt !== undefined) return await handle(opts.prompt);

    process.stderr.write(`sidekick · ${model} · ${root}\nType a task, or /exit to quit.\n`);
    for (;;) {
      const input = await ask('> ');
      if (input === undefined || input.trim() === '/exit') return EXIT_OK;
      if (input.trim() === '') continue;
      await handle(input); // errors are reported, and the chat goes on
    }
  } finally {
    rl.close();
  }
}

/** Prints the agent's output and keeps track of whether stdout ends mid-line,
 *  so tool lines and prompts on stderr always start on a fresh line. */
class Output implements AgentUI {
  private midLine = false;

  text(chunk: string): void {
    process.stdout.write(chunk);
    this.midLine = !chunk.endsWith('\n');
  }

  toolStart(_call: unknown, summary: string): void {
    this.endLine();
    process.stderr.write(`→ ${summary}\n`);
  }

  toolEnd(_call: unknown, result: string): void {
    // Successful results go to the model; the user only needs to see failures.
    if (result.startsWith('Error:')) process.stderr.write(`  ${result.split('\n')[0]}\n`);
  }

  endLine(): void {
    if (this.midLine) process.stdout.write('\n');
    this.midLine = false;
  }
}

// Never leave a command running behind us, however we exit.
process.on('exit', killRunningCommands);

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    process.stderr.write(`sidekick crashed: ${(err as Error).stack ?? err}\n`);
    process.exitCode = EXIT_ERROR;
  },
);
