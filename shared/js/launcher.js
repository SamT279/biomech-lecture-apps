import { qrToSvg, qrToSlidePngDataUrl } from './qr.js';
import { showToast } from './app-shell.js';

const STORAGE_KEY = 'cccu_biomech_base_url';

function defaultBaseUrl() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) return saved;
  const url = new URL('./', window.location.href);
  return url.href;
}

function normaliseBaseUrl(raw) {
  let clean = String(raw || '').trim();
  if (!clean) return new URL('./', window.location.href).href;
  if (!/^https?:\/\//i.test(clean)) clean = `https://${clean}`;
  if (!clean.endsWith('/')) clean += '/';
  return clean;
}

function buildModuleUrl(baseUrl, modulePath, variant) {
  const url = new URL(modulePath, baseUrl);
  if (variant === 'advanced') {
    url.searchParams.set('level', 'advanced');
  } else if (variant === 'projector') {
    url.searchParams.set('mode', 'projector');
  }
  return url.href;
}

function buildEmbedSnippet(baseUrl, mod, variant) {
  const url = new URL(mod.path, baseUrl);
  url.searchParams.set('embed', '1');
  if (variant === 'advanced') url.searchParams.set('level', 'advanced');
  if (variant === 'projector') url.searchParams.set('mode', 'projector');
  return `<iframe src="${url.href}" title="${mod.title}" width="100%" height="780" style="border:1px solid #cbd5e1;border-radius:10px;" loading="lazy"></iframe>`;
}

async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(`${label} copied to clipboard`);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast(`${label} copied to clipboard`);
  }
}

