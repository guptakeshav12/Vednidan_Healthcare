// Practitioner & Therapist Portal Client Application Engine

document.addEventListener('DOMContentLoaded', () => {
  ProviderApp.init();
});

const ProviderApp = {
  currentRole: 'doctor', // 'doctor' or 'therapist'
  provider: null, // Logged in practitioner profile
  bookings: [], // Assigned bookings list
  activeBooking: null, // Selected active booking details
  prescribedMedicines: [], // Multi-medicine prescription list
  sessionInterval: null, // Timer interval for therapy session
  sessionSeconds: 0, // Elapsed seconds
  selectedRating: 5, // Therapist feedback score rating

  init() {
    // Auth flow is now handled by provider-auth.js
    // Only call showWorkspace if already authenticated (done in provider-auth.js)
  },

  checkLoginState() {
    const saved = localStorage.getItem('vednidan_provider');
    if (saved) {
      this.provider = JSON.parse(saved);
      this.currentRole = this.provider.role;
      this.showWorkspace();
    }
  },

  showLogin() {
    document.getElementById('provider-login-view').style.display = 'flex';
    document.getElementById('provider-workspace-view').style.display = 'none';
    this.resetState();
  },

  showWorkspace() {
    document.getElementById('auth-fullscreen').style.display = 'none';
    document.getElementById('provider-workspace-view').style.display = 'flex';

    // Set Profile sidebar details
    document.getElementById('profile-name').textContent = this.provider.name;
    document.getElementById('profile-specialty').textContent = this.provider.specialty || '';
    document.getElementById('profile-rating-label').textContent = this.provider.rating || '4.9';

    const roleIcon = document.getElementById('profile-role-icon');
    if (this.currentRole === 'doctor') {
      roleIcon.className = 'ri-nurse-line';
      document.getElementById('view-doctor-home').style.display = 'block';
      document.getElementById('view-therapist-home').style.display = 'none';
      this.loadProductSelectOptions();
    } else {
      roleIcon.className = 'ri-hand-heart-line';
      document.getElementById('view-doctor-home').style.display = 'none';
      document.getElementById('view-therapist-home').style.display = 'block';
      this.setupTherapistRatingStars();
    }

    // Populate profile detail panel
    this.populateProfileView();

    this.setupWorkspaceListeners();
    this.loadBookings();
    this.startProviderAutoRefresh();
  },

  _providerRefreshTimer: null,
  startProviderAutoRefresh() {
    if (this._providerRefreshTimer) clearInterval(this._providerRefreshTimer);
    this._providerRefreshTimer = setInterval(() => {
      if (this.provider) this.loadBookings();
    }, 8000);
  },

  extractMeetUrl(raw) {
    const str = String(raw || '').trim();
    if (!str) return '';
    const meetMatch = str.match(/(?:https?:\/\/)?(meet\.google\.com\/[a-z0-9-]+(?:\?[^\s]*)?)/i);
    if (meetMatch && meetMatch[1]) return `https://${meetMatch[1]}`;
    const urlMatch = str.match(/https?:\/\/[^\s]+/i);
    if (urlMatch && urlMatch[0]) return urlMatch[0];
    if (/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(str)) return `https://meet.google.com/${str.toLowerCase()}`;
    return '';
  },

  populateProfileView() {
    if (!this.provider) return;
    const p = this.provider;
    const setEl = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val || '—'; };
    setEl('pdetail-name', p.name);
    setEl('pdetail-email', p.email || '');
    setEl('pdetail-specialty', p.specialty || '');
    setEl('pdetail-experience', p.experience || '');
    setEl('pdetail-phone', p.phone || '');
    setEl('pdetail-rating', `${p.rating || 4.9} ★`);
    setEl('pdetail-joined', p.createdAt ? new Date(p.createdAt).toLocaleDateString('en-IN') : 'N/A');

    const roleBadge = document.getElementById('pdetail-role-badge');
    const roleIcon  = document.getElementById('profile-detail-icon');
    if (roleBadge) roleBadge.textContent = p.role === 'doctor' ? '👨‍⚕️ Doctor' : '🧘 Therapist';
    if (roleIcon) roleIcon.className = p.role === 'doctor' ? 'ri-nurse-line' : 'ri-hand-heart-line';
  },

  setupWorkspaceListeners() {
    // Logout button
    document.getElementById('btn-logout-partner').addEventListener('click', () => {
      localStorage.removeItem('vednidan_provider');
      location.reload(); // Full reload brings back auth screen
    });

    // Menu Navigation Tabs
    const homeTab    = document.getElementById('menu-home');
    const historyTab = document.getElementById('menu-history');
    const profileTab = document.getElementById('menu-profile');

    const hideAllViews = () => {
      ['view-doctor-home','view-therapist-home','view-history','view-profile'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
      });
      [homeTab, historyTab, profileTab].forEach(t => t && t.classList.remove('active'));
    };

    homeTab && homeTab.addEventListener('click', (e) => {
      e.preventDefault();
      hideAllViews();
      homeTab.classList.add('active');
      if (this.currentRole === 'doctor') {
        document.getElementById('view-doctor-home').style.display = 'block';
      } else {
        document.getElementById('view-therapist-home').style.display = 'block';
      }
    });

    historyTab && historyTab.addEventListener('click', (e) => {
      e.preventDefault();
      hideAllViews();
      historyTab.classList.add('active');
      document.getElementById('view-history').style.display = 'block';
      this.loadHistoryView();
    });

    profileTab && profileTab.addEventListener('click', (e) => {
      e.preventDefault();
      hideAllViews();
      profileTab.classList.add('active');
      document.getElementById('view-profile').style.display = 'block';
    });

    // --- Doctor Workspace Action Listeners ---
    const endCallBtn = document.getElementById('btn-end-consultation');
    if (endCallBtn) {
      endCallBtn.addEventListener('click', () => {
        this.closeDoctorWorkspace();
      });
    }

    const prescriptionForm = document.getElementById('prescription-form');
    if (prescriptionForm) {
      prescriptionForm.addEventListener('submit', (e) => {
        e.preventDefault();
        this.submitPrescription();
      });
    }

    // --- Therapist Workspace Lifecycle Action Listeners ---
    const acceptBookingBtn = document.getElementById('btn-accept-booking');
    if (acceptBookingBtn) {
      acceptBookingBtn.addEventListener('click', () => this.updateTherapistSessionStatus('Accepted'));
    }

    const startJourneyBtn = document.getElementById('btn-start-journey');
    if (startJourneyBtn) {
      startJourneyBtn.addEventListener('click', () => this.departWithLiveLocation());
    }

    const pingLocBtn = document.getElementById('btn-ping-location');
    if (pingLocBtn) {
      pingLocBtn.addEventListener('click', () => this.pingLiveLocation());
    }

    const markArrivedBtn = document.getElementById('btn-mark-arrived');
    if (markArrivedBtn) {
      markArrivedBtn.addEventListener('click', () => this.updateTherapistSessionStatus('Arrived'));
    }

    const verifyOtpBtn = document.getElementById('btn-verify-otp');
    if (verifyOtpBtn) {
      verifyOtpBtn.addEventListener('click', () => {
        const val = document.getElementById('dispatch-otp-input').value.trim();
        if (val.length !== 4) {
          this.showToast('Please enter a valid 4-digit OTP.', 'warning');
          return;
        }
        this.updateTherapistSessionStatus('In Progress', val);
      });
    }

    const startTreatmentBtn = document.getElementById('btn-start-treatment');
    if (startTreatmentBtn) {
      startTreatmentBtn.addEventListener('click', () => {
        startTreatmentBtn.style.display = 'none';
        document.getElementById('btn-complete-treatment').style.display = 'inline-block';
        this.startSessionTimer(this.activeBooking?.startedAt);
      });
    }

    const completeTreatmentBtn = document.getElementById('btn-complete-treatment');
    if (completeTreatmentBtn) {
      completeTreatmentBtn.addEventListener('click', () => {
        this.stopSessionTimer();
        // Shift control screen to Feedback Form
        document.getElementById('control-step-active').style.display = 'none';
        document.getElementById('control-step-feedback').style.display = 'block';
      });
    }

    const therapistFeedbackForm = document.getElementById('therapist-feedback-form');
    if (therapistFeedbackForm) {
      therapistFeedbackForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const fback = document.getElementById('dispatch-feedback').value.trim();
        this.updateTherapistSessionStatus('Completed', null, fback, this.selectedRating);
      });
    }

    const changePasswordForm = document.getElementById('change-password-form');
    if (changePasswordForm) {
      changePasswordForm.addEventListener('submit', (e) => {
        e.preventDefault();
        this.submitPasswordChange();
      });
    }
  },

  async submitPasswordChange() {
    const currentPassword = document.getElementById('cp-current').value;
    const newPassword = document.getElementById('cp-new').value;
    const confirmPassword = document.getElementById('cp-confirm').value;

    if (!currentPassword || !newPassword || !confirmPassword) {
      this.showToast('All fields are required.', 'warning');
      return;
    }
    if (newPassword.length < 6) {
      this.showToast('New password must be at least 6 characters.', 'warning');
      return;
    }
    if (newPassword !== confirmPassword) {
      this.showToast('New passwords do not match.', 'error');
      return;
    }

    try {
      const response = await fetch(`${window.API_BASE || '/api'}/provider/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: this.provider.email,
          role: this.currentRole,
          currentPassword,
          newPassword
        })
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Password update failed');

      this.showToast('Password updated successfully!', 'success');
      document.getElementById('change-password-form').reset();

    } catch (err) {
      console.error(err);
      this.showToast(err.message || 'Error updating password.', 'error');
    }
  },

  async loadBookings() {
    if (!this.provider) return;

    try {
      const response = await fetch(`${window.API_BASE || '/api'}/provider/bookings?providerId=${this.provider.id}&role=${this.currentRole}`);
      if (!response.ok) throw new Error('Could not pull listings');
      this.bookings = await response.json();

      if (this.currentRole === 'doctor') {
        this.renderDoctorBookings();
      } else {
        this.renderTherapistBookings();
      }
    } catch (err) {
      console.error(err);
      this.showToast('Failed to fetch bookings list.', 'error');
    }
  },

  renderDoctorBookings() {
    const list = document.getElementById('doctor-slots-container');
    if (!list) return;

    const filtered = this.bookings.filter(b => b.status !== 'Completed');

    if (filtered.length === 0) {
      list.innerHTML = `<div style="text-align:center; padding: 20px; color: var(--text-muted); font-size:13px;">No consultation bookings found for today.</div>`;
      return;
    }

    list.innerHTML = filtered.map(b => {
      const activeClass = this.activeBooking && this.activeBooking.id === b.id ? 'active' : '';
      return `
        <div class="slot-row ${activeClass}" onclick="ProviderApp.selectDoctorBooking(${b.id})">
          <div class="slot-info">
            <h5>${b.patientName}</h5>
            <p><i class="ri-calendar-line"></i> ${b.date} | ${b.timeSlot}</p>
            <span class="status-badge ${b.status.toLowerCase()}">${b.status}</span>
          </div>
          <div class="slot-meta">
            <span class="time-badge">Consultation</span>
          </div>
        </div>
      `;
    }).join('');
  },

  renderTherapistBookings() {
    const list = document.getElementById('therapist-slots-container');
    if (!list) return;

    const filtered = this.bookings.filter(b => b.status !== 'Completed');

    if (filtered.length === 0) {
      list.innerHTML = `<div style="text-align:center; padding: 20px; color: var(--text-muted); font-size:13px;">No home-visit bookings found for today.</div>`;
      return;
    }

    list.innerHTML = filtered.map(b => {
      const activeClass = this.activeBooking && this.activeBooking.id === b.id ? 'active' : '';
      return `
        <div class="slot-row ${activeClass}" onclick="ProviderApp.selectTherapistBooking(${b.id})">
          <div class="slot-info">
            <h5>${b.patientName}</h5>
            <p><i class="ri-map-pin-line"></i> ${b.date} | ${b.timeSlot}</p>
            <span class="status-badge ${b.status.toLowerCase()}">${b.status}</span>
          </div>
          <div class="slot-meta">
            <span class="time-badge" style="background-color: var(--secondary); color: var(--primary-dark); font-weight:800;">Home Visit</span>
          </div>
        </div>
      `;
    }).join('');
  },

  selectDoctorBooking(id) {
    const booking = this.bookings.find(b => Number(b.id) === Number(id));
    if (!booking) return;

    this.activeBooking = booking;
    this.renderDoctorBookings();

    document.getElementById('consultation-empty-state').style.display = 'none';
    document.getElementById('consultation-active-state').style.display = 'block';

    document.getElementById('active-call-patient-name').textContent = `Patient: ${booking.patientName}`;
    const metaEl = document.getElementById('active-call-patient-meta');
    if (metaEl) {
      metaEl.textContent = `${booking.date} at ${booking.timeSlot}${booking.patientPhone ? ' | Ph: ' + booking.patientPhone : ''} | Symptom: ${booking.symptom || 'General'}`;
    }

    // Populate Google Meet link input & status (auto-fill from booking or doctor's default clinic room)
    const meetInput = document.getElementById('doctor-meet-link-input');
    if (meetInput) meetInput.value = booking.meetLink || this.provider?.meetLink || '';
    const defaultCb = document.getElementById('doctor-save-default-meet-cb');
    if (defaultCb) defaultCb.checked = true;
    this.renderGoogleMeetStatus(booking);

    // Reset & restore multi-medicine prescription builder
    document.getElementById('presc-diagnosis').value = booking.diagnosis || '';
    document.getElementById('presc-dosage').value = booking.dosage || '';
    document.getElementById('presc-therapies-input').value = Array.isArray(booking.prescribedTherapies) ? booking.prescribedTherapies.join(', ') : '';
    document.getElementById('presc-product-select').value = '';
    const customMed = document.getElementById('presc-med-custom');
    if (customMed) customMed.value = '';

    this.prescribedMedicines = Array.isArray(booking.prescribedMedicines)
      ? booking.prescribedMedicines.map(m => ({ ...m }))
      : [];
    this.renderPrescribedMedicinesList();
  },

  selectTherapistBooking(id) {
    const booking = this.bookings.find(b => Number(b.id) === Number(id));
    if (!booking) return;

    this.activeBooking = booking;
    this.renderTherapistBookings();

    document.getElementById('dispatch-empty-state').style.display = 'none';
    document.getElementById('dispatch-active-state').style.display = 'block';

    document.getElementById('dispatch-patient-name').textContent = booking.patientName;
    document.getElementById('dispatch-therapy-type-label').textContent = `Therapy: ${booking.therapyType} | Slot: ${booking.date} at ${booking.timeSlot}`;
    document.getElementById('dispatch-address-text').textContent = booking.address || 'Address details missing.';
    const phoneDisp = document.getElementById('dispatch-patient-phone-display');
    if (phoneDisp) phoneDisp.textContent = booking.patientPhone || booking.patientEmail || 'See Patient Email';

    this.refreshDispatchPaymentPill(booking);
    this.updateDispatcherWorkflowUI(booking.status || 'Confirmed');
  },

  isCashCollectionPending(booking) {
    if (!booking) return false;
    const amt = Number(booking.amount || 0);
    if (amt <= 0) return false;
    const ps = String(booking.paymentStatus || '').toLowerCase();
    const pm = String(booking.paymentMethod || '').toLowerCase();
    if (ps.includes('collected') || ps.includes('paid') || ps.includes('free')) return false;
    return ps.includes('due') || ps.includes('cash') || ps.includes('visit') || pm.includes('cash') || pm.includes('visit');
  },

  refreshDispatchPaymentPill(booking) {
    const pill = document.getElementById('dispatch-payment-pill');
    if (!pill || !booking) return;
    const amt = Number(booking.amount || 0);
    if (this.isCashCollectionPending(booking)) {
      pill.style.background = 'rgba(245, 158, 11, 0.2)';
      pill.style.color = '#fbbf24';
      pill.innerHTML = `<i class="ri-hand-coin-line"></i> Collect Cash on Visit: ₹${amt}`;
    } else if (String(booking.paymentStatus || '').toLowerCase().includes('collected')) {
      pill.style.background = 'rgba(34, 197, 94, 0.2)';
      pill.style.color = '#4ade80';
      pill.innerHTML = `<i class="ri-checkbox-circle-fill"></i> Cash Collected: ₹${amt}`;
    } else {
      pill.style.background = 'rgba(34, 197, 94, 0.2)';
      pill.style.color = '#4ade80';
      pill.innerHTML = `<i class="ri-shield-check-fill"></i> ${booking.paymentStatus || 'Paid Online'} (₹${amt})`;
    }
  },

  async confirmVisitCashCollected() {
    if (!this.activeBooking) return;
    const btn = document.getElementById('btn-collect-visit-cash');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="ri-loader-4-line ri-spin"></i> Saving...';
    }
    try {
      const res = await fetch(`${window.API_BASE || '/api'}/provider/therapist/booking/${this.activeBooking.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cashCollected: true })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Unable to update cash collection');

      this.activeBooking = data.booking || { ...this.activeBooking, paymentStatus: 'Cash Collected' };
      this.refreshDispatchPaymentPill(this.activeBooking);
      this.updateDispatcherWorkflowUI(this.activeBooking.status || 'Arrived');
      this.loadBookings();
      this.showToast(`Cash ₹${this.activeBooking.amount || 0} confirmed! Now enter Patient 4-digit OTP to start therapy.`, 'success');
    } catch (err) {
      this.showToast(err.message || 'Failed to record cash payment.', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  },

  // --- GOOGLE MEET VIDEO CONSULTATION ENGINE ---
  openNewGoogleMeet() {
    window.open('https://meet.google.com/new', '_blank', 'noopener');
    this.showToast('Google Meet opened! Copy the URL (or share text) and paste it below, then click Save & Start Call.', 'info');
  },

  openSavedGoogleMeet() {
    const raw = (document.getElementById('doctor-meet-link-input')?.value || '').trim();
    const url = this.extractMeetUrl(raw) || this.extractMeetUrl(this.activeBooking?.meetLink) || this.extractMeetUrl(this.provider?.meetLink);
    if (!url) {
      this.showToast('No Google Meet URL saved yet. Click "Create Google Meet" first and paste the link below.', 'warning');
      return;
    }
    window.open(url, '_blank', 'noopener');
  },

  renderGoogleMeetStatus(booking, waNotification = null) {
    const row = document.getElementById('doctor-meet-status-row');
    if (!row) return;
    const link = booking?.meetLink || '';
    const waUrl = waNotification?.waUrl || booking?.whatsappNotifications?.meetJoinWaUrl || '';
    row.innerHTML = link
      ? `<span style="color:#4ade80;font-weight:700;"><i class="ri-checkbox-circle-fill"></i> Active Link:</span>
         <a href="${link}" target="_blank" rel="noopener noreferrer" style="color:#93c5fd;text-decoration:underline;word-break:break-all;">${link}</a>
         ${waUrl ? `<a href="${waUrl}" target="_blank" style="background:#16a34a;color:#fff;padding:5px 10px;border-radius:6px;font-weight:700;text-decoration:none;display:inline-flex;align-items:center;gap:4px;"><i class="ri-whatsapp-line"></i> Open WhatsApp Alert</a>` : ''}`
      : `<span style="color:#94a3b8;">No Google Meet link linked yet. Click "Create Google Meet", paste the URL above, and click Save &amp; Start Call.</span>`;
  },

  async startGoogleMeetSession() {
    if (!this.activeBooking) return;
    const rawLink = (document.getElementById('doctor-meet-link-input')?.value || '').trim();
    const meetLink = this.extractMeetUrl(rawLink);
    if (!meetLink) {
      this.showToast('Please paste a valid Google Meet link (e.g. https://meet.google.com/abc-defg-hij).', 'warning');
      return;
    }
    const meetInput = document.getElementById('doctor-meet-link-input');
    if (meetInput) meetInput.value = meetLink;
    const saveAsDefaultMeet = Boolean(document.getElementById('doctor-save-default-meet-cb')?.checked);

    try {
      const response = await fetch(`${window.API_BASE || '/api'}/provider/doctor/booking/${this.activeBooking.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'In-Call', meetLink, saveAsDefaultMeet })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not start Google Meet');

      this.activeBooking = data.booking || { ...this.activeBooking, status: 'In-Call', meetLink };
      if (saveAsDefaultMeet && this.provider) {
        this.provider.meetLink = meetLink;
        try { localStorage.setItem('vednidan_provider', JSON.stringify(this.provider)); } catch (e) {}
      }
      this.renderGoogleMeetStatus(this.activeBooking, data.whatsappNotification);
      this.loadBookings();
      this.showToast('Google Meet link saved! Patient can now join immediately.', 'success');
    } catch (e) {
      console.error(e);
      this.showToast(e.message || 'Could not save Google Meet link.', 'error');
    }
  },

  async sendPatientMeetReminderWa() {
    if (!this.activeBooking) return;
    const rawLink = (document.getElementById('doctor-meet-link-input')?.value || '').trim();
    const meetLink = this.extractMeetUrl(rawLink) || this.extractMeetUrl(this.activeBooking.meetLink) || this.extractMeetUrl(this.provider?.meetLink);
    const btn = document.getElementById('btn-send-patient-meet-wa');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="ri-loader-4-line ri-spin"></i> Preparing Alert...';
    }
    try {
      const res = await fetch(`${window.API_BASE || '/api'}/provider/doctor/booking/${this.activeBooking.id}/notify-meet`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetLink })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to prepare reminder');

      this.activeBooking = data.booking || this.activeBooking;
      this.renderGoogleMeetStatus(this.activeBooking, data.whatsappNotification);
      if (data.whatsappNotification?.waUrl) {
        window.open(data.whatsappNotification.waUrl, '_blank', 'noopener');
      }
      this.showToast(
        data.whatsappNotification?.dispatchedAuto
          ? 'Google Meet reminder sent automatically to patient WhatsApp!'
          : 'Opening WhatsApp with pre-filled Google Meet link & join reminder!',
        'success'
      );
    } catch (err) {
      this.showToast(err.message || 'Unable to send Meet reminder.', 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="ri-whatsapp-line"></i> Send Meet Alert to Patient';
      }
    }
  },

  closeDoctorWorkspace() {
    this.activeBooking = null;
    document.getElementById('consultation-active-state').style.display = 'none';
    document.getElementById('consultation-empty-state').style.display = 'flex';
  },

  // --- MULTI-MEDICINE PRESCRIPTION BUILDER ---
  onCatalogMedicineSelect(sel) {
    if (!sel || !sel.value) return;
    const selectedText = sel.options[sel.selectedIndex]?.text || '';
    const cleanName = selectedText.replace(/\s*\(₹[\d.]+\)\s*$/, '').trim();
    const customInput = document.getElementById('presc-med-custom');
    if (customInput) customInput.value = cleanName;
  },

  addPrescribedMedicine() {
    const sel = document.getElementById('presc-product-select');
    const customInp = document.getElementById('presc-med-custom');
    const dosageInp = document.getElementById('presc-med-dosage');
    const durationInp = document.getElementById('presc-med-duration');

    let name = (customInp?.value || '').trim();
    const selectedOpt = sel && sel.value ? sel.options[sel.selectedIndex]?.text : '';
    if (!name && selectedOpt) {
      name = selectedOpt.replace(/\s*\(₹[\d.]+\)\s*$/, '').trim();
    }
    if (!name) {
      this.showToast('Please select a catalog medicine or type a medicine name first.', 'warning');
      return;
    }

    this.prescribedMedicines.push({
      id: sel?.value || '',
      name,
      dosage: (dosageInp?.value || '').trim() || 'As directed by physician',
      duration: (durationInp?.value || '').trim() || '21 days'
    });

    if (sel) sel.value = '';
    if (customInp) customInp.value = '';
    if (dosageInp) dosageInp.value = '';
    if (durationInp) durationInp.value = '';
    this.renderPrescribedMedicinesList();
  },

  removePrescribedMedicine(index) {
    this.prescribedMedicines.splice(index, 1);
    this.renderPrescribedMedicinesList();
  },

  renderPrescribedMedicinesList() {
    const box = document.getElementById('presc-added-medicines-list');
    if (!box) return;
    if (!this.prescribedMedicines.length) {
      box.innerHTML = `<div style="font-size:12px;color:var(--text-muted);">No medicines added yet. Use "+ Add Medicine" above to add multiple items.</div>`;
      return;
    }
    box.innerHTML = this.prescribedMedicines.map((m, idx) => `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.3);padding:8px 12px;border-radius:8px;font-size:12.5px;">
        <div>
          <strong style="color:#4ade80;">${idx + 1}. ${m.name}</strong>
          <span style="color:#cbd5e1;"> &mdash; ${m.dosage}${m.duration ? ' (' + m.duration + ')' : ''}</span>
        </div>
        <button type="button" onclick="ProviderApp.removePrescribedMedicine(${idx})" style="background:none;border:none;color:#f87171;cursor:pointer;font-size:16px;" title="Remove">
          <i class="ri-delete-bin-line"></i>
        </button>
      </div>
    `).join('');
  },

  addTherapySuggestion(therapyName) {
    const inp = document.getElementById('presc-therapies-input');
    if (!inp) return;
    const existing = inp.value.split(',').map(s => s.trim()).filter(Boolean);
    if (!existing.some(e => e.toLowerCase() === therapyName.toLowerCase())) {
      existing.push(therapyName);
      inp.value = existing.join(', ');
    }
  },

  buildCurrentPrescriptionPayload() {
    const diagnosis = document.getElementById('presc-diagnosis').value.trim();
    const dosage = document.getElementById('presc-dosage').value.trim();
    const therapiesRaw = document.getElementById('presc-therapies-input')?.value || '';
    const prescribedTherapies = therapiesRaw.split(',').map(s => s.trim()).filter(Boolean);

    // If user typed something in custom/select medicine without clicking Add Medicine, auto-include it
    const pendingName = (document.getElementById('presc-med-custom')?.value || '').trim();
    const meds = [...this.prescribedMedicines];
    if (pendingName) {
      meds.push({
        id: document.getElementById('presc-product-select')?.value || '',
        name: pendingName,
        dosage: (document.getElementById('presc-med-dosage')?.value || '').trim() || 'As directed',
        duration: (document.getElementById('presc-med-duration')?.value || '').trim() || '21 days'
      });
    }

    const regLabel = this.provider?.registrationNumber || this.provider?.platformCertId || '';
    const medsText = meds.map((m, i) => `${i + 1}. ${m.name} - ${m.dosage} (${m.duration})`).join('\n');

    let fullPrescription = regLabel
      ? `Prescribed By: ${this.provider.name} (Reg./Cert. ID: ${regLabel})\n`
      : `Prescribed By: ${this.provider?.name || 'Ayurvedic Physician'}\n`;
    if (diagnosis) fullPrescription += `Diagnosis: ${diagnosis}\n`;
    if (medsText) fullPrescription += `Prescribed Medicines:\n${medsText}\n`;
    if (prescribedTherapies.length > 0) fullPrescription += `Recommended Therapies: ${prescribedTherapies.join(', ')}\n`;
    if (dosage) fullPrescription += `Instructions: ${dosage}`;

    return {
      diagnosis,
      dosage,
      prescribedMedicines: meds,
      prescribedTherapies,
      prescription: fullPrescription.trim()
    };
  },

  previewPrescriptionPdf() {
    if (!this.activeBooking) return;
    const payload = this.buildCurrentPrescriptionPayload();
    if (!payload.diagnosis && payload.prescribedMedicines.length === 0) {
      this.showToast('Enter diagnosis or add at least one medicine to preview PDF.', 'warning');
      return;
    }
    if (typeof VedNidanRxPdf !== 'undefined') {
      VedNidanRxPdf.download({
        ...this.activeBooking,
        doctorName: this.provider?.name || this.activeBooking.doctorName,
        doctorRegNo: this.provider?.registrationNumber || this.provider?.platformCertId || this.activeBooking.doctorRegNo,
        ...payload
      });
    }
  },

  async submitPrescription() {
    if (!this.activeBooking) return;
    const payload = this.buildCurrentPrescriptionPayload();
    if (!payload.diagnosis) {
      this.showToast('Please enter the Diagnosis / Dosha assessment.', 'warning');
      return;
    }

    try {
      const response = await fetch(`${window.API_BASE || '/api'}/provider/doctor/booking/${this.activeBooking.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'Completed',
          meetLink: (document.getElementById('doctor-meet-link-input')?.value || '').trim() || this.activeBooking.meetLink || '',
          ...payload
        })
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Prescription upload failed');

      this.showToast('Multi-medicine prescription saved & official VedNidan Rx PDF is now available to patient!', 'success');
      if (data.whatsappNotification?.waUrl) {
        const statusRow = document.getElementById('doctor-meet-status-row');
        if (statusRow) {
          window.open(data.whatsappNotification.waUrl, '_blank', 'noopener');
        }
      }

      this.prescribedMedicines = [];
      this.activeBooking = null;
      document.getElementById('consultation-active-state').style.display = 'none';
      document.getElementById('consultation-empty-state').style.display = 'flex';
      this.loadBookings();

    } catch (err) {
      console.error(err);
      this.showToast(err.message || 'Failed to save diagnostic details.', 'error');
    }
  },

  // --- THERAPIST DISPATCH TIMELINE WORKFLOW ---
  captureBrowserGpsLocation() {
    return new Promise((resolve) => {
      if (!navigator.geolocation) {
        resolve({ lat: null, lng: null, label: 'Therapist departed from clinic' });
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Number(pos.coords.latitude.toFixed(6));
          const lng = Number(pos.coords.longitude.toFixed(6));
          resolve({
            lat,
            lng,
            mapsUrl: `https://maps.google.com/?q=${lat},${lng}`,
            label: `Live GPS (${lat}, ${lng})`
          });
        },
        () => resolve({ lat: null, lng: null, label: 'Therapist departed (GPS unavailable on device)' }),
        { enableHighAccuracy: true, timeout: 4000, maximumAge: 10000 }
      );
    });
  },

  async departWithLiveLocation() {
    if (!this.activeBooking) return;
    this.showToast('Capturing departure location & alerting patient...', 'info');
    const liveLocation = await this.captureBrowserGpsLocation();
    await this.updateTherapistSessionStatus('En Route', null, null, null, liveLocation);
  },

  async pingLiveLocation() {
    if (!this.activeBooking) return;
    const liveLocation = await this.captureBrowserGpsLocation();
    try {
      const res = await fetch(`${window.API_BASE || '/api'}/provider/therapist/booking/${this.activeBooking.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationOnly: true, liveLocation })
      });
      if (res.ok) {
        const data = await res.json();
        this.activeBooking = data.booking || this.activeBooking;
        this.showToast(liveLocation.mapsUrl ? 'Live GPS location updated for patient & admin!' : 'Location ping recorded.', 'success');
      }
    } catch {
      this.showToast('Could not update GPS location.', 'error');
    }
  },

  updateDispatcherWorkflowUI(status) {
    const routeLine = document.getElementById('route-progress-line');
    const marker = document.getElementById('dispatcher-marker');
    const etaText = document.getElementById('dispatch-eta-text');

    const stepStart = document.getElementById('control-step-start');
    const stepDepart = document.getElementById('control-step-depart');
    const stepArrived = document.getElementById('control-step-arrived');
    const stepOtp = document.getElementById('control-step-otp');
    const stepActive = document.getElementById('control-step-active');
    const stepFeedback = document.getElementById('control-step-feedback');

    [stepStart, stepDepart, stepArrived, stepOtp, stepActive, stepFeedback].forEach(el => {
      if (el) el.style.display = 'none';
    });

    const badge = document.getElementById('dispatch-status-badge');
    badge.className = `status-indicator-badge ${status.toLowerCase().replace(' ', '')}`;
    badge.textContent = status;

    const lockedAddressEl = document.getElementById('dispatch-address-locked');
    const addressTextEl = document.getElementById('dispatch-address-text');
    const waRow = document.getElementById('dispatch-live-wa-row');

    if (status === 'Pending' || status === 'Confirmed') {
      if (stepStart) stepStart.style.display = 'block';
      routeLine.style.strokeDashoffset = '400';
      marker.setAttribute('transform', 'translate(30, 90)');
      etaText.textContent = 'New Booking Request — Accept to unlock patient address';

      if (lockedAddressEl) lockedAddressEl.style.display = 'block';
      if (addressTextEl) addressTextEl.style.display = 'none';
    }
    else if (status === 'Accepted') {
      if (stepDepart) stepDepart.style.display = 'block';
      routeLine.style.strokeDashoffset = '320';
      marker.setAttribute('transform', 'translate(90, 90)');
      etaText.textContent = 'Booking Accepted! Click Leave for Location when departing.';

      if (lockedAddressEl) lockedAddressEl.style.display = 'none';
      if (addressTextEl) {
        addressTextEl.style.display = 'block';
        addressTextEl.textContent = this.activeBooking.address || 'Address on file';
      }
    }
    else if (status === 'En Route') {
      if (stepArrived) stepArrived.style.display = 'block';
      routeLine.style.strokeDashoffset = '180';
      marker.setAttribute('transform', 'translate(210, 90)');
      etaText.textContent = 'En Route: Live location active | Travelling to patient home';

      if (lockedAddressEl) lockedAddressEl.style.display = 'none';
      if (addressTextEl) {
        addressTextEl.style.display = 'block';
        addressTextEl.textContent = this.activeBooking.address || 'Address on file';
      }
      if (waRow) {
        const waUrl = this.activeBooking?.whatsappNotifications?.latestPatientWaUrl || '';
        const mapsDest = this.activeBooking?.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(this.activeBooking.address)}` : '';
        waRow.innerHTML =
          (mapsDest ? `<a href="${mapsDest}" target="_blank" style="background:#0f172a;color:#fff;padding:6px 12px;border-radius:6px;font-size:12px;font-weight:700;text-decoration:none;"><i class="ri-map-pin-line"></i> Open Patient Address in Maps</a>` : '') +
          (waUrl ? `<a href="${waUrl}" target="_blank" style="background:#16a34a;color:#fff;padding:6px 12px;border-radius:6px;font-size:12px;font-weight:700;text-decoration:none;"><i class="ri-whatsapp-line"></i> Send Live Link on WhatsApp</a>` : '');
      }
    } 
    else if (status === 'Arrived') {
      if (stepOtp) stepOtp.style.display = 'block';
      routeLine.style.strokeDashoffset = '0';
      marker.setAttribute('transform', 'translate(340, 90)');

      const cashBox = document.getElementById('dispatch-cash-collect-box');
      const cashNote = document.getElementById('dispatch-cash-amount-note');
      const cashBtnLabel = document.getElementById('btn-collect-visit-cash-label');
      const verifyOtpBtn = document.getElementById('btn-verify-otp');
      const needsCash = this.isCashCollectionPending(this.activeBooking);

      if (cashBox) cashBox.style.display = needsCash ? 'block' : 'none';
      if (needsCash) {
        const amt = Number(this.activeBooking?.amount || 0);
        if (cashNote) cashNote.textContent = `This visit is Cash on Visit. Collect ₹${amt} cash from the patient first and confirm below before starting therapy.`;
        if (cashBtnLabel) cashBtnLabel.textContent = `Collect Cash ₹${amt} & Confirm Received`;
        if (verifyOtpBtn) {
          verifyOtpBtn.disabled = true;
          verifyOtpBtn.style.opacity = '0.5';
        }
        etaText.textContent = `Arrived! Collect Cash ₹${amt} first, then verify 4-digit OTP.`;
      } else {
        if (verifyOtpBtn) {
          verifyOtpBtn.disabled = false;
          verifyOtpBtn.style.opacity = '1';
        }
        etaText.textContent = 'Arrived at Patient Location! Enter 4-digit OTP to start timer.';
      }

      if (lockedAddressEl) lockedAddressEl.style.display = 'none';
      if (addressTextEl) {
        addressTextEl.style.display = 'block';
        addressTextEl.textContent = this.activeBooking.address || 'Address on file';
      }
    } 
    else if (status === 'In Progress') {
      if (stepActive) stepActive.style.display = 'block';
      routeLine.style.strokeDashoffset = '0';
      marker.setAttribute('transform', 'translate(340, 90)');
      etaText.textContent = 'Therapy Session In Progress — Timer Running';

      if (lockedAddressEl) lockedAddressEl.style.display = 'none';
      if (addressTextEl) {
        addressTextEl.style.display = 'block';
        addressTextEl.textContent = this.activeBooking.address || 'Address on file';
      }

      // Automatically start/resume live timer from server startedAt
      const startBtn = document.getElementById('btn-start-treatment');
      const completeBtn = document.getElementById('btn-complete-treatment');
      if (startBtn) startBtn.style.display = 'none';
      if (completeBtn) completeBtn.style.display = 'inline-block';
      this.startSessionTimer(this.activeBooking?.startedAt);
    }
  },

  async updateTherapistSessionStatus(status, otpCode = null, feedback = null, rating = null, liveLocation = null) {
    if (!this.activeBooking) return;

    try {
      const body = { status };
      if (otpCode) body.otpCode = otpCode;
      if (feedback) body.feedback = feedback;
      if (rating) body.rating = rating;
      if (liveLocation) body.liveLocation = liveLocation;

      const response = await fetch(`${window.API_BASE || '/api'}/provider/therapist/booking/${this.activeBooking.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Status sync failure');

      this.activeBooking = data.booking || { ...this.activeBooking, status };
      this.loadBookings();

      if (status === 'Completed') {
        this.showToast('Therapy completed & submitted! Patient has been notified to rate their session.', 'success');
        this.stopSessionTimer();
        this.activeBooking = null;
        document.getElementById('dispatch-active-state').style.display = 'none';
        document.getElementById('dispatch-empty-state').style.display = 'flex';
      } else {
        this.updateDispatcherWorkflowUI(status);
        const labels = {
          'Accepted': 'Booking accepted! Patient address unlocked & confirmation notified.',
          'En Route': 'Departure recorded! Live tracking shared with patient.',
          'Arrived': 'Arrival marked! Ask patient for their 4-digit OTP.',
          'In Progress': 'OTP verified! Therapy timer started.'
        };
        this.showToast(labels[status] || `Status updated to ${status}`, 'success');
      }

    } catch (err) {
      console.error(err);
      this.showToast(err.message || 'Step update failed.', 'error');
      
      if (status === 'In Progress') {
        const errorLabel = document.getElementById('otp-error-msg');
        if (errorLabel) errorLabel.style.display = 'block';
      }
    }
  },

  startSessionTimer(startedAtIso = null) {
    this.stopSessionTimer();
    const startedMs = startedAtIso ? new Date(startedAtIso).getTime() : Date.now();
    this.sessionSeconds = Number.isNaN(startedMs) ? 0 : Math.max(0, Math.floor((Date.now() - startedMs) / 1000));
    const clock = document.getElementById('session-timer-clock');
    const renderClock = () => {
      if (!clock) return;
      const hrs = String(Math.floor(this.sessionSeconds / 3600)).padStart(2, '0');
      const mins = String(Math.floor((this.sessionSeconds % 3600) / 60)).padStart(2, '0');
      const secs = String(this.sessionSeconds % 60).padStart(2, '0');
      clock.textContent = `${hrs}:${mins}:${secs}`;
    };
    renderClock();
    this.sessionInterval = setInterval(() => {
      this.sessionSeconds++;
      renderClock();
    }, 1000);
  },

  stopSessionTimer() {
    if (this.sessionInterval) {
      clearInterval(this.sessionInterval);
      this.sessionInterval = null;
    }
  },

  // --- RATINGS HANDLER ---
  setupTherapistRatingStars() {
    const starRow = document.getElementById('feedback-stars-row');
    if (!starRow) return;

    this.selectedRating = 5; // Default reset
    const stars = starRow.querySelectorAll('.star-btn');
    
    // Highlight all stars up to 5 by default
    stars.forEach(s => s.className = 'ri-star-fill star-btn active');

    stars.forEach(star => {
      star.addEventListener('click', (e) => {
        const val = parseInt(e.target.dataset.val);
        this.selectedRating = val;
        
        stars.forEach(s => {
          const sVal = parseInt(s.dataset.val);
          if (sVal <= val) {
            s.className = 'ri-star-fill star-btn active';
          } else {
            s.className = 'ri-star-line star-btn';
          }
        });
      });
    });
  },

  // --- HISTORICAL SESSIONS ARCHIVE VIEW ---
  async loadHistoryView() {
    const tbody = document.getElementById('history-table-body');
    if (!tbody) return;

    tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;"><i class="ri-loader-4-line ri-spin"></i> Loading archives...</td></tr>`;

    try {
      const response = await fetch(`${window.API_BASE || '/api'}/provider/bookings?providerId=${this.provider.id}&role=${this.currentRole}`);
      if (!response.ok) throw new Error('Data retrieve failed');
      const all = await response.json();

      const completed = all.filter(b => b.status === 'Completed');

      if (completed.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; color: var(--text-secondary);">No completed sessions or visits archived yet.</td></tr>`;
        return;
      }

      tbody.innerHTML = completed.map(b => {
        let details = '';
        if (this.currentRole === 'doctor') {
          details = b.prescription ? b.prescription.replace(/\n/g, '<br>') : 'Consultation notes missing.';
        } else {
          details = `<strong>Type:</strong> ${b.therapyType}<br><strong>Feedback:</strong> ${b.feedback || 'None'}<br><strong>Rating score:</strong> ${'★'.repeat(b.rating || 5)}`;
        }

        return `
          <tr>
            <td>#${b.id}</td>
            <td><strong>${b.patientName}</strong><br><span style="font-size:11px; color:var(--text-muted);">${b.patientEmail}</span></td>
            <td>${b.date}<br>${b.timeSlot}</td>
            <td><div style="font-size:12px; max-width:400px; color:var(--text-secondary);">${details}</div></td>
          </tr>
        `;
      }).join('');

    } catch (e) {
      console.error(e);
      tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; color:var(--danger);">Error loading archives.</td></tr>`;
    }
  },

  async loadProductSelectOptions() {
    const select = document.getElementById('presc-product-select');
    if (!select) return;

    try {
      const response = await fetch(`${window.API_BASE || '/api'}/products?limit=100`);
      if (!response.ok) throw new Error('Product catalog pull failed');
      const data = await response.json();

      // Keep it unique and reset
      select.innerHTML = '<option value="">-- Choose Remedy from Catalog --</option>';
      data.products.forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = `${p.name} (₹${p.price})`;
        select.appendChild(opt);
      });
    } catch (e) {
      console.error('Error populating prescription pad select:', e);
    }
  },

  // Toast alert launcher
  showToast(message, type = 'success') {
    const wrapper = document.getElementById('toast-wrapper');
    if (!wrapper) return;

    const t = document.createElement('div');
    t.className = `toast ${type}`;
    
    let icon = 'ri-checkbox-circle-line';
    if (type === 'error') icon = 'ri-error-warning-line';
    if (type === 'warning') icon = 'ri-alert-line';

    t.innerHTML = `<i class="${icon}"></i> <span>${message}</span>`;
    wrapper.appendChild(t);

    setTimeout(() => {
      t.style.animation = 'fadeOut 0.3s forwards';
      setTimeout(() => t.remove(), 300);
    }, 4000);
  },

  resetState() {
    this.provider = null;
    this.bookings = [];
    this.activeBooking = null;
    this.prescribedMedicines = [];
    this.stopSessionTimer();
  }
};
