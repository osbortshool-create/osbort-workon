const PDFDocument = require('pdfkit');
const path = require('path');
const fs = require('fs');
const https = require('https');
const http = require('http');
const { getPublicationDate, formatPublicationDate } = require('./resultPublicationDate');

const CAMPUS_FALLBACK = {
  Ekiti: {
    name: 'OSBOT INTERNATIONAL SCHOOLS, EKITI STATE',
    address: 'Osbot Road, Aso Ayegunle, Ado-Ekiti, Ekiti State'
  },
  Lagos: {
    name: 'OSBOT GROUP OF SCHOOLS, LAGOS STATE',
    address: '38 Unity Road, Isale Odo, Eleyin B/Stop, Ikole-Odunsi via Ipaja, Lagos State'
  }
};

const CAMPUS_DISPLAY_NAME = {
  Ekiti: 'OSBOT INTERNATIONAL SCHOOLS, EKITI STATE',
  Lagos: 'OSBOT GROUP OF SCHOOLS, LAGOS STATE'
};

const PROMOTION_MAP = {
  'prep': 'KG 1', 'preparatory': 'KG 1', 'pre-nursery': 'KG 1', 'prenursery': 'KG 1',
  'kg 1': 'KG 2', 'kg1': 'KG 2', 'kindergarten 1': 'KG 2',
  'kg 2': 'Nursery 1', 'kg2': 'Nursery 1', 'kindergarten 2': 'Nursery 1',
  'nursery 1': 'Nursery 2', 'nursery1': 'Nursery 2',
  'nursery 2': 'Primary 1', 'nursery2': 'Primary 1',
  'primary 1': 'Primary 2', 'primary1': 'Primary 2', 'pry 1': 'Primary 2',
  'primary 2': 'Primary 3', 'primary2': 'Primary 3', 'pry 2': 'Primary 3',
  'primary 3': 'Primary 4', 'primary3': 'Primary 4', 'pry 3': 'Primary 4',
  'primary 4': 'Primary 5', 'primary4': 'Primary 5', 'pry 4': 'Primary 5',
  'primary 5': 'JSS 1',     'primary5': 'JSS 1',     'pry 5': 'JSS 1',
  'jss 1': 'JSS 2', 'jss1': 'JSS 2',
  'jss 2': 'JSS 3', 'jss2': 'JSS 3',
  'jss 3': 'SS 1',  'jss3': 'SS 1',
  'ss 1': 'SS 2',  'ss1': 'SS 2',  'sss 1': 'SS 2',
  'ss 2': 'SS 3',  'ss2': 'SS 3',  'sss 2': 'SS 3',
  'ss 3': 'Graduation', 'ss3': 'Graduation', 'sss 3': 'Graduation',
};

function getNextClass(currentClass) {
  if (!currentClass) return null;
  return PROMOTION_MAP[currentClass.trim().toLowerCase()] || null;
}

function getReportCardPromotionText(term, currentClass) {
  if (String(term || '').trim().toLowerCase() !== 'third term') return null;
  const nextClass = getNextClass(currentClass);
  return nextClass ? `Promoted to: ${nextClass}` : 'Will be promoted to next class';
}

function resolveLogoPath(logoUrl) {
  if (!logoUrl) return null;
  try {
    const rel = logoUrl.startsWith('/') ? logoUrl.slice(1) : logoUrl;
    const abs = path.join(__dirname, '..', 'public', rel);
    if (fs.existsSync(abs)) return abs;
  } catch (e) { /* ignore */ }
  return null;
}

async function fetchImageBuffer(url) {
  if (!url || !url.trim()) return null;
  const trimmed = url.trim();
  const localPath = resolveLogoPath(trimmed);
  if (localPath) {
    try { return fs.readFileSync(localPath); } catch (e) { /* fall through */ }
  }
  if (!trimmed.startsWith('http')) return null;
  return new Promise((resolve) => {
    const client = trimmed.startsWith('https') ? https : http;
    const request = client.get(trimmed, (resp) => {
      if (resp.statusCode !== 200) return resolve(null);
      const chunks = [];
      resp.on('data', (c) => chunks.push(c));
      resp.on('end', () => resolve(Buffer.concat(chunks)));
      resp.on('error', () => resolve(null));
    });
    request.on('error', () => resolve(null));
    request.setTimeout(8000, () => { request.destroy(); resolve(null); });
  });
}

