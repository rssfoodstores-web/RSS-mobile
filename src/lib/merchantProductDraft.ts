export type ProductIssueField = 'name' | 'description' | 'category' | 'state' | 'photos' | 'price'
  | 'stock_level' | 'discount_price' | 'manufacture_date' | 'expiry_date' | 'options';

export function validProductDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function checkProductDraft(input: {
  values: Record<Exclude<ProductIssueField, 'category' | 'state' | 'photos' | 'options'>, string>;
  category: string; state: string; photoCount: number;
  hasOptions: boolean; options: { type: string; values: string[] }[];
}) {
  const { values, category, state, photoCount, hasOptions, options } = input;
  const issues: Partial<Record<ProductIssueField, string>> = {};
  const price = Number(values.price);
  const stock = Number(values.stock_level);
  const sale = values.discount_price.trim() ? Number(values.discount_price) : null;
  const manufacture = values.manufacture_date.trim();
  const expiry = values.expiry_date.trim();
  const productOptions = hasOptions ? options.map((option) => ({
    type: option.type.trim(), values: [...new Set(option.values.map((value) => value.trim()).filter(Boolean))],
  })) : [];

  if (values.name.trim().length < 2) issues.name = 'Enter a product name with at least 2 characters.';
  if (values.description.trim().length < 10) issues.description = 'Describe what buyers get in at least 10 characters.';
  if (!category) issues.category = 'Choose a category for this product.';
  if (!state.trim()) issues.state = 'Choose the state this product ships from.';
  if (!Number.isSafeInteger(Math.round(price * 100)) || Math.round(price * 100) <= 0) {
    issues.price = 'Enter a base price greater than ₦0.';
  }
  if (!values.stock_level.trim() || !Number.isInteger(stock) || stock < 0 || stock > 2147483647) {
    issues.stock_level = 'Enter a whole stock quantity of zero or more.';
  }
  if (!photoCount) issues.photos = 'Add at least one product photo.';
  if (sale !== null && (!Number.isFinite(sale) || Math.round(sale * 100) <= 0
    || Math.round(sale * 100) >= Math.round(price * 100))) {
    issues.discount_price = 'Enter a discount price above ₦0 and below the base price, or leave it blank.';
  }
  const optionIssues = productOptions.map((option, index) => {
    if (!option.type) return `Enter a name for option ${index + 1}.`;
    if (!option.values.length) return `Add at least one value for ${option.type} (option ${index + 1}).`;
    return '';
  });
  if (hasOptions) issues.options = productOptions.length
    ? optionIssues.find(Boolean) : 'Add an option or turn off product options.';
  if (!issues.options) delete issues.options;
  if (manufacture && !validProductDate(manufacture)) issues.manufacture_date = 'Enter a valid manufacture date or clear it.';
  if (expiry && !validProductDate(expiry)) issues.expiry_date = 'Enter a valid expiry date or clear it.';
  else if (expiry && manufacture && !issues.manufacture_date && expiry < manufacture) {
    issues.expiry_date = 'Expiry must be on or after the manufacture date.';
  }

  return { issues, price, stock, sale, manufacture, expiry, productOptions, optionIssues };
}
