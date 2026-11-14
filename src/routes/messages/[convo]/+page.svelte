<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import {
		Button,
		Icon,
		IconButton,
		Textarea,
		editorJsonToBlueskyPost,
		textToDoc
	} from '@atmo-dev/kit';
	import { BellOff, Copy, Ellipsis, LogOut, Send, Trash2, UserRound } from '@sketchyicons/svelte';
	import { copy } from '#lib/actions.js';
	import { errorMessage, get, post } from '#lib/api.js';
	import {
		cachedThread,
		convoName,
		others,
		messageOutbox,
		saveThread,
		sortMessages,
		type Convo,
		type Message
	} from '#lib/chat.js';
	import Menu from '#lib/components/Menu.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import QuoteCard from '#lib/components/post/QuoteCard.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import Text from '#lib/components/Text.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { session } from '#lib/state/session.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import { clock, day } from '#lib/util/format.js';
	import { profileHref } from '#lib/util/uri.js';

	const REACTIONS = ['❤️', '👍', '😂', '😮', '😢'];

	let convoId = $derived(page.params.convo!);
	let convo = $state.raw<Convo>();
	let messages = $state.raw<Message[]>([]);
	let cursor = $state<string>();
	let loaded = $state(false);
	let loadingOlder = $state(false);
	let error = $state('');
	let text = $state('');
	let outbox = $derived(messageOutbox(convoId));
	// A confirmed send can also arrive in a loaded page before it is reconciled; show it once.
	let shown = $derived.by(() => {
		const ids = new Set(messages.map((message) => message.id));
		return sortMessages([...messages, ...outbox.messages.filter((m) => !ids.has(m.id))]);
	});
	let field = $state<HTMLTextAreaElement | null>(null);

	const isMessage = (m: Message) => m.$type === 'chat.bsky.convo.defs#messageView';
	const sorted = sortMessages;
	const nearBottom = () => innerHeight + scrollY >= document.documentElement.scrollHeight - 160;
	const toBottom = () => scrollTo({ top: document.documentElement.scrollHeight });

	async function markRead() {
		if (!convo?.unreadCount && !messages.length) return;
		await post('chat.bsky.convo.updateRead', { convoId }).catch(() => {});
		void session.pollUnread();
	}

	// Start from the cached conversation, then keep it current while it is open.
	$effect(() => {
		const id = convoId;
		if (!session.signedIn) return;
		const owner = session.did;
		const outgoing = messageOutbox(id);
		const hit = cachedThread(id);
		convo = hit?.convo;
		messages = hit?.messages ?? [];
		cursor = hit?.cursor;
		loaded = !!hit?.complete;
		error = '';
		let stopped = false;
		if (hit?.complete) void tick().then(toBottom);

		const latest = async (initial: boolean) => {
			const r = await get('chat.bsky.convo.getMessages', { convoId: id, limit: 40 });
			// A poll during a send could show the message twice; the first load must still land,
			// or the conversation would open without its history.
			if (stopped || (!initial && outgoing.sending)) return;
			outgoing.reconcile(r.messages as Message[]);
			const stick = initial || nearBottom();
			const before = messages.length ? messages[messages.length - 1].id : undefined;
			// Only a first load defines where older history continues from.
			if (!loaded) cursor = r.cursor;
			messages = sorted([...messages, ...(r.messages as Message[])]);
			const after = messages[messages.length - 1]?.id;
			if (after !== before || initial) {
				if (stick) await tick().then(toBottom);
				void markRead();
			}
		};
		void (async () => {
			try {
				const [info] = await Promise.all([
					get('chat.bsky.convo.getConvo', { convoId: id }),
					latest(true)
				]);
				if (stopped) return;
				convo = info.convo;
				loaded = true;
			} catch (e) {
				if (!stopped && !loaded) error = errorMessage(e);
			}
		})();
		const timer = setInterval(() => {
			if (document.visibilityState === 'visible' && loaded) void latest(false).catch(() => {});
		}, 4000);
		return () => {
			stopped = true;
			clearInterval(timer);
			if (loaded && session.did === owner)
				saveThread(id, { convo, messages, cursor, complete: true });
		};
	});

	// The router resets scroll after a navigation; a cached conversation is already rendered
	// by then, so put it back at the newest message before the first paint.
	afterNavigate(() => {
		if (loaded) toBottom();
	});

	async function older() {
		if (!cursor || loadingOlder) return;
		loadingOlder = true;
		const height = document.documentElement.scrollHeight;
		try {
			const r = await get('chat.bsky.convo.getMessages', { convoId, limit: 40, cursor });
			messages = sorted([...(r.messages as Message[]), ...messages]);
			cursor = r.cursor;
			// Keep the viewport on the same message after prepending.
			await tick();
			scrollBy({ top: document.documentElement.scrollHeight - height });
		} catch (e) {
			toast(errorMessage(e));
		} finally {
			loadingOlder = false;
		}
	}

	async function send() {
		const body = text.trim();
		if (!body || !session.did) return;
		const { facets } = editorJsonToBlueskyPost(textToDoc(body));
		outbox.add(body, facets, session.did);
		text = '';
		await tick();
		toBottom();
		field?.focus();
	}
	function keydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			void send();
		}
	}

	async function react(message: Message, value: string) {
		const mine = message.reactions?.some(
			(r: any) => r.value === value && r.sender.did === session.did
		);
		try {
			const r = await post(
				mine ? 'chat.bsky.convo.removeReaction' : 'chat.bsky.convo.addReaction',
				{ convoId, messageId: message.id, value }
			);
			const updated = { ...(r.message as Message), $type: 'chat.bsky.convo.defs#messageView' };
			outbox.updateConfirmed(updated);
			messages = messages.map((m) => (m.id === message.id ? updated : m));
		} catch (e) {
			toast(errorMessage(e));
		}
	}
	async function remove(message: Message) {
		try {
			await post('chat.bsky.convo.deleteMessageForSelf', { convoId, messageId: message.id });
			outbox.removeConfirmed(message.id);
			messages = messages.filter((m) => m.id !== message.id);
		} catch (e) {
			toast(errorMessage(e));
		}
	}
	async function accept() {
		try {
			await post('chat.bsky.convo.acceptConvo', { convoId });
			if (convo) convo = { ...convo, status: 'accepted' };
		} catch (e) {
			toast(errorMessage(e));
		}
	}
	async function toggleMute() {
		if (!convo) return;
		try {
			const r = await post(
				convo.muted ? 'chat.bsky.convo.unmuteConvo' : 'chat.bsky.convo.muteConvo',
				{ convoId }
			);
			convo = r.convo;
			toast(convo.muted ? 'Conversation muted' : 'Conversation unmuted');
		} catch (e) {
			toast(errorMessage(e));
		}
	}
	async function leave() {
		if (!confirm('Leave this conversation?')) return;
		try {
			await post('chat.bsky.convo.leaveConvo', { convoId });
			await goto('/messages');
		} catch (e) {
			toast(errorMessage(e));
		}
	}

	const sender = (did: string) => convo?.members.find((m) => m.did === did);
	// Count each reaction once and note whether the viewer used it.
	function reactions(message: Message) {
		const counts = new Map<string, { value: string; count: number; mine: boolean }>();
		for (const r of message.reactions ?? []) {
			const entry = counts.get(r.value) ?? { value: r.value, count: 0, mine: false };
			entry.count++;
			entry.mine ||= r.sender.did === session.did;
			counts.set(r.value, entry);
		}
		return [...counts.values()];
	}
