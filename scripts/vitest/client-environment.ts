import type { Environment } from 'vitest/environments';

/**
 * Node, with modules transformed as for the browser: Svelte's client runtime, so runes,
 * effects and subscriptions behave as on a page. No DOM.
 */
export default {
	name: 'client-node',
	viteEnvironment: 'client',
	setup: () => ({ teardown() {} })
} satisfies Environment;