function isSecondaryLevel(currentClass) {
  if (!currentClass) return false;
  const key = currentClass.trim().toLowerCase();
  return key.startsWith('jss') || key.startsWith('ss') || key.startsWith('sss');
}

async function generateReportCard(res, params) {
  const { student, results, school, campus, term, session } = params;
  const resumption = params.resumption || null;
  const publicationDate = formatPublicationDate(getPublicationDate(results));
  const resumptionDate = resumption ? formatPublicationDate(resumption.date) : null;
  const fallback = CAMPUS_FALLBACK[campus] || CAMPUS_FALLBACK.Lagos;

  const schoolDisplayName = CAMPUS_DISPLAY_NAME[campus] || fallback.name;
  const schoolAddress = (school && school.address && school.address.trim())
    ? school.address.trim() : fallback.address;
  const schoolPhone = (school && school.phone && school.phone.trim())
    ? school.phone.trim() : '';

  const secondary = isSecondaryLevel(student.currentClass);
  const signatureUrl = school && school.signatureUrl ? school.signatureUrl.trim() : '';
  const signatureBuffer = signatureUrl ? await fetchImageBuffer(signatureUrl) : null;

  const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: true });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="result-${student.studentID}-${term}-${session}.pdf"`);
  doc.pipe(res);

  const PW = doc.page.width;   // 595.28
  const PH = doc.page.height;  // 841.89
  const ML = 38;
  const MR = 38;
  const CW = PW - ML - MR;    // ~519

  // ── Table column widths — these define all horizontal positions ───────────────
  // Subjects | CA | Exam | Total | Grade | Remarks
  const COL_W = [148, 52, 56, 48, 48, 0];
  COL_W[5] = CW - COL_W[0] - COL_W[1] - COL_W[2] - COL_W[3] - COL_W[4]; // fill remainder ~167

  // X positions for each column
  const COL_X = [];
  let _cx = ML;
  COL_W.forEach((w) => { COL_X.push(_cx); _cx += w; });

  // The right info column (Student ID, Gender, Term) starts at the same X as "Remarks"
  const RIGHT_COL_X = COL_X[5];           // same as Remarks column start
  const RIGHT_COL_W = ML + CW - RIGHT_COL_X; // width to right margin
  const LEFT_COL_W  = RIGHT_COL_X - ML - 6;  // left info column width

  // ── Resolve logo — supports base64 data URLs, local paths, or nothing ────────
  const logoUrl = school && school.logo ? school.logo : null;
  let logoSrc = null; // will be a Buffer (base64) or a local file path string
  if (logoUrl) {
    if (logoUrl.startsWith('data:')) {
      // Base64 data URL stored in the database
      try {
        const b64 = logoUrl.split(',')[1];
        if (b64) logoSrc = Buffer.from(b64, 'base64');
      } catch (e) { /* skip */ }
    } else {
      const p = resolveLogoPath(logoUrl);
      if (p) logoSrc = p;
    }
  }

  // ── WATERMARK ────────────────────────────────────────────────────────────────
  if (logoSrc) {
    try {
      const wSize = 360;
      doc.save();
      doc.opacity(0.11);
      doc.image(logoSrc, (PW - wSize) / 2, (PH - wSize) / 2 - 20, { width: wSize, height: wSize });
      doc.restore();
    } catch (e) { /* skip */ }
  }

  // ── TOP LOGO ─────────────────────────────────────────────────────────────────
  let Y = 20;
  const logoSize = 62;
  const logoCX = PW / 2;
  const logoCY = Y + logoSize / 2;

  if (logoSrc) {
    try {
      doc.save();
      doc.circle(logoCX, logoCY, logoSize / 2).clip();
      doc.image(logoSrc, logoCX - logoSize / 2, Y, { width: logoSize, height: logoSize });
      doc.restore();
      doc.circle(logoCX, logoCY, logoSize / 2).lineWidth(0.7).strokeColor('#bbb').stroke();
    } catch (e) { /* skip */ }
  }
  Y += logoSize + 5;

  // ── SCHOOL NAME ───────────────────────────────────────────────────────────────
  // Ekiti: uppercase, Times-BoldItalic. Lagos: mixed case, Times-BoldItalic.
  doc.fontSize(14).font('Times-BoldItalic').fillColor('#111')
    .text(schoolDisplayName, ML, Y, { align: 'center', width: CW, lineBreak: false });
  Y += 17;

  // Address: measure how many lines it takes, then phone on its own line below
  const addrOptions = { align: 'center', width: CW };
  const addrLines = Math.ceil(doc.fontSize(7.5).font('Helvetica').widthOfString(schoolAddress) / CW);
  doc.fontSize(7.5).font('Helvetica').fillColor('#555')
    .text(schoolAddress, ML, Y, addrOptions);
  Y += addrLines > 1 ? 20 : 12;

  if (schoolPhone) {
    doc.fontSize(7.5).font('Helvetica').fillColor('#555')
      .text(`Tel: ${schoolPhone}`, ML, Y, { align: 'center', width: CW, lineBreak: false });
    Y += 11;
  }

  doc.fontSize(10.5).font('Helvetica-Bold').fillColor('#1a3c6e')
    .text('STUDENT REPORT CARD', ML, Y, { align: 'center', width: CW, lineBreak: false });
  Y += 13;

  doc.moveTo(ML, Y).lineTo(ML + CW, Y).lineWidth(1).strokeColor('#555').stroke();
  Y += 8;

  // ── STUDENT INFO ─────────────────────────────────────────────────────────────
  const yearMatch = session ? session.match(/\d{4}[\/-]\d{4}/) : null;
  const sessionLabel = yearMatch ? `${yearMatch[0]} Academic Session` : 'Academic Session';

  const infoH = 14;

  // Draw one info field at a given (x, y, width)
  const infoField = (lbl, val, x, w) => {
    doc.font('Helvetica').fontSize(8.5).fillColor('#555')
      .text(`${lbl}:`, x, Y, { continued: true, lineBreak: false, width: w })
      .font('Helvetica-Bold').fillColor('#111')
      .text(` ${val || '-'}`, { lineBreak: false });
  };

  // Row 1
  infoField('Name',       student.fullName,      ML,           LEFT_COL_W);
  infoField('Student ID', student.studentID,     RIGHT_COL_X,  RIGHT_COL_W);
  Y += infoH;

  // Row 2
  infoField('Class',   student.currentClass,     ML,           LEFT_COL_W);
  infoField('Gender',  student.gender || '-',    RIGHT_COL_X,  RIGHT_COL_W);
  Y += infoH;

  // Row 3
  infoField('Session', sessionLabel,             ML,           LEFT_COL_W);
  infoField('Term',    term,                     RIGHT_COL_X,  RIGHT_COL_W);
  Y += infoH;

  doc.fillColor('black');
  Y += 12;

  // ── RESULTS TABLE ─────────────────────────────────────────────────────────────
  const TABLE_HDR_H = 17;
  const bottomReserve = 150;
  const availForRows = PH - Y - TABLE_HDR_H - bottomReserve;
  const rowCount = results.length || 1;
  const rowH = Math.min(26, Math.max(15, Math.floor(availForRows / rowCount)));

  const colLabels = ['Subjects', 'CA (40)', 'Exam (60)', 'Total', 'Grade', 'Remarks'];

  // Header
  doc.rect(ML, Y, CW, TABLE_HDR_H).fill('#dde3ed');
  doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#111');
  colLabels.forEach((lbl, i) => {
    doc.text(lbl, COL_X[i] + 4, Y + 4, { width: COL_W[i] - 6, lineBreak: false });
  });
  Y += TABLE_HDR_H;
  doc.moveTo(ML, Y).lineTo(ML + CW, Y).lineWidth(0.5).strokeColor('#aaa').stroke();

  // Rows
  results.forEach((r, idx) => {
    if (idx % 2 === 0) doc.rect(ML, Y, CW, rowH).fill('#f7f9fb');
    doc.font('Helvetica').fontSize(8.5).fillColor('#111');
    const vals = [r.subject, r.ca1 ?? 0, r.exam ?? 0, r.total ?? 0, r.grade || '-', r.remark || '-'];
    vals.forEach((val, i) => {
      doc.text(String(val), COL_X[i] + 4, Y + (rowH - 9) / 2 + 1, {
        width: COL_W[i] - 6,
        lineBreak: false
      });
    });
    Y += rowH;
  });

  doc.moveTo(ML, Y).lineTo(ML + CW, Y).lineWidth(0.5).strokeColor('#aaa').stroke();
  Y += 12;

  // ── SUMMARY: Total Score | Average (center) | Promoted To (right) ────────────
  const totalScore = results.reduce((s, r) => s + (Number(r.total) || 0), 0);
  const average    = results.length > 0 ? (totalScore / results.length).toFixed(1) : '0';
  const promoText = getReportCardPromotionText(term, student.currentClass);

  const sumColCount = promoText ? 3 : 2;
  const sumColW = CW / sumColCount;
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#111');
  doc.text(`Total Score: ${totalScore}`, ML, Y, { width: sumColW, align: 'left', lineBreak: false });
  doc.text(`Average: ${average}%`, ML + sumColW, Y, { width: sumColW, align: 'center', lineBreak: false });
  if (promoText) {
    doc.text(promoText, ML + sumColW * 2, Y, { width: sumColW, align: 'right', lineBreak: false });
  }
  Y += 18;

  // ── COMMENTS ─────────────────────────────────────────────────────────────────
  const tcText = student.teacherComment   || 'Keep up the good work.';
  const dsText = student.principalComment || 'Satisfactory progress.';

  const tcLabel = "Class Teacher's Comment: ";
  const dsLabel = "Director of Studies Comment: ";

  // Use continued:true so both label and value stay on the exact same line.
  // Explicit x,y on every call prevents PDFKit's internal cursor from drifting.
  doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#333')
    .text(tcLabel, ML, Y, { continued: true, lineBreak: false })
    .font('Helvetica').fillColor('#111')
    .text(tcText, { lineBreak: false });

  doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#333')
    .text(dsLabel, RIGHT_COL_X, Y, { continued: true, lineBreak: false })
    .font('Helvetica').fillColor('#111')
    .text(dsText, { lineBreak: false });

  const tcH = doc.heightOfString(tcLabel + tcText, { width: LEFT_COL_W });
  const dsH = doc.heightOfString(dsLabel + dsText, { width: RIGHT_COL_W });
  Y += Math.max(tcH, dsH) + 22;

  // ── SIGNATURE ROW ─────────────────────────────────────────────────────────────
  const sigColW    = CW / 3;
  const s1 = ML;
  const s2 = ML + sigColW;
  const s3 = ML + sigColW * 2;
  const centerLabel = secondary ? 'VP Academics' : 'Headmistress';

  const sigImgH = 26;
  const lineY   = Y + sigImgH + 4;

  if (signatureBuffer) {
    try {
      const sigW = 78;
      doc.image(signatureBuffer, s3 + (sigColW - sigW) / 2, Y, {
        width: sigW, height: sigImgH, fit: [sigW, sigImgH]
      });
    } catch (e) { /* skip */ }
  }

  const pad = 10;
  doc.lineWidth(0.7).strokeColor('#444');
  doc.moveTo(s1 + pad, lineY).lineTo(s1 + sigColW - pad, lineY).stroke();
  doc.moveTo(s2 + pad, lineY).lineTo(s2 + sigColW - pad, lineY).stroke();
  doc.moveTo(s3 + pad, lineY).lineTo(s3 + sigColW - pad, lineY).stroke();

  const lblY = lineY + 4;
  doc.font('Helvetica').fontSize(8.5).fillColor('#333');
  doc.text('Class Teacher',       s1, lblY, { width: sigColW, align: 'center', lineBreak: false });
  doc.text(centerLabel,           s2, lblY, { width: sigColW, align: 'center', lineBreak: false });
  doc.text('Director of Studies', s3, lblY, { width: sigColW, align: 'center', lineBreak: false });
  if (publicationDate) {
    doc.font('Helvetica-Oblique').fontSize(7.5).fillColor('#555')
      .text(publicationDate, s3, lblY + 12, {
        width: sigColW,
        align: 'center',
        lineBreak: false
      });
  }
  if (resumptionDate && resumption.term) {
    doc.font('Times-Italic').fontSize(8).fillColor('#1a3c6e')
      .text(`${resumption.term} Resumes: ${resumptionDate}`, ML, lblY + 26, {
        width: CW,
        align: 'center',
        lineBreak: false
      });
  }

  doc.end();
}

module.exports = { generateReportCard, CAMPUS_FALLBACK, getReportCardPromotionText };
