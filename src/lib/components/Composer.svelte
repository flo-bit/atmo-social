<script lang="ts">
	import {
		Button,
		Icon,
		IconButton,
		Input,
		Modal,
		PostComposer,
		Select,
		createActorSearch,
		editorJsonToBlueskyPost,
		graphemeLength,
		type Editor,
		type JSONContent
	} from '@atmo-dev/kit';
	import { Film, Image as ImageIcon, X } from '@sketchyicons/svelte';
	import {
		fetchLinkCard,
		publish,
		videoSize,
		type DraftImage,
		type DraftVideo,
		type LinkCard,
		type ReplyRule
	} from '#lib/compose.js';
	import { errorMessage } from '#lib/api.js';
	import { dropPagers } from '#lib/state/pager.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { patchPost } from '#lib/state/shadow.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import { composer, settings } from '#lib/state/ui.svelte.js';
	import { displayName } from '#lib/util/format.js';
	import QuoteCard from './post/QuoteCard.svelte';
	import UserAvatar from './UserAvatar.svelte';

	const searchActors = createActorSearch();
	const MAX = 300;

	let text = $state('');
	let json = $state.raw<JSONContent | null>(null);
	let images = $state<DraftImage[]>([]);
	let video = $state<DraftVideo>();
	let link = $state<LinkCard>();
	let dismissedLink = $state('');
	let replies = $state<string>('everyone');
	let allowQuotes = $state(true);
	let label = $state<string>('');
	let busy = $state(false);
	let status = $state('');
	let error = $state('');
	let imageInput = $state<HTMLInputElement>();
	let videoInput = $state<HTMLInputElement>();
	let editor = $state<Editor | null>(null);
	// The editor mounts after the dialog opens, so focus follows it.
	$effect(() => {
		if (composer.open && editor) editor.commands.focus('end');
	});

	// Fresh state for every opening.
	let wasOpen = false;
	$effect(() => {
		if (composer.open && !wasOpen) {
			release();
			text = composer.text;
			json = null;
			images = [];
			video = undefined;
			link = undefined;
			dismissedLink = '';
			replies = 'everyone';
			allowQuotes = true;
			label = '';
			error = '';
		}
		wasOpen = composer.open;
	});
	function release() {
		for (const image of images) URL.revokeObjectURL(image.url);
		if (video) URL.revokeObjectURL(video.url);
	}

	let parsed = $derived(json ? editorJsonToBlueskyPost(json) : { text, facets: [] });
	let length = $derived(graphemeLength(parsed.text.trim()));
	let hasMedia = $derived(images.length > 0 || !!video);
	let missingAlt = $derived(settings.requireAlt && images.some((image) => !image.alt.trim()));
	let canPost = $derived(
		!busy && length <= MAX && (length > 0 || hasMedia || !!composer.quote) && !missingAlt
	);
	let title = $derived(composer.replyTo ? 'Reply' : composer.quote ? 'Quote post' : 'New post');

	// Offer a preview card for the first link, unless other media takes the embed slot.
	let firstLink = $derived(
		(parsed.facets.flatMap((f) => f.features).find((f) => f.uri)?.uri as string | undefined) ?? ''
	);
	$effect(() => {
		const uri = firstLink;
		if (hasMedia || !uri || uri === dismissedLink) {
			if (link && (hasMedia || link.uri !== uri)) link = undefined;
			return;
		}
		if (link?.uri === uri) return;
		const controller = new AbortController();
		const timer = setTimeout(async () => {
			const card = await fetchLinkCard(uri, controller.signal);
			if (!controller.signal.aborted) link = card;
		}, 600);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	});

	async function addFiles(files: Iterable<File>) {
		error = '';
		for (const file of files) {
			if (file.type.startsWith('image/') && file.type !== 'image/gif') {
				if (video) continue;
				if (images.length >= 4) {
					error = 'A post can have up to 4 images';
					break;
				}
				const url = URL.createObjectURL(file);
				images.push({ file, url, alt: '', width: 0, height: 0 });
			} else if (file.type.startsWith('video/') || file.type === 'image/gif') {
				if (images.length || video) continue;
				if (file.size > 100_000_000) {
					error = 'Videos can be up to 100 MB';
					continue;
				}
				video = { file, url: URL.createObjectURL(file), alt: '', ...(await videoSize(file)) };
			}
		}
	}
	function paste(event: ClipboardEvent) {
		const files = [...(event.clipboardData?.files ?? [])];
		if (!files.length) return;
		event.preventDefault();
		void addFiles(files);
	}
	function drop(event: DragEvent) {
		const files = [...(event.dataTransfer?.files ?? [])];
		if (!files.length) return;
		event.preventDefault();
		void addFiles(files);
	}

	async function submit() {
		if (!canPost) return;
		busy = true;
		error = '';
		const { replyTo, quote, onpost } = composer;
		try {
			const body = parsed.text;
			// Leading whitespace shifts facet offsets, so only trailing whitespace is trimmed.
			const uri = await publish(
				{
					text: body.trimEnd(),
					facets: parsed.facets,
					images,
					video,
					link,
					replyTo,
					quote,
					label: label || undefined,
					languages: settings.languages.length
						? settings.languages
						: [navigator.language.split('-')[0]],
					replies: replies as ReplyRule,
					allowQuotes
				},
				(s) => (status = s)
			);
			if (replyTo) patchPost(replyTo.uri, { replies: 1 });
			// Own profile lists are stale now.
			dropPagers(`feed:author|${session.did}`);
			composer.open = false;
			toast(replyTo ? 'Reply sent' : 'Posted');
			onpost?.(uri);
		} catch (e) {
			error = errorMessage(e);
		} finally {
			busy = false;
			status = '';
		}
	}
	function keydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			void submit();
		}
	}
