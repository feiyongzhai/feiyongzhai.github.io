#!/usr/bin/env node
/**
 * 新建一篇文章：
 *   npm run new -- "标题"            自动生成目录名
 *   npm run new -- "标题" my-slug    指定目录名（中文标题推荐这样做）
 */
import fs from 'node:fs';
import path from 'node:path';

const [title, slugArg] = process.argv.slice(2);

if (!title) {
  console.error('用法：npm run new -- "文章标题" [目录名]');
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

const slug = slugify(slugArg ?? title) || `post-${iso.replaceAll('-', '')}`;
const dir = path.join(process.cwd(), 'src', 'content', 'blog', slug);

if (fs.existsSync(dir)) {
  console.error(`目录已存在：src/content/blog/${slug}`);
  process.exit(1);
}

fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
fs.writeFileSync(path.join(dir, 'assets', '.gitkeep'), '');

const frontmatter = `---
title: ${JSON.stringify(title)}
description: ""
date: ${iso}
tags: []
---

正文从这里开始。

<!--
小提示：
  · 图片放进同目录的 assets/，用相对路径引用：![说明](./assets/图片.png)
  · 描述里出现「冒号+空格」时整行要加引号，否则 YAML 解析失败
  · 写完了把这一整段注释删掉

下一步：
1. 编辑 src/content/blog/${slug}/index.md
2. npm run dev 本地预览
3. 提交仓库
	git add -A && git commit -m "post: ${title} " && git push
-->
`;

fs.writeFileSync(path.join(dir, 'index.md'), frontmatter);

console.log(`\n✓ 已创建 src/content/blog/${slug}/index.md`);
console.log(`  配图目录：src/content/blog/${slug}/assets/`);
console.log('\n下一步：');
console.log(`  1. 编辑 src/content/blog/${slug}/index.md`);
console.log('  2. npm run dev 本地预览');
console.log('  3. git add -A && git commit -m "post: ' + title + '" && git push\n');
