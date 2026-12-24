import * as THREE from 'three';
import type { RibbonWord } from './ribbon';

/**
 * The boundary boards: one wall of light right round the ground, as at a televised match. The stadium file carries sixteen boards in as
 * many bright colours, side by side like building blocks. Here one name at a time runs round the whole ground, white and one colour on a
 * dark field; between two balls the next one comes, and a four, a six and a wicket take the wall over. All names and marks are invented.
 * Drawn into one sheet that the stadium already maps on its boards; nothing to download.
 */
type Pen = CanvasRenderingContext2D;
interface Brand { /** What it is called, and what is written in between. */ name: string; line: string; /** The field, from top to bottom; the colour of the mark and of the rule under it. */ field: readonly [string, string]; hue: string; ink: string; slant?: boolean; mark(c: Pen, s: number): void }

/** The marks: drawn round (0, 0), `s` high. */
const bars = (c: Pen, s: number) => { for (let k = 0; k < 3; k++) { const h = s * (.45 + .27 * k), x = (k - 1.35) * s * .42; c.beginPath(); c.moveTo(x, s / 2); c.lineTo(x + s * .24, s / 2); c.lineTo(x + s * .24 + h * .36, s / 2 - h); c.lineTo(x + h * .36, s / 2 - h); c.fill(); } };
const sunrise = (c: Pen, s: number) => { c.beginPath(); c.arc(0, s * .12, s * .48, Math.PI, 0); c.fill(); for (let k = 0; k < 3; k++) c.fillRect(-s * (.48 - .07 * k), s * (.2 + .12 * k), s * (.96 - .14 * k), s * .055); };
const shield = (c: Pen, s: number) => { c.beginPath(); c.moveTo(0, -s / 2); c.lineTo(s * .42, -s * .34); c.quadraticCurveTo(s * .42, s * .26, 0, s / 2); c.quadraticCurveTo(-s * .42, s * .26, -s * .42, -s * .34); c.fill(); };
const ropes = (c: Pen, s: number) => { c.lineWidth = s * .13; for (const x of [-.2, .2]) { c.beginPath(); c.arc(x * s, 0, s * .32, 0, Math.PI * 2); c.stroke(); } };
const ball = (c: Pen, s: number) => { c.beginPath(); c.arc(0, 0, s * .46, 0, Math.PI * 2); c.fill(); c.save(); c.globalCompositeOperation = 'destination-out'; c.lineWidth = s * .07; for (const x of [-1, 1]) { c.beginPath(); c.arc(x * s * .66, 0, s * .5, x < 0 ? -.8 : Math.PI - .8, x < 0 ? .8 : Math.PI + .8); c.stroke(); } c.restore(); };
const play = (c: Pen, s: number) => { c.beginPath(); c.moveTo(-s * .3, -s * .44); c.lineTo(s * .46, 0); c.lineTo(-s * .3, s * .44); c.fill(); };

export const BRANDS: readonly Brand[] = [
  { name: 'KESTRO', line: 'MADE TO RUN', field: ['#0b1410', '#040806'], hue: '#8fd62a', ink: '#f4f7f2', slant: true, mark: bars },
  { name: 'HORIZON', line: 'SEE FURTHER', field: ['#0b1d4a', '#050d26'], hue: '#f0902c', ink: '#f2f5fb', mark: sunrise },
  { name: 'CREASE', line: 'YOUR MOMENT.', field: ['#11309a', '#0a1c5e'], hue: '#f5c02e', ink: '#f6f8ff', slant: true, mark: ball },
  { name: 'PLAYFAIR', line: 'COVERED FOR LIFE', field: ['#07333a', '#031a1f'], hue: '#38c6b4', ink: '#f1f8f7', mark: shield },
  { name: 'BOUNDARY CLUB', line: 'SINCE THE FIRST OVER', field: ['#17130c', '#0a0805'], hue: '#d2a24a', ink: '#ecd9ae', mark: ropes },
  { name: 'CRICKET LIVE', line: 'EVERY BALL', field: ['#7c0d1a', '#40060e'], hue: '#ffffff', ink: '#ffffff', slant: true, mark: play },
];
const MOMENTS: Record<Exclude<RibbonWord, ''>, { word: string; field: readonly [string, string]; ink: string; hue: string }> = {
  FOUR: { word: 'FOUR', field: ['#1646e0', '#0b2a9c'], ink: '#ffffff', hue: '#2f63ff' }, SIX: { word: 'SIX', field: ['#ffc21e', '#f09a08'], ink: '#101a44', hue: '#ffd75e' }, OUT: { word: 'WICKET', field: ['#a30f1d', '#4b060d'], ink: '#ffffff', hue: '#d61c2e' },
};
/** What is on the wall: a brand by its number, or a moment. */
export type OnWall = number | Exclude<RibbonWord, ''>;

/** The sheet as the stadium's own: sixteen boards, two to a row; bay `i` of the ring shows board (7 i) mod 16. So even and odd boards take turns
 * round the ground: a name, then what goes with it. A board is 6.7 m by 0.96 m, its picture eight times as long as high: drawn a little wider. */
