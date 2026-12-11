// Prescription Reader Uploader, PDF Extractor & Smart Medicine/Therapy Action Handler

const THERAPY_FALLBACK_KEYWORDS = [
  'panchakarma', 'abhyanga', 'shirodhara', 'nasya', 'nasyam', 'basti', 'virechana', 'vamana',
  'raktamokshana', 'udvartana', 'udwartana', 'pizhichil', 'kizhi', 'elakizhi', 'njavara',
  'swedana', 'snehana', 'marma', 'yoga therapy', 'pinda sweda', 'greeva basti',
  'janu basti', 'kati basti', 'netra tarpana', 'netra basti', 'karnapoorana', 'rasayana therapy',
  'physiotherapy'
];

const Reader = {
  selectedFile: null,
  ocrMatchedProducts: [],
  detectedTherapies: [],
  recommendedTherapists: [],

  init() {
    this.setupListeners();
  },

  setupListeners() {
    const dropZone = document.getElementById('drop-upload-zone');
    const fileInput = document.getElementById('file-uploader-input');
    const sampleLink = document.getElementById('load-sample-rx-btn');
    const addToCartBtn = document.getElementById('ocr-add-selected-btn');

    if (dropZone && fileInput) {
      dropZone.addEventListener('click', (e) => {
        if (e.target !== fileInput) fileInput.click();
      });

      fileInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
          this.processFile(e.target.files[0]);
          fileInput.value = '';
        }
      });

      dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('dragover');
      });

      dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('dragover');
      });

      dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
        if (e.dataTransfer.files.length > 0) {
          this.processFile(e.dataTransfer.files[0]);
        }
      });
    }

    if (sampleLink) {
      sampleLink.addEventListener('click', () => this.loadSamplePrescription());
    }

    if (addToCartBtn) {
      addToCartBtn.addEventListener('click', () => this.addSelectedToCart());
    }
  },

  async loadSamplePrescription() {
    try {
      this.resetScannerUI();
      this.setScannerState('active');

      const previewImg = document.getElementById('prescription-preview-img');
      if (previewImg) previewImg.src = '/assets/prescription_sample.png';

      this.updateStep('step-upload', 'active');

      const response = await fetch('/assets/prescription_sample.png');
      const blob = await response.blob();
      const file = new File([blob], 'prescription_sample.png', { type: 'image/png' });

      this.runOcrProcess(file);
    } catch (e) {
      console.error('Error loading sample prescription:', e);
      showToast('Error loading sample prescription asset', 'error');
      this.setScannerState('empty');
    }
  },

  processFile(file) {
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    const isImg = file.type.startsWith('image/') || /\.(jpe?g|png|gif|webp)$/i.test(file.name);

    if (!isPdf && !isImg) {
      showToast('Please upload a JPG, PNG, WEBP image or PDF prescription.', 'error');
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      showToast('File size exceeds 10MB limit.', 'error');
      return;
    }

    this.selectedFile = file;
    this.resetScannerUI();
    this.setScannerState('active');

    if (isPdf) {
      this.processPdfFile(file);
    } else {
      const reader = new FileReader();
      reader.onload = (e) => {
        const previewImg = document.getElementById('prescription-preview-img');
        if (previewImg) previewImg.src = e.target.result;
      };
      reader.readAsDataURL(file);
      this.runOcrProcess(file);
    }
  },

  async processPdfFile(file) {
    try {
      this.updateStep('step-upload', 'active');
      if (typeof window.pdfjsLib === 'undefined') {
        showToast('PDF engine still loading — please retry in 2 seconds or upload a screenshot image.', 'warning');
        this.setScannerState('empty');
        return;
      }

      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

      const arrayBuffer = await file.arrayBuffer();
      const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;

      // Render Page 1 preview onto canvas so user sees preview during scan AND ready for OCR fallback
      const page1 = await pdf.getPage(1);
      const viewport = page1.getViewport({ scale: 1.8 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext('2d');
      await page1.render({ canvasContext: ctx, viewport }).promise;

      const previewImg = document.getElementById('prescription-preview-img');
      if (previewImg) previewImg.src = canvas.toDataURL('image/png');

      this.updateStep('step-upload', 'done');
      this.updateStep('step-ocr', 'active');

      // Extract embedded text from all pages preserving line breaks by Y coordinate
      let fullText = '';
      for (let pNum = 1; pNum <= pdf.numPages; pNum++) {
        const page = await pdf.getPage(pNum);
        const content = await page.getTextContent();
        let lastY = null;
        let pageText = '';
        for (const item of content.items) {
          const y = item.transform ? Math.round(item.transform[5]) : null;
          if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
            pageText += '\n';
          }
          pageText += item.str + ' ';
          if (y !== null) lastY = y;
        }
        fullText += pageText + '\n';
      }

      const trimmedText = fullText.replace(/\s+\n/g, '\n').trim();
      let response = null;

      if (trimmedText.length >= 25) {
        // Digital text PDF -> analyze directly for 100% accuracy!
        this.updateStep('step-ocr', 'done');
        this.updateStep('step-match', 'active');
        response = await Api.analyzePrescriptionText(trimmedText);
        this.updateStep('step-match', 'done');
      } else {
        // Scanned image PDF -> convert rendered canvas to PNG and run OCR
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        const imgFile = new File([blob], 'pdf-page-1.png', { type: 'image/png' });
        response = await Api.uploadPrescription(imgFile);
        this.updateStep('step-ocr', 'done');
        this.updateStep('step-match', 'active');
        await new Promise(r => setTimeout(r, 350));
        this.updateStep('step-match', 'done');
      }

      if (response && response.success) {
        this.renderResults(
          response.text,
          response.matchedProducts,
          response.outOfStockMedicines,
          response.detectedTherapies || [],
          response.recommendedTherapists || []
        );
      } else {
        showToast((response && response.message) || 'Could not parse PDF prescription.', 'error');
        this.setScannerState('empty');
      }
    } catch (err) {
      console.error('PDF prescription error:', err);
      showToast('Failed to read PDF prescription. Try uploading a clear JPG/PNG photo.', 'error');
      this.setScannerState('empty');
    }
  },

  updateStep(stepId, status) {
    const stepEl = document.getElementById(stepId);
    if (!stepEl) return;

    stepEl.className = `scan-step ${status}`;
    const dot = stepEl.querySelector('.scan-step-dot');

    if (status === 'active') {
      dot.innerHTML = `<i class="ri-loader-4-line ri-spin"></i>`;
    } else if (status === 'done') {
      dot.innerHTML = `<i class="ri-check-line"></i>`;
    } else {
      dot.innerHTML = stepId.includes('upload') ? '1' : stepId.includes('ocr') ? '2' : '3';
    }
  },

  async runOcrProcess(file) {
    try {
      this.updateStep('step-upload', 'active');
      await new Promise(r => setTimeout(r, 450));
      this.updateStep('step-upload', 'done');

      this.updateStep('step-ocr', 'active');
      const response = await Api.uploadPrescription(file);
      this.updateStep('step-ocr', 'done');

      this.updateStep('step-match', 'active');
      await new Promise(r => setTimeout(r, 350));
      this.updateStep('step-match', 'done');

      if (response && response.success) {
        this.renderResults(
          response.text,
          response.matchedProducts,
          response.outOfStockMedicines,
          response.detectedTherapies || [],
          response.recommendedTherapists || []
        );
      } else {
        showToast((response && response.message) || 'Prescription parsing failed', 'error');
        this.setScannerState('empty');
      }
    } catch (e) {
      console.error(e);
      showToast('Prescription upload processing failed', 'error');
      this.setScannerState('empty');
    }
  },

  setScannerState(state) {
    const emptyState = document.getElementById('scanner-empty-state');
    const activeState = document.getElementById('scanner-active-state');
    const resultsState = document.getElementById('scanner-results-state');

    if (emptyState) emptyState.style.display = state === 'empty' ? 'block' : 'none';
    if (activeState) activeState.style.display = state === 'active' ? 'flex' : 'none';
    if (resultsState) resultsState.style.display = state === 'results' ? 'block' : 'none';
  },

  resetScannerUI() {
    this.updateStep('step-upload', 'idle');
    this.updateStep('step-ocr', 'idle');
    this.updateStep('step-match', 'idle');
    this.ocrMatchedProducts = [];
    this.detectedTherapies = [];
    this.recommendedTherapists = [];
  },

  escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  },

  renderResults(rawText, matchedList = [], outOfStockList = [], therapyList = [], therapistsList = []) {
    this.setScannerState('results');

    const rawLower = (rawText || '').toLowerCase();
    const detectedTherapies = (therapyList && therapyList.length > 0)
      ? therapyList
      : THERAPY_FALLBACK_KEYWORDS.filter(kw => rawLower.includes(kw));

    this.detectedTherapies = detectedTherapies;
    this.recommendedTherapists = therapistsList || [];
    this.ocrMatchedProducts = matchedList || [];

    // 1. Render clean filtered preview text (avoid ugly noise spam)
    const textBox = document.getElementById('ocr-raw-text');
    if (textBox) {
      const cleanLines = (rawText || '')
        .split('\n')
        .map(l => l.trim())
        .filter(l => l.length >= 3 && /[a-zA-Z\u0900-\u097F]{3,}/.test(l));
      textBox.textContent = cleanLines.slice(0, 25).join('\n') || 'No readable text extracted.';
    }

    // 2. Summary counts
    const summaryEl = document.getElementById('ocr-summary-counts');
    if (summaryEl) {
      const totalMeds = matchedList.length + outOfStockList.length;
      summaryEl.innerHTML = `
        <span class="ocr-badge-available"><i class="ri-check-line"></i> ${matchedList.length} Available in Store</span>
        ${outOfStockList.length > 0 ? `<span class="ocr-badge-oos"><i class="ri-medicine-bottle-line"></i> ${outOfStockList.length} External / Alternatives</span>` : ''}
        ${detectedTherapies.length > 0 ? `<span style="background:#eff6ff;color:#1d4ed8;padding:4px 12px;border-radius:20px;font-size:12px;font-weight:700;display:inline-flex;align-items:center;gap:5px;"><i class="ri-hand-heart-line"></i> ${detectedTherapies.length} Therapy Detected</span>` : ''}
        <span style="font-size:12px;color:var(--text-secondary);margin-left:4px;">(${totalMeds} medicines, ${detectedTherapies.length} therapies)</span>
      `;
    }

    const container = document.getElementById('ocr-matched-list');
    const therapyContainer = document.getElementById('ocr-therapy-section');
    const addAllBtn = document.getElementById('ocr-add-selected-btn');

    if (!container) return;

    const hasMatched = matchedList.length > 0;
    const hasOOS = outOfStockList.length > 0;
    const hasTherapies = detectedTherapies.length > 0;

    if (addAllBtn) {
      addAllBtn.style.display = hasMatched ? 'flex' : 'none';
      if (hasMatched) {
        addAllBtn.style.alignItems = 'center';
        addAllBtn.style.justifyContent = 'center';
        addAllBtn.style.gap = '8px';
      }
    }

    if (!hasMatched && !hasOOS && !hasTherapies) {
      container.innerHTML = `
        <div style="text-align: center; padding: 24px; color: var(--text-secondary); background: #fffbeb; border: 1px solid #fde68a; border-radius: 12px;">
          <i class="ri-alert-line" style="font-size: 30px; color: var(--warning);"></i>
          <p style="margin-top: 8px; font-weight: 700; color: #92400e;">No clear medicines or therapies detected in this image.</p>
          <p style="font-size: 12px; margin-top: 4px; color: #78350f;">Tips: Upload a clear straight photo of the prescription slip or upload your downloaded PDF directly.</p>
        </div>
      `;
      if (therapyContainer) therapyContainer.style.display = 'none';
      return;
    }

    let html = '';

    // ── MATCHED (Available in Store) Medicines ────────────────────
    if (hasMatched) {
      html += `<div class="ocr-section-header ocr-available-header">
        <i class="ri-checkbox-circle-line"></i> Available in VedNidan Store (${matchedList.length})
      </div>`;

      html += matchedList.map((item, idx) => {
        const qty = item.detectedQty || 1;
        const pNameSafe = this.escapeHtml(item.product.name);
        return `
        <div class="scan-result-item scan-result-available" style="flex-wrap:wrap;">
          <input type="checkbox" class="scan-result-checkbox" id="ocr-checkbox-${idx}" checked>
          <img class="scan-result-img" src="${item.product.image || ''}" alt="${pNameSafe}"
               onerror="this.src='https://images.unsplash.com/photo-1607613009820-a29f7bb81c04?auto=format&fit=crop&q=80&w=80'">
          <div class="scan-result-info" style="min-width:170px;">
            <div class="scan-result-name">${pNameSafe}</div>
            <div style="margin-top:3px;font-size:11px;color:var(--text-secondary);">
              <span>Rx: <em>${this.escapeHtml(item.prescribedName)}</em></span>
              ${item.form ? ` &bull; <span>${this.escapeHtml(item.form)}</span>` : ''}
            </div>
            <div style="margin-top:5px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <div style="display:inline-flex;align-items:center;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:16px;padding:1px 6px;gap:6px;font-size:11px;font-weight:700;color:#065f46;">
                <button type="button" onclick="Reader.adjustQty(${idx}, -1)" style="border:none;background:transparent;cursor:pointer;font-weight:800;color:#065f46;padding:0 3px;">-</button>
                <span id="ocr-qty-${idx}">${qty}</span>
                <button type="button" onclick="Reader.adjustQty(${idx}, 1)" style="border:none;background:transparent;cursor:pointer;font-weight:800;color:#065f46;padding:0 3px;">+</button>
              </div>
              ${item.directions ? `<span class="scan-result-dir-badge">${this.escapeHtml(item.directions)}</span>` : ''}
            </div>
          </div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;margin-left:auto;">
            <div class="scan-result-price" id="ocr-price-${idx}">₹${(item.product.price * qty).toLocaleString('en-IN')}</div>
            <button type="button" class="btn-primary" style="padding:5px 12px;font-size:11px;border-radius:8px;white-space:nowrap;"
                    onclick="Reader.addSingleToCart(${idx}, this)">
              <i class="ri-shopping-cart-2-line"></i> Add to Cart
            </button>
          </div>
        </div>
      `;
      }).join('');
    }

    // ── EXTERNAL / NOT LISTED MEDICINES + SUGGESTIONS ──────────────
    if (hasOOS) {
      html += `<div class="ocr-section-header ocr-oos-header" style="margin-top:${hasMatched ? '20px' : '0'};">
        <i class="ri-capsule-line"></i> Other Medicines on Prescription (${outOfStockList.length})
      </div>`;

      html += outOfStockList.map(item => {
        let suggestionsHtml = '';
        if (item.suggestions && item.suggestions.length > 0) {
          suggestionsHtml = `
            <div style="margin-top: 10px; padding-top: 10px; border-top: 1px dashed rgba(20,83,45,0.2); width: 100%;">
              <span style="font-size:11px; font-weight:700; color:#166534; text-transform:uppercase;">
                <i class="ri-sparkling-line"></i> Suggested Ayurvedic Remedies in Our Store:
              </span>
              <div style="display:flex; flex-direction:column; gap:8px; margin-top:8px;">
                ${item.suggestions.map(sug => `
                  <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; background:#ffffff; padding:8px 12px; border-radius:8px; border:1px solid #d1e7dd;">
                    <div style="display:flex; align-items:center; gap:8px;">
                      <img src="${sug.image || ''}" style="width:32px; height:32px; border-radius:6px; object-fit:contain; background:#f8fafc;" onerror="this.style.display='none'">
                      <div>
                        <div style="font-size:12.5px; font-weight:700; color:#0f172a;">${this.escapeHtml(sug.name)}</div>
                        <div style="font-size:11px; color:#475569;">₹${sug.price} &bull; ${this.escapeHtml(sug.category || 'Ayurveda')}</div>
                      </div>
                    </div>
                    <button type="button" class="btn-primary" style="padding:6px 12px; font-size:11px; border-radius:8px; white-space:nowrap;"
                            onclick="Cart.addItem(${sug.id}, 1); this.innerHTML='Added'; this.disabled=true;">
                      <i class="ri-shopping-cart-2-line"></i> Add to Cart
                    </button>
                  </div>
                `).join('')}
              </div>
            </div>
          `;
        }

        return `
        <div class="scan-result-item scan-result-oos" style="flex-direction:column; align-items:stretch; opacity:1;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; width:100%;">
            <div style="display:flex; gap:12px;">
              <div class="scan-result-oos-icon"><i class="ri-medicine-bottle-line"></i></div>
              <div class="scan-result-info">
                <div class="scan-result-name">${this.escapeHtml(item.name)}</div>
                <div style="margin-top:4px;font-size:11px;color:var(--text-secondary);">
                  ${item.form ? `<span>${this.escapeHtml(item.form)}</span>` : ''}
                  ${item.directions ? ` &bull; <span>${this.escapeHtml(item.directions)}</span>` : ''}
                </div>
              </div>
            </div>
            <div class="scan-result-oos-tag">
              <i class="ri-information-line"></i> ${this.escapeHtml(item.status || 'External Rx')}
            </div>
          </div>
          ${suggestionsHtml}
        </div>
        `;
      }).join('');
    }

    container.innerHTML = html;

    // ── DETECTED THERAPIES + DIRECT THERAPIST BOOKING ──────────────
    if (therapyContainer) {
      if (hasTherapies) {
        const primaryTherapy = detectedTherapies[0];
        const safePrimary = this.escapeHtml(primaryTherapy).replace(/'/g, "\\'");

        // Fallback to live TherapistBooking list if backend didn't attach any
        let therapistsToShow = therapistsList;
        if ((!therapistsToShow || therapistsToShow.length === 0) && typeof TherapistBooking !== 'undefined' && Array.isArray(TherapistBooking.therapists)) {
          therapistsToShow = TherapistBooking.therapists.slice(0, 3).map(t => ({
            ...t,
            matchedTherapies: detectedTherapies
          }));
        }

        const therapistCardsHtml = (therapistsToShow || []).map(th => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:#ffffff;border:1px solid #bfdbfe;border-radius:12px;padding:12px 14px;margin-top:10px;">
            <div style="display:flex;align-items:center;gap:12px;">
              <img src="${th.avatar || 'assets/doctor_avatar.png'}" alt="${this.escapeHtml(th.name)}"
                   style="width:46px;height:46px;border-radius:50%;object-fit:cover;border:2px solid #0d9488;"
                   onerror="this.src='assets/doctor_avatar.png'">
              <div>
                <div style="font-weight:800;font-size:14px;color:#0f172a;">${this.escapeHtml(th.name)}</div>
                <div style="font-size:12px;color:#0d9488;font-weight:600;">${this.escapeHtml(th.specialty || 'Panchakarma Therapist')}</div>
                <div style="font-size:11px;color:#475569;margin-top:2px;">
                  ⭐ ${th.rating || 4.8} &bull; ${this.escapeHtml(th.experience || '15 yrs exp')} &bull; <strong>Visit ₹${th.fee !== undefined ? th.fee : 799}</strong>
                </div>
              </div>
            </div>
            <button type="button"
                    style="background:linear-gradient(135deg,#0f766e,#0d9488);color:#ffffff;border:none;padding:9px 16px;border-radius:10px;font-size:12px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;"
                    onclick="Reader.bookTherapist(${th.id}, '${safePrimary}')">
              <i class="ri-calendar-check-line"></i> Book ${this.escapeHtml(th.name.split(' ').slice(0, 2).join(' '))}
            </button>
          </div>
        `).join('');

        therapyContainer.style.display = 'block';
        therapyContainer.innerHTML = `
          <div style="background:#eff6ff;border:1.5px solid #93c5fd;border-radius:14px;padding:18px 20px;margin-top:18px;margin-bottom:18px;">
            <div style="font-weight:800;font-size:14px;color:#1e3a8a;margin-bottom:10px;display:flex;align-items:center;gap:8px;">
              <i class="ri-hand-heart-line" style="font-size:18px;color:#1d4ed8;"></i>
              Therapies Detected in Prescription (${detectedTherapies.length})
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
              ${detectedTherapies.map(t => `
                <span style="background:#dbeafe;color:#1e40af;border:1px solid #93c5fd;padding:4px 12px;border-radius:20px;font-size:12px;font-weight:700;text-transform:capitalize;">
                  <i class="ri-leaf-line"></i> ${this.escapeHtml(t)}
                </span>
              `).join('')}
            </div>
            <p style="font-size:12.5px;color:#1e3a8a;margin:0 0 8px;font-weight:500;">
              Recommended certified VedNidan therapists for your prescribed therapy — click below to book immediately:
            </p>
            ${therapistCardsHtml}
            <div style="margin-top:14px;">
              <button type="button"
                style="background:#1d4ed8;color:#fff;border:none;padding:10px 20px;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:8px;"
                onclick="Reader.bookTherapist(${(therapistsToShow && therapistsToShow[0]) ? therapistsToShow[0].id : 201}, '${safePrimary}')">
                <i class="ri-hand-heart-line"></i> View All Therapists &amp; Book Session
              </button>
            </div>
          </div>
        `;
      } else {
        therapyContainer.style.display = 'none';
      }
    }
  },

  adjustQty(idx, delta) {
    const item = this.ocrMatchedProducts[idx];
    if (!item) return;
    item.detectedQty = Math.max(1, Math.min(20, (item.detectedQty || 1) + delta));
    const qtyEl = document.getElementById(`ocr-qty-${idx}`);
    const priceEl = document.getElementById(`ocr-price-${idx}`);
    if (qtyEl) qtyEl.textContent = item.detectedQty;
    if (priceEl) priceEl.textContent = `₹${(item.product.price * item.detectedQty).toLocaleString('en-IN')}`;
  },

  addSingleToCart(idx, btnEl) {
    const item = this.ocrMatchedProducts[idx];
    if (!item || typeof Cart === 'undefined') return;
    Cart.addItem(item.product.id, item.detectedQty || 1);
    if (btnEl) {
      btnEl.innerHTML = '<i class="ri-check-line"></i> Added!';
      btnEl.disabled = true;
      setTimeout(() => {
        btnEl.innerHTML = '<i class="ri-shopping-cart-2-line"></i> Add to Cart';
        btnEl.disabled = false;
      }, 2000);
    }
  },

  bookTherapist(therapistId, preferredTherapy) {
    if (typeof switchUnifiedBookingTab === 'function') {
      switchUnifiedBookingTab('therapist');
    }
    setTimeout(() => {
      if (typeof TherapistBooking !== 'undefined' && TherapistBooking.selectTherapistById) {
        TherapistBooking.selectTherapistById(therapistId, preferredTherapy);
      }
      if (typeof showToast === 'function') {
        showToast(`Selected therapist for ${preferredTherapy || 'Ayurvedic Therapy'} — pick your date & time slot!`);
      }
    }, 150);
  },

  addSelectedToCart() {
    let addedCount = 0;

    this.ocrMatchedProducts.forEach((item, idx) => {
      const checkbox = document.getElementById(`ocr-checkbox-${idx}`);
      if (checkbox && checkbox.checked) {
        Cart.addItem(item.product.id, item.detectedQty || 1);
        addedCount++;
      }
    });

    if (addedCount > 0) {
      showToast(`Added ${addedCount} prescription item(s) to cart!`);
    } else {
      showToast('No items checked to add.', 'warning');
    }
  }
};
