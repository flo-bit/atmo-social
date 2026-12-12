import { isDid, isHandle, isRecordKey } from '@atcute/lexicons/syntax';
import {
	activityUrl,
	blueskyPostPreview,
	blueskyProfilePreview,
	blueskyStatus,
	decodeStatusId,
	rewritePreviewHead,
	type BlueskySite,
	type PreviewImage
} from '@atmo-dev/kit/og';

const site: BlueskySite = {
	origin: 'https://atmo.social',
	siteName: 'atmo.social',
	imageOrigins: ['https://cdn.bsky.app', 'https://video.bsky.app'],
	// Omit quote text until Kit also checks labels on nested record-with-media attachments.
	visible: (view) => (view as { $type?: string }).$type !== 'app.bsky.embed.record#viewRecord',
	permalink: (did, key) =>
		`https://atmo.social/profile/${encodeURIComponent(did)}${key ? `/post/${key}` : ''}`
};

const crawler =
	/bot\b|crawler|spider|facebookexternalhit|whatsapp|telegram|discord|slack|mastodon|bluesky|cardyb|iframely|embedly|skypeuripreview|vkshare|pinterest|linkpreview|messagesextension/i;
const maxBytes = 256 * 1024;
const noStore = { 'cache-control': 'no-store' };

type Target = { actor: string; rkey?: string };
type Assets = { fetch(request: Request): Promise<Response> };
// Only return a URL here. The future image handler must repeat the public profile check.
type ProfileCard = (did: string) => PreviewImage | undefined;

function supportedDid(value: unknown): value is string {
	return (
		isDid(value) &&
		(/^did:plc:[a-z2-7]{24}$/.test(value) ||
			(value.startsWith('did:web:') && isHandle(value.slice(8))))
	);
}

function page(path: string): Target | undefined {
	const match = /^\/profile\/([^/]+)(?:\/post\/([^/]+))?$/.exec(path);
	if (!match) return;
	try {
		const actor = decodeURIComponent(match[1]);
		const rkey = match[2] && decodeURIComponent(match[2]);
		if ((!isHandle(actor) && !supportedDid(actor)) || (rkey && !isRecordKey(rkey))) return;
		return { actor, rkey };
	} catch {
		return;
	}
}

async function readPublic(url: string): Promise<unknown> {
	const response = await fetch(url, {
		redirect: 'manual',
		signal: AbortSignal.timeout(2500),
		headers: { 'atproto-accept-labelers': 'did:plc:ar7c4by46qjdydhdevvrndac;redact' }
	});
	if (
		response.status !== 200 ||
		!response.body ||
		!/^application\/json\b/i.test(response.headers.get('content-type') ?? '')
	)
		return;
	const reader = response.body.getReader();
	const decoder = new TextDecoder('utf-8', { fatal: true });
	let bytes = 0;
	let json = '';
	for (;;) {
		const { done, value } = await reader.read();
		if (done) return JSON.parse(json + decoder.decode());
		bytes += value.byteLength;
		if (bytes > maxBytes) {
			await reader.cancel();
			return;
		}
		json += decoder.decode(value, { stream: true });
	}
}

// Coalesce simultaneous reads of the same anonymous view, never streams or completed results.
const pending = new Map<string, Promise<unknown>>();
function lookup(
	method:
		| 'com.atproto.identity.resolveHandle'
		| 'app.bsky.actor.getProfile'
		| 'app.bsky.feed.getPostThread',
	params: Record<string, string>
) {
	const url = `https://public.api.bsky.app/xrpc/${method}?${new URLSearchParams(params)}`;
	const current = pending.get(url);
	if (current) return current;
	if (pending.size >= 32) return;
	const result = readPublic(url).finally(() => pending.delete(url));
	pending.set(url, result);
	return result;
}

async function publicView({ actor, rkey }: Target) {
	const handle = isHandle(actor) ? actor.toLowerCase() : undefined;
	let did: unknown = actor;
	if (handle) {
		const resolution = await lookup('com.atproto.identity.resolveHandle', { handle });
		did = (resolution as { did?: unknown } | undefined)?.did;
	}
	if (!supportedDid(did)) return;
	type Author = { did?: string; handle?: string };
	const matches = (author?: Author) =>
		author?.did === did &&
		(!handle || (isHandle(author.handle) && author.handle.toLowerCase() === handle));
	if (!rkey) {
		const profile = (await lookup('app.bsky.actor.getProfile', { actor: did })) as
			Author | undefined;
		if (matches(profile)) return { did, data: profile };
	} else {
		const uri = `at://${did}/app.bsky.feed.post/${rkey}`;
		const data = (await lookup('app.bsky.feed.getPostThread', {
			uri,
			depth: '0',
			parentHeight: '0'
		})) as { thread?: { post?: { uri?: string; author?: Author } } } | undefined;
		const post = data?.thread?.post;
		if (post?.uri === uri && matches(post.author)) return { did, data };
	}
}

export async function statusResponse(id: string) {
	try {
		const identity = decodeStatusId(id);
		if (identity) {
			const view = await publicView({ actor: identity.did, rkey: identity.rkey });
			const status = view && blueskyStatus(view.data, site);
			if (status?.id === id) return Response.json(status, { headers: noStore });
		}
	} catch {
		// Do not distinguish lookup errors, moderation and missing posts.
	}
	return new Response('Not found', { status: 404, headers: noStore });
}

export function previewResponse(
	request: Request,
	path: string,
	assets: Assets,
	card?: ProfileCard
) {
	if (request.method !== 'GET' || !crawler.test(request.headers.get('user-agent') ?? '')) return;
	const target = page(path);
	if (target) return renderPage(target, assets, card);
}

async function renderPage(target: Target, assets: Assets, card?: ProfileCard) {
	let html = '<!doctype html><html><head><title>atmo.social</title></head><body></body></html>';
	const headers = new Headers();
	try {
		const shell = await assets.fetch(new Request(`${site.origin}/`));
		if (shell.status === 200 && /^text\/html\b/i.test(shell.headers.get('content-type') ?? '')) {
			shell.headers.forEach((value, key) => headers.set(key, value));
			html = await shell.text();
			const view = await publicView(target);
			if (view) {
				let preview = target.rkey
					? blueskyPostPreview(view.data, site)
					: blueskyProfilePreview(view.data, site);
				if (preview && target.rkey) preview.activityUrl = activityUrl(view.data, site);
				else if (preview && card) preview = blueskyProfilePreview(view.data, site, card(view.did));
				if (preview) html = rewritePreviewHead(html, preview, site);
			}
		}
	} catch {
		// Keep the generic shell, even on a timeout or malformed upstream response.
	}
	for (const name of [
		'content-length',
		'content-encoding',
		'content-range',
		'accept-ranges',
		'digest',
		'content-digest',
		'repr-digest',
		'content-md5',
		'etag',
		'last-modified',
		'expires',
		'cdn-cache-control',
		'cloudflare-cdn-cache-control'
	])
		headers.delete(name);
	headers.set('cache-control', 'no-store');
	headers.set('content-type', 'text/html; charset=utf-8');
	return new Response(html, { headers });
}
