import { defineAsyncComponent, defineComponent, h } from 'vue';
import DefaultTheme from 'vitepress/theme';
import type { Router, Theme } from 'vitepress';
import AppTools from './components/AppTools.vue';
import AskAiButton from './components/AskAiButton.vue';
import BrandLockup from './components/BrandLockup.vue';
import ChapterLabel from './components/ChapterLabel.vue';
import Diagram from './components/Diagram.vue';
import DrawerCalculator from './components/DrawerCalculator.vue';
import OpenAppButton from './components/OpenAppButton.vue';
import PageMenu from './components/PageMenu.vue';
import PlanDrawerButton from './components/PlanDrawerButton.vue';
import RecipeCards from './components/RecipeCards.vue';
import Screenshot from './components/Screenshot.vue';
import { readerSettings } from './askAi/consent';
import { askAi, useAskAiHost } from './askAi/useAskAi';
import './custom.css';
import './askAi/dock.css';

// The panel and its Markdown parser load when the panel first shows, not with every page.
const AskAiPanel = defineAsyncComponent(() => import('./components/AskAiPanel.vue'));
const WhatsNewList = defineAsyncComponent(() => import('./components/WhatsNewList.vue'));

// The markdown rule replaces every <Ui> tag before Vue sees a page. A tag that
// slips past it would render as an empty node, so the build fails instead.
const UnrenderedUi = defineComponent({
  props: { k: { type: String, default: '' } },
  setup(props) {
    throw new Error(`<Ui k="${props.k}" /> reached Vue without its label`);
  },
});

// After a deploy, an open tab still asks for the old chunk hashes, and the lazy
// search box 404s. One reload picks up the new ones. The stored time stops a
// broken deploy from reloading in a loop, so with no storage there is no reload.
function reloadOnStaleChunk(): void {
  const key = 'gridfinity-docs:stale-chunk-reload';
  window.addEventListener('vite:preloadError', (event) => {
    try {
      if (Date.now() - Number(sessionStorage.getItem(key) ?? 0) < 10_000) return;
      sessionStorage.setItem(key, String(Date.now()));
    } catch {
      return;
    }
    event.preventDefault();
    window.location.reload();
  });
}

function localStore(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

// The literal comparison lets a self-hosted build drop the PostHog chunk.
// The router calls the hook for the first page too, and the module skips the
// repeat it makes of the page it already counted.
function countDocsPageViews(router: Router): void {
  if (!import.meta.env.PROD) return;
  if ((import.meta.env.VITE_SELF_HOSTED as string | undefined) === '1') return;
  const key = import.meta.env.VITE_PUBLIC_POSTHOG_KEY as string | undefined;
  const analyticsOn = (): boolean => readerSettings(localStore()).analytics;
  if (!key || !analyticsOn()) return;
  const firstUrl = window.location.href;
  const started = import('@/shared/analytics/posthog/docsPageViews')
    .then(({ startDocsPageViews }) => startDocsPageViews(key, analyticsOn, firstUrl))
    .catch(() => null);
  router.onAfterRouteChange = () => {
    const url = window.location.href;
    void started.then((pageChanged) => pageChanged?.(url));
  };
}

const theme: Theme = {
  extends: DefaultTheme,
  Layout: () =>
    h(DefaultTheme.Layout, null, {
      'nav-bar-title-after': () => h(BrandLockup),
      'nav-bar-content-after': () => [h(AskAiButton), h(OpenAppButton)],
      'doc-before': () => h('div', { class: 'docs-page-head' }, [h(ChapterLabel), h(PageMenu)]),
      'doc-after': () => h(AppTools),
      'layout-bottom': () =>
        askAi.available && (askAi.docked || askAi.opened) ? h(AskAiPanel) : null,
    }),
  setup() {
    useAskAiHost();
  },
  enhanceApp({ app, router }) {
    app.component('Diagram', Diagram);
    app.component('DrawerCalculator', DrawerCalculator);
    app.component('PlanDrawerButton', PlanDrawerButton);
    app.component('RecipeCards', RecipeCards);
    app.component('Screenshot', Screenshot);
    app.component('Ui', UnrenderedUi);
    app.component('WhatsNewList', WhatsNewList);
    if (typeof window !== 'undefined') {
      reloadOnStaleChunk();
      countDocsPageViews(router);
    }
  },
};

export default theme;
