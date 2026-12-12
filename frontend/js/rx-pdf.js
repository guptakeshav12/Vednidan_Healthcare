// Shared Official VedNidan Healthcare Prescription PDF Generator
// Produces crisp vector PDFs readable by PDF.js & VedNidan Upload Prescription Reader

window.VedNidanRxPdf = {
  cleanText(str) {
    return String(str === undefined || str === null ? '' : str)
      .replace(/\*\*/g, '')
      .replace(/[^\x20-\x7E\n\r\u00A0-\u024F\u20B9]/g, ' ')
      .replace(/\r/g, '')
      .replace(/[ \t]+/g, ' ')
      .trim();
  },

  async loadLogoDataUrl() {
    try {
      const resp = await fetch('assets/vednidan-logo-transparent.png');
      if (!resp.ok) return null;
      const blob = await resp.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch {
      return null;
    }
  },

  parseMedicinesFromBooking(booking) {
    if (Array.isArray(booking.prescribedMedicines) && booking.prescribedMedicines.length > 0) {
      return booking.prescribedMedicines.map(m => ({
        name: String(m.name || '').trim(),
        dosage: String(m.dosage || '').trim(),
        duration: String(m.duration || '').trim()
      })).filter(m => m.name);
    }

    const raw = String(booking.prescription || '');
    const meds = [];
    const lines = raw.split(/\r?\n/);
    let inMedsBlock = false;
    for (const line of lines) {
      const clean = line.replace(/\*\*/g, '').trim();
      if (/^prescribed\s+medicines|^recommended\s+herb/i.test(clean)) {
        const inline = clean.split(':').slice(1).join(':').trim();
        if (inline && !/^see\s+below/i.test(inline)) {
          meds.push({ name: inline, dosage: '', duration: '' });
        }
        inMedsBlock = true;
        continue;
      }
      if (/^(instructions|recommended\s+therap|diagnosis|advice|follow)/i.test(clean)) {
        inMedsBlock = false;
      }
      if (inMedsBlock && /^\d+[\.)]\s*/.test(clean)) {
        meds.push({ name: clean.replace(/^\d+[\.)]\s*/, '').trim(), dosage: '', duration: '' });
      }
    }
    return meds;
  },

  async download(booking) {
    if (!booking) return;
    if (!window.jspdf || !window.jspdf.jsPDF) {
      if (typeof showToast === 'function') showToast('PDF library is loading. Please try again in a second.', 'warning');
      return;
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 16;
    const maxW = pageW - margin * 2;
    let y = 0;

    const logoDataUrl = await this.loadLogoDataUrl();
    const rxId = `VN-RX-${booking.id || Date.now()}`;
    const docName = this.cleanText(booking.doctorName || 'Ayurvedic Physician');
    const docReg = this.cleanText(booking.doctorRegNo || booking.doctorCertId || 'Certified Vaidya');
    const patientName = this.cleanText(booking.patientName || 'Patient');
    const patientEmail = this.cleanText(booking.patientEmail || '');
    const patientPhone = this.cleanText(booking.patientPhone || '');
    const dateLabel = this.cleanText(booking.date || new Date().toISOString().slice(0, 10));
    const slotLabel = this.cleanText(booking.timeSlot || '');
    const symptom = this.cleanText(booking.symptom || 'General Ayurvedic Consultation');

    const drawRect = (x, yPos, w, h, rgb) => {
      doc.setFillColor(...rgb);
      doc.rect(x, yPos, w, h, 'F');
    };

    const ensureSpace = (needed = 18) => {
      if (y + needed > pageH - 22) {
        doc.addPage();
        drawRect(0, 0, pageW, 10, [13, 59, 38]);
        doc.setFontSize(8);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(255, 255, 255);
        doc.text('VedNidan Healthcare - Official Ayurvedic Prescription', margin, 6.8);
        doc.text('Rx: ' + rxId, pageW - margin, 6.8, { align: 'right' });
        y = 18;
      }
    };

    const addSectionHeader = (title) => {
      ensureSpace(16);
      drawRect(margin, y, maxW, 7.5, [22, 90, 60]);
      doc.setFontSize(8.8);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(255, 255, 255);
      doc.text(this.cleanText(title), margin + 4, y + 5.2);
      y += 11;
    };

    // Official Header Banner
    drawRect(0, 0, pageW, 44, [13, 59, 38]);
    drawRect(0, 42, pageW, 2.5, [212, 175, 55]);

    doc.setFillColor(255, 255, 255);
    doc.roundedRect(margin, 7, 28, 28, 4, 4, 'F');
    if (logoDataUrl) {
      doc.addImage(logoDataUrl, 'PNG', margin + 1, 8, 26, 26);
    } else {
      doc.setFontSize(15);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(13, 59, 38);
      doc.text('VN', margin + 9, 24);
    }

    const hx = margin + 33;
    doc.setFontSize(18);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(255, 255, 255);
    doc.text('VedNidan Healthcare', hx, 16);

    doc.setFontSize(9.2);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(187, 247, 208);
    doc.text('Official Telehealth Consultation & Ayurvedic Prescription', hx, 22);

    doc.setFontSize(8);
    doc.setTextColor(220, 252, 231);
    doc.text('285 A, Shreenathpuram, Kota, Rajasthan | Ph: +91 97729 15042', hx, 28);
    doc.text('Doctor: ' + docName + ' (' + docReg + ')', hx, 33.5);

    doc.setFontSize(8.2);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(253, 230, 138);
    doc.text('Rx: ' + rxId, pageW - margin, 16, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(220, 252, 231);
    doc.text('Date: ' + dateLabel, pageW - margin, 22, { align: 'right' });
    if (slotLabel) doc.text('Slot: ' + slotLabel, pageW - margin, 28, { align: 'right' });

    y = 52;

    // Patient Details Box
    drawRect(margin, y, maxW, 28, [237, 247, 242]);
    doc.setDrawColor(22, 90, 60);
    doc.setLineWidth(0.4);
    doc.rect(margin, y, maxW, 28);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(22, 90, 60);
    doc.text('PATIENT CONSULTATION DETAILS', margin + 4, y + 6);

    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    doc.text('Patient Name: ' + patientName, margin + 4, y + 13);
    doc.text('Contact: ' + (patientPhone ? patientPhone + ' | ' : '') + patientEmail, margin + 4, y + 19);
    doc.text('Chief Complaint: ' + symptom.slice(0, 75), margin + 4, y + 25);
    y += 34;

    // Diagnosis Section
    const diagnosisText = this.cleanText(booking.diagnosis || '');
    if (diagnosisText) {
      addSectionHeader('CLINICAL DIAGNOSIS & DOSHA ASSESSMENT');
      const diagLines = doc.splitTextToSize(diagnosisText, maxW - 6);
      ensureSpace(diagLines.length * 5 + 6);
      doc.setFontSize(9.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(30, 41, 59);
      doc.text(diagLines, margin + 3, y);
      y += diagLines.length * 4.8 + 6;
    }

    // Prescribed Medicines (cleanly numbered lines so VedNidan Prescription Reader detects every single item!)
    const meds = this.parseMedicinesFromBooking(booking);
    if (meds.length > 0) {
      addSectionHeader('PRESCRIBED MEDICINES (SHASTRA-OKTA AUSHADHI)');
      meds.forEach((med, idx) => {
        ensureSpace(14);
        const lineText = `${idx + 1}. ${this.cleanText(med.name)}`
          + (med.dosage ? ` - ${this.cleanText(med.dosage)}` : '')
          + (med.duration ? ` (${this.cleanText(med.duration)})` : '');
        const lines = doc.splitTextToSize(lineText, maxW - 8);
        const boxH = Math.max(8.5, lines.length * 4.6 + 3.5);
        drawRect(margin, y - 2.5, maxW, boxH, idx % 2 === 0 ? [245, 252, 248] : [255, 255, 255]);
        doc.setFontSize(9.2);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(lines, margin + 4, y + 2.5);
        y += boxH + 1.5;
      });
      y += 4;
    }

    // Recommended Therapies (if doctor added therapies)
    const therapies = Array.isArray(booking.prescribedTherapies) ? booking.prescribedTherapies.filter(Boolean) : [];
    if (therapies.length > 0) {
      addSectionHeader('RECOMMENDED PANCHAKARMA & THERAPIES');
      therapies.forEach((th, idx) => {
        ensureSpace(10);
        const tText = `${idx + 1}. ${this.cleanText(th)}`;
        drawRect(margin, y - 2.5, maxW, 8, [239, 246, 255]);
        doc.setFontSize(9);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(30, 58, 138);
        doc.text(tText, margin + 4, y + 2.5);
        y += 9.5;
      });
      y += 4;
    }

    // Raw prescription / instructions block if no structured meds were present OR extra advice exists
    const adviceText = this.cleanText(booking.dosage || booking.advice || (!meds.length ? booking.prescription : '') || '');
    if (adviceText) {
      addSectionHeader('DOSAGE INSTRUCTIONS & LIFESTYLE ADVICE');
      const advLines = doc.splitTextToSize(adviceText, maxW - 6);
      ensureSpace(advLines.length * 4.8 + 8);
      doc.setFontSize(9.2);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(30, 41, 59);
      doc.text(advLines, margin + 3, y);
      y += advLines.length * 4.6 + 8;
    }

    // Official Signature & Upload-Reader Guide Footer
    ensureSpace(34);
    doc.setDrawColor(180, 195, 185);
    doc.setLineWidth(0.3);
    doc.line(margin, y, pageW - margin, y);
    y += 6;

    if (logoDataUrl) {
      doc.addImage(logoDataUrl, 'PNG', margin, y, 15, 15);
    }
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(13, 59, 38);
    doc.text('Digitally Prescribed by ' + docName + ' (' + docReg + ')', margin + 19, y + 5.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Tip: Upload this PDF inside VedNidan "Upload Prescription" Reader to add prescribed medicines directly to Cart or book recommended therapies.', margin + 19, y + 11, { maxWidth: maxW - 22 });

    const safeFile = patientName.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 30) || 'Patient';
    doc.save(`VedNidan_Official_Prescription_${safeFile}_${booking.id || Date.now()}.pdf`);
    if (typeof showToast === 'function') showToast('Official VedNidan Prescription PDF downloaded!', 'success');
  }
};
