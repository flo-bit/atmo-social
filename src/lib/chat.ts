import type { ChatBskyConvoDefs } from '@atcute/bluesky';
import { session } from './state/session.svelte.js';

export type Convo = ChatBskyConvoDefs.ConvoView;

/** Everyone in the conversation except the viewer. */
export const others = (convo: Convo) => {
	const rest = convo.members.filter((m) => m.did !== session.did);
	return rest.length ? rest : convo.members;
};
export function convoName(convo: Convo): string {
	const group = convo.kind as { name?: string } | undefined;
	return (
		group?.name ||
		others(convo)
			.map((m) => m.displayName || m.handle)
			.join(', ')
	);
}
export function preview(message: Convo['lastMessage'], convo: Convo): string {
	if (!message) return 'No messages yet';
	if (message.$type === 'chat.bsky.convo.defs#deletedMessageView') return 'Message deleted';
	if (message.$type !== 'chat.bsky.convo.defs#messageView') return 'Conversation updated';
	const mine = message.sender.did === session.did;
	const sender = convo.members.find((m) => m.did === message.sender.did);
	const prefix = mine
		? 'You: '
		: convo.members.length > 2 && sender
			? `${sender.displayName || sender.handle}: `
			: '';
	return prefix + (message.text || (message.embed ? 'Shared a post' : ''));
}
