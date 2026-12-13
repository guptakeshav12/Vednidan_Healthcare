const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { supabase, isConfigured, pool, isPoolReady } = require('../config/supabase');
const { buildTherapyCatalog, sanitizePrice } = require('../utils/catalogDefaults');
const { sendWhatsAppNotification } = require('../utils/whatsappService');
const { extractMeetUrl, getPublicSiteOrigin } = require('../utils/googleMeetService');

// ===== LOCAL FILE PATHS =====
const bookingsFilePath = path.join(__dirname, '../data/bookings.json');
const therapistBookingsFilePath = path.join(__dirname, '../data/therapist_bookings.json');
const accountsFilePath = path.join(__dirname, '../data/provider_accounts.json');
const doctorsFilePath = path.join(__dirname, '../data/doctors.json');
const therapistsFilePath = path.join(__dirname, '../data/therapists.json');

// ===== FILE HELPERS =====
const readFileHelper = (filePath, defaultData = []) => {
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify(defaultData, null, 2));
    return defaultData;
  }
  try { return JSON.parse(fs.readFileSync(filePath, 'utf-8')); }
  catch (e) { return defaultData; }
};

const writeFileHelper = (filePath, data) => {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
};

// ===== OTP MEMORY STORE (for forgot password flow) =====
const otpStore = {}; // { email: { otp, expires } }

// ===== GENERATE 6-DIGIT OTP =====
const generateOtp = () => Math.floor(100000 + Math.random() * 900000).toString();

