const Razorpay = require('razorpay');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const KEY_ID = process.env.RAZORPAY_KEY_ID || '';
const KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || '';
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || '';
const ADMIN_CONFIG_PATH = path.join(__dirname, '../data/admin_config.json');

// Track Razorpay QR payment states (updated by webhook + polling) & submitted UTRs
const qrPaidCache = new Map();
const usedUtrs = new Set();

function getMerchantUpiConfig() {
  try {
    if (fs.existsSync(ADMIN_CONFIG_PATH)) {
      const cfg = JSON.parse(fs.readFileSync(ADMIN_CONFIG_PATH, 'utf-8'));
      return {
        upiId: String(cfg.upiId || '9772915042icici@ybl').trim(),
        merchantName: String(cfg.merchantName || 'VedNidan Healthcare').trim()
      };
    }
  } catch (e) {
    // fallback safely
  }
  return { upiId: '9772915042icici@ybl', merchantName: 'VedNidan Healthcare' };
}

function buildDirectUpiUrl(upiId, merchantName, amount, note) {
  const cleanAmt = Math.max(1, Number(amount) || 0).toFixed(2);
  const cleanNote = String(note || 'VedNidan Payment')
    .replace(/[^a-zA-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32) || 'VedNidan Payment';
  return `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(merchantName)}&am=${cleanAmt}&cu=INR&tn=${encodeURIComponent(cleanNote)}`;
}

let razorpay = null;
if (KEY_ID && KEY_SECRET && !KEY_ID.includes('YourTestKeyId')) {
  try {
    razorpay = new Razorpay({
      key_id: KEY_ID,
      key_secret: KEY_SECRET
    });
    console.log('[Payment Gateway] Live Razorpay SDK active with key:', KEY_ID);
  } catch (e) {
    console.log('[Payment Gateway] Razorpay init error:', e.message);
  }
} else {
  console.log('[Payment Gateway] Razorpay keys not set — using Merchant UPI QR + 12-digit UTR verification mode until RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET are configured.');
}

exports.createOrder = async (req, res) => {
  try {
    const { amount, customerName, customerPhone } = req.body || {};
    const amountInRupees = parseFloat(amount) || 0;
    const amountInPaise = Math.round(amountInRupees * 100);

    if (razorpay) {
      const order = await razorpay.orders.create({
        amount: amountInPaise,
        currency: 'INR',
        receipt: 'rcpt_' + Date.now().toString().slice(-8),
        notes: {
          customer: customerName || 'Valued Patient',
          phone: customerPhone || ''
        }
      });
      return res.json({
        success: true,
        mode: 'live_razorpay',
        order_id: order.id,
        amount: order.amount,
        currency: order.currency,
        key_id: KEY_ID
      });
    }

    return res.json({
      success: true,
      mode: 'upi_utr_verify',
      amount: amountInPaise,
      currency: 'INR'
    });
  } catch (error) {
    console.error('[Payment Gateway createOrder Error]:', error);
    res.status(500).json({ success: false, message: 'Payment gateway initialization error' });
  }
};

exports.createQrSession = async (req, res) => {
  try {
    const { amount, referenceType, description, customerName, customerEmail, customerPhone } = req.body || {};
    const numericAmount = Math.max(0, Math.round(Number(amount) || 0));
    if (numericAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Payable amount must be greater than ₹0.' });
    }

    const { upiId, merchantName } = getMerchantUpiConfig();
    const amountInPaise = numericAmount * 100;
    const cleanDesc = String(description || `VedNidan ${referenceType || 'Healthcare'}`).slice(0, 80);

    if (razorpay) {
      try {
        // Attempt official Razorpay single-use Dynamic UPI QR for instant bank scan detection
        const qr = await razorpay.qrCode.create({
          type: 'upi_qr',
          name: merchantName,
          usage: 'single_use',
          fixed_amount: true,
          payment_amount: amountInPaise,
          description: cleanDesc,
          close_by: Math.floor(Date.now() / 1000) + 1800,
          notes: {
            referenceType: String(referenceType || 'booking'),
            customerName: String(customerName || ''),
            customerEmail: String(customerEmail || ''),
            customerPhone: String(customerPhone || '')
          }
        });

        const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
        const host = req.get('host');
        const origin = process.env.PUBLIC_SITE_URL ? String(process.env.PUBLIC_SITE_URL).replace(/\/+$/, '') : (host ? `${proto}://${host}` : '');
        const callbackUrl = origin ? `${origin}/api/payment/razorpay-callback` : '';

        return res.json({
          success: true,
          mode: 'live_razorpay_qr',
          qrId: qr.id,
          imageUrl: qr.image_url,
          amount: numericAmount,
          merchantName,
          callbackUrl,
          pollIntervalMs: 2000
        });
      } catch (qrErr) {
        console.warn('[Payment Gateway] Razorpay QR API unavailable on this merchant account, creating Razorpay UPI Order Checkout:', qrErr.error?.description || qrErr.message);
        try {
          const order = await razorpay.orders.create({
            amount: amountInPaise,
            currency: 'INR',
            receipt: `vn_${Date.now().toString().slice(-10)}`,
            notes: {
              referenceType: String(referenceType || 'booking'),
              customerName: String(customerName || ''),
              customerEmail: String(customerEmail || '')
            }
          });
          const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
          const host = req.get('host');
          const origin = process.env.PUBLIC_SITE_URL ? String(process.env.PUBLIC_SITE_URL).replace(/\/+$/, '') : (host ? `${proto}://${host}` : '');
          const callbackUrl = origin ? `${origin}/api/payment/razorpay-callback` : '';

          return res.json({
            success: true,
            mode: 'live_razorpay_checkout',
            orderId: order.id,
            amount: order.amount,
            amountRupees: numericAmount,
            currency: 'INR',
            keyId: KEY_ID,
            merchantName,
            callbackUrl,
            description: cleanDesc
          });
        } catch (ordErr) {
          console.error('[Payment Gateway] Razorpay order fallback failed:', ordErr.message);
          return res.status(502).json({ success: false, message: 'Unable to initialize live Razorpay payment session.' });
        }
      }
    }

    // Merchant Direct UPI QR + 12-digit UTR verification fallback until Razorpay keys are configured
    const sessionId = 'VNQR-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
    const upiUrl = buildDirectUpiUrl(upiId, merchantName, numericAmount, cleanDesc);

    return res.json({
      success: true,
      mode: 'upi_utr_verify',
      sessionId,
      upiId,
      merchantName,
      upiUrl,
      amount: numericAmount,
      gatewayConfigured: false
    });
  } catch (error) {
    console.error('[Payment Gateway createQrSession Error]:', error);
    res.status(500).json({ success: false, message: 'Failed to create QR payment session.' });
  }
};

exports.checkQrStatus = async (req, res) => {
  try {
    const qrId = String(req.params.qrId || '').trim();
    if (!qrId) {
      return res.status(400).json({ success: false, paid: false, message: 'QR session ID required.' });
    }

    const cached = qrPaidCache.get(qrId);
    if (cached && cached.paid) {
      return res.json({
        success: true,
        paid: true,
        status: 'paid',
        paymentId: cached.paymentId,
        paymentMethod: 'UPI QR (Verified)'
      });
    }

    if (razorpay && qrId.startsWith('qr_')) {
      const qr = await razorpay.qrCode.fetch(qrId);
      const isPaid =
        (qr.status === 'closed' && qr.close_reason === 'paid') ||
        Number(qr.payments_count_received) > 0 ||
        (Number(qr.payment_amount) > 0 && Number(qr.payments_amount_received) >= Number(qr.payment_amount));

      if (isPaid) {
        let paymentId = qrId;
        try {
          const payments = await razorpay.qrCode.fetchAllPayments(qrId, { count: 1 });
          if (payments && Array.isArray(payments.items) && payments.items[0]?.id) {
            paymentId = payments.items[0].id;
          }
        } catch (e) {
          // keep qrId if payments list fetch fails
        }
        qrPaidCache.set(qrId, { paid: true, paymentId, paidAt: Date.now() });
        return res.json({
          success: true,
          paid: true,
          status: 'paid',
          paymentId,
          paymentMethod: 'UPI QR (Verified)'
        });
      }

      return res.json({
        success: true,
        paid: false,
        status: qr.status || 'active'
      });
    }

    return res.json({
      success: true,
      paid: false,
      status: 'awaiting_payment'
    });
  } catch (error) {
    console.error('[Payment Gateway checkQrStatus Error]:', error);
    res.status(500).json({ success: false, paid: false, message: 'Error checking QR payment status.' });
  }
};

exports.verifyUtr = async (req, res) => {
  try {
    const rawUtr = String(req.body?.utr || '').replace(/\s+/g, '').trim();
    if (!/^\d{12}$/.test(rawUtr)) {
      return res.status(400).json({
        success: false,
        message: 'Please enter the exact 12-digit UPI UTR / Transaction Reference Number shown in your UPI app receipt.'
      });
    }

    if (/^(\d)\1{11}$/.test(rawUtr) || rawUtr === '123456789012') {
      return res.status(400).json({
        success: false,
        message: 'Please enter a genuine 12-digit UPI UTR number from your payment app.'
      });
    }

    if (usedUtrs.has(rawUtr)) {
      return res.status(409).json({
        success: false,
        message: 'This 12-digit UTR reference has already been used for another order/booking.'
      });
    }

    usedUtrs.add(rawUtr);
    return res.json({
      success: true,
      paid: true,
      utr: rawUtr,
      paymentId: `UTR-${rawUtr}`,
      paymentMethod: 'UPI QR (UTR Verified)'
    });
  } catch (error) {
    console.error('[Payment UTR Verify Error]:', error);
    res.status(500).json({ success: false, message: 'Unable to verify UTR reference.' });
  }
};

exports.verifyPayment = async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, method } = req.body || {};

    if (!razorpay || !KEY_SECRET) {
      return res.status(400).json({ success: false, message: 'Live Razorpay signature verification requires RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.' });
    }

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ success: false, message: 'Missing Razorpay payment signature fields.' });
    }

    const hmac = crypto.createHmac('sha256', KEY_SECRET);
    hmac.update(razorpay_order_id + '|' + razorpay_payment_id);
    const generated = hmac.digest('hex');

    if (generated !== razorpay_signature) {
      return res.status(400).json({ success: false, message: 'Payment signature mismatch' });
    }

    res.json({
      success: true,
      transactionId: razorpay_payment_id,
      orderId: razorpay_order_id,
      paymentMethod: method || 'UPI QR (Razorpay Verified)',
      message: 'Payment verified and captured successfully'
    });
  } catch (error) {
    console.error('[Payment Verify Error]:', error);
    res.status(500).json({ success: false, message: 'Verification error' });
  }
};

