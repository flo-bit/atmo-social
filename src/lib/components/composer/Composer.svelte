<script lang="ts">
	import { tick } from 'svelte';
	import {
		Button,
		Checkbox,
		Icon,
		IconButton,
		Modal,
		Popover,
		Select,
		graphemeLength,
		type Editor
	} from '@atmo-dev/kit';
	import { Film, Globe, Image as ImageIcon, Languages, Plus, Sticker } from '@sketchyicons/svelte';
	import { errorMessage } from '#lib/api.js';
	import {
		MAX_IMAGES,
		MAX_POST_LENGTH,
		MAX_THREAD,
		MAX_VIDEO_BYTES,
		publishThread,
		videoSize,
		type DraftGif,
		type PostDraft,
		type ReplyRule
	} from '#lib/compose.js';
	import { deleteDraft, loadDraft, saveDraft, type DraftSummary } from '#lib/drafts.js';
	import { dropPagers } from '#lib/state/pager.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { incrementReplies } from '#lib/state/shadow.svelte.js';
	import { publishText } from '#lib/state/publications.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import { compose, composer, saveSettings, settings } from '#lib/state/ui.svelte.js';
	import { displayName } from '#lib/util/format.js';
	import { browserLanguage, languageName, LANGUAGES } from '#lib/util/languages.js';
	import CharRing from './CharRing.svelte';
	import ComposerPost from './ComposerPost.svelte';
	import Drafts from './Drafts.svelte';
	import EmojiPicker from './EmojiPicker.svelte';
	import GifPicker from './GifPicker.svelte';
	import ReplySettings from './ReplySettings.svelte';

	const blank = (text = ''): PostDraft => ({
		id: crypto.randomUUID(),
		text,
		facets: [],
		images: [],
		label: ''
	});

	let posts = $state<PostDraft[]>([blank()]);
	// Text editors by post id.
	let editors = $state.raw<Record<string, Editor | null>>({});
	let active = $state(0);
	let quote = $state.raw<typeof composer.quote>();
	let languages = $state<string[]>([]);
	let replyRules = $state<ReplyRule[] | undefined>();
	let allowQuotes = $state(true);
	let draft = $state.raw<{ id: string; raw: unknown } | null>(null);
	let busy = $state(false);
	let status = $state('');
	let error = $state('');
	let gifs = $state(false);
	let interactions = $state(false);
	let drafts = $state(false);
	let leaving = $state(false);
	let dragging = $state(false);
	let imageInput = $state<HTMLInputElement>();
	let videoInput = $state<HTMLInputElement>();

	function release(list: PostDraft[]) {
		for (const post of list) {
			for (const image of post.images) URL.revokeObjectURL(image.url);
			if (post.video) URL.revokeObjectURL(post.video.url);
		}
	}
	/** The account's saved defaults for who can reply and quote. */
	function defaults() {
		const pref = session.prefs.raw.find(
			(p) => p.$type === 'app.bsky.actor.defs#postInteractionSettingsPref'
		);
		const rules: ReplyRule[] | undefined = pref?.threadgateAllowRules?.map((r: any) =>
			r.$type?.endsWith('listRule')
				? { type: 'list', list: r.list }
				: { type: r.$type?.replace(/^.*#|Rule$/g, '') }
		);
		return { rules, quotes: !pref?.postgateEmbeddingRules?.length };
	}

	// Fresh state for every opening.
	let wasOpen = false;
	// An on-screen keyboard covers the bottom of the page without resizing it. Fit the
	// full-screen composer to what is actually visible, so its toolbar sits on the keyboard.
	let visible = $state<{ top: number; height: number; keyboard: boolean }>();
	$effect(() => {
		const viewport = window.visualViewport;
		if (!composer.open || !viewport) return;
		const measure = () =>
			(visible = {
				top: viewport.offsetTop,
				height: viewport.height,
				keyboard: innerHeight - viewport.height > 120
			});
		measure();
		viewport.addEventListener('resize', measure);
		viewport.addEventListener('scroll', measure);
		return () => {
			viewport.removeEventListener('resize', measure);
			viewport.removeEventListener('scroll', measure);
			visible = undefined;
		};
	});

	$effect(() => {
		if (composer.open && !wasOpen) {
			release(posts);
			const preset = defaults();
			posts = [blank(composer.text)];
			active = 0;
			quote = composer.quote;
			languages = settings.languages.length ? [...settings.languages] : [browserLanguage()];
			replyRules = preset.rules;
			allowQuotes = preset.quotes;
			draft = null;
			error = status = '';
			leaving = false;
			const files = composer.files;
			composer.files = undefined;
			if (files?.length) void addFiles(files);
		}
		wasOpen = composer.open;
	});
	// The editor mounts after the dialog opens, so focus follows it.
	$effect(() => {
		const editor = editors[current.id];
		if (composer.open && editor && !editor.isFocused) editor.commands.focus('end');
	});

	let current = $derived(posts[Math.min(active, posts.length - 1)]);
	const lengthOf = (post: PostDraft) => graphemeLength(post.text.trim());
	const hasMedia = (post: PostDraft) => post.images.length > 0 || !!post.video || !!post.gif;
	const isEmpty = (post: PostDraft, index: number) =>
		!lengthOf(post) && !hasMedia(post) && !(index === 0 && quote);
	let dirty = $derived(posts.some((post, index) => !isEmpty(post, index) || !!post.link));
	let missingAlt = $derived(
		settings.requireAlt && posts.some((p) => p.images.some((image) => !image.alt.trim()))
	);
	let canPost = $derived(
		!busy &&
			!missingAlt &&
			posts.some((post, index) => !isEmpty(post, index)) &&
			posts.every((post) => lengthOf(post) <= MAX_POST_LENGTH)
	);
	let title = $derived(composer.replyTo ? 'Reply' : quote ? 'Quote post' : 'New post');
	let replyLabel = $derived(
		!replyRules ? 'Anyone can reply' : replyRules.length ? 'Some people can reply' : 'Replies off'
	);

	async function addFiles(files: Iterable<File>) {
		error = '';
		const post = current;
		for (const file of files) {
			if (file.type.startsWith('image/') && file.type !== 'image/gif') {
				if (post.video || post.gif) continue;
				if (post.images.length >= MAX_IMAGES) {
					error = `A post can have up to ${MAX_IMAGES} images`;
					break;
				}
				post.images.push({
					id: crypto.randomUUID(),
					file,
					url: URL.createObjectURL(file),
					alt: ''
				});
			} else if (file.type.startsWith('video/') || file.type === 'image/gif') {
				if (post.images.length || post.video || post.gif) continue;
				if (file.size > MAX_VIDEO_BYTES) {
					error = 'Videos can be up to 300 MB';
					continue;
				}
				post.video = {
					file,
					url: URL.createObjectURL(file),
					alt: '',
					captions: [],
					...(await videoSize(file))
				};
			}
		}
	}
	function paste(event: ClipboardEvent) {
		const files = [...(event.clipboardData?.files ?? [])];
		if (!files.length) return;
		event.preventDefault();
		void addFiles(files);
	}

	// Files can be dropped anywhere on the page; with the composer closed that starts a post.
	const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
	let dragDepth = 0;
	function dragEnter(event: DragEvent) {
		if (!hasFiles(event)) return;
		dragDepth++;
		dragging = true;
	}
	function dragLeave(event: DragEvent) {
		if (!hasFiles(event)) return;
		if (--dragDepth <= 0) dragging = false;
	}
	function drop(event: DragEvent) {
		if (!hasFiles(event)) return;
		event.preventDefault();
		dragDepth = 0;
		dragging = false;
		const files = [...(event.dataTransfer?.files ?? [])].filter((f) =>
			/^(image|video)\//.test(f.type)
		);
		if (!files.length || busy) return;
		if (composer.open) void addFiles(files);
		else compose({ files });
	}

	async function addPost() {
		if (posts.length >= MAX_THREAD) return;
		posts.splice(active + 1, 0, blank());
		active++;
		await tick();
		editors[posts[active].id]?.commands.focus('end');
	}
	function removePost(index: number) {
		release([posts[index]]);
		posts.splice(index, 1);
		active = Math.max(0, Math.min(active, posts.length - 1));
	}
	function setGif(gif: DraftGif) {
		if (current.images.length || current.video) return;
		current.gif = gif;
		current.link = undefined;
	}
	function toggleLanguage(code: string, on: boolean) {
		languages = on ? [...languages, code].slice(0, 3) : languages.filter((c) => c !== code);
		saveSettings({ languages: [...languages] });
	}

	const snapshot = () => ({
		posts: $state.snapshot(posts) as PostDraft[],
		quote,
		languages: [...languages],
		replyRules: replyRules && [...replyRules],
		allowQuotes
	});

	async function submit() {
		if (!canPost) return;
		const { replyTo, onpost } = composer;
		// A plain single post needs no upload or post-publication permission writes.
		// Keep media, threads, quotes and restricted posts in the explicit progress flow.
		const single = posts[0];
		if (
			posts.length === 1 &&
			!hasMedia(single) &&
			!quote &&
			!single.link &&
			allowQuotes &&
			(!replyRules || replyTo) &&
			session.profile
		) {
			const savedDraft = draft;
			const uri = publishText({
				text: single.text.trimEnd(),
				facets: $state.snapshot(single.facets),
				languages: [...languages],
				replyTo,
				onpost: (uri) => {
					if (savedDraft)
						void deleteDraft({ id: savedDraft.id, raw: savedDraft.raw }).catch(() => {});
					onpost?.(uri);
				}
			});
			if (uri) {
				composer.open = false;
				return;
			}
		}
		busy = true;
		error = '';
		try {
			const thread = posts
				.filter((post, index) => !isEmpty(post, index))
				// Leading whitespace shifts facet offsets, so only trailing whitespace is trimmed.
				.map((post) => ({ ...$state.snapshot(post), text: post.text.trimEnd() }) as PostDraft);
			const uri = await publishThread(
				thread,
				{ replyTo, quote, languages, replyRules, allowQuotes },
				(text) => (status = text)
			);
			if (replyTo) incrementReplies(replyTo);
			if (draft) void deleteDraft({ id: draft.id, raw: draft.raw }).catch(() => {});
			// Own profile lists are stale now.
			dropPagers(`feed:author|${session.did}`);
			composer.open = false;
			toast(replyTo ? 'Reply sent' : thread.length > 1 ? 'Thread posted' : 'Posted');
			onpost?.(uri);
		} catch (e) {
			error = errorMessage(e);
		} finally {
			busy = false;
			status = '';
		}
	}

	function cancel() {
		if (busy) return;
		if (dirty) leaving = true;
		else composer.open = false;
	}
	async function keep() {
		busy = true;
		try {
			await saveDraft(snapshot(), draft?.id, draft?.raw);
			leaving = false;
			composer.open = false;
			toast('Draft saved');
		} catch (e) {
			leaving = false;
			error = errorMessage(e);
		} finally {
			busy = false;
		}
	}
	async function openDraft(summary: DraftSummary) {
		busy = true;
		try {
			const loaded = await loadDraft(summary.raw);
			release(posts);
			posts = loaded.posts.length ? loaded.posts : [blank()];
			active = 0;
			quote = loaded.quote;
			if (loaded.languages.length) languages = loaded.languages;
			replyRules = loaded.replyRules;
			allowQuotes = loaded.allowQuotes;
			draft = { id: summary.id, raw: summary.raw };
			if (summary.missing) toast('Some attachments are on another device');
		} catch (e) {
			error = errorMessage(e);
		} finally {
			busy = false;
		}
	}
	function keydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			void submit();
		} else if (event.key === 'Escape' && !event.defaultPrevented) {
			// Menus and suggestion lists handle their own Escape first.
			if (!document.querySelector('[data-bits-floating-content-wrapper], [role=listbox]')) cancel();
		}
	}
