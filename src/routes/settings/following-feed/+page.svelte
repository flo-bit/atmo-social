<script lang="ts">
	import { errorMessage } from '#lib/api.js';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SettingToggle from '#lib/components/SettingToggle.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import { setPref, type FeedViewPrefs, type RawPref } from '#lib/state/prefs.js';
	import { session } from '#lib/state/session.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';

	let prefs = $derived(session.prefs.feedView);

	async function set(patch: Partial<FeedViewPrefs>) {
		try {
			await session.updatePrefs((raw) => {
				const home = (p: RawPref) => p.feed === 'home';
				const current = raw.find((p) => p.$type === 'app.bsky.actor.defs#feedViewPref' && home(p));
				return setPref(raw, 'feedViewPref', { ...current, feed: 'home', ...patch }, home);
			});
		} catch (e) {
			toast(errorMessage(e));
		}
	}
</script>

<svelte:head><title>Following feed · Atmo Social</title></svelte:head>

<PageHeader title="Following feed" />

{#if session.signedIn}
	<SettingToggle
		label="Show replies"
		checked={!prefs.hideReplies}
		onchange={(on) => set({ hideReplies: !on })}
	/>
	<SettingToggle
		label="Only replies between people you follow"
		checked={prefs.hideRepliesByUnfollowed}
		disabled={prefs.hideReplies}
		onchange={(on) => set({ hideRepliesByUnfollowed: on })}
	/>
	<SettingToggle
		label="Show reposts"
		checked={!prefs.hideReposts}
		onchange={(on) => set({ hideReposts: !on })}
	/>
	<SettingToggle
		label="Show quote posts"
		checked={!prefs.hideQuotePosts}
		onchange={(on) => set({ hideQuotePosts: !on })}
	/>
{:else}
	<SignedOut text="Sign in to change feed settings" />
{/if}
