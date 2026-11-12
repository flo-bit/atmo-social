<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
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
	import { convoName, others, type Convo } from '#lib/chat.js';
	import Menu from '#lib/components/Menu.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import QuoteCard from '#lib/components/post/QuoteCard.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import Text from '#lib/components/Text.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { dropPagers } from '#lib/state/pager.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import { clock, day } from '#lib/util/format.js';
	import { profileHref } from '#lib/util/uri.js';

	// Message views, deleted placeholders and system notices share id, rev and sentAt.
	type Message = { id: string; rev?: string; sentAt: string; $type?: string; [key: string]: any };
	const REACTIONS = ['❤️', '👍', '😂', '😮', '😢'];

	let convoId = $derived(page.params.convo!);
	let convo = $state.raw<Convo>();
	let messages = $state.raw<Message[]>([]);
	let cursor = $state<string>();
	let loaded = $state(false);
	let loadingOlder = $state(false);
	let error = $state('');
	let text = $state('');
	let sending = $state(false);
	let field = $state<HTMLTextAreaElement | null>(null);

	const isMessage = (m: Message) => m.$type === 'chat.bsky.convo.defs#messageView';
	const sorted = (list: Message[]) =>
		[...new Map(list.map((m) => [m.id, m])).values()].sort((a, b) =>
			a.sentAt < b.sentAt ? -1 : a.sentAt > b.sentAt ? 1 : 0
		);
	const nearBottom = () => innerHeight + scrollY >= document.documentElement.scrollHeight - 160;
	const toBottom = () => scrollTo({ top: document.documentElement.scrollHeight });

	async function markRead() {
		if (!convo?.unreadCount && !messages.length) return;
		await post('chat.bsky.convo.updateRead', { convoId }).catch(() => {});
		void session.pollUnread();
	}

	// Initial load and background polling for the open conversation.
	$effect(() => {
		const id = convoId;
		if (!session.signedIn) return;
		convo = undefined;
		messages = [];
		cursor = undefined;
		loaded = false;
		error = '';
		let stopped = false;

		const latest = async (initial: boolean) => {
			const r = await get('chat.bsky.convo.getMessages', { convoId: id, limit: 40 });
			if (stopped) return;
			const stick = initial || nearBottom();
			const before = messages.length ? messages[messages.length - 1].id : undefined;
			messages = sorted([...messages, ...(r.messages as Message[])]);
			if (initial) cursor = r.cursor;
			const after = messages[messages.length - 1]?.id;
			if (after !== before) {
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
				await tick();
				toBottom();
				void markRead();
			} catch (e) {
				if (!stopped) error = errorMessage(e);
			}
		})();
		const timer = setInterval(() => {
			if (document.visibilityState === 'visible' && loaded) void latest(false).catch(() => {});
		}, 4000);
		return () => {
			stopped = true;
			clearInterval(timer);
			dropPagers('convos:');
		};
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
		if (!body || sending) return;
		sending = true;
		try {
			const { facets } = editorJsonToBlueskyPost(textToDoc(body));
			const message = await post('chat.bsky.convo.sendMessage', {
				convoId,
				message: { text: body, facets: facets.length ? facets : undefined }
			});
			text = '';
			messages = sorted([
				...messages,
				{ ...(message as Message), $type: 'chat.bsky.convo.defs#messageView' }
			]);
			await tick();
			toBottom();
			field?.focus();
		} catch (e) {
			toast(errorMessage(e));
		} finally {
			sending = false;
		}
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
			messages = messages.map((m) => (m.id === message.id ? updated : m));
		} catch (e) {
			toast(errorMessage(e));
		}
	}
	async function remove(message: Message) {
		try {
			await post('chat.bsky.convo.deleteMessageForSelf', { convoId, messageId: message.id });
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
	<div class="flex min-h-[calc(100dvh-3.5rem-1px)] flex-col">
		<div class="flex-1 px-4 py-4">
			{#if cursor}
				<div class="mb-4 flex justify-center">
					<Button variant="ghost" size="sm" loading={loadingOlder} onclick={older}>
						Earlier messages
					</Button>
				</div>
			{/if}
			{#each messages as message, index (message.id)}
				{@const previous = messages[index - 1]}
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
							{#if message.reactions?.length}
								<div class="mt-1 flex flex-wrap gap-1">
									{#each reactions(message) as reaction (reaction.value)}
										<button
											type="button"
											class="cursor-pointer rounded-full border line px-2 py-0.5 text-xs {reaction.mine
												? 'recess'
												: ''}"
											aria-pressed={reaction.mine}
											onclick={() => react(message, reaction.value)}
										>
											{reaction.value}{reaction.count > 1 ? ` ${reaction.count}` : ''}
										</button>
									{/each}
								</div>
							{/if}
						</div>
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
					</div>
				{:else if message.$type === 'chat.bsky.convo.defs#deletedMessageView'}
					<p class="mt-3 text-sm muted italic {mine ? 'text-right' : ''}">Message deleted</p>
				{/if}
			{/each}
			{#if !messages.length}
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
					<IconButton
						label="Send"
						type="submit"
						variant="primary"
						disabled={!text.trim() || sending}><Icon img={Send} size={18} /></IconButton
					>
				</form>
			{/if}
		</div>
	</div>
{/if}
