import type { AppBskyActorDefs } from '@atcute/bluesky';
import {
	interpretLabelerDefinitions,
	type InterpretedLabelMapping,
	type ModerationOptions
} from '@atcute/bluesky-moderation';
import { auth } from '../atproto.js';
import { BSKY_LABELER, get, post, setHandler, setLabelers } from '../api.js';
import { dropPagers } from './pager.svelte.js';
import { dropQueries } from './query.svelte.js';
import { clearShadows } from './shadow.svelte.js';
import { parsePrefs, type Prefs, type RawPref } from './prefs.js';
import { toast } from './toast.svelte.js';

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
	get moderation(): ModerationOptions {
		return {
			viewerDid: (this.did ?? undefined) as any,
			prefs: this.prefs.moderation,
			labelDefs: this.labelDefs as any
		};
	}

	start() {
		if (this.#started) return;
		this.#started = true;
		auth.user.subscribe((user) => {
			if (user.isInitializing) return;
			if (user.authorizationError) toast(authErrors[user.authorizationError] ?? 'Sign-in failed');
			const changed = user.did !== this.did || !this.ready;
			setHandler(user.agent);
			if (changed) {
				dropPagers();
				dropQueries();
				clearShadows();
				this.did = user.did;
				this.profile = null;
				this.prefs = parsePrefs([]);
				this.unreadNotifications = this.unreadMessages = 0;
				setLabelers([]);
				this.ready = true;
				void this.#load();
			}
		});
		void auth.init().catch(() => (this.ready = true));
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'visible') void this.pollUnread();
		});
	}

	async #load() {
		clearInterval(this.#timer);
		void this.loadLabelers();
		if (!this.did) return;
		const did = this.did;
		await Promise.allSettled([this.loadProfile(), this.loadPrefs()]);
		if (did !== this.did) return;
		void this.pollUnread();
		this.#timer = setInterval(() => {
			if (document.visibilityState === 'visible') void this.pollUnread();
		}, 30_000);
	}

	async loadProfile() {
		if (!this.did) return;
		const did = this.did;
		const profile = await get('app.bsky.actor.getProfile', { actor: did });
		if (did === this.did) this.profile = profile;
	}

	async loadPrefs() {
		if (!this.did) return;
		const did = this.did;
		const { preferences } = await get('app.bsky.actor.getPreferences');
		if (did !== this.did) return;
		this.prefs = parsePrefs(preferences as RawPref[]);
		setLabelers(this.prefs.labelers);
		void this.loadLabelers();
	}

	async loadLabelers() {
		try {
			const dids = [...new Set([BSKY_LABELER, ...this.prefs.labelers])];
			const { views } = await get('app.bsky.labeler.getServices', { dids, detailed: true });
			this.labelerViews = views;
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
			this.prefs = parsePrefs(next);
			setLabelers(this.prefs.labelers);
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
