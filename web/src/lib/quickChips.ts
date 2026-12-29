export interface QuickChip {
  label: string;
  amount: number;
  merchant: string;
  category: string;
}

export const DEFAULT_QUICK_CHIPS: QuickChip[] = [
  { label: 'Kopi 10k', amount: 10000, merchant: 'Kopi', category: 'Food & Beverage' },
  { label: 'Makan 20k', amount: 20000, merchant: 'Warung Makan', category: 'Food & Beverage' },
  { label: 'Parkir 2k', amount: 2000, merchant: 'Parkir', category: 'Transport' },
  { label: 'Bensin 30k', amount: 30000, merchant: 'Pertamina Bensin', category: 'Transport' },
];

export function normalizeQuickChips(raw: unknown): QuickChip[] {
  if (!Array.isArray(raw)) return DEFAULT_QUICK_CHIPS;
  const cleaned: QuickChip[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 32) : '';
    const amount = typeof obj.amount === 'number' && Number.isSafeInteger(obj.amount) && obj.amount > 0 ? obj.amount : 0;
    const merchant = typeof obj.merchant === 'string' && obj.merchant.trim() ? obj.merchant.trim().slice(0, 60) : label;
    const category = typeof obj.category === 'string' && obj.category.trim() ? obj.category.trim().slice(0, 40) : 'Uncategorized';
    if (label && amount > 0) {
      cleaned.push({ label, amount, merchant, category });
    }
  }
  return cleaned.slice(0, 12);
}
