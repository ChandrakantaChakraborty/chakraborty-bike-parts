import React, { useEffect, useRef, useState } from "react";
import { startSafeScanner, stopSafeScanner } from "../utils/cameraScanner";

export default function BarcodeScannerModal({
  isOpen,
  onClose,
  onScanSuccess,
  elementId = "cktech-barcode-reader",
}) {
  const scannerRef = useRef(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [manualCode, setManualCode] = useState("");
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function bootScanner() {
      if (!isOpen) {
        await stopSafeScanner(scannerRef.current);
        scannerRef.current = null;
        return;
      }

      setErrorMsg("");
      setStarting(true);

      await new Promise((r) => setTimeout(r, 120));
      if (!mounted) return;

      const instance = await startSafeScanner(
        elementId,
        (decodedText) => {
          if (!mounted) return;
          const cleaned = String(decodedText || "").trim();
          if (!cleaned) return;
          stopSafeScanner(scannerRef.current);
          scannerRef.current = null;
          onScanSuccess?.(cleaned);
          onClose?.();
        },
        (friendlyError) => {
          if (!mounted) return;
          setErrorMsg(friendlyError || "ক্যামেরা চালু করা যাচ্ছে না।");
        }
      );

      if (!mounted) {
        await stopSafeScanner(instance);
        return;
      }

      scannerRef.current = instance;
      setStarting(false);
    }

    bootScanner();

    return () => {
      mounted = false;
      stopSafeScanner(scannerRef.current);
      scannerRef.current = null;
    };
  }, [isOpen, elementId, onClose, onScanSuccess]);

  if (!isOpen) return null;

  function handleManualSubmit(e) {
    e.preventDefault();
    const cleaned = manualCode.trim();
    if (!cleaned) return;
    setManualCode("");
    onScanSuccess?.(cleaned);
    onClose?.();
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        background: "rgba(0,0,0,0.75)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 420,
          background: "#111827",
          color: "#f9fafb",
          borderRadius: 12,
          padding: 16,
          border: "1px solid #374151",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 12,
          }}
        >
          <strong>Barcode / QR Scanner</strong>
          <button
            type="button"
            onClick={async () => {
              await stopSafeScanner(scannerRef.current);
              scannerRef.current = null;
              onClose?.();
            }}
            style={{
              background: "#374151",
              color: "#fff",
              border: "none",
              borderRadius: 8,
              padding: "6px 12px",
              cursor: "pointer",
            }}
          >
            বন্ধ করো
          </button>
        </div>

        <div
          id={elementId}
          style={{
            width: "100%",
            minHeight: 240,
            background: "#000",
            borderRadius: 8,
            overflow: "hidden",
          }}
        />

        {starting && !errorMsg && (
          <p style={{ marginTop: 10, fontSize: 13, color: "#93c5fd" }}>
            ক্যামেরা চালু হচ্ছে...
          </p>
        )}

        {errorMsg && (
          <p style={{ marginTop: 10, fontSize: 13, color: "#fca5a5" }}>
            {errorMsg}
          </p>
        )}

        <form onSubmit={handleManualSubmit} style={{ marginTop: 14, display: "flex", gap: 8 }}>
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="ক্যামেরা না চললে কোড বা পার্ট নম্বর লেখো"
            style={{
              flex: 1,
              padding: "8px 10px",
              borderRadius: 8,
              border: "1px solid #4b5563",
              background: "#1f2937",
              color: "#fff",
            }}
          />
          <button
            type="submit"
            style={{
              padding: "8px 14px",
              borderRadius: 8,
              border: "none",
              background: "#2563eb",
              color: "#fff",
              cursor: "pointer",
            }}
          >
            ok
          </button>
        </form>
      </div>
    </div>
  );
}
