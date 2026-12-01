'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const api = require('../downloads.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const FILES = {
  windows_x64_setup: ['ww7ats-flutter-windows-x64-setup.exe', 74850000],
  windows_x64_zip: ['ww7ats-flutter-windows-x64.zip', 105000000],
  windows_x64_msix: ['ww7ats-flutter-windows-x64.msix', 106000000],
  windows_arm64_setup: ['ww7ats-flutter-windows-arm64-setup.exe', 56000000],
  windows_arm64_zip: ['ww7ats-flutter-windows-arm64.zip', 82000000],
  linux_x64_tar_gz: ['ww7ats-flutter-linux-x64.tar.gz', 20100000],
};

function manifest(version = '2.2.28') {
  const tag = `v${version}`;
  const assets = {};
  let n = 0;
  for (const [id, [filename, size]] of Object.entries(FILES)) {
    assets[id] = {
      filename,
      url: `https://ad7np.us/ww7ats/${tag}/${filename}`,
      platform: 'x', architecture: 'x', package_type: 'x',
      size,
      sha256: String(++n).repeat(64).slice(0, 64),
    };
  }
  return {
    schema_version: 1, product: 'WW7ATS', channel: 'stable', version,
    build: 31, tag, published_at: '2026-12-01T00:00:00Z',
    source_commit: 'a'.repeat(40), assets,
  };
}

// Minimal DOM derived from the checked-in page so missing ids are detected.
function fakeDocument() {
  const byId = new Map();
  for (const m of html.matchAll(/<(a|span|code|p)\b[^>]*\sid="([^"]+)"[^>]*>/g)) {
    const text = m[1] === 'a' ? undefined : '';
    byId.set(m[2], { id: m[2], textContent: text, href: m[0].match(/href="([^"]*)"/)?.[1] });
  }
  const groups = { '[data-dl-version]': [], '[data-dl-build]': [], '[data-dl-tag]': [] };
  for (const key of Object.keys(groups)) {
    const attr = key.slice(1, -1);
    const count = (html.match(new RegExp(`<span ${attr}>`, 'g')) || []).length;
    for (let i = 0; i < count; i++) groups[key].push({ textContent: 'fallback' });
  }
  return {
    byId, groups,
    getElementById: (id) => byId.get(id) || null,
    querySelectorAll: (sel) => groups[sel] || [],
    snapshot() {
      return JSON.stringify([[...byId.values()], groups]);
    },
  };
}

test('valid manifest updates every target', () => {
  const doc = fakeDocument();
  api.enhance(doc, manifest());
  const m = manifest();
  assert.equal(doc.byId.get('hero-installer').href, m.assets.windows_x64_setup.url);
  assert.equal(doc.byId.get('link-linux-x64-tar-gz').href, m.assets.linux_x64_tar_gz.url);
  assert.equal(doc.byId.get('sha-windows-arm64-zip').textContent, m.assets.windows_arm64_zip.sha256);
  assert.equal(doc.byId.get('size-windows-x64-zip').textContent, '100.1 MiB');
  assert.ok(doc.groups['[data-dl-version]'].length >= 2);
  assert.ok(doc.groups['[data-dl-version]'].every((e) => e.textContent === '2.2.28'));
  assert.ok(doc.groups['[data-dl-build]'].every((e) => e.textContent === '31'));
  assert.ok(doc.groups['[data-dl-tag]'].every((e) => e.textContent === 'v2.2.28'));
});

const bad = {
  'missing required asset': (m) => { delete m.assets.windows_x64_msix; },
  'malformed hash': (m) => { m.assets.linux_x64_tar_gz.sha256 = 'A'.repeat(64); },
  'short hash': (m) => { m.assets.linux_x64_tar_gz.sha256 = 'a'.repeat(63); },
  'off-origin URL': (m) => { m.assets.windows_x64_zip.url = 'https://evil.example/ww7ats/v2.2.28/ww7ats-flutter-windows-x64.zip'; },
  'http URL': (m) => { m.assets.windows_x64_zip.url = m.assets.windows_x64_zip.url.replace('https', 'http'); },
  'wrong tag directory': (m) => { m.assets.windows_x64_zip.url = m.assets.windows_x64_zip.url.replace('v2.2.28', 'v2.2.27'); },
  'zero size': (m) => { m.assets.windows_x64_zip.size = 0; },
  'tag mismatch': (m) => { m.tag = 'v2.2.29'; },
  'bad semver': (m) => { m.version = '2.2'; m.tag = 'v2.2'; },
  'wrong schema': (m) => { m.schema_version = 2; },
  'wrong product': (m) => { m.product = 'Other'; },
};
for (const [name, mutate] of Object.entries(bad)) {
  test(`rejects ${name} and leaves the page untouched`, () => {
    const doc = fakeDocument();
    const before = doc.snapshot();
    const m = manifest();
    mutate(m);
    assert.throws(() => api.enhance(doc, m));
    assert.equal(doc.snapshot(), before);
  });
}

test('missing page element aborts before any change', () => {
  const doc = fakeDocument();
  doc.byId.delete('sha-linux-x64-tar-gz');
  const before = doc.snapshot();
  assert.throws(() => api.enhance(doc, manifest()));
  assert.equal(doc.snapshot(), before);
});

test('fetch failures and bad JSON keep the fallback', async () => {
  for (const f of [
    () => Promise.reject(new Error('offline')),
    () => Promise.resolve({ ok: false }),
    () => Promise.resolve({ ok: true, json: () => Promise.reject(new Error('bad json')) }),
  ]) {
    const doc = fakeDocument();
    const before = doc.snapshot();
    await api.load(doc, f);
    assert.equal(doc.snapshot(), before);
  }
});

test('load fetches without cache and applies a valid manifest', async () => {
  const doc = fakeDocument();
  let seen;
  await api.load(doc, (url, opts) => {
    seen = [url, opts];
    return Promise.resolve({ ok: true, json: () => Promise.resolve(manifest()) });
  });
  assert.deepEqual(seen, ['/ww7ats/downloads.json', { cache: 'no-store' }]);
  assert.equal(doc.byId.get('hero-installer').href.includes('v2.2.28'), true);
});

test('page keeps fallback and unchanged legacy links', () => {
  assert.match(html, /\/ww7ats\/v2\.2\.27\/ww7ats-flutter-windows-x64-setup\.exe/);
  for (const keep of [
    'https://play.google.com/apps/testing/net.wwats.ww7ats',
    'https://testflight.apple.com/join/s3udHAvH',
    '/ww7ats/v2.2.0/ww7ats-linux-arm64-release.deb',
    '/ww7ats/v2.2.0/ww7ats-tvOS-release-unsigned.zip',
  ]) assert.ok(html.includes(keep), keep);
  assert.match(html, /<script src="\/ww7ats\/downloads\.js" defer><\/script>/);
});
