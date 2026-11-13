import type { DraftGif } from './compose.js';

// Klipy search through Bluesky's GIF service.
const SERVICE = 'https://gifs.bsky.app/klipy/v2';

type Format = { url: string; dims: [number, number] };
export type Gif = {
	id: string;
	title: string;
	content_description?: string;
	media_formats: Record<string, Format | undefined>;
};

export async function searchGifs(
	q: string,
	pos?: string,
	signal?: AbortSignal
): Promise<{ results: Gif[]; next?: string }> {
	const params = new URLSearchParams({
		client_key: 'bluesky-web',
		limit: '30',
		contentfilter: 'low'
	});
	const region = navigator.language.split('-')[1];
	if (region) params.set('locale', region.toLowerCase());
	if (q) params.set('q', q);
	if (pos) params.set('pos', pos);
	const res = await fetch(`${SERVICE}/${q ? 'search' : 'featured'}?${params}`, { signal });
	if (!res.ok) throw new Error('GIF search is unavailable');
	const body = await res.json();
	return { results: body.results ?? [], next: body.next || undefined };
}

const slug = (url?: string) =>
	url
		?.split('/')
		.pop()
		?.replace(/\.[^.]+$/, '');

/** Shape a search result into the link embed other clients recognise as a GIF. */
export function toDraftGif(gif: Gif): DraftGif | undefined {
	const full = gif.media_formats.gif;
	if (!full) return;
	const params = new URLSearchParams({ hh: String(full.dims[1]), ww: String(full.dims[0]) });
	// Readers swap in video formats by these names.
	const mp4 = slug(gif.media_formats.mp4?.url);
	const webm = slug(gif.media_formats.webm?.url);
	if (mp4) params.set('mp4', mp4);
	if (webm) params.set('webm', webm);
	const title = gif.content_description || gif.title || 'GIF';
	return {
		uri: `${full.url}?${params}`,
		title,
		alt: '',
		preview: (gif.media_formats.tinygif ?? full).url,
		thumb: (gif.media_formats.preview ?? gif.media_formats.gifpreview ?? full).url,
		width: full.dims[0],
		height: full.dims[1]
	};
}