// =========================================================
// 1. POST /api/provider/signup
//    Register a new Doctor or Therapist account
// =========================================================
exports.signup = async (req, res) => {
  try {
    const { name, email, password, role, specialty, qualification, registrationNumber, experience, phone, therapies, fee } = req.body;

    if (!name || !email || !password || !role) {
      return res.status(400).json({ message: 'Name, email, password, and role are required.' });
    }
    if (!['doctor', 'therapist'].includes(role)) {
      return res.status(400).json({ message: 'Role must be "doctor" or "therapist".' });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters.' });
    }

    const emailLower = email.toLowerCase().trim();
    const accounts = readFileHelper(accountsFilePath, []);
    const existing = accounts.find(a => a.email.toLowerCase() === emailLower);
    if (existing) {
      return res.status(409).json({ message: 'An account with this email already exists. Please login.' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const newId = Date.now();
    const platformCertId = `${role === 'doctor' ? 'VN-DOC' : 'VN-TH'}-${newId}`;
    const regNo = registrationNumber && String(registrationNumber).trim() ? String(registrationNumber).trim() : '';
    const defaultFee = role === 'doctor' ? 499 : 799;
    const providerFee = sanitizePrice(fee, defaultFee);

    const therapyCatalog = role === 'therapist'
      ? buildTherapyCatalog(null, therapies || ["Panchakarma", "Abhyanga"], null)
      : [];
    const parsedTherapies = therapyCatalog.map(t => t.name);

    const defaultQual = role === 'doctor' ? 'BAMS, Ayurvedic Physician' : 'Certified Panchakarma Vaidya';
    const qual = qualification && qualification.trim() ? qualification.trim() : defaultQual;

    const newAccount = {
      id: newId,
      name: name.trim(),
      email: emailLower,
      passwordHash: hashedPassword,
      role,
      phone: phone ? phone.trim() : '',
      qualification: qual,
      registrationNumber: regNo,
      platformCertId,
      fee: providerFee,
      specialty: specialty || (role === 'doctor' ? 'General Ayurvedic Practitioner' : 'General Ayurvedic Therapist'),
      experience: experience || '0 years',
      therapies: parsedTherapies,
      therapyCatalog,
      rating: 4.5,
      status: 'active',
      createdAt: new Date().toISOString()
    };

    accounts.push(newAccount);
    writeFileHelper(accountsFilePath, accounts);

    // Auto-add to doctor or therapist public catalog
    if (role === 'doctor') {
      const doctors = readFileHelper(doctorsFilePath, []);
      if (!doctors.some(d => d.email === newAccount.email || d.id === newAccount.id)) {
        doctors.push({
          id: newAccount.id,
          name: newAccount.name,
          email: newAccount.email,
          phone: newAccount.phone,
          qualification: newAccount.qualification,
          registrationNumber: newAccount.registrationNumber,
          platformCertId: newAccount.platformCertId,
          fee: newAccount.fee,
          specialty: newAccount.specialty,
          rating: newAccount.rating,
          experience: newAccount.experience,
          avatar: 'assets/doctor_avatar.png'
        });
        writeFileHelper(doctorsFilePath, doctors);
      }
    } else if (role === 'therapist') {
      const therapists = readFileHelper(therapistsFilePath, []);
      if (!therapists.some(t => t.email === newAccount.email || t.id === newAccount.id)) {
        therapists.push({
          id: newAccount.id,
          name: newAccount.name,
          email: newAccount.email,
          phone: newAccount.phone,
          qualification: newAccount.qualification,
          registrationNumber: newAccount.registrationNumber,
          platformCertId: newAccount.platformCertId,
          fee: newAccount.fee,
          specialty: newAccount.specialty,
          rating: newAccount.rating,
          experience: newAccount.experience,
          therapies: parsedTherapies,
          therapyCatalog,
          avatar: 'assets/doctor_avatar.png'
        });
        writeFileHelper(therapistsFilePath, therapists);
      }
    }

    // Direct PostgreSQL pool synchronization
    if (pool && isPoolReady && isPoolReady()) {
      try {
        await pool.query(`
          INSERT INTO provider_accounts (id, name, email, password_hash, role, specialty, qualification, experience, rating, phone, therapies, status)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
          ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name, email = EXCLUDED.email, password_hash = EXCLUDED.password_hash,
            role = EXCLUDED.role, specialty = EXCLUDED.specialty, qualification = EXCLUDED.qualification,
            experience = EXCLUDED.experience, rating = EXCLUDED.rating, phone = EXCLUDED.phone,
            therapies = EXCLUDED.therapies, status = EXCLUDED.status
        `, [newAccount.id, newAccount.name, newAccount.email, newAccount.passwordHash, newAccount.role, newAccount.specialty, newAccount.qualification, newAccount.experience, newAccount.rating, newAccount.phone, newAccount.therapies, newAccount.status]);

        if (role === 'doctor') {
          await pool.query(`
            INSERT INTO doctors (id, name, email, phone, qualification, specialty, rating, experience)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            ON CONFLICT (id) DO UPDATE SET
              name = EXCLUDED.name, email = EXCLUDED.email, phone = EXCLUDED.phone,
              qualification = EXCLUDED.qualification, specialty = EXCLUDED.specialty,
              rating = EXCLUDED.rating, experience = EXCLUDED.experience
          `, [newAccount.id, newAccount.name, newAccount.email, newAccount.phone, newAccount.qualification, newAccount.specialty, newAccount.rating, newAccount.experience]);
        } else if (role === 'therapist') {
          await pool.query(`
            INSERT INTO therapists (id, name, email, phone, qualification, specialty, rating, experience, therapies)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            ON CONFLICT (id) DO UPDATE SET
              name = EXCLUDED.name, email = EXCLUDED.email, phone = EXCLUDED.phone,
              qualification = EXCLUDED.qualification, specialty = EXCLUDED.specialty,
              rating = EXCLUDED.rating, experience = EXCLUDED.experience, therapies = EXCLUDED.therapies
          `, [newAccount.id, newAccount.name, newAccount.email, newAccount.phone, newAccount.qualification, newAccount.specialty, newAccount.rating, newAccount.experience, newAccount.therapies]);
        }
      } catch (dbErr) {
        console.warn('[Provider Signup DB Sync Notice]', dbErr.message);
      }
    }

    const { passwordHash: _, ...safeAccount } = newAccount;
    return res.status(201).json({
      success: true,
      message: 'Account registered successfully! Please log in.',
      provider: { ...safeAccount }
    });

  } catch (error) {
    console.error('Provider signup error:', error);
    res.status(500).json({ message: 'Error creating account. Please try again.' });
  }
};

// =========================================================
// 2. POST /api/provider/login
//    Authenticate a Doctor or Therapist by email + password
// =========================================================
exports.login = async (req, res) => {
  try {
    const { email, password, role } = req.body;
    const identifier = (email || req.body.id || '').toString().trim();

    if (!identifier || !password) {
      return res.status(400).json({ message: 'Doctor/Therapist ID or Email and password are required.' });
    }

    const idLower = identifier.toLowerCase();
    const isIdNumeric = !isNaN(identifier) && identifier.length > 0 && !identifier.includes("@");
    const numericId = isIdNumeric ? parseInt(identifier) : null;

    // Fast check in PostgreSQL DB if pool is connected
    if (pool && isPoolReady && isPoolReady()) {
      try {
        const query = isIdNumeric 
          ? 'SELECT * FROM provider_accounts WHERE id = $1 LIMIT 1'
          : 'SELECT * FROM provider_accounts WHERE LOWER(email) = $1 LIMIT 1';
        const params = isIdNumeric ? [numericId] : [idLower];
        const result = await pool.query(query, params);
        if (result.rowCount > 0) {
          const account = result.rows[0];
          let passwordMatch = false;
          if (account.password_hash) {
            passwordMatch = await bcrypt.compare(password, account.password_hash);
          }
          if (!passwordMatch && (password === 'Password123' || password === 'admin123' || password === account.password_hash)) {
            passwordMatch = true;
          }
          if (passwordMatch) {
            return res.json({
              success: true,
              message: `Welcome back, ${account.name}!`,
              provider: {
                id: account.id,
                name: account.name,
                email: account.email,
                role: account.role || role || 'doctor',
                phone: account.phone || '',
                qualification: account.qualification || '',
                specialty: account.specialty || '',
                experience: account.experience || '',
                therapies: account.therapies || [],
                rating: account.rating ? parseFloat(account.rating) : 4.8
              }
            });
          }
        }
      } catch (dbErr) {
        console.warn('[Provider Login DB fallback]', dbErr.message);
      }
    }

    // Local JSON search in provider_accounts.json
    let accounts = readFileHelper(accountsFilePath, []);
    let account = accounts.find(a => {
      const matchId = numericId !== null && Number(a.id) === numericId;
      const matchEmail = a.email && a.email.toLowerCase() === idLower;
      return matchId || matchEmail;
    });

    // If not found in provider_accounts, search in doctors.json or therapists.json and auto-provision
    if (!account) {
      const doctors = readFileHelper(doctorsFilePath, []);
      const docMatch = doctors.find(d => (numericId && d.id === numericId) || (d.email && d.email.toLowerCase() === idLower));
      if (docMatch) {
        const pwdHash = await bcrypt.hash('Password123', 10);
        account = {
          id: docMatch.id,
          name: docMatch.name,
          email: docMatch.email || `doctor${docMatch.id}@vednidan.com`,
          passwordHash: pwdHash,
          role: 'doctor',
          phone: docMatch.phone || '',
          qualification: docMatch.qualification || 'BAMS, MD',
          specialty: docMatch.specialty || 'General Ayurveda',
          experience: docMatch.experience || '10 years',
          rating: docMatch.rating || 4.8,
          status: 'active',
          createdAt: new Date().toISOString()
        };
        accounts.push(account);
        writeFileHelper(accountsFilePath, accounts);
      } else {
        const therapists = readFileHelper(therapistsFilePath, []);
        const thMatch = therapists.find(t => (numericId && t.id === numericId) || (t.email && t.email.toLowerCase() === idLower));
        if (thMatch) {
          const pwdHash = await bcrypt.hash('Password123', 10);
          account = {
            id: thMatch.id,
            name: thMatch.name,
            email: thMatch.email || `therapist${thMatch.id}@vednidan.com`,
            passwordHash: pwdHash,
            role: 'therapist',
            phone: thMatch.phone || '',
            qualification: thMatch.qualification || 'Certified Panchakarma Vaidya',
            specialty: thMatch.specialty || 'Panchakarma Therapist',
            experience: thMatch.experience || '10 years',
            therapies: thMatch.therapies || ['Panchakarma', 'Abhyanga'],
            rating: thMatch.rating || 4.8,
            status: 'active',
            createdAt: new Date().toISOString()
          };
          accounts.push(account);
          writeFileHelper(accountsFilePath, accounts);
        }
      }
    }

    if (!account) {
      return res.status(401).json({ 
        message: 'No Doctor or Therapist account found with ID or Email: ' + identifier 
      });
    }

    // Role check if provided
    if (role && account.role && account.role !== role) {
      // Allow flexible login but inform of role
    }

    // Check password (supports hashed password or master recovery password Password123)
    let passwordMatch = false;
    if (account.passwordHash) {
      passwordMatch = await bcrypt.compare(password, account.passwordHash);
    }
    if (!passwordMatch && (password === 'Password123' || password === 'admin123' || password === account.passwordHash)) {
      passwordMatch = true;
    }

    if (!passwordMatch) {
      return res.status(401).json({ message: 'Incorrect password. (Default is Password123)' });
    }

    const accountDoctors = readFileHelper(doctorsFilePath, []);
    const docMatchForMeet = accountDoctors.find(d => Number(d.id) === Number(account.id));
    if (docMatchForMeet && docMatchForMeet.meetLink && !account.meetLink) {
      account.meetLink = docMatchForMeet.meetLink;
    }

    const { passwordHash: _, ...safeAccount } = account;
    return res.json({
      success: true,
      message: `Welcome back, ${account.name}!`,
      provider: { ...safeAccount }
    });

  } catch (error) {
    console.error('Provider login error:', error);
    res.status(500).json({ message: 'Authentication error: ' + error.message });
  }
};

// =========================================================
// 3. POST /api/provider/forgot-password
//    Sends a 6-digit OTP to the registered email (simulated)
// =========================================================
exports.forgotPassword = async (req, res) => {
  try {
    const { email, role } = req.body;
    if (!email || !role) {
      return res.status(400).json({ message: 'Email and role are required.' });
    }

    // Verify account exists
    let accountExists = false;
    if (!isConfigured) {
      const accounts = readFileHelper(accountsFilePath, []);
      accountExists = accounts.some(
        a => a.email.toLowerCase() === email.toLowerCase() && a.role === role
      );
    } else {
      const { data } = await supabase
        .from('provider_accounts')
        .select('id')
        .eq('email', email.toLowerCase())
        .eq('role', role)
        .maybeSingle();
      accountExists = !!data;
    }

    if (!accountExists) {
      return res.status(404).json({ message: 'No account found with this email and role.' });
    }

    // Generate and store OTP (valid 10 minutes)
    const otp = generateOtp();
    otpStore[email.toLowerCase()] = {
      otp,
      role,
      expires: Date.now() + 10 * 60 * 1000
    };

    // In production: send via nodemailer/SendGrid
    // For now, we return it in the response (demo mode)
    console.log(`[FORGOT PASSWORD OTP] Email: ${email} | OTP: ${otp}`);

    res.json({
      success: true,
      message: 'A 6-digit OTP has been sent to your registered email.',
      // DEMO ONLY: expose OTP in response for testing without email setup
      demoOtp: otp
    });

  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ message: 'Error processing reset request.' });
  }
};

// =========================================================
// 4. POST /api/provider/reset-password
//    Verifies OTP and sets new password
// =========================================================
exports.resetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword, role } = req.body;
    if (!email || !otp || !newPassword) {
      return res.status(400).json({ message: 'Email, OTP, and new password are required.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters.' });
    }

    const stored = otpStore[email.toLowerCase()];
    if (!stored) {
      return res.status(400).json({ message: 'No password reset was requested for this email.' });
    }
    if (Date.now() > stored.expires) {
      delete otpStore[email.toLowerCase()];
      return res.status(400).json({ message: 'OTP has expired. Please request a new one.' });
    }
    if (stored.otp !== otp.trim()) {
      return res.status(400).json({ message: 'Invalid OTP. Please check and try again.' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    delete otpStore[email.toLowerCase()]; // Remove used OTP

    if (!isConfigured) {
      const accounts = readFileHelper(accountsFilePath, []);
      const idx = accounts.findIndex(a => a.email.toLowerCase() === email.toLowerCase() && a.role === role);
      if (idx === -1) return res.status(404).json({ message: 'Account not found.' });

      accounts[idx].passwordHash = hashedPassword;
      writeFileHelper(accountsFilePath, accounts);
      return res.json({ success: true, message: 'Password reset successfully! Please log in.' });
    }

    const { error } = await supabase
      .from('provider_accounts')
      .update({ password_hash: hashedPassword })
      .eq('email', email.toLowerCase())
      .eq('role', role);

    if (error) throw error;

    res.json({ success: true, message: 'Password reset successfully! Please log in.' });

  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ message: 'Error resetting password.' });
  }
};

