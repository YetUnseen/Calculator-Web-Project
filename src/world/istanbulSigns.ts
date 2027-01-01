import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';
import { BUS_STOPS } from '../sim/busStops';
import type { D100Map, Place, Way } from '../sim/d100';
import { signSurface, type SignCell } from './signs';

const COLUMNS = 8;
const CELL_W = 320;
const CELL_H = 160;
const BLUE = '#0b4a9e';
/** Motorways have green signs. */
const GREEN = '#00693e';
/** Where the way to the motorway becomes that. */
const MOTORWAY_FROM = 21500;

/** Boards that every place has. */
const EACH = 4;

/** The road signs of one way along a real road: boards with the places ahead, blue on the D-100 and green on the motorway. */
export class IstanbulSigns {
  readonly material;
  private readonly rows: number;
  /** In the order in which one comes to them. */
  private readonly places: Place[];

  constructor(private readonly map: D100Map, private readonly way: Way) {
    this.places = way > 0 ? map.places : [...map.places].reverse();
    this.rows = Math.ceil((map.places.length * EACH + 2 + (this.hasStops ? BUS_STOPS.length + 3 : 0)) / COLUMNS);
    this.material = signSurface(this.paint());
  }

  /** Only the D-100 has bus stops, and the exit to the motorway, and both only the way it was surveyed. */
  private get hasStops() {
    return !this.map.motorway && this.way > 0;
  }

  private cell(index: number): SignCell {
    const c = index % COLUMNS, r = Math.floor(index / COLUMNS);
    return [c / COLUMNS, r / this.rows, (c + 1) / COLUMNS, (r + 1) / this.rows];
  }

  /** The exit to a place, one kilometre ahead of it. */
  exit(place: number) {
    return this.cell(place * EACH);
  }

  /** The next three places and how far away they are, as seen from this one. */
  distances(place: number) {
    return this.cell(place * EACH + 1);
  }

  /** The places after this one and how far away they are, as seen a kilometre ahead of it. */
  beyond(place: number) {
    return this.cell(place * EACH + 3);
  }

  /** The name of a place where it begins. */
  name(place: number) {
    return this.cell(place * EACH + 2);
  }

  /** What the sign at a bus stop says: its name and the lines that call there. */
  stop(index: number) {
    return this.cell(this.places.length * EACH + 2 + index);
  }

  /** The exit to the motorway: 0 a kilometre ahead of it, 2 right before it, 1 what the motorway leads to. */
  link(index: 0 | 1 | 2) {
    return this.cell(this.places.length * EACH + 2 + BUS_STOPS.length + index);
  }

  /** Where the road leads on at its end: 0 a kilometre ahead of that, 1 right before it. */
  turning(index: 0 | 1) {
    return this.cell(this.places.length * EACH + index);
  }

