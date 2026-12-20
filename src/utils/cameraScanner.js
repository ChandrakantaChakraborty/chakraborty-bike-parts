import { Html5Qrcode } from 'html5-qrcode';

function withTimeout(promise, ms, label = 'Camera timeout') {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(label)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

export async function stopSafeScanner(scanner) {
  if (!scanner) return;
  try {
    if (scanner.isScanning) {
      await withTimeout(scanner.stop(), 2500, 'Stop timeout');
    }
  } catch (_) {}
  try {
    await withTimeout(scanner.clear(), 2500, 'Clear timeout');
  } catch (_) {}
}

export async function startSafeScanner(containerId, onDecode, onError) {
  const el = document.getElementById(containerId);
  if (!el) {
    onError?.('স্ক্যানার কন্টেইনার পাওয়া যায়নি।');
    return null;
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    onError?.('এই ব্রাউজারে লাইভ ক্যামেরা সাপোর্ট নেই।');
    return null;
  }

  const scanner = new Html5Qrcode(containerId, { verbose: false });
  const config = {
    fps: 10,
    qrbox: { width: 240, height: 140 },
    aspectRatio: 1.4,
  };

  const handleSuccess = (decodedText) => {
    onDecode?.(decodedText);
  };
  const handleFrameError = () => {};

  const candidates = [
    { facingMode: { exact: 'environment' } },
    { facingMode: 'environment' },
  ];

  try {
    const devices = await withTimeout(
      Html5Qrcode.getCameras(),
      5000,
      'ক্যামেরা লিস্ট আনতে দেরি হচ্ছে।'
    );
    if (Array.isArray(devices) && devices.length > 0) {
      const backCam =
        devices.find((d) => /back|rear|environment/i.test(d.label || '')) ||
        devices[0];
      candidates.push(backCam.id);
    }
  } catch (_) {}

  let lastErr = null;
  for (const constraint of candidates) {
    try {
      await withTimeout(
        scanner.start(constraint, config, handleSuccess, handleFrameError),
        7000,
        'ক্যামেরা স্ট্রিম শুরু হতে দেরি হচ্ছে।'
      );
      return scanner;
    } catch (err) {
      lastErr = err;
      await stopSafeScanner(scanner);
    }
  }

  const name = lastErr?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    onError?.('ক্যামেরা পারমিশন দেওয়া নেই। ব্রাউজার/ফোনের Settings থেকে Camera Allow করুন।');
  } else if (name === 'NotReadableError' || name === 'TrackStartError') {
    onError?.('ক্যামেরা অন্য অ্যাপ বা ট্যাবে আটকে আছে। অন্য ক্যামেরা/ট্যাব বন্ধ করে চেষ্টা করুন।');
  } else {
    onError?.(
      lastErr?.message ||
        'লাইভ ক্যামেরা চালু করা যায়নি। "ছবি" বাটন দিয়ে বারকোডের ছবি তুলে স্ক্যান করুন।'
    );
  }
  return null;
}
