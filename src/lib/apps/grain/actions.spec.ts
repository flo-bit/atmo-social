import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setHandler, settleAuth } from '#lib/api.js';
import { accountChanged } from '#lib/state/account-change.js';
import { parsePrefs } from '#lib/state/prefs.js';
import { patchProfile, clearShadows } from '#lib/state/shadow.svelte.js';
import { galleryActions, validComment } from './actions.svelte.js';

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
	vi.useRealTimers();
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
	const pending = mine().setFavorite(true);
	await mine().setFavorite(true);
	await vi.waitFor(() => expect(mine().likes).toBe(4));
	expect(handle).toHaveBeenCalledTimes(3);
	expect(body(2)).toMatchObject({
		repo: me,
		collection: 'social.grain.favorite',
		record: { $type: 'social.grain.favorite', subject: uri, createdAt: expect.any(String) }
	});
	const saved = `at://${me}/social.grain.favorite/${body(2).rkey}`;
	write.resolve(json({ uri: saved }));
	await pending;
	expect(mine().favorite).toBe(saved);
});

it('only deletes a matching favorite of this viewer, with a CID guard, and rolls back denial', async () => {
	handle
		.mockResolvedValueOnce(summary(favorite))
		.mockResolvedValueOnce(json({ uri: favorite, value: { subject: uri }, cid: 'cid' }))
		.mockResolvedValueOnce(denied());
	expect(await mine().setFavorite(false)).toContain('permissions');
	expect(body(2)).toEqual({
		repo: me,
		collection: 'social.grain.favorite',
		rkey: '3lw5ji4nufk2v',
		swapRecord: 'cid'
	});
	expect(mine().likes).toBe(3);
	expect(mine().favorite).toBe(favorite);
	handle.mockResolvedValueOnce(
		json({ uri: favorite, value: { subject: uri + 'other' }, cid: 'cid' })
	);
	await mine().setFavorite(false);
	expect(handle).toHaveBeenCalledTimes(4);
	handle
		.mockResolvedValueOnce(json({ uri: favorite, value: { subject: uri }, cid: 'cid' }))
		.mockResolvedValueOnce(json({}));
	await mine().setFavorite(false);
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
		expect(await mine().setFavorite(true)).toBeTruthy();
	}
	expect(handle).toHaveBeenCalledTimes(4);
});

it('discards late results across account changes and does not write when signed out', async () => {
	const pending = Promise.withResolvers<Response>();
	handle.mockReturnValueOnce(pending.promise);
	const old = mine();
	const like = old.setFavorite(true);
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
	await old.setFavorite(true);
	await old.comments();
	expect(await old.comment('test')).toBe(false);
	expect(handle).toHaveBeenCalledOnce();
});

it('drops queued batches across logout even when the same DID signs back in', async () => {
	const previous = mine();
	const queued = previous.load();
	accountChanged();
	const next = mine();
	handle.mockResolvedValueOnce(summary(favorite));
	await Promise.all([expect(queued).rejects.toThrow('account changed'), next.load()]);
	expect(handle).toHaveBeenCalledOnce();
	expect(previous.ready).toBe(false);
	expect(next.favorite).toBe(favorite);
	await previous.setFavorite(false);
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
					{ ...row, uri: row.uri + '3', muted: true },
					{ ...row, uri: row.uri + '4', privateSpace: 'at:space/test' }
				]
			})
		)
		.mockResolvedValueOnce(json({ profiles: [{ did: other, handle: 'other.test' }] }));
	await mine().comments();
	expect(handle.mock.calls[1][0]).toContain('social.grain.comment.getThread?subject=');
	expect(mine().rows.map((r) => r.text)).toEqual(['hello']);
	session.moderation = { viewerDid: me, prefs: parsePrefs([]).moderation };
	expect(mine().rows.map((r) => r.text)).toEqual(['hello', 'spoiler']);
	patchProfile(other, { blocking: 'at://block' });
	expect(mine().rows).toEqual([]);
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

it('does not undo a pre-existing favorite on a pending first read or retry after failure', async () => {
	const pending = Promise.withResolvers<Response>();
	handle.mockResolvedValueOnce(denied()).mockReturnValueOnce(pending.promise);
	await expect(mine().load()).rejects.toMatchObject({ status: 403 });
	expect(mine().ready).toBe(false);
	expect(mine().summaryFailed).toBe(true);
	const retry = mine().load();
	expect(mine().summaryFailed).toBe(false);
	const like = mine().setFavorite(true);
	pending.resolve(summary(favorite));
	await Promise.all([retry, like]);
	expect(mine().favorite).toBe(favorite);
	expect(mine().likes).toBe(3);
	expect(handle).toHaveBeenCalledTimes(2);
});

