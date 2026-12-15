const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');

const whatsappLogsPath = path.join(__dirname, '../data/whatsapp_logs.json');
const DEFAULT_ADMIN_WHATSAPP = process.env.ADMIN_WHATSAPP_PHONE || '918000108726';
const DEFAULT_PHARMACY_WHATSAPP = process.env.PHARMACY_WHATSAPP_PHONE || '919772915042';

function normalizeWhatsAppPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  return digits.length >= 10 ? digits : '';
}

function buildWaUrl(rawPhone, message) {
  const phone = normalizeWhatsAppPhone(rawPhone);
  const cleanMsg = String(message || '').trim();
  if (!phone) return `https://wa.me/?text=${encodeURIComponent(cleanMsg)}`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(cleanMsg)}`;
}

function readLogs() {
  try {
    if (!fs.existsSync(whatsappLogsPath)) return [];
    const parsed = JSON.parse(fs.readFileSync(whatsappLogsPath, 'utf-8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLog(entry) {
  try {
    const dir = path.dirname(whatsappLogsPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const logs = readLogs();
    logs.unshift(entry);
    if (logs.length > 200) logs.length = 200;
    fs.writeFileSync(whatsappLogsPath, JSON.stringify(logs, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[WhatsAppService Log Error]', err.message);
  }
}

function postJsonAsync(targetUrl, payload, headers = {}) {
  return new Promise((resolve) => {
    try {
      const parsed = new URL(targetUrl);
      const transport = parsed.protocol === 'https:' ? https : http;
      const bodyStr = JSON.stringify(payload);

      const req = transport.request({
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: parsed.pathname + parsed.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(bodyStr),
          ...headers
        },
        timeout: 4500
      }, (resp) => {
        let out = '';
        resp.on('data', c => { out += c; });
        resp.on('end', () => resolve({ ok: resp.statusCode >= 200 && resp.statusCode < 300, status: resp.statusCode, body: out }));
      });

      req.on('error', (err) => resolve({ ok: false, error: err.message }));
      req.on('timeout', () => { req.destroy(); resolve({ ok: false, error: 'timeout' }); });
      req.write(bodyStr);
      req.end();
    } catch (err) {
      resolve({ ok: false, error: err.message });
    }
  });
}

async function sendWhatsAppNotification({
  toPhone,
  recipientRole = 'patient',
  recipientName = '',
  eventType = 'notification',
  message = '',
  bookingId = null
}) {
  const normalizedPhone = normalizeWhatsAppPhone(toPhone);
  const waUrl = buildWaUrl(normalizedPhone, message);
  const timestamp = new Date().toISOString();

  let status = normalizedPhone ? 'ready_link' : 'no_phone';
  let dispatchedAuto = false;

  // 1. Optional Custom WhatsApp Webhook (e.g. WATI / AiSensy / Interakt / custom gateway)
  const webhookUrl = process.env.WHATSAPP_WEBHOOK_URL;
  if (webhookUrl && normalizedPhone) {
    const resp = await postJsonAsync(webhookUrl, {
      phone: normalizedPhone,
      recipientRole,
      recipientName,
      eventType,
      bookingId,
      message,
      timestamp
    });
    if (resp.ok) {
      status = 'sent_webhook';
      dispatchedAuto = true;
    }
  }

  // 2. Optional Official Meta WhatsApp Cloud API
  const cloudToken = process.env.WHATSAPP_CLOUD_TOKEN;
  const phoneNumId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!dispatchedAuto && cloudToken && phoneNumId && normalizedPhone) {
    const graphUrl = `https://graph.facebook.com/v19.0/${encodeURIComponent(phoneNumId)}/messages`;
    const resp = await postJsonAsync(
      graphUrl,
      {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: normalizedPhone,
        type: 'text',
        text: { preview_url: true, body: message }
      },
      { Authorization: `Bearer ${cloudToken}` }
    );
    if (resp.ok) {
      status = 'sent_cloud_api';
      dispatchedAuto = true;
    }
  }

  // 3. Optional Twilio WhatsApp API (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM)
  const twilioSid = process.env.TWILIO_ACCOUNT_SID;
  const twilioToken = process.env.TWILIO_AUTH_TOKEN;
  const twilioWaFrom = process.env.TWILIO_WHATSAPP_FROM;
  if (!dispatchedAuto && twilioSid && twilioToken && twilioWaFrom && normalizedPhone) {
    try {
      const formBody = new URLSearchParams({
        From: twilioWaFrom.startsWith('whatsapp:') ? twilioWaFrom : `whatsapp:${twilioWaFrom}`,
        To: `whatsapp:+${normalizedPhone}`,
        Body: message
      }).toString();
      const authHeader = 'Basic ' + Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
      const tResp = await new Promise((resolve) => {
        const req = https.request({
          hostname: 'api.twilio.com',
          path: `/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
          method: 'POST',
          headers: {
            Authorization: authHeader,
            'Content-Type': 'application/x-www-form-urlencoded',
            'Content-Length': Buffer.byteLength(formBody)
          },
          timeout: 5000
        }, (resp) => {
          let out = '';
          resp.on('data', c => { out += c; });
          resp.on('end', () => resolve({ ok: resp.statusCode >= 200 && resp.statusCode < 300, status: resp.statusCode, body: out }));
        });
        req.on('error', () => resolve({ ok: false }));
        req.on('timeout', () => { req.destroy(); resolve({ ok: false }); });
        req.write(formBody);
        req.end();
      });
      if (tResp.ok) {
        status = 'sent_twilio_whatsapp';
        dispatchedAuto = true;
      }
    } catch (e) {}
  }

  const record = {
    id: 'WA-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
    bookingId,
    eventType,
    recipientRole,
    recipientName,
    phone: normalizedPhone,
    message,
    waUrl,
    status,
    dispatchedAuto,
    timestamp
  };

  writeLog(record);
  return record;
}

module.exports = {
  DEFAULT_ADMIN_WHATSAPP,
  DEFAULT_PHARMACY_WHATSAPP,
  normalizeWhatsAppPhone,
  buildWaUrl,
  readLogs,
  sendWhatsAppNotification
};
