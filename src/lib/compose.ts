import type { AppBskyFeedDefs } from '@atcute/bluesky';
import * as TID from '@atcute/tid';
import { get as getStore } from 'svelte/store';
import { get, post } from './api.js';
import { auth } from './atproto.js';
import { session } from './state/session.svelte.js';
import { atUri } from './util/uri.js';

type PostView = AppBskyFeedDefs.PostView;
type BlobRef = { $type: 'blob'; ref: { $link: string }; mimeType: string; size: number };

export type DraftImage = { file: File; url: string; alt: string; width: number; height: number };
export type DraftVideo = { file: File; url: string; alt: string; width: number; height: number };
export type LinkCard = { uri: string; title: string; description: string; image?: string };
export type ReplyRule = 'everyone' | 'nobody' | 'following' | 'followers' | 'mentioned';

export type Draft = {
	text: string;
	facets: unknown[];
	images: DraftImage[];
	video?: DraftVideo;
	link?: LinkCard;
	replyTo?: PostView;
	quote?: PostView;
	label?: string;
	languages: string[];
	replies: ReplyRule;
	allowQuotes: boolean;
};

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

/** Scale and re-encode an image to fit the record's blob size limit. */
export async function prepareImage(
	file: File
): Promise<{ blob: Blob; width: number; height: number }> {
	const image = await loadImage(file);
	const { naturalWidth: width, naturalHeight: height } = image;
	if (
		file.size <= MAX_IMAGE_BYTES &&
		Math.max(width, height) <= MAX_IMAGE_SIDE &&
		file.type !== 'image/heic'
	)
		return { blob: file, width, height };
	let scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(width, height));
	for (let quality = 0.9; ; quality -= 0.1) {
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(width * scale);
		canvas.height = Math.round(height * scale);
		canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
		const blob = await new Promise<Blob | null>((resolve) =>
			canvas.toBlob(resolve, 'image/jpeg', quality)
		);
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
		body: file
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

/** Link preview metadata for a URL in the post text. */
export async function fetchLinkCard(
	uri: string,
	signal?: AbortSignal
): Promise<LinkCard | undefined> {
	try {
		const res = await fetch(`https://cardyb.bsky.app/v1/extract?url=${encodeURIComponent(uri)}`, {
			signal
		});
		if (!res.ok) return;
		const data = await res.json();
		if (data.error) return;
		return {
			uri,
			title: String(data.title ?? ''),
			description: String(data.description ?? ''),
			image: typeof data.image === 'string' && data.image ? data.image : undefined
		};
	} catch {
		return;
	}
}

const ref = (p: PostView) => ({ uri: p.uri, cid: p.cid });

export async function publish(draft: Draft, onstatus: (text: string) => void): Promise<string> {
	const did = session.did!;
	let media: Record<string, unknown> | undefined;

	if (draft.images.length) {
		onstatus('Uploading images…');
		const images = [];
		for (const image of draft.images) {
			const prepared = await prepareImage(image.file);
			images.push({
				image: await uploadBlob(prepared.blob),
				alt: image.alt,
				aspectRatio: { width: prepared.width, height: prepared.height }
			});
		}
		media = { $type: 'app.bsky.embed.images', images };
	} else if (draft.video) {
		const video = await uploadVideo(draft.video.file, onstatus);
		media = {
			$type: 'app.bsky.embed.video',
			video,
			alt: draft.video.alt || undefined,
			aspectRatio:
				draft.video.width && draft.video.height
					? { width: draft.video.width, height: draft.video.height }
					: undefined
		};
	} else if (draft.link) {
		let thumb: BlobRef | undefined;
		if (draft.link.image) {
			try {
				const res = await fetch(draft.link.image);
				if (res.ok) {
					const file = new File([await res.blob()], 'thumb');
					thumb = await uploadBlob((await prepareImage(file)).blob);
				}
			} catch {
				/* The card still works without a thumbnail. */
			}
		}
		media = {
			$type: 'app.bsky.embed.external',
			external: {
				uri: draft.link.uri,
				title: draft.link.title,
				description: draft.link.description,
				thumb
			}
		};
	}

	const record = draft.quote && { $type: 'app.bsky.embed.record', record: ref(draft.quote) };
	const embed =
		record && media
			? { $type: 'app.bsky.embed.recordWithMedia', record, media }
			: (record ?? media);

	let reply: Record<string, unknown> | undefined;
	if (draft.replyTo) {
		const parent = draft.replyTo.record as { reply?: { root?: { uri: string; cid: string } } };
		reply = { root: parent.reply?.root ?? ref(draft.replyTo), parent: ref(draft.replyTo) };
	}

	onstatus('Posting…');
	const rkey = TID.now();
	const uri = atUri(did, 'app.bsky.feed.post', rkey);
	const createdAt = new Date().toISOString();
	const writes: Record<string, unknown>[] = [
		{
			$type: 'com.atproto.repo.applyWrites#create',
			collection: 'app.bsky.feed.post',
			rkey,
			value: {
				$type: 'app.bsky.feed.post',
				text: draft.text,
				facets: draft.facets.length ? draft.facets : undefined,
				langs: draft.languages.length ? draft.languages.slice(0, 3) : undefined,
				embed,
				reply,
				labels:
					draft.label && media
						? { $type: 'com.atproto.label.defs#selfLabels', values: [{ val: draft.label }] }
						: undefined,
				createdAt
			}
		}
	];
	// Reply rules belong to the thread root, so replies cannot set their own.
	if (!draft.replyTo && draft.replies !== 'everyone') {
		const rule = (name: string) => ({ $type: `app.bsky.feed.threadgate#${name}Rule` });
		writes.push({
			$type: 'com.atproto.repo.applyWrites#create',
			collection: 'app.bsky.feed.threadgate',
			rkey,
			value: {
				$type: 'app.bsky.feed.threadgate',
				post: uri,
				allow:
					draft.replies === 'nobody'
						? []
						: [
								rule(
									draft.replies === 'mentioned'
										? 'mention'
										: draft.replies === 'followers'
											? 'follower'
											: 'following'
								)
							],
				createdAt
			}
		});
	}
	if (!draft.allowQuotes) {
		writes.push({
			$type: 'com.atproto.repo.applyWrites#create',
			collection: 'app.bsky.feed.postgate',
			rkey,
			value: {
				$type: 'app.bsky.feed.postgate',
				post: uri,
				embeddingRules: [{ $type: 'app.bsky.feed.postgate#disableRule' }],
				createdAt
			}
		});
	}
	await post('com.atproto.repo.applyWrites', { repo: did, writes });
	return uri;
}
