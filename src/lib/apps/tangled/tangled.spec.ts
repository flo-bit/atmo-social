import { describe, expect, it, vi } from 'vitest';
import { resolveLinkEmbed } from '@atmo-dev/kit';
import type { TangledLinkEmbedRef } from '@atmo-dev/kit/tangled';

const session = vi.hoisted(() => ({ did: null as string | null }));
vi.mock('#lib/state/session.svelte.js', () => ({ session }));
const actions = vi.hoisted(() => ({ createRecord: vi.fn(), deleteRecord: vi.fn() }));
vi.mock('#lib/actions.js', () => actions);

const { tangled } = await import('./index.js');
const { linkEmbeds, optionalApps } = await import('../index.js');
const { appLinkEmbeds } = await import('#lib/embeds/index.js');
const { appsWithRecords } = await import('../enabled.js');
const { writerFor } = await import('./write.js');
const { loadInChatOnClick } = await import('./links.js');

const viewer = 'did:plc:viewerviewerviewerviewer';
const match = (url: string) => resolveLinkEmbed(url, linkEmbeds);
const refOf = (url: string) => match(url)?.ref as TangledLinkEmbedRef;

describe('the Tangled app', () => {
	it('is offered on profiles with repositories or snippets, and can be switched off', () => {
		expect(optionalApps).toContain(tangled);
		expect(tangled.description).toMatch(/^[^\n]+\.$/);
		expect(tangled.profile?.sections.map((section) => section.id)).toEqual([
			'repos',
			'activity',
			'snippets'
		]);
		// An account with snippets and no repository opens on them.
		expect(tangled.profile?.first?.(['sh.tangled.string'])).toBe('snippets');
		expect(tangled.profile?.first?.(['sh.tangled.repo', 'sh.tangled.string'])).toBeUndefined();
		for (const collection of [
			'org.tangled.repo.declaration',
			'sh.tangled.repo',
			'org.tangled.snippet.string',
			'sh.tangled.string'
		])
			expect(appsWithRecords([tangled], ['app.bsky.feed.post', collection])).toEqual([tangled]);
		// A Tangled profile alone, a star or a follow: nothing to show.
		expect(
			appsWithRecords(
				[tangled],
				[
					'org.tangled.actor.profile',
					'sh.tangled.actor.profile',
					'org.tangled.feed.star',
					'sh.tangled.graph.follow'
				]
			)
		).toEqual([]);
	});

	it('shows each kind of Tangled link as Kit’s card, in its own frame', () => {
		const cases = {
			'https://tangled.org/tangled.org/core': 'tangled-repo',
			'https://tangled.sh/@tangled.org/core': 'tangled-repo',
			'https://tangled.org/tangled.org/core/issues/4929': 'tangled-issue',
			'https://tangled.org/tangled.org/core/pulls/4937': 'tangled-pull',
			'https://tangled.org/tangled.org/core/commit/c974f84': 'tangled-commit',
			'https://tangled.org/tangled.org/core/blob/master/flake.nix#L10-34': 'tangled-file',
			'https://tangled.org/strings/oppi.li/3lvy2qbitmw22': 'tangled-snippet',
			[`https://tangled.org/strings/${viewer}/3lvy2qbitmw22`]: 'tangled-snippet'
		};
		for (const [url, id] of Object.entries(cases)) expect(match(url)?.embed.id, url).toBe(id);
		expect(refOf('https://tangled.org/tangled.org/core/blob/master/flake.nix#L10-34').link).toEqual(
			expect.objectContaining({ kind: 'file', path: 'flake.nix', lines: { start: 10, end: 34 } })
		);
		// The same embeds outside posts, before posts and profiles.
		const ids = appLinkEmbeds.map((embed) => embed.id);
		expect(ids).toEqual(expect.arrayContaining(Object.values(cases)));
		expect(ids.indexOf('tangled-repo')).toBeLessThan(ids.indexOf('post'));
		// The older snippet embed is gone.
		expect(ids).not.toContain('tangled-string');
		for (const url of [
			'https://tangled.org/',
			'https://tangled.org/tangled.org',
			'https://tangled.org.evil.example/tangled.org/core',
			'https://github.com/tangled.org/core'
		])
			expect(match(url)?.embed.id ?? '', url).not.toMatch(/^tangled-/);
	});

	it('puts the cards that read the most behind a click in a chat', () => {
		const behind = tangled.linkEmbeds!.filter(loadInChatOnClick).map((embed) => embed.id);
		expect(behind).toEqual(['tangled-commit', 'tangled-file', 'tangled-snippet']);
	});

	it('reads nothing ahead of the frame’s moderation', () => {
		for (const embed of tangled.linkEmbeds!) expect(embed.data).toBeUndefined();
	});

	it('gives the cards a Star button only while someone is signed in, following sign-in', () => {
		const ref = refOf('https://tangled.org/tangled.org/core');
		session.did = null;
		expect(ref.options.write).toBeUndefined();
		expect(ref.options.viewer).toBeUndefined();
		session.did = viewer;
		// The ref a card was given earlier sees it too: nothing has to be made anew.
		expect(ref.options.write).toBe(writerFor(viewer));
		expect(ref.options.viewer).toBe(viewer);
		// The same writer on every read, and another account's after a switch.
		expect(ref.options.write).toBe(ref.options.write);
		session.did = 'did:plc:otherotherotherotherothe';
		expect(ref.options.viewer).toBe('did:plc:otherotherotherotherothe');
		expect(ref.options.write).toBe(writerFor('did:plc:otherotherotherotherothe'));
		expect(ref.options.write).not.toBe(writerFor(viewer));
		session.did = null;
		expect(ref.options.write).toBeUndefined();
	});
});
