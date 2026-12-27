'use strict';
const http = require('node:http');
const { randomBytes, randomUUID } = require('node:crypto');
// The server is created only by "pair browser". No listening port at startup.
async function listen({ allowed = () => true, clear = () => {} } = {}) {
  let secret = randomBytes(24).toString('hex'),
    origin,
    paired = false,
    closed = false,
    task,
    waiting,
    timer,
    host,
    lastSeen = 0;
  const respond = (res, status, data = {}) => {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(JSON.stringify(data));
  };
  function flush() {
    if (waiting && task && !task.sent) {
      const r = waiting;
      waiting = null;
      task.sent = true;
      respond(r, 200, { id: task.id, command: task.command });
    }
  }
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    clear();
    if (waiting) respond(waiting, 410);
    task?.finish(Error('Tab sharing ended.'));
    server.close();
    server.closeIdleConnections();
  }
  const expire = (ms) => {
    clearTimeout(timer);
    timer = setTimeout(close, ms);
    timer.unref();
  };
  const server = http.createServer(
    { requestTimeout: 5000, headersTimeout: 4000, maxHeaderSize: 4096 },
    async (req, res) => {
      const h = req.headers;
      if (closed || !allowed()) {
        respond(res, 410);
        close();
        return;
      }
      if (
        req.method !== 'POST' ||
        h.host !== host ||
        !/^chrome-extension:\/\/[a-p]{32}$/.test(h.origin || '') ||
        h.authorization !== 'Bearer ' + secret ||
        (origin && origin !== h.origin)
      )
        return respond(res, 403);
      if (req.url === '/pair' && !paired) {
        origin = h.origin;
        secret = randomBytes(32).toString('hex');
        paired = true;
        lastSeen = Date.now();
        clear();
        expire(15 * 60 * 1000);
        return respond(res, 200, { session: secret });
      }
      if (!paired) return respond(res, 403);
      if (req.url === '/stop') {
        respond(res, 200);
        close();
        return;
      }
      if (req.url === '/next') {
        lastSeen = Date.now();
        if (waiting) return respond(res, 409);
        waiting = res;
        const timeout = setTimeout(() => {
          if (waiting === res) {
            waiting = null;
            respond(res, 200);
          }
        }, 10000);
        res.on('close', () => {
          clearTimeout(timeout);
          if (waiting === res) waiting = null;
        });
        flush();
        return;
      }
      if (req.url !== '/result') return respond(res, 404);
      try {
        let body = '';
        req.setEncoding('utf8');
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 256000) throw Error();
        }
        const { id, result } = JSON.parse(body);
        if (closed || !allowed() || !task?.sent || task.id !== id || !result || typeof result !== 'object')
          return respond(res, 409);
        task.finish(null, result);
        respond(res, 200);
      } catch {
        respond(res, 400);
      }
    },
  );
  server.maxConnections = 8;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  host = '127.0.0.1:' + server.address().port;
  expire(120000);
  return {
    code: server.address().port + '-' + secret,
    close,
    get connected() {
      return paired && !closed && Date.now() - lastSeen < 25000;
    },
    request(command, signal) {
      signal?.throwIfAborted();
      if (!allowed() || !this.connected) throw Error('No live shared tab. Pair and share it again.');
      if (task) throw Error('Another shared tab action is running.');
      return new Promise((resolve, reject) => {
        const id = randomUUID();
        const cancel = () => {
          finish(Error('Tab request cancelled. Check the page before retrying.'));
          close();
        };
        const timeout = setTimeout(cancel, 8000);
        function finish(error, value) {
          if (task?.id !== id) return;
          clearTimeout(timeout);
          signal?.removeEventListener('abort', cancel);
          task = null;
          if (error) reject(error);
          else resolve(value);
        }
        signal?.addEventListener('abort', cancel, { once: true });
        task = { id, command, finish };
        flush();
      });
    },
  };
}
module.exports = { listen };
