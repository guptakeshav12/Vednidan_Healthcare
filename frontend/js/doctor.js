// AI Doctor Consultation Handler with 7-Question State Machine
// Enhanced with: Knowledge Base treatment, PDF prescription, medicine availability popup

const Doctor = {
  chatLogs: [],
  isTyping: false,
  lastTreatment: null,   // stores last received treatment object for PDF / modal
  lastChatState: null,   // stores last chatState for patient details in PDF
  chatState: {
    step: 0,
    language: "",
    name: "",
    weight: "",
    height: "",
    problem: "",
    duration: "",
    symptom: "",
    scores: { vata: 0, pitta: 0, kapha: 0 }
  },

  init() {
    this.renderWelcomeMessage();
    this.setupListeners();
    this.setupMedicineModal();
  },

  setupListeners() {
    const sendBtn = document.getElementById('chat-send-btn');
    const inputField = document.getElementById('chat-user-input');
    const clearBtn = document.getElementById('clear-chat-btn');

    if (sendBtn && inputField) {
      sendBtn.addEventListener('click', () => this.sendMessage());
      inputField.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') this.sendMessage();
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        this.resetConsultation();
      });
    }

    // Suggestions panel click handler
    const suggestionsPanel = document.getElementById('chat-suggestions-chips');
    if (suggestionsPanel) {
      suggestionsPanel.addEventListener('click', (e) => {
        const chip = e.target.closest('.suggestion-chip');
        if (chip) {
          const queryText = chip.textContent.trim();
          this.sendMessage(queryText);
        }
      });
    }
  },

  setupMedicineModal() {
    const closeBtn = document.getElementById('med-avail-close-btn');
    const dismissBtn = document.getElementById('med-avail-dismiss-btn');
    const backdrop = document.getElementById('med-avail-backdrop');
    const addAllBtn = document.getElementById('med-avail-add-all-btn');

    const closeModal = () => {
      if (backdrop) backdrop.classList.remove('active');
    };

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (dismissBtn) dismissBtn.addEventListener('click', closeModal);
    if (backdrop) {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal();
      });
    }

    if (addAllBtn) {
      addAllBtn.addEventListener('click', () => {
        const list = document.getElementById('med-avail-list');
        if (!list) return;
        const availBtns = list.querySelectorAll('[data-product-id]');
        let count = 0;
        availBtns.forEach(btn => {
          const pid = parseInt(btn.getAttribute('data-product-id'));
          if (pid && typeof Cart !== 'undefined') {
            Cart.addItem(pid, 1);
            count++;
          }
        });
        if (count > 0) {
          closeModal();
          if (typeof showToast === 'function') showToast(`✅ Added ${count} available medicines to cart!`);
        } else {
          if (typeof showToast === 'function') showToast('No available store medicines to add.');
        }
      });
    }
  },

  resetConsultation() {
    this.chatState = {
      step: 0,
      language: "",
      name: "",
      weight: "",
      height: "",
      problem: "",
      duration: "",
      symptom: "",
      scores: { vata: 0, pitta: 0, kapha: 0 }
    };
    this.chatLogs = [];
    this.lastTreatment = null;
    this.lastChatState = null;
    const container = document.getElementById('chat-messages-log');
    if (container) container.innerHTML = '';
    this.renderWelcomeMessage();
  },

  renderWelcomeMessage() {
    const welcomeText = `Namaste 🙏 Welcome to VedNidan AI Doctor. Please choose your preferred language to begin / कृपया अपनी पसंदीदा भाषा चुनें / कृपया तुमची सोयीची भाषा निवडा:`;
    this.appendMessage('doctor', welcomeText, [], ["English", "Hindi (हिंदी)", "Marathi (मराठी)"]);
  },

  async sendMessage(customText = null) {
    const inputField = document.getElementById('chat-user-input');
    if (!inputField || this.isTyping) return;

    const messageText = customText || inputField.value.trim();
    if (!messageText) return;

    // Reset input field
    if (!customText) inputField.value = '';

    // If user asks to restart, trigger the reset
    if (messageText.toLowerCase() === "restart consultation" || messageText.toLowerCase() === "restart chat") {
      this.resetConsultation();
      return;
    }

    // Append user message
    this.appendMessage('user', messageText);

    // Set typing loader state
    this.setTypingIndicator(true);

    try {
      // Call backend API passing the current state
      const response = await fetch((window.API_BASE || '/api') + '/doctor/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ 
          message: messageText,
          chatState: this.chatState
        })
      });

      if (!response.ok) throw new Error('Failed to consult AI Doctor');
      const data = await response.json();

      // Disable typing loader state
      this.setTypingIndicator(false);

      // Update state locally
      if (data.chatState) {
        this.lastChatState = { ...data.chatState };
        this.chatState = data.chatState;
      }

      // Store treatment for PDF and medicine modal
      if (data.treatment) {
        this.lastTreatment = data.treatment;
      }

      // Detect if consultation is complete (step 12 = report generated)
      const isReport = data.chatState && data.chatState.step === 12;

      // Append Doctor reply with products and follow-up chips
      this.appendMessage(
        'doctor', 
        data.reply, 
        data.recommendedProducts, 
        data.suggestedQuestions,
        isReport  // show action buttons only when report is ready
      );

      // If report generated, show action buttons and trigger medicine modal
      if (isReport && this.lastTreatment) {
        // Slight delay so user reads the report first
        setTimeout(() => {
          this.showMedicineAvailabilityModal(this.lastTreatment.medicines || []);
        }, 800);
      }

    } catch (error) {
      console.error('API Error (sendMessage):', error);
      this.setTypingIndicator(false);
      this.appendMessage(
        'doctor', 
        "I'm having trouble connecting to my diagnosis center. Let me reset our consultation. Please describe your symptoms again.",
        [], 
        ["Anxiety & Insomnia", "Slow Digestion", "Hair Thinning"]
      );
      this.chatState = { step: 0, symptom: "", scores: { vata: 0, pitta: 0, kapha: 0 } };
    }
  },

  setTypingIndicator(show) {
    this.isTyping = show;
    const log = document.getElementById('chat-messages-log');
    if (!log) return;

    const existingLoader = document.getElementById('chat-typing-loader');
    if (show) {
      if (existingLoader) return;
      const loader = document.createElement('div');
      loader.className = 'typing-indicator';
      loader.id = 'chat-typing-loader';
      loader.innerHTML = `
        <span class="typing-dot"></span>
        <span class="typing-dot"></span>
        <span class="typing-dot"></span>
      `;
      log.appendChild(loader);
      this.scrollToBottom();
    } else {
      if (existingLoader) existingLoader.remove();
    }
  },

  formatMarkdownMessage(rawText) {
    const lines = String(rawText || '').split('\n');
    const out = [];
    let inList = false;
    let inTable = false;
    let tableRows = [];

    const formatInline = (s) => s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.*?)\*/g, '<em>$1</em>');

    const flushList = () => {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
    };

    const flushTable = () => {
      if (!inTable || tableRows.length === 0) {
        inTable = false;
        tableRows = [];
        return;
      }
      const rows = tableRows.filter(r => !/^\|\s*[-:|\s]+\|$/.test(r.trim()));
      if (rows.length > 0) {
        let tbl = '<table class="chat-dosha-table">';
        rows.forEach((r, idx) => {
          const cells = r.split('|').slice(1, -1).map(c => formatInline(c.trim()));
          const tag = idx === 0 ? 'th' : 'td';
          tbl += '<tr>' + cells.map(c => `<${tag}>${c}</${tag}>`).join('') + '</tr>';
        });
        tbl += '</table>';
        out.push(tbl);
      }
      inTable = false;
      tableRows = [];
    };

    lines.forEach((rawLine) => {
      const line = rawLine.trim();

      if (line.startsWith('|') && line.endsWith('|')) {
        flushList();
        inTable = true;
        tableRows.push(line);
        return;
      } else if (inTable) {
        flushTable();
      }

      if (/^---+$/.test(line)) {
        flushList();
        out.push('<hr class="chat-rx-hr">');
      } else if (line.startsWith('#### ')) {
        flushList();
        out.push(`<h4>${formatInline(line.slice(5))}</h4>`);
      } else if (line.startsWith('### ')) {
        flushList();
        out.push(`<h3 class="chat-rx-h3">${formatInline(line.slice(4))}</h3>`);
      } else if (line.startsWith('## ')) {
        flushList();
        out.push(`<h2 class="chat-rx-h2">${formatInline(line.slice(3))}</h2>`);
      } else if (line.startsWith('> ')) {
        flushList();
        out.push(`<div class="chat-report-blockquote">${formatInline(line.slice(2))}</div>`);
      } else if (/^[-•]\s+/.test(line)) {
        if (!inList) {
          out.push('<ul class="chat-rx-list">');
          inList = true;
        }
        out.push(`<li>${formatInline(line.replace(/^[-•]\s+/, ''))}</li>`);
      } else if (line === '') {
        flushList();
        out.push('<br>');
      } else {
        flushList();
        out.push(`${formatInline(line)}<br>`);
      }
    });

    flushList();
    flushTable();
    return out.join('').replace(/(<br>){3,}/g, '<br><br>');
  },

  appendMessage(sender, text, products = [], suggestions = [], showReportActions = false) {
    const log = document.getElementById('chat-messages-log');
    if (!log) return;

    const message = document.createElement('div');
    message.className = `message-bubble ${sender}`;

    const formattedText = this.formatMarkdownMessage(text);

    message.innerHTML = `
      <div class="message-content">${formattedText}</div>
    `;

    // Render associated recommended products inside the chat bubble
    if (sender === 'doctor' && products && products.length > 0) {
      const productsGrid = document.createElement('div');
      productsGrid.className = 'chat-products-grid';

      products.forEach(p => {
        const prodCard = document.createElement('div');
        prodCard.className = 'chat-product-card';
        prodCard.innerHTML = `
          <img class="chat-product-img" src="${p.image}" alt="${p.name}" onerror="this.src='https://images.unsplash.com/photo-1607613009820-a29f7bb81c04?auto=format&fit=crop&q=80&w=100'">
          <div class="chat-product-details">
            <div class="chat-product-name">${p.name}</div>
            <div class="chat-product-price">₹${p.price}</div>
          </div>
          <button class="chat-product-add" onclick="Cart.addItem(${p.id}, 1)">Add to Cart</button>
        `;
        productsGrid.appendChild(prodCard);
      });

      message.appendChild(productsGrid);
    }

    // Show report action buttons (PDF Download + Medicine Availability + Book Therapist)
    if (sender === 'doctor' && showReportActions) {
      const actionsDiv = document.createElement('div');
      actionsDiv.className = 'report-action-btns';
      const hasTherapies = this.lastTreatment && Array.isArray(this.lastTreatment.therapies) && this.lastTreatment.therapies.length > 0;
      actionsDiv.innerHTML = `
        <button class="report-btn-pdf" onclick="Doctor.generatePrescriptionPDF()">
          <i class="ri-file-pdf-2-line"></i> Download Prescription PDF
        </button>
        <button class="report-btn-med" onclick="Doctor.showMedicineAvailabilityModal(Doctor.lastTreatment ? Doctor.lastTreatment.medicines || [] : [])">
          <i class="ri-store-2-line"></i> Check Medicine Store
        </button>
        ${hasTherapies ? `
        <button class="report-btn-therapist" onclick="if(typeof switchUnifiedBookingTab==='function') switchUnifiedBookingTab('therapist');">
          <i class="ri-hand-heart-line"></i> Book Therapist
        </button>` : ''}
      `;
      message.appendChild(actionsDiv);
    }

    // Add time details
    const time = document.createElement('div');
    time.className = 'message-meta';
    const now = new Date();
    time.textContent = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
    message.appendChild(time);

    log.appendChild(message);
    this.scrollToBottom();

    // Render suggestion chips
    this.renderSuggestionChips(suggestions);
  },

  renderSuggestionChips(suggestions) {
    const container = document.getElementById('chat-suggestions-chips');
    if (!container) return;

    if (!suggestions || suggestions.length === 0) {
      container.innerHTML = '';
      container.style.padding = '0';
      return;
    }

    container.style.padding = '12px 24px';
    container.innerHTML = suggestions.map(q => `
      <div class="suggestion-chip">${q}</div>
    `).join('');
  },

  scrollToBottom() {
    const log = document.getElementById('chat-messages-log');
    if (log) {
      log.scrollTop = log.scrollHeight;
    }
  },

  // ─────────────────────────────────────────────────────────────────
  // PRESCRIPTION PDF GENERATOR (Clean Vector A4 + Unicode Devanagari Support)
  // ─────────────────────────────────────────────────────────────────
  async loadLogoDataUrl() {
    const sources = [
      'assets/vednidan-logo-clean.png',
      'assets/vednidan-logo-transparent.png',
      '/assets/vednidan-logo-clean.png',
      '/assets/vednidan-logo-transparent.png'
    ];

    for (const src of sources) {
      try {
        const res = await fetch(src, { cache: 'force-cache' });
        if (!res.ok) continue;
        const blob = await res.blob();
        const rawUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        // Re-draw onto square white PNG canvas so jsPDF always embeds cleanly
        const composed = await new Promise((resolve) => {
          const img = new Image();
          img.onload = () => {
            try {
              const size = Math.max(img.naturalWidth || 240, img.naturalHeight || 240, 240);
              const canvas = document.createElement('canvas');
              canvas.width = size;
              canvas.height = size;
              const ctx = canvas.getContext('2d');
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, size, size);
              const pad = Math.round(size * 0.06);
              const avail = size - pad * 2;
              const scale = Math.min(avail / (img.naturalWidth || avail), avail / (img.naturalHeight || avail));
              const w = (img.naturalWidth || avail) * scale;
              const h = (img.naturalHeight || avail) * scale;
              ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
              resolve(canvas.toDataURL('image/png'));
            } catch (err) {
              resolve(null);
            }
          };
          img.onerror = () => resolve(null);
          img.src = rawUrl;
        });
        if (composed) return composed;
      } catch (e) {
        // try next source
      }
    }
    return null;
  },

  cleanMarkdownSyntax(str) {
    return String(str || '')
      .replace(/```[\s\S]*?```/g, '')
      .replace(/\*\*(.*?)\*\*/g, '$1')
      .replace(/\*(.*?)\*/g, '$1')
      .replace(/^[#>\s]+/gm, '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  },

  normalizeAscii(str) {
    return this.cleanMarkdownSyntax(str)
      .replace(/[\u2013\u2014]/g, ' - ')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/\u2022/g, '-')
      .replace(/\u20B9/g, 'Rs. ')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  },

  async generateUnicodeCanvasPdf(doc, { logoDataUrl, state, tx, patientName, dateStr, timeStr, rxId, safeFileName }) {
    // High-resolution A4 canvas pages (1654 x 2339 px ~ 200 DPI) supporting Devanagari/Hindi/Marathi cleanly
    const W = 1654;
    const H = 2339;
    const M = 110;
    const CW = W - M * 2;
    const pages = [];

    let logoImg = null;
    if (logoDataUrl) {
      logoImg = await new Promise((resolve) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => resolve(null);
        im.src = logoDataUrl;
      });
    }

    const createPage = (isFirst) => {
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
      pages.push(canvas);

      if (isFirst) {
        // Header banner
        ctx.fillStyle = '#0d3b26';
        ctx.fillRect(0, 0, W, 310);
        ctx.fillStyle = '#16a34a';
        ctx.fillRect(0, 294, W, 16);

        // Logo card
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.roundRect(M, 42, 210, 210, 24);
        ctx.fill();
        if (logoImg) {
          ctx.drawImage(logoImg, M + 10, 52, 190, 190);
        } else {
          ctx.fillStyle = '#0d3b26';
          ctx.font = 'bold 110px sans-serif';
          ctx.fillText('V', M + 68, 185);
        }

        const hx = M + 245;
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 54px "Nirmala UI", "Segoe UI", sans-serif';
        ctx.fillText('VedNidan Healthcare', hx, 110);
        ctx.fillStyle = '#bbf7d0';
        ctx.font = '600 28px "Nirmala UI", "Segoe UI", sans-serif';
        ctx.fillText('Ayurvedic AI Consultation & Prescription Report', hx, 160);
        ctx.fillStyle = '#dcfce7';
        ctx.font = '24px "Nirmala UI", "Segoe UI", sans-serif';
        ctx.fillText('285 A, Shreenathpuram, Kota, Rajasthan | Ph: +91 97729 15042', hx, 205);
        ctx.fillText('www.vednidan.healthcare | Authentic Ayurveda & Panchakarma', hx, 244);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#fde68a';
        ctx.font = 'bold 26px "Nirmala UI", "Segoe UI", sans-serif';
        ctx.fillText('Rx: ' + rxId, W - M, 108);
        ctx.fillStyle = '#dcfce7';
        ctx.font = '24px "Nirmala UI", "Segoe UI", sans-serif';
        ctx.fillText('Date: ' + dateStr, W - M, 152);
        ctx.fillText('Time: ' + timeStr, W - M, 192);
        ctx.textAlign = 'left';
        return { ctx, y: 360 };
      } else {
        ctx.fillStyle = '#0d3b26';
        ctx.fillRect(0, 0, W, 76);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 24px "Nirmala UI", "Segoe UI", sans-serif';
        ctx.fillText('VedNidan Healthcare — AI Prescription Report', M, 48);
        ctx.textAlign = 'right';
        ctx.fillText('Rx: ' + rxId, W - M, 48);
        ctx.textAlign = 'left';
        return { ctx, y: 125 };
      }
    };

    let page = createPage(true);

    const ensureSpace = (needed) => {
      if (page.y + needed > H - 120) {
        page = createPage(false);
      }
    };

    const wrapLines = (ctx, text, maxW, font) => {
      ctx.font = font;
      const words = this.cleanMarkdownSyntax(text).split(/\s+/);
      const lines = [];
      let line = '';
      for (const word of words) {
        const test = line ? line + ' ' + word : word;
        if (ctx.measureText(test).width > maxW && line) {
          lines.push(line);
          line = word;
        } else {
          line = test;
        }
      }
      if (line) lines.push(line);
      return lines;
    };

    const drawSectionHeader = (title) => {
      ensureSpace(120);
      page.ctx.fillStyle = '#165a3c';
      page.ctx.beginPath();
      page.ctx.roundRect(M, page.y, CW, 52, 8);
      page.ctx.fill();
      page.ctx.fillStyle = '#ffffff';
      page.ctx.font = 'bold 26px "Nirmala UI", "Segoe UI", sans-serif';
      page.ctx.fillText(title, M + 24, page.y + 35);
      page.y += 72;
    };

    // 1. Patient Information Box
    ensureSpace(270);
    page.ctx.fillStyle = '#edf7f2';
    page.ctx.strokeStyle = '#165a3c';
    page.ctx.lineWidth = 3;
    page.ctx.fillRect(M, page.y, CW, 240);
    page.ctx.strokeRect(M, page.y, CW, 240);
    page.ctx.fillStyle = '#165a3c';
    page.ctx.font = 'bold 22px "Nirmala UI", "Segoe UI", sans-serif';
    page.ctx.fillText('1. PATIENT CONSULTATION DETAILS', M + 28, page.y + 42);
    page.ctx.fillStyle = '#0f172a';
    page.ctx.font = 'bold 30px "Nirmala UI", "Segoe UI", sans-serif';
    page.ctx.fillText('Patient: ' + this.cleanMarkdownSyntax(patientName), M + 28, page.y + 92);
    page.ctx.font = '26px "Nirmala UI", "Segoe UI", sans-serif';
    page.ctx.fillStyle = '#334155';
    page.ctx.fillText('Weight: ' + this.cleanMarkdownSyntax(state.weight || 'N/A'), M + 28, page.y + 138);
    page.ctx.fillText('Height: ' + this.cleanMarkdownSyntax(state.height || 'N/A'), M + CW / 2, page.y + 138);
    page.ctx.fillText('Duration: ' + this.cleanMarkdownSyntax(state.duration || 'N/A'), M + 28, page.y + 180);
    page.ctx.fillText('Language: ' + this.cleanMarkdownSyntax(state.language || 'Hindi / English'), M + CW / 2, page.y + 180);
    const compLines = wrapLines(page.ctx, 'Concern: ' + (state.problem || 'General Consultation'), CW - 56, '24px "Nirmala UI", "Segoe UI", sans-serif');
    page.ctx.fillText(compLines[0] || '', M + 28, page.y + 220);
    page.y += 280;

    // 2. Dosha Box
    if (state.scores) {
      ensureSpace(220);
      const { vata = 0, pitta = 0, kapha = 0 } = state.scores;
      const dominant = vata >= pitta && vata >= kapha ? 'Vata (वात)' : pitta >= kapha ? 'Pitta (पित्त)' : 'Kapha (कफ)';
      page.ctx.fillStyle = '#f5f0ff';
      page.ctx.strokeStyle = '#6d28d9';
      page.ctx.lineWidth = 2;
      page.ctx.fillRect(M, page.y, CW, 175);
      page.ctx.strokeRect(M, page.y, CW, 175);
      page.ctx.fillStyle = '#5b21b6';
      page.ctx.font = 'bold 22px "Nirmala UI", "Segoe UI", sans-serif';
      page.ctx.fillText('2. PRAKRITI-VIKRITI (TRIDOSHA) ASSESSMENT', M + 28, page.y + 42);
      page.ctx.fillStyle = '#1e293b';
      page.ctx.font = '27px "Nirmala UI", "Segoe UI", sans-serif';
      page.ctx.fillText(`Vata: ${vata}/7   |   Pitta: ${pitta}/7   |   Kapha: ${kapha}/7`, M + 28, page.y + 92);
      page.ctx.fillStyle = '#5b21b6';
      page.ctx.font = 'bold 28px "Nirmala UI", "Segoe UI", sans-serif';
      page.ctx.fillText('Dominant Dosha: ' + dominant, M + 28, page.y + 142);
      page.y += 215;
    }

    // 3. Diagnosis
    if (tx && tx.diagnosis) {
      drawSectionHeader('3. CLASSICAL AYURVEDIC DIAGNOSIS (NIDAN)');
      const lines = wrapLines(page.ctx, tx.diagnosis, CW - 40, '27px "Nirmala UI", "Segoe UI", sans-serif');
      ensureSpace(lines.length * 40 + 40);
      page.ctx.fillStyle = '#1e293b';
      page.ctx.font = '27px "Nirmala UI", "Segoe UI", sans-serif';
      lines.forEach(ln => {
        ensureSpace(44);
        page.ctx.fillText(ln, M + 20, page.y + 24);
        page.y += 40;
      });
      page.y += 28;
    }

    // Helper for numbered items
    const drawListSection = (title, items, tint) => {
      if (!items || !items.length) return;
      drawSectionHeader(title);
      items.forEach((item, i) => {
        const lines = wrapLines(page.ctx, `${i + 1}. ${item}`, CW - 50, '26px "Nirmala UI", "Segoe UI", sans-serif');
        const boxH = lines.length * 38 + 26;
        ensureSpace(boxH + 12);
        page.ctx.fillStyle = i % 2 === 0 ? tint : '#ffffff';
        page.ctx.fillRect(M, page.y, CW, boxH);
        page.ctx.fillStyle = '#1e293b';
        page.ctx.font = '26px "Nirmala UI", "Segoe UI", sans-serif';
        lines.forEach((ln, li) => {
          page.ctx.fillText(ln, M + 22, page.y + 34 + li * 38);
        });
        page.y += boxH + 8;
      });
      page.y += 22;
    };

    drawListSection('4. PRESCRIBED CLASSICAL MEDICINES (SHASTRA-OKTA AUSHADHI)', tx?.medicines, '#f0fdf4');
    drawListSection('5. AUTHENTIC HOME REMEDIES (GRIHYA CHIKITSA)', tx?.homeRemedies, '#fffbeb');
    drawListSection('6. PANCHAKARMA & THERAPY PRESCRIPTION', tx?.therapies, '#eff6ff');

    // Follow-up
    ensureSpace(190);
    page.ctx.fillStyle = '#edf7f2';
    page.ctx.strokeStyle = '#165a3c';
    page.ctx.lineWidth = 2;
    page.ctx.fillRect(M, page.y, CW, 130);
    page.ctx.strokeRect(M, page.y, CW, 130);
    page.ctx.fillStyle = '#0d3b26';
    page.ctx.font = 'bold 26px "Nirmala UI", "Segoe UI", sans-serif';
    page.ctx.fillText('7. FOLLOW-UP INSTRUCTIONS', M + 26, page.y + 44);
    page.ctx.fillStyle = '#334155';
    page.ctx.font = '24px "Nirmala UI", "Segoe UI", sans-serif';
    page.ctx.fillText('Follow this protocol for 21 days. Consult a registered Vaidya before starting medicines.', M + 26, page.y + 88);
    page.y += 170;

    // Signature footer with logo
    ensureSpace(140);
    page.ctx.strokeStyle = '#cbd5e1';
    page.ctx.beginPath();
    page.ctx.moveTo(M, page.y);
    page.ctx.lineTo(W - M, page.y);
    page.ctx.stroke();
    page.y += 28;
    if (logoImg) {
      page.ctx.drawImage(logoImg, M, page.y, 90, 90);
    }
    page.ctx.fillStyle = '#0d3b26';
    page.ctx.font = 'bold 26px "Nirmala UI", "Segoe UI", sans-serif';
    page.ctx.fillText('VedNidan Healthcare — Charak AI Consultation Engine', M + 115, page.y + 34);
    page.ctx.fillStyle = '#64748b';
    page.ctx.font = '21px "Nirmala UI", "Segoe UI", sans-serif';
    page.ctx.fillText('This AI Ayurvedic guidance report is verified for informational support. Always consult a Vaidya.', M + 115, page.y + 72);

    // Add page footers & embed canvas pages into jsPDF
    const pW = doc.internal.pageSize.getWidth();
    const pH = doc.internal.pageSize.getHeight();
    pages.forEach((cvs, idx) => {
      const c = cvs.getContext('2d');
      c.fillStyle = '#94a3b8';
      c.font = '20px sans-serif';
      c.textAlign = 'center';
      c.fillText(`VedNidan Healthcare | Rx: ${rxId} | Page ${idx + 1} of ${pages.length}`, W / 2, H - 45);
      if (idx > 0) doc.addPage();
      doc.addImage(cvs.toDataURL('image/jpeg', 0.94), 'JPEG', 0, 0, pW, pH);
    });

    doc.save(`VedNidan_Prescription_${safeFileName}_${new Date().toISOString().slice(0, 10)}.pdf`);
  },

  async generatePrescriptionPDF() {
    if (typeof window.jspdf === 'undefined') {
      showToast('PDF generator is loading, please wait a moment and try again.', 'warning');
      return;
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const logoDataUrl = await this.loadLogoDataUrl();

    const state = this.lastChatState || this.chatState;
    const tx = this.lastTreatment;
    const rawPatientName = String(state.name || 'Patient').replace(/\*\*/g, '').trim() || 'Patient';
    const safeFileName = rawPatientName.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'Patient';
    const now = new Date();
    const dateStr = now.toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });
    const timeStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const rxId = 'VN-' + now.getFullYear() + String(now.getMonth()+1).padStart(2,'0') + String(now.getDate()).padStart(2,'0') + '-' + String(now.getHours()).padStart(2,'0') + String(now.getMinutes()).padStart(2,'0');

    // Detect if Devanagari / non-Latin Unicode characters exist in patient or treatment data
    const allContentBlob = [
      rawPatientName, state.problem, state.duration,
      tx?.diagnosis, tx?.diet,
      ...(tx?.medicines || []), ...(tx?.homeRemedies || []), ...(tx?.therapies || [])
    ].filter(Boolean).join(' ');

    if (/[\u0900-\u097F]/.test(allContentBlob)) {
      await this.generateUnicodeCanvasPdf(doc, {
        logoDataUrl, state, tx, patientName: rawPatientName, dateStr, timeStr, rxId, safeFileName
      });
      if (typeof showToast === 'function') showToast('Prescription PDF downloaded successfully!');
      return;
    }

    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 16;
    let y = 0;

    const safeText = (str) => this.normalizeAscii(str);

    const drawRect = (x, yPos, w, h, fillColor) => {
      doc.setFillColor(...fillColor);
      doc.rect(x, yPos, w, h, 'F');
    };

    const checkPageBreak = (needed = 20) => {
      if (y + needed > pageH - 20) {
        doc.addPage();
        drawRect(0, 0, pageW, 11, [13, 59, 38]);
        doc.setFontSize(7.5); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
        doc.text('VedNidan Healthcare - AI Ayurvedic Prescription Report', margin, 7.2);
        doc.text('Rx ID: ' + rxId, pageW - margin, 7.2, { align: 'right' });
        y = 18;
      }
    };

    const addWrappedText = (text, x, yPos, maxW, opts = {}) => {
      doc.setFontSize(opts.size || 9);
      doc.setFont('helvetica', opts.style || 'normal');
      doc.setTextColor(...(opts.color || [50, 50, 50]));
      const safeStr = safeText(text);
      if (!safeStr) return 0;
      const lines = doc.splitTextToSize(safeStr, maxW);
      doc.text(lines, x, yPos);
      return lines.length * ((opts.size || 9) * 0.42 + 0.6);
    };

    const addSectionHeader = (title, yPos) => {
      drawRect(margin, yPos, pageW - margin * 2, 7.5, [22, 90, 60]);
      doc.setFontSize(8.5); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
      doc.text(safeText(title).toUpperCase(), margin + 4, yPos + 5.2);
      return yPos + 11.5;
    };

    // ── PAGE 1: OFFICIAL HEADER BANNER WITH VEDNIDAN LOGO ─────────
    drawRect(0, 0, pageW, 46, [13, 59, 38]);
    drawRect(0, 44, pageW, 2.5, [212, 175, 55]);

    doc.setFillColor(255, 255, 255);
    doc.roundedRect(margin, 7, 30, 30, 4, 4, 'F');
    if (logoDataUrl) {
      doc.addImage(logoDataUrl, 'PNG', margin + 1.2, 8.2, 27.6, 27.6);
    } else {
      doc.setFontSize(17); doc.setFont('helvetica', 'bold'); doc.setTextColor(13, 59, 38);
      doc.text('VN', margin + 9.5, 25);
    }

    const hx = margin + 35;
    doc.setFontSize(19); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
    doc.text('VedNidan Healthcare', hx, 16);
    doc.setFontSize(9.5); doc.setFont('helvetica', 'normal'); doc.setTextColor(187, 247, 208);
    doc.text('AI Ayurvedic Consultation & Prescription Report', hx, 22.5);
    doc.setFontSize(8); doc.setTextColor(220, 252, 231);
    doc.text('285 A, Shreenathpuram, Kota, Rajasthan | Ph: +91 97729 15042', hx, 28.5);
    doc.text('www.vednidan.healthcare  |  Ayurvedic Telehealth & Clinic', hx, 34);

    doc.setFontSize(8.5); doc.setFont('helvetica', 'bold'); doc.setTextColor(253, 230, 138);
    doc.text('Rx: ' + rxId, pageW - margin, 16, { align: 'right' });
    doc.setFont('helvetica', 'normal'); doc.setTextColor(220, 252, 231);
    doc.text('Date: ' + safeText(dateStr), pageW - margin, 23, { align: 'right' });
    doc.text('Time: ' + safeText(timeStr), pageW - margin, 29, { align: 'right' });

    y = 54;

    // ── STEP 1: PATIENT INFORMATION ───────────────────────────────
    drawRect(margin, y, pageW - margin * 2, 36, [237, 247, 242]);
    doc.setDrawColor(22, 90, 60); doc.setLineWidth(0.45);
    doc.rect(margin, y, pageW - margin * 2, 36);
    doc.setFontSize(7.5); doc.setFont('helvetica', 'bold'); doc.setTextColor(22, 90, 60);
    doc.text('1. PATIENT CONSULTATION DETAILS', margin + 4, y + 6);

    const col1 = margin + 4, col2 = pageW / 2 + 4;
    doc.setFontSize(10.5); doc.setFont('helvetica', 'bold'); doc.setTextColor(15, 23, 42);
    doc.text('Patient: ' + safeText(rawPatientName), col1, y + 13.5);
    doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.setTextColor(51, 65, 85);
    doc.text('Weight: ' + safeText(state.weight || 'Not recorded'), col1, y + 20.5);
    doc.text('Height: ' + safeText(state.height || 'Not recorded'), col2, y + 20.5);
    doc.text('Duration: ' + safeText(state.duration || 'Not specified'), col1, y + 27);
    doc.text('Language: ' + safeText(state.language || 'English'), col2, y + 27);
    if (state.problem) {
      doc.setFontSize(8.5); doc.setFont('helvetica', 'bold'); doc.setTextColor(13, 59, 38);
      const probLines = doc.splitTextToSize('Chief Complaint: ' + safeText(state.problem), pageW - margin * 2 - 8);
      doc.text(probLines[0] || '', col1, y + 33.5);
    }
    y += 43;

    // ── STEP 2: DOSHA / PRAKRITI ASSESSMENT ───────────────────────
    if (state.scores) {
      checkPageBreak(32);
      drawRect(margin, y, pageW - margin * 2, 27, [245, 240, 255]);
      doc.setDrawColor(109, 40, 217); doc.setLineWidth(0.35);
      doc.rect(margin, y, pageW - margin * 2, 27);
      doc.setFontSize(7.5); doc.setFont('helvetica', 'bold'); doc.setTextColor(91, 33, 182);
      doc.text('2. PRAKRITI-VIKRITI (TRIDOSHA) ASSESSMENT', margin + 4, y + 6);
      const { vata = 0, pitta = 0, kapha = 0 } = state.scores;
      const dominant = vata >= pitta && vata >= kapha ? 'Vata' : pitta >= kapha ? 'Pitta' : 'Kapha';
      doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59);
      doc.text('Vata: ' + vata + '/7 (' + Math.round(vata / 7 * 100) + '%)', col1, y + 14);
      doc.text('Pitta: ' + pitta + '/7 (' + Math.round(pitta / 7 * 100) + '%)', col1 + 55, y + 14);
      doc.text('Kapha: ' + kapha + '/7 (' + Math.round(kapha / 7 * 100) + '%)', col1 + 110, y + 14);
      doc.setFont('helvetica', 'bold'); doc.setTextColor(91, 33, 182);
      doc.text('Dominant Imbalance: ' + dominant + ' Prakriti', col1, y + 22);
      y += 34;
    }

    // ── STEP 3: CLASSICAL AYURVEDIC DIAGNOSIS ─────────────────────
    if (tx && tx.diagnosis) {
      checkPageBreak(28);
      y = addSectionHeader('3. Classical Ayurvedic Diagnosis (Nidan)', y);
      const diagH = addWrappedText(tx.diagnosis, margin + 4, y, pageW - margin * 2 - 8, { size: 9 });
      y += diagH + 8;
    }

    // ── STEP 4: PRESCRIBED MEDICINES ──────────────────────────────
    if (tx && tx.medicines && tx.medicines.length > 0) {
      checkPageBreak(30);
      y = addSectionHeader('4. Prescribed Classical Medicines (Shastra-okta Aushadhi)', y);
      tx.medicines.forEach((med, i) => {
        checkPageBreak(15);
        const safeMed = safeText(med);
        const lines = doc.splitTextToSize(safeMed, pageW - margin * 2 - 14);
        const rowH = Math.max(9.5, lines.length * 4.5 + 4.5);
        drawRect(margin, y - 2, pageW - margin * 2, rowH, i % 2 === 0 ? [245, 252, 248] : [255, 255, 255]);
        doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.setTextColor(22, 90, 60);
        doc.text(String(i + 1) + '.', margin + 3, y + 3.5);
        doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59);
        doc.text(lines, margin + 10, y + 3.5);
        y += rowH + 1.5;
      });
      checkPageBreak(10);
      doc.setFontSize(7.5); doc.setFont('helvetica', 'italic'); doc.setTextColor(180, 83, 9);
      doc.text('* Always consult a registered Ayurvedic Vaidya before starting classical formulations.', margin + 2, y + 3);
      y += 9;
    }

    // ── STEP 5: HOME REMEDIES ─────────────────────────────────────
    if (tx && tx.homeRemedies && tx.homeRemedies.length > 0) {
      checkPageBreak(26);
      y = addSectionHeader('5. Authentic Home Remedies (Grihya Chikitsa)', y);
      tx.homeRemedies.forEach((rem, i) => {
        checkPageBreak(14);
        const safeRem = (i + 1) + '. ' + safeText(rem);
        const lines = doc.splitTextToSize(safeRem, pageW - margin * 2 - 8);
        const rowH = Math.max(9, lines.length * 4.4 + 4);
        drawRect(margin, y - 2, pageW - margin * 2, rowH, i % 2 === 0 ? [254, 252, 232] : [255, 255, 255]);
        doc.setFontSize(8.8); doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59);
        doc.text(lines, margin + 4, y + 3);
        y += rowH + 1.5;
      });
      y += 5;
    }

    // ── STEP 6: PANCHAKARMA THERAPIES ─────────────────────────────
    if (tx && tx.therapies && tx.therapies.length > 0) {
      checkPageBreak(28);
      y = addSectionHeader('6. Panchakarma & Therapy Prescription', y);
      tx.therapies.forEach((th, i) => {
        checkPageBreak(14);
        const safeTh = (i + 1) + '. ' + safeText(th);
        const lines = doc.splitTextToSize(safeTh, pageW - margin * 2 - 8);
        const rowH = Math.max(9, lines.length * 4.4 + 4);
        drawRect(margin, y - 2, pageW - margin * 2, rowH, [239, 246, 255]);
        doc.setFontSize(8.8); doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 58, 138);
        doc.text(lines, margin + 4, y + 3);
        y += rowH + 1.5;
      });
      checkPageBreak(10);
      doc.setFontSize(7.5); doc.setFont('helvetica', 'italic'); doc.setTextColor(29, 78, 216);
      doc.text('* Book in-clinic Panchakarma therapy sessions via Book Therapist on VedNidan Healthcare.', margin + 2, y + 3);
      y += 9;
    }

    // ── STEP 7: FOLLOW-UP & ADVISORY ──────────────────────────────
    checkPageBreak(28);
    drawRect(margin, y, pageW - margin * 2, 20, [237, 247, 242]);
    doc.setDrawColor(22, 90, 60); doc.setLineWidth(0.35);
    doc.rect(margin, y, pageW - margin * 2, 20);
    doc.setFontSize(8.5); doc.setFont('helvetica', 'bold'); doc.setTextColor(13, 59, 38);
    doc.text('7. FOLLOW-UP INSTRUCTIONS:', margin + 4, y + 7);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(51, 65, 85);
    doc.text('Follow this protocol for a minimum of 21 days and review symptoms after 7 days.', margin + 4, y + 12.5);
    doc.text('Pharmacy Help: +91 97729 15042  |  Book Therapist / Vaidya at www.vednidan.healthcare', margin + 4, y + 17.5);
    y += 26;

    // ── OFFICIAL LOGO & VERIFIED SIGNATURE FOOTER ─────────────────
    checkPageBreak(28);
    doc.setDrawColor(180, 195, 185); doc.setLineWidth(0.3);
    doc.line(margin, y, pageW - margin, y);
    y += 6;

    if (logoDataUrl) {
      doc.addImage(logoDataUrl, 'PNG', margin, y, 15, 15);
    }
    doc.setFontSize(8.5); doc.setFont('helvetica', 'bold'); doc.setTextColor(13, 59, 38);
    doc.text('VedNidan AI Doctor - Charak Consultation Engine', margin + 19, y + 5.5);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(100, 116, 139);
    doc.text('AI-generated Ayurvedic wellness report. Not a substitute for in-person clinical diagnosis.', margin + 19, y + 10.5);
    doc.text('Always consult a licensed Ayurvedic physician (Vaidya) before modifying prescribed treatments.', margin + 19, y + 14.5);
    y += 22;
    doc.setFontSize(8.5); doc.setFont('helvetica', 'bold'); doc.setTextColor(13, 59, 38);
    doc.text('May you be blessed with Swastha - Ayu, Aarogya, Sukha.', pageW / 2, y, { align: 'center' });

    const totalPages = doc.internal.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      doc.setFontSize(7); doc.setFont('helvetica', 'normal'); doc.setTextColor(148, 163, 184);
      doc.text('VedNidan Healthcare | Rx: ' + rxId + ' | Page ' + p + ' of ' + totalPages, pageW / 2, pageH - 6, { align: 'center' });
    }

    doc.save('VedNidan_Prescription_' + safeFileName + '_' + now.toISOString().slice(0, 10) + '.pdf');

    if (typeof showToast === 'function') {
      showToast('Prescription PDF downloaded successfully!');
    }
  },

  // ─────────────────────────────────────────────────────────────────
  // MEDICINE AVAILABILITY MODAL
  // ─────────────────────────────────────────────────────────────────
  showMedicineAvailabilityModal(medicines = []) {
    const backdrop = document.getElementById('med-avail-backdrop');
    const list = document.getElementById('med-avail-list');
    if (!backdrop || !list) return;

    if (!medicines || medicines.length === 0) {
      list.innerHTML = `<div class="med-avail-empty">No specific medicines prescribed in this consultation.</div>`;
      backdrop.classList.add('active');
      return;
    }

    // Get all shop products
    const shopProducts = (typeof Shop !== 'undefined' && Shop.products) ? Shop.products : [];

    const rows = medicines.map((med, i) => {
      const medLower = med.toLowerCase().replace(/\(.*?\)/g, '').trim();
      
      // Fuzzy keyword match against shop products
      const matchedProduct = shopProducts.find(p => {
        const pName = (p.name || '').toLowerCase();
        const pDesc = (p.description || '').toLowerCase();
        const pCat = (p.category || '').toLowerCase();
        // Extract first meaningful word from medicine name
        const keywords = medLower.split(/[\s,\-]+/).filter(w => w.length > 3);
        return keywords.some(kw => pName.includes(kw) || pDesc.includes(kw) || pCat.includes(kw));
      });

      if (matchedProduct) {
        return `
          <div class="med-avail-item available">
            <div class="med-avail-item-info">
              <span class="med-avail-badge available-badge">✅ In Store</span>
              <div class="med-avail-item-name">${med}</div>
              <div class="med-avail-match">Matched: <strong>${matchedProduct.name}</strong> — ₹${matchedProduct.price}</div>
            </div>
            <button class="med-avail-add-btn" data-product-id="${matchedProduct.id}" onclick="Cart.addItem(${matchedProduct.id}, 1); this.textContent='✅ Added!'; this.disabled=true;">
              🛒 Add to Cart
            </button>
          </div>
        `;
      } else {
        return `
          <div class="med-avail-item unavailable">
            <div class="med-avail-item-info">
              <span class="med-avail-badge unavailable-badge">❌ Not Available</span>
              <div class="med-avail-item-name">${med}</div>
              <div class="med-avail-match">Not currently in our store. Ask your local Ayurvedic pharmacy or consult a Vaidya.</div>
            </div>
            <button class="med-avail-notify-btn" disabled>Unavailable</button>
          </div>
        `;
      }
    }).join('');

    const availCount = medicines.filter(med => {
      const medLower = med.toLowerCase().replace(/\(.*?\)/g, '').trim();
      return shopProducts.some(p => {
        const keywords = medLower.split(/[\s,\-]+/).filter(w => w.length > 3);
        return keywords.some(kw => (p.name||'').toLowerCase().includes(kw) || (p.description||'').toLowerCase().includes(kw));
      });
    }).length;

    list.innerHTML = `
      <div class="med-avail-summary">
        <span>${medicines.length} medicines prescribed</span>
        <span class="avail-count">${availCount} available in store</span>
        <span class="unavail-count">${medicines.length - availCount} not available</span>
      </div>
      ${rows}
    `;

    backdrop.classList.add('active');
  }
};
