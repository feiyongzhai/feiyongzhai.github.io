# 永飞手记 · feiyongzhai.github.io

个人站点，只有两块内容：

- **文章** —— 用 Markdown 写，推上去就发布；
- **前端实验室** —— 一个文件夹一个原生 HTML/CSS/JS 实验，不经过任何构建。

线上地址：<https://feiyongzhai.github.io>

技术栈是 [Astro](https://astro.build)：构建产物是纯静态 HTML，托管在 GitHub Pages，默认零 JavaScript（主题切换、目录高亮、代码复制、图片放大是手写脚本；站内搜索用 [Pagefind](https://pagefind.app)，只在打开搜索页时才加载索引）。

已经做好的：深浅色切换、文章目录（移动端可折叠）、阅读进度条、阅读时长、标签页、相关阅读、图片灯箱、站内搜索（按 `/` 唤起，结果带命中高亮）、404 页内搜索、RSS 全文输出、sitemap。

---

## 两个文件夹

| 文件夹 | 放什么 | 怎么生效 |
| --- | --- | --- |
| `src/content/blog/` | 每篇文章一个文件夹：`index.md` + `assets/` 配图 | 构建时渲染成 `/blog/<名字>/` |
| `public/lab/` | 每个实验一个文件夹：`index.html`（可带 CSS/JS/图片） | 原样拷贝到 `/lab/<名字>/` |

这两块互不影响：改实验不会碰坏文章排版，写文章也不用管前端代码。

## 本地开发

```bash
npm install      # 只需第一次
npm run dev      # 打开 http://localhost:4321
npm run build    # 构建 + 生成搜索索引，产物在 dist/
npm run preview  # 预览构建结果
```

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 本地开发（热更新） |
| `npm run build` | 构建静态站 + 生成 Pagefind 索引 |
| `npm run preview` | 本地预览 `dist/` 的最终效果 |
| `npm run new -- "标题" [slug]` | 新建一篇文章 |
| `npm run new:lab -- "名字" [slug]` | 新建一个前端实验 |

> 搜索索引是构建产物，`npm run dev` 里没有，搜索页会提示无法检索；想试搜索请用 `npm run build && npm run preview`。

Node 版本要求 ≥ 22.23（推荐 24）。本仓库用 npm 管理依赖，`package-lock.json` 已提交，CI 里用 `npm ci`。

---

## 写一篇博客

1. 一条命令生成目录、`index.md` 和 `assets/`：

   ```bash
   npm run new -- "文章标题" my-new-post
   ```

   `<slug>` 用英文小写，它会成为 URL。不传 slug 时会从标题里提取英文，
   标题全是中文则退化成 `post-20261201` 这种，可以事后改目录名。

2. 打开 `src/content/blog/my-new-post/index.md`：

   ```markdown
   ---
   title: 标题
   description: 一句话摘要，会出现在列表页、RSS 和搜索结果里
   date: 2026-12-01
   tags: [前端, 笔记]
   ---

   正文从这里开始，直接写 Markdown。
   ```

3. 图片放进 `assets/`，正文里用**相对路径**引用：

   ```markdown
   ![示意图](./assets/diagram.png)
   ```

   构建时会自动压缩、生成多尺寸 `srcset`，不需要手动处理。

4. 提交并推送，GitHub Actions 会自动发布：

   ```bash
   git add -A
   git commit -m "post: 标题"
   git push
   ```

### frontmatter 字段

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `title` | ✅ | 文章标题 |
| `date` | ✅ | `YYYY-MM-DD`，用于排序和显示 |
| `description` | 建议 | 摘要，缺省会从正文截取 |
| `tags` | 否 | 标签数组，会自动生成 `/tags/<标签>/` 页面 |
| `draft` | 否 | 设为 `true` 时不上线（本地 `dev` 仍可见） |
| `cover` | 否 | 封面图相对路径，正文顶部显示大图 |
| `coverAlt` | 否 | 封面图的替代文字 |

> ⚠️ 描述里出现「冒号 + 空格」时整行要加引号，否则 YAML 解析失败：
> `description: "演示 draft: true 这种写法"`

### 写作约定

- 文章目录名用英文（URL 更干净），标题用中文。
- 图片路径**相对于 md 文件本身**，不是相对于项目根目录。
- 草稿加 `draft: true`，发布前删掉这一行。

---

## 加一个前端实验

1. 一条命令生成目录、一份能直接运行的 `index.html` 和 `meta.json`：

   ```bash
   npm run new:lab -- "实验名字" my-experiment
   ```

2. 同目录下可以随便放 `.css`、`.js`、图片、音效，照常用相对路径引用即可。

3. （可选）加一个 `meta.json`，让 `/lab/` 的卡片显示标题、简介和封面：

   ```json
   {
     "title": "实验名字",
     "description": "一句话说明这个实验在玩什么。",
     "date": "2026-12-01",
     "tech": ["Canvas 2D", "原生 JS"],
     "tags": ["游戏"],
     "cover": "cover.jpg",
     "featured": true,
     "order": 1
   }
   ```

| 字段 | 说明 |
| --- | --- |
| `title` | 不写就退回读页面里的 `<title>` |
| `description` | 不写就退回读 `<meta name="description">` |
| `tech` / `tags` | 显示在卡片上，也用于 `/lab/` 的筛选 |
| `cover` | 封面图文件名，不写会自动找 `cover.*` / `preview.*` |
| `featured` | 为 `true` 时优先出现在首页 |
| `order` | 越小越靠前，默认 999 |

`/lab/` 的卡片是构建时扫描目录自动生成的，不需要手动登记。

---

## 站内搜索

搜索由 Pagefind 提供：`npm run build` 时扫描 `dist/` 生成索引，浏览器端按需加载，不依赖任何服务。

约定很简单——**只有加了 `data-pagefind-body` 的页面才会被索引**。目前是文章正文，所以：

- 首页、列表页、标签页不会重复出现在结果里；
- 摘要只从正文取，不会混进代码块和导航（`--exclude-selectors` 里排除了 `pre, figure, aside, nav, footer`）。

想调整索引范围：

| 想做的事 | 改哪里 |
| --- | --- |
| 让某篇文章不被搜到 | 去掉正文容器的 `data-pagefind-body` |
| 让某个区块不进摘要 | 给它加 `data-pagefind-ignore` |
| 调整排除的标签 | `package.json` 里 `build` 脚本的 `--exclude-selectors` |
| 让新板块也能被搜到 | 在对应页面的正文容器上加 `data-pagefind-body` |

搜索页还有一个细节：Pagefind 会给「沾边」的页面一个很低的分数，页面上按「主结果分数的 15%」把这类结果过滤掉了，避免出现摘要里根本没有关键词的条目。

---

## 部署到 GitHub Pages

仓库名是 `feiyongzhai.github.io`，属于**用户主页**，所以站点在根路径 `/`，不需要配置 `base`。

首次部署：

1. 在 GitHub 新建仓库 `feiyongzhai.github.io`，把本仓库推送到 `main`（或 `master`）分支——workflow 两个名字都监听：

   ```bash
   git remote add origin git@github.com:feiyongzhai/feiyongzhai.github.io.git
   git branch -M main
   git push -u origin main
   ```

2. 打开仓库 **Settings → Pages**，把 **Source** 设为 **GitHub Actions**。

3. 之后每次推送 `main`，`.github/workflows/deploy.yml` 会自动构建并发布，几分钟后生效。

> 如果以后换成「项目仓库」（比如 `my-blog`），站点会变成 `/my-blog/` 子路径，
> 需要在 `astro.config.mjs` 里加 `base: '/my-blog'`，并把文内绝对链接改成相对链接。

### 自定义域名

1. 在 `public/` 下新建 `CNAME`，内容写域名，例如 `blog.example.com`。
2. 改 `astro.config.mjs` 的 `site` 和 `src/consts.ts` 的 `url` 为新域名。
3. 在域名服务商处把 CNAME 指向 `feiyongzhai.github.io`。

---

## 改站点信息

| 想改什么 | 改哪里 |
| --- | --- |
| 站点名、简介、作者、GitHub 链接 | `src/consts.ts` |
| 导航项 | `src/consts.ts` 里的 `NAV` |
| 域名（影响 canonical / RSS / sitemap） | `astro.config.mjs` 的 `site` + `src/consts.ts` 的 `url` |
| 配色、字号、间距 | `src/styles/global.css` 顶部的 CSS 变量 |
| 首页文案 | `src/pages/index.astro` |

## 目录结构

```text
.
├── .github/workflows/deploy.yml   # 推送 main 自动发布
├── scripts/                       # npm run new / new:lab 的脚手架
├── public/
│   ├── lab/                       # ② 前端实验（原样发布）
│   │   ├── tank-battle/
│   │   ├── pomodoro/
│   │   └── tiga-vs-kaiju/
│   ├── favicon.svg
│   └── robots.txt
├── src/
│   ├── components/                # 页头、页脚、卡片、目录、代码复制
│   ├── content/blog/              # ① 文章（Markdown + 配图）
│   ├── layouts/BaseLayout.astro   # HTML 骨架、SEO、主题初始化
│   ├── lib/                       # 文章与实验的读取、排序、格式化
│   ├── pages/                     # 路由：首页 / 文章 / 标签 / 搜索 / 实验室 / RSS
│   ├── styles/global.css          # 全站样式
│   ├── consts.ts                  # 站点信息
│   └── content.config.ts          # 文章 frontmatter 的 schema
├── astro.config.mjs
└── package.json
```

## 常见问题

**构建报 YAML 错误？**
描述里出现 `冒号+空格`（比如 `draft: true`）时整行加引号；`[` `]` 开头的值也要加引号。

**图片 404？**
Markdown 里的图片路径相对于 md 文件，用 `./assets/xxx.png`，不要写成 `/assets/xxx.png`。

**中文标签的链接很长？**
标签页地址是 `/tags/前端/` 这种形式，浏览器会编码成 `%E5%89%8D%E7%AB%AF`，属于正常现象。

**文章没出现在线上？**
检查 `draft` 是否为 `true`，以及构建日志里有没有报错（Actions 页面可以看到完整输出）。

**搜索没结果？**
`npm run dev` 下没有索引，用 `npm run build && npm run preview` 再看；线上则是构建步骤没跑 Pagefind，检查 CI 日志。

**想加评论？**
还没做，推荐 [giscus](https://giscus.app)：在 `src/pages/blog/[...slug].astro` 底部放一个 `<script>` 标签即可，仓库必须公开。

## 许可

文章内容版权归作者所有；`public/lab/` 下的实验代码可以随意参考。
