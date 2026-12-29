// Loopback-only process fixture: no Firebase, secrets, business routes or providers.
import { createServer } from 'node:http';
import { HttpLifecycle, installProcessShutdown, SHUTDOWN_IPC_TYPE } from '../../httpLifecycle.ts';

const lifecycle = new HttpLifecycle();
const notify = (message) => {
  console.log(JSON.stringify(message));
  if (process.connected) process.send(message, () => undefined);
};
installProcessShutdown(lifecycle);
process.on('message', (message) => {
  if (message?.type === SHUTDOWN_IPC_TYPE) notify({ kind: 'shutdown-observed', draining: lifecycle.isDraining });
});
let unhealthy = false;
const server = createServer((req, res) => lifecycle.middleware(req, res, () => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/api/health') {
    res.statusCode = unhealthy ? 503 : 200;
    res.end(unhealthy ? 'unhealthy fixture' : 'healthy fixture');
    return;
  }
  if (url.pathname === '/slow') {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.once('end', () => {
      if (url.searchParams.get('unhealthy') === '1') unhealthy = true;
      notify({ kind: 'slow-started' });
      setTimeout(() => {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.end(Buffer.concat(chunks));
      }, Number(process.env.SRVN_LIFECYCLE_TEST_DELAY_MS || 350));
    });
    return;
  }
  if (url.pathname === '/sse') {
    res.setHeader('Content-Type', 'text/event-stream');
    res.write('event: ready\ndata: fixture\n\n');
    const heartbeat = setInterval(() => res.write('event: ping\ndata: fixture\n\n'), 10_000);
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      clearInterval(heartbeat);
      notify({ kind: 'sse-cleaned' });
    };
    res.once('close', cleanup);
    lifecycle.trackEventStream(res, cleanup);
    return;
  }
  if (url.pathname === '/hang') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.flushHeaders();
    notify({ kind: 'hang-started' });
    return;
  }
  res.statusCode = 404;
  res.end();
}));
lifecycle.attach(server);
server.listen(Number(process.env.PORT || 0), '127.0.0.1', () => {
  notify({ kind: 'lifecycle-ready', port: server.address().port });
});
