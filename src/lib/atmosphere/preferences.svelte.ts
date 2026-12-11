import { session } from '#lib/state/session.svelte.js';
import { ALL_ATMOSPHERE_KINDS } from './foryou.js';
import type { AtmosphereKind } from './types.js';

const key = (did: string) => `atmo-social:for-you-kinds:${did}`;
let choices = $state.raw<Record<string, AtmosphereKind[] | undefined>>({});

// No preference includes future kinds too. An explicit empty list means posts only.
export function selectedKinds(): AtmosphereKind[] | undefined {
	const did = session.did;
	if (!did) return;
	if (did in choices) return choices[did];
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(key(did)) ?? 'null');
		if (Array.isArray(saved) && saved.every((kind) => typeof kind === 'string'))
			return ALL_ATMOSPHERE_KINDS.filter((kind) => saved.includes(kind));
	} catch {
		// No browser storage, or a corrupt preference.
	}
}

export function saveKinds(kinds: readonly AtmosphereKind[]) {
	const did = session.did;
	if (!did) return;
	const selected = ALL_ATMOSPHERE_KINDS.filter((kind) => kinds.includes(kind));
	const value = selected.length === ALL_ATMOSPHERE_KINDS.length ? undefined : selected;
	choices = { ...choices, [did]: value };
	try {
		if (value) localStorage.setItem(key(did), JSON.stringify(value));
		else localStorage.removeItem(key(did));
	} catch {
		// Keep the choice in memory when storage is blocked.
	}
}
