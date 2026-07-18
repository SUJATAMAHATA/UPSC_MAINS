const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const https = require('https');

const host = process.env.HOST || '0.0.0.0';
const port = Number(process.env.PORT || process.env.BACKEND_PORT || 10000);
const dbFile = path.join(__dirname, 'db.json');

const keepAliveEnabled = process.env.KEEP_ALIVE_ENABLED !== 'false';
const keepAliveUrl = process.env.KEEP_ALIVE_URL || process.env.RENDER_EXTERNAL_URL || `http://${host}:${port}`;
const keepAliveIntervalMs = Number(process.env.KEEP_ALIVE_INTERVAL_MS || 10 * 60 * 1000);

if (keepAliveUrl.includes('0.0.0.0')) {
  console.log('[keepalive] skipping local bind address for ping; set KEEP_ALIVE_URL to your deployed Render URL');
}

function pingUrl(url) {
  return new Promise((resolve) => {
    const client = url.startsWith('https:') ? https : http;
    const request = client.get(url, (response) => {
      response.resume();
      response.on('end', () => {
        resolve({ ok: response.statusCode >= 200 && response.statusCode < 400, statusCode: response.statusCode });
      });
    });

    request.on('error', (error) => {
      resolve({ ok: false, error: error.message });
    });
  });
}

function startKeepAlive() {
  if (!keepAliveEnabled) {
    console.log('[keepalive] disabled');
    return;
  }

  const runPing = async () => {
    const result = await pingUrl(keepAliveUrl);
    if (result.ok) {
      console.log(`[keepalive] ping ok -> ${keepAliveUrl} (${result.statusCode})`);
    } else {
      console.log(`[keepalive] ping failed -> ${keepAliveUrl} (${result.error || result.statusCode})`);
    }
  };

  runPing();
  setInterval(runPing, keepAliveIntervalMs);
}

function startJsonServer() {
  const jsonServerEntry = path.join(__dirname, 'node_modules', 'json-server', 'lib', 'cli', 'bin.js');
  const child = spawn(process.execPath, [jsonServerEntry, '--watch', dbFile, '--host', host, '--port', String(port)], {
    cwd: __dirname,
    stdio: 'inherit',
    env: process.env,
  });

  child.on('exit', (code) => {
    process.exit(code || 1);
  });
}

console.log(`[server] starting json-server on ${host}:${port}`);
startKeepAlive();
startJsonServer();
