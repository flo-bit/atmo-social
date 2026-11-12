<script lang="ts">
	import type { AppBskyGraphDefs } from '@atcute/bluesky';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Button, Icon, IconButton, Tabs } from '@atmo-dev/kit';
	import {
		Ellipsis,
		Flag,
		List,
		Pencil,
		Pin,
		Plus,
		Share,
		Trash2,
		UserPlus
	} from '@sketchyicons/svelte';
	import { createRecord, deleteRecord, share } from '#lib/actions.js';
	import { errorMessage, get, post, resolveDid } from '#lib/api.js';
	import AddMembers from '#lib/components/AddMembers.svelte';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import ListEditor from '#lib/components/ListEditor.svelte';
	import Menu from '#lib/components/Menu.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PostFeed from '#lib/components/post/PostFeed.svelte';
	import ProfileRow from '#lib/components/ProfileRow.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import Text from '#lib/components/Text.svelte';
	import { removeFeed, savedFeed, saveFeed } from '#lib/saved-feeds.js';
	import { dropPagers, Pager, pager } from '#lib/state/pager.svelte.js';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import { openReport } from '#lib/state/ui.svelte.js';
	import { atUri, profileHref } from '#lib/util/uri.js';

	let actor = $derived(page.params.actor!);
	let rkey = $derived(page.params.rkey!);
	let uri = $derived(resolveDid(actor).then((did) => atUri(did, 'app.bsky.graph.list', rkey)));
	let info = $derived(
		query(`list:${actor}/${rkey}`, async () =>
			get('app.bsky.graph.getList', { list: await uri, limit: 1 })
		)
	);
	let list = $derived(info.data?.list);
	let mine = $derived(!!list && list.creator.did === session.did);
	let curated = $derived(list?.purpose === 'app.bsky.graph.defs#curatelist');
	let saved = $derived(list && savedFeed(list.uri));
	let tab = $state('posts');
	let editing = $state(false);
	let adding = $state(false);

	let members = $derived(
		pager(
			`list-members:${actor}/${rkey}`,
			() =>
				new Pager<AppBskyGraphDefs.ListItemView>(async (cursor) => {
					const r = await get('app.bsky.graph.getList', { list: await uri, cursor, limit: 50 });
					return { items: r.items, cursor: r.cursor };
				})
		)
	);
	let memberDids = $derived(new Set(members.items.map((item) => item.subject.did)));

	// Moderation-list subscriptions; overrides apply until the list is refetched.
	let muted = $state<boolean>();
	let blocked = $state<string | null>();
	let isMuted = $derived(muted ?? list?.viewer?.muted ?? false);
	let blockUri = $derived(blocked !== undefined ? blocked : (list?.viewer?.blocked ?? null));

	async function toggleMute() {
		if (!list || !session.require()) return;
		const next = !isMuted;
		muted = next;
		try {
			await post(next ? 'app.bsky.graph.muteActorList' : 'app.bsky.graph.unmuteActorList', {
				list: list.uri
			});
			toast(next ? 'List muted' : 'List unmuted');
		} catch (e) {
			muted = !next;
			toast(errorMessage(e));
		}
	}
	async function toggleBlock() {
		if (!list || !session.require()) return;
		const before = blockUri;
		try {
			if (before) {
				blocked = null;
				await deleteRecord(before);
				toast('List unblocked');
			} else {
				if (!confirm(`Block everyone on “${list.name}”?`)) return;
				const res = await createRecord('app.bsky.graph.listblock', {
					subject: list.uri,
					createdAt: new Date().toISOString()
				});
				blocked = res.uri;
				toast('List blocked');
			}
		} catch (e) {
			blocked = before;
			toast(errorMessage(e));
		}
	}
	async function remove() {
		if (!list || !confirm(`Delete “${list.name}”?`)) return;
		try {
			await deleteRecord(list.uri);
			if (savedFeed(list.uri)) await removeFeed(list.uri);
			dropPagers('my-lists');
			toast('List deleted');
			await goto('/lists');
		} catch (e) {
			toast(errorMessage(e));
		}
	}
	async function removeMember(item: AppBskyGraphDefs.ListItemView) {
		try {
			await deleteRecord(item.uri);
			members.update((items) => items.filter((i) => i.uri !== item.uri));
		} catch (e) {
			toast(errorMessage(e));
		}
	}
</script>

