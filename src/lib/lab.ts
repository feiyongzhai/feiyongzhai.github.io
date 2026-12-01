import fs from 'node:fs';
import path from 'node:path';

/**
 * 前端实验室：直接读取 public/lab/ 下的实验目录。
 * 约定：每个实验是一个文件夹，里面有 index.html；可选的 meta.json 用来补充标题、简介、标签。
 */
export type Experiment = {
  slug: string;
  url: string;
  title: string;
  description: string;
  date: Date | null;
  tags: string[];
  tech: string[];
  cover: string | null;
  featured: boolean;
  order: number;
};

type Meta = {
  title?: string;
  description?: string;
  date?: string;
  tags?: string[];
  tech?: string[];
  cover?: string;
  featured?: boolean;
  order?: number;
};

const LAB_ROOT = path.resolve(process.cwd(), 'public', 'lab');
const COVER_CANDIDATES = /^(cover|preview|screenshot|thumb)\.(png|jpe?g|webp|avif|gif)$/i;

function readMeta(dir: string): Meta {
  const file = path.join(dir, 'meta.json');
  if (!fs.existsSync(file)) return {};
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as Meta;
  } catch (error) {
    console.warn(`[lab] meta.json 解析失败：${file}`, error);
    return {};
  }
}

/** 从 HTML 里兜底提取标题和描述，没写 meta.json 也能看 */
function readHtmlFallback(html: string): { title: string; description: string } {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? '';
  const description =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)?.[1]?.trim() ?? '';
  return { title, description };
}

function findCover(dir: string, meta: Meta): string | null {
  if (meta.cover && fs.existsSync(path.join(dir, meta.cover))) return meta.cover;
  const files = fs.readdirSync(dir);
  const hit = files.find((file) => COVER_CANDIDATES.test(file));
  return hit ?? null;
}

export function getExperiments(): Experiment[] {
  if (!fs.existsSync(LAB_ROOT)) return [];

  const experiments = fs
    .readdirSync(LAB_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const slug = entry.name;
      const dir = path.join(LAB_ROOT, slug);
      const indexPath = path.join(dir, 'index.html');
      if (!fs.existsSync(indexPath)) return null;

      const html = fs.readFileSync(indexPath, 'utf8');
      const fallback = readHtmlFallback(html);
      const meta = readMeta(dir);

      return {
        slug,
        url: `/lab/${slug}/`,
        title: meta.title ?? fallback.title ?? slug,
        description: meta.description ?? fallback.description ?? '',
        date: meta.date ? new Date(meta.date) : null,
        tags: meta.tags ?? [],
        tech: meta.tech ?? [],
        cover: findCover(dir, meta),
        featured: meta.featured ?? false,
        order: meta.order ?? 999,
      } satisfies Experiment;
    })
    .filter((item): item is Experiment => item !== null);

  return experiments.sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0);
  });
}

export function labHref(experiment: Experiment, asset = ''): string {
  return `/lab/${experiment.slug}/${asset}`;
}
