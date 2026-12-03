import { isMessage, type Message, type Reaction } from './types.js';

/** The service accepts this many reactions from one account on one message. */
export const REACTION_LIMIT = 5;
export const QUICK_REACTIONS = ['❤️', '👍', '😂', '😮', '😢'];

export type ReactionGroup = { value: string; count: number; mine: boolean; senders: string[] };

/** Reactions counted per emoji, in the order each first appeared. */
export function groupReactions(
	reactions: Reaction[] | undefined,
	viewer: string | null
): ReactionGroup[] {
	const groups = new Map<string, ReactionGroup>();
	for (const r of reactions ?? []) {
		const entry = groups.get(r.value) ?? { value: r.value, count: 0, mine: false, senders: [] };
		if (entry.senders.includes(r.sender.did)) continue;
		entry.count++;
		entry.senders.push(r.sender.did);
		entry.mine ||= r.sender.did === viewer;
		groups.set(r.value, entry);
	}
	return [...groups.values()];
}

export const hasReacted = (reactions: Reaction[] | undefined, viewer: string | null, v: string) =>
	!!reactions?.some((r) => r.value === v && r.sender.did === viewer);
/** Whether the viewer can still add an emoji they have not used on this message. */
export const atLimit = (reactions: Reaction[] | undefined, viewer: string | null) =>
	(reactions ?? []).filter((r) => r.sender.did === viewer).length >= REACTION_LIMIT;

/** A reaction is one emoji, which can be several code points. */
export function isSingleEmoji(value: string) {
	if (!value || value.length > 64) return false;
	const segments = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value)];
	return (
		segments.length === 1 && /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(value)
	);
}

/** The viewer's reaction added to or taken from a list, as it will look once saved. */
export function withReaction(
	reactions: Reaction[] | undefined,
	viewer: string,
	value: string,
	on: boolean,
	now = new Date().toISOString()
): Reaction[] {
	const rest = (reactions ?? []).filter((r) => !(r.value === value && r.sender.did === viewer));
	if (!on) return rest;
	const mine = (reactions ?? []).find((r) => r.value === value && r.sender.did === viewer);
	return mine ? (reactions ?? []) : [...rest, { value, sender: { did: viewer }, createdAt: now }];
}

type Send = (message: Message, value: string, on: boolean) => Promise<Message>;
type Wanted = { on: boolean; busy: boolean };

/**
 * The viewer's reactions as they asked for them, ahead of the server. A tap shows at once;
 * taps on the same emoji while a request is on its way settle into the last one. When a
 * request fails, the message goes back to what the server has.
 */
export class Reactions {
	#wanted = $state.raw(new Map<string, Wanted>());
	#send: Send;
	#viewer: () => string | null;
	#done: (message: Message) => void;
	#failed: (error: unknown) => void;

	constructor(
		send: Send,
		viewer: () => string | null,
		done: (message: Message) => void = () => {},
		failed: (error: unknown) => void = () => {}
	) {
		this.#send = send;
		this.#viewer = viewer;
		this.#done = done;
		this.#failed = failed;
	}

	#set(key: string, wanted: Wanted | undefined) {
		const next = new Map(this.#wanted);
		if (wanted) next.set(key, wanted);
		else next.delete(key);
		this.#wanted = next;
	}

	/** A message's reactions with the viewer's unsaved changes applied. */
	view(message: Message): Reaction[] {
		const viewer = this.#viewer();
		let reactions: Reaction[] = message.reactions ?? [];
		if (!viewer || !this.#wanted.size) return reactions;
		const prefix = `${message.id}\n`;
		for (const [key, wanted] of this.#wanted)
			if (key.startsWith(prefix))
				reactions = withReaction(reactions, viewer, key.slice(prefix.length), wanted.on);
		return reactions;
	}

	/** Why a reaction cannot be added, or nothing when it can. */
	refusal(message: Message, value: string): string | undefined {
		const viewer = this.#viewer();
		const shown = this.view(message);
		if (!viewer || !isMessage(message) || message.id.startsWith('local:')) return 'Not sent yet';
		if (hasReacted(shown, viewer, value)) return;
		if (!isSingleEmoji(value)) return 'Reactions are one emoji';
		if (atLimit(shown, viewer)) return `Up to ${REACTION_LIMIT} reactions per message`;
	}

	/** Add the reaction, or remove it when it is there. False when it cannot be added. */
	toggle(message: Message, value: string): boolean {
		const viewer = this.#viewer();
		if (!viewer || this.refusal(message, value)) return false;
		const key = `${message.id}\n${value}`;
		const on = !hasReacted(this.view(message), viewer, value);
		const busy = this.#wanted.get(key)?.busy ?? false;
		this.#set(key, { on, busy });
		if (!busy) void this.#work(key, message, value);
		return true;
	}

	async #work(key: string, message: Message, value: string) {
		const viewer = this.#viewer();
		let saved: Message = message;
		for (;;) {
			const wanted = this.#wanted.get(key);
			// Asked for and taken back before anything was sent: nothing to do.
			if (!wanted || !viewer || hasReacted(saved.reactions, viewer, value) === wanted.on) break;
			this.#set(key, { on: wanted.on, busy: true });
			try {
				saved = await this.#send(saved, value, wanted.on);
				this.#done(saved);
			} catch (error) {
				this.#set(key, undefined);
				this.#failed(error);
				return;
			}
		}
		this.#set(key, undefined);
	}

	clear() {
		this.#wanted = new Map();
	}
}
