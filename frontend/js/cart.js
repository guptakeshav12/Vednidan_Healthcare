// Cart Controller Module

// ================================================================
// UPI DIRECT PAYMENT CONFIG — Fill your company UPI VPA below
// ================================================================
// To set your UPI ID: replace 'YOUR_UPI_ID@bank' with your actual
// UPI VPA e.g. 'vednidan@icici' or '9876543210@paytm'
// ================================================================
let COMPANY_UPI_ID   = '9772915042icici@ybl';          // Synced dynamically from /api/admin/public-config
const COMPANY_UPI_NAME = 'VedNidan Healthcare';   // Merchant name shown in UPI app
// ================================================================

const Cart = {
  items: [], // Array of { product, quantity }
  appliedCoupon: null,
  discountPercentage: 0,
  shippingCost: 40,
  _isPlacingOrder: false,
  _successMode: 'order',
  _lastSuccessBookingId: null,

  init() {
    this.loadFromStorage();
    this.render();
    this.setupListeners();
  },

  setupListeners() {
    // Open cart drawer
    const openBtn = document.getElementById('open-cart-btn');
    const backdrop = document.getElementById('cart-drawer-backdrop');
    if (openBtn) {
      openBtn.addEventListener('click', () => this.toggleCart(true));
    }
    if (backdrop) {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) this.toggleCart(false);
      });
    }

    // Close button
    const closeBtn = document.getElementById('close-cart-btn');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => this.toggleCart(false));
    }

    // Apply Coupon
    const applyCouponBtn = document.getElementById('coupon-apply-btn');
    if (applyCouponBtn) {
      applyCouponBtn.addEventListener('click', () => this.applyPromoCode());
    }

    // Checkout Button (Redirects to custom Checkout Page)
    const checkoutBtn = document.getElementById('checkout-pay-btn');
    if (checkoutBtn) {
      checkoutBtn.addEventListener('click', () => {
        this.toggleCart(false);
        if (typeof App !== 'undefined' && App.navigateTo) {
          App.navigateTo('checkout-page');
          this.renderCheckout();
        }
      });
    }

    // Checkout Form Place Order Button
    const checkoutForm = document.getElementById('checkout-shipping-form');
    if (checkoutForm) {
      checkoutForm.addEventListener('submit', (e) => {
        e.preventDefault();
        this.openPaymentModal();
      });
    }

    const checkoutSubmitBtn = document.getElementById('checkout-submit-order-btn');
    if (checkoutSubmitBtn) {
      checkoutSubmitBtn.addEventListener('click', (e) => {
        e.preventDefault();
        this.openPaymentModal();
      });
    }

    // OK success checkout / done button
    const successBtn = document.getElementById('success-close-btn');
    if (successBtn) {
      successBtn.addEventListener('click', () => {
        document.getElementById('checkout-success-overlay').classList.remove('active');
        if (this._successMode === 'order') {
          this.clearCart();
          if (typeof App !== 'undefined' && App.navigateTo) {
            App.navigateTo('shop-page');
          }
        }
      });
    }

    // Payment & Delivery Tracker Close Buttons
    const payCloseBtn = document.getElementById('payment-close-btn');
    if (payCloseBtn) {
      payCloseBtn.addEventListener('click', () => {
        if (this._isPlacingOrder) return;
        this.stopCartQrPolling();
        document.getElementById('payment-modal-backdrop').style.display = 'none';
      });
    }

    const trackBtn = document.getElementById('track-order-btn');
    if (trackBtn) {
      trackBtn.addEventListener('click', () => {
        document.getElementById('checkout-success-overlay').classList.remove('active');
        if (this._successMode === 'order') {
          this.clearCart();
          document.getElementById('delivery-modal-backdrop').style.display = 'flex';
        } else if (this._lastSuccessBookingId && typeof App !== 'undefined' && App.navigateTo) {
          App.navigateTo('track-page');
          const sessionsTab = document.getElementById('track-sessions-tab');
          if (sessionsTab) sessionsTab.click();
          const trackInput = document.getElementById('tracking-input-id');
          if (trackInput) {
            trackInput.value = this._lastSuccessBookingId;
            if (window.Tracking && typeof window.Tracking.executeTracking === 'function') {
              window.Tracking.executeTracking();
            }
          }
        }
      });
    }

    const delCloseBtn = document.getElementById('delivery-close-btn');
    if (delCloseBtn) {
      delCloseBtn.addEventListener('click', () => {
        document.getElementById('delivery-modal-backdrop').style.display = 'none';
        this.clearCart();
        if (typeof App !== 'undefined' && App.navigateTo) {
          App.navigateTo('shop-page');
        }
      });
    }

    // View Invoice / Bill button
    const viewInvoiceBtn = document.getElementById('view-invoice-btn');
    if (viewInvoiceBtn) {
      viewInvoiceBtn.addEventListener('click', () => {
        this.showInvoice();
      });
    }

    // Invoice Modal close buttons
    const invClose1 = document.getElementById('invoice-close-btn');
    if (invClose1) invClose1.addEventListener('click', () => {
      document.getElementById('invoice-modal-backdrop').style.display = 'none';
    });
    const invClose2 = document.getElementById('invoice-close-btn-2');
    if (invClose2) invClose2.addEventListener('click', () => {
      document.getElementById('invoice-modal-backdrop').style.display = 'none';
    });
  },

  loadFromStorage() {
    const saved = localStorage.getItem('vednidan_cart');
    if (saved) {
      try {
        this.items = JSON.parse(saved);
      } catch (e) {
        this.items = [];
      }
    }
  },

  saveToStorage() {
    localStorage.setItem('vednidan_cart', JSON.stringify(this.items));
  },

  toggleCart(open) {
    const backdrop = document.getElementById('cart-drawer-backdrop');
    if (!backdrop) return;
    if (open) {
      backdrop.classList.add('active');
      document.body.style.overflow = 'hidden';
    } else {
      backdrop.classList.remove('active');
      document.body.style.overflow = '';
    }
  },

  async addItem(productId, quantity = 1) {
    // Find the product details from the shop catalog (handle string/number IDs safely)
    let product = (typeof Shop !== 'undefined' && Array.isArray(Shop.products))
      ? Shop.products.find(p => String(p.id) === String(productId))
      : null;

    // Fallback: fetch from backend API if not in the currently loaded page slice
    if (!product && typeof Api !== 'undefined' && Api.getProductById) {
      product = await Api.getProductById(productId);
    }

    if (!product) {
      if (typeof showToast === 'function') showToast('Unable to add product to cart. Please try again.', 'error');
      return;
    }

    const existingItem = this.items.find(item => String(item.product.id) === String(productId));

    if (existingItem) {
      existingItem.quantity += quantity;
    } else {
      this.items.push({ product, quantity });
    }

    this.saveToStorage();
    this.render();
    showToast(`Added ${quantity}x ${product.name} to cart!`);
    
    // Auto slide-in cart drawer for intuitive purchase feedback
    this.toggleCart(true);
  },

  async buyNow(productId) {
    await this.addItem(productId, 1);
    this.toggleCart(false);
    if (typeof App !== 'undefined' && App.navigateTo) {
      App.navigateTo('checkout-page');
      this.renderCheckout();
    }
  },

  updateQty(productId, newQty) {
    if (newQty < 1) {
      this.removeItem(productId);
      return;
    }

    const item = this.items.find(item => String(item.product.id) === String(productId));
    if (item) {
      item.quantity = newQty;
      this.saveToStorage();
      this.render();
    }
  },

  removeItem(productId) {
    const itemIndex = this.items.findIndex(item => String(item.product.id) === String(productId));
    if (itemIndex > -1) {
      const name = this.items[itemIndex].product.name;
      this.items.splice(itemIndex, 1);
      this.saveToStorage();
      this.render();
      showToast(`Removed ${name} from cart`, 'warning');
    }
  },

  clearCart() {
    this.items = [];
    this.appliedCoupon = null;
    this.discountPercentage = 0;
    
    const couponField = document.getElementById('coupon-field');
    const msgBox = document.getElementById('coupon-message-box');
    if (couponField) couponField.value = '';
    if (msgBox) {
      msgBox.className = 'coupon-alert';
      msgBox.textContent = '';
    }

    this.saveToStorage();
    this.render();
  },

  async applyPromoCode(forcedCode = null) {
    const field = document.getElementById('coupon-field');
    const msgBox = document.getElementById('coupon-message-box');

    const code = String(forcedCode !== null ? forcedCode : (field?.value || '')).trim().toUpperCase();
    if (field && forcedCode !== null) field.value = code;

    if (code === '') {
      this.appliedCoupon = null;
      this.discountPercentage = 0;
      if (msgBox) {
        msgBox.className = 'coupon-alert';
        msgBox.textContent = '';
      }
      this.render();
      return;
    }

    let validPct = null;
    try {
      const res = await fetch(`${window.API_BASE || '/api'}/admin/promotions/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, scope: 'shop' })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.promo) {
          validPct = Number(data.promo.discountPercent) || 10;
        }
      }
    } catch {}

    if (validPct === null && code === 'VEDNIDAN10') {
      validPct = 10;
    }

    if (validPct !== null) {
      this.appliedCoupon = code;
      this.discountPercentage = validPct;
      if (msgBox) {
        msgBox.className = 'coupon-alert success';
        msgBox.textContent = `${validPct}% promo code (${code}) applied successfully!`;
      }
      if (forcedCode === null) showToast(`${validPct}% discount applied!`, 'success');
      this.render();
    } else {
      if (msgBox) {
        msgBox.className = 'coupon-alert error';
        msgBox.textContent = 'Invalid or expired promo code. Try VEDNIDAN10.';
      }
      showToast('Invalid or expired promo code', 'error');
    }
  },

  renderCheckout() {
    const summaryItems = document.getElementById('checkout-summary-items');
    if (!summaryItems) return;

    if (this.items.length === 0) {
      summaryItems.innerHTML = `<p style="color:var(--text-muted);">Your checkout cart is empty.</p>`;
      return;
    }

    summaryItems.innerHTML = this.items.map(item => `
      <div style="display:flex; justify-content:space-between; margin-bottom:12px; font-size:14px; border-bottom:1px solid rgba(255,255,255,0.03); padding-bottom:8px;">
        <div>
          <strong style="color:var(--text-main);">${item.product.name}</strong>
          <div style="color:var(--text-muted); font-size:12px;">Qty: ${item.quantity} × ₹${item.product.price}</div>
        </div>
        <span style="font-weight:700; color:var(--primary);">₹${item.product.price * item.quantity}</span>
      </div>
    `).join('');

    // Set totals on checkout page
    const invoice = this.calculateInvoice();
    document.getElementById('checkout-subtotal').textContent = `₹${invoice.subtotal}`;
    
    const discountRow = document.getElementById('checkout-discount-row');
    const discountVal = document.getElementById('checkout-discount');
    if (discountRow && discountVal) {
      if (invoice.discountAmount > 0) {
        discountRow.style.display = 'flex';
        discountVal.textContent = `-₹${invoice.discountAmount}`;
      } else {
        discountRow.style.display = 'none';
      }
    }

    document.getElementById('checkout-shipping').textContent = invoice.shipping === 0 ? 'FREE' : `₹${invoice.shipping}`;
    document.getElementById('checkout-total').textContent = `₹${invoice.total}`;

    // Prefill user details if logged in
    if (typeof Auth !== 'undefined' && Auth.currentUser) {
      const nameInput = document.getElementById('checkout-name');
      const emailInput = document.getElementById('checkout-email');
      const phoneInput = document.getElementById('checkout-phone');
      if (nameInput && !nameInput.value) nameInput.value = Auth.currentUser.name || '';
      if (emailInput && !emailInput.value) emailInput.value = Auth.currentUser.email || '';
      if (phoneInput && !phoneInput.value && Auth.currentUser.phone) phoneInput.value = Auth.currentUser.phone;
    }
  },

  normalizePhoneNumber(rawPhone) {
    const digits = String(rawPhone || '').replace(/\D/g, '');
    if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
    if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
    return digits;
  },

  setSuccessOverlayMode(mode = 'order', refId = null) {
    this._successMode = mode;
    this._lastSuccessBookingId = refId;
    const invBtn = document.getElementById('view-invoice-btn');
    const trackBtn = document.getElementById('track-order-btn');
    const closeBtn = document.getElementById('success-close-btn');

    if (mode === 'order') {
      if (invBtn) invBtn.style.display = 'inline-flex';
      if (trackBtn) trackBtn.innerHTML = '<i class="ri-truck-line"></i> Track Delivery';
      if (closeBtn) closeBtn.textContent = 'Continue Shopping';
    } else {
      if (invBtn) invBtn.style.display = 'none';
      if (trackBtn) trackBtn.innerHTML = '<i class="ri-calendar-check-line"></i> Track Booking';
      if (closeBtn) closeBtn.textContent = 'Done';
    }
  },

  async syncMerchantUpiConfig() {
    try {
      const res = await fetch(`${window.API_BASE || '/api'}/admin/public-config?t=${Date.now()}`);
      if (res.ok) {
        const data = await res.json();
        if (data.upiId && String(data.upiId).includes('@')) {
          COMPANY_UPI_ID = String(data.upiId).trim();
        }
      }
    } catch (e) {}
    return COMPANY_UPI_ID;
  },

  setCartPayError(msg) {
    const banner = document.getElementById('cart-pay-error-banner');
    if (!banner) return;
    if (!msg) {
      banner.style.display = 'none';
      banner.textContent = '';
    } else {
      banner.style.display = 'block';
      banner.textContent = msg;
    }
  },

  _cartQrPollTimer: null,
  _cartQrSession: null,
  _verifiedPaymentId: null,
  _cartFocusPollHandler: null,

  stopCartQrPolling() {
    if (this._cartQrPollTimer) {
      clearInterval(this._cartQrPollTimer);
      this._cartQrPollTimer = null;
    }
    if (this._cartFocusPollHandler) {
      window.removeEventListener('focus', this._cartFocusPollHandler);
      document.removeEventListener('visibilitychange', this._cartFocusPollHandler);
      this._cartFocusPollHandler = null;
    }
  },

  async openPaymentModal() {
    this.stopCartQrPolling();
    this._verifiedPaymentId = null;
    this._cartQrSession = null;

    // 1. Validate all delivery fields cleanly with clear user feedback
    const nameEl = document.getElementById('checkout-name');
    const emailEl = document.getElementById('checkout-email');
    const addrEl = document.getElementById('checkout-address');
    const cityEl = document.getElementById('checkout-city');
    const stateEl = document.getElementById('checkout-state');
    const zipEl = document.getElementById('checkout-zip');
    const phoneEl = document.getElementById('checkout-phone');

    const cleanPhone = this.normalizePhoneNumber(phoneEl?.value);
    const fields = [
      { el: nameEl, name: 'Full Name', valid: nameEl && nameEl.value.trim().length >= 2, msg: 'Please enter your full name (minimum 2 characters).' },
      { el: emailEl, name: 'Email Address', valid: emailEl && /^\S+@\S+\.\S+$/.test(emailEl.value.trim()), msg: 'Please enter a valid email address.' },
      { el: addrEl, name: 'Street Address', valid: addrEl && addrEl.value.trim().length >= 5, msg: 'Please enter your complete street address.' },
      { el: cityEl, name: 'City', valid: cityEl && cityEl.value.trim().length >= 2, msg: 'Please enter your city.' },
      { el: stateEl, name: 'State', valid: stateEl && stateEl.value.trim().length >= 2, msg: 'Please enter your state.' },
      { el: zipEl, name: 'PIN Code', valid: zipEl && /^\d{6}$/.test(zipEl.value.trim()), msg: 'Please enter a valid 6-digit PIN code.' },
      { el: phoneEl, name: 'Mobile Number', valid: /^[6-9]\d{9}$/.test(cleanPhone), msg: 'Please enter a valid 10-digit mobile number.' }
    ];

    fields.forEach(f => {
      if (f.el) {
        f.el.style.borderColor = '#cbd5e1';
        f.el.style.boxShadow = 'none';
      }
    });

    for (const f of fields) {
      if (!f.valid) {
        if (f.el) {
          f.el.style.borderColor = '#e74c3c';
          f.el.style.boxShadow = '0 0 0 3px rgba(231,76,60,0.2)';
          f.el.focus();
          f.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        showToast(f.msg, 'warning');
        return;
      }
    }
    if (phoneEl) phoneEl.value = cleanPhone;

    if (this.items.length === 0) {
      showToast('Cannot place order with an empty cart!', 'warning');
      return;
    }

    this.setCartPayError('');
    const invoice = this.calculateInvoice();
    const amountEl = document.getElementById('payment-amount-display');
    if (amountEl) amountEl.textContent = `₹${invoice.total}`;
    const utrInp = document.getElementById('cart-utr-input');
    if (utrInp) utrInp.value = '';

    this.switchPayTab('upi');
    const mainBody = document.getElementById('payment-main-body');
    if (mainBody) mainBody.style.display = 'block';

    const procState = document.getElementById('payment-processing-state');
    if (procState) procState.style.display = 'none';

    const modal = document.getElementById('payment-modal-backdrop');
    if (modal) {
      modal.style.display = 'flex';
      modal.style.opacity = '1';
      modal.style.visibility = 'visible';
    }

    await this.initCartQrSession(invoice.total);
  },

  switchPayTab(tab) {
    this._currentPayTab = tab;
    const tabs = ['upi', 'cod'];
    tabs.forEach(t => {
      const btn = document.getElementById(`tab-${t}`);
      const content = document.getElementById(`content-${t}`);
      if (btn) {
        if (t === tab) {
          btn.style.border = '2px solid #16a34a';
          btn.style.background = '#f0fdf4';
          btn.querySelector('i').style.color = '#16a34a';
          btn.querySelector('span').style.color = '#0c2340';
          btn.querySelector('span').style.fontWeight = '700';
        } else {
          btn.style.border = '1px solid #e2e8f0';
          btn.style.background = 'white';
          btn.querySelector('i').style.color = '#64748b';
          btn.querySelector('span').style.color = '#64748b';
          btn.querySelector('span').style.fontWeight = '600';
        }
      }
      if (content) {
        content.style.display = (t === tab) ? 'block' : 'none';
      }
    });
  },

  async initCartQrSession(amount) {
    const container = document.getElementById('upi-qr-container');
    const upiIdDisplay = document.getElementById('upi-id-display');
    const amountDisplay = document.getElementById('upi-qr-amount-display');
    const appLink = document.getElementById('cart-upi-app-link');
    const statusBanner = document.getElementById('cart-qr-status-banner');
    const rzpBox = document.getElementById('cart-rzp-checkout-box');
    const utrBox = document.getElementById('cart-utr-verify-box');

    if (amountDisplay) amountDisplay.textContent = amount;
    if (rzpBox) rzpBox.style.display = 'none';
    if (utrBox) utrBox.style.display = 'none';
    if (container) {
      container.innerHTML = `<div style="padding:55px 15px;font-size:12px;color:#15803d;"><i class="ri-loader-4-line ri-spin" style="font-size:24px;display:block;margin-bottom:6px;"></i>Generating QR Code...</div>`;
    }

    try {
      const res = await fetch(`${window.API_BASE || '/api'}/payment/create-qr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount,
          referenceType: 'medicine_order',
          description: 'VedNidan Medicine Order',
          customerName: document.getElementById('checkout-name')?.value.trim() || '',
          customerEmail: document.getElementById('checkout-email')?.value.trim() || '',
          customerPhone: document.getElementById('checkout-phone')?.value.trim() || ''
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Unable to generate payment QR');

      this._cartQrSession = data;

      if (data.mode === 'live_razorpay_qr') {
        if (container) {
          container.innerHTML = `<img src="${data.imageUrl}" alt="Scan & Pay QR" style="width:170px;height:170px;object-fit:contain;display:block;">`;
        }
        if (statusBanner) {
          statusBanner.style.display = 'block';
          statusBanner.innerHTML = `<i class="ri-loader-4-line ri-spin"></i> Waiting for QR payment... Page redirects automatically once paid.`;
        }
        this.startCartQrPolling(data.qrId, data.pollIntervalMs || 2500);
        return;
      }

      if (data.mode === 'live_razorpay_checkout') {
        if (container) {
          container.innerHTML = `<div style="padding:30px 10px;font-size:12px;color:#0f172a;"><i class="ri-qr-scan-2-line" style="font-size:38px;color:#16a34a;display:block;margin-bottom:6px;"></i>Click below to open Live Razorpay UPI QR</div>`;
        }
        if (statusBanner) statusBanner.style.display = 'none';
        if (rzpBox) rzpBox.style.display = 'block';
        this.launchRazorpayCheckout();
        return;
      }

      // Merchant UPI QR + 12-digit UTR verification fallback
      if (data.upiId) COMPANY_UPI_ID = data.upiId;
      if (upiIdDisplay) upiIdDisplay.textContent = COMPANY_UPI_ID;
      if (appLink) appLink.href = data.upiUrl;
      if (statusBanner) statusBanner.style.display = 'none';
      if (utrBox) utrBox.style.display = 'block';

      if (container) {
        container.innerHTML = '';
        if (typeof QRCode !== 'undefined') {
          try {
            new QRCode(container, {
              text: data.upiUrl,
              width: 170,
              height: 170,
              colorDark: '#0f172a',
              colorLight: '#ffffff',
              correctLevel: QRCode.CorrectLevel.M
            });
          } catch (err) {
            container.innerHTML = `<div style="color:#15803d; font-size:12px; padding:12px;">Pay directly to UPI ID:<br><strong>${COMPANY_UPI_ID}</strong></div>`;
          }
        } else {
          container.innerHTML = `<div style="color:#15803d; font-size:12px; padding:12px;">Pay directly to UPI ID:<br><strong>${COMPANY_UPI_ID}</strong></div>`;
        }
      }
    } catch (err) {
      this.setCartPayError(err.message || 'Failed to initialize QR payment.');
    }
  },

  startCartQrPolling(qrId, intervalMs = 2000) {
    this.stopCartQrPolling();
    const checkNow = async () => {
      if (this._isPlacingOrder || !qrId) return;
      try {
        const res = await fetch(`${window.API_BASE || '/api'}/payment/qr-status/${encodeURIComponent(qrId)}?t=${Date.now()}`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.paid) {
          this.stopCartQrPolling();
          await this.completeOnlineOrderAndRedirect(data.paymentMethod || 'UPI QR (Verified)', data.paymentId || qrId);
        }
      } catch (e) {
        // continue polling quietly
      }
    };

    this._cartQrPollTimer = setInterval(checkNow, intervalMs);
    this._cartFocusPollHandler = () => {
      if (document.visibilityState === 'visible' || document.hasFocus()) {
        checkNow();
      }
    };
    window.addEventListener('focus', this._cartFocusPollHandler);
    document.addEventListener('visibilitychange', this._cartFocusPollHandler);
  },

  launchRazorpayCheckout() {
    const sess = this._cartQrSession;
    if (!sess || sess.mode !== 'live_razorpay_checkout') return;
    if (typeof Razorpay === 'undefined') {
      this.setCartPayError('Razorpay Checkout SDK could not be loaded. Please check your connection and retry.');
      return;
    }

    const rzp = new Razorpay({
      key: sess.keyId,
      amount: sess.amount,
      currency: sess.currency || 'INR',
      name: sess.merchantName || 'VedNidan Healthcare',
      description: sess.description || 'Medicine Order Payment',
      order_id: sess.orderId,
      config: {
        display: {
          blocks: {
            upi: { name: 'Pay via UPI QR / Apps', instruments: [{ method: 'upi' }] }
          },
          sequence: ['block.upi'],
          preferences: { show_default_blocks: true }
        }
      },
      prefill: {
        name: document.getElementById('checkout-name')?.value.trim() || '',
        email: document.getElementById('checkout-email')?.value.trim() || '',
        contact: document.getElementById('checkout-phone')?.value.trim() || ''
      },
      theme: { color: '#16a34a' },
      handler: async (response) => {
        try {
          const vRes = await fetch(`${window.API_BASE || '/api'}/payment/verify`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...response, method: 'UPI QR (Razorpay)' })
          });
          const vData = await vRes.json();
          if (!vRes.ok || !vData.success) throw new Error(vData.message || 'Signature verification failed');

          await this.completeOnlineOrderAndRedirect(
            vData.paymentMethod || 'UPI QR (Razorpay)',
            vData.transactionId || response.razorpay_payment_id
          );
        } catch (err) {
          this.setCartPayError(err.message || 'Payment verification failed.');
        }
      }
    });
    rzp.open();
  },

  async verifyUtrAndPlaceOrder() {
    if (this._isPlacingOrder) return;
    this.setCartPayError('');
    const utr = String(document.getElementById('cart-utr-input')?.value || '').replace(/\s+/g, '').trim();
    const btn = document.getElementById('cart-verify-utr-btn');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="ri-loader-4-line ri-spin"></i> Verifying...';
    }

    try {
      const res = await fetch(`${window.API_BASE || '/api'}/payment/verify-utr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ utr })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Invalid 12-digit UTR reference');

      await this.completeOnlineOrderAndRedirect(data.paymentMethod || 'UPI QR (UTR Verified)', data.paymentId);
    } catch (err) {
      this.setCartPayError(err.message || 'UTR verification failed.');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = 'Verify UTR &amp; Confirm';
      }
    }
  },

  async completeOnlineOrderAndRedirect(methodLabel, paymentId) {
    if (this._isPlacingOrder) return;
    this.stopCartQrPolling();
    this._lastPaymentMethod = methodLabel || 'UPI QR';
    this._verifiedPaymentId = paymentId || ('PAY-ORD-' + Date.now());

    const mainBody = document.getElementById('payment-main-body');
    const procState = document.getElementById('payment-processing-state');
    const statusText = document.getElementById('processing-status-text');
    const invoice = this.calculateInvoice();

    if (mainBody) mainBody.style.display = 'none';
    if (procState) procState.style.display = 'block';
    if (statusText) statusText.textContent = `Payment of ₹${invoice.total} Successful! Redirecting to Order Confirmation...`;

    await new Promise(r => setTimeout(r, 850));
    const ok = await this.placeOrder();

    const modal = document.getElementById('payment-modal-backdrop');
    if (ok) {
      if (modal) modal.style.display = 'none';
      showToast(`✔ Payment of ₹${invoice.total} successful! Order Confirmed.`, 'success');
    } else {
      if (procState) procState.style.display = 'none';
      if (mainBody) mainBody.style.display = 'block';
    }
  },

  async confirmCodOrder() {
    if (this._isPlacingOrder) return;
    this.stopCartQrPolling();
    this._lastPaymentMethod = 'Cash on Delivery';
    this._verifiedPaymentId = 'COD-ORD-' + Date.now();
    this.setCartPayError('');

    const btn = document.getElementById('cart-confirm-cod-btn');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="ri-loader-4-line ri-spin"></i> Confirming COD Order...';
    }

    const invoice = this.calculateInvoice();
    const ok = await this.placeOrder();

    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="ri-checkbox-circle-line"></i> Confirm Cash on Delivery Order';
    }

    if (ok) {
      const modal = document.getElementById('payment-modal-backdrop');
      if (modal) modal.style.display = 'none';
      showToast(`Order Confirmed! Delivery executive will collect ₹${invoice.total} cash before handover.`, 'success');
    }
  },

  async copyUpiId() {
    const upiId = COMPANY_UPI_ID || '9772915042icici@ybl';
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(upiId);
      } else {
        const tmp = document.createElement('input');
        tmp.value = upiId;
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand('copy');
        tmp.remove();
      }
      showToast(`UPI ID copied: ${upiId}`, 'success');
    } catch (e) {
      showToast(`Pay to UPI ID: ${upiId}`, 'info');
    }
  },

  async placeOrder() {
    if (this._isPlacingOrder) return false;
    const name = document.getElementById('checkout-name').value.trim();
    const email = document.getElementById('checkout-email').value.trim();
    const address = document.getElementById('checkout-address').value.trim();
    const city = document.getElementById('checkout-city').value.trim();
    const state = document.getElementById('checkout-state').value.trim();
    const zip = document.getElementById('checkout-zip').value.trim();
    const phone = this.normalizePhoneNumber(document.getElementById('checkout-phone').value);

    if (this.items.length === 0) {
      showToast('Cannot place order with an empty cart!', 'warning');
      return false;
    }

    this._isPlacingOrder = true;
    this.setCartPayError('');
    const placeBtn = document.getElementById('checkout-submit-order-btn');
    if (placeBtn) {
      placeBtn.disabled = true;
      placeBtn.innerHTML = `<i class="ri-loader-4-line ri-spin"></i> Placing order...`;
    }

    try {
      const invoice = this.calculateInvoice();
      const method = this._lastPaymentMethod || 'UPI QR';
      const isCod = method.toLowerCase().includes('cash');
      const orderData = {
        customerName: name,
        customerEmail: email,
        shippingAddress: address,
        shippingCity: city,
        shippingState: state,
        shippingZip: zip,
        shippingPhone: phone,
        paymentMethod: method,
        paymentStatus: isCod ? 'Cash Due on Delivery' : 'Paid',
        paymentId: this._verifiedPaymentId || ((isCod ? 'COD-ORD-' : 'PAY-ORD-') + Date.now()),
        items: this.items.map(item => ({
          id: item.product.id,
          name: item.product.name,
          price: Number(item.product.price) || 0,
          quantity: Number(item.quantity) || 1
        })),
        subtotal: invoice.subtotal,
        discount: invoice.discountAmount,
        shipping: invoice.shipping,
        total: invoice.total
      };

      const response = await fetch((window.API_BASE || '/api') + '/admin/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(orderData)
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || 'Order submission failed');
      }

      // Save last order info for invoice display
      this._lastOrderId = data.order.id;
      this._lastOrderData = orderData;
      this._lastInvoice = invoice;

      if (placeBtn) {
        placeBtn.disabled = false;
        placeBtn.innerHTML = `<i class="ri-checkbox-circle-line"></i> Confirm & Place Order`;
      }

      this.setSuccessOverlayMode('order', data.order.id);
      const overlay = document.getElementById('checkout-success-overlay');
      const successTitle = overlay?.querySelector('.success-title');
      if (successTitle) successTitle.textContent = 'Order Placed Successfully!';

      // Trigger success overlay
      const summaryText = document.getElementById('success-invoice-summary');
      if (summaryText) {
        const statusBadge = isCod ? 'CASH DUE ON DELIVERY (Collect before handover)' : 'PAID ✓';
        summaryText.innerHTML = `
          Order <strong style="color:var(--primary);">#VN-${data.order.id}</strong> confirmed for <strong>₹${invoice.total}</strong>.<br>
          Payment Method: <strong>${method}</strong>. Status: <strong style="color:${isCod ? '#d97706' : '#27ae60'};">${statusBadge}</strong>.<br>
          Estimated Delivery: <strong>2–3 business days</strong> by Delhivery Express.
        `;
      }
      overlay?.classList.add('active');

      // Instant Multi-Channel Notification Alert (SMS & Email simulation)
      setTimeout(() => {
        const notifCard = document.createElement('div');
        notifCard.id = 'instant-order-notif-toast';
        notifCard.style.cssText = `
          position: fixed; top: 20px; right: 20px; z-index: 999999;
          background: #0f172a; color: white; border-radius: 12px;
          padding: 16px 20px; box-shadow: 0 20px 40px rgba(0,0,0,0.4);
          max-width: 360px; font-family: sans-serif; border-left: 5px solid #22c55e;
          animation: slideInRight 0.4s ease;
        `;
        notifCard.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <span style="font-size:12px; font-weight:800; color:#4ade80; display:flex; align-items:center; gap:6px;">
              <i class="ri-notification-3-fill"></i> NOTIFICATIONS DISPATCHED
            </span>
            <button onclick="this.parentElement.parentElement.remove()" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-size:16px;">&times;</button>
          </div>
          <div style="font-size:12px; color:#e2e8f0; line-height:1.4; margin-bottom:8px;">
            <strong>📱 SMS & WhatsApp:</strong> Sent to <strong>+91-${phone}</strong> with live tracking link and order receipt.
          </div>
          <div style="font-size:12px; color:#e2e8f0; line-height:1.4;">
            <strong>📧 Email:</strong> Tax Invoice & Bill PDF sent to <strong>${email}</strong>.
          </div>
        `;
        document.body.appendChild(notifCard);

        setTimeout(() => {
          if (notifCard.parentElement) notifCard.remove();
        }, 8000);
      }, 600);

      return true;
    } catch (err) {
      console.error(err);
      const msg = err?.message || 'Error placing order. Please try again.';
      this.setCartPayError(msg);
      if (placeBtn) {
        placeBtn.disabled = false;
        placeBtn.innerHTML = `<i class="ri-checkbox-circle-line"></i> Confirm & Place Order`;
      }
      showToast(msg, 'error');
      return false;
    } finally {
      this._isPlacingOrder = false;
    }
  },

  showInvoice() {
    const od = this._lastOrderData;
    const inv = this._lastInvoice;
    const orderId = this._lastOrderId;
    if (!od || !inv) {
      showToast('No order data available yet.', 'warning');
      return;
    }

    // Populate Bill To
    document.getElementById('inv-name').textContent = od.customerName;
    document.getElementById('inv-address').textContent = `${od.shippingAddress}, ${od.shippingCity}, ${od.shippingState} - ${od.shippingZip}`;
    document.getElementById('inv-phone').textContent = `📞 ${od.shippingPhone}`;
    document.getElementById('inv-email').textContent = `✉ ${od.customerEmail}`;

    // Invoice Info
    document.getElementById('inv-date').textContent = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    document.getElementById('inv-payment').textContent = od.paymentMethod || 'UPI Direct';
    document.getElementById('invoice-order-id-label').textContent = `Order #VN-${orderId}`;

    // Items table
    const tbody = document.getElementById('inv-items-tbody');
    tbody.innerHTML = od.items.map((item, i) => `
      <tr style="border-bottom:1px solid #f0f0f0;">
        <td style="padding:8px;">${i + 1}</td>
        <td style="padding:8px;">${item.name}</td>
        <td style="padding:8px; text-align:center;">${item.quantity}</td>
        <td style="padding:8px; text-align:right;">₹${item.price}</td>
        <td style="padding:8px; text-align:right; font-weight:600;">₹${item.price * item.quantity}</td>
      </tr>
    `).join('');

    // Totals
    document.getElementById('inv-subtotal').textContent = `₹${inv.subtotal}`;
    document.getElementById('inv-discount').textContent = `-₹${inv.discountAmount}`;
    document.getElementById('inv-shipping').textContent = inv.shipping === 0 ? 'FREE' : `₹${inv.shipping}`;
    document.getElementById('inv-total').textContent = `₹${inv.total}`;

    // Generate barcode using JsBarcode
    try {
      if (typeof JsBarcode !== 'undefined') {
        JsBarcode('#invoice-barcode', `VDN${orderId}`, {
          format: 'CODE128',
          width: 2,
          height: 50,
          displayValue: true,
          fontSize: 10,
          margin: 4
        });
      }
    } catch(e) { console.warn('Barcode gen error', e); }

    // Show modal
    document.getElementById('checkout-success-overlay').classList.remove('active');
    document.getElementById('invoice-modal-backdrop').style.display = 'flex';
  },

  printInvoice() {
    const printArea = document.getElementById('invoice-print-area');
    const win = window.open('', 'PRINT', 'width=700,height=900');
    win.document.write(`
      <html><head>
        <base href="${window.location.origin}/">
        <title>VedNidan Healthcare Invoice</title>
        <style>
          body { font-family: 'Courier New', monospace; color: #333; padding: 20px; }
          table { width: 100%; border-collapse: collapse; }
          th, td { padding: 8px; border-bottom: 1px solid #ddd; }
          th { background: #f5f5f5; }
          @media print { body { margin: 0; } }
        </style>
      </head><body>${printArea.innerHTML}</body></html>
    `);
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); win.close(); }, 400);
  },

  calculateInvoice() {
    let subtotal = 0;
    this.items.forEach(item => {
      subtotal += item.product.price * item.quantity;
    });

    const discountAmount = Math.round(subtotal * (this.discountPercentage / 100));
    
    // Free shipping above 500 rupees, otherwise 40 rupees
    let shipping = subtotal > 500 || subtotal === 0 ? 0 : 40;
    
    const total = subtotal - discountAmount + shipping;

    return {
      subtotal,
      discountAmount,
      shipping,
      total
    };
  },

  render() {
    // 1. Update Cart Badges Count
    const totalItemsCount = this.items.reduce((sum, item) => sum + item.quantity, 0);
    const badge = document.getElementById('cart-badge-count');
    if (badge) badge.textContent = totalItemsCount;

    // 2. Render List Items inside Drawer
    const listContainer = document.getElementById('cart-items-container');
    if (!listContainer) return;

    if (this.items.length === 0) {
      listContainer.innerHTML = `
        <div class="cart-empty-state">
          <div class="cart-empty-icon"><i class="ri-shopping-basket-line"></i></div>
          <h3>Your cart is empty</h3>
          <p>Add remedies from our store or consult Vednidan AI to receive health recommendations.</p>
        </div>
      `;
      
      // Reset invoice values in UI
      this.updateInvoiceUI(0, 0, 0, 0);
      return;
    }

    listContainer.innerHTML = this.items.map(item => `
      <div class="cart-item-row">
        <img class="cart-item-image" src="${item.product.image}" alt="${item.product.name}" onerror="this.src='https://images.unsplash.com/photo-1607613009820-a29f7bb81c04?auto=format&fit=crop&q=80&w=100'">
        <div class="cart-item-info">
          <span class="cart-item-name">${item.product.name}</span>
          <span class="cart-item-price">₹${item.product.price}</span>
          <div class="cart-item-actions">
            <div class="cart-qty-ctrl">
              <button class="cart-qty-btn" onclick="Cart.updateQty(${item.product.id}, ${item.quantity - 1})">-</button>
              <span class="cart-qty-val">${item.quantity}</span>
              <button class="cart-qty-btn" onclick="Cart.updateQty(${item.product.id}, ${item.quantity + 1})">+</button>
            </div>
            <button class="cart-item-delete" onclick="Cart.removeItem(${item.product.id})" aria-label="Remove item">
              <i class="ri-delete-bin-line"></i>
            </button>
          </div>
        </div>
      </div>
    `).join('');

    // 3. Update pricing details
    const invoice = this.calculateInvoice();
    this.updateInvoiceUI(invoice.subtotal, invoice.discountAmount, invoice.shipping, invoice.total);
  },

  updateInvoiceUI(subtotal, discount, shipping, total) {
    const subtotalDisplay = document.getElementById('cart-math-subtotal');
    const discountContainer = document.getElementById('cart-math-discount-container');
    const discountDisplay = document.getElementById('cart-math-discount');
    const shippingDisplay = document.getElementById('cart-math-shipping');
    const totalDisplay = document.getElementById('cart-math-total');

    if (subtotalDisplay) subtotalDisplay.textContent = `₹${subtotal}`;
    
    if (discountContainer && discountDisplay) {
      if (discount > 0) {
        discountContainer.style.display = 'flex';
        discountDisplay.textContent = `-₹${discount}`;
      } else {
        discountContainer.style.display = 'none';
      }
    }

    if (shippingDisplay) {
      shippingDisplay.textContent = shipping === 0 ? 'FREE' : `₹${shipping}`;
    }

    if (totalDisplay) totalDisplay.textContent = `₹${total}`;

    // Update Free Shipping Progress Tracker UI
    const trackerBox = document.getElementById('shipping-tracker-box');
    const progressText = document.getElementById('shipping-progress-text');
    const progressFill = document.getElementById('shipping-progress-fill');

    if (trackerBox && progressText && progressFill) {
      if (subtotal === 0) {
        progressFill.style.width = '0%';
        progressText.innerHTML = `Add items worth <strong>₹500</strong> more to get FREE Shipping!`;
      } else if (subtotal < 500) {
        const remaining = 500 - subtotal;
        const percent = Math.min(100, (subtotal / 500) * 100);
        progressFill.style.width = `${percent}%`;
        progressText.innerHTML = `Add items worth <strong>₹${remaining}</strong> more to get <strong>FREE Shipping!</strong>`;
      } else {
        progressFill.style.width = '100%';
        progressText.innerHTML = `Congratulations! You've unlocked <strong>FREE Shipping!</strong> 🎉`;
      }
    }
  }
};

window.Cart = Cart;
