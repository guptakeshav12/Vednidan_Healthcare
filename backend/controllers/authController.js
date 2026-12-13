const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const { pool } = require('../config/supabase');

const usersFilePath = path.join(__dirname, '../data/users.json');

// In-memory stores for phone OTP verification & short-lived verification tokens
const phoneOtpStore = new Map(); // normalizedPhone -> { otp, expires, attempts, sentAt }
const verifiedPhoneTokens = new Map(); // token -> { phone, expires }

let pgUsersPhoneReady = false;

const getLocalUsers = () => {
  if (!fs.existsSync(usersFilePath)) {
    fs.writeFileSync(usersFilePath, JSON.stringify([], null, 2));
    return [];
  }
  try {
    const jsonData = fs.readFileSync(usersFilePath, 'utf-8');
    return JSON.parse(jsonData);
  } catch { return []; }
};

const saveLocalUsers = (users) => {
  fs.writeFileSync(usersFilePath, JSON.stringify(users, null, 2));
};

// Normalize Indian/standard mobile numbers into clean 10 digits when applicable
function normalizePhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

function isValidPhone(normalized) {
  return /^\d{10,15}$/.test(normalized);
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function ensurePgPhoneColumns() {
  if (!pool || pgUsersPhoneReady) return;
  try {
    await pool.query(`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS phone VARCHAR(20),
      ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN DEFAULT false
    `);
    pgUsersPhoneReady = true;
  } catch {
    // Non-fatal: DB pool may be idle/unavailable in local JSON fallback mode
  }
}

async function sendFast2SmsOtp(phone10, otp) {
  const apiKey = process.env.FAST2SMS_API_KEY;
  if (!apiKey || !/^\d{10}$/.test(phone10)) return false;

  const payload = JSON.stringify({
    route: 'otp',
    variables_values: otp,
    numbers: phone10
  });

  return new Promise((resolve) => {
    const req = https.request({
      hostname: 'www.fast2sms.com',
      path: '/dev/bulkV2',
      method: 'POST',
      headers: {
        authorization: apiKey,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      },
      timeout: 5000
    }, (resp) => {
      let body = '';
      resp.on('data', chunk => { body += chunk; });
      resp.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          resolve(Boolean(parsed && parsed.return));
        } catch {
          resolve(false);
        }
      });
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.write(payload);
    req.end();
  });
}

function pruneExpiredOtpEntries() {
  const now = Date.now();
  for (const [k, v] of phoneOtpStore.entries()) {
    if (v.expires < now) phoneOtpStore.delete(k);
  }
  for (const [k, v] of verifiedPhoneTokens.entries()) {
    if (v.expires < now) verifiedPhoneTokens.delete(k);
  }
}

