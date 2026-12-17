import type { StorySingle } from "./tipos";

/**
 * Fuente de DEMOSTRACIÓN para la vista previa ficticia: singles inventados con «fotos» dibujadas acá (placas vectoriales con la palabra DEMO),
 * nunca fotos reales ni de terceros. Solo se ofrece con el lector simulado o en una base descartable (ver fuentes.ts).
 */
type DemoSpec = { id: string; name: string; set: string; rarity: string; grade: string; usd: number | null; status: StorySingle["status"]; c1: string; c2: string; c3: string; authorized: boolean; supplier: boolean; days: number };

const SPECS: DemoSpec[] = [
  { id: "demo-gengar", name: "Gengar", set: "Colección de demostración", rarity: "SAR", grade: "10", usd: 4500, status: "publicado", c1: "#2b0f4a", c2: "#7b3fd1", c3: "#ff5fb0", authorized: true, supplier: false, days: 1 },
  { id: "demo-pikachu", name: "Pikachu", set: "Colección de demostración", rarity: "AR", grade: "10", usd: 3200, status: "publicado", c1: "#5a3d00", c2: "#f5c400", c3: "#ff8a00", authorized: true, supplier: false, days: 2 },
  { id: "demo-dragonair", name: "Dragonair", set: "Colección de demostración", rarity: "AR", grade: "9", usd: 2800, status: "publicado", c1: "#06315c", c2: "#36a3ff", c3: "#bfe8ff", authorized: true, supplier: false, days: 3 },
  { id: "demo-mewtwo", name: "Mewtwo", set: "Colección de demostración", rarity: "SAR", grade: "10", usd: null, status: "publicado", c1: "#25103d", c2: "#9b6bd6", c3: "#e8d6ff", authorized: true, supplier: false, days: 4 },
  { id: "demo-jirachi", name: "Jirachi", set: "Colección de demostración", rarity: "SAR", grade: "10", usd: 3900, status: "proximamente", c1: "#0a1940", c2: "#2f5bd3", c3: "#f2c94c", authorized: false, supplier: true, days: 5 },
  { id: "demo-riolu", name: "Riolu", set: "Colección de demostración", rarity: "AR", grade: "10", usd: 1500, status: "publicado", c1: "#071a33", c2: "#2f77d0", c3: "#0b0b0b", authorized: true, supplier: false, days: 6 },
  { id: "demo-charmander", name: "Charmander", set: "Colección de demostración", rarity: "AR", grade: "9", usd: 1900, status: "vendido", c1: "#4a1205", c2: "#ff6a2a", c3: "#ffd24a", authorized: true, supplier: false, days: 7 },
];

/** Placa vectorial ficticia (proporción de una cápsula gradeada, 1:1,69). Sin arte real: formas geométricas y la palabra DEMO. */
export function demoSlabSvg(name: string, grade: string, c1: string, c2: string, c3: string): string {
  const w = 600, h = 1016;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset=".55" stop-color="${c2}"/><stop offset="1" stop-color="${c3}"/></linearGradient>
<linearGradient id="p" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#e9eef2"/><stop offset=".5" stop-color="#ffffff"/><stop offset="1" stop-color="#dfe5ea"/></linearGradient></defs>
<rect x="4" y="4" width="${w - 8}" height="${h - 8}" rx="34" fill="url(#p)" fill-opacity=".86" stroke="#c9d1d8" stroke-width="6"/>
<rect x="40" y="38" width="${w - 80}" height="170" rx="14" fill="#fafafa" stroke="#1d1d1d" stroke-width="4"/>
<text x="64" y="96" font-family="Arial, sans-serif" font-weight="700" font-size="30" fill="#1d1d1d">DEMO GRADING</text>
<text x="64" y="140" font-family="Arial, sans-serif" font-size="24" fill="#333">${name.toUpperCase()} · FICTICIA</text>
<text x="64" y="176" font-family="Arial, sans-serif" font-size="20" fill="#666">00000000</text>
<line x1="${w - 160}" y1="62" x2="${w - 160}" y2="184" stroke="#1d1d1d" stroke-width="3"/>
<text x="${w - 98}" y="150" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="74" fill="#1d1d1d">${grade}</text>
<rect x="70" y="250" width="${w - 140}" height="${h - 300}" rx="18" fill="#d8b85a"/>
<rect x="84" y="264" width="${w - 168}" height="${h - 328}" rx="12" fill="url(#g)"/>
<circle cx="${w / 2}" cy="560" r="150" fill="${c3}" fill-opacity=".55"/>
<polygon points="300,380 360,520 500,540 390,630 420,780 300,700 180,780 210,630 100,540 240,520" fill="#ffffff" fill-opacity=".28"/>
<text x="${w / 2}" y="${h - 120}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="58" fill="#ffffff" fill-opacity=".9">DEMO</text>
</svg>`;
  return `data:image/svg+xml;base64,${typeof Buffer !== "undefined" ? Buffer.from(svg).toString("base64") : btoa(svg)}`;
}

/** Singles ficticios con la forma del contrato del Agente 3. */
export function demoSingles(now = Date.now()): StorySingle[] {
  return SPECS.map((s) => ({
    id: s.id, productId: `single-${s.id}`, slug: s.id, title: `${s.name} (demo)`, characterName: s.name, cardName: s.name, cardNumber: "000/000",
    setName: s.set, setCode: "DEMO", rarity: s.rarity, language: "ja", franchise: "pokemon", grader: "DEMO", grade: s.grade, gradeLabel: `DEMO ${s.grade}`,
    status: s.status, priceUsdMinor: s.usd, imageSrc: demoSlabSvg(s.name, s.grade, s.c1, s.c2, s.c3),
    imageIsSupplierReference: s.supplier, imageAuthorized: s.authorized, createdAt: now - s.days * 86_400_000,
  }));
}