it.each([true, false])(
	'keeps the original intent (%s) if the summary changed while stale',
	async (wanted) => {
		vi.useFakeTimers({ toFake: ['Date'] });
		handle
			.mockResolvedValueOnce(summary(wanted ? undefined : favorite))
			.mockResolvedValueOnce(summary(wanted ? favorite : undefined));
		await mine().load();
		expect(!mine().favorite).toBe(wanted);
		vi.setSystemTime(Date.now() + 121_000);
		await mine().setFavorite(wanted);
		expect(!!mine().favorite).toBe(wanted);
		expect(mine().likes).toBe(3);
		expect(handle).toHaveBeenCalledTimes(2);
	}
);

const row = (key: string, did = other) => ({
	uri: `at://${did}/social.grain.comment/${key}`,
	author: { did },
	text: key,
	createdAt: '2026-01-01T00:00:00Z'
});
const profiles = () => json({ profiles: [{ did: other, handle: 'other.test' }, session.profile] });
const texts = () => mine().rows.map((r) => r.text);

it('revalidates only stale opens, replaces deleted and muted comments, and restarts pagination', async () => {
	vi.useFakeTimers({ toFake: ['Date'] });
	handle
		.mockResolvedValueOnce(summary())
		.mockResolvedValueOnce(json({ comments: [row('deleted'), row('muted')], cursor: 'old' }))
		.mockResolvedValueOnce(profiles())
		.mockResolvedValueOnce(json({ comments: [row('later')] }))
		.mockResolvedValueOnce(profiles());
	await mine().comments();
	await mine().comments(true);
	await mine().comments();
	expect(texts()).toEqual(['deleted', 'muted', 'later']);
	expect(handle).toHaveBeenCalledTimes(5);
	vi.setSystemTime(Date.now() + 31_000);
	handle.mockResolvedValueOnce(denied());
	await mine().comments();
	expect(mine().refreshFailed).toBe(true);
	expect(mine().rows).toEqual([]);
	expect(await mine().comment('not posted')).toBe(false);
	handle
		.mockResolvedValueOnce(
			json({ comments: [{ ...row('muted'), muted: true }, row('new')], cursor: 'fresh' })
		)
		.mockResolvedValueOnce(profiles())
		.mockResolvedValueOnce(json({ comments: [row('next')] }))
		.mockResolvedValueOnce(profiles());
	await mine().comments();
	expect(mine().refreshFailed).toBe(false);
	expect(texts()).toEqual(['new']);
	expect(handle.mock.calls[6][0]).not.toContain('cursor=');
	await mine().comments(true);
	expect(handle.mock.calls[8][0]).toContain('cursor=fresh');
	expect(texts()).toEqual(['new', 'next']);
});

it('protects in-flight and unindexed comments, then follows server visibility without duplicates', async () => {
	vi.useFakeTimers({ toFake: ['Date'] });
	const write = Promise.withResolvers<Response>();
	handle
		.mockResolvedValueOnce(summary())
		.mockResolvedValueOnce(json({ comments: [], totalCount: 0 }))
		.mockReturnValueOnce(write.promise);
	await mine().comments();
	const posting = mine().comment('local');
	vi.setSystemTime(Date.now() + 31_000);
	await mine().comments();
	expect(handle).toHaveBeenCalledTimes(3);
	const local = { ...row('local', me), uri: row(body(2).rkey, me).uri };
	write.resolve(json({ uri: local.uri }));
	await posting;
	handle.mockResolvedValueOnce(json({ comments: [], totalCount: 0 }));
	await mine().comments();
	expect(texts()).toEqual(['local']);
	expect(mine().count).toBe(1);
	vi.setSystemTime(Date.now() + 31_000);
	handle
		.mockResolvedValueOnce(json({ comments: [local], totalCount: 1 }))
		.mockResolvedValueOnce(profiles());
	await mine().comments();
	expect(texts()).toEqual(['local']);
	expect(mine().count).toBe(1);
	vi.setSystemTime(Date.now() + 31_000);
	handle.mockResolvedValueOnce(json({ comments: [], totalCount: 0 }));
	await mine().comments();
	expect(texts()).toEqual([]);
});

it('respects the lexicon grapheme and UTF-8 byte limits', () => {
	expect(validComment('  ')).toBe(false);
	expect(validComment('💛'.repeat(300))).toBe(true);
	expect(validComment('💛'.repeat(301))).toBe(false);
	expect(validComment('👩‍💻'.repeat(300))).toBe(false);
});
