/* Progressive enhancement: replaces the checked-in download links with the
 * values in /ww7ats/downloads.json, only if the whole manifest is valid and
 * every target element exists. Otherwise the static page is left untouched. */
(function (root) {
  'use strict';

  var MANIFEST_URL = '/ww7ats/downloads.json';
  var ORIGIN = 'https://ad7np.us';
  var SCHEMA_VERSION = 1;
  var SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
  var SHA256 = /^[0-9a-f]{64}$/;

  // logical id -> expected filename, element suffix used by the page
  var ASSETS = {
    windows_x64_setup: { filename: 'ww7ats-flutter-windows-x64-setup.exe', slot: 'windows-x64-setup' },
    windows_x64_zip: { filename: 'ww7ats-flutter-windows-x64.zip', slot: 'windows-x64-zip' },
    windows_x64_msix: { filename: 'ww7ats-flutter-windows-x64.msix', slot: 'windows-x64-msix' },
    windows_arm64_setup: { filename: 'ww7ats-flutter-windows-arm64-setup.exe', slot: 'windows-arm64-setup' },
    windows_arm64_zip: { filename: 'ww7ats-flutter-windows-arm64.zip', slot: 'windows-arm64-zip' },
    linux_x64_tar_gz: { filename: 'ww7ats-flutter-linux-x64.tar.gz', slot: 'linux-x64-tar-gz' }
  };

  function fail(message) {
    throw new Error('Invalid downloads manifest: ' + message);
  }

  function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function isPositiveInteger(value) {
    return typeof value === 'number' && isFinite(value) && Math.floor(value) === value && value > 0;
  }

  function formatSize(bytes) {
    var kib = bytes / 1024;
    if (kib < 1024) return kib.toFixed(1) + ' KiB';
    var mib = kib / 1024;
    if (mib < 1024) return mib.toFixed(1) + ' MiB';
    return (mib / 1024).toFixed(1) + ' GiB';
  }

  function validateManifest(manifest) {
    if (!isObject(manifest)) fail('not an object');
    if (manifest.schema_version !== SCHEMA_VERSION) fail('unsupported schema_version');
    if (manifest.product !== 'WW7ATS') fail('unexpected product');
    if (typeof manifest.version !== 'string' || !SEMVER.test(manifest.version)) fail('bad version');
    if (manifest.tag !== 'v' + manifest.version) fail('tag does not match version');
    if (!isPositiveInteger(manifest.build)) fail('bad build');
    if (!isObject(manifest.assets)) fail('missing assets');

    var prefix = ORIGIN + '/ww7ats/' + manifest.tag + '/';
    var assets = {};
    Object.keys(ASSETS).forEach(function (id) {
      var entry = manifest.assets[id];
      if (!isObject(entry)) fail('missing asset ' + id);
      if (entry.filename !== ASSETS[id].filename) fail('unexpected filename for ' + id);
      if (typeof entry.url !== 'string' || entry.url !== prefix + entry.filename) fail('unsafe URL for ' + id);
      if (!isPositiveInteger(entry.size)) fail('bad size for ' + id);
      if (typeof entry.sha256 !== 'string' || !SHA256.test(entry.sha256)) fail('bad sha256 for ' + id);
      assets[id] = { url: entry.url, size: entry.size, sha256: entry.sha256, slot: ASSETS[id].slot };
    });
    return { version: manifest.version, build: manifest.build, tag: manifest.tag, assets: assets };
  }

  function listAll(document, selector) {
    return Array.prototype.slice.call(document.querySelectorAll(selector));
  }

  // Resolve every target first; nothing is modified unless all exist.
  function buildUpdates(document, release) {
    var updates = [];
    function one(id, property, value) {
      var element = document.getElementById(id);
      if (!element) fail('page is missing #' + id);
      updates.push({ element: element, property: property, value: value });
    }
    function many(selector, value) {
      var elements = listAll(document, selector);
      if (!elements.length) fail('page is missing ' + selector);
      elements.forEach(function (element) {
        updates.push({ element: element, property: 'textContent', value: value });
      });
    }

    many('[data-dl-version]', release.version);
    many('[data-dl-build]', String(release.build));
    many('[data-dl-tag]', release.tag);
    Object.keys(release.assets).forEach(function (id) {
      var asset = release.assets[id];
      if (asset.slot !== 'windows-x64-setup') one('link-' + asset.slot, 'href', asset.url);
      one('size-' + asset.slot, 'textContent', formatSize(asset.size));
      one('sha-' + asset.slot, 'textContent', asset.sha256);
    });
    one('hero-installer', 'href', release.assets.windows_x64_setup.url);
    return updates;
  }

  function applyUpdates(updates) {
    updates.forEach(function (update) {
      update.element[update.property] = update.value;
    });
  }

  function enhance(document, manifest) {
    var release = validateManifest(manifest);
    applyUpdates(buildUpdates(document, release));
  }

  function load(document, fetchFn) {
    return fetchFn(MANIFEST_URL, { cache: 'no-store' })
      .then(function (response) {
        if (!response || !response.ok) throw new Error('Downloads manifest unavailable');
        return response.json();
      })
      .then(function (manifest) { enhance(document, manifest); })
      .catch(function () { /* keep the checked-in fallback page */ });
  }

  var api = {
    MANIFEST_URL: MANIFEST_URL,
    validateManifest: validateManifest,
    buildUpdates: buildUpdates,
    enhance: enhance,
    formatSize: formatSize,
    load: load
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root && root.document && typeof root.fetch === 'function') {
    root.document.addEventListener('DOMContentLoaded', function () {
      load(root.document, root.fetch.bind(root));
    });
  }
})(typeof window !== 'undefined' ? window : null);
