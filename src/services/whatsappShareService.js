import { jsPDF } from 'jspdf';

export const SHOP_BRAND = {
  name: 'Shop',
  englishName: 'SHOP',
  ownerPhone: '',
};

const BENGALI_WORD_DICT = {
  'চক্রবর্তী': 'Chakraborty',
  'বাইক': 'Bike',
  'পার্টস': 'Parts',
  'দোকান': 'Store',
  'খাতা': 'Khata',
  'কলম': 'Pen',
  'পেন': 'Pen',
  'বই': 'Book',
  'চাল': 'Rice',
  'ডাল': 'Dal',
  'তেল': 'Oil',
  'আলু': 'Potato',
  'ডিম': 'Egg',
  'পেঁয়াজ': 'Onion',
  'পেয়াজ': 'Onion',
  'চিনি': 'Sugar',
  'লবণ': 'Salt',
  'নুন': 'Salt',
  'মুড়ি': 'Muri',
  'সাবান': 'Soap',
  'মবিল': 'Mobil',
  'মোবিল': 'Mobil',
  'ক্লাচ': 'Clutch',
  'ব্রেক': 'Brake',
  'টায়ার': 'Tyre',
  'টিউব': 'Tube',
  'স্পেয়ার': 'Spare',
  'সুপর্ণা': 'Suparna',
  'কর্নার': 'Corner',
};

const BENGALI_CHAR_MAP = {
  'অ': 'O', 'আ': 'A', 'ই': 'I', 'ঈ': 'Ee', 'উ': 'U', 'ঊ': 'Oo', 'ঋ': 'Ri',
  'এ': 'E', 'ঐ': 'Oi', 'ও': 'O', 'ঔ': 'Ou',
  'ক': 'k', 'খ': 'kh', 'গ': 'g', 'ঘ': 'gh', 'ঙ': 'ng',
  'চ': 'ch', 'ছ': 'chh', 'জ': 'j', 'ঝ': 'jh', 'ঞ': 'n',
  'ট': 't', 'ঠ': 'th', 'ড': 'd', 'ঢ': 'dh', 'ণ': 'n',
  'ত': 't', 'থ': 'th', 'দ': 'd', 'ধ': 'dh', 'ন': 'n',
  'প': 'p', 'ফ': 'ph', 'ব': 'b', 'ভ': 'bh', 'ম': 'm',
  'য': 'j', 'র': 'r', 'ল': 'l', 'শ': 'sh', 'ষ': 'sh', 'স': 's', 'হ': 'h',
  'ড়': 'r', 'ঢ়': 'rh', 'য়': 'y', 'ৎ': 't',
  'ং': 'ng', 'ঃ': 'h', 'ঁ': '', '্': '',
  'া': 'a', 'ি': 'i', 'ী': 'ee', 'ু': 'u', 'ূ': 'oo', 'ৃ': 'ri',
  'ে': 'e', 'ৈ': 'oi', 'ো': 'o', 'ৌ': 'ou',
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
};

export function transliterateToAscii(rawText, fallback = 'Item') {
  if (!rawText) return fallback;
  let str = String(rawText).trim();

  // Replace common Bengali retail words first
  for (const [bn, en] of Object.entries(BENGALI_WORD_DICT)) {
    str = str.split(bn).join(en);
  }

  // If already pure ASCII, return clean
  if (/^[\x20-\x7E]*$/.test(str)) return str;

  let out = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (BENGALI_CHAR_MAP[ch] !== undefined) {
      out += BENGALI_CHAR_MAP[ch];
    } else if (ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) <= 126) {
      out += ch;
    }
  }

  const cleaned = out.replace(/\s+/g, ' ').trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

