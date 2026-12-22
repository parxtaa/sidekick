# Live smoke test

A short real task against a free OpenRouter model. Run it **by hand** before each release, and after changing a provider or the default model. It never runs in automated tests (D-004), because it uses a few of the roughly 50 free requests a day.

## Steps

1. Build: `npm run build`
2. Set a key from <https://openrouter.ai/keys> (a free account is enough): `export OPENROUTER_API_KEY=...`
3. Make a scratch project with a bug:
   ```bash
   mkdir -p /tmp/sk-smoke && cd /tmp/sk-smoke
   printf 'def add(a, b):\n    return a - b\n' > calc.py
   ```
4. Run:
   ```bash
   node ~/Projects/sidekick/dist/cli.js -p "Fix the bug in calc.py so add returns the sum."
   ```

## Expected

- `→ read calc.py`, then a request to `Allow edit_file: edit calc.py?` (or `write_file`).
- After you answer `y`, `calc.py` says `return a + b`, and the exit code is 0 (`echo $?`).

## If it fails

- **401:** the key is wrong or missing.
- **429:** the free quota is used up for now; wait and try again.
- **The model answers in text and never calls a tool:** try a fallback model from DECISIONS.md D-034 with `--model <id>`, and record what you find there.

## Results

| Date | Model | Result | Notes |
| --- | --- | --- | --- |
| | `z-ai/glm-5.3:free` | not run yet | |
