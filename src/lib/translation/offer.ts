/**
 * Whether to offer a translation of a post, and from which language: only when it is not in
 * a language the reader reads. The record's `langs` decide when they name one language; when
 * they name none or several, the language detected on the device does, where there is one.
 */

/** A language tag reduced to its language: `en-US` and `en` are the same to a reader. */
export function base(tag: string): string {
	const language = tag.trim().toLowerCase().split(/[-_]/)[0];
	// Bokmål and Nynorsk read as Norwegian.
	return language === 'nb' || language === 'nn' ? 'no' : language;
}

const unique = (tags: readonly unknown[]) => [
	...new Set(tags.filter((tag): tag is string => typeof tag === 'string' && !!tag).map(base))
];

/** The languages the browser asks for, then those the reader posts in. */
export const readerLanguages = (browser: readonly string[], chosen: readonly string[]) =>
	unique([...browser, ...chosen]);

/** Detection is needed unless the record names exactly one language. */
export const needsDetection = (langs: unknown) =>
	unique(Array.isArray(langs) ? langs : []).length !== 1;

/** What detection looks at: the words, without addresses, mentions and tags. */
export const detectable = (text: string) =>
	text
		.replace(/https?:\/\/\S+/g, ' ')
		.replace(/(^|\s)[@#][^\s]+/g, ' ')
		.trim();

export type Detected = { detectedLanguage: string; confidence: number }[];

/** The detected language when the detector is sure enough; null when it is not. */
export function detectedLanguage(results: Detected): string | null {
	const top = results[0];
	if (!top || top.detectedLanguage === 'und' || top.confidence < 0.6) return null;
	return base(top.detectedLanguage);
}

/**
 * The language to translate a post from, null when there is nothing to offer, undefined when
 * that is not known (no `langs`, and nothing detected).
 *
 * `detected` is the detector's answer: a language, null when it could not tell, undefined when
 * it was not asked or is not there.
 */
export function postLanguage(
	langs: unknown,
	text: string,
	reader: readonly string[],
	detected?: string | null
): string | null | undefined {
	if (!/\p{L}/u.test(detectable(text))) return null;
	const foreign = (language: string) => (reader.includes(language) ? null : language);
	const tags = unique(Array.isArray(langs) ? langs : []);
	if (tags.length === 1) return foreign(tags[0]);
	if (detected) return foreign(detected);
	if (!tags.length) return undefined;
	// Several, without detection: a post that is partly in a language the reader reads is left.
	return tags.some((tag) => reader.includes(tag)) ? null : tags[0];
}
