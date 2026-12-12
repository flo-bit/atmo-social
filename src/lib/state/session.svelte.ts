import type { AppBskyActorDefs } from '@atcute/bluesky';
import {
	interpretLabelerDefinitions,
	type InterpretedLabelMapping,
	type ModerationOptions
} from '@atcute/bluesky-moderation';
import { goto } from '$app/navigation';
import { AccountSwitchError } from '@svelte-atproto/oauth/browser';
import { auth } from '../atproto.js';
import { chat, clearChat, hasUnsentMessages, startChat } from '../chat.js';
import { clearPublications, publications } from './publications.svelte.js';
import { BSKY_LABELER, get, post, setHandler, setLabelers, settleAuth } from '../api.js';
import { dropPagers } from './pager.svelte.js';
import { stopLibrary, wipeLibrary } from './library.svelte.js';
import { hydrate, persist, persisted, wipe } from './persist.js';
import { accountChanged } from './account-change.js';
import { dropQueries, restoreQueries } from './query.svelte.js';
import { clearShadows } from './shadow.svelte.js';
import { parsePrefs, type Prefs, type RawPref } from './prefs.js';
import { toast } from './toast.svelte.js';

/** Where the OAuth library records the signed-in account. */
const CURRENT_LOGIN = 'atproto-current-login';

