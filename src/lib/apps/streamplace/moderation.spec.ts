import { afterEach, describe, expect, it, vi } from 'vitest';
import { parsePrefs } from '#lib/state/prefs.js';
import { coveredStream } from './covered.js';
import { kept, listed, nodeError, streamCard, streamVerdict, withTimeout } from './moderation.js';

const did = 'did:plc:streamerstreamerstreamer';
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
const author = (extra: Record<string, unknown> = {}) => ({
	$type: 'app.bsky.actor.defs#profileViewDetailed',
	did,
	handle: 'streamer.test',
	labels: [],
	...extra
});
const label = (val: string, src = LABELER) => ({ src, uri: did, val, cts: '2026-01-01T00:00:00Z' });

describe('streamVerdict', () => {
	it('lets an account nothing is known against through', () => {
		expect(streamVerdict(author(), signedIn)).toEqual({ muted: undefined, cover: undefined });
		expect(streamVerdict(undefined, signedIn)).toEqual({});
	});

	it('hides blocked and blocking accounts', () => {
		expect(
			streamVerdict(author({ viewer: { blocking: 'at://x/app.bsky.graph.block/1' } }), signedIn)
		).toEqual({ hidden: 'Blocked account' });
		expect(streamVerdict(author({ viewer: { blockedBy: true } }), signedIn)).toEqual({
			hidden: 'This account has blocked you'
		});
	});

	it('keeps muted accounts out of lists, behind a click on their own page', () => {
		const verdict = streamVerdict(author({ viewer: { muted: true } }), signedIn);
		expect(verdict).toMatchObject({ muted: 'Muted account' });
		expect(verdict.hidden).toBeUndefined();
		expect(listed(verdict)).toBe(false);
	});

	it('hides accounts labelled by moderators', () => {
		for (const who of [signedIn, signedOut])
			expect(streamVerdict(author({ labels: [label('!hide')] }), who)).toEqual({
				hidden: 'Hidden by moderators'
			});
	});

	it('hides an account labelled adult while adult content is off, covers it while on', () => {
		const adult = author({ labels: [label('porn')] });
		expect(streamVerdict(adult, signedOut).hidden).toBeTruthy();
		expect(streamVerdict(adult, signedIn).hidden).toBeTruthy();
		const on = streamVerdict(adult, adultOn);
		expect(on.hidden).toBeUndefined();
		expect(on.cover).toBe('Adult content');
		expect(listed(on)).toBe(true);
	});
});

describe('streamCard', () => {
	it('plays only what nothing covers', () => {
		expect(streamCard({}, false)).toBe('card');
	});

	it('shows no picture and nothing to play under the post’s media gate', () => {
		expect(streamCard({}, true)).toBe('row');
	});

	it('covers what the account’s labels cover', () => {
		expect(streamCard({ cover: 'Adult content' }, false)).toBe('row');
	});

	it('falls back to the plain link for blocked, hidden or muted accounts', () => {
		expect(streamCard({ hidden: 'Blocked account' }, false)).toBe('link');
		expect(streamCard({ muted: 'Muted account' }, true)).toBe('link');
	});
});

describe('kept', () => {
	it('covers what a list would leave out, so a kept item never shows its picture', () => {
		const adult = streamVerdict(author({ labels: [label('porn')] }), signedOut);
		expect(kept(adult).cover).toBeTruthy();
		expect(
			kept(streamVerdict(author({ labels: [label('graphic-media')] }), signedIn)).cover
		).toBeTruthy();
		expect(kept({ muted: 'Muted account' }).cover).toBe('Muted account');
		expect(kept({ hidden: 'Blocked account' }).cover).toBe('Blocked account');
	});

	it('leaves a clean verdict as it is', () => {
		expect(kept({})).toEqual({});
		expect(kept({ cover: 'Graphic media' })).toEqual({ cover: 'Graphic media' });
	});
});

describe('coveredStream', () => {
	it('takes the pictures out', () => {
		const item = {
			uri: 'x',
			author: { did, handle: 'a', avatar: 'https://cdn/a.jpg' },
			record: { title: 'T', thumb: { ref: { $link: 'cid' } } }
		};
		const covered = coveredStream(item);
		expect(covered.author.avatar).toBeUndefined();
		expect(covered.record.thumb).toBeUndefined();
		expect(covered.record.title).toBe('T');
		expect(item.author.avatar).toBe('https://cdn/a.jpg');
	});
});

describe('withTimeout', () => {
	afterEach(() => void vi.useRealTimers());

	it('gives up on a read that never settles', async () => {
		vi.useFakeTimers();
		const pending = withTimeout(new Promise(() => {}), 100);
		vi.advanceTimersByTime(100);
		await expect(pending).rejects.toMatchObject({ name: 'TimeoutError' });
	});

	it('passes answers and errors through', async () => {
		await expect(withTimeout(Promise.resolve(1))).resolves.toBe(1);
		await expect(withTimeout(Promise.reject(new Error('no')))).rejects.toThrow('no');
	});
});

describe('nodeError', () => {
	it('says calmly what went wrong', () => {
		expect(nodeError(new DOMException('x', 'TimeoutError'))).toBe('Streamplace did not answer');
		expect(nodeError(Object.assign(new Error('x'), { status: 404 }))).toBe('Not found');
		expect(nodeError(new TypeError('Failed to fetch'))).toBe('Network error');
		expect(nodeError(undefined)).toBe('Something went wrong');
	});
});
