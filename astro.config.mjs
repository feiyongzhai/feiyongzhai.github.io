// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { satteri } from '@astrojs/markdown-satteri';
import { labDevMiddleware } from './integrations/lab-dev-middleware.mjs';

// 站点地址：如果以后换成自定义域名，只改这一处（同时改 src/consts.ts 里的 url）
const SITE = 'https://feiyongzhai.github.io';

export default defineConfig({
  site: SITE,
  output: 'static',
  trailingSlash: 'ignore',
  integrations: [sitemap({ filter: (page) => !page.includes('/lab/') }), labDevMiddleware()],
  markdown: {
    // 中文脚注文案，默认是全英文的 "Footnotes"
    processor: satteri({
      features: {
        gfm: { footnotes: { label: '注释', backLabel: '回到第 {reference} 条' } },
      },
    }),
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark' },
      wrap: false,
    },
  },
  build: {
    inlineStylesheets: 'auto',
  },
});
