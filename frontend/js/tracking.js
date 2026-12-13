// Order & Consultation/Therapy Session Tracking Module

const Tracking = {
  currentTab: 'remedies', // 'remedies' or 'sessions'

  init() {
    this.setupListeners();
    this.handleUrlDeepLink();
  },

  handleUrlDeepLink() {
    try {
      const params = new URLSearchParams(window.location.search);
      const trackBooking = params.get('trackBooking');
      const trackOrder = params.get('trackOrder');
      if (trackBooking) {
        if (typeof App !== 'undefined' && App.navigateTo) App.navigateTo('track-page');
        const sessionsTab = document.getElementById('track-sessions-tab');
        if (sessionsTab) sessionsTab.click();
        const inputField = document.getElementById('tracking-input-id');
        if (inputField) {
          inputField.value = trackBooking;
          setTimeout(() => this.trackSession(), 120);
        }
      } else if (trackOrder) {
        if (typeof App !== 'undefined' && App.navigateTo) App.navigateTo('track-page');
        const remTab = document.getElementById('track-remedies-tab');
        if (remTab) remTab.click();
        const inputField = document.getElementById('tracking-input-id');
        if (inputField) {
          inputField.value = trackOrder;
          setTimeout(() => this.trackOrder(), 120);
        }
      }
    } catch (e) {
      // ignore malformed URL params
    }
  },

  setupListeners() {
    const remediesTab = document.getElementById('track-remedies-tab');
    const sessionsTab = document.getElementById('track-sessions-tab');
    const inputField = document.getElementById('tracking-input-id');
    const searchBtn = document.getElementById('tracking-search-btn');

    const searchTitle = document.getElementById('track-search-title-label');
    const searchSubtitle = document.getElementById('track-search-subtitle-label');

    if (remediesTab && sessionsTab) {
      remediesTab.addEventListener('click', () => {
        this.currentTab = 'remedies';
        remediesTab.style.background = 'var(--primary)';
        remediesTab.style.color = 'white';
        remediesTab.style.borderColor = 'var(--primary)';
        sessionsTab.style.background = 'none';
        sessionsTab.style.color = 'var(--text-secondary)';
        sessionsTab.style.borderColor = 'var(--text-muted)';
        
        searchTitle.innerHTML = `<i class="ri-map-pin-line"></i> Track Your Order`;
        searchSubtitle.textContent = 'Enter your Order ID to check live status and shipping timeline.';
        inputField.placeholder = "Enter Order ID (e.g. 1780000000001)...";

        // Hide results cards
        document.getElementById('tracking-results-card').style.display = 'none';
        document.getElementById('tracking-session-results-card').style.display = 'none';
      });

      sessionsTab.addEventListener('click', () => {
        this.currentTab = 'sessions';
        sessionsTab.style.background = 'var(--primary)';
        sessionsTab.style.color = 'white';
        sessionsTab.style.borderColor = 'var(--primary)';
        remediesTab.style.background = 'none';
        remediesTab.style.color = 'var(--text-secondary)';
        remediesTab.style.borderColor = 'var(--text-muted)';

        searchTitle.innerHTML = `<i class="ri-calendar-todo-line"></i> Track Doctor / Therapy Session`;
        searchSubtitle.textContent = 'Enter your Booking ID (obtained after scheduling) to track consultation rooms or therapist home arrivals.';
        inputField.placeholder = "Enter Booking ID (e.g. 1780000000)...";

        document.getElementById('tracking-results-card').style.display = 'none';
        document.getElementById('tracking-session-results-card').style.display = 'none';
      });
    }

    if (searchBtn) {
      searchBtn.addEventListener('click', () => this.executeTracking());
    }

    if (inputField) {
      inputField.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') this.executeTracking();
      });
    }
  },

  executeTracking() {
    if (this.currentTab === 'remedies') {
      this.trackOrder();
    } else {
      this.trackSession();
    }
  },

  // 1. TRACK PHYSICAL ORDERS
  async trackOrder() {
    const inputField = document.getElementById('tracking-input-id');
    const searchBtn = document.getElementById('tracking-search-btn');
    if (!inputField || !searchBtn) return;

    const orderIdStr = inputField.value.trim();
    if (!orderIdStr) {
      showToast('Please enter an Order ID.', 'warning');
      return;
    }

    searchBtn.disabled = true;
    searchBtn.innerHTML = `<i class="ri-loader-4-line ri-spin"></i> Tracking...`;

    try {
      const response = await fetch((window.API_BASE || '/api') + '/admin/orders');
      if (!response.ok) throw new Error('Failed to retrieve order listings');
      
      const ordersList = await response.json();
      const targetId = parseInt(orderIdStr);
      const order = ordersList.find(o => o.id === targetId);

      if (!order) {
        showToast('No order found with the provided ID.', 'error');
        document.getElementById('tracking-results-card').style.display = 'none';
        return;
      }

      // Populate remedy UI
      document.getElementById('track-order-id-label').textContent = order.id;
      document.getElementById('track-order-date').textContent = new Date(order.orderedAt).toLocaleDateString('en-IN');
      
      const badge = document.getElementById('track-status-badge');
      badge.textContent = order.status;
      badge.className = `badge badge-${order.status.toLowerCase()}`;

      document.getElementById('track-shipping-name').innerHTML = `<strong>Name:</strong> ${order.customerName}`;
      document.getElementById('track-shipping-address').innerHTML = `<strong>Address:</strong> ${order.shippingAddress}, ${order.shippingCity}, ${order.shippingState} - ${order.shippingZip}`;
      document.getElementById('track-shipping-phone').innerHTML = `<strong>Phone:</strong> ${order.shippingPhone}`;

      const listContainer = document.getElementById('track-order-items-list');
      listContainer.innerHTML = order.items.map(item => `
        <li style="display:flex; justify-content:space-between; margin-bottom:6px; font-size:13px; color:var(--text-secondary);">
          <span>${item.name} <strong>(x${item.quantity})</strong></span>
          <span>₹${item.price * item.quantity}</span>
        </li>
      `).join('');

      document.getElementById('track-order-total-price').textContent = order.total;
      this.updateRemedyTimelineUI(order.status);

      document.getElementById('tracking-results-card').style.display = 'block';
      showToast('Order details retrieved!', 'success');

    } catch (err) {
      console.error(err);
      showToast('Error tracking order. Please try again.', 'error');
    } finally {
      searchBtn.disabled = false;
      searchBtn.innerHTML = 'Track Order';
    }
  },

  updateRemedyTimelineUI(status) {
    const lineFill = document.getElementById('track-progress-fill-line');
    const stepPlaced = document.getElementById('step-track-placed');
    const stepShipped = document.getElementById('step-track-shipped');
    const stepDelivered = document.getElementById('step-track-delivered');

    stepPlaced.classList.remove('active');
    stepShipped.classList.remove('active');
    stepDelivered.classList.remove('active');

    if (status === 'Pending') {
      lineFill.style.width = '0%';
      stepPlaced.classList.add('active');
    } else if (status === 'Shipped') {
      lineFill.style.width = '50%';
      stepPlaced.classList.add('active');
      stepShipped.classList.add('active');
    } else if (status === 'Delivered') {
      lineFill.style.width = '100%';
      stepPlaced.classList.add('active');
      stepShipped.classList.add('active');
      stepDelivered.classList.add('active');
    }
  },

  // 2. TRACK DOCTOR/THERAPIST SESSIONS
  async trackSession() {
    const inputField = document.getElementById('tracking-input-id');
    const searchBtn = document.getElementById('tracking-search-btn');
    if (!inputField || !searchBtn) return;

    const bookingIdStr = inputField.value.trim();
    if (!bookingIdStr) {
      showToast('Please enter a Booking ID.', 'warning');
      return;
    }

    searchBtn.disabled = true;
    searchBtn.innerHTML = `<i class="ri-loader-4-line ri-spin"></i> Loading...`;

    try {
      const targetId = parseInt(bookingIdStr);
      let foundBooking = null;
      let sessionType = ''; // 'doctor' or 'therapist'

      // Check Doctor Bookings list
      const docRes = await fetch(`${window.API_BASE || '/api'}/admin/bookings?t=${Date.now()}`);
      if (docRes.ok) {
        const docList = await docRes.json();
        foundBooking = docList.find(b => Number(b.id) === targetId);
        if (foundBooking) sessionType = 'doctor';
      }

      // If not doctor, check Therapist Bookings
      if (!foundBooking) {
        const therRes = await fetch(`${window.API_BASE || '/api'}/admin/therapist-bookings?t=${Date.now()}`);
        if (therRes.ok) {
          const therList = await therRes.json();
          foundBooking = therList.find(t => Number(t.id) === targetId);
          if (foundBooking) sessionType = 'therapist';
        }
      }

      if (!foundBooking) {
        showToast('No active Doctor or Therapist booking found with this ID.', 'error');
        document.getElementById('tracking-session-results-card').style.display = 'none';
        return;
      }

      // Populate base variables
      document.getElementById('track-session-id-label').textContent = foundBooking.id;
      document.getElementById('track-session-date').textContent = `${foundBooking.date} at ${foundBooking.timeSlot}`;
      
      const badge = document.getElementById('track-session-status-badge');
      badge.textContent = foundBooking.status;
      badge.className = `badge status-badge ${foundBooking.status.toLowerCase().replace(' ', '')}`;

      const docPanel = document.getElementById('track-doctor-consult-panel');
      const therPanel = document.getElementById('track-therapist-visit-panel');

      if (sessionType === 'doctor') {
        docPanel.style.display = 'block';
        therPanel.style.display = 'none';
        this.renderDoctorTracker(foundBooking);
      } else {
        docPanel.style.display = 'none';
        therPanel.style.display = 'block';
        this.renderTherapistTracker(foundBooking);
      }

      document.getElementById('tracking-session-results-card').style.display = 'block';
      showToast('Booking details retrieved!', 'success');

    } catch (err) {
      console.error(err);
      showToast('Error retrieving session booking details.', 'error');
    } finally {
      searchBtn.disabled = false;
      searchBtn.innerHTML = 'Track Status';
    }
  },

  renderDoctorTracker(booking) {
    document.getElementById('track-doc-name-label').textContent = booking.doctorName || 'Ayurvedic Consultant';

    const joinBtn = document.getElementById('btn-patient-join-call');
    const waitMsg = document.getElementById('patient-call-wait-message');
    const prescBox = document.getElementById('patient-prescription-box');
    const prescContent = document.getElementById('patient-prescription-content');
    const dlRxBtn = document.getElementById('btn-patient-download-rx-pdf');

    joinBtn.onclick = null;
    if (dlRxBtn) dlRxBtn.onclick = () => {
      if (typeof VedNidanRxPdf !== 'undefined') VedNidanRxPdf.download(booking);
    };

    const rawMeetUrl = String(booking.meetLink || '').trim();
    const meetUrl = rawMeetUrl
      ? (/^https?:\/\//i.test(rawMeetUrl) ? rawMeetUrl : `https://${rawMeetUrl}`)
      : '';

    if (booking.status === 'Completed') {
      joinBtn.disabled = true;
      joinBtn.style.animation = 'none';
      joinBtn.innerHTML = `<i class="ri-checkbox-circle-line"></i> Consultation Completed`;
      waitMsg.innerHTML = `<span style="color:var(--text-muted);"><i class="ri-checkbox-circle-line"></i> Consultation completed successfully.</span>`;

      if (booking.prescription || (booking.prescribedMedicines && booking.prescribedMedicines.length)) {
        prescBox.style.display = 'block';
        prescContent.innerHTML = (booking.prescription || '').replace(/\n/g, '<br>');
      } else {
        prescBox.style.display = 'none';
      }
      this.stopLiveRefresh();
      return;
    }

    if (booking.status === 'Cancelled') {
      joinBtn.disabled = true;
      joinBtn.style.animation = 'none';
      waitMsg.innerHTML = `<span style="color:#ef4444;"><i class="ri-close-circle-line"></i> This appointment was cancelled.</span>`;
      prescBox.style.display = 'none';
      this.stopLiveRefresh();
      return;
    }

    prescBox.style.display = 'none';
    if (meetUrl) {
      joinBtn.disabled = false;
      joinBtn.style.animation = 'pulse-gold 2.5s infinite';
      joinBtn.innerHTML = `<i class="ri-video-on-line"></i> Join Google Meet Consultation`;
      waitMsg.innerHTML = `
        <span style="color:var(--success); font-weight:700;">
          <span class="pulse-dot" style="background-color:var(--success);"></span>
          Google Meet Room Ready!
        </span>
        <div style="margin-top:6px;">
          <a href="${meetUrl}" target="_blank" rel="noopener noreferrer" style="color:#2563eb;font-weight:700;text-decoration:underline;word-break:break-all;">${meetUrl}</a>
        </div>
      `;
      joinBtn.onclick = () => {
        window.open(meetUrl, '_blank', 'noopener,noreferrer');
      };
    } else {
      joinBtn.disabled = true;
      joinBtn.style.animation = 'none';
      joinBtn.innerHTML = `<i class="ri-time-line"></i> Waiting for Doctor's Meet Link`;
      waitMsg.innerHTML = `<span><i class="ri-loader-4-line ri-spin"></i> Scheduled for ${booking.date} at ${booking.timeSlot}. Auto-checking every 5 seconds — Join button unlocks immediately when doctor shares the Meet link.</span>`;
    }

    this.startLiveRefresh(booking.id, 'doctor');
  },

  renderTherapistTracker(booking) {
    const thSnap = booking.therapistSnapshot || {};
    const thName = thSnap.name || booking.therapistName || 'Ayurvedic Therapist';
    const thCert = thSnap.registrationNumber || booking.therapistRegNo || thSnap.platformCertId || booking.therapistCertId || `VN-TH-${booking.therapistId || ''}`;
    const thPhone = thSnap.phone || '';
    const thExp = thSnap.experience || 'Certified Specialist';
    const thSpec = thSnap.specialty || 'Ayurvedic Therapy';
    const thAvatar = thSnap.avatar || 'assets/doctor_avatar.png';

    const profileCard = document.getElementById('track-therapist-profile-card');
    if (profileCard) {
      profileCard.style.display = 'block';
      profileCard.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:14px;">
            <img src="${thAvatar}" alt="${thName}" style="width:62px;height:62px;border-radius:50%;object-fit:cover;border:2.5px solid #0d9488;" onerror="this.src='assets/doctor_avatar.png'">
            <div style="font-size:13px;line-height:1.5;">
              <div style="font-size:16px;font-weight:800;color:#0f172a;">${thName}</div>
              <div style="color:#0d9488;font-weight:700;"><i class="ri-verified-badge-line"></i> Cert ID: ${thCert} &bull; ${thExp}</div>
              <div style="color:#475569;">${thSpec}</div>
              <div style="color:#334155;"><strong>Therapies:</strong> ${booking.therapyType || 'Panchakarma'}</div>
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${thPhone ? `<a href="tel:${thPhone}" style="background:#0f172a;color:#fff;padding:7px 12px;border-radius:8px;font-size:12px;font-weight:700;text-decoration:none;display:inline-flex;align-items:center;gap:5px;"><i class="ri-phone-fill"></i> Call ${thPhone}</a>` : ''}
            ${thPhone ? `<a href="https://wa.me/91${String(thPhone).replace(/\D/g, '').slice(-10)}" target="_blank" style="background:#16a34a;color:#fff;padding:7px 12px;border-radius:8px;font-size:12px;font-weight:700;text-decoration:none;display:inline-flex;align-items:center;gap:5px;"><i class="ri-whatsapp-line"></i> WhatsApp</a>` : ''}
          </div>
        </div>
      `;
    }

    const locCard = document.getElementById('track-therapist-location-card');
    if (locCard) {
      const loc = booking.liveLocation;
      if (booking.status === 'En Route' || (loc && (loc.mapsUrl || loc.label))) {
        locCard.style.display = 'block';
        const timeText = loc?.updatedAt ? new Date(loc.updatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : 'Just now';
        locCard.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
            <div style="font-size:13px;color:#1e3a8a;">
              <strong><i class="ri-navigation-fill" style="color:#2563eb;"></i> Therapist Live Tracking:</strong>
              <span>${loc?.label || 'Therapist is on the way to your address'}</span>
              <span style="font-size:11px;color:#64748b;display:block;">Last Location Update: ${timeText}</span>
            </div>
            ${loc?.mapsUrl ? `<a href="${loc.mapsUrl}" target="_blank" style="background:#2563eb;color:#fff;padding:8px 14px;border-radius:8px;font-size:12px;font-weight:700;text-decoration:none;display:inline-flex;align-items:center;gap:5px;"><i class="ri-map-pin-2-line"></i> Open Live Map Location</a>` : ''}
          </div>
        `;
      } else {
        locCard.style.display = 'none';
      }
    }

    document.getElementById('track-therapist-name-label').innerHTML = `<strong>Therapist:</strong> ${thName} (${thCert})`;
    document.getElementById('track-therapy-type-label').innerHTML = `<strong>Therapy Type:</strong> ${booking.therapyType}`;
    document.getElementById('track-visit-address-label').innerHTML = `<strong>Home Visit Address:</strong> ${booking.address || 'Address details missing.'}`;
    document.getElementById('track-session-otp-code').textContent = booking.otpCode || booking.otp_code || 'N/A';

    const desc = document.getElementById('track-session-status-desc');
    const fbackBox = document.getElementById('track-session-feedback-box');

    // Update steps timeline
    const lineFill = document.getElementById('track-session-progress-fill-line');
    const stepPending = document.getElementById('step-session-pending');
    const stepAccepted = document.getElementById('step-session-accepted');
    const stepEnRoute = document.getElementById('step-session-enroute');
    const stepArrived = document.getElementById('step-session-arrived');
    const stepProgress = document.getElementById('step-session-inprogress');
    const stepCompleted = document.getElementById('step-session-completed');

    [stepPending, stepAccepted, stepEnRoute, stepArrived, stepProgress, stepCompleted].forEach(s => s && s.classList.remove('active'));

    const status = booking.status || 'Confirmed';

    if (status === 'Pending' || status === 'Confirmed') {
      lineFill.style.width = '5%';
      stepPending?.classList.add('active');
      desc.textContent = "Your booking is confirmed and awaiting therapist acceptance. You'll receive a WhatsApp notification once accepted.";
      fbackBox.style.display = 'none';
    }
    else if (status === 'Accepted') {
      lineFill.style.width = '20%';
      stepPending?.classList.add('active');
      stepAccepted?.classList.add('active');
      desc.innerHTML = `✔ <strong>Therapist Accepted!</strong> ${thName} (${thCert}) has accepted your appointment for ${booking.date} at ${booking.timeSlot} and will depart shortly.`;
      fbackBox.style.display = 'none';
    }
    else if (status === 'En Route') {
      lineFill.style.width = '40%';
      stepPending?.classList.add('active');
      stepAccepted?.classList.add('active');
      stepEnRoute?.classList.add('active');
      desc.innerHTML = `🏍️ <strong>Therapist is En Route!</strong> ${thName} has left for your location. Use the Live Tracking card above & keep your OTP ready.`;
      fbackBox.style.display = 'none';
    } 
    else if (status === 'Arrived') {
      lineFill.style.width = '60%';
      stepPending?.classList.add('active');
      stepAccepted?.classList.add('active');
      stepEnRoute?.classList.add('active');
      stepArrived?.classList.add('active');
      desc.innerHTML = `🏡 <strong>Therapist has Arrived!</strong> Please share your 4-digit OTP Code: <strong>${booking.otpCode || booking.otp_code}</strong> to verify & start your session timer.`;
      fbackBox.style.display = 'none';
    } 
    else if (status === 'In Progress') {
      lineFill.style.width = '80%';
      stepPending?.classList.add('active');
      stepAccepted?.classList.add('active');
      stepEnRoute?.classList.add('active');
      stepArrived?.classList.add('active');
      stepProgress?.classList.add('active');
      const startedLabel = booking.startedAt ? ` (Started at ${new Date(booking.startedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })})` : '';
      desc.innerHTML = `💆 <strong>Therapy Session In Progress${startedLabel}!</strong> Timer is active. Relax and experience holistic Ayurvedic care.`;
      fbackBox.style.display = 'none';
    } 
    else if (status === 'Completed') {
      lineFill.style.width = '100%';
      stepPending?.classList.add('active');
      stepAccepted?.classList.add('active');
      stepEnRoute?.classList.add('active');
      stepArrived?.classList.add('active');
      stepProgress?.classList.add('active');
      stepCompleted?.classList.add('active');
      const durText = booking.durationMinutes ? ` (${booking.durationMinutes} mins)` : '';
      desc.innerHTML = `✅ <strong>Session Completed${durText}!</strong> Hope you feel rejuvenated. Please submit your therapy experience below.`;
      
      fbackBox.style.display = 'block';
      document.getElementById('track-session-feedback-notes').textContent = booking.feedback || 'Completed successfully.';
      document.getElementById('track-session-rating-val').textContent = `Therapist Score: ${'★'.repeat(booking.rating || 5)}`;

      const patientFeedbackBox = document.getElementById('patient-feedback-form-box');
      if (patientFeedbackBox) {
        patientFeedbackBox.style.display = 'block';
        this.trackedTherapistBooking = booking;
        if (booking.patientFeedback) {
          const txt = document.getElementById('patient-feedback-text-input');
          const btn = document.getElementById('btn-submit-patient-feedback');
          const msg = document.getElementById('patient-feedback-success-msg');
          if (txt) { txt.value = booking.patientFeedback; txt.disabled = true; }
          if (btn) btn.style.display = 'none';
          if (msg) { msg.style.display = 'block'; msg.textContent = `✓ Submitted (${booking.patientRating || 5}★): "${booking.patientFeedback}"`; }
        } else {
          this.currentPatientRating = 5;
          this.setupPatientRatingStars();
        }
      }

      this.stopLiveRefresh();
      return;
    }

    this.startLiveRefresh(booking.id, 'therapist');
  },

  trackedTherapistBooking: null,
  currentPatientRating: 5,

  setupPatientRatingStars() {
    const container = document.getElementById('patient-rating-stars-container');
    if (!container) return;
    const stars = container.querySelectorAll('.p-star');
    stars.forEach(star => {
      star.onclick = () => {
        const val = parseInt(star.getAttribute('data-rating')) || 5;
        this.currentPatientRating = val;
        stars.forEach(s => {
          const sVal = parseInt(s.getAttribute('data-rating')) || 5;
          if (sVal <= val) {
            s.className = 'ri-star-fill p-star';
            s.style.color = '#f59e0b';
          } else {
            s.className = 'ri-star-line p-star';
            s.style.color = '#cbd5e1';
          }
        });
      };
    });
  },

  async submitPatientFeedback() {
    if (!this.trackedTherapistBooking) return;
    const btn = document.getElementById('btn-submit-patient-feedback');
    const txt = document.getElementById('patient-feedback-text-input');
    const msg = document.getElementById('patient-feedback-success-msg');
    const feedbackVal = txt ? txt.value.trim() : '';

    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<i class="ri-loader-4-line ri-spin"></i> Submitting...`;
    }

    try {
      const res = await fetch((window.API_BASE || '/api') + '/therapist-booking/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId: this.trackedTherapistBooking.id,
          rating: this.currentPatientRating,
          feedback: feedbackVal
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Error submitting review');

      if (msg) msg.style.display = 'block';
      if (btn) btn.style.display = 'none';
      if (txt) txt.disabled = true;

      if (typeof showToast === 'function') {
        showToast('Thank you! Your feedback has been sent to the clinic.', 'success');
      }
    } catch (err) {
      console.error(err);
      if (typeof showToast === 'function') {
        showToast(err.message || 'Failed to submit review.', 'error');
      }
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `<i class="ri-send-plane-fill"></i> Retry Submit`;
      }
    }
  },

  // ── Live Polling for Doctor & Therapist Trackers ──────────────────────────
  _liveRefreshInterval: null,
  _lastTrackedBookingId: null,
  _lastTrackedSessionType: null,

  startLiveRefresh(bookingId, sessionType = 'therapist') {
    if (this._lastTrackedBookingId === bookingId && this._lastTrackedSessionType === sessionType && this._liveRefreshInterval) return;

    this.stopLiveRefresh();
    this._lastTrackedBookingId = bookingId;
    this._lastTrackedSessionType = sessionType;

    // Show live indicator
    const badge = document.getElementById('track-session-status-badge');
    if (badge) {
      const liveTag = document.createElement('span');
      liveTag.id = 'live-refresh-tag';
      liveTag.style.cssText = 'font-size:10px;background:#22c55e;color:white;padding:2px 6px;border-radius:20px;margin-left:8px;font-weight:700;';
      liveTag.innerHTML = '● LIVE';
      if (!document.getElementById('live-refresh-tag')) {
        badge.parentNode.appendChild(liveTag);
      }
    }

    this._liveRefreshInterval = setInterval(async () => {
      try {
        const endpoint = sessionType === 'doctor' ? '/admin/bookings' : '/admin/therapist-bookings';
        const res = await fetch(`${window.API_BASE || '/api'}${endpoint}?t=${Date.now()}`);
        if (!res.ok) return;
        const list = await res.json();
        const updated = list.find(item => Number(item.id) === Number(bookingId));
        if (!updated) return;

        const statusBadge = document.getElementById('track-session-status-badge');
        if (statusBadge) {
          statusBadge.textContent = updated.status;
          statusBadge.className = `badge status-badge ${(updated.status || '').toLowerCase().replace(' ', '')}`;
        }

        if (sessionType === 'doctor') {
          this.renderDoctorTracker(updated);
        } else {
          this.renderTherapistTracker(updated);
        }
      } catch (err) {
        console.warn('[Tracking] Live refresh error:', err);
      }
    }, 5000);
  },

  stopLiveRefresh() {
    if (this._liveRefreshInterval) {
      clearInterval(this._liveRefreshInterval);
      this._liveRefreshInterval = null;
    }
    const liveTag = document.getElementById('live-refresh-tag');
    if (liveTag) liveTag.remove();
  }
};