<svelte:head
	>{#if list}<title>{list.name} · Atmo Social</title>{/if}</svelte:head
>

<PageHeader title={list?.name ?? 'List'} subtitle={list ? `by @${list.creator.handle}` : undefined}>
	{#if list}
		<Menu
			label="List actions"
			items={[
				{ label: 'Share', icon: Share, onselect: () => share(page.url.pathname) },
				mine && { label: 'Edit details', icon: Pencil, onselect: () => (editing = true) },
				mine && { label: 'Add people', icon: UserPlus, onselect: () => (adding = true) },
				mine && { label: 'Delete list', icon: Trash2, destructive: true, onselect: remove },
				!mine && {
					label: 'Report list',
					icon: Flag,
					onselect: () =>
						openReport(
							{ $type: 'com.atproto.repo.strongRef', uri: list.uri, cid: list.cid },
							page.url.pathname
						)
				}
			]}
		>
			{#snippet trigger({ props })}
				<IconButton {...props} label="More"><Icon img={Ellipsis} size={18} /></IconButton>
			{/snippet}
		</Menu>
	{/if}
</PageHeader>

{#if list}
	<section class="border-b line px-4 py-4" aria-label="About this list">
		<div class="flex items-center gap-3">
			{#if list.avatar}
				<img src={list.avatar} alt="" class="size-14 shrink-0 rounded-xl object-cover" />
			{:else}
				<span class="grid size-14 shrink-0 place-items-center rounded-xl recess muted">
					<Icon img={List} size={26} />
				</span>
			{/if}
			<div class="min-w-0 flex-1">
				<h2 class="truncate text-lg leading-tight font-semibold">{list.name}</h2>
				<p class="truncate text-sm muted">
					{curated ? 'List' : 'Moderation list'} by
					<a href={profileHref(list.creator)} class="hover:underline">@{list.creator.handle}</a>
				</p>
			</div>
		</div>
		{#if list.description}
			<Text
				text={list.description}
				facets={list.descriptionFacets}
				detect
				class="mt-3 text-[15px] leading-snug"
			/>
		{/if}
		{#if session.signedIn}
			<div class="mt-3 flex flex-wrap gap-2">
				{#if curated}
					<Button
						size="sm"
						variant={saved ? 'secondary' : 'primary'}
						onclick={() => (saved ? removeFeed(list.uri) : saveFeed(list.uri, 'list', true))}
					>
						<Icon img={saved ? Pin : Plus} size={15} />
						{saved ? 'Pinned' : 'Pin to home'}
					</Button>
				{:else}
					<Button size="sm" variant="secondary" onclick={toggleMute} disabled={!!blockUri}>
						{isMuted ? 'Unmute accounts' : 'Mute accounts'}
					</Button>
					<Button size="sm" variant="secondary" onclick={toggleBlock}>
						{blockUri ? 'Unblock accounts' : 'Block accounts'}
					</Button>
				{/if}
				{#if mine}
					<Button size="sm" variant="secondary" onclick={() => (adding = true)}>
						<Icon img={UserPlus} size={15} /> Add people
					</Button>
				{/if}
			</div>
		{/if}
	</section>

	{#snippet people()}
		<InfiniteList pager={members} key={(item) => item.uri} empty="Nobody on this list yet">
			{#snippet item(entry)}
				{#if mine}
					<ProfileRow profile={entry.subject} bio={false}>
						{#snippet action()}
							<Button size="sm" variant="secondary" onclick={() => removeMember(entry)}
								>Remove</Button
							>
						{/snippet}
					</ProfileRow>
				{:else}
					<ProfileRow profile={entry.subject} />
				{/if}
			{/snippet}
		</InfiniteList>
	{/snippet}

	{#if curated}
		<Tabs
			items={[
				{ value: 'posts', label: 'Posts' },
				{ value: 'people', label: 'People' }
			]}
			bind:value={tab}
			label="List sections"
			class="tabs-bar"
		>
			{#snippet children(value)}
				{#if value === tab}
					{#if value === 'posts'}
						<PostFeed
							source={{ type: 'list', uri: list.uri }}
							empty="No posts from this list yet"
						/>
					{:else}
						{@render people()}
					{/if}
				{/if}
			{/snippet}
		</Tabs>
	{:else}
		{@render people()}
	{/if}

	{#if mine}
		<ListEditor bind:open={editing} {list} onsaved={() => info.reload()} />
		<AddMembers
			bind:open={adding}
			list={list.uri}
			members={memberDids}
			onadded={() => members.refresh()}
		/>
	{/if}
{:else if info.error}
	<p class="px-6 py-14 text-center text-sm muted">{info.error}</p>
{:else}
	<Spinner />
{/if}