/** What to show for signed-in accounts that are not the active one. Display only. */
const KNOWN_ACCOUNTS = 'atmo-social:accounts';
export type Account = { did: string; name?: string; handle?: string; avatar?: string };
type Known = Record<string, Omit<Account, 'did'>>;
function readKnown(): Known {
	try {
		return JSON.parse(localStorage.getItem(KNOWN_ACCOUNTS) ?? '{}') ?? {};
	} catch {
		return {};
	}
}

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
	/** Initial preference load settled, possibly using defaults after an error. */
	prefsReady = $state(false);
	/** A non-persisted identity for actor snapshots read with this login's confirmed
	 * subscriptions. Undefined while refreshing, null on failure. Cached preferences
	 * remain available for screens that don't require a fresh authorization. */
	moderationContext = $state<string | null>();
	#policyRequest = 0;
	did = $state<string | null>(null);
	generation = $state(0);
	profile = $state.raw<AppBskyActorDefs.ProfileViewDetailed | null>(null);
	prefs = $state.raw<Prefs>(parsePrefs([]));
	labelDefs = $state.raw<Record<string, InterpretedLabelMapping>>({});
	labelerViews = $state.raw<any[]>([]);
	unreadNotifications = $state(0);
	loginOpen = $state(false);
	/** Other accounts signed in on this device. */
	accounts = $state.raw<Account[]>([]);
	#retained: string[] = [];
	#looked = new Set<string>();
	#settled = false;
	#started = false;
	#timer: ReturnType<typeof setInterval> | undefined;

	/** Chats with something unread. The chat store's count: there is no second one. */
	get unreadMessages() {
		return chat.unread;
	}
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
		auth.accounts.subscribe((accounts) => {
			const before = this.#retained;
			this.#retained = accounts.map((account) => account.did);
			// An account signed out, here or in another tab, leaves nothing behind. The one
			// on screen is cleared when the app moves off it.
			const gone = before.filter((did) => !this.#retained.includes(did));
			for (const did of gone)
				if (did !== this.did) {
					void wipe(did);
					void wipeLibrary(did);
				}
			if (gone.length) this.#forget();
			this.#listAccounts();
		});
		// Another tab may have learned an account's name.
		addEventListener('storage', (event) => {
			if (event.key === KNOWN_ACCOUNTS) this.#listAccounts();
		});
		// One account change at a time, in order: a second switch must not overtake the first.
		let queue = boot;
		auth.user.subscribe((user) => {
			if (user.isInitializing) return;
			// OAuth rotates the login marker on authorization, not on token refresh.
			// Capture it before queuing so an older event cannot adopt the next login.
			const key = `svelte-atproto:session:${auth.metadata.client_id}:${user.did}`;
			const marker = user.did ? localStorage.getItem(key) : null;
			queue = queue
				.then(() =>
					this.#authenticated(
						user,
						marker,
						() =>
							localStorage.getItem(CURRENT_LOGIN) === user.did &&
							localStorage.getItem(key) === marker
					)
				)
				.catch(() => {});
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
		this.unreadNotifications = 0;
		setLabelers(this.prefs.labelers);
		this.ready = true;
	}

	async #authenticated(
		user: {
			did: string | null;
			agent: any;
			authorizationError: string | null;
		},
		marker: string | null,
		current: () => boolean
	) {
		if (user.authorizationError) toast(authErrors[user.authorizationError] ?? 'Sign-in failed');
		// Nobody is active (an expired login, or a sign-out elsewhere) but another account
		// is still signed in: continue as that one instead of showing the signed-out app.
		if (!user.did && (await this.#fallback())) return;
		// Legacy sessions lack a marker: conservatively replace adapters for a new agent.
		if (setHandler(user.agent, user.did, marker ?? user.agent, current)) {
			accountChanged();
			this.generation++;
		}
		const previous = this.did;
		if (user.did !== previous) {
			this.#policyRequest++;
			this.moderationContext = undefined;
			// The account on screen is not the one that is signed in (a switch, here or in
			// another tab, a sign-out or an expired login): discard what was shown.
			// Before anything else: it reads saved posts as whoever is signed in.
			stopLibrary();
			dropPagers();
			dropQueries();
			clearShadows();
			clearChat();
			clearPublications();
			accountChanged();
			// A signed-in account keeps its cache and its searchable posts for when it is
			// switched back to; one that has left keeps nothing, least of all its saved posts.
			if (previous && !this.#retained.includes(previous)) {
				void wipe(previous);
				void wipeLibrary(previous);
			}
			await this.#restore(user.did);
			// The route may belong to the previous account, such as one of its conversations.
			// Not at startup, where a returning sign-in chooses its own destination.
			if (this.#settled && previous && user.did) void goto('/');
		}
		this.#settled = true;
		settleAuth();
		this.#listAccounts();
		void this.#load();
	}

	#listAccounts() {
		const known = readKnown();
		const others = this.#retained.filter((did) => did !== this.did);
		this.accounts = others.map((did) => ({ did, ...known[did] }));
		const unknown = others.filter((did) => !known[did] && !this.#looked.has(did));
		if (!unknown.length) return;
		for (const did of unknown) this.#looked.add(did);
		void get('app.bsky.actor.getProfiles', { actors: unknown.slice(0, 25) })
			.then(({ profiles }) => profiles.forEach((profile) => this.#remember(profile)))
			.catch(() => {
				/* Listed by identifier until the profile can be read. */
			});
	}

	#remember(profile: { did: string; handle: string; displayName?: string; avatar?: string }) {
		const known = readKnown();
		const entry = { name: profile.displayName, handle: profile.handle, avatar: profile.avatar };
		if (JSON.stringify(known[profile.did]) !== JSON.stringify(entry)) {
			known[profile.did] = entry;
			localStorage.setItem(KNOWN_ACCOUNTS, JSON.stringify(known));
		}
		this.#listAccounts();
	}

	/** Drop the remembered details of accounts that are no longer signed in. */
	#forget() {
		const known = readKnown();
		const gone = Object.keys(known).filter((did) => !this.#retained.includes(did));
		if (!gone.length) return;
		for (const did of gone) delete known[did];
		localStorage.setItem(KNOWN_ACCOUNTS, JSON.stringify(known));
	}

	/** Make another signed-in account active. False when none of them can be used. */
	async #fallback(except?: string): Promise<boolean> {
		for (const did of this.#retained) {
			if (did === except) continue;
			try {
				await auth.switchAccount(did);
				return true;
			} catch (e) {
				// An account that needs signing in again is skipped; a network failure ends the search.
				if (!(e instanceof AccountSwitchError) || e.reason !== 'reauthorization_required')
					return false;
			}
		}
		return false;
	}

	#busy() {
		if (!hasUnsentMessages() && !publications.items.some((entry) => entry.status === 'sending'))
			return false;
		toast('Wait until everything has been sent');
		return true;
	}

	async switchTo(did: string) {
		if (did === this.did || this.#busy()) return;
		try {
			await auth.switchAccount(did);
		} catch (e) {
			if (e instanceof AccountSwitchError && e.reason === 'reauthorization_required') {
				toast('Sign in again to use this account');
				await auth.login(did, { returnTo: '/' }).catch(() => toast('Sign-in failed. Try again.'));
			} else toast('Could not switch accounts. Try again.');
		}
	}

	async #load() {
		clearInterval(this.#timer);
		if (!this.did) {
			void this.loadPrefs();
			return;
		}
		const did = this.did;
		await Promise.allSettled([this.loadProfile(), this.loadPrefs()]);
		if (did !== this.did) return;
		this.prefsReady = true;
		// Chats follow their own event log, which also keeps `unreadMessages`.
		startChat();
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
		this.#remember(profile);
	}

	async loadPrefs() {
		const request = ++this.#policyRequest;
		this.moderationContext = undefined;
		if (this.did) {
			try {
				const { preferences } = await get('app.bsky.actor.getPreferences');
				if (request !== this.#policyRequest) return;
				this.#setPrefs(preferences as RawPref[]);
			} catch (error) {
				if (request === this.#policyRequest) {
					this.moderationContext = null;
					// Other screens still need definitions for cached or default preferences.
					void this.#loadLabelers(request, false);
				}
				throw error;
			}
		}
		void this.#loadLabelers(request);
	}

	#setPrefs(raw: RawPref[]) {
		this.prefs = parsePrefs(raw);
		this.prefsReady = true;
		setLabelers(this.prefs.labelers);
		persist('session:prefs', raw);
	}

	async #loadLabelers(request: number, confirmed = true) {
		try {
			const dids = [...new Set([BSKY_LABELER, ...this.prefs.labelers])];
			const { views } = await get('app.bsky.labeler.getServices', { dids, detailed: true });
			if (request !== this.#policyRequest) return;
			this.labelerViews = views;
			persist('session:labelers', views);
			this.labelDefs = interpretLabelerDefinitions(views as any) as any;
			if (confirmed) this.moderationContext = crypto.randomUUID();
		} catch {
			if (request === this.#policyRequest) this.moderationContext = null;
			return;
		}
	}

	/** Read-modify-write against fresh server state, so concurrent clients don't clobber each other. */
	async updatePrefs(change: (raw: RawPref[]) => RawPref[]) {
		if (!this.did) return;
		const previous = this.prefs;
		// Optimistic local update first; the server copy is authoritative afterwards.
		this.prefs = parsePrefs(change(previous.raw));
		const changingLabelers = this.prefs.labelers.join() !== previous.labelers.join();
		if (changingLabelers) {
			this.#policyRequest++;
			this.moderationContext = undefined;
		}
		try {
			const { preferences } = await get('app.bsky.actor.getPreferences');
			const next = change(preferences as RawPref[]);
			await post('app.bsky.actor.putPreferences', { preferences: next });
			this.#setPrefs(next);
			if (changingLabelers || this.prefs.labelers.join() !== previous.labelers.join()) {
				this.moderationContext = undefined;
				void this.#loadLabelers(++this.#policyRequest);
			}
		} catch (e) {
			this.prefs = previous;
			if (changingLabelers) void this.loadPrefs().catch(() => {});
			throw e;
		}
	}

	async pollUnread() {
		if (!this.did) return;
		const did = this.did;
		const notifications = await get('app.bsky.notification.getUnreadCount').catch(() => null);
		if (did !== this.did || !notifications) return;
		this.unreadNotifications = notifications.count;
	}

	/** Gate an action behind sign-in; opens the login dialog when signed out. */
	require(): boolean {
		if (this.did) return true;
		this.loginOpen = true;
		return false;
	}

	/** Sign out the active account and continue as another signed-in one, if there is one. */
	async signOut() {
		const did = this.did;
		if (!did || this.#busy()) return;
		// Switching first avoids passing through the signed-out app.
		await this.#fallback(did);
		// By identifier: the account on screen, whatever another tab has selected meanwhile.
		await auth.logout({ did });
	}
}

export const session = new Session();
