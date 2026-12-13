const fs = require('fs');
const path = require('path');
const { supabase, isConfigured, pool, isPoolReady } = require('../config/supabase');
const { normalizeTherapistRecord, getDefaultTherapyPrice, sanitizePrice } = require('../utils/catalogDefaults');
const { sendWhatsAppNotification } = require('../utils/whatsappService');
const { validatePromoCodeForScope } = require('../utils/promotionsHelper');

const therapistBookingsPath = path.join(__dirname, '../data/therapist_bookings.json');
const therapistsFilePath = path.join(__dirname, '../data/therapists.json');
const accountsFilePath = path.join(__dirname, '../data/provider_accounts.json');

const getLocalBookings = () => {
  if (!fs.existsSync(therapistBookingsPath)) {
    fs.writeFileSync(therapistBookingsPath, JSON.stringify([], null, 2));
    return [];
  }
  try {
    const jsonData = fs.readFileSync(therapistBookingsPath, 'utf-8');
    return JSON.parse(jsonData);
  } catch (e) {
    return [];
  }
};

const saveLocalBookings = (bookings) => {
  fs.writeFileSync(therapistBookingsPath, JSON.stringify(bookings, null, 2));
};

// Hardcoded fallback list of therapists
const localTherapists = [
  { id: 201, name: "Vaidya Pradeep Sharma", specialty: "Panchakarma & Detox Specialist", rating: 4.9, experience: "25 years", fee: 799, therapies: ["Panchakarma", "Vamana", "Virechana", "Basti"], avatar: "assets/doctor_avatar.png" },
  { id: 202, name: "Vaidya Meera Kulkarni", specialty: "Abhyanga & Oil Therapy Expert", rating: 4.8, experience: "18 years", fee: 799, therapies: ["Abhyanga", "Shirodhara", "Pizhichil", "Elakizhi"], avatar: "assets/doctor_avatar.png" },
  { id: 203, name: "Vaidya Ramesh Iyer", specialty: "Yoga & Pranayama Therapist", rating: 4.9, experience: "20 years", fee: 799, therapies: ["Yoga Therapy", "Pranayama", "Meditation", "Marma Chikitsa"], avatar: "assets/doctor_avatar.png" }
];

const getLocalTherapists = () => {
  let list = [];
  if (fs.existsSync(therapistsFilePath)) {
    try { list = JSON.parse(fs.readFileSync(therapistsFilePath, 'utf-8')); } catch (e) { list = [...localTherapists]; }
  } else {
    list = [...localTherapists];
  }

  // Cross-merge with any registered therapist accounts
  if (fs.existsSync(accountsFilePath)) {
    try {
      const accounts = JSON.parse(fs.readFileSync(accountsFilePath, 'utf-8'));
      accounts.filter(a => a.role === 'therapist').forEach(acc => {
        if (!list.some(t => t.id === acc.id || (t.email && acc.email && t.email.toLowerCase() === acc.email.toLowerCase()))) {
          list.push({
            id: acc.id,
            name: acc.name,
            email: acc.email,
            phone: acc.phone || '',
            qualification: acc.qualification || 'Certified Panchakarma Vaidya',
            registrationNumber: acc.registrationNumber || '',
            platformCertId: acc.platformCertId || `VN-TH-${acc.id}`,
            specialty: acc.specialty || 'General Ayurvedic Therapist',
            rating: acc.rating || 4.8,
            experience: acc.experience || '5 years',
            fee: acc.fee !== undefined ? acc.fee : 799,
            therapies: acc.therapies && acc.therapies.length ? acc.therapies : ["General Consultation", "Panchakarma", "Abhyanga"],
            therapyCatalog: acc.therapyCatalog || null,
            avatar: acc.avatar || 'assets/doctor_avatar.png'
          });
        }
      });
    } catch (e) {}
  }

  return list.map(normalizeTherapistRecord);
};

const timeSlots = ["08:00 AM", "09:00 AM", "10:00 AM", "11:00 AM", "01:00 PM", "02:00 PM", "03:00 PM", "04:00 PM", "05:00 PM"];

exports.getLocalTherapists = getLocalTherapists;

