import { describe, expect, it } from 'vitest';
import { describeSite, normaliseSite } from './types.js';

const page = (sections: unknown[], extra: Record<string, unknown> = {}) =>
	normaliseSite({ name: 'Test', sections, ...extra });

describe('normaliseSite', () => {
	it('accepts every kind of section and fills in defaults', () => {
		const site = page([
			{ type: 'hero', heading: ' Hello ', links: [{ label: 'Go', url: 'https://example.com' }] },
			{ type: 'text', markdown: 'Some **text**' },
			{ type: 'links', items: [{ label: 'In the app', url: '/search' }] },
			{ type: 'profile', actor: 'alice.example' },
			{ type: 'posts', source: { sources: [{ type: 'author', actor: '@alice.example' }] } },
			{ type: 'events', source: { sort: 'popular' }, view: 'calendar', limit: 500 },
			{ type: 'people', actors: ['@alice.example', 'bob.example'] },
			{
				type: 'records',
				source: { repo: 'alice.example', collection: 'sh.tangled.repo' },
				fields: { title: 'name' }
			}
		]);
		expect(site.sections.map((section) => section.type)).toHaveLength(8);
		const [hero, , , , posts, events, people] = site.sections;
		expect(hero).toMatchObject({ id: 's0', heading: 'Hello' });
		expect(posts).toMatchObject({ view: 'list', limit: 10 });
		expect(posts.type === 'posts' && posts.source.sources[0]).toEqual({
			type: 'author',
			actor: 'alice.example'
		});
		expect(events).toMatchObject({
			view: 'calendar',
			limit: 100,
			source: { when: 'upcoming', sort: 'popular' }
		});
		expect(people).toMatchObject({ actors: ['alice.example', 'bob.example'] });
		expect(site.sidebar).toBeUndefined();
	});

	it('rejects what it cannot show', () => {
		expect(() => normaliseSite({ sections: [{ type: 'text', markdown: 'a' }] })).toThrow(/name/);
		expect(() => page([])).toThrow(/sections/);
		expect(() => page([{ type: 'carousel' }])).toThrow(/section is/);
		expect(() => page([{ type: 'hero' }])).toThrow(/heading/);
		expect(() => page([{ type: 'text', markdown: 'a' }], { theme: { accent: 'neon' } })).toThrow(
			/accent/
		);
	});

	it('keeps links to the web and to the app, and nothing else', () => {
		const link = (url: string) => page([{ type: 'links', items: [{ label: 'x', url }] }]);
		expect(() => link('javascript:alert(1)')).toThrow(/https/);
		expect(() => link('//evil.example')).toThrow(/https/);
		expect(() => link('http://plain.example')).toThrow(/https/);
		expect(link('/pages').sections).toHaveLength(1);
	});
});

describe('describeSite', () => {
	it('uses the description, or names what the page holds', () => {
		expect(describeSite(page([{ type: 'text', markdown: 'a' }], { description: 'About me' }))).toBe(
			'About me'
		);
		expect(
			describeSite(
				page([{ type: 'text', markdown: 'a' }, { type: 'events' }, { type: 'text', markdown: 'b' }])
			)
		).toBe('text, events');
	});
});
