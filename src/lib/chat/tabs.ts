/**
 * One tab at a time reads the chat log; the others are handed what it finds. A tab asks to
 * be that one only while it is showing, so the work moves to whichever tab is looked at.
 *
 * Where the browser has no Web Locks or BroadcastChannel, every showing tab reads the log
 * itself and hidden ones stay silent.
 */
type Locks = Pick<LockManager, 'request'>;
export type TabMessage =
	| { t: 'events'; events: unknown[]; cursor: string | undefined }
	| { t: 'pace'; id: string; ms: number | null }
	| { t: 'kick' };

/** How long another tab's wish for a pace counts without being repeated. */
export const PACE_TTL = 90_000;

/** The quickest pace anyone showing wants: this tab's, or a recent wish of another. */
export function sharedPace(
	own: number | null,
	wishes: Iterable<{ ms: number; at: number }>,
	now: number
): number | null {
	let pace = own;
	for (const wish of wishes)
		if (now - wish.at < PACE_TTL && (pace === null || wish.ms < pace)) pace = wish.ms;
	return pace;
}

export class Tabs {
	/** Whether this tab is the one reading the log. */
	leading = false;
	readonly id = Math.random().toString(36).slice(2);
	#locks: Locks | undefined;
	#channel: BroadcastChannel | undefined;
	#name = '';
	#wanted = false;
	#abort: AbortController | undefined;
	#release: (() => void) | undefined;
	#wishes = new Map<string, { ms: number; at: number }>();
	#onlead: () => void;
	#onmessage: (message: TabMessage) => void;

	constructor(
		onlead: () => void,
		onmessage: (message: TabMessage) => void,
		/** `null` for a browser without Web Locks. */
		locks: Locks | null | undefined = globalThis.navigator?.locks
	) {
		this.#onlead = onlead;
		this.#onmessage = onmessage;
		this.#locks = typeof BroadcastChannel === 'undefined' ? undefined : (locks ?? undefined);
	}

	/** Whether tabs share the work; otherwise each showing tab does its own. */
	get shared() {
		return !!this.#locks;
	}

	/** Join the tabs of one account. Leaves any other. */
	join(name: string) {
		if (name === this.#name) return;
		this.leave();
		this.#name = name;
		if (!this.#locks) return;
		this.#channel = new BroadcastChannel(name);
		this.#channel.onmessage = (event) => {
			const message = event.data as TabMessage;
			if (message.t === 'pace') {
				const before = this.#wishes.get(message.id)?.ms ?? null;
				if (message.ms === null) this.#wishes.delete(message.id);
				else this.#wishes.set(message.id, { ms: message.ms, at: Date.now() });
				// A repeated wish only keeps itself alive.
				if (before === message.ms) return;
			}
			this.#onmessage(message);
		};
	}

	leave() {
		this.want(false);
		this.#channel?.close();
		this.#channel = undefined;
		this.#wishes.clear();
		this.#name = '';
	}

	/** Ask to be the reading tab (while showing), or stand down. */
	want(on: boolean) {
		if (on === this.#wanted) return;
		this.#wanted = on;
		if (!this.#locks || !this.#name) {
			this.leading = on && !!this.#name;
			if (this.leading) this.#onlead();
			return;
		}
		if (!on) {
			this.#abort?.abort();
			this.#abort = undefined;
			this.#release?.();
			this.#release = undefined;
			this.leading = false;
			return;
		}
		const abort = (this.#abort = new AbortController());
		void this.#locks
			.request(this.#name, { signal: abort.signal }, () => {
				if (abort.signal.aborted) return;
				this.leading = true;
				this.#onlead();
				return new Promise<void>((resolve) => (this.#release = resolve));
			})
			.catch(() => {
				/* Stood down before its turn came. */
			});
	}

	post(message: TabMessage) {
		try {
			this.#channel?.postMessage(message);
		} catch {
			/* Something in an event could not be copied; the other tabs resync in time. */
		}
	}

	/** The pace to read at: this tab's wish or a quicker one from another showing tab. */
	pace(own: number | null) {
		return sharedPace(own, this.#wishes.values(), Date.now());
	}
}
