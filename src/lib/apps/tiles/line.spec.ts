import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveLinkEmbed, type LinkEmbedDefinition } from '@atmo-dev/kit';
import type { TileLinkEmbedRef } from '@atmo-dev/kit/tiles';
import { parsePrefs } from '#lib/state/prefs.js';

const viewer = 'did:plc:viewerviewerviewerviewer';
const session = vi.hoisted(() => ({
	did: 'did:plc:viewerviewerviewerviewer' as string | null,
	prefsReady: true,
	moderation: {} as any
}));
vi.mock('#lib/state/session.svelte.js', () => ({ session }));
const lookUp = vi.hoisted(() => vi.fn());
vi.mock('./authors.js', () => ({ lookUp }));

const { linkEmbeds } = await import('../index.js');
const { rememberAccount } = await import('./accounts.svelte.js');
const {
	TILE_CARD_ENDPOINT,
	chatTileEmbed,
	loadTileCard,
	tileCardEmbed,
	tileCardVerdict,
	tileLine
} = await import('./line.js');
session.moderation = { viewerDid: viewer, prefs: parsePrefs([]).moderation };

const did = 'did:plc:izttpdp3l6vss5crelt5kcux';
const rkey = '3n3p2o7y7g22o';
const uri = `at://${did}/ing.dasl.masl/${rkey}`;
const pointer = { uri, did, rkey };
const card = {
	title: 'Anatomy of a Protist',
	description: 'Parts of a cell.',
	image: `https://cdn.bsky.app/img/feed_thumbnail/plain/${did}/bafkreishot@jpeg`,
	author: { did }
};
const settle = () => new Promise((resolve) => setTimeout(resolve));
/** The options an embed gives a link it matches. */
const optionsOf = (embed: LinkEmbedDefinition, link = uri) =>
	(resolveLinkEmbed(link, [embed])!.ref as TileLinkEmbedRef).options;
const LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';
const profile = (who: string, extra: Record<string, unknown> = {}) =>
	({ did: who, handle: `${who.slice(-4)}.test`, labels: [], viewer: {}, ...extra }) as any;
const labelled = (who: string, val: string) =>
	profile(who, { labels: [{ src: LABELER, uri: who, val, cts: '2026-01-01T00:00:00Z' }] });

beforeEach(() => {
	lookUp.mockImplementation(async (who: string) => profile(who));
});
afterEach(() => {
	vi.unstubAllGlobals();
	lookUp.mockReset();
});

describe('a mini-app named by its at-URI', () => {
	it('is matched among the app’s embeds by its at-URI alone, with a DID', () => {
		expect(resolveLinkEmbed(uri, linkEmbeds)).toMatchObject({
			embed: tileLine,
			ref: { pointer }
		});
		// A handle would have to be resolved, and could name another account each time.
		expect(resolveLinkEmbed('at://robin.berjon.com/ing.dasl.masl/abc', linkEmbeds)).toBeNull();
		expect(resolveLinkEmbed(`at://${did}/app.bsky.feed.post/abc`, [tileLine])).toBeNull();
		expect(resolveLinkEmbed(`${uri}?x=1`, linkEmbeds)).toBeNull();
		// Never a web address: link cards in posts are not its business.
		expect(tileLine.match(new URL('https://mu.social/profile/a/post/b'))).toBeNull();
		// The card is the app's own; nothing is put behind a second button.
		expect(tileLine.requests).toBe('app');
	});

	it('is full size in articles and small in descriptions, and keeps its room in a chat', () => {
		expect(optionsOf(tileLine).compact).toBeUndefined();
		expect(optionsOf(tileCardEmbed).compact).toBe(true);
		expect(tileLine.compactHeight).toBe(56);
		// One component for every such embed.
		expect(tileCardEmbed.load).toBe(tileLine.load);
	});
});

describe('loadTileCard', () => {
	it('asks the app’s own endpoint and no one else, once a session', async () => {
		const fetch = vi.fn(async () => Response.json(card));
		vi.stubGlobal('fetch', fetch);
		expect(await loadTileCard(pointer)).toMatchObject({ title: card.title, image: card.image });
		expect(await loadTileCard(pointer)).toMatchObject({ title: card.title });
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(String((fetch.mock.calls[0] as unknown[])[0])).toBe(
			`${TILE_CARD_ENDPOINT}?uri=${encodeURIComponent(uri)}`
		);
	});

	it('names the author by the handle the reader’s own lookup has', async () => {
		const other = { ...pointer, uri: `at://${did}/ing.dasl.masl/named`, rkey: 'named' };
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => Response.json({ ...card, author: { did, handle: 'old.test' } }))
		);
		rememberAccount(profile(did, { handle: 'robin.test' }));
		expect((await loadTileCard(other))?.author).toEqual({ did, handle: 'robin.test' });
	});

	it('says when there is no such mini-app, and does not keep a failure', async () => {
		const other = { ...pointer, uri: `at://${did}/ing.dasl.masl/other`, rkey: 'other' };
		let status = 502;
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => Response.json(null, { status }))
		);
		await expect(loadTileCard(other)).rejects.toThrow();
		status = 404;
		expect(await loadTileCard(other)).toBeNull();
	});
});

