const fs = require('fs');
const path = require('path');
const { supabase, isConfigured, pool, isPoolReady } = require('../config/supabase');
const { normalizeDoctorRecord, sanitizePrice } = require('../utils/catalogDefaults');
const { sendWhatsAppNotification } = require('../utils/whatsappService');
const { validatePromoCodeForScope } = require('../utils/promotionsHelper');
const { resolveDoctorMeetLink, getPublicSiteOrigin } = require('../utils/googleMeetService');

const bookingsFilePath = path.join(__dirname, '../data/bookings.json');
const doctorsFilePath = path.join(__dirname, '../data/doctors.json');
const accountsFilePath = path.join(__dirname, '../data/provider_accounts.json');

const getLocalBookings = () => {
  if (!fs.existsSync(bookingsFilePath)) {
    fs.writeFileSync(bookingsFilePath, JSON.stringify([], null, 2));
    return [];
  }
  try {
    const jsonData = fs.readFileSync(bookingsFilePath, 'utf-8');
    return JSON.parse(jsonData);
  } catch (e) {
    return [];
  }
};

const saveLocalBookings = (bookings) => {
  fs.writeFileSync(bookingsFilePath, JSON.stringify(bookings, null, 2));
};

// Standard default doctor list
const localDoctors = [
  { id: 101, name: "Dr. Vasudev Shashtri", specialty: "Nadi Pariksha & Pulse Diagnosis", rating: 4.9, experience: "22 years", fee: 499, avatar: "assets/doctor_avatar.png" },
  { id: 102, name: "Dr. Ananya Mishra", specialty: "Ayurvedic Skincare & Hair Care Expert", rating: 4.8, experience: "14 years", fee: 499, avatar: "assets/doctor_avatar.png" },
  { id: 103, name: "Dr. Raghavan Nair", specialty: "Panchakarma & Chronic Pain Specialist", rating: 4.9, experience: "18 years", fee: 499, avatar: "assets/doctor_avatar.png" }
];

const getLocalDoctors = () => {
  let list = [];
  if (fs.existsSync(doctorsFilePath)) {
    try { list = JSON.parse(fs.readFileSync(doctorsFilePath, 'utf-8')); } catch (e) { list = [...localDoctors]; }
  } else {
    list = [...localDoctors];
  }

  // Cross-merge with any registered doctor accounts
  if (fs.existsSync(accountsFilePath)) {
    try {
      const accounts = JSON.parse(fs.readFileSync(accountsFilePath, 'utf-8'));
      accounts.filter(a => a.role === 'doctor').forEach(acc => {
        if (!list.some(d => d.id === acc.id || (d.email && acc.email && d.email.toLowerCase() === acc.email.toLowerCase()))) {
          list.push({
            id: acc.id,
            name: acc.name,
            email: acc.email,
            phone: acc.phone || '',
            qualification: acc.qualification || 'BAMS, Ayurvedic Physician',
            registrationNumber: acc.registrationNumber || '',
            platformCertId: acc.platformCertId || `VN-DOC-${acc.id}`,
            specialty: acc.specialty || 'General Ayurvedic Consultation',
            rating: acc.rating || 4.8,
            experience: acc.experience || '5 years',
            fee: acc.fee !== undefined ? acc.fee : 499,
            avatar: acc.avatar || 'assets/doctor_avatar.png'
          });
        }
      });
    } catch (e) {}
  }

  return list.map(normalizeDoctorRecord);
};

async function resolveDoctorsList() {
  const localList = getLocalDoctors();
  const byId = new Map(localList.map(d => [Number(d.id), d]));

  if (pool && isPoolReady && isPoolReady()) {
    try {
      const result = await pool.query('SELECT * FROM doctors ORDER BY id ASC');
      if (result.rowCount > 0) {
        result.rows.forEach(row => {
          const normalized = normalizeDoctorRecord(row);
          const idNum = Number(normalized.id);
          const existing = byId.get(idNum);
          if (existing) {
            byId.set(idNum, {
              ...normalized,
              ...existing,
              fee: normalized.fee !== undefined ? normalized.fee : existing.fee,
              registrationNumber: normalized.registrationNumber || existing.registrationNumber || '',
              platformCertId: normalized.platformCertId || existing.platformCertId || `VN-DOC-${idNum}`
            });
          } else {
            byId.set(idNum, normalized);
          }
        });
      }
    } catch (dbErr) {
      console.warn('[Booking resolveDoctorsList DB fallback]', dbErr.message);
    }
  }

  return Array.from(byId.values());
}

