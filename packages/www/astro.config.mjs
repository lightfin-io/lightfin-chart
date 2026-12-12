// @ts-check
import react from '@astrojs/react'
import starlight from '@astrojs/starlight'
import { defineConfig } from 'astro/config'

const site = 'https://chart.lightfin.io'
const ogImage = new URL('/og.png', site).href
const ogAlt =
  'Lightfin wordmark beside a candlestick chart. Financial charts, without the weight.'

// The marketing landing page lives at `/` (src/pages/index.astro); Starlight
// owns every /docs/* route. Docs content is nested under content/docs/docs/ so
// its slugs carry the `docs/` prefix, leaving the root free for marketing.
export default defineConfig({
  site,
  // Keep Starlight's native Markdown parser resolvable from its installed package.
  vite: { build: { rollupOptions: { external: [/^satteri(?:\/|$)/] } } },
  integrations: [
    react(),
    starlight({
      title: 'Lightfin',
      favicon: '/favicon.svg',
      description:
        'A small, dependency-free web charting library with TradingView-grade candlesticks, indicators and drawing tools.',
      head: [
        { tag: 'meta', attrs: { property: 'og:image', content: ogImage } },
        { tag: 'meta', attrs: { property: 'og:image:type', content: 'image/png' } },
        { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
        { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
        { tag: 'meta', attrs: { property: 'og:image:alt', content: ogAlt } },
        { tag: 'meta', attrs: { name: 'twitter:image', content: ogImage } },
        { tag: 'meta', attrs: { name: 'twitter:image:alt', content: ogAlt } },
      ],
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/dominictobias/lightfin-chart',
        },
      ],
      customCss: ['./src/styles/docs.css'],
      components: { SiteTitle: './src/components/SiteTitle.astro' },
      sidebar: [
        {
          label: 'Start here',
          items: [
            { label: 'Introduction', slug: 'docs/getting-started' },
            { label: 'Installation', slug: 'docs/installation' },
          ],
        },
        { label: 'Guides', items: [{ autogenerate: { directory: 'docs/guides' } }] },
        { label: 'Reference', items: [{ autogenerate: { directory: 'docs/api' } }] },
      ],
    }),
  ],
})
