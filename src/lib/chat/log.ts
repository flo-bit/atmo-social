import {
	DELETED,
	MESSAGE,
	eventKind,
	isLocked,
	isMessage,
	type ChatProfile,
	type Convo,
	type LogEvent,
	type Message
} from './types.js';

/**
 * What the event log does to the conversations and messages held on this device. Pure:
 * the store feeds it one poll's events and applies the result.
 *
 * Lists are filled from two places that know nothing of each other, whole pages and the
 * log. Revisions order them: an event no newer than the conversation it concerns is already
 * part of that conversation and is skipped, so nothing is counted twice.
 */
export type Context = {
	viewer: string | null;
	/** The conversation being read right now: open, in a visible tab. */
	reading?: string | null;
};

export const sortMessages = (list: Message[]) =>
	[...new Map(list.map((m) => [m.id, m])).values()].sort((a, b) =>
		a.sentAt < b.sentAt ? -1 : a.sentAt > b.sentAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
	);

const withProfiles = (members: ChatProfile[], more: ChatProfile[] | undefined) => {
	const added = (more ?? []).filter((p) => !members.some((m) => m.did === p.did));
	return added.length ? [...members, ...added] : members;
};

/** Events the lists cannot follow from the event alone; the conversation is read again. */
const REREAD = new Set([
	'AddMember',
	'RemoveMember',
	'MemberJoin',
	'MemberLeave',
	'EditGroup',
	'LockConvo',
	'UnlockConvo',
	'LockConvoPermanently',
	'CreateJoinLink',
	'EditJoinLink',
	'EnableJoinLink',
	'DisableJoinLink',
	'IncomingJoinRequest',
	'WithdrawIncomingJoinRequest',
	'ApproveJoinRequest',
	'RejectJoinRequest',
	'ReadJoinRequests'
]);

/**
 * One event applied to the conversation it concerns. `null` when the viewer is no longer
 * in it. `reread` asks for the conversation to be fetched: the event changed something it
 * does not spell out.
 */
export function reduceConvo(
	convo: Convo,
	event: LogEvent,
	ctx: Context
): { convo: Convo | null; reread?: boolean; moved?: boolean } {
	const kind = eventKind(event);
	if (kind === 'LeaveConvo') return { convo: null };
	if (event.convoId !== convo.id || event.rev <= convo.rev) return { convo };
	const next = { ...convo, rev: event.rev };
	const message = event.message;
	switch (kind) {
		case 'CreateMessage': {
			if (!message) return { convo };
			const theirs =
				(message.$type === MESSAGE || message.$type === DELETED) &&
				message.sender?.did !== ctx.viewer;
			next.lastMessage = message as Convo['lastMessage'];
			next.members = withProfiles(convo.members, event.relatedProfiles);
			next.unreadCount = ctx.reading === convo.id ? 0 : convo.unreadCount + (theirs ? 1 : 0);
			return { convo: next, moved: true };
		}
		case 'DeleteMessage':
			// The line under the name showed this message; what precedes it is not in the event.
			return convo.lastMessage && 'id' in convo.lastMessage && convo.lastMessage.id === message?.id
				? { convo: next, reread: true }
				: { convo };
		case 'ReadMessage':
		case 'ReadConvo':
			next.unreadCount = 0;
			return { convo: next };
		case 'AcceptConvo':
			next.status = 'accepted';
			return { convo: next, moved: true };
		case 'MuteConvo':
			next.muted = true;
			return { convo: next };
		case 'UnmuteConvo':
			next.muted = false;
			return { convo: next };
		case 'AddReaction':
			if (!isMessage(message) || !event.reaction) return { convo };
			next.members = withProfiles(convo.members, event.relatedProfiles);
			next.lastReaction = {
				$type: 'chat.bsky.convo.defs#messageAndReactionView',
				message,
				reaction: event.reaction
			} as Convo['lastReaction'];
			return { convo: next };
		case 'RemoveReaction': {
			const last = convo.lastReaction as
				{ message: Message; reaction: { value: string; sender: { did: string } } } | undefined;
			if (
				last &&
				last.message.id === message?.id &&
				last.reaction.value === event.reaction?.value &&
				last.reaction.sender.did === event.reaction?.sender.did
			) {
				next.lastReaction = undefined;
				return { convo: next };
			}
			return { convo };
		}
	}
	if (REREAD.has(kind)) {
		// These come with the line shown in the conversation ("Ada added Ben").
		if (message) next.lastMessage = message as Convo['lastMessage'];
		return { convo: next, reread: true, moved: !!message };
	}
	return { convo };
}

export type Lists = { accepted: Convo[]; request: Convo[] };
export type ListOutcome = Lists & {
	/** Conversations to fetch again. */
	reread: Set<string>;
	/** A conversation is involved that neither list has: fetch the lists again. */
	refetch: boolean;
};

