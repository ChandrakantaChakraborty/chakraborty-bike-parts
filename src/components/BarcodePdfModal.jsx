import React, { useMemo, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { jsPDF } from 'jspdf';
import { FileDown, X } from 'lucide-react';

function createMiniBarcodeDataUrl(codeValue, labelText, priceText) {
  const canvas = document.createElement('canvas');
  try {
    JsBarcode(canvas, String(codeValue), {
      format: 'CODE128',
      width: 1.4,
      height: 28,
      displayValue: true,
      fontSize: 10,
      margin: 2,
    });
  } catch {
    const ctx = canvas.getContext('2d');
    canvas.width = 160;
    canvas.height = 46;
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText(String(codeValue), 6, 24);
    }
  }

  const finalCanvas = document.createElement('canvas');
  finalCanvas.width = Math.max(canvas.width, 160);
  finalCanvas.height = canvas.height + 16;
  const ctx = finalCanvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, finalCanvas.width, finalCanvas.height);
    const xOffset = Math.floor((finalCanvas.width - canvas.width) / 2);
    ctx.drawImage(canvas, xOffset, 0);
    ctx.fillStyle = '#1e293b';
    ctx.font = 'bold 9px sans-serif';
    const shortName = String(labelText || '').slice(0, 16);
    const infoLine = priceText ? `${shortName} ₹${priceText}` : shortName;
    ctx.fillText(infoLine, 4, canvas.height + 11);
  }

  return finalCanvas.toDataURL('image/png');
}

function docToBase64(doc) {
  const dataUri = doc.output('datauristring');
  const commaIdx = dataUri.indexOf(',');
  return commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : dataUri;
}

async function savePdfForWebOrApk(doc, fileName) {
  const base64Data = docToBase64(doc);
  const dataUrl = `data:application/pdf;base64,${base64Data}`;

  // ১. Capacitor Native APK হলে Filesystem + Share sheet ব্যবহার
  try {
    const capMod = await import('@capacitor/core');
    const Capacitor = capMod?.Capacitor;
    const isNative =
      Capacitor &&
      typeof Capacitor.isNativePlatform === 'function' &&
      Capacitor.isNativePlatform();

    if (isNative) {
      const [{ Filesystem, Directory }, { Share }] = await Promise.all([
        import('@capacitor/filesystem'),
        import('@capacitor/share'),
      ]);

      const writeRes = await Filesystem.writeFile({
        path: fileName,
        data: base64Data,
        directory: Directory.Cache,
      });

      await Share.share({
        title: fileName,
        text: 'Barcode Stickers PDF',
        url: writeRes.uri,
        dialogTitle: 'PDF খুলুন বা সেভ করুন',
      });
      return 'native-share';
    }
  } catch (err) {
    // Share cancel বা plugin অনুপস্থিত থাকলে নিচের fallback-এ যাবে
    if (err && /cancel/i.test(String(err.message || err))) {
      return 'cancelled';
    }
  }

  // ২. সাধারণ Web Browser / Desktop
  const isAndroidWebView =
    /Android/i.test(navigator.userAgent || '') &&
    (/wv\)/i.test(navigator.userAgent || '') ||
      window.matchMedia?.('(display-mode: standalone)')?.matches);

  if (!isAndroidWebView) {
    try {
      doc.save(fileName);
      return 'browser-save';
    } catch {
      // fallback below
    }
  }

  // ৩. WebView / Blob fallback
  try {
    const opened = window.open(dataUrl, '_blank');
    if (opened) return 'data-url-window';
  } catch {
    // fallback below
  }

  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
  return 'blob-link';
}

