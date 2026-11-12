<script lang="ts">
	import type { AppBskyActorDefs } from '@atcute/bluesky';
	import { Avatar, Button, Input, Label, Modal, Textarea } from '@atmo-dev/kit';
	import { putRecord } from '#lib/actions.js';
	import { errorMessage, get } from '#lib/api.js';
	import { prepareImage, uploadBlob } from '#lib/compose.js';
	import { session } from '#lib/state/session.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';

	let {
		open = $bindable(false),
		profile,
		onsaved
	}: {
		open?: boolean;
		profile: AppBskyActorDefs.ProfileViewDetailed;
		onsaved?: () => void;
	} = $props();

	let displayName = $state('');
	let description = $state('');
	let avatar = $state<{ file: File; url: string }>();
	let banner = $state<{ file: File; url: string }>();
	let busy = $state(false);
	let error = $state('');
	let avatarInput = $state<HTMLInputElement>();
	let bannerInput = $state<HTMLInputElement>();

	let wasOpen = false;
	$effect(() => {
		if (open && !wasOpen) {
			displayName = profile.displayName ?? '';
			description = profile.description ?? '';
			avatar = banner = undefined;
			error = '';
		}
		wasOpen = open;
	});

	const pick = (event: Event & { currentTarget: HTMLInputElement }) => {
		const file = event.currentTarget.files?.[0];
		event.currentTarget.value = '';
		return file ? { file, url: URL.createObjectURL(file) } : undefined;
	};

	async function save() {
		busy = true;
		error = '';
		try {
			// Edit the existing record so fields this form does not know about survive.
			let existing: Record<string, unknown> = {};
			let cid: string | undefined;
			try {
				const res = await get('com.atproto.repo.getRecord', {
					repo: session.did,
					collection: 'app.bsky.actor.profile',
					rkey: 'self'
				});
				existing = res.value as Record<string, unknown>;
				cid = res.cid;
			} catch {
				/* No profile record yet. */
			}
			const record: Record<string, unknown> = {
				...existing,
				displayName: displayName.trim(),
				description: description.trim()
			};
			if (avatar) record.avatar = await uploadBlob((await prepareImage(avatar.file)).blob);
			if (banner) record.banner = await uploadBlob((await prepareImage(banner.file)).blob);
			await putRecord('app.bsky.actor.profile', 'self', record, cid);
			open = false;
			toast('Profile updated');
			// The index catches up shortly after the write.
			setTimeout(() => {
				void session.loadProfile();
				onsaved?.();
			}, 1200);
		} catch (e) {
			error = errorMessage(e);
		} finally {
			busy = false;
		}
	}
</script>

<Modal bind:open title="Edit profile" dismissible={!busy}>
	<form
		class="grid gap-4"
		onsubmit={(e) => {
			e.preventDefault();
			void save();
		}}
	>
		<input
			bind:this={bannerInput}
			type="file"
			accept="image/*"
			hidden
			onchange={(e) => (banner = pick(e) ?? banner)}
		/>
		<input
			bind:this={avatarInput}
			type="file"
			accept="image/*"
			hidden
			onchange={(e) => (avatar = pick(e) ?? avatar)}
		/>
		<div>
			<button
				type="button"
				class="block aspect-3/1 w-full cursor-pointer overflow-hidden rounded-ui recess"
				aria-label="Change banner"
				onclick={() => bannerInput?.click()}
			>
				{#if banner?.url ?? profile.banner}
					<img src={banner?.url ?? profile.banner} alt="" class="size-full object-cover" />
				{/if}
			</button>
			<button
				type="button"
				class="relative -mt-8 ml-3 block cursor-pointer rounded-full ring-4 ring-base-50 dark:ring-base-925"
				aria-label="Change avatar"
				onclick={() => avatarInput?.click()}
			>
				<Avatar
					name={displayName || profile.handle}
					src={avatar?.url ?? profile.avatar}
					size={72}
				/>
			</button>
		</div>
		<div class="grid gap-1.5">
			<Label for="profile-name">Display name</Label>
			<Input id="profile-name" bind:value={displayName} maxlength={64} />
		</div>
		<div class="grid gap-1.5">
			<Label for="profile-bio">Bio</Label>
			<Textarea id="profile-bio" bind:value={description} maxlength={256} rows={4} />
		</div>
		{#if error}<p class="red text-sm action" role="alert">{error}</p>{/if}
		<div class="flex justify-end gap-2">
			<Button variant="ghost" onclick={() => (open = false)} disabled={busy}>Cancel</Button>
			<Button type="submit" loading={busy}>Save</Button>
		</div>
	</form>
</Modal>
