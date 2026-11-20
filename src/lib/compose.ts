import type { AppBskyFeedDefs } from '@atcute/bluesky';
import type { ComposerPost, ComposerReplyRule } from '@atmo-dev/kit';
import * as TID from '@atcute/tid';
import { get as getStore } from 'svelte/store';
import { get, post } from './api.js';
import { auth } from './atproto.js';
import { session } from './state/session.svelte.js';
import { stripImage, stripVideo } from './strip-metadata.js';
import { atUri } from './util/uri.js';

type PostView = AppBskyFeedDefs.PostView;
type BlobRef = { $type: 'blob'; ref: { $link: string }; mimeType: string; size: number };

/** One post of the thread being written. */
export type PostDraft = ComposerPost;
/** Who may reply. `undefined` is everyone; an empty list is nobody. */
export type ReplyRule = ComposerReplyRule;
export type ThreadOptions = {
	replyTo?: PostView;
	quote?: PostView;
	languages: string[];
	replyRules?: ReplyRule[];
	allowQuotes: boolean;
};

/** Up to four images use the classic embed; more become a gallery. */
export const MAX_IMAGES = 10;

const MAX_IMAGE_BYTES = 950_000;
const MAX_IMAGE_SIDE = 2000;

function loadImage(file: Blob | File): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const image = new Image();
		const url = URL.createObjectURL(file);
		image.onload = () => (URL.revokeObjectURL(url), resolve(image));
		image.onerror = () => (URL.revokeObjectURL(url), reject(new Error('Could not read image')));
		image.src = url;
	});
}

const encode = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
	new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/**
 * A picture without its location, camera and time, for uploads that are otherwise sent as
 * they are. One that is shown rotated by its metadata is redrawn upright instead.
 */
export async function withoutMetadata(blob: Blob): Promise<Blob> {
	const clean = await stripImage(blob);
	if (!clean) return blob;
	if (clean.orientation === 1) return clean.blob;
	const image = await loadImage(blob);
	const canvas = document.createElement('canvas');
	canvas.width = image.naturalWidth;
	canvas.height = image.naturalHeight;
	canvas.getContext('2d')!.drawImage(image, 0, 0);
	const png = blob.type === 'image/png';
	return (await encode(canvas, png ? 'image/png' : 'image/jpeg', 0.92)) ?? clean.blob;
}

/**
 * Scale and re-encode an image to fit the record's blob size limit. Its metadata (location,
 * camera, time) never leaves the device: an image that already fits has it removed from
 * its bytes, and a redrawn one does not carry it.
 */
export async function prepareImage(
	file: File
): Promise<{ blob: Blob; width: number; height: number }> {
	const image = await loadImage(file);
	const { naturalWidth: width, naturalHeight: height } = image;
	if (
		file.size <= MAX_IMAGE_BYTES &&
		Math.max(width, height) <= MAX_IMAGE_SIDE &&
		file.type !== 'image/heic'
	) {
		const clean = await stripImage(file);
		// Formats without readable metadata sections, such as GIF, go as they are.
		if (!clean) return { blob: file, width, height };
		if (clean.orientation === 1) return { blob: clean.blob, width, height };
		// The rotation was part of the metadata; drawing it applies the rotation.
	}
	let scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(width, height));
	for (let quality = 0.9; ; quality -= 0.1) {
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(width * scale);
		canvas.height = Math.round(height * scale);
		canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
		const blob = await encode(canvas, 'image/jpeg', quality);
		if (blob && blob.size <= MAX_IMAGE_BYTES)
			return { blob, width: canvas.width, height: canvas.height };
		if (quality <= 0.5) {
			if (scale < 0.2) throw new Error('Image is too large');
			scale *= 0.75;
			quality = 0.9;
		}
	}
}

export async function uploadBlob(blob: Blob): Promise<BlobRef> {
	const res = await post('com.atproto.repo.uploadBlob', blob);
	return res.blob as unknown as BlobRef;
}

