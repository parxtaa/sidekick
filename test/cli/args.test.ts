import { expect, test } from 'vitest';
import { parseCliArgs, UsageError } from '../../src/cli/args';

test('parses -p and defaults', () => {
  expect(parseCliArgs(['-p', 'fix it'])).toEqual({ provider: 'openrouter', maxTurns: 50, prompt: 'fix it', help: false });
});

test('accepts --prompt as the long form of -p', () => {
  expect(parseCliArgs(['--prompt', 'x']).prompt).toBe('x');
});

test('parses provider flags', () => {
  expect(parseCliArgs(['--provider', 'ollama', '--model', 'qwen', '--max-turns', '5'])).toMatchObject({
    provider: 'ollama',
    model: 'qwen',
    maxTurns: 5,
  });
  expect(parseCliArgs(['--provider', 'custom', '--base-url', 'http://h/v1']).baseUrl).toBe('http://h/v1');
  expect(parseCliArgs(['--provider', 'scripted', '--script', 's.json']).script).toBe('s.json');
});

test('rejects a bad --max-turns', () => {
  expect(() => parseCliArgs(['--max-turns', '0'])).toThrow(/--max-turns/);
  expect(() => parseCliArgs(['--max-turns', 'x'])).toThrow(/--max-turns/);
  expect(() => parseCliArgs(['--max-turns', '2.5'])).toThrow(/--max-turns/);
});

test('rejects an unknown provider', () => {
  expect(() => parseCliArgs(['--provider', 'gpt'])).toThrow(/--provider/);
});

test('rejects unknown flags and stray arguments', () => {
  expect(() => parseCliArgs(['--yolo'])).toThrow(UsageError);
  expect(() => parseCliArgs(['fix it'])).toThrow(UsageError);
});

test('parses --help', () => {
  expect(parseCliArgs(['--help']).help).toBe(true);
});
