(function () {
  'use strict';

  // ---- Theme Toggle (default: dark / "Darkroom", toggleable to light / "Monograph") ----
  const themeBtn = document.getElementById('theme-toggle');
  function getTheme() {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  }
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('bsurmanski-theme', t); } catch (_) {}
    if (themeBtn) {
      themeBtn.setAttribute('aria-label', t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
      themeBtn.title = t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
      const sun = themeBtn.querySelector('[data-icon="sun"]');
      const moon = themeBtn.querySelector('[data-icon="moon"]');
      if (sun) sun.style.display = t === 'dark' ? 'block' : 'none';
      if (moon) moon.style.display = t === 'light' ? 'block' : 'none';
    }
  }
  applyTheme(getTheme());
  if (themeBtn) {
    themeBtn.addEventListener('click', () => applyTheme(getTheme() === 'dark' ? 'light' : 'dark'));
  }

  // ---- Mobile Drawer ----
  const menuBtn = document.getElementById('menu-toggle');
  const drawer = document.getElementById('mobile-drawer');
  if (menuBtn && drawer) {
    menuBtn.addEventListener('click', () => {
      const open = drawer.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  // ---- Lightweight Search Modal (/index.json) ----
  const searchBtn = document.getElementById('search-toggle');
  const searchModal = document.getElementById('search-modal');
  const searchInput = document.getElementById('search-input');
  const searchResults = document.getElementById('search-results');
  const searchClose = document.getElementById('search-close');
  let indexData = null;

  async function ensureIndex() {
    if (indexData) return indexData;
    try {
      const resp = await fetch('/index.json');
      if (resp.ok) indexData = await resp.json();
    } catch (_) {}
    return indexData || [];
  }

  function renderHits(query) {
    if (!searchResults) return;
    const q = (query || '').trim().toLowerCase();
    if (!q) {
      searchResults.innerHTML = '<div class="search-empty">Type to search posts, games, and tools…</div>';
      return;
    }
    const terms = q.split(/\s+/).filter(Boolean);
    const hits = [];
    for (const item of (indexData || [])) {
      const title = (item.title || '').toLowerCase();
      const summary = (item.summary || '').toLowerCase();
      const tags = (item.tags || []).join(' ').toLowerCase();
      const hay = title + ' ' + tags + ' ' + summary;
      if (!terms.every((t) => hay.includes(t))) continue;
      let score = 0;
      for (const t of terms) {
        if (title.includes(t)) score += 10;
        if (tags.includes(t)) score += 5;
        if (summary.includes(t)) score += 1;
      }
      hits.push({ item, score });
    }
    hits.sort((a, b) => b.score - a.score);
    if (!hits.length) {
      searchResults.innerHTML = `<div class="search-empty">No results for “${q.replace(/[<>&"]/g, '')}”.</div>`;
      return;
    }
    searchResults.innerHTML = hits.slice(0, 10).map(({ item }) => {
      const sec = item.section ? ` · ${item.section}` : '';
      const sum = (item.summary || '').slice(0, 120);
      return `<a class="search-hit" href="${item.url}">
        <strong>${item.title}</strong>
        <span>${sum}${sec}</span>
      </a>`;
    }).join('');
  }

  async function openSearch() {
    if (!searchModal) return;
    searchModal.classList.add('open');
    searchModal.setAttribute('aria-hidden', 'false');
    await ensureIndex();
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
      renderHits('');
    }
  }
  function closeSearch() {
    if (!searchModal) return;
    searchModal.classList.remove('open');
    searchModal.setAttribute('aria-hidden', 'true');
  }

  if (searchBtn) searchBtn.addEventListener('click', openSearch);
  if (searchClose) searchClose.addEventListener('click', closeSearch);
  if (searchModal) {
    searchModal.addEventListener('click', (e) => {
      if (e.target === searchModal) closeSearch();
    });
  }
  if (searchInput) {
    searchInput.addEventListener('input', () => renderHits(searchInput.value));
  }

  // ---- Built-in Image & Protected Photography Lightbox ----
  const lbModal = document.getElementById('lightbox-modal');
  const lbImg = document.getElementById('lb-img');
  const lbTitle = document.getElementById('lb-title');
  const lbMeta = document.getElementById('lb-meta');
  const lbWm = document.getElementById('lb-wm');
  const lbClose = document.getElementById('lb-close');

  function openLightbox(opts) {
    if (!lbModal || !lbImg) return;
    lbImg.src = opts.src;
    lbImg.alt = opts.title || '';
    if (lbTitle) lbTitle.textContent = opts.title || '';
    if (lbMeta) lbMeta.textContent = opts.meta || '';
    if (lbWm) lbWm.style.display = opts.watermark ? 'block' : 'none';
    lbModal.classList.add('open');
    lbModal.setAttribute('aria-hidden', 'false');
  }
  function closeLightbox() {
    if (!lbModal) return;
    lbModal.classList.remove('open');
    lbModal.setAttribute('aria-hidden', 'true');
    if (lbImg) lbImg.src = '';
  }

  if (lbClose) lbClose.addEventListener('click', closeLightbox);
  if (lbModal) {
    lbModal.addEventListener('click', (e) => {
      if (e.target === lbModal) closeLightbox();
    });
  }

  // Bind protected gallery items (deter right-click/drag, open watermarked lightbox)
  document.querySelectorAll('[data-lightbox-photo]').forEach((el) => {
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('click', () => {
      openLightbox({
        src: el.dataset.src,
        title: el.dataset.title || '',
        meta: el.dataset.meta || '',
        watermark: true,
      });
    });
  });

  // Bind article figures (<figure><a data-lightbox="article">)
  document.querySelectorAll('a[data-lightbox="article"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      const img = a.querySelector('img');
      openLightbox({
        src: a.getAttribute('href'),
        title: (img && (img.title || img.alt)) || '',
        meta: '',
        watermark: false,
      });
    });
  });

  // Global keyboard shortcuts (Esc closes modals; '/' opens search when not typing/gaming)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeSearch();
      closeLightbox();
    } else if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const tag = document.activeElement ? document.activeElement.tagName : '';
      if (!['INPUT', 'TEXTAREA', 'SELECT', 'CANVAS'].includes(tag) && !document.getElementById('game-canvas') && !document.getElementById('cookies-canvas')) {
        e.preventDefault();
        openSearch();
      }
    }
  });
})();
