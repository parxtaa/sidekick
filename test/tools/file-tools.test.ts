import { mkdtemp, readFile, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { editFileTool } from '../../src/tools/edit-file';
import { readFileTool } from '../../src/tools/read-file';
import { writeFileTool } from '../../src/tools/write-file';
import type { ToolContext } from '../../src/tools/types';

let root: string;
let ctx: ToolContext;
const put = (rel: string, content: string | Buffer) => writeFile(path.join(root, rel), content);
const get = (rel: string) => readFile(path.join(root, rel), 'utf8');

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'sk-files-'));
  ctx = { root };
});

// read_file
test('read_file returns raw text', async () => {
  await put('a.txt', 'a\nb\nc\nd');
  expect(await readFileTool.run({ path: 'a.txt' }, ctx)).toBe('a\nb\nc\nd');
});

test('read_file returns a 1-based inclusive line range', async () => {
  await put('a.txt', 'a\nb\nc\nd');
  expect(await readFileTool.run({ path: 'a.txt', start_line: 2, end_line: 3 }, ctx)).toBe('b\nc');
  expect(await readFileTool.run({ path: 'a.txt', start_line: 3 }, ctx)).toBe('c\nd');
});

test('read_file refuses files over 256 KB', async () => {
  await put('big.txt', 'x'.repeat(256 * 1024 + 1));
  await expect(readFileTool.run({ path: 'big.txt' }, ctx)).rejects.toThrow(/256 KB/);
});

test('read_file refuses binary files', async () => {
  await put('bin.dat', Buffer.from([0x41, 0x00, 0x42]));
  await expect(readFileTool.run({ path: 'bin.dat' }, ctx)).rejects.toThrow(/binary/);
});

test('read_file reports a missing file', async () => {
  await expect(readFileTool.run({ path: 'nope.txt' }, ctx)).rejects.toThrow(/not found/);
});

test('read_file is safe and write/edit ask', () => {
  expect(readFileTool.risk).toBe('safe');
  expect(writeFileTool.risk).toBe('ask');
  expect(editFileTool.risk).toBe('ask');
});

// write_file
test('write_file creates folders and reports bytes', async () => {
  expect(await writeFileTool.run({ path: 'a/b/c.txt', content: 'hello' }, ctx)).toBe('Wrote 5 bytes to a/b/c.txt');
  expect(await get('a/b/c.txt')).toBe('hello');
});

test('write_file counts bytes, not characters', async () => {
  expect(await writeFileTool.run({ path: 'u.txt', content: 'é' }, ctx)).toBe('Wrote 2 bytes to u.txt');
});

test('write_file overwrites', async () => {
  await put('a.txt', 'old');
  await writeFileTool.run({ path: 'a.txt', content: 'new' }, ctx);
  expect(await get('a.txt')).toBe('new');
});

test('write_file summary names the path and size', () => {
  expect(writeFileTool.summarize({ path: 'a.txt', content: 'hello' })).toBe('write a.txt (5 bytes)');
});

// edit_file
test('edit_file replaces exactly one match', async () => {
  await put('a.txt', 'x = 1\ny = 2');
  expect(await editFileTool.run({ path: 'a.txt', old_text: 'y = 2', new_text: 'y = 3' }, ctx)).toBe('Edited a.txt');
  expect(await get('a.txt')).toBe('x = 1\ny = 3');
});

test('edit_file refuses zero matches', async () => {
  await put('a.txt', 'abc');
  await expect(editFileTool.run({ path: 'a.txt', old_text: 'zzz', new_text: '' }, ctx)).rejects.toThrow(
    /not found in a.txt/,
  );
});

test('edit_file refuses several matches', async () => {
  await put('a.txt', 'aa');
  await expect(editFileTool.run({ path: 'a.txt', old_text: 'a', new_text: 'b' }, ctx)).rejects.toThrow(
    /matches 2 times/,
  );
  expect(await get('a.txt')).toBe('aa');
});

test('edit_file refuses an empty old_text', async () => {
  await put('a.txt', 'abc');
  await expect(editFileTool.run({ path: 'a.txt', old_text: '', new_text: 'x' }, ctx)).rejects.toThrow(/empty/);
});

test('edit_file inserts $ patterns literally', async () => {
  await put('a.txt', 'cost = X');
  await editFileTool.run({ path: 'a.txt', old_text: 'X', new_text: '$& $1 $$' }, ctx);
  expect(await get('a.txt')).toBe('cost = $& $1 $$');
});

test('edit_file reports a missing file', async () => {
  await expect(editFileTool.run({ path: 'nope.txt', old_text: 'a', new_text: 'b' }, ctx)).rejects.toThrow(
    /not found/,
  );
});

test('file tools refuse paths outside the project', async () => {
  await expect(readFileTool.run({ path: '../x' }, ctx)).rejects.toThrow(/outside the project/);
  await expect(writeFileTool.run({ path: '../x', content: 'x' }, ctx)).rejects.toThrow(/outside the project/);
  await expect(access(path.join(root, '..', 'x'))).rejects.toThrow();
  await expect(editFileTool.run({ path: '../x', old_text: 'a', new_text: 'b' }, ctx)).rejects.toThrow(
    /outside the project/,
  );
});

test('every file tool refuses symlinks that lead outside the project', async () => {
  const { mkdtemp: mk, symlink, writeFile: wf } = await import('node:fs/promises');
  const outside = await mk(path.join(tmpdir(), 'sk-outside-'));
  await wf(path.join(outside, 'secret.txt'), 'secret');
  await symlink(outside, path.join(root, 'dirlink'));
  await symlink(path.join(outside, 'new.txt'), path.join(root, 'dangling'));
  const out = /outside the project|symlink/;
  await expect(readFileTool.run({ path: 'dirlink/secret.txt' }, ctx)).rejects.toThrow(out);
  await expect(writeFileTool.run({ path: 'dirlink/secret.txt', content: 'x' }, ctx)).rejects.toThrow(out);
  await expect(editFileTool.run({ path: 'dirlink/secret.txt', old_text: 'secret', new_text: 'x' }, ctx)).rejects.toThrow(out);
  await expect(writeFileTool.run({ path: 'dangling', content: 'pwned' }, ctx)).rejects.toThrow(out);
  await expect(access(path.join(outside, 'new.txt'))).rejects.toThrow(); // nothing was written outside
  expect(await readFile(path.join(outside, 'secret.txt'), 'utf8')).toBe('secret');
});