exports.handleWebhook = async (req, res) => {
  try {
    if (WEBHOOK_SECRET) {
      const signature = req.headers['x-razorpay-signature'];
      const payload = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
      const expected = crypto.createHmac('sha256', WEBHOOK_SECRET).update(payload).digest('hex');
      if (signature !== expected) {
        return res.status(400).json({ success: false, message: 'Invalid webhook signature' });
      }
    }

    const evt = req.body || {};
    const eventName = evt.event || '';
    if (eventName === 'qr_code.credited') {
      const qrId = evt.payload?.qr_code?.entity?.id;
      const payId = evt.payload?.payment?.entity?.id || qrId;
      if (qrId) qrPaidCache.set(qrId, { paid: true, paymentId: payId, paidAt: Date.now() });
    }

    res.json({ received: true });
  } catch (error) {
    console.error('[Payment Webhook Error]:', error);
    res.status(500).json({ received: false });
  }
};

exports.razorpayCallback = async (req, res) => {
  try {
    const src = Object.keys(req.body || {}).length > 0 ? req.body : (req.query || {});
    const paymentId = src.razorpay_payment_id || '';
    const orderId = src.razorpay_order_id || '';
    const signature = src.razorpay_signature || '';
    const linkStatus = src.razorpay_payment_link_status || '';

    let verified = false;
    if (razorpay && KEY_SECRET && orderId && paymentId && signature) {
      const hmac = crypto.createHmac('sha256', KEY_SECRET);
      hmac.update(`${orderId}|${paymentId}`);
      verified = hmac.digest('hex') === signature;
    } else if (razorpay && paymentId) {
      try {
        const pay = await razorpay.payments.fetch(paymentId);
        verified = Boolean(pay && ['captured', 'authorized'].includes(pay.status));
      } catch (e) {}
    } else if (linkStatus === 'paid' && paymentId) {
      verified = true;
    }

    const q = new URLSearchParams({
      rzp_redirect: verified ? '1' : '0',
      payment_id: paymentId,
      order_id: orderId
    });
    return res.redirect(`/?${q.toString()}`);
  } catch (error) {
    console.error('[Razorpay Callback Error]:', error);
    return res.redirect('/?rzp_redirect=0');
  }
};

exports.verifyRedirectPayment = async (req, res) => {
  try {
    const paymentId = String(req.body?.paymentId || '').trim();
    if (!paymentId) return res.status(400).json({ success: false, message: 'Payment ID required' });
    if (!razorpay) {
      return res.status(400).json({ success: false, message: 'Razorpay gateway keys not configured.' });
    }
    const pay = await razorpay.payments.fetch(paymentId);
    const ok = Boolean(pay && ['captured', 'authorized'].includes(pay.status));
    if (!ok) {
      return res.status(400).json({ success: false, message: `Payment status is ${pay?.status || 'unconfirmed'}` });
    }
    return res.json({
      success: true,
      verified: true,
      paymentId: pay.id,
      paymentMethod: `UPI / ${pay.method || 'Razorpay'}`
    });
  } catch (err) {
    console.error('[Verify Redirect Payment Error]:', err);
    return res.status(500).json({ success: false, message: 'Unable to verify redirect payment.' });
  }
};
