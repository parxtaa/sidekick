import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { ToolError } from './types';

/**
 * Resolve `p` against the project root and refuse anything outside it (D-025).
 * Symlinks are followed: we take the realpath of the nearest part of the path
 * that exists (the file itself may not exist yet) and add the rest back on.
 */
export async function resolveInProject(root: string, p: string): Promise<string> {
  const realRoot = await realpath(root);
  const target = path.resolve(realRoot, p);

  let existing = target;
  const rest: string[] = [];
  for (;;) {
    try {
      existing = await realpath(existing);
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      // realpath says "missing" for a dangling symlink too. Writing through one
      // would create its target, which may be outside the project, so refuse it.
      if (await isSymlink(existing)) {
        throw new ToolError(`path "${p}" goes through a symlink whose target does not exist`);
      }
      const parent = path.dirname(existing);
      if (parent === existing) break; // reached the filesystem root
      rest.unshift(path.basename(existing));
      existing = parent;
    }
  }
  const resolved = path.join(existing, ...rest);

  // `+ path.sep` stops "/proj-evil" from passing as inside "/proj".
  if (resolved !== realRoot && !resolved.startsWith(realRoot + path.sep)) {
    throw new ToolError(`path "${p}" is outside the project folder`);
  }
  return resolved;
}

async function isSymlink(p: string): Promise<boolean> {
  try {
    return (await lstat(p)).isSymbolicLink();
  } catch {
    return false; // really missing
  }
}