</script>

<Modal
	bind:open={composer.open}
	{title}
	dismissible={!busy}
	class="max-w-xl p-5 sm:p-6 [&>header]:mb-4"
	onOpenAutoFocus={(event) => event.preventDefault()}
>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div onpaste={paste} ondrop={drop} ondragover={(e) => e.preventDefault()} onkeydown={keydown}>
		{#if composer.replyTo}
			{@const parent = composer.replyTo}
			<div class="mb-4 flex gap-3 border-b line pb-4">
				<UserAvatar profile={parent.author} size={36} link={false} />
				<div class="min-w-0 text-sm">
					<p class="truncate font-semibold">{displayName(parent.author)}</p>
					<p class="line-clamp-3 wrap-anywhere muted">
						{(parent.record as { text?: string }).text}
					</p>
				</div>
			</div>
		{/if}

		<div class="flex gap-3">
			{#if session.profile}<UserAvatar profile={session.profile} size={36} link={false} />{/if}
			<div class="min-w-0 flex-1">
				<PostComposer
					bind:value={text}
					bind:editor
					{searchActors}
					maxLength={MAX}
					disabled={busy}
					onupdate={(content) => (json = content.json)}
				/>
			</div>
		</div>

		{#if images.length}
			<div class="mt-3 grid grid-cols-2 gap-2">
				{#each images as image, index (image.url)}
					<div>
						<div class="relative aspect-[3/2] overflow-hidden rounded-ui border line">
							<img src={image.url} alt="" class="size-full object-cover" />
							<IconButton
								label="Remove image"
								size="sm"
								variant="secondary"
								class="absolute top-1.5 right-1.5"
								onclick={() => {
									URL.revokeObjectURL(image.url);
									images.splice(index, 1);
								}}><Icon img={X} size={16} /></IconButton
							>
						</div>
						<Input
							bind:value={image.alt}
							placeholder="Describe this image"
							aria-label="Image description"
							maxlength={2000}
							class="mt-1.5 min-h-9 py-1.5 text-sm"
						/>
					</div>
				{/each}
			</div>
		{/if}

		{#if video}
			<div class="mt-3">
				<div class="relative overflow-hidden rounded-ui border line bg-black">
					<!-- svelte-ignore a11y_media_has_caption -->
					<video src={video.url} controls class="max-h-72 w-full"></video>
					<IconButton
						label="Remove video"
						size="sm"
						variant="secondary"
						class="absolute top-1.5 right-1.5"
						onclick={() => {
							URL.revokeObjectURL(video!.url);
							video = undefined;
						}}><Icon img={X} size={16} /></IconButton
					>
				</div>
				<Input
					bind:value={video.alt}
					placeholder="Describe this video"
					aria-label="Video description"
					maxlength={1000}
					class="mt-1.5 min-h-9 py-1.5 text-sm"
				/>
			</div>
		{/if}

		{#if link}
			<div class="mt-3 flex items-center gap-3 rounded-ui border line p-2.5">
				{#if link.image}
					<img src={link.image} alt="" class="size-14 shrink-0 rounded-lg object-cover" />
				{/if}
				<div class="min-w-0 flex-1 text-sm">
					<p class="truncate font-medium">{link.title || link.uri}</p>
					<p class="truncate text-xs muted">{new URL(link.uri).hostname}</p>
				</div>
				<IconButton
					label="Remove link preview"
					size="sm"
					onclick={() => {
						dismissedLink = link!.uri;
						link = undefined;
					}}><Icon img={X} size={16} /></IconButton
				>
			</div>
		{/if}

		{#if composer.quote}
			{@const quote = composer.quote}
			<div class="pointer-events-none mt-3">
				<QuoteCard
					record={{
						uri: quote.uri,
						author: quote.author,
						value: quote.record,
						indexedAt: quote.indexedAt
					}}
				/>
			</div>
		{/if}

		{#if error}<p class="red mt-3 text-sm action" role="alert">{error}</p>{/if}
		{#if missingAlt}<p class="mt-3 text-sm muted">Add a description to every image to post.</p>{/if}

		<div class="mt-4 flex flex-wrap items-center gap-2 border-t line pt-4">
			<input
				bind:this={imageInput}
				type="file"
				accept="image/*"
				multiple
				hidden
				onchange={(e) => {
					void addFiles([...(e.currentTarget.files ?? [])]);
					e.currentTarget.value = '';
				}}
			/>
			<input
				bind:this={videoInput}
				type="file"
				accept="video/mp4,video/quicktime,video/webm,video/mpeg,image/gif"
				hidden
				onchange={(e) => {
					void addFiles([...(e.currentTarget.files ?? [])]);
					e.currentTarget.value = '';
				}}
			/>
			<IconButton
				label="Add images"
				disabled={busy || !!video || images.length >= 4}
				onclick={() => imageInput?.click()}><Icon img={ImageIcon} /></IconButton
			>
			<IconButton
				label="Add video"
				disabled={busy || !!video || images.length > 0}
				onclick={() => videoInput?.click()}><Icon img={Film} /></IconButton
			>
			{#if !composer.replyTo}
				<Select
					bind:value={replies}
					aria-label="Who can reply"
					wrapperClass="w-auto"
					class="min-h-9 py-1.5 pr-8 text-xs sm:text-xs"
				>
					<option value="everyone">Anyone can reply</option>
					<option value="following">People you follow</option>
					<option value="followers">Your followers</option>
					<option value="mentioned">Mentioned only</option>
					<option value="nobody">No replies</option>
				</Select>
			{/if}
			{#if hasMedia}
				<Select
					bind:value={label}
					aria-label="Content warning"
					wrapperClass="w-auto"
					class="min-h-9 py-1.5 pr-8 text-xs sm:text-xs"
				>
					<option value="">No content warning</option>
					<option value="sexual">Suggestive</option>
					<option value="nudity">Nudity</option>
					<option value="porn">Adult</option>
					<option value="graphic-media">Graphic media</option>
				</Select>
			{/if}
			<label class="flex items-center gap-1.5 text-xs muted">
				<input type="checkbox" bind:checked={allowQuotes} class="accent-accent-500" />
				Allow quotes
			</label>
			<span class="ml-auto text-xs muted" aria-live="polite">{status}</span>
			<Button onclick={submit} disabled={!canPost} loading={busy}>
				{composer.replyTo ? 'Reply' : 'Post'}
			</Button>
		</div>
	</div>
</Modal>
