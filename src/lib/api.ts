import { Client, simpleFetchHandler, type FetchHandler } from '@atcute/client';
import type { XRPCProcedures, XRPCQueries } from '@atcute/lexicons/ambient';
import type {
	InferOutput,
	XRPCLexBodyParam,
	XRPCProcedureMetadata,
	XRPCQueryMetadata
} from '@atcute/lexicons/validations';
import type {} from '@atcute/bluesky';
import type {} from '@atcute/atproto';
import { parseRetryAfter } from './chat/poller.js';

export const APPVIEW = 'did:web:api.bsky.app#bsky_appview';
export const CHAT = 'did:web:api.bsky.chat#bsky_chat';
export const BSKY_LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';

type QueryOutput<K extends keyof XRPCQueries> =
	XRPCQueries[K] extends XRPCQueryMetadata<any, infer B extends XRPCLexBodyParam, any>
		? InferOutput<B['schema']>
		: unknown;
type ProcedureOutput<K extends keyof XRPCProcedures> =
	XRPCProcedures[K] extends XRPCProcedureMetadata<any, any, infer B extends XRPCLexBodyParam, any>
		? InferOutput<B['schema']>
		: unknown;

export class ApiError extends Error {
	constructor(
		public error: string,
		message: string | undefined,
		public status: number,
		/** How long the server asks to be left alone, in milliseconds. */
		public retryAfter?: number
	) {
		super(message || error);
	}
}

type Clients = { appview: Client; chat: Client; pds: Client; base: FetchHandler };

let labelers: string[] = [BSKY_LABELER];
const labeled =
	(handler: FetchHandler): FetchHandler =>
	(pathname, init) => {
		const headers = new Headers(init.headers);
		headers.set(
			'atproto-accept-labelers',
			labelers.map((did) => (did === BSKY_LABELER ? `${did};redact` : did)).join(', ')
		);
		return handler(pathname, { ...init, headers });
	};

const publicClient = new Client({
	handler: labeled(simpleFetchHandler({ service: 'https://public.api.bsky.app' }))
});
let clients: Clients | null = null;
let owner: string | null = null;
let login: unknown = null;
let loginCurrent: (() => boolean) | undefined;
/** Counts account changes, so a response for the previous account can be told apart. */
let epoch = 0;
const sameAccount = (started: number) => {
	if (started !== epoch) throw new ApiError('AccountChanged', 'The account changed', 409);
};

/** The account whose login requests are made with; null when signed out or not yet known. */
export const requestAccount = () => owner;

/** Called by the session when the signed-in account changes. */
export function setHandler(
	handler: { handle: FetchHandler } | null,
	did: string | null = null,
	generation: unknown = handler,
	current?: () => boolean
) {
	const replaced = owner !== null && owner === did && login !== generation;
	if (did !== owner || replaced) epoch++;
	login = generation;
	loginCurrent = current;
	owner = did;
	if (!handler) {
		clients = null;
		return;
	}
	const base: FetchHandler = (pathname, init) => handler.handle(pathname, init);
	clients = {
		appview: new Client({ handler: labeled(base), proxy: APPVIEW }),
		chat: new Client({ handler: base, proxy: CHAT }),
		pds: new Client({ handler: base }),
		base
	};
	return replaced;
}
export function setLabelers(dids: string[]) {
	labelers = [...new Set([BSKY_LABELER, ...dids])].slice(0, 20);
}
export const signedIn = () => clients !== null;

// Screens render from cache before the stored login has been restored; requests made in
// that window wait here instead of going out unauthenticated.
let authSettled: () => void = () => {};
const authPending = new Promise<void>((resolve) => (authSettled = resolve));
export const settleAuth = () => authSettled();
/** Wait until the initial stored login check has settled so `signedIn()` is accurate. */
export const waitForAuth = () => authPending;

function pick(nsid: string, proxy?: `${string}#${string}`): Client {
	if (!clients) {
		if (proxy || !nsid.startsWith('app.bsky.'))
			throw new ApiError('AuthRequired', 'Sign in to continue', 401);
		return publicClient;
	}
	if (proxy) return new Client({ handler: clients.base, proxy: proxy as any });
	if (nsid.startsWith('chat.bsky.')) return clients.chat;
	if (nsid.startsWith('com.atproto.')) return clients.pds;
	return clients.appview;
}

const failure = (res: {
	data: { error: string; message?: string };
	status: number;
	headers: Headers;
}) =>
	new ApiError(
		res.data.error,
		res.data.message,
		res.status,
		res.status === 429 ? (parseRetryAfter(res.headers) ?? 30_000) : undefined
	);

type Options = {
	signal?: AbortSignal;
	proxy?: `${string}#${string}`;
	account?: string;
	current?: () => boolean;
};

// Recheck viewer-bound requests after auth restoration, immediately before
// picking the client. A return to the same DID is still a different login.
function dispatch(nsid: string, requested: number, { account, current, proxy }: Options) {
	if (account !== undefined || current) {
		sameAccount(requested);
		if (loginCurrent && !loginCurrent())
			throw new ApiError('AccountChanged', 'The account changed', 409);
	}
	if ((account !== undefined && account !== owner) || (current && !current()))
		throw new ApiError('AccountChanged', 'The account changed', 409);
	return pick(nsid, proxy) as Client<any, any>;
}

export async function get<K extends keyof XRPCQueries & string>(
	nsid: K,
	params: Record<string, unknown> = {},
	options: Options = {}
): Promise<QueryOutput<K>> {
	// Drop undefined values so optional parameters can be passed through unconditionally.
	const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined));
	const requested = epoch;
	await authPending;
	const started = epoch;
	const client = dispatch(nsid, requested, options);
	const res = await client.get(nsid, { params: clean, signal: options.signal });
	// Never hand one account's data to screens and caches that now belong to another.
	sameAccount(started);
	if (!res.ok) throw failure(res);
	return res.data as QueryOutput<K>;
}

export async function post<K extends keyof XRPCProcedures & string>(
	nsid: K,
	input?: Record<string, unknown> | Blob,
	options: Options & { params?: Record<string, unknown> } = {}
): Promise<ProcedureOutput<K>> {
	const requested = epoch;
	await authPending;
	const started = epoch;
	const client = dispatch(nsid, requested, options);
	const res = await client.post(nsid, {
		input,
		params: options.params,
		signal: options.signal,
		// Many procedures return no body, which the JSON format rejects.
		as: 'blob'
	});
	sameAccount(started);
	if (!res.ok) throw failure(res);
	const body = res.data as Blob;
	const data = body.size ? JSON.parse(await body.text()) : undefined;
	sameAccount(started);
	return data as ProcedureOutput<K>;
}

export function errorMessage(e: unknown): string {
	if (e instanceof ApiError) {
		if (e.status === 401) return 'Sign in to continue';
		return e.message;
	}
	if (e instanceof Error) return e.name === 'TypeError' ? 'Network error' : e.message;
	return 'Something went wrong';
}

const dids = new Map<string, Promise<string>>();
/** Resolve a handle from a route to its DID; record URIs are only reliable with DIDs. */
export function resolveDid(actor: string): Promise<string> {
	if (actor.startsWith('did:')) return Promise.resolve(actor);
	let pending = dids.get(actor);
	if (!pending) {
		pending = fetch(
			`https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(actor)}`
		).then(async (res) => {
			const body = await res.json().catch(() => ({}));
			if (!res.ok || typeof body.did !== 'string')
				throw new ApiError('NotFound', 'Account not found', res.status);
			return body.did as string;
		});
		pending.catch(() => dids.delete(actor));
		dids.set(actor, pending);
	}
	return pending;
}
