/**
 * Mixing several lists into one. Every source keeps its own order and gets a share of the
 * result in proportion to its weight: a source's share is its weight over the sum of all.
 */

/** The amounts a source can be set to; the middle is where sources start. */
export const MIN_WEIGHT = 1;
export const MAX_WEIGHT = 10;
export const MID_WEIGHT = 5;

/** Each weight as a fraction of the whole. */
export function shares(weights: number[]): number[] {
	const total = weights.reduce((sum, weight) => sum + weight, 0);
	return weights.map((weight) => (total > 0 ? weight / total : 1 / weights.length));
}

/**
 * Weights brought onto the scale they are set on. Sources without one are in the middle,
 * and weights from outside the scale keep their proportions as far as it allows.
 */
export function levels(weights: (number | undefined)[]): number[] {
	const known = weights.filter((weight): weight is number => weight !== undefined);
	if (!known.length) return weights.map(() => MID_WEIGHT);
	const filled = weights.map((weight) => weight ?? 1);
	const scale = filled.every((weight) => weight >= MIN_WEIGHT && weight <= MAX_WEIGHT)
		? 1
		: MAX_WEIGHT / Math.max(...filled);
	// In tenths, the steps a slider has; a slider shows any other amount in the wrong place.
	return filled.map((weight) => Math.max(MIN_WEIGHT, Math.round(weight * scale * 10) / 10));
}

/** Shares as whole percentages that add up to 100. */
export function percents(weights: number[]): number[] {
	// Rounded first, so that 35 does not become 34.999… and then 34.
	const exact = shares(weights).map((share) => Math.round(share * 1e8) / 1e6);
	const whole = exact.map(Math.floor);
	let left = 100 - whole.reduce((sum, value) => sum + value, 0);
	// What rounding down lost goes to those that lost most.
	const order = exact.map((value, i) => [value - whole[i], i]).sort((a, b) => b[0] - a[0]);
	for (const [, i] of order) if (left-- > 0) whole[i]++;
	return whole;
}

/** The weight a new source starts with: about an equal share. */
export const newWeight = (weights: number[]) =>
	weights.length
		? Math.round((weights.reduce((sum, weight) => sum + weight, 0) / weights.length) * 10) / 10
		: MID_WEIGHT;

export type BlendPage<T> = {
	items: T[];
	cursor?: string;
	/** Nothing yet: the source is skipped for this page and asked again, at the same cursor, on the next. */
	later?: boolean;
};
export type BlendSource<T> = {
	weight: number;
	fetch: (cursor: string | undefined) => Promise<BlendPage<T>>;
	/**
	 * A source the mix cannot do without: its failures come out of `page()` instead of
	 * ending it, so the page can be asked for again.
	 */
	required?: boolean;
};

type Feeding<T> = BlendSource<T> & {
	queue: T[];
	cursor: string | undefined;
	done: boolean;
	credit: number;
};

const PAGE = 30;
/** Pages asked of one source in a row when they bring nothing new. */
const TRIES = 3;

/**
 * Takes turns between sources by weight. A source is only asked for more when everything
 * it gave has been used, and an item several sources have is taken from the first to reach it.
 */
export class Blender<T> {
	#sources: Feeding<T>[];
	#key: (item: T) => string;
	#seen = new Set<string>();
	#reached = false;

	constructor(sources: BlendSource<T>[], key: (item: T) => string) {
		this.#sources = sources.map((source) => ({
			...source,
			weight: source.weight > 0 ? source.weight : 1,
			queue: [],
			cursor: undefined,
			done: false,
			credit: 0
		}));
		this.#key = key;
	}

	/**
	 * Whether the source could add anything. A source that fails counts as finished, unless
	 * it is required: then the error is thrown and the source stays where it was.
	 */
	async #fill(source: Feeding<T>): Promise<boolean> {
		for (let attempt = 0; attempt < TRIES && !source.done && !source.queue.length; attempt++) {
			let page: BlendPage<T>;
			try {
				page = await source.fetch(source.cursor);
			} catch (error) {
				if (source.required) throw error;
				source.done = true;
				break;
			}
			this.#reached = true;
			if (page.later) break;
			// An unchanged or missing cursor ends a source.
			source.done = !page.cursor || page.cursor === source.cursor;
			source.cursor = page.cursor;
			source.queue = page.items.filter((item) => !this.#seen.has(this.#key(item)));
		}
		return source.queue.length > 0;
	}

	/** The next items, each with the index of the source it came from. */
	async page(size = PAGE): Promise<{ items: { item: T; source: number }[]; done: boolean }> {
		const items: { item: T; source: number }[] = [];
		// Sources that had nothing new this time are left out until the next page.
		const waiting = new Set<Feeding<T>>();
		while (items.length < size) {
			for (const source of this.#sources)
				while (source.queue.length && this.#seen.has(this.#key(source.queue[0])))
					source.queue.shift();
			const dry = this.#sources.filter(
				(source) => !source.done && !source.queue.length && !waiting.has(source)
			);
			if (dry.length) {
				// Every source is waited for, so none is still filling when the page is asked again.
				const failed = (
					await Promise.allSettled(
						dry.map(async (source) => {
							if (!(await this.#fill(source))) waiting.add(source);
						})
					)
				).find((result) => result.status === 'rejected');
				if (failed) {
					// What this page took goes back, to be taken again when it is asked for again.
					for (const { item, source } of items.reverse()) {
						this.#seen.delete(this.#key(item));
						this.#sources[source].queue.unshift(item);
					}
					throw failed.reason;
				}
				continue;
			}
			const ready = this.#sources.filter((source) => source.queue.length);
			if (!ready.length) break;
			// Whoever is furthest behind its share goes next, which spreads every source evenly.
			const total = ready.reduce((sum, source) => sum + source.weight, 0);
			let next = ready[0];
			for (const source of ready) {
				source.credit += source.weight;
				if (source.credit > next.credit) next = source;
			}
			next.credit -= total;
			const item = next.queue.shift()!;
			this.#seen.add(this.#key(item));
			items.push({ item, source: this.#sources.indexOf(next) });
		}
		if (!this.#reached) throw new Error('This feed could not be loaded.');
		return {
			items,
			done: this.#sources.every((source) => source.done && !source.queue.length)
		};
	}
}
