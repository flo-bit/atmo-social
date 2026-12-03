import { describe, expect, it } from 'vitest';
import { parsePrefs } from '../state/prefs.js';
import type { PostView } from '../types.js';
import { shownPreview } from './preview.js';

const LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';
const me = 'did:plc:me';
const t = (name: string) => `app.bsky.actor.defs#${name}`;
const label = (val: string, uri: string) => ({
	src: LABELER,
	uri,
	val,
	cts: '2026-01-01T00:00:00Z'
});
const options = (raw: any[] = []) => ({
	viewerDid: me as any,
	prefs: parsePrefs(raw).moderation
});
const muting = (word: string) =>
	options([
		{ $type: t('mutedWordsPref'), items: [{ id: '1', value: word, targets: ['content'] }] }
	]);
const adult = () => options([{ $type: t('adultContentPref'), enabled: true }]);

const author = (who: string, extra: { following?: boolean; labels?: string[] } = {}) => ({
	did: `did:plc:${who}`,
	handle: `${who}.test`,
	viewer: extra.following ? { following: `at://${me}/app.bsky.graph.follow/x` } : {},
	labels: (extra.labels ?? []).map((val) => label(val, `did:plc:${who}`))
});
const uri = (who: string, id: string) => `at://did:plc:${who}/app.bsky.feed.post/${id}`;
function post(
	who: string,
	id: string,
	extra: { text?: string; labels?: string[]; image?: boolean; following?: boolean } = {}
): PostView {
	return {
		$type: 'app.bsky.feed.defs#postView',
		uri: uri(who, id),
		cid: 'bafy',
		author: author(who, extra),
		record: {
			$type: 'app.bsky.feed.post',
			text: extra.text ?? 'A quiet afternoon',
			createdAt: '2026-12-01T12:00:00Z'
		},
		labels: (extra.labels ?? []).map((val) => label(val, uri(who, id))),
		embed: extra.image
			? {
					$type: 'app.bsky.embed.images#view',
					images: [{ thumb: 't.jpg', fullsize: 'f.jpg', alt: '' }]
				}
			: undefined,
		indexedAt: '2026-12-01T12:00:00Z'
	} as unknown as PostView;
}
describe('shownPreview', () => {
	it('shows the text and picture of an ordinary post', () => {
		expect(shownPreview(post('a', 'p', { image: true }), options())).toEqual({
			text: 'A quiet afternoon',
			thumb: 't.jpg',
			covered: false
		});
	});

	it('covers the text and picture of a post a feed covers whole', () => {
		// `!warn` covers the post in a list and not its media alone.
		const shown = shownPreview(post('a', 'p', { image: true, labels: ['!warn'] }), options());
		expect(shown).toEqual({ text: 'Content warning', covered: true });
	});

	it('covers a post for adults only: with adult content off, and by the label otherwise', () => {
		const porn = post('a', 'p', { image: true, labels: ['porn'] });
		const off = shownPreview(porn, options());
		expect(off.covered).toBe(true);
		expect(off.thumb).toBeUndefined();
		expect(off.text).not.toContain('quiet');
		// Adult content on: the label's default is to warn, which covers the media.
		const on = shownPreview(post('a', 'q', { image: true, labels: ['porn'] }), adult());
		expect(on.thumb).toBeUndefined();
	});

	it('keeps the text and drops the picture when only the media is covered', () => {
		const shown = shownPreview(post('a', 'p', { image: true, labels: ['graphic-media'] }), adult());
		expect(shown).toEqual({ text: 'A quiet afternoon', thumb: undefined, covered: false });
	});

	it('covers a post with a muted word', () => {
		const shown = shownPreview(
			post('a', 'p', { text: 'No spoilers please', image: true }),
			muting('spoilers')
		);
		expect(shown).toEqual({ text: 'Muted word', covered: true });
	});

	it('covers a post whose author is labelled', () => {
		const labelled = {
			...post('a', 'p', { image: true }),
			author: author('a', { labels: ['!warn'] })
		};
		expect(shownPreview(labelled as PostView, options()).covered).toBe(true);
	});

	it('stays covered when the decision cannot be made', () => {
		expect(shownPreview(null as unknown as PostView, options())).toEqual({
			text: 'Content warning',
			covered: true
		});
		// Options the moderation cannot read.
		const broken = shownPreview(post('a', 'p', { image: true }), {} as any);
		expect(broken).toEqual({ text: 'Content warning', covered: true });
	});
});
