import { describe, expect, it } from 'vitest';
import { parsePrefs } from '#lib/state/prefs.js';
import {
	actorOf,
	decided,
	listable,
	listed,
	withoutOwnPicture,
	type Author
} from './moderation.js';

const LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';
const viewer = 'did:plc:viewerviewerviewerviewer';
const options = (raw: unknown[] = [], viewerDid: string | null = viewer) => ({
	viewerDid: (viewerDid ?? undefined) as any,
	prefs: parsePrefs(raw as any).moderation
});
const signedIn = options();
const signedOut = options([], null);
const adultOn = options([
	{ $type: 'app.bsky.actor.defs#adultContentPref', enabled: true },
	{
		$type: 'app.bsky.actor.defs#contentLabelPref',
		label: 'porn',
		visibility: 'warn',
		labelerDid: LABELER
	}
]);
const author = (name: string, extra: Record<string, unknown> = {}) =>
	({
		$type: 'app.bsky.actor.defs#profileViewDetailed',
		did: `did:plc:${name.padEnd(24, 'x')}`,
		handle: `${name}.test`,
		displayName: name,
		avatar: `https://cdn.bsky.app/img/avatar/plain/did:plc:${name}/bafkreiavatar@jpeg`,
		labels: [],
		...extra
	}) as Author & { labels: unknown[] };
const label = (who: Author, val: string) => ({
	src: LABELER,
	uri: who.did,
	val,
	cts: '2026-01-01T00:00:00Z'
});

describe('whose reviews and logs a list shows', () => {
	it('shows an account nothing is known against', () => {
		expect(listable(author('plain'), signedIn)).toBe(true);
		expect(listable(author('plain'), signedOut)).toBe(true);
	});

	it('leaves out blocked, blocking and muted accounts, as a feed leaves out their posts', () => {
		expect(
			listable(
				author('blocked', { viewer: { blocking: 'at://x/app.bsky.graph.block/1' } }),
				signedIn
			)
		).toBe(false);
		expect(listable(author('blocker', { viewer: { blockedBy: true } }), signedIn)).toBe(false);
		expect(listable(author('muted', { viewer: { muted: true } }), signedIn)).toBe(false);
	});

	it('leaves out accounts moderators hid or labelled, and adult ones while adult content is off', () => {
		const hidden = author('hidden');
		hidden.labels = [label(hidden, '!hide')];
		expect(listable(hidden, signedIn)).toBe(false);
		const warned = author('warned');
		warned.labels = [label(warned, '!warn')];
		expect(listable(warned, signedIn)).toBe(false);
		const adult = author('adult');
		adult.labels = [label(adult, 'porn')];
		expect(listable(adult, signedOut)).toBe(false);
		// Shown behind a warning in a feed; a card has no warning to show it behind.
		expect(listable(adult, adultOn)).toBe(false);
	});

	it('leaves out an account that is not known', () => {
		expect(listable(null, signedIn)).toBe(false);
		expect(listable(undefined, signedIn)).toBe(false);
	});

	it('keeps the items whose authors may be shown, named as the app view names them', () => {
		const shown = author('shown');
		const muted = author('muted', { viewer: { muted: true } });
		const authors = new Map([shown, muted].map((who) => [who.did, who]));
		const items = [{ by: shown.did }, { by: muted.did }, { by: 'did:plc:gone' }];
		expect(listed(items, (item) => item.by, authors, signedIn)).toEqual([
			{
				item: { by: shown.did },
				author: {
					did: shown.did,
					handle: 'shown.test',
					displayName: 'shown',
					avatarUrl: `https://cdn.bsky.app/img/avatar_thumbnail/plain/did:plc:shown/bafkreiavatar@jpeg`
				}
			}
		]);
		// A lookup that failed leaves everything out.
		expect(listed(items, (item) => item.by, new Map(), signedIn)).toEqual([]);
	});
});

describe('an author on a card', () => {
	it('has no picture where the reader’s settings cover it', () => {
		const adult = author('adult');
		adult.labels = [label(adult, 'porn')];
		expect(actorOf(adult, adultOn).avatarUrl).toBeUndefined();
		expect(actorOf(author('plain'), signedIn).avatarUrl).toMatch(/avatar_thumbnail/);
	});

	it('is named by the handle, or the DID when the handle is not valid', () => {
		const broken = author('broken', { handle: 'handle.invalid' });
		expect(actorOf(broken, signedIn).handle).toBe(broken.did);
	});
});

describe('a verdict', () => {
	it('that could not be reached is not a pass', () => {
		expect(decided({})).toBe(false);
		expect(decided({ muted: undefined, cover: undefined })).toBe(true);
		expect(decided({ hidden: 'Blocked account' })).toBe(true);
	});
});

describe('a covered account’s titles', () => {
	const media = (poster: unknown, title = 'Dune') =>
		({ creativeWorkType: 'movie', tmdbId: 1, title, poster, year: null }) as any;

	it('keep TMDB’s posters and lose the account’s own', () => {
		const tmdb = { source: 'remote', url: 'https://image.tmdb.org/t/p/w500/a.jpg' };
		expect(withoutOwnPicture(media(tmdb))?.poster).toBe(tmdb);
		expect(withoutOwnPicture(media({ source: 'tmdb', path: '/a.jpg' }))?.poster).toEqual({
			source: 'tmdb',
			path: '/a.jpg'
		});
		const own = { source: 'remote', url: 'https://cdn.bsky.app/img/feed_thumbnail/plain/x/y@webp' };
		expect(withoutOwnPicture(media(own))?.poster).toBeNull();
		expect(withoutOwnPicture(media(null))?.poster).toBeNull();
	});

	it('leave out a title with nothing left to show', () => {
		const own = { source: 'remote', url: 'https://cdn.bsky.app/img/feed_thumbnail/plain/x/y@webp' };
		expect(withoutOwnPicture(media(own, ''))).toBeUndefined();
	});
});