function triggerDownload(href, filename) {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function renderLiveCard(mod, getBaseUrl) {
  const card = document.createElement('article');
  card.className = 'module-card';
  card.dataset.moduleId = mod.id;

  let variant = 'core';

  card.innerHTML = `
    <div class="module-card__meta">
      <span class="badge badge--category">${mod.category}</span>
      <span class="badge badge--live">Live & Ready</span>
    </div>
    <div>
      <h3 class="module-card__title">${mod.title}</h3>
      <p class="module-card__summary">${mod.summary}</p>
    </div>
    <ul class="module-card__highlights">
      ${mod.highlights.map((h) => `<li>${h}</li>`).join('')}
    </ul>
    <div class="level-pills">
      ${mod.levels.map((l) => `<span class="level-pill">${l}</span>`).join('')}
    </div>
    <div class="share-panel">
      <div class="share-controls">
        <div class="share-mode-row">
          <label class="control-hint" for="variant-${mod.id}" style="margin:0;font-weight:700;">Link / QR target:</label>
          <select id="variant-${mod.id}" class="select-input" style="width:auto;min-height:32px;padding:3px 8px;">
            <option value="core">Core (Level 4–5)</option>
            <option value="advanced">Advanced (Level 6 / MSc)</option>
            <option value="projector">Projector Mode</option>
          </select>
        </div>
        <div class="share-actions">
          <a class="btn" data-role="launch" href="${mod.path}">Open App</a>
          <button type="button" class="btn btn--secondary" data-role="copy-link">Copy Link</button>
          <button type="button" class="btn btn--secondary" data-role="copy-embed">Copy Blackboard Embed</button>
        </div>
        <div class="embed-snippet" data-role="snippet" title="Blackboard Ultra / Learn iframe embed code"></div>
      </div>
      <div class="qr-box">
        <div class="qr-box__svg" data-role="qr-preview"></div>
        <div class="qr-box__actions">
          <button type="button" class="btn btn--secondary" data-role="dl-png" title="Download high-resolution slide-ready PNG with title">PNG</button>
          <button type="button" class="btn btn--secondary" data-role="dl-svg" title="Download crisp vector SVG">SVG</button>
        </div>
      </div>
    </div>
  `;

  const variantSelect = card.querySelector(`#variant-${mod.id}`);
  const launchLink = card.querySelector('[data-role="launch"]');
  const snippetEl = card.querySelector('[data-role="snippet"]');
  const qrPreview = card.querySelector('[data-role="qr-preview"]');
  const copyLinkBtn = card.querySelector('[data-role="copy-link"]');
  const copyEmbedBtn = card.querySelector('[data-role="copy-embed"]');
  const dlPngBtn = card.querySelector('[data-role="dl-png"]');
  const dlSvgBtn = card.querySelector('[data-role="dl-svg"]');

  function refresh() {
    const base = getBaseUrl();
    const targetUrl = buildModuleUrl(base, mod.path, variant);
    const localHref = buildModuleUrl(new URL('./', window.location.href).href, mod.path, variant);
    const snippet = buildEmbedSnippet(base, mod, variant);

    launchLink.setAttribute('href', localHref);
    snippetEl.textContent = snippet;

    try {
      qrPreview.innerHTML = qrToSvg(targetUrl, {
        ariaLabel: `QR code for ${mod.shortTitle} (${variant})`,
      });
    } catch (err) {
      qrPreview.textContent = err.message;
    }
  }

  variantSelect.addEventListener('change', () => {
    variant = variantSelect.value;
    refresh();
  });

  copyLinkBtn.addEventListener('click', () => {
    const url = buildModuleUrl(getBaseUrl(), mod.path, variant);
    copyText(url, 'Direct link');
  });

  copyEmbedBtn.addEventListener('click', () => {
    const snippet = buildEmbedSnippet(getBaseUrl(), mod, variant);
    copyText(snippet, 'Blackboard iframe snippet');
  });

  dlPngBtn.addEventListener('click', () => {
    const url = buildModuleUrl(getBaseUrl(), mod.path, variant);
    const suffix = variant === 'core' ? '' : ` (${variant === 'advanced' ? 'Advanced' : 'Projector'})`;
    const pngUrl = qrToSlidePngDataUrl(url, {
      title: `${mod.shortTitle}${suffix}`,
      subtitle: url.replace(/^https?:\/\//, ''),
      scale: 14,
    });
    triggerDownload(pngUrl, `qr-${mod.id}-${variant}.png`);
    showToast('Downloaded slide-ready QR PNG');
  });

  dlSvgBtn.addEventListener('click', () => {
    const url = buildModuleUrl(getBaseUrl(), mod.path, variant);
    const svg = qrToSvg(url);
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const blobUrl = URL.createObjectURL(blob);
    triggerDownload(blobUrl, `qr-${mod.id}-${variant}.svg`);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    showToast('Downloaded vector QR SVG');
  });

  refresh();
  return { card, refresh };
}

function renderPlannedCard(mod) {
  const card = document.createElement('article');
  card.className = 'module-card module-card--planned';
  card.innerHTML = `
    <div class="module-card__meta">
      <span class="badge badge--category">${mod.category}</span>
      <span class="badge badge--planned">Planned Module</span>
    </div>
    <div>
      <h3 class="module-card__title">${mod.title}</h3>
      <p class="module-card__summary">${mod.summary}</p>
    </div>
    <ul class="module-card__highlights">
      ${mod.highlights.map((h) => `<li>${h}</li>`).join('')}
    </ul>
    <div class="level-pills">
      ${mod.levels.map((l) => `<span class="level-pill">${l}</span>`).join('')}
    </div>
  `;
  return card;
}

async function bootLauncher() {
  const baseUrlInput = document.getElementById('base-url-input');
  const resetBaseBtn = document.getElementById('reset-base-url');
  const liveGrid = document.getElementById('live-modules-grid');
  const plannedGrid = document.getElementById('planned-modules-grid');

  let currentBaseUrl = normaliseBaseUrl(defaultBaseUrl());
  baseUrlInput.value = currentBaseUrl;

  const refreshers = [];
  const getBaseUrl = () => currentBaseUrl;

  const res = await fetch('./modules.json');
  const modules = await res.json();

  const plannedHeading = document.getElementById('planned-heading');
  let plannedCount = 0;

  for (const mod of modules) {
    if (mod.status === 'live') {
      const { card, refresh } = renderLiveCard(mod, getBaseUrl);
      liveGrid.appendChild(card);
      refreshers.push(refresh);
    } else {
      plannedGrid.appendChild(renderPlannedCard(mod));
      plannedCount++;
    }
  }

  if (plannedCount > 0) {
    if (plannedHeading) plannedHeading.hidden = false;
    plannedGrid.hidden = false;
  }

  baseUrlInput.addEventListener('change', () => {
    currentBaseUrl = normaliseBaseUrl(baseUrlInput.value);
    baseUrlInput.value = currentBaseUrl;
    localStorage.setItem(STORAGE_KEY, currentBaseUrl);
    refreshers.forEach((fn) => fn());
    showToast('Updated QR codes & embed URLs');
  });

  resetBaseBtn.addEventListener('click', () => {
    localStorage.removeItem(STORAGE_KEY);
    currentBaseUrl = normaliseBaseUrl(new URL('./', window.location.href).href);
    baseUrlInput.value = currentBaseUrl;
    refreshers.forEach((fn) => fn());
    showToast('Reset to current page URL');
  });
}

bootLauncher().catch((err) => {
  const el = document.getElementById('live-modules-grid');
  if (el) {
    el.innerHTML = `<div class="notice notice--alert">Could not load <code>modules.json</code>: ${err.message}. Serve this folder via GitHub Pages or a local static server.</div>`;
  }
});
