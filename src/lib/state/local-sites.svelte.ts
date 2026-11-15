import * as TID from '@atcute/tid';
import { normaliseSite, type Site } from '../sites/types.js';

const KEY = 'atmo-social:local-sites';

function read(): Site[] {
	try {
		const stored = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Site[];
		return stored.flatMap((site) => {
			try {
				return [{ ...normaliseSite(site), id: String(site.id), rev: Number(site.rev) || 0 }];
			} catch {
				return [];
			}
		});
	} catch {
		return [];
	}
}

/** Pages made on this device. They stay in this browser and are not part of the account. */
export const localSites = $state<{ items: Site[] }>({
	items: typeof localStorage === 'undefined' ? [] : read()
});

const store = () => localStorage.setItem(KEY, JSON.stringify(localSites.items));

export const siteHref = (id: string) => `/pages/${id}`;

/** Adds a page, or replaces the one with the same id. Throws when the page is not valid. */
export function saveLocalSite(input: unknown): Site {
	const id = (input as { id?: unknown })?.id;
	const existing = typeof id === 'string' && localSites.items.find((site) => site.id === id);
	const site: Site = {
		...normaliseSite(input),
		id: existing ? existing.id : TID.now(),
		rev: Date.now()
	};
	localSites.items = existing
		? localSites.items.map((other) => (other === existing ? site : other))
		: [...localSites.items, site];
	store();
	return site;
}

export function removeLocalSite(id: string) {
	localSites.items = localSites.items.filter((site) => site.id !== id);
	store();
}
