<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import {
		Button,
		Icon,
		IconButton,
		Modal,
		Textarea,
		editorJsonToBlueskyPost,
		textToDoc
	} from '@atmo-dev/kit';
	import {
		ArrowDown,
		BellOff,
		Ellipsis,
		LogOut,
		Send,
		UserRound,
		Users,
		X
	} from '@sketchyicons/svelte';
	import { errorMessage } from '#lib/api.js';
	import { chat, convoName, nameIn, others } from '#lib/chat.js';
	import { visibleMessages } from '#lib/chat/log.js';
	import { groupReactions } from '#lib/chat/reactions.svelte.js';
	import { mentionFacets, systemText } from '#lib/chat/system.js';
	import { groupOf, isLocked, isMessage, isSystem, type Message } from '#lib/chat/types.js';
	import GroupInfo from '#lib/components/chat/GroupInfo.svelte';
	import MessageItem from '#lib/components/chat/MessageItem.svelte';
	import Menu from '#lib/components/Menu.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { session } from '#lib/state/session.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import { day, displayName, plural } from '#lib/util/format.js';
	import { profileHref } from '#lib/util/uri.js';

	let convoId = $derived(page.params.convo!);
	let thread = $derived(session.signedIn ? chat.thread(convoId) : undefined);
	let convo = $derived(thread?.convo);
	let group = $derived(groupOf(convo));
	let outbox = $derived(chat.outbox(convoId));
	let shown = $derived(visibleMessages(thread?.messages ?? [], outbox.messages, session.did));
	let name = $derived(nameIn(thread?.profiles.values() ?? []));
	let locked = $derived(isLocked(convo));
	let request = $derived(convo?.status === 'request');

	let text = $state('');
	let field = $state<HTMLTextAreaElement | null>(null);
	let replyTo = $state.raw<Message>();
	let loadingOlder = $state(false);
	let info = $state(false);
	let who = $state.raw<Message>();
	/** Messages that arrived while reading further up. */
	let unseen = $state(0);

	const root = () => document.documentElement;
	const nearBottom = () => innerHeight + scrollY >= root().scrollHeight - 120;
	const toBottom = () => {
		scrollTo({ top: root().scrollHeight });
		unseen = 0;
		atBottom = true;
		chat.attending = document.hasFocus();
	};
	let atBottom = true;
	// Messages count as read only while they are looked at: the view at its newest message,
	// in a window that has focus.
	const attend = () => (chat.attending = atBottom && document.hasFocus());
	$effect(() => {
		const scroll = () => {
			atBottom = nearBottom();
			if (atBottom) unseen = 0;
			attend();
		};
		addEventListener('scroll', scroll, { passive: true });
		// Back in the window: what arrived at the end of the view meanwhile is now looked at.
		const focus = () => (atBottom ? toBottom() : attend());
		addEventListener('focus', focus);
		addEventListener('blur', attend);
		return () => {
			removeEventListener('scroll', scroll);
			removeEventListener('focus', focus);
			removeEventListener('blur', attend);
			chat.attending = false;
		};
	});

	// Open: this conversation is followed closely, and counts as read while it is on screen.
	$effect(() => {
		const id = convoId;
		if (!session.signedIn) return;
		untrack(() => {
			chat.openId = id;
			chat.wake();
			void chat.load(id);
			atBottom = true;
			attend();
			unseen = 0;
			replyTo = undefined;
		});
		return () => {
			if (chat.openId === id) chat.openId = null;
		};
	});
	$effect(() => {
		if (thread?.complete && convo?.unreadCount && chat.reading === convoId)
			untrack(() => chat.read(convoId));
	});
	$effect(() => {
		if (thread?.gone) {
			toast('You are no longer in this chat');
			void goto('/messages', { replaceState: true });
		}
	});

	// New messages keep the view at the bottom only if it was there; otherwise they are announced.
	let lastId: string | undefined;
	let lastConvo: string | undefined;
	$effect.pre(() => {
		const last = shown[shown.length - 1];
		const id = last?.id;
		if (lastConvo !== convoId) {
			lastConvo = convoId;
			lastId = id;
			void tick().then(toBottom);
			return;
		}
		if (id === lastId) return;
		const first = lastId === undefined;
		lastId = id;
		if (!last) return;
		const mine = last.sender?.did === session.did;
		// Arriving in a window without focus, they are announced too: nothing was seen.
		if (first || mine || (atBottom && chat.attending)) void tick().then(toBottom);
		else if (isMessage(last)) unseen++;
	});
	// The router resets scroll after a navigation; a cached conversation is already rendered
	// by then, so put it back at the newest message before the first paint.
	afterNavigate(() => {
		if (thread?.complete) toBottom();
	});

	async function older() {
		if (!thread?.cursor || loadingOlder) return;
		loadingOlder = true;
		const height = root().scrollHeight;
		try {
			await chat.older(convoId);
			// Keep the viewport on the same message after prepending.
			await tick();
			scrollBy({ top: root().scrollHeight - height });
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
		// People in the conversation can be mentioned by handle.
		const people = [...(thread?.profiles.values() ?? [])].filter((p) => p.did !== session.did);
		outbox.add(body, [...facets, ...mentionFacets(body, people, facets)], session.did, replyTo);
		text = '';
		replyTo = undefined;
		await tick();
		toBottom();
		field?.focus();
	}
	function keydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			void send();
		} else if (event.key === 'Escape' && replyTo) replyTo = undefined;
	}

	const attempt = async (work: () => Promise<unknown>, done?: string) => {
		try {
			await work();
			if (done) toast(done);
		} catch (e) {
			toast(errorMessage(e));
		}
	};
	const remove = (message: Message) => attempt(() => chat.deleteForMe(convoId, message));
	const accept = () => attempt(() => chat.accept(convoId));
	const toggleMute = () =>
		attempt(() => chat.mute(convoId, !convo?.muted), convo?.muted ? 'Chat unmuted' : 'Chat muted');
	async function leave() {
		if (!confirm(request ? 'Decline this request?' : 'Leave this chat?')) return;
		await attempt(async () => {
			await chat.leave(convoId);
			await goto('/messages');
		});
	}
	function reply(message: Message) {
		replyTo = message;
		field?.focus();
	}
