// VedNidan Healthcare — PWA Install Prompt, App Center Modal & Mobile App Nav
(function () {
  let deferredInstallPrompt = null;

  function isIosDevice() {
    const ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function isInStandalone() {
    return (
      (window.VedNidanRuntime && window.VedNidanRuntime.isStandalone()) ||
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true
    );
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    document.querySelectorAll('[data-pwa-install-btn]').forEach((btn) => {
      btn.classList.add('pwa-ready');
      btn.setAttribute('title', 'One-tap install VedNidan App on your device');
    });
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    if (typeof showToast === 'function') {
      showToast('VedNidan Healthcare App installed on your device!');
    }
    const modal = document.getElementById('pwa-install-modal');
    if (modal) modal.classList.remove('open');
  });

  function ensureInstallModal() {
    let modal = document.getElementById('pwa-install-modal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'pwa-install-modal';
    modal.className = 'pwa-install-modal-backdrop';
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.remove('open');
    });

    const currentOrigin = window.location.origin;
    const savedServer = window.VedNidanRuntime ? window.VedNidanRuntime.getServerUrl() : currentOrigin;

    modal.innerHTML = `
      <div class="pwa-install-modal-card" role="dialog" aria-modal="true" aria-labelledby="pwa-modal-title">
        <div class="pwa-install-modal-head">
          <div style="display:flex;align-items:center;gap:12px;">
            <img src="assets/icons/icon-192.png" alt="VedNidan App" style="width:44px;height:44px;border-radius:10px;background:#fff;padding:2px;">
            <div>
              <div style="font-size:10px;font-weight:800;letter-spacing:1px;color:#86efac;text-transform:uppercase;">100% Free Lifetime App</div>
              <h3 id="pwa-modal-title" style="margin:2px 0 0;font-size:17px;font-weight:800;">VedNidan Healthcare Mobile &amp; Desktop App</h3>
            </div>
          </div>
          <button type="button" onclick="VedNidanApp.closeInstallModal()" style="background:rgba(255,255,255,0.16);border:none;color:#fff;width:32px;height:32px;border-radius:50%;cursor:pointer;font-size:18px;">
            <i class="ri-close-line"></i>
          </button>
        </div>
        <div class="pwa-install-modal-body">
          <div id="pwa-native-install-box" style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:14px;margin-bottom:14px;">
            <div style="font-weight:800;color:#14532d;margin-bottom:4px;"><i class="ri-smartphone-line"></i> Option 1: Instant Install (Android, iPhone, Windows, Mac)</div>
            <p style="margin:0 0 10px;color:#334155;font-size:12px;">Installs directly from this website with your App Icon, full-screen App look, and all features (Shop, Vednidan AI, Scan Rx, Doctor Meet, Therapist GPS, Admin) with zero subscription fees.</p>
            <div id="pwa-prompt-action-area"></div>
          </div>

          <div style="margin-bottom:14px;">
            <div style="font-weight:800;color:#0f172a;margin-bottom:8px;"><i class="ri-apps-2-line" style="color:#16a34a;"></i> Install Dedicated Portal Apps</div>
            <div class="pwa-app-portal-chip">
              <div>
                <div style="font-weight:700;font-size:13px;">VedNidan Customer App</div>
                <div style="font-size:11px;color:#64748b;">Shop, Vednidan AI, Prescription Reader &amp; Consults</div>
              </div>
              <a href="/" style="background:#16422c;color:#fff;text-decoration:none;padding:6px 11px;border-radius:7px;font-size:11px;font-weight:700;">Open</a>
            </div>
            <div class="pwa-app-portal-chip">
              <div>
                <div style="font-weight:700;font-size:13px;">Doctor &amp; Therapist App</div>
                <div style="font-size:11px;color:#64748b;">Google Meet Console, Rx Builder &amp; Live Visit GPS</div>
              </div>
              <a href="/provider.html" style="background:#0f766e;color:#fff;text-decoration:none;padding:6px 11px;border-radius:7px;font-size:11px;font-weight:700;">Open App</a>
            </div>
            <div class="pwa-app-portal-chip">
              <div>
                <div style="font-weight:700;font-size:13px;">Admin Control App</div>
                <div style="font-size:11px;color:#64748b;">Orders, Doctors, Therapists, Carousel &amp; System Settings</div>
              </div>
              <a href="/admin.html" style="background:#1e293b;color:#fff;text-decoration:none;padding:6px 11px;border-radius:7px;font-size:11px;font-weight:700;">Open App</a>
            </div>
          </div>

          <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;padding:12px;">
            <div style="font-weight:800;color:#0f172a;margin-bottom:4px;"><i class="ri-android-line" style="color:#16a34a;"></i> Option 2: Standalone Android APK Backend URL</div>
            <p style="margin:0 0 8px;color:#475569;font-size:12px;">If you build the Android <code>.apk</code> using the included Capacitor + Free GitHub Actions workflow or PWABuilder, connect it to your live backend:</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <input type="url" id="pwa-server-url-input" value="${savedServer.replace(/"/g, '&quot;')}" placeholder="https://vednidan-healthcare.onrender.com" style="flex:1;min-width:200px;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;">
              <button type="button" onclick="VedNidanApp.saveServerUrlFromModal()" style="background:#16422c;color:#fff;border:none;border-radius:8px;padding:8px 12px;font-size:12px;font-weight:700;cursor:pointer;">Save &amp; Reload</button>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(modal);
    return modal;
  }

  function renderInstallActionArea() {
    const area = document.getElementById('pwa-prompt-action-area');
    if (!area) return;

    if (isInStandalone()) {
      area.innerHTML = `<div style="background:#dcfce7;color:#166534;padding:8px 12px;border-radius:8px;font-weight:700;font-size:12px;"><i class="ri-checkbox-circle-fill"></i> Running in Installed App Mode!</div>`;
      return;
    }

    if (deferredInstallPrompt) {
      area.innerHTML = `
        <button type="button" id="pwa-modal-native-install-trigger" onclick="VedNidanApp.triggerInstall()" style="width:100%;background:linear-gradient(135deg,#16a34a,#15803d);color:#fff;border:none;padding:11px 16px;border-radius:9px;font-size:13px;font-weight:800;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;">
          <i class="ri-download-cloud-2-line"></i> Install VedNidan App Now (Free)
        </button>
      `;
      return;
    }

    if (isIosDevice()) {
      area.innerHTML = `
        <div style="background:#fff;border:1px solid #bbf7d0;border-radius:8px;padding:10px;font-size:12px;color:#0f172a;">
          <strong>On iPhone / iPad Safari:</strong><br>
          1. Tap the <strong>Share</strong> icon (<i class="ri-share-box-line"></i>) at the bottom of Safari.<br>
          2. Scroll down and tap <strong>Add to Home Screen</strong>.<br>
          3. Tap <strong>Add</strong> — VedNidan opens as a full-screen iPhone App!
        </div>
      `;
      return;
    }

    area.innerHTML = `
      <div style="background:#fff;border:1px solid #bbf7d0;border-radius:8px;padding:10px;font-size:12px;color:#0f172a;">
        <strong>Android Chrome / Windows / Mac:</strong><br>
        • On Android Chrome: Tap <strong>⋮ (Menu)</strong> &rarr; <strong>Install app</strong> / <strong>Add to Home screen</strong>.<br>
        • On PC Chrome/Edge: Click the <strong>Install icon</strong> (<i class="ri-install-line"></i>) inside the address bar on the right.
      </div>
    `;
  }

  function buildMobileBottomNav() {
    // Only add bottom app nav on main customer app (where #shop-page exists)
    if (!document.getElementById('shop-page')) return;
    if (document.getElementById('mobile-app-bottom-nav')) return;

    const nav = document.createElement('nav');
    nav.id = 'mobile-app-bottom-nav';
    nav.className = 'mobile-app-bottom-nav';
    nav.setAttribute('aria-label', 'App Navigation');

    const tabs = [
      { target: 'shop-page', icon: 'ri-store-2-line', label: 'Shop' },
      { target: 'doctor-page', icon: 'ri-robot-2-line', label: 'Vednidan AI' },
      { target: 'reader-page', icon: 'ri-file-list-3-line', label: 'Scan Rx' },
      { target: 'booking-page', icon: 'ri-calendar-todo-line', label: 'Book' },
      { target: 'track-page', icon: 'ri-map-pin-line', label: 'Track' }
    ];

    tabs.forEach((tab, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mobile-app-tab' + (idx === 0 ? ' active' : '');
      btn.setAttribute('data-app-target', tab.target);
      btn.innerHTML = `<i class="${tab.icon}"></i><span>${tab.label}</span>`;
      btn.addEventListener('click', () => {
        if (typeof App !== 'undefined' && typeof App.navigateTo === 'function') {
          App.navigateTo(tab.target);
        }
        syncBottomNav(tab.target);
      });
      nav.appendChild(btn);
    });

    document.body.appendChild(nav);
    document.body.classList.add('has-mobile-app-nav');
  }

  function syncBottomNav(targetId) {
    document.querySelectorAll('#mobile-app-bottom-nav .mobile-app-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-app-target') === targetId);
    });
  }

  function handleShortcutTabOnLoad() {
    if (!document.getElementById('shop-page')) return;
    try {
      const params = new URLSearchParams(window.location.search);
      const tab = params.get('tab');
      const allowed = ['shop-page', 'doctor-page', 'reader-page', 'booking-page', 'track-page', 'naadi-page', 'b2b-page'];
      if (tab && allowed.includes(tab)) {
        setTimeout(() => {
          if (tab === 'naadi-page' && typeof NaadiQuiz !== 'undefined' && typeof NaadiQuiz.openPage === 'function') {
            NaadiQuiz.openPage();
          } else if (typeof App !== 'undefined' && typeof App.navigateTo === 'function') {
            App.navigateTo(tab);
          }
          syncBottomNav(tab);
        }, 120);
      }
    } catch (e) {}
  }

  window.VedNidanApp = {
    openInstallModal() {
      const modal = ensureInstallModal();
      renderInstallActionArea();
      modal.classList.add('open');
    },
    closeInstallModal() {
      const modal = document.getElementById('pwa-install-modal');
      if (modal) modal.classList.remove('open');
    },
    async triggerInstall() {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice.catch(() => ({ outcome: 'dismissed' }));
        if (choice && choice.outcome === 'accepted') {
          deferredInstallPrompt = null;
          this.closeInstallModal();
        }
        return;
      }
      this.openInstallModal();
    },
    saveServerUrlFromModal() {
      const input = document.getElementById('pwa-server-url-input');
      if (!input || !window.VedNidanRuntime) return;
      window.VedNidanRuntime.setServerUrl(input.value);
      window.location.reload();
    },
    syncBottomNav
  };

  document.addEventListener('DOMContentLoaded', () => {
    buildMobileBottomNav();
    handleShortcutTabOnLoad();

    // Sync bottom nav whenever top navbar links are clicked
    document.querySelectorAll('.nav-link, #logo-btn').forEach((el) => {
      el.addEventListener('click', () => {
        const target = el.id === 'logo-btn' ? 'shop-page' : el.getAttribute('data-target');
        if (target) syncBottomNav(target);
      });
    });
  });
})();
