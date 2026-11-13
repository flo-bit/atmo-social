<script lang="ts">
	import { Button, Checkbox, Modal, Subheading } from '@atmo-dev/kit';
	import { errorMessage, get } from '#lib/api.js';
	import type { ReplyRule } from '#lib/compose.js';
	import { setPref } from '#lib/state/prefs.js';
	import { session } from '#lib/state/session.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';

	let {
		open = $bindable(false),
		rules = $bindable<ReplyRule[] | undefined>(),
		allowQuotes = $bindable(true),
		/** Reply rules belong to the thread's first post; replies only choose quoting. */
		reply = false
	}: {
		open?: boolean;
		rules?: ReplyRule[];
		allowQuotes?: boolean;
		reply?: boolean;
	} = $props();

	type Mode = 'everyone' | 'nobody' | 'some';
	let mode = $state<Mode>('everyone');
	let picked = $state<Record<string, boolean>>({});
	let quotes = $state(true);
	let lists = $state.raw<{ uri: string; name: string }[]>([]);
	let saving = $state(false);

	let wasOpen = false;
	$effect(() => {
		if (open && !wasOpen) {
			mode = !rules ? 'everyone' : rules.length ? 'some' : 'nobody';
			picked = Object.fromEntries(
				(rules ?? []).map((r) => [r.type === 'list' ? r.list : r.type, true])
			);
			quotes = allowQuotes;
			if (!reply && !lists.length && session.did)
				void get('app.bsky.graph.getLists', { actor: session.did, limit: 100 })
					.then((r) => {
						lists = r.lists
							.filter((l) => l.purpose === 'app.bsky.graph.defs#curatelist')
							.map((l) => ({ uri: l.uri, name: l.name }));
					})
					.catch(() => {});
		}
		wasOpen = open;
	});

	const groups = [
		{ id: 'mention', label: 'People you mention' },
		{ id: 'follower', label: 'Your followers' },
		{ id: 'following', label: 'People you follow' }
	] as const;

	function result(): ReplyRule[] | undefined {
		if (mode === 'everyone') return undefined;
		if (mode === 'nobody') return [];
		const chosen: ReplyRule[] = [
			...groups.filter((g) => picked[g.id]).map((g) => ({ type: g.id })),
			...lists.filter((l) => picked[l.uri]).map((l) => ({ type: 'list' as const, list: l.uri }))
		];
		// "Some people" with nothing chosen would silently mean nobody.
		return chosen.slice(0, 5);
	}

	function apply() {
		if (!reply) rules = result();
		allowQuotes = quotes;
		open = false;
	}
	async function saveDefault() {
		saving = true;
		const next = result();
		try {
			await session.updatePrefs((raw) =>
				setPref(raw, 'postInteractionSettingsPref', {
					threadgateAllowRules: next?.map((r) =>
						r.type === 'list'
							? { $type: 'app.bsky.feed.threadgate#listRule', list: r.list }
							: { $type: `app.bsky.feed.threadgate#${r.type}Rule` }
					),
					postgateEmbeddingRules: quotes
						? undefined
						: [{ $type: 'app.bsky.feed.postgate#disableRule' }]
				})
			);
			toast('Saved as default');
			apply();
		} catch (e) {
			toast(errorMessage(e));
		} finally {
			saving = false;
		}
	}

	const option =
		'flex cursor-pointer items-center gap-3 rounded-ui border px-3.5 py-3 text-sm line has-checked:border-accent-500 has-checked:recess';
</script>

<Modal bind:open title="Post interactions" class="max-w-md">
	<div class="grid gap-6">
		{#if !reply}
			<section>
				<Subheading>Who can reply</Subheading>
				<div class="mt-2.5 grid gap-2" role="radiogroup" aria-label="Who can reply">
					{#each [['everyone', 'Anyone'], ['some', 'Some people'], ['nobody', 'Nobody']] as [value, label] (value)}
						<label class={option}>
							<input
								type="radio"
								name="reply-mode"
								{value}
								bind:group={mode}
								class="accent-accent-500"
							/>
							{label}
						</label>
					{/each}
				</div>
				{#if mode === 'some'}
					<div class="mt-3 grid gap-1 pl-1">
						{#each groups as group (group.id)}
							<label class="flex cursor-pointer items-center gap-3 py-1.5 text-sm">
								<Checkbox
									checked={!!picked[group.id]}
									onchange={(e) => (picked[group.id] = e.currentTarget.checked)}
								/>{group.label}
							</label>
						{/each}
						{#each lists as list (list.uri)}
							<label class="flex cursor-pointer items-center gap-3 py-1.5 text-sm">
								<Checkbox
									checked={!!picked[list.uri]}
									onchange={(e) => (picked[list.uri] = e.currentTarget.checked)}
								/>
								<span class="min-w-0 truncate">People on “{list.name}”</span>
							</label>
						{/each}
					</div>
				{/if}
			</section>
		{/if}
		<label class="flex cursor-pointer items-center justify-between gap-3 text-sm">
			<span>Allow quote posts</span>
			<Checkbox bind:checked={quotes} />
		</label>
		<div class="flex items-center justify-between gap-2">
			{#if !reply}
				<Button variant="ghost" size="sm" loading={saving} onclick={saveDefault}>
					Save as default
				</Button>
			{:else}<span></span>{/if}
			<Button onclick={apply}>Done</Button>
		</div>
	</div>
</Modal>
