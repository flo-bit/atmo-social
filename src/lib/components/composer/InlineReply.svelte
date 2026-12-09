<script lang="ts">
	import { thumbSearch } from '#lib/util/avatar.js';
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import {
		PostComposer,
		blueskyGifSearch,
		blueskyLinkPreview,
		createActorSearch
	} from '@atmo-dev/kit';
	import { MAX_IMAGES } from '#lib/compose.js';
	import { interactionDefaults, publish } from '#lib/publish.js';
	import { saveSettings, settings } from '#lib/state/ui.svelte.js';
	import { browserLanguage } from '#lib/util/languages.js';

	// A reply written right under the post it answers, in place of the composer dialog.
	let {
		post,
		onpost,
		onclose
	}: {
		post: AppBskyFeedDefs.PostView;
		onpost?: (uri: string) => void;
		onclose: () => void;
	} = $props();

	const searchActors = thumbSearch(createActorSearch());
	const initial = settings.languages.length ? [...settings.languages] : [browserLanguage()];
	let languages = $state(initial);
	let allowQuotes = $state(interactionDefaults().quotes);
	const chosen = initial.join();
	// The chosen languages carry over to the next post.
	$effect(() => {
		if (languages.join() !== chosen) saveSettings({ languages: [...languages] });
	});
</script>

<div data-inline-reply class="mt-2 cursor-auto">
	<PostComposer
		layout="inline"
		autofocus
		bind:languages
		bind:allowQuotes
		labels={{ submit: 'Reply', placeholder: 'Write your reply' }}
		features={{ interactions: false, drafts: false }}
		limits={{ images: MAX_IMAGES, posts: 1 }}
		requireAlt={settings.requireAlt}
		{searchActors}
		searchGifs={blueskyGifSearch}
		gifCredit="Powered by KLIPY"
		linkPreview={blueskyLinkPreview}
		onsubmit={async (content, status) => {
			await publish(content, { replyTo: post, onpost }, status);
			onclose();
		}}
		oncancel={onclose}
	/>
</div>
