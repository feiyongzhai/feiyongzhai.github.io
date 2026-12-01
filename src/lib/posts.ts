import { getCollection, type CollectionEntry } from 'astro:content';

export type Post = CollectionEntry<'blog'>;

/** 取全部已发布文章，按日期从新到旧 */
export async function getPosts(): Promise<Post[]> {
  const posts = await getCollection('blog', ({ data }) => !data.draft);
  return posts.sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
}

/** 文章链接：目录形式的文章 id 可能是 `2026/xxx`，这里统一成 /blog/xxx/ */
export function postHref(post: Post): string {
  return `/blog/${post.id.replace(/\/index$/, '')}/`;
}

export function tagHref(tag: string): string {
  return `/tags/${encodeURIComponent(tag)}/`;
}

/** 2026年11月24日 */
export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Asia/Shanghai',
  }).format(date);
}

/** 2026-11-24（给 datetime 属性用） */
export function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * 估算阅读时长：中文按 400 字/分钟，英文按 220 词/分钟。
 * 去掉代码块和 Markdown 标记，避免把代码算进正文。
 */
export function readingTime(markdown: string): number {
  const text = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_~|-]/g, ' ');

  const cjk = (text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g) ?? []).length;
  const words = (text.match(/[A-Za-z0-9][A-Za-z0-9'’_-]*/g) ?? []).length;
  return Math.max(1, Math.round(cjk / 400 + words / 220));
}

/** 摘要：优先用 frontmatter 的 description，没有就从正文截一段 */
export function excerpt(post: Post, length = 96): string {
  if (post.data.description?.trim()) return post.data.description.trim();
  const text = (post.body ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*`_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > length ? `${text.slice(0, length)}…` : text;
}

/** 全部标签及使用次数，按次数降序 */
export function collectTags(posts: Post[]): { tag: string; count: number }[] {
  const counter = new Map<string, number>();
  for (const post of posts) {
    for (const tag of post.data.tags ?? []) {
      counter.set(tag, (counter.get(tag) ?? 0) + 1);
    }
  }
  return [...counter.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'));
}

/** 按年份分组 */
export function groupByYear(posts: Post[]): { year: number; posts: Post[] }[] {
  const map = new Map<number, Post[]>();
  for (const post of posts) {
    const year = post.data.date.getUTCFullYear();
    if (!map.has(year)) map.set(year, []);
    map.get(year)!.push(post);
  }
  return [...map.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, list]) => ({ year, posts: list }));
}
