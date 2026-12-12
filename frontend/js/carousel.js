// Homepage Circular Showcase Carousel (Products, Bestsellers, Festival Discounts, Doctor & Therapy Offers)
// Features circular infinite navigation, touch/mouse swipe, 12s auto-rotation timer, and one-click CTA actions.

const HomeCarousel = {
  slides: [],
  currentIndex: 0,
  autoSlideSeconds: 12,
  _timer: null,
  _isPaused: false,
  _touchStartX: 0,

  escapeHtml(str) {
    return String(str === undefined || str === null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  async init() {
    const host = document.getElementById('home-circular-carousel');
    if (!host) return;

    try {
      const res = await fetch(`${window.API_BASE || '/api'}/admin/public-promotions?t=${Date.now()}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.slides) && data.slides.length > 0) {
          this.slides = data.slides;
        }
        if (data.autoSlideSeconds) {
          this.autoSlideSeconds = Math.min(30, Math.max(5, Number(data.autoSlideSeconds) || 12));
        }
      }
    } catch (err) {
      console.warn('[HomeCarousel] Using fallback showcase slide:', err);
    }

    if (this.slides.length === 0) {
      this.slides = [{
        id: 'fallback-1',
        badge: 'Bestseller Product',
        title: 'VedNidan Pure Ayurvedic Formulations',
        subtitle: 'Authentic Himalayan botanicals — use code VEDNIDAN10 for 10% OFF.',
        resultsHighlights: ['Lab-tested organic purity', 'Free shipping above ₹500'],
        promoCode: 'VEDNIDAN10',
        discountPercent: 10,
        discountTarget: 'shop',
        ctaText: 'Shop Remedies Now',
        targetType: 'shop',
        targetValue: 'all',
        imageUrl: 'assets/vednidan-logo-transparent.png',
        accentColor: '#16a34a'
      }];
    }

    this.currentIndex = 0;
    this.render();
    this.setupTouchAndHover();
    this.startAutoRotate();
  },

  render() {
    const host = document.getElementById('home-circular-carousel');
    if (!host || this.slides.length === 0) return;

    const slidesHtml = this.slides.map((s, idx) => {
      const accent = s.accentColor || '#16a34a';
      const bullets = Array.isArray(s.resultsHighlights) ? s.resultsHighlights : [];
      return `
        <div class="vn-carousel-slide ${idx === this.currentIndex ? 'active' : ''}" data-index="${idx}">
          <div class="vn-slide-inner" style="--slide-accent: ${this.escapeHtml(accent)};">
            <div class="vn-slide-content">
              <div class="vn-slide-top-row">
                <span class="vn-slide-badge">${this.escapeHtml(s.badge || 'Featured Offer')}</span>
                <span class="vn-slide-counter">${idx + 1} / ${this.slides.length} &bull; Auto ${this.autoSlideSeconds}s</span>
              </div>
              <h3 class="vn-slide-title">${this.escapeHtml(s.title)}</h3>
              <p class="vn-slide-subtitle">${this.escapeHtml(s.subtitle || '')}</p>
              ${bullets.length > 0 ? `
                <ul class="vn-slide-bullets">
                  ${bullets.slice(0, 4).map(b => `<li><i class="ri-checkbox-circle-fill"></i> ${this.escapeHtml(b)}</li>`).join('')}
                </ul>
              ` : ''}
              <div class="vn-slide-actions">
                <button type="button" class="btn-primary vn-slide-cta" onclick="HomeCarousel.triggerCta(${idx})">
                  ${this.escapeHtml(s.ctaText || 'Explore Offer')} <i class="ri-arrow-right-line"></i>
                </button>
                ${s.promoCode ? `
                  <button type="button" class="vn-promo-pill" onclick="HomeCarousel.copyAndApplyPromo(${idx})" title="Click to copy & apply promo code">
                    <span>CODE: <strong>${this.escapeHtml(s.promoCode)}</strong>${s.discountPercent ? ` (${s.discountPercent}% OFF)` : ''}</span>
                    <i class="ri-file-copy-line"></i>
                  </button>
                ` : ''}
              </div>
            </div>
            <div class="vn-slide-media">
              <div class="vn-slide-media-ring">
                <img src="${this.escapeHtml(s.imageUrl || 'assets/vednidan-logo-transparent.png')}" alt="${this.escapeHtml(s.title)}" onerror="this.src='assets/vednidan-logo-transparent.png'">
              </div>
            </div>
          </div>
        </div>
      `;
    }).join('');

    const dotsHtml = this.slides.map((_, idx) => `
      <button type="button" class="vn-carousel-dot ${idx === this.currentIndex ? 'active' : ''}" onclick="HomeCarousel.goTo(${idx})" aria-label="Slide ${idx + 1}"></button>
    `).join('');

    host.innerHTML = `
      <div class="vn-carousel-header">
        <div>
          <span class="vn-carousel-kicker"><i class="ri-sparkling-fill"></i> Live Offers, Bestsellers &amp; Consultation Deals</span>
          <h3>Featured Remedies &amp; Seasonal Offers</h3>
        </div>
        <div class="vn-carousel-nav-controls">
          <button type="button" class="vn-carousel-arrow" onclick="HomeCarousel.prev()" aria-label="Previous slide" title="Previous">
            <i class="ri-arrow-left-s-line"></i>
          </button>
          <button type="button" class="vn-carousel-arrow" onclick="HomeCarousel.next()" aria-label="Next slide" title="Next">
            <i class="ri-arrow-right-s-line"></i>
          </button>
        </div>
      </div>
      <div class="vn-carousel-viewport" id="vn-carousel-viewport">
        <div class="vn-carousel-track" id="vn-carousel-track" style="transform: translateX(-${this.currentIndex * 100}%);">
          ${slidesHtml}
        </div>
      </div>
      <div class="vn-carousel-footer">
        <div class="vn-carousel-dots">${dotsHtml}</div>
        <div class="vn-carousel-timer-bar"><div class="vn-carousel-timer-fill" id="vn-carousel-timer-fill"></div></div>
      </div>
    `;
    this.restartProgressAnimation();
  },

  updateSlidePosition() {
    const track = document.getElementById('vn-carousel-track');
    if (track) {
      track.style.transform = `translateX(-${this.currentIndex * 100}%)`;
    }
    document.querySelectorAll('#home-circular-carousel .vn-carousel-dot').forEach((dot, idx) => {
      dot.classList.toggle('active', idx === this.currentIndex);
    });
    document.querySelectorAll('#home-circular-carousel .vn-carousel-slide').forEach((slide, idx) => {
      slide.classList.toggle('active', idx === this.currentIndex);
    });
    this.restartProgressAnimation();
  },

  restartProgressAnimation() {
    const fill = document.getElementById('vn-carousel-timer-fill');
    if (!fill) return;
    fill.style.transition = 'none';
    fill.style.width = '0%';
    void fill.offsetWidth;
    fill.style.transition = `width ${this.autoSlideSeconds}s linear`;
    fill.style.width = this._isPaused ? '0%' : '100%';
  },

  next() {
    if (this.slides.length <= 1) return;
    this.currentIndex = (this.currentIndex + 1) % this.slides.length; // Circular wrap!
    this.updateSlidePosition();
    this.startAutoRotate();
  },

  prev() {
    if (this.slides.length <= 1) return;
    this.currentIndex = (this.currentIndex - 1 + this.slides.length) % this.slides.length; // Circular wrap!
    this.updateSlidePosition();
    this.startAutoRotate();
  },

  goTo(idx) {
    if (idx < 0 || idx >= this.slides.length) return;
    this.currentIndex = idx;
    this.updateSlidePosition();
    this.startAutoRotate();
  },

  startAutoRotate() {
    if (this._timer) clearInterval(this._timer);
    if (this.slides.length <= 1) return;
    this._timer = setInterval(() => {
      if (!this._isPaused) {
        this.next();
      }
    }, this.autoSlideSeconds * 1000);
  },

  setupTouchAndHover() {
    const host = document.getElementById('home-circular-carousel');
    if (!host) return;

    host.addEventListener('mouseenter', () => {
      this._isPaused = true;
      this.restartProgressAnimation();
    });
    host.addEventListener('mouseleave', () => {
      this._isPaused = false;
      this.restartProgressAnimation();
    });

    const viewport = document.getElementById('vn-carousel-viewport');
    if (viewport) {
      viewport.addEventListener('touchstart', (e) => {
        this._touchStartX = e.changedTouches[0].screenX;
      }, { passive: true });
      viewport.addEventListener('touchend', (e) => {
        const diff = e.changedTouches[0].screenX - this._touchStartX;
        if (Math.abs(diff) > 40) {
          if (diff < 0) this.next();
          else this.prev();
        }
      }, { passive: true });
    }
  },

  async copyAndApplyPromo(idx) {
    const slide = this.slides[idx];
    if (!slide || !slide.promoCode) return;
    const code = slide.promoCode.trim().toUpperCase();

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(code);
      }
    } catch {}

    const scope = slide.discountTarget || slide.targetType || 'shop';
    if (scope === 'doctor') {
      const inp = document.getElementById('booking-promo-input');
      if (inp) inp.value = code;
      if (typeof Booking !== 'undefined' && Booking.applyPromoCode) {
        await Booking.applyPromoCode(code);
      }
    } else if (scope === 'therapist') {
      const inp = document.getElementById('therapy-promo-input');
      if (inp) inp.value = code;
      if (typeof TherapistBooking !== 'undefined' && TherapistBooking.applyPromoCode) {
        await TherapistBooking.applyPromoCode(code);
      }
    } else {
      const couponField = document.getElementById('coupon-field');
      if (couponField) couponField.value = code;
      if (typeof Cart !== 'undefined' && Cart.applyPromoCode) {
        await Cart.applyPromoCode(code);
      }
    }

    if (typeof showToast === 'function') {
      showToast(`Promo code ${code} copied & applied!`, 'success');
    }
  },

  async triggerCta(idx) {
    const slide = this.slides[idx];
    if (!slide) return;

    if (slide.promoCode) {
      await this.copyAndApplyPromo(idx);
    }

    const t = slide.targetType || 'shop';
    if (t === 'doctor') {
      if (typeof switchUnifiedBookingTab === 'function') switchUnifiedBookingTab('doctor');
    } else if (t === 'therapist') {
      if (typeof switchUnifiedBookingTab === 'function') switchUnifiedBookingTab('therapist');
    } else if (t === 'b2b') {
      if (typeof App !== 'undefined' && App.navigateTo) App.navigateTo('b2b-page');
    } else {
      if (typeof App !== 'undefined' && App.navigateTo) App.navigateTo('shop-page');
      if (slide.targetValue && typeof Shop !== 'undefined' && Shop.filterCategory) {
        Shop.filterCategory(slide.targetValue);
      }
      setTimeout(() => {
        document.getElementById('products-grid')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);
    }
  }
};

window.HomeCarousel = HomeCarousel;