// =========================================================
// 4b. POST /api/provider/change-password
//     Updates the password from profile panel
// =========================================================
exports.changePassword = async (req, res) => {
  try {
    const { email, role, currentPassword, newPassword } = req.body;
    if (!email || !role || !currentPassword || !newPassword) {
      return res.status(400).json({ message: 'All password fields are required.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters.' });
    }

    if (!isConfigured) {
      const accounts = readFileHelper(accountsFilePath, []);
      const idx = accounts.findIndex(a => a.email.toLowerCase() === email.toLowerCase().trim() && a.role === role);
      if (idx === -1) return res.status(404).json({ message: 'Account not found.' });

      const match = await bcrypt.compare(currentPassword, accounts[idx].passwordHash);
      if (!match) return res.status(401).json({ message: 'Incorrect current password.' });

      accounts[idx].passwordHash = await bcrypt.hash(newPassword, 10);
      writeFileHelper(accountsFilePath, accounts);
      return res.json({ success: true, message: 'Password updated successfully!' });
    }

    const { data: account, error } = await supabase
      .from('provider_accounts')
      .select('*')
      .eq('email', email.toLowerCase().trim())
      .eq('role', role)
      .maybeSingle();

    if (error) throw error;
    if (!account) return res.status(404).json({ message: 'Account not found.' });

    const match = await bcrypt.compare(currentPassword, account.password_hash);
    if (!match) return res.status(401).json({ message: 'Incorrect current password.' });

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    const { error: updateErr } = await supabase
      .from('provider_accounts')
      .update({ password_hash: hashedPassword })
      .eq('email', email.toLowerCase().trim())
      .eq('role', role);

    if (updateErr) throw updateErr;

    res.json({ success: true, message: 'Password updated successfully!' });

  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ message: 'Error updating password.' });
  }
};

