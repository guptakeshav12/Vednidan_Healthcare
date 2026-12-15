// BookingPaymentModal — Doctor (Online QR Only) & Therapist (Online QR + Cash on Visit)
// Auto-detects Razorpay Dynamic QR completion & redirects straight to Confirmation
// VedNidan Healthcare

window.BookingPaymentModal = {
  _currentCallback: null,
  _currentData: null,
  _isProcessing: false,
  _activeTab: 'upi',
  _mode: 'doctor',
  _pollTimer: null,
  _qrSession: null,
  _resolvedUpiId: '9772915042icici@ybl',
  _resolvedUpiName: 'VedNidan Healthcare',
  _focusPollHandler: null,

  stopPolling() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
    if (this._focusPollHandler) {
      window.removeEventListener('focus', this._focusPollHandler);
      document.removeEventListener('visibilitychange', this._focusPollHandler);
      this._focusPollHandler = null;
    }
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
    // Doctor consultation allows ONLY Online QR Code
    if (this._mode === 'doctor') tab = 'upi';
    this._activeTab = tab;
    this.setErrorBanner('');

    const tabs = ['upi', 'clinic'];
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
   * Open Payment Modal:
   * - mode === 'doctor'    => Single option: Online QR Code ONLY
   * - mode === 'therapist' => Two options: Online QR Code OR Cash on Visit
   */
  async open({ mode = 'doctor', title, specialistName, slotText, amount, clinicLabel, patientName, patientEmail, patientPhone, onConfirmed }) {
    this.stopPolling();
    const numericAmount = Math.max(0, Math.round(Number(amount) || 0));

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

    this._mode = mode;
    this._currentCallback = onConfirmed;
    this._currentData = { mode, title, specialistName, slotText, amount: numericAmount, patientName, patientEmail, patientPhone };
    this._isProcessing = false;
    this._qrSession = null;

    const modal = document.getElementById('booking-payment-modal-backdrop');
    const mainBody = document.getElementById('bk-payment-main-body');
    const successState = document.getElementById('bk-payment-success-state');
    const tabsRow = document.getElementById('bk-tabs-row');
    const clinicBtn = document.getElementById('bk-tab-clinic');
    if (!modal) return;

    if (mainBody) mainBody.style.display = 'block';
    if (successState) successState.style.display = 'none';

    // Doctor: Single Online QR option only; Therapist: Online QR + Cash on Visit
    if (tabsRow) {
      tabsRow.style.display = mode === 'doctor' ? 'none' : 'grid';
    }
    if (clinicBtn) {
      clinicBtn.style.display = mode === 'doctor' ? 'none' : 'block';
    }

    this.setErrorBanner('');
    this.switchTab('upi');
    this.setCashButtonDisabled(false);

    const titleEl = document.getElementById('bk-pay-modal-title');
    const amtDisplay = document.getElementById('bk-pay-amount-display');
    const qrAmtText = document.getElementById('bk-pay-qr-amount-text');
    const sumLine1 = document.getElementById('bk-pay-summary-line1');
    const sumLine2 = document.getElementById('bk-pay-summary-line2');
    const clinicTabLabel = document.getElementById('bk-tab-clinic-label');
    const utrInput = document.getElementById('bk-utr-input');

    if (titleEl) titleEl.textContent = title || 'Appointment Fee';
    if (amtDisplay) amtDisplay.textContent = `₹${numericAmount}`;
    if (qrAmtText) qrAmtText.textContent = numericAmount;
    if (sumLine1) sumLine1.textContent = specialistName || 'Ayurvedic Specialist';
    if (sumLine2) sumLine2.textContent = slotText || 'Selected Slot';
    if (clinicTabLabel) clinicTabLabel.textContent = clinicLabel || 'Cash on Visit';
    if (utrInput) utrInput.value = '';

    modal.style.display = 'flex';
    await this.initializeQrSession(numericAmount, title || 'VedNidan Booking', patientName, patientEmail, patientPhone);
  },

  async initializeQrSession(amount, description, customerName, customerEmail, customerPhone) {
    const qrContainer = document.getElementById('bk-upi-qr-container');
    const statusBanner = document.getElementById('bk-qr-status-banner');
    const rzpBox = document.getElementById('bk-rzp-checkout-box');
    const utrBox = document.getElementById('bk-utr-verify-box');
    const upiIdDisplay = document.getElementById('bk-upi-id-display');
    const appLink = document.getElementById('bk-upi-app-link');

    if (rzpBox) rzpBox.style.display = 'none';
    if (utrBox) utrBox.style.display = 'none';
    if (qrContainer) {
      qrContainer.innerHTML = `<div style="padding:55px 15px;font-size:12px;color:#15803d;"><i class="ri-loader-4-line ri-spin" style="font-size:24px;display:block;margin-bottom:6px;"></i>Generating QR Code...</div>`;
    }

    try {
      const res = await fetch(`${window.API_BASE || '/api'}/payment/create-qr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount,
          referenceType: this._mode,
          description,
          customerName,
          customerEmail,
          customerPhone
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Unable to generate payment QR');

      this._qrSession = data;

      if (data.mode === 'live_razorpay_qr') {
        if (qrContainer) {
          qrContainer.innerHTML = `<img src="${data.imageUrl}" alt="Scan & Pay QR" style="width:170px;height:170px;object-fit:contain;display:block;">`;
        }
        if (statusBanner) {
          statusBanner.style.display = 'block';
          statusBanner.innerHTML = `<i class="ri-loader-4-line ri-spin"></i> Waiting for QR payment... Automatically redirects once paid.`;
        }
        this.startQrStatusPolling(data.qrId, data.pollIntervalMs || 2500);
        return;
      }

      if (data.mode === 'live_razorpay_checkout') {
        if (qrContainer) {
          qrContainer.innerHTML = `<div style="padding:30px 10px;font-size:12px;color:#0f172a;"><i class="ri-qr-scan-2-line" style="font-size:38px;color:#16a34a;display:block;margin-bottom:6px;"></i>Click below to open Live Razorpay UPI QR</div>`;
        }
        if (statusBanner) statusBanner.style.display = 'none';
        if (rzpBox) rzpBox.style.display = 'block';
        this.launchRazorpayCheckout();
        return;
      }

      // Merchant UPI QR + 12-digit UTR mode (until Razorpay keys are configured in Render)
      this._resolvedUpiId = data.upiId || this._resolvedUpiId;
      this._resolvedUpiName = data.merchantName || this._resolvedUpiName;
      if (upiIdDisplay) upiIdDisplay.textContent = this._resolvedUpiId;
      if (appLink) appLink.href = data.upiUrl;
      if (statusBanner) statusBanner.style.display = 'none';
      if (utrBox) utrBox.style.display = 'block';

      this.renderQrCanvas(qrContainer, data.upiUrl, this._resolvedUpiId);
    } catch (err) {
      this.setErrorBanner(err.message || 'Failed to initialize QR payment.');
    }
  },

  renderQrCanvas(container, upiUrl, fallbackUpiId) {
    if (!container) return;
    container.innerHTML = '';
    if (typeof QRCode !== 'undefined') {
      try {
        new QRCode(container, {
          text: upiUrl,
          width: 170,
          height: 170,
          colorDark: '#0f172a',
          colorLight: '#ffffff',
          correctLevel: QRCode.CorrectLevel.M
        });
        return;
      } catch (e) {
        // fallback below
      }
    }
    container.innerHTML = `<div style="font-size:12px;padding:18px;color:#16a34a;">Pay to UPI:<br><strong>${fallbackUpiId}</strong></div>`;
  },

  startQrStatusPolling(qrId, intervalMs = 2000) {
    this.stopPolling();
    const checkNow = async () => {
      if (this._isProcessing || !qrId) return;
      try {
        const res = await fetch(`${window.API_BASE || '/api'}/payment/qr-status/${encodeURIComponent(qrId)}?t=${Date.now()}`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.paid) {
          this.stopPolling();
          await this.completePaymentAndRedirect({
            paymentMethod: data.paymentMethod || 'UPI QR (Verified)',
            paymentStatus: 'Paid',
            amount: this._currentData ? Number(this._currentData.amount) : 0,
            paymentId: data.paymentId || qrId
          });
        }
      } catch (e) {
        // keep polling quietly
      }
    };

    this._pollTimer = setInterval(checkNow, intervalMs);
    this._focusPollHandler = () => {
      if (document.visibilityState === 'visible' || document.hasFocus()) {
        checkNow();
      }
    };
    window.addEventListener('focus', this._focusPollHandler);
    document.addEventListener('visibilitychange', this._focusPollHandler);
  },

  async handleRedirectReturnIfPresent() {
    try {
      const params = new URLSearchParams(window.location.search);
      const redir = params.get('rzp_redirect');
      const paymentId = params.get('payment_id') || params.get('razorpay_payment_id');
      if (redir !== '1' || !paymentId) return;

      const raw = localStorage.getItem('vednidan_pending_payment');
      if (!raw) return;
      const pending = JSON.parse(raw);

      const vRes = await fetch(`${window.API_BASE || '/api'}/payment/verify-redirect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentId })
      });
      const vData = await vRes.json();
      if (!vRes.ok || !vData.success) return;

      if (pending.type === 'doctor' && typeof Booking !== 'undefined' && Booking.executeBookingWithPayment) {
        const d = pending.display || {};
        const p = pending.payload || {};
        await Booking.executeBookingWithPayment(
          { paymentMethod: vData.paymentMethod || 'UPI App (Verified)', paymentStatus: 'Paid', amount: p.amount, paymentId: vData.paymentId },
          p.patientName,
          p.patientEmail,
          p.patientPhone,
          p.symptom,
          d.doc || { id: p.doctorId, name: 'Ayurvedic Doctor' },
          p.amount,
          d.dateFormatted || p.date
        );
      } else if (pending.type === 'therapist' && typeof TherapistBooking !== 'undefined' && TherapistBooking.executeTherapistBookingWithPayment) {
        const d = pending.display || {};
        const p = pending.payload || {};
        await TherapistBooking.executeTherapistBookingWithPayment(
          { paymentMethod: vData.paymentMethod || 'UPI App (Verified)', paymentStatus: 'Paid', amount: p.amount, paymentId: vData.paymentId },
          p.patientName, p.patientEmail, p.patientPhone, p.address, p.concern, d.therapyTypeSummary || '', d.therapist || { id: p.therapistId, name: 'Ayurvedic Therapist' }, p.amount, d.dateFormatted || p.date
        );
      }

      localStorage.removeItem('vednidan_pending_payment');
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch (e) {
      console.warn('[Redirect Payment Recovery]', e.message);
    }
  },

  launchRazorpayCheckout() {
    const sess = this._qrSession;
    if (!sess || sess.mode !== 'live_razorpay_checkout') return;
    if (typeof Razorpay === 'undefined') {
      this.setErrorBanner('Razorpay Checkout SDK could not be loaded. Please check your connection and retry.');
      return;
    }

    const rzp = new Razorpay({
      key: sess.keyId,
      amount: sess.amount,
      currency: sess.currency || 'INR',
      name: sess.merchantName || 'VedNidan Healthcare',
      description: sess.description || 'Consultation / Therapy Payment',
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
        name: this._currentData?.patientName || '',
        email: this._currentData?.patientEmail || '',
        contact: this._currentData?.patientPhone || ''
      },
      theme: { color: '#16a34a' },
      ...(sess.callbackUrl ? { callback_url: sess.callbackUrl, redirect: false } : {}),
      handler: async (response) => {
        try {
          const vRes = await fetch(`${window.API_BASE || '/api'}/payment/verify`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...response, method: 'UPI QR (Razorpay)' })
          });
          const vData = await vRes.json();
          if (!vRes.ok || !vData.success) throw new Error(vData.message || 'Signature verification failed');

          await this.completePaymentAndRedirect({
            paymentMethod: vData.paymentMethod || 'UPI QR (Razorpay)',
            paymentStatus: 'Paid',
            amount: this._currentData ? Number(this._currentData.amount) : 0,
            paymentId: vData.transactionId || response.razorpay_payment_id
          });
        } catch (err) {
          this.setErrorBanner(err.message || 'Payment verification failed.');
        }
      }
    });
    rzp.open();
  },

  async verifyUtrAndConfirm() {
    if (this._isProcessing) return;
    this.setErrorBanner('');
    const utrInput = document.getElementById('bk-utr-input');
    const utr = String(utrInput?.value || '').replace(/\s+/g, '').trim();
    const btn = document.getElementById('bk-verify-utr-btn');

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

      await this.completePaymentAndRedirect({
        paymentMethod: data.paymentMethod || 'UPI QR (UTR Verified)',
        paymentStatus: 'Paid',
        amount: this._currentData ? Number(this._currentData.amount) : 0,
        paymentId: data.paymentId
      });
    } catch (err) {
      this.setErrorBanner(err.message || 'UTR verification failed.');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = 'Verify UTR &amp; Confirm';
      }
    }
  },

  async confirmCashOnVisit() {
    if (this._isProcessing || this._mode === 'doctor') return;
    this.setErrorBanner('');
    const paymentInfo = {
      paymentMethod: 'Cash on Visit',
      paymentStatus: 'Cash Due on Visit',
      amount: this._currentData ? Number(this._currentData.amount) : 0,
      paymentId: 'CASH-TH-' + Date.now()
    };

    if (typeof this._currentCallback !== 'function') {
      this.close(false);
      return;
    }

    this._isProcessing = true;
    this.setCashButtonDisabled(true, 'Confirming Booking...');

    try {
      await this._currentCallback(paymentInfo);
      const modal = document.getElementById('booking-payment-modal-backdrop');
      if (modal) modal.style.display = 'none';
      this._currentCallback = null;
      this.stopPolling();
      if (typeof showToast === 'function') {
        showToast(`Booking confirmed! Therapist will collect ₹${paymentInfo.amount} cash before starting therapy.`, 'success');
      }
    } catch (err) {
      const errMsg = err?.message || 'Booking confirmation failed. Please try again.';
      this.setErrorBanner(errMsg);
      if (typeof showToast === 'function') showToast(errMsg, 'error');
    } finally {
      this._isProcessing = false;
      this.setCashButtonDisabled(false);
    }
  },

  async completePaymentAndRedirect(paymentInfo) {
    if (this._isProcessing || typeof this._currentCallback !== 'function') return;
    this._isProcessing = true;
    this.stopPolling();

    const mainBody = document.getElementById('bk-payment-main-body');
    const successState = document.getElementById('bk-payment-success-state');
    const msgEl = document.getElementById('bk-success-redirect-msg');
    if (mainBody) mainBody.style.display = 'none';
    if (successState) successState.style.display = 'block';
    if (msgEl) msgEl.textContent = `Payment of ₹${paymentInfo.amount} successful! Redirecting automatically to confirmation...`;

    try {
      await new Promise(r => setTimeout(r, 850));
      await this._currentCallback(paymentInfo);

      const modal = document.getElementById('booking-payment-modal-backdrop');
      if (modal) modal.style.display = 'none';
      this._currentCallback = null;

      if (typeof showToast === 'function') {
        showToast(`Payment of ₹${paymentInfo.amount} successful! Booking confirmed.`, 'success');
      }
    } catch (err) {
      if (mainBody) mainBody.style.display = 'block';
      if (successState) successState.style.display = 'none';
      this.setErrorBanner(err?.message || 'Booking confirmation failed.');
    } finally {
      this._isProcessing = false;
    }
  },

  setCashButtonDisabled(disabled, loadingText = null) {
    const btn = document.getElementById('bk-confirm-clinic-btn');
    if (!btn) return;
    btn.disabled = disabled;
    btn.style.opacity = disabled ? '0.7' : '1';
    btn.innerHTML = disabled && loadingText
      ? `<i class="ri-loader-4-line ri-spin"></i> ${loadingText}`
      : '<i class="ri-calendar-check-line"></i> Confirm Booking (Cash on Visit)';
  },

  close(isSuccess = false) {
    if (this._isProcessing) return;
    this.stopPolling();
    const modal = document.getElementById('booking-payment-modal-backdrop');
    if (modal) modal.style.display = 'none';
    this._currentCallback = null;
    this.setErrorBanner('');

    if (!isSuccess && typeof showToast === 'function') {
      showToast('Booking paused. Your slot was not confirmed yet.', 'warning');
    }
  }
};
