const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const { pool } = require('../config/supabase');
const { sendWhatsAppNotification } = require('../utils/whatsappService');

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

function postFast2Sms(apiKey, payloadObj) {
  const payload = JSON.stringify(payloadObj);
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
      timeout: 5500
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

async function sendTwilioSmsOtp(phone10, otp) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!sid || !token || !from || !/^\d{10}$/.test(phone10)) return false;

  const formBody = new URLSearchParams({
    From: from,
    To: `+91${phone10}`,
    Body: `Your VedNidan Healthcare verification OTP is ${otp}. Valid for 10 minutes.`
  }).toString();

  return new Promise((resolve) => {
    const req = https.request({
      hostname: 'api.twilio.com',
      path: `/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(formBody)
      },
      timeout: 5500
    }, (resp) => {
      resp.on('data', () => {});
      resp.on('end', () => resolve(resp.statusCode >= 200 && resp.statusCode < 300));
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.write(formBody);
    req.end();
  });
}

async function sendSmsOtpMultiGateway(phone10, otp) {
  const fast2SmsKey = process.env.FAST2SMS_API_KEY;
  if (fast2SmsKey && /^\d{10}$/.test(phone10)) {
    // Try OTP route first, then Quick SMS fallback if DLT template is not mapped
    const otpSent = await postFast2Sms(fast2SmsKey, {
      route: 'otp',
      variables_values: otp,
      numbers: phone10
    });
    if (otpSent) return { sent: true, channel: 'fast2sms_otp' };

    const quickSent = await postFast2Sms(fast2SmsKey, {
      route: 'q',
      message: `Your VedNidan Healthcare signup verification OTP is ${otp}. Valid for 10 minutes.`,
      numbers: phone10
    });
    if (quickSent) return { sent: true, channel: 'fast2sms_quick' };
  }

  const twilioSent = await sendTwilioSmsOtp(phone10, otp);
  if (twilioSent) return { sent: true, channel: 'twilio_sms' };

  return { sent: false, channel: 'none' };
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

    // Prevent sending OTP for an already-registered phone number (check both DB & JSON)
    let phoneExists = false;
    if (pool) {
      try {
        await ensurePgPhoneColumns();
        const checkPhone = await pool.query(
          'SELECT id FROM users WHERE phone = $1 OR phone = $2 LIMIT 1',
          [phone, `91${phone}`]
        );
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

    const smsResult = await sendSmsOtpMultiGateway(phone, otp);
    let waDispatch = null;
    if (!smsResult.sent) {
      waDispatch = await sendWhatsAppNotification({
        toPhone: phone,
        recipientRole: 'user_signup',
        recipientName: 'New Member',
        eventType: 'signup_otp',
        message: `Namaste! Your VedNidan Healthcare verification OTP is *${otp}* (Valid for 10 minutes).`
      });
    }

    const liveDelivered = smsResult.sent || Boolean(waDispatch && waDispatch.dispatchedAuto);
    console.log(`[SIGNUP MOBILE OTP] Phone: ${phone} | OTP: ${otp} | Channel: ${smsResult.sent ? smsResult.channel : (waDispatch?.dispatchedAuto ? 'whatsapp_auto' : 'on_screen_code')}`);

    const responsePayload = {
      success: true,
      phone,
      smsSent: liveDelivered,
      channel: smsResult.sent ? smsResult.channel : (waDispatch?.dispatchedAuto ? 'whatsapp' : 'on_screen'),
      otpWaUrl: waDispatch ? waDispatch.waUrl : '',
      message: smsResult.sent
        ? `6-digit OTP sent via SMS to +91 ${phone}`
        : (waDispatch?.dispatchedAuto
            ? `6-digit OTP sent on WhatsApp to +91 ${phone}`
            : `6-digit verification OTP generated for +91 ${phone}`)
    };

    // Expose demoOtp only when external SMS/WhatsApp gateway API keys are not active on server
    if (!liveDelivered) {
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
      expires: Date.now() + 15 * 60 * 1000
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

    // 1. Check duplicate in local JSON first
    const users = getLocalUsers();
    if (users.some(u => (u.email || '').toLowerCase() === emailLower)) {
      return res.status(409).json({ message: 'User already exists with this email address' });
    }
    if (users.some(u => u.phone && normalizePhone(u.phone) === normalizedPhone)) {
      return res.status(409).json({ message: 'User already exists with this mobile number' });
    }

    // 2. Check & insert into PostgreSQL if available
    let dbCreatedUser = null;
    if (pool) {
      try {
        await ensurePgPhoneColumns();
        const checkRes = await pool.query(
          'SELECT id, email, phone FROM users WHERE LOWER(email) = $1 OR phone = $2 OR phone = $3 LIMIT 1',
          [emailLower, normalizedPhone, `91${normalizedPhone}`]
        );
        if (checkRes.rowCount > 0) {
          const existingRow = checkRes.rows[0];
          const conflictMsg = normalizePhone(existingRow.phone) === normalizedPhone
            ? 'User already exists with this mobile number'
            : 'User already exists with this email address';
          return res.status(409).json({ message: conflictMsg });
        }

        const insertRes = await pool.query(
          'INSERT INTO users (name, phone, phone_verified, email, password) VALUES ($1, $2, $3, $4, $5) RETURNING id, name, phone, phone_verified, email',
          [trimmedName, normalizedPhone, true, emailLower, password]
        );
        dbCreatedUser = insertRes.rows[0];
      } catch (dbErr) {
        console.warn('[Signup DB Fallback Notice]', dbErr.message);
      }
    }

    // 3. Always mirror/persist into local JSON so login & admin customers stay 100% synced
    const newUser = {
      id: dbCreatedUser ? dbCreatedUser.id : Date.now(),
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
// LOGIN (Supports Email OR Mobile Number + Password across DB & JSON cleanly)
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

    // 1. Check PostgreSQL if available (do NOT reject immediately if 0 rows — fall through to JSON too!)
    if (pool) {
      try {
        await ensurePgPhoneColumns();
        const result = isPhoneLogin
          ? await pool.query(
              'SELECT id, name, phone, phone_verified, email FROM users WHERE (phone = $1 OR phone = $2 OR phone = $3) AND password = $4 LIMIT 1',
              [phoneDigits, `91${phoneDigits}`, `+91${phoneDigits}`, password]
            )
          : await pool.query(
              'SELECT id, name, phone, phone_verified, email FROM users WHERE LOWER(email) = $1 AND password = $2 LIMIT 1',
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
              phone: normalizePhone(user.phone) || '',
              phoneVerified: Boolean(user.phone_verified),
              email: user.email
            }
          });
        }
      } catch (dbErr) {
        console.warn('[Login DB Fallback]', dbErr.message);
      }
    }

    // 2. Check local JSON users
    const user = getLocalUsers().find((u) => {
      if (u.password !== password) return false;
      if (isPhoneLogin) {
        return u.phone && normalizePhone(u.phone) === phoneDigits;
      }
      return (u.email || '').toLowerCase().trim() === emailLower;
    });

    if (!user) {
      return res.status(401).json({ message: 'Invalid email/mobile number or password' });
    }

    return res.json({
      success: true,
      message: 'Login successful!',
      user: {
        id: user.id,
        name: user.name,
        phone: normalizePhone(user.phone) || '',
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

    let userOrders = [];
    if (fs.existsSync(ordersFilePath)) {
      try {
        const allOrders = JSON.parse(fs.readFileSync(ordersFilePath, 'utf-8'));
        userOrders = allOrders.filter(o => matchesUser(o.customerEmail, o.shippingPhone));
      } catch (e) {}
    }

    let userDoctorBookings = [];
    if (fs.existsSync(bookingsFilePath)) {
      try {
        const allBookings = JSON.parse(fs.readFileSync(bookingsFilePath, 'utf-8'));
        userDoctorBookings = allBookings.filter(b => matchesUser(b.patientEmail, b.patientPhone));
      } catch (e) {}
    }

    let userTherapistBookings = [];
    if (fs.existsSync(therapistBookingsFilePath)) {
      try {
        const allThBookings = JSON.parse(fs.readFileSync(therapistBookingsFilePath, 'utf-8'));
        userTherapistBookings = allThBookings.filter(t => matchesUser(t.patientEmail, t.patientPhone));
      } catch (e) {}
    }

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
