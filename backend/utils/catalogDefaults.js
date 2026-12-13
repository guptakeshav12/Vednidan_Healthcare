// Shared Doctor & Therapist Normalization + Per-Therapy Pricing Defaults

const DEFAULT_THERAPY_PRICES = {
  'panchakarma': 1999,
  'panchkarma therapy': 1999,
  'abhyanga': 999,
  'abyanga': 999,
  'shirodhara': 1499,
  'janu basti': 899,
  'kati basti': 899,
  'greeva basti': 899,
  'pinda sweda': 1199,
  'basti': 1199,
  'vamana': 1499,
  'virechana': 1299,
  'nasyam': 699,
  'nasya': 699,
  'netra basti': 999,
  'netra tarpana': 999,
  'udvartana': 1099,
  'pizhichil': 1799,
  'elakizhi': 1199,
  'takradhara': 1299,
  'shirovasti': 1599,
  'marma chikitsa': 899,
  'yoga therapy': 599,
  'pranayama': 499,
  'meditation': 499,
  'nadi pariksha': 499,
  'raktamokshana': 1299,
  'agni karma': 999,
  'uttara basti': 1499,
  'yoni pichu': 999,
  'sthanika basti': 999,
  'anjana': 599,
  'aschotana': 599,
  'thalam': 699,
  'general consultation': 499
};

function sanitizePrice(val, fallback = 499) {
  if (val === undefined || val === null || val === '') return fallback;
  const num = Number(val);
  if (Number.isNaN(num) || num < 0) return fallback;
  return Math.round(num);
}

function getDefaultTherapyPrice(therapyName) {
  const key = String(therapyName || '').trim().toLowerCase();
  if (!key) return 799;
  if (DEFAULT_THERAPY_PRICES[key] !== undefined) return DEFAULT_THERAPY_PRICES[key];
  for (const [known, price] of Object.entries(DEFAULT_THERAPY_PRICES)) {
    if (key.includes(known) || known.includes(key)) return price;
  }
  return 799;
}

function normalizeExperience(exp) {
  if (!exp) return '10 yrs exp';
  const s = String(exp).trim();
  if (/exp|years|yr/i.test(s)) return s;
  return `${s} exp`;
}

function normalizeDoctorRecord(doc) {
  const id = doc.id;
  return {
    ...doc,
    registrationNumber: String(doc.registrationNumber || doc.registration_number || '').trim(),
    platformCertId: String(doc.platformCertId || doc.platform_cert_id || `VN-DOC-${id}`).trim(),
    meetLink: String(doc.meetLink || doc.meet_link || '').trim(),
    qualification: doc.qualification || 'BAMS, Ayurvedic Physician',
    specialty: doc.specialty || 'General Ayurvedic Consultation',
    fee: sanitizePrice(doc.fee, 499),
    avatar: doc.avatar || 'assets/doctor_avatar.png',
    experience: normalizeExperience(doc.experience),
    rating: doc.rating !== undefined && doc.rating !== null ? Number(doc.rating) : 4.8
  };
}

function buildTherapyCatalog(rawCatalog, rawTherapies, rawPricingMap) {
  const catalogMap = new Map();

  if (Array.isArray(rawCatalog) && rawCatalog.length > 0) {
    rawCatalog.forEach(item => {
      if (!item) return;
      if (typeof item === 'string') {
        const name = item.trim();
        if (name) {
          const mapPrice = rawPricingMap && rawPricingMap[name];
          catalogMap.set(name.toLowerCase(), {
            name,
            price: sanitizePrice(mapPrice, getDefaultTherapyPrice(name))
          });
        }
      } else if (item.name && String(item.name).trim()) {
        const name = String(item.name).trim();
        catalogMap.set(name.toLowerCase(), {
          name,
          price: sanitizePrice(item.price, getDefaultTherapyPrice(name))
        });
      }
    });
  }

  const nameList = Array.isArray(rawTherapies)
    ? rawTherapies
    : (typeof rawTherapies === 'string'
        ? rawTherapies.split(',').map(s => s.trim()).filter(Boolean)
        : []);

  nameList.forEach(rawName => {
    const name = String(rawName || '').trim();
    if (!name) return;
    const key = name.toLowerCase();
    if (!catalogMap.has(key)) {
      const mapPrice = rawPricingMap && (rawPricingMap[name] ?? rawPricingMap[key]);
      catalogMap.set(key, {
        name,
        price: sanitizePrice(mapPrice, getDefaultTherapyPrice(name))
      });
    }
  });

  if (catalogMap.size === 0) {
    ['Panchakarma', 'Abhyanga', 'Shirodhara'].forEach(name => {
      catalogMap.set(name.toLowerCase(), {
        name,
        price: getDefaultTherapyPrice(name)
      });
    });
  }

  return Array.from(catalogMap.values());
}

function normalizeTherapistRecord(th) {
  const id = th.id;
  const therapyCatalog = buildTherapyCatalog(th.therapyCatalog || th.therapy_catalog, th.therapies, th.therapyPricing || th.therapy_pricing);
  const therapies = therapyCatalog.map(item => item.name);
  const therapyPricing = {};
  therapyCatalog.forEach(item => {
    therapyPricing[item.name] = item.price;
  });

  return {
    ...th,
    registrationNumber: String(th.registrationNumber || th.registration_number || '').trim(),
    platformCertId: String(th.platformCertId || th.platform_cert_id || `VN-TH-${id}`).trim(),
    qualification: th.qualification || 'Certified Panchakarma Vaidya',
    specialty: th.specialty || 'General Ayurvedic Therapist',
    fee: sanitizePrice(th.fee, 799),
    therapies,
    therapyCatalog,
    therapyPricing,
    avatar: th.avatar || 'assets/doctor_avatar.png',
    experience: normalizeExperience(th.experience),
    rating: th.rating !== undefined && th.rating !== null ? Number(th.rating) : 4.8
  };
}

module.exports = {
  DEFAULT_THERAPY_PRICES,
  sanitizePrice,
  getDefaultTherapyPrice,
  buildTherapyCatalog,
  normalizeDoctorRecord,
  normalizeTherapistRecord
};