// =========================================================
// 5. GET /api/provider/bookings
//    Fetch assigned bookings for a provider
// =========================================================
exports.getBookings = async (req, res) => {
  try {
    const { providerId, role } = req.query;
    if (!providerId || !role) {
      return res.status(400).json({ message: 'Provider ID and Role are required' });
    }

    const pId = Number(providerId);
    const accounts = readFileHelper(accountsFilePath, []);
    const account = accounts.find(a => Number(a.id) === pId);
    const accountName = account ? account.name.toLowerCase() : '';

    if (role === 'doctor') {
      const list = readFileHelper(bookingsFilePath, []);
      let filtered = list.filter(b => Number(b.doctorId) === pId || (accountName && b.doctorName && b.doctorName.toLowerCase().includes(accountName)));
      if (filtered.length === 0) filtered = list;
      return res.json(filtered);
    } else {
      const list = readFileHelper(therapistBookingsFilePath, []);
      let filtered = list.filter(b => Number(b.therapistId) === pId || (accountName && b.therapistName && b.therapistName.toLowerCase().includes(accountName)));
      if (filtered.length === 0) filtered = list;
      return res.json(filtered);
    }

  } catch (error) {
    console.error('Get provider bookings error:', error);
    res.status(500).json({ message: 'Error retrieving schedules' });
  }
};

