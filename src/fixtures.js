// Realistic Arabic values for {{placeholder}} tokens, so template bugs show up before send.

export const PROFILES = [
  {
    id: 'msa',
    name: 'محمد عبد الله',
    otp: '482917',
    order: 'ORD-2026-0042',
    price: 'SAR 1,250.00',
    phone: '+966 50 123 4567',
    url: 'https://example.com/orders/42',
    email: 'support@example.com',
    product: 'iPhone 15 Pro',
  },
  {
    id: 'gulf',
    name: 'خالد بن راشد',
    otp: '٤٨٢٩١٧',
    order: 'INV-٢٠٢٦-٠٠٤٢',
    price: 'AED ٣٤٩٫٥٠',
    phone: '+٩٧١ ٥٠ ١٢٣ ٤٥٦٧',
    url: 'https://example.ae/track/7781',
    email: 'help@example.ae',
    product: 'Careem Plus',
  },
  {
    id: 'egyptian',
    name: 'أحمد عبد الفتاح',
    otp: '739 105',
    order: '#100234',
    price: 'EGP 799',
    phone: '+20 100 123 4567',
    url: 'https://example.com.eg/o/100234',
    email: 'care@example.com.eg',
    product: 'Vodafone Cash',
  },
];

// First matching keyword wins; checked against the lowercased placeholder name.
const KEYS = [
  ['url', /url|link|href/],
  ['otp', /otp|code|(?<![a-z])pin|token/],
  ['order', /order|invoice|(?<![a-z])ref|tracking/],
  ['price', /price|amount|total|cost|balance/],
  ['phone', /phone|mobile|(?<![a-z])tel|whatsapp/],
  ['email', /email|mail/],
  ['product', /product|plan|item|sku/],
  ['name', /name|first|last|customer|user/],
];

export function valueFor(key, profile) {
  const k = key.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase(); // bookingRef -> booking_ref
  const hit = KEYS.find(([, re]) => re.test(k));
  return hit ? profile[hit[0]] : 'قيمة تجريبية';
}

export const applyFixtures = (text, profile) =>
  text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (m, key) => valueFor(key, profile));
