import { errorMessage, get, post } from '../api.js';
import { MessageOutbox } from '../state/message-outbox.svelte.js';
import { Pager, pager } from '../state/pager.svelte.js';
import { session } from '../state/session.svelte.js';
import { toast } from '../state/toast.svelte.js';
import {
	adjustCount,
	mergeFetched,
	mergeLatest,
	reduceConvo,
	reduceLists,
	reduceMessages,
	sortMessages
} from './log.js';
import { Poller } from './poller.js';
import { Reactions } from './reactions.svelte.js';
import {
	MESSAGE,
	eventKind,
	type ChatProfile,
	type Convo,
	type LogEvent,
	type Message
} from './types.js';

type Status = 'accepted' | 'request';

/** How often the log is read, by what is on screen. */
const PACE = { convo: 3000, list: 5000, elsewhere: 30_000 };
/** After this long without a poll, lists and the open conversation are read afresh. */
const GAP = 120_000;
const COUNT_EVERY = 60_000;
const READ_ATTEMPTS = 5;
/** Events after which the server's unread counts are asked for again. */
const COUNTED = [
	'CreateMessage',
	'ReadMessage',
	'ReadConvo',
	'AcceptConvo',
	'LeaveConvo',
	'BeginConvo',
	'MuteConvo',
	'UnmuteConvo',
	'IncomingJoinRequest',
	'ReadJoinRequests'
];

/** One conversation's messages, kept while the app runs. */
export class Thread {
	convo = $state.raw<Convo>();
	messages = $state.raw<Message[]>([]);
	/** Where older history continues. */
	cursor = $state<string>();
	complete = $state(false);
	error = $state('');
	/** Everyone who wrote, reacted or is named in a line here. */
	profiles = $state.raw(new Map<string, ChatProfile>());
	/** A group's full member list, once asked for. */
	members = $state.raw<ChatProfile[] | null>(null);
	/** The viewer left or was removed. */
	gone = $state(false);
	constructor(
		readonly key: string,
		readonly id: string
	) {}

	know(list: readonly ChatProfile[] | undefined) {
		if (!list?.length) return;
		const next = new Map(this.profiles);
		// A member entry says more (the role) than a profile that came with a message.
		for (const p of list) if (!next.get(p.did)?.kind || p.kind) next.set(p.did, p);
		this.profiles = next;
	}
}

