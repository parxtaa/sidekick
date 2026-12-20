/** Every provider the CLI can build. Kept apart from presets.ts so argument
 *  parsing doesn't load the network code. */
export const PROVIDER_NAMES = ['openrouter', 'ollama', 'custom', 'scripted'] as const;
export type ProviderName = (typeof PROVIDER_NAMES)[number];
