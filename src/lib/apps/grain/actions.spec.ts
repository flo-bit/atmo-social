import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setHandler, settleAuth } from '#lib/api.js';
import { accountChanged } from '#lib/state/account-change.js';
import { parsePrefs } from '#lib/state/prefs.js';
import { patchProfile, clearShadows } from '#lib/state/shadow.svelte.js';
import { galleryActions, validComment, visibleComment } from './actions.svelte.js';

const session = vi.hoisted(() => ({
	did: '' as string | null,
	profile: {},
	moderation: {},
	prefsReady: true
}));
vi.mock('#lib/state/session.svelte.js', () => ({ session }));
const me = 'did:plc:viewerviewerviewerviewer';
const other = 'did:plc:alicealicealicealicealic';
const uri = `at://${other}/social.grain.gallery/3lw5ji4nufk2v`;
const favorite = `at://${me}/social.grain.favorite/3lw5ji4nufk2v`;
const mine = () => galleryActions(uri, me);
const json = (body: unknown, status = 200) => Response.json(body, { status });
const handle = vi.fn<(path: string, init: RequestInit) => Promise<Response>>();
const summary = (fav?: string) =>
	json({ galleries: [{ uri, favCount: 3, commentCount: 1, viewer: { fav } }] });
const denied = () => json({ error: 'InsufficientScope' }, 403);
const body = (n: number) => JSON.parse(handle.mock.calls[n][1].body as string);

beforeEach(() => {
	settleAuth();
	session.did = me;
	session.profile = { did: me, handle: 'me.test' };
	session.moderation = {
		viewerDid: me,
		prefs: parsePrefs([
			{
				$type: 'app.bsky.actor.defs#mutedWordsPref',
				items: [{ value: 'spoiler', targets: ['content'], actorTarget: 'all' }]
			}
		]).moderation
	};
	setHandler({ handle }, me);
});
afterEach(() => {
	accountChanged();
	clearShadows();
	setHandler(null);
	handle.mockReset();
});

it('batches visible cards by 25 through the Grain proxy and shares one optimistic like', async () => {
	handle.mockImplementation(async (path) =>
		json({
			galleries: new URL(path, 'https://pds.test').searchParams
				.getAll('uris')
				.map((uri) => ({ uri, favCount: 3 }))
		})
	);
	await Promise.all([
		mine().load(),
		mine().load(),
		...Array.from({ length: 25 }, (_, i) => galleryActions(uri + i, me).load())
	]);
	expect(handle).toHaveBeenCalledTimes(2);
	expect(handle.mock.calls[0][0]).toContain('/xrpc/social.grain.gallery.getGalleries?uris=');
	expect(new Headers(handle.mock.calls[0][1].headers).get('atproto-proxy')).toBe(
		'did:web:grain.social#grain_appview'
	);
	const write = Promise.withResolvers<Response>();
	handle.mockReturnValueOnce(write.promise);
	const pending = mine().toggle();
	await mine().toggle();
	await vi.waitFor(() => expect(mine().likes).toBe(4));
	expect(handle).toHaveBeenCalledTimes(3);
	expect(body(2)).toMatchObject({
		repo: me,
		collection: 'social.grain.favorite',
		record: { $type: 'social.grain.favorite', subject: uri, createdAt: expect.any(String) }
	});
	write.resolve(json({ uri: favorite }));
	await pending;
	expect(mine().favorite).toBe(favorite);
});

it('only deletes a matching favorite of this viewer, with a CID guard, and rolls back denial', async () => {
	handle
		.mockResolvedValueOnce(summary(favorite))
		.mockResolvedValueOnce(json({ value: { subject: uri }, cid: 'cid' }))
		.mockResolvedValueOnce(denied());
	expect(await mine().toggle()).toContain('permissions');
	expect(body(2)).toEqual({
		repo: me,
		collection: 'social.grain.favorite',
		rkey: '3lw5ji4nufk2v',
		swapRecord: 'cid'
	});
	expect(mine().likes).toBe(3);
	expect(mine().favorite).toBe(favorite);
	handle.mockResolvedValueOnce(json({ value: { subject: uri + 'other' }, cid: 'cid' }));
	await mine().toggle();
	expect(handle).toHaveBeenCalledTimes(4);
	handle
		.mockResolvedValueOnce(json({ value: { subject: uri }, cid: 'cid' }))
		.mockResolvedValueOnce(json({}));
	await mine().toggle();
	expect(mine().favorite).toBeUndefined();
	expect(mine().likes).toBe(2);
});

