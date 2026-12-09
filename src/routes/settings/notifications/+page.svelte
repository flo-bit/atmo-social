<script lang="ts">
	import { Button, Checkbox, Select } from '@atmo-dev/kit';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SettingLink from '#lib/components/SettingLink.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { filterable, ROWS, type Preference } from '#lib/notifications/preferences.js';
	import {
		notificationSettings as settings,
		type Allowed
	} from '#lib/notifications/settings.svelte.js';
	import { session } from '#lib/state/session.svelte.js';

	$effect(() => {
		if (session.signedIn) void settings.load();
	});
</script>

<PageHeader title="Notifications" />

{#if !session.signedIn}
	<SignedOut text="Sign in to change notification settings" />
{:else}
	{#if settings.preferences}
		{@const preferences = settings.preferences}
		<div role="table" aria-label="Notify me of">
			<div role="row" class="flex items-end gap-3 border-b line px-4 pt-3 pb-2 text-xs muted">
				<span role="columnheader" class="min-w-0 flex-1">Notify me of</span>
				<span role="columnheader" class="w-28">From</span>
				<span role="columnheader" class="w-10 text-center">In app</span>
				<span role="columnheader" class="w-10 text-center">Push</span>
			</div>
			{#each ROWS as row (row.label)}
				{@const preference = preferences[row.names[0]] as Preference | undefined}
				<!-- A kind the service does not report has nothing to set. -->
				{#if preference}
					<div role="row" class="flex min-h-13 items-center gap-3 border-b line px-4 py-2">
						<span role="rowheader" class="min-w-0 flex-1 text-[15px] leading-snug">
							{row.label}
						</span>
						<span role="cell" class="w-28">
							{#if filterable(preference)}
								<Select
									value={preference.include === 'follows' ? 'follows' : 'all'}
									disabled={!preference.list && !preference.push}
									aria-label="{row.label} from"
									class="min-h-9 py-1.5 pr-8 pl-2.5 text-sm"
									onchange={(e) =>
										settings.set(row.names, {
											include: e.currentTarget.value as 'all' | 'follows'
										})}
								>
									<option value="all">Everyone</option>
									<option value="follows">Following</option>
								</Select>
							{/if}
						</span>
						<span role="cell" class="flex w-10 justify-center">
							<Checkbox
								checked={preference.list}
								aria-label="{row.label} in app"
								onchange={(e) => settings.set(row.names, { list: e.currentTarget.checked })}
							/>
						</span>
						<span role="cell" class="flex w-10 justify-center">
							<Checkbox
								checked={preference.push}
								aria-label="{row.label} as push"
								onchange={(e) => settings.set(row.names, { push: e.currentTarget.checked })}
							/>
						</span>
					</div>
				{/if}
			{/each}
		</div>
		<p class="border-b line px-4 py-3 text-sm leading-snug muted">
			atmo.social sends no push notifications. Push applies to other apps you use with this account.
		</p>
	{:else if settings.error}
		<div class="flex flex-col items-center gap-3 border-b line px-6 py-10 text-center">
			<p class="text-sm muted">{settings.error}</p>
			<Button variant="secondary" size="sm" onclick={() => settings.load()}>Try again</Button>
		</div>
	{:else}
		<Spinner />
	{/if}

	<SettingLink href="/settings/notifications/post-alerts" label="Accounts with post alerts" />
	<label class="flex min-h-13 items-center gap-3 border-b line px-4 py-2">
		<span class="min-w-0 flex-1 text-[15px] leading-snug">
			Who can get alerts for my posts
			{#if settings.allowedError}
				<span class="block text-sm muted">Could not be loaded</span>
			{/if}
		</span>
		<!-- Until it has been read there is no value to show, and none to change. -->
		<Select
			value={settings.allowed ?? ''}
			disabled={settings.allowed === null}
			wrapperClass="w-auto"
			class="min-h-9 py-1.5 pr-8 pl-2.5 text-sm"
			onchange={(e) => settings.allow(e.currentTarget.value as Allowed)}
		>
			{#if settings.allowed === null}<option value=""></option>{/if}
			<option value="followers">Followers</option>
			<option value="mutuals">Mutuals</option>
			<option value="none">No one</option>
		</Select>
	</label>
{/if}
