import type { Message } from './types.js';

const DATA = 'chat.bsky.convo.defs#systemMessageData';

/**
 * The line shown for something that happened to a group: a join, a leave, a new name.
 * `name` gives the name to show for an account, "You" for the viewer.
 */
export function systemText(message: Message, name: (did: string | undefined) => string): string {
	const data = message.data ?? {};
	const kind = typeof data.$type === 'string' ? data.$type.replace(DATA, '') : '';
	const who = name(data.member?.did);
	const you = (did: string | undefined) => name(did) === 'You';
	switch (kind) {
		case 'AddMember':
			return `${name(data.addedBy?.did)} added ${who === 'You' ? 'you' : who}`;
		case 'RemoveMember':
			return `${name(data.removedBy?.did)} removed ${who === 'You' ? 'you' : who}`;
		case 'MemberJoin':
			return `${who} joined`;
		case 'MemberLeave':
			return `${who} left`;
		case 'EditGroup':
			return data.newName ? `Renamed to “${data.newName}”` : 'Chat renamed';
		case 'LockConvo':
			return `${name(data.lockedBy?.did)} locked the chat`;
		case 'UnlockConvo':
			return `${name(data.unlockedBy?.did)} unlocked the chat`;
		case 'LockConvoPermanently':
			return you(data.lockedBy?.did) ? 'You ended the chat' : 'Chat ended';
		case 'CreateJoinLink':
			return 'Invite link created';
		case 'EditJoinLink':
			return 'Invite link changed';
		case 'EnableJoinLink':
			return 'Invite link turned on';
		case 'DisableJoinLink':
			return 'Invite link turned off';
	}
	return 'Chat updated';
}

type Named = { did: string; handle: string; displayName?: string };
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Mention facets for the `@handle`s in a message that name someone in the conversation.
 * Offsets are UTF-8 bytes, as facets require. Spans already covered (a link) are left alone.
 */
export function mentionFacets(
	text: string,
	people: Named[],
	taken: { index: { byteStart: number; byteEnd: number } }[] = []
) {
	const byHandle = new Map(people.map((p) => [p.handle.toLowerCase(), p.did]));
	if (!byHandle.size || !text.includes('@')) return [];
	const handles = [...byHandle.keys()].sort((a, b) => b.length - a.length).map(escape);
	const pattern = new RegExp(`(^|[\\s(\\[])@(${handles.join('|')})(?![\\w.-]*\\w)`, 'giu');
	const encoder = new TextEncoder();
	const facets = [];
	for (const match of text.matchAll(pattern)) {
		const start = match.index + match[1].length;
		const byteStart = encoder.encode(text.slice(0, start)).length;
		const byteEnd = byteStart + encoder.encode(`@${match[2]}`).length;
		if (taken.some((f) => byteStart < f.index.byteEnd && byteEnd > f.index.byteStart)) continue;
		facets.push({
			index: { byteStart, byteEnd },
			features: [
				{ $type: 'app.bsky.richtext.facet#mention', did: byHandle.get(match[2].toLowerCase())! }
			]
		});
	}
	return facets;
}
