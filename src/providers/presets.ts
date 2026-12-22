// Builds the provider named on the command line (D-033, D-034, D-040).
import { PROVIDER_NAMES, type ProviderName } from './names';
import { OpenAICompatProvider } from './openai-compat';
import { ScriptedProvider } from './scripted';
import type { Provider } from './types';

export { PROVIDER_NAMES, type ProviderName };

/** A free OpenRouter model with tool calling. Chosen and dated in D-034. */
export const DEFAULT_OPENROUTER_MODEL = 'z-ai/glm-5.3:free';

export const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
export const OLLAMA_BASE_URL = 'http://localhost:11434/v1';

export interface ResolveOptions {
  provider: ProviderName;
  model?: string;
  baseUrl?: string;
  script?: string;
  env: NodeJS.ProcessEnv;
}

export async function resolveProvider(o: ResolveOptions): Promise<{ provider: Provider; model: string }> {
  switch (o.provider) {
    case 'openrouter': {
      const apiKey = o.env.OPENROUTER_API_KEY;
      if (!apiKey) {
        throw new Error('OPENROUTER_API_KEY is not set. Get a free key at https://openrouter.ai/keys');
      }
      return {
        provider: new OpenAICompatProvider({
          baseUrl: o.baseUrl ?? OPENROUTER_BASE_URL,
          apiKey,
          headers: { 'X-Title': 'sidekick' }, // shows the app name in the OpenRouter dashboard
        }),
        model: o.model ?? DEFAULT_OPENROUTER_MODEL,
      };
    }
    case 'ollama': {
      if (!o.model) throw new Error('--provider ollama needs --model; run `ollama list` to see installed models');
      return { provider: new OpenAICompatProvider({ baseUrl: o.baseUrl ?? OLLAMA_BASE_URL }), model: o.model };
    }
    case 'custom': {
      if (!o.baseUrl) throw new Error('--provider custom needs --base-url, for example http://localhost:8080/v1');
      if (!o.model) throw new Error('--provider custom needs --model');
      const apiKey = o.env.SIDEKICK_API_KEY;
      return {
        provider: new OpenAICompatProvider({ baseUrl: o.baseUrl, ...(apiKey ? { apiKey } : {}) }),
        model: o.model,
      };
    }
    case 'scripted': {
      if (!o.script) throw new Error('--provider scripted needs --script <file.json>');
      return { provider: await ScriptedProvider.fromFile(o.script), model: 'scripted' };
    }
  }
}
