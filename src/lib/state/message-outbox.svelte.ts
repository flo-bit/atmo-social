import type { Message } from '../chat.js';

export type OutgoingMessage = Message & {
	text: string;
	facets?: unknown[];
	/** The message this one answers. */
	replyTo?: Message;
	sender: { did: string };
	delivery?: 'queued' | 'sending' | 'failed';
	error?: string;
};

type Entry = { local: OutgoingMessage; confirmed?: Message };

/** Memory-only, per-conversation sends. Keeps failures visible even after navigating away. */
export class MessageOutbox {
	#entries = $state.raw<Entry[]>([]);
	#running = false;
	#send: (message: OutgoingMessage) => Promise<Message>;
	#valid: () => boolean;
	#online: () => boolean;

	constructor(
		send: (message: OutgoingMessage) => Promise<Message>,
		valid = () => true,
		/** Without a connection, messages wait instead of failing. */
		online = () => true
	) {
		this.#send = send;
		this.#valid = valid;
		this.#online = online;
	}

	/** Send what has been waiting, e.g. once the connection is back. */
	resume() {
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
		this.#patch(id, { delivery: 'queued', error: undefined });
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
					const confirmed = await this.#send(next.local);
					if (!this.#valid()) return;
					this.#patch(next.local.id, { delivery: undefined }, confirmed);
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
