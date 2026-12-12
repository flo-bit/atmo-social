<script lang="ts">
	import { avatarThumb, thumbSearch } from '#lib/util/avatar.js';
	import './layout.css';
	import { onMount, tick } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { holdNavigation, running as tiles } from '#lib/apps/tiles/index.js';
	import { page } from '$app/state';
	import {
		AccountMenu,
		IconButton,
		Icon,
		IconRail,
		LoginDialog,
		PhotoLightbox,
		PullToRefresh,
		swipeBack,
		createActorSearch,
		setLinkEmbeds,
		type IconRailItem
	} from '@atmo-dev/kit';
	import {
		Bell,
		ArrowLeft,
		LayoutTemplate,
		House,
		LogIn,
		MessageCircle,
		Search,
		Settings,
		SquarePen,
		UserRound
	} from '@sketchyicons/svelte';
	import { appEnabled, optionalApps } from '#lib/apps/index.js';
	import { appLinkEmbeds } from '#lib/embeds/index.js';
	import { auth } from '#lib/atproto.js';
	import { hasUnsentMessages } from '#lib/chat.js';
	import { publications } from '#lib/state/publications.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import Home from '#lib/components/Home.svelte';
	import Parallax from '#lib/parallax/Parallax.svelte';
	import ParallaxButton from '#lib/parallax/ParallaxButton.svelte';
	import { photoKey } from '#lib/parallax/source.js';
	import { warmComposer } from '#lib/components/composer/load.js';
	import ConnectionStatus from '#lib/components/ConnectionStatus.svelte';
	import { goBack, navigated } from '#lib/components/PageHeader.svelte';
	import ProfileHoverCard from '#lib/components/ProfileHoverCard.svelte';
	import Reporter from '#lib/components/Reporter.svelte';
	import Shortcuts from '#lib/components/Shortcuts.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import Toaster from '#lib/components/Toaster.svelte';
	import RpgActors from '#lib/rpg/RpgActors.svelte';
	import MiniPlayer from '#lib/apps/streamplace/MiniPlayer.svelte';
	import { navigateOnIntent, warmUp } from '#lib/prefetch.js';
	import { keyboardShortcuts, pasteToOpen } from '#lib/shortcuts.js';
	import { session } from '#lib/state/session.svelte.js';
	import {
		backs,
		chrome,
		chromeNavigated,
		compose,
		composer,
		drawer,
		hideChromeOnScroll,
		resume,
		lightbox,
		pullRefresh,
		refreshers,
		settings,
		showChromeAtTop
	} from '#lib/state/ui.svelte.js';
	import { customPages } from '#lib/pages/custom.js';
	import { PAGES_ENABLED } from '#lib/pages/enabled.js';
	import { phoneBar } from '#lib/nav.js';
	import { localSites } from '#lib/state/local-sites.svelte.js';
	import { refreshLibrary, startLibrary } from '#lib/state/library.svelte.js';
	import { preloadRepo, repoState } from '#lib/state/repo.svelte.js';
	import { profileHref } from '#lib/util/uri.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	// Links shown as what they point to are this app's cards wherever Kit draws text.
	setLinkEmbeds({ embeds: appLinkEmbeds });
	const small = new MediaQuery('(width < 40rem)', false);
	const searchActors = thumbSearch(createActorSearch());

	onMount(() => {
		session.start();
		const stopIntent = navigateOnIntent(document.body);
		const stopKeys = keyboardShortcuts();
		const stopPaste = pasteToOpen();
		return () => {
			stopIntent();
			stopKeys();
			stopPaste();
		};
	});
	// The main tabs keep their place: returning through the navigation resumes where you
	// left off, and choosing the tab you are already on goes to the top.
	const TABS = ['/', '/search', '/notifications', '/messages', '/feeds'];
	const positions = new Map<string, number>();
	// Whether the bars were hidden on each history entry, by the router's entry number.
	const bars = new Map<number, { hidden: boolean; topHidden: boolean }>();
	const entry = (): number | undefined => history.state?.['sveltekit:metadata']?.historyIndex;
	let here = entry();
	beforeNavigate((navigation) => {
		if (
			navigation.willUnload &&
			(hasUnsentMessages() || publications.items.some((entry) => entry.status !== 'sent'))
		) {
			navigation.cancel();
			return;
		}
		// A mini-app can add entries to the history. Left behind, each is a press of Back that
		// does nothing on this screen; so they are taken back first, and then the link is
		// followed. (Not for Back itself: the browser has already moved.)
		const to = navigation.to?.url;
		if (
			to &&
			!navigation.willUnload &&
			navigation.type !== 'popstate' &&
			holdNavigation(to, (url) => goto(url))
		) {
			navigation.cancel();
			return;
		}
		// No mini-app keeps running, or sounding, under another screen.
		tiles.stop();
		chromeNavigated();
		if (here !== undefined) bars.set(here, { hidden: chrome.hidden, topHidden: chrome.topHidden });
		// Going back shows a screen as it was left; the browser is already on that entry.
		const left = navigation.type === 'popstate' ? bars.get(entry() ?? -1) : undefined;
		if (left) Object.assign(chrome, left);
		// Every screen opens with its top bar, without bringing back the bottom controls. Only
		// the feed resumes as it was left.
		else chrome.topHidden = navigation.to?.url.pathname === '/' ? chrome.hidden : false;
		resume.pending =
			navigation.type === 'popstate' || !!positions.get(navigation.to?.url.pathname ?? '');
		const from = navigation.from?.url.pathname;
		if (!from || !TABS.includes(from)) return;
		if (navigation.to?.url.pathname === from) positions.delete(from);
		else positions.set(from, scrollY);
	});
	// While swiping back, iOS shows its picture of the previous screen only if the browser
	// restores scroll itself. In the router's manual mode it shows an empty page whenever the
	// two screens are scrolled differently. New history entries inherit the current mode.
	const ios = CSS.supports('-webkit-touch-callout', 'none');
	afterNavigate((navigation) => {
		if (ios) history.scrollRestoration = 'auto';
		here = entry();
		if (navigation.from && navigation.type !== 'popstate') navigated();
		chromeNavigated();
		// A screen that opens at its top has its bars, however the last one was left. Checked
		// once its position has been restored.
		void tick().then(() => requestAnimationFrame(() => requestAnimationFrame(showChromeAtTop)));
		const top = positions.get(navigation.to?.url.pathname ?? '');
		// Back and forward are restored by the router itself.
		if (!top || navigation.type === 'popstate' || navigation.type === 'enter') return;
		void tick().then(() => requestAnimationFrame(() => scrollTo({ top })));
	});

	$effect(() => {
		// Signed-out visitors have Search in the bar too; the account's tabs are skipped for them.
		if (session.ready) return warmUp();
	});

	// The lightbox shows a photo as large as the window allows, enlarging small ones (see its
	// class below).
	// A click on the photo itself closes the lightbox too, not only one beside it. Swipes
	// and drags end in a click as well; those are told apart by how far the pointer moved.
	$effect(() => {
		if (!lightbox.open) return;
		let start: { x: number; y: number } | null = null;
		const down = (event: PointerEvent) => (start = { x: event.clientX, y: event.clientY });
		const close = (event: MouseEvent) => {
			const target = event.target;
			const moved = start ? Math.hypot(event.clientX - start.x, event.clientY - start.y) : 0;
			start = null;
			if (
				moved < 8 &&
				!event.defaultPrevented &&
				target instanceof Element &&
				target.closest('[data-lightbox-photo]')
			)
				lightbox.open = false;
		};
		document.addEventListener('pointerdown', down, true);
		document.addEventListener('click', close);
		return () => {
			document.removeEventListener('pointerdown', down, true);
			document.removeEventListener('click', close);
		};
	});

	let path = $derived(page.url.pathname);
	let homeVisited = $state(false);
	$effect(() => {
		if (path === '/') homeVisited = true;
	});

	// Load and mount the editor after the first screen, rather than on the first click.
	let Composer = $state<typeof import('#lib/components/composer/Composer.svelte').default>();
	$effect(() => {
		if (!session.ready || !session.signedIn) return;
		void composer.open;
		let cancelled = false;
		void warmComposer()
			.then((component) => {
				if (!cancelled) Composer = component;
			})
			.catch(() => {
				if (!cancelled && composer.open) {
					composer.open = false;
					toast('Could not open the composer. Try again.');
				}
			});
		return () => {
			cancelled = true;
		};
	});
	// Fetch the account's whole repository once the app has settled, so pages that count
	// through it do not have to wait.
	$effect(() => {
		const did = session.did;
		if (!did) return;
		// The posts in it, and the saved ones, are then made searchable in the background.
		const timer = setTimeout(() => {
			preloadRepo(did);
			startLibrary(did);
		}, 2500);
		return () => clearTimeout(timer);
	});
	$effect(() => {
		if (repoState.version) refreshLibrary();
	});
	let own = $derived(session.profile ? profileHref(session.profile) : '/');
	const at = (prefix: string) => path === prefix || path.startsWith(prefix + '/');

	// Anyone's profile, and the lists of who follows whom under it; not posts, feeds or lists,
	// which are reached from everywhere.
	let onProfile = $derived(
		/^\/profile\/[^/]+(\/(followers|follows|known-followers))?\/?$/.test(path)
	);

	let items = $derived.by((): IconRailItem[] => {
		const home = { label: 'Home', icon: House, href: '/', active: path === '/' };
		const search = { label: 'Search', icon: Search, href: '/search', active: at('/search') };
		const settings = {
			label: 'Settings',
			icon: Settings,
			href: '/settings',
			active: at('/settings') || at('/moderation')
		};
		const pages = PAGES_ENABLED
			? [{ label: 'Pages', icon: LayoutTemplate, href: '/pages', active: at('/pages') }]
			: [];
		// Apps the reader switched on, each with a page of its own.
		const added = optionalApps.flatMap((app) =>
			app.page && appEnabled(app)
				? [{ label: app.label, icon: app.icon, href: app.page, active: at(app.page) }]
				: []
		);
		if (!session.signedIn)
			return [home, search, ...added, ...(localSites.items.length ? pages : []), settings];
		return [
			home,
			search,
			{
				label: 'Notifications',
				icon: Bell,
				href: '/notifications',
				active: at('/notifications'),
				badge: session.unreadNotifications || false
			},
			{
				label: 'Messages',
				icon: MessageCircle,
				href: '/messages',
				active: at('/messages'),
				badge: session.unreadMessages || false
			},
			...added,
			...pages,
			{
				label: 'Profile',
				icon: UserRound,
				href: own,
				active: onProfile
			},
			settings,
			{
				label: 'New post',
				icon: SquarePen,
				primary: true,
				variant: 'primary',
				onclick: () => compose()
			}
		];
	});
	// The bottom bar holds the main destinations; the rest live in the drawer, opened with a
	// swipe to the right or from the top bar.
	let bar = $derived(
		phoneBar(items, {
			signedIn: session.signedIn,
			signIn: { label: 'Sign in', icon: LogIn, onclick: () => (session.loginOpen = true) }
		})
	);
	// On a page with a back button, a swipe to the right goes back; elsewhere it opens the menu.
	let swipesBack = $derived(small.current && backs.count > 0);
	$effect(() => {
		if (swipesBack) return swipeBack(() => document.body, goBack, { follow: false });
	});
	// The pull to refresh indicator comes out from under the bar at the top of the page.
	onMount(() => {
		const measure = () => {
			const bars = document.querySelectorAll<HTMLElement>('[data-page-header], [data-top-bar]');
			const shown = [...bars].find((node) => node.getClientRects().length > 0);
			document.documentElement.style.setProperty(
				'--pull-top',
				`${Math.max(0, shown?.getBoundingClientRect().bottom ?? 0)}px`
			);
		};
		addEventListener('touchstart', measure, { passive: true, capture: true });
		return () => removeEventListener('touchstart', measure, { capture: true });
	});
	// Conversations and stream channels use the full height, so the bar would cover the
	// message field.
	let immersive = $derived(/^\/(messages\/.+|profile\/[^/]+\/live\/?$)/.test(path));
	// A channel is as tall as what can be seen of the window (the keyboard takes from that):
	// the page must not be taller, or there would be empty room to scroll into.
	let fitted = $derived(/^\/profile\/[^/]+\/live\/?$/.test(path));
	// Nor is a new post offered over a video being watched.
	let watching = $derived(immersive || /^\/profile\/[^/]+\/video\/[^/]+\/?$/.test(path));
	// Event pages lay out in two columns and need more room than a feed.
	// A page made on this device, which may ask to be shown on its own.
	let site = $derived(
		localSites.items.find((entry) => entry.id === /^\/pages\/([^/]+)\/?$/.exec(path)?.[1])
	);
	// So may one written as code.
	let custom = $derived(customPages.find((entry) => path.replace(/\/$/, '') === entry.href));
	let bare = $derived(
		PAGES_ENABLED && ((!!site && site.sidebar !== true) || (!!custom && custom.sidebar !== true))
	);
	let wide = $derived(
		/^\/profile\/[^/]+\/((event|blog|app)\/[^/]+|live|video\/[^/]+)\/?$/.test(path) ||
			(PAGES_ENABLED && /^\/pages\/[^/]+\/?$/.test(path))
	);
	// Whose profile is open, for their rpg.actor character to join the reader's.
	let visitor = $derived.by(() => {
		// Only the profile itself. Nested pages like the blog reader must check moderation
		// before anything contacts the author's server, including a sprite lookup.
		const actor = /^\/profile\/([^/]+)\/?$/.exec(path)?.[1];
		if (!settings.rpgVisitor || !actor) return undefined;
		const name = decodeURIComponent(actor);
		return name === session.did || name === session.profile?.handle ? undefined : name;
	});
	// The video page shows three or four cards side by side.
	let wider = $derived(/^\/live\/?$/.test(path));
	$effect(() => {
		if (!immersive) return hideChromeOnScroll();
	});

	// The offline copy holds only what has been used. Tell the service worker what this page
	// loaded before the worker was in charge of its requests.
	onMount(() => {
		void navigator.serviceWorker?.ready.then((registration) => {
			const urls = performance
				.getEntriesByType('resource')
				.map((entry) => entry.name)
				.filter((name) => name.startsWith(location.origin));
			registration.active?.postMessage({ type: 'loaded', urls });
		});
	});

	// With a mouse, the sidebar can stay out of the way until the pointer comes near it.
	const mouse = new MediaQuery('(hover: hover) and (pointer: fine)', false);
	let autoHide = $derived(!small.current && mouse.current && settings.minimalUi);
	let near = $state(false);
	// The rail scrolls in a window too short for it. Only then: a scrolling rail clips the
	// labels that show beside its icons.
	let rail = $state<HTMLElement | null>(null);
	let railScrolls = $state(false);
	$effect(() => {
		if (!rail) return;
		const node = rail;
		const measure = () => (railScrolls = node.scrollHeight > node.clientHeight + 1);
		const observer = new ResizeObserver(measure);
		observer.observe(node);
		for (const child of node.children) observer.observe(child);
		return () => observer.disconnect();
	});
	$effect(() => {
		if (!autoHide) return;
		// Leaving takes a little more distance than arriving, so the edge does not flicker.
		const move = (event: PointerEvent) => (near = event.clientX < (near ? 200 : 120));
		const leave = () => (near = false);
		addEventListener('pointermove', move, { passive: true });
		document.documentElement.addEventListener('pointerleave', leave);
		return () => {
			removeEventListener('pointermove', move);
			document.documentElement.removeEventListener('pointerleave', leave);
		};
	});
