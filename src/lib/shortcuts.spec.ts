import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	goto: vi.fn(),
	compose: vi.fn(),
	shortcuts: { open: false },
	session: { signedIn: true }
}));

vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
vi.mock('./state/session.svelte.js', () => ({ session: mocks.session }));
vi.mock('./state/ui.svelte.js', () => ({
	compose: mocks.compose,
	shortcuts: mocks.shortcuts
}));

const { keyboardShortcuts } = await import('./shortcuts.js');

type FakeEl = {
	tag: string;
	attrs: Record<string, string>;
	tabIndex: number;
	offsetParent: object | null;
	top: number;
	bottom: number;
	parent: FakeEl | null;
	children: FakeEl[];
	events: CustomEvent[];
	hasAttribute(name: string): boolean;
	getAttribute(name: string): string | null;
	getBoundingClientRect(): { top: number; bottom: number; height: number };
	contains(other: unknown): boolean;
	closest(selector: string): FakeEl | null;
	querySelector(selector: string): FakeEl | null;
	querySelectorAll(selector: string): FakeEl[];
	focus(opts?: { preventScroll?: boolean }): void;
	dispatchEvent(event: CustomEvent): boolean;
};

function matches(el: FakeEl, selector: string): boolean {
	return selector.split(',').some((part) => {
		const s = part.trim();
		if (s === 'article[data-post-uri]')
			return el.tag === 'article' && el.hasAttribute('data-post-uri');
		if (s === 'article[data-feed-row]')
			return el.tag === 'article' && el.hasAttribute('data-feed-row');
		if (s === '[data-post-actions]') return el.hasAttribute('data-post-actions');
		if (s === 'a') return el.tag === 'a';
		return false;
	});
}

function makeEl(
	tag: string,
	attrs: Record<string, string> = {},
	{
		top = 100,
		bottom = 200,
		visible = true
	}: { top?: number; bottom?: number; visible?: boolean } = {}
): FakeEl {
	const el: FakeEl = {
		tag,
		attrs,
		tabIndex: attrs.tabindex ? Number(attrs.tabindex) : -1,
		offsetParent: visible ? {} : null,
		top,
		bottom,
		parent: null,
		children: [],
		events: [],
		hasAttribute: (name) => name in attrs,
		getAttribute: (name) => attrs[name] ?? null,
		getBoundingClientRect: () => ({ top: el.top, bottom: el.bottom, height: el.bottom - el.top }),
		contains(other) {
			if (other === el) return true;
			return el.children.some((child) => child.contains(other));
		},
		closest(selector) {
			let cur: FakeEl | null = el;
			while (cur) {
				if (matches(cur, selector)) return cur;
				cur = cur.parent;
			}
			return null;
		},
		querySelector(selector) {
			return el.querySelectorAll(selector)[0] ?? null;
		},
		querySelectorAll(selector) {
			const out: FakeEl[] = [];
			const walk = (node: FakeEl) => {
				for (const child of node.children) {
					if (matches(child, selector)) out.push(child);
					walk(child);
				}
			};
			walk(el);
			return out;
		},
		focus() {
			(globalThis as any).document.activeElement = el;
		},
		dispatchEvent(event: CustomEvent) {
			el.events.push(event);
			return true;
		}
	};
	return el;
}

function append(parent: FakeEl, child: FakeEl) {
	child.parent = parent;
	parent.children.push(child);
	return child;
}

function installDom(rows: FakeEl[]) {
	const listeners = new Map<string, Set<(event: any) => void>>();
	const doc = {
		activeElement: null as FakeEl | null,
		addEventListener(type: string, fn: (event: any) => void) {
			const set = listeners.get(type) ?? new Set();
			set.add(fn);
			listeners.set(type, set);
		},
		removeEventListener(type: string, fn: (event: any) => void) {
			listeners.get(type)?.delete(fn);
		},
		querySelector: () => null,
		querySelectorAll(selector: string) {
			if (selector.includes('data-page-header')) return [];
			return rows.filter((row) => matches(row, selector));
		},
		fire(type: string, event: any) {
			for (const fn of listeners.get(type) ?? []) fn(event);
		}
	};
	vi.stubGlobal('document', doc);
	vi.stubGlobal('scrollY', 0);
	vi.stubGlobal('scrollTo', vi.fn());
	return doc;
}

function keyEvent(key: string, target: FakeEl | null) {
	const event = {
		key,
		target,
		defaultPrevented: false,
		isComposing: false,
		metaKey: false,
		ctrlKey: false,
		altKey: false,
		repeat: false,
		preventDefault() {
			event.defaultPrevented = true;
		}
	};
	return event;
}

beforeEach(() => {
	mocks.goto.mockReset();
	mocks.compose.mockReset();
	mocks.shortcuts.open = false;
	mocks.session.signedIn = true;
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('keyboardShortcuts across posts and Atmosphere rows', () => {
	it('steps across post rows and Atmosphere rows with J and K in order', () => {
		const post1 = makeEl(
			'article',
			{
				'data-post-uri': 'at://did:plc:a/app.bsky.feed.post/1',
				'data-prefetch': '/profile/a/post/1'
			},
			{ top: 20, bottom: 120 }
		);
		const atmo1 = makeEl(
			'article',
			{ 'data-feed-row': '', 'data-atmosphere-uri': 'at://did:plc:b/site.standard.document/1' },
			{ top: 130, bottom: 250 }
		);
		const post2 = makeEl(
			'article',
			{
				'data-post-uri': 'at://did:plc:a/app.bsky.feed.post/2',
				'data-prefetch': '/profile/a/post/2'
			},
			{ top: 260, bottom: 360 }
		);
		const doc = installDom([post1, atmo1, post2]);
		const stop = keyboardShortcuts();

		try {
			doc.fire('keydown', keyEvent('j', null));
			expect(doc.activeElement).toBe(post1);

			doc.fire('keydown', keyEvent('j', doc.activeElement));
			expect(doc.activeElement).toBe(atmo1);

			doc.fire('keydown', keyEvent('j', doc.activeElement));
			expect(doc.activeElement).toBe(post2);

			doc.fire('keydown', keyEvent('k', doc.activeElement));
			expect(doc.activeElement).toBe(atmo1);

			doc.fire('keydown', keyEvent('k', doc.activeElement));
			expect(doc.activeElement).toBe(post1);
		} finally {
			stop();
		}
	});

	it('runs post actions on posts and safely no-ops on Atmosphere rows', () => {
		const post1 = makeEl('article', { 'data-post-uri': 'at://did:plc:a/app.bsky.feed.post/1' });
		const actions = append(post1, makeEl('div', { 'data-post-actions': '' }));
		const atmo1 = makeEl('article', {
			'data-feed-row': '',
			'data-atmosphere-uri': 'at://did:plc:b/social.grain.gallery/1'
		});
		const doc = installDom([post1, atmo1]);
		const stop = keyboardShortcuts();

		try {
			const likePost = keyEvent('l', post1);
			doc.fire('keydown', likePost);
			expect(likePost.defaultPrevented).toBe(true);
			expect(actions.events.map((e) => e.detail)).toEqual(['like']);

			for (const key of ['l', 'r', 't', 'q', 'b']) {
				const ev = keyEvent(key, atmo1);
				doc.fire('keydown', ev);
				expect(ev.defaultPrevented).toBe(false);
			}
			expect(atmo1.events).toEqual([]);

			const enterAtmo = keyEvent('Enter', atmo1);
			doc.fire('keydown', enterAtmo);
			expect(mocks.goto).not.toHaveBeenCalled();
		} finally {
			stop();
		}
	});
});
