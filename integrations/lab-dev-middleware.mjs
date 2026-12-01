/**
 * 只影响开发服务器的小中间件。
 *
 * public/lab/<名字>/ 这类目录，线上（GitHub Pages）会自动返回里面的 index.html，
 * 但 Astro 的 dev server 不会，直接打开会 404。
 * 这里把 /lab/<名字>/ 重写成 /lab/<名字>/index.html，让本地和线上表现一致。
 */
export function labDevMiddleware() {
  return {
    name: 'lab-dev-middleware',
    hooks: {
      'astro:server:setup': ({ server }) => {
        server.middlewares.use((req, _res, next) => {
          const url = req.url ?? '';
          const match = url.match(/^\/lab\/([^/?#]+)\/?(?:\?.*)?$/);
          if (match) {
            const query = url.includes('?') ? url.slice(url.indexOf('?')) : '';
            req.url = `/lab/${match[1]}/index.html${query}`;
          }
          next();
        });
      },
    },
  };
}
