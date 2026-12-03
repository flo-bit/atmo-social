import { describe, expect, it } from 'vitest';
import { postUi } from '#lib/moderation.js';
import { parsePrefs } from '#lib/state/prefs.js';
import {
	holdNavigation,
	running,
	tilePicture,
	tilePointer,
	tileVerdict,
	type TileVerdict
} from './index.js';

const did = 'did:plc:izttpdp3l6vss5crelt5kcux';
const cid = 'bafyreiethszxf7fkrwuozaw24qdek3t27qr7l4up2q43n3lehyqkypk4za';
const card = (tile: unknown) => ({
	$type: 'app.bsky.embed.external',
	external: { uri: 'https://mu.social/profile/a/post/b', title: 'Pong', description: '', tile }
});

describe('tilePointer', () => {
	it('reads the pointer from the link card of a post record', () => {
		const tile = { uri: `at://${did}/ing.dasl.masl/pong`, cid };
		expect(tilePointer({ embed: card(tile) })).toEqual({ ...tile, did, rkey: 'pong' });
		expect(
			tilePointer({
				embed: {
					$type: 'app.bsky.embed.recordWithMedia',
					record: { record: { uri: 'at://x/app.bsky.feed.post/y', cid } },
					media: card(tile)
				}
			})?.did
		).toBe(did);
	});

	it('accepts only a DID: a handle is never resolved', () => {
		expect(tilePointer({ embed: card({ uri: 'at://evil.example/ing.dasl.masl/pong', cid }) })).toBe(
			null
		);
		expect(
			tilePointer({ embed: card({ uri: 'at://robin.berjon.com/ing.dasl.masl/pong' }) })
		).toBeNull();
	});

	it('leaves every other post alone', () => {
		expect(tilePointer({ embed: card(undefined) })).toBeNull();
		expect(
			tilePointer({ embed: card({ uri: `at://${did}/app.bsky.feed.post/x`, cid }) })
		).toBeNull();
		expect(tilePointer({ embed: { $type: 'app.bsky.embed.images', images: [] } })).toBeNull();
		// The pointer is only read from a link card, not from wherever a field of that name is.
		expect(
			tilePointer({ embed: { $type: 'app.bsky.embed.images', external: card({}).external } })
		).toBeNull();
		expect(tilePointer({ text: 'hello' })).toBeNull();
		expect(tilePointer(null)).toBeNull();
		expect(tilePointer(undefined)).toBeNull();
	});
});