async function resolveTherapistsList() {
  const localList = getLocalTherapists();
  const byId = new Map(localList.map(t => [Number(t.id), t]));

  if (pool && isPoolReady && isPoolReady()) {
    try {
      const result = await pool.query('SELECT * FROM therapists ORDER BY id ASC');
      if (result.rowCount > 0) {
        result.rows.forEach(row => {
          const normalized = normalizeTherapistRecord(row);
          const idNum = Number(normalized.id);
          const existing = byId.get(idNum);
          if (existing) {
            byId.set(idNum, {
              ...normalized,
              ...existing,
              fee: normalized.fee !== undefined ? normalized.fee : existing.fee,
              therapyCatalog: (existing.therapyCatalog && existing.therapyCatalog.length) ? existing.therapyCatalog : normalized.therapyCatalog,
              registrationNumber: normalized.registrationNumber || existing.registrationNumber || '',
              platformCertId: normalized.platformCertId || existing.platformCertId || `VN-TH-${idNum}`
            });
          } else {
            byId.set(idNum, normalized);
          }
        });
      }
    } catch (dbErr) {
      console.warn('[Booking resolveTherapistsList DB fallback]', dbErr.message);
    }
  }

  return Array.from(byId.values());
}

exports.getTherapists = async (req, res) => {
  try {
    const therapists = await resolveTherapistsList();
    res.json({ therapists });
  } catch (error) {
    console.error('Error fetching therapists:', error);
    res.status(500).json({ message: 'Error retrieving therapist list: ' + error.message });
  }
};

exports.getAvailableSlots = async (req, res) => {
  try {
    const { therapistId, date } = req.query;
    if (!therapistId || !date) {
      return res.status(400).json({ message: 'Therapist ID and Date are required' });
    }

    const tIdInt = Number(therapistId);
    const bookings = getLocalBookings();
    const bookedTimes = bookings
      .filter(b => Number(b.therapistId) === tIdInt && b.date === date && b.status !== 'Cancelled')
      .map(b => b.timeSlot);

    const slotsStatus = timeSlots.map(time => ({
      time,
      isAvailable: !bookedTimes.includes(time)
    }));

    const therapists = await resolveTherapistsList();

    res.json({
      date,
      therapistId: tIdInt,
      slots: slotsStatus,
      therapists
    });

  } catch (error) {
    console.error('Error fetching therapist slots:', error);
    res.status(500).json({ message: 'Error retrieving therapist availability data: ' + error.message });
  }
};

