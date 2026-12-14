import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync, constants } from 'node:zlib';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'activity-precompress-assets',
      apply: 'build',
      enforce: 'post',
      writeBundle(output, bundle) {
        if (!output.dir) return;
        // Only immutable, hashed assets. Never cache dynamic or private responses here.
        for (const item of Object.values(bundle)) {
          if (!/\.(js|css)$/.test(item.fileName)) continue;
          const target = join(output.dir, item.fileName);
          const data = readFileSync(target);
          if (data.length < 500) continue;
          writeFileSync(
            target + '.br',
            brotliCompressSync(data, {
              params: {
                [constants.BROTLI_PARAM_QUALITY]: 11,
                [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
              },
            })
          );
          writeFileSync(target + '.gz', gzipSync(data, { level: 9 }));
        }
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    proxy: { '/api': 'http://127.0.0.1:8787', '/auth': 'http://127.0.0.1:8787' },
  },
});
