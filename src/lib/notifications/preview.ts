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
