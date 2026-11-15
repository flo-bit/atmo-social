// What a custom page is built from. Pages import from here and from nowhere deeper.
export { default as Page } from './Page.svelte';
export { default as Section } from './Section.svelte';
export { default as Card } from './Card.svelte';
export { default as Stats } from './Stats.svelte';
export { default as Heatmap } from './Heatmap.svelte';
export { default as BarChart } from './BarChart.svelte';
export { default as LineChart } from './LineChart.svelte';
export { default as Load } from './Load.svelte';
export { authorPosts, repoRecords, countBy, dayOf, postedAt, sum, top } from './data.js';
export type { RepoRecord } from './data.js';
export type { CustomPage } from './custom.js';

// The sections of preset pages, usable here too.
export { default as Hero } from '../sites/blocks/Hero.svelte';
export { default as Links } from '../sites/blocks/Links.svelte';
export { default as Posts } from '../sites/blocks/Posts.svelte';
export { default as Events } from '../sites/blocks/Events.svelte';
export { default as People } from '../sites/blocks/People.svelte';
export { default as Markdown } from '../sites/blocks/TextBlock.svelte';
export { loadEvents, loadPeople, loadPosts, loadProfile } from '../sites/sources.js';
