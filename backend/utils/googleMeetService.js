const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ADMIN_CONFIG_PATH = path.join(__dirname, '../data/admin_config.json');

/**
 * Extract and normalize a Google Meet URL from raw input or Google Meet share text.
 */
function extractMeetUrl(rawInput) {
  const str = String(rawInput || '').trim();
  if (!str) return '';

  // Match explicit meet.google.com code URL anywhere inside pasted share text
  const meetMatch = str.match(/(?:https?:\/\/)?(meet\.google\.com\/[a-z0-9-]+(?:\?[^\s]*)?)/i);
  if (meetMatch && meetMatch[1]) {
    return `https://${meetMatch[1]}`;
  }

  // Fallback for any valid meeting HTTPS URL
  const anyUrl = str.match(/https?:\/\/[^\s]+/i);
  if (anyUrl && anyUrl[0]) {
    return anyUrl[0];
  }

  // Bare meet code like "abc-defg-hij"
  if (/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(str)) {
    return `https://meet.google.com/${str.toLowerCase()}`;
  }

  return '';
}

function getAdminDefaultMeetLink() {
  if (process.env.DEFAULT_GOOGLE_MEET_LINK) {
    const envUrl = extractMeetUrl(process.env.DEFAULT_GOOGLE_MEET_LINK);
    if (envUrl) return envUrl;
  }
  try {
    if (fs.existsSync(ADMIN_CONFIG_PATH)) {
      const cfg = JSON.parse(fs.readFileSync(ADMIN_CONFIG_PATH, 'utf-8'));
      const cfgUrl = extractMeetUrl(cfg.defaultDoctorMeetLink || '');
      if (cfgUrl) return cfgUrl;
    }
  } catch (e) {
    // ignore
  }
  return '';
}

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getGoogleCalendarAccessToken() {
  if (process.env.GOOGLE_CALENDAR_ACCESS_TOKEN) {
    return String(process.env.GOOGLE_CALENDAR_ACCESS_TOKEN).trim();
  }

  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const privateKeyRaw = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;
  if (!clientEmail || !privateKeyRaw || typeof fetch !== 'function') {
    return null;
  }

  try {
    const privateKey = privateKeyRaw.replace(/\\n/g, '\n');
    const now = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claim = base64UrlEncode(JSON.stringify({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/calendar.events',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600
    }));

    const signingInput = `${header}.${claim}`;
    const signature = crypto
      .createSign('RSA-SHA256')
      .update(signingInput)
      .sign(privateKey);
    const jwt = `${signingInput}.${base64UrlEncode(signature)}`;

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(jwt)}`
    });
    const tokenData = await tokenRes.json().catch(() => ({}));
    return tokenData.access_token || null;
  } catch (err) {
    console.warn('[GoogleMeetService OAuth Token Fallback]', err.message);
    return null;
  }
}

function parseSlotIsoRange(dateStr, timeSlot) {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))
    ? dateStr
    : new Date().toISOString().slice(0, 10);

  let hour = 10;
  let minute = 0;
  const m = String(timeSlot || '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (m) {
    hour = parseInt(m[1], 10);
    minute = parseInt(m[2], 10);
    const ampm = (m[3] || '').toUpperCase();
    if (ampm === 'PM' && hour < 12) hour += 12;
    if (ampm === 'AM' && hour === 12) hour = 0;
  }

  const start = `${safeDate}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+05:30`;
  const endDt = new Date(new Date(start).getTime() + 30 * 60000);
  const end = endDt.toISOString();
  return { start, end };
}

/**
 * Resolve or automatically generate a working Google Meet URL for a doctor booking.
 */
async function resolveDoctorMeetLink(doctor, bookingMeta = {}) {
  // 1. Live Google Calendar + Meet Event Creation (when configured on Render)
  try {
    const token = await getGoogleCalendarAccessToken();
    if (token && typeof fetch === 'function') {
      const calendarId = encodeURIComponent(process.env.GOOGLE_CALENDAR_ID || 'primary');
      const { start, end } = parseSlotIsoRange(bookingMeta.date, bookingMeta.timeSlot);
      const eventBody = {
        summary: `VedNidan Consultation: ${bookingMeta.patientName || 'Patient'} with ${doctor?.name || 'Doctor'}`,
        description: `Booking #${bookingMeta.bookingId || ''} | Concern: ${bookingMeta.symptom || 'Ayurvedic Consultation'}`,
        start: { dateTime: start, timeZone: 'Asia/Kolkata' },
        end: { dateTime: end, timeZone: 'Asia/Kolkata' },
        conferenceData: {
          createRequest: {
            requestId: `vn-${bookingMeta.bookingId || Date.now()}`,
            conferenceSolutionKey: { type: 'hangoutsMeet' }
          }
        }
      };

      const gRes = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events?conferenceDataVersion=1`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(eventBody)
        }
      );

      if (gRes.ok) {
        const created = await gRes.json();
        const calMeet = extractMeetUrl(
          created.hangoutLink || created.conferenceData?.entryPoints?.find(ep => ep.entryPointType === 'video')?.uri || ''
        );
        if (calMeet) {
          return { meetLink: calMeet, source: 'google_calendar_api' };
        }
      }
    }
  } catch (err) {
    console.warn('[GoogleMeetService Calendar Fallback]', err.message);
  }

  // 2. Doctor's saved permanent clinic Google Meet room URL
  const docMeet = extractMeetUrl(doctor?.meetLink || '');
  if (docMeet) {
    return { meetLink: docMeet, source: 'doctor_room' };
  }

  // 3. Platform clinic default Meet room (if configured by Admin)
  const adminMeet = getAdminDefaultMeetLink();
  if (adminMeet) {
    return { meetLink: adminMeet, source: 'clinic_default_room' };
  }

  return { meetLink: '', source: 'pending_doctor_launch' };
}

function getPublicSiteOrigin(req) {
  if (process.env.PUBLIC_SITE_URL) {
    return String(process.env.PUBLIC_SITE_URL).replace(/\/+$/, '');
  }
  if (req && typeof req.get === 'function') {
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const host = req.get('host');
    if (host) return `${proto}://${host}`;
  }
  return '';
}

module.exports = {
  extractMeetUrl,
  getAdminDefaultMeetLink,
  resolveDoctorMeetLink,
  getPublicSiteOrigin
};