</script>

<PageHeader
	title={convo ? convoName(convo) : 'Messages'}
	subtitle={!convo
		? undefined
		: group
			? `${group.memberCount} ${plural(group.memberCount, 'member')}`
			: `@${others(convo)[0].handle}`}
>
	{#if convo}
		{#if group}
			<IconButton label="Members" onclick={() => (info = true)}>
				<Icon img={Users} size={18} />
			</IconButton>
		{/if}
		<Menu
			label="Chat actions"
			items={[
				!group && {
					label: 'Go to profile',
					icon: UserRound,
					href: profileHref(others(convo)[0])
				},
				!!group && { label: 'Members', icon: Users, onselect: () => (info = true) },
				{
					label: convo.muted ? 'Unmute chat' : 'Mute chat',
					icon: BellOff,
					onselect: toggleMute
				},
				!group && { label: 'Leave chat', icon: LogOut, destructive: true, onselect: leave }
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
{:else if !thread?.complete && thread?.error}
	<div class="flex flex-col items-center gap-3 px-6 py-14 text-center">
		<p class="text-sm muted">{thread.error}</p>
		<Button variant="secondary" size="sm" onclick={() => chat.load(convoId)}>Try again</Button>
	</div>
{:else if !thread?.complete}
	<Spinner />
{:else}
	<div class="flex min-h-[calc(100dvh-3.5rem-1px-env(safe-area-inset-top))] flex-col">
		<div class="flex-1 px-4 py-4" role="log" aria-label="Messages">
			{#if thread.cursor}
				<div class="mb-4 flex justify-center">
					<Button variant="ghost" size="sm" loading={loadingOlder} onclick={older}>
						Earlier messages
					</Button>
				</div>
			{/if}
			{#each shown as message, index (message.id)}
				{@const previous = shown[index - 1]}
				{@const next = shown[index + 1]}
				{#if !previous || day(previous.sentAt) !== day(message.sentAt)}
					<p class="my-3 text-center text-xs muted">{day(message.sentAt)}</p>
				{/if}
				{#if isMessage(message)}
					{@const sameAsPrevious =
						!!previous &&
						isMessage(previous) &&
						previous.sender.did === message.sender.did &&
						day(previous.sentAt) === day(message.sentAt) &&
						Date.parse(message.sentAt) - Date.parse(previous.sentAt) < 5 * 60_000}
					{@const sameAsNext =
						!!next &&
						isMessage(next) &&
						next.sender.did === message.sender.did &&
						day(next.sentAt) === day(message.sentAt) &&
						Date.parse(next.sentAt) - Date.parse(message.sentAt) < 5 * 60_000}
					<MessageItem
						{message}
						author={thread.profiles.get(message.sender.did)}
						group={!!group}
						{request}
						profiles={thread.profiles}
						first={!sameAsPrevious}
						last={!sameAsNext}
						canReact={!locked && !request}
						{name}
						{outbox}
						online={chat.online}
						onreply={locked || request ? undefined : reply}
						ondelete={remove}
						onwho={(m) => (who = m)}
					/>
				{:else if isSystem(message)}
					<p class="my-3 text-center text-xs muted">{systemText(message, name)}</p>
				{:else}
					<p
						class="mt-3 text-sm muted italic {message.sender?.did === session.did
							? 'text-right'
							: ''}"
					>
						Message deleted
					</p>
				{/if}
			{/each}
			{#if !shown.length}
				<p class="py-14 text-center text-sm muted">No messages yet</p>
			{/if}
		</div>

		<div
			class="sticky bottom-0 border-t line page px-3 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
		>
			{#if unseen}
				<div class="pointer-events-none absolute inset-x-0 -top-11 flex justify-center">
					<Button size="sm" variant="secondary" class="pointer-events-auto" onclick={toBottom}>
						<Icon img={ArrowDown} size={14} />
						{unseen === 1 ? 'New message' : `${unseen} new messages`}
					</Button>
				</div>
			{/if}
			{#if request}
				<div class="flex items-center justify-between gap-3">
					<p class="text-sm muted">Accept to reply.</p>
					<div class="flex gap-2">
						<Button variant="secondary" size="sm" onclick={leave}>Decline</Button>
						<Button size="sm" onclick={accept}>Accept</Button>
					</div>
				</div>
			{:else if locked}
				<p class="py-2 text-center text-sm muted">
					{group?.lockStatus === 'locked-permanently'
						? 'This chat has ended.'
						: 'This chat is locked.'}
				</p>
			{:else}
				{#if replyTo}
					<div class="mb-2 flex items-center gap-2 border-l-2 border-accent-500 pl-2.5 text-[13px]">
						<span class="min-w-0 flex-1">
							<span class="block text-xs muted">Replying to {name(replyTo.sender?.did)}</span>
							<span class="block truncate">{replyTo.text || 'Shared a post'}</span>
						</span>
						<IconButton label="Cancel reply" size="sm" onclick={() => (replyTo = undefined)}>
							<Icon img={X} size={15} />
						</IconButton>
					</div>
				{/if}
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
					<IconButton label="Send" type="submit" variant="primary" disabled={!text.trim()}>
						<Icon img={Send} size={18} />
					</IconButton>
				</form>
			{/if}
		</div>
	</div>

	{#if group}<GroupInfo bind:open={info} {thread} />{/if}

	<Modal
		bind:open={
			() => !!who,
			(open) => {
				if (!open) who = undefined;
			}
		}
		title="Reactions"
	>
		{#if who}
			{@const current = thread.messages.find((m) => m.id === who?.id) ?? who}
			<ul class="grid gap-3">
				{#each groupReactions(chat.reactions.view(current), session.did) as reaction (reaction.value)}
					{#each reaction.senders as did (did)}
						{@const profile = thread.profiles.get(did)}
						<li class="flex items-center gap-3">
							{#if profile}<UserAvatar {profile} size={32} />{/if}
							<span class="min-w-0 flex-1 truncate text-sm">
								{did === session.did ? 'You' : profile ? displayName(profile) : 'Someone'}
							</span>
							<span class="text-lg">{reaction.value}</span>
						</li>
					{/each}
				{/each}
			</ul>
		{/if}
	</Modal>
{/if}
