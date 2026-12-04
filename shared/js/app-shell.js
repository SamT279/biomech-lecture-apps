/**
 * Shared App Shell controller for all CCCU Biomechanics Interactive Apps.
 * Handles:
 *  - URL parameters: ?level=core|advanced, ?mode=projector, ?embed=1, ?preset=<id>
 *  - Automatic iframe detection for Blackboard Ultra/Learn embeds
 *  - Core / Advanced tier switching
 *  - Projector Mode toggle + Sidebar collapse toggle
 *  - Toast feedback helper
 */

export function parseShellParams(search = window.location.search) {
  const params = new URLSearchParams(search);
  const level = params.get('level') === 'advanced' ? 'advanced' : 'core';
  const projector = params.get('mode') === 'projector';
  let isIframe = false;
  try {
    isIframe = window.self !== window.top;
  } catch {
    isIframe = true;
  }
  const embed = params.get('embed') === '1' || isIframe;
  const preset = params.get('preset') || null;
  return { level, projector, embed, preset };
}

export function initAppShell({ onLevelChange, onProjectorChange } = {}) {
  const state = parseShellParams();

  if (state.embed) {
    document.body.classList.add('embed-mode');
  }

  const coreBtn = document.querySelector('[data-level-btn="core"]');
  const advBtn = document.querySelector('[data-level-btn="advanced"]');
  const projectorBtn = document.querySelector('[data-action="toggle-projector"]');
  const sidebarBtn = document.querySelector('[data-action="toggle-sidebar"]');
  const openFullBtn = document.querySelector('[data-action="open-fullscreen"]');

  function applyLevel(level, notify = true) {
    state.level = level === 'advanced' ? 'advanced' : 'core';
    document.body.classList.toggle('level-advanced', state.level === 'advanced');
    if (coreBtn) coreBtn.setAttribute('aria-pressed', String(state.level === 'core'));
    if (advBtn) advBtn.setAttribute('aria-pressed', String(state.level === 'advanced'));
    if (notify && typeof onLevelChange === 'function') {
      onLevelChange(state.level);
    }
  }

  function applyProjector(enabled, notify = true) {
    state.projector = Boolean(enabled);
    document.body.classList.toggle('projector-mode', state.projector);
    if (projectorBtn) {
      projectorBtn.setAttribute('aria-pressed', String(state.projector));
    }
    if (notify && typeof onProjectorChange === 'function') {
      onProjectorChange(state.projector);
    }
  }

  if (coreBtn) coreBtn.addEventListener('click', () => applyLevel('core'));
  if (advBtn) advBtn.addEventListener('click', () => applyLevel('advanced'));

  if (projectorBtn) {
    projectorBtn.addEventListener('click', () => applyProjector(!state.projector));
  }

  if (sidebarBtn) {
    sidebarBtn.addEventListener('click', () => {
      const collapsed = document.body.classList.toggle('sidebar-collapsed');
      sidebarBtn.setAttribute('aria-pressed', String(collapsed));
      sidebarBtn.textContent = collapsed ? 'Show Controls' : 'Hide Controls';
      window.dispatchEvent(new Event('resize'));
    });
  }

  if (openFullBtn) {
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('embed');
    openFullBtn.setAttribute('href', cleanUrl.toString());
  }

  applyLevel(state.level, false);
  applyProjector(state.projector, false);

  return {
    get state() {
      return { ...state };
    },
    setLevel: (lvl) => applyLevel(lvl, true),
    setProjector: (flag) => applyProjector(flag, true),
  };
}

let toastTimer = null;

export function showToast(message) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('is-visible');
  }, 2400);
}
