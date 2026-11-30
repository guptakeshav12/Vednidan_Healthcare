const fs = require('fs');
const Tesseract = require('tesseract.js');
const { getMergedCatalog } = require('./productController');
const { getLocalTherapists } = require('./therapistBookingController');

// ─────────────────────────────────────────────────────────────────
// Canonical Therapy Definitions & Aliases (English + Hindi/Marathi)
// ─────────────────────────────────────────────────────────────────
const THERAPY_CATALOG = [
  { name: 'Panchakarma', keywords: ['panchakarma', 'panchkarma', 'पंचकर्म'] },
  { name: 'Abhyanga', keywords: ['abhyanga', 'abhyang', 'shiroabhyanga', 'sarvanga abhyanga', 'अभ्यंग', 'शिरोअभ्यंग', 'oil massage', 'तैल मालिश'] },
  { name: 'Shirodhara', keywords: ['shirodhara', 'sirodhara', 'dhara', 'takradhara', 'शिरोधारा', 'तक्रधारा'] },
  { name: 'Basti', keywords: ['panchakarma basti', 'anuvasana basti', 'niruha basti', 'matra basti', 'basti karma', 'बस्ति', 'वस्ति'] },
  { name: 'Janu Basti', keywords: ['janu basti', 'janu vasti', 'जानु बस्ति', 'knee oil pooling'] },
  { name: 'Kati Basti', keywords: ['kati basti', 'kati vasti', 'कटि बस्ति', 'कटी बस्ति'] },
  { name: 'Greeva Basti', keywords: ['greeva basti', 'griva basti', 'ग्रीवा बस्ति'] },
  { name: 'Netra Tarpana / Netra Basti', keywords: ['netra tarpana', 'netra basti', 'akshi tarpana', 'नेत्र तर्पण', 'नेत्र बस्ति'] },
  { name: 'Nasya', keywords: ['nasya', 'nasyam', 'नस्य'] },
  { name: 'Vamana', keywords: ['vamana', 'vaman', 'वमन'] },
  { name: 'Virechana', keywords: ['virechana', 'virechan', 'विरेचन'] },
  { name: 'Raktamokshana', keywords: ['raktamokshana', 'leech therapy', 'jalaukavacharana', 'रक्तमोक्षण', 'जलोकावचारण'] },
  { name: 'Pinda Sweda', keywords: ['pinda sweda', 'patra pinda', 'shashtika', 'njavara', 'bolus steam', 'पिंड स्वेद'] },
  { name: 'Swedana', keywords: ['swedana', 'bashpa swedana', 'steam therapy', 'स्वेदन'] },
  { name: 'Udvartana', keywords: ['udvartana', 'udwartana', 'उद्वर्तन'] },
  { name: 'Pizhichil', keywords: ['pizhichil', 'sarvangadhara', 'पिझिचिल'] },
  { name: 'Elakizhi / Kizhi', keywords: ['elakizhi', 'kizhi', 'choorna swedana', 'इलकिझि'] },
  { name: 'Shirovasti', keywords: ['shirovasti', 'shirobasti', 'शिरोवस्ति'] },
  { name: 'Karnapoorana', keywords: ['karnapoorana', 'karnapurana', 'कर्णपूरण'] },
  { name: 'Marma Chikitsa', keywords: ['marma chikitsa', 'marma therapy', 'मर्म चिकित्सा'] },
  { name: 'Yoga & Pranayama', keywords: ['yoga therapy', 'pranayama', 'योग चिकित्सा', 'प्राणायाम'] },
  { name: 'Rasayana Therapy', keywords: ['rasayana therapy', 'bruhan chikitsa', 'रसायन चिकित्सा'] },
  { name: 'Physiotherapy', keywords: ['physiotherapy', 'physio therapy', 'rehab therapy', 'फिजियोथेरेपी'] }
];

