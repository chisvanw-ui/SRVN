// Test-only preload. Never imported by the deployed server; staged outside the app.
import { appendFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import https from 'node:https';
import http2 from 'node:http2';
import dns from 'node:dns';
import dnsPromises from 'node:dns/promises';
import dgram from 'node:dgram';

const runtimeRoot = realpathSync(process.env.SRVN_RUNTIME_ROOT);
const controlRoot = realpathSync(process.env.SRVN_RUNTIME_CONTROL);
const evidenceFile = process.env.SRVN_RUNTIME_EVIDENCE;
if (!evidenceFile || !process.permission) throw new Error('The runtime smoke guard requires its isolated runner and Node permissions.');

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function record(event, fields = {}) {
  appendFileSync(evidenceFile, `${JSON.stringify({ event, ...fields })}\n`);
}

function blockNetwork(surface) {
  record('network-blocked', { surface });
  throw Object.assign(new Error(`Runtime smoke forbids outbound networking (${surface}).`), { code: 'RUNTIME_NETWORK_BLOCKED' });
}

// The process only serves inbound HTTP. The parent performs all loopback probes.
// Deny common client APIs before imports can capture them; no provider credentials
// or valid Firebase token are supplied by the runner either.
globalThis.fetch = async () => blockNetwork('fetch');
globalThis.WebSocket = class { constructor() { blockNetwork('WebSocket'); } };
net.Socket.prototype.connect = function () { return blockNetwork('net.Socket.connect'); };
tls.connect = () => blockNetwork('tls.connect');
http.request = () => blockNetwork('http.request');
http.get = () => blockNetwork('http.get');
https.request = () => blockNetwork('https.request');
https.get = () => blockNetwork('https.get');
http2.connect = () => blockNetwork('http2.connect');
dgram.createSocket = () => blockNetwork('dgram.createSocket');
dgram.Socket.prototype.connect = function () { return blockNetwork('dgram.connect'); };
dgram.Socket.prototype.send = function () { return blockNetwork('dgram.send'); };
for (const object of [dns, dnsPromises, dns.Resolver.prototype, dnsPromises.Resolver.prototype]) {
  for (const name of Object.getOwnPropertyNames(object)) {
    if (/^(lookup|lookupService|resolve.*|reverse)$/.test(name) && typeof object[name] === 'function') {
      const original = object[name];
      object[name] = function (...args) {
        // Node calls lookup() even for the literal 0.0.0.0 passed to listen().
        // Numeric IP lookup is local parsing; outbound sockets remain blocked.
        if (name === 'lookup' && typeof args[0] === 'string' && net.isIP(args[0])) return Reflect.apply(original, this, args);
        return blockNetwork(`dns.${name}`);
      };
    }
  }
}
syncBuiltinESMExports();

const seen = new Set();
registerHooks({
  resolve(specifier, context, nextResolve) {
    const result = nextResolve(specifier, context);
    if (result.url.startsWith('node:')) return result;
    if (!result.url.startsWith('file:')) {
      record('module-blocked', { protocol: new URL(result.url).protocol });
      throw Object.assign(new Error('Non-file module resolution is forbidden in runtime smoke.'), { code: 'RUNTIME_MODULE_ESCAPE' });
    }
    const resolved = realpathSync(fileURLToPath(result.url));
    if (!inside(runtimeRoot, resolved) && !inside(controlRoot, resolved)) {
      record('module-blocked', { reason: 'outside-staged-runtime' });
      throw Object.assign(new Error('Module resolution escaped the isolated runtime.'), { code: 'RUNTIME_MODULE_ESCAPE' });
    }
    if (inside(runtimeRoot, resolved) && !seen.has(resolved)) {
      seen.add(resolved);
      record('module', { path: path.relative(runtimeRoot, resolved).split(path.sep).join('/') });
    }
    return result;
  },
});

// Observe the real production entry point binding PORT=0; do not replace createApp
// or change its listener address. IPC avoids a reserve/release port race.
const originalListen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args) {
  this.once('listening', () => {
    const address = this.address();
    record('server-listening');
    if (address && typeof address === 'object' && process.connected) {
      process.send({ kind: 'runtime-smoke-listening', address: address.address, port: address.port });
    }
  });
  return Reflect.apply(originalListen, this, args);
};
record('guard-ready');