it('never creates on failed or missing viewer lookup, private galleries or foreign favorite URIs', async () => {
	for (const response of [
		denied(),
		json({ galleries: [] }),
		json({ galleries: [{ uri, privateSpace: 'at:space/test' }] }),
		summary(favorite.replace(me, other))
	]) {
		handle.mockResolvedValueOnce(response);
		expect(await mine().toggle()).toBeTruthy();
	}
	expect(handle).toHaveBeenCalledTimes(4);
});

it('discards late results across account changes and does not write when signed out', async () => {
	const pending = Promise.withResolvers<Response>();
	handle.mockReturnValueOnce(pending.promise);
	const old = mine();
	const like = old.toggle();
	await vi.waitFor(() => expect(handle).toHaveBeenCalledOnce());
	accountChanged();
	session.did = other;
	setHandler({ handle }, other);
	pending.resolve(summary());
	await like;
	expect(old.ready).toBe(false);
	expect(mine()).not.toBe(old);
	session.did = null;
	setHandler(null);
	await old.toggle();
	await old.comments();
	expect(await old.comment('test')).toBe(false);
	expect(handle).toHaveBeenCalledOnce();
});

it('checks Grain mutes, Bluesky profiles, live blocks and muted words before showing comments', async () => {
	const row = {
		author: { did: other },
		createdAt: '2026-01-01T00:00:00Z',
		uri: `at://${other}/social.grain.comment/one`,
		text: 'hello'
	};
	handle
		.mockResolvedValueOnce(summary())
		.mockResolvedValueOnce(
			json({
				comments: [
					row,
					{ ...row, uri: row.uri + '2', text: 'spoiler' },
					{ ...row, uri: row.uri + '3', muted: true }
				]
			})
		)
		.mockResolvedValueOnce(json({ profiles: [{ did: other, handle: 'other.test' }] }));
	await mine().comments();
	expect(handle.mock.calls[1][0]).toContain('social.grain.comment.getThread?subject=');
	expect(mine().rows).toHaveLength(2);
	expect(
		mine()
			.rows.filter(visibleComment)
			.map((r) => r.text)
	).toEqual(['hello']);
	patchProfile(other, { blocking: 'at://block' });
	expect(mine().rows.filter(visibleComment)).toEqual([]);
});

it('fails closed on unreadable threads and retries failed comments without a second record key', async () => {
	handle.mockResolvedValueOnce(summary()).mockResolvedValueOnce(denied());
	await mine().comments();
	expect(mine().error).toContain('permissions');
	expect(await mine().comment('hey')).toBe(false);
	handle.mockResolvedValueOnce(json({ comments: [] })).mockResolvedValueOnce(denied());
	await mine().comments();
	const posting = mine().comment(' hey ');
	expect(mine().count).toBe(2);
	expect(await mine().comment('hey')).toBe(false);
	expect(await posting).toBe(false);
	expect(mine().count).toBe(1);
	expect(mine().error).toContain('permissions');
	handle.mockResolvedValueOnce(json({ uri: `at://${me}/social.grain.comment/${body(3).rkey}` }));
	expect(await mine().comment('hey')).toBe(true);
	expect(body(4)).toMatchObject({
		repo: me,
		rkey: body(3).rkey,
		collection: 'social.grain.comment',
		record: {
			$type: 'social.grain.comment',
			text: 'hey',
			subject: uri,
			createdAt: expect.any(String)
		}
	});
	expect(mine().rows[0].text).toBe('hey');
});

it('respects the lexicon grapheme and UTF-8 byte limits', () => {
	expect(validComment('  ')).toBe(false);
	expect(validComment('💛'.repeat(300))).toBe(true);
	expect(validComment('💛'.repeat(301))).toBe(false);
	expect(validComment('👩‍💻'.repeat(300))).toBe(false);
});
