import { describe, expect, it } from 'vitest';
import { defaultLinkEmbeds, resolveLinkEmbed } from '@atmo-dev/kit';
import { appLinkEmbeds, postEmbed, profileEmbed } from './index.js';

const did = 'did:plc:ewvi7nxzyoun6zhxrhs64oiz';
const match = (value: string) => resolveLinkEmbed(value, appLinkEmbeds);

describe('links shown as what they point to', () => {
	it('shows a post link as this app’s card, on Bluesky and clients with its paths', () => {
		for (const host of ['bsky.app', 'mu.social', 'blacksky.community', 'witchsky.app'])
			expect(match(`https://${host}/profile/alice.test/post/3kabc`)).toMatchObject({
				embed: postEmbed,
				ref: { actor: 'alice.test', rkey: '3kabc' }
			});
		expect(match(`https://bsky.app/profile/${did}/post/3kabc`)?.ref).toEqual({
			actor: did,
			rkey: '3kabc'
		});
	});

	it('shows a post’s at-URI alone on a line the same way, and no other record’s', () => {
		expect(match(`at://${did}/app.bsky.feed.post/3kabc`)).toMatchObject({
			embed: postEmbed,
			ref: { actor: did, rkey: '3kabc' }
		});
		expect(match(`at://${did}/app.bsky.feed.like/3kabc`)).toBeNull();
		expect(match(`at://${did}/app.bsky.graph.list/3kabc`)).toBeNull();
	});

	it('shows a profile link as this app’s card', () => {
		expect(match('https://bsky.app/profile/alice.test')).toMatchObject({
			embed: profileEmbed,
			ref: { actor: 'alice.test' }
		});
	});

	it('matches the sites whose links open here, the same ones as plain links', () => {
		expect(match('https://deer.social/profile/alice.test/post/3kabc')?.embed).toBe(postEmbed);
		expect(match('https://www.bsky.app/profile/alice.test')?.embed).toBe(profileEmbed);
		expect(match('http://bsky.app/profile/alice.test')).toBeNull();
	});

	it('leaves feeds, lists, other sites and look-alikes as links', () => {
		expect(match('https://bsky.app/profile/alice.test/feed/abc')).toBeNull();
		expect(match('https://bsky.app/profile/alice.test/lists/abc')).toBeNull();
		expect(match('https://bsky.app/settings')).toBeNull();
		expect(match('https://bsky.app.evil.example/profile/a/post/b')).toBeNull();
		expect(match('https://example.com/profile/a/post/b')).toBeNull();
	});

	it('uses none of Kit’s cards that open another site, and keeps its players', () => {
		const ids = appLinkEmbeds.map((embed) => embed.id);
		const kit = defaultLinkEmbeds.filter((embed) => ['post', 'profile'].includes(embed.id));
		expect(kit).toHaveLength(2);
		for (const embed of kit) expect(appLinkEmbeds).not.toContain(embed);
		// Everything Kit would match is matched here too, by an embed of the same name.
		expect(ids).toEqual(expect.arrayContaining(defaultLinkEmbeds.map((embed) => embed.id)));
		// The apps' own embeds come first: an atmo.blog post is a blog card, not a link.
		expect(ids.indexOf('blog')).toBeLessThan(ids.indexOf('post'));
		expect(new Set(ids).size).toBe(ids.length);
	});
});