/** A poll's events applied to the two conversation lists. */
export function reduceLists(lists: Lists, events: LogEvent[], ctx: Context): ListOutcome {
	let { accepted, request } = lists;
	const reread = new Set<string>();
	let refetch = false;
	for (const event of events) {
		const id = event.convoId;
		const current = accepted.find((c) => c.id === id) ?? request.find((c) => c.id === id);
		const kind = eventKind(event);
		if (!current) {
			// Started or joined elsewhere, or beyond the pages loaded so far.
			if (kind !== 'LeaveConvo') refetch = true;
			continue;
		}
		const out = reduceConvo(current, event, ctx);
		if (out.convo === current) continue;
		if (out.reread) reread.add(id);
		accepted = accepted.filter((c) => c.id !== id);
		request = request.filter((c) => c.id !== id);
		const next = out.convo;
		if (!next) {
			reread.delete(id);
			continue;
		}
		const place = (list: Convo[], from: Convo[]) => {
			const index = from.findIndex((c) => c.id === id);
			// The newest conversation is first; anything else keeps its place.
			if (out.moved || index < 0) return [next, ...list];
			return [...list.slice(0, index), next, ...list.slice(index)];
		};
		if (next.status === 'request') request = place(request, lists.request);
		else accepted = place(accepted, lists.accepted);
		lists = { accepted, request };
	}
	return { accepted, request, reread, refetch };
}

/** A poll's events applied to one conversation's loaded messages. */
export function reduceMessages(
	messages: Message[],
	events: LogEvent[],
	convoId: string
): Message[] {
	let next = messages;
	for (const event of events) {
		const message = event.message;
		if (event.convoId !== convoId || !message?.id) continue;
		const kind = eventKind(event);
		const index = next.findIndex((m) => m.id === message.id);
		if (kind === 'DeleteMessage') {
			if (index >= 0) next = next.filter((m) => m.id !== message.id);
		} else if (kind === 'AddReaction' || kind === 'RemoveReaction') {
			// Only a message already on screen: an older one belongs to a page not loaded yet.
			if (index < 0 || !isMessage(message)) continue;
			if ((next[index].rev ?? '') > (message.rev ?? '')) continue;
			next = next.map((m, i) => (i === index ? message : m));
		} else if (kind === 'ReadMessage' || kind === 'ReadConvo') {
			continue;
		} else if (index < 0) {
			// A new message, or the line for a join, a leave or a rename.
			next = [...next, message];
		} else if ((next[index].rev ?? '') <= (message.rev ?? '')) {
			next = next.map((m, i) => (i === index ? message : m));
		}
	}
	return next === messages ? messages : sortMessages(next);
}

/**
 * A freshly fetched page of conversations put next to what is held. A held conversation
 * with a newer revision is kept, so a slow response cannot undo what the log already
 * applied, and one whose read is still on its way to the server stays read.
 */
export function mergeFetched(
	held: Convo[],
	fetched: Convo[],
	reading: ReadonlySet<string> = new Set(),
	status?: string
): Convo[] {
	const known = new Map(held.map((c) => [c.id, c]));
	return fetched
		.map((convo) => {
			const local = known.get(convo.id);
			const next = local && local.rev > convo.rev ? local : convo;
			return reading.has(next.id) && next.unreadCount ? { ...next, unreadCount: 0 } : next;
		})
		.filter((convo) => !status || (convo.status ?? 'accepted') === status);
}

/**
 * What to draw: the loaded messages and the ones still being sent. While a send is on its
 * way, the log can deliver that very message before the send is confirmed; it is held back
 * until then, so it is not shown next to its own bubble.
 */
export function visibleMessages(messages: Message[], outgoing: Message[], viewer: string | null) {
	const ids = new Set(messages.map((m) => m.id));
	const pending = outgoing.filter((m) => m.delivery === 'sending');
	const loaded = pending.length
		? messages.filter(
				(m) =>
					m.sender?.did !== viewer ||
					!pending.some((p) => p.text === m.text && m.sentAt >= p.sentAt)
			)
		: messages;
	// Unconfirmed messages come last, in the order written: a confirmation's time can be
	// later than that of the next bubble.
	return [...sortMessages(loaded), ...outgoing.filter((m) => !ids.has(m.id))];
}

/**
 * The newest page of a conversation merged into the messages held from an earlier visit.
 * Messages that have gone from the page's span were deleted meanwhile. A page that does not
 * reach the held messages replaces them: what lies between is unknown, and is paged in
 * from the new cursor.
 */
export function mergeLatest(
	held: Message[],
	page: Message[],
	cursor: string | undefined
): { messages: Message[]; cursor?: string; replaced: boolean } {
	const fresh = sortMessages(page);
	if (!held.length || !fresh.length) return { messages: fresh, cursor, replaced: true };
	const ids = new Set(fresh.map((m) => m.id));
	if (!held.some((m) => ids.has(m.id)) && cursor)
		return { messages: fresh, cursor, replaced: true };
	const from = fresh[0].sentAt;
	const to = fresh[fresh.length - 1].sentAt;
	// Older history stays, and so does anything that arrived after the page was read.
	const kept = held.filter((m) => m.sentAt < from || m.sentAt > to || ids.has(m.id));
	return { messages: sortMessages([...kept, ...fresh]), replaced: false };
}

/**
 * The number in the navigation counts conversations, not messages: those accepted, not
 * muted or locked, with something unread. Moves the count by what one conversation changed, so the
 * badge follows at once; the server's own count replaces it a moment later.
 */
export const counted = (convo: Convo | null | undefined) =>
	!!convo &&
	convo.status === 'accepted' &&
	!convo.muted &&
	!isLocked(convo) &&
	convo.unreadCount > 0;
export function adjustCount(count: number, before: Convo | null | undefined, after: Convo | null) {
	// 100 stands for "more than 99" and is not a number to count down from.
	if (count >= 100) return count;
	return Math.max(0, count + Number(counted(after)) - Number(counted(before)));
}
