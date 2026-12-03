import { errorMessage, get, post } from '../api.js';
import { MessageOutbox, findDelivered } from '../state/message-outbox.svelte.js';
import { Pager, pager } from '../state/pager.svelte.js';
import { session } from '../state/session.svelte.js';
import { toast } from '../state/toast.svelte.js';
import { LogFeed, slowdown } from './feed.js';
import {
	mergeFetched,
	mergeLatest,
	reduceConvo,
	reduceLists,
	reduceMessages,
	sortMessages
} from './log.js';
import { Poller } from './poller.js';
import { Reactions } from './reactions.svelte.js';
import { Tabs } from './tabs.js';
import {
	MESSAGE,
	eventKind,
	groupOf,
	isLocked,
	type ChatProfile,
	type Convo,
	type LogEvent,
	type Message
} from './types.js';

type Status = 'accepted' | 'request';

/**
 * How often the log is read, by what is on screen: the official app's pace. A hidden tab
 * does not read it at all.
 */
export const PACE = { convo: 4000, list: 30_000, elsewhere: 60_000 };
/** After this long without a poll, lists and the open conversation are read afresh. */
const GAP = 120_000;
/**
 * And this often regardless, while showing: the log is trusted to be complete and its
 * revisions to sort as text, and if either is ever untrue this is what shows it.
 */
export const RESYNC_EVERY = 300_000;
const READ_ATTEMPTS = 5;

/**
 * What the navigation counts: conversations, not messages. Accepted, not muted or locked,
 * with something unread, among those loaded. For a group's admin, people asking to join
 * count as something unread, as they do in the service's own count.
 */
