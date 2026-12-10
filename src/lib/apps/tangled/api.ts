import {
	getRepos,
	TANGLED_API,
	TangledError,
	tangledUrl,
	type TangledRepo
} from '@atmo-dev/kit/tangled-data';
import { Pager, pager } from '#lib/state/pager.svelte.js';

/**
 * What makes an account's Tangled section: repositories (the current declaration and the older
 * record) and snippets (both forms). A Tangled profile alone does not: hardly any account with
 * only that has a repository or any activity to show.
 */
export const COLLECTIONS = [
	'org.tangled.repo.declaration',
	'sh.tangled.repo',
	'org.tangled.snippet.string',
	'sh.tangled.string'
];

const REPOS = 20;
/** An account's public repositories, newest first. */
export const repoList = (did: string) =>
	pager(
		`tangled:repos:${did}`,
		() =>
			new Pager<TangledRepo>(
				async (cursor) => {
					const { repos, cursor: next } = await getRepos(
						did,
						{ limit: REPOS, cursor },
						{ timeout: 10_000 }
					);
					return { items: repos, cursor: next };
				},
				(repo) => repo.did
			)
	);

/** A snippet as Tangled lists it, without its text. */
export type TangledString = {
	uri: string;
	rkey: string;
	name: string;
	description?: string;
	createdAt?: string;
	/** Its page on Tangled. */
	url: string;
};

type Listed = {
	uri?: unknown;
	value?: { createdAt?: unknown; description?: unknown; snippet?: unknown };
};
const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

/**
 * One page of Tangled's list of an account's snippets (`org.tangled.string.listStrings`),
 * newest first. It has both forms: older ones (`sh.tangled.string`) are listed in the current
 * form, and Kit's `getSnippet` reads their text from wherever it is.
 */
export function readStrings(
	body: { items?: unknown; cursor?: unknown } | null,
	did: string,
	actor = did
): { items: TangledString[]; cursor?: string } {
	const items = (Array.isArray(body?.items) ? (body.items as Listed[]) : []).flatMap((item) => {
		const uri = text(item?.uri);
		const match = uri && /^at:\/\/([^/]+)\/[^/]+\/([^/]+)$/.exec(uri);
		if (!match || match[1] !== did) return [];
		const rkey = match[2];
		const name = text((item.value?.snippet as { name?: unknown } | undefined)?.name);
		const description = text(item.value?.description);
		const createdAt = text(item.value?.createdAt);
		return [
			{
				uri: uri!,
				rkey,
				name: name ?? 'snippet',
				...(description ? { description } : {}),
				...(createdAt ? { createdAt } : {}),
				url: tangledUrl({ kind: 'snippet', actor, rkey })
			}
		];
	});
	const cursor = text(body?.cursor);
	return { items, ...(cursor ? { cursor } : {}) };
}

const STRINGS = 10;
/** An account's snippets, newest first; their text is read as each comes near the screen. */
export const stringList = (did: string, handle?: string) =>
	pager(
		`tangled:strings:${did}`,
		() =>
			new Pager<TangledString>(
				async (cursor) => {
					const url = new URL(`${TANGLED_API}/xrpc/org.tangled.string.listStrings`);
					url.search = new URLSearchParams({
						subject: did,
						limit: String(STRINGS),
						...(cursor ? { cursor } : {})
					}).toString();
					const response = await fetch(url);
					if (!response.ok) throw new TangledError(response.status, 'Tangled did not answer');
					return readStrings(await response.json(), did, handle);
				},
				(item) => item.uri
			)
	);
