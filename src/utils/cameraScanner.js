import { Html5Qrcode } from "html5-qrcode";

function getFriendlyCameraError(error) {
  const name = error?.name || "";
  const message = String(error?.message || error || "");

  if (name === "NotAllowedError" || /permission/i.test(message)) {
    return "ক্যামেরার অনুমতি দেওয়া হয়নি। ফোনের Settings > Apps > Permissions থেকে Camera চালু করো।";
  }
  if (name === "NotFoundError" || /device not found/i.test(message)) {
    return "এই ডিভাইসে সক্রিয় ক্যামেরা পাওয়া যায়নি। ম্যানুয়াল সার্চ বা বারকোড স্ক্যানার ব্যবহার করো।";
  }
  if (name === "NotReadableError" || /could not start/i.test(message)) {
    return "ক্যামেরা অন্য কোনো অ্যাপ বা ট্যাবে ব্যস্ত আছে। সেটি বন্ধ করে আবার চেষ্টা করো।";
  }
  return "ক্যামেরা চালু করা যাচ্ছে না। HTTPS/পারমিশন চেক করো বা ম্যানুয়াল পার্ট নম্বর দিয়ে খোঁজো।";
}

export async function startSafeScanner(elementId, onDecode, onError) {
  const container = document.getElementById(elementId);
  if (!container) {
    onError?.("স্ক্যানার কন্টেইনার পাওয়া যায়নি।");
    return null;
  }

  const scanner = new Html5Qrcode(elementId);
  const config = {
    fps: 10,
    qrbox: { width: 250, height: 150 },
    aspectRatio: 1.333,
  };

  try {
    await scanner.start(
      { facingMode: { ideal: "environment" } },
      config,
      (decodedText) => onDecode?.(decodedText),
      () => {}
    );
    return scanner;
  } catch (primaryError) {
    try {
      const cameras = await Html5Qrcode.getCameras();
      if (!cameras || cameras.length === 0) {
        await scanner.clear().catch(() => {});
        onError?.(getFriendlyCameraError(primaryError));
        return null;
      }

      const backCamera =
        cameras.find((cam) => /back|rear|environment/i.test(cam.label || "")) ||
        cameras[cameras.length - 1];

      await scanner.start(
        backCamera.id,
        config,
        (decodedText) => onDecode?.(decodedText),
        () => {}
      );
      return scanner;
    } catch (fallbackError) {
      await scanner.clear().catch(() => {});
      onError?.(getFriendlyCameraError(fallbackError || primaryError));
      return null;
    }
  }
}

export async function stopSafeScanner(scanner) {
  if (!scanner) return;
  try {
    if (scanner.isScanning) {
      await scanner.stop();
    }
  } catch {
    // Ignore stop errors during unmount
  }
  try {
    await scanner.clear();
  } catch {
    // Ignore clear errors during unmount
  }
}