const THERAPEUTIC_ALTERNATIVES = [
  {
    pattern: /paracetamol|dolo|crocin|calpol|tylenol|acetaminophen|febrex|antipyretic/i,
    keywords: ['giloy', 'tulsi', 'sudarshan', 'fever', 'immunity'],
    note: 'Ayurvedic fever & immunity support'
  },
  {
    pattern: /pan[\s-]?d|pantop|pantoprazole|omeprazole|rabeprazole|esomeprazole|rantac|ranitidine|digene|gelusil|antacid|eno/i,
    keywords: ['avipattikar', 'triphala', 'amla', 'acidity', 'digestion'],
    note: 'Ayurvedic acidity & digestive care'
  },
  {
    pattern: /diclofenac|combiflam|ibuprofen|zerodol|aceclofenac|voveran|painkiller|naproxen|etoricoxib|tramadol/i,
    keywords: ['yogaraj', 'guggulu', 'shallaki', 'mahanarayan', 'pain'],
    note: 'Ayurvedic joint & pain relief'
  },
  {
    pattern: /azithro|amoxy|amoxicill|cipro|cefixime|augmentin|antibiotic|ofloxacin|levofloxacin|doxy/i,
    keywords: ['giloy', 'neem', 'tulsi', 'turmeric', 'immunity'],
    note: 'Ayurvedic infection & immunity support'
  },
  {
    pattern: /cetirizine|citrizin|levocet|allegra|fexofenadine|avil|montair|montelukast|antiallergic/i,
    keywords: ['haridra', 'neem', 'manjistha', 'tulsi', 'skin'],
    note: 'Ayurvedic allergy & skin care'
  },
  {
    pattern: /ascoril|benadryl|corex|grilinctus|torex|ambroxol|cough|brozedex/i,
    keywords: ['sitopaladi', 'talisadi', 'tulsi', 'vasaka', 'cough'],
    note: 'Ayurvedic cough & respiratory support'
  },
  {
    pattern: /metformin|glycomet|glimepiride|amaryl|insulin|januvia|galvus|dapagliflozin/i,
    keywords: ['madhunashini', 'karela', 'jamun', 'vijaysar', 'diabetes'],
    note: 'Ayurvedic blood sugar care'
  },
  {
    pattern: /atorvastatin|rosuvastatin|telma|telmisartan|amlodipine|metoprolol|ecosprin|cardiac/i,
    keywords: ['arjuna', 'arjunarishta', 'garlic', 'lashuna', 'heart'],
    note: 'Ayurvedic cardiac & lipid support'
  },
  {
    pattern: /shelcal|calcium|vitamin\s*d|d3|becosules|neurobion|b12|zincovit|revital|iron|folic|autrin|liv[\s-]?52/i,
    keywords: ['ashwagandha', 'shilajit', 'chyawanprash', 'bhumyamalaki', 'vitality'],
    note: 'Ayurvedic nutrition & vitality tonic'
  },
  {
    pattern: /dulcolax|cremaffin|lactulose|duphalac|isabgol|laxative/i,
    keywords: ['triphala', 'isabgol', 'haritaki', 'digestion'],
    note: 'Ayurvedic bowel regulation'
  },
  {
    pattern: /dashamoola|dashmool|shallaki|boswellia|rasna|rasnasaptaka|mahanarayan|nirgundi/i,
    keywords: ['guggulu', 'ashwagandha', 'pain', 'joint'],
    note: 'Ayurvedic joint & anti-inflammatory support'
  },
  {
    pattern: /punarnava|gokshura|varuna|chandraprabha/i,
    keywords: ['guggulu', 'shilajit', 'detox', 'triphala'],
    note: 'Ayurvedic renal & detox support'
  }
];

// Frequency & dosage patterns
const FREQ_RE = /\b(1[-–/]0[-–/]1|1[-–/]1[-–/]1|0[-–/]0[-–/]1|1[-–/]0[-–/]0|0[-–/]1[-–/]0|2[-–/]0[-–/]2|BD|B\.D\.|TDS|T\.D\.S\.|TID|OD|O\.D\.|QID|HS|H\.S\.|SOS|PRN|STAT|after\s+(?:food|meals?)|before\s+(?:food|meals?|breakfast)|at\s+bed\s*time|empty\s+stomach|twice\s+daily|thrice\s+daily|once\s+daily)\b/gi;
const DOSE_RE = /\b(\d+(?:\.\d+)?\s*(?:tabs?|tablets?|caps?|capsules?|tsp|ml|mg|gm|g|mcg|iu|drops?|puffs?))\b/gi;

