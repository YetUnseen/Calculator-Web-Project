import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';

/** How the sheet is divided. The walls' shader finds its signs by these numbers. */
export const SHOP_COLUMNS = 2, SHOP_ROWS = 16;
const CELL_W = 512, CELL_H = 64;

/** Name, small line, background, ink, and a mark in front of the name. */
type Shop = readonly [name: string, line: string, back: string, ink: string, mark?: string];

/** What stands over the shops of a street in Istanbul. None of them is a real one. */
const SHOPS: readonly Shop[] = [
  ['ECZANE', 'Güneş', '#f3f3ef', '#c4161c', 'E'],
  ['YILDIZ MARKET', 'Şarküteri · Manav', '#c21d1d', '#ffe45c', '★'],
  ['ÖZLEM KUAFÖR', '', '#5b1745', '#ffd9ec', '✂'],
  ['ANADOLU KEBAP', 'Pide · Lahmacun', '#8d1512', '#ffffff'],
  ['EMEK FIRINI', 'Taze ekmek', '#e07b1a', '#fff6e0'],
  ['DENİZ BALIK', 'Lokanta', '#0f4f86', '#ffffff', '≈'],
  ['KARDEŞLER KASAP', '', '#b3181f', '#ffffff'],
  ['OTO LASTİK', 'Rot · Balans', '#f2c21a', '#141414', '●'],
  ['TEKEL BÜFE', '', '#123a7a', '#ffd23a'],
  ['IŞIK OPTİK', 'Gözlük · Lens', '#f1f4f6', '#134a7c', '∞'],
  ['PASTANE', 'Pasta · Börek', '#4a2a1a', '#f3dcb0'],
  ['BERBER', '', '#f4f2ee', '#a51d28', '✂'],
  ['EMLAK', 'Satılık · Kiralık', '#0d6b43', '#ffffff', '⌂'],
  ['TELEFON', 'Tamir · Aksesuar', '#43249a', '#ffffff'],
  ['MOBİLYA', 'Koltuk · Yatak', '#17181b', '#d9b36a'],
  ['ÇİÇEKÇİ', '', '#2e7d46', '#ffe3f0', '✿'],
  ['NALBUR', 'Boya · Hırdavat', '#e8590c', '#1a1a1a'],
  ['KIRTASİYE', 'Fotokopi · Kitap', '#ffd21f', '#1b3f91'],
  ['DÖNER SALONU', 'Paket servis', '#d4281c', '#ffe14d'],
  ['KURU TEMİZLEME', '', '#2a9bc9', '#ffffff'],
  ['TERZİ', 'Tadilat', '#6b6f73', '#ffffff'],
  ['MANAV', 'Taze sebze', '#3c8f2f', '#ffffff'],
  ['BAKLAVA', 'Tatlı · Künefe', '#6d3a10', '#ffd98a'],
  ['OTO YEDEK PARÇA', '', '#f3f4f5', '#1447a0', '●'],
  ['DİŞ KLİNİĞİ', '1. kat', '#e9f4f4', '#0b7d84', '+'],
  ['ÇAY OCAĞI', '', '#1f3d2b', '#f2e4c4'],
  ['KUYUMCU', 'Altın · Gümüş', '#111111', '#e6b422', '◆'],
  ['GİYİM', 'Kadın · Erkek', '#efefec', '#141414'],
  ['ELEKTRİK', 'Aydınlatma', '#f7d117', '#7a1414', '⚡'],
  ['VETERİNER', '', '#1c6fb5', '#ffffff', '+'],
  ['SÜRÜCÜ KURSU', '', '#ffffff', '#c01822'],
  ['HALI & PERDE', '', '#5d1420', '#f1dfc2']
];

/** Paints the signs over the shops on one sheet. */
export function shopSigns() {
  const sheet = document.createElement('canvas');
  sheet.width = SHOP_COLUMNS * CELL_W;
  sheet.height = SHOP_ROWS * CELL_H;
  const g = sheet.getContext('2d')!;
  g.textBaseline = 'middle';
  const font = (px: number, weight: number) => { g.font = `${weight} ${px}px Overpass, "Arial Narrow", Arial, sans-serif`; };
  SHOPS.forEach(([name, line, back, ink, mark], i) => {
    g.save();
    g.translate((i % SHOP_COLUMNS) * CELL_W, Math.floor(i / SHOP_COLUMNS) * CELL_H);
    g.beginPath();
    g.rect(0, 0, CELL_W, CELL_H);
    g.clip();
    g.fillStyle = back;
    g.fillRect(0, 0, CELL_W, CELL_H);
    // Panels bend and fade a little
    const shade = g.createLinearGradient(0, 0, 0, CELL_H);
    shade.addColorStop(0, 'rgba(255,255,255,.12)');
    shade.addColorStop(1, 'rgba(0,0,0,.16)');
    g.fillStyle = shade;
    g.fillRect(0, 0, CELL_W, CELL_H);
    g.fillStyle = ink;
    if (i % 3 === 1) g.fillRect(0, CELL_H - 5, CELL_W, 3);
    let left = 18;
    if (mark) {
      font(44, 800);
      g.textAlign = 'center';
      g.fillText(mark, left + 22, CELL_H / 2 + 3);
      left += 58;
    }
    let room = CELL_W - left - 16;
    if (line) {
      font(20, 600);
      const wide = Math.min(150, g.measureText(line).width);
      g.textAlign = 'right';
      g.fillText(line, CELL_W - 14, CELL_H * 0.6, wide);
      room -= wide + 14;
    }
    let px = 50;
    do font(px, 800);
    while (g.measureText(name).width > room && --px > 20);
    g.textAlign = line ? 'left' : 'center';
    g.fillText(name, line ? left : left + room / 2, CELL_H / 2 + 3);
    g.restore();
  });
  const texture = new CanvasTexture(sheet);
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false;
  texture.anisotropy = 4;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  return texture;
}
