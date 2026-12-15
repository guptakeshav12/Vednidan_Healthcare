// Online Doctor Consultation Booking Handler

const Booking = {
  selectedDoctorId: null,
  selectedDateString: null,
  selectedTimeSlot: null,
  appliedPromoCode: '',
  discountPercent: 0,
  
  doctors: [
    { id: 101, name: "Dr. Vasudev Shashtri", qualification: "BAMS, MD (Ayurveda), Ph.D (Dravyaguna)", registrationNumber: "", platformCertId: "VN-DOC-101", specialty: "Nadi Pariksha & Pulse Diagnosis", fee: 499, rating: 4.9, experience: "22 yrs exp", avatar: "assets/doctor_avatar.png" },
    { id: 102, name: "Dr. Ananya Mishra", qualification: "BAMS, Fellowship in Ayurvedic Dermatology", registrationNumber: "", platformCertId: "VN-DOC-102", specialty: "Ayurvedic Skincare & Hair Expert", fee: 499, rating: 4.8, experience: "14 yrs exp", avatar: "assets/doctor_avatar.png" },
    { id: 103, name: "Dr. Raghavan Nair", qualification: "BAMS, PG Diploma in Panchakarma", registrationNumber: "", platformCertId: "VN-DOC-103", specialty: "Panchakarma & Pain Specialist", fee: 499, rating: 4.9, experience: "18 yrs exp", avatar: "assets/doctor_avatar.png" }
  ],

  escapeHtml(str) {
    return String(str === undefined || str === null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  getDoctorFee(doc) {
    if (!doc) return 499;
    const raw = doc.fee;
    if (raw === undefined || raw === null || raw === '' || Number.isNaN(Number(raw))) return 499;
    return Math.max(0, Math.round(Number(raw)));
  },

  getPayableFee(doc) {
    const base = this.getDoctorFee(doc);
    const disc = this.discountPercent > 0 ? Math.round((base * this.discountPercent) / 100) : 0;
    return { base, discountAmount: disc, payable: Math.max(0, base - disc) };
  },

  async applyPromoCode(forcedCode = null) {
    const inp = document.getElementById('booking-promo-input');
    const raw = forcedCode !== null ? forcedCode : (inp?.value || '');
    const code = String(raw).trim().toUpperCase();
    if (inp && forcedCode !== null) inp.value = code;

    if (!code) {
      this.appliedPromoCode = '';
      this.discountPercent = 0;
      this.updateConfirmButtonLabel();
      this.updateBookingSummary();
      return;
    }

    try {
      const res = await fetch(`${window.API_BASE || '/api'}/admin/promotions/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, scope: 'doctor' })
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.promo) {
        this.appliedPromoCode = '';
        this.discountPercent = 0;
        if (typeof showToast === 'function') showToast(data.message || 'Invalid doctor promo code', 'warning');
      } else {
        this.appliedPromoCode = data.promo.promoCode;
        this.discountPercent = Number(data.promo.discountPercent) || 0;
        if (typeof showToast === 'function') showToast(`Promo ${this.appliedPromoCode} applied (${this.discountPercent}% OFF)!`, 'success');
      }
    } catch {
      if (typeof showToast === 'function') showToast('Unable to verify promo code right now.', 'error');
    }
    this.updateConfirmButtonLabel();
    this.updateBookingSummary();
  },

  async init() {
    await this.fetchDoctors();
    this.renderCalendarDays();
    this.setupListeners();
  },

  async fetchDoctors() {
    try {
      const response = await fetch(`${window.API_BASE || '/api'}/booking/doctors?t=${Date.now()}`);
      if (response.ok) {
        const data = await response.json();
        if (data.doctors && data.doctors.length > 0) {
          this.doctors = data.doctors.map(d => ({
            ...d,
            fee: this.getDoctorFee(d),
            registrationNumber: d.registrationNumber || '',
            platformCertId: d.platformCertId || `VN-DOC-${d.id}`,
            qualification: d.qualification || 'BAMS, Ayurvedic Physician',
            avatar: d.avatar || 'assets/doctor_avatar.png',
            experience: d.experience ? (d.experience.includes('exp') || d.experience.includes('years') ? d.experience : `${d.experience} exp`) : '10 yrs exp'
          }));
        }
      }
    } catch (e) {
      console.warn('Could not fetch dynamic doctors, using default list:', e);
    }
    this.renderDoctors();
    this.renderHomepageDoctors();
    this.updateDoctorTabLabel();
  },

  updateDoctorTabLabel() {
    const tabBtn = document.getElementById('tab-btn-doctor');
    if (!tabBtn || !this.doctors.length) return;
    const fees = this.doctors.map(d => this.getDoctorFee(d));
    const minFee = Math.min(...fees);
    tabBtn.innerHTML = `<i class="ri-nurse-line" style="font-size: 18px;"></i> Book Doctor (From ₹${minFee})`;
  },

  renderHomepageDoctors() {
    const grid = document.getElementById('homepage-doctors-grid');
    if (!grid || !this.doctors.length) return;

    const showcaseDocs = this.doctors.slice(0, 6);
    grid.innerHTML = showcaseDocs.map(doc => {
      const fee = this.getDoctorFee(doc);
      const regText = doc.registrationNumber
        ? `Reg: ${this.escapeHtml(doc.registrationNumber)}`
        : `Cert ID: ${this.escapeHtml(doc.platformCertId || `VN-DOC-${doc.id}`)}`;
      return `
        <div class="doctor-card-home" style="background: white; border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px; box-shadow: 0 4px 12px rgba(0,0,0,0.03); display: flex; flex-direction: column; transition: transform 0.2s, box-shadow 0.2s;">
          <div style="display: flex; gap: 14px; align-items: center; margin-bottom: 12px;">
            <img src="${this.escapeHtml(doc.avatar)}" alt="${this.escapeHtml(doc.name)}" style="width: 60px; height: 60px; border-radius: 50%; object-fit: cover; border: 2px solid #27ae60;" onerror="this.src='assets/doctor_avatar.png'">
            <div>
              <h4 style="margin: 0; font-size: 16px; color: var(--primary-dark); font-weight: 700;">${this.escapeHtml(doc.name)}</h4>
              <div style="font-size: 11.5px; color: #15803d; font-weight: 600; margin-top: 2px;">${this.escapeHtml(doc.qualification || 'BAMS, Ayurveda')}</div>
              <div style="font-size: 12px; color: #27ae60; font-weight: 600; margin-top: 2px;">${this.escapeHtml(doc.specialty)}</div>
              <div style="font-size: 11px; color: #64748b; margin-top: 3px;"><i class="ri-briefcase-line"></i> ${this.escapeHtml(doc.experience)} &bull; <i class="ri-star-fill" style="color: #f59e0b;"></i> ${doc.rating}</div>
            </div>
          </div>
          <div style="margin-bottom: 14px; flex-grow: 1;">
            <span class="doctor-reg-badge"><i class="ri-verified-badge-line"></i> ${regText}</span>
          </div>
          <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid #f1f5f9; padding-top: 12px;">
            <div>
              <span style="font-size: 10px; color: #64748b; display: block;">Consultation Fee</span>
              <strong style="color: var(--primary-dark); font-size: 16px;">₹${fee}</strong>
            </div>
            <button type="button" class="btn-primary" onclick="switchUnifiedBookingTab('doctor'); if (window.Booking && Booking.selectDoctorById) Booking.selectDoctorById(${Number(doc.id)});" style="padding: 8px 16px; font-size: 12px; border-radius: 6px;">
              <i class="ri-calendar-check-line"></i> Book Slot
            </button>
          </div>
        </div>
      `;
    }).join('');
  },

  setupListeners() {
    const doctorList = document.getElementById('doctor-booking-list');
    if (doctorList) {
      doctorList.addEventListener('click', (e) => {
        const row = e.target.closest('.doctor-booking-row');
        if (!row) return;

        document.querySelectorAll('.doctor-booking-row').forEach(r => r.classList.remove('active'));
        row.classList.add('active');

        const radio = row.querySelector('.doctor-select-radio');
        if (radio) radio.checked = true;

        this.selectedDoctorId = parseInt(row.dataset.id);
        this.selectedTimeSlot = null;

        const step2 = document.getElementById('booking-datetime-section');
        if (step2) {
          step2.style.opacity = '1';
          step2.style.pointerEvents = 'auto';
        }

        this.updateConfirmButtonLabel();
        this.updateBookingSummary();

        if (this.selectedDateString) {
          this.fetchSlots();
        }
      });
    }

    const calendarRow = document.getElementById('calendar-days-row');
    if (calendarRow) {
      calendarRow.addEventListener('click', (e) => {
        const card = e.target.closest('.calendar-date-card');
        if (!card) return;

        document.querySelectorAll('.calendar-date-card').forEach(c => c.classList.remove('active'));
        card.classList.add('active');

        this.selectedDateString = card.dataset.date;
        this.selectedTimeSlot = null;

        this.fetchSlots();
      });
    }

    const slotsGrid = document.getElementById('booking-slots-grid');
    if (slotsGrid) {
      slotsGrid.addEventListener('click', (e) => {
        const chip = e.target.closest('.time-slot-chip.available');
        if (!chip) return;

        document.querySelectorAll('.time-slot-chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');

        this.selectedTimeSlot = chip.dataset.time;

        const step3 = document.getElementById('booking-patient-section');
        if (step3) {
          step3.style.opacity = '1';
          step3.style.pointerEvents = 'auto';
        }

        this.updateConfirmButtonLabel();
        this.updateBookingSummary();
      });
    }

    const bookingForm = document.getElementById('booking-details-form');
    if (bookingForm) {
      bookingForm.addEventListener('submit', (e) => {
        e.preventDefault();
        this.submitBooking();
      });
    }
  },

  updateConfirmButtonLabel() {
    const confirmBtn = document.getElementById('confirm-booking-btn');
    if (!confirmBtn) return;
    const doc = this.doctors.find(d => d.id === this.selectedDoctorId);
    if (!doc) {
      confirmBtn.innerHTML = `Confirm Appointment &amp; Generate Slot Receipt`;
      return;
    }
    const { payable } = this.getPayableFee(doc);
    confirmBtn.innerHTML = payable <= 0
      ? `<i class="ri-calendar-check-line"></i> Confirm Free Appointment`
      : `<i class="ri-qr-code-line"></i> Pay ₹${payable} &amp; Confirm Appointment`;
  },

  selectDoctorById(doctorId) {
    const id = parseInt(doctorId);
    this.selectedDoctorId = id;
    this.selectedTimeSlot = null;

    document.querySelectorAll('.doctor-booking-row').forEach(row => {
      if (parseInt(row.dataset.id) === id) {
        row.classList.add('active');
        const radio = row.querySelector('.doctor-select-radio');
        if (radio) radio.checked = true;
      } else {
        row.classList.remove('active');
      }
    });

    const step2 = document.getElementById('booking-datetime-section');
    if (step2) {
      step2.style.opacity = '1';
      step2.style.pointerEvents = 'auto';
    }

    if (!this.selectedDateString) {
      const firstDateCard = document.querySelector('.calendar-date-card');
      if (firstDateCard) {
        firstDateCard.click();
      }
    } else {
      this.fetchSlots();
    }

    this.updateConfirmButtonLabel();
    this.updateBookingSummary();
  },

  renderDoctors() {
    const list = document.getElementById('doctor-booking-list');
    if (!list) return;

    list.innerHTML = this.doctors.map(doc => {
      const fee = this.getDoctorFee(doc);
      const regText = doc.registrationNumber
        ? `Reg. / License No: ${this.escapeHtml(doc.registrationNumber)}`
        : `Certified ID: ${this.escapeHtml(doc.platformCertId || `VN-DOC-${doc.id}`)}`;
      const isActive = this.selectedDoctorId === doc.id;
      return `
      <div class="doctor-booking-row ${isActive ? 'active' : ''}" data-id="${doc.id}">
        <img class="doctor-booking-avatar" src="${this.escapeHtml(doc.avatar)}" alt="${this.escapeHtml(doc.name)}" onerror="this.src='https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&q=80&w=100'">
        <div class="doctor-booking-info">
          <div class="doctor-booking-header-row">
            <div class="doctor-booking-name">${this.escapeHtml(doc.name)}</div>
            <span class="doctor-fee-pill">₹${fee} Consultation</span>
          </div>
          <div class="doctor-qual-line">${this.escapeHtml(doc.qualification || 'BAMS, Ayurveda')}</div>
          <div class="doctor-reg-badge"><i class="ri-shield-check-line"></i> ${regText}</div>
          <div class="doctor-booking-specialty">${this.escapeHtml(doc.specialty)}</div>
          <div class="doctor-booking-meta">
            <span><i class="ri-star-fill" style="color: var(--secondary);"></i> ${doc.rating}</span>
            <span><i class="ri-briefcase-line"></i> ${this.escapeHtml(doc.experience)}</span>
          </div>
        </div>
        <input type="radio" name="selected_doctor" class="doctor-select-radio" value="${doc.id}" ${isActive ? 'checked' : ''}>
      </div>
    `;
    }).join('');
  },

  renderCalendarDays() {
    const daysRow = document.getElementById('calendar-days-row');
    if (!daysRow) return;

    const days = [];
    const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    for (let i = 0; i < 7; i++) {
      const date = new Date();
      date.setDate(date.getDate() + i);

      const dayName = weekdays[date.getDay()];
      const dayNum = date.getDate();
      const monthName = months[date.getMonth()];
      const dateStr = `${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, '0')}-${dayNum.toString().padStart(2, '0')}`;

      days.push({ dayName, dayNum, monthName, dateStr });
    }

    daysRow.innerHTML = days.map(d => `
      <div class="calendar-date-card" data-date="${d.dateStr}">
        <span class="date-day-name">${d.dayName}</span>
        <span class="date-day-num">${d.dayNum}</span>
        <span class="date-month-name">${d.monthName}</span>
      </div>
    `).join('');
  },

  async fetchSlots() {
    if (!this.selectedDoctorId || !this.selectedDateString) return;

    const slotsGrid = document.getElementById('booking-slots-grid');
    if (slotsGrid) {
      slotsGrid.innerHTML = `
        <div style="grid-column: 1/-1; text-align: center; color: var(--text-secondary); padding: 20px;">
          <i class="ri-loader-4-line ri-spin" style="font-size: 24px;"></i>
          <p style="margin-top: 6px;">Checking slot availability...</p>
        </div>
      `;
    }

    try {
      const response = await fetch(`${window.API_BASE || '/api'}/booking/slots?doctorId=${this.selectedDoctorId}&date=${this.selectedDateString}`);
      if (!response.ok) throw new Error('Failed to retrieve slots');
      const data = await response.json();

      this.renderSlots(data.slots);
    } catch (e) {
      console.error(e);
      if (slotsGrid) {
        slotsGrid.innerHTML = `<div style="grid-column: 1/-1; text-align: center; color: var(--danger); font-size: 13px;">Error checking slots. Please check network.</div>`;
      }
    }
  },

  renderSlots(slots) {
    const slotsGrid = document.getElementById('booking-slots-grid');
    if (!slotsGrid) return;

    if (!slots || slots.length === 0) {
      slotsGrid.innerHTML = `<div style="grid-column: 1/-1; text-align: center; color: var(--text-muted); font-size: 13px;">No slots found on this date.</div>`;
      return;
    }

    slotsGrid.innerHTML = slots.map(slot => {
      const statusClass = slot.isAvailable ? 'available' : 'booked';
      return `
        <div class="time-slot-chip ${statusClass}" data-time="${this.escapeHtml(slot.time)}">
          ${this.escapeHtml(slot.time)}
        </div>
      `;
    }).join('');
  },

  updateBookingSummary() {
    const summaryBox = document.getElementById('booking-summary-box');
    if (!summaryBox) return;

    if (!this.selectedDoctorId || !this.selectedDateString || !this.selectedTimeSlot) {
      summaryBox.style.display = 'none';
      return;
    }

    const doctor = this.doctors.find(d => d.id === this.selectedDoctorId);
    if (!doctor) return;
    const { base, discountAmount, payable } = this.getPayableFee(doctor);
    const regDisplay = doctor.registrationNumber
      ? this.escapeHtml(doctor.registrationNumber)
      : this.escapeHtml(doctor.platformCertId || `VN-DOC-${doctor.id}`);

    const d = new Date(this.selectedDateString + 'T12:00:00');
    const dateFormatted = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

    summaryBox.style.display = 'block';
    summaryBox.innerHTML = `
      <div class="booking-summary-row">
        <span class="booking-summary-label">Doctor Reference:</span>
        <span>${this.escapeHtml(doctor.name)} (${this.escapeHtml(doctor.specialty)})</span>
      </div>
      <div class="booking-summary-row">
        <span class="booking-summary-label">Reg. / License No:</span>
        <span><strong>${regDisplay}</strong></span>
      </div>
      <div class="booking-summary-row">
        <span class="booking-summary-label">Consultation Slot:</span>
        <span>${dateFormatted} at <strong>${this.escapeHtml(this.selectedTimeSlot)}</strong></span>
      </div>
      <div class="booking-summary-row">
        <span class="booking-summary-label">Video Consultation:</span>
        <span>Google Meet (WhatsApp &amp; Tracker Alert)</span>
      </div>
      ${discountAmount > 0 ? `
      <div class="booking-summary-row">
        <span class="booking-summary-label">Promo (${this.escapeHtml(this.appliedPromoCode)}):</span>
        <span style="color:#16a34a;font-weight:700;">-₹${discountAmount} (from ₹${base})</span>
      </div>` : ''}
      <div class="booking-summary-row">
        <span class="booking-summary-label">Fee Amount:</span>
        <span style="font-weight: 800; color: var(--primary-dark);">₹${payable} (Google Meet Online Session)</span>
      </div>
    `;
  },

  submitBooking() {
    const patientName = document.getElementById('booking-patient-name').value.trim();
    const patientEmail = document.getElementById('booking-patient-email').value.trim();
    const patientPhone = (document.getElementById('booking-patient-phone')?.value || '').trim();
    const symptom = document.getElementById('booking-patient-symptoms').value.trim();

    if (!this.selectedDoctorId) {
      showToast('Please select an Ayurvedic Doctor first.', 'warning');
      return;
    }
    if (!this.selectedDateString) {
      showToast('Please choose a consultation date.', 'warning');
      return;
    }
    if (!this.selectedTimeSlot) {
      showToast('Please select an available time slot.', 'warning');
      return;
    }
    if (!patientName || patientName.length < 2) {
      showToast('Please enter the patient full name.', 'warning');
      document.getElementById('booking-patient-name')?.focus();
      return;
    }
    if (!patientEmail || !patientEmail.includes('@')) {
      showToast('Please enter a valid patient email address.', 'warning');
      document.getElementById('booking-patient-email')?.focus();
      return;
    }

    const doc = this.doctors.find(d => d.id === this.selectedDoctorId) || { name: 'Ayurvedic Specialist', specialty: 'General', fee: 499 };
    const { payable: docFee } = this.getPayableFee(doc);
    const dateObj = new Date(this.selectedDateString + 'T12:00:00');
    const dateFormatted = dateObj.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

    // Persist pending booking snapshot so returning from external PhonePe/GPay/Razorpay redirect auto-confirms cleanly
    try {
      localStorage.setItem('vednidan_pending_payment', JSON.stringify({
        type: 'doctor',
        createdAt: Date.now(),
        payload: {
          doctorId: this.selectedDoctorId,
          date: this.selectedDateString,
          timeSlot: this.selectedTimeSlot,
          patientName,
          patientEmail,
          patientPhone,
          symptom,
          promoCode: this.appliedPromoCode || '',
          amount: docFee
        },
        display: { doc, docFee, dateFormatted, patientName, patientEmail, patientPhone }
      }));
    } catch (e) {}

    if (typeof BookingPaymentModal !== 'undefined') {
      BookingPaymentModal.open({
        mode: 'doctor',
        title: 'Doctor Consultation Fee',
        specialistName: `${doc.name} (${doc.specialty})`,
        slotText: `${dateFormatted} at ${this.selectedTimeSlot}`,
        amount: docFee,
        patientName,
        patientEmail,
        patientPhone,
        onConfirmed: async (paymentInfo) => {
          await this.executeBookingWithPayment(paymentInfo, patientName, patientEmail, patientPhone, symptom, doc, docFee, dateFormatted);
        }
      });
    } else {
      this.executeBookingWithPayment({ paymentMethod: 'UPI QR', paymentStatus: 'Paid', amount: docFee }, patientName, patientEmail, patientPhone, symptom, doc, docFee, dateFormatted)
        .catch(err => showToast(err.message || 'Error scheduling booking', 'error'));
    }
  },

  async executeBookingWithPayment(paymentInfo, patientName, patientEmail, patientPhone, symptom, doc, docFee, dateFormatted) {
    const confirmBtn = document.getElementById('confirm-booking-btn');
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.innerHTML = `<i class="ri-loader-4-line ri-spin"></i> Securing your slot...`;
    }

    try {
      const response = await fetch((window.API_BASE || '/api') + '/booking/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          doctorId: this.selectedDoctorId,
          date: this.selectedDateString,
          timeSlot: this.selectedTimeSlot,
          patientName,
          patientEmail,
          patientPhone,
          symptom,
          promoCode: this.appliedPromoCode || '',
          amount: paymentInfo.amount !== undefined ? paymentInfo.amount : docFee,
          paymentMethod: paymentInfo.paymentMethod || 'UPI Direct',
          paymentStatus: paymentInfo.paymentStatus || 'Paid',
          paymentId: paymentInfo.paymentId || ('UPI-DOC-' + Date.now())
        })
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Booking submission failed');

      const finalAmount = data.booking?.amount !== undefined ? data.booking.amount : docFee;
      const payMethodLabel = data.booking?.paymentMethod || paymentInfo.paymentMethod || 'UPI QR';
      const payStatusLabel = data.booking?.paymentStatus || paymentInfo.paymentStatus || 'Paid';
      const meetLink = data.booking?.meetLink || '';
      const waNotifs = data.booking?.whatsappNotifications || {};
      const checkoutSuccessOverlay = document.getElementById('checkout-success-overlay');
      const successTitle = checkoutSuccessOverlay?.querySelector('.success-title');
      const summaryText = document.getElementById('success-invoice-summary');

      if (successTitle) successTitle.textContent = "Consultation Booked! ✔";
      if (summaryText) {
        const regDisplay = doc.registrationNumber || doc.platformCertId || `VN-DOC-${doc.id}`;
        const expDisplay = doc.experience || 'Certified Specialist';
        const autoWaBadge = (waNotifs.patientDispatched || waNotifs.doctorDispatched)
          ? `<div style="margin-top:8px;font-size:12px;color:#15803d;font-weight:700;"><i class="ri-whatsapp-fill"></i> WhatsApp Confirmation &amp; Google Meet link dispatched automatically!</div>`
          : '';
        summaryText.innerHTML = `
          Your consultation with <strong>${this.escapeHtml(doc.name)}</strong> (${this.escapeHtml(expDisplay)} &bull; Reg: ${this.escapeHtml(regDisplay)}) is confirmed:
          <div class="booking-success-details" style="background:#f0fdf4; border:1px solid #86efac; border-radius:8px; padding:16px; margin:15px 0; text-align:left;">
            <div style="margin-bottom:6px;"><i class="ri-calendar-event-line" style="color:#16a34a;"></i> <strong>Date:</strong> ${dateFormatted}</div>
            <div style="margin-bottom:6px;"><i class="ri-time-line" style="color:#16a34a;"></i> <strong>Time:</strong> ${this.escapeHtml(this.selectedTimeSlot)} (Google Meet Video Call)</div>
            <div style="margin-bottom:6px;"><i class="ri-user-line" style="color:#16a34a;"></i> <strong>Patient:</strong> ${this.escapeHtml(patientName)} (${this.escapeHtml(patientPhone || patientEmail)})</div>
            <div style="margin-bottom:6px;"><i class="ri-shield-check-line" style="color:#16a34a;"></i> <strong>Payment:</strong> <span style="color:#15803d; font-weight:800;">${this.escapeHtml(payStatusLabel)} (₹${finalAmount} via ${this.escapeHtml(payMethodLabel)})</span></div>
            <div style="margin-bottom:8px;"><i class="ri-file-list-3-line" style="color:#16a34a;"></i> <strong>Booking Reference:</strong> #BK-${data.booking.id}</div>
            ${meetLink ? `
              <div style="margin:10px 0;padding:10px;background:#ffffff;border:1.5px solid #2563eb;border-radius:8px;">
                <div style="font-size:12px;font-weight:700;color:#1e3a8a;margin-bottom:4px;"><i class="ri-video-on-line"></i> Your Google Meet Consultation Link:</div>
                <a href="${this.escapeHtml(meetLink)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:6px;background:#2563eb;color:#ffffff;padding:8px 14px;border-radius:7px;font-size:13px;font-weight:800;text-decoration:none;margin-bottom:4px;">
                  <i class="ri-video-chat-fill"></i> Join Google Meet Room
                </a>
                <div style="font-size:11px;color:#475569;word-break:break-all;">${this.escapeHtml(meetLink)}</div>
              </div>
            ` : ''}
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
              ${waNotifs.patientWaUrl ? `<a href="${this.escapeHtml(waNotifs.patientWaUrl)}" target="_blank" style="background:#16a34a;color:#fff;padding:6px 12px;border-radius:6px;font-size:12px;font-weight:700;text-decoration:none;display:inline-flex;align-items:center;gap:5px;"><i class="ri-whatsapp-line"></i> Patient WhatsApp${meetLink ? ' + Meet Link' : ''}</a>` : ''}
              ${waNotifs.doctorWaUrl ? `<a href="${this.escapeHtml(waNotifs.doctorWaUrl)}" target="_blank" style="background:#0f766e;color:#fff;padding:6px 12px;border-radius:6px;font-size:12px;font-weight:700;text-decoration:none;display:inline-flex;align-items:center;gap:5px;"><i class="ri-whatsapp-line"></i> Notify Doctor WhatsApp</a>` : ''}
            </div>
            ${autoWaBadge}
          </div>
          <p style="margin-top: 12px; color:#4b5563;">${meetLink ? 'Save or click the <strong>Google Meet link</strong> above at your consultation time, or open <strong>Track Session</strong> / <strong>My Activities</strong> anytime.' : 'You will receive the <strong>Google Meet link alert</strong> via WhatsApp &amp; Track Session as soon as the doctor starts your session.'}</p>
        `;
      }

      try { localStorage.removeItem('vednidan_pending_payment'); } catch (e) {}
      if (typeof Cart !== 'undefined' && Cart.setSuccessOverlayMode) {
        Cart.setSuccessOverlayMode('doctor', data.booking.id);
      }
      checkoutSuccessOverlay?.classList.add('active');
      this.resetBookingForm();
      if (typeof Auth !== 'undefined' && Auth.currentUser && typeof Auth.loadUserActivities === 'function') {
        Auth.loadUserActivities();
      }

    } catch (e) {
      console.error(e);
      throw e;
    } finally {
      if (confirmBtn) {
        confirmBtn.disabled = false;
        this.updateConfirmButtonLabel();
      }
    }
  },

  resetBookingForm() {
    this.selectedDoctorId = null;
    this.selectedDateString = null;
    this.selectedTimeSlot = null;

    document.querySelectorAll('.doctor-booking-row').forEach(r => r.classList.remove('active'));
    document.querySelectorAll('.calendar-date-card').forEach(c => c.classList.remove('active'));
    document.querySelectorAll('.doctor-select-radio').forEach(r => r.checked = false);
    
    const slotsGrid = document.getElementById('booking-slots-grid');
    if (slotsGrid) slotsGrid.innerHTML = `<div style="grid-column: 1/-1; text-align: center; color: var(--text-muted); font-size: 13px;">Please select a doctor first</div>`;

    const summaryBox = document.getElementById('booking-summary-box');
    if (summaryBox) {
      summaryBox.style.display = 'none';
      summaryBox.innerHTML = '';
    }

    const sympt = document.getElementById('booking-patient-symptoms');
    if (sympt) sympt.value = '';

    this.updateConfirmButtonLabel();

    const step2 = document.getElementById('booking-datetime-section');
    const step3 = document.getElementById('booking-patient-section');
    if (step2) {
      step2.style.opacity = '0.5';
      step2.style.pointerEvents = 'none';
    }
    if (step3) {
      step3.style.opacity = '0.5';
      step3.style.pointerEvents = 'none';
    }
  }
};

document.addEventListener('DOMContentLoaded', () => {
  Booking.init();
});

window.switchUnifiedBookingTab = function(type) {
  const docSection = document.getElementById('unified-doctor-section');
  const thSection = document.getElementById('unified-therapist-section');
  const btnDoc = document.getElementById('tab-btn-doctor');
  const btnTh = document.getElementById('tab-btn-therapist');

  if (typeof App !== 'undefined' && App.navigateTo) {
    App.navigateTo('booking-page');
  } else {
    document.querySelectorAll('.page-section').forEach(s => s.classList.remove('active'));
    const bp = document.getElementById('booking-page');
    if (bp) bp.classList.add('active');
  }

  if (type === 'therapist') {
    if (docSection) docSection.style.display = 'none';
    if (thSection) thSection.style.display = 'block';

    if (btnDoc) {
      btnDoc.style.background = 'transparent';
      btnDoc.style.color = '#4a5568';
    }
    if (btnTh) {
      btnTh.style.background = '#27ae60';
      btnTh.style.color = '#ffffff';
    }

    if (typeof TherapistBooking !== 'undefined' && TherapistBooking.renderTherapists) {
      TherapistBooking.renderTherapists();
    }
  } else {
    if (docSection) docSection.style.display = 'block';
    if (thSection) thSection.style.display = 'none';

    if (btnDoc) {
      btnDoc.style.background = '#27ae60';
      btnDoc.style.color = '#ffffff';
    }
    if (btnTh) {
      btnTh.style.background = 'transparent';
      btnTh.style.color = '#4a5568';
    }

    if (typeof Booking !== 'undefined' && Booking.renderDoctors) {
      Booking.renderDoctors();
    }
  }

  window.scrollTo({ top: 120, behavior: 'smooth' });
};

window.Booking = Booking;
