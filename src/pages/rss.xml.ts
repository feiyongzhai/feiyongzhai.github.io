import rss from '@astrojs/rss';
import type { APIRoute } from 'astro';
import { SITE } from '../consts';
import { excerpt, getPosts, postHref } from '../lib/posts';

export const GET: APIRoute = async (context) => {
  const posts = await getPosts();

  return rss({
    title: SITE.title,
    description: SITE.description,
    site: context.site ?? SITE.url,
    items: posts.map((post) => ({
      title: post.data.title,
      description: excerpt(post, 180),
      pubDate: post.data.date,
      link: postHref(post),
      categories: post.data.tags ?? [],
    })),
    customData: `<language>${SITE.lang}</language>`,
  });
};
