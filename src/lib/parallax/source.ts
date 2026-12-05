// Which photos can be shown in 3D, and where their pixels are read from.

const POST_IMAGE =
	/^https:\/\/cdn\.bsky\.app\/img\/(feed_thumbnail|feed_fullsize)\/plain\/(did:[a-z0-9]+:[a-zA-Z0-9._:%-]+)\/([a-z0-9]+)(@(jpeg|png|webp))?$/;

/**
 * One key for a photo in every size (thumbnail in a post, full size in the viewer), so a photo
 * turned to 3D in a post is in 3D in the viewer too. None for images that are not post photos.
 */
export function photoKey(url: string | undefined): string | undefined {
	const match = url && POST_IMAGE.exec(url);
	return match ? `${match[2]}/${match[3]}` : undefined;
}

/**
 * The same image from this origin (`/api/image`, `src/worker/image.ts`). The Bluesky CDN sends
 * no CORS headers, and depth can only be estimated from pixels the page may read.
 */
export function readableUrl(url: string): string {
	return `/api/image?url=${encodeURIComponent(url)}`;
}
