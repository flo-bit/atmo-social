import {
	AutoTokenizer,
	env,
	pipeline,
	type FeatureExtractionPipeline,
	type PreTrainedTokenizer
} from '@huggingface/transformers';
import {
	EMBEDDINGS,
	MODELS,
	type EmbedEvent,
	type EmbedModel,
	type EmbedRequest,
	type Found,
	type Indexed,
	type Loaded
} from './models.js';

// Turns posts into vectors and finds the ones nearest a query, off the page's thread.
// Models are fetched once and kept in this browser, as are the vectors worked out.

const CACHE = 'atmo-social-models';
env.allowLocalModels = false;
env.cacheKey = CACHE;

const send = (message: EmbedEvent) => postMessage(message);
type Runner = { embed: (texts: string[]) => Promise<Float32Array> };
type Vectors = { uris: string[]; at: Map<string, number>; data: Float32Array };

let did = '';
let stopped = false;
const runners = new Map<string, Promise<Runner>>();
const vectors = new Map<string, Vectors>();
const model = (id: string): EmbedModel => {
	const found = MODELS.find((each) => each.id === id);
	if (!found) throw new Error('Unknown model');
	return found;
};

// Storage: one entry per account and model.

let db: Promise<IDBDatabase> | undefined;
const database = () =>
	(db ??= new Promise<IDBDatabase>((resolve, reject) => {
		const opening = indexedDB.open(EMBEDDINGS, 1);
		opening.onupgradeneeded = () => opening.result.createObjectStore('vectors');
		opening.onsuccess = () => {
			// A reset deletes the database; holding on to it would block that.
			opening.result.onversionchange = () => {
				opening.result.close();
				db = undefined;
			};
			resolve(opening.result);
		};
		opening.onerror = () => reject(opening.error);
	}));
async function kept(id: string): Promise<Vectors> {
	const dims = model(id).dims;
	const fresh = (): Vectors => ({ uris: [], at: new Map(), data: new Float32Array(1024 * dims) });
	try {
		const store = (await database()).transaction('vectors').objectStore('vectors');
		const saved = await new Promise<{ uris: string[]; data: Float32Array } | undefined>(
			(resolve, reject) => {
				const request = store.get([did, id]);
				request.onsuccess = () => resolve(request.result);
				request.onerror = () => reject(request.error);
			}
		);
		if (!saved || saved.data.length !== saved.uris.length * dims) return fresh();
		return {
			uris: saved.uris,
			at: new Map(saved.uris.map((uri, index) => [uri, index])),
			data: saved.data
		};
	} catch {
		return fresh();
	}
}
async function keep(id: string) {
	const held = vectors.get(id);
	if (!held) return;
	try {
		const data = held.data.slice(0, held.uris.length * model(id).dims);
		const tx = (await database()).transaction('vectors', 'readwrite');
		tx.objectStore('vectors').put({ uris: held.uris, data }, [did, id]);
	} catch {
		/* worked out again another time */
	}
}

// Models.

/** A file from the hub, kept in this browser after its first download. */
async function file(url: string, progress: (loaded: number, total: number) => void) {
	const cache = await caches.open(CACHE).catch(() => undefined);
	const hit = await cache?.match(url);
	if (hit) return new Uint8Array(await hit.arrayBuffer());
	const response = await fetch(url);
	if (!response.ok || !response.body) throw new Error('The model could not be downloaded');
	const total = Number(response.headers.get('content-length')) || 0;
	const chunks: Uint8Array[] = [];
	let loaded = 0;
	const reader = response.body.getReader();
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		chunks.push(value);
		progress((loaded += value.length), total);
	}
	const bytes = new Uint8Array(loaded);
	let at = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, at);
		at += chunk.length;
	}
	await cache?.put(url, new Response(bytes)).catch(() => {});
	return bytes;
}