  private paint() {
    const { places, way, hasStops } = this, { motorway } = this.map;
    const sheet = document.createElement('canvas');
    sheet.width = COLUMNS * CELL_W;
    sheet.height = this.rows * CELL_H;
    const g = sheet.getContext('2d')!;
    g.textBaseline = 'middle';
    const text = (words: string, x: number, y: number, size: number, width: number, weight = 700) => {
      let px = size;
      do g.font = `${weight} ${px}px Overpass, "Arial Narrow", Arial, sans-serif`;
      while (g.measureText(words).width > width && --px > 8);
      g.fillText(words, x, y + px * 0.06);
    };
    const board = (index: number, back: string, ink: string, draw: () => void) => {
      g.save();
      g.translate((index % COLUMNS) * CELL_W, Math.floor(index / COLUMNS) * CELL_H);
      g.fillStyle = back;
      g.fillRect(0, 0, CELL_W, CELL_H);
      g.strokeStyle = g.fillStyle = ink;
      g.lineWidth = 5;
      g.beginPath();
      g.roundRect(7, 7, CELL_W - 14, CELL_H - 14, 14);
      g.stroke();
      draw();
      g.restore();
    };
    const arrow = (x: number, y: number, turn: number, size: number) => {
      g.save();
      g.translate(x, y);
      g.rotate(turn);
      g.fillRect(-size * 0.12, -size * 0.3, size * 0.24, size * 0.8);
      g.beginPath();
      g.moveTo(-size * 0.42, -size * 0.2);
      g.lineTo(0, -size * 0.72);
      g.lineTo(size * 0.42, -size * 0.2);
      g.fill();
      g.restore();
    };
    places.forEach(({ name, s }, i) => {
      const fast = motorway && s > MOTORWAY_FROM, back = fast ? GREEN : BLUE, number = fast ? 'O - 7' : motorway ? '34-28' : 'D 100';
      board(i * EACH, back, '#ffffff', () => {
        g.textAlign = 'left';
        text(name, 24, 62, 52, 210);
        text('1000 m', 24, 118, 36, 150, 600);
        arrow(266, 84, 0.75, 74);
      });
      for (const [cell, from] of [[1, 0], [3, 1000]] as const) board(i * EACH + cell, back, '#ffffff', () => {
        const ahead = places.slice(i + 1, i + 3);
        const last = places[places.length - 1];
        if (!ahead.includes(last)) ahead.push(last);
        ahead.forEach((place, k) => {
          const y = 80 + (k - (ahead.length - 1) / 2) * 44;
          g.textAlign = 'left';
          text(place.name, 22, y, 34, 200);
          g.textAlign = 'right';
          text(String(Math.max(1, Math.round((Math.abs(place.s - s) + from) / 1000))), CELL_W - 22, y, 34, 70);
        });
      });
      board(i * EACH + 2, '#f4f5f1', '#15181b', () => {
        g.textAlign = 'center';
        text(name.toLocaleUpperCase('tr'), CELL_W / 2, 66, 50, CELL_W - 44, 800);
        g.fillStyle = back;
        g.fillRect(CELL_W / 2 - 62, 100, 124, 40);
        g.fillStyle = '#ffffff';
        text(number, CELL_W / 2, 120, 32, 110, 800);
      });
    });
    for (const [index, far] of [[0, '1000 m'], [1, '']] as const) {
      const joins = motorway && way < 0;
      board(places.length * EACH + index, motorway && way > 0 ? GREEN : BLUE, '#ffffff', () => {
        g.textAlign = 'left';
        text(motorway ? 'İstanbul' : way > 0 ? 'Tuzla' : 'Silivri', 24, far ? 42 : 54, 46, 200);
        text(joins ? 'D 100' : 'U dönüşü', 24, far ? 86 : 108, 32, 200, 600);
        text(far, 24, 128, 30, 150, 600);
        if (joins) {
          arrow(266, 84, 0.75, 74);
          return;
        }
        // Up, round to the left and down again
        g.lineWidth = 15;
        g.beginPath();
        g.moveTo(290, 132);
        g.lineTo(290, 66);
        g.arc(262, 66, 28, 0, Math.PI, true);
        g.lineTo(234, 96);
        g.stroke();
        g.beginPath();
        g.moveTo(212, 92);
        g.lineTo(234, 128);
        g.lineTo(256, 92);
        g.fill();
      });
    }
    if (hasStops) {
      const first = places.length * EACH + 2 + BUS_STOPS.length;
      for (const [index, way] of [[0, '1000 m'], [2, '']] as const) {
        board(first + index, BLUE, '#ffffff', () => {
          g.textAlign = 'left';
          text('Kurtköy', 24, way ? 42 : 54, 46, 210);
          text('Sabiha Gökçen', 24, way ? 86 : 108, 32, 200, 600);
          text(way, 24, 128, 30, 150, 600);
          arrow(266, 84, 0.75, 74);
        });
      }
      board(first + 1, GREEN, '#ffffff', () => {
        g.textAlign = 'left';
        g.fillRect(22, 20, 92, 42);
        g.fillStyle = GREEN;
        text('O - 7', 31, 42, 32, 76, 800);
        g.fillStyle = '#ffffff';
        text('Kuzey Marmara', 24, 88, 34, 272);
        text('İzmit  Akyazı', 24, 128, 30, 272, 600);
      });
    }
    if (hasStops) BUS_STOPS.forEach(({ name, lines }, i) => {
      board(places.length * EACH + 2 + i, '#f4f5f1', '#15181b', () => {
        g.fillStyle = BLUE;
        g.fillRect(0, 0, CELL_W, 92);
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.roundRect(16, 20, 52, 52, 8);
        g.fill();
        g.textAlign = 'left';
        text(name.toLocaleUpperCase('tr'), 82, 47, 46, CELL_W - 98, 800);
        g.fillStyle = BLUE;
        g.textAlign = 'center';
        text('D', 42, 48, 48, 44, 800);
        const wide = Math.min(92, (CELL_W - 24) / lines.length);
        lines.forEach((line, k) => {
          const x = CELL_W / 2 + (k - (lines.length - 1) / 2) * (wide + 4);
          g.fillStyle = '#b8141c';
          g.beginPath();
          g.roundRect(x - wide / 2, 104, wide, 42, 7);
          g.fill();
          g.fillStyle = '#ffffff';
          text(line, x, 126, 34, wide - 10, 800);
        });
      });
    });
    const texture = new CanvasTexture(sheet);
    texture.colorSpace = SRGBColorSpace;
    texture.flipY = false;
    texture.anisotropy = 8;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    return texture;
  }
}
