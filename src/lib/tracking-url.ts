/**
 * Enlace público de seguimiento según la empresa de transporte. Solo para empresas conocidas: si no reconocemos la empresa, no se inventa un enlace.
 * Si el número cargado ya es un enlace https, se usa tal cual.
 */
const CARRIERS: Array<{ match: RegExp; url: (n: string) => string }> = [
  { match: /fed\s*ex/i, url: (n) => `https://www.fedex.com/fedextrack/?trknbr=${n}` },
  { match: /\bdhl\b/i, url: (n) => `https://www.dhl.com/global-en/home/tracking/tracking-express.html?submit=1&tracking-id=${n}` },
  { match: /\bups\b/i, url: (n) => `https://www.ups.com/track?tracknum=${n}` },
  { match: /\busps\b/i, url: (n) => `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}` },
  { match: /japan\s*post|\bems\b|correo de jap/i, url: (n) => `https://trackings.post.japanpost.jp/services/srv/search/direct?reqCodeNo1=${n}&locale=en` },
];

export function trackingUrl(carrier: string | null | undefined, tracking: string | null | undefined): string | null {
  const number = tracking?.trim();
  if (!number) return null;
  if (/^https:\/\/[^\s]+$/i.test(number)) return number;
  if (!/^[A-Za-z0-9-]{4,60}$/.test(number)) return null;
  const known = CARRIERS.find((c) => carrier && c.match.test(carrier));
  return known ? known.url(encodeURIComponent(number)) : null;
}