const unit = (vector: Float32Array) => {
	let length = 0;
	for (const value of vector) length += value * value;
	length = Math.sqrt(length) || 1;
	for (let index = 0; index < vector.length; index++) vector[index] /= length;
};

/**
 * A static model (model2vec): one vector per word piece, kept as a plain table. A text's
 * vector is the mean of its pieces' vectors.
 */
async function staticRunner(spec: EmbedModel): Promise<Runner> {
	const [bytes, tokenizer] = await Promise.all([
		file(`https://huggingface.co/${spec.repo}/resolve/main/model.safetensors`, (loaded, total) =>
			send({ model: spec.id, downloaded: loaded, total })
		),
		AutoTokenizer.from_pretrained(spec.repo) as Promise<PreTrainedTokenizer>
	]);
	// safetensors: the header's length, the header, then the numbers themselves.
	const header = Number(new DataView(bytes.buffer).getBigUint64(0, true));
	const described = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + header))) as {
		embeddings: { dtype: string; shape: [number, number]; data_offsets: [number, number] };
	};
	const { dtype, shape, data_offsets } = described.embeddings;
	if (dtype !== 'F32' || shape[1] !== spec.dims) throw new Error('Unexpected model file');
	const start = 8 + header + data_offsets[0];
	const table = new Float32Array(bytes.slice(start, start + shape[0] * shape[1] * 4).buffer);
	const unknown = tokenizer.unk_token_id;
	return {
		async embed(texts) {
			const out = new Float32Array(texts.length * spec.dims);
			texts.forEach((text, row) => {
				const vector = out.subarray(row * spec.dims, (row + 1) * spec.dims);
				let pieces = 0;
				for (const piece of tokenizer.encode(text, { add_special_tokens: false })) {
					if (piece === unknown || piece >= shape[0]) continue;
					const from = piece * spec.dims;
					for (let index = 0; index < spec.dims; index++) vector[index] += table[from + index];
					pieces++;
				}
				if (pieces) unit(vector);
			});
			return out;
		}
	};
}

async function transformerRunner(spec: EmbedModel): Promise<Runner> {
	const files = new Map<string, [loaded: number, total: number]>();
	// Not every GPU computes in 16 bits; those take the full-size weights, twice the download.
	let dtype: 'q8' | 'fp16' | 'fp32' | undefined = spec.dtype;
	if (spec.device === 'webgpu') {
		const adapter = await (
			navigator as { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }
		).gpu?.requestAdapter();
		if (!adapter) throw new Error('No GPU available');
		if (!adapter.features.has('shader-f16')) dtype = 'fp32';
	}
	const extractor = (await pipeline('feature-extraction', spec.repo, {
		dtype,
		device: spec.device,
		progress_callback: (info) => {
			if (info.status !== 'progress') return;
			files.set(info.file, [info.loaded, info.total]);
			let downloaded = 0;
			let total = 0;
			for (const [loaded, size] of files.values()) {
				downloaded += loaded;
				total += size;
			}
			send({ model: spec.id, downloaded, total });
		}
	})) as FeatureExtractionPipeline;
	// One text at a time through a model: runs must not overlap.
	let busy: Promise<unknown> = Promise.resolve();
	return {
		embed(texts) {
			const run = busy.then(async () => {
				const output = await extractor(texts, { pooling: spec.pooling, normalize: true });
				return output.data as Float32Array;
			});
			busy = run.catch(() => {});
			return run;
		}
	};
}

function runner(id: string): Promise<Runner> {
	let made = runners.get(id);
	if (!made) {
		const spec = model(id);
		made = spec.kind === 'static' ? staticRunner(spec) : transformerRunner(spec);
		made.catch(() => runners.delete(id));
		runners.set(id, made);
	}
	return made;
}

async function load(id: string): Promise<Loaded> {
	const started = performance.now();
	if (!vectors.has(id)) vectors.set(id, await kept(id));
	const ready = await runner(id);
	// The first run sets a model up; it is part of loading.
	await ready.embed(['warm up']);
	return { count: vectors.get(id)!.uris.length, loadMs: performance.now() - started };
}

