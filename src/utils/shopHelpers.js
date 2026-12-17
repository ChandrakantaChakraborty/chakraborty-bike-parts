// ১) ক্যামেরা স্ক্যান করা কোড দিয়ে পার্টস খুঁজে বের করা
export function findPartByScannedCode(parts = [], scannedText = '') {
  const cleanCode = String(scannedText || '')
    .trim()
    .toLowerCase();
  if (!cleanCode) return null;

  return (
    parts.find(
      (p) =>
        String(p.barcode || '')
          .trim()
          .toLowerCase() === cleanCode
    ) ||
    parts.find(
      (p) =>
        String(p.sku || '')
          .trim()
          .toLowerCase() === cleanCode
    ) ||
    parts.find(
      (p) =>
        String(p.id || '')
          .trim()
          .toLowerCase() === cleanCode
    ) ||
    null
  );
}

// ২) স্ক্যান করলে কার্টে যোগ করা (আগে থাকলে qty +1)
export function addScannedPartToCart(cart = [], part) {
  if (!part) return cart;
  const existing = cart.find((item) => item.id === part.id);
  if (existing) {
    return cart.map((item) =>
      item.id === part.id ? { ...item, qty: Number(item.qty || 1) + 1 } : item
    );
  }
  const unitPrice = part.retail_price ?? part.mechanic_price ?? part.price ?? 0;
  return [...cart, { ...part, qty: 1, unitPrice }];
}

// ৩) কার্টে পাশে সরাসরি সংখ্যা (qty) বদলানো (একই মাল অনেক পিস নিলে ১ স্ক্যানে সংখ্যা বসিয়ে দেওয়া যাবে)
export function updateCartItemQty(cart = [], partId, newQty) {
  const parsed = parseInt(newQty, 10);
  const safeQty = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
  return cart.map((item) =>
    item.id === partId ? { ...item, qty: safeQty } : item
  );
}

// ৪) ঘাপলার ঝুঁকি, আগের গরমিল, স্টক ও দাম বুঝে প্রতিদিন র‍্যান্ডম অডিট পার্টস বাছাই
export function pickSmartAuditParts(parts = [], pastAudits = [], count = 5) {
  if (!Array.isArray(parts) || parts.length === 0) return [];

  const discrepancyMap = new Map();
  for (const audit of pastAudits || []) {
    const partId = audit.part_id;
    const diff = Math.abs(Number(audit.difference ?? audit.variance ?? 0));
    if (partId && diff > 0) {
      discrepancyMap.set(partId, (discrepancyMap.get(partId) || 0) + diff);
    }
  }

  const weightedPool = parts.map((part) => {
    const stock = Math.max(0, Number(part.stock ?? part.quantity ?? 0));
    const price = Math.max(0, Number(part.retail_price ?? part.price ?? 0));
    const pastGap = discrepancyMap.get(part.id) || 0;

    let weight = 1;
    if (pastGap > 0) weight += Math.min(8, pastGap * 2);
    if (stock >= 15) weight += 3;
    else if (stock >= 5) weight += 1.5;
    if (price >= 500) weight += 2;
    else if (price >= 150) weight += 1;

    return { part, score: Math.random() * weight };
  });

  return weightedPool
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.min(count, weightedPool.length))
    .map((entry) => entry.part);
}
