/** Everything about a car's looks that can be chosen in the garage, except its paint. */

export interface StyleOption {
  id: string;
  label: string;
  hex?: number | null;
}

interface StyleRow {
  title: string;
  group: 'Paint' | 'Body' | 'Number plates' | 'Wheels' | 'Lights' | 'Cabin';
  /** Lorries do without. */
  carsOnly?: boolean;
  /** The first one is how the car comes. */
  options: readonly StyleOption[];
}

const FACTORY: StyleOption = { id: 'stock', label: 'Factory' };

export const STYLING = {
  finish: {
    title: 'Paint finish', group: 'Paint', options: [
      { id: 'stock', label: 'Gloss' }, { id: 'metallic', label: 'Heavy Metallic' }, { id: 'pearl', label: 'Pearl' }, { id: 'satin', label: 'Satin' },
      { id: 'matte', label: 'Matte' }, { id: 'chrome', label: 'Chrome Wrap' }, { id: 'flip', label: 'Colour Shift' }
    ]
  },
  roof: {
    title: 'Roof', group: 'Paint', carsOnly: true, options: [
      FACTORY, { id: 'paint', label: 'Body Colour' }, { id: 'black', label: 'Gloss Black', hex: 0x101216 }, { id: 'carbon', label: 'Bare Carbon', hex: 0x24272b },
      { id: 'white', label: 'White', hex: 0xf1f5f9 }, { id: 'red', label: 'Red', hex: 0xb91c1c }, { id: 'silver', label: 'Silver', hex: 0xb9c1ca }
    ]
  },
  stripe: {
    title: 'Stripe colour', group: 'Paint', options: [
      { id: 'none', label: 'No Stripes', hex: null }, { id: 'white', label: 'White Racing', hex: 0xf8fafc }, { id: 'black', label: 'Stealth Black', hex: 0x14171f },
      { id: 'red', label: 'Track Red', hex: 0xdc2626 }, { id: 'blue', label: 'Le Mans Blue', hex: 0x1d4ed8 }, { id: 'yellow', label: 'Signal Yellow', hex: 0xfacc15 },
      { id: 'orange', label: 'Gulf Orange', hex: 0xf97316 }, { id: 'green', label: 'Lime', hex: 0x65a30d }, { id: 'gold', label: 'Gold', hex: 0xb08a3c }
    ]
  },
  stripeForm: {
    title: 'Stripe pattern', group: 'Paint', options: [
      { id: 'twin', label: 'Twin' }, { id: 'single', label: 'Wide Centre' }, { id: 'offset', label: 'Offset' }, { id: 'sides', label: 'Along The Doors' },
      { id: 'twotone', label: 'Two-Tone' }
    ]
  },
  spoiler: {
    title: 'Rear wing', group: 'Body', options: [
      FACTORY, { id: 'lip', label: 'Carbon Lip' }, { id: 'duck', label: 'Ducktail' }, { id: 'street', label: 'Street Wing' }, { id: 'gt', label: 'GT Carbon Wing' },
      { id: 'swan', label: 'Swan Neck' }
    ]
  },
  trim: {
    title: 'Chrome trim', group: 'Body', options: [FACTORY, { id: 'black', label: 'Blacked Out', hex: 0x101216 }]
  },
  mirrors: {
    title: 'Door mirrors', group: 'Body', carsOnly: true, options: [
      FACTORY, { id: 'paint', label: 'Body Colour' }, { id: 'black', label: 'Gloss Black', hex: 0x101216 }, { id: 'carbon', label: 'Carbon', hex: 0x24272b }
    ]
  },
  ride: {
    title: 'Ride height', group: 'Body', carsOnly: true, options: [
      FACTORY, { id: 'low', label: 'Lowered' }, { id: 'slammed', label: 'Slammed' }, { id: 'high', label: 'Raised' }
    ]
  },
  tint: {
    title: 'Window tint', group: 'Body', options: [
      { id: 'light', label: 'Factory Glass', hex: 0x1e293b }, { id: 'smoke', label: 'Dark Smoke', hex: 0x090d14 }, { id: 'limo', label: 'Limo Black', hex: 0x04060a },
      { id: 'cobalt', label: 'Cobalt Tint', hex: 0x0f2547 }, { id: 'bronze', label: 'Bronze Tint', hex: 0x3a2412 }, { id: 'emerald', label: 'Green Tint', hex: 0x0f3324 },
      { id: 'clear', label: 'Clear', hex: 0x9db0b5 }
    ]
  },
  plate: {
    title: 'Plate style', group: 'Number plates', carsOnly: true, options: [
      { id: 'stock', label: 'Turkey' }, { id: 'germany', label: 'Germany' }, { id: 'britain', label: 'Britain' }, { id: 'italy', label: 'Italy' },
      { id: 'usa', label: 'USA' }, { id: 'japan', label: 'Japan' }, { id: 'classic', label: 'Classic Black' }, { id: 'gold', label: 'Black And Gold' },
      { id: 'neon', label: 'Neon' }, { id: 'none', label: 'No Plates' }
    ]
  },
  wheels: {
    title: 'Wheel design', group: 'Wheels', carsOnly: true, options: [
      FACTORY, { id: 'five', label: 'Five-Spoke' }, { id: 'twin5', label: 'Double-Spoke' }, { id: 'split', label: 'Split-Spoke' }, { id: 'ten', label: 'Ten-Spoke' },
      { id: 'mesh', label: 'Mesh' }, { id: 'turbine', label: 'Turbine' }, { id: 'dish', label: 'Deep Dish' }, { id: 'aero', label: 'Aero Disc' }
    ]
  },
  rim: {
    title: 'Wheel colour', group: 'Wheels', options: [
      { id: 'silver', label: 'Alloy Silver', hex: 0xd0d7e2 }, { id: 'black', label: 'Gloss Black', hex: 0x161920 }, { id: 'bronze', label: 'Satin Bronze', hex: 0xa17449 },
      { id: 'gunmetal', label: 'Gunmetal', hex: 0x475569 }, { id: 'white', label: 'Rally White', hex: 0xf1f5f9 }, { id: 'gold', label: 'Gold', hex: 0xc9a227 },
      { id: 'chrome', label: 'Chrome', hex: 0xffffff }, { id: 'red', label: 'Red', hex: 0xb01c1c }, { id: 'blue', label: 'Blue', hex: 0x1d4fd0 },
      { id: 'body', label: 'Body Colour' }
    ]
  },
  rimSize: {
    title: 'Wheel size', group: 'Wheels', carsOnly: true, options: [FACTORY, { id: 'small', label: 'Smaller' }, { id: 'big', label: 'Plus One' }, { id: 'huge', label: 'Plus Two' }]
  },
  caliper: {
    title: 'Brake calipers', group: 'Wheels', carsOnly: true, options: [
      FACTORY, { id: 'red', label: 'Red', hex: 0xc01818 }, { id: 'yellow', label: 'Yellow', hex: 0xe2b714 }, { id: 'blue', label: 'Blue', hex: 0x1c50c8 },
      { id: 'green', label: 'Acid Green', hex: 0x8fd014 }, { id: 'orange', label: 'Orange', hex: 0xe2570c }, { id: 'gold', label: 'Gold', hex: 0xb58a2a },
      { id: 'white', label: 'White', hex: 0xe8ecf0 }, { id: 'black', label: 'Black', hex: 0x15171a }
    ]
  },
  headlights: {
    title: 'Headlight colour', group: 'Lights', options: [
      FACTORY, { id: 'ice', label: 'Ice Blue', hex: 0x9cc4ff }, { id: 'yellow', label: 'Rally Yellow', hex: 0xffd23c }, { id: 'warm', label: 'Halogen', hex: 0xffc98a },
      { id: 'violet', label: 'Violet', hex: 0xb48cff }
    ]
  },
  taillights: {
    title: 'Tail lamps', group: 'Lights', options: [FACTORY, { id: 'smoke', label: 'Smoked' }, { id: 'clear', label: 'Clear' }]
  },
  underglow: {
    title: 'Underglow', group: 'Lights', options: [
      { id: 'none', label: 'Off', hex: null }, { id: 'cyan', label: 'Electric Cyan', hex: 0x22d3ee }, { id: 'red', label: 'Crimson', hex: 0xef4444 },
      { id: 'green', label: 'Toxic Green', hex: 0x22c55e }, { id: 'violet', label: 'Neon Violet', hex: 0xa855f7 }, { id: 'amber', label: 'Gold Amber', hex: 0xf59e0b },
      { id: 'blue', label: 'Deep Blue', hex: 0x2050ff }, { id: 'pink', label: 'Hot Pink', hex: 0xff3aa0 }, { id: 'white', label: 'White', hex: 0xe8f0ff }
    ]
  },
  seats: {
    title: 'Seats', group: 'Cabin', options: [
      FACTORY, { id: 'black', label: 'Black', hex: 0x1a1b1e }, { id: 'red', label: 'Red', hex: 0x7a1414 }, { id: 'tan', label: 'Cognac', hex: 0x8a5228 },
      { id: 'cream', label: 'Cream', hex: 0xc9c2b2 }, { id: 'blue', label: 'Navy', hex: 0x1b2f58 }, { id: 'orange', label: 'Orange', hex: 0xb4500f },
      { id: 'green', label: 'Forest', hex: 0x1f3d2c }
    ]
  },
  ambient: {
    title: 'Cabin light', group: 'Cabin', options: [
      { id: 'auto', label: 'Follows The Road' }, { id: 'blue', label: 'Blue', hex: 0x2a7dff }, { id: 'red', label: 'Red', hex: 0xff2a22 },
      { id: 'orange', label: 'Orange', hex: 0xff7a1a }, { id: 'green', label: 'Green', hex: 0x2aff7a }, { id: 'violet', label: 'Violet', hex: 0x9a4dff },
      { id: 'pink', label: 'Pink', hex: 0xff4db0 }, { id: 'white', label: 'White', hex: 0xdfe8ff }, { id: 'off', label: 'Off', hex: 0x000000 }
    ]
  },
  horn: {
    title: 'Horn', group: 'Cabin', options: [
      FACTORY, { id: 'deep', label: 'Limousine' }, { id: 'sport', label: 'Sport' }, { id: 'compact', label: 'Little Car' }, { id: 'airhorn', label: 'Lorry' }
    ]
  }
} as const satisfies Record<string, StyleRow>;

export type StyleField = keyof typeof STYLING;
/** What was chosen for each: the id of one of its options. */
export type CustomStyle = Record<StyleField, string> & {
  /** What the number plates say; empty for the car's own number. */
  plateText: string;
};

export const PLATE_LENGTH = 10;
/** Leaves what fits on a number plate. */
export const cleanPlate = (text: string) =>
  text.toLocaleUpperCase('tr').replace(/[^0-9A-ZÇĞİÖŞÜ \-]/g, '').replace(/ {2,}/g, ' ').trimStart().slice(0, PLATE_LENGTH);

export const STYLE_FIELDS = Object.keys(STYLING) as StyleField[];
export const STYLE_GROUPS = ['Paint', 'Body', 'Number plates', 'Wheels', 'Lights', 'Cabin'] as const;
export const styleRow = (field: StyleField): StyleRow => STYLING[field];

/** The colour of an option, or null for those without. */
export function styleHex(field: StyleField, id: string): number | null {
  return styleRow(field).options.find((option) => option.id === id)?.hex ?? null;
}

export function makeDefaultCustom(): CustomStyle {
  return { ...Object.fromEntries(STYLE_FIELDS.map((field) => [field, styleRow(field).options[0].id])), plateText: '' } as CustomStyle;
}
