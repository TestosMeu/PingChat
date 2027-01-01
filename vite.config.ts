import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import type { Plugin, ViteDevServer } from 'vite';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

function getLocalNetworkUrls(port: number): string[] {
  const interfaces = os.networkInterfaces();
  const urls: string[] = [];
  for (const ifaceList of Object.values(interfaces)) {
    if (!ifaceList) continue;
    for (const iface of ifaceList) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}

function attachLocalApi(
  middlewares: ViteDevServer['middlewares'],
  getPort: () => number,
) {
  const sseClients = new Set<import('node:http').ServerResponse>();

      const broadcastStateUpdate = (updatedAt: number, clientId: string) => {
        const msg = `data: ${JSON.stringify({ updatedAt, clientId })}\n\n`;
        for (const client of sseClients) {
          try {
            client.write(msg);
          } catch {
            sseClients.delete(client);
          }
        }
      };

      middlewares.use('/api/state/version', (req, res, next) => {
        if (req.method !== 'GET') {
          next();
          return;
        }
        let updatedAt = 0;
        try {
          if (fs.existsSync(STATE_FILE)) {
            const existing = JSON.parse(
              fs.readFileSync(STATE_FILE, 'utf-8'),
            ) as Record<string, unknown>;
            if (typeof existing.updatedAt === 'number') updatedAt = existing.updatedAt;
          }
        } catch {
          // ignore
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({ updatedAt }));
      });

      middlewares.use('/api/state/events', (req, res, next) => {
        if (req.method !== 'GET') {
          next();
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        res.write(': connected\n\n');
        sseClients.add(res);
        const ping = setInterval(() => {
          try {
            res.write(': ping\n\n');
          } catch {
            clearInterval(ping);
            sseClients.delete(res);
          }
        }, 25_000);
        req.on('close', () => {
          clearInterval(ping);
          sseClients.delete(res);
        });
      });

      middlewares.use('/api/network-info', (_req, res) => {
        const port = getPort();
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            port,
            urls: getLocalNetworkUrls(port),
          }),
        );
      });

      middlewares.use('/api/tts', (req, res, next) => {
        if (req.method !== 'POST') {
          next();
          return;
        }
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', async () => {
          try {
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf-8')) as {
              text?: string;
              voice?: string;
              rate?: number;
              pitch?: number;
            };
            const text = (payload.text || '').trim();
            if (!text) {
              res.statusCode = 400;
              res.end('Missing text');
              return;
            }
            const voice = (payload.voice || 'en-US-AvaMultilingualNeural').trim();
            const rateNum = typeof payload.rate === 'number' ? payload.rate : 1.0;
            const pitchNum = typeof payload.pitch === 'number' ? payload.pitch : 1.0;

            const ratePct = Math.round((rateNum - 1) * 100);
            const pitchHz = Math.round((pitchNum - 1) * 40);
            const rateStr = `${ratePct >= 0 ? '+' : ''}${ratePct}%`;
            const pitchStr = `${pitchHz >= 0 ? '+' : ''}${pitchHz}Hz`;

            const tts = new MsEdgeTTS();
            await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
            const { audioStream } = tts.toStream(text, { rate: rateStr, pitch: pitchStr });

            const audioChunks: Buffer[] = [];
            for await (const c of audioStream) {
              audioChunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
            }
            tts.close();

            const audioBuffer = Buffer.concat(audioChunks);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'audio/mpeg');
            res.setHeader('Content-Length', String(audioBuffer.length));
            res.setHeader('Cache-Control', 'no-store');
            res.end(audioBuffer);
          } catch (err) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'text/plain');
            res.end(String(err));
          }
        });
      });

      middlewares.use('/api/state', (req, res, next) => {
        if (req.url && req.url !== '/' && req.url !== '') {
          next();
          return;
        }

        if (req.method === 'GET') {
          try {
            if (!fs.existsSync(STATE_FILE)) {
              res.statusCode = 204;
              res.end();
              return;
            }
            const raw = fs.readFileSync(STATE_FILE, 'utf-8');
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Cache-Control', 'no-store');
            res.end(raw);
          } catch (err) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: String(err) }));
          }
          return;
        }

        if (req.method === 'PUT' || req.method === 'POST') {
          const chunks: Buffer[] = [];
          req.on('data', (chunk: Buffer) => chunks.push(chunk));
          req.on('end', () => {
            try {
              const body = Buffer.concat(chunks).toString('utf-8');
              const incoming = JSON.parse(body) as Record<string, unknown>;
              if (!fs.existsSync(DATA_DIR)) {
                fs.mkdirSync(DATA_DIR, { recursive: true });
              }

              // Optimistic concurrency control:
              // Never let a stale device (e.g. background PC tab) overwrite newer messages saved by another device!
              let existingTs = 0;
              const baseVersionHeader = Number(req.headers['x-base-version'] || 0);
              if (fs.existsSync(STATE_FILE)) {
                try {
                  const existing = JSON.parse(
                    fs.readFileSync(STATE_FILE, 'utf-8'),
                  ) as Record<string, unknown>;
                  existingTs =
                    typeof existing.updatedAt === 'number' ? existing.updatedAt : 0;

                  if (existingTs > 0 && baseVersionHeader > 0 && baseVersionHeader < existingTs) {
                    res.statusCode = 409;
                    res.setHeader('Content-Type', 'application/json');
                    res.end(
                      JSON.stringify({ ok: false, conflict: true, updatedAt: existingTs }),
                    );
                    return;
                  }

                  if (
                    Array.isArray(existing.sessions) &&
                    existing.sessions.length > 0 &&
                    !Array.isArray(incoming.sessions)
                  ) {
                    incoming.sessions = existing.sessions;
                    if (existing.activeSessionId) {
                      incoming.activeSessionId = existing.activeSessionId;
                    }
                  }
                } catch {
                  // Ignore parse errors on existing file
                }
              }

              const serverTs = Math.max(Date.now(), existingTs + 1);
              incoming.updatedAt = serverTs;
              const finalPayload = JSON.stringify(incoming);

              const tmpFile = `${STATE_FILE}.tmp`;
              fs.writeFileSync(tmpFile, finalPayload, 'utf-8');
              fs.renameSync(tmpFile, STATE_FILE);
              const senderId = String(req.headers['x-client-id'] || '');
              broadcastStateUpdate(serverTs, senderId);
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: true, updatedAt: serverTs }));
            } catch (err) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: String(err) }));
            }
          });
          return;
        }

        next();
      });
}