// ──────────────────────────────────────────────────────────────────────────────
// SEND MOBILE OTP (Step 1 of Signup Phone Authentication)
// ──────────────────────────────────────────────────────────────────────────────
exports.sendOtp = async (req, res) => {
  try {
    pruneExpiredOtpEntries();
    const phone = normalizePhone(req.body.phone);

    if (!isValidPhone(phone)) {
      return res.status(400).json({ message: 'Please enter a valid 10-digit mobile number' });
    }

    // Prevent sending OTP for an already-registered phone number
    let phoneExists = false;
    if (pool) {
      try {
        await ensurePgPhoneColumns();
        const checkPhone = await pool.query('SELECT id FROM users WHERE phone = $1 LIMIT 1', [phone]);
        if (checkPhone.rowCount > 0) phoneExists = true;
      } catch {
        // Fall through to local JSON check
      }
    }
    if (!phoneExists) {
      const localUsers = getLocalUsers();
      phoneExists = localUsers.some(u => normalizePhone(u.phone) === phone);
    }
    if (phoneExists) {
      return res.status(409).json({ message: 'This mobile number is already registered. Please log in.' });
    }

    const existing = phoneOtpStore.get(phone);
    if (existing && Date.now() - existing.sentAt < 20 * 1000) {
      const waitSec = Math.ceil((20 * 1000 - (Date.now() - existing.sentAt)) / 1000);
      return res.status(429).json({ message: `Please wait ${waitSec}s before resending OTP` });
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    phoneOtpStore.set(phone, {
      otp,
      expires: Date.now() + 10 * 60 * 1000, // 10 minutes
      attempts: 0,
      sentAt: Date.now()
    });

    const smsSent = await sendFast2SmsOtp(phone, otp);
    console.log(`[SIGNUP MOBILE OTP] Phone: ${phone} | OTP: ${otp} | SMS Gateway: ${smsSent ? 'SENT' : 'DEMO'}`);

    const responsePayload = {
      success: true,
      phone,
      message: smsSent
        ? `6-digit OTP sent via SMS to +91 ${phone}`
        : `6-digit OTP generated for +91 ${phone}`
    };

    // Expose demoOtp only when external SMS gateway is not active
    if (!smsSent) {
      responsePayload.demoOtp = otp;
    }

    return res.json(responsePayload);
  } catch (error) {
    console.error('[Send OTP Error]', error);
    return res.status(500).json({ message: 'Unable to send OTP right now. Please try again.' });
  }
};

// ──────────────────────────────────────────────────────────────────────────────
// VERIFY MOBILE OTP (Step 2 of Signup Phone Authentication)
// ──────────────────────────────────────────────────────────────────────────────
exports.verifyOtp = async (req, res) => {
  try {
    pruneExpiredOtpEntries();
    const phone = normalizePhone(req.body.phone);
    const otpInput = String(req.body.otp || '').trim();

    if (!isValidPhone(phone) || !/^\d{6}$/.test(otpInput)) {
      return res.status(400).json({ message: 'Valid mobile number and 6-digit OTP are required' });
    }

    const record = phoneOtpStore.get(phone);
    if (!record) {
      return res.status(400).json({ message: 'No active OTP found. Please click Send OTP first.' });
    }

    if (Date.now() > record.expires) {
      phoneOtpStore.delete(phone);
      return res.status(400).json({ message: 'OTP has expired. Please request a new OTP.' });
    }

    if (record.attempts >= 5) {
      phoneOtpStore.delete(phone);
      return res.status(429).json({ message: 'Too many invalid attempts. Please request a new OTP.' });
    }

    if (record.otp !== otpInput) {
      record.attempts += 1;
      return res.status(400).json({ message: 'Invalid OTP. Please check and try again.' });
    }

    phoneOtpStore.delete(phone);

    const verificationToken = crypto.randomBytes(24).toString('hex');
    verifiedPhoneTokens.set(verificationToken, {
      phone,
      expires: Date.now() + 15 * 60 * 1000 // Valid 15 minutes to finish registration
    });

    return res.json({
      success: true,
      message: 'Mobile number verified successfully!',
      phone,
      verificationToken
    });
  } catch (error) {
    console.error('[Verify OTP Error]', error);
    return res.status(500).json({ message: 'Error verifying OTP. Please try again.' });
  }
};

// ──────────────────────────────────────────────────────────────────────────────
// SIGN UP (Full Name + Verified Phone + Email + Password + Confirm Password)
// ──────────────────────────────────────────────────────────────────────────────
exports.signup = async (req, res) => {
  try {
    pruneExpiredOtpEntries();
    const { name, phone, email, password, confirmPassword, verificationToken } = req.body;

    const trimmedName = String(name || '').trim();
    const normalizedPhone = normalizePhone(phone);
    const emailLower = String(email || '').toLowerCase().trim();

    if (!trimmedName || trimmedName.length < 2) {
      return res.status(400).json({ message: 'Please enter your full name (at least 2 characters)' });
    }
    if (!isValidPhone(normalizedPhone)) {
      return res.status(400).json({ message: 'Please enter a valid 10-digit mobile number' });
    }
    if (!isValidEmail(emailLower)) {
      return res.status(400).json({ message: 'Please enter a valid email address' });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters long' });
    }
    if (confirmPassword === undefined || password !== confirmPassword) {
      return res.status(400).json({ message: 'Password and Confirm Password do not match' });
    }

    // Verify phone OTP token
    const tokenData = verifiedPhoneTokens.get(String(verificationToken || ''));
    if (!tokenData || tokenData.phone !== normalizedPhone || Date.now() > tokenData.expires) {
      return res.status(400).json({ message: 'Mobile number OTP verification is required before creating an account' });
    }

    // ── Try PostgreSQL pool (Supabase direct connection) ──────────────────────
    if (pool) {
      try {
        await ensurePgPhoneColumns();
        const checkRes = await pool.query(
          'SELECT id, email, phone FROM users WHERE email = $1 OR phone = $2 LIMIT 1',
          [emailLower, normalizedPhone]
        );
        if (checkRes.rowCount > 0) {
          const existingRow = checkRes.rows[0];
          const conflictMsg = existingRow.phone === normalizedPhone
            ? 'User already exists with this mobile number'
            : 'User already exists with this email address';
          return res.status(409).json({ message: conflictMsg });
        }

        const insertRes = await pool.query(
          'INSERT INTO users (name, phone, phone_verified, email, password) VALUES ($1, $2, $3, $4, $5) RETURNING id, name, phone, phone_verified, email',
          [trimmedName, normalizedPhone, true, emailLower, password]
        );
        const newUser = insertRes.rows[0];
        verifiedPhoneTokens.delete(verificationToken);

        return res.status(201).json({
          success: true,
          message: 'Account created successfully!',
          user: {
            id: newUser.id,
            name: newUser.name,
            phone: newUser.phone,
            phoneVerified: Boolean(newUser.phone_verified),
            email: newUser.email
          }
        });
      } catch (dbErr) {
        console.error('[Signup DB Error]', dbErr.message);
        // Fall through to local JSON if DB fails
      }
    }

    // ── Fallback: local JSON file ─────────────────────────────────────────────
    const users = getLocalUsers();
    if (users.some(u => (u.email || '').toLowerCase() === emailLower)) {
      return res.status(409).json({ message: 'User already exists with this email address' });
    }
    if (users.some(u => u.phone && normalizePhone(u.phone) === normalizedPhone)) {
      return res.status(409).json({ message: 'User already exists with this mobile number' });
    }

    const newUser = {
      id: Date.now(),
      name: trimmedName,
      phone: normalizedPhone,
      phoneVerified: true,
      email: emailLower,
      password,
      registeredAt: new Date().toISOString()
    };

    users.push(newUser);
    saveLocalUsers(users);
    verifiedPhoneTokens.delete(verificationToken);

    return res.status(201).json({
      success: true,
      message: 'Account created successfully!',
      user: {
        id: newUser.id,
        name: newUser.name,
        phone: newUser.phone,
        phoneVerified: true,
        email: newUser.email
      }
    });

  } catch (error) {
    console.error('[Signup Error]', error);
    return res.status(500).json({ message: 'Error processing signup. Please try again.' });
  }
};

// ──────────────────────────────────────────────────────────────────────────────
// LOGIN (Supports Email OR Mobile Number + Password)
// ──────────────────────────────────────────────────────────────────────────────
exports.login = async (req, res) => {
  try {
    const rawIdentifier = String(req.body.identifier || req.body.email || '').trim();
    const { password } = req.body;

    if (!rawIdentifier || !password) {
      return res.status(400).json({ message: 'Email or mobile number and password are required' });
    }

    const emailLower = rawIdentifier.toLowerCase();
    const phoneDigits = normalizePhone(rawIdentifier);
    const isPhoneLogin = !rawIdentifier.includes('@') && isValidPhone(phoneDigits);

    // ── Try PostgreSQL pool ───────────────────────────────────────────────────
    if (pool) {
      try {
        await ensurePgPhoneColumns();
        const result = isPhoneLogin
          ? await pool.query(
              'SELECT id, name, phone, phone_verified, email FROM users WHERE phone = $1 AND password = $2 LIMIT 1',
              [phoneDigits, password]
            )
          : await pool.query(
              'SELECT id, name, phone, phone_verified, email FROM users WHERE email = $1 AND password = $2 LIMIT 1',
              [emailLower, password]
            );

        if (result.rowCount > 0) {
          const user = result.rows[0];
          return res.json({
            success: true,
            message: 'Login successful!',
            user: {
              id: user.id,
              name: user.name,
              phone: user.phone || '',
              phoneVerified: Boolean(user.phone_verified),
              email: user.email
            }
          });
        } else {
          return res.status(401).json({ message: 'Invalid login credentials' });
        }
      } catch (dbErr) {
        console.error('[Login DB Error]', dbErr.message);
        // Fall through to local JSON if DB fails
      }
    }

    // ── Fallback: local JSON file ─────────────────────────────────────────────
    const user = getLocalUsers().find((u) => {
      if (u.password !== password) return false;
      if (isPhoneLogin) {
        return u.phone && normalizePhone(u.phone) === phoneDigits;
      }
      return (u.email || '').toLowerCase() === emailLower;
    });

    if (!user) {
      return res.status(401).json({ message: 'Invalid login credentials' });
    }

    return res.json({
      success: true,
      message: 'Login successful!',
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone || '',
        phoneVerified: Boolean(user.phoneVerified),
        email: user.email
      }
    });

  } catch (error) {
    console.error('[Login Error]', error);
    return res.status(500).json({ message: 'Error processing login. Please try again.' });
  }
};

