import { describe, expect, it } from 'vitest';
import {
	documentRef,
	hostOf,
	matchBlogLink,
	readerHref,
	resolveExternalHref,
	staysHere
} from './links.js';

const match = (url: string) => matchBlogLink(new URL(url));
const did = 'did:plc:44ybard66vv44zksje25o7dz';
const ref = (collection: string, rkey: string, repo = did) => ({
	$type: 'com.atproto.repo.strongRef',
	cid: 'bafyreidummy',
	uri: `at://${repo}/${collection}/${rkey}`
});

describe('links to posts, by their address', () => {
	it('knows an article on atmo.blog, also below its publication', () => {
		expect(match('https://atmo.blog/profile/flo-bit.dev/article/3n3pmtbdswkjf')).toEqual({
			actor: 'flo-bit.dev',
			rkey: '3n3pmtbdswkjf'
		});
		expect(
			match(`https://atmo.blog/profile/${did}/publication/3n3pl56j4vsn4/article/3n3pmtbdswkjf`)
		).toEqual({ actor: did, rkey: '3n3pmtbdswkjf' });
		expect(match('https://atmo.blog/profile/flo-bit.dev')).toBeNull();
		expect(match('https://atmo.blog/profile/not%20a%20handle/article/3k')).toBeNull();
		expect(match('https://atmo.blog/profile/%E0%A4%A/article/3k')).toBeNull();
	});

	it('knows a Leaflet post by its key, whatever follows it', () => {
		const site = 'https://bnewbold.leaflet.pub';
		const post = { site, path: '/3n3nqjdae722g', rkey: '3n3nqjdae722g' };
		expect(match(`${site}/3n3nqjdae722g`)).toEqual(post);
		expect(match(`${site}/3n3nqjdae722g/l-quote/15_0-15_187?utm_source=bluesky#15_0`)).toEqual(
			post
		);
		expect(match(site)).toBeNull();
		expect(match(`${site}/about`)).toBeNull();
		expect(match(`https://leaflet.pub/p/${did}/3mxuxi7tots2q`)).toEqual({
			actor: did,
			rkey: '3mxuxi7tots2q'
		});
		expect(match('https://leaflet.pub/home')).toBeNull();
	});

	it('knows an Offprint post by the key its path starts with', () => {
		expect(
			match('https://flo-bit.offprint.app/a/3mjsbbr6avp23-me-my-atproto-backend-in-a-bottle-and-i')
		).toEqual({
			site: 'https://flo-bit.offprint.app',
			path: '/a/3mjsbbr6avp23-me-my-atproto-backend-in-a-bottle-and-i',
			rkey: '3mjsbbr6avp23'
		});
		expect(match('https://flo-bit.offprint.app/about')).toBeNull();
	});

	it('knows a pckt post only by its path, to be looked up', () => {
		expect(match('https://tja.pckt.blog/vom-rauschen-in-den-rohren-644bkgj')).toEqual({
			site: 'https://tja.pckt.blog',
			path: '/vom-rauschen-in-den-rohren-644bkgj'
		});
		expect(match('https://tja.pckt.blog/')).toBeNull();
		expect(match('https://tja.pckt.blog/tags/water')).toBeNull();
		expect(match('https://www.pckt.blog/pricing')).toBeNull();
	});

	it('leaves every other address alone', () => {
		expect(match('https://example.com/3n3nqjdae722g')).toBeNull();
		expect(match('https://notleaflet.pub/3n3nqjdae722g')).toBeNull();
		expect(match('http://bnewbold.leaflet.pub/3n3nqjdae722g')).toBeNull();
	});
});

describe('the post a link card names', () => {
	it('is the document that comes with its publication, of one account', () => {
		expect(
			documentRef({
				uri: 'https://jamesnmartin.com/a-post',
				associatedRefs: [
					ref('site.standard.document', '3n3nqjdae722g'),
					ref('site.standard.publication', '3m2x76zrtrs23')
				]
			})
		).toEqual({ actor: did, rkey: '3n3nqjdae722g' });
	});

	it('is nothing without a publication, or with somebody else’s', () => {
		const document = ref('site.standard.document', '3n3nqjdae722g');
		expect(documentRef({ associatedRefs: [document] })).toBeNull();
		expect(
			documentRef({
				associatedRefs: [document, ref('site.standard.publication', '3m2', 'did:plc:other')]
			})
		).toBeNull();
		expect(documentRef({ associatedRefs: [ref('app.bsky.feed.post', '3k')] })).toBeNull();
	});

	it('survives whatever a record holds', () => {
		expect(documentRef(null)).toBeNull();
		expect(documentRef({})).toBeNull();
		expect(documentRef({ associatedRefs: 'no' })).toBeNull();
		expect(documentRef({ associatedRefs: [null, {}, { uri: 5 }, { uri: 'at://x' }] })).toBeNull();
		expect(
			documentRef({
				associatedRefs: [
					{ uri: 'at://flo-bit.dev/site.standard.document/3k' },
					{ uri: 'at://flo-bit.dev/site.standard.publication/3p' }
				]
			})
		).toBeNull();
	});
});

describe('addresses', () => {
	it('builds the reader’s address', () => {
		expect(readerHref('flo-bit.dev', '3k')).toBe('/profile/flo-bit.dev/blog/3k');
		expect(readerHref('did:plc:abc', '3k')).toBe('/profile/did%3Aplc%3Aabc/blog/3k');
	});

	it('keeps only links to bsky.app profiles and posts in the app', () => {
		expect(staysHere('https://bsky.app/profile/alice.test')).toBe('/profile/alice.test');
		expect(staysHere('https://bsky.app/profile/alice.test/post/3k?x=1')).toBe(
			'/profile/alice.test/post/3k?x=1'
		);
		expect(staysHere('https://bsky.app/settings')).toBeUndefined();
		expect(staysHere('https://bsky.app/')).toBeUndefined();
		expect(staysHere('https://bsky.app.evil.example/profile/a')).toBeUndefined();
		expect(staysHere('nonsense')).toBeUndefined();
	});

	it('names a site without www', () => {
		expect(hostOf('https://www.example.com/a')).toBe('example.com');
		expect(hostOf('nonsense')).toBe('');
	});

	it('resolves links inside a post against the post’s own address', () => {
		const base = 'https://a.example/posts/one';
		expect(resolveExternalHref('#fn-1', base)).toBe('#fn-1');
		expect(resolveExternalHref('/about', base)).toBe('https://a.example/about');
		expect(resolveExternalHref('two', base)).toBe('https://a.example/posts/two');
		expect(resolveExternalHref('https://b.example/x', base)).toBe('https://b.example/x');
		expect(resolveExternalHref('/about')).toBeUndefined();
		expect(resolveExternalHref('javascript:alert(1)', base)).toBeUndefined();
		expect(resolveExternalHref('data:text/html,x', base)).toBeUndefined();
		expect(resolveExternalHref('#"><script>', base)).toBeUndefined();
		expect(resolveExternalHref('https://user:pw@b.example/', base)).toBeUndefined();
		expect(resolveExternalHref('  ', base)).toBeUndefined();
		expect(resolveExternalHref(undefined, base)).toBeUndefined();
	});
});
