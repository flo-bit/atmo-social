<script lang="ts">
	import { Icon } from '@atmo-dev/kit';
	import { Copy, Ellipsis, Reply, SmilePlus, Trash2, Users } from '@sketchyicons/svelte';
	import { copy } from '#lib/actions.js';
	import { chat } from '#lib/chat.js';
	import { atLimit, groupReactions } from '#lib/chat/reactions.svelte.js';
	import {
		blockOf,
		blockedText,
		isMessage,
		type ChatProfile,
		type Message
	} from '#lib/chat/types.js';
	import type { MessageOutbox } from '#lib/state/message-outbox.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import { clock } from '#lib/util/format.js';
	import Menu from '../Menu.svelte';
	import QuoteCard from '../post/QuoteCard.svelte';
	import Text from '../Text.svelte';
	import UserAvatar from '../UserAvatar.svelte';
	import InviteCard from './InviteCard.svelte';
	import ReactionPicker from './ReactionPicker.svelte';

	// One message: bubble, what it answers, its reactions and its actions.
	let {
		message,
		author,
		group,
		request = false,
		profiles,
		first,
		last,
		canReact,
		name,
		outbox,
		online,
		onreply,
		ondelete,
		onwho
	}: {
		message: Message;
		author?: ChatProfile;
		/** In a group, others' messages carry a name and a picture. */
		group: boolean;
		/** Part of a message request, not accepted yet. */
		request?: boolean;
		/** Everyone known in this conversation, for the sender of a quoted message. */
		profiles?: ReadonlyMap<string, ChatProfile>;
		/** First and last of a run of messages by one sender. */
		first: boolean;
		last: boolean;
		canReact: boolean;
		name: (did: string | undefined) => string;
		outbox: MessageOutbox;
		online: boolean;
		onreply?: (message: Message) => void;
		ondelete: (message: Message) => void;
		onwho: (message: Message) => void;
	} = $props();

	let mine = $derived(message.sender?.did === session.did);
	let sent = $derived(!message.delivery && !message.id.startsWith('local:'));
	let reactions = $derived(chat.reactions.view(message));
	let groups = $derived(groupReactions(reactions, session.did));
	let full = $derived(atLimit(reactions, session.did));
	let picking = $state(false);
	let replied = $derived(message.replyTo as Message | undefined);
	// In a group, what a blocked account wrote is not shown; nor the other way round.
	let blocked = $derived(group && !mine ? blockOf(author) : undefined);
	let repliedBlocked = $derived(
		group && replied?.sender?.did !== session.did
			? blockOf(profiles?.get(replied?.sender?.did))
			: undefined
	);

	function react(value: string) {
		const refusal = chat.reactions.refusal(message, value);
		if (refusal) return toast(refusal);
		chat.reactions.toggle(message, value);
	}
	const names = (dids: string[]) =>
		dids
			.map(name)
			.sort((a, b) => Number(b === 'You') - Number(a === 'You'))
			.join(', ');

	// Press and hold a bubble to react, on touch screens.
	let hold: ReturnType<typeof setTimeout> | undefined;
	let from = { x: 0, y: 0 };
	function down(event: PointerEvent) {
		if (event.pointerType === 'mouse' || !sent || !canReact) return;
		from = { x: event.clientX, y: event.clientY };
		clearTimeout(hold);
		hold = setTimeout(() => {
			picking = true;
			navigator.vibrate?.(8);
		}, 420);
	}
	function move(event: PointerEvent) {
		if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > 10) clearTimeout(hold);
	}
	const up = () => clearTimeout(hold);
</script>

<div
	class="group flex items-end gap-2 {mine ? 'flex-row-reverse' : ''} {first ? 'mt-3' : 'mt-0.5'}"
	data-message={message.id}
