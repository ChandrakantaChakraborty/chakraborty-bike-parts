import { jsPDF } from 'jspdf';

export const SHOP_BRAND = {
  name: 'Shop',
  englishName: 'SHOP',
  ownerPhone: '',
};

function toAsciiSafe(str, fallback = 'Item') {
  if (!str) return fallback;
  const s = String(str).trim();
  // If text contains mostly non-ASCII (e.g. Bengali), preserve ascii parts or fallback
  const asciiOnly = s.replace(/[^\x20-\x7E]/g, '').trim();
  return asciiOnly.length >= 2 ? asciiOnly : fallback;
}

function resolveShopBrand(shopOrBrand = {}) {
  const src = shopOrBrand?.shop || shopOrBrand || {};
  const name = src.name || src.shop_name || src.shopName || SHOP_BRAND.name;
  const englishName =
    src.englishName ||
    src.english_name ||
    toAsciiSafe(name, 'STORE').toUpperCase();
  const ownerPhone =
    src.ownerPhone || src.phone || src.owner_phone || SHOP_BRAND.ownerPhone;

  return { name, englishName, ownerPhone };
}

export function toWhatsAppPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function formatNum(v) {
  const n = Number(v || 0);
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
}

function formatMoney(v) {
  return `₹${formatNum(v)}`;
}

