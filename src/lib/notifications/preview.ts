import type { ModerationOptions } from '@atcute/bluesky-moderation';
import { causeLabel, NONE, postUi } from '../moderation.js';
import type { PostView } from '../types.js';

/** A post reduced to a line of text and a small picture, for a row about it. */
export function preview(post: PostView): { text: string; thumb?: string } {
	const text = ((post.record as { text?: string }).text ?? '').replace(/\s+/g, ' ').trim();
	const embed = post.embed as any;
	const media = embed?.$type === 'app.bsky.embed.recordWithMedia#view' ? embed.media : embed;
	const type = String(media?.$type ?? '');
	const thumb: string | undefined =
		type === 'app.bsky.embed.images#view'
			? media.images?.[0]?.thumb
			: type === 'app.bsky.embed.video#view'
				? media.thumbnail
				: type === 'app.bsky.embed.external#view'
					? media.external?.thumb
					: undefined;
	const fallback =
		type === 'app.bsky.embed.images#view'
			? 'Photo'
			: type === 'app.bsky.embed.video#view'
				? 'Video'
				: type === 'app.bsky.embed.external#view'
					? (media.external?.title ?? 'Link')
					: 'Post';
	return { text: text || fallback, thumb: thumb || undefined };
}

/**
 * The preview a row may show, under the moderation a feed applies to the post: its labels and
 * its author's, the reader's mutes and muted words. A post a feed would cover or leave out
 * shows why in place of its text and has no picture; one whose media a feed would cover has
 * no picture. When the decision cannot be made, the post stays covered.
 */
export function shownPreview(
	post: PostView,
	options: ModerationOptions
): { text: string; thumb?: string; covered: boolean } {
	const list = postUi(post, 'list', options);
	const media = postUi(post, 'media', options);
	// `NONE` is what a decision that failed comes back as.
	if (list === NONE || media === NONE) return { text: causeLabel(undefined), covered: true };
	const cause = list.filters[0] ?? list.blurs[0];
	if (cause) return { text: causeLabel(cause), covered: true };
	const { text, thumb } = preview(post);
	return { text, thumb: media.blurs.length ? undefined : thumb, covered: false };
}
