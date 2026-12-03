import { describe, expect, it } from 'vitest';
import { mentionFacets, systemText } from './system.js';

const D = 'chat.bsky.convo.defs#systemMessageData';
const names: Record<string, string> = { me: 'You', ada: 'Ada', ben: 'Ben' };
const name = (did: string | undefined) => names[did ?? ''] ?? 'Someone';
const line = (kind: string, data: object) => ({
	id: 's',
	sentAt: 'x',
	data: { $type: D + kind, ...data }
});

describe('group lines', () => {
	it('says who joined, left, was added or removed', () => {
		expect(
			systemText(line('AddMember', { member: { did: 'ben' }, addedBy: { did: 'ada' } }), name)
		).toBe('Ada added Ben');
		expect(
			systemText(line('AddMember', { member: { did: 'me' }, addedBy: { did: 'ada' } }), name)
		).toBe('Ada added you');
		expect(
			systemText(line('RemoveMember', { member: { did: 'ben' }, removedBy: { did: 'me' } }), name)
		).toBe('You removed Ben');
		expect(systemText(line('MemberJoin', { member: { did: 'ben' } }), name)).toBe('Ben joined');
		expect(systemText(line('MemberLeave', { member: { did: 'x' } }), name)).toBe('Someone left');
	});
	it('covers renames, locks and unknown kinds', () => {
		expect(systemText(line('EditGroup', { newName: 'Lake' }), name)).toBe('Renamed to “Lake”');
		expect(systemText(line('LockConvo', { lockedBy: { did: 'ada' } }), name)).toBe(
			'Ada locked the chat'
		);
		expect(systemText(line('LockConvoPermanently', { lockedBy: { did: 'ada' } }), name)).toBe(
			'Chat ended'
		);
		expect(systemText(line('SomethingNew', {}), name)).toBe('Chat updated');
	});
});

describe('mentions of people in the conversation', () => {
	const people = [
		{ did: 'did:plc:ada', handle: 'ada.test' },
		{ did: 'did:plc:adam', handle: 'ada.test.example' }
	];
	it('finds handles by UTF-8 byte offsets, longest first', () => {
		const text = 'héllo @ada.test, and @ada.test.example!';
		const facets = mentionFacets(text, people);
		expect(facets.map((f) => f.features[0].did)).toEqual(['did:plc:ada', 'did:plc:adam']);
		const bytes = new TextEncoder().encode(text);
		const slice = (f: (typeof facets)[number]) =>
			new TextDecoder().decode(bytes.slice(f.index.byteStart, f.index.byteEnd));
		expect(facets.map(slice)).toEqual(['@ada.test', '@ada.test.example']);
	});
	it('leaves strangers, e-mail addresses and spans already linked alone', () => {
		expect(mentionFacets('hi @nobody.test', people)).toEqual([]);
		expect(mentionFacets('mail me@ada.test', people)).toEqual([]);
		expect(mentionFacets('@ada.testing', people)).toEqual([]);
		const taken = [{ index: { byteStart: 0, byteEnd: 9 } }];
		expect(mentionFacets('@ada.test', people, taken)).toEqual([]);
	});
});
