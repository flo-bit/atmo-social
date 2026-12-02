<script lang="ts">
	import { Button, Icon } from '@atmo-dev/kit';
	import {
		Bell,
		Image,
		Keyboard,
		Languages,
		LayoutGrid,
		ListFilter,
		Palette,
		ShieldCheck
	} from '@sketchyicons/svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SettingLink from '#lib/components/SettingLink.svelte';
	import ResetSettings from '#lib/components/ResetSettings.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { session } from '#lib/state/session.svelte.js';
	import { shortcuts, theme } from '#lib/state/ui.svelte.js';
	import { displayName } from '#lib/util/format.js';
	import { profileHref } from '#lib/util/uri.js';
</script>

<PageHeader title="Settings" root />

{#if session.profile}
	<div class="flex items-center gap-3 border-b line px-4 py-4">
		<UserAvatar profile={session.profile} size={52} />
		<a href={profileHref(session.profile)} class="min-w-0 flex-1">
			<span class="block truncate font-semibold">{displayName(session.profile)}</span>
			<span class="block truncate text-sm muted">@{session.profile.handle}</span>
		</a>
		<Button variant="secondary" size="sm" onclick={() => session.signOut()}>Sign out</Button>
	</div>
{:else if !session.signedIn}
	<div class="flex items-center justify-between gap-3 border-b line px-4 py-4">
		<p class="text-sm muted">Not signed in</p>
		<Button size="sm" onclick={() => (session.loginOpen = true)}>Sign in</Button>
	</div>
{/if}

<SettingLink
	href="/settings/appearance"
	label="Appearance"
	icon={Palette}
	detail={theme.mode === 'system'
		? 'System'
		: theme.mode === 'dark'
			? theme.darkTheme === 'dim'
				? 'Dim'
				: 'Dark'
			: 'Light'}
/>
<SettingLink href="/settings/content-and-media" label="Content and media" icon={Image} />
<SettingLink href="/settings/apps" label="Apps" icon={LayoutGrid} />
{#if session.signedIn}
	<SettingLink href="/settings/notifications" label="Notifications" icon={Bell} />
	<SettingLink href="/settings/following-feed" label="Following feed" icon={ListFilter} />
	<SettingLink href="/settings/language" label="Languages" icon={Languages} />
	<SettingLink href="/moderation" label="Moderation" icon={ShieldCheck} />
{/if}

<button
	type="button"
	class="flex min-h-13 w-full cursor-pointer items-center gap-3 border-b line px-4 py-3 text-left hover:recess pointer-coarse:hidden"
	onclick={() => (shortcuts.open = true)}
>
	<Icon img={Keyboard} size={20} class="shrink-0 muted" />
	<span class="min-w-0 flex-1 text-[15px]">Keyboard shortcuts</span>
</button>

<ResetSettings />