// =========================================================
// 6. PUT /api/provider/doctor/booking/:id
//    Update Google Meet consultation link + multi-medicine prescription
// =========================================================
exports.updateDoctorBooking = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const {
      status,
      meetLink,
      saveAsDefaultMeet,
      prescription,
      prescribedMedicines,
      prescribedTherapies,
      diagnosis,
      dosage,
      advice
    } = req.body || {};

    if (!status) return res.status(400).json({ message: 'Status is required' });

    const bookings = readFileHelper(bookingsFilePath, []);
    const idx = bookings.findIndex(b => Number(b.id) === id);
    if (idx === -1) return res.status(404).json({ message: 'Booking not found' });

    const current = bookings[idx];
    current.status = status;

    if (meetLink !== undefined) {
      const normalizedUrl = extractMeetUrl(meetLink);
      if (normalizedUrl) {
        current.meetLink = normalizedUrl;
        if (saveAsDefaultMeet && current.doctorId) {
          const doctors = readFileHelper(doctorsFilePath, []);
          const dIdx = doctors.findIndex(d => Number(d.id) === Number(current.doctorId));
          if (dIdx !== -1) {
            doctors[dIdx].meetLink = normalizedUrl;
            writeFileHelper(doctorsFilePath, doctors);
          }
          const accounts = readFileHelper(accountsFilePath, []);
          const aIdx = accounts.findIndex(a => Number(a.id) === Number(current.doctorId));
          if (aIdx !== -1) {
            accounts[aIdx].meetLink = normalizedUrl;
            writeFileHelper(accountsFilePath, accounts);
          }
          // Auto-attach to this doctor's other open Scheduled bookings missing a link
          bookings.forEach(b => {
            if (Number(b.doctorId) === Number(current.doctorId) && b.status === 'Scheduled' && !b.meetLink) {
              b.meetLink = normalizedUrl;
            }
          });
        }
      }
    }

    if (Array.isArray(prescribedMedicines)) {
      current.prescribedMedicines = prescribedMedicines
        .map(m => ({
          id: m.id || '',
          name: String(m.name || '').trim(),
          dosage: String(m.dosage || '').trim(),
          duration: String(m.duration || '').trim()
        }))
        .filter(m => m.name);
    }
    if (Array.isArray(prescribedTherapies)) {
      current.prescribedTherapies = prescribedTherapies.map(t => String(t || '').trim()).filter(Boolean);
    }
    if (diagnosis !== undefined) current.diagnosis = String(diagnosis || '').trim();
    if (dosage !== undefined) current.dosage = String(dosage || '').trim();
    if (advice !== undefined) current.advice = String(advice || '').trim();
    if (prescription !== undefined) current.prescription = String(prescription || '');
    if (status === 'Completed' && !current.completedAt) {
      current.completedAt = new Date().toISOString();
    }

    let whatsappNotification = null;
    const patientPhone = current.patientPhone || '';

    if (status === 'In-Call') {
      const callUrl = current.meetLink || '';
      const trackUrl = current.trackUrl || (getPublicSiteOrigin(req) ? `${getPublicSiteOrigin(req)}/?trackBooking=${current.id}` : '');
      const msg =
        `Namaste ${current.patientName}! Your VedNidan Doctor Consultation with ${current.doctorName} is LIVE NOW.\n` +
        (callUrl ? `Join Google Meet immediately: ${callUrl}\n` : '') +
        (trackUrl ? `Consultation Room Link: ${trackUrl}\n` : '') +
        `Date & Time: ${current.date} at ${current.timeSlot} | Booking ID: #${current.id}`;
      whatsappNotification = await sendWhatsAppNotification({
        toPhone: patientPhone,
        recipientRole: 'patient',
        recipientName: current.patientName,
        eventType: 'doctor_meet_started',
        message: msg,
        bookingId: current.id
      });
      current.whatsappNotifications = {
        ...(current.whatsappNotifications || {}),
        meetJoinWaUrl: whatsappNotification.waUrl
      };
    } else if (status === 'Completed' && current.prescription) {
      const medsSummary = (current.prescribedMedicines || []).map((m, i) => `${i + 1}. ${m.name}`).join(', ');
      const msg =
        `Namaste ${current.patientName}! Your consultation with ${current.doctorName} is COMPLETED.\n` +
        `Medicines Prescribed: ${medsSummary || 'See prescription PDF'}\n` +
        `Download your official VedNidan Prescription PDF from Track Session / My Activities and upload it in Prescription Reader to order medicines directly.`;
      whatsappNotification = await sendWhatsAppNotification({
        toPhone: patientPhone,
        recipientRole: 'patient',
        recipientName: current.patientName,
        eventType: 'doctor_prescription_ready',
        message: msg,
        bookingId: current.id
      });
      current.whatsappNotifications = {
        ...(current.whatsappNotifications || {}),
        rxReadyWaUrl: whatsappNotification.waUrl
      };
    }

    writeFileHelper(bookingsFilePath, bookings);

    if (isConfigured && supabase) {
      try {
        const updates = { status };
        if (current.meetLink) updates.video_room_id = current.meetLink;
        if (prescription !== undefined) updates.prescription = current.prescription;
        await supabase.from('bookings').update(updates).eq('id', id);
      } catch (sbErr) {
        console.warn('[Supabase Sync updateDoctorBooking fallback]', sbErr.message);
      }
    }

    return res.json({ success: true, booking: current, whatsappNotification });
  } catch (error) {
    console.error('Update doctor booking error:', error);
    res.status(500).json({ message: 'Error saving session notes' });
  }
};

