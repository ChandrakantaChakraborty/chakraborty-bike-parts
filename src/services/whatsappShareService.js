import { jsPDF } from 'jspdf';

const SHOP_BRAND = {
  name: 'চক্রবর্তী বাইক পার্টস',
  subtitle: 'Chakraborty Bike Parts — Genuine Spare Parts & POS',
  ownerPhone: '9732773377',
};

export function toWhatsAppPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function formatMoney(v) {
  const n = Number(v || 0);
  return `₹${Number.isFinite(n) ? n.toFixed(0) : '0'}`;
}

export function buildBillTextMessage(bill = {}) {
  const items = Array.isArray(bill.items) ? bill.items : [];
  const lines = items.map((it, i) => {
    const name = it.part_name || it.name || `Part #${it.part_id || i + 1}`;
    const qty = Number(it.qty ?? it.quantity ?? 1) || 1;
    const price = Number(it.unit_price ?? it.price ?? 0) || 0;
    const lineTotal = Number(it.line_total ?? qty * price) || 0;
    return `${i + 1}. ${name} × ${qty} = ${formatMoney(lineTotal)}`;
  });

  const dateStr = bill.createdAt
    ? new Date(bill.createdAt).toLocaleDateString('bn-IN')
    : new Date().toLocaleDateString('bn-IN');

  return [
    `*${SHOP_BRAND.name}*`,
    `হেল্পলাইন: ${SHOP_BRAND.ownerPhone}`,
    `────────────────────`,
    `বিল নং: ${bill.billNumber || bill.billId || '-'}`,
    `তারিখ: ${dateStr}`,
    `কাস্টমার: ${bill.customerName || 'Walk-in Customer'}`,
    `ফোন: ${bill.customerPhone || '-'}`,
    lines.length ? `\n*পার্টসের বিবরণ:*\n${lines.join('\n')}` : '',
    `────────────────────`,
    `মোট বিল: *${formatMoney(bill.totalAmount)}*`,
    `জমা: ${formatMoney(bill.paidAmount)}`,
    `বাকি (Due): *${formatMoney(bill.dueAmount)}*`,
    `ধন্যবাদ!`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildCustomerDueTextMessage(customer = {}) {
  const dateGroups = Array.isArray(customer.dateGroups) ? customer.dateGroups : [];
  const blocks = dateGroups.map((dg) => {
    const billLines = (dg.bills || []).map((b) => {
      const partShort = (b.items || [])
        .map((it) => `${it.part_name || 'Part'}×${it.qty ?? it.quantity ?? 1}`)
        .join(', ');
      return `  • বিল ${b.billNumber}: মোট ${formatMoney(b.totalAmount)}, জমা ${formatMoney(b.paidAmount)}, বাকি *${formatMoney(b.dueAmount)}*${partShort ? ` (${partShort})` : ''}`;
    });
    return `*${dg.dateLabel}* (বাকি ${formatMoney(dg.totalDue)})\n${billLines.join('\n')}`;
  });

  return [
    `*${SHOP_BRAND.name} — ডিউ হিসাব*`,
    `হেল্পলাইন: ${SHOP_BRAND.ownerPhone}`,
    `────────────────────`,
    `কাস্টমার: *${customer.customerName || '-'}*`,
    `ফোন: ${customer.customerPhone || '-'}`,
    `মোট ডিউ বিল: ${customer.billCount || 0}টি`,
    `মোট কেনা: ${formatMoney(customer.totalPurchase)}`,
    `মোট জমা: ${formatMoney(customer.totalPaid)}`,
    `মোট বাকি: *${formatMoney(customer.totalDue)}*`,
    `────────────────────`,
    blocks.length ? blocks.join('\n\n') : 'বিস্তারিত বিল তালিকা পাওয়া যায়নি।',
  ].join('\n');
}

export function openWhatsAppText(phone, message) {
  const waPhone = toWhatsAppPhone(phone);
  const encoded = encodeURIComponent(message);
  const url = waPhone
    ? `https://wa.me/${waPhone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function createBrandedBillPdfBlob(bill = {}) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 40;
  let y = 50;

  // Top branding banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 595, 92, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.text('CHAKRABORTY BIKE PARTS', margin, 38);
  doc.setFontSize(10);
  doc.text(`${SHOP_BRAND.name} | Helpline: ${SHOP_BRAND.ownerPhone}`, margin, 58);
  doc.text('Tax / Estimate Invoice Copy', margin, 74);

  doc.setTextColor(15, 23, 42);
  y = 122;
  doc.setFontSize(11);
  doc.text(`Invoice: ${bill.billNumber || bill.billId || '-'}`, margin, y);
  doc.text(
    `Date: ${bill.createdAt ? new Date(bill.createdAt).toLocaleString('en-IN') : new Date().toLocaleString('en-IN')}`,
    320,
    y
  );

  y += 20;
  doc.text(`Customer: ${bill.customerName || 'Walk-in Customer'}`, margin, y);
  doc.text(`Phone: ${bill.customerPhone || '-'}`, 320, y);

  y += 26;
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, 555, y);
  y += 18;

  doc.setFontSize(10);
  doc.text('Item', margin, y);
  doc.text('Qty', 340, y);
  doc.text('Rate', 400, y);
  doc.text('Total', 490, y);
  y += 10;
  doc.line(margin, y, 555, y);
  y += 18;

  for (const it of bill.items || []) {
    const name = String(it.part_name || it.name || `Part #${it.part_id || ''}`).slice(0, 44);
    const qty = Number(it.qty ?? it.quantity ?? 1) || 1;
    const rate = Number(it.unit_price ?? it.price ?? 0) || 0;
    const total = Number(it.line_total ?? qty * rate) || 0;

    doc.text(name, margin, y);
    doc.text(String(qty), 340, y);
    doc.text(String(rate), 400, y);
    doc.text(String(total), 490, y);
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
  doc.text(`Total: Rs. ${Number(bill.totalAmount || 0)}`, margin, y);
  doc.text(`Paid: Rs. ${Number(bill.paidAmount || 0)}`, 220, y);
  doc.text(`Due: Rs. ${Number(bill.dueAmount || 0)}`, 390, y);

  return doc.output('blob');
}

export async function shareBrandedPdfOrFallback({
  phone,
  textMessage,
  pdfBlob,
  fileName = 'bill.pdf',
}) {
  try {
    const file = new File([pdfBlob], fileName, { type: 'application/pdf' });
    if (
      typeof navigator !== 'undefined' &&
      navigator.canShare &&
      navigator.canShare({ files: [file] })
    ) {
      await navigator.share({
        title: SHOP_BRAND.name,
        text: textMessage,
        files: [file],
      });
      return { ok: true, mode: 'file-share' };
    }
  } catch (_) {
    // User cancelled or browser doesn't support file share -> fallback below
  }

  // Fallback: download PDF + open WhatsApp text
  const blobUrl = URL.createObjectURL(pdfBlob);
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