</script>

<svelte:head>
	<title>atmo.social</title>
</svelte:head>

{#snippet account({ expanded, close }: { expanded: boolean; close: () => void })}
	{#if session.profile}
		<AccountMenu
			name={session.profile.displayName || session.profile.handle}
			handle={session.profile.handle}
			avatar={avatarThumb(session.profile.avatar)}
			profileHref={own}
			{expanded}
			onprofile={close}
			accounts={session.accounts.map((a) => ({ ...a, avatar: avatarThumb(a.avatar) }))}
			onswitch={(did) => {
				close();
				void session.switchTo(did);
			}}
			onadd={() => {
				close();
				session.loginOpen = true;
			}}
			onsignout={() => {
				close();
				void session.signOut();
			}}
		/>
	{:else if session.ready && !session.signedIn}
		<IconButton
			label="Sign in"
			onclick={() => {
				close();
				session.loginOpen = true;
			}}
		>
			<Icon img={LogIn} />
		</IconButton>
	{/if}
{/snippet}

{#if bare}
	<IconButton
		label="Back to atmo.social"
		href="/pages"
		class="fixed top-[calc(0.75rem+env(safe-area-inset-top))] left-3 z-30 page shadow-sm"
	>
		<Icon img={ArrowLeft} size={18} />
	</IconButton>
{:else if small.current}
	{#if !immersive}
		<IconRail
			label="Navigation"
			items={bar}
			inert={chrome.hidden}
			class="line transition-transform duration-200 motion-reduce:transition-none max-sm:border-t {chrome.hidden
				? 'translate-y-full'
				: ''}"
		/>
	{/if}
	<!-- Everything, apps included; the bar holds only fixed entries. -->
	<IconRail
		label="Menu"
		mobile="drawer"
		swipe={!swipesBack}
		bind:open={drawer.open}
		{items}
		footer={account}
	/>
{:else}
	<IconRail
		label="Navigation"
		bind:ref={rail}
		{items}
		footer={account}
		class="{railScrolls
			? '[scrollbar-width:none] overflow-y-auto overscroll-contain'
			: ''} transition duration-200 motion-reduce:transition-none {autoHide && !near
			? '-translate-x-full opacity-0 focus-within:translate-x-0 focus-within:opacity-100'
			: ''}"
	/>
{/if}

<div class={bare ? '' : 'sm:pl-18'}>
	<main
		class="mx-auto w-full {fitted
			? 'sm:min-h-dvh [@media(height<32rem)]:min-h-0'
			: 'min-h-dvh'} {wider
			? 'max-w-7xl'
			: wide
				? 'max-w-4xl'
				: 'max-w-[600px]'} {settings.hidePostLines
			? ''
			: 'border-x line max-sm:border-x-0'} {immersive || bare
			? ''
			: 'max-sm:pb-[calc(62px+env(safe-area-inset-bottom))]'}"
	>
		<ConnectionStatus />
		{#if session.ready}
			{#key `${session.did}:${session.generation}`}
				{#if homeVisited || path === '/'}
					<div hidden={path !== '/'} data-home-view>
						<Home active={path === '/'} />
					</div>
				{/if}
				{@render children()}
			{/key}
		{:else}
			<Spinner class="pt-24" />
		{/if}
	</main>
</div>

{#if small.current && session.signedIn && !watching && !bare && !composer.open}
	<IconButton
		label="New post"
		variant="primary"
		size="lg"
		inert={chrome.hidden}
		class="fixed right-4 bottom-[calc(78px+env(safe-area-inset-bottom))] z-30 size-13 rounded-full transition-transform duration-200 motion-reduce:transition-none {chrome.hidden
			? 'translate-y-48'
			: ''}"
		onclick={() => compose()}
	>
		<Icon img={SquarePen} size={22} />
	</IconButton>
{/if}

{#if !immersive && !bare}
	<PullToRefresh
		disabled={!refreshers.size}
		onrefresh={pullRefresh}
		class="top-[max(var(--pull-top,0px),env(safe-area-inset-top))] sm:left-18"
	/>
{/if}
<LoginDialog
	bind:open={session.loginOpen}
	{searchActors}
	persistRecentAccounts
	showApps={false}
	login={async (identifier) => {
		// An added account starts at Home; the current page may belong to this one.
		await auth.login(identifier, {
			returnTo: session.signedIn ? '/' : page.url.pathname + page.url.search
		});
		return true;
	}}
	signup={async () => {
		await auth.signup({
			returnTo: session.signedIn ? '/' : page.url.pathname + page.url.search
		});
		return true;
	}}
/>
<PhotoLightbox
	photos={lightbox.photos}
	bind:open={lightbox.open}
	bind:index={lightbox.index}
	class="[&_[data-lightbox-photo]>img]:size-full [&_button[aria-label='Close_dialog']]:top-[calc(1rem+env(safe-area-inset-top))]"
>
	{#snippet photo({ photo, current, image })}
		<div data-lightbox-photo class="relative size-full">
			{@render image()}
			{#if current}
				<Parallax key={photoKey(photo.src)} src={photo.src} alt={photo.alt} fit="contain" large />
			{/if}
		</div>
	{/snippet}
	{#snippet actions({ photo })}
		<ParallaxButton key={photoKey(photo.src)} large />
	{/snippet}
</PhotoLightbox>
{#if session.signedIn}
	{#if Composer}<Composer />{/if}
	<Reporter />
{/if}
<!-- A stream left playing goes on in a corner; in a conversation, clear of its message box. -->
<MiniPlayer top={immersive} />
{#if settings.rpgActor && session.did && !immersive && !bare}
	<RpgActors me={session.did} {visitor} bar={small.current} lowered={chrome.hidden} />
{/if}
<ProfileHoverCard />
<Shortcuts />
<Toaster />
