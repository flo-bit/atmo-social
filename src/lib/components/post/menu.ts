import type { AppBskyFeedDefs } from '@atcute/bluesky';
import {
	BellOff,
	Ban,
	Copy,
	Eye,
	EyeOff,
	Flag,
	Heart,
	Languages,
	Link,
	Link2Off,
	Pin,
	Quote,
	Repeat2,
	ThumbsDown,
	ThumbsUp,
	Trash2,
	VolumeX
} from '@sketchyicons/svelte';
import {
	copy,
	deletePost,
	hidePost,
	ownThreadOf,
	putRecord,
	toggleBlock,
	toggleMute,
	toggleQuoteDetached,
	toggleReplyHidden,
	toggleThreadMute
} from '#lib/actions.js';
import { errorMessage, get } from '#lib/api.js';
import { report, type Feedback } from '#lib/feed-feedback.js';
import { DISCOVER } from '#lib/state/prefs.js';
import { session } from '#lib/state/session.svelte.js';
import { patchPost, profileState, quoteOf, type postState } from '#lib/state/shadow.svelte.js';
import { toast } from '#lib/state/toast.svelte.js';
import { openReport } from '#lib/state/ui.svelte.js';
import { compact, plural } from '#lib/util/format.js';
import { postHref } from '#lib/util/uri.js';
import { canTranslate, googleTranslate } from '#lib/translation/browser.js';
import {
	offer,
	showOriginal,
	sourceOf,
	targetLanguage,
	translate,
	translation
} from '#lib/translation/state.svelte.js';
import type { MenuItem } from '../Menu.svelte';

type PostView = AppBskyFeedDefs.PostView;

async function togglePin(post: PostView, pinned: boolean) {
	try {
		const { value, cid } = await get('com.atproto.repo.getRecord', {
			repo: session.did,
			collection: 'app.bsky.actor.profile',
			rkey: 'self'
		});
		const record = { ...(value as Record<string, unknown>) };
		if (pinned) delete record.pinnedPost;
		else record.pinnedPost = { uri: post.uri, cid: post.cid };
		await putRecord('app.bsky.actor.profile', 'self', record, cid);
		patchPost(post.uri, { pinned: !pinned });
		toast(pinned ? 'Post unpinned' : 'Post pinned');
	} catch (e) {
		toast(errorMessage(e));
	}
}

export function postMenu(
	post: PostView,
	state: ReturnType<typeof postState>,
	feedback?: Feedback
): (MenuItem | false)[] {
	const text = (post.record as { text?: string }).text ?? '';
	const mine = post.author.did === session.did;
	const author = profileState(post.author);
	const href = postHref(post);
	const quote = mine ? undefined : quoteOf(post, session.did);
	// In place where the browser can and the post is in another language; otherwise, as for a
	// post marked with the wrong language, Google Translate.
	const source = sourceOf(post.uri, post.cid, post.record, post.embed);
	const from = canTranslate() ? offer(source) : null;
	const shown = from && translation(source)?.shown;
	return [
		!!text && { label: 'Copy post text', icon: Copy, onselect: () => copy(text) },
		{
			label: 'Copy link',
			icon: Link,
			onselect: () => copy(new URL(href, location.origin).toString(), 'Link copied')
		},
		!!text && {
			label: shown ? 'Show original' : 'Translate',
			icon: Languages,
			onselect: () => {
				if (shown) showOriginal(source);
				else if (from && translation(source)?.status !== 'failed') translate(source, from);
				else window.open(googleTranslate(text, targetLanguage()), '_blank', 'noopener');
			}
		},
		// Tuning requests are only understood by Discover.
		feedback?.feed === DISCOVER && {
			label: 'Show more like this',
			icon: ThumbsUp,
			separated: true,
			onselect: () => {
				report(feedback, post.uri, 'requestMore');
				toast('Feedback sent');
			}
		},
		feedback?.feed === DISCOVER && {
			label: 'Show less like this',
			icon: ThumbsDown,
			onselect: () => {
				report(feedback, post.uri, 'requestLess');
				toast('Feedback sent');
			}
		},
		state.repostCount > 0 && {
			label: `Reposted by ${compact(state.repostCount)}`,
			icon: Repeat2,
			separated: true,
			href: `${href}/reposted-by`
		},
		state.quoteCount > 0 && {
			label: `${compact(state.quoteCount)} ${plural(state.quoteCount, 'quote')}`,
			icon: Quote,
			separated: state.repostCount === 0,
			href: `${href}/quotes`
		},
		state.likeCount > 0 && {
			label: `Liked by ${compact(state.likeCount)}`,
			icon: Heart,
			separated: state.repostCount === 0 && state.quoteCount === 0,
			href: `${href}/liked-by`
		},
		session.signedIn && {
			label: state.threadMuted ? 'Unmute thread' : 'Mute thread',
			icon: BellOff,
			separated: true,
			onselect: () => toggleThreadMute(post)
		},
		session.signedIn &&
			!mine && { label: 'Hide post for me', icon: EyeOff, onselect: () => hidePost(post) },
		// What the author of a thread, or of a quoted post, can do about someone else's post.
		!mine &&
			!!ownThreadOf(post) && {
				label: state.replyHidden ? 'Show reply for everyone' : 'Hide reply for everyone',
				icon: state.replyHidden ? Eye : EyeOff,
				onselect: () => toggleReplyHidden(post)
			},
		!!quote && {
			label: quote.detached ? 'Put my post back in this quote' : 'Remove my post from this quote',
			icon: quote.detached ? Link : Link2Off,
			onselect: () => toggleQuoteDetached(post)
		},
		mine && {
			label: state.pinned ? 'Unpin from profile' : 'Pin to profile',
			icon: Pin,
			separated: true,
			onselect: () => togglePin(post, state.pinned)
		},
		mine && {
			label: 'Delete post',
			icon: Trash2,
			destructive: true,
			onselect: () => {
				if (confirm('Delete this post?')) void deletePost(post);
			}
		},
		session.signedIn &&
			!mine && {
				label: author.muted ? 'Unmute account' : 'Mute account',
				icon: VolumeX,
				separated: true,
				onselect: () => toggleMute(post.author)
			},
		session.signedIn &&
			!mine && {
				label: author.blocking ? 'Unblock account' : 'Block account',
				icon: Ban,
				onselect: () => {
					if (author.blocking || confirm(`Block @${post.author.handle}?`))
						void toggleBlock(post.author);
				}
			},
		!mine && {
			label: 'Report post',
			icon: Flag,
			onselect: () =>
				openReport({ $type: 'com.atproto.repo.strongRef', uri: post.uri, cid: post.cid }, href)
		}
	];
}
