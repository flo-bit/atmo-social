import { getContext, setContext } from 'svelte';

/** The link a post carries, as the app view returns it. */
export type External = {
	uri: string;
	title?: string;
	description?: string;
	thumb?: string;
	/** The post's media is covered: an embed shows no picture and nothing that plays. */
	covered?: boolean;
};

const key = Symbol('external');
/** The post's own preview of the link, for embeds that fall back to its title or image. */
export const setExternal = (external: () => External) => setContext(key, external);
export const getExternal = () => getContext<(() => External) | undefined>(key);
