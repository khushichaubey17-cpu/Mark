/**
 * A stand-in on the app's port while this container waits for the previous one
 * to let go of the database.
 *
 * Coolify starts the new container and waits for it to be healthy before it
 * stops the old one. This container will not start Postgres while the old one
 * still has the data directory (docker-entrypoint.sh), so without a stand-in
 * neither would ever move: the deploy would time out and roll back.
 *
 * So: health says yes, which lets Coolify stop the old container; anything
 * else gets a short "switching versions" answer. docker-entrypoint.sh stops
 * this the moment the database is free and the real app takes the port.
 */
import http from 'node:http';

const port = Number(process.env.PORT || 8778);

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="5"><title>Updating</title>
<style>body{font:16px/1.5 system-ui,sans-serif;background:#0f1115;color:#e6e6e6;display:grid;place-items:center;height:100vh;margin:0}
main{max-width:30rem;padding:1.5rem}p{color:#9aa0a6}</style></head>
<body><main><h1>Switching to the new version</h1>
<p>The previous version is shutting down and handing over the database. This page reloads itself in a few seconds.</p></main></body></html>`;

const server = http.createServer((req, res) => {
  const url = req.url || '/';
  if (url.startsWith('/api/meta/health')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ ok: true, standby: true, reason: 'Waiting for the previous container to release the database' }));
    return;
  }
  if (url.startsWith('/api/')) {
    res.writeHead(503, { 'content-type': 'application/json', 'retry-after': '5', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ error: 'The app is switching to a new version. Try again in a few seconds.' }));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(PAGE);
});

server.listen(port, () => console.log('[standby] holding :' + port + ' until the database is free'));

const stop = () => {
  server.close(() => process.exit(0));
  server.closeAllConnections?.();
  setTimeout(() => process.exit(0), 2000).unref();
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
