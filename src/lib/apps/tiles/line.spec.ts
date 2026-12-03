import { describe, expect, it, vi } from 'vitest';
import { resolveLinkEmbed } from '@atmo-dev/kit';
import { linkEmbeds } from '../index.js';
import { tileCard, tileLine } from './line.js';

const did = 'did:plc:izttpdp3l6vss5crelt5kcux';
const uri = `at://${did}/ing.dasl.masl/3n3p2o7y7g22o`;
const picture = 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy';
const json = (value: unknown, status = 200) =>
	new Response(JSON.stringify(value), {
		status,
		headers: { 'content-type': 'application/json' }
	});
const directory = {
	id: did,
	service: [
		{
			id: '#atproto_pds',
			type: 'AtprotoPersonalDataServer',
			serviceEndpoint: 'https://pds.example-host.org'
		}
	]
};
const record = {
	value: {
		$type: 'ing.dasl.masl',
		tile: {
			name: 'Anatomy of a Protist',
			description: 'Parts of a cell.',
			screenshots: [{ src: '/shot.png' }],
			resources: {
				'/shot.png': { src: { ref: { $link: picture }, mimeType: 'image/png' } }
			}
		}
	}
};

describe('a line that is a mini-app', () => {
	it('is matched among the app’s embeds by its at-URI alone, with a DID', () => {
		expect(resolveLinkEmbed(uri, linkEmbeds)).toMatchObject({
			embed: tileLine,
			ref: { uri, did, rkey: '3n3p2o7y7g22o' }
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

	it('reads the card from the directory and the author’s server, once, without the app view', async () => {
		const asked: string[] = [];
		const fetch = vi.fn(async (input: RequestInfo | URL) => {
			const url = new URL(String(input));
			asked.push(url.hostname);
			return url.hostname === 'plc.directory' ? json(directory) : json(record);
		}) as unknown as typeof globalThis.fetch;
		const pointer = { uri, did, rkey: '3n3p2o7y7g22o' };
		const card = await tileCard(pointer, fetch);
		expect(card).toMatchObject({
			title: 'Anatomy of a Protist',
			description: 'Parts of a cell.',
			image: `https://cdn.bsky.app/img/feed_thumbnail/plain/${did}/${picture}@jpeg`
		});
		expect(asked).toEqual(['plc.directory', 'pds.example-host.org']);
		// Seen again: nothing is asked.
		expect(await tileCard(pointer, fetch)).toBe(card);
		expect(asked).toHaveLength(2);
	});

	it('does not keep a failure, and says when there is no such mini-app', async () => {
		const pointer = { uri: `at://${did}/ing.dasl.masl/other`, did, rkey: 'other' };
		let down = true;
		const fetch = vi.fn(async (input: RequestInfo | URL) => {
			const url = new URL(String(input));
			if (url.hostname === 'plc.directory') return json(directory);
			return down ? json({}, 500) : json({ error: 'RecordNotFound' }, 400);
		}) as unknown as typeof globalThis.fetch;
		await expect(tileCard(pointer, fetch)).rejects.toThrow();
		down = false;
		expect(await tileCard(pointer, fetch)).toBeNull();
	});
});
