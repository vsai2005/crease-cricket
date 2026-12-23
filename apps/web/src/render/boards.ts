import * as THREE from 'three';

/**
 * The boundary boards. The stadium file carries sixteen designs in as many bright colours, lettered in coarse LED dots that
 * broke up into speckles at the far side of the ground. These replace them on the same sheet: clean lettering on the strong,
 * plain colours of a televised ground. Drawn once while the game loads; nothing to download.
 */
type Board = readonly [text: string, ground: string, ink: string, rule: string];
const BLUE = '#1233c4', INK = '#0a0f26', WHITE = '#f1f3f6', RED = '#cf1424', GREEN = '#0a8a3e', YELLOW = '#ffcc14', PURPLE = '#6320b4';
/** In the order of the sheet: two to a row, eight rows. The stadium puts board (7 × bay) mod 16 on each bay. */
export const BOARDS: readonly Board[] = [
  ['CREASE', BLUE, WHITE, YELLOW], ['HORIZON OVAL', WHITE, BLUE, BLUE],
  ['CREASE', RED, WHITE, WHITE], ['THE BOUNDARY CLUB', INK, YELLOW, YELLOW],
  ['PLAY FAIR', GREEN, WHITE, WHITE], ['HORIZON OVAL', BLUE, WHITE, YELLOW],
  ['CRICKET LIVE', PURPLE, WHITE, WHITE], ['FOLLOW THE BALL', YELLOW, INK, INK],
  ['CREASE', WHITE, RED, RED], ['HORIZON OVAL', INK, WHITE, YELLOW],
  ['THE BOUNDARY CLUB', BLUE, WHITE, YELLOW], ['PLAY FAIR', GREEN, WHITE, WHITE],
  ['HORIZON OVAL', RED, WHITE, WHITE], ['CRICKET LIVE', PURPLE, WHITE, WHITE],
  ['CREASE', INK, WHITE, YELLOW], ['CREASE', GREEN, WHITE, WHITE],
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
