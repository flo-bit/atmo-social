import type { Component } from 'svelte';

/** The link a post carries, as the app view returns it. */
export type External = { uri: string; title?: string; description?: string; thumb?: string };

export type EmbedProps<Ref> = {
	/** What `match` extracted from the link. */
	ref: Ref;
	external: External;
	/** Call when the content cannot be shown; the ordinary link card takes over. */
	onfail: () => void;
};

/**
 * A richer rendering for links to a particular kind of record or page. Matching is done
 * on the URL alone, so it works for posts made from any client.
 */
export type EmbedHandler<Ref = any> = {
	id: string;
	/** Return a reference when this handler can render the link, otherwise null. */
	match: (url: URL, external: External) => Ref | null;
	/** Loaded on first use, so an embed costs nothing until one is on screen. */
	load: () => Promise<{ default: Component<EmbedProps<Ref>> }>;
};
