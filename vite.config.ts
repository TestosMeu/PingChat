import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import type { Plugin } from 'vite';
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

function localStateApiPlugin(): Plugin {
  return {
    name: 'rp-phone-local-state-api',
    configureServer(server) {
      server.middlewares.use('/api/network-info', (_req, res) => {
        const port = server.config.server.port ?? 5175;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            port,
            urls: getLocalNetworkUrls(port),
          }),
        );
      });

      server.middlewares.use('/api/tts', (req, res, next) => {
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

      server.middlewares.use('/api/state', (req, res, next) => {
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
              // Validate JSON before writing
              JSON.parse(body);
              if (!fs.existsSync(DATA_DIR)) {
                fs.mkdirSync(DATA_DIR, { recursive: true });
              }
              const tmpFile = `${STATE_FILE}.tmp`;
              fs.writeFileSync(tmpFile, body, 'utf-8');
              fs.renameSync(tmpFile, STATE_FILE);
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: true }));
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
    },
  };
}

export default defineConfig({
  plugins: [react(), localStateApiPlugin()],
  server: {
    host: true,
    port: 5175,
    proxy: {
      '/kobold': {
        target: 'http://127.0.0.1:5001',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/kobold/, ''),
      },
    },
  },
});
