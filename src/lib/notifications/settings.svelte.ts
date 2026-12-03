import { ApiError, errorMessage, get, post } from '../api.js';
import { putRecord } from '../actions.js';
import { session } from '../state/session.svelte.js';
import { toast } from '../state/toast.svelte.js';
import { change, type Name, type Preferences } from './preferences.js';

/** Who may get alerts for the account's posts. No record means followers. */
export type Allowed = 'followers' | 'mutuals' | 'none';
const DECLARATION = 'app.bsky.notification.declaration';
type Patch = Parameters<typeof change>[2];
type Pending = { names: readonly Name[]; patch: Patch };

/** What the screen shows: the service's last known state with the changes not yet saved. */
export function withPending(server: Preferences, pending: readonly Pending[]): Preferences {
	return pending.reduce(
		(shown, { names, patch }) => ({ ...shown, ...change(shown, names, patch) }) as Preferences,
		server
	);
}

/** The account's notification settings, as the service has them. */
class Settings {
	/** The service's state as last read or as it last answered a change. */
	#server = $state.raw<Preferences | null>(null);
	/** Changes made on screen and not yet answered, oldest first. */
	#pending = $state.raw<readonly Pending[]>([]);
	/** Changes are sent one at a time, so each is made on the answer to the one before. */
	#queue: Promise<unknown> = Promise.resolve();
	preferences = $derived(this.#server && withPending(this.#server, this.#pending));
	/** Null until it has been read; it cannot be changed before that. */
	allowed = $state<Allowed | null>(null);
	#allowedSaved: Allowed | null = null;
	error = $state<string | null>(null);
	/** Why who may get alerts could not be read. */
	allowedError = $state<string | null>(null);
	#did: string | null = null;

	/** Load for the signed-in account; what is shown stays while it refreshes. */
	async load() {
		const did = session.did;
		if (did !== this.#did) {
			this.#server = null;
			this.#pending = [];
			this.allowed = this.#allowedSaved = null;
			this.#did = did;
		}
		if (!did) return;
		this.error = this.allowedError = null;
		const [preferences, declaration] = await Promise.allSettled([
			get('app.bsky.notification.getPreferences'),
			get('com.atproto.repo.getRecord', { repo: did, collection: DECLARATION, rkey: 'self' })
		]);
		if (did !== session.did) return;
		if (preferences.status === 'fulfilled') this.#server = preferences.value.preferences;
		else this.error = errorMessage(preferences.reason);
		if (declaration.status === 'fulfilled') {
			const value = declaration.value.value as { allowSubscriptions?: string };
			this.#allowedSaved = (value.allowSubscriptions ?? 'followers') as Allowed;
		} else if ((declaration.reason as ApiError | undefined)?.error === 'RecordNotFound') {
			// No record is the default. Any other failure says nothing about what is set.
			this.#allowedSaved = 'followers';
		} else {
			// A value read earlier may be out of date by now: it is not shown as set, and
			// cannot be changed, until the record has been read again.
			this.allowedError = errorMessage(declaration.reason);
			this.allowed = this.#allowedSaved = null;
			return;
		}
		this.allowed = this.#allowedSaved;
	}

	/**
	 * Change the preferences a row stands for. Shown at once. Sent after the changes before
	 * it have been answered, and made on the service's state as of then: a change that failed
	 * is neither on screen nor inside a later request.
	 */
	set(names: readonly Name[], patch: Patch): Promise<void> {
		if (!this.#server) return Promise.resolve();
		const did = this.#did;
		const entry: Pending = { names, patch };
		this.#pending = [...this.#pending, entry];
		const run = async () => {
			const server = this.#server;
			if (!server || did !== this.#did) return;
			const update = change(server, names, patch);
			let failure: unknown;
			let saved: Preferences | undefined;
			try {
				const answer = await post('app.bsky.notification.putPreferencesV2', update);
				saved = (answer as { preferences?: Preferences } | undefined)?.preferences;
			} catch (e) {
				failure = e ?? new Error('Something went wrong');
			}
			if (did !== this.#did) return;
			// The answer and the change it answers leave the screen together.
			if (!failure) this.#server = { ...server, ...update, ...saved } as Preferences;
			this.#pending = this.#pending.filter((other) => other !== entry);
			if (failure) toast(errorMessage(failure));
		};
		const done = this.#queue.then(run, run);
		this.#queue = done;
		return done;
	}

	allow(value: Allowed): Promise<void> {
		// Nothing is written over a setting that could not be read.
		if (this.allowed === null) return Promise.resolve();
		const did = this.#did;
		this.allowed = value;
		const run = async () => {
			if (did !== this.#did) return;
			try {
				await putRecord(DECLARATION, 'self', { allowSubscriptions: value });
				if (did === this.#did) this.#allowedSaved = value;
			} catch (e) {
				if (did !== this.#did) return;
				// Back to what the account has, unless a later choice is still on its way.
				if (this.allowed === value) this.allowed = this.#allowedSaved;
				toast(errorMessage(e));
			}
		};
		const done = this.#queue.then(run, run);
		this.#queue = done;
		return done;
	}
}

export const notificationSettings = new Settings();