export const countUnread = (convos: readonly Convo[]) =>
	convos.filter(
		(c) =>
			(c.unreadCount > 0 || (groupOf(c)?.unreadJoinRequestCount ?? 0) > 0) &&
			!c.muted &&
			!isLocked(c)
	).length;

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
	online = $state(true);
	/** Paces and the resync interval; changed only by tests, to keep them short. */
	pace = { ...PACE };
	resyncEvery = RESYNC_EVERY;
	/** The conversation on screen. */
	openId = $state<string | null>(null);
	/** Whether the conversation list is on screen. */
	listOpen = $state(false);
	/**
	 * Whether the open conversation is being looked at: scrolled to its newest message, in a
	 * window that has focus. Set by the conversation's page.
	 */
	attending = $state(false);
	#visible = $state(true);
	/** The two lists of the account being followed. */
	#held = $state.raw<{ accepted: Pager<Convo>; request: Pager<Convo> } | null>(null);
	/** The server's counts, shown only until the lists have loaded. */
	#server = $state.raw({ accepted: 0, request: 0 });
	#owner: string | null = null;
	#threads = new Map<string, Thread>();
	#loading = new Map<string, Promise<void>>();
	#outboxes = new Map<string, MessageOutbox>();
	/** Reads shown here that the server has not confirmed. */
	#reads = new Map<string, { attempts: number; busy: boolean }>();
	/** Conversations the log changed since each list was last asked for. */
	#touched = { accepted: new Set<string>(), request: new Set<string>() };
	#lastPoll = 0;
	#startedAt = 0;
	/** Catching up on a log that moved on while nothing was read. */
	#behind = false;
	#lastSync = 0;
	#listTimer: ReturnType<typeof setTimeout> | undefined;
	#wired = false;
	#feed = new LogFeed((cursor) =>
		// An empty cursor is never sent: it could mean "from the beginning".
		get('chat.bsky.convo.getLog', cursor ? { cursor } : {})
	);
	#pace = () =>
		!this.#visible || !this.online || !session.did
			? null
			: this.openId
				? this.pace.convo
				: this.listOpen
					? this.pace.list
					: this.pace.elsewhere;
	#poller: Poller = new Poller(
		() => this.#poll(),
		// The tab that reads the log does so at the pace of the most demanding showing tab.
		// More slowly while the service keeps refusing the cursor.
		() => {
			const pace = this.#tabs.leading ? this.#tabs.pace(this.#pace()) : this.#pace();
			// One refusal can be the cursor's age, and the place is found again at once.
			return pace === null ? null : slowdown(pace, Math.max(0, this.#feed.rejections - 1));
		},
		{ minGap: 2000 }
	);
	/** One tab reads the log and hands the others what it finds. */
	#tabs: Tabs = new Tabs(
		// The reading has just fallen to this tab: it starts at once.
		() => this.#poller.kick(true),
		(message) => {
			if (message.t === 'events') {
				// Go on from there if the reading falls to this tab.
				if (message.cursor) this.#feed.cursor = message.cursor;
				this.apply(message.events as LogEvent[]);
			} else if (this.#tabs.leading) this.#poller.kick();
		}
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

	/**
	 * The count in the navigation. One source: the loaded list of chats, which the log keeps
	 * current. The server's own count stands in only until that list has loaded.
	 */
	get unread() {
		const list = this.#held?.accepted;
		return list?.loaded ? countUnread(list.items) : this.#server.accepted;
	}
	/** Requests with something unread, for the Requests tab. */
	get requestCount() {
		const list = this.#held?.request;
		return list?.loaded ? countUnread(list.items) : this.#server.request;
	}

	#k = (id: string) => `${session.did}:${id}`;
	get pendingReads(): ReadonlySet<string> {
		return new Set(this.#reads.keys());
	}
	/**
	 * The conversation being read: open in a showing tab, at its newest message, in a window
	 * that has focus. Only then are arriving messages marked read.
	 */
	get reading() {
		return this.#visible && this.attending ? this.openId : null;
	}

	/** Begin following the signed-in account's chats. Safe to call again. */
	start() {
		if (!this.#wired && typeof document !== 'undefined') {
			this.#wired = true;
			this.#visible = document.visibilityState === 'visible';
			this.online = navigator.onLine;
			document.addEventListener('visibilitychange', () => {
				this.#visible = document.visibilityState === 'visible';
				// A hidden tab reads nothing and leaves the reading to one that shows.
				this.#tabs.want(this.#visible && !!session.did);
				if (this.#visible) this.wake();
				else this.#tabs.post({ t: 'pace', id: this.#tabs.id, ms: null });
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
			this.#feed.reset();
			this.#lastSync = this.#startedAt = Date.now();
			// Kept for as long as the account is followed: the count is read from them.
			const lists = { accepted: this.pager('accepted'), request: this.pager('request') };
			for (const list of Object.values(lists)) {
				list.held++;
				if (!list.loaded && !list.loading) void list.more();
			}
			this.#held = lists;
			this.#tabs.join(`atmo-social:chat:${session.did}`);
			this.#tabs.want(this.#visible);
		}
		this.#poller.start();
	}

	/** Forget everything: another account is about to be shown. */
	reset() {
		this.#poller.stop();
		this.#tabs.leave();
		clearTimeout(this.#listTimer);
		for (const list of Object.values(this.#held ?? {})) list.held--;
		this.#held = null;
		this.#server = { accepted: 0, request: 0 };
		this.#threads.clear();
		this.#loading.clear();
		this.#outboxes.clear();
		this.#reads.clear();
		this.#touched.accepted.clear();
		this.#touched.request.clear();
		this.reactions.clear();
		this.#feed.reset();
		this.#owner = null;
		this.openId = null;
	}

	/** Look for changes now: the tab is back, a screen opened, the connection returned. */
	wake() {
		if (!session.did) return;
		if (!this.#poller.running) return this.start();
		this.#poller.kick();
		// Reading is another tab's: ask it.
		if (!this.#tabs.leading && this.#visible) this.#tabs.post({ t: 'kick' });
	}

	// ---- lists ----

	pager(status: Status): Pager<Convo> {
		return pager(`convos:${status}`, () => {
			const made: Pager<Convo> = new Pager<Convo>(
				async (cursor) => {
					const touched = this.#touched[status];
					if (!cursor) touched.clear();
					const r = await get('chat.bsky.convo.listConvos', { status, cursor, limit: 30 });
					return {
						// What the log changed while this was on its way is not undone by it.
						items: mergeFetched(
							cursor ? [] : made.items,
							r.convos ?? [],
							this.pendingReads,
							status,
							cursor ? undefined : touched
						),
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

	/** Apply a change to the lists. The navigation count follows from them. */
	#setLists(next: { accepted: Convo[]; request: Convo[] }) {
		const { accepted, request } = this.#lists();
		if (!accepted.loaded) return;
		const before = new Map([...request.items, ...accepted.items].map((c) => [c.id, c]));
		for (const convo of [...next.request, ...next.accepted])
			if (before.get(convo.id) !== convo) {
				this.#touched.accepted.add(convo.id);
				this.#touched.request.add(convo.id);
			}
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

	/**
	 * A conversation as the server just gave it. `sure` when it was asked for to set things
	 * right, and is taken whatever its revision.
	 */
	put(convo: Convo, sure = false) {
		const held = this.find(convo.id);
		const thread = this.#threads.get(this.#k(convo.id));
		if (!held && this.#lists().accepted.loaded && convo.lastMessage) this.refreshLists();
		const fresh = (old: Convo) => {
			if (!sure && old.rev > convo.rev) return old;
			return this.#reads.has(convo.id) ? { ...convo, unreadCount: 0 } : convo;
		};
		this.patch(convo.id, fresh);
		if (thread && !thread.convo) thread.convo = fresh(convo);
		thread?.know(convo.members);
	}

	// ---- unread ----

	/** The server's counts, for the moment before the lists have loaded. */
	async #counts() {
		const did = session.did;
		if (!did) return;
		const r = await get('chat.bsky.convo.getUnreadCounts');
		if (did !== session.did) return;
		this.#server = { accepted: r.unreadAcceptedConvos, request: r.unreadRequestConvos ?? 0 };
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
		} catch {
			if (did !== session.did) return;
			read.busy = false;
			// Tried again with the next poll. After enough failures the server's view is shown.
			if (read.attempts >= READ_ATTEMPTS) {
				this.#reads.delete(id);
				this.refreshLists();
			}
		}
	}

	// ---- the log ----

	async #poll() {
		const did = session.did;
		if (!did) return;
		const stale = this.#lastPoll > 0 && Date.now() - this.#lastPoll > GAP;
		let gap = false;
		if (this.#tabs.leading) {
			if (!this.#feed.cursor && !this.#held?.accepted.loaded) void this.#counts().catch(() => {});
			// One request. More than a page of events comes with the next poll.
			// Finding a place in the log some time after the things on screen were read (taking
			// over from another tab, say): what happened in between is not in the log from here
			// on, so they are read once more. At the start the two happen together.
			// Not after a refused cursor: that has been read afresh already.
			const lost =
				!this.#feed.cursor && !this.#feed.rejections && Date.now() - this.#startedAt > 5000;
			const read = await this.#feed.read(this.#newest());
			if (did !== session.did) return;
			gap = read.gap || (lost && !!this.#feed.cursor);
			if (read.events.length) {
				this.#tabs.post({ t: 'events', events: read.events, cursor: this.#feed.cursor });
				this.apply(read.events);
			}
			// After an absence there can be more than a page: the rest follows shortly, not at
			// the regular pace. Otherwise one request per poll.
			this.#behind = read.events.length > 0 && (stale || this.#behind);
			if (this.#behind) queueMicrotask(() => this.#poller.kick());
		} else {
			// Another tab reads the log; it is told how closely this one wants it followed.
			this.#tabs.post({ t: 'pace', id: this.#tabs.id, ms: this.#pace() });
		}
		this.#lastPoll = Date.now();
		for (const id of this.#reads.keys()) void this.#sendRead(id);
		if (stale || gap || Date.now() - this.#lastSync > this.resyncEvery) this.resync();
	}

	/** The newest revision among the conversations held. */
	#newest() {
		let max: string | undefined;
		for (const list of Object.values(this.#held ?? {}))
			for (const convo of list.items) if (!max || convo.rev > max) max = convo.rev;
		return max;
	}

	/** Read the lists and the open conversation again, in case the log left something out. */
	resync() {
		this.#lastSync = Date.now();
		if (this.#lists().accepted.loaded) this.refreshLists();
		if (this.openId) void this.load(this.openId);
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
				if (!thread.convo) {
					if (eventKind(event) === 'LeaveConvo') thread.gone = true;
					continue;
				}
				const out = reduceConvo(thread.convo, event, ctx);
				if (out.convo) thread.convo = out.convo;
				else thread.gone = true;
				if (out.reread) reread.add(id);
				if (this.reading === id && eventKind(event) === 'CreateMessage')
					incoming ||= event.message?.sender?.did !== session.did;
			}
			thread.messages = reduceMessages(thread.messages, mine, id);
			const outbox = this.#outboxes.get(thread.key);
			// A send whose answer was lost shows up here; it is not offered for sending again.
			outbox?.adopt(thread.messages, session.did);
			outbox?.reconcile(thread.messages);
		}
		for (const id of reread) void this.#reread(id);
		// Read as it arrives, while the conversation is being looked at.
		if (incoming && this.reading) this.read(this.reading, true);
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
				thread.convo = this.#reads.has(id) ? { ...info.convo, unreadCount: 0 } : info.convo;
				this.put(info.convo, true);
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
				() => this.online,
				// Before sending again: did the first attempt arrive after all?
				async (message, taken) => {
					await get('chat.bsky.convo.getMessages', { convoId: id, limit: 40 }).then((page) => {
						const thread = this.thread(id);
						thread.know(page.relatedProfiles);
						thread.messages = sortMessages([...thread.messages, ...(page.messages as Message[])]);
					});
					return findDelivered(this.thread(id).messages, message, did, taken);
				}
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
	}
	async mute(id: string, muted: boolean) {
		const r = await post(muted ? 'chat.bsky.convo.muteConvo' : 'chat.bsky.convo.unmuteConvo', {
			convoId: id
		});
		this.patch(id, (c) => ({ ...c, muted }));
		this.put(r.convo);
	}
	async leave(id: string) {
		await post('chat.bsky.convo.leaveConvo', { convoId: id });
		this.patch(id, () => null);
		this.#threads.delete(this.#k(id));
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