exports.bookSession = async (req, res) => {
  try {
    const { 
      therapistId, 
      date, 
      timeSlot, 
      patientName, 
      patientEmail,
      patientPhone,
      therapyType,
      selectedTherapies,
      address,
      promoCode,
      paymentMethod,
      paymentStatus,
      paymentId
    } = req.body;

    if (!therapistId || !date || !timeSlot || !patientName || !patientEmail) {
      return res.status(400).json({ 
        message: 'All fields are required: Therapist, date, time slot, patient name, and email' 
      });
    }

    const tIdInt = Number(therapistId);
    const therapists = await resolveTherapistsList();
    const therapist = therapists.find(t => Number(t.id) === tIdInt);
    if (!therapist) {
      return res.status(404).json({ message: `Therapist with ID ${therapistId} not found in database.` });
    }

    const sessionAddress = address && address.trim() ? address.trim() : "In-Clinic / Registered Home Address";
    const otpCode = Math.floor(1000 + Math.random() * 9000).toString();

    const bookings = getLocalBookings();
    const isAlreadyBooked = bookings.some(b => 
      Number(b.therapistId) === tIdInt && 
      b.date === date && 
      b.timeSlot === timeSlot &&
      b.status !== 'Cancelled'
    );

    if (isAlreadyBooked) {
      return res.status(409).json({ 
        message: `The therapy slot ${timeSlot} on ${date} for ${therapist.name} is already booked. Please choose another time.` 
      });
    }

    // Authoritative server-side pricing: Therapist Base Visit Fee + Individual Selected Therapies
    const visitFee = sanitizePrice(therapist.fee, 799);
    const catalogLookup = new Map(
      (therapist.therapyCatalog || []).map(item => [item.name.toLowerCase(), sanitizePrice(item.price, 799)])
    );

    let resolvedTherapies = [];
    if (Array.isArray(selectedTherapies) && selectedTherapies.length > 0) {
      resolvedTherapies = selectedTherapies.map(item => {
        const tName = typeof item === 'string' ? item.trim() : String(item?.name || '').trim();
        if (!tName) return null;
        const catalogPrice = catalogLookup.get(tName.toLowerCase());
        const unitPrice = catalogPrice !== undefined ? catalogPrice : getDefaultTherapyPrice(tName);
        return { name: tName, price: unitPrice };
      }).filter(Boolean);
    } else if (therapyType && String(therapyType).trim()) {
      const names = String(therapyType).split(',').map(s => s.trim()).filter(Boolean);
      resolvedTherapies = names.map(tName => {
        const catalogPrice = catalogLookup.get(tName.toLowerCase());
        const unitPrice = catalogPrice !== undefined ? catalogPrice : getDefaultTherapyPrice(tName);
        return { name: tName, price: unitPrice };
      });
    }

    const therapyTotal = resolvedTherapies.reduce((sum, item) => sum + item.price, 0);
    const grossTotal = visitFee + therapyTotal;
    const validPromo = promoCode ? validatePromoCodeForScope(promoCode, 'therapist') : null;
    const discountAmount = validPromo ? Math.round((grossTotal * validPromo.discountPercent) / 100) : 0;
    const sessionFee = Math.max(0, grossTotal - discountAmount);
    const summaryTherapyType = resolvedTherapies.length > 0
      ? resolvedTherapies.map(t => `${t.name} (₹${t.price})`).join(', ')
      : (therapyType || 'General Ayurvedic Consultation');

    const finalPaymentMethod = String(paymentMethod || 'UPI QR').trim();
    const isPayOnVisit = finalPaymentMethod.toLowerCase().includes('visit') || finalPaymentMethod.toLowerCase().includes('cash') || finalPaymentMethod.toLowerCase().includes('clinic');
    const finalPaymentStatus = sessionFee === 0 ? 'Free' : (paymentStatus || (isPayOnVisit ? 'Cash Due on Visit' : 'Paid'));
    const finalPaymentId = paymentId || `UPI-TH-${Date.now()}`;
    const bookingId = Date.now();
    const cleanPatientPhone = String(patientPhone || '').trim();
    const certId = therapist.registrationNumber || therapist.platformCertId || `VN-TH-${tIdInt}`;

    const therapistSnapshot = {
      id: tIdInt,
      name: therapist.name,
      avatar: therapist.avatar || 'assets/doctor_avatar.png',
      phone: therapist.phone || '',
      specialty: therapist.specialty || 'Certified Ayurvedic Therapist',
      qualification: therapist.qualification || 'Certified Panchakarma Vaidya',
      experience: therapist.experience || '10+ years',
      registrationNumber: therapist.registrationNumber || '',
      platformCertId: therapist.platformCertId || `VN-TH-${tIdInt}`,
      therapies: therapist.therapies || []
    };

    const patientWaText = `Namaste ${String(patientName).trim()}! Your VedNidan Home Therapy Booking is CONFIRMED.\nTherapist: ${therapist.name} (Cert: ${certId}, Exp: ${therapistSnapshot.experience})\nContact: ${therapistSnapshot.phone || 'VedNidan Support'}\nTherapies: ${summaryTherapyType}\nSlot: ${date} at ${timeSlot}\nAmount: ₹${sessionFee} (${finalPaymentStatus})\nVisit OTP: ${otpCode} (Share ONLY when therapist reaches your address)\nBooking ID: #${bookingId}\nYou will receive another WhatsApp confirmation & live tracking link once the therapist accepts and leaves for your location.`;
    const therapistWaText = `VedNidan Alert — New Home Therapy Booking!\nPatient: ${String(patientName).trim()}${cleanPatientPhone ? ' (' + cleanPatientPhone + ')' : ''}\nSlot: ${date} at ${timeSlot}\nTherapies: ${summaryTherapyType}\nAddress: ${sessionAddress}\nBooking ID: #${bookingId}\nPlease open Provider Portal to ACCEPT this booking so the patient receives confirmation.`;

    const [patientWaLog, therapistWaLog] = await Promise.all([
      sendWhatsAppNotification({
        toPhone: cleanPatientPhone,
        recipientRole: 'patient',
        recipientName: String(patientName).trim(),
        eventType: 'therapist_booking_confirmed',
        message: patientWaText,
        bookingId
      }),
      sendWhatsAppNotification({
        toPhone: therapist.phone || '',
        recipientRole: 'therapist',
        recipientName: therapist.name,
        eventType: 'therapist_booking_alert',
        message: therapistWaText,
        bookingId
      })
    ]);

    const newBooking = {
      id: bookingId,
      therapistId: tIdInt,
      therapistName: therapist.name,
      therapistCertId: therapist.platformCertId || `VN-TH-${tIdInt}`,
      therapistRegNo: therapist.registrationNumber || '',
      therapistSnapshot,
      date,
      timeSlot,
      patientName: String(patientName).trim(),
      patientEmail: String(patientEmail).trim(),
      patientPhone: cleanPatientPhone,
      therapyType: summaryTherapyType,
      selectedTherapies: resolvedTherapies,
      visitFee,
      therapyTotal,
      originalAmount: grossTotal,
      promoCode: validPromo ? validPromo.promoCode : '',
      discountAmount,
      address: sessionAddress,
      amount: sessionFee,
      paymentMethod: finalPaymentMethod,
      paymentStatus: finalPaymentStatus,
      paymentId: finalPaymentId,
      status: "Confirmed",
      otpCode: otpCode,
      liveLocation: null,
      feedback: "",
      rating: 5,
      whatsappNotifications: {
        patientWaUrl: patientWaLog.waUrl,
        therapistWaUrl: therapistWaLog.waUrl,
        patientDispatched: patientWaLog.dispatchedAuto,
        therapistDispatched: therapistWaLog.dispatchedAuto
      },
      bookedAt: new Date().toISOString()
    };

    bookings.push(newBooking);
    saveLocalBookings(bookings);

    // Sync to Supabase if configured & ready
    if (isConfigured && supabase) {
      try {
        await supabase.from('therapist_bookings').insert({
          id: newBooking.id,
          therapist_id: tIdInt,
          therapist_name: therapist.name,
          date,
          time_slot: timeSlot,
          patient_name: patientName,
          patient_email: patientEmail,
          therapy_type: newBooking.therapyType,
          address: sessionAddress,
          status: 'Confirmed',
          otp_code: otpCode,
          feedback: "",
          rating: 5
        });
      } catch (err) {
        console.warn('[Supabase Sync therapist booking]', err.message);
      }
    }

    return res.status(201).json({
      success: true,
      message: 'Therapy session booked successfully!',
      booking: newBooking
    });

  } catch (error) {
    console.error('Therapist booking error:', error);
    res.status(500).json({ message: 'Error recording therapy session booking: ' + error.message });
  }
};

