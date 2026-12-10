import { describe, expect, it } from 'vitest';
import { appsWithRecords } from '../enabled.js';
import { apps, linkEmbeds } from '../index.js';
import { reviewEmbed, watch } from './index.js';

const did = 'did:plc:257wekqxg4hyapkq6k47igmp';
const rkey = '3mtlclqufwcya';
const uri = `at://${did}/social.popfeed.feed.review/${rkey}`;
const match = (link: string) => linkEmbeds.find((embed) => embed.match(new URL(link)));

describe('the Movies & TV app', () => {
	it('is listed, with its page, its line for Settings and its profile sections', () => {
		expect(apps).toContain(watch);
		expect(watch).toMatchObject({ id: 'watch', label: 'Movies & TV', page: '/watch' });
		expect(watch.icon).toBeDefined();
		expect(watch.description).toBeTruthy();
		expect(watch.description).not.toMatch(/\n|atproto|AT Protocol/i);
		expect(watch.profile?.sections.map((section) => section.id)).toEqual([
			'watched',
			'reviews',
			'watchlist'
		]);
	});

	it('is offered on profiles with reviews or list items, not with other Popfeed records alone', () => {
		expect(appsWithRecords([watch], ['social.popfeed.feed.review'])).toEqual([watch]);
		expect(appsWithRecords([watch], ['social.popfeed.feed.listItem'])).toEqual([watch]);
		expect(appsWithRecords([watch], ['social.popfeed.feed.list', 'app.bsky.feed.post'])).toEqual(
			[]
		);
	});
});

describe('links to reviews', () => {
	it('show atmo.watch and Popfeed reviews as review cards that open on atmo.watch', () => {
		for (const link of [
			`https://atmo.watch/profile/flo-bit.dev/review/${rkey}`,
			`https://popfeed.social/review/${uri}`,
			`https://popfeed.social/review/${encodeURIComponent(uri)}`
		]) {
			expect(match(link), link).toBe(reviewEmbed);
			const ref = reviewEmbed.match(new URL(link))!;
			expect(ref.rkey).toBe(rkey);
			expect(ref.href).toMatch(/^https:\/\/atmo\.watch\/profile\/[^/]+\/review\/3mtlclqufwcya$/);
		}
	});

	it('show a line that is a review’s at-URI as its card', () => {
		const ref = reviewEmbed.matchAtUri?.({
			uri,
			authority: did,
			collection: 'social.popfeed.feed.review',
			rkey
		} as any);
		expect(ref).toMatchObject({
			actor: did,
			rkey,
			href: `https://atmo.watch/profile/${did}/review/${rkey}`
		});
	});

	it('leave links to a title, a list or a profile as ordinary link cards', () => {
		for (const link of [
			'https://atmo.watch/movie/13-forrest-gump',
			'https://atmo.watch/tv/1399-game-of-thrones',
			`https://atmo.watch/profile/flo-bit.dev/list/${rkey}`,
			'https://atmo.watch/profile/flo-bit.dev',
			`https://example.com/profile/flo-bit.dev/review/${rkey}`
		])
			expect(match(link), link).toBeUndefined();
	});
});
