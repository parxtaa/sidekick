import { bashTool } from './bash';
import { editFileTool } from './edit-file';
import { readFileTool } from './read-file';
import type { Tool } from './types';
import { writeFileTool } from './write-file';

/** The four built-in tools, in the order the model sees them. */
export function builtinTools(): Tool[] {
  return [readFileTool, writeFileTool, editFileTool, bashTool];
}
