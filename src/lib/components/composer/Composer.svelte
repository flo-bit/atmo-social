<script lang="ts">
	import {
		PostComposerDialog,
		blueskyGifSearch,
		blueskyLinkPreview,
		createActorSearch,
		type ComposerContent,
		type ComposerDrafts
	} from '@atmo-dev/kit';
	import { get } from '#lib/api.js';
	import { MAX_IMAGES, publishThread, type ReplyRule } from '#lib/compose.js';
	import { deleteDraft, listDrafts, loadDraft, saveDraft, type DraftSummary } from '#lib/drafts.js';
	import { dropPagers } from '#lib/state/pager.svelte.js';
	import { setPref } from '#lib/state/prefs.js';
	import { session } from '#lib/state/session.svelte.js';
	import { publishText } from '#lib/state/publications.svelte.js';
	import { incrementReplies } from '#lib/state/shadow.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import { compose, composer, saveSettings, settings } from '#lib/state/ui.svelte.js';
	import { displayName } from '#lib/util/format.js';
	import { browserLanguage } from '#lib/util/languages.js';
	import QuoteCard from '../post/QuoteCard.svelte';

	// Kit's composer, wired to this app's account, publishing and drafts.
	const searchActors = createActorSearch();
	let dialog = $state<PostComposerDialog>();
	let quote = $state.raw<typeof composer.quote>();
	let languages = $state<string[]>([]);
	let replyRules = $state<ReplyRule[] | undefined>();
	let allowQuotes = $state(true);
	let dragging = $state(false);

	const gateRule = (r: ReplyRule) =>
		r.type === 'list'
			? { $type: 'app.bsky.feed.threadgate#listRule', list: r.list }
			: { $type: `app.bsky.feed.threadgate#${r.type}Rule` };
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

	// Fresh settings for every opening.
	let wasOpen = false;
	let saved = '';
	$effect.pre(() => {
		if (composer.open && !wasOpen) {
			const preset = defaults();
			quote = composer.quote;
			languages = settings.languages.length ? [...settings.languages] : [browserLanguage()];
			replyRules = preset.rules;
			allowQuotes = preset.quotes;
			saved = languages.join();
		}
		wasOpen = composer.open;
	});
	// The chosen languages carry over to the next post.
	$effect(() => {
		if (!composer.open || languages.join() === saved) return;
		saved = languages.join();
		saveSettings({ languages: [...languages] });
	});

	async function submit(content: ComposerContent, status: (text: string) => void) {
		const { replyTo, onpost } = composer;
		// A plain single post needs no upload or post-publication permission writes, so it is
		// sent in the background. Media, threads, quotes and restricted posts show progress.
		const [single] = content.posts;
		if (
			content.posts.length === 1 &&
			!single.images.length &&
			!single.video &&
			!single.gif &&
			!single.link &&
			!quote &&
			content.allowQuotes &&
			(!content.replyRules || replyTo) &&
			publishText({
				text: single.text,
				facets: single.facets,
				languages: content.languages,
				replyTo,
				onpost
			})
		)
			return;
		const uri = await publishThread(
			content.posts,
			{
				replyTo,
				quote,
				languages: content.languages,
				replyRules: content.replyRules,
				allowQuotes: content.allowQuotes
			},
			status
		);
		if (replyTo) incrementReplies(replyTo);
		// Own profile lists are stale now.
		dropPagers(`feed:author|${session.did}`);
		toast(replyTo ? 'Reply sent' : content.posts.length > 1 ? 'Thread posted' : 'Posted');
		onpost?.(uri);
	}

	type Draft = DraftSummary & { detail: string };
	const drafts: ComposerDrafts<Draft> = {
		async list() {
			return (await listDrafts()).map((draft) => ({
				...draft,
				text: draft.text || (draft.media ? 'Media' : ''),
				detail: [
					draft.posts > 1 && `${draft.posts} posts`,
					draft.media && `${draft.media} attached`,
					draft.missing && `${draft.missing} not on this device`
				]
					.filter(Boolean)
					.join(' · ')
			}));
		},
		async load(draft) {
			const loaded = await loadDraft(draft.raw);
			quote = loaded.quote;
			if (draft.missing) toast('Some attachments are on another device');
			return loaded;
		},
		async save(content, current) {
			await saveDraft({ ...content, quote }, current?.id, current?.raw);
			toast('Draft saved');
		},
		delete: (draft) => deleteDraft(draft)
	};

	async function saveDefault(rules: ReplyRule[] | undefined, quotes: boolean) {
		await session.updatePrefs((raw) =>
			setPref(raw, 'postInteractionSettingsPref', {
				threadgateAllowRules: rules?.map(gateRule),
				postgateEmbeddingRules: quotes
					? undefined
					: [{ $type: 'app.bsky.feed.postgate#disableRule' }]
			})
		);
		toast('Saved as default');
	}
	async function replyLists() {
		if (!session.did) return [];
		const { lists } = await get('app.bsky.graph.getLists', { actor: session.did, limit: 100 });
		return lists
			.filter((l) => l.purpose === 'app.bsky.graph.defs#curatelist')
			.map((l) => ({ uri: l.uri, name: l.name }));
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
		if (!files.length) return;
		if (composer.open) void dialog?.addFiles(files);
		else compose({ files });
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

{#snippet quoted()}
	{#if quote}
		<QuoteCard
			record={{
				uri: quote.uri,
				author: quote.author,
				value: quote.record,
				indexedAt: quote.indexedAt
			}}
		/>
	{/if}
{/snippet}

<PostComposerDialog
	bind:this={dialog}
	bind:open={composer.open}
	bind:languages
	bind:replyRules
	bind:allowQuotes
	author={session.profile
		? { name: displayName(session.profile), avatar: session.profile.avatar }
		: undefined}
	replyTo={composer.replyTo && {
		name: displayName(composer.replyTo.author),
		text: (composer.replyTo.record as { text?: string }).text
	}}
	quote={quote ? quoted : undefined}
	text={composer.text}
	files={composer.files}
	limits={{ images: MAX_IMAGES }}
	requireAlt={settings.requireAlt}
	{searchActors}
	searchGifs={blueskyGifSearch}
	gifCredit="Powered by KLIPY"
	linkPreview={blueskyLinkPreview}
	{drafts}
	{replyLists}
	onsavedefault={saveDefault}
	onsubmit={submit}
/>
