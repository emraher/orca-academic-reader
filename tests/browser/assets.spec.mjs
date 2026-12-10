import { test, expect } from '@playwright/test';
import { readFile, readdir } from 'node:fs/promises';
import { fontPdf, cjkPdf, imagePdf } from '../fixtures/support-assets.mjs';

async function host(page, bytes) {
  const errors = [], external = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', req => {
    requests.push(req.url());
    if (!req.url().startsWith('http://127.0.0.1:4173/')) external.push(req.url());
  });
  await page.addInitScript(bytes => {
    window.orca = { document: {
      onDidChange(listener) {
        queueMicrotask(() => listener({ version: 1, content: { kind: 'bytes', bytes: new Uint8Array(bytes).buffer } }));
        return { dispose() {} };
      }, applyEdit() { throw new Error('PDF writes forbidden'); },
    } };
  }, [...bytes]);
  await page.goto('/editor/index.html');
  await expect(page.locator('#status')).toContainText('Read only');
  return { errors, external, requests };
}

test('all packaged web fonts load and preserve upstream standard-font rendering exactly', async ({ page }) => {
  const { errors, external } = await host(page, fontPdf());
  const names = (await readdir('node_modules/pdfjs-dist/standard_fonts')).filter(n => /\.(pfb|ttf)$/.test(n));
  await page.route('**/upstream-fonts/*', async route => {
    const name = new URL(route.request().url()).pathname.split('/').pop();
    await route.fulfill({ body: await readFile('node_modules/pdfjs-dist/standard_fonts/' + name), contentType: 'application/octet-stream' });
  });
  const hashes = await page.evaluate(async ({ bytes, names }) => {
    const pdfjs = await import('/editor/vendor/build/pdf.mjs');
    const { ReaderBinaryDataFactory } = await import('/editor/font-data.mjs');
    for (const [i, name] of names.entries()) {
      const face = new FontFace('packaged' + i, `url(/editor/vendor/standard_fonts/${name.replace(/\.(pfb|ttf)$/, '.woff')})`);
      await face.load();
      if (face.status !== 'loaded') throw Error('Invalid web font: ' + name);
    }
    const url = path => new URL(path, location.href).href;
    const hashes = [];
    for (const converted of [false, true]) {
      const task = pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, useWasm: false,
        useWorkerFetch: false, isEvalSupported: false, fontExtraProperties: true,
        ...(converted ? { BinaryDataFactory: ReaderBinaryDataFactory } : {}),
        standardFontDataUrl: url(converted ? '/editor/vendor/standard_fonts/' : '/upstream-fonts/'),
      });
      const doc = await task.promise;
      const pdfPage = await doc.getPage(1), viewport = pdfPage.getViewport({ scale: 1 });
      const canvas = document.createElement('canvas'); canvas.width = viewport.width; canvas.height = viewport.height;
      const ctx = canvas.getContext('2d');
      await pdfPage.render({ canvas, canvasContext: ctx, viewport }).promise;
      let hash = 2166136261;
      for (const byte of ctx.getImageData(0, 0, canvas.width, canvas.height).data) hash = Math.imul(hash ^ byte, 16777619) >>> 0;
      hashes.push(hash); await task.destroy();
    }
    return hashes;
  }, { bytes: [...fontPdf()], names });
  expect(hashes[0]).toBe(hashes[1]);
  expect(errors).toEqual([]); expect(external).toEqual([]);
});

test('text CMaps retain Japanese extraction, text selection and search with local assets', async ({ page }) => {
  const { errors, external, requests } = await host(page, cjkPdf());
  await expect(page.locator('.page .textLayer')).toContainText('日本語');
  await page.locator('#findToggle').click(); await page.locator('#query').fill('日本語');
  await expect(page.locator('#matches')).toHaveText('1 / 1');
  expect(requests.some(url => url.endsWith('/cmaps/UniJIS-UCS2-H'))).toBe(true);
  expect(requests.some(url => url.endsWith('/cmaps/Adobe-Japan1-UCS2'))).toBe(true);
  expect(requests.some(url => /\.(wasm|bcmap|ttf|pfb|icc)$/.test(url))).toBe(false);
  expect(errors).toEqual([]); expect(external).toEqual([]);
});

test('JavaScript decoders render JPEG2000 and fax images, and ICC uses its alternate colors', async ({ page }) => {
  const { errors, external, requests } = await host(page, imagePdf());
  // Test-only access to production renderer flags via an independent PDF.js task.
  const pixels = await page.evaluate(async bytes => {
    const pdfjs = await import('/editor/vendor/build/pdf.mjs');
    const { ReaderBinaryDataFactory } = await import('/editor/font-data.mjs');
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes), useWasm: false, isEvalSupported: false,
      useWorkerFetch: false, BinaryDataFactory: ReaderBinaryDataFactory,
      wasmUrl: new URL('/editor/vendor/decoders/', location.href).href });
    const doc = await task.promise, result = [];
    for (let i = 1; i <= 3; i++) {
      const pdfPage = await doc.getPage(i), viewport = pdfPage.getViewport({ scale: 1 });
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 120;
      const ctx = canvas.getContext('2d');
      await pdfPage.render({ canvas, canvasContext: ctx, viewport }).promise;
      const sample = (x, y) => [...ctx.getImageData(x, y, 1, 1).data];
      result.push(i === 2 ? [sample(30, 30), sample(50, 30)] : [sample(40, 40), sample(80, 40), sample(40, 80)]);
    }
    await task.destroy(); return result;
  }, [...imagePdf()]);
  expect(pixels[0]).toEqual([[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255]]);
  expect(pixels[1]).toEqual([[0, 0, 0, 255], [255, 255, 255, 255]]);
  expect(pixels[2][0]).toEqual([255, 0, 0, 255]);
  expect(requests.some(url => url.endsWith('/decoders/openjpeg_nowasm_fallback.js'))).toBe(true);
  expect(requests.some(url => url.endsWith('/decoders/jbig2_nowasm_fallback.js'))).toBe(true);
  expect(requests.some(url => url.endsWith('.wasm'))).toBe(false);
  expect(errors).toEqual([]); expect(external).toEqual([]);
});
