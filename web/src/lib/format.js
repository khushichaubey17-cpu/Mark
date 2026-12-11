/**
 * How numbers, money and dates are written, in one place so a price never
 * reads two ways on two screens.
 */

/** Indian grouping for rupees, plain grouping otherwise. */
export function money(n, currency) {
  if (n == null) return '';
  const inr = currency === 'INR' || !currency;
  return (inr ? '₹' : currency + ' ') + Number(n).toLocaleString(inr ? 'en-IN' : undefined);
}

/** A package's price band: "₹45,000–₹75,000/mo", or "₹1,00,000+" with no ceiling. */
export function priceBand(pkg, monthly = '/mo') {
  if (!pkg) return '';
  return (
    money(pkg.priceMin, pkg.currency) +
    (pkg.priceMax ? '–' + money(pkg.priceMax, pkg.currency) : '+') +
    (pkg.billing === 'monthly' ? monthly : '')
  );
}

export const usd = (n, digits = 2) => '$' + Number(n || 0).toFixed(digits);

export const usdWhole = (n) => '$' + Math.round(Number(n || 0)).toLocaleString();

/** 1,284 stays whole; 12,900 becomes 12.9K; 4,200,000 becomes 4.2M. */
export function compact(n) {
  const v = Number(n || 0);
  const abs = Math.abs(v);
  if (abs < 10000) return v.toLocaleString();
  if (abs < 1e6) return (v / 1e3).toFixed(abs < 1e5 ? 1 : 0).replace(/\.0$/, '') + 'K';
  return (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
}

export const count = (n) => (n == null ? '-' : Number(n).toLocaleString());

export const tokensK = (tin, tout) => (((tin || 0) + (tout || 0)) / 1000).toFixed(1) + 'k';

export function timeAgo(dateStr) {
  if (!dateStr || !Number.isFinite(new Date(dateStr).getTime())) return 'unknown';
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const diffHours = Math.floor(diffMs / (1000 * 3600));
  if (diffHours < 1) return 'just now';
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

export const shortDate = (d) => (d ? new Date(d).toLocaleDateString() : '');

export const dateTime = (d) => (d ? new Date(d).toLocaleString() : '');

export const dayMonth = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '');

export const clock = (d) => (d ? new Date(d).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '');

/** Whole days a date is past now; 0 when it is today or in the future. */
export function daysOverdue(d) {
  if (!d) return 0;
  const ms = Date.now() - new Date(d).getTime();
  return ms > 0 ? Math.floor(ms / 86400000) : 0;
}

export const isOverdue = (d) => Boolean(d) && new Date(d) < new Date();

/** "coaching_class" reads as "coaching class". */
export const humanize = (s) => String(s || '').replace(/_/g, ' ');

export function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** The host of a URL, for showing where a source lives. Falls back to the input. */
export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return String(url || '');
  }
}

export const mb = (bytes) => (Number(bytes || 0) / 1048576).toFixed(1) + ' MB';

/**
 * A country as people write it, for foreign deals. No flag emoji: Windows draws them as two letters.
 * Unknown countries keep their own name.
 */
export function countryLabel(country = '') {
  const c = String(country || '').toLowerCase().trim();
  if (['united states', 'united states of america', 'usa', 'us'].includes(c)) return 'United States';
  if (['united kingdom', 'uk', 'gb', 'britain'].includes(c)) return 'United Kingdom';
  if (c.includes('germany') || c.includes('deutschland')) return 'Germany';
  if (c.includes('france')) return 'France';
  if (c.includes('canada')) return 'Canada';
  if (c.includes('australia')) return 'Australia';
  if (c.includes('netherlands')) return 'Netherlands';
  if (c.includes('switzerland')) return 'Switzerland';
  if (c.includes('european union') || c.includes('europe') || c === 'eu') return 'European Union';
  if (c.includes('india')) return 'India';
  if (c.includes('singapore')) return 'Singapore';
  if (c.includes('remote') || c.includes('global')) return 'Remote / Global';
  return country || 'Unknown';
}