// Medicine form prefixes
const FORM_PREFIXES = [
  'Tab\\.?', 'Tablets?', 'Cap\\.?', 'Capsules?', 'Syp\\.?', 'Syrup', 'Drops?', 'Inj\\.?', 'Oint\\.?', 'Gel', 'Cream', 'Lotion',
  'Churna', 'Churn', 'Powder', 'Vati', 'Guggulu', 'Gugul',
  'Kwath', 'Kadha', 'Kashayam', 'Decoction',
  'Arka', 'Ark', 'Asava', 'Arishta', 'Aristha',
  'Taila', 'Tailam', 'Thailam', 'Oil', 'Ghrita', 'Ghrit', 'Ghee',
  'Bhasma', 'Pishti', 'Mandura',
  'Leha', 'Lehyam', 'Avaleha',
  'Pak', 'Rasayana', 'Rasa', 'Ras',
  'Gutika', 'Guti', 'Satva', 'Extract'
];
const FORM_START_RE = new RegExp(`^(${FORM_PREFIXES.join('|')})\\b\\.?\\s*`, 'i');
const FORM_ANY_RE = new RegExp(`\\b(${FORM_PREFIXES.join('|')})\\b`, 'i');

// Stopwords that should NEVER independently match a catalog item
const MATCH_STOPWORDS = new Set([
  'vednidan', 'herbals', 'healthcare', 'natural', 'wellness', 'ayurvedic', 'ayurveda', 'classical',
  'tablet', 'tablets', 'tab', 'tabs', 'capsule', 'capsules', 'cap', 'caps', 'syrup', 'syp',
  'churna', 'churn', 'powder', 'vati', 'gutika', 'guti',
  'kwath', 'kadha', 'kashayam', 'decoction', 'asava', 'arishta', 'aristha', 'arka', 'ark',
  'taila', 'tailam', 'thailam', 'oil', 'ghrita', 'ghrit', 'ghee', 'juice', 'drops', 'drop',
  'cream', 'gel', 'ointment', 'lotion', 'bhasma', 'pishti', 'lehyam', 'avaleha', 'pak',
  'plus', 'forte', 'extra', 'super', 'ultra', 'max', 'pro', 'mini', 'ds', 'sr', 'xl',
  'care', 'relief', 'cure', 'heal', 'health', 'daily', 'morning', 'night', 'bedtime',
  'warm', 'water', 'milk', 'honey', 'meals', 'food', 'after', 'before', 'twice', 'thrice',
  'once', 'with', 'pure', 'organic', 'extract', 'formula', 'medicine', 'remedy', 'treatment',
  'herbs', 'herbal', 'joint', 'pain', 'skin', 'hair', 'stomach', 'digestion', 'pack'
]);

// Lines belonging to clinic headers, vitals, instructions, or patient metadata
const NOISE_LINE_RE = /^(date|time|name|patient|age|sex|gender|weight|height|duration|language|chief\s+complaint|complaint|history|address|phone|ph|tel|mob|mobile|email|website|www\.|http|rx\s*id|reg\.?\s*no|mbbs|bams|md\b|ms\b|sign|signature|doctor|vaidya|follow[-\s]?up|review|repeat|next\s+visit|total|page\s+\d|may\s+you\s+be\s+blessed|always\s+consult|this\s+(?:is\s+an\s+)?ai|note\s*:|warning|disclaimer|hospital|clinic|medical\s+center|healthcare|kota|rajasthan|shreenathpuram|dominant\s+(?:dosha|imbalance)|vata\s*:|pitta\s*:|kapha\s*:|bp\s*:|pulse\s*:|temp\s*:|spo2|diagnosis|symptoms\s+noted|charaka\s+samhita|book\s+in-clinic|pharmacy\s+help)/i;

const HOME_REMEDY_NOISE_RE = /\b(soak\s+\d|boil\s+in|wrap\s+in\s+warm\s+cloth|apply\s+to\s+affected|diet\s+protocol|eat\s+warm|avoid\s+(?:dry|spicy|cold)|include\s+ghee|kitchen|home\s+remed|sesame\s+oil\s+joint\s+pack|turmeric\s+milk|fenugreek|carom\s+seeds)\b/i;