// =========================================================
// 4. POST /api/therapist-booking/feedback
//    Patient submits rating & review after session completion
// =========================================================
exports.submitPatientFeedback = async (req, res) => {
  try {
    const { bookingId, rating, feedback } = req.body;
    const bId = parseInt(bookingId);

    if (!bId) {
      return res.status(400).json({ message: 'Valid booking ID is required.' });
    }

    const bookings = getLocalBookings();
    const index = bookings.findIndex(b => b.id === bId);

    if (index === -1) {
      return res.status(404).json({ message: 'Booking not found.' });
    }

    const numericRating = Math.min(5, Math.max(1, parseInt(rating) || 5));
    bookings[index].patientRating = numericRating;
    bookings[index].patientFeedback = (feedback || '').trim();
    bookings[index].patientFeedbackAt = new Date().toISOString();

    saveLocalBookings(bookings);

    // Update therapist's average rating if therapist ID exists
    const therapistId = bookings[index].therapistId || bookings[index].therapist_id;
    if (therapistId) {
      try {
        const therapists = getLocalTherapists();
        const tIndex = therapists.findIndex(t => t.id === Number(therapistId));
        if (tIndex !== -1) {
          const currentRating = parseFloat(therapists[tIndex].rating) || 4.8;
          therapists[tIndex].rating = parseFloat(((currentRating * 4 + numericRating) / 5).toFixed(1));
          fs.writeFileSync(therapistsFilePath, JSON.stringify(therapists, null, 2));
        }
      } catch (e) {}
    }

    // Direct DB sync if pool is available
    if (pool && isPoolReady && isPoolReady()) {
      try {
        await pool.query(
          'UPDATE therapist_bookings SET feedback = $1, rating = $2 WHERE id = $3',
          [bookings[index].patientFeedback, numericRating, bId]
        );
      } catch (dbErr) {
        console.warn('[Feedback DB update notice]', dbErr.message);
      }
    }

    return res.json({
      success: true,
      message: 'Thank you for your valuable feedback! It has been recorded.',
      booking: bookings[index]
    });

  } catch (error) {
    console.error('Patient feedback error:', error);
    res.status(500).json({ message: 'Failed to record feedback: ' + error.message });
  }
};
