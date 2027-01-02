(function () {
  'use strict';

  var REPO = 'Balthazzahr/Rhystic-Tracker';
  var VALID_THEMES = { white: true, blue: true, black: true, red: true, green: true };
  var VALID_FRAMES = { classic: true, modern: true };

  var DOWNLOADS = {
    linux: {
      label: 'Download for Linux',
      href: 'https://github.com/' + REPO + '/releases/latest/download/rhystic-tracker-linux-x86_64.AppImage',
      cmd: 'curl -fsSL https://raw.githubusercontent.com/Balthazzahr/Rhystic-Tracker/main/install.sh | bash',
      note: 'Linux one-line AppImage installer · bundles the Live Library Sync helper and desktop entry.',
      showCmd: true,
    },
    macos: {
      label: 'Download for macOS',
      href: 'https://github.com/' + REPO + '/releases/latest/download/rhystic-tracker-macos-universal.dmg',
      cmd: 'xattr -dr com.apple.quarantine "/Applications/Rhystic Tracker.app"',
      note: 'Universal DMG (Apple Silicon & Intel) · run once or Control-click → Open on first launch.',
      showCmd: true,
    },
    windows: {
      label: 'Download for Windows',
      href: 'https://github.com/' + REPO + '/releases/latest/download/rhystic-tracker-windows-setup.exe',
      cmd: '',
      note: 'NSIS setup installer with in-app updates (unsigned — SmartScreen: More info → Run anyway).',
      showCmd: false,
    },
  };

  function detectOS() {
    var uaData = navigator.userAgentData;
    var platform = (uaData && uaData.platform) || navigator.platform || '';
    var ua = navigator.userAgent || '';
    if (/mac/i.test(platform) || /Mac OS X/i.test(ua)) return 'macos';
    if (/win/i.test(platform) || /Windows/i.test(ua)) return 'windows';
    if (/linux/i.test(platform) || /Linux/i.test(ua)) return 'linux';
    return 'linux';
  }

  /* ---------- WUBRG THEME & CARD-FRAME SWITCHER ---------- */
  var root = document.documentElement;
  function applyTheme(theme) {
    if (!VALID_THEMES[theme]) theme = 'blue';
    root.setAttribute('data-theme', theme);
    root.style.setProperty('--swatch-classic', "url('assets/backgrounds/classic_frame_" + theme + ".webp')");
    root.style.setProperty('--swatch-modern', "url('assets/backgrounds/modern_frame_" + theme + ".webp')");
    document.querySelectorAll('[data-set-theme]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.dataset.setTheme === theme ? 'true' : 'false');
    });
    try { localStorage.setItem('rt_theme', theme); } catch (e) {}
  }
  function applyFrame(frame) {
    if (!VALID_FRAMES[frame]) frame = 'classic';
    root.setAttribute('data-frame', frame);
    document.querySelectorAll('[data-set-frame]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.dataset.setFrame === frame ? 'true' : 'false');
    });
    document.querySelectorAll('[data-frame-state]').forEach(function (el) {
      el.textContent = el.dataset.frameState === frame ? 'Active' : 'Select';
    });
    try { localStorage.setItem('rt_frame', frame); } catch (e) {}
  }

  applyTheme(root.getAttribute('data-theme') || 'blue');
  applyFrame(root.getAttribute('data-frame') || 'classic');

  document.querySelectorAll('[data-set-theme]').forEach(function (btn) {
    btn.addEventListener('click', function () { applyTheme(btn.dataset.setTheme); });
  });
  document.querySelectorAll('[data-set-frame]').forEach(function (btn) {
    btn.addEventListener('click', function () { applyFrame(btn.dataset.setFrame); });
  });

  /* ---------- MOBILE DRAWER ---------- */
  var navToggle = document.querySelector('.nav-toggle');
  var mobileDrawer = document.getElementById('mobile-drawer');
  function closeDrawer() {
    if (!navToggle || !mobileDrawer) return;
    mobileDrawer.classList.remove('open');
    navToggle.setAttribute('aria-expanded', 'false');
  }
  if (navToggle && mobileDrawer) {
    navToggle.addEventListener('click', function () {
      var open = mobileDrawer.classList.toggle('open');
      navToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    mobileDrawer.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', closeDrawer);
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') closeDrawer();
    });
  }

  /* ---------- OS DETECTION + DOWNLOAD TABS ---------- */
  var detectedOS = detectOS();
  var heroBtn = document.getElementById('hero-download');
  var heroLabel = document.querySelector('[data-hero-download-label]');
  var heroInstallBar = document.getElementById('hero-install-bar');
  var heroInstallCmd = document.getElementById('hero-install-cmd');
  var heroInstallNote = document.getElementById('hero-install-note');

  function syncHeroDownload(os) {
    var cfg = DOWNLOADS[os] || DOWNLOADS.linux;
    if (heroBtn && heroLabel) {
      heroBtn.href = cfg.href;
      heroLabel.textContent = cfg.label;
    }
    if (heroInstallBar && heroInstallCmd) {
      heroInstallBar.hidden = !cfg.showCmd;
      if (cfg.showCmd) heroInstallCmd.textContent = cfg.cmd;
    }
    if (heroInstallNote) heroInstallNote.textContent = cfg.note;
  }

  var osTabs = Array.prototype.slice.call(document.querySelectorAll('.os-tab'));
  var osPanels = Array.prototype.slice.call(document.querySelectorAll('.os-panel'));
  function selectOS(target, focus) {
    osTabs.forEach(function (tab) {
      var active = tab.dataset.os === target;
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.tabIndex = active ? 0 : -1;
      if (active && focus) tab.focus();
    });
    osPanels.forEach(function (panel) {
      if (panel.dataset.os === target) panel.removeAttribute('hidden');
      else panel.setAttribute('hidden', '');
    });
  }
  if (heroBtn) syncHeroDownload(detectedOS);
  if (osTabs.length) {
    selectOS(detectedOS, false);
    osTabs.forEach(function (tab) {
      tab.addEventListener('click', function () { selectOS(tab.dataset.os, false); });
      tab.addEventListener('keydown', function (event) {
        var idx = osTabs.indexOf(tab);
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          event.preventDefault();
          var dir = event.key === 'ArrowRight' ? 1 : -1;
          var next = osTabs[(idx + dir + osTabs.length) % osTabs.length];
          selectOS(next.dataset.os, true);
        }
      });
    });
  }

  /* ---------- COPY BUTTONS ---------- */
  function fallbackCopy(text, done) {
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try { document.execCommand('copy'); done(); } catch (e) {}
    document.body.removeChild(area);
  }
  document.querySelectorAll('[data-copy-target]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var target = document.getElementById(btn.dataset.copyTarget);
      if (!target) return;
      var text = target.textContent.trim();
      var done = function () {
        var orig = btn.textContent;
        btn.textContent = 'Copied';
        btn.classList.add('copied');
        setTimeout(function () {
          btn.textContent = orig;
          btn.classList.remove('copied');
        }, 1600);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(function () {
          fallbackCopy(text, done);
        });
      } else {
        fallbackCopy(text, done);
      }
    });
  });

  /* ---------- HERO INTERACTIVE APP PREVIEW STAGE ---------- */
  var stageTabs = Array.prototype.slice.call(document.querySelectorAll('.stage-tab'));
  var stageImg = document.getElementById('stage-img');
  var stageTitle = document.getElementById('stage-title');
  var stageCaption = document.getElementById('stage-caption');
  var stageOpenBtn = document.getElementById('stage-open-lightbox');
  var stageExpandBtn = document.getElementById('stage-expand');
  var currentStageSrc = stageImg ? stageImg.getAttribute('src') : '';

  function selectStage(tab, focus) {
    stageTabs.forEach(function (t) {
      var active = t === tab;
      t.setAttribute('aria-selected', active ? 'true' : 'false');
      t.tabIndex = active ? 0 : -1;
      if (active && focus) t.focus();
    });
    currentStageSrc = tab.dataset.stageSrc;
    if (stageImg) {
      stageImg.src = tab.dataset.stageSrc;
      stageImg.alt = 'Rhystic Tracker ' + tab.dataset.stageTitle + ' — ' + tab.dataset.stageCaption;
    }
    if (stageTitle) stageTitle.textContent = tab.dataset.stageTitle;
    if (stageCaption) stageCaption.textContent = tab.dataset.stageCaption;
    if (stageOpenBtn) {
      stageOpenBtn.setAttribute('aria-label', 'Open ' + tab.dataset.stageTitle + ' screenshot in fullscreen viewer');
    }
  }
  if (stageTabs.length) {
    stageTabs.forEach(function (tab) {
      tab.addEventListener('click', function () { selectStage(tab, false); });
      tab.addEventListener('keydown', function (event) {
        var idx = stageTabs.indexOf(tab);
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          event.preventDefault();
          var dir = event.key === 'ArrowRight' ? 1 : -1;
          selectStage(stageTabs[(idx + dir + stageTabs.length) % stageTabs.length], true);
        }
      });
    });
  }

  /* ---------- PACKS & REWARDS INLINE TOGGLE ---------- */
  var packsTabs = Array.prototype.slice.call(document.querySelectorAll('[data-packs-src]'));
  var packsImg = document.getElementById('packs-img');
  var packsLabel = document.getElementById('packs-label');
  var packsMediaBtn = document.getElementById('packs-media-btn');
  packsTabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      packsTabs.forEach(function (t) {
        t.setAttribute('aria-selected', t === tab ? 'true' : 'false');
      });
      if (packsImg) {
        packsImg.src = tab.dataset.packsSrc;
        packsImg.alt = tab.dataset.packsAlt;
      }
      if (packsLabel) packsLabel.textContent = tab.dataset.packsLabel;
      if (packsMediaBtn) packsMediaBtn.dataset.openSrc = tab.dataset.packsSrc;
    });
  });

  /* ---------- SCREEN ARCHIVE FILTER ---------- */
  var filterBtns = Array.prototype.slice.call(document.querySelectorAll('.filter-btn'));
  var archiveShots = Array.prototype.slice.call(document.querySelectorAll('#archive-grid .shot'));
  var archiveCount = document.getElementById('archive-count');
  var totalShots = archiveShots.length;

  function applyFilter(cat) {
    var shown = 0;
    filterBtns.forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.dataset.filter === cat ? 'true' : 'false');
    });
    archiveShots.forEach(function (shot) {
      var cats = (shot.dataset.cats || '').split(/\s+/);
      var match = cat === 'all' || cats.indexOf(cat) !== -1;
      if (match) {
        shot.removeAttribute('hidden');
        shown += 1;
      } else {
        shot.setAttribute('hidden', '');
      }
      // Remove lead 2-column span when filtered so sub-grids pack evenly
      if (cat === 'all' && (shot.dataset.lightbox === 'screenshots/dashboard.png' || shot.dataset.lightbox === 'screenshots/leaderboards.png')) {
        shot.classList.add('shot-lead');
      } else {
        shot.classList.remove('shot-lead');
      }
    });
    if (archiveCount) {
      archiveCount.textContent = 'Showing ' + shown + ' of ' + totalShots;
    }
  }
  filterBtns.forEach(function (btn) {
    btn.addEventListener('click', function () { applyFilter(btn.dataset.filter); });
  });

  /* ---------- RHYSTIC FLOATING-HEADER LIGHTBOX ---------- */
  var lightbox = document.getElementById('lightbox');
  var lightboxImg = document.getElementById('lightbox-img');
  var lightboxTitle = document.getElementById('lightbox-title');
  var lightboxCaption = document.getElementById('lightbox-caption');
  var lightboxCounter = document.getElementById('lightbox-counter');
  var activeList = archiveShots;
  var currentIndex = 0;
  var lastFocused = null;

  function getVisibleShots() {
    var vis = archiveShots.filter(function (s) { return !s.hasAttribute('hidden'); });
    return vis.length ? vis : archiveShots;
  }
  function renderLightbox(index) {
    if (!activeList.length) return;
    currentIndex = (index + activeList.length) % activeList.length;
    var shot = activeList[currentIndex];
    var img = shot.querySelector('img');
    lightboxImg.src = shot.dataset.lightbox;
    lightboxImg.alt = img ? img.alt : '';
    lightboxTitle.textContent = shot.dataset.title || 'Screenshot';
    lightboxCaption.textContent = shot.dataset.caption || '';
    lightboxCounter.textContent = (currentIndex + 1) + ' / ' + activeList.length;
  }
  function openLightboxByList(list, index) {
    if (!lightbox || !list.length) return;
    lastFocused = document.activeElement;
    activeList = list;
    renderLightbox(index);
    lightbox.removeAttribute('hidden');
    document.body.style.overflow = 'hidden';
    var closeBtn = lightbox.querySelector('.lightbox-close');
    if (closeBtn) closeBtn.focus();
  }
  function openLightboxBySrc(src) {
    var idx = archiveShots.findIndex(function (s) { return s.dataset.lightbox === src; });
    openLightboxByList(archiveShots, idx >= 0 ? idx : 0);
  }
  function closeLightbox() {
    if (!lightbox) return;
    lightbox.setAttribute('hidden', '');
    document.body.style.overflow = '';
    if (lastFocused && lastFocused.focus) lastFocused.focus();
  }
  if (lightbox) {
    archiveShots.forEach(function (shot) {
      shot.addEventListener('click', function () {
        var list = getVisibleShots();
        var idx = list.indexOf(shot);
        openLightboxByList(list, idx >= 0 ? idx : 0);
      });
    });
    if (stageOpenBtn) {
      stageOpenBtn.addEventListener('click', function () { openLightboxBySrc(currentStageSrc); });
    }
    if (stageExpandBtn) {
      stageExpandBtn.addEventListener('click', function () { openLightboxBySrc(currentStageSrc); });
    }
    document.querySelectorAll('[data-open-src]').forEach(function (btn) {
      btn.addEventListener('click', function () { openLightboxBySrc(btn.dataset.openSrc); });
    });
    lightbox.querySelectorAll('[data-lightbox-close]').forEach(function (el) {
      el.addEventListener('click', closeLightbox);
    });
    lightbox.querySelector('[data-lightbox-prev]').addEventListener('click', function () {
      renderLightbox(currentIndex - 1);
    });
    lightbox.querySelector('[data-lightbox-next]').addEventListener('click', function () {
      renderLightbox(currentIndex + 1);
    });
    document.addEventListener('keydown', function (event) {
      if (lightbox.hasAttribute('hidden')) return;
      if (event.key === 'Escape') closeLightbox();
      else if (event.key === 'ArrowLeft') renderLightbox(currentIndex - 1);
      else if (event.key === 'ArrowRight') renderLightbox(currentIndex + 1);
    });
  }

  /* ---------- RUNTIME LATEST VERSION (BUILD-TIME FALLBACK STAYS) ---------- */
  fetch('https://api.github.com/repos/' + REPO + '/releases/latest', {
    headers: { Accept: 'application/vnd.github+json' },
  })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (release) {
      if (!release || !release.tag_name) return;
      document.querySelectorAll('[data-latest-version]').forEach(function (el) {
        el.textContent = release.tag_name;
      });
    })
    .catch(function () {});

  /* ---------- INTERACTIVE HERO QUILL EMBLEM ---------- */
  var emblemBtn = document.getElementById('hero-emblem');
  if (emblemBtn) {
    var emblemStage = document.getElementById('hero-emblem-stage');
    var emblemCaption = document.getElementById('hero-emblem-caption');
    var foilBand = document.getElementById('em-foil-band');
    var inkStroke = document.getElementById('em-ink-stroke');
    var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Measure exact SVG stroke lengths for calligraphic draw & wireframe trace
    document.querySelectorAll('#hero-emblem-svg .emblem-path').forEach(function (p) {
      try {
        var len = Math.ceil(p.getTotalLength());
        p.style.setProperty('--path-len', String(len));
        p.style.strokeDasharray = String(len);
        p.style.strokeDashoffset = '0';
      } catch (e) {}
    });
    if (inkStroke) {
      try {
        var inkLen = Math.ceil(inkStroke.getTotalLength());
        inkStroke.style.setProperty('--ink-len', String(inkLen));
        inkStroke.style.strokeDasharray = String(inkLen);
        inkStroke.style.strokeDashoffset = String(inkLen);
      } catch (e) {}
    }

    // Build pure SVG <mask> + <foreignObject> bright card-wall window inside the quill SVG
    // (zero mix-blend-mode, zero #000 background, zero black square under 3D hover tilt,
    // and oversized mask bounds so Fan/Sign/Pay-the-1 animations never clip).
    var heroSvg = document.getElementById('hero-emblem-svg');
    if (heroSvg && !heroSvg.querySelector('#emblem-bright-mask')) {
      var SVG_NS = 'http://www.w3.org/2000/svg';
      var HTML_NS = 'http://www.w3.org/1999/xhtml';
      var defs = heroSvg.querySelector('defs') || heroSvg.insertBefore(document.createElementNS(SVG_NS, 'defs'), heroSvg.firstChild);

      var mask = document.createElementNS(SVG_NS, 'mask');
      mask.setAttribute('id', 'emblem-bright-mask');
      mask.setAttribute('maskUnits', 'userSpaceOnUse');
      mask.setAttribute('x', '-600');
      mask.setAttribute('y', '-600');
      mask.setAttribute('width', '3248');
      mask.setAttribute('height', '3248');

      var cardsSrc = heroSvg.querySelector('.emblem-cards');
      var quillSrc = heroSvg.querySelector('.emblem-quill');
      [cardsSrc, quillSrc].forEach(function (src) {
        if (!src) return;
        var clone = src.cloneNode(true);
        clone.querySelectorAll('[id]').forEach(function (el) { el.removeAttribute('id'); });
        clone.querySelectorAll('.emblem-path').forEach(function (el) {
          el.setAttribute('class', 'emblem-mask-path');
          el.removeAttribute('style');
        });
        mask.appendChild(clone);
      });
      defs.appendChild(mask);

      var brightGroup = document.createElementNS(SVG_NS, 'g');
      brightGroup.setAttribute('mask', 'url(#emblem-bright-mask)');
      brightGroup.setAttribute('pointer-events', 'none');

      var fo = document.createElementNS(SVG_NS, 'foreignObject');
      fo.setAttribute('id', 'em-kb-fo');
      fo.setAttribute('x', '-600');
      fo.setAttribute('y', '-600');
      fo.setAttribute('width', '3248');
      fo.setAttribute('height', '3248');
      fo.style.overflow = 'visible';

      var foRoot = document.createElementNS(HTML_NS, 'div');
      foRoot.setAttribute('class', 'kb-fo-root');

      var portal = document.createElementNS(HTML_NS, 'div');
      portal.setAttribute('class', 'kb-portal');
      portal.setAttribute('data-kb-portal-svg', '');

      var brightMedia = document.createElementNS(HTML_NS, 'div');
      brightMedia.setAttribute('class', 'hero-kb-media kb-bright');
      brightMedia.setAttribute('data-hero-kb', '');

      portal.appendChild(brightMedia);
      foRoot.appendChild(portal);
      fo.appendChild(foRoot);
      brightGroup.appendChild(fo);

      // Insert right before the outline paths so bright cards sit behind the pencil-thin strokes
      if (cardsSrc) heroSvg.insertBefore(brightGroup, cardsSrc);
      else heroSvg.appendChild(brightGroup);
    }

    var fxPool = ['fan', 'sign', 'trace', 'rhystic'];
    var fxQueue = [];
    var lastFx = null;

    function nextFx() {
      if (!fxQueue.length) {
        fxQueue = fxPool.slice();
        for (var i = fxQueue.length - 1; i > 0; i--) {
          var j = Math.floor(Math.random() * (i + 1));
          var tmp = fxQueue[i];
          fxQueue[i] = fxQueue[j];
          fxQueue[j] = tmp;
        }
        if (lastFx && fxQueue[0] === lastFx && fxQueue.length > 1) {
          var swap = fxQueue[0];
          fxQueue[0] = fxQueue[1];
          fxQueue[1] = swap;
        }
      }
      var picked = fxQueue.shift();
      lastFx = picked;
      return picked;
    }

    function triggerFx() {
      var fx = nextFx();
      emblemBtn.removeAttribute('data-fx');
      if (emblemCaption) {
        emblemCaption.classList.remove('visible');
        emblemCaption.textContent = '';
      }
      void emblemBtn.offsetWidth;
      emblemBtn.setAttribute('data-fx', fx);
      if (fx === 'rhystic' && emblemCaption) {
        emblemCaption.textContent = 'Pay the {1}?';
        emblemCaption.classList.add('visible');
      }
    }

    function resetEmblem() {
      emblemBtn.removeAttribute('data-fx');
      emblemBtn.classList.remove('is-tracking');
      if (emblemStage) emblemStage.style.transform = '';
      if (emblemCaption) {
        emblemCaption.classList.remove('visible');
        emblemCaption.textContent = '';
      }
    }

    emblemBtn.addEventListener('mouseenter', triggerFx);
    emblemBtn.addEventListener('click', triggerFx);
    emblemBtn.addEventListener('mouseleave', resetEmblem);

    if (!reduceMotion) {
      emblemBtn.addEventListener('mousemove', function (event) {
        var rect = emblemBtn.getBoundingClientRect();
        var nx = ((event.clientX - rect.left) / rect.width) - 0.5;
        var ny = ((event.clientY - rect.top) / rect.height) - 0.5;
        emblemBtn.classList.add('is-tracking');
        if (emblemStage) {
          var rotY = (nx * 16).toFixed(2);
          var rotX = (-ny * 13).toFixed(2);
          emblemStage.style.transform = 'perspective(820px) rotateX(' + rotX + 'deg) rotateY(' + rotY + 'deg)';
        }
        if (foilBand) {
          var shiftX = (nx * 1400 - 400).toFixed(1);
          foilBand.setAttribute('x', shiftX);
        }
      });
    }
  }

  /* ---------- KEN BURNS CARD-WALL HERO BACKDROP ---------- */
  var kbEls = document.querySelectorAll('[data-hero-kb]');
  if (kbEls.length) {
    var KB_IMAGES = [
      'assets/card-wall-1.webp',
      'assets/card-wall-2.webp',
      'assets/card-wall-3.webp',
    ];
    var KB_DIRS = ['ne', 'sw', 'nw', 'se'];
    var prevImg = null;
    var prevDir = null;
    try {
      prevImg = sessionStorage.getItem('rt_kb_img');
      prevDir = sessionStorage.getItem('rt_kb_dir');
    } catch (e) {}

    function pickOther(list, exclude) {
      var pool = list.filter(function (v) { return v !== exclude; });
      if (!pool.length) pool = list;
      return pool[Math.floor(Math.random() * pool.length)];
    }

    var kbImg = pickOther(KB_IMAGES, prevImg);
    var kbDir = pickOther(KB_DIRS, prevDir);
    try {
      sessionStorage.setItem('rt_kb_img', kbImg);
      sessionStorage.setItem('rt_kb_dir', kbDir);
    } catch (e) {}

    kbEls.forEach(function (el) {
      el.style.setProperty('--kb-img', "url('" + kbImg + "')");
      el.setAttribute('data-kb-dir', kbDir);
    });

    // Align the SVG <foreignObject> bright portal 1:1 with the main hero card-wall layer
    function syncKbPortals() {
      var heroLead = document.querySelector('.hero-lead');
      var svgEl = document.getElementById('hero-emblem-svg');
      var svgPortal = document.querySelector('[data-kb-portal-svg]');
      if (!heroLead || !svgEl || !svgPortal) return;

      var leadRect = heroLead.getBoundingClientRect();
      var svgRect = svgEl.getBoundingClientRect();
      if (!svgRect.width || !svgRect.height) return;

      // ViewBox: "240 265 1565 1525", foreignObject origin: (-600, -600)
      var vbX = 240;
      var vbY = 265;
      var vbW = 1565;
      var vbH = 1525;
      // PreserveAspectRatio meet (centered square -> uniform scale)
      var pxPerUnit = Math.min(svgRect.width / vbW, svgRect.height / vbH);
      var unitsPerPx = 1 / pxPerUnit;
      var renderedW = vbW * pxPerUnit;
      var renderedH = vbH * pxPerUnit;
      var svgOriginScreenX = svgRect.left + (svgRect.width - renderedW) / 2;
      var svgOriginScreenY = svgRect.top + (svgRect.height - renderedH) / 2;

      // Where heroLead top-left sits in SVG user units, relative to foreignObject (-600, -600)
      var leadUnitX = vbX + (leadRect.left - svgOriginScreenX) * unitsPerPx;
      var leadUnitY = vbY + (leadRect.top - svgOriginScreenY) * unitsPerPx;
      var foOffsetX = leadUnitX - (-600);
      var foOffsetY = leadUnitY - (-600);

      svgPortal.style.width = leadRect.width + 'px';
      svgPortal.style.height = leadRect.height + 'px';
      svgPortal.style.left = foOffsetX + 'px';
      svgPortal.style.top = foOffsetY + 'px';
      svgPortal.style.transformOrigin = '0 0';
      svgPortal.style.transform = 'scale(' + unitsPerPx.toFixed(4) + ')';
    }
    syncKbPortals();
    window.addEventListener('resize', syncKbPortals);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(syncKbPortals);
    }
  }

  /* ---------- FOOTER YEAR ---------- */
  var yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
})();
