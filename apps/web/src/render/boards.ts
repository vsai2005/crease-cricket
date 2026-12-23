import * as THREE from 'three';

/**
 * The boundary boards. The stadium file carries sixteen designs in as many bright colours, lettered in coarse LED dots that
 * broke up into speckles at the far side of the ground. These replace them on the same sheet: printed lettering, in the few
 * deep colours a real ground's sponsors would share. Drawn once while the game loads; nothing to download.
 */
type Board = readonly [text: string, ground: string, ink: string, rule: string];
const NAVY = '#0f1c33', COAL = '#15181d', BONE = '#d9d5c9', WINE = '#541a20', PINE = '#15332a', BRASS = '#c5a468';
/** In the order of the sheet: two to a row, eight rows. The stadium puts board (7 × bay) mod 16 on each bay. */
export const BOARDS: readonly Board[] = [
  ['CREASE', NAVY, BONE, BRASS], ['HORIZON OVAL', BONE, NAVY, BRASS],
  ['CREASE', WINE, BONE, BONE], ['THE BOUNDARY CLUB', COAL, BONE, BRASS],
  ['PLAY FAIR', PINE, BONE, BRASS], ['HORIZON OVAL', NAVY, BONE, BRASS],
  ['CRICKET LIVE', COAL, BONE, BONE], ['FOLLOW THE BALL', BONE, COAL, WINE],
  ['CREASE', BONE, WINE, WINE], ['HORIZON OVAL', COAL, BRASS, BRASS],
  ['THE BOUNDARY CLUB', NAVY, BONE, BRASS], ['PLAY FAIR', COAL, BONE, BRASS],
  ['HORIZON OVAL', WINE, BONE, BRASS], ['CRICKET LIVE', NAVY, BONE, BONE],
  ['CREASE', COAL, BONE, BRASS], ['CREASE', PINE, BONE, BRASS],
];
const WIDE = 1024, HIGH = 512, ROWS = 8;

function paint(c: CanvasRenderingContext2D) {
  const w = WIDE / 2, h = HIGH / ROWS;
  BOARDS.forEach(([text, ground, ink, rule], i) => {
    const x = (i % 2) * w, y = Math.floor(i / 2) * h;
    c.save();
    c.beginPath(); c.rect(x, y, w, h); c.clip();
    c.fillStyle = ground; c.fillRect(x, y, w, h);
    c.fillStyle = rule; c.fillRect(x, y + h - 5, w, 5);
    c.fillStyle = ink; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '700 46px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
    (c as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '5px'; // ignored where it is not known
    c.fillText(text, x + w / 2 + 2, y + h / 2 - 1, w - 48);
    c.restore();
  });
}

/** The sheet, laid out as the stadium's own (first row at the top, as glTF counts). */
export function boardSheet(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = WIDE; canvas.height = HIGH;
  const c = canvas.getContext('2d')!, sheet = new THREE.CanvasTexture(canvas);
  sheet.flipY = false;
  sheet.colorSpace = THREE.SRGBColorSpace;
  sheet.anisotropy = 8;
  sheet.name = 'BoundaryBoards';
  paint(c);
  // The lettering arrives with the page's fonts, sometimes after the stadium.
  void document.fonts?.load('700 46px "Barlow Condensed"').then(() => { paint(c); sheet.needsUpdate = true; }).catch(() => { /* The narrow stand-in stays. */ });
  return sheet;
}