describe('tileVerdict', () => {
	const viewer = 'did:plc:viewerviewerviewerviewer';
	const LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';
	const options = (raw: unknown[] = [], viewerDid: string | null = viewer) => ({
		viewerDid: (viewerDid ?? undefined) as any,
		prefs: parsePrefs(raw as any).moderation
	});
	const signedIn = options();
	const signedOut = options([], null);
	const adult = { $type: 'app.bsky.actor.defs#adultContentPref', enabled: true };
	const porn = (visibility: string) => ({
		$type: 'app.bsky.actor.defs#contentLabelPref',
		label: 'porn',
		visibility,
		labelerDid: LABELER
	});
	const author = (extra: Record<string, unknown> = {}) => ({
		$type: 'app.bsky.actor.defs#profileViewDetailed',
		did,
		handle: 'robin.berjon.com',
		labels: [],
		...extra
	});
	const label = (val: string, src = LABELER) => ({
		src,
		uri: did,
		val,
		cts: '2026-01-01T00:00:00Z'
	});

	it('plays the tile of an account nothing is known against, signed in or out', () => {
		expect(tileVerdict(author(), signedIn)).toEqual({ playable: true, warning: undefined });
		expect(tileVerdict(author(), signedOut)).toEqual({ playable: true, warning: undefined });
	});

	it('plays nothing until the author is known, or when the account cannot be had', () => {
		expect(tileVerdict(undefined, signedIn)).toEqual({ playable: false });
		expect(tileVerdict(null, signedOut)).toEqual({ playable: false });
	});

	it('does not play the tile of a blocked or blocking author', () => {
		const blocking = 'at://x/app.bsky.graph.block/1';
		expect(tileVerdict(author({ viewer: { blocking } }), signedIn)).toEqual({
			playable: false,
			reason: 'Blocked account'
		});
		expect(tileVerdict(author({ viewer: { blockedBy: true } }), signedIn)).toEqual({
			playable: false,
			reason: 'This account has blocked you'
		});
		expect(
			tileVerdict(
				author({ viewer: { blocking, blockingByList: { name: 'Spam', uri: 'at://x/y/z' } } }),
				signedIn
			)
		).toEqual({ playable: false, reason: 'Blocked by list “Spam”' });
	});

	it('does not play the tile of a muted author', () => {
		expect(tileVerdict(author({ viewer: { muted: true } }), signedIn)).toEqual({
			playable: false,
			reason: 'Muted account'
		});
		expect(
			tileVerdict(
				author({ viewer: { muted: true, mutedByList: { name: 'Quiet', uri: 'at://x/y/z' } } }),
				signedIn
			)
		).toEqual({ playable: false, reason: 'Muted by list “Quiet”' });
	});

	it('does not play the tile of an account a labeler has hidden', () => {
		// With no preferences at all, signed in or not: Bluesky's labeler always counts.
		for (const who of [signedIn, signedOut])
			expect(tileVerdict(author({ labels: [label('!hide')] }), who)).toEqual({
				playable: false,
				reason: 'Hidden by moderators',
				warning: 'Hidden by moderators'
			});
	});

	it('asks first when the account carries a warning', () => {
		for (const who of [signedIn, signedOut])
			expect(tileVerdict(author({ labels: [label('!warn')] }), who)).toEqual({
				playable: true,
				warning: 'Content warning'
			});
	});

	it('keeps signed-out visitors from an account that asked for that', () => {
		const hidden = author({ labels: [label('!no-unauthenticated', did)] });
		expect(tileVerdict(hidden, signedOut)).toEqual({
			playable: false,
			reason: 'Sign-in required',
			warning: 'Sign-in required'
		});
		expect(tileVerdict(hidden, signedIn).playable).toBe(true);
	});

	it('follows the viewer’s own choice for a labelled account', () => {
		const labelled = author({ labels: [label('porn')] });
		expect(tileVerdict(labelled, options([adult, porn('hide')])).playable).toBe(false);
		expect(tileVerdict(labelled, options([adult, porn('warn')]))).toEqual({
			playable: true,
			warning: 'Adult content'
		});
		expect(tileVerdict(labelled, options([adult, porn('ignore')]))).toEqual({
			playable: true,
			warning: undefined
		});
		// Adult content off, or signed out: there is no way past it.
		expect(tileVerdict(labelled, options([porn('warn')])).playable).toBe(false);
		expect(tileVerdict(labelled, signedIn).playable).toBe(false);
		expect(tileVerdict(labelled, signedOut).playable).toBe(false);
	});

	it('is never more lenient than the app’s moderation of a post by that account', () => {
		// A post by the same account, with the same account label, under the same options.
		const post = (labels: unknown[]) => ({
			$type: 'app.bsky.feed.defs#postView',
			uri: `at://${did}/app.bsky.feed.post/x`,
			cid,
			author: { did, handle: 'robin.berjon.com', labels },
			record: { $type: 'app.bsky.feed.post', text: 'Hi', createdAt: '2026-01-01T00:00:00Z' },
			indexedAt: '2026-01-01T00:00:00Z'
		});
		for (const val of ['!hide', '!warn', 'porn', 'graphic-media'])
			for (const prefs of [[], [adult], [adult, porn('warn')], [adult, porn('hide')]])
				for (const who of [viewer, null]) {
					const labels = [label(val)];
					const opts = options(prefs, who);
					const p = post(labels);
					const touched =
						postUi(p, 'list', opts).filters.length +
						postUi(p, 'view', opts).blurs.length +
						postUi(p, 'media', opts).blurs.length;
					const verdict = tileVerdict(author({ labels }), opts);
					const held = !verdict.playable || !!verdict.warning;
					expect(held || touched === 0, `${val} ${JSON.stringify(prefs)} ${who}`).toBe(true);
				}
	});

	it('keeps the post’s own warning around the card', () => {
		expect(tileVerdict(author(), signedIn, { warning: 'Graphic media' })).toEqual({
			playable: true,
			warning: 'Graphic media'
		});
		expect(tileVerdict(author(), signedIn, { warning: 'Adult content', noOverride: true })).toEqual(
			{ playable: false, reason: 'Adult content', warning: 'Adult content' }
		);
		// The author's mute still wins over a warning that could be clicked through.
		expect(
			tileVerdict(author({ viewer: { muted: true } }), signedIn, { warning: 'Graphic media' })
				.playable
		).toBe(false);
	});

	it('keeps a picture covered for good covered, whatever else stops the mini-app', () => {
		const locked = { warning: 'Adult content', noOverride: true };
		const cases = [
			tileVerdict(undefined, signedOut, locked),
			tileVerdict(author(), signedOut, locked),
			tileVerdict(author({ viewer: { muted: true } }), signedIn, locked),
			tileVerdict(author({ labels: [label('!hide')] }), signedOut, locked)
		];
		for (const verdict of cases)
			expect(verdict).toMatchObject({ playable: false, warning: 'Adult content' });
		// A hidden author's card is covered too, with no way past it.
		expect(tileVerdict(author({ labels: [label('!hide')] }), signedOut)).toEqual({
			playable: false,
			reason: 'Hidden by moderators',
			warning: 'Hidden by moderators'
		});
	});
});

