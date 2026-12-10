import type { Line, Product } from './backend';
import { readCart } from './cartStorage';

export function restoreCart(): { userId: string | null; lines: Line[] } {
  try {
    const raw = readCart();
    if (raw) {
      const saved = JSON.parse(raw);
      if (Array.isArray(saved.lines)) {
        const seen = new Set<string>();
        const lines = saved.lines.filter((line: Line) => {
          if (typeof line?.product?.id !== 'string' || typeof line.product.name !== 'string' ||
              !Number.isSafeInteger(line.product.price) || line.product.price < 0 ||
              !Number.isSafeInteger(line.quantity) || line.quantity < 1 || seen.has(line.product.id)) return false;
          seen.add(line.product.id);
          return true;
        });
        return { userId: typeof saved.userId === 'string' ? saved.userId : null, lines };
      }
    }
  } catch {
    // A missing or unreadable local cart starts empty.
  }
  return { userId: null, lines: [] };
}

export function addProduct(lines: Line[], product: Product, amount = 1): Line[] {
  if (product.stock_level < 1 || amount < 1) return lines;
  const existing = lines.find((line) => line.product.id === product.id);
  if (!existing) return [...lines, { product, quantity: Math.min(amount, product.stock_level) }];
  if (existing.quantity >= product.stock_level) return lines;
  return lines.map((line) => line === existing ? { product, quantity: Math.min(line.quantity + amount, product.stock_level) } : line);
}

export function setQuantity(lines: Line[], id: string, quantity: number): Line[] {
  if (quantity <= 0) return lines.filter((line) => line.product.id !== id);
  return lines.map((line) => {
    if (line.product.id !== id || quantity === line.quantity) return line;
    if (quantity > line.quantity && quantity > line.product.stock_level) return line;
    return { ...line, quantity };
  });
}
