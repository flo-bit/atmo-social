import { expect, test } from 'vitest';
import { joinGalleries } from './api.js';

const did = 'did:plc:alice';
const at = (collection: string, rkey: string) => `at://${did}/${collection}/${rkey}`;
const photo = (rkey: string, cid: string) => ({
	uri: at('social.grain.photo', rkey),
	value: { alt: rkey, photo: { ref: { $link: cid } } }
});
const item = (gallery: string, photo: string, position: number) => ({
	uri: at('social.grain.gallery.item', `${gallery}-${photo}`),
	value: {
		gallery: at('social.grain.gallery', gallery),
		item: at('social.grain.photo', photo),
		position
	}
});

test('galleries come newest first with their photos in position order', () => {
	const galleries = joinGalleries(
		did,
		[
			{ uri: at('social.grain.gallery', 'old'), value: { title: 'Old', createdAt: '2026-01-01' } },
			{
				uri: at('social.grain.gallery', 'new'),
				value: {
					createdAt: '2026-02-01',
					address: { name: 'Newark', locality: 'Newark', country: 'US' },
					labels: { values: [{ val: 'nudity' }] }
				}
			},
			{ uri: at('social.grain.gallery', 'empty'), value: { title: 'Empty' } }
		],
		[item('new', 'b', 1), item('new', 'a', 0), item('old', 'a', 0), item('old', 'gone', 1)],
		[photo('a', 'cid-a'), photo('b', 'cid-b')]
	);
	expect(galleries.map((gallery) => gallery.title)).toEqual(['Untitled', 'Old']);
	expect(galleries[0].photos.map((entry) => entry.alt)).toEqual(['a', 'b']);
	expect(galleries[0].photos[0].thumb).toBe(
		'https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:alice/cid-a@jpeg'
	);
	expect(galleries[0]).toMatchObject({
		place: 'Newark, US',
		warning: true,
		url: 'https://grain.social/profile/did:plc:alice/gallery/new'
	});
	// A photo that no longer exists is skipped.
	expect(galleries[1].photos).toHaveLength(1);
});