export function buildBillTextMessage(bill = {}, shopOrBrand = null) {
  const brand = resolveShopBrand(shopOrBrand || bill.shop || bill.brand);
  const items = Array.isArray(bill.items) ? bill.items : [];
  const lines = items.map((it, i) => {
    const name = it.part_name || it.name || `Item #${it.part_id || i + 1}`;
    const qty = Number(it.qty ?? it.quantity ?? 1) || 1;
    const price = Number(it.unit_price ?? it.price ?? 0) || 0;
    const lineTotal = Number(it.line_total ?? qty * price) || 0;
    return `${i + 1}. ${name} × ${formatNum(qty)} = ${formatMoney(lineTotal)}`;
  });

  const dateStr = bill.createdAt
    ? new Date(bill.createdAt).toLocaleDateString('en-IN')
    : new Date().toLocaleDateString('en-IN');

  return [
    `*${brand.name}*`,
    brand.englishName && brand.englishName !== brand.name
      ? `${brand.englishName}`
      : '',
    brand.ownerPhone ? `হেল্পলাইন: ${brand.ownerPhone}` : '',
    `────────────────────`,
    `বিল নং: ${bill.billNumber || bill.billId || '-'}`,
    `তারিখ: ${dateStr}`,
    `কাস্টমার: ${bill.customerName || 'Walk-in Customer'}`,
    `ফোন: ${bill.customerPhone || '-'}`,
    lines.length ? `\n*আইটেমের বিবরণ:*\n${lines.join('\n')}` : '',
    `────────────────────`,
    `মোট বিল: *${formatMoney(bill.totalAmount)}*`,
    `জমা: ${formatMoney(bill.paidAmount)}`,
    Number(bill.discountAmount || 0) > 0
      ? `ছাড়: ${formatMoney(bill.discountAmount)}`
      : '',
    `বাকি (Due): *${formatMoney(bill.dueAmount)}*`,
    `ধন্যবাদ!`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildCustomerDueTextMessage(customer = {}, shopOrBrand = null) {
  const brand = resolveShopBrand(shopOrBrand || customer.shop || customer.brand);
  const dateGroups = Array.isArray(customer.dateGroups) ? customer.dateGroups : [];
  const blocks = dateGroups.map((dg) => {
    const billLines = (dg.bills || []).map((b) => {
      const partShort = (b.items || [])
        .map((it) => `${it.part_name || 'Item'}×${formatNum(it.qty ?? it.quantity ?? 1)}`)
        .join(', ');
      return `  • বিল ${b.billNumber}: মোট ${formatMoney(b.totalAmount)}, জমা ${formatMoney(b.paidAmount)}, বাকি *${formatMoney(b.dueAmount)}*${partShort ? ` (${partShort})` : ''}`;
    });
    return `*${dg.dateLabel}* (বাকি ${formatMoney(dg.totalDue)})\n${billLines.join('\n')}`;
  });

  return [
    `*${brand.name} — ডিউ হিসাব*`,
    brand.ownerPhone ? `হেল্পলাইন: ${brand.ownerPhone}` : '',
    `────────────────────`,
    `কাস্টমার: *${customer.customerName || '-'}*`,
    `ফোন: ${customer.customerPhone || '-'}`,
    `মোট ডিউ বিল: ${customer.billCount || 0}টি`,
    `মোট কেনা: ${formatMoney(customer.totalPurchase)}`,
    `মোট জমা: ${formatMoney(customer.totalPaid)}`,
    `মোট বাকি: *${formatMoney(customer.totalDue)}*`,
    `────────────────────`,
    blocks.length ? blocks.join('\n\n') : 'বিস্তারিত বিল তালিকা পাওয়া যায়নি।',
  ]
    .filter(Boolean)
    .join('\n');
}

export function openWhatsAppText(phone, message) {
  const waPhone = toWhatsAppPhone(phone);
  const encoded = encodeURIComponent(message);
  const url = waPhone
    ? `https://wa.me/${waPhone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

// ১০০% ইংরেজি এবং ASCII-সেফ PDF (কোনো ফন্ট ভাঙবে না)
export function createBrandedBillPdfBlob(bill = {}, shopOrBrand = null) {
  const brand = resolveShopBrand(shopOrBrand || bill.shop || bill.brand);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 40;
  let y = 50;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 595, 96, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.text(toAsciiSafe(brand.englishName, 'RETAIL STORE'), margin, 38);
  doc.setFontSize(11);
  doc.text(
    brand.ownerPhone ? `Helpline: ${brand.ownerPhone}` : 'Customer Invoice',
    margin,
    60
  );
  doc.setFontSize(10);
  doc.text('Tax Invoice / Retail Bill Copy', margin, 78);

  doc.setTextColor(15, 23, 42);
  y = 126;
  doc.setFontSize(11);
  doc.text(`Invoice: ${bill.billNumber || bill.billId || '-'}`, margin, y);
  doc.text(
    `Date: ${
      bill.createdAt
        ? new Date(bill.createdAt).toLocaleString('en-IN')
        : new Date().toLocaleString('en-IN')
    }`,
    310,
    y
  );

  y += 20;
  const custNameSafe = toAsciiSafe(bill.customerName, 'Walk-in Customer');
  doc.text(`Customer: ${custNameSafe}`, margin, y);
  doc.text(`Phone: ${bill.customerPhone || '-'}`, 310, y);

  y += 26;
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, 555, y);
  y += 18;

  doc.setFontSize(10);
  doc.text('Item Description', margin, y);
  doc.text('Qty', 340, y);
  doc.text('Rate', 400, y);
  doc.text('Total', 490, y);
  y += 10;
  doc.line(margin, y, 555, y);
  y += 18;

  for (const it of bill.items || []) {
    const rawName = it.part_name || it.name || `Item #${it.sku || it.part_id || ''}`;
    const name = toAsciiSafe(rawName, `Item #${it.sku || '1'}`).slice(0, 44);
    const qty = Number(it.qty ?? it.quantity ?? 1) || 1;
    const rate = Number(it.unit_price ?? it.price ?? 0) || 0;
    const total = Number(it.line_total ?? qty * rate) || 0;

    doc.text(name, margin, y);
    doc.text(formatNum(qty), 340, y);
    doc.text(formatNum(rate), 400, y);
    doc.text(formatNum(total), 490, y);
    y += 18;
    if (y > 720) {
      doc.addPage();
      y = 50;
    }
  }

  y += 12;
  doc.line(margin, y, 555, y);
  y += 22;
  doc.setFontSize(12);
  doc.text(`Total: Rs. ${formatNum(bill.totalAmount)}`, margin, y);
  doc.text(`Paid: Rs. ${formatNum(bill.paidAmount)}`, 190, y);
  doc.text(`Discount: Rs. ${formatNum(bill.discountAmount)}`, 315, y);
  doc.text(`Due: Rs. ${formatNum(bill.dueAmount)}`, 465, y);

  return doc.output('blob');
}

// ডিউ লেজারের জন্য পরিষ্কার ইংরেজি স্টেটমেন্ট PDF
export function createCustomerDuePdfBlob(customer = {}, shopOrBrand = null) {
  const brand = resolveShopBrand(shopOrBrand || customer.shop || customer.brand);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 40;
  let y = 50;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 595, 96, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.text(toAsciiSafe(brand.englishName, 'RETAIL STORE'), margin, 38);
  doc.setFontSize(11);
  doc.text(
    brand.ownerPhone ? `Helpline: ${brand.ownerPhone}` : 'Due Account Statement',
    margin,
    60
  );
  doc.setFontSize(10);
  doc.text('Customer Due Ledger / Outstanding Balance', margin, 78);

  doc.setTextColor(15, 23, 42);
  y = 126;
  doc.setFontSize(11);
  doc.text(`Customer: ${toAsciiSafe(customer.customerName, 'Customer')}`, margin, y);
  doc.text(`Phone: ${customer.customerPhone || '-'}`, 310, y);

  y += 20;
  doc.text(`Total Purchase: Rs. ${formatNum(customer.totalPurchase)}`, margin, y);
  doc.text(`Total Paid: Rs. ${formatNum(customer.totalPaid)}`, 220, y);
  doc.setFont('helvetica', 'bold');
  doc.text(`Net Outstanding Due: Rs. ${formatNum(customer.totalDue)}`, 380, y);
  doc.setFont('helvetica', 'normal');

  y += 24;
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, 555, y);
  y += 18;

  doc.setFontSize(10);
  doc.text('Date', margin, y);
  doc.text('Bill #', 140, y);
  doc.text('Total', 280, y);
  doc.text('Paid', 370, y);
  doc.text('Due Balance', 470, y);
  y += 10;
  doc.line(margin, y, 555, y);
  y += 18;

  const entries = customer.entries || [];
  for (const b of entries) {
    const dStr = b.createdAt ? new Date(b.createdAt).toLocaleDateString('en-IN') : '-';
    doc.text(dStr, margin, y);
    doc.text(String(b.billNumber || '-').slice(0, 20), 140, y);
    doc.text(formatNum(b.totalAmount), 280, y);
    doc.text(formatNum(b.paidAmount), 370, y);
    doc.text(formatNum(b.dueAmount), 470, y);
    y += 18;
    if (y > 720) {
      doc.addPage();
      y = 50;
    }
  }

  return doc.output('blob');
}

