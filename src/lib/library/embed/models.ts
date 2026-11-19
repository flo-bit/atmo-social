import type { Doc } from '../doc.js';

// The models tried for finding kept posts by meaning, and what the page and the worker
// that runs them say to each other. This is a trial: one of them is to be chosen.

export type EmbedModel = {
	id: string;
	label: string;
	/** Where its files are, on the Hugging Face hub. */
	repo: string;
	/**
	 * `static` adds up one stored vector per word piece, which takes no time to speak of;
	 * `transformer` reads the text as a whole, which is slower and understands more.
	 */
	kind: 'static' | 'transformer';
	device: 'wasm' | 'webgpu';
	/** Which of the model's files is used: 8-bit weights for the processor, 16-bit for the GPU. */
	dtype?: 'q8' | 'fp16';
	pooling?: 'mean' | 'cls';
	/** Put before a query, for models trained to tell questions from passages. */
	queryPrefix?: string;
	dims: number;
	/** Download size in megabytes. */
	size: number;
};

const PASSAGES = 'Represent this sentence for searching relevant passages: ';
const transformers: Omit<EmbedModel, 'device' | 'dtype' | 'size'>[] = [
	{
		id: 'minilm',
		label: 'all-MiniLM-L6-v2',
		repo: 'Xenova/all-MiniLM-L6-v2',
		kind: 'transformer',
		pooling: 'mean',
		dims: 384
	},
	{
		id: 'arctic-xs',
		label: 'snowflake-arctic-embed-xs',
		repo: 'Snowflake/snowflake-arctic-embed-xs',
		kind: 'transformer',
		pooling: 'cls',
		queryPrefix: PASSAGES,
		dims: 384
	},
	{
		id: 'bge-small',
		label: 'bge-small-en-v1.5',
		repo: 'Xenova/bge-small-en-v1.5',
		kind: 'transformer',
		pooling: 'cls',
		queryPrefix: PASSAGES,
		dims: 384
	}
];
const sizes: Record<string, { q8: number; fp16: number }> = {
	minilm: { q8: 23, fp16: 45 },
	'arctic-xs': { q8: 23, fp16: 45 },
	'bge-small': { q8: 34, fp16: 67 }
};

export const MODELS: EmbedModel[] = [
	{
		id: 'potion-8m',
		label: 'potion-base-8M',
		repo: 'minishlab/potion-base-8M',
		kind: 'static',
		device: 'wasm',
		dims: 256,
		size: 31
	},
	{
		id: 'potion-32m',
		label: 'potion-retrieval-32M',
		repo: 'minishlab/potion-retrieval-32M',
		kind: 'static',
		device: 'wasm',
		dims: 512,
		size: 131
	},
	...transformers.map((model): EmbedModel => ({
		...model,
		device: 'wasm',
		dtype: 'q8',
		size: sizes[model.id].q8
	})),
	...transformers.map((model): EmbedModel => ({
		...model,
		id: `${model.id}-gpu`,
		label: `${model.label} (GPU)`,
		device: 'webgpu',
		dtype: 'fp16',
		size: sizes[model.id].fp16
	}))
];

/** What of a post is read for its meaning: its own words, then what it quotes and shows. */
export function embedText(doc: Doc): string {
	return [doc.text, doc.quote, doc.card, doc.alt]
		.filter((part) => part?.trim())
		.join('\n')
		.slice(0, 800);
}

export const EMBEDDINGS = 'atmo-social-embeddings';

export type EmbedRequest =
	| { type: 'open'; did: string }
	/** Fetches a model, or takes it from this device, and the vectors kept for it. */
	| { type: 'load'; model: string }
	/** Works out vectors for the posts that have none yet, until done or stopped. */
	| { type: 'index'; model: string; items: { uri: string; text: string }[] }
	| { type: 'stop' }
	| { type: 'search'; model: string; q: string; limit: number }
	| { type: 'forget'; model: string };

export type Loaded = { count: number; loadMs: number };
export type Indexed = { count: number; done: number; ms: number; stopped: boolean };
export type Found = { uris: string[]; scores: number[]; embedMs: number; scanMs: number };
export type EmbedEvent =
	| { id: number; result?: unknown; error?: string }
	| { model: string; downloaded: number; total: number }
	| { model: string; count: number; rate: number };
