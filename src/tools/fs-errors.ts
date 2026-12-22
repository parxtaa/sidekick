import { ToolError } from './types';

/** Turn "file not found" into a ToolError the model can read; rethrow anything else. */
export function notFound(err: unknown, p: string): never {
  if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new ToolError(`file not found: ${p}`);
  throw err;
}