// ডিউ স্টেটমেন্টের রঙিন ছবি (Canvas — সম্পূর্ণ বাংলা সাপোর্ট)
export function createCustomerDueImageBlob(customer = {}, shopOrBrand = null) {
  const brand = resolveShopBrand(shopOrBrand || customer.shop || customer.brand);
  const width = 800;
  const entries = customer.entries || [];
  const height = Math.max(500, 280 + entries.length * 40);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, 110);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText(`${brand.name} — বকেয়া / ডিউ হিসাব`, 36, 48);
  ctx.font = '15px sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(brand.ownerPhone ? `হেল্পলাইন: ${brand.ownerPhone}` : 'Customer Due Ledger', 36, 82);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText(`কাস্টমার: ${customer.customerName || '-'}`, 36, 150);
  ctx.font = '16px sans-serif';
  ctx.fillText(`ফোন: ${customer.customerPhone || '-'}`, 480, 150);

  ctx.font = '15px sans-serif';
  ctx.fillText(`মোট কেনা: ₹${formatNum(customer.totalPurchase)}`, 36, 180);
  ctx.fillText(`মোট জমা: ₹${formatNum(customer.totalPaid)}`, 260, 180);
  ctx.fillStyle = '#be123c';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText(`বাকি (Due): ₹${formatNum(customer.totalDue)}`, 480, 180);

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(36, 204);
  ctx.lineTo(width - 36, 204);
  ctx.stroke();

  let y = 236;
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText('তারিখ', 36, y);
  ctx.fillText('বিল নং', 170, y);
  ctx.fillText('মোট', 390, y);
  ctx.fillText('জমা', 520, y);
  ctx.fillText('বাকি', 670, y);
  y += 28;

  ctx.font = '15px sans-serif';
  for (const b of entries) {
    const dStr = b.createdAt ? new Date(b.createdAt).toLocaleDateString('en-IN') : '-';
    ctx.fillStyle = '#475569';
    ctx.fillText(dStr, 36, y);
    ctx.fillText(String(b.billNumber || '-').slice(0, 18), 170, y);
    ctx.fillText(`₹${formatNum(b.totalAmount)}`, 390, y);
    ctx.fillText(`₹${formatNum(b.paidAmount)}`, 520, y);
    ctx.fillStyle = '#be123c';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(`₹${formatNum(b.dueAmount)}`, 670, y);
    ctx.font = '15px sans-serif';
    y += 34;
  }

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

