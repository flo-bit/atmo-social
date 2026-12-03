/** A blank picture for a card whose account's media is covered: the card's own grey shows. */
export const COVERED = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

/** A stream or video with its pictures taken out, for an account whose media is covered. */
export function coveredStream<
	T extends { author: { avatar?: string }; record: { thumb?: unknown } }
>(item: T): T {
	return {
		...item,
		author: { ...item.author, avatar: undefined },
		record: { ...item.record, thumb: undefined }
	};
}