function slugToTitle(slug) {
  if (!slug) return '';
  return String(slug)
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(' ')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function resolveShopBrand(shopOrBrand = {}) {
  const src = shopOrBrand?.shop || shopOrBrand || {};
  const rawName = src.name || src.shop_name || src.shopName || SHOP_BRAND.name;

  let englishName = src.englishName || src.english_name || '';

  // ১. slug দিয়ে ইংরেজি নাম তৈরি (যেমন: chakraborty-bike-parts -> Chakraborty Bike Parts)
  if (!englishName && src.slug) {
    englishName = slugToTitle(src.slug);
  }

  // ২. যদি slug না থাকে, তবে বাংলা নামকে ফোনেটিক রূপান্তর
  if (!englishName || englishName.toLowerCase() === 'shop' || englishName.toLowerCase() === 'store') {
    const converted = transliterateToAscii(rawName, '');
    if (converted && converted.toLowerCase() !== 'store' && converted.toLowerCase() !== 'item') {
      englishName = converted;
    }
  }

  if (!englishName) englishName = 'RETAIL STORE';

  const ownerPhone =
    src.ownerPhone || src.phone || src.owner_phone || SHOP_BRAND.ownerPhone;

  return {
    name: rawName,
    englishName: englishName.toUpperCase(),
    ownerPhone,
  };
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

// বিলের জন্য ১০০% নিরাপদ ইংরেজি PDF
export function createBrandedBillPdfBlob(bill = {}, shopOrBrand = null) {
  const brand = resolveShopBrand(shopOrBrand || bill.shop || bill.brand);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 40;
  let y = 50;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 595, 96, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.text(brand.englishName, margin, 38);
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
  const custNameSafe = transliterateToAscii(bill.customerName, 'Walk-in Customer');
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
    const name = transliterateToAscii(rawName, `Item #${it.sku || '1'}`).slice(0, 44);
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

// ডিউ লেজারের সম্পূর্ণ আইটেম সহ ইংরেজি PDF স্টেটমেন্ট
export function createCustomerDuePdfBlob(customer = {}, shopOrBrand = null) {
  const brand = resolveShopBrand(shopOrBrand || customer.shop || customer.brand);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 40;
  let y = 50;

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 595, 96, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.text(brand.englishName, margin, 38);
  doc.setFontSize(11);
  doc.text(
    brand.ownerPhone ? `Helpline: ${brand.ownerPhone}` : 'Due Account Statement',
    margin,
    60
  );
  doc.setFontSize(10);
  doc.text('Customer Due Ledger / Itemized Statement', margin, 78);

  // Customer Summary Box
  doc.setTextColor(15, 23, 42);
  y = 126;
  doc.setFontSize(11);
  const custNameSafe = transliterateToAscii(customer.customerName, 'Customer');
  doc.text(`Customer: ${custNameSafe}`, margin, y);
  doc.text(`Phone: ${customer.customerPhone || '-'}`, 320, y);

  y += 20;
  doc.text(`Total Purchase: Rs. ${formatNum(customer.totalPurchase)}`, margin, y);
  doc.text(`Total Paid: Rs. ${formatNum(customer.totalPaid)}`, 220, y);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(190, 18, 60);
  doc.text(`Net Outstanding Due: Rs. ${formatNum(customer.totalDue)}`, 380, y);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);

  y += 24;
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, 555, y);
  y += 16;

  const entries = customer.entries || [];
  for (const b of entries) {
    if (y > 700) {
      doc.addPage();
      y = 50;
    }

    const dStr = b.createdAt ? new Date(b.createdAt).toLocaleDateString('en-IN') : '-';
    
    // Bill Header bar
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(margin, y - 10, 515, 22, 4, 4, 'F');
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text(`Bill: ${b.billNumber || '-'}`, margin + 8, y + 4);
    doc.setFont('helvetica', 'normal');
    doc.text(`Date: ${dStr}`, margin + 140, y + 4);
    doc.text(`Bill: Rs. ${formatNum(b.totalAmount)}`, margin + 250, y + 4);
    doc.text(`Paid: Rs. ${formatNum(b.paidAmount)}`, margin + 350, y + 4);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(190, 18, 60);
    doc.text(`Due: Rs. ${formatNum(b.dueAmount)}`, margin + 440, y + 4);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);

    y += 22;

    // Itemized lines under this bill
    const items = Array.isArray(b.items) && b.items.length > 0 ? b.items : [];
    if (items.length > 0) {
      for (const it of items) {
        if (y > 740) {
          doc.addPage();
          y = 50;
        }
        const rawItemName = it.part_name || it.name || `Item #${it.part_id || ''}`;
        const itemName = transliterateToAscii(rawItemName, 'Product');
        const qty = Number(it.qty ?? it.quantity ?? 1) || 1;
        const rate = Number(it.unit_price ?? it.price ?? 0) || 0;
        const total = Number(it.line_total ?? qty * rate) || 0;

        doc.setFontSize(9);
        doc.setTextColor(71, 85, 105);
        doc.text(`• ${itemName.slice(0, 38)}`, margin + 16, y);
        doc.text(`${formatNum(qty)} pcs/kg  x  Rs. ${formatNum(rate)}`, margin + 280, y);
        doc.setFont('helvetica', 'bold');
        doc.text(`=  Rs. ${formatNum(total)}`, margin + 440, y);
        doc.setFont('helvetica', 'normal');
        y += 14;
      }
    } else if (b.itemsSummary && b.itemsSummary !== '-') {
      doc.setFontSize(9);
      doc.setTextColor(71, 85, 105);
      const safeSummary = transliterateToAscii(b.itemsSummary, '');
      doc.text(`• ${safeSummary.slice(0, 75)}`, margin + 16, y);
      y += 14;
    }

    doc.setTextColor(15, 23, 42);
    y += 8;
  }

  return doc.output('blob');
}