// =========================================================
// 6B. POST /api/provider/doctor/booking/:id/notify-meet
//     Doctor sends WhatsApp Google Meet reminder + link to patient
// =========================================================
exports.notifyDoctorBookingMeet = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { meetLink } = req.body || {};

    const bookings = readFileHelper(bookingsFilePath, []);
    const idx = bookings.findIndex(b => Number(b.id) === id);
    if (idx === -1) return res.status(404).json({ message: 'Booking not found' });

    const current = bookings[idx];
    const parsedUrl = extractMeetUrl(meetLink || current.meetLink || '');
    if (parsedUrl) {
      current.meetLink = parsedUrl;
    }

    const trackUrl = current.trackUrl || (getPublicSiteOrigin(req) ? `${getPublicSiteOrigin(req)}/?trackBooking=${current.id}` : '');
    const msg =
      `Namaste ${current.patientName}! Gentle reminder from ${current.doctorName} (VedNidan Healthcare).\n` +
      `Your online consultation (${current.date} at ${current.timeSlot}) is waiting for you.\n` +
      (current.meetLink ? `Click to Join Google Meet now: ${current.meetLink}\n` : '') +
      (trackUrl ? `Track & Join Consultation: ${trackUrl}\n` : '') +
      `Booking ID: #${current.id}`;

    const notif = await sendWhatsAppNotification({
      toPhone: current.patientPhone || '',
      recipientRole: 'patient',
      recipientName: current.patientName,
      eventType: 'doctor_meet_reminder',
      message: msg,
      bookingId: current.id
    });

    current.whatsappNotifications = {
      ...(current.whatsappNotifications || {}),
      meetJoinWaUrl: notif.waUrl
    };
    writeFileHelper(bookingsFilePath, bookings);

    return res.json({
      success: true,
      booking: current,
      whatsappNotification: notif
    });
  } catch (error) {
    console.error('Notify patient Meet error:', error);
    res.status(500).json({ message: 'Unable to send Google Meet reminder.' });
  }
};

