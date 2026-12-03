import { describe, expect, it } from 'vitest';
import { preview } from '../chat.js';
import type { Convo } from './types.js';

const T = 'chat.bsky.convo.defs#';
const ada = { did: 'did:plc:ada' as const, handle: 'ada.test' as const, displayName: 'Ada' };
const eve = {
	did: 'did:plc:eve' as const,
	handle: 'eve.test' as const,
	displayName: 'Eve',
	viewer: { blocking: 'at://did:plc:me/app.bsky.graph.block/1' as const }
};
const fay = {
	did: 'did:plc:fay' as const,
	handle: 'fay.test' as const,
	displayName: 'Fay',
	viewer: { blockedBy: true }
};
const from = (did: string, text = 'A secret') =>
	({
		$type: `${T}messageView`,
		id: 'm',
		rev: '1',
		text,
		sender: { did },
		sentAt: 'x'
	}) as Convo['lastMessage'];
const convo = (group: boolean): Convo =>
	({
		id: 'a',
		rev: '1',
		muted: false,
		unreadCount: 0,
		members: [ada, eve, fay],
		kind: group ? { $type: `${T}groupConvo`, name: 'Crowd' } : { $type: `${T}directConvo` }
	}) as unknown as Convo;

describe('R2: the line under a conversation’s name', () => {
	it('names the sender in a group', () => {
		expect(preview(from(ada.did, 'Hello'), convo(true))).toBe('Ada: Hello');
	});
	it('hides what a blocked or blocking group member wrote last', () => {
		expect(preview(from(eve.did), convo(true))).toBe('Hidden message');
		expect(preview(from(fay.did), convo(true))).toBe('Hidden message');
	});
	it('leaves a chat between two people as it is', () => {
		expect(preview(from(eve.did, 'Hello'), convo(false))).toBe('Hello');
	});
});