exports.getDoctors = async (req, res) => {
  try {
    const doctors = await resolveDoctorsList();
    res.json({ doctors });
  } catch (error) {
    console.error('Error fetching doctors:', error);
    res.status(500).json({ message: 'Error retrieving doctor list: ' + error.message });
  }
};

const timeSlots = ["09:00 AM", "10:00 AM", "11:00 AM", "02:00 PM", "03:00 PM", "04:00 PM", "05:00 PM"];

exports.getAvailableSlots = async (req, res) => {
  try {
    const { doctorId, date } = req.query;
    if (!doctorId || !date) {
      return res.status(400).json({ message: 'Doctor ID and Date are required' });
    }

    const docIdInt = Number(doctorId);

    // Read bookings (ignore cancelled bookings so cancelled slots can be re-booked)
    const bookings = getLocalBookings();
    const bookedTimes = bookings
      .filter(b => Number(b.doctorId) === docIdInt && b.date === date && b.status !== 'Cancelled')
      .map(b => b.timeSlot);

    const slotsStatus = timeSlots.map(time => ({
      time,
      isAvailable: !bookedTimes.includes(time)
    }));

    const doctors = await resolveDoctorsList();

    res.json({
      date,
      doctorId: docIdInt,
      slots: slotsStatus,
      doctors
    });

  } catch (error) {
    console.error('Error fetching slots:', error);
    res.status(500).json({ message: 'Error retrieving availability data: ' + error.message });
  }
};