export function videoSize(file: File): Promise<{ width: number; height: number }> {
	return new Promise((resolve) => {
		const video = document.createElement('video');
		const url = URL.createObjectURL(file);
		const done = (width: number, height: number) => (
			URL.revokeObjectURL(url),
			resolve({ width, height })
		);
		video.onloadedmetadata = () => done(video.videoWidth, video.videoHeight);
		video.onerror = () => done(0, 0);
		video.src = url;
	});
}

const VIDEO_SERVICE = 'https://video.bsky.app';

/** Upload through the video service, which transcodes and stores the blob on the PDS. */
async function uploadVideo(file: File, onstatus: (text: string) => void): Promise<BlobRef> {
	const pds = getStore(auth.user).agent?.session.info.aud;
	if (!pds) throw new Error('Sign in to continue');
	const { token } = await get('com.atproto.server.getServiceAuth', {
		aud: `did:web:${new URL(pds).hostname}`,
		lxm: 'com.atproto.repo.uploadBlob',
		exp: Math.floor(Date.now() / 1000) + 60 * 30
	});
	onstatus('Uploading video…');
	const url = new URL('/xrpc/app.bsky.video.uploadVideo', VIDEO_SERVICE);
	url.searchParams.set('did', session.did!);
	url.searchParams.set('name', `${TID.now()}.${file.name.split('.').pop() || 'mp4'}`);
	const res = await fetch(url, {
		method: 'POST',
		headers: { authorization: `Bearer ${token}`, 'content-type': file.type || 'video/mp4' },
		body: await stripVideo(file)
	});
	const body = await res.json().catch(() => ({}));
	// A re-upload of an already processed video reports its existing job.
	let job = body.jobStatus ?? body;
	if (!res.ok && !job?.jobId) throw new Error(body.message || 'Video upload failed');
	onstatus('Processing video…');
	for (let attempt = 0; attempt < 300; attempt++) {
		if (job.blob) return job.blob as BlobRef;
		if (job.state === 'JOB_STATE_FAILED') throw new Error(job.error || 'Video processing failed');
		await new Promise((resolve) => setTimeout(resolve, 1500));
		const status = await fetch(
			`${VIDEO_SERVICE}/xrpc/app.bsky.video.getJobStatus?jobId=${encodeURIComponent(job.jobId)}`
		);
		job = (await status.json()).jobStatus ?? job;
	}
	throw new Error('Video processing timed out');
}

const ref = (p: { uri: string; cid: string }) => ({ uri: p.uri, cid: p.cid });

async function mediaEmbed(
	draft: PostDraft,
	onstatus: (text: string) => void
): Promise<Record<string, unknown> | undefined> {
	if (draft.images.length) {
		onstatus('Uploading images…');
		const images = [];
		for (const image of draft.images.slice(0, MAX_IMAGES)) {
			const prepared = await prepareImage(image.file);
			images.push({
				image: await uploadBlob(prepared.blob),
				alt: image.alt,
				aspectRatio: { width: prepared.width, height: prepared.height }
			});
		}
		return images.length <= 4
			? { $type: 'app.bsky.embed.images', images }
			: {
					$type: 'app.bsky.embed.gallery',
					items: images.map((image) => ({ $type: 'app.bsky.embed.gallery#image', ...image }))
				};
	}
	if (draft.video) {
		const video = await uploadVideo(draft.video.file, onstatus);
		const captions = [];
		for (const caption of draft.video.captions)
			captions.push({
				lang: caption.lang,
				file: await uploadBlob(new Blob([await caption.file.text()], { type: 'text/vtt' }))
			});
		return {
			$type: 'app.bsky.embed.video',
			video,
			alt: draft.video.alt || undefined,
			captions: captions.length ? captions : undefined,
			aspectRatio:
				draft.video.width && draft.video.height
					? { width: draft.video.width, height: draft.video.height }
					: undefined
		};
	}
	const card = draft.gif
		? {
				uri: draft.gif.uri,
				title: draft.gif.title,
				// The prefix tells readers whether the description was written by the poster.
				description: draft.gif.alt.trim()
					? `Alt: ${draft.gif.alt.trim()}`
					: `ALT: ${draft.gif.title}`,
				image: draft.gif.thumb
			}
		: draft.link;
	if (!card) return;
	let thumb: BlobRef | undefined;
	if (card.image) {
		try {
			const res = await fetch(card.image);
			if (res.ok) {
				// The type has to come along: the server refuses an upload without one.
				const blob = await res.blob();
				const file = new File([blob], 'thumb', { type: blob.type });
				thumb = await uploadBlob((await prepareImage(file)).blob);
			}
		} catch {
			/* The card still works without a thumbnail. */
		}
	}
	return {
		$type: 'app.bsky.embed.external',
		external: { uri: card.uri, title: card.title, description: card.description, thumb }
	};
}

