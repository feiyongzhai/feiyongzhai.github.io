import rss from '@astrojs/rss';
import { render } from 'astro:content';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import type { APIRoute } from 'astro';
import { SITE } from '../consts';
import { excerpt, getPosts, postHref } from '../lib/posts';

/** 把正文里的站内链接和图片改成绝对地址，RSS 阅读器才找得到 */
function absolutize(html: string): string {
  return html.replace(/(src|href)="\/(?!\/)/g, `$1="${SITE.url}/`);
}

export const GET: APIRoute = async (context) => {
  const posts = await getPosts();
  const container = await AstroContainer.create();

  const items = await Promise.all(
    posts.map(async (post) => {
      const { Content } = await render(post);
      const html = absolutize(await container.renderToString(Content));

      return {
        title: post.data.title,
        description: excerpt(post, 180),
        pubDate: post.data.date,
        link: postHref(post),
        categories: post.data.tags ?? [],
        content: html,
      };
    }),
  );

  return rss({
    title: SITE.title,
    description: SITE.description,
    site: context.site ?? SITE.url,
    items,
    customData: `<language>${SITE.lang}</language>`,
  });
};