const WIDE = 1024, HIGH = 512, ROWS = 8, STRETCH = 1.14;
const FACE = (weight: number, px: number, slant = false) => `${slant ? 'italic ' : ''}${weight} ${px}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;

function board(c: Pen, on: OnWall, odd: boolean, w: number, h: number) {
  const look = typeof on === 'number' ? BRANDS[on % BRANDS.length] : MOMENTS[on], field = c.createLinearGradient(0, 0, 0, h);
  field.addColorStop(0, look.field[0]); field.addColorStop(1, look.field[1]);
  c.fillStyle = field; c.fillRect(0, 0, w, h);
  c.textBaseline = 'middle';
  const spaced = c as Pen & { letterSpacing?: string }, long = w / STRETCH;
  c.save(); c.scale(STRETCH, 1);
  if ('word' in look) {
    // Twice to a board, over slanted bands.
    c.fillStyle = look.hue; c.globalAlpha = .5;
    for (let k = -1; k < 13; k++) { const x = (k / 12) * long; c.beginPath(); c.moveTo(x, h); c.lineTo(x + 20, h); c.lineTo(x + 46, 0); c.lineTo(x + 26, 0); c.fill(); }
    c.globalAlpha = 1; c.fillStyle = look.ink; c.textAlign = 'center'; c.font = FACE(800, 60, true); spaced.letterSpacing = '4px';
    for (let k = 0; k < 2; k++) c.fillText(look.word, (k + .5) * long / 2, h / 2 + 2, long / 2.2);
  } else {
    const s = h * .56;
    if (odd) {
      c.fillStyle = look.hue; c.textAlign = 'center'; c.font = FACE(600, 34, look.slant); spaced.letterSpacing = '4px';
      c.fillText(look.line, long / 2, h / 2 + 1, long * .8);
      c.globalAlpha = .55; c.fillRect(long * .03, h / 2 - 1, long * .06, 3); c.fillRect(long * .91, h / 2 - 1, long * .06, 3); c.globalAlpha = 1;
    } else {
      c.font = FACE(800, 54, look.slant); spaced.letterSpacing = '3px'; c.textAlign = 'left';
      const text = Math.min(long * .72, c.measureText(look.name).width), all = text + s * 1.7, x = (long - all) / 2;
      c.save(); c.translate(x + s * .6, h / 2); c.fillStyle = c.strokeStyle = look.hue; look.mark(c, s); c.restore();
      c.fillStyle = look.ink; c.fillText(look.name, x + s * 1.7, h / 2 + 2, text);
    }
  }
  c.restore();
  c.fillStyle = look.hue; c.fillRect(0, h - 4, w, 4);
}

/** Fills the sheet. */
export function paintWall(c: Pen, on: OnWall): void {
  const w = WIDE / 2, h = HIGH / ROWS, cell = document.createElement('canvas'), pen = (cell.width = w, cell.height = h, cell.getContext('2d')!);
  for (const odd of [false, true]) { pen.clearRect(0, 0, w, h); board(pen, on, odd, w, h); for (let i = odd ? 1 : 0; i < 16; i += 2) c.drawImage(cell, (i % 2) * w, Math.floor(i / 2) * h); }
}

/** The light a board throws on the grass at night: its field, and a share of what is written on it. */
export function wallLight(on: OnWall, odd = false): THREE.Color {
  const look = typeof on === 'number' ? BRANDS[on % BRANDS.length] : MOMENTS[on], field = new THREE.Color(look.field[0]).lerp(new THREE.Color(look.field[1]), .5);
  return field.lerp(new THREE.Color('word' in look ? look.ink : odd ? look.hue : look.ink), 'word' in look ? .2 : odd ? .1 : .16);
}

/** Seconds a name stays. */
export const NAME_SECONDS = 16;
export class LedWall {
  readonly sheet: THREE.CanvasTexture;
  on: OnWall = 0;
  private readonly pen: Pen;
  private clock = 0;
  private name = 0;
  private word: RibbonWord = '';
  /** Called when the wall shows something else (the glow on the grass follows). */
  changed?: () => void;
  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = WIDE; canvas.height = HIGH;
    this.pen = canvas.getContext('2d')!; this.sheet = new THREE.CanvasTexture(canvas);
    this.sheet.flipY = false; this.sheet.colorSpace = THREE.SRGBColorSpace; this.sheet.anisotropy = 8; this.sheet.name = 'BoundaryBoards';
    paintWall(this.pen, this.on);
    // The lettering arrives with the page's fonts, sometimes after the stadium.
    void document.fonts?.load('800 54px "Barlow Condensed"').then(() => { paintWall(this.pen, this.on); this.sheet.needsUpdate = true; }).catch(() => { /* The narrow stand-in stays. */ });
  }
  /** `word`: the moment the ground is showing. `calm`: no ball is on its way, so a new picture for the graphics card disturbs nobody. */
  step(dt: number, word: RibbonWord, calm: boolean): void {
    this.clock += dt;
    if (word !== this.word) { if (word === '' && !calm) return; this.word = word; this.show(word === '' ? this.name : word); return; }
    if (word === '' && calm && this.clock > NAME_SECONDS) { this.name = (this.name + 1) % BRANDS.length; this.show(this.name); }
  }
  private show(on: OnWall) { this.on = on; this.clock = 0; paintWall(this.pen, on); this.sheet.needsUpdate = true; this.changed?.(); }
}
