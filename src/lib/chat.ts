import type { ChatBskyConvoDefs } from '@atcute/bluesky';
import { get } from './api.js';
import { Pager, pager } from './state/pager.svelte.js';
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

export const convoPager = (status: 'accepted' | 'request') =>
	pager(
		`convos:${status}`,
		() =>
			new Pager<Convo>(
				async (cursor) => {
					const r = await get('chat.bsky.convo.listConvos', { status, cursor, limit: 30 });
					return { items: r.convos, cursor: r.cursor };
				},
				{ key: (convo) => convo.id, persist: `convos:${status}` }
			)
	);

// Message views, deleted placeholders and system notices share id, rev and sentAt.
export type Message = {
	id: string;
	rev?: string;
	sentAt: string;
	$type?: string;
	[key: string]: any;
};
export type Thread = { convo?: Convo; messages: Message[]; cursor?: string; complete: boolean };

export const sortMessages = (list: Message[]) =>
	[...new Map(list.map((m) => [m.id, m])).values()].sort((a, b) =>
		a.sentAt < b.sentAt ? -1 : a.sentAt > b.sentAt ? 1 : 0
	);

// Open conversations stay in memory, so returning to one shows it at once.
const threads = new Map<string, Thread>();
// Entries belong to the account that loaded them.
const k = (id: string) => `${session.did}:${id}`;
const loading = new Map<string, Promise<void>>();

export function cachedThread(id: string): Thread | undefined {
	const hit = threads.get(k(id));
	if (hit) return hit;
	// The conversation list already knows who this is with.
	const convo = [...convoPager('accepted').items, ...convoPager('request').items].find(
		(c) => c.id === id
	);
	return convo && { convo, messages: [], complete: false };
}
export function saveThread(id: string, thread: Thread) {
	threads.delete(k(id));
	threads.set(k(id), thread);
	if (threads.size > 30) threads.delete(threads.keys().next().value!);
}

/** Load a conversation's latest messages ahead of opening it. */
export function prefetchThread(id: string): Promise<void> {
	if (threads.get(k(id))?.complete) return Promise.resolve();
	let pending = loading.get(id);
	if (!pending) {
		pending = Promise.all([
			get('chat.bsky.convo.getConvo', { convoId: id }),
			get('chat.bsky.convo.getMessages', { convoId: id, limit: 40 })
		])
			.then(([info, page]) => {
				if (threads.get(k(id))?.complete) return;
				saveThread(id, {
					convo: info.convo,
					messages: sortMessages(page.messages as Message[]),
					cursor: page.cursor,
					complete: true
				});
			})
			.catch(() => {})
			.finally(() => loading.delete(id));
		loading.set(id, pending);
	}
	return pending;
}
