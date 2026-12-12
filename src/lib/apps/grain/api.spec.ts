import { afterEach, describe, expect, it, test, vi } from 'vitest';
import { joinGalleries, loadGallery } from './api.js';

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

test('malformed or foreign gallery subjects cannot reach the action adapter', () => {
	for (const uri of [
		at('social.grain.gallery', '..'),
		at('social.grain.gallery', 'valid').replace(did, 'did:plc:other')
	]) {
		const entry = item('valid', 'a', 0);
		entry.value.gallery = uri;
		expect(joinGalleries(did, [{ uri, value: {} }], [entry], [photo('a', 'cid-a')])).toEqual([]);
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

const jsonResponse = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});

describe('loadGallery', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('loads a recent gallery with direct photo getRecord calls when <= 6 items', async () => {
		const author = 'did:plc:grainrecent1';
		const pds = 'https://pds.example';
		const seen: string[] = [];

		vi.stubGlobal(
			'fetch',
			vi.fn(async (input: string | URL) => {
				const url = new URL(String(input));
				seen.push(url.toString());
				if (url.href === `https://plc.directory/${author}`) {
					return jsonResponse({
						service: [{ id: '#atproto_pds', serviceEndpoint: pds }]
					});
				}
				if (url.pathname === '/xrpc/com.atproto.repo.getRecord') {
					const collection = url.searchParams.get('collection');
					const rkey = url.searchParams.get('rkey');
					if (collection === 'social.grain.gallery' && rkey === 'gal1') {
						return jsonResponse({
							uri: `at://${author}/social.grain.gallery/gal1`,
							value: {
								title: 'Weekend Walk',
								description: 'Sunny photos',
								createdAt: '2026-05-01T12:00:00.000Z',
								labels: { values: [{ val: 'nudity' }] }
							}
						});
					}
					if (collection === 'social.grain.photo' && rkey === 'p1') {
						return jsonResponse({
							uri: `at://${author}/social.grain.photo/p1`,
							value: { alt: 'First', photo: { ref: { $link: 'cid-1' } } }
						});
					}
					if (collection === 'social.grain.photo' && rkey === 'p2') {
						return jsonResponse({
							uri: `at://${author}/social.grain.photo/p2`,
							value: { alt: 'Second', photo: { ref: { $link: 'cid-2' } } }
						});
					}
					return jsonResponse({ error: 'RecordNotFound' }, 404);
				}
				if (
					url.pathname === '/xrpc/com.atproto.repo.listRecords' &&
					url.searchParams.get('collection') === 'social.grain.gallery.item'
				) {
					return jsonResponse({
						records: [
							{
								uri: `at://${author}/social.grain.gallery.item/i2`,
								value: {
									gallery: `at://${author}/social.grain.gallery/gal1`,
									item: `at://${author}/social.grain.photo/p2`,
									position: 2
								}
							},
							{
								uri: `at://${author}/social.grain.gallery.item/i1`,
								value: {
									gallery: `at://${author}/social.grain.gallery/gal1`,
									item: `at://${author}/social.grain.photo/p1`,
									position: 1
								}
							}
						]
					});
				}
				throw new Error(`Unexpected fetch: ${url}`);
			})
		);

		const gallery = await loadGallery(author, 'gal1');
		expect(gallery).toMatchObject({
			uri: `at://${author}/social.grain.gallery/gal1`,
			title: 'Weekend Walk',
			description: 'Sunny photos',
			warning: true,
			labels: ['nudity']
		});
		expect(gallery?.photos.map((p) => p.alt)).toEqual(['First', 'Second']);
		// Should not list social.grain.photo for <= 6 items, and memoizes on second call.
		expect(seen.some((u) => u.includes('collection=social.grain.photo&limit='))).toBe(false);

		const cached = await loadGallery(author, 'gal1');
		expect(cached).toBe(gallery);
		expect(seen.length).toBe(5);
	});

	it('resolves older galleries via Constellation backlinks when page 1 has no matches and a cursor', async () => {
		const author = 'did:plc:grainolder1';
		const other = 'did:plc:someoneelse';
		const pds = 'https://pds.older.example';
		const galleryUri = `at://${author}/social.grain.gallery/oldgal`;
		let constellationCalled = false;

		vi.stubGlobal(
			'fetch',
			vi.fn(async (input: string | URL) => {
				const url = new URL(String(input));
				if (url.href === `https://plc.directory/${author}`) {
					return jsonResponse({
						service: [{ id: '#atproto_pds', serviceEndpoint: pds }]
					});
				}
				if (url.origin === 'https://constellation.microcosm.blue' && url.pathname === '/links') {
					constellationCalled = true;
					expect(url.searchParams.get('target')).toBe(galleryUri);
					expect(url.searchParams.get('collection')).toBe('social.grain.gallery.item');
					expect(url.searchParams.get('path')).toBe('.gallery');
					return jsonResponse({
						linking_records: [
							{ did: other, rkey: 'spoofed' },
							{ did: author, rkey: 'item-b' },
							{ did: author, rkey: 'item-a' }
						]
					});
				}
				if (
					url.pathname === '/xrpc/com.atproto.repo.listRecords' &&
					url.searchParams.get('collection') === 'social.grain.gallery.item'
				) {
					return jsonResponse({
						records: [
							{
								uri: `at://${author}/social.grain.gallery.item/newer`,
								value: {
									gallery: `at://${author}/social.grain.gallery/different`,
									item: `at://${author}/social.grain.photo/p99`,
									position: 0
								}
							}
						],
						cursor: 'next-page-cursor'
					});
				}
				if (url.pathname === '/xrpc/com.atproto.repo.getRecord') {
					const collection = url.searchParams.get('collection');
					const rkey = url.searchParams.get('rkey');
					if (collection === 'social.grain.gallery' && rkey === 'oldgal') {
						return jsonResponse({
							uri: galleryUri,
							value: { title: 'Archive', createdAt: '2025-01-01T00:00:00.000Z' }
						});
					}
					if (collection === 'social.grain.gallery.item' && rkey === 'item-a') {
						return jsonResponse({
							uri: `at://${author}/social.grain.gallery.item/item-a`,
							value: {
								gallery: galleryUri,
								item: `at://${author}/social.grain.photo/pa`,
								position: 0
							}
						});
					}
					if (collection === 'social.grain.gallery.item' && rkey === 'item-b') {
						return jsonResponse({
							uri: `at://${author}/social.grain.gallery.item/item-b`,
							value: {
								gallery: galleryUri,
								item: `at://${author}/social.grain.photo/pb`,
								position: 1
							}
						});
					}
					if (collection === 'social.grain.photo' && rkey === 'pa') {
						return jsonResponse({
							uri: `at://${author}/social.grain.photo/pa`,
							value: { alt: 'Alpha', photo: { ref: { $link: 'cid-a' } } }
						});
					}
					if (collection === 'social.grain.photo' && rkey === 'pb') {
						return jsonResponse({
							uri: `at://${author}/social.grain.photo/pb`,
							value: { alt: 'Beta', photo: { ref: { $link: 'cid-b' } } }
						});
					}
					return jsonResponse({ error: 'RecordNotFound' }, 404);
				}
				throw new Error(`Unexpected fetch: ${url}`);
			})
		);

		const gallery = await loadGallery(author, 'oldgal');
		expect(constellationCalled).toBe(true);
		expect(gallery?.title).toBe('Archive');
		expect(gallery?.photos.map((p) => p.alt)).toEqual(['Alpha', 'Beta']);
	});

	it('returns null for 404 and empty galleries', async () => {
		const author = 'did:plc:grainmissing1';
		const pds = 'https://pds.missing.example';

		vi.stubGlobal(
			'fetch',
			vi.fn(async (input: string | URL) => {
				const url = new URL(String(input));
				if (url.href === `https://plc.directory/${author}`) {
					return jsonResponse({
						service: [{ id: '#atproto_pds', serviceEndpoint: pds }]
					});
				}
				if (url.pathname === '/xrpc/com.atproto.repo.getRecord') {
					const rkey = url.searchParams.get('rkey');
					if (rkey === 'missing') return jsonResponse({ error: 'RecordNotFound' }, 404);
					if (rkey === 'empty') {
						return jsonResponse({
							uri: `at://${author}/social.grain.gallery/empty`,
							value: { title: 'Nothing here' }
						});
					}
				}
				if (url.pathname === '/xrpc/com.atproto.repo.listRecords') {
					return jsonResponse({ records: [] });
				}
				throw new Error(`Unexpected fetch: ${url}`);
			})
		);

		expect(await loadGallery(author, 'missing')).toBeNull();
		expect(await loadGallery(author, 'empty')).toBeNull();
	});

	it('ignores cross-repo photo URIs and never fetches another repo', async () => {
		const author = 'did:plc:graincross1';
		const foreign = 'did:plc:foreignrepo';
		const pds = 'https://pds.cross.example';
		const fetchedRepos: string[] = [];

		vi.stubGlobal(
			'fetch',
			vi.fn(async (input: string | URL) => {
				const url = new URL(String(input));
				if (url.href === `https://plc.directory/${author}`) {
					return jsonResponse({
						service: [{ id: '#atproto_pds', serviceEndpoint: pds }]
					});
				}
				if (url.pathname === '/xrpc/com.atproto.repo.getRecord') {
					fetchedRepos.push(url.searchParams.get('repo') ?? '');
					const collection = url.searchParams.get('collection');
					const rkey = url.searchParams.get('rkey');
					if (collection === 'social.grain.gallery' && rkey === 'mixed') {
						return jsonResponse({
							uri: `at://${author}/social.grain.gallery/mixed`,
							value: { title: 'Mixed' }
						});
					}
					if (collection === 'social.grain.gallery' && rkey === 'all-foreign') {
						return jsonResponse({
							uri: `at://${author}/social.grain.gallery/all-foreign`,
							value: { title: 'All Foreign' }
						});
					}
					if (collection === 'social.grain.photo' && rkey === 'own') {
						return jsonResponse({
							uri: `at://${author}/social.grain.photo/own`,
							value: { alt: 'Own', photo: { ref: { $link: 'cid-own' } } }
						});
					}
					return jsonResponse({ error: 'RecordNotFound' }, 404);
				}
				if (url.pathname === '/xrpc/com.atproto.repo.listRecords') {
					return jsonResponse({
						records: [
							{
								uri: `at://${author}/social.grain.gallery.item/i1`,
								value: {
									gallery: `at://${author}/social.grain.gallery/mixed`,
									item: `at://${foreign}/social.grain.photo/stolen`,
									position: 0
								}
							},
							{
								uri: `at://${author}/social.grain.gallery.item/i2`,
								value: {
									gallery: `at://${author}/social.grain.gallery/mixed`,
									item: `at://${author}/social.grain.photo/own`,
									position: 1
								}
							},
							{
								uri: `at://${author}/social.grain.gallery.item/i3`,
								value: {
									gallery: `at://${author}/social.grain.gallery/all-foreign`,
									item: `at://${foreign}/social.grain.photo/stolen`,
									position: 0
								}
							}
						]
					});
				}
				throw new Error(`Unexpected fetch: ${url}`);
			})
		);

		const mixed = await loadGallery(author, 'mixed');
		expect(mixed?.photos.map((p) => p.alt)).toEqual(['Own']);
		expect(await loadGallery(author, 'all-foreign')).toBeNull();
		expect(fetchedRepos.every((repo) => repo === author)).toBe(true);
	});

	it('evicts failed loads from cache so a subsequent retry succeeds', async () => {
		const author = 'did:plc:grainretry1';
		const pds = 'https://pds.retry.example';
		let attempts = 0;

		vi.stubGlobal(
			'fetch',
			vi.fn(async (input: string | URL) => {
				const url = new URL(String(input));
				if (url.href === `https://plc.directory/${author}`) {
					return jsonResponse({
						service: [{ id: '#atproto_pds', serviceEndpoint: pds }]
					});
				}
				if (url.pathname === '/xrpc/com.atproto.repo.getRecord') {
					const collection = url.searchParams.get('collection');
					if (collection === 'social.grain.gallery') {
						attempts++;
						if (attempts === 1) return jsonResponse({ error: 'UpstreamError' }, 502);
						return jsonResponse({
							uri: `at://${author}/social.grain.gallery/flaky`,
							value: { title: 'Recovered' }
						});
					}
					return jsonResponse({
						uri: `at://${author}/social.grain.photo/p1`,
						value: { alt: 'OK', photo: { ref: { $link: 'cid-ok' } } }
					});
				}
				if (url.pathname === '/xrpc/com.atproto.repo.listRecords') {
					return jsonResponse({
						records: [
							{
								uri: `at://${author}/social.grain.gallery.item/i1`,
								value: {
									gallery: `at://${author}/social.grain.gallery/flaky`,
									item: `at://${author}/social.grain.photo/p1`,
									position: 0
								}
							}
						]
					});
				}
				throw new Error(`Unexpected fetch: ${url}`);
			})
		);

		await expect(loadGallery(author, 'flaky')).rejects.toThrow();
		const recovered = await loadGallery(author, 'flaky');
		expect(recovered?.title).toBe('Recovered');
	});
});
