// BookingPaymentModal — Multi-Mode Payment Controller (UPI QR, Card, Net Banking, Pay at Clinic / On Visit)
// VedNidan Healthcare

window.BookingPaymentModal = {
  _currentCallback: null,
  _currentData: null,
  _isProcessing: false,
  _activeTab: 'upi',
  _resolvedUpiId: null,
  _resolvedUpiName: 'VedNidan Healthcare',

  async getMerchantConfig() {
    const fallbackId = (typeof COMPANY_UPI_ID !== 'undefined' && COMPANY_UPI_ID) ? COMPANY_UPI_ID : '9772915042icici@ybl';
    const fallbackName = (typeof COMPANY_UPI_NAME !== 'undefined' && COMPANY_UPI_NAME) ? COMPANY_UPI_NAME : 'VedNidan Healthcare';

    try {
      const res = await fetch(`${window.API_BASE || '/api'}/admin/public-config?t=${Date.now()}`);
      if (res.ok) {
        const data = await res.json();
        if (data.upiId && String(data.upiId).includes('@')) {
          this._resolvedUpiId = String(data.upiId).trim();
          this._resolvedUpiName = String(data.merchantName || fallbackName).trim();
          return { upiId: this._resolvedUpiId, upiName: this._resolvedUpiName };
        }
      }
    } catch (e) {
      // Fallback safely to static config
    }

    this._resolvedUpiId = this._resolvedUpiId || fallbackId;
    this._resolvedUpiName = fallbackName;
    return { upiId: this._resolvedUpiId, upiName: this._resolvedUpiName };
  },

  buildUpiUrl(upiId, upiName, amount, rawNote) {
    const cleanAmt = Math.max(1, Number(amount) || 0).toFixed(2);
    const cleanNote = String(rawNote || 'VedNidan Booking')
      .replace(/[^a-zA-Z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 32) || 'VedNidan Booking';
    return `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(upiName)}&am=${cleanAmt}&cu=INR&tn=${encodeURIComponent(cleanNote)}`;
  },

  setErrorBanner(msg) {
    const banner = document.getElementById('bk-pay-error-banner');
    if (!banner) return;
    if (!msg) {
      banner.style.display = 'none';
      banner.textContent = '';
    } else {
      banner.style.display = 'block';
      banner.textContent = msg;
    }
  },

  switchTab(tab) {
    this._activeTab = tab;
    this.setErrorBanner('');

    const tabs = ['upi', 'card', 'net', 'clinic'];
    tabs.forEach(t => {
      const btn = document.getElementById(`bk-tab-${t}`);
      const content = document.getElementById(`bk-content-${t}`);
      if (btn) {
        const isActive = t === tab;
        btn.style.border = isActive ? '2px solid #16a34a' : '1px solid #e2e8f0';
        btn.style.background = isActive ? '#f0fdf4' : 'white';
        const icon = btn.querySelector('i');
        const label = btn.querySelector('span');
        if (icon) icon.style.color = isActive ? '#16a34a' : '#64748b';
        if (label) {
          label.style.color = isActive ? '#0f172a' : '#64748b';
          label.style.fontWeight = isActive ? '700' : '600';
        }
      }
      if (content) {
        content.style.display = (t === tab) ? 'block' : 'none';
      }
    });
  },

  fillDemoCard() {
    const num = document.getElementById('bk-card-number-input');
    const name = document.getElementById('bk-card-name-input');
    const exp = document.getElementById('bk-card-exp-input');
    const cvv = document.getElementById('bk-card-cvv-input');
    if (num) num.value = '4532 8901 2345 6789';
    if (name) name.value = (typeof Auth !== 'undefined' && Auth.currentUser?.name) ? Auth.currentUser.name : 'VedNidan Patient';
    if (exp) exp.value = '12/28';
    if (cvv) cvv.value = '888';
    if (typeof showToast === 'function') showToast('Test card details filled!', 'info');
  },

  async copyUpiId() {
    const upiId = this._resolvedUpiId || document.getElementById('bk-upi-id-display')?.textContent || '9772915042icici@ybl';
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
      if (typeof showToast === 'function') showToast(`UPI ID copied: ${upiId}`, 'success');
    } catch (e) {
      if (typeof showToast === 'function') showToast(`Pay to UPI ID: ${upiId}`, 'info');
    }
  },

  /**
   * Open the Multi-Mode Payment Modal (or confirm directly if amount is ₹0)
   */
  async open({ title, specialistName, slotText, amount, clinicLabel, onConfirmed }) {
    const numericAmount = Math.max(0, Math.round(Number(amount) || 0));

    // NPCI UPI QR rejects ₹0; confirm free bookings directly without forcing ₹0 QR payment
    if (numericAmount <= 0 && typeof onConfirmed === 'function') {
      try {
        await onConfirmed({
          paymentMethod: 'Free Consultation',
          paymentStatus: 'Free',
          amount: 0,
          paymentId: 'FREE-BK-' + Date.now()
        });
      } catch (err) {
        if (typeof showToast === 'function') showToast(err.message || 'Unable to confirm booking', 'error');
      }
      return;
    }

    this._currentCallback = onConfirmed;
    this._currentData = { title, specialistName, slotText, amount: numericAmount };
    this._isProcessing = false;

    const modal = document.getElementById('booking-payment-modal-backdrop');
    if (!modal) return;

    this.setErrorBanner('');
    this.switchTab('upi');
    this.setConfirmButtonsDisabled(false);

    const titleEl = document.getElementById('bk-pay-modal-title');
    const amtDisplay = document.getElementById('bk-pay-amount-display');
    const qrAmtText = document.getElementById('bk-pay-qr-amount-text');
    const sumLine1 = document.getElementById('bk-pay-summary-line1');
    const sumLine2 = document.getElementById('bk-pay-summary-line2');
    const upiIdDisplay = document.getElementById('bk-upi-id-display');
    const clinicTabLabel = document.getElementById('bk-tab-clinic-label');
    const appLink = document.getElementById('bk-upi-app-link');

    if (titleEl) titleEl.textContent = title || 'Appointment Fee';
    if (amtDisplay) amtDisplay.textContent = `₹${numericAmount}`;
    if (qrAmtText) qrAmtText.textContent = numericAmount;
    if (sumLine1) sumLine1.textContent = specialistName || 'Ayurvedic Specialist';
    if (sumLine2) sumLine2.textContent = slotText || 'Selected Slot';
    if (clinicTabLabel) clinicTabLabel.textContent = clinicLabel || 'Pay at Clinic';

    modal.style.display = 'flex';

    const { upiId, upiName } = await this.getMerchantConfig();
    if (upiIdDisplay) upiIdDisplay.textContent = upiId;

    const upiUrl = this.buildUpiUrl(upiId, upiName, numericAmount, title || 'VedNidan Booking');
    if (appLink) {
      appLink.href = upiUrl;
    }

    const qrContainer = document.getElementById('bk-upi-qr-container');
    if (qrContainer) {
      qrContainer.innerHTML = '';
      if (typeof QRCode !== 'undefined') {
        try {
          new QRCode(qrContainer, {
            text: upiUrl,
            width: 150,
            height: 150,
            colorDark: '#0f172a',
            colorLight: '#ffffff',
            correctLevel: QRCode.CorrectLevel.M
          });
        } catch (e) {
          qrContainer.innerHTML = `<div style="font-size:12px;padding:15px;color:#16a34a;">Pay to UPI:<br><strong>${upiId}</strong></div>`;
        }
      } else {
        qrContainer.innerHTML = `<div style="font-size:12px;padding:15px;color:#16a34a;">Pay to UPI:<br><strong>${upiId}</strong></div>`;
      }
    }
  },

  setConfirmButtonsDisabled(disabled, loadingText = null) {
    const configs = [
      { id: 'bk-confirm-pay-btn', defaultHtml: '<i class="ri-checkbox-circle-fill" style="font-size: 19px;"></i> I Have Paid &mdash; Confirm Booking' },
      { id: 'bk-confirm-card-btn', defaultHtml: '<i class="ri-lock-line"></i> Pay &amp; Confirm Booking via Card' },
      { id: 'bk-confirm-net-btn', defaultHtml: '<i class="ri-bank-line"></i> Pay &amp; Confirm via Net Banking' },
      { id: 'bk-confirm-clinic-btn', defaultHtml: '<i class="ri-calendar-check-line"></i> Reserve Slot &amp; Pay Later' }
    ];
    configs.forEach(({ id, defaultHtml }) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.disabled = disabled;
      btn.style.opacity = disabled ? '0.7' : '1';
      btn.innerHTML = disabled && loadingText
        ? `<i class="ri-loader-4-line ri-spin"></i> ${loadingText}`
        : defaultHtml;
    });
  },

  async onPaidClicked(selectedMethod = 'UPI Direct') {
    if (this._isProcessing) return;

    this.setErrorBanner('');

    if (selectedMethod === 'Card') {
      const num = (document.getElementById('bk-card-number-input')?.value || '').replace(/\s+/g, '');
      if (num.length < 13) {
        const msg = 'Please enter a valid card number (or click "Fill Test Card").';
        this.setErrorBanner(msg);
        if (typeof showToast === 'function') showToast(msg, 'warning');
        return;
      }
    }

    let methodLabel = selectedMethod;
    if (selectedMethod === 'Net Banking') {
      const bank = document.querySelector('input[name="bk_selected_bank"]:checked')?.value;
      methodLabel = bank ? `Net Banking (${bank})` : 'Net Banking';
    } else if (selectedMethod === 'Pay at Clinic') {
      const clinicText = document.getElementById('bk-tab-clinic-label')?.textContent?.trim();
      methodLabel = clinicText || 'Pay at Clinic';
    }

    const isPayLater = methodLabel.toLowerCase().includes('clinic') || methodLabel.toLowerCase().includes('visit');
    const paymentInfo = {
      paymentMethod: methodLabel,
      paymentStatus: isPayLater ? methodLabel : 'Paid',
      amount: this._currentData ? Number(this._currentData.amount) : 0,
      paymentId: (isPayLater ? 'CLINIC-BK-' : 'PAY-BK-') + Date.now()
    };

    if (typeof this._currentCallback !== 'function') {
      this.close(false);
      return;
    }

    this._isProcessing = true;
    this.setConfirmButtonsDisabled(true, 'Confirming your slot...');

    try {
      await this._currentCallback(paymentInfo);

      const modal = document.getElementById('booking-payment-modal-backdrop');
      if (modal) modal.style.display = 'none';
      this._currentCallback = null;

      if (typeof showToast === 'function') {
        showToast(
          isPayLater
            ? `Slot reserved! Pay ₹${paymentInfo.amount} at consultation.`
            : `Payment of ₹${paymentInfo.amount} confirmed! Slot booked.`,
          'success'
        );
      }
    } catch (err) {
      const errMsg = err?.message || 'Booking confirmation failed. Please check your details and try again.';
      this.setErrorBanner(errMsg);
      if (typeof showToast === 'function') showToast(errMsg, 'error');
    } finally {
      this._isProcessing = false;
      this.setConfirmButtonsDisabled(false);
    }
  },

  close(isSuccess = false) {
    if (this._isProcessing) return;
    const modal = document.getElementById('booking-payment-modal-backdrop');
    if (modal) modal.style.display = 'none';
    this._currentCallback = null;
    this.setErrorBanner('');

    if (!isSuccess && typeof showToast === 'function') {
      showToast('Booking paused. Your slot was not confirmed yet.', 'warning');
    }
  }
};
