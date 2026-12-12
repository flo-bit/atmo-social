import type { AppBskyActorDefs } from '@atcute/bluesky';
import type { ModerationOptions } from '@atcute/bluesky-moderation';
import {
	getActivity,
	getRepos,
	TANGLED_API,
	tangledUrl,
	type TangledRepo
} from '@atmo-dev/kit/tangled-data';
import { Pager, pager } from '#lib/state/pager.svelte.js';
import { current, loadAuthors } from '../blog/author.js';
import { mayName } from './moderation.js';
import { tangledFetch } from './reader.js';

/** Repositories: the current declaration and the older record. */
const REPO_COLLECTIONS = ['org.tangled.repo.declaration', 'sh.tangled.repo'];
/** Snippets, in both forms. */
const SNIPPET_COLLECTIONS = ['org.tangled.snippet.string', 'sh.tangled.string'];

/**
 * What makes an account's Tangled section: repositories or snippets. A Tangled profile alone
 * does not: hardly any account with only that has a repository or any activity to show.
 */
export const COLLECTIONS = [...REPO_COLLECTIONS, ...SNIPPET_COLLECTIONS];

/** An account with snippets and no repository opens its section on Snippets. */
export const firstSection = (collections: readonly string[]) =>
	REPO_COLLECTIONS.some((collection) => collections.includes(collection)) ? undefined : 'snippets';

/** What a read that failed or ran out of time says. */
export const UNANSWERED = 'Tangled did not answer';
const unanswered = () => {
	throw new Error(UNANSWERED);
};

/**
 * A repository in an account's list, with the account its fork came from as the app view
 * answered (null: it has no such account), when the card names one.
 */
export type ListedRepo = {
	repo: TangledRepo;
	source?: AppBskyActorDefs.ProfileViewDetailed | null;
};

const REPOS = 20;
/**
 * An account's public repositories, newest first. The accounts their forks came from are looked
 * up with each page, for the reader's blocks and mutes; a page whose lookup failed is an error.
 */
export const repoList = (did: string) =>
	pager(
		`tangled:repos:${did}`,
		() =>
			new Pager<ListedRepo>(
				async (cursor) => {
					const { repos, cursor: next } = await getRepos(
						did,
						{ limit: REPOS, cursor },
						{ timeout: 10_000, fetch: tangledFetch() }
					).catch(unanswered);
					const sourceOf = (repo: TangledRepo) =>
						repo.source?.kind === 'tangled' ? repo.source.owner?.did : undefined;
					const dids = repos.flatMap((repo) => sourceOf(repo) ?? []);
					const found = dids.length
						? await loadAuthors(dids)
						: new Map<string, AppBskyActorDefs.ProfileViewDetailed>();
					return {
						items: repos
							.filter((repo) => repo.owner.did === did)
							.map((repo) => {
								const source = sourceOf(repo);
								return source ? { repo, source: found.get(source) ?? null } : { repo };
							}),
						cursor: next
					};
				},
				(item) => item.repo.did
			)
	);

/** Kit checks the actor, but activity can also name other repository owners. */
export async function activityOf(did: string) {
	const { months } = await getActivity(
		did,
		{ months: 6 },
		{ timeout: 20_000, fetch: tangledFetch() }
	).catch(unanswered);
	const others = months
		.flatMap((month) =>
			[...month.commitRepos, ...month.repos, ...month.issues, ...month.pulls].map(
				({ repo }) => repo.owner.did
			)
		)
		.filter((owner) => owner !== did);
	return { did, months, owners: await loadAuthors(others) };
}

export function visibleMonths(
	{ did, months, owners }: Awaited<ReturnType<typeof activityOf>>,
	options: ModerationOptions
) {
	const visible = ({ repo }: { repo: { owner: { did: string } } }) => {
		const owner = repo.owner.did;
		const profile = owners.get(owner);
		return owner === did || (profile && mayName({ author: current(profile), did: owner }, options));
	};
	return months.map((month) => ({
		...month,
		commitRepos: month.commitRepos.filter(visible),
		repos: month.repos.filter(visible),
		issues: month.issues.filter(visible),
		pulls: month.pulls.filter(visible)
	}));
}

/** A snippet as Tangled lists it, without its text. */
export type ListedSnippet = {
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
 * newest first, each once. It has both forms: older ones (`sh.tangled.string`) are listed in
 * the current form, and Kit's `getSnippet` reads their text from wherever it is.
 */
export function readSnippets(
	body: { items?: unknown; cursor?: unknown } | null,
	did: string,
	actor = did
): { items: ListedSnippet[]; cursor?: string } {
	const seen = new Set<string>();
	const items = (Array.isArray(body?.items) ? (body.items as Listed[]) : []).flatMap((item) => {
		const uri = text(item?.uri);
		const match = uri && /^at:\/\/([^/]+)\/[^/]+\/([^/]+)$/.exec(uri);
		if (!match || match[1] !== did || seen.has(uri)) return [];
		seen.add(uri);
		const rkey = match[2];
		const name = text((item.value?.snippet as { name?: unknown } | undefined)?.name);
		const description = text(item.value?.description);
		const createdAt = text(item.value?.createdAt);
		return [
			{
				uri,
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

const SNIPPETS = 10;
/** An account's snippets, newest first; their text is read as each comes near the screen. */
export const snippetList = (did: string, handle?: string) =>
	pager(
		`tangled:snippets:${did}`,
		() =>
			new Pager<ListedSnippet>(
				async (cursor) => {
					const url = new URL(`${TANGLED_API}/xrpc/org.tangled.string.listStrings`);
					url.search = new URLSearchParams({
						subject: did,
						limit: String(SNIPPETS),
						...(cursor ? { cursor } : {})
					}).toString();
					const body = await fetch(url, { signal: AbortSignal.timeout(10_000) })
						.then((response) => (response.ok ? response.json() : unanswered()))
						.catch(unanswered);
					return readSnippets(body, did, handle);
				},
				(item) => item.uri
			)
	);
