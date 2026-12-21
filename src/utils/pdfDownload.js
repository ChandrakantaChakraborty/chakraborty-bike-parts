import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

function docToBase64(doc) {
  const dataUri = doc.output('datauristring');
  const commaIdx = dataUri.indexOf(',');
  return commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : dataUri;
}

export async function saveJsPdfDocument(doc, filename = 'barcode-stickers.pdf') {
  const safeName = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;

  const isNative =
    typeof Capacitor !== 'undefined' &&
    typeof Capacitor.isNativePlatform === 'function' &&
    Capacitor.isNativePlatform();

  if (isNative) {
    const base64Data = docToBase64(doc);

    try {
      const writeRes = await Filesystem.writeFile({
        path: safeName,
        data: base64Data,
        directory: Directory.Cache,
      });

      await Share.share({
        title: safeName,
        text: 'Barcode Stickers PDF',
        url: writeRes.uri,
        dialogTitle: 'PDF খুলুন বা সেভ করুন',
      });
      return { ok: true, mode: 'native-share', uri: writeRes.uri };
    } catch (nativeErr) {
      // Share ক্যানসেল করলে বা Filesystem না থাকলে fallback
      try {
        const dataUrl = `data:application/pdf;base64,${base64Data}`;
        const opened = window.open(dataUrl, '_blank');
        if (opened) return { ok: true, mode: 'data-url' };
      } catch (_) {
        // ignore
      }
      throw nativeErr;
    }
  }

  // Web browser fallback
  try {
    doc.save(safeName);
    return { ok: true, mode: 'browser-save' };
  } catch (_) {
    const blob = doc.output('blob');
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = safeName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return { ok: true, mode: 'blob-link' };
  }
}