>
	{#if group && !mine}
		<span class="w-7 shrink-0">
			{#if author && last}<UserAvatar profile={author} size={28} />{/if}
		</span>
	{/if}
	<div class="flex max-w-[78%] min-w-0 flex-col {mine ? 'items-end' : 'items-start'}">
		{#if group && !mine && first}
			<span class="mb-0.5 px-3.5 text-xs muted">{name(message.sender.did)}</span>
		{/if}
		{#if blocked}
			<p class="rounded-2xl border line px-3.5 py-2 text-sm muted italic">{blockedText(blocked)}</p>
		{:else}
			{#if replied}
				<div class="mb-0.5 max-w-full border-l-2 line px-2.5 py-0.5 text-[13px] leading-snug muted">
					{#if repliedBlocked}
						<span class="italic">{blockedText(repliedBlocked)}</span>
					{:else if isMessage(replied)}
						<span class="block text-xs font-medium">{name(replied.sender?.did)}</span>
						<span class="line-clamp-2 wrap-anywhere">{replied.text || 'Shared a post'}</span>
					{:else}
						<span class="italic">Message not available</span>
					{/if}
				</div>
			{/if}
			{#if message.embed?.$type === 'app.bsky.embed.record#view' && message.embed.record?.$type === 'app.bsky.embed.record#viewRecord'}
				<div class="mb-1 w-full max-w-sm"><QuoteCard record={message.embed.record} /></div>
			{:else if message.embed?.$type === 'chat.bsky.embed.joinLink#view'}
				<div class="mb-1 w-full max-w-sm">
					<InviteCard preview={message.embed.joinLinkPreview} {request} />
				</div>
			{/if}
			{#if message.text}
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="max-w-full rounded-2xl px-3.5 py-2 text-[15px] leading-snug wrap-anywhere whitespace-pre-wrap [-webkit-touch-callout:none] pointer-coarse:select-none {mine
						? 'bg-accent-400 text-base-950 [&_a]:text-base-950 [&_a]:underline'
						: 'recess'}"
					title={clock(message.sentAt)}
					onpointerdown={down}
					onpointermove={move}
					onpointerup={up}
					onpointercancel={up}
					oncontextmenu={(event) => {
						if (picking) event.preventDefault();
					}}
				>
					<Text text={message.text} facets={message.facets} detect={!message.facets?.length} />
				</div>
			{/if}
		{/if}
		{#if message.delivery === 'failed'}
			<div class="mt-1 flex flex-wrap items-center justify-end gap-2 text-xs muted" role="alert">
				<span title={message.error}>{message.unsent ? 'Not sent' : 'Delivery unconfirmed'}</span>
				<button
					type="button"
					class="cursor-pointer action"
					onclick={() => outbox.retry(message.id)}
				>
					{message.unsent ? 'Send' : 'Retry'}
				</button>
				<button
					type="button"
					class="cursor-pointer hover-action"
					onclick={() => outbox.discard(message.id)}
				>
					Discard
				</button>
			</div>
		{:else if message.delivery}
			<span class="mt-1 text-xs muted" role="status">
				{online ? 'Sending…' : 'Sends when you’re back online'}
			</span>
		{/if}
	</div>
	{#if sent && !blocked}
		<div class="flex shrink-0 items-center self-center {mine ? 'flex-row-reverse' : ''}">
			{#if canReact}
				<ReactionPicker
					bind:open={picking}
					chosen={groups.filter((g) => g.mine).map((g) => g.value)}
					{full}
					align={mine ? 'end' : 'start'}
					onpick={react}
				/>
			{/if}
			<Menu
				label="Message actions"
				align={mine ? 'end' : 'start'}
				items={[
					canReact && { label: 'React', icon: SmilePlus, onselect: () => (picking = true) },
					!!onreply && { label: 'Reply', icon: Reply, onselect: () => onreply(message) },
					!!message.text && {
						label: 'Copy text',
						icon: Copy,
						onselect: () => copy(message.text)
					},
					groups.length > 0 && {
						label: 'Who reacted',
						icon: Users,
						onselect: () => onwho(message)
					},
					{
						label: 'Delete for me',
						icon: Trash2,
						destructive: true,
						separated: true,
						onselect: () => ondelete(message)
					}
				]}
			>
				{#snippet trigger({ props })}
					<button
						{...props}
						type="button"
						aria-label="Message actions"
						class="cursor-pointer rounded-full p-1.5 muted opacity-0 group-hover:opacity-100 hover:text-base-950 focus-visible:opacity-100 data-[state=open]:opacity-100 dark:hover:text-base-50 pointer-coarse:opacity-60"
					>
						<Icon img={Ellipsis} size={16} />
					</button>
				{/snippet}
			</Menu>
		</div>
	{/if}
</div>
{#if groups.length && !blocked}
	<!-- Tucked under the bubble's edge, on the sender's side. -->
	<div
		class="relative z-10 -mt-1 flex flex-wrap gap-1 {mine
			? 'justify-end pr-2'
			: group
				? 'pl-11'
				: 'pl-2'}"
	>
		{#each groups as reaction (reaction.value)}
			<button
				type="button"
				class="cursor-pointer rounded-full border px-1.5 py-px text-[13px] leading-5 {reaction.mine
					? 'border-accent-400 bg-accent-100 dark:border-accent-600 dark:bg-accent-950'
					: 'line page'}"
				aria-pressed={reaction.mine}
				aria-label="{reaction.value} {reaction.count}: {names(reaction.senders)}"
				title={names(reaction.senders)}
				disabled={!canReact}
				onclick={() => react(reaction.value)}
			>
				{reaction.value}{#if reaction.count > 1}<span class="ml-1 text-xs muted">
						{reaction.count}
					</span>{/if}
			</button>
		{/each}
	</div>
{/if}
