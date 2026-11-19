import type { AppBskyActorDefs } from '@atcute/bluesky';
import {
	interpretLabelerDefinitions,
	type InterpretedLabelMapping,
	type ModerationOptions
} from '@atcute/bluesky-moderation';
import { auth } from '../atproto.js';
import { clearChat } from '../chat.js';
import { clearPublications } from './publications.svelte.js';
import { BSKY_LABELER, get, post, setHandler, setLabelers, settleAuth } from '../api.js';
import { dropPagers } from './pager.svelte.js';
import { wipeLibrary } from './library.svelte.js';
import { hydrate, persist, persisted, wipe } from './persist.js';
import { dropQueries, restoreQueries } from './query.svelte.js';
import { clearShadows } from './shadow.svelte.js';
import { parsePrefs, type Prefs, type RawPref } from './prefs.js';
import { toast } from './toast.svelte.js';

/** Where the OAuth library records the signed-in account. */
const CURRENT_LOGIN = 'atproto-current-login';

const authErrors: Record<string, string> = {
	denied: 'Sign-in was cancelled',
	failed: 'Sign-in failed. Try again.',
	identity_mismatch: 'Signed in with a different account than expected',
	reduced_grant: 'Some permissions were not granted',
	stale_upgrade: 'Sign-in expired. Try again.',
	permissions_missing: 'Some permissions were not granted'
};

class Session {
	/** False until the stored login has been checked. */
	ready = $state(false);
	/** Whether the account's own preferences (not the defaults) are in `prefs`. */
	prefsReady = $state(false);
	did = $state<string | null>(null);
	profile = $state.raw<AppBskyActorDefs.ProfileViewDetailed | null>(null);
	prefs = $state.raw<Prefs>(parsePrefs([]));
	labelDefs = $state.raw<Record<string, InterpretedLabelMapping>>({});
	labelerViews = $state.raw<any[]>([]);
	unreadNotifications = $state(0);
	unreadMessages = $state(0);
	loginOpen = $state(false);
	#started = false;
	#timer: ReturnType<typeof setInterval> | undefined;

	get signedIn() {
		return this.did !== null;
	}
	/** Stable until the account or moderation preferences change. */
	moderation = $derived<ModerationOptions>({
		viewerDid: (this.did ?? undefined) as any,
		prefs: this.prefs.moderation,
		labelDefs: this.labelDefs as any
	});

	start() {
		if (this.#started) return;
		this.#started = true;
		// Render from the last session's cache right away; the login itself is restored in
		// the background and requests wait for it.
		const stored = localStorage.getItem(CURRENT_LOGIN);
		const boot = this.#restore(stored);
		auth.user.subscribe((user) => {
			if (user.isInitializing) return;
			void boot.then(() => this.#authenticated(user));
		});
		void auth.init().catch(() => {
			settleAuth();
			this.ready = true;
		});
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'visible') void this.pollUnread();
		});
	}

	/** Show an account from its cached state. `did` is null for signed-out browsing. */
	async #restore(did: string | null) {
		await hydrate(did ?? 'anon');
		restoreQueries();
		this.did = did;
		this.profile = (did && (persisted('session:profile')?.data as typeof this.profile)) || null;
		const prefs = did ? (persisted('session:prefs')?.data as RawPref[] | undefined) : undefined;
		this.prefs = parsePrefs(prefs ?? []);
		this.prefsReady = !did || !!prefs;
		const labelers = persisted('session:labelers')?.data as any[] | undefined;
		this.labelerViews = labelers ?? [];
		this.labelDefs = labelers ? (interpretLabelerDefinitions(labelers as any) as any) : {};
		this.unreadNotifications = this.unreadMessages = 0;
		setLabelers(this.prefs.labelers);
		this.ready = true;
	}

	async #authenticated(user: {
		did: string | null;
		agent: any;
		authorizationError: string | null;
	}) {
		if (user.authorizationError) toast(authErrors[user.authorizationError] ?? 'Sign-in failed');
		setHandler(user.agent);
		const previous = this.did;
		if (user.did !== previous) {
			// The cached account is not the one that is signed in (expired login, sign-out,
			// or a switch in another tab): discard what was shown.
			dropPagers();
			dropQueries();
			clearShadows();
			clearChat();
			clearPublications();
			if (previous) {
				void wipe(previous);
				// Saved posts are private; nothing of them stays once the account has left.
				void wipeLibrary(previous);
			}
			await this.#restore(user.did);
		}
		settleAuth();
		void this.#load();
	}

	async #load() {
		clearInterval(this.#timer);
		void this.loadLabelers();
		if (!this.did) return;
		const did = this.did;
		await Promise.allSettled([this.loadProfile(), this.loadPrefs()]);
		if (did !== this.did) return;
		this.prefsReady = true;
		void this.pollUnread();
		this.#timer = setInterval(() => {
			if (document.visibilityState === 'visible') void this.pollUnread();
		}, 30_000);
	}

	async loadProfile() {
		if (!this.did) return;
		const did = this.did;
		const profile = await get('app.bsky.actor.getProfile', { actor: did });
		if (did !== this.did) return;
		this.profile = profile;
		persist('session:profile', profile);
	}

	async loadPrefs() {
		if (!this.did) return;
		const did = this.did;
		const { preferences } = await get('app.bsky.actor.getPreferences');
		if (did !== this.did) return;
		this.#setPrefs(preferences as RawPref[]);
		void this.loadLabelers();
	}

	#setPrefs(raw: RawPref[]) {
		this.prefs = parsePrefs(raw);
		this.prefsReady = true;
		setLabelers(this.prefs.labelers);
		persist('session:prefs', raw);
	}

	async loadLabelers() {
		try {
			const dids = [...new Set([BSKY_LABELER, ...this.prefs.labelers])];
			const { views } = await get('app.bsky.labeler.getServices', { dids, detailed: true });
			this.labelerViews = views;
			persist('session:labelers', views);
			this.labelDefs = interpretLabelerDefinitions(views as any) as any;
		} catch {
			/* Built-in label definitions still apply. */
		}
	}

	/** Read-modify-write against fresh server state, so concurrent clients don't clobber each other. */
	async updatePrefs(change: (raw: RawPref[]) => RawPref[]) {
		if (!this.did) return;
		const previous = this.prefs;
		// Optimistic local update first; the server copy is authoritative afterwards.
		this.prefs = parsePrefs(change(previous.raw));
		try {
			const { preferences } = await get('app.bsky.actor.getPreferences');
			const next = change(preferences as RawPref[]);
			await post('app.bsky.actor.putPreferences', { preferences: next });
			this.#setPrefs(next);
		} catch (e) {
			this.prefs = previous;
			throw e;
		}
	}

	async pollUnread() {
		if (!this.did) return;
		const did = this.did;
		const [notifications, messages] = await Promise.allSettled([
			get('app.bsky.notification.getUnreadCount'),
			get('chat.bsky.convo.getUnreadCounts')
		]);
		if (did !== this.did) return;
		if (notifications.status === 'fulfilled') this.unreadNotifications = notifications.value.count;
		if (messages.status === 'fulfilled') this.unreadMessages = messages.value.unreadAcceptedConvos;
	}

	/** Gate an action behind sign-in; opens the login dialog when signed out. */
	require(): boolean {
		if (this.did) return true;
		this.loginOpen = true;
		return false;
	}

	async signOut() {
		await auth.logout();
	}
}

export const session = new Session();