</script>

<svelte:window
	ondragenter={dragEnter}
	ondragleave={dragLeave}
	ondragover={(e) => hasFiles(e) && e.preventDefault()}
	ondrop={drop}
/>

{#if dragging && !composer.open}
	<div
		class="pointer-events-none fixed inset-3 z-[80] grid place-items-center rounded-panel border-2 border-dashed border-accent-500 bg-base-50/85 text-lg font-semibold dark:bg-base-950/85"
	>
		Drop to start a post
	</div>
{/if}

<Modal
	bind:open={composer.open}
	{title}
	dismissible={false}
	class="flex max-h-[min(46rem,calc(100dvh-3rem))] max-w-[38rem] flex-col overflow-hidden p-0 max-sm:top-(--composer-top,0px) max-sm:left-0 max-sm:h-(--composer-height,100dvh) max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0 max-sm:pt-[env(safe-area-inset-top)] {visible?.keyboard
		? ''
		: 'max-sm:pb-[env(safe-area-inset-bottom)]'} sm:p-0 [&>header]:hidden"
	style={visible
		? `--composer-top: ${visible.top}px; --composer-height: ${visible.height}px`
		: undefined}
	onOpenAutoFocus={(event) => event.preventDefault()}
>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="relative flex min-h-0 flex-1 flex-col" onpaste={paste} onkeydown={keydown}>
		<div class="flex shrink-0 items-center gap-2 px-3 py-2.5">
			<Button variant="ghost" size="sm" onclick={cancel} disabled={busy}>Cancel</Button>
			<span class="min-w-0 flex-1 truncate text-right text-xs muted" aria-live="polite"
				>{status}</span
			>
			{#if !composer.replyTo}
				<Button variant="ghost" size="sm" onclick={() => (drafts = true)} disabled={busy}>
					Drafts
				</Button>
			{/if}
			<Button size="sm" class="min-w-16" onclick={submit} disabled={!canPost} loading={busy}>
				{composer.replyTo ? 'Reply' : posts.length > 1 ? 'Post all' : 'Post'}
			</Button>
		</div>

		<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-2">
			{#if composer.replyTo}
				{@const parent = composer.replyTo}
				<div class="mb-3 flex gap-3 border-b line pb-3">
					<span class="w-10 shrink-0"></span>
					<div class="min-w-0 text-sm">
						<p class="truncate muted">Replying to {displayName(parent.author)}</p>
						<p class="line-clamp-3 wrap-anywhere">{(parent.record as { text?: string }).text}</p>
					</div>
				</div>
			{/if}

			{#each posts as post, index (post.id)}
				<ComposerPost
					{post}
					oneditor={(editor) => (editors = { ...editors, [post.id]: editor })}
					placeholder={index > 0
						? 'Add another post'
						: composer.replyTo
							? 'Write your reply'
							: 'What’s up?'}
					active={index === active}
					line={index < posts.length - 1}
					disabled={busy}
					quote={index === 0 ? quote : undefined}
					language={languages[0]}
					onfocus={() => (active = index)}
					onremove={posts.length > 1 ? () => removePost(index) : undefined}
				/>
			{/each}

			{#if error}<p class="red mb-3 text-sm action" role="alert">{error}</p>{/if}
			{#if missingAlt}
				<p class="mb-3 text-sm muted">Add a description to every image to post.</p>
			{/if}
		</div>

		<div class="flex shrink-0 flex-wrap items-center gap-2 px-4 pb-1.5">
			<Button
				variant="secondary"
				size="sm"
				class="rounded-full"
				disabled={busy}
				onclick={() => (interactions = true)}
			>
				<Icon img={Globe} size={15} />
				{composer.replyTo ? (allowQuotes ? 'Quotes allowed' : 'Quotes off') : replyLabel}
			</Button>
			{#if hasMedia(current)}
				<Select
					bind:value={current.label}
					aria-label="Content warning"
					wrapperClass="w-auto"
					class="min-h-8.5 rounded-full py-1 pr-8 text-xs sm:text-xs"
				>
					<option value="">No content warning</option>
					<option value="sexual">Suggestive</option>
					<option value="nudity">Nudity</option>
					<option value="porn">Adult</option>
					<option value="graphic-media">Graphic media</option>
				</Select>
			{/if}
		</div>

		<div class="flex shrink-0 items-center gap-0.5 border-t line px-2 py-1.5">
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
				disabled={busy || !!current.video || !!current.gif || current.images.length >= MAX_IMAGES}
				onclick={() => imageInput?.click()}><Icon img={ImageIcon} /></IconButton
			>
			<IconButton
				label="Add video"
				disabled={busy || hasMedia(current)}
				onclick={() => videoInput?.click()}><Icon img={Film} /></IconButton
			>
			<IconButton
				label="Add GIF"
				disabled={busy || hasMedia(current)}
				onclick={() => (gifs = true)}
			>
				<Icon img={Sticker} />
			</IconButton>
			<EmojiPicker
				disabled={busy}
				onselect={(emoji) => editors[current.id]?.chain().focus().insertContent(emoji).run()}
			/>

			<span class="flex-1"></span>

			<Popover class="max-h-80 w-56 overflow-y-auto p-2" align="end">
				{#snippet trigger({ props })}
					<Button {...props} variant="ghost" size="sm" class="gap-1.5 uppercase" disabled={busy}>
						<Icon img={Languages} size={16} />
						{languages.join(', ') || '—'}
					</Button>
				{/snippet}
				<p class="px-2 pt-1 pb-2 text-xs muted">Post language, up to three</p>
				{#each [...new Set([...languages, ...LANGUAGES])] as code (code)}
					{@const checked = languages.includes(code)}
					<label
						class="flex cursor-pointer items-center gap-2.5 rounded-ui px-2 py-1.5 text-sm hover:recess"
					>
						<Checkbox
							{checked}
							disabled={!checked && languages.length >= 3}
							onchange={(e) => toggleLanguage(code, e.currentTarget.checked)}
						/>
						{languageName(code)}
					</label>
				{/each}
			</Popover>
			<CharRing length={lengthOf(current)} max={MAX_POST_LENGTH} />
			<IconButton
				label="Add post to thread"
				disabled={busy || posts.length >= MAX_THREAD || isEmpty(current, active)}
				onclick={addPost}><Icon img={Plus} /></IconButton
			>
		</div>

		{#if dragging}
			<div
				class="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-panel border-2 border-dashed border-accent-500 bg-base-50/85 text-lg font-semibold dark:bg-base-925/85"
			>
				Drop to attach
			</div>
		{/if}
	</div>
</Modal>

<GifPicker bind:open={gifs} onselect={setGif} />
<ReplySettings
	bind:open={interactions}
	bind:rules={replyRules}
	bind:allowQuotes
	reply={!!composer.replyTo}
/>
<Drafts bind:open={drafts} onselect={openDraft} />

<Modal bind:open={leaving} title="Discard post?" class="max-w-sm">
	<div class="grid gap-2">
		{#if !composer.replyTo}
			<Button onclick={keep} loading={busy}>Save draft</Button>
		{/if}
		<Button
			variant="secondary"
			class="red"
			disabled={busy}
			onclick={() => {
				leaving = false;
				composer.open = false;
			}}>Discard</Button
		>
		<Button variant="ghost" disabled={busy} onclick={() => (leaving = false)}>Keep editing</Button>
	</div>
</Modal>
