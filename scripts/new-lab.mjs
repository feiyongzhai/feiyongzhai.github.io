#!/usr/bin/env node
/**
 * 新建一个前端实验：
 *   npm run new:lab -- "实验名"            自动生成目录名
 *   npm run new:lab -- "实验名" my-slug    指定目录名
 */
import fs from 'node:fs';
import path from 'node:path';

const [title, slugArg] = process.argv.slice(2);

if (!title) {
  console.error('用法：npm run new:lab -- "实验名" [目录名]');
  process.exit(1);
}

const today = new Date();
const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

function slugify(value) {
  return value
    .toLowerCase()
    .replace(/['’"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

const slug = slugify(slugArg ?? title) || `lab-${iso.replaceAll('-', '')}`;
const dir = path.join(process.cwd(), 'public', 'lab', slug);

if (fs.existsSync(dir)) {
  console.error(`目录已存在：public/lab/${slug}`);
  process.exit(1);
}

fs.mkdirSync(dir, { recursive: true });

fs.writeFileSync(
  path.join(dir, 'meta.json'),
  JSON.stringify(
    {
      title,
      description: '',
      date: iso,
      tech: [],
      tags: [],
      cover: '',
      featured: false,
    },
    null,
    2,
  ) + '\n',
);

fs.writeFileSync(
  path.join(dir, 'index.html'),
  `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <meta name="description" content="${title}" />
  <style>
    :root { color-scheme: dark light; --bg: #0f1114; --text: #ece9e4; --muted: #8a8479; --accent: #ff6b3d; }
    @media (prefers-color-scheme: light) {
      :root { --bg: #fbf8f2; --text: #1b1a17; --muted: #7c756b; --accent: #d64a1f; }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; min-height: 100vh; display: grid; place-items: center;
      background: var(--bg); color: var(--text);
      font-family: -apple-system, "PingFang SC", "Noto Sans SC", sans-serif;
      text-align: center; padding: 32px;
    }
    h1 { margin: 0 0 12px; font-size: clamp(28px, 6vw, 44px); letter-spacing: -0.02em; }
    p { margin: 0; color: var(--muted); line-height: 1.8; }
    code { color: var(--accent); font-family: ui-monospace, Menlo, monospace; }
  </style>
</head>
<body>
  <main>
    <h1>${title}</h1>
    <p>这里是起点。<br />把 <code>public/lab/${slug}/index.html</code> 换成你自己的实验就行。</p>
  </main>
</body>
</html>
`,
);

console.log(`\n✓ 已创建 public/lab/${slug}/`);
console.log('  文件：index.html（实验本体）、meta.json（卡片信息）');
console.log('\n下一步：');
console.log(`  1. 写渲染逻辑：public/lab/${slug}/index.html`);
console.log(`  2. 补卡片信息：public/lab/${slug}/meta.json（标题、简介、标签、封面）`);
console.log('  3. npm run dev 打开 /lab/ 就能看到\n');
