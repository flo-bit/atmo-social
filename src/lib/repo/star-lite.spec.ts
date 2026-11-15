import { encode } from '@atcute/cbor';
import { describe, expect, it } from 'vitest';
import { Archive } from './star-lite.js';

const varint = (value: number) => {
	const bytes: number[] = [];
	do {
		bytes.push((value & 0x7f) | (value > 0x7f ? 0x80 : 0));
		value >>>= 7;
	} while (value);
	return bytes;
};

/** A STAR-lite archive of the given records, which must be in key order. */
function archive(
	records: [key: string, value: object][],
	commit: object | null = { did: 'did:plc:test', rev: '3abc' }
) {
	const header = commit ? encode(commit) : new Uint8Array();
	const parts: number[] = [0x2a, 0x6c, 0x00, 0x01, 0x71, 0x12, 0x20, ...new Array(32).fill(7)];
	parts.push(...varint(header.length), ...header);
	for (const [key, value] of records) {
		const name = new TextEncoder().encode(key);
		const body = encode(value);
		parts.push(...varint(name.length), ...name, ...varint(body.length), ...body);
	}
	return new Uint8Array(parts);
}

describe('STAR-lite archives', () => {
	it('reads the commit and groups records by collection, in order', () => {
		const long = 'x'.repeat(300);
		const read = new Archive(
			archive([
				['app.bsky.feed.like/3aaa', { subject: { uri: 'at://a' } }],
				['app.bsky.feed.post/3aaa', { text: 'first' }],
				['app.bsky.feed.post/3bbb', { text: long }]
			])
		);
		expect(read.did).toBe('did:plc:test');
		expect(read.rev).toBe('3abc');
		expect(read.count).toBe(3);
		expect(read.collections).toEqual(['app.bsky.feed.like', 'app.bsky.feed.post']);
		expect(read.records('app.bsky.feed.post')).toEqual([
			{ rkey: '3aaa', value: { text: 'first' } },
			{ rkey: '3bbb', value: { text: long } }
		]);
		expect(read.records('app.bsky.graph.follow')).toEqual([]);
	});

	it('accepts an archive without a commit or without records', () => {
		const empty = new Archive(archive([], null));
		expect(empty.count).toBe(0);
		expect(empty.did).toBeUndefined();
	});

	it('refuses other formats and cut-off archives', () => {
		expect(() => new Archive(new Uint8Array([1, 2, 3, 4]))).toThrow(/STAR-lite/);
		const whole = archive([['app.bsky.feed.post/3aaa', { text: 'first' }]]);
		expect(() => new Archive(whole.subarray(0, whole.length - 3))).toThrow(/Damaged/);
	});
});