// Indexing.

async function index(id: string, items: { uri: string; text: string }[]): Promise<Indexed> {
	const spec = model(id);
	const ready = await runner(id);
	const held = vectors.get(id) ?? (await kept(id));
	vectors.set(id, held);
	stopped = false;
	const todo = items.filter((item) => !held.at.has(item.uri));
	const batch = spec.kind === 'static' ? 256 : spec.device === 'webgpu' ? 32 : 8;
	const started = performance.now();
	let done = 0;
	let reported = started;
	// Newest first, in groups whose texts are of similar length so that little is padded.
	for (let from = 0; from < todo.length && !stopped; from += batch * 8) {
		const group = todo.slice(from, from + batch * 8).sort((a, b) => a.text.length - b.text.length);
		for (let at = 0; at < group.length && !stopped; at += batch) {
			const part = group.slice(at, at + batch);
			const made = await ready.embed(part.map((item) => item.text));
			const needed = (held.uris.length + part.length) * spec.dims;
			if (needed > held.data.length) {
				const grown = new Float32Array(Math.max(needed, held.data.length * 2));
				grown.set(held.data);
				held.data = grown;
			}
			held.data.set(made.subarray(0, part.length * spec.dims), held.uris.length * spec.dims);
			for (const item of part) {
				held.at.set(item.uri, held.uris.length);
				held.uris.push(item.uri);
			}
			done += part.length;
			const now = performance.now();
			if (now - reported > 500) {
				reported = now;
				send({ model: id, count: held.uris.length, rate: (done * 1000) / (now - started) });
				// Lets a stop or a search in.
				await new Promise((resolve) => setTimeout(resolve));
			}
		}
	}
	await keep(id);
	return { count: held.uris.length, done, ms: performance.now() - started, stopped };
}

async function search(id: string, q: string, limit: number): Promise<Found> {
	const spec = model(id);
	const held = vectors.get(id);
	if (!held?.uris.length) return { uris: [], scores: [], embedMs: 0, scanMs: 0 };
	const started = performance.now();
	const query = (await (await runner(id)).embed([(spec.queryPrefix ?? '') + q])).subarray(
		0,
		spec.dims
	);
	const embedded = performance.now();
	// Every vector is compared; at this size that is quicker than any index would be to build.
	const count = held.uris.length;
	const scores = new Float32Array(count);
	const { data } = held;
	for (let row = 0, from = 0; row < count; row++, from += spec.dims) {
		let score = 0;
		for (let index = 0; index < spec.dims; index++) score += data[from + index] * query[index];
		scores[row] = score;
	}
	const best = Array.from({ length: count }, (_, row) => row)
		.sort((a, b) => scores[b] - scores[a])
		.slice(0, limit);
	return {
		uris: best.map((row) => held.uris[row]),
		scores: best.map((row) => scores[row]),
		embedMs: embedded - started,
		scanMs: performance.now() - embedded
	};
}

async function forget(id: string) {
	vectors.delete(id);
	try {
		(await database()).transaction('vectors', 'readwrite').objectStore('vectors').delete([did, id]);
	} catch {
		/* nothing kept */
	}
}

function handle(message: EmbedRequest): unknown {
	switch (message.type) {
		case 'open':
			did = message.did;
			return;
		case 'load':
			return load(message.model);
		case 'index':
			return index(message.model, message.items);
		case 'stop':
			stopped = true;
			return;
		case 'search':
			return search(message.model, message.q, message.limit);
		case 'forget':
			return forget(message.model);
	}
}

addEventListener('message', (event: MessageEvent<EmbedRequest & { id: number }>) => {
	const { id, ...message } = event.data;
	void Promise.resolve()
		.then(() => handle(message as EmbedRequest))
		.then(
			(result) => send({ id, result }),
			(error) => send({ id, error: error instanceof Error ? error.message : String(error) })
		);
});
