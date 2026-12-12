import { isCanonicalResourceUri, isDid, isHandle, isRecordKey } from '@atcute/lexicons/syntax';
import {
	activityUrl,
	blueskyPostPreview,
	blueskyStatus,
	decodeStatusId,
	rewritePreviewHead
} from '@atmo-dev/kit/og';
import {
	budget,
	feedView,
	profileView,
	site,
	type Env,
	type Generator,
	type Profile,
	type Renderer
} from './cards.js';

const crawler =
	/bot\b|crawler|spider|facebookexternalhit|whatsapp|telegram|discord|slack|mastodon|bluesky|cardyb|iframely|embedly|skypeuripreview|vkshare|pinterest|linkpreview|messagesextension/i;
const maxBytes = 256 * 1024;
const noStore = { 'cache-control': 'no-store' };

type Target = { actor: string; kind: 'profile' | 'feed' | 'post'; rkey?: string };

function supportedDid(value: unknown): value is string {
	return (
		isDid(value) &&
		(/^did:plc:[a-z2-7]{24}$/.test(value) ||
			(value.startsWith('did:web:') && isHandle(value.slice(8))))
	);
}

function page(path: string): Target | undefined {
	const match = /^\/profile\/([^/]+)(?:\/(post|feed)\/([^/]+))?$/.exec(path);
	if (!match) return;
	try {
		const actor = decodeURIComponent(match[1]);
		const rkey = match[3] && decodeURIComponent(match[3]);
		if ((!isHandle(actor) && !supportedDid(actor)) || (rkey && !isRecordKey(rkey))) return;
		return { actor, rkey, kind: match[2] === 'feed' ? 'feed' : rkey ? 'post' : 'profile' };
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
		| 'app.bsky.feed.getFeedGenerator'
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

type Threadgate = { record?: { hiddenReplies?: unknown } };

// A depth-zero thread can carry the gate at either level. Never infer visibility
// from one list alone, or treat a malformed supplied list as empty.
function allowsReply(gate: Threadgate | undefined, uri: string) {
	const hidden = gate?.record?.hiddenReplies;
	return (
		hidden === undefined ||
		(Array.isArray(hidden) &&
			hidden.length <= 300 &&
			hidden.every((item) => isCanonicalResourceUri(item) && item !== uri))
	);
}

async function publicView({ actor, kind, rkey }: Target) {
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
	if (kind === 'profile') {
		const profile = (await lookup('app.bsky.actor.getProfile', { actor: did })) as
			Profile | undefined;
		if (profile && matches(profile)) return profileView(profile);
	} else if (kind === 'feed' && rkey) {
		const feed = `at://${did}/app.bsky.feed.generator/${rkey}`;
		const response = (await lookup('app.bsky.feed.getFeedGenerator', { feed })) as
			{ isValid?: boolean; isOnline?: boolean; view?: Generator } | undefined;
		const view = response?.view;
		if (
			response?.isValid === true &&
			response.isOnline === true &&
			view?.uri === feed &&
			matches(view.creator)
		)
			return feedView(view, rkey);
	} else if (kind === 'post' && rkey) {
		const uri = `at://${did}/app.bsky.feed.post/${rkey}`;
		const data = (await lookup('app.bsky.feed.getPostThread', {
			uri,
			depth: '0',
			parentHeight: '0'
		})) as
			| {
					threadgate?: Threadgate;
					thread?: { post?: { uri?: string; author?: Author; threadgate?: Threadgate } };
			  }
			| undefined;
		const post = data?.thread?.post;
		if (
			post?.uri === uri &&
			matches(post.author) &&
			allowsReply(data?.threadgate, uri) &&
			allowsReply(post.threadgate, uri)
		)
			return { data };
	}
}

// Charge one request per valid preview target, before any public reads. The edge
// provides the key; never forward or retain it, or fall back to caller-supplied headers.
async function admitted(request: Request, env: Env) {
	const key = request.headers.get('CF-Connecting-IP');
	if (!key || !env.PREVIEW_LIMIT) return false;
	try {
		return (await env.PREVIEW_LIMIT.limit({ key })).success === true;
	} catch {
		return false;
	}
}

function limited() {
	return new Response(null, { status: 429, headers: { ...noStore, 'retry-after': '60' } });
}

export async function statusResponse(request: Request, env: Env, id: string) {
	try {
		const identity = decodeStatusId(id);
		if (identity) {
			if (!(await admitted(request, env))) return limited();
			const view = await publicView({ kind: 'post', actor: identity.did, rkey: identity.rkey });
			const status = view && 'data' in view ? blueskyStatus(view.data, site) : undefined;
			if (status?.id === id) return Response.json(status, { headers: noStore });
		}
	} catch {
		// Do not distinguish lookup errors, moderation and missing posts.
	}
	return new Response('Not found', { status: 404, headers: noStore });
}

export async function cardResponse(request: Request, path: string, env: Env, render: Renderer) {
	const match = /^\/api\/og\/(profile|feed)\/([^/]+)(?:\/([^/]+))?\.jpg$/.exec(path);
	if (match && (match[1] === 'feed') === !!match[3]) {
		const target = page(`/profile/${match[2]}${match[3] ? `/feed/${match[3]}` : ''}`);
		if (target && supportedDid(target.actor)) {
			if (request.method !== 'GET' && request.method !== 'HEAD')
				return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
			if (!(await admitted(request, env))) return limited();
			try {
				const view = await publicView(target);
				if (view && 'card' in view) return await render(request, env, view.card);
			} catch {
				// No fallback to a previously cached image on failed visibility checks.
			}
		}
	}
	return new Response(null, { status: 404, headers: noStore });
}

export function previewResponse(request: Request, path: string, env: Env, render?: Renderer) {
	if (request.method !== 'GET' || !crawler.test(request.headers.get('user-agent') ?? '')) return;
	const target = page(path);
	if (target && env.ASSETS) return renderPage(request, target, env, !!render && !!budget(env));
}

async function renderPage(request: Request, target: Target, env: Env, generate: boolean) {
	let html = '<!doctype html><html><head><title>atmo.social</title></head><body></body></html>';
	const headers = new Headers();
	try {
		const shell = await env.ASSETS!.fetch(new Request(`${site.origin}/`));
		if (shell.status === 200 && /^text\/html\b/i.test(shell.headers.get('content-type') ?? '')) {
			shell.headers.forEach((value, key) => headers.set(key, value));
			html = await shell.text();
			const view = (await admitted(request, env)) ? await publicView(target) : undefined;
			if (view && 'data' in view) {
				const preview = blueskyPostPreview(view.data, site);
				if (preview) preview.activityUrl = activityUrl(view.data, site);
				html = rewritePreviewHead(html, preview, site);
			} else if (view) {
				const preview = view.preview;
				if (generate) {
					preview.image = {
						url: site.origin + view.path,
						type: 'image/jpeg',
						width: 1200,
						height: 630,
						alt: preview.title
					};
					preview.large = true;
				}
				html = rewritePreviewHead(html, preview, site);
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
