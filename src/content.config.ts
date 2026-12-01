import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

/**
 * 博客集合：src/content/blog/ 下的 Markdown。
 * 支持两种放法：
 *   1) blog/文章名.md          —— 图片放 blog/assets/文章名/
 *   2) blog/文章名/index.md    —— 图片直接放在同目录（推荐）
 */
const blog = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/blog' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      description: z.string().default(''),
      date: z.coerce.date(),
      updated: z.coerce.date().optional(),
      tags: z.array(z.string()).default([]),
      draft: z.boolean().default(false),
      cover: image().optional(),
      coverAlt: z.string().default(''),
    }),
});

export const collections = { blog };
