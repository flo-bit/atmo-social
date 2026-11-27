import type { AppBskyFeedDefs } from '@atcute/bluesky';
import type { ComposerContent } from '@atmo-dev/kit';
import { publishThread, type ReplyRule } from './compose.js';
import { hideSpoilers } from './spoiler.js';
import { dropPagers } from './state/pager.svelte.js';
import { publishText } from './state/publications.svelte.js';
import { session } from './state/session.svelte.js';
import { incrementReplies } from './state/shadow.svelte.js';
import { toast } from './state/toast.svelte.js';

type PostView = AppBskyFeedDefs.PostView;

/** The account's saved defaults for who can reply and quote. */
export function interactionDefaults(): { rules?: ReplyRule[]; quotes: boolean } {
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

/** Publish what a composer hands over, whichever composer it is. */
export async function publish(
	content: ComposerContent,
	options: { replyTo?: PostView; quote?: PostView; onpost?: (uri: string) => void },
	status: (text: string) => void
) {
	const { replyTo, quote, onpost } = options;
	// Spoilers are saved scrambled, so apps that do not know them give nothing away.
	content = {
		...content,
		posts: content.posts.map((post) => ({ ...post, ...hideSpoilers(post.text, post.facets) }))
	};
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
