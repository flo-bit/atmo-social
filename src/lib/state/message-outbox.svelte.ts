import type { Message } from '../chat.js';

export type OutgoingMessage = Message & {
	text: string;
	facets?: unknown[];
	/** The message this one answers. */
	replyTo?: Message;
	sender: { did: string };
	delivery?: 'queued' | 'sending' | 'failed';
	error?: string;
	/** Never tried: it waited too long without a connection. */
	unsent?: boolean;
	/** A failed attempt may have arrived; look before sending again. */
	check?: boolean;
};

/** A message written offline is not sent on its own after waiting this long. */
export const OFFLINE_LIMIT = 600_000;
/** The device's clock and the server's can differ by about this much. */
const SKEW = 10_000;

/**
 * The message a failed attempt left on the server, if it arrived: one of the viewer's with
 * the same text, sent no earlier than it was written, that no other send accounts for.
 */
export function findDelivered(
	messages: Message[],
	local: OutgoingMessage,
	viewer: string | null,
	taken: ReadonlySet<string> = new Set()
): Message | undefined {
	const written = Date.parse(local.sentAt);
	const from = written - SKEW;
	// Of several with the same text, the one sent nearest to when this was written.
	const nearest = (a: Message, b: Message) =>
		Math.abs(Date.parse(a.sentAt) - written) - Math.abs(Date.parse(b.sentAt) - written);
	return messages
		.filter(
			(m) =>
				m.$type === 'chat.bsky.convo.defs#messageView' &&
				m.sender?.did === viewer &&
				m.text === local.text &&
				!taken.has(m.id) &&
				!m.id.startsWith('local:') &&
				Date.parse(m.sentAt) >= from
		)
		.sort(nearest)[0];
}
type Find = (message: OutgoingMessage, taken: ReadonlySet<string>) => Promise<Message | undefined>;

type Entry = { local: OutgoingMessage; confirmed?: Message };

/** Memory-only, per-conversation sends. Keeps failures visible even after navigating away. */
export class MessageOutbox {
	#entries = $state.raw<Entry[]>([]);
	#running = false;
	#send: (message: OutgoingMessage) => Promise<Message>;
	#valid: () => boolean;
	#online: () => boolean;
	#find: Find | undefined;
	#now: () => number;
	/** Every server message a send here accounts for. */
	#taken = new Set<string>();

	constructor(
		send: (message: OutgoingMessage) => Promise<Message>,
		valid = () => true,
		/** Without a connection, messages wait instead of failing. */
		online = () => true,
		/** Looks in the conversation for a message that a failed attempt may have left. */
		find?: Find,
		now = () => Date.now()
	) {
		this.#send = send;
		this.#valid = valid;
		this.#online = online;
		this.#find = find;
		this.#now = now;
	}

	/**
	 * Send what has been waiting, once the connection is back. Not what has waited too long:
	 * the conversation may have moved on, so those need a tap. Together, to keep their order.
	 */
	resume() {
		const waiting = this.#entries.filter((entry) => entry.local.delivery === 'queued');
		const old = waiting.some(
			(entry) => this.#now() - Date.parse(entry.local.sentAt) > OFFLINE_LIMIT
		);
		if (old && !this.#running)
			this.#entries = this.#entries.map((entry) =>
				entry.local.delivery === 'queued'
					? { local: { ...entry.local, delivery: 'failed', unsent: true } }
					: entry
			);
		void this.#pump();
	}

	get messages(): Message[] {
		// Acknowledgment timestamps can be later than the next queued bubble. Keep
		// local order until a server poll reconciles the confirmed messages together.
		return this.#entries.map((entry) =>
			entry.confirmed ? { ...entry.confirmed, sentAt: entry.local.sentAt } : entry.local
		);
	}
	get sending() {
		return this.#entries.some((entry) =>
			['queued', 'sending'].includes(entry.local.delivery ?? '')
		);
	}

	add(text: string, facets: unknown[], did: string, replyTo?: Message) {
		const message: OutgoingMessage = {
			$type: 'chat.bsky.convo.defs#messageView',
			id: `local:${crypto.randomUUID()}`,
			sentAt: new Date().toISOString(),
			sender: { did },
			text,
			facets,
			replyTo,
			delivery: 'queued'
		};
		this.#entries = [...this.#entries, { local: message }];
		void this.#pump();
		return message.id;
	}

	retry(id: string) {
		const entry = this.#entries.find((entry) => entry.local.id === id);
		if (entry?.local.delivery !== 'failed') return;
		// One that was never tried cannot have arrived.
		this.#patch(id, {
			delivery: 'queued',
			error: undefined,
			check: !entry.local.unsent,
			unsent: undefined,
			// Counted as written now: a tap is a fresh decision to send.
			...(entry.local.unsent ? { sentAt: new Date(this.#now()).toISOString() } : {})
		});
		void this.#pump();
	}

	discard(id: string) {
		this.#entries = this.#entries.filter(
			(entry) => entry.local.id !== id || entry.local.delivery !== 'failed'
		);
	}

	updateConfirmed(message: Message) {
		this.#entries = this.#entries.map((entry) =>
			entry.confirmed?.id === message.id ? { ...entry, confirmed: message } : entry
		);
	}
	removeConfirmed(id: string) {
		this.#entries = this.#entries.filter((entry) => entry.confirmed?.id !== id);
	}

	/**
	 * Messages that arrived although their send was never confirmed: found in the
	 * conversation, they count as sent.
	 */
	adopt(messages: Message[], viewer: string | null) {
		for (const entry of this.#entries) {
			const local = entry.local;
			if (local.delivery !== 'failed' || local.unsent) continue;
			const arrived = findDelivered(messages, local, viewer, this.#taken);
			if (!arrived) continue;
			this.#taken.add(arrived.id);
			this.#patch(local.id, { delivery: undefined, error: undefined }, arrived);
		}
	}

	/** Confirmed server IDs, not text matching, reconcile identical consecutive messages safely. */
	reconcile(messages: Message[]) {
		const ids = new Set(messages.map((message) => message.id));
		this.#entries = this.#entries.filter(
			(entry) => !entry.confirmed || !ids.has(entry.confirmed.id)
		);
	}

	#patch(id: string, patch: Partial<OutgoingMessage>, confirmed?: Message) {
		this.#entries = this.#entries.map((entry) =>
			entry.local.id === id ? { local: { ...entry.local, ...patch }, confirmed } : entry
		);
	}

	async #pump() {
		if (this.#running || !this.#valid()) return;
		this.#running = true;
		try {
			for (;;) {
				if (!this.#valid() || !this.#online()) return;
				const next = this.#entries.find((entry) => entry.local.delivery === 'queued');
				if (!next) return;
				this.#patch(next.local.id, { delivery: 'sending' });
				try {
					// A lost answer does not mean a lost message: sending again would double it.
					const arrived =
						next.local.check && this.#find ? await this.#find(next.local, this.#taken) : undefined;
					if (!this.#valid()) return;
					const confirmed = arrived ?? (await this.#send(next.local));
					if (!this.#valid()) return;
					this.#taken.add(confirmed.id);
					this.#patch(next.local.id, { delivery: undefined, check: undefined }, confirmed);
				} catch (error) {
					if (!this.#valid()) return;
					this.#patch(next.local.id, {
						delivery: 'failed',
						error: error instanceof Error ? error.message : 'Could not confirm delivery'
					});
				}
			}
		} finally {
			this.#running = false;
		}
	}
}
