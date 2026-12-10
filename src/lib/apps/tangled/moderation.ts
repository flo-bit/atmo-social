import type { ModerationOptions } from '@atcute/bluesky-moderation';
import type { TangledLink, TangledLinkData } from '@atmo-dev/kit/tangled-data';
import { blogCard, blogVerdict, type Author } from '../blog/moderation.js';

// What the reader's moderation does to a Tangled card in a post, an article or a chat. The
// rules are the blog cards' (`blogCard`), with the verdict on each account the streams' (through
// `blogVerdict`): the link as written until every account the card shows is known, and for
// good when one of them is hidden, blocked, muted or cannot be looked up; no pictures when an
// account's media is covered, or the sharing post's.

/** The account a link names, looked up before Tangled is asked anything: a handle or DID. */
export const linkedAccount = (link: TangledLink) =>
	link.kind === 'snippet' ? link.actor : link.owner;

/** The accounts a card shows, by DID: the owner, an issue's author, a commit's author. */
export function accountsIn(data: TangledLinkData[keyof TangledLinkData]): string[] {
	const dids = new Set<string>();
	if ('owner' in data) dids.add(data.owner.did);
	if ('author' in data && 'did' in data.author && data.author.did) dids.add(data.author.did);
	if ('repo' in data) dids.add(data.repo.owner.did);
	return [...dids];
}

/** An account as looked up, with the DID it was looked up by, when it was. */
export type Looked = { author: Author; did?: string };

/**
 * How a Tangled link shows:
 * - `pending`: an account is not known yet; the link as written;
 * - `link`: the link as written, for good;
 * - `plain`: the card without pictures;
 * - `card`.
 */
export function tangledForm(
	accounts: readonly Looked[],
	options: ModerationOptions,
	covered: boolean
): 'pending' | 'link' | 'plain' | 'card' {
	const verdicts = accounts.map(({ author, did }) => blogVerdict(author, options, [], did));
	if (verdicts.some((verdict) => verdict.state === 'pending')) return 'pending';
	const forms = verdicts.map((verdict) => blogCard(verdict, covered));
	if (forms.includes('link')) return 'link';
	return forms.includes('plain') ? 'plain' : 'card';
}

/** The same data without any account's picture. */
export function withoutPictures<T>(value: T): T {
	if (Array.isArray(value)) return value.map(withoutPictures) as T;
	if (!value || typeof value !== 'object') return value;
	return Object.fromEntries(
		Object.entries(value)
			.filter(([key]) => key !== 'avatar')
			.map(([key, entry]) => [key, withoutPictures(entry)])
	) as T;
}
