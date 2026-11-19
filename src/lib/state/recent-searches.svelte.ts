import { session } from './session.svelte.js';

/**
 * Searches run and accounts opened from search, newest first. Kept in this browser only,
 * separately for each account (and for signed-out browsing).
 */
export type RecentPerson = { did: string; handle: string; displayName?: string; avatar?: string };
type Recent = { queries: string[]; people: RecentPerson[] };

const KEY = 'atmo-social:recent-searches';
const MAX_QUERIES = 8;
const MAX_PEOPLE = 10;
const EMPTY: Recent = { queries: [], people: [] };

function read(): Record<string, Recent> {
	try {
		const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Partial<Recent>>;
		return Object.fromEntries(
			Object.entries(stored).map(([account, value]) => [
				account,
				{
					queries: (value?.queries ?? []).filter((query) => typeof query === 'string'),
					people: (value?.people ?? []).filter(
						(person) => typeof person?.did === 'string' && typeof person?.handle === 'string'
					)
				}
			])
		);
	} catch {
		return {};
	}
}

const store = $state<{ accounts: Record<string, Recent> }>({
	accounts: typeof localStorage === 'undefined' ? {} : read()
});
const account = () => session.did ?? 'anon';

/** The current account's recent searches and people. */
export const recentSearches = (): Recent => store.accounts[account()] ?? EMPTY;

function change(update: (current: Recent) => Recent) {
	store.accounts = { ...store.accounts, [account()]: update(recentSearches()) };
	try {
		localStorage.setItem(KEY, JSON.stringify(store.accounts));
	} catch {
		/* Storage full or blocked: kept for this visit only. */
	}
}

export function rememberQuery(query: string) {
	const q = query.trim();
	if (!q) return;
	change((current) => ({
		...current,
		queries: [q, ...current.queries.filter((each) => each.toLowerCase() !== q.toLowerCase())].slice(
			0,
			MAX_QUERIES
		)
	}));
}

export function rememberPerson({ did, handle, displayName, avatar }: RecentPerson) {
	change((current) => ({
		...current,
		people: [
			{ did, handle, displayName, avatar },
			...current.people.filter((each) => each.did !== did)
		].slice(0, MAX_PEOPLE)
	}));
}

export const forgetQuery = (query: string) =>
	change((current) => ({
		...current,
		queries: current.queries.filter((each) => each !== query)
	}));

export const forgetPerson = (did: string) =>
	change((current) => ({
		...current,
		people: current.people.filter((each) => each.did !== did)
	}));

export const clearRecentSearches = () => change(() => ({ queries: [], people: [] }));
