// Custom pages are routes of their own, written as code, under src/routes/pages/<slug>/.
// Each says what it is in its +page.ts, which is how the list of pages and the frame find it.

export type CustomPage = {
	title: string;
	description?: string;
	/** True keeps the app's navigation beside the page. */
	sidebar?: boolean;
};

const found = import.meta.glob<CustomPage>('/src/routes/pages/*/+page.ts', {
	eager: true,
	import: '_page'
});

export const customPages: (CustomPage & { slug: string; href: string })[] = Object.entries(found)
	.flatMap(([file, page]) => {
		const slug = /\/pages\/([^/[\]]+)\/\+page\.ts$/.exec(file)?.[1];
		return slug && page?.title ? [{ ...page, slug, href: `/pages/${slug}` }] : [];
	})
	.sort((a, b) => a.title.localeCompare(b.title));
