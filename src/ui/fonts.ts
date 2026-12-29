import condensed500 from '@fontsource/barlow-condensed/files/barlow-condensed-latin-500-normal.woff2';
import condensed600 from '@fontsource/barlow-condensed/files/barlow-condensed-latin-600-normal.woff2';
import condensed700 from '@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff2';
import barlow400 from '@fontsource/barlow/files/barlow-latin-400-normal.woff2';
import barlow500 from '@fontsource/barlow/files/barlow-latin-500-normal.woff2';
import barlow600 from '@fontsource/barlow/files/barlow-latin-600-normal.woff2';
import overpass600 from '@fontsource/overpass/files/overpass-latin-600-normal.woff2';
import overpass700 from '@fontsource/overpass/files/overpass-latin-700-normal.woff2';
import overpass800 from '@fontsource/overpass/files/overpass-latin-800-normal.woff2';

const FACES: [string, string, string][] = [
  ['Barlow', '400', barlow400], ['Barlow', '500', barlow500], ['Barlow', '600', barlow600],
  ['Barlow Condensed', '500', condensed500], ['Barlow Condensed', '600', condensed600], ['Barlow Condensed', '700', condensed700],
  ['Overpass', '600', overpass600], ['Overpass', '700', overpass700], ['Overpass', '800', overpass800]
];

/** Loads the typefaces for the screens, the road signs and the lettering on cars. They are part of the program itself. */
export async function loadFonts() {
  await Promise.all(FACES.map(async ([family, weight, url]) => {
    const face = new FontFace(family, `url(${url})`, { weight });
    document.fonts.add(await face.load());
  }));
}
