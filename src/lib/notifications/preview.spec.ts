import { describe, expect, it } from 'vitest';
import type { PostView } from '../types.js';
import { preview } from './preview.js';

const post = (text: string, embed?: unknown) =>
	({ uri: 'at://did:plc:a/app.bsky.feed.post/p', record: { text }, embed }) as unknown as PostView;

describe('preview', () => {
	it('puts the text on one line', () => {
		expect(preview(post('One\n\ntwo   three\n'))).toEqual({
			text: 'One two three',
			thumb: undefined
		});
	});

	it('shows the first picture, also beside a quote', () => {
		const images = {
			$type: 'app.bsky.embed.images#view',
			images: [{ thumb: 'a.jpg' }, { thumb: 'b.jpg' }]
		};
		expect(preview(post('Look', images)).thumb).toBe('a.jpg');
		expect(
			preview(post('Look', { $type: 'app.bsky.embed.recordWithMedia#view', media: images })).thumb
		).toBe('a.jpg');
	});

	it('names what a post without text holds', () => {
		expect(preview(post('', { $type: 'app.bsky.embed.images#view', images: [] })).text).toBe(
			'Photo'
		);
		expect(preview(post(' ', { $type: 'app.bsky.embed.video#view', thumbnail: 'v.jpg' }))).toEqual({
			text: 'Video',
			thumb: 'v.jpg'
		});
		expect(
			preview(post('', { $type: 'app.bsky.embed.external#view', external: { title: 'A page' } }))
				.text
		).toBe('A page');
		expect(preview(post('')).text).toBe('Post');
	});
});
