import { getContext, setContext } from 'svelte';

/** The link a post carries, as the app view returns it. */
export type External = { uri: string; title?: string; description?: string; thumb?: string };

const key = Symbol('external');
/** The post's own preview of the link, for embeds that fall back to its title or image. */
export const setExternal = (external: () => External) => setContext(key, external);
export const getExternal = () => getContext<(() => External) | undefined>(key);
