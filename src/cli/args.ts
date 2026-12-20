import { parseArgs } from 'node:util';
import { PROVIDER_NAMES, type ProviderName } from '../providers/names';

export interface CliOptions {
  provider: ProviderName;
  model?: string;
  baseUrl?: string;
  script?: string;
  maxTurns: number;
  prompt?: string;
  help: boolean;
}

/** A mistake in the command line; the CLI prints it with usage and exits 2 (D-038). */
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export const USAGE = `Usage: sidekick [options]

  -p, --prompt <task>     run one task and exit (otherwise start a chat)
  --provider <name>       ${PROVIDER_NAMES.join(' | ')} (default: openrouter)
  --model <id>            model to use
  --base-url <url>        endpoint for --provider custom
  --script <file>         reply script for --provider scripted
  --max-turns <n>         model calls allowed per message (default: 50)
  -h, --help              show this help

Keys come from the environment: OPENROUTER_API_KEY, or SIDEKICK_API_KEY for custom.`;

export function parseCliArgs(argv: string[]): CliOptions {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: {
        prompt: { type: 'string', short: 'p' },
        provider: { type: 'string' },
        model: { type: 'string' },
        'base-url': { type: 'string' },
        script: { type: 'string' },
        'max-turns': { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    }));
  } catch (err) {
    throw new UsageError((err as Error).message);
  }

  const provider = values.provider ?? 'openrouter';
  if (!(PROVIDER_NAMES as readonly string[]).includes(provider)) {
    throw new UsageError(`--provider must be one of: ${PROVIDER_NAMES.join(', ')}`);
  }

  let maxTurns = 50; // D-015
  if (values['max-turns'] !== undefined) {
    maxTurns = Number(values['max-turns']);
    if (!Number.isInteger(maxTurns) || maxTurns < 1) {
      throw new UsageError('--max-turns must be a whole number of 1 or more');
    }
  }

  const opts: CliOptions = { provider: provider as ProviderName, maxTurns, help: values.help ?? false };
  if (values.model !== undefined) opts.model = values.model;
  if (values['base-url'] !== undefined) opts.baseUrl = values['base-url'];
  if (values.script !== undefined) opts.script = values.script;
  if (values.prompt !== undefined) opts.prompt = values.prompt;
  return opts;
}
