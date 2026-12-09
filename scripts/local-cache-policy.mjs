export function localCachePolicy() {
  return {
    name: 'local-cache-recovery',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        // A 304 cannot recover a missing Chrome disk-cache body.
        delete req.headers['if-none-match'];
        delete req.headers['if-modified-since'];
        const setHeader = res.setHeader;
        res.setHeader = function (name, value) {
          return setHeader.call(this, name,
            name.toLowerCase() === 'cache-control' ? 'no-store' : value);
        };
        res.setHeader('Cache-Control', 'no-store');
        next();
      });
    },
  };
}