const ordersFilePath = path.join(__dirname, '../data/orders.json');
const bookingsFilePath = path.join(__dirname, '../data/bookings.json');
const therapistBookingsFilePath = path.join(__dirname, '../data/therapist_bookings.json');

// ──────────────────────────────────────────────────────────────────────────────
// USER ACTIVITY (Orders, Doctor Bookings, Therapist Bookings)
// ──────────────────────────────────────────────────────────────────────────────
exports.getUserActivity = async (req, res) => {
  try {
    const { email, phone } = req.query;
    if (!email && !phone) {
      return res.status(400).json({ message: 'Email or phone query parameter is required' });
    }

    const emailLower = String(email || '').toLowerCase().trim();
    const normPhone = String(phone || '').replace(/\D/g, '').slice(-10);

    const matchesUser = (recordEmail, recordPhone) => {
      const rEmail = String(recordEmail || '').toLowerCase().trim();
      const rPhone = String(recordPhone || '').replace(/\D/g, '').slice(-10);
      return (emailLower && rEmail && rEmail === emailLower) || (normPhone && rPhone && rPhone === normPhone);
    };

    // 1. Orders
    let userOrders = [];
    if (fs.existsSync(ordersFilePath)) {
      try {
        const allOrders = JSON.parse(fs.readFileSync(ordersFilePath, 'utf-8'));
        userOrders = allOrders.filter(o => matchesUser(o.customerEmail, o.shippingPhone));
      } catch (e) {}
    }

    // 2. Doctor Bookings
    let userDoctorBookings = [];
    if (fs.existsSync(bookingsFilePath)) {
      try {
        const allBookings = JSON.parse(fs.readFileSync(bookingsFilePath, 'utf-8'));
        userDoctorBookings = allBookings.filter(b => matchesUser(b.patientEmail, b.patientPhone));
      } catch (e) {}
    }

    // 3. Therapist Bookings
    let userTherapistBookings = [];
    if (fs.existsSync(therapistBookingsFilePath)) {
      try {
        const allThBookings = JSON.parse(fs.readFileSync(therapistBookingsFilePath, 'utf-8'));
        userTherapistBookings = allThBookings.filter(t => matchesUser(t.patientEmail, t.patientPhone));
      } catch (e) {}
    }

    // Sort all newest first
    userOrders.sort((a, b) => (new Date(b.orderedAt || b.id) - new Date(a.orderedAt || a.id)));
    userDoctorBookings.sort((a, b) => (new Date(b.bookedAt || b.date) - new Date(a.bookedAt || a.date)));
    userTherapistBookings.sort((a, b) => (new Date(b.bookedAt || b.date) - new Date(a.bookedAt || a.date)));

    return res.json({
      success: true,
      orders: userOrders,
      doctorBookings: userDoctorBookings,
      therapistBookings: userTherapistBookings
    });
  } catch (error) {
    console.error('[getUserActivity Error]', error);
    return res.status(500).json({ message: 'Error retrieving user activities' });
  }
};
