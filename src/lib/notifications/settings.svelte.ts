import { errorMessage, get, post } from '../api.js';
import { putRecord } from '../actions.js';
import { session } from '../state/session.svelte.js';
import { toast } from '../state/toast.svelte.js';
import { change, type Name, type Preferences } from './preferences.js';

/** Who may get alerts for the account's posts. No record means followers. */
export type Allowed = 'followers' | 'mutuals' | 'none';
const DECLARATION = 'app.bsky.notification.declaration';

/** The account's notification settings, as the service has them. */
class Settings {
	preferences = $state.raw<Preferences | null>(null);
	allowed = $state<Allowed | null>(null);
	error = $state<string | null>(null);
	#did: string | null = null;

	/** Load for the signed-in account; what is shown stays while it refreshes. */
	async load() {
		const did = session.did;
		if (did !== this.#did) {
			this.preferences = null;
			this.allowed = null;
			this.#did = did;
		}
		if (!did) return;
		this.error = null;
		const [preferences, declaration] = await Promise.allSettled([
			get('app.bsky.notification.getPreferences'),
			get('com.atproto.repo.getRecord', { repo: did, collection: DECLARATION, rkey: 'self' })
		]);
		if (did !== session.did) return;
		if (preferences.status === 'fulfilled') this.preferences = preferences.value.preferences;
		else this.error = errorMessage(preferences.reason);
		this.allowed =
			declaration.status === 'fulfilled'
				? (((declaration.value.value as { allowSubscriptions?: string }).allowSubscriptions ??
						'followers') as Allowed)
				: 'followers';
	}

	/** Change the preferences a row stands for. Shown at once, taken back if saving fails. */
	async set(names: readonly Name[], patch: Parameters<typeof change>[2]) {
		const before = this.preferences;
		if (!before) return;
		const update = change(before, names, patch);
		this.preferences = { ...before, ...update } as Preferences;
		try {
			await post('app.bsky.notification.putPreferencesV2', update);
		} catch (e) {
			// Only what this change touched goes back; another may have been saved meanwhile.
			const now = this.preferences;
			if (now)
				this.preferences = {
					...now,
					...Object.fromEntries(names.map((name) => [name, before[name]]))
				} as Preferences;
			toast(errorMessage(e));
		}
	}

	async allow(value: Allowed) {
		const before = this.allowed;
		this.allowed = value;
		try {
			await putRecord(DECLARATION, 'self', { allowSubscriptions: value });
		} catch (e) {
			this.allowed = before;
			toast(errorMessage(e));
		}
	}
}

export const notificationSettings = new Settings();
