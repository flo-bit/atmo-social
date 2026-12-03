import { describe, expect, it } from 'vitest';
import { blockOf, blockedText } from './types.js';

describe('S6: blocks', () => {
	it('tells who blocks whom', () => {
		expect(blockOf({ viewer: { blocking: 'at://did:plc:me/app.bsky.graph.block/1' } })).toBe(
			'blocking'
		);
		expect(blockOf({ viewer: { blockingByList: {} } })).toBe('blocking');
		expect(blockOf({ viewer: { blockedBy: true } })).toBe('blockedBy');
		expect(blockOf({ viewer: { blockedBy: false } })).toBeUndefined();
		expect(blockOf({})).toBeUndefined();
		expect(blockOf(undefined)).toBeUndefined();
		expect(blockedText('blocking')).not.toBe(blockedText('blockedBy'));
	});
});
