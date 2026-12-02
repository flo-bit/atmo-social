import { describe, expect, it, vi } from 'vitest';
import { channelHref, matchStreamplace, videoHref } from './links.js';
import { claimPlayback, stopPlayback } from './playback.js';

const match = (url: string) => matchStreamplace(new URL(url));

describe('matchStreamplace', () => {
	it('matches channels by handle or DID', () => {
		expect(match('https://stream.place/Alice.Bsky.Social')).toEqual({
			actor: 'alice.bsky.social'
		});
		expect(match('https://stream.place/did:plc:abc123/')).toEqual({ actor: 'did:plc:abc123' });
	});

	it('matches videos', () => {
		expect(match('https://stream.place/alice.test/video/3n3o6s3gycxi2')).toEqual({
			actor: 'alice.test',
			rkey: '3n3o6s3gycxi2'
		});
	});

	it('leaves other links alone', () => {
		expect(match('https://stream.place/')).toBeNull();
		expect(match('https://stream.place/alice.test/settings')).toBeNull();
		expect(match('https://stream.place:8080/alice.test')).toBeNull();
		expect(match('https://evil.example/alice.test')).toBeNull();
		expect(match('https://stream.place/not a handle')).toBeNull();
	});
});

describe('hrefs', () => {
	it('point at pages in this app', () => {
		expect(channelHref('alice.test')).toBe('/profile/alice.test/live');
		expect(videoHref('did:plc:a', 'abc')).toBe('/profile/did%3Aplc%3Aa/video/abc');
	});
});

describe('playback', () => {
	it('stops the previous player when another starts', () => {
		const first = vi.fn();
		const second = vi.fn();
		claimPlayback(first);
		const release = claimPlayback(second);
		expect(first).toHaveBeenCalledOnce();
		expect(second).not.toHaveBeenCalled();
		release();
		stopPlayback();
		expect(second).not.toHaveBeenCalled();
	});

	it('stops whatever plays', () => {
		const stop = vi.fn();
		claimPlayback(stop);
		stopPlayback();
		expect(stop).toHaveBeenCalledOnce();
	});
});