</script>

<svelte:head><title>{convo ? convoName(convo) : 'Messages'} · Atmo Social</title></svelte:head>

<PageHeader
	title={convo ? convoName(convo) : 'Messages'}
	subtitle={convo && others(convo).length === 1 ? `@${others(convo)[0].handle}` : undefined}
>
	{#if convo}
		<Menu
			label="Conversation actions"
			items={[
				others(convo).length === 1 && {
					label: 'Go to profile',
					icon: UserRound,
					href: profileHref(others(convo)[0])
				},
				{
					label: convo.muted ? 'Unmute conversation' : 'Mute conversation',
					icon: BellOff,
					onselect: toggleMute
				},
				{ label: 'Leave conversation', icon: LogOut, destructive: true, onselect: leave }
			]}
		>
			{#snippet trigger({ props })}
				<IconButton {...props} label="More"><Icon img={Ellipsis} size={18} /></IconButton>
			{/snippet}
		</Menu>
	{/if}
</PageHeader>

{#if !session.signedIn}
	<SignedOut text="Sign in to see your messages" />
{:else if error}
	<p class="px-6 py-14 text-center text-sm muted">{error}</p>
{:else if !loaded}
	<Spinner />
{:else}
	<div class="flex min-h-[calc(100dvh-3.5rem-1px-env(safe-area-inset-top))] flex-col">
		<div class="flex-1 px-4 py-4">
			{#if cursor}
				<div class="mb-4 flex justify-center">
					<Button variant="ghost" size="sm" loading={loadingOlder} onclick={older}>
						Earlier messages
					</Button>
				</div>
			{/if}
			{#each shown as message, index (message.id)}
				{@const previous = shown[index - 1]}
				{@const mine = message.sender?.did === session.did}
				{#if !previous || day(previous.sentAt) !== day(message.sentAt)}
					<p class="my-3 text-center text-xs muted">{day(message.sentAt)}</p>
				{/if}
				{#if isMessage(message)}
					{@const author = sender(message.sender.did)}
					{@const grouped =
						previous &&
						isMessage(previous) &&
						previous.sender.did === message.sender.did &&
						Date.parse(message.sentAt) - Date.parse(previous.sentAt) < 5 * 60_000}
					<div
						class="group flex items-end gap-2 {mine ? 'flex-row-reverse' : ''} {grouped
							? 'mt-0.5'
							: 'mt-3'}"
					>
						{#if !mine && convo && convo.members.length > 2}
							<span class="w-7 shrink-0">
								{#if author && !grouped}<UserAvatar profile={author} size={28} />{/if}
							</span>
						{/if}
						<div class="flex max-w-[78%] min-w-0 flex-col {mine ? 'items-end' : 'items-start'}">
							{#if message.embed?.$type === 'app.bsky.embed.record#view' && message.embed.record?.$type === 'app.bsky.embed.record#viewRecord'}
								<div class="mb-1 w-full max-w-sm"><QuoteCard record={message.embed.record} /></div>
							{/if}
							{#if message.text}
								<div
									class="rounded-2xl px-3.5 py-2 text-[15px] leading-snug {mine
										? 'bg-accent-400 text-base-950 [&_a]:text-base-950 [&_a]:underline'
										: 'recess'}"
									title={clock(message.sentAt)}
								>
									<Text text={message.text} facets={message.facets} />
								</div>
							{/if}
							{#if message.delivery === 'failed'}
								<div
									class="mt-1 flex flex-wrap items-center justify-end gap-2 text-xs muted"
									role="alert"
								>
									<span title={message.error}>Delivery unconfirmed</span>
									<button
										type="button"
										class="cursor-pointer action hover:underline"
										onclick={() => outbox.retry(message.id)}>Retry</button
									>
									<button
										type="button"
										class="cursor-pointer hover:underline"
										onclick={() => outbox.discard(message.id)}>Discard</button
									>
								</div>
							{:else if message.delivery}
								<span class="mt-1 text-xs muted" role="status">Sending…</span>
							{/if}
						</div>
						{#if !message.delivery}
							<Menu
								label="Message actions"
								align={mine ? 'end' : 'start'}
								items={[
									...REACTIONS.map((value) => ({
										label: `React ${value}`,
										onselect: () => react(message, value)
									})),
									!!message.text && {
										label: 'Copy text',
										icon: Copy,
										separated: true,
										onselect: () => copy(message.text)
									},
									{
										label: 'Delete for me',
										icon: Trash2,
										destructive: true,
										onselect: () => remove(message)
									}
								]}
							>
								{#snippet trigger({ props })}
									<button
										{...props}
										type="button"
										aria-label="Message actions"
										class="cursor-pointer rounded-full p-1.5 muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 max-sm:opacity-60"
									>
										<Icon img={Ellipsis} size={16} />
									</button>
								{/snippet}
							</Menu>
						{/if}
					</div>
					{#if message.reactions?.length}
						<!-- Tucked under the bubble's edge, on the sender's side. -->
						<div
							class="relative z-10 -mt-1.5 flex flex-wrap gap-1 {mine
								? 'justify-end pr-2'
								: convo && convo.members.length > 2
									? 'pl-11'
									: 'pl-2'}"
						>
							{#each reactions(message) as reaction (reaction.value)}
								<button
									type="button"
									class="cursor-pointer rounded-full border line px-1.5 py-px text-[13px] leading-5 {reaction.mine
										? 'bg-accent-100 dark:bg-accent-950'
										: 'page'}"
									aria-pressed={reaction.mine}
									aria-label="{reaction.value} {reaction.count}"
									onclick={() => react(message, reaction.value)}
								>
									{reaction.value}{#if reaction.count > 1}<span class="ml-1 text-xs muted"
											>{reaction.count}</span
										>{/if}
								</button>
							{/each}
						</div>
					{/if}
				{:else if message.$type === 'chat.bsky.convo.defs#deletedMessageView'}
					<p class="mt-3 text-sm muted italic {mine ? 'text-right' : ''}">Message deleted</p>
				{/if}
			{/each}
			{#if !shown.length}
				<p class="py-14 text-center text-sm muted">No messages yet</p>
			{/if}
		</div>

		<div
			class="sticky bottom-0 border-t line page px-3 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
		>
			{#if convo?.status === 'request'}
				<div class="flex items-center justify-between gap-3">
					<p class="text-sm muted">Accept this request to reply.</p>
					<div class="flex gap-2">
						<Button variant="secondary" size="sm" onclick={leave}>Decline</Button>
						<Button size="sm" onclick={accept}>Accept</Button>
					</div>
				</div>
			{:else}
				<form
					class="flex items-end gap-2"
					onsubmit={(e) => {
						e.preventDefault();
						void send();
					}}
				>
					<Textarea
						bind:value={text}
						bind:ref={field}
						rows={1}
						maxlength={1000}
						placeholder="Write a message"
						aria-label="Message"
						class="field-sizing-content max-h-40 min-h-11 flex-1 resize-none"
						onkeydown={keydown}
					/>
					<IconButton label="Send" type="submit" variant="primary" disabled={!text.trim()}
						><Icon img={Send} size={18} /></IconButton
					>
				</form>
			{/if}
		</div>
	</div>
{/if}