class ChatStore {
	/** Conversations with something unread, as the navigation shows them. */
	requestCount = $state(0);
	online = $state(true);
	/** The conversation on screen. */
	openId = $state<string | null>(null);
	/** Whether the conversation list is on screen. */
	listOpen = $state(false);
	#visible = true;
	#cursor: string | undefined;
	#owner: string | null = null;
	#threads = new Map<string, Thread>();
	#loading = new Map<string, Promise<void>>();
	#outboxes = new Map<string, MessageOutbox>();
	/** Reads shown here that the server has not confirmed. */
	#reads = new Map<string, { attempts: number; busy: boolean }>();
	#lastPoll = 0;
	#lastCount = 0;
	#countTimer: ReturnType<typeof setTimeout> | undefined;
	#listTimer: ReturnType<typeof setTimeout> | undefined;
	#wired = false;
	#poller = new Poller(
		() => this.#poll(),
		() =>
			!this.#visible || !this.online || !session.did
				? null
				: this.openId
					? PACE.convo
					: this.listOpen
						? PACE.list
						: PACE.elsewhere
	);

	readonly reactions = new Reactions(
		async (message, value, on) => {
			const convoId = this.#convoOf(message.id);
			if (!convoId) throw new Error('Message not found');
			const r = await post(on ? 'chat.bsky.convo.addReaction' : 'chat.bsky.convo.removeReaction', {
				convoId,
				messageId: message.id,
				value
			});
			return { ...(r.message as Message), $type: MESSAGE };
		},
		() => session.did,
		(message) => this.#putMessage(message),
		(error) => toast(reactionError(error))
	);

	#k = (id: string) => `${session.did}:${id}`;
	get pendingReads(): ReadonlySet<string> {
		return new Set(this.#reads.keys());
	}
	/** The conversation being read: open, in a tab that is showing. */
	get reading() {
		return this.#visible ? this.openId : null;
	}

	/** Begin following the signed-in account's chats. Safe to call again. */
	start() {
		if (!this.#wired && typeof document !== 'undefined') {
			this.#wired = true;
			this.#visible = document.visibilityState === 'visible';
			this.online = navigator.onLine;
			document.addEventListener('visibilitychange', () => {
				this.#visible = document.visibilityState === 'visible';
				if (!this.#visible) return;
				this.wake();
				// What arrived while the tab was away has now been seen.
				if (this.openId) this.read(this.openId);
			});
			addEventListener('focus', () => this.wake());
			addEventListener('online', () => {
				this.online = true;
				for (const outbox of this.#outboxes.values()) outbox.resume();
				this.wake();
			});
			addEventListener('offline', () => (this.online = false));
		}
		if (!session.did) return;
		if (this.#owner !== session.did) {
			this.#owner = session.did;
			this.#cursor = undefined;
		}
		this.#poller.start();
	}

	/** Forget everything: another account is about to be shown. */
	reset() {
		this.#poller.stop();
		clearTimeout(this.#countTimer);
		clearTimeout(this.#listTimer);
		this.#threads.clear();
		this.#loading.clear();
		this.#outboxes.clear();
		this.#reads.clear();
		this.reactions.clear();
		this.#cursor = undefined;
		this.#owner = null;
		this.requestCount = 0;
		this.openId = null;
	}

	/** Look for changes now: the tab is back, a screen opened, the connection returned. */
	wake() {
		if (!session.did) return;
		if (!this.#poller.running) this.start();
		else this.#poller.kick();
	}

	// ---- lists ----

	pager(status: Status): Pager<Convo> {
		return pager(`convos:${status}`, () => {
			const made: Pager<Convo> = new Pager<Convo>(
				async (cursor) => {
					const r = await get('chat.bsky.convo.listConvos', { status, cursor, limit: 30 });
					return {
						// A response that is older than what the log already brought does not undo it.
						items: mergeFetched(cursor ? [] : made.items, r.convos, this.pendingReads, status),
						cursor: r.cursor
					};
				},
				{ key: (convo) => convo.id, persist: `convos:${status}` }
			);
			return made;
		});
	}
	#lists() {
		return { accepted: this.pager('accepted'), request: this.pager('request') };
	}
	find(id: string): Convo | undefined {
		const { accepted, request } = this.#lists();
		return accepted.items.find((c) => c.id === id) ?? request.items.find((c) => c.id === id);
	}

	/** Bring both lists up to date, loading one that has not been shown yet. */
	refreshLists() {
		clearTimeout(this.#listTimer);
		this.#listTimer = setTimeout(() => {
			for (const list of Object.values(this.#lists()))
				void (list.loaded ? list.revalidate() : list.more());
		}, 300);
	}

	/** Apply a change to the lists, moving the navigation count by what it did. */
	#setLists(next: { accepted: Convo[]; request: Convo[] }) {
		const { accepted, request } = this.#lists();
		if (!accepted.loaded) return;
		const before = new Map([...request.items, ...accepted.items].map((c) => [c.id, c]));
		const after = new Map([...next.request, ...next.accepted].map((c) => [c.id, c]));
		let count = session.unreadMessages;
		for (const id of new Set([...before.keys(), ...after.keys()]))
			count = adjustCount(count, before.get(id), after.get(id) ?? null);
		session.unreadMessages = count;
		if (accepted.items !== next.accepted) accepted.update(() => next.accepted);
		if (request.loaded && request.items !== next.request) request.update(() => next.request);
	}

	/** Change one conversation wherever it is held. */
	patch(id: string, change: (convo: Convo) => Convo | null) {
		const { accepted, request } = this.#lists();
		const held = this.find(id);
		if (held && accepted.loaded) {
			const next = change(held);
			const without = (list: Convo[]) => list.filter((c) => c.id !== id);
			const put = (list: Convo[], mine: boolean) => {
				if (!next || !mine) return without(list);
				return list.some((c) => c.id === id)
					? list.map((c) => (c.id === id ? next : c))
					: [next, ...list];
			};
			const requested = next?.status === 'request';
			this.#setLists({
				accepted: put(accepted.items, !requested),
				request: put(request.items, requested)
			});
		}
		const thread = this.#threads.get(this.#k(id));
		if (thread?.convo) {
			const next = change(thread.convo);
			if (next) thread.convo = next;
			else thread.gone = true;
		}
	}

	/** A conversation as the server just gave it. */
	put(convo: Convo) {
		const held = this.find(convo.id);
		const thread = this.#threads.get(this.#k(convo.id));
		if (!held && this.#lists().accepted.loaded && convo.lastMessage) this.refreshLists();
		const fresh = (old: Convo) => {
			if (old.rev > convo.rev) return old;
			return this.#reads.has(convo.id) ? { ...convo, unreadCount: 0 } : convo;
		};
		this.patch(convo.id, fresh);
		if (thread && !thread.convo) thread.convo = fresh(convo);
		thread?.know(convo.members);
	}

	// ---- unread ----

	/** Ask the server for the counts shown in the navigation and on the Requests tab. */
	async counts() {
		const did = session.did;
		if (!did) return;
		clearTimeout(this.#countTimer);
		this.#lastCount = Date.now();
		const r = await get('chat.bsky.convo.getUnreadCounts');
		if (did !== session.did) return;
		// A read still on its way would be counted as unread.
		if ([...this.#reads.values()].some((read) => read.busy)) return this.#countSoon();
		session.unreadMessages = r.unreadAcceptedConvos;
		this.requestCount = r.unreadRequestConvos ?? 0;
	}
	#countSoon(delay = 1200) {
		clearTimeout(this.#countTimer);
		this.#countTimer = setTimeout(() => void this.counts().catch(() => {}), delay);
	}

	/**
	 * The open conversation has been seen. It shows as read at once, here and in the
	 * navigation; the server is told, and told again until it has taken it.
	 */
	read(id: string, force = false) {
		if (!session.did) return;
		const convo = this.find(id) ?? this.#threads.get(this.#k(id))?.convo;
		if (!force && convo && !convo.unreadCount) return;
		this.patch(id, (c) => (c.unreadCount ? { ...c, unreadCount: 0 } : c));
		const pending = this.#reads.get(id);
		if (pending) pending.attempts = 0;
		else this.#reads.set(id, { attempts: 0, busy: false });
		void this.#sendRead(id);
	}
	async #sendRead(id: string) {
		const read = this.#reads.get(id);
		const did = session.did;
		if (!read || read.busy || !did) return;
		read.busy = true;
		read.attempts++;
		try {
			const r = await post('chat.bsky.convo.updateRead', { convoId: id });
			if (did !== session.did) return;
			this.#reads.delete(id);
			if (r?.convo) this.put(r.convo);
			this.#countSoon(300);
		} catch {
			if (did !== session.did) return;
			read.busy = false;
			// Tried again with the next poll. After enough failures the server's view is shown.
			if (read.attempts >= READ_ATTEMPTS) {
				this.#reads.delete(id);
				this.refreshLists();
				this.#countSoon();
			}
		}
	}

	// ---- the log ----

	async #poll() {
		const did = session.did;
		if (!did) return;
		const stale = this.#lastPoll > 0 && Date.now() - this.#lastPoll > GAP;
		if (this.#cursor === undefined) {
			// The count does not wait for the log, nor fail with it.
			const counted = this.counts().catch(() => {});
			const r = await get('chat.bsky.convo.getLog', {});
			if (did !== session.did) return;
			this.#cursor = r.cursor ?? '';
			await counted;
		} else {
			// A long absence can span several pages.
			for (let page = 0; page < 20; page++) {
				const cursor: string = this.#cursor;
				const r = await get('chat.bsky.convo.getLog', { cursor });
				if (did !== session.did) return;
				const events = ((r.logs ?? []) as LogEvent[])
					.filter((event) => typeof event.rev === 'string' && event.rev > cursor)
					.sort((a, b) => (a.rev < b.rev ? -1 : a.rev > b.rev ? 1 : 0));
				if (!events.length) break;
				this.#cursor = events[events.length - 1].rev;
				this.apply(events);
			}
		}
		this.#lastPoll = Date.now();
		for (const id of this.#reads.keys()) void this.#sendRead(id);
		if (stale) this.resync();
		else if (Date.now() - this.#lastCount > COUNT_EVERY) void this.counts().catch(() => {});
	}

	/** Read the lists and the open conversation again, in case the log left something out. */
	resync() {
		const { accepted } = this.#lists();
		if (accepted.loaded) this.refreshLists();
		if (this.openId) void this.load(this.openId);
		void this.counts().catch(() => {});
	}

	/** Apply events, from a poll or made here from a response. */
	apply(events: LogEvent[]) {
		const ctx = { viewer: session.did, reading: this.reading };
		const { accepted, request } = this.#lists();
		const reread = new Set<string>();
		if (accepted.loaded) {
			const out = reduceLists({ accepted: accepted.items, request: request.items }, events, ctx);
			this.#setLists(out);
			for (const id of out.reread) reread.add(id);
			if (out.refetch) this.refreshLists();
		}
		let incoming = false;
		for (const thread of this.#threads.values()) {
			const id = thread.id;
			const mine = events.filter((event) => event.convoId === id);
			if (!mine.length) continue;
			for (const event of mine) {
				thread.know(event.relatedProfiles);
				if (eventKind(event) === 'LeaveConvo') thread.gone = true;
				if (!thread.convo) continue;
				const out = reduceConvo(thread.convo, event, ctx);
				if (out.convo) thread.convo = out.convo;
				if (out.reread) reread.add(id);
				if (this.reading === id && eventKind(event) === 'CreateMessage')
					incoming ||= event.message?.sender?.did !== session.did;
			}
			thread.messages = reduceMessages(thread.messages, mine, id);
			this.#outboxes.get(thread.key)?.reconcile(thread.messages);
		}
		for (const id of reread) void this.#reread(id);
		// Read as it arrives, while the conversation is being looked at.
		if (incoming && this.reading) this.read(this.reading, true);
		const kinds = new Set(events.map(eventKind));
		if (COUNTED.some((kind) => kinds.has(kind))) this.#countSoon();
	}

	async #reread(id: string) {
		try {
			const { convo } = await get('chat.bsky.convo.getConvo', { convoId: id });
			this.put(convo);
			const thread = this.#threads.get(this.#k(id));
			if (thread?.members) void this.loadMembers(id);
		} catch {
			/* The next poll or visit brings it. */
		}
	}

	// ---- one conversation ----

	thread(id: string): Thread {
		const key = this.#k(id);
		let hit = this.#threads.get(key);
		if (hit) {
			this.#threads.delete(key);
			this.#threads.set(key, hit);
			return hit;
		}
		hit = new Thread(key, id);
		// The conversation list already knows who this is with.
		const convo = this.find(id);
		if (convo) {
			hit.convo = convo;
			hit.know(convo.members);
		}
		this.#threads.set(key, hit);
		if (this.#threads.size > 30) {
			const [oldest] = this.#threads.keys();
			if (oldest !== this.#k(this.openId ?? '')) this.#threads.delete(oldest);
		}
		return hit;
	}

	/** Fetch a conversation's newest messages and merge them into what is held. */
	load(id: string): Promise<void> {
		const key = this.#k(id);
		let pending = this.#loading.get(key);
		if (pending) return pending;
		const thread = this.thread(id);
		pending = Promise.all([
			get('chat.bsky.convo.getConvo', { convoId: id }),
			get('chat.bsky.convo.getMessages', { convoId: id, limit: 40 })
		])
			.then(([info, page]) => {
				if (this.#k(id) !== key) return;
				thread.know(info.convo.members);
				thread.know(page.relatedProfiles);
				const merged = mergeLatest(thread.messages, page.messages as Message[], page.cursor);
				thread.messages = merged.messages;
				if (merged.replaced || !thread.complete) thread.cursor = page.cursor;
				thread.complete = true;
				thread.error = '';
				thread.gone = false;
				this.#outboxes.get(key)?.reconcile(thread.messages);
				if (!thread.convo || thread.convo.rev <= info.convo.rev) thread.convo = info.convo;
				this.put(info.convo);
			})
			.catch((e) => {
				if (this.#k(id) === key && !thread.complete) thread.error = errorMessage(e);
			})
			.finally(() => {
				if (this.#loading.get(key) === pending) this.#loading.delete(key);
			});
		this.#loading.set(key, pending);
		return pending;
	}

	/** Load ahead of opening, unless it is already here. */
	prefetch(id: string): Promise<void> {
		return this.#threads.get(this.#k(id))?.complete ? Promise.resolve() : this.load(id);
	}

	async older(id: string) {
		const thread = this.thread(id);
		if (!thread.cursor) return;
		const r = await get('chat.bsky.convo.getMessages', {
			convoId: id,
			limit: 40,
			cursor: thread.cursor
		});
		thread.know(r.relatedProfiles);
		thread.messages = sortMessages([...(r.messages as Message[]), ...thread.messages]);
		thread.cursor = r.cursor;
	}

	async loadMembers(id: string) {
		const thread = this.thread(id);
		const members: ChatProfile[] = [];
		let cursor: string | undefined;
		do {
			const r = await get('chat.bsky.convo.getConvoMembers', { convoId: id, cursor, limit: 100 });
			members.push(...r.members);
			cursor = r.cursor;
		} while (cursor && members.length < 1000);
		thread.members = members;
		thread.know(members);
	}

	#convoOf(messageId: string) {
		for (const thread of this.#threads.values())
			if (thread.messages.some((m) => m.id === messageId)) return thread.id;
		for (const [key, outbox] of this.#outboxes)
			if (outbox.messages.some((m) => m.id === messageId)) return this.#threads.get(key)?.id;
	}
	#putMessage(message: Message) {
		for (const thread of this.#threads.values())
			if (thread.messages.some((m) => m.id === message.id))
				thread.messages = thread.messages.map((m) => (m.id === message.id ? message : m));
		for (const outbox of this.#outboxes.values()) outbox.updateConfirmed(message);
	}

	outbox(id: string): MessageOutbox {
		const key = this.#k(id);
		const did = session.did;
		let hit = this.#outboxes.get(key);
		if (!hit) {
			const outbox: MessageOutbox = new MessageOutbox(
				async (message) => {
					if (session.did !== did) throw new Error('Account changed');
					const confirmed = await post('chat.bsky.convo.sendMessage', {
						convoId: id,
						message: {
							text: message.text,
							facets: message.facets?.length ? message.facets : undefined,
							replyTo: message.replyTo ? { messageId: message.replyTo.id } : undefined
						}
					});
					const sent = { ...confirmed, $type: MESSAGE } as Message;
					// The list shows it without waiting for the log.
					if (sent.rev)
						this.apply([
							{
								$type: 'chat.bsky.convo.defs#logCreateMessage',
								convoId: id,
								rev: sent.rev,
								message: sent
							}
						]);
					return sent;
				},
				() => session.did === did && this.#outboxes.get(key) === outbox,
				() => this.online
			);
			hit = outbox;
			this.#outboxes.set(key, hit);
		}
		return hit;
	}
	get unsent() {
		return [...this.#outboxes.values()].some((outbox) =>
			outbox.messages.some((message) => message.delivery)
		);
	}

	// ---- actions ----

	async deleteForMe(id: string, message: Message) {
		await post('chat.bsky.convo.deleteMessageForSelf', { convoId: id, messageId: message.id });
		this.#outboxes.get(this.#k(id))?.removeConfirmed(message.id);
		const thread = this.thread(id);
		thread.messages = thread.messages.filter((m) => m.id !== message.id);
		if (this.find(id)?.lastMessage && (this.find(id)!.lastMessage as Message).id === message.id)
			void this.#reread(id);
	}
	async accept(id: string) {
		await post('chat.bsky.convo.acceptConvo', { convoId: id });
		this.patch(id, (c) => ({ ...c, status: 'accepted' }));
		this.#countSoon(300);
	}
	async mute(id: string, muted: boolean) {
		const r = await post(muted ? 'chat.bsky.convo.muteConvo' : 'chat.bsky.convo.unmuteConvo', {
			convoId: id
		});
		this.patch(id, (c) => ({ ...c, muted }));
		this.put(r.convo);
		this.#countSoon(300);
	}
	async leave(id: string) {
		await post('chat.bsky.convo.leaveConvo', { convoId: id });
		this.patch(id, () => null);
		this.#threads.delete(this.#k(id));
		this.#countSoon(300);
	}
	/** Mark every conversation read. */
	async readAll(status: Status) {
		const list = this.pager(status);
		const before = list.items;
		for (const convo of before)
			if (convo.unreadCount) this.patch(convo.id, (c) => ({ ...c, unreadCount: 0 }));
		try {
			await post('chat.bsky.convo.updateAllRead', { status });
		} catch (e) {
			this.refreshLists();
			throw e;
		} finally {
			this.#countSoon(300);
		}
	}
}

function reactionError(error: unknown) {
	const name = (error as { error?: string })?.error;
	if (name === 'ReactionLimitReached') return 'Up to 5 reactions per message';
	if (name === 'ReactionMessageDeleted') return 'This message was deleted';
	if (name === 'ReactionInvalidValue') return 'Reactions are one emoji';
	if (name === 'ReactionNotAllowed' || name === 'ConvoLocked') return 'Reactions are off here';
	return `Reaction not saved. ${errorMessage(error)}`;
}

export const chat = new ChatStore();