describe('the card picture under a post warning that can be clicked through', () => {
	const options = { viewerDid: undefined, prefs: parsePrefs([]).moderation };
	const warned = { warning: 'Graphic media', noOverride: false };
	const author = (extra: Record<string, unknown> = {}) => ({
		did,
		handle: 'robin.berjon.com',
		labels: [],
		...extra
	});
	const picture = (v: TileVerdict) => tilePicture(v, 'thumb');

	it('covers it while the mini-app cannot play', () => {
		for (const v of [
			tileVerdict(undefined, options, warned),
			tileVerdict(author({ viewer: { muted: true } }), options, warned),
			tileVerdict(
				author({ viewer: { blocking: 'at://x/app.bsky.graph.block/1' } }),
				options,
				warned
			)
		]) {
			expect(v).toMatchObject({ playable: false, warning: 'Graphic media' });
			expect(picture(v)).toBeUndefined();
		}
	});

	it('leaves Show, then Play, when it can', () => {
		const v = tileVerdict(author(), options, warned);
		expect(v).toEqual({ playable: true, warning: 'Graphic media' });
		expect(picture(v)).toBe('thumb');
	});

	it('shows it when nothing warns, even if the mini-app cannot play', () => {
		const v = tileVerdict(author({ viewer: { muted: true } }), options);
		expect(v).toEqual({ playable: false, reason: 'Muted account', warning: undefined });
		expect(picture(v)).toBe('thumb');
	});
});

describe('the card picture while the author is not known', () => {
	const options = { viewerDid: undefined, prefs: parsePrefs([]).moderation };
	const picture = (v: TileVerdict) => tilePicture(v, 'thumb');

	it('shows none before the author is known, or when they cannot be had, warning or not', () => {
		// On a profile's grid there is no post, so no post warning: the account itself may
		// be one whose pictures are covered, and that is not known yet.
		expect(picture(tileVerdict(undefined, options))).toBeUndefined();
		expect(picture(tileVerdict(null, options))).toBeUndefined();
		expect(picture(tileVerdict(undefined, options, { warning: 'Graphic media' }))).toBeUndefined();
	});

	it('shows none for an author whose account is labelled adult or hidden', () => {
		const label = (val: string) => ({
			src: 'did:plc:ar7c4by46qjdydhdevvrndac',
			uri: did,
			val,
			cts: '2026-01-01T00:00:00Z'
		});
		for (const val of ['porn', '!hide'])
			expect(
				picture(tileVerdict({ did, handle: 'a.test', labels: [label(val)] }, options))
			).toBeUndefined();
	});

	it('shows it once the author is known and nothing covers it', () => {
		expect(picture(tileVerdict({ did, handle: 'a.test', labels: [] }, options))).toBe('thumb');
	});
});

describe('holdNavigation', () => {
	it('lets a navigation through when no mini-app added history', () => {
		running.dirty = () => false;
		expect(holdNavigation(new URL('https://a.test/x'), () => {})).toBe(false);
	});

	it('runs one unwind for several navigations and follows only the last', async () => {
		let dirty = true;
		let finish!: () => void;
		let unwinds = 0;
		running.dirty = () => dirty;
		running.unwind = () => {
			unwinds++;
			return new Promise<void>((resolve) => (finish = resolve));
		};
		const followed: string[] = [];
		const go = (url: URL) => followed.push(url.pathname);
		expect(holdNavigation(new URL('https://a.test/first'), go)).toBe(true);
		dirty = false; // stepping back has begun
		expect(holdNavigation(new URL('https://a.test/second'), go)).toBe(true);
		expect(unwinds).toBe(1);
		finish();
		await Promise.resolve();
		await Promise.resolve();
		expect(followed).toEqual(['/second']);
		expect(holdNavigation(new URL('https://a.test/third'), go)).toBe(false);
	});
});