export function createBrandedBillImageBlob(bill = {}, shopOrBrand = null) {
  const brand = resolveShopBrand(shopOrBrand || bill.shop || bill.brand);
  const width = 900;
  const items = Array.isArray(bill.items) ? bill.items : [];
  const height = Math.max(560, 320 + items.length * 46);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, 130);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText(brand.name, 40, 56);
  ctx.font = '18px sans-serif';
  ctx.fillStyle = '#cbd5e1';
  const subLine = [
    brand.englishName,
    brand.ownerPhone ? `হেল্পলাইন: ${brand.ownerPhone}` : '',
  ]
    .filter(Boolean)
    .join('  |  ');
  ctx.fillText(subLine, 40, 96);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(`বিল নং: ${bill.billNumber || '-'}`, 40, 175);
  ctx.font = '18px sans-serif';
  ctx.fillText(
    `তারিখ: ${
      bill.createdAt
        ? new Date(bill.createdAt).toLocaleDateString('en-IN')
        : new Date().toLocaleDateString('en-IN')
    }`,
    520,
    175
  );
  ctx.fillText(`কাস্টমার: ${bill.customerName || 'Walk-in Customer'}`, 40, 212);
  ctx.fillText(`ফোন: ${bill.customerPhone || '-'}`, 520, 212);

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(40, 240);
  ctx.lineTo(width - 40, 240);
  ctx.stroke();

  let y = 282;
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('আইটেম', 40, y);
  ctx.fillText('পরিমাণ', 540, y);
  ctx.fillText('দাম', 720, y);
  y += 34;

  ctx.font = '18px sans-serif';
  items.forEach((it, idx) => {
    const name = `${idx + 1}. ${it.part_name || it.name || 'Item'}`;
    const qty = Number(it.qty ?? it.quantity ?? 1) || 1;
    const total = Number(it.line_total ?? qty * Number(it.unit_price ?? it.price ?? 0)) || 0;
    ctx.fillStyle = '#0f172a';
    ctx.fillText(name.slice(0, 42), 40, y);
    ctx.fillText(formatNum(qty), 560, y);
    ctx.fillText(`₹${formatNum(total)}`, 720, y);
    y += 42;
  });

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(40, y + 12, width - 80, 110);
  ctx.strokeStyle = '#cbd5e1';
  ctx.strokeRect(40, y + 12, width - 80, 110);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 21px sans-serif';
  ctx.fillText(`মোট: ₹${formatNum(bill.totalAmount)}`, 65, y + 55);
  ctx.fillText(`জমা: ₹${formatNum(bill.paidAmount)}`, 290, y + 55);
  ctx.fillStyle = '#be123c';
  ctx.fillText(`বাকি: ₹${formatNum(bill.dueAmount)}`, 540, y + 55);

  ctx.fillStyle = '#475569';
  ctx.font = '16px sans-serif';
  ctx.fillText(`ছাড়: ₹${formatNum(bill.discountAmount)}  •  ধন্যবাদ`, 65, y + 96);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

export function downloadBlobAndOpenWhatsApp({
  phone,
  textMessage,
  blob,
  fileName,
}) {
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);

  openWhatsAppText(phone, textMessage);
  return { ok: true, mode: 'download-plus-wa' };
}

export async function shareFileOrFallback({
  phone,
  textMessage,
  blob,
  fileName,
  mimeType,
  preferDirectWhatsApp = false,
  shop = null,
}) {
  const brand = resolveShopBrand(shop);

  if (preferDirectWhatsApp) {
    return downloadBlobAndOpenWhatsApp({ phone, textMessage, blob, fileName });
  }

  try {
    const file = new File([blob], fileName, { type: mimeType });
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      (!navigator.canShare || navigator.canShare({ files: [file] }))
    ) {
      try {
        await navigator.share({
          title: brand.name,
          text: textMessage,
          files: [file],
        });
        return { ok: true, mode: 'file-share' };
      } catch (err) {
        if (err?.name === 'AbortError') {
          return { ok: false, mode: 'cancelled' };
        }
        try {
          await navigator.share({ files: [file] });
          return { ok: true, mode: 'file-share-only' };
        } catch (err2) {
          if (err2?.name === 'AbortError') {
            return { ok: false, mode: 'cancelled' };
          }
        }
      }
    }
  } catch {}

  return downloadBlobAndOpenWhatsApp({ phone, textMessage, blob, fileName });
}
