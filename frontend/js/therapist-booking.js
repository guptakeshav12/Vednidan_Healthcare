// Therapist Session Booking Handler — VedNidan Healthcare

const TherapistBooking = {
  selectedTherapistId: null,
  selectedDateString: null,
  selectedTimeSlot: null,
  selectedTherapies: [], // [{ name, price }]
  appliedPromoCode: '',
  discountPercent: 0,

  therapists: [
    { id: 201, name: "Vaidya Pradeep Sharma", specialty: "Panchakarma & Detox Specialist", fee: 799, rating: 4.9, experience: "25 yrs exp", therapies: ["Panchakarma", "Vamana", "Virechana", "Basti"], avatar: "/assets/doctor_avatar.png" },
    { id: 202, name: "Vaidya Meera Kulkarni", specialty: "Abhyanga & Oil Therapy Expert", fee: 799, rating: 4.8, experience: "18 yrs exp", therapies: ["Abhyanga", "Shirodhara", "Pizhichil", "Elakizhi"], avatar: "/assets/doctor_avatar.png" },
    { id: 203, name: "Vaidya Ramesh Iyer", specialty: "Yoga & Pranayama Therapist", fee: 799, rating: 4.9, experience: "20 yrs exp", therapies: ["Yoga Therapy", "Pranayama", "Meditation", "Marma Chikitsa"], avatar: "/assets/doctor_avatar.png" },
    { id: 204, name: "Vaidya Sunita Deshpande", specialty: "Nadi Pariksha & Diagnosis", fee: 799, rating: 4.7, experience: "15 yrs exp", therapies: ["Nadi Pariksha", "Nasyam", "Raktamokshana", "Agni Karma"], avatar: "/assets/doctor_avatar.png" },
    { id: 205, name: "Vaidya Karthik Menon", specialty: "Kati Basti & Musculoskeletal Care", fee: 799, rating: 4.8, experience: "16 yrs exp", therapies: ["Kati Basti", "Janu Basti", "Greeva Basti", "Pinda Sweda"], avatar: "/assets/doctor_avatar.png" },
    { id: 206, name: "Vaidya Lakshmi Nair", specialty: "Shirodhara & Stress Relief", fee: 799, rating: 4.9, experience: "22 yrs exp", therapies: ["Shirodhara", "Takradhara", "Shirovasti", "Thalam"], avatar: "/assets/doctor_avatar.png" }
  ],

  escapeHtml(str) {
    return String(str === undefined || str === null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  getTherapistBaseFee(t) {
    if (!t) return 799;
    const raw = t.fee;
    if (raw === undefined || raw === null || raw === '' || Number.isNaN(Number(raw))) return 799;
    return Math.max(0, Math.round(Number(raw)));
  },

  getTherapyCatalogForTherapist(t) {
    if (!t) return [];
    if (Array.isArray(t.therapyCatalog) && t.therapyCatalog.length > 0) {
      return t.therapyCatalog.map(item => ({
        name: String(item.name || '').trim(),
        price: item.price !== undefined && !Number.isNaN(Number(item.price)) ? Math.max(0, Math.round(Number(item.price))) : 799
      })).filter(i => i.name);
    }
    const list = Array.isArray(t.therapies) ? t.therapies : [];
    const pricingMap = t.therapyPricing || {};
    return list.map(name => ({
      name: String(name).trim(),
      price: pricingMap[name] !== undefined ? Number(pricingMap[name]) : 799
    }));
  },

  async init() {
    await this.fetchTherapists();
    this.renderCalendarDays();
    this.setupListeners();
    if (typeof Auth !== 'undefined' && Auth.currentUser) {
      const nameInput = document.getElementById('therapy-patient-name');
      const emailInput = document.getElementById('therapy-patient-email');
      if (nameInput && !nameInput.value) nameInput.value = Auth.currentUser.name;
      if (emailInput && !emailInput.value) emailInput.value = Auth.currentUser.email;
    }
  },

  async fetchTherapists() {
    try {
      const response = await fetch(`${window.API_BASE || '/api'}/therapist-booking/therapists?t=${Date.now()}`);
      if (response.ok) {
        const data = await response.json();
        if (data.therapists && data.therapists.length > 0) {
          this.therapists = data.therapists.map(t => ({
            ...t,
            fee: this.getTherapistBaseFee(t),
            registrationNumber: t.registrationNumber || '',
            platformCertId: t.platformCertId || `VN-TH-${t.id}`,
            qualification: t.qualification || 'Certified Panchakarma Vaidya',
            avatar: t.avatar || '/assets/doctor_avatar.png',
            experience: t.experience ? (t.experience.includes('exp') || t.experience.includes('years') ? t.experience : `${t.experience} exp`) : '10 yrs exp',
            therapies: t.therapies || ["General Consultation", "Panchakarma", "Abhyanga"],
            therapyCatalog: this.getTherapyCatalogForTherapist(t)
          }));
        }
      }
    } catch (e) {
      console.warn('Could not fetch dynamic therapists, using default list:', e);
    }
    this.renderTherapists();
    this.renderHomepageTherapists();
    this.updateTherapistTabLabel();
  },

  updateTherapistTabLabel() {
    const tabBtn = document.getElementById('tab-btn-therapist');
    if (!tabBtn || !this.therapists.length) return;
    const minBase = Math.min(...this.therapists.map(t => this.getTherapistBaseFee(t)));
    tabBtn.innerHTML = `<i class="ri-hand-heart-line" style="font-size: 18px;"></i> Book Therapist (From ₹${minBase})`;
  },

  renderHomepageTherapists() {
    const grid = document.getElementById('homepage-therapists-grid');
    if (!grid || !this.therapists.length) return;

    const showcase = this.therapists.slice(0, 6);
    grid.innerHTML = showcase.map(t => {
      const baseFee = this.getTherapistBaseFee(t);
      const catalog = this.getTherapyCatalogForTherapist(t);
      return `
        <div class="therapist-card-home" style="background: white; border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px; box-shadow: 0 4px 12px rgba(0,0,0,0.03); display: flex; flex-direction: column;">
          <div style="display: flex; gap: 14px; align-items: center; margin-bottom: 12px;">
            <img src="${this.escapeHtml(t.avatar)}" alt="${this.escapeHtml(t.name)}" style="width: 60px; height: 60px; border-radius: 50%; object-fit: cover; border: 2px solid #0d9488;" onerror="this.src='assets/doctor_avatar.png'">
            <div>
              <h4 style="margin: 0; font-size: 16px; color: var(--primary-dark); font-weight: 700;">${this.escapeHtml(t.name)}</h4>
              <div style="font-size: 12px; color: #0d9488; font-weight: 600; margin-top: 2px;">${this.escapeHtml(t.specialty)}</div>
              <div style="font-size: 11px; color: #64748b; margin-top: 2px;"><i class="ri-briefcase-line"></i> ${this.escapeHtml(t.experience)} &bull; <i class="ri-star-fill" style="color: #f59e0b;"></i> ${t.rating}</div>
            </div>
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 14px;">
            ${catalog.slice(0, 4).map(item => `
              <span style="background: #f0fdfa; border: 1px solid #ccfbf1; color: #0d9488; font-size: 10.5px; font-weight: 700; padding: 3px 8px; border-radius: 6px;">
                ${this.escapeHtml(item.name)} &bull; ₹${item.price}
              </span>
            `).join('')}
          </div>
          <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid #f1f5f9; padding-top: 12px; margin-top: auto;">
            <div>
              <span style="font-size: 10px; color: #64748b; display: block;">Base Visit Fee</span>
              <strong style="color: #0d9488; font-size: 16px;">₹${baseFee}</strong>
            </div>
            <button type="button" class="btn-primary" onclick="switchUnifiedBookingTab('therapist'); if (window.TherapistBooking && TherapistBooking.selectTherapistById) TherapistBooking.selectTherapistById(${Number(t.id)});" style="padding: 8px 16px; font-size: 12px; border-radius: 6px; background: #0d9488;">
              <i class="ri-hand-heart-line"></i> Book Visit
            </button>
          </div>
        </div>
      `;
    }).join('');
  },

  setupListeners() {
    const list = document.getElementById('therapist-booking-list');
    if (list) {
      list.addEventListener('click', (e) => {
        const row = e.target.closest('.therapist-row');
        if (!row) return;

        document.querySelectorAll('.therapist-row').forEach(r => r.classList.remove('active'));
        row.classList.add('active');

        const radio = row.querySelector('.therapist-select-radio');
        if (radio) radio.checked = true;

        this.selectedTherapistId = parseInt(row.dataset.id);
        this.selectedTimeSlot = null;
        this.selectedTherapies = [];

        const step2 = document.getElementById('therapy-datetime-section');
        if (step2) { step2.style.opacity = '1'; step2.style.pointerEvents = 'auto'; }

        this.renderTherapyChecklist();
        this.updateFeeBreakdown();
        this.updateBookingSummary();

        if (this.selectedDateString) this.fetchSlots();
      });
    }

    const calendarRow = document.getElementById('therapy-calendar-days-row');
    if (calendarRow) {
      calendarRow.addEventListener('click', (e) => {
        const card = e.target.closest('.therapy-date-card');
        if (!card) return;

        document.querySelectorAll('.therapy-date-card').forEach(c => c.classList.remove('active'));
        card.classList.add('active');

        this.selectedDateString = card.dataset.date;
        this.selectedTimeSlot = null;

        this.fetchSlots();
      });
    }

    const slotsGrid = document.getElementById('therapy-slots-grid');
    if (slotsGrid) {
      slotsGrid.addEventListener('click', (e) => {
        const chip = e.target.closest('.therapy-time-chip.available');
        if (!chip) return;

        document.querySelectorAll('.therapy-time-chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');

        this.selectedTimeSlot = chip.dataset.time;

        const step3 = document.getElementById('therapy-patient-section');
        if (step3) { step3.style.opacity = '1'; step3.style.pointerEvents = 'auto'; }

        this.updateFeeBreakdown();
        this.updateBookingSummary();
      });
    }

    const form = document.getElementById('therapy-details-form');
    if (form) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        this.submitBooking();
      });
    }
  },

  selectTherapistById(therapistId, preferredTherapy = null) {
    const id = parseInt(therapistId);
    this.selectedTherapistId = id;
    this.selectedTimeSlot = null;
    this.selectedTherapies = [];

    document.querySelectorAll('.therapist-row').forEach(row => {
      if (parseInt(row.dataset.id) === id) {
        row.classList.add('active');
        const radio = row.querySelector('.therapist-select-radio');
        if (radio) radio.checked = true;
        row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } else {
        row.classList.remove('active');
      }
    });

    const step2 = document.getElementById('therapy-datetime-section');
    if (step2) {
      step2.style.opacity = '1';
      step2.style.pointerEvents = 'auto';
    }

    this.renderTherapyChecklist(preferredTherapy);

    if (preferredTherapy) {
      const concernInput = document.getElementById('therapy-patient-concern');
      if (concernInput && !concernInput.value) {
        concernInput.value = `Prescribed Therapy: ${preferredTherapy}`;
      }
    }

    if (!this.selectedDateString) {
      const firstDate = document.querySelector('.therapy-date-card');
      if (firstDate) firstDate.click();
    } else {
      this.fetchSlots();
    }

    this.updateFeeBreakdown();
    this.updateBookingSummary();
  },

  renderTherapists() {
    const list = document.getElementById('therapist-booking-list');
    if (!list) return;

    list.innerHTML = this.therapists.map(t => {
      const baseFee = this.getTherapistBaseFee(t);
      const catalog = this.getTherapyCatalogForTherapist(t);
      const regText = t.registrationNumber
        ? `Reg. No: ${this.escapeHtml(t.registrationNumber)}`
        : `Cert ID: ${this.escapeHtml(t.platformCertId || `VN-TH-${t.id}`)}`;
      const isActive = this.selectedTherapistId === t.id;
      return `
      <div class="therapist-row ${isActive ? 'active' : ''}" data-id="${t.id}">
        <img class="therapist-avatar" src="${this.escapeHtml(t.avatar)}" alt="${this.escapeHtml(t.name)}"
             onerror="this.src='https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?auto=format&fit=crop&q=80&w=100'">
        <div class="therapist-info">
          <div class="therapist-header-row">
            <div class="therapist-name">${this.escapeHtml(t.name)}</div>
            <span class="therapist-fee-pill">Visit Fee: ₹${baseFee}</span>
          </div>
          <div style="font-size:12px;color:#0f766e;font-weight:600;">${this.escapeHtml(t.qualification || '')}</div>
          <div class="therapist-reg-badge"><i class="ri-shield-check-line"></i> ${regText}</div>
          <div class="therapist-specialty">${this.escapeHtml(t.specialty)}</div>
          <div class="therapist-meta">
            <span><i class="ri-star-fill"></i> ${t.rating}</span>
            <span><i class="ri-briefcase-line"></i> ${this.escapeHtml(t.experience)}</span>
          </div>
          <div class="therapist-therapy-tags">
            ${catalog.map(item => `<span class="therapist-tag">${this.escapeHtml(item.name)} &bull; <strong>₹${item.price}</strong></span>`).join('')}
          </div>
        </div>
        <input type="radio" name="selected_therapist" class="therapist-select-radio" value="${t.id}" ${isActive ? 'checked' : ''}>
      </div>
    `;
    }).join('');
  },

  renderTherapyChecklist(preferredTherapy = null) {
    const container = document.getElementById('therapy-options-checklist');
    if (!container) return;

    const therapist = this.therapists.find(t => t.id === this.selectedTherapistId);
    if (!therapist) {
      container.innerHTML = `<div style="font-size:13px;color:var(--text-muted);padding:10px 12px;background:#f8fafc;border-radius:8px;border:1px dashed #cbd5e1;">Please select a therapist above to view therapies and pricing.</div>`;
      return;
    }

    const catalog = this.getTherapyCatalogForTherapist(therapist);
    const prefLower = preferredTherapy ? String(preferredTherapy).toLowerCase() : '';

    // Pre-check matching prescribed therapy if any, else first therapy by default
    let matchedAny = false;
    const prechecked = catalog.map((item) => {
      const match = prefLower && (item.name.toLowerCase().includes(prefLower) || prefLower.includes(item.name.toLowerCase()));
      if (match) matchedAny = true;
      return match;
    });

    // If prescribed therapy didn't match existing catalog, append it with standard fee
    if (preferredTherapy && !matchedAny) {
      catalog.push({ name: String(preferredTherapy).trim(), price: 799 });
      prechecked.push(true);
    } else if (!preferredTherapy && catalog.length > 0 && this.selectedTherapies.length === 0) {
      prechecked[0] = true;
    }

    container.innerHTML = catalog.map((item, idx) => {
      const isChecked = prechecked[idx] || this.selectedTherapies.some(s => s.name.toLowerCase() === item.name.toLowerCase());
      return `
        <label class="therapy-check-card ${isChecked ? 'checked' : ''}" data-index="${idx}">
          <span class="therapy-check-left">
            <input type="checkbox" class="therapy-option-cb" data-name="${this.escapeHtml(item.name)}" data-price="${item.price}" ${isChecked ? 'checked' : ''}>
            <span>${this.escapeHtml(item.name)}</span>
          </span>
          <span class="therapy-check-price">₹${item.price}</span>
        </label>
      `;
    }).join('');

    container.querySelectorAll('.therapy-option-cb').forEach(cb => {
      cb.addEventListener('change', () => {
        const card = cb.closest('.therapy-check-card');
        if (card) card.classList.toggle('checked', cb.checked);
        this.syncSelectedTherapiesFromDOM();
      });
    });

    this.syncSelectedTherapiesFromDOM();
  },

  syncSelectedTherapiesFromDOM() {
    const checkboxes = document.querySelectorAll('#therapy-options-checklist .therapy-option-cb:checked');
    this.selectedTherapies = Array.from(checkboxes).map(cb => ({
      name: cb.getAttribute('data-name') || '',
      price: Math.max(0, Math.round(Number(cb.getAttribute('data-price')) || 0))
    })).filter(i => i.name);

    this.updateFeeBreakdown();
    this.updateBookingSummary();
  },

  computeTotalBreakdown() {
    const therapist = this.therapists.find(t => t.id === this.selectedTherapistId);
    const visitFee = this.getTherapistBaseFee(therapist);
    const therapyTotal = (this.selectedTherapies || []).reduce((sum, item) => sum + Number(item.price || 0), 0);
    const grossFee = visitFee + therapyTotal;
    const discountAmount = this.discountPercent > 0 ? Math.round((grossFee * this.discountPercent) / 100) : 0;
    return {
      visitFee,
      therapyTotal,
      grossFee,
      discountAmount,
      totalFee: Math.max(0, grossFee - discountAmount)
    };
  },

  async applyPromoCode(forcedCode = null) {
    const inp = document.getElementById('therapy-promo-input');
    const raw = forcedCode !== null ? forcedCode : (inp?.value || '');
    const code = String(raw).trim().toUpperCase();
    if (inp && forcedCode !== null) inp.value = code;

    if (!code) {
      this.appliedPromoCode = '';
      this.discountPercent = 0;
      this.updateFeeBreakdown();
      this.updateBookingSummary();
      return;
    }

    try {
      const res = await fetch(`${window.API_BASE || '/api'}/admin/promotions/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, scope: 'therapist' })
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.promo) {
        this.appliedPromoCode = '';
        this.discountPercent = 0;
        if (typeof showToast === 'function') showToast(data.message || 'Invalid therapy promo code', 'warning');
      } else {
        this.appliedPromoCode = data.promo.promoCode;
        this.discountPercent = Number(data.promo.discountPercent) || 0;
        if (typeof showToast === 'function') showToast(`Promo ${this.appliedPromoCode} applied (${this.discountPercent}% OFF)!`, 'success');
      }
    } catch {
      if (typeof showToast === 'function') showToast('Unable to verify promo code right now.', 'error');
    }
    this.updateFeeBreakdown();
    this.updateBookingSummary();
  },

  updateFeeBreakdown() {
    const box = document.getElementById('therapy-fee-breakdown');
    const confirmBtn = document.getElementById('confirm-therapy-btn');
    const therapist = this.therapists.find(t => t.id === this.selectedTherapistId);

    if (!therapist) {
      if (box) box.style.display = 'none';
      if (confirmBtn) confirmBtn.innerHTML = `<i class="ri-calendar-check-line"></i> Confirm Therapy Session`;
      return;
    }

    const { visitFee, therapyTotal, discountAmount, totalFee } = this.computeTotalBreakdown();
    if (box) {
      const therapyNamesText = this.selectedTherapies.length > 0
        ? this.selectedTherapies.map(t => `${this.escapeHtml(t.name)} (₹${t.price})`).join(' + ')
        : 'No therapies selected yet';

      box.style.display = 'flex';
      box.innerHTML = `
        <div class="therapy-breakdown-row">
          <span>Therapist Base Visit / Booking Charge (${this.escapeHtml(therapist.name)}):</span>
          <strong>₹${visitFee}</strong>
        </div>
        <div class="therapy-breakdown-row">
          <span>Selected Therapies (${therapyNamesText}):</span>
          <strong>₹${therapyTotal}</strong>
        </div>
        ${discountAmount > 0 ? `
        <div class="therapy-breakdown-row" style="color:#16a34a;">
          <span>Promo Discount (${this.escapeHtml(this.appliedPromoCode)}):</span>
          <strong>-₹${discountAmount}</strong>
        </div>` : ''}
        <div class="therapy-breakdown-row therapy-breakdown-total">
          <span>Total Payable Amount:</span>
          <span>₹${totalFee}</span>
        </div>
      `;
    }

    if (confirmBtn) {
      confirmBtn.innerHTML = totalFee <= 0
        ? `<i class="ri-calendar-check-line"></i> Confirm Free Therapy Session`
        : `<i class="ri-qr-code-line"></i> Pay ₹${totalFee} &amp; Confirm Session`;
    }
  },

  renderCalendarDays() {
    const row = document.getElementById('therapy-calendar-days-row');
    if (!row) return;

    const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    const days = [];

    for (let i = 0; i < 10; i++) {
      const date = new Date();
      date.setDate(date.getDate() + i);
      const dateStr = `${date.getFullYear()}-${(date.getMonth()+1).toString().padStart(2,'0')}-${date.getDate().toString().padStart(2,'0')}`;
      days.push({
        dayName: weekdays[date.getDay()],
        dayNum: date.getDate(),
        monthName: months[date.getMonth()],
        dateStr
      });
    }

    row.innerHTML = days.map(d => `
      <div class="therapy-date-card" data-date="${d.dateStr}">
        <span class="date-day-name">${d.dayName}</span>
        <span class="date-day-num">${d.dayNum}</span>
        <span class="date-month-name">${d.monthName}</span>
      </div>
    `).join('');
  },

  async fetchSlots() {
    if (!this.selectedTherapistId || !this.selectedDateString) return;

    const grid = document.getElementById('therapy-slots-grid');
    if (grid) {
      grid.innerHTML = `
        <div style="grid-column:1/-1;text-align:center;color:var(--text-secondary);padding:20px;">
          <i class="ri-loader-4-line ri-spin" style="font-size:24px;color:#14b8a6;"></i>
          <p style="margin-top:6px;font-size:13px;">Checking therapist availability...</p>
        </div>`;
    }

    try {
      const res = await fetch(`${window.API_BASE || '/api'}/therapist-booking/slots?therapistId=${this.selectedTherapistId}&date=${this.selectedDateString}`);
      if (!res.ok) throw new Error('Failed to retrieve slots');
      const data = await res.json();
      this.renderSlots(data.slots);
    } catch (err) {
      console.error(err);
      if (grid) {
        grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;color:var(--danger);font-size:13px;">Error loading slots. Please try again.</div>`;
      }
    }
  },

  renderSlots(slots) {
    const grid = document.getElementById('therapy-slots-grid');
    if (!grid) return;

    if (!slots || slots.length === 0) {
      grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;color:var(--text-muted);font-size:13px;">No slots on this date.</div>`;
      return;
    }

    grid.innerHTML = slots.map(slot => {
      const cls = slot.isAvailable ? 'available' : 'booked';
      return `<div class="therapy-time-chip ${cls}" data-time="${this.escapeHtml(slot.time)}">${this.escapeHtml(slot.time)}</div>`;
    }).join('');
  },

  updateBookingSummary() {
    const box = document.getElementById('therapy-summary-box');
    if (!box) return;

    if (!this.selectedTherapistId || !this.selectedDateString || !this.selectedTimeSlot) {
      box.style.display = 'none';
      return;
    }

    const therapist = this.therapists.find(t => t.id === this.selectedTherapistId);
    if (!therapist) return;
    const { visitFee, therapyTotal, totalFee } = this.computeTotalBreakdown();
    const d = new Date(this.selectedDateString + 'T12:00:00');
    const dateFormatted = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const therapyNames = this.selectedTherapies.map(t => `${this.escapeHtml(t.name)} (₹${t.price})`).join(', ');

    box.style.display = 'block';
    box.innerHTML = `
      <div class="therapy-summary-row">
        <span class="therapy-summary-label"><i class="ri-user-star-line"></i> Therapist:</span>
        <span>${this.escapeHtml(therapist.name)}</span>
      </div>
      <div class="therapy-summary-row">
        <span class="therapy-summary-label"><i class="ri-stethoscope-line"></i> Specialty:</span>
        <span>${this.escapeHtml(therapist.specialty)}</span>
      </div>
      <div class="therapy-summary-row">
        <span class="therapy-summary-label"><i class="ri-calendar-event-line"></i> Session Slot:</span>
        <span>${dateFormatted} at <strong>${this.escapeHtml(this.selectedTimeSlot)}</strong></span>
      </div>
      <div class="therapy-summary-row">
        <span class="therapy-summary-label"><i class="ri-leaf-line"></i> Therapies Selected:</span>
        <span>${therapyNames || 'Consultation only'}</span>
      </div>
      <div class="therapy-summary-row">
        <span class="therapy-summary-label"><i class="ri-bill-line"></i> Visit + Therapies:</span>
        <span>₹${visitFee} + ₹${therapyTotal}</span>
      </div>
      <div class="therapy-summary-row" style="margin-top:8px;padding-top:8px;border-top:1px dashed #99f6e4;">
        <span class="therapy-summary-label"><i class="ri-money-rupee-circle-line"></i> Total Session Fee:</span>
        <span style="font-weight:800;color:#0d9488;font-size:16px;">₹${totalFee}</span>
      </div>
    `;
  },

  submitBooking() {
    const patientName  = document.getElementById('therapy-patient-name')?.value.trim();
    const patientEmail = document.getElementById('therapy-patient-email')?.value.trim();
    const patientPhone = (document.getElementById('therapy-patient-phone')?.value || '').trim();
    const address      = document.getElementById('therapy-patient-address')?.value.trim();
    const concern      = document.getElementById('therapy-patient-concern')?.value.trim();

    if (!this.selectedTherapistId) {
      showToast('Please select an Ayurvedic Therapist first.', 'warning');
      return;
    }
    if (!this.selectedDateString) {
      showToast('Please select a session date.', 'warning');
      return;
    }
    if (!this.selectedTimeSlot) {
      showToast('Please select an available time slot.', 'warning');
      return;
    }
    if (this.selectedTherapies.length === 0) {
      showToast('Please select at least one therapy to book.', 'warning');
      return;
    }
    if (!patientName || patientName.length < 2) {
      showToast('Please enter your full name.', 'warning');
      document.getElementById('therapy-patient-name')?.focus();
      return;
    }
    if (!patientEmail || !patientEmail.includes('@')) {
      showToast('Please enter a valid email address.', 'warning');
      document.getElementById('therapy-patient-email')?.focus();
      return;
    }
    if (!address || address.length < 4) {
      showToast('Please enter your complete address for the therapist visit.', 'warning');
      document.getElementById('therapy-patient-address')?.focus();
      return;
    }

    const therapist = this.therapists.find(t => t.id === this.selectedTherapistId) || { name: 'Ayurvedic Therapist', specialty: 'General' };
    const { totalFee } = this.computeTotalBreakdown();
    const therapyTypeSummary = this.selectedTherapies.map(t => `${t.name} (₹${t.price})`).join(', ');
    const dateObj = new Date(this.selectedDateString + 'T12:00:00');
    const dateFormatted = dateObj.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

    if (typeof BookingPaymentModal !== 'undefined') {
      BookingPaymentModal.open({
        mode: 'therapist',
        title: 'Therapy Session Fee',
        specialistName: `${therapist.name} (${therapyTypeSummary})`,
        slotText: `${dateFormatted} at ${this.selectedTimeSlot}`,
        amount: totalFee,
        clinicLabel: 'Cash on Visit',
        patientName,
        patientEmail,
        patientPhone,
        onConfirmed: async (paymentInfo) => {
          await this.executeTherapistBookingWithPayment(paymentInfo, patientName, patientEmail, patientPhone, address, concern, therapyTypeSummary, therapist, totalFee, dateFormatted);
        }
      });
    } else {
      this.executeTherapistBookingWithPayment({ paymentMethod: 'UPI QR', paymentStatus: 'Paid', amount: totalFee }, patientName, patientEmail, patientPhone, address, concern, therapyTypeSummary, therapist, totalFee, dateFormatted)
        .catch(err => showToast(err.message || 'Error scheduling therapy session', 'error'));
    }
  },

  async executeTherapistBookingWithPayment(paymentInfo, patientName, patientEmail, patientPhone, address, concern, therapyType, therapist, totalFee, dateFormatted) {
    const btn = document.getElementById('confirm-therapy-btn');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<i class="ri-loader-4-line ri-spin"></i> Confirming session...`;
    }

    try {
      const res = await fetch((window.API_BASE || '/api') + '/therapist-booking/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          therapistId: this.selectedTherapistId,
          date: this.selectedDateString,
          timeSlot: this.selectedTimeSlot,
          patientName,
          patientEmail,
          patientPhone,
          therapyType: therapyType || "General Ayurvedic Session",
          selectedTherapies: this.selectedTherapies,
          address,
          concern,
          promoCode: this.appliedPromoCode || '',
          amount: paymentInfo.amount !== undefined ? paymentInfo.amount : totalFee,
          paymentMethod: paymentInfo.paymentMethod || 'UPI Direct',
          paymentStatus: paymentInfo.paymentStatus || 'Paid',
          paymentId: paymentInfo.paymentId || ('UPI-TH-' + Date.now())
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Session booking failed');

      const finalAmount = data.booking?.amount !== undefined ? data.booking.amount : totalFee;
      const payMethodLabel = data.booking?.paymentMethod || paymentInfo.paymentMethod || 'UPI Direct';
      const payStatusLabel = data.booking?.paymentStatus || paymentInfo.paymentStatus || 'Paid';
      const thSnap = data.booking?.therapistSnapshot || therapist;
      const waNotifs = data.booking?.whatsappNotifications || {};
      const certDisplay = thSnap.registrationNumber || thSnap.platformCertId || `VN-TH-${therapist.id}`;
      const overlay = document.getElementById('checkout-success-overlay');
      const titleEl = overlay?.querySelector('.success-title');
      const summaryEl = document.getElementById('success-invoice-summary');

      if (titleEl) titleEl.textContent = "Therapy Session Booked! 🌿";

      if (summaryEl) {
        const otpVal = data.booking.otp_code || data.booking.otpCode || '----';
        summaryEl.innerHTML = `
          <div style="display:flex;align-items:center;gap:12px;background:#f0fdfa;border:1px solid #99f6e4;border-radius:10px;padding:12px;margin:10px 0;text-align:left;">
            <img src="${this.escapeHtml(thSnap.avatar || 'assets/doctor_avatar.png')}" alt="${this.escapeHtml(thSnap.name)}" style="width:52px;height:52px;border-radius:50%;object-fit:cover;border:2px solid #0d9488;" onerror="this.src='assets/doctor_avatar.png'">
            <div style="font-size:12.5px;line-height:1.45;">
              <strong style="font-size:14px;color:#0f172a;">${this.escapeHtml(thSnap.name)}</strong><br>
              <span style="color:#0d9488;font-weight:700;">Cert ID: ${this.escapeHtml(certDisplay)}</span> &bull; <span>${this.escapeHtml(thSnap.experience || 'Experienced Vaidya')}</span><br>
              <span><i class="ri-phone-line"></i> ${this.escapeHtml(thSnap.phone || 'Clinic Support')} &bull; ${this.escapeHtml(thSnap.specialty || '')}</span>
            </div>
          </div>
          <div class="therapy-success-details" style="background-color: #f0fdf4; border-radius: 8px; padding: 14px; margin: 10px 0; border: 1px solid #86efac; text-align:left;">
            <div style="margin-bottom: 6px;"><i class="ri-calendar-event-line" style="color: #16a34a;"></i> <strong>Slot:</strong> ${dateFormatted} at ${this.escapeHtml(this.selectedTimeSlot)}</div>
            <div style="margin-bottom: 6px;"><i class="ri-leaf-line" style="color: #16a34a;"></i> <strong>Therapies:</strong> ${this.escapeHtml(data.booking.therapyType || therapyType)}</div>
            <div style="margin-bottom: 6px;"><i class="ri-map-pin-line" style="color: #16a34a;"></i> <strong>Visit Address:</strong> ${this.escapeHtml(address)}</div>
            <div style="margin-bottom: 6px;"><i class="ri-shield-check-line" style="color: #16a34a;"></i> <strong>Payment:</strong> <span style="color:#15803d; font-weight:800;">${this.escapeHtml(payStatusLabel)} (₹${finalAmount} via ${this.escapeHtml(payMethodLabel)})</span></div>
            <div style="margin-bottom: 8px; font-size: 14px;"><i class="ri-shield-keyhole-line" style="color: var(--secondary-dark);"></i> <strong>Visit OTP:</strong> <strong style="font-size: 18px; color: #16a34a; font-family: monospace;">${this.escapeHtml(otpVal)}</strong> &bull; <strong>ID:</strong> #${data.booking.id}</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
              ${waNotifs.patientWaUrl ? `<a href="${this.escapeHtml(waNotifs.patientWaUrl)}" target="_blank" style="background:#16a34a;color:#fff;padding:6px 12px;border-radius:6px;font-size:12px;font-weight:700;text-decoration:none;display:inline-flex;align-items:center;gap:5px;"><i class="ri-whatsapp-line"></i> WhatsApp Receipt</a>` : ''}
              ${waNotifs.therapistWaUrl ? `<a href="${this.escapeHtml(waNotifs.therapistWaUrl)}" target="_blank" style="background:#0d9488;color:#fff;padding:6px 12px;border-radius:6px;font-size:12px;font-weight:700;text-decoration:none;display:inline-flex;align-items:center;gap:5px;"><i class="ri-whatsapp-line"></i> Alert Therapist on WhatsApp</a>` : ''}
            </div>
          </div>
          <p style="margin-top:10px;font-size:12.5px;color:var(--text-secondary); line-height: 1.5;">
            ⚠️ Keep your 4-digit OTP safe &amp; share it with the therapist only upon arrival. You will get WhatsApp &amp; live location tracking alerts when the therapist accepts and leaves for your address.
          </p>
        `;
      }

      if (typeof Cart !== 'undefined' && Cart.setSuccessOverlayMode) {
        Cart.setSuccessOverlayMode('therapist', data.booking.id);
      }
      overlay?.classList.add('active');
      this.resetBookingForm();

    } catch (err) {
      console.error(err);
      throw err;
    } finally {
      if (btn) {
        btn.disabled = false;
        this.updateFeeBreakdown();
      }
    }
  },

  resetBookingForm() {
    this.selectedTherapistId = null;
    this.selectedDateString  = null;
    this.selectedTimeSlot    = null;
    this.selectedTherapies   = [];

    document.querySelectorAll('.therapist-row').forEach(r => r.classList.remove('active'));
    document.querySelectorAll('.therapy-date-card').forEach(c => c.classList.remove('active'));
    document.querySelectorAll('.therapist-select-radio').forEach(r => r.checked = false);

    const grid = document.getElementById('therapy-slots-grid');
    if (grid) grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;color:var(--text-muted);font-size:13px;">Please select a therapist first</div>`;

    const box = document.getElementById('therapy-summary-box');
    if (box) { box.style.display = 'none'; box.innerHTML = ''; }

    const concern = document.getElementById('therapy-patient-concern');
    if (concern) concern.value = '';

    const checklist = document.getElementById('therapy-options-checklist');
    if (checklist) {
      checklist.innerHTML = `<div style="font-size:13px;color:var(--text-muted);padding:10px 12px;background:#f8fafc;border-radius:8px;border:1px dashed #cbd5e1;">Please select a therapist above to view therapies and pricing.</div>`;
    }
    this.updateFeeBreakdown();

    const step2 = document.getElementById('therapy-datetime-section');
    const step3 = document.getElementById('therapy-patient-section');
    if (step2) { step2.style.opacity = '0.5'; step2.style.pointerEvents = 'none'; }
    if (step3) { step3.style.opacity = '0.5'; step3.style.pointerEvents = 'none'; }
  }
};

document.addEventListener('DOMContentLoaded', () => {
  TherapistBooking.init();
});

window.TherapistBooking = TherapistBooking;