// ─────────────────────────────────────────────────────────────────
// Clean & Normalize Text Helpers
// ─────────────────────────────────────────────────────────────────
function cleanOcrLine(raw) {
  return String(raw || '')
    .replace(/[|\\{}[\]<>~`^_=•●▪]/g, ' ')
    .replace(/(\d)\s+([/-])\s+(\d)/g, '$1$2$3')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function isReadableLine(line) {
  if (!line || line.length < 3) return false;
  const alphaCount = (line.match(/[a-zA-Z\u0900-\u097F]/g) || []).length;
  if (alphaCount < 3) return false;
  if (alphaCount / line.length < 0.35) return false;
  // Must have at least one 3+ letter word
  if (!/[a-zA-Z\u0900-\u097F]{3,}/.test(line)) return false;
  // Ignore pure phone/date/URL lines
  if (/^(https?:\/\/|www\.|[\w.-]+@[\w.-]+)/i.test(line)) return false;
  if (/^\+?\d[\d\s\-()]{6,}$/.test(line)) return false;
  return true;
}

function normalizeToken(token) {
  let t = token.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (t === 'kwath' || t === 'kadha' || t === 'kashayam') t = 'kwath';
  else if (t === 'taila' || t === 'tailam' || t === 'thailam') t = 'taila';
  else if (t === 'guggul' || t === 'guggulu' || t === 'gugul') t = 'guggulu';
  else if (t === 'dashmool' || t === 'dashamoola' || t === 'dashmula') t = 'dashamoola';
  else if (t === 'aswagandha' || t === 'ashwagandha') t = 'ashwagandha';
  else if (t === 'trifala' || t === 'triphala') t = 'triphala';
  else if (t === 'shalaki' || t === 'shallaki' || t === 'boswellia') t = 'shallaki';
  else if (t === 'guduchi' || t === 'giloy') t = 'giloy';
  else if (t === 'amalaki' || t === 'amla') t = 'amla';
  else if (t === 'haldi' || t === 'haridra' || t === 'turmeric') t = 'haridra';
  return t;
}

function cleanProductTokens(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map(normalizeToken)
    .filter(t => t.length >= 3 && !MATCH_STOPWORDS.has(t));
}

function levenshtein(a, b) {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const matrix = [];
  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(matrix[i - 1][j - 1] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j] + 1);
      }
    }
  }
  return matrix[b.length][a.length];
}

// ─────────────────────────────────────────────────────────────────
// Detect Therapies & Match Certified Therapists
// ─────────────────────────────────────────────────────────────────
function detectTherapiesAndMatchTherapists(text, allTherapists) {
  const lower = String(text || '').toLowerCase();
  const detected = [];

  for (const t of THERAPY_CATALOG) {
    const matchedKw = t.keywords.find(kw => lower.includes(kw));
    if (matchedKw) {
      detected.push({ name: t.name, matchedKeyword: matchedKw });
    }
  }

  // Match real therapists from catalog
  const recommendedTherapists = [];
  if (detected.length > 0 && Array.isArray(allTherapists)) {
    const scored = allTherapists.map(th => {
      const thTherapies = (th.therapies || []).map(x => String(x).toLowerCase());
      const thSpec = String(th.specialty || '').toLowerCase();
      const matchedForTherapist = [];
      let score = 0;

      for (const d of detected) {
        const dLower = d.name.toLowerCase();
        const dWords = dLower.split(/[\s/&]+/).filter(w => w.length >= 4);

        const directMatch = thTherapies.some(tt => tt.includes(dLower) || dLower.includes(tt) || dWords.some(w => tt.includes(w)));
        const specMatch = thSpec.includes(dLower) || dWords.some(w => thSpec.includes(w));
        if (directMatch) {
          score += 20;
          matchedForTherapist.push(d.name);
        } else if (specMatch) {
          score += 10;
          matchedForTherapist.push(d.name);
        }
      }
      return { therapist: th, score, matchedTherapies: matchedForTherapist };
    })
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score);

    scored.slice(0, 4).forEach(s => {
      recommendedTherapists.push({
        id: s.therapist.id,
        name: s.therapist.name,
        specialty: s.therapist.specialty,
        rating: s.therapist.rating || 4.8,
        experience: s.therapist.experience || '15 yrs exp',
        fee: s.therapist.fee || 799,
        avatar: s.therapist.avatar || 'assets/doctor_avatar.png',
        therapies: s.therapist.therapies || [],
        matchedTherapies: s.matchedTherapies
      });
    });

    // If a therapy wasn't matched to any specialist keyword, include top generalist Panchakarma therapist
    if (recommendedTherapists.length === 0 && allTherapists.length > 0) {
      allTherapists.slice(0, 2).forEach(th => {
        recommendedTherapists.push({
          id: th.id,
          name: th.name,
          specialty: th.specialty,
          rating: th.rating || 4.8,
          experience: th.experience || '15 yrs exp',
          fee: th.fee || 799,
          avatar: th.avatar || 'assets/doctor_avatar.png',
          therapies: th.therapies || [],
          matchedTherapies: detected.map(d => d.name)
        });
      });
    }
  }

  return {
    detectedTherapies: detected.map(d => d.name),
    recommendedTherapists
  };
}

function lineContainsTherapy(line) {
  const lower = String(line || '').toLowerCase();
  return THERAPY_CATALOG.some(t => t.keywords.some(kw => lower.includes(kw)));
}

// ─────────────────────────────────────────────────────────────────
// Section-Aware Smart Medicine Line Parser
// ─────────────────────────────────────────────────────────────────
function detectSectionHeader(line) {
  const l = line.toLowerCase();
  if (/^\d*\.?\s*(patient\s+(?:information|details|consultation)|prakriti|dosha\s+(?:analysis|assessment)|classical\s+ayurvedic\s+diagnosis|symptoms\s+noted|follow[-\s]?up|diet\s*&|pathya)/i.test(l)) {
    return 'ignore';
  }
  if (/^\d*\.?\s*(authentic\s+home\s+remedies|grihya\s+chikitsa|home\s+remedies)/i.test(l)) {
    return 'remedy';
  }
  if (/^\d*\.?\s*(panchakarma|therapy\s+prescription|recommended\s+therapies|therapies\s*&)/i.test(l)) {
    return 'therapy';
  }
  if (/^\d*\.?\s*(prescribed\s+(?:classical\s+)?medicines|shastra-okta\s+aushadhi|medicines|medications?|rx\s*:?$|r\/x)/i.test(l)) {
    return 'medicine';
  }
  return null;
}

function detectFormLabel(rawForm) {
  const f = rawForm.toLowerCase();
  if (/tab/.test(f)) return 'Tablet';
  if (/cap/.test(f)) return 'Capsule';
  if (/syp|syrup/.test(f)) return 'Syrup';
  if (/churna|churn|powder|satva/.test(f)) return 'Powder / Churna';
  if (/vati|gutika|guti/.test(f)) return 'Vati / Tablet';
  if (/guggul/.test(f)) return 'Guggulu';
  if (/kwath|kadha|kashayam|decoction/.test(f)) return 'Kwath / Decoction';
  if (/arka|ark|asava|arishta|aristha/.test(f)) return 'Asava / Arishta';
  if (/tail|oil/.test(f)) return 'Oil / Taila';
  if (/bhasma|pishti|mandura/.test(f)) return 'Bhasma / Pishti';
  if (/ghrit|ghee/.test(f)) return 'Ghrita / Ghee';
  if (/leha|lehyam|avaleha|pak|rasayana/.test(f)) return 'Lehyam / Rasayana';
  if (/drop/.test(f)) return 'Drops';
  if (/inj/.test(f)) return 'Injection';
  if (/gel|cream|oint|lotion/.test(f)) return 'Topical';
  return 'Ayurvedic / General';
}

function extractMedicinesFromText(text, catalog) {
  const candidates = [];
  const lines = String(text || '').split(/\r?\n/);
  let currentSection = 'general';

  // Quick set of distinctive catalog first tokens for confidence checks on unstructured slips
  const knownDistinctiveWords = new Set();
  catalog.slice(0, 1500).forEach(p => {
    cleanProductTokens(p.name).forEach(t => {
      if (t.length >= 5) knownDistinctiveWords.add(t);
    });
  });

  for (const rawLine of lines) {
    const cleaned = cleanOcrLine(rawLine);
    if (!isReadableLine(cleaned)) continue;

    // Check section transitions
    const sec = detectSectionHeader(cleaned);
    if (sec) {
      currentSection = sec;
      // Handle inline single-line Rx header like "Rx: Tab. Ashwagandha 1-0-1"
      if (sec === 'medicine' && /^rx\s*:?\s+(.{4,})/i.test(cleaned)) {
        const inlineRest = cleaned.replace(/^rx\s*:?\s*/i, '').trim();
        if (inlineRest.length >= 4 && !lineContainsTherapy(inlineRest)) {
          processCandidate(inlineRest, 'medicine');
        }
      }
      continue;
    }

    if (currentSection === 'ignore' || currentSection === 'remedy' || currentSection === 'therapy') {
      continue;
    }

    processCandidate(cleaned, currentSection);
  }

  function processCandidate(line, section) {
    if (NOISE_LINE_RE.test(line)) return;
    if (HOME_REMEDY_NOISE_RE.test(line)) return;
    if (lineContainsTherapy(line)) return;

    // Detect leading bullet/number marker
    const isNumberedOrBulleted = /^[(]?\d+[.)]\s+|^[-*]\s+/.test(line);
    const withoutBullet = line.replace(/^[(]?\d+[.)]\s*/, '').replace(/^[-*]\s+/, '').replace(/^rx\s*:?\s*/i, '').trim();
    if (!withoutBullet || withoutBullet.length < 3 || NOISE_LINE_RE.test(withoutBullet)) return;

    // Extract directions from parenthetical notes AND frequency/dose patterns
    const parenMatches = withoutBullet.match(/\(([^)]{2,100})\)/g) || [];
    const freqMatches = withoutBullet.match(FREQ_RE) || [];
    const doseMatches = withoutBullet.match(DOSE_RE) || [];

    const hasDoseOrFreq = freqMatches.length > 0 || doseMatches.length > 0;
    const hasFormWord = FORM_ANY_RE.test(withoutBullet);

    // Build clean core medicine name: strip parenthetical dosage notes, Qty labels, strengths, durations, and frequencies
    const trailingNoteMatch = withoutBullet.match(/\b(?:x\s*\d+\s*(?:days?|weeks?|months?|sessions?)|for\s+[a-z\s]{3,40})$/i);
    let medCore = withoutBullet
      .replace(/\(\s*(?:qty|quantity)[^)]*\)/gi, ' ')
      .replace(/\([^)]*(?:tab|cap|ml|mg|tsp|daily|meals|bedtime|morning|night|pacifier|anti-|decoction|once|twice|thrice|water|milk|apply|before|after)[^)]*\)/gi, ' ')
      .replace(/\b(?:qty|quantity)\s*[:=-]?\s*\d+\b/gi, ' ')
      .replace(/\bx\s*\d+\s*(?:days?|weeks?|months?|sessions?)\b/gi, ' ')
      .replace(/\bfor\s+(?:fever|pain|acidity|cough|cold|infection|sleep|allergy|inflammation|digestion|[a-z\s]+pain).*$/i, ' ')
      .replace(FREQ_RE, ' ')
      .replace(DOSE_RE, ' ')
      .replace(/\d+\s*(?:mg|ml|gm?|mcg|iu|%)\b/gi, ' ')
      .split(/[,;|]+/)[0]
      .replace(/[-–:\s]+$/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

    let form = 'General';
    const formStart = medCore.match(FORM_START_RE);
    if (formStart) {
      form = detectFormLabel(formStart[1]);
      medCore = medCore.slice(formStart[0].length).trim();
    } else if (hasFormWord) {
      const m = withoutBullet.match(FORM_ANY_RE);
      if (m) form = detectFormLabel(m[1]);
    }

    // Remove trailing parenthetical or leftover symbols
    medCore = medCore.replace(/\([^)]*\)/g, '').replace(/\s{2,}/g, ' ').trim();
    if (!medCore || medCore.length < 3) return;

    // Require medicine confidence signal unless strictly inside 'medicine' section
    if (section !== 'medicine') {
      const coreTokens = cleanProductTokens(medCore);
      const hitsCatalogWord = coreTokens.some(t => knownDistinctiveWords.has(t));
      const hitsAltTherapeutic = THERAPEUTIC_ALTERNATIVES.some(a => a.pattern.test(medCore));
      const hasQtyPattern = /\b(?:qty|quantity)\s*[:=-]?\s*\d+/i.test(withoutBullet);

      if (!hasDoseOrFreq && !hasFormWord && !hasQtyPattern && !hitsCatalogWord && !hitsAltTherapeutic) {
        return; // Likely prose, header, doctor name, or metadata — skip!
      }
      // Even with a bullet, reject long prose (> 6 words) with no medical signal
      if (!isNumberedOrBulleted && medCore.split(/\s+/).length > 6 && !hasFormWord && !hitsCatalogWord && !hitsAltTherapeutic) {
        return;
      }
    }

    // Deduplicate
    const key = medCore.toLowerCase();
    if (candidates.some(c => c.name.toLowerCase() === key)) return;

    // Build readable directions string
    const dirParts = [
      ...parenMatches.map(p => p.replace(/^[(\s]+|[)\s]+$/g, '')).filter(p => !/^(?:qty|quantity)/i.test(p)),
      ...freqMatches,
      ...doseMatches,
      ...(trailingNoteMatch ? [trailingNoteMatch[0]] : [])
    ];
    const uniqueDirs = Array.from(new Set(dirParts.map(d => d.trim()).filter(Boolean)));
    const directions = uniqueDirs.slice(0, 3).join(' • ') || 'As directed by physician';

    const qtyMatch = withoutBullet.match(/(?:qty|quantity)\s*[:=-]?\s*(\d{1,2})\b/i);
    const detectedQty = qtyMatch ? Math.max(1, Math.min(20, parseInt(qtyMatch[1], 10))) : 1;

    candidates.push({ name: medCore, form, directions, detectedQty, rawLine: withoutBullet });
  }

  return candidates;
}

// ─────────────────────────────────────────────────────────────────
// Match Extracted Medicine Candidate against Store Catalog + Substitutes
// ─────────────────────────────────────────────────────────────────
function matchMedicineToProduct(medicineName, catalog) {
  const rawQuery = medicineName.toLowerCase().trim();
  const queryTokens = cleanProductTokens(medicineName);

  // Check if external/allopathic therapeutic alternative mapping applies
  const therapeuticMap = THERAPEUTIC_ALTERNATIVES.find(t => t.pattern.test(rawQuery));

  if (queryTokens.length === 0 && rawQuery.length < 3 && !therapeuticMap) {
    return { bestMatch: null, suggestions: [], substituteNote: null };
  }

  const scoredProducts = [];

  for (const p of catalog) {
    const pNameRaw = (p.name || '').toLowerCase();
    const pTokens = cleanProductTokens(p.name);
    if (pTokens.length === 0 && !pNameRaw) continue;

    let score = 0;

    // 1. Direct name / substring match
    if (pNameRaw === rawQuery) score += 120;
    else if (rawQuery.length >= 5 && pNameRaw.includes(rawQuery)) score += 65;

    // 2. Meaningful distinctive token overlap
    let matchedQueryTokenCount = 0;
    for (const qToken of queryTokens) {
      let bestTokenScore = 0;
      for (const pToken of pTokens) {
        if (pToken === qToken) {
          bestTokenScore = Math.max(bestTokenScore, qToken.length >= 5 ? 24 : 16);
        } else if ((pToken.startsWith(qToken) || qToken.startsWith(pToken)) && Math.min(pToken.length, qToken.length) >= 4) {
          bestTokenScore = Math.max(bestTokenScore, 14);
        } else if (qToken.length >= 5) {
          const dist = levenshtein(qToken, pToken);
          if (dist === 1) bestTokenScore = Math.max(bestTokenScore, 10);
          else if (dist === 2 && qToken.length >= 7) bestTokenScore = Math.max(bestTokenScore, 6);
        }
      }
      if (bestTokenScore > 0) matchedQueryTokenCount++;
      score += bestTokenScore;
    }

    // Bonus when all distinctive query tokens appear
    if (queryTokens.length > 0 && matchedQueryTokenCount === queryTokens.length) {
      score += 15;
    }

    // 3. Ingredient matching (only distinctive tokens)
    if (Array.isArray(p.ingredients) && p.ingredients.length > 0) {
      const ingJoined = p.ingredients.join(' ').toLowerCase();
      for (const qToken of queryTokens) {
        if (qToken.length >= 5 && ingJoined.includes(qToken)) score += 7;
      }
    }

    // Slight boost for flagship/new catalog products (id <= 100 or id > 10200) to break ties nicely
    if (score > 0 && ((p.id > 10200) || (p.id >= 1 && p.id <= 100))) {
      score += 2;
    }

    if (score >= 12) {
      scoredProducts.push({ product: p, score });
    }
  }

  scoredProducts.sort((a, b) => b.score - a.score);

  const bestScore = scoredProducts.length > 0 ? scoredProducts[0].score : 0;
  // Require score >= 20 for confident "In Store" match
  const bestMatch = bestScore >= 20 ? scoredProducts[0].product : null;

  let suggestions = scoredProducts
    .filter(sp => sp.product !== bestMatch)
    .slice(0, 3)
    .map(sp => sp.product);

  // If no literal name match found AND external/allopathic therapeutic alternative exists, suggest relevant store Ayurvedic remedies!
  let substituteNote = null;
  if (!bestMatch && therapeuticMap) {
    substituteNote = therapeuticMap.note;
    const altMatches = catalog
      .map(p => {
        const hay = `${p.name || ''} ${p.category || ''} ${p.shortDescription || ''} ${(p.ingredients || []).join(' ')}`.toLowerCase();
        const hits = therapeuticMap.keywords.reduce((acc, kw) => acc + (hay.includes(kw) ? 1 : 0), 0);
        const boost = (p.id > 10200 || p.id <= 100) ? 0.5 : 0;
        return { product: p, score: hits > 0 ? hits + boost : 0 };
      })
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(x => x.product);

    if (altMatches.length > 0) {
      suggestions = altMatches;
    }
  }

  return { bestMatch, suggestions, substituteNote };
}

// ─────────────────────────────────────────────────────────────────
// Unified Prescription Analyzer (used for both OCR images & PDF text)
// ─────────────────────────────────────────────────────────────────
async function buildPrescriptionAnalysis(extractedText) {
  const catalog = await getMergedCatalog();
  let therapists = [];
  try {
    therapists = getLocalTherapists();
  } catch (e) {
    therapists = [];
  }

  const parsedMedicines = extractMedicinesFromText(extractedText, catalog);
  const { detectedTherapies, recommendedTherapists } = detectTherapiesAndMatchTherapists(extractedText, therapists);

  const matchedProducts = [];
  const outOfStockMedicines = [];

  for (const med of parsedMedicines) {
    const { bestMatch, suggestions, substituteNote } = matchMedicineToProduct(med.name, catalog);

    if (bestMatch) {
      if (!matchedProducts.some(m => Number(m.product.id) === Number(bestMatch.id))) {
        matchedProducts.push({
          product: bestMatch,
          detectedQty: med.detectedQty || 1,
          prescribedName: med.name,
          form: med.form,
          directions: med.directions,
          confidence: 'Matched'
        });
      }
    } else {
      outOfStockMedicines.push({
        name: med.name,
        form: med.form,
        directions: med.directions,
        status: substituteNote ? `Not Listed (${substituteNote})` : 'Not Listed in Store',
        suggestions
      });
    }
  }

  const totalMeds = matchedProducts.length + outOfStockMedicines.length;
  const parts = [];
  if (totalMeds > 0) {
    parts.push(`Detected ${totalMeds} medicine(s): ${matchedProducts.length} available in store, ${outOfStockMedicines.length} external/not listed`);
  }
  if (detectedTherapies.length > 0) {
    parts.push(`${detectedTherapies.length} therapy/Panchakarma service(s) identified`);
  }

  return {
    success: true,
    text: extractedText,
    matchedProducts,
    outOfStockMedicines,
    detectedTherapies,
    recommendedTherapists,
    totalDetected: totalMeds,
    message: parts.length > 0
      ? parts.join(' | ')
      : 'Prescription scanned cleanly, but no clear medicine or therapy names were detected. Try a sharper photo or digital PDF.'
  };
}

// ─────────────────────────────────────────────────────────────────
// Route Handlers
// ─────────────────────────────────────────────────────────────────
exports.readPrescription = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No prescription file uploaded' });
    }

    const imagePath = req.file.path;
    console.log(`[Prescription] Starting OCR for: ${imagePath}`);

    const result = await Tesseract.recognize(imagePath, 'eng+hin', {
      logger: m => {
        if (m.status === 'recognizing text' && Math.round(m.progress * 100) % 25 === 0) {
          console.log(`[OCR] ${(m.progress * 100).toFixed(0)}%`);
        }
      }
    });

    const extractedText = (result && result.data && result.data.text) ? result.data.text : '';
    try { fs.unlinkSync(imagePath); } catch (e) {}

    const payload = await buildPrescriptionAnalysis(extractedText);
    return res.json(payload);
  } catch (error) {
    console.error('[Prescription] OCR Error:', error);
    if (req.file && fs.existsSync(req.file.path)) {
      try { fs.unlinkSync(req.file.path); } catch (e) {}
    }
    return res.status(500).json({ message: 'Error processing prescription OCR', error: error.message });
  }
};

exports.analyzePrescriptionTextRoute = async (req, res) => {
  try {
    const rawText = req.body && typeof req.body.text === 'string' ? req.body.text : '';
    if (!rawText.trim()) {
      return res.status(400).json({ success: false, message: 'No readable prescription text supplied.' });
    }
    const payload = await buildPrescriptionAnalysis(rawText);
    return res.json(payload);
  } catch (error) {
    console.error('[Prescription] Analyze Text Error:', error);
    return res.status(500).json({ success: false, message: 'Error analyzing prescription text: ' + error.message });
  }
};
