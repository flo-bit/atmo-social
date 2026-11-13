import { get, post, signedIn } from './api.js';
import { DISCOVER } from './state/prefs.js';

/**
 * Interaction reports for custom feeds. Feeds that declare `acceptsInteractions` learn
 * which posts were shown and engaged with, which is how algorithmic feeds avoid repeats
 * and tune themselves. Events are batched and sent to the feed's own service.
 */
export type Feedback = { feed: string; feedContext?: string; reqId?: string };
type Event =
	| 'interactionSeen'
	| 'interactionLike'
	| 'interactionRepost'
	| 'interactionReply'
	| 'interactionQuote'
	| 'clickthroughItem'
	| 'requestLess'
	| 'requestMore';

// Third-party feeds only get what they could infer anyway; richer signals go to Discover.
const OPEN = new Set<Event>([
	'interactionSeen',
	'interactionLike',
	'interactionRepost',
	'interactionReply',
	'interactionQuote'
]);

type Generator = { did: string; accepts: boolean };
const generators = new Map<string, Promise<Generator | null>>();

function generator(feed: string): Promise<Generator | null> {
	let pending = generators.get(feed);
	if (!pending) {
		pending = get('app.bsky.feed.getFeedGenerator', { feed })
			.then(({ view }) => ({
				did: view.did,
				accepts: feed === DISCOVER || view.acceptsInteractions === true
			}))
			.catch(() => {
				generators.delete(feed);
				return null;
			});
		generators.set(feed, pending);
	}
	return pending;
}

type Interaction = { item: string; event: string; feedContext?: string; reqId?: string };
const queues = new Map<string, Interaction[]>();
const sent = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;

async function flush() {
	clearTimeout(timer);
	timer = undefined;
	const batches = [...queues];
	queues.clear();
	for (const [feed, interactions] of batches) {
		const info = await generator(feed);
		if (!info?.accepts || !signedIn()) continue;
		// Delivery is best effort; a feed being down must never affect the app.
		void post(
			'app.bsky.feed.sendInteractions',
			{ feed, interactions },
			{ proxy: `${info.did}#bsky_fg` }
		).catch(() => {});
	}
}

export function report(feedback: Feedback | undefined, item: string, event: Event) {
	if (!feedback || !signedIn()) return;
	if (feedback.feed !== DISCOVER && !OPEN.has(event)) return;
	const key = `${feedback.feed}|${item}|${event}|${feedback.feedContext ?? ''}|${feedback.reqId ?? ''}`;
	// "Seen" is reported once per request that served the post.
	if (sent.has(key)) return;
	sent.add(key);
	if (sent.size > 5000) sent.clear();
	const queue = queues.get(feedback.feed) ?? [];
	queue.push({
		item,
		event: `app.bsky.feed.defs#${event}`,
		feedContext: feedback.feedContext,
		reqId: feedback.reqId
	});
	queues.set(feedback.feed, queue);
	// Explicit requests should take effect on the next refresh; the rest can wait.
	if (event === 'requestLess' || event === 'requestMore') void flush();
	else timer ??= setTimeout(flush, 10_000);
}

if (typeof document !== 'undefined')
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'hidden' && queues.size) void flush();
	});