describe('tileCardVerdict', () => {
	const writer = 'did:plc:writerwriterwriterwriter';
	const verdict = tileCardVerdict();

	it('is pending until the writer and the author are known, then shows the card', async () => {
		const author = 'did:plc:authorauthorauthorauthor';
		const tile = { uri: `at://${author}/ing.dasl.masl/x`, did: author, rkey: 'x' };
		expect(verdict(tile, undefined, { by: writer })).toEqual({ pending: true });
		await settle();
		expect(verdict(tile, undefined, { by: writer })).toEqual({});
		expect(lookUp.mock.calls.map(([who]) => who).sort()).toEqual([author, writer].sort());
	});

	it('goes by the author alone where nobody is named as the writer, or the reader wrote it', async () => {
		const author = 'did:plc:authoronlyauthoronlyauth';
		rememberAccount(profile(author));
		const tile = { uri: `at://${author}/ing.dasl.masl/x`, did: author, rkey: 'x' };
		expect(verdict(tile, undefined, {})).toEqual({});
		expect(verdict(tile, undefined, { by: viewer })).toEqual({});
		// The reader is not looked up.
		await settle();
		expect(lookUp).not.toHaveBeenCalled();
	});

	it('does not take an empty writer for no writer', () => {
		const author = 'did:plc:authoronlyauthoronlyauth';
		rememberAccount(profile(author));
		const tile = { uri: `at://${author}/ing.dasl.masl/x`, did: author, rkey: 'x' };
		expect(verdict(tile, undefined, { by: '' })).not.toEqual({});
	});

	it('leaves the link as written for a hidden writer or author, and covers a warned one', () => {
		const clean = 'did:plc:cleancleancleancleanclea';
		const hidden = 'did:plc:hiddenhiddenhiddenhidden';
		const warned = 'did:plc:warnedwarnedwarnedwarned';
		rememberAccount(profile(clean));
		rememberAccount(labelled(hidden, '!hide'));
		rememberAccount(labelled(warned, '!warn'));
		const tile = (author: string) => ({
			uri: `at://${author}/ing.dasl.masl/x`,
			did: author,
			rkey: 'x'
		});
		expect(verdict(tile(clean), undefined, { by: hidden })).toEqual({ hidden: true });
		expect(verdict(tile(hidden), undefined, { by: clean })).toEqual({ hidden: true });
		expect(verdict(tile(warned), undefined, { by: clean })).toEqual({ warning: 'Content warning' });
		expect(verdict(tile(clean), undefined, { by: warned })).toEqual({ warning: 'Content warning' });
	});

	it('reads the writer from where the place keeps them: a chat’s own checks', () => {
		const author = 'did:plc:chatauthorchatauthorchat';
		rememberAccount(profile(author));
		const tile = { uri: `at://${author}/ing.dasl.masl/x`, did: author, rkey: 'x' };
		const checked = new Map([['did:plc:sender', { warning: 'Rude' }]]);
		const chat = tileCardVerdict((sender) => checked.get(sender));
		expect(chat(tile, undefined, { by: 'did:plc:sender' })).toEqual({ warning: 'Rude' });
		// A sender the chat has not checked yet is not known, never cleared.
		expect(chat(tile, undefined, { by: 'did:plc:newcomer' })).toEqual({ pending: true });
	});

	it('takes the chat’s own checks in the chat’s embed: none yet, a profile, or a failure', () => {
		const author = 'did:plc:chatauthorchatauthorchat';
		const sender = 'did:plc:sendersendersendersender';
		const tile = { uri: `at://${author}/ing.dasl.masl/x`, did: author, rkey: 'x' };
		const senders = new Map<string, any>();
		const embed = chatTileEmbed(senders);
		const ask = () => optionsOf(embed, tile.uri).verdict!(tile, undefined, { by: sender });
		expect(ask()).toEqual({ pending: true });
		senders.set(sender, labelled(sender, '!warn'));
		expect(ask()).toEqual({ warning: 'Content warning' });
		senders.set(sender, null);
		expect(ask()).toEqual({ hidden: true });
		expect(optionsOf(embed, tile.uri).compact).toBe(true);
	});
});
