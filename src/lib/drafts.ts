import { get, post } from './api.js';
import { blueskyLinkPreview } from '@atmo-dev/kit';
import { videoSize, type PostDraft, type ReplyRule } from './compose.js';
import type { PostView } from './types.js';

/**
 * Drafts are stored with the account, so they follow you between devices. Attached files
 * are not uploaded: a draft only names them, and the files stay in this browser. On
 * another device a draft opens with its text and without its media.
 */
export type DraftSummary = {
	id: string;
	updatedAt: string;
	text: string;
	posts: number;
	media: number;
	/** Media that was attached on a different device. */
	missing: number;
	raw: any;
};
export type ComposerState = {
	posts: PostDraft[];
	quote?: PostView;
	languages: string[];
	replyRules?: ReplyRule[];
	allowQuotes: boolean;
};

// ── Local files ──────────────────────────────────────────────────────────────

const DB = 'atmo-social-drafts';
const STORE = 'media';
let database: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
	database ??= new Promise((resolve, reject) => {
		const request = indexedDB.open(DB, 1);
		request.onupgradeneeded = () => request.result.createObjectStore(STORE);
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
	return database;
}
async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>) {
	const db = await open();
	return new Promise<T>((resolve, reject) => {
		const request = fn(db.transaction(STORE, mode).objectStore(STORE));
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}
const putFile = (path: string, file: File) => run('readwrite', (s) => s.put(file, path));
const getFile = (path: string) =>
	run<File | undefined>('readonly', (s) => s.get(path)).catch(() => undefined);
const dropFile = (path: string) => run('readwrite', (s) => s.delete(path)).catch(() => {});
const hasFile = async (path: string) =>
	(await run<number>('readonly', (s) => s.count(path)).catch(() => 0)) > 0;

function device() {
	let id = localStorage.getItem('atmo-social:device');
	if (!id) localStorage.setItem('atmo-social:device', (id = crypto.randomUUID()));
	return id;
}
const newPath = (name: string) => `${device()}/${crypto.randomUUID()}/${name}`.slice(0, 1024);

function paths(raw: any): string[] {
	return (raw?.posts ?? [])
		.flatMap((p: any) => [
			...(p.embedImages ?? []),
			...(p.embedGallery?.items ?? []),
			...(p.embedVideos ?? [])
		])
		.map((e: any) => e.localRef?.path)
		.filter(Boolean);
}

// ── Conversion ───────────────────────────────────────────────────────────────

const rule = (r: ReplyRule) =>
	r.type === 'list'
		? { $type: 'app.bsky.feed.threadgate#listRule', list: r.list }
		: { $type: `app.bsky.feed.threadgate#${r.type}Rule` };

async function toRecord(state: ComposerState) {
	const posts = [];
	for (const [index, draft] of state.posts.entries()) {
		const images = [];
		for (const image of draft.images) {
			const path = newPath(image.file.name);
			await putFile(path, image.file);
			images.push({ localRef: { path }, alt: image.alt || undefined });
		}
		const videos = [];
		if (draft.video) {
			const path = newPath(draft.video.file.name);
			await putFile(path, draft.video.file);
			const captions = [];
			for (const caption of draft.video.captions)
				captions.push({ lang: caption.lang, content: (await caption.file.text()).slice(0, 10000) });
			videos.push({ localRef: { path }, alt: draft.video.alt || undefined, captions });
		}
		const external = draft.gif?.uri ?? draft.link?.uri;
		posts.push({
			text: draft.text,
			labels: draft.label
				? { $type: 'com.atproto.label.defs#selfLabels', values: [{ val: draft.label }] }
				: undefined,
			embedImages: images.length && images.length <= 4 ? images : undefined,
			embedGallery: images.length > 4 ? { items: images } : undefined,
			embedVideos: videos.length ? videos : undefined,
			embedExternals: external ? [{ uri: external }] : undefined,
			embedRecords:
				index === 0 && state.quote
					? [{ record: { uri: state.quote.uri, cid: state.quote.cid } }]
					: undefined
		});
	}
	return {
		deviceId: device(),
		deviceName: navigator.platform || 'Web',
		posts,
		langs: state.languages.slice(0, 3),
		threadgateAllow: state.replyRules?.map(rule),
		postgateEmbeddingRules: state.allowQuotes
			? undefined
			: [{ $type: 'app.bsky.feed.postgate#disableRule' }]
	};
}

function summarize(view: any, present: Set<string>): DraftSummary {
	const all = paths(view.draft);
	return {
		id: view.id,
		updatedAt: view.updatedAt,
		text: (view.draft.posts ?? []).map((p: any) => p.text).find((t: string) => t?.trim()) ?? '',
		posts: view.draft.posts?.length ?? 0,
		media: all.length,
		missing: all.filter((path) => !present.has(path)).length,
		raw: view.draft
	};
}

// ── API ──────────────────────────────────────────────────────────────────────

export async function listDrafts(): Promise<DraftSummary[]> {
	const { drafts } = await get('app.bsky.draft.getDrafts', { limit: 50 });
	const present = new Set<string>();
	for (const path of drafts.flatMap((d) => paths(d.draft)))
		if (await hasFile(path)) present.add(path);
	return drafts.map((view) => summarize(view, present));
}

/** Create a draft, or replace the one being edited. Returns its id. */
export async function saveDraft(
	state: ComposerState,
	id?: string,
	previous?: any
): Promise<string> {
	const draft = await toRecord(state);
	if (id) await post('app.bsky.draft.updateDraft', { draft: { id, draft } });
	else id = (await post('app.bsky.draft.createDraft', { draft })).id;
	// Files of the replaced version are no longer referenced.
	for (const path of paths(previous)) void dropFile(path);
	return id;
}

export async function deleteDraft(draft: Pick<DraftSummary, 'id' | 'raw'>) {
	await post('app.bsky.draft.deleteDraft', { id: draft.id });
	for (const path of paths(draft.raw)) void dropFile(path);
}

/** Rebuild composer state from a stored draft, with whatever media this device still has. */
export async function loadDraft(raw: any): Promise<ComposerState> {
	const posts: PostDraft[] = [];
	for (const p of raw.posts ?? []) {
		const draft: PostDraft = {
			id: crypto.randomUUID(),
			text: p.text ?? '',
			facets: [],
			images: [],
			label: p.labels?.values?.[0]?.val ?? ''
		};
		for (const image of [...(p.embedImages ?? []), ...(p.embedGallery?.items ?? [])]) {
			const file = await getFile(image.localRef?.path);
			if (file)
				draft.images.push({
					id: crypto.randomUUID(),
					file,
					url: URL.createObjectURL(file),
					alt: image.alt ?? ''
				});
		}
		const video = p.embedVideos?.[0];
		const file = video && (await getFile(video.localRef?.path));
		if (file)
			draft.video = {
				file,
				url: URL.createObjectURL(file),
				alt: video.alt ?? '',
				captions: (video.captions ?? []).map((c: any) => ({
					lang: c.lang,
					file: new File([c.content], `${c.lang}.vtt`, { type: 'text/vtt' })
				})),
				...(await videoSize(file))
			};
		const external: string | undefined = p.embedExternals?.[0]?.uri;
		if (external && !draft.images.length && !draft.video) {
			if (/^https:\/\/static\.klipy\.com\//.test(external)) {
				const url = new URL(external);
				draft.gif = {
					uri: external,
					title: 'GIF',
					alt: '',
					preview: url.origin + url.pathname,
					thumb: url.origin + url.pathname,
					width: Number(url.searchParams.get('ww')) || 1,
					height: Number(url.searchParams.get('hh')) || 1
				};
			} else draft.link = await blueskyLinkPreview(external);
		}
		posts.push(draft);
	}
	const quoted: string | undefined = raw.posts?.[0]?.embedRecords?.[0]?.record?.uri;
	let quote: PostView | undefined;
	if (quoted) {
		try {
			quote = (await get('app.bsky.feed.getPosts', { uris: [quoted] })).posts[0];
		} catch {
			/* the quoted post is gone */
		}
	}
	const rules: ReplyRule[] | undefined = raw.threadgateAllow?.map((r: any) =>
		r.$type?.endsWith('listRule')
			? { type: 'list', list: r.list }
			: { type: r.$type?.replace(/^.*#|Rule$/g, '') }
	);
	return {
		posts: posts.length ? posts : [],
		quote,
		languages: raw.langs ?? [],
		replyRules: rules,
		allowQuotes: !raw.postgateEmbeddingRules?.length
	};
}