// The repository is fixed when publishing starts: if the account changes part-way through a
// thread, the remaining writes are refused instead of continuing as the other account.
const create = (did: string, collection: string, rkey: string, record: Record<string, unknown>) =>
	post('com.atproto.repo.createRecord', {
		repo: did,
		collection,
		rkey,
		record: { $type: collection, ...record }
	});

/**
 * Publish one or more posts as a thread and return the URI of the first. Posts are written
 * in order because each needs the reference of the one before it.
 */
export async function publishThread(
	drafts: PostDraft[],
	options: ThreadOptions,
	onstatus: (text: string) => void
): Promise<string> {
	const did = session.did!;
	const replyRoot =
		options.replyTo &&
		((options.replyTo.record as { reply?: { root?: { uri: string; cid: string } } }).reply?.root ??
			ref(options.replyTo));
	let root: { uri: string; cid: string } | undefined;
	let parent: { uri: string; cid: string } | undefined = options.replyTo && ref(options.replyTo);

	for (const [index, draft] of drafts.entries()) {
		const prefix = drafts.length > 1 ? `${index + 1}/${drafts.length}: ` : '';
		const media = await mediaEmbed(draft, (text) => onstatus(prefix + text));
		const record =
			index === 0 && options.quote
				? { $type: 'app.bsky.embed.record', record: ref(options.quote) }
				: undefined;
		const embed =
			record && media
				? { $type: 'app.bsky.embed.recordWithMedia', record, media }
				: (record ?? media);

		onstatus(prefix + 'Posting…');
		const rkey = TID.now();
		const createdAt = new Date().toISOString();
		const result = await create(did, 'app.bsky.feed.post', rkey, {
			text: draft.text,
			facets: draft.facets.length ? draft.facets : undefined,
			langs: options.languages.length ? options.languages.slice(0, 3) : undefined,
			embed,
			reply: parent ? { root: replyRoot ?? root ?? parent, parent } : undefined,
			labels:
				draft.label && media
					? { $type: 'com.atproto.label.defs#selfLabels', values: [{ val: draft.label }] }
					: undefined,
			createdAt
		});
		const uri = atUri(did, 'app.bsky.feed.post', rkey);
		// Reply rules belong to the thread root, so replies cannot set their own.
		if (index === 0 && !options.replyTo && options.replyRules)
			await create(did, 'app.bsky.feed.threadgate', rkey, {
				post: uri,
				allow: options.replyRules.map((rule) =>
					rule.type === 'list'
						? { $type: 'app.bsky.feed.threadgate#listRule', list: rule.list }
						: { $type: `app.bsky.feed.threadgate#${rule.type}Rule` }
				),
				createdAt
			});
		if (!options.allowQuotes)
			await create(did, 'app.bsky.feed.postgate', rkey, {
				post: uri,
				embeddingRules: [{ $type: 'app.bsky.feed.postgate#disableRule' }],
				createdAt
			});
		parent = { uri: result.uri, cid: result.cid };
		root ??= parent;
	}
	return root!.uri;
}