exports.bookConsultation = async (req, res) => {
  try {
    const { 
      doctorId, 
      date, 
      timeSlot, 
      patientName, 
      patientEmail,
      patientPhone,
      symptom,
      promoCode,
      paymentMethod,
      paymentStatus,
      paymentId,
      amount
    } = req.body;

    if (!doctorId || !date || !timeSlot || !patientName || !patientEmail) {
      return res.status(400).json({ 
        message: 'All fields are required: Doctor, date, time slot, patient name, and email' 
      });
    }

    const docIdInt = Number(doctorId);
    const doctors = await resolveDoctorsList();
    const doctor = doctors.find(d => Number(d.id) === docIdInt);
    if (!doctor) {
      return res.status(404).json({ message: `Doctor with ID ${doctorId} not found in database.` });
    }

    const bookings = getLocalBookings();
    const isAlreadyBooked = bookings.some(b => 
      Number(b.doctorId) === docIdInt && 
      b.date === date && 
      b.timeSlot === timeSlot &&
      b.status !== 'Cancelled'
    );

    if (isAlreadyBooked) {
      return res.status(409).json({ 
        message: `The slot ${timeSlot} on ${date} for ${doctor.name} is already booked. Please choose another time slot.` 
      });
    }

    const baseFee = sanitizePrice(doctor.fee, 499);
    const validPromo = promoCode ? validatePromoCodeForScope(promoCode, 'doctor') : null;
    const discountAmount = validPromo ? Math.round((baseFee * validPromo.discountPercent) / 100) : 0;
    const bookingFee = Math.max(0, baseFee - discountAmount);
    const finalPaymentMethod = String(paymentMethod || 'UPI Direct').trim();
    const isPayLater = finalPaymentMethod.toLowerCase().includes('clinic') || finalPaymentMethod.toLowerCase().includes('cash');
    const finalPaymentStatus = bookingFee === 0 ? 'Free' : (paymentStatus || (isPayLater ? 'Pay at Clinic' : 'Paid'));
    const finalPaymentId = paymentId || `UPI-DOC-${Date.now()}`;
    const bookingId = Date.now();
    const cleanPatientPhone = String(patientPhone || '').trim();
    const { meetLink: docMeetLink, source: meetSource } = await resolveDoctorMeetLink(doctor, {
      bookingId,
      date,
      timeSlot,
      patientName,
      symptom
    });
    const siteOrigin = getPublicSiteOrigin(req);
    const trackJoinUrl = siteOrigin ? `${siteOrigin}/?trackBooking=${bookingId}` : '';

    const docRegDisplay = doctor.registrationNumber || doctor.platformCertId || `VN-DOC-${docIdInt}`;
    const docExpDisplay = doctor.experience || 'Certified Specialist';
    const patientSymptom = symptom ? String(symptom).trim() : 'General consultation';

    const meetLineForPatient = docMeetLink
      ? `Google Meet Video Call Link: ${docMeetLink}`
      : (trackJoinUrl ? `Join Consultation Room: ${trackJoinUrl}` : 'Open Track Session / My Activities on VedNidan to join your Google Meet.');
    const meetLineForDoctor = docMeetLink
      ? `Google Meet Video Call Link: ${docMeetLink}`
      : 'Open Provider Portal -> Select patient -> Create & share your Google Meet room.';

    const patientWaText =
      `Namaste ${String(patientName).trim()}! Your VedNidan Doctor Consultation is CONFIRMED.\n` +
      `Doctor: ${doctor.name}\n` +
      `Experience: ${docExpDisplay} | Reg. No: ${docRegDisplay}\n` +
      `Date & Time: ${date} at ${timeSlot}\n` +
      `Payment: ₹${bookingFee} (${finalPaymentStatus})\n` +
      `Booking ID: #${bookingId}\n` +
      `${meetLineForPatient}${trackJoinUrl && docMeetLink ? `\nLive Tracker: ${trackJoinUrl}` : ''}`;

    const doctorWaText =
      `VedNidan Alert — New Paid Consultation Booked!\n` +
      `Schedule: ${date} at ${timeSlot}\n` +
      `Patient Name: ${String(patientName).trim()}\n` +
      `Patient Contact: ${cleanPatientPhone || 'N/A'} | Email: ${String(patientEmail).trim()}\n` +
      `Patient Problem: ${patientSymptom}\n` +
      `Booking ID: #${bookingId}\n` +
      `${meetLineForDoctor}`;

    const [patientWaLog, doctorWaLog] = await Promise.all([
      sendWhatsAppNotification({
        toPhone: cleanPatientPhone,
        recipientRole: 'patient',
        recipientName: String(patientName).trim(),
        eventType: 'doctor_booking_confirmed',
        message: patientWaText,
        bookingId
      }),
      sendWhatsAppNotification({
        toPhone: doctor.phone || '',
        recipientRole: 'doctor',
        recipientName: doctor.name,
        eventType: 'doctor_booking_alert',
        message: doctorWaText,
        bookingId
      })
    ]);

    const newBooking = {
      id: bookingId,
      doctorId: docIdInt,
      doctorName: doctor.name,
      doctorPhone: doctor.phone || '',
      doctorRegNo: doctor.registrationNumber || doctor.platformCertId || '',
      doctorCertId: doctor.platformCertId || `VN-DOC-${docIdInt}`,
      date,
      timeSlot,
      patientName: String(patientName).trim(),
      patientEmail: String(patientEmail).trim(),
      patientPhone: cleanPatientPhone,
      symptom: symptom ? String(symptom).trim() : "General consultation",
      originalFee: baseFee,
      promoCode: validPromo ? validPromo.promoCode : '',
      discountAmount,
      amount: bookingFee,
      paymentMethod: finalPaymentMethod,
      paymentStatus: finalPaymentStatus,
      paymentId: finalPaymentId,
      status: "Scheduled",
      meetLink: docMeetLink,
      meetSource,
      trackUrl: trackJoinUrl,
      prescription: "",
      prescribedMedicines: [],
      prescribedTherapies: [],
      whatsappNotifications: {
        patientWaUrl: patientWaLog.waUrl,
        doctorWaUrl: doctorWaLog.waUrl,
        meetJoinWaUrl: docMeetLink ? patientWaLog.waUrl : '',
        patientDispatched: patientWaLog.dispatchedAuto,
        doctorDispatched: doctorWaLog.dispatchedAuto
      },
      bookedAt: new Date().toISOString()
    };

    bookings.push(newBooking);
    saveLocalBookings(bookings);

    // Sync to Supabase if configured & ready
    if (isConfigured && supabase) {
      try {
        await supabase.from('bookings').insert({
          id: newBooking.id,
          doctor_id: docIdInt,
          doctor_name: doctor.name,
          date,
          time_slot: timeSlot,
          patient_name: patientName,
          patient_email: patientEmail,
          symptom: newBooking.symptom,
          status: "Scheduled",
          prescription: "",
          video_room_id: newBooking.meetLink || `gmeet-pending-${newBooking.id}`
        });
      } catch (err) {
        console.warn('[Supabase Sync booking]', err.message);
      }
    }

    return res.status(201).json({
      success: true,
      message: 'Consultation slot booked successfully!',
      booking: newBooking
    });

  } catch (error) {
    console.error('Booking error:', error);
    res.status(500).json({ message: 'Error recording consultation booking: ' + error.message });
  }
};
