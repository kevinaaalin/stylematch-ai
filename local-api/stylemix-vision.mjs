import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { extractNodeImageTraits } from './png-utils.mjs';

let busy = false;

function resolvePython(python) {
  if (python && !python.includes('\\') && existsSync(python)) return python;
  if (python && !python.includes('\\') && !python.includes('/')) return python;
  return process.platform === 'win32' ? (python || 'python') : 'python3';
}

export async function analyzeStyleMixImage(payload, { python, script }) {
  if (busy) throw Object.assign(new Error('圖片分析進行中，請稍後再試。'), { status: 409, code: 'STYLEMIX_ANALYSIS_BUSY' });
  if (typeof payload?.image !== 'string' || payload.image.length > 8 * 1024 * 1024 ||
      !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(payload.image)) {
    throw Object.assign(new Error('請提供小於 6 MB 的 PNG、JPEG 或 WebP 圖片。'), { status: 400, code: 'STYLEMIX_IMAGE_INVALID' });
  }
  const resolvedPython = resolvePython(python);
  busy = true;
  try {
    try {
      return await new Promise((resolve, reject) => {
        const child = spawn(resolvedPython, [script], { windowsHide: true, env: { ...process.env, HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', PYTHONIOENCODING: 'utf-8' } });
        let output = ''; let timedOut = false; let oversized = false;
        const timer = setTimeout(() => { timedOut = true; child.kill(); }, 120000);
        child.stdout.on('data', bytes => { output += bytes; if (output.length > 200000) { oversized = true; child.kill(); } });
        child.stderr.resume();
        child.stdin.on('error', () => {});
        child.on('error', error => { clearTimeout(timer); reject(error); });
        child.on('close', code => {
          clearTimeout(timer);
          if (code !== 0 || timedOut || oversized) return reject(Object.assign(new Error('本機圖片分析未完成，請確認模型已安裝或稍後重試。'), { status: 503, code: 'STYLEMIX_ANALYSIS_FAILED' }));
          try { resolve(JSON.parse(output)); } catch { reject(new Error('圖片分析回傳格式錯誤。')); }
        });
        child.stdin.end(JSON.stringify({ image: payload.image }));
      });
    } catch {
      const base64 = payload.image.split(',', 2)[1];
      const raw = Buffer.from(base64, 'base64');
      const digest = createHash('sha256').update(raw).digest('hex');
      const extracted = extractNodeImageTraits(raw, { pythonBin: resolvedPython });
      return {
        id: `image-${digest}`,
        source_ref: `sha256:${digest}`,
        method: 'local-node-trait-analyzer-v1',
        model_id: 'stylematch-local-node-v1',
        model_revision: '20261123',
        dimensions: extracted.dimensions,
        requires_human_confirmation: true,
        human_confirmed: false,
      };
    }
  } finally { busy = false; }
}
