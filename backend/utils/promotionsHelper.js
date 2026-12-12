const fs = require('fs');
const path = require('path');

const promotionsFilePath = path.join(__dirname, '../data/promotions.json');

const DEFAULT_PROMOTIONS = [
  {
    id: 'promo-bestseller-ashwagandha',
    badge: 'Bestseller Product',
    category: 'bestseller',
    title: 'VedNidan Pure Ashwagandha & Vitality Formula',
    subtitle: 'Clinically trusted Himalayan root extract for deep stress relief, restorative sleep & daily stamina.',
    resultsHighlights: [
      'Reduces cortisol & daily fatigue naturally',
      'Supports stamina, immunity & restful sleep',
      '100% Lab-Tested Pure Ayurvedic Extract'
    ],
    promoCode: 'VEDNIDAN10',
    discountPercent: 10,
    discountTarget: 'shop',
    validUntil: '',
    ctaText: 'Shop Bestsellers with 10% OFF',
    targetType: 'shop',
    targetValue: 'vitality',
    imageUrl: 'assets/vednidan-logo-transparent.png',
    accentColor: '#16a34a',
    isActive: true,
    order: 1,
    createdAt: '2026-12-01T00:00:00.000Z'
  },
  {
    id: 'promo-festival-season',
    badge: 'Festival Season Offer',
    category: 'festival',
    title: 'Ayurvedic Wellness Festival — Flat 15% OFF Storewide',
    subtitle: 'Celebrate holistic health! Use our festive promo code on classical churnas, kadhas & herbal formulations.',
    resultsHighlights: [
      'Flat 15% instant discount on medicines & kits',
      'Free delivery on orders above ₹500',
      'Limited-time seasonal wellness savings'
    ],
    promoCode: 'FESTIVAL15',
    discountPercent: 15,
    discountTarget: 'shop',
    validUntil: '',
    ctaText: 'Claim FESTIVAL15 & Shop',
    targetType: 'shop',
    targetValue: 'all',
    imageUrl: 'assets/vednidan-logo-transparent.png',
    accentColor: '#d97706',
    isActive: true,
    order: 2,
    createdAt: '2026-12-01T00:00:00.000Z'
  },
  {
    id: 'promo-doctor-special',
    badge: 'Doctor Booking Offer',
    category: 'doctor',
    title: '20% OFF Online Vaidya Consultation on Google Meet',
    subtitle: 'Consult certified BAMS & MD Ayurvedic doctors live with multi-medicine e-prescription & PDF report.',
    resultsHighlights: [
      'Direct Google Meet video consultation — no time limit',
      'Downloadable VedNidan Rx PDF for 1-click cart buying',
      'Instant WhatsApp slot confirmation & call link'
    ],
    promoCode: 'DOCSAVE20',
    discountPercent: 20,
    discountTarget: 'doctor',
    validUntil: '',
    ctaText: 'Book Doctor with DOCSAVE20',
    targetType: 'doctor',
    targetValue: '',
    imageUrl: 'assets/doctor_avatar.png',
    accentColor: '#0f766e',
    isActive: true,
    order: 3,
    createdAt: '2026-12-01T00:00:00.000Z'
  },
  {
    id: 'promo-therapist-home',
    badge: 'Therapy Session Offer',
    category: 'therapist',
    title: '15% OFF Panchakarma, Abhyanga & Shirodhara at Home',
    subtitle: 'Book certified VedNidan therapists with live GPS arrival tracking, OTP check-in & verified recovery.',
    resultsHighlights: [
      'Live therapist tracking link & WhatsApp alerts',
      'Verified 4-digit OTP safety before session starts',
      'Combine Abhyanga, Janu Basti, Shirodhara & more'
    ],
    promoCode: 'THERAPY15',
    discountPercent: 15,
    discountTarget: 'therapist',
    validUntil: '',
    ctaText: 'Book Therapist with THERAPY15',
    targetType: 'therapist',
    targetValue: '',
    imageUrl: 'assets/doctor_avatar.png',
    accentColor: '#0284c7',
    isActive: true,
    order: 4,
    createdAt: '2026-12-01T00:00:00.000Z'
  }
];

function readPromotionsData() {
  try {
    if (!fs.existsSync(promotionsFilePath)) {
      const initial = { autoSlideSeconds: 12, slides: DEFAULT_PROMOTIONS };
      fs.writeFileSync(promotionsFilePath, JSON.stringify(initial, null, 2), 'utf-8');
      return initial;
    }
    const raw = JSON.parse(fs.readFileSync(promotionsFilePath, 'utf-8'));
    if (Array.isArray(raw)) {
      return { autoSlideSeconds: 12, slides: raw };
    }
    return {
      autoSlideSeconds: Math.min(30, Math.max(5, Number(raw.autoSlideSeconds) || 12)),
      slides: Array.isArray(raw.slides) ? raw.slides : DEFAULT_PROMOTIONS
    };
  } catch {
    return { autoSlideSeconds: 12, slides: DEFAULT_PROMOTIONS };
  }
}

function writePromotionsData(payload) {
  const dir = path.dirname(promotionsFilePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(promotionsFilePath, JSON.stringify(payload, null, 2), 'utf-8');
}

function isPromotionCurrentlyValid(slide) {
  if (!slide || slide.isActive === false) return false;
  if (slide.validUntil) {
    const exp = new Date(slide.validUntil);
    if (!Number.isNaN(exp.getTime())) {
      // End of validity day
      exp.setHours(23, 59, 59, 999);
      if (Date.now() > exp.getTime()) return false;
    }
  }
  return true;
}

function validatePromoCodeForScope(code, scope = 'shop') {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) return null;

  // Always support built-in VEDNIDAN10 on store orders
  if (cleanCode === 'VEDNIDAN10' && (scope === 'shop' || scope === 'all')) {
    return {
      promoCode: 'VEDNIDAN10',
      discountPercent: 10,
      discountTarget: 'shop',
      title: 'VedNidan Welcome 10% OFF'
    };
  }

  const { slides } = readPromotionsData();
  const match = slides.find(s =>
    isPromotionCurrentlyValid(s) &&
    String(s.promoCode || '').trim().toUpperCase() === cleanCode &&
    Number(s.discountPercent) > 0 &&
    (s.discountTarget === 'all' || s.discountTarget === scope || !s.discountTarget)
  );

  if (!match) return null;

  return {
    promoCode: cleanCode,
    discountPercent: Math.min(80, Math.max(1, Math.round(Number(match.discountPercent)))),
    discountTarget: match.discountTarget || scope,
    title: match.title
  };
}

module.exports = {
  readPromotionsData,
  writePromotionsData,
  isPromotionCurrentlyValid,
  validatePromoCodeForScope
};
