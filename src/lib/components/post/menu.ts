import type { AppBskyFeedDefs } from '@atcute/bluesky';
import {
	BellOff,
	Ban,
	Copy,
	EyeOff,
	Flag,
	Languages,
	Link,
	Pin,
	Trash2,
	VolumeX
} from '@sketchyicons/svelte';
import {
	copy,
	deletePost,
	hidePost,
	putRecord,
	toggleBlock,
	toggleMute,
	toggleThreadMute
} from '#lib/actions.js';
import { errorMessage, get } from '#lib/api.js';
import { session } from '#lib/state/session.svelte.js';
import { patchPost, profileState, type postState } from '#lib/state/shadow.svelte.js';
import { toast } from '#lib/state/toast.svelte.js';
import { openReport } from '#lib/state/ui.svelte.js';
import { postHref } from '#lib/util/uri.js';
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
	state: ReturnType<typeof postState>
): (MenuItem | false)[] {
	const text = (post.record as { text?: string }).text ?? '';
	const mine = post.author.did === session.did;
	const author = profileState(post.author);
	const href = postHref(post);
	return [
		!!text && { label: 'Copy post text', icon: Copy, onselect: () => copy(text) },
		{
			label: 'Copy link',
			icon: Link,
			onselect: () => copy(new URL(href, location.origin).toString(), 'Link copied')
		},
		!!text && {
			label: 'Translate',
			icon: Languages,
			onselect: () =>
				window.open(
					`https://translate.google.com/?sl=auto&tl=${encodeURIComponent(navigator.language.split('-')[0])}&text=${encodeURIComponent(text)}`,
					'_blank',
					'noopener'
				)
		},
		session.signedIn && {
			label: state.threadMuted ? 'Unmute thread' : 'Mute thread',
			icon: BellOff,
			separated: true,
			onselect: () => toggleThreadMute(post)
		},
		session.signedIn &&
			!mine && { label: 'Hide post for me', icon: EyeOff, onselect: () => hidePost(post) },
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
