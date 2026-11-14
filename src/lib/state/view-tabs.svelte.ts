import { SvelteMap } from 'svelte/reactivity';

/** Device-session navigation state, namespaced by viewer and profile DID/actor. */
export const profileTabs = new SvelteMap<string, string>();

export function rememberProfileTab(key: string, value: string) {
	profileTabs.delete(key);
	profileTabs.set(key, value);
	if (profileTabs.size > 100) profileTabs.delete(profileTabs.keys().next().value!);
}