// ডিউ স্টেটমেন্টের রঙিন ছবি (Canvas — সম্পূর্ণ বাংলা সাপোর্ট)
export function createCustomerDueImageBlob(customer = {}, shopOrBrand = null) {
  const brand = resolveShopBrand(shopOrBrand || customer.shop || customer.brand);
  const width = 800;
  const entries = customer.entries || [];
  
  // ক্যালকুলেট হাইট যাতে সব আইটেম ধরে
  let totalItemLines = 0;
  entries.forEach((b) => {
    totalItemLines += (b.items?.length || 1);
  });

  const height = Math.max(500, 260 + entries.length * 40 + totalItemLines * 26);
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
  ctx.fillText(`কাস্টমার: ${customer.customerName || '-'}`, 36, 146);
  ctx.font = '16px sans-serif';
  ctx.fillText(`ফোন: ${customer.customerPhone || '-'}`, 480, 146);

  ctx.font = '15px sans-serif';
  ctx.fillText(`মোট কেনা: ₹${formatNum(customer.totalPurchase)}`, 36, 175);
  ctx.fillText(`মোট জমা: ₹${formatNum(customer.totalPaid)}`, 260, 175);
  ctx.fillStyle = '#be123c';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText(`বাকি (Due): ₹${formatNum(customer.totalDue)}`, 480, 175);

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(36, 196);
  ctx.lineTo(width - 36, 196);
  ctx.stroke();

  let y = 226;
  for (const b of entries) {
    const dStr = b.createdAt ? new Date(b.createdAt).toLocaleDateString('en-IN') : '-';
    
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(36, y - 18, width - 72, 28);
    
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(`বিল: ${b.billNumber || '-'} (${dStr})`, 46, y);
    ctx.font = '14px sans-serif';
    ctx.fillText(`মোট: ₹${formatNum(b.totalAmount)}  |  জমা: ₹${formatNum(b.paidAmount)}`, 280, y);
    ctx.fillStyle = '#be123c';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(`বাকি: ₹${formatNum(b.dueAmount)}`, 620, y);
    y += 24;

    const items = b.items || [];
    if (items.length > 0) {
      ctx.font = '13px sans-serif';
      for (const it of items) {
        ctx.fillStyle = '#475569';
        ctx.fillText(`• ${it.part_name || 'Item'}`, 56, y);
        ctx.fillText(`${formatNum(it.qty)} pcs/kg  x  ₹${formatNum(it.unit_price)}`, 420, y);
        ctx.fillStyle = '#0f172a';
        ctx.fillText(`= ₹${formatNum(it.line_total)}`, 620, y);
        y += 22;
      }
    }
    y += 12;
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
        if (err?.name === 'AbortError') return { ok: false, mode: 'cancelled' };
        try {
          await navigator.share({ files: [file] });
          return { ok: true, mode: 'file-share-only' };
        } catch (err2) {
          if (err2?.name === 'AbortError') return { ok: false, mode: 'cancelled' };
        }
      }
    }
  } catch {}

  return downloadBlobAndOpenWhatsApp({ phone, textMessage, blob, fileName });
}