const proxyConfig = {
  '/kobold': {
    target: 'http://127.0.0.1:5001',
    changeOrigin: true,
    rewrite: (p: string) => p.replace(/^\/kobold/, ''),
  },
  // NVIDIA NIM (integrate.api.nvidia.com) does not send CORS headers,
  // so the browser must reach it through this proxy (dev and preview/build).
  '/api/nvidia': {
    target: 'https://integrate.api.nvidia.com',
    changeOrigin: true,
    rewrite: (p: string) => p.replace(/^\/api\/nvidia/, ''),
  },
  // OpenAI also sends no CORS headers.
  '/api/openai': {
    target: 'https://api.openai.com',
    changeOrigin: true,
    rewrite: (p: string) => p.replace(/^\/api\/openai/, ''),
  },
};

function localStateApiPlugin(): Plugin {
  return {
    name: 'rp-phone-local-state-api',
    configureServer(server) {
      attachLocalApi(server.middlewares, () => server.config.server.port ?? 5175);
    },
    configurePreviewServer(server) {
      attachLocalApi(server.middlewares, () => server.config.preview.port ?? 4173);
    },
  };
}

export default defineConfig({
  plugins: [react(), localStateApiPlugin()],
  server: {
    host: true,
    port: 5175,
    proxy: proxyConfig,
  },
  preview: {
    host: true,
    port: 4173,
    proxy: proxyConfig,
  },
});