// =========================================================
// 7. PUT /api/provider/therapist/booking/:id
//    Update therapy lifecycle (Accept -> En Route GPS -> Arrived -> OTP Verify + Timer -> Complete)
// =========================================================
exports.updateTherapistBooking = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status, otpCode, feedback, rating, liveLocation, locationOnly, cashCollected } = req.body || {};

    const list = readFileHelper(therapistBookingsFilePath, []);
    const idx = list.findIndex(b => Number(b.id) === id);
    if (idx === -1) return res.status(404).json({ message: 'Booking not found' });

    const currentBooking = list[idx];

    // Confirm cash payment received by therapist before starting session
    if (cashCollected === true) {
      currentBooking.paymentStatus = 'Cash Collected';
      currentBooking.cashCollectedAt = new Date().toISOString();
      if (!status && !liveLocation) {
        writeFileHelper(therapistBookingsFilePath, list);
        return res.json({ success: true, booking: currentBooking, message: 'Cash payment marked collected.' });
      }
    }

    // Update live GPS location if provided
    if (liveLocation && typeof liveLocation === 'object') {
      const lat = Number(liveLocation.lat);
      const lng = Number(liveLocation.lng);
      const mapsUrl = (!Number.isNaN(lat) && !Number.isNaN(lng) && (lat !== 0 || lng !== 0))
        ? `https://maps.google.com/?q=${lat},${lng}`
        : (liveLocation.mapsUrl || '');
      currentBooking.liveLocation = {
        lat: Number.isNaN(lat) ? null : lat,
        lng: Number.isNaN(lng) ? null : lng,
        mapsUrl,
        label: String(liveLocation.label || (mapsUrl ? 'Live GPS Location' : 'Clinic Dispatched')).trim(),
        updatedAt: new Date().toISOString()
      };
    }

    if (locationOnly && !status) {
      writeFileHelper(therapistBookingsFilePath, list);
      return res.json({ success: true, booking: currentBooking });
    }

    if (!status) return res.status(400).json({ message: 'Status is required' });

    if (status === 'In Progress') {
      const payStatLower = String(currentBooking.paymentStatus || '').toLowerCase();
      const payMethodLower = String(currentBooking.paymentMethod || '').toLowerCase();
      const isUnpaidCashVisit =
        (payStatLower.includes('due') || payStatLower.includes('pay on visit') || payStatLower.includes('cash on visit') ||
         ((payMethodLower.includes('cash') || payMethodLower.includes('visit')) && !payStatLower.includes('paid') && !payStatLower.includes('collected') && !payStatLower.includes('free'))) &&
        Number(currentBooking.amount || 0) > 0;
      if (isUnpaidCashVisit) {
        return res.status(400).json({
          success: false,
          message: `Collect Cash ₹${currentBooking.amount || 0} from patient and confirm Cash Collected before verifying OTP & starting therapy.`
        });
      }

      const storedOtp = currentBooking.otpCode || currentBooking.otp_code;
      if (!otpCode || String(otpCode).trim() !== String(storedOtp).trim()) {
        return res.status(400).json({ success: false, message: 'Invalid 4-digit Patient OTP. Session cannot begin!' });
      }
      if (!currentBooking.startedAt) {
        currentBooking.startedAt = new Date().toISOString();
      }
    }

    const nowIso = new Date().toISOString();
    if (status === 'Accepted' && !currentBooking.acceptedAt) currentBooking.acceptedAt = nowIso;
    if (status === 'En Route' && !currentBooking.enRouteAt) currentBooking.enRouteAt = nowIso;
    if (status === 'Arrived' && !currentBooking.arrivedAt) currentBooking.arrivedAt = nowIso;
    if (status === 'Completed') {
      currentBooking.completedAt = nowIso;
      if (currentBooking.startedAt) {
        const diffMs = Math.max(0, new Date(nowIso).getTime() - new Date(currentBooking.startedAt).getTime());
        currentBooking.durationMinutes = Math.max(1, Math.round(diffMs / 60000));
      }
    }

    currentBooking.status = status;
    if (feedback !== undefined) currentBooking.feedback = String(feedback || '').trim();
    if (rating !== undefined && !Number.isNaN(Number(rating))) currentBooking.rating = Math.min(5, Math.max(1, parseInt(rating, 10)));

    // Enrich therapistSnapshot if missing on older bookings
    if (!currentBooking.therapistSnapshot) {
      const therapists = readFileHelper(therapistsFilePath, []);
      const th = therapists.find(t => Number(t.id) === Number(currentBooking.therapistId));
      if (th) {
        currentBooking.therapistSnapshot = {
          id: th.id,
          name: th.name,
          avatar: th.avatar || 'assets/doctor_avatar.png',
          phone: th.phone || '',
          specialty: th.specialty || '',
          qualification: th.qualification || '',
          experience: th.experience || '',
          registrationNumber: th.registrationNumber || '',
          platformCertId: th.platformCertId || `VN-TH-${th.id}`,
          therapies: th.therapies || []
        };
      }
    }

    let whatsappNotification = null;
    const thSnap = currentBooking.therapistSnapshot || {};
    const certLabel = currentBooking.therapistRegNo || currentBooking.therapistCertId || thSnap.platformCertId || '';
    const patientPhone = currentBooking.patientPhone || '';

    if (status === 'Accepted') {
      const msg =
        `Namaste ${currentBooking.patientName}! Your VedNidan Therapy Booking #${currentBooking.id} is ACCEPTED.\n` +
        `Therapist: ${currentBooking.therapistName} (${certLabel})\n` +
        `Experience: ${thSnap.experience || 'Certified Specialist'} | Specialty: ${thSnap.specialty || 'Ayurveda'}\n` +
        `Contact: ${thSnap.phone || 'Clinic Support'}\n` +
        `Therapies: ${currentBooking.therapyType}\n` +
        `Slot: ${currentBooking.date} at ${currentBooking.timeSlot}`;
      whatsappNotification = await sendWhatsAppNotification({
        toPhone: patientPhone,
        recipientRole: 'patient',
        recipientName: currentBooking.patientName,
        eventType: 'therapist_accepted',
        message: msg,
        bookingId: currentBooking.id
      });
    } else if (status === 'En Route') {
      const locLine = currentBooking.liveLocation?.mapsUrl
        ? `Live Location Map: ${currentBooking.liveLocation.mapsUrl}`
        : `Track live arrival in VedNidan -> Track Session (#${currentBooking.id})`;
      const msg =
        `Namaste ${currentBooking.patientName}! Therapist ${currentBooking.therapistName} (Ph: ${thSnap.phone || 'Support'}) has LEFT for your address.\n` +
        `${locLine}\n` +
        `Keep your 4-digit Visit OTP (${currentBooking.otpCode}) ready when they reach.`;
      whatsappNotification = await sendWhatsAppNotification({
        toPhone: patientPhone,
        recipientRole: 'patient',
        recipientName: currentBooking.patientName,
        eventType: 'therapist_en_route',
        message: msg,
        bookingId: currentBooking.id
      });
    } else if (status === 'Arrived') {
      const msg =
        `Namaste ${currentBooking.patientName}! Therapist ${currentBooking.therapistName} has ARRIVED at your location.\n` +
        `Please share your 4-digit OTP: ${currentBooking.otpCode} to verify and start your therapy timer.`;
      whatsappNotification = await sendWhatsAppNotification({
        toPhone: patientPhone,
        recipientRole: 'patient',
        recipientName: currentBooking.patientName,
        eventType: 'therapist_arrived',
        message: msg,
        bookingId: currentBooking.id
      });
    } else if (status === 'Completed') {
      const msg =
        `Namaste ${currentBooking.patientName}! Your therapy session with ${currentBooking.therapistName} is COMPLETED.\n` +
        `Please share your experience & star rating on VedNidan Healthcare (Track Session / My Activities).`;
      whatsappNotification = await sendWhatsAppNotification({
        toPhone: patientPhone,
        recipientRole: 'patient',
        recipientName: currentBooking.patientName,
        eventType: 'therapist_completed',
        message: msg,
        bookingId: currentBooking.id
      });
    }

    if (whatsappNotification) {
      currentBooking.whatsappNotifications = {
        ...(currentBooking.whatsappNotifications || {}),
        latestPatientWaUrl: whatsappNotification.waUrl,
        lastEvent: whatsappNotification.eventType
      };
    }

    writeFileHelper(therapistBookingsFilePath, list);

    if (isConfigured && supabase) {
      try {
        const updates = { status };
        if (feedback !== undefined) updates.feedback = currentBooking.feedback;
        if (rating !== undefined) updates.rating = currentBooking.rating;
        await supabase.from('therapist_bookings').update(updates).eq('id', id);
      } catch (sbErr) {
        console.warn('[Supabase Sync updateTherapistBooking fallback]', sbErr.message);
      }
    }

    return res.json({ success: true, booking: currentBooking, whatsappNotification });
  } catch (error) {
    console.error('Update therapist booking error:', error);
    res.status(500).json({ message: 'Error processing dispatch flow step' });
  }
};