export function BarcodePdfModal({ parts = [], onClose }) {
  const [counts, setCounts] = useState({});
  const [generating, setGenerating] = useState(false);
  const [statusNote, setStatusNote] = useState('');

  const totalStickers = useMemo(() => {
    return Object.values(counts).reduce((sum, val) => {
      const n = parseInt(val, 10);
      return sum + (Number.isFinite(n) && n > 0 ? n : 0);
    }, 0);
  }, [counts]);

  const handleCountChange = (partId, value) => {
    const clean =
      value === '' ? '' : String(Math.max(0, parseInt(value, 10) || 0));
    setCounts((prev) => ({ ...prev, [partId]: clean }));
  };

  const handleGeneratePdf = async () => {
    const selectedItems = [];
    for (const part of parts) {
      const qty = parseInt(counts[part.id] || '0', 10);
      if (Number.isFinite(qty) && qty > 0) {
        const code = part.barcode || part.sku || part.id;
        const price =
          part.retail_price ?? part.mechanic_price ?? part.price ?? '';
        for (let i = 0; i < qty; i += 1) {
          selectedItems.push({
            code,
            name: part.name || 'Part',
            price,
          });
        }
      }
    }

    if (selectedItems.length === 0) return;

    setGenerating(true);
    setStatusNote('');
    try {
      // ছোট পার্টসের স্টিকারের জন্য A4 পেজে 4x10 = 40টি ছোট লেবেল
      const doc = new jsPDF({ unit: 'mm', format: 'a4' });
      const pageWidth = 210;
      const pageHeight = 297;
      const marginX = 7;
      const marginY = 8;
      const cols = 4;
      const rows = 10;
      const gapX = 2;
      const gapY = 2;
      const cellWidth = (pageWidth - marginX * 2 - gapX * (cols - 1)) / cols;
      const cellHeight = (pageHeight - marginY * 2 - gapY * (rows - 1)) / rows;

      const imageCache = new Map();

      selectedItems.forEach((item, idx) => {
        const perPage = cols * rows;
        const pageIndex = Math.floor(idx / perPage);
        const slotIndex = idx % perPage;
        const col = slotIndex % cols;
        const row = Math.floor(slotIndex / cols);

        if (pageIndex > 0 && slotIndex === 0) {
          doc.addPage();
        }

        const cacheKey = `${item.code}__${item.name}__${item.price}`;
        if (!imageCache.has(cacheKey)) {
          imageCache.set(
            cacheKey,
            createMiniBarcodeDataUrl(item.code, item.name, item.price)
          );
        }
        const imgData = imageCache.get(cacheKey);

        const x = marginX + col * (cellWidth + gapX);
        const y = marginY + row * (cellHeight + gapY);

        doc.setDrawColor(215, 220, 226);
        doc.rect(x, y, cellWidth, cellHeight);
        doc.addImage(
          imgData,
          'PNG',
          x + 1,
          y + 1,
          cellWidth - 2,
          cellHeight - 2
        );
      });

      const fileName = `mini-parts-barcodes-${Date.now()}.pdf`;
      const mode = await savePdfForWebOrApk(doc, fileName);

      if (mode === 'native-share') {
        setStatusNote('Share/Open মেনু থেকে PDF Viewer বা Save-এ দিন।');
      } else if (mode === 'data-url-window') {
        setStatusNote('PDF নতুন উইন্ডোতে খোলা হয়েছে।');
      } else if (mode === 'browser-save' || mode === 'blob-link') {
        setStatusNote('PDF ডাউনলোড শুরু হয়েছে।');
      }
    } catch (err) {
      setStatusNote(
        `APK-এ PDF খোলা যায়নি: ${err?.message || 'অজানা সমস্যা'}`
      );
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3">
      <div className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              ছোট পার্টস বারকোড PDF
            </h2>
            <p className="text-xs text-slate-500">
              যে পার্টসের যতগুলো স্টিকার চাই সংখ্যা বসাও (যেমন 8, 15, 26)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-3">
          {parts.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              কোনো পার্টস পাওয়া যায়নি।
            </p>
          ) : (
            parts.map((part) => {
              const code = part.barcode || part.sku || part.id;
              return (
                <div
                  key={part.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-slate-900">
                      {part.name}
                    </p>
                    <p className="text-xs text-slate-500">কোড: {code}</p>
                  </div>
                  <input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={counts[part.id] ?? ''}
                    onChange={(e) => handleCountChange(part.id, e.target.value)}
                    className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm font-bold text-slate-900"
                  />
                </div>
              );
            })
          )}
        </div>

        <div className="border-t border-slate-200 bg-white px-4 py-3">
          {statusNote && (
            <p className="mb-2 text-xs font-semibold text-blue-700">
              {statusNote}
            </p>
          )}
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">
              মোট স্টিকার: <strong>{totalStickers}</strong> পিস
            </span>
            <button
              type="button"
              disabled={totalStickers === 0 || generating}
              onClick={handleGeneratePdf}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-40"
            >
              <FileDown className="h-4 w-4" />
              {generating ? 'PDF বানানো হচ্ছে...' : 'PDF ডাউনলোড করো'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
