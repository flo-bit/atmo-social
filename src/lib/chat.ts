import { chat } from './chat/store.svelte.js';
import { systemText } from './chat/system.js';
import {
	DELETED,
	MESSAGE,
	SYSTEM,
	blockOf,
	groupOf,
	type Convo,
	type Message
} from './chat/types.js';
import { session } from './state/session.svelte.js';

export { chat } from './chat/store.svelte.js';
export { sortMessages } from './chat/log.js';
export type { Convo, Message } from './chat/types.js';

/** Everyone in the conversation except the viewer. */
export const others = (convo: Convo) => {
	const rest = convo.members.filter((m) => m.did !== session.did);
	return rest.length ? rest : convo.members;
};
export function convoName(convo: Convo): string {
	return (
		groupOf(convo)?.name ||
		others(convo)
			.map((m) => m.displayName || m.handle)
			.join(', ')
	);
}
/** The name to show for someone in a conversation; "You" for the viewer. */
export const nameIn = (
	profiles: Iterable<{ did: string; handle: string; displayName?: string }>
) => {
	// Kept: an iterator can only be read once.
	const list = [...profiles];
	return (did: string | undefined) => {
		if (did && did === session.did) return 'You';
		for (const p of list) if (p.did === did) return p.displayName || p.handle;
		return 'Someone';
	};
};
/** The line under a conversation's name. */
export function preview(message: Convo['lastMessage'], convo: Convo): string {
	if (!message) return 'No messages yet';
	const name = nameIn(convo.members);
	if (message.$type === DELETED) return 'Message deleted';
	if (message.$type === SYSTEM) return systemText(message as Message, name);
	if (message.$type !== MESSAGE) return 'Chat updated';
	const mine = message.sender.did === session.did;
	// In a group, what a blocked account wrote is not shown here either.
	if (!mine && groupOf(convo) && blockOf(convo.members.find((m) => m.did === message.sender.did)))
		return 'Hidden message';
	const prefix = mine ? 'You: ' : groupOf(convo) ? `${name(message.sender.did)}: ` : '';
	const embed = (message.embed as { $type?: string } | undefined)?.$type;
	const body =
		message.text ||
		(embed === 'chat.bsky.embed.joinLink#view' ? 'Group invite' : embed ? 'Shared a post' : '');
	return prefix + body;
}

export const convoPager = (status: 'accepted' | 'request') => chat.pager(status);
export const messageOutbox = (id: string) => chat.outbox(id);
export const hasUnsentMessages = () => chat.unsent;
/** Drop private memory and invalidate sends before another account is restored. */
export const clearChat = () => chat.reset();
/** Load a conversation's latest messages ahead of opening it. */
export const prefetchThread = (id: string) => chat.prefetch(id);
/** Follow the signed-in account's chats: one poller for the lists, the open conversation and the count. */
export const startChat = () => chat.start();
