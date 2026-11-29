'use strict';

/*
 * Text engine shared with ../thumbnail: fonts, drawn text backgrounds, glyph
 * rendering and the property-panel field builder. Copied from thumbnail/app.js;
 * app.js provides requestRender(), renderLayerList() and defaultFor().
 */

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const uid = () => Math.random().toString(36).slice(2, 10);
const newSeed = () => (Math.random() * 2 ** 31) | 0;

function rng(seed) {
    let a = (seed >>> 0) || 1;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgba(hex, a) {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function canvasOf(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
}

function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    addRoundRect(ctx, x, y, w, h, r);
}

function addRoundRect(ctx, x, y, w, h, r) {
    const radius = clamp(r || 0, 0, Math.min(Math.abs(w), Math.abs(h)) / 2);

    if (ctx.roundRect) {
        ctx.roundRect(x, y, w, h, radius);
    } else {
        ctx.rect(x, y, w, h);
    }
}

/* ---------------------------------------------------------------- catalogue */


// System fonts (Helvetica, Futura) fall back to look-alikes with Cyrillic where they're missing.
const FONTS = [
    { id: 'helvetica', name: 'Helvetica Bold', family: 'Helvetica Neue', stack: '"Helvetica Neue", Helvetica, Arimo, Arial, sans-serif', weight: 700, load: 'Arimo' },
    { id: 'helveticareg', name: 'Helvetica', family: 'Helvetica Neue', stack: '"Helvetica Neue", Helvetica, Arimo, Arial, sans-serif', weight: 400, load: 'Arimo' },
    { id: 'futura', name: 'Futura Bold', family: 'Futura', stack: 'Futura, Jost, "Century Gothic", sans-serif', weight: 700, load: 'Jost' },
    { id: 'futuramed', name: 'Futura Medium', family: 'Futura', stack: 'Futura, Jost, "Century Gothic", sans-serif', weight: 500, load: 'Jost' },
    { id: 'unbounded', name: 'Unbounded', family: 'Unbounded', weight: 900 },
    { id: 'montserrat', name: 'Montserrat Black', family: 'Montserrat', weight: 900 },
    { id: 'rubik', name: 'Rubik Black', family: 'Rubik', weight: 900 },
    { id: 'inter', name: 'Inter Black', family: 'Inter', weight: 900 },
    { id: 'russo', name: 'Russo One', family: 'Russo One', weight: 400 },
    { id: 'oswald', name: 'Oswald', family: 'Oswald', weight: 700 },
    { id: 'dela', name: 'Dela Gothic', family: 'Dela Gothic One', weight: 400 },
    { id: 'rubikmono', name: 'Rubik Mono', family: 'Rubik Mono One', weight: 400 },
    { id: 'seymour', name: 'Seymour', family: 'Seymour One', weight: 400 },
    { id: 'train', name: 'Train One', family: 'Train One', weight: 400 },
    { id: 'playfair', name: 'Playfair Black', family: 'Playfair Display', weight: 900 },
    { id: 'yeseva', name: 'Yeseva', family: 'Yeseva One', weight: 400 },
    { id: 'kelly', name: 'Kelly Slab', family: 'Kelly Slab', weight: 400 },
    { id: 'lobster', name: 'Lobster', family: 'Lobster', weight: 400 },
    { id: 'pacifico', name: 'Pacifico', family: 'Pacifico', weight: 400 },
    { id: 'caveat', name: 'Caveat', family: 'Caveat', weight: 700 },
    { id: 'marck', name: 'Marck Script', family: 'Marck Script', weight: 400 },
    { id: 'badscript', name: 'Bad Script', family: 'Bad Script', weight: 400 },
    { id: 'neucha', name: 'Neucha', family: 'Neucha', weight: 400 },
    { id: 'amatic', name: 'Amatic SC', family: 'Amatic SC', weight: 700 },
    { id: 'comfortaa', name: 'Comfortaa', family: 'Comfortaa', weight: 700 },
    { id: 'mono', name: 'JetBrains Mono', family: 'JetBrains Mono', weight: 800 },
    { id: 'ptmono', name: 'PT Mono', family: 'PT Mono', weight: 400 },
    { id: 'pixel', name: 'Pixel', family: 'Press Start 2P', weight: 400 }
];
const FONT_BY_ID = Object.fromEntries(FONTS.map(f => [f.id, f]));

const SWATCHES = ['#f5a500', '#ffffff', '#111111', '#f4efe6', '#ffd400', '#ff7a00', '#ff3b30', '#ff4fa3', '#8b5cf6', '#2f7bff', '#00c2d1', '#39ff88', '#f2a03d'];

const TEXT_BGS = [
    ['none', 'None'], ['box', 'Box'], ['pill', 'Pill'], ['brush', 'Brush'], ['marker', 'Marker'],
    ['tape', 'Tape'], ['paper', 'Torn paper'], ['sticker', 'Sticker'], ['brutal', 'Hard shadow'],
    ['label', 'Label tape'], ['film', 'Film strip'], ['stamp', 'Stamp'], ['bubble', 'Speech bubble'], ['burst', 'Burst'],
    ['halftone', 'Halftone'], ['ticket', 'Ticket'], ['speed', 'Speed'], ['chamfer', 'Tech plate'], ['slide', 'Slide mount'], ['glass', 'Glass'],
    ['washi', 'Washi tape'], ['spray', 'Spray paint'], ['split', 'Two-part'], ['hud', 'Viewfinder'], ['ribbon', 'Ribbon'], ['chalk', 'Chalk'],
    ['watercolor', 'Watercolour'], ['roller', 'Paint roller'], ['paperstrip', 'Paper strip'], ['chalksmear', 'Pastel smear'],
    ['gradient', 'Gradient'], ['outline', 'Outline']
];
// Colours that suit a background style, applied when you pick it.
const BG_COLOURS = {
    brush: { bgColor: '#f5a500', color: '#111111' },
    marker: { bgColor: '#f5a500', color: '#111111' },
    tape: { bgColor: '#eadcae', color: '#2a2622' },
    paper: { bgColor: '#f4efe6', color: '#111111' },
    label: { bgColor: '#151515', color: '#ffffff' },
    film: { bgColor: '#141110', color: '#f2a03d' },
    stamp: { bgColor: '#e8473a', color: '#e8473a' },
    bubble: { bgColor: '#ffffff', bgColor2: '#111111', color: '#111111' },
    burst: { bgColor: '#f5a500', bgColor2: '#111111', color: '#111111' },
    halftone: { bgColor: '#ff3b30', color: '#ffffff' },
    ticket: { bgColor: '#f5a500', bgColor2: '#111111', color: '#111111' },
    speed: { bgColor: '#f5a500', color: '#111111' },
    chamfer: { bgColor: '#141414', color: '#f5a500' },
    slide: { bgColor: '#f4efe6', bgColor2: '#1d1a17', color: '#f4efe6' },
    glass: { bgColor: '#ffffff', color: '#ffffff' },
    washi: { bgColor: '#f6b8c6', bgColor2: '#ffffff', color: '#3a2a2a' },
    spray: { bgColor: '#ff3b30', color: '#ffffff' },
    split: { bgColor: '#141414', bgColor2: '#f5a500', color: '#ffffff' },
    hud: { bgColor: '#000000', bgColor2: '#ffffff', color: '#ffffff' },
    ribbon: { bgColor: '#ff3b30', bgColor2: '#a3241b', color: '#ffffff' },
    chalk: { bgColor: '#f5a500', color: '#111111' },
    watercolor: { bgColor: '#f5a500', color: '#111111' },
    roller: { bgColor: '#ff3b30', color: '#ffffff' },
    paperstrip: { bgColor: '#f4efe6', color: '#111111' },
    chalksmear: { bgColor: '#f5a500', color: '#111111' }
};
const TWO_COLOUR_BGS = ['gradient', 'brutal', 'bubble', 'burst', 'ticket', 'slide', 'washi', 'split', 'hud', 'ribbon'];

const ROUGH_BGS = ['brush', 'marker', 'tape', 'paper', 'stamp', 'spray', 'chalk', 'slide'];
const RADIUS_BGS = ['box', 'gradient', 'outline', 'brutal', 'sticker', 'stamp', 'glass', 'split'];

const TEXT_PRESETS = [
    { name: 'Bold outline', p: { font: 'montserrat', color: '#ffffff', fill: 'solid', stroke: 0.09, strokeColor: '#000000', bg: 'none', shadow: 0.15, shadowOffset: 0.05, shadowColor: '#000000', shadowAlpha: 0.7, distress: 0 } },
    { name: 'School bus brush', p: { font: 'helvetica', color: '#111111', fill: 'solid', stroke: 0, bg: 'brush', bgColor: '#f5a500', shadow: 0, distress: 0 } },
    { name: 'Torn paper', p: { font: 'caveat', color: '#111111', fill: 'solid', stroke: 0, bg: 'paper', bgColor: '#f4efe6', shadow: 0, distress: 0 } },
    { name: 'Masking tape', p: { font: 'marck', color: '#2a2622', fill: 'solid', stroke: 0, bg: 'tape', bgColor: '#eadcae', shadow: 0, distress: 0 } },
    { name: 'Film strip', p: { font: 'mono', color: '#f2a03d', fill: 'solid', stroke: 0, bg: 'film', bgColor: '#141110', shadow: 0, spacing: 0.08, distress: 0 } },
    { name: 'Label maker', p: { font: 'ptmono', color: '#ffffff', fill: 'solid', stroke: 0, bg: 'label', bgColor: '#c8102e', shadow: 0, spacing: 0.1, distress: 0 } },
    { name: 'Neon', p: { font: 'unbounded', color: '#ffffff', fill: 'solid', stroke: 0, bg: 'none', shadow: 0.4, shadowOffset: 0, shadowColor: '#ff2bd6', shadowAlpha: 1, distress: 0 } },
    { name: 'Sticker', p: { font: 'dela', color: '#111111', fill: 'solid', stroke: 0, bg: 'sticker', bgColor: '#f5a500', shadow: 0, distress: 0 } },
    { name: 'Hard shadow', p: { font: 'unbounded', color: '#000000', fill: 'solid', stroke: 0, bg: 'brutal', bgColor: '#f5a500', bgColor2: '#000000', shadow: 0, distress: 0 } },
    { name: 'Stamp', p: { font: 'russo', color: '#e8473a', fill: 'solid', stroke: 0, bg: 'stamp', bgColor: '#e8473a', shadow: 0, distress: 0.35, spacing: 0.06 } },
    { name: 'Marker', p: { font: 'caveat', color: '#111111', fill: 'solid', stroke: 0, bg: 'marker', bgColor: '#f5a500', shadow: 0, distress: 0 } },
    { name: 'Sunset fill', p: { font: 'unbounded', color: '#f5a500', color2: '#ff3b30', fill: 'gradient', stroke: 0.06, strokeColor: '#111111', bg: 'none', shadow: 0.2, shadowOffset: 0.06, shadowColor: '#000000', shadowAlpha: 0.6, distress: 0 } },
    { name: 'Serif', p: { font: 'playfair', color: '#ffffff', fill: 'solid', stroke: 0, bg: 'none', shadow: 0.3, shadowOffset: 0.02, shadowColor: '#000000', shadowAlpha: 0.7, distress: 0 } },
    { name: 'Worn print', p: { font: 'oswald', color: '#f4efe6', fill: 'solid', stroke: 0, bg: 'none', shadow: 0, spacing: 0.04, distress: 0.45 } },
    { name: 'Comic bubble', p: { font: 'neucha', color: '#111111', fill: 'solid', stroke: 0, bg: 'bubble', bgColor: '#ffffff', bgColor2: '#111111', shadow: 0, distress: 0 } },
    { name: 'Burst badge', p: { font: 'dela', color: '#111111', fill: 'solid', stroke: 0, bg: 'burst', bgColor: '#f5a500', bgColor2: '#111111', shadow: 0, distress: 0 } },
    { name: 'Pixel', p: { font: 'pixel', color: '#39ff88', fill: 'solid', stroke: 0, bg: 'box', bgColor: '#000000', radius: 0, shadow: 0, distress: 0 } }
];


let fontsVersion = 0;
const fontsRequested = new Set();

function ensureFont(id) {
    const f = FONT_BY_ID[id] || FONTS[0];

    if (fontsRequested.has(f.id)) {
        return;
    }

    fontsRequested.add(f.id);
    document.fonts.load(fontSpec(f), 'AaЖж').then((faces) => {
        if (!faces.length) {
            // The stylesheet wasn't ready yet: try again on the next draw.
            fontsRequested.delete(f.id);
            return;
        }

        fontsVersion++;
        textCache.clear();
        requestRender();
        renderLayerList();
    }).catch(() => {});
}

// What to ask document.fonts for: the web fallback of a system font, or the font itself.
function fontSpec(f) {
    return `${f.weight} 40px "${f.load || f.family}"`;
}

function fontString(l) {
    const f = FONT_BY_ID[l.font] || FONTS[0];
    return `${f.weight} ${l.size}px ${f.stack || `"${f.family}", sans-serif`}`;
}

const measureCtx = document.createElement('canvas').getContext('2d');

function setSpacing(ctx, px) {
    if ('letterSpacing' in ctx) {
        ctx.letterSpacing = `${px}px`;
    }
}

function textBox(l) {
    ensureFont(l.font);
    measureCtx.font = fontString(l);
    const spacing = l.spacing * l.size;
    setSpacing(measureCtx, spacing);
    const lines = (l.upper ? l.text.toUpperCase() : l.text).split('\n');
    const widths = lines.map(s => Math.max(0, measureCtx.measureText(s).width - (s ? spacing : 0)));
    const capH = measureCtx.measureText('H').actualBoundingBoxAscent || l.size * 0.7;
    const lineH = l.size * l.lineHeight;
    const tw = Math.max(l.size * 0.5, ...widths);
    const th = lineH * lines.length;
    let padX = l.bg === 'none' ? l.stroke * l.size + 4 : l.padX * l.size;
    let padY = l.bg === 'none' ? l.stroke * l.size + 4 : l.padY * l.size;

    if (l.bg === 'film') {
        padY = Math.max(padY, l.size * 0.55);
    }

    if (l.bg === 'brush' || l.bg === 'tape') {
        padX = Math.max(padX, l.size * 0.35);
    }

    // Room for the decorations that sit inside the padding.
    const minPad = { ticket: [0.75, 0], slide: [0.65, 0.5], hud: [0.5, 0.45], split: [0.75, 0], speed: [0.45, 0], watercolor: [0.35, 0.15], roller: [0.35, 0.15], paperstrip: [0.35, 0.15], chalksmear: [0.35, 0.15] }[l.bg];

    if (minPad) {
        padX = Math.max(padX, l.size * minPad[0]);
        padY = Math.max(padY, l.size * minPad[1]);
    }

    if (l.bg === 'burst') {
        padX = Math.max(padX, l.size * 0.75);
        padY = Math.max(padY, l.size * 0.7);
    }

    return { lines, widths, capH, lineH, tw, th, padX, padY, bw: tw + padX * 2, bh: th + padY * 2, spacing };
}

function drawTextBg(ctx, l, box, s) {
    const { bw, bh } = box;
    const c = l.bgColor;
    const R = rng(l.seed);
    const r = l.radius * l.size;

    switch (l.bg) {
        case 'box':
            ctx.fillStyle = c;
            rr(ctx, 0, 0, bw, bh, r);
            ctx.fill();
            break;
        case 'pill':
            ctx.fillStyle = c;
            rr(ctx, 0, 0, bw, bh, bh / 2);
            ctx.fill();
            break;
        case 'gradient': {
            const g = ctx.createLinearGradient(0, 0, bw, bh);
            g.addColorStop(0, c);
            g.addColorStop(1, l.bgColor2);
            ctx.fillStyle = g;
            rr(ctx, 0, 0, bw, bh, r);
            ctx.fill();
            break;
        }
        case 'outline': {
            const lw = Math.max(2, l.size * 0.06);
            ctx.strokeStyle = c;
            ctx.lineWidth = lw;
            rr(ctx, lw / 2, lw / 2, bw - lw, bh - lw, r);
            ctx.stroke();
            break;
        }
        case 'brutal': {
            const o = l.size * 0.09;
            ctx.fillStyle = l.bgColor2;
            rr(ctx, o, o, bw, bh, r);
            ctx.fill();
            ctx.fillStyle = c;
            rr(ctx, 0, 0, bw, bh, r);
            ctx.fill();
            ctx.lineWidth = Math.max(2, l.size * 0.035);
            ctx.strokeStyle = l.bgColor2;
            ctx.stroke();
            break;
        }
        case 'sticker': {
            const e = l.size * 0.08;
            ctx.save();
            ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
            ctx.shadowBlur = l.size * 0.15 * s;
            ctx.shadowOffsetY = l.size * 0.05 * s;
            ctx.fillStyle = '#ffffff';
            rr(ctx, -e, -e, bw + e * 2, bh + e * 2, r + e);
            ctx.fill();
            ctx.restore();
            ctx.fillStyle = c;
            rr(ctx, 0, 0, bw, bh, r);
            ctx.fill();
            break;
        }
        case 'label': {
            const lr = l.size * 0.08;
            ctx.fillStyle = c;
            rr(ctx, 0, 0, bw, bh, lr);
            ctx.fill();
            const g = ctx.createLinearGradient(0, 0, 0, bh);
            g.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
            g.addColorStop(0.45, 'rgba(255, 255, 255, 0.04)');
            g.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
            ctx.fillStyle = g;
            ctx.fill();
            ctx.save();
            ctx.clip();
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
            ctx.lineWidth = 1;

            for (let x = 2; x < bw; x += 3) {
                ctx.beginPath();
                ctx.moveTo(x, 0);
                ctx.lineTo(x, bh);
                ctx.stroke();
            }

            ctx.restore();
            break;
        }
        case 'film':
            drawFilmBg(ctx, l, box);
            break;
        case 'tape':
            drawTapeBg(ctx, l, box, s, R);
            break;
        case 'paper':
            drawPaperBg(ctx, l, box, s, R);
            break;
        case 'brush':
            drawBrushBg(ctx, l, box, s, R);
            break;
        case 'marker':
            drawMarkerBg(ctx, l, box, s, R);
            break;
        case 'bubble': {
            const br = Math.min(bh / 2, l.size * 0.35);
            const tail = l.size * 0.5;
            ctx.beginPath();
            addRoundRect(ctx, 0, 0, bw, bh, br);
            ctx.moveTo(bw * 0.3, bh - 0.5);
            ctx.lineTo(bw * 0.14, bh + tail);
            ctx.lineTo(bw * 0.16, bh - 0.5);
            ctx.closePath();
            ctx.fillStyle = c;
            ctx.lineJoin = 'round';
            ctx.lineWidth = Math.max(2, l.size * 0.05);
            ctx.strokeStyle = l.bgColor2;
            ctx.stroke();
            ctx.fill();
            break;
        }
        case 'burst': {
            const n = 18;
            ctx.beginPath();

            for (let i = 0; i < n * 2; i++) {
                const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
                const k = i % 2 ? 0.8 + R() * 0.04 : 1;
                const x = bw / 2 + Math.cos(a) * (bw / 2) * k;
                const y = bh / 2 + Math.sin(a) * (bh / 2) * k;

                if (i) {
                    ctx.lineTo(x, y);
                } else {
                    ctx.moveTo(x, y);
                }
            }

            ctx.closePath();
            ctx.fillStyle = c;
            ctx.fill();
            ctx.lineJoin = 'round';
            ctx.lineWidth = Math.max(2, l.size * 0.05);
            ctx.strokeStyle = l.bgColor2;
            ctx.stroke();
            break;
        }
        case 'halftone':
        case 'ticket':
        case 'speed':
        case 'chamfer':
        case 'slide':
        case 'glass':
        case 'washi':
        case 'spray':
        case 'split':
        case 'hud':
        case 'ribbon':
        case 'chalk':
            drawExtraBg(ctx, l, box, s, R);
            break;
        case 'watercolor':
        case 'roller':
        case 'paperstrip':
        case 'chalksmear':
            drawTextureBg(ctx, l, box, s);
            break;
        case 'stamp': {
            const lw = l.size * 0.07;
            ctx.strokeStyle = c;
            ctx.lineWidth = lw;
            rr(ctx, lw / 2, lw / 2, bw - lw, bh - lw, r);
            ctx.stroke();
            const inset = lw * 1.9;
            ctx.lineWidth = lw * 0.4;
            rr(ctx, inset, inset, bw - inset * 2, bh - inset * 2, Math.max(0, r - inset));
            ctx.stroke();
            break;
        }
        default:
    }
}

function drawFilmBg(ctx, l, box) {
    const { bw, bh, padY } = box;
    const band = padY;
    const hh = Math.min(band * 0.42, l.size * 0.22);
    const hw = hh * 1.35;
    const pitch = hw * 1.9;
    ctx.beginPath();
    ctx.rect(0, 0, bw, bh);

    for (let x = pitch * 0.4; x + hw < bw; x += pitch) {
        addRoundRect(ctx, x, (band - hh) / 2, hw, hh, hh * 0.25);
        addRoundRect(ctx, x, bh - band + (band - hh) / 2, hw, hh, hh * 0.25);
    }

    ctx.fillStyle = l.bgColor;
    ctx.fill('evenodd');
    // Thin frame lines where the image area starts, like a real strip.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(0, band - 1, bw, 1);
    ctx.fillRect(0, bh - band, bw, 1);
}

/*
 * Textured backgrounds are painted pixel by pixel at the output scale, so
 * they look like real materials (bristles, paper fibres) at any size.
 */

function valueNoise(R, n = 2048) {
    const t = new Float32Array(n);

    for (let i = 0; i < n; i++) {
        t[i] = R();
    }

    return (x) => {
        const i = Math.floor(x);
        const f = x - i;
        const a = t[((i % n) + n) % n];
        const b = t[(((i + 1) % n) + n) % n];
        return a + (b - a) * f * f * (3 - 2 * f);
    };
}

function paintCanvas(wd, hd, paint) {
    const c = canvasOf(wd, hd);
    const x = c.getContext('2d');
    const img = x.createImageData(c.width, c.height);
    paint(img.data, c.width, c.height);
    x.putImageData(img, 0, 0);
    return c;
}

/*
 * One stroke of paint: bristle by bristle, with a rounded or chisel start,
 * ragged top and bottom, and a dry, streaky end.
 *   top/bottom: band of the box the stroke covers (0..1)
 *   dry: how long the dry tail is, in stroke heights
 *   alpha: [min, max] opacity per bristle (a marker is a little see-through)
 */
function strokeCanvas(l, box, s, R, opt) {
    const { bw, bh } = box;
    const ov = l.size * (opt.overhang ?? 0.3);
    // Extra room around the stroke for chisel tips, ragged ends and splatter, so nothing gets cut off.
    const ex = bh * 0.35 + l.size * 0.15;
    const top = bh * opt.top;
    const sh = bh * (opt.bottom - opt.top);
    const ovy = sh * 0.15;
    const wd = Math.ceil((bw + (ov + ex) * 2) * s);
    const hd = Math.ceil((bh + ovy * 2) * s);
    const [cr, cg, cb] = hexToRgb(l.bgColor);
    const nz = valueNoise(R);
    const phase = R() * 10;
    const tilt = (R() - 0.5) * 0.012;
    // Where the letters are (canvas coords, design px): always solid paint there.
    const pad = l.size * 0.08;
    const tx0 = ex + ov + box.padX - pad;
    const tx1 = ex + ov + bw - box.padX + pad;
    const ty0 = ovy + box.padY - pad;
    const ty1 = ovy + bh - box.padY + pad;
    const rowPx = Math.max(1, (sh * s) / 90);
    const streak = l.size * 0.2; // length of dry streaks, in design px
    const rows = Math.ceil((sh * s) / rowPx);
    const total = bw + (ov + ex) * 2;

    const canvas = paintCanvas(wd, hd, (d, cw, chh) => {
        for (let i = 0; i < rows; i++) {
            const yN = (i + 0.5) / rows;
            const e = Math.abs(2 * yN - 1);
            const load = 0.78 + 0.22 * R() - Math.pow(e, 5) * 0.5;
            const shade = opt.flat ? 0.97 + R() * 0.05 : 0.95 + R() * 0.08;
            const alpha = 255 * (opt.alpha[0] + (opt.alpha[1] - opt.alpha[0]) * R());
            const cap = opt.chisel
                ? (yN - 0.5) * sh * 0.45
                : (1 - Math.sqrt(Math.max(0, 1 - (2 * yN - 1) ** 2))) * sh * 0.32;
            const startX = Math.min(ex + ov * 0.35 + cap + R() * l.size * 0.03, tx0 - l.size * 0.05);
            const endX = Math.max(ex + ov + bw + ov * (0.25 + 0.6 * R()) + (opt.chisel ? cap : -Math.pow(e, 3) * sh * 0.8 * R()), tx1 + l.size * 0.1);
            // The dry, streaky part only starts after the last letter.
            const dryStart = Math.max(tx1, endX - sh * (opt.dry[0] + R() * (opt.dry[1] - opt.dry[0])));
            const dry = Math.max(1e-3, endX - dryStart);
            const seed = R() * 1000;
            const y0 = ovy + top + yN * sh;

            for (let xd = Math.max(0, Math.floor(startX * s)); xd < Math.min(cw, endX * s); xd++) {
                const x = xd / s;
                const dryness = Math.min(1, Math.max(0, (x - dryStart) / dry));
                const wet = Math.min(1, Math.max(0, 1 - (x - startX) / (l.size * 0.12)));
                // Long, soft-edged streaks rather than pixel noise.
                const n = nz(seed + x / streak) * 0.6 + nz(seed * 1.7 + x / (streak * 0.25)) * 0.4;
                const edgeBreak = e > 0.8 ? (e - 0.8) * 2.5 : 0;
                const threshold = dryness * 1.1 + (1 - load) * 0.4 + edgeBreak + wet * 0.1 - 0.05;
                const cover = Math.min(1, (n - threshold) / 0.07);

                if (cover <= 0) {
                    continue;
                }

                const wave = Math.sin((x / total) * Math.PI * 1.3 + phase) * sh * 0.015 + (x - total / 2) * tilt;
                const yp = Math.round((y0 + wave) * s - rowPx / 2);
                const tone = shade * (0.97 + 0.06 * nz(seed + x / (l.size * 0.6))) * (1 - dryness * 0.06);
                const a = alpha * cover;

                for (let k = 0; k < Math.ceil(rowPx) + 1; k++) {
                    const yy = yp + k;

                    if (yy < 0 || yy >= chh) {
                        continue;
                    }

                    const o = (yy * cw + xd) * 4;
                    d[o] = cr * tone;
                    d[o + 1] = cg * tone;
                    d[o + 2] = cb * tone;
                    d[o + 3] = Math.max(d[o + 3], a);
                }
            }
        }

        // Fill any gap left under the letters.
        if (opt.coverText) {
            const fa = 255 * opt.alpha[1];

            for (let yy = Math.max(0, Math.floor(ty0 * s)); yy < Math.min(chh, ty1 * s); yy++) {
                for (let xd = Math.max(0, Math.floor(tx0 * s)); xd < Math.min(cw, tx1 * s); xd++) {
                    const o = (yy * cw + xd) * 4;

                    if (d[o + 3] < fa) {
                        const k = d[o + 3] / 255;
                        d[o] = d[o] * k + cr * 0.99 * (1 - k);
                        d[o + 1] = d[o + 1] * k + cg * 0.99 * (1 - k);
                        d[o + 2] = d[o + 2] * k + cb * 0.99 * (1 - k);
                        d[o + 3] = fa;
                    }
                }
            }
        }
    });

    // A few drops flicked off the end of the brush.
    if (opt.splatter) {
        const x = canvas.getContext('2d');
        x.fillStyle = l.bgColor;

        for (let i = 0; i < 7; i++) {
            const px = (ex + ov + bw + ov * (0.2 + R() * 0.9)) * s;
            const py = (ovy + top + sh * (0.1 + R() * 0.8)) * s;
            x.beginPath();
            x.arc(px, py, (0.6 + R() * R() * 2.6) * s * (l.size / 60), 0, Math.PI * 2);
            x.fill();
        }
    }

    return { canvas, ox: -ov - ex, oy: -ovy, w: bw + (ov + ex) * 2, h: bh + ovy * 2 };
}

function drawBrushBg(ctx, l, box, s, R) {
    const t = strokeCanvas(l, box, s, R, { top: 0.02, bottom: 0.98, dry: [0.7, 1.6], alpha: [1, 1], splatter: true, coverText: true });
    ctx.save();
    ctx.filter = 'blur(0.35px)';
    ctx.drawImage(t.canvas, t.ox, t.oy, t.w, t.h);
    ctx.restore();
}

function drawMarkerBg(ctx, l, box, s, R) {
    const t = strokeCanvas(l, box, s, R, { top: 0.34, bottom: 0.97, dry: [0.05, 0.2], alpha: [0.78, 0.9], chisel: true, flat: true, overhang: 0.12 });
    ctx.save();
    ctx.filter = 'blur(0.35px)';
    ctx.drawImage(t.canvas, t.ox, t.oy, t.w, t.h);
    ctx.restore();
}

// Masking tape: crepe paper, a bit see-through, torn into fine fibrous zigzags at the ends.
function drawTapeBg(ctx, l, box, s, R) {
    const { bw, bh } = box;
    const [cr, cg, cb] = hexToRgb(l.bgColor);
    const depth = Math.min(bh * 0.14, l.size * 0.14);
    const teeth = Math.max(4, Math.round(bh / (l.size * 0.11)));
    const nz = valueNoise(R);
    const s1 = R() * 500;
    const s2 = R() * 500;
    const tear = (y, sd) => {
        const p = (y / bh) * teeth;
        const tri = Math.abs((p % 1) * 2 - 1);
        return depth * (0.25 + 0.75 * tri * (0.6 + 0.4 * nz(sd + Math.floor(p) * 3.1))) + (R() - 0.5) * (1.2 / s) * 2;
    };
    const canvas = paintCanvas(bw * s, bh * s, (d, cw, chh) => {
        for (let yd = 0; yd < chh; yd++) {
            const y = yd / s;
            const left = tear(y, s1);
            const right = bw - tear(y, s2);
            const fibre = (nz(s1 + yd / 1.3) - 0.5) * 0.07;

            for (let xd = 0; xd < cw; xd++) {
                const x = xd / s;

                if (x < left || x > right) {
                    continue;
                }

                const edge = Math.min(x - left, right - x) < 1.5 / s;
                const crepe = Math.sin(x * 0.9 + nz(s2 + yd / 6) * 6) * 0.02;
                const tone = 1 + fibre + crepe + (R() - 0.5) * 0.06;
                const o = (yd * cw + xd) * 4;
                d[o] = cr * tone;
                d[o + 1] = cg * tone;
                d[o + 2] = cb * tone;
                d[o + 3] = edge ? 170 : 232;
            }
        }
    });
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
    ctx.shadowBlur = l.size * 0.06 * s;
    ctx.shadowOffsetY = l.size * 0.02 * s;
    ctx.drawImage(canvas, 0, 0, bw, bh);
    ctx.restore();
}

// Torn paper: wavering edges, a white fibrous rim where the paper's core shows, loose fibres.
function drawPaperBg(ctx, l, box, s, R) {
    const { bw, bh } = box;
    const ov = l.size * 0.12;
    const [cr, cg, cb] = hexToRgb(l.bgColor);
    const nz = valueNoise(R);
    const seeds = [R() * 900, R() * 900, R() * 900, R() * 900, R() * 900];
    const amp = l.size * 0.16;
    const edge = (sd, t) => (nz(sd + t / (l.size * 0.7)) * 0.55 + nz(sd * 1.3 + t / (l.size * 0.14)) * 0.3 + nz(sd * 1.9 + t / (l.size * 0.03)) * 0.15) * amp;
    const rimW = l.size * 0.09;
    const canvas = paintCanvas((bw + ov * 2) * s, (bh + ov * 2) * s, (d, cw, chh) => {
        const tops = new Float32Array(cw);
        const bottoms = new Float32Array(cw);

        for (let xd = 0; xd < cw; xd++) {
            const x = xd / s - ov;
            tops[xd] = edge(seeds[0], x);
            bottoms[xd] = bh - edge(seeds[1], x);
        }

        for (let yd = 0; yd < chh; yd++) {
            const y = yd / s - ov;
            const left = edge(seeds[2], y) * 0.6;
            const right = bw - edge(seeds[3], y) * 0.6;

            for (let xd = 0; xd < cw; xd++) {
                const x = xd / s - ov;
                const dTop = y - tops[xd];
                const inside = Math.min(dTop, bottoms[xd] - y, x - left, right - x);
                const o = (yd * cw + xd) * 4;

                if (inside < 0) {
                    // Loose fibres sticking out of the tear.
                    if (inside > -l.size * 0.05 && R() < 0.12 * (1 + inside / (l.size * 0.05))) {
                        d[o] = d[o + 1] = d[o + 2] = 250;
                        d[o + 3] = 150;
                    }

                    continue;
                }

                // The white rim is wider along the top tear, as when paper is ripped towards you.
                const rim = (dTop === inside ? rimW * 1.6 : rimW * 0.6) * (0.4 + nz(seeds[4] + (x + y) / (l.size * 0.05)));

                if (inside < rim) {
                    const t = 248 + (R() - 0.5) * 10;
                    d[o] = t;
                    d[o + 1] = t;
                    d[o + 2] = t - 4;
                    d[o + 3] = inside < 1 / s ? 200 : 255;
                    continue;
                }

                // A thin shadow where the printed surface meets the torn rim.
                const lip = inside < rim + 1.5 / s ? 0.88 : 1;
                const tone = lip * (1 + (R() - 0.5) * 0.05 + (nz(seeds[4] + xd / 9 + yd / 23) - 0.5) * 0.04);
                d[o] = cr * tone;
                d[o + 1] = cg * tone;
                d[o + 2] = cb * tone;
                d[o + 3] = 255;
            }
        }
    });
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.32)';
    ctx.shadowBlur = l.size * 0.12 * s;
    ctx.shadowOffsetY = l.size * 0.04 * s;
    ctx.drawImage(canvas, -ov, -ov, bw + ov * 2, bh + ov * 2);
    ctx.restore();
}

function distressCanvas(ctx, c, amount, seed, s) {
    const R = rng(seed + 99);
    const area = (c.width * c.height) / (s * s);
    const count = Math.round(area * amount * 0.0035);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'destination-out';

    for (let i = 0; i < count; i++) {
        const r = (0.4 + R() * R() * 3) * s;
        ctx.globalAlpha = 0.35 + R() * 0.65;
        ctx.beginPath();
        ctx.arc(R() * c.width, R() * c.height, r, 0, Math.PI * 2);
        ctx.fill();
    }

    for (let i = 0; i < count / 120; i++) {
        const x = R() * c.width;
        const y = R() * c.height;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = (0.6 + R()) * s;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (R() - 0.5) * 120 * s, y + (R() - 0.5) * 30 * s);
        ctx.stroke();
    }

    ctx.restore();
}

/*
 * Painted backgrounds drawn by Gemini (white/grey textures in textures/).
 * The two ends are kept as drawn; the middle is repeated, every other copy
 * mirrored so there are no seams, so nothing gets stretched like rubber.
 * The colour is multiplied in, keeping the texture.
 */
const TEXTURE_BGS = { watercolor: 'tex-watercolor', roller: 'tex-roller', paperstrip: 'tex-paper', chalksmear: 'tex-chalk' };
const textureImages = {};

Object.entries(TEXTURE_BGS).forEach(([key, file]) => {
    const img = new Image();
    img.onload = () => {
        fontsVersion++;
        textCache.clear();

        // Cached images can arrive before app.js has run.
        if (typeof requestRender === 'function') {
            requestRender();
        }
    };
    img.src = `./textures/${file}.webp`;
    textureImages[key] = img;
});

function drawTextureBg(ctx, l, box, s) {
    const img = textureImages[l.bg];
    const { bw, bh } = box;
    const over = l.size * 0.3;
    const tw = bw + over * 2;
    const th = bh * 1.3;
    const x0 = -over;
    const y0 = (bh - th) / 2;

    if (!img || !img.complete || !img.naturalWidth) {
        ctx.fillStyle = rgba(l.bgColor, 0.8);
        ctx.fillRect(0, 0, bw, bh);
        return;
    }

    const k = th / img.naturalHeight;
    let cap = img.naturalWidth * 0.22;
    const midSrc = img.naturalWidth - cap * 2;
    let capDst = cap * k;

    // Very short text: shrink the ends so they still fit.
    if (capDst * 2 > tw) {
        capDst = tw / 2;
    }

    const W2 = Math.ceil(tw * s);
    const H2 = Math.ceil(th * s);
    const piece = canvasOf(W2, H2);
    const p = piece.getContext('2d');
    p.scale(s, s);
    // Middle first, reaching a little under the ends; then the ends with their inner edge faded in.
    const blend = capDst * 0.35;
    const midDst = midSrc * k;
    let x = capDst - blend;
    let flip = false;

    while (x < tw - capDst + blend) {
        const w = Math.min(midDst, tw - capDst + blend - x);
        const sw = (w / midDst) * midSrc;
        p.save();

        if (flip) {
            p.translate(x + w, 0);
            p.scale(-1, 1);
            p.drawImage(img, cap + midSrc - sw, 0, sw, img.naturalHeight, 0, 0, w, th);
        } else {
            p.drawImage(img, cap, 0, sw, img.naturalHeight, x, 0, w, th);
        }

        p.restore();
        x += w;
        flip = !flip;
    }

    for (const right of [false, true]) {
        const end = canvasOf(capDst * s, H2);
        const e = end.getContext('2d');
        e.scale(s, s);
        e.drawImage(img, right ? img.naturalWidth - cap : 0, 0, cap, img.naturalHeight, 0, 0, capDst, th);
        e.globalCompositeOperation = 'destination-in';
        const g = e.createLinearGradient(0, 0, capDst, 0);

        if (right) {
            g.addColorStop(0, 'rgba(0,0,0,0)');
            g.addColorStop(0.35, 'rgba(0,0,0,1)');
        } else {
            g.addColorStop(0.65, 'rgba(0,0,0,1)');
            g.addColorStop(1, 'rgba(0,0,0,0)');
        }

        e.fillStyle = g;
        e.fillRect(0, 0, capDst, th);
        // Crossfade: fade the middle out under the end with the same ramp, then add the end on top.
        p.save();
        p.setTransform(1, 0, 0, 1, 0, 0);
        const ex0 = (right ? tw - capDst : 0) * s;
        const ramp = p.createLinearGradient(ex0, 0, ex0 + capDst * s, 0);

        if (right) {
            ramp.addColorStop(0, 'rgba(0,0,0,0)');
            ramp.addColorStop(0.35, 'rgba(0,0,0,1)');
        } else {
            ramp.addColorStop(0.65, 'rgba(0,0,0,1)');
            ramp.addColorStop(1, 'rgba(0,0,0,0)');
        }

        p.globalCompositeOperation = 'destination-out';
        p.fillStyle = ramp;
        p.fillRect(ex0, 0, capDst * s, H2);
        p.globalCompositeOperation = 'lighter';
        p.drawImage(end, ex0, 0);
        p.restore();
    }

    const tinted = canvasOf(W2, H2);
    const t = tinted.getContext('2d');
    t.fillStyle = l.bgColor;
    t.fillRect(0, 0, W2, H2);
    t.globalCompositeOperation = 'multiply';
    t.drawImage(piece, 0, 0);
    t.globalCompositeOperation = 'destination-in';
    t.drawImage(piece, 0, 0);
    ctx.drawImage(tinted, x0, y0, tw, th);
}

/* More text backgrounds (ideas brainstormed with Gemini), all drawn in code. */

function drawExtraBg(ctx, l, box, s, R) {
    const { bw, bh } = box;
    const c = l.bgColor;
    const c2 = l.bgColor2;
    const r = l.radius * l.size;

    switch (l.bg) {
        case 'halftone': {
            // Solid block that breaks up into shrinking dots towards both ends.
            const fade = Math.min(bw * 0.3, l.size * 0.9);
            const step = l.size * 0.1;
            ctx.fillStyle = c;
            ctx.fillRect(fade * 0.5, 0, bw - fade, bh);

            for (const side of [-1, 1]) {
                for (let x = 0; x <= fade * 1.4; x += step) {
                    const t = x / (fade * 1.4);
                    const rad = step * 0.62 * (1 - t);

                    if (rad < 0.4) {
                        continue;
                    }

                    for (let y = step / 2 + (Math.round(x / step) % 2) * step / 2; y < bh; y += step) {
                        const cx = side < 0 ? fade * 0.5 - x : bw - fade * 0.5 + x;
                        ctx.beginPath();
                        ctx.arc(cx, y, rad, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
            }

            break;
        }
        case 'ticket': {
            // Ticket stub: round bites on both sides and dashed tear lines.
            const bite = Math.min(bh * 0.2, l.size * 0.2);
            ctx.fillStyle = c;
            rr(ctx, 0, 0, bw, bh, l.size * 0.08);
            ctx.fill();
            ctx.save();
            ctx.globalCompositeOperation = 'destination-out';

            for (const x of [0, bw]) {
                ctx.beginPath();
                ctx.arc(x, bh / 2, bite, 0, Math.PI * 2);
                ctx.fill();
            }

            ctx.restore();
            ctx.save();
            ctx.strokeStyle = rgba(c2, 0.45);
            ctx.lineWidth = Math.max(1.5, l.size * 0.025);
            ctx.setLineDash([l.size * 0.07, l.size * 0.06]);

            for (const x of [l.size * 0.38, bw - l.size * 0.38]) {
                ctx.beginPath();
                ctx.moveTo(x, l.size * 0.06);
                ctx.lineTo(x, bh - l.size * 0.06);
                ctx.stroke();
            }

            ctx.restore();
            break;
        }
        case 'speed': {
            // Forward-leaning block with motion streaks trailing behind.
            ctx.fillStyle = c;
            ctx.save();
            ctx.translate(bw / 2, bh / 2);
            ctx.transform(1, 0, -0.3, 1, 0, 0);
            ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
            ctx.restore();
            const bars = [[0.2, 0.55, 0.9], [0.45, 0.4, 0.7], [0.68, 0.28, 0.5]];
            bars.forEach(([fy, len, a]) => {
                const y = bh * fy;
                const x1 = -bh * (fy - 0.5) * 0.3 - l.size * 0.08;
                ctx.globalAlpha = a;
                ctx.fillRect(x1 - l.size * len, y, l.size * len, bh * 0.1);
            });
            ctx.globalAlpha = 1;
            break;
        }
        case 'chamfer': {
            // Tech plate: 45° clipped corners and a thin inner line.
            const k = Math.min(bh * 0.32, l.size * 0.3);
            const plate = (inset) => {
                const i = inset;
                const kk = Math.max(0, k - i * 0.6);
                ctx.beginPath();
                ctx.moveTo(i + kk, i);
                ctx.lineTo(bw - i - kk, i);
                ctx.lineTo(bw - i, i + kk);
                ctx.lineTo(bw - i, bh - i - kk);
                ctx.lineTo(bw - i - kk, bh - i);
                ctx.lineTo(i + kk, bh - i);
                ctx.lineTo(i, bh - i - kk);
                ctx.lineTo(i, i + kk);
                ctx.closePath();
            };
            plate(0);
            ctx.fillStyle = c;
            ctx.fill();
            plate(l.size * 0.07);
            ctx.strokeStyle = rgba(l.color, 0.55);
            ctx.lineWidth = Math.max(1, l.size * 0.018);
            ctx.stroke();
            break;
        }
        case 'slide': {
            // 35mm slide mount: thick card frame, dark window, bevel and a frame number.
            const border = Math.min(box.padX, box.padY) * 0.62;
            ctx.save();
            ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
            ctx.shadowBlur = l.size * 0.12 * s;
            ctx.shadowOffsetY = l.size * 0.04 * s;
            ctx.fillStyle = c;
            rr(ctx, 0, 0, bw, bh, l.size * 0.1);
            ctx.fill();
            ctx.restore();
            ctx.fillStyle = c2;
            rr(ctx, border, border, bw - border * 2, bh - border * 2, l.size * 0.12);
            ctx.fill();
            ctx.lineWidth = Math.max(1, l.size * 0.02);
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.18)';
            rr(ctx, border * 0.55, border * 0.55, bw - border * 1.1, bh - border * 1.1, l.size * 0.14);
            ctx.stroke();
            ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
            ctx.font = `700 ${l.size * 0.16}px "JetBrains Mono", monospace`;
            ctx.textBaseline = 'middle';
            ctx.fillText(String(1 + Math.floor(R() * 36)).padStart(2, '0'), border * 0.5, bh - border * 0.45);
            break;
        }
        case 'glass': {
            // Frosted panel: see-through fill, a soft top shine and a bright hairline edge.
            ctx.fillStyle = rgba(c, 0.2);
            rr(ctx, 0, 0, bw, bh, r || l.size * 0.18);
            ctx.fill();
            const g = ctx.createLinearGradient(0, 0, 0, bh);
            g.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
            g.addColorStop(0.5, 'rgba(255, 255, 255, 0.06)');
            g.addColorStop(1, 'rgba(255, 255, 255, 0)');
            ctx.fillStyle = g;
            ctx.fill();
            ctx.lineWidth = Math.max(1, l.size * 0.02);
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
            ctx.stroke();
            break;
        }
        case 'washi': {
            // Washi tape: see-through, pinked (zigzag) ends, diagonal stripes.
            const tooth = bh / Math.max(4, Math.round(bh / (l.size * 0.14)));
            const depth = tooth * 0.7;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(bw, 0);

            for (let y = 0; y < bh; y += tooth) {
                ctx.lineTo(bw - depth, y + tooth / 2);
                ctx.lineTo(bw, Math.min(bh, y + tooth));
            }

            ctx.lineTo(0, bh);

            for (let y = bh; y > 0; y -= tooth) {
                ctx.lineTo(depth, y - tooth / 2);
                ctx.lineTo(0, Math.max(0, y - tooth));
            }

            ctx.closePath();
            ctx.save();
            ctx.fillStyle = rgba(c, 0.86);
            ctx.fill();
            ctx.clip();
            ctx.strokeStyle = rgba(c2, 0.45);
            ctx.lineWidth = l.size * 0.07;

            for (let x = -bh; x < bw + bh; x += l.size * 0.22) {
                ctx.beginPath();
                ctx.moveTo(x, bh);
                ctx.lineTo(x + bh, 0);
                ctx.stroke();
            }

            ctx.restore();
            break;
        }
        case 'spray': {
            // Spray-painted block: dense core, overspray dots fading outwards.
            const pad = l.size * 0.06;
            ctx.fillStyle = c;
            ctx.fillRect(pad, pad, bw - pad * 2, bh - pad * 2);
            const reach = l.size * 0.3;
            const count = Math.round(((bw + bh) * 2 / l.size) * 220);

            for (let i = 0; i < count; i++) {
                const side = R() * (bw + bh) * 2;
                let x;
                let y;

                if (side < bw) {
                    x = side; y = 0;
                } else if (side < bw + bh) {
                    x = bw; y = side - bw;
                } else if (side < bw * 2 + bh) {
                    x = side - bw - bh; y = bh;
                } else {
                    x = 0; y = side - bw * 2 - bh;
                }

                const d = Math.abs((R() + R() + R()) / 3 - 0.5) * 2 * reach;
                const nx = x <= 0 ? -1 : x >= bw ? 1 : 0;
                const ny = y <= 0 ? -1 : y >= bh ? 1 : 0;
                ctx.globalAlpha = Math.max(0, 1 - d / reach) * 0.9;
                ctx.beginPath();
                ctx.arc(x + nx * (d - pad) + (R() - 0.5) * pad * 2, y + ny * (d - pad) + (R() - 0.5) * pad * 2, (0.3 + R() * 1.4) * (l.size / 80), 0, Math.PI * 2);
                ctx.fill();
            }

            ctx.globalAlpha = 1;
            break;
        }
        case 'split': {
            // Two-part badge: an accent block on the left, the rest in the main colour.
            const accent = Math.min(box.padX * 0.7, l.size * 0.55);
            ctx.save();
            rr(ctx, 0, 0, bw, bh, r || l.size * 0.14);
            ctx.clip();
            ctx.fillStyle = c;
            ctx.fillRect(0, 0, bw, bh);
            ctx.fillStyle = c2;
            ctx.fillRect(0, 0, accent, bh);
            ctx.restore();
            ctx.fillStyle = c;
            ctx.beginPath();
            ctx.moveTo(accent * 0.38, bh / 2 - l.size * 0.14);
            ctx.lineTo(accent * 0.68, bh / 2);
            ctx.lineTo(accent * 0.38, bh / 2 + l.size * 0.14);
            ctx.closePath();
            ctx.fill();
            break;
        }
        case 'hud': {
            // Camera viewfinder: dark see-through box, corner brackets, scanlines, REC dot.
            ctx.fillStyle = rgba(c, 0.55);
            ctx.fillRect(0, 0, bw, bh);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';

            for (let y = 0; y < bh; y += Math.max(2, l.size * 0.05)) {
                ctx.fillRect(0, y, bw, Math.max(1, l.size * 0.012));
            }

            const arm = Math.min(bh, bw) * 0.28;
            const lw = Math.max(2, l.size * 0.045);
            ctx.strokeStyle = c2;
            ctx.lineWidth = lw;
            ctx.lineCap = 'square';
            [[0, 0, 1, 1], [bw, 0, -1, 1], [0, bh, 1, -1], [bw, bh, -1, -1]].forEach(([x, y, dx, dy]) => {
                ctx.beginPath();
                ctx.moveTo(x + dx * lw / 2, y + dy * arm);
                ctx.lineTo(x + dx * lw / 2, y + dy * lw / 2);
                ctx.lineTo(x + dx * arm, y + dy * lw / 2);
                ctx.stroke();
            });
            const dot = l.size * 0.07;
            ctx.fillStyle = '#ff3b30';
            ctx.beginPath();
            ctx.arc(bw - box.padX * 0.55 - dot * 4.2, box.padY * 0.5, dot, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = c2;
            ctx.font = `700 ${l.size * 0.15}px "JetBrains Mono", monospace`;
            ctx.textBaseline = 'middle';
            ctx.fillText('REC', bw - box.padX * 0.55 - dot * 2.6, box.padY * 0.5);
            break;
        }
        case 'ribbon': {
            // Folded banner: swallowtail ends tucked behind the main bar.
            const tail = l.size * 0.45;
            const drop = bh * 0.28;
            ctx.fillStyle = c2;

            for (const side of [-1, 1]) {
                const x0 = side < 0 ? l.size * 0.25 : bw - l.size * 0.25;
                const xo = side < 0 ? -tail : bw + tail;
                ctx.beginPath();
                ctx.moveTo(x0, drop);
                ctx.lineTo(xo, drop);
                ctx.lineTo(xo + side * -tail * 0.35, drop + bh / 2);
                ctx.lineTo(xo, drop + bh);
                ctx.lineTo(x0, drop + bh);
                ctx.closePath();
                ctx.fill();
                // The fold: a darker triangle where the end tucks under.
                ctx.save();
                ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
                ctx.beginPath();
                ctx.moveTo(side < 0 ? 0 : bw, bh);
                ctx.lineTo(side < 0 ? l.size * 0.25 : bw - l.size * 0.25, bh);
                ctx.lineTo(side < 0 ? l.size * 0.25 : bw - l.size * 0.25, drop + bh);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
            }

            ctx.fillStyle = c;
            ctx.fillRect(0, 0, bw, bh);
            break;
        }
        case 'chalk': {
            // Chalk block: wobbly edges, streaky strokes and little gaps.
            const jag = l.size * 0.05;
            ctx.beginPath();
            const pts = [];
            const n = Math.max(8, Math.round(bw / (l.size * 0.15)));

            for (let i = 0; i <= n; i++) {
                pts.push([(bw * i) / n, (R() - 0.5) * jag]);
            }

            for (let i = 0; i <= 4; i++) {
                pts.push([bw + (R() - 0.5) * jag, (bh * i) / 4]);
            }

            for (let i = n; i >= 0; i--) {
                pts.push([(bw * i) / n, bh + (R() - 0.5) * jag]);
            }

            for (let i = 4; i >= 0; i--) {
                pts.push([(R() - 0.5) * jag, (bh * i) / 4]);
            }

            pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
            ctx.closePath();
            ctx.save();
            ctx.globalAlpha = 0.85;
            ctx.fillStyle = c;
            ctx.fill();
            ctx.clip();
            ctx.globalAlpha = 1;
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';

            for (let i = 0; i < (bw * bh) / (l.size * 6); i++) {
                const x = R() * bw;
                const y = R() * bh;
                ctx.lineWidth = 0.6 + R() * 1.6;
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x + l.size * (0.1 + R() * 0.3), y - l.size * 0.04 * R());
                ctx.stroke();
            }

            ctx.globalCompositeOperation = 'destination-out';

            for (let i = 0; i < (bw * bh) / (l.size * 3); i++) {
                ctx.globalAlpha = 0.3 + R() * 0.5;
                ctx.fillRect(R() * bw, R() * bh, 1 + R() * 2.5, 1 + R() * 1.5);
            }

            ctx.restore();
            break;
        }
        default:
    }
}

function drawGlyphs(ctx, l, box, s) {
    ctx.font = fontString(l);
    setSpacing(ctx, box.spacing);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    let fill = l.color;

    if (l.fill === 'gradient') {
        const g = ctx.createLinearGradient(0, box.padY, 0, box.padY + box.th);
        g.addColorStop(0, l.color);
        g.addColorStop(1, l.color2);
        fill = g;
    }

    const place = (i) => {
        const w = box.widths[i];
        const x = l.align === 'left' ? box.padX : l.align === 'right' ? box.bw - box.padX - w : (box.bw - w) / 2;
        const y = box.padY + i * box.lineH + box.lineH / 2 + box.capH / 2;
        return [x, y];
    };

    if (l.shadow > 0 || l.stroke > 0) {
        ctx.save();

        if (l.shadow > 0) {
            ctx.shadowColor = rgba(l.shadowColor, l.shadowAlpha);
            ctx.shadowBlur = l.shadow * l.size * s;
            ctx.shadowOffsetX = l.shadowOffset * l.size * s * 0.6;
            ctx.shadowOffsetY = l.shadowOffset * l.size * s;
        }

        ctx.lineJoin = 'round';
        ctx.lineWidth = l.stroke * l.size * 2;
        ctx.strokeStyle = l.strokeColor;
        ctx.fillStyle = fill;
        box.lines.forEach((line, i) => {
            const [x, y] = place(i);

            if (l.stroke > 0) {
                ctx.strokeText(line, x, y);
            } else {
                ctx.fillText(line, x, y);
            }
        });
        ctx.restore();
    }

    ctx.fillStyle = fill;
    box.lines.forEach((line, i) => {
        const [x, y] = place(i);
        ctx.fillText(line, x, y);
    });
}

const textCache = new Map();
const TEXT_KEY_SKIP = new Set(['x', 'y', 'rot', 'opacity', 'hidden', 'locked', 'name', 'id']);

function textKey(l) {
    return Object.keys(l).filter(k => !TEXT_KEY_SKIP.has(k)).map(k => l[k]).join('|');
}

function textCanvas(l, s) {
    const key = `${textKey(l)}|${s}|${fontsVersion}`;
    const hit = textCache.get(l.id);

    if (hit && hit.key === key) {
        return hit;
    }

    const box = textBox(l);
    // Brush and marker reach well past the box (chisel tips, splatter), so they get a wider margin.
    const reach = l.bg === 'brush' || l.bg === 'marker' ? textBox(l).bh * 0.35 + l.size * 0.55
        : { speed: 0.9, halftone: 0.6, ribbon: 0.5, spray: 0.35, watercolor: 0.7, roller: 0.7, paperstrip: 0.7, chalksmear: 0.7 }[l.bg] * l.size || 0;
    const m = Math.ceil(l.size * 0.5 + reach + l.shadow * l.size * 2.5 + Math.abs(l.shadowOffset) * l.size + 12);
    const canvas = canvasOf((box.bw + m * 2) * s, (box.bh + m * 2) * s);
    const ctx = canvas.getContext('2d');
    ctx.scale(s, s);
    ctx.translate(m, m);
    drawTextBg(ctx, l, box, s);
    drawGlyphs(ctx, l, box, s);
    const worn = Math.max(l.distress, l.bg === 'stamp' ? 0.3 : 0);

    if (worn > 0) {
        distressCanvas(ctx, canvas, worn, l.seed, s);
    }

    const out = { key, canvas, m, box };
    textCache.set(l.id, out);
    return out;
}

/* ---------------------------------------------------------------- stickers */


function getPath(o, path) {
    return path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
}

function setPath(o, path, v) {
    const keys = path.split('.');
    const last = keys.pop();
    keys.reduce((a, k) => a[k], o)[last] = v;
}

let fieldRefreshers = [];

// The value a setting has on a freshly made layer (or a new document), for the slider reset buttons.
const TEMPLATES = {};

function syncProps() {
    fieldRefreshers.forEach(fn => fn());
}

/*
 * Builds controls from a list of field definitions bound to `target`:
 * { key, label, type: range|select|color|check|text|seg|tiles|buttons|heading|note, … }
 */
function buildFields(host, defs, getTarget, onChange) {
    const rows = [];

    const refreshVisibility = () => {
        const t = getTarget();

        if (!t) {
            return;
        }

        rows.forEach(({ row, def, update }) => {
            if (def.show) {
                row.hidden = !def.show(t);
            }

            update?.(t);
        });
    };

    const changed = (def, value) => {
        const t = getTarget();

        if (!t) {
            return;
        }

        if (def.key) {
            setPath(t, def.key, value);
        }

        def.after?.(t, value);
        onChange(def);
        refreshVisibility();
    };

    for (const def of defs) {
        let row;
        let update = null;

        if (def.type === 'heading') {
            row = document.createElement('h4');
            row.textContent = def.label;
        } else if (def.type === 'note') {
            row = document.createElement('p');
            row.className = 'note';
            row.textContent = def.label;
        } else if (def.type === 'text' || def.type === 'tiles' || def.type === 'buttons') {
            row = document.createElement('div');
            row.className = 'field-block';
        } else {
            row = document.createElement('div');
            row.className = 'field';
            const label = document.createElement('label');
            label.textContent = def.label;
            row.append(label);
        }

        if (def.type === 'range') {
            const wrap = document.createElement('div');
            wrap.className = 'field-range';
            const input = document.createElement('input');
            input.type = 'range';
            input.min = def.min;
            input.max = def.max;
            input.step = def.step;
            const out = document.createElement('output');
            const fmt = def.format || (v => `${Math.round(v * 100) / 100}`);
            const resetBtn = document.createElement('button');
            resetBtn.type = 'button';
            resetBtn.className = 'reset-btn';
            resetBtn.title = 'Reset';
            resetBtn.innerHTML = '<i class="bi bi-arrow-counterclockwise"></i>';
            const fallback = () => {
                const t = getTarget();
                const v = t ? defaultFor(t, def.key) : undefined;
                return typeof v === 'number' ? v : def.reset;
            };
            const showReset = (v) => {
                const d = fallback();
                resetBtn.classList.toggle('is-shown', d !== undefined && Math.abs(Number(v) - d) > 1e-9);
            };
            const doReset = () => {
                const d = fallback();

                if (d === undefined) {
                    return;
                }

                input.value = d;
                out.textContent = fmt(d);
                changed(def, d);
                showReset(d);
            };
            update = t => {
                const v = getPath(t, def.key);
                input.value = v;
                out.textContent = fmt(Number(v));
                showReset(v);
            };
            input.addEventListener('input', () => {
                out.textContent = fmt(Number(input.value));
                changed(def, Number(input.value));
                showReset(input.value);
            });
            input.addEventListener('dblclick', doReset);
            resetBtn.addEventListener('click', doReset);
            input.title = 'Double-click to reset';
            wrap.append(input, out, resetBtn);
            row.append(wrap);
        } else if (def.type === 'select') {
            const sel = document.createElement('select');
            const fill = () => {
                sel.innerHTML = '';
                (typeof def.options === 'function' ? def.options() : def.options).forEach(([v, label]) => {
                    const o = document.createElement('option');
                    o.value = v;
                    o.textContent = label;
                    sel.append(o);
                });
            };
            fill();
            update = t => {
                if (typeof def.options === 'function') {
                    fill();
                }

                sel.value = getPath(t, def.key);
            };
            sel.addEventListener('change', () => {
                if (def.onPick && def.onPick(sel.value, sel) === false) {
                    return;
                }

                changed(def, def.number ? Number(sel.value) : sel.value);
            });
            row.append(sel);
        } else if (def.type === 'fontpick') {
            // A custom dropdown: each font is written in itself, and hovering one previews it on the canvas.
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'fontpick';
            const css = f => `${f.weight} 17px ${f.stack || `"${f.family}", sans-serif`}`;
            let menu = null;
            let original = null;
            let items = [];
            let active = -1;

            const preview = id => {
                const t = getTarget();

                if (t && getPath(t, def.key) !== id) {
                    setPath(t, def.key, id);
                    requestRender();
                }
            };
            const close = (restore) => {
                if (!menu) {
                    return;
                }

                if (restore) {
                    preview(original);
                }

                menu.remove();
                menu = null;
                document.removeEventListener('pointerdown', outside, true);
                document.removeEventListener('keydown', keys, true);
                btn.classList.remove('is-open');
            };
            const pick = id => {
                const t = getTarget();
                setPath(t, def.key, original);
                close(false);
                changed(def, id);
                update(getTarget());
            };
            const highlight = (i, scroll) => {
                active = i;
                items.forEach((el, k) => el.classList.toggle('is-hover', k === i));

                if (i >= 0) {
                    preview(FONTS[i].id);

                    if (scroll) {
                        items[i].scrollIntoView({ block: 'nearest' });
                    }
                }
            };
            const outside = e => {
                if (menu && !menu.contains(e.target) && e.target !== btn && !btn.contains(e.target)) {
                    close(true);
                }
            };
            const keys = e => {
                if (e.key === 'Escape') {
                    close(true);
                } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    highlight(Math.max(0, Math.min(FONTS.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1))), true);
                } else if (e.key === 'Enter' && active >= 0) {
                    pick(FONTS[active].id);
                } else {
                    return;
                }

                e.preventDefault();
                e.stopPropagation();
            };
            const open = () => {
                const t = getTarget();
                original = getPath(t, def.key);
                menu = document.createElement('div');
                menu.className = 'fontpick-menu';
                items = FONTS.map((f, i) => {
                    const it = document.createElement('button');
                    it.type = 'button';
                    it.className = `fontpick-item${f.id === original ? ' is-current' : ''}`;
                    it.textContent = f.name;
                    it.style.font = css(f);
                    it.addEventListener('pointerenter', () => highlight(i));
                    it.addEventListener('click', () => pick(f.id));
                    menu.append(it);
                    return it;
                });
                // Leaving the list puts the chosen font back.
                menu.addEventListener('pointerleave', () => {
                    highlight(-1);
                    preview(original);
                });
                document.body.append(menu);
                const r = btn.getBoundingClientRect();
                const room = window.innerHeight - r.bottom - 12;
                const h = Math.min(menu.scrollHeight, Math.max(room, 260), window.innerHeight - 24);
                menu.style.width = `${Math.max(r.width, 200)}px`;
                menu.style.left = `${Math.min(r.left, window.innerWidth - Math.max(r.width, 200) - 8)}px`;
                menu.style.maxHeight = `${h}px`;
                menu.style.top = `${room >= h ? r.bottom + 4 : Math.max(12, r.top - h - 4)}px`;
                const cur = FONTS.findIndex(f => f.id === original);
                active = cur;
                items[cur]?.classList.add('is-hover');
                items[cur]?.scrollIntoView({ block: 'center' });
                btn.classList.add('is-open');
                document.addEventListener('pointerdown', outside, true);
                document.addEventListener('keydown', keys, true);
            };

            btn.addEventListener('click', () => (menu ? close(true) : open()));
            update = t => {
                if (menu) {
                    return;
                }

                const f = FONT_BY_ID[getPath(t, def.key)] || FONTS[0];
                btn.innerHTML = '';
                const name = document.createElement('span');
                name.textContent = f.name;
                name.style.font = css(f);
                const chev = document.createElement('i');
                chev.className = 'bi bi-chevron-down';
                btn.append(name, chev);
            };
            row.append(btn);
        } else if (def.type === 'color') {
            const wrap = document.createElement('div');
            wrap.className = 'field-color';
            const input = document.createElement('input');
            input.type = 'color';
            const sw = SWATCHES.map(hex => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'swatch';
                b.style.background = hex;
                b.title = hex;
                b.addEventListener('click', () => {
                    input.value = hex;
                    changed(def, hex);
                    update(getTarget());
                });
                wrap.append(b);
                return [hex, b];
            });
            update = t => {
                const v = getPath(t, def.key);
                input.value = v;
                sw.forEach(([hex, b]) => b.classList.toggle('is-active', hex.toLowerCase() === String(v).toLowerCase()));
            };
            input.addEventListener('input', () => changed(def, input.value));
            wrap.append(input);
            row.append(wrap);
        } else if (def.type === 'check') {
            const input = document.createElement('input');
            input.type = 'checkbox';
            update = t => {
                input.checked = !!getPath(t, def.key);
            };
            input.addEventListener('change', () => changed(def, input.checked));
            row.append(input);
        } else if (def.type === 'text') {
            const ta = document.createElement('textarea');
            ta.rows = 2;
            ta.spellcheck = false;
            update = t => {
                if (document.activeElement !== ta) {
                    ta.value = getPath(t, def.key);
                }
            };
            ta.addEventListener('input', () => changed(def, ta.value));
            row.append(ta);
        } else if (def.type === 'seg') {
            const wrap = document.createElement('div');
            wrap.className = 'seg';
            const btns = def.options.map(([v, html, title]) => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'btn btn--mini';
                b.innerHTML = html;
                b.title = title || '';
                b.addEventListener('click', () => {
                    changed(def, v);
                    update(getTarget());
                });
                wrap.append(b);
                return [v, b];
            });
            update = t => btns.forEach(([v, b]) => b.classList.toggle('is-on', getPath(t, def.key) === v));
            row.append(wrap);
        } else if (def.type === 'tiles') {
            const wrap = document.createElement('div');
            wrap.className = `tiles ${def.className || ''}`;
            const tiles = def.options.map(opt => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'tile';
                b.title = opt.label;
                const c = canvasOf(def.tileW || 150, def.tileH || 84);
                const span = document.createElement('span');
                span.textContent = opt.label;
                b.append(c, span);
                b.addEventListener('click', () => {
                    changed(def, opt.value);
                    update(getTarget());
                });
                wrap.append(b);
                return { opt, b, c };
            });
            update = t => {
                tiles.forEach(({ opt, b }) => b.classList.toggle('is-active', def.key ? getPath(t, def.key) === opt.value : false));
            };
            // Tiles are drawn a few at a time so the panel opens at once.
            let i = 0;
            const drawSome = () => {
                const t = getTarget();

                if (!t || !wrap.isConnected && i > 0) {
                    return;
                }

                const until = performance.now() + 12;

                while (i < tiles.length && performance.now() < until) {
                    def.draw(tiles[i].c, tiles[i].opt, t);
                    i++;
                }

                if (i < tiles.length) {
                    requestAnimationFrame(drawSome);
                }
            };
            requestAnimationFrame(drawSome);
            row.append(wrap);
        } else if (def.type === 'buttons') {
            const wrap = document.createElement('div');
            wrap.className = 'buttons';
            def.buttons.forEach(bd => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'btn btn--mini';
                b.innerHTML = bd.label;
                b.title = bd.title || '';
                b.addEventListener('click', () => {
                    bd.onClick(getTarget());
                    onChange(def);
                    refreshVisibility();
                });
                wrap.append(b);
            });
            row.append(wrap);
        }

        host.append(row);
        rows.push({ row, def, update });
    }

    refreshVisibility();
    return refreshVisibility;
}

const pct = v => `${Math.round(v * 100)}%`;
const signed = v => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;
const deg = v => `${Math.round(v)}°`;
const pxf = v => `${Math.round(v)}px`;

function drawTextTile(c, overrides, base) {
    const x = c.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, c.width, c.height);
    x.fillStyle = '#4a5450';
    x.fillRect(0, 0, c.width, c.height);
    const g = x.createLinearGradient(0, 0, c.width, c.height);
    g.addColorStop(0, '#5d6b66');
    g.addColorStop(1, '#2c3431');
    x.fillStyle = g;
    x.fillRect(0, 0, c.width, c.height);
    const l = { ...makeText(), ...base, ...overrides, id: 'tile', text: overrides.sample || 'Film', size: 60, seed: base?.seed || 7 };
    delete l.sample;
    textCache.delete('tile');
    const t = textCanvas(l, 1);
    textCache.delete('tile');
    const w = t.box.bw + t.m * 2;
    const h = t.box.bh + t.m * 2;
    const k = Math.min((c.width * 0.9) / t.box.bw, (c.height * 0.8) / t.box.bh, 1.4);
    x.drawImage(t.canvas, c.width / 2 - (w * k) / 2, c.height / 2 - (h * k) / 2, w * k, h * k);
}


/* ---------------------------------------------------------------- stickers & graphics (from ../thumbnail) */

const EMOJI = [
    { t: 'Photo & film', k: 'фото плівка кіно', i: ['📷', '📸', '🎞️', '📽️', '🎬', '🎥', '📼', '📹', '🔍', '🧪', '🌡️', '⏱️', '⏳', '💡', '🔦', '🖼️'] },
    { t: 'Reactions', k: 'реакції емоції', i: ['🔥', '✨', '⭐', '🌟', '💥', '⚡', '💯', '🆚', '🆕', '🆓', '🔴', '❗', '❓', '⚠️', '✅', '❌', '🚫', '😱', '🤯', '😍', '🥲', '😂', '🤔', '😎', '🙃', '😴', '🤩', '😳', '🥶', '🥵', '🤫', '🫠', '🤡', '💀', '🙈'] },
    { t: 'Hands & hearts', k: 'руки серця', i: ['👉', '👈', '👇', '👆', '👀', '🙌', '👍', '👎', '🤞', '✌️', '👏', '🫶', '💪', '🤝', '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '💔'] },
    { t: 'Cats', k: 'коти кіт', i: ['🐈', '🐈‍⬛', '🐱', '😺', '😸', '😹', '😻', '😼', '😽', '🙀', '😿', '😾', '🐾', '🧶', '🐟', '🥛', '📦'] },
    { t: 'Moto & auto', k: 'мото авто машина дорога', i: ['🏍️', '🛵', '🚗', '🚙', '🏎️', '🚐', '🛻', '🚚', '🚕', '🚌', '🚓', '🚑', '🚲', '🛞', '⛽', '🔋', '🛣️', '🚦', '🚧', '🅿️', '🔧', '🔩', '🪛', '🪖', '🏁', '💨'] },
    { t: 'Travel', k: 'подорож мандри', i: ['✈️', '🛫', '🛬', '🚆', '🚂', '🚇', '⛴️', '🚢', '⛵', '🗺️', '📍', '🧭', '🧳', '🎒', '🛂', '🎫', '🏕️', '⛺', '🏔️', '⛰️', '🌋', '🏖️', '🏝️', '🌅', '🌄', '🌇', '🌃', '🏙️', '🌉', '🗽', '🗼', '🏰', '⛪', '🏠', '🌍', '🌎', '🌏'] },
    { t: 'Groceries & food', k: 'продукти їжа покупки', i: ['🛒', '🛍️', '🧺', '🧾', '🥖', '🥐', '🧀', '🥚', '🥛', '🧈', '🍎', '🍌', '🍋', '🍅', '🥑', '🥕', '🥦', '🧅', '🧄', '🥔', '🍗', '🥩', '🐟', '🍝', '🍕', '🍔', '🌭', '🍜', '🍣', '☕', '🍷', '🍺', '🧃', '🍫', '🍪', '🎂'] },
    { t: 'Money', k: 'гроші фінанси', i: ['💰', '💵', '💶', '💷', '💸', '💳', '🪙', '🏦', '📈', '📉', '🤑', '💎', '🏷️', '🧮', '💹', '🧾'] },
    { t: 'Nature & weather', k: 'природа погода', i: ['🌊', '🌲', '🌳', '🌸', '🌻', '🍂', '❄️', '☀️', '🌙', '🌈', '☁️', '🌧️', '⛈️', '🐕', '🐦', '🦆', '🦋'] },
    { t: 'Flags', k: 'прапори прапор', i: ['🇺🇦', '🇪🇺', '🇨🇦'] },
    { t: 'Fun & stuff', k: 'розваги', i: ['🎁', '🎉', '🎈', '🎧', '🎵', '🎸', '🕹️', '🏆', '🥇', '🎯', '🧩', '📚', '✏️', '📌', '🗓️', '⌛'] }
];
// Words to find each emoji by, in English and Ukrainian.
const EMOJI_WORDS = new Map([
    ['📷', 'camera photo фото камера фотоапарат'],
    ['📸', 'camera flash photo фото камера спалах'],
    ['🎞️', 'film strip плівка кадри'],
    ['📽️', 'projector film кіно проектор'],
    ['🎬', 'clapper movie кіно фільм хлопавка'],
    ['🎥', 'movie camera video відео кіно'],
    ['📼', 'vhs tape касета відео'],
    ['📹', 'video camera відеокамера'],
    ['🔍', 'search zoom magnifier лупа пошук'],
    ['🧪', 'test tube chemistry хімія пробірка'],
    ['🌡️', 'thermometer temperature градусник температура'],
    ['⏱️', 'stopwatch timer секундомір таймер'],
    ['⏳', 'hourglass time пісочний годинник час'],
    ['💡', 'idea light bulb ідея лампочка'],
    ['🔦', 'flashlight ліхтарик'],
    ['🖼️', 'picture frame картина рамка'],
    ['🔥', 'fire hot вогонь вогник гаряче'],
    ['✨', 'sparkles magic блиск іскри магія'],
    ['⭐', 'star зірка'],
    ['🌟', 'glowing star зірка сяйво'],
    ['💥', 'boom explosion вибух бум'],
    ['⚡', 'lightning zap блискавка'],
    ['💯', 'hundred perfect сто'],
    ['🆚', 'vs versus проти порівняння битва'],
    ['🇺🇦', 'ukraine україна прапор'],
    ['🇪🇺', 'eu europe європа єс прапор'],
    ['🇨🇦', 'canada канада прапор'],
    ['🆕', 'new новий'],
    ['🆓', 'free безкоштовно'],
    ['🔴', 'red dot record запис червоний'],
    ['❗', 'exclamation important оклик увага'],
    ['❓', 'question питання'],
    ['⚠️', 'warning увага попередження'],
    ['✅', 'check done yes галочка так готово'],
    ['❌', 'cross no ні хрестик'],
    ['🚫', 'forbidden no заборона'],
    ['😱', 'scream shock шок крик жах'],
    ['🤯', 'mind blown вибух мозку шок'],
    ['😍', 'love heart eyes закоханий'],
    ['🥲', 'smile tear сльоза усмішка'],
    ['😂', 'laugh lol сміх ржака'],
    ['🤔', 'thinking думаю хм'],
    ['😎', 'cool sunglasses круто окуляри'],
    ['🙃', 'upside down перевернутий'],
    ['😴', 'sleep сон спати'],
    ['🤩', 'star struck wow вау захват'],
    ['😳', 'flushed embarrassed збентеження'],
    ['🥶', 'cold frozen холод мороз'],
    ['🥵', 'hot жара спека'],
    ['🤫', 'shh secret тихо секрет'],
    ['🫠', 'melting тану'],
    ['🤡', 'clown клоун'],
    ['💀', 'skull dead череп смерть'],
    ['🙈', 'see no evil monkey мавпа соромно'],
    ['👉', 'point right вказівник вправо'],
    ['👈', 'point left вліво'],
    ['👇', 'point down вниз'],
    ['👆', 'point up вгору'],
    ['👀', 'eyes look очі дивись'],
    ['🙌', 'hooray hands ура'],
    ['👍', 'thumbs up like лайк клас'],
    ['👎', 'thumbs down dislike дизлайк'],
    ['🤞', 'fingers crossed удачі'],
    ['✌️', 'peace victory мир'],
    ['👏', 'clap оплески'],
    ['🫶', 'heart hands серце руки'],
    ['💪', 'strong muscle сила м\'язи'],
    ['🤝', 'handshake deal рукостискання'],
    ['❤️', 'red heart love серце любов'],
    ['🧡', 'orange heart серце'],
    ['💛', 'yellow heart серце'],
    ['💚', 'green heart серце'],
    ['💙', 'blue heart серце'],
    ['💜', 'purple heart серце'],
    ['🖤', 'black heart серце'],
    ['🤍', 'white heart серце'],
    ['💔', 'broken heart розбите серце'],
    ['🐈', 'cat кіт котик'],
    ['🐈‍⬛', 'black cat чорний кіт'],
    ['🐱', 'cat face кіт котик'],
    ['😺', 'cat smile кіт'],
    ['😸', 'cat grin кіт'],
    ['😹', 'cat laugh tears кіт сміх'],
    ['😻', 'cat love кіт любов'],
    ['😼', 'cat smirk кіт'],
    ['😽', 'cat kiss кіт поцілунок'],
    ['🙀', 'cat scream shock кіт шок'],
    ['😿', 'cat cry кіт плаче'],
    ['😾', 'cat angry кіт злий'],
    ['🐾', 'paws лапки сліди'],
    ['🧶', 'yarn клубок'],
    ['🐟', 'fish риба'],
    ['🥛', 'milk молоко'],
    ['📦', 'box коробка посилка'],
    ['🏍️', 'motorcycle moto bike мотоцикл мото'],
    ['🛵', 'scooter моторолер скутер'],
    ['🚗', 'car auto машина авто'],
    ['🚙', 'suv car позашляховик авто'],
    ['🏎️', 'race car гонка болід'],
    ['🚐', 'van camper бус кемпер'],
    ['🛻', 'pickup truck пікап'],
    ['🚚', 'truck вантажівка'],
    ['🚕', 'taxi таксі'],
    ['🚌', 'bus автобус'],
    ['🚓', 'police поліція'],
    ['🚑', 'ambulance швидка'],
    ['🚲', 'bicycle bike велосипед ровер'],
    ['🛞', 'wheel tire колесо шина'],
    ['⛽', 'fuel gas petrol бензин заправка пальне'],
    ['🔋', 'battery батарея'],
    ['🛣️', 'road highway дорога траса'],
    ['🚦', 'traffic light світлофор'],
    ['🚧', 'construction ремонт'],
    ['🅿️', 'parking паркінг'],
    ['🔧', 'wrench tool ключ ремонт'],
    ['🔩', 'bolt болт'],
    ['🪛', 'screwdriver викрутка'],
    ['🪖', 'helmet шолом каска'],
    ['🏁', 'finish flag фініш прапор'],
    ['💨', 'dash fast швидко пил'],
    ['✈️', 'airplane plane flight літак переліт'],
    ['🛫', 'departure виліт'],
    ['🛬', 'arrival приліт'],
    ['🚆', 'train поїзд потяг'],
    ['🚂', 'locomotive паротяг'],
    ['🚇', 'metro метро'],
    ['⛴️', 'ferry пором'],
    ['🚢', 'ship корабель'],
    ['⛵', 'sailboat вітрило яхта'],
    ['🗺️', 'map мапа карта'],
    ['📍', 'pin location місце мітка'],
    ['🧭', 'compass компас'],
    ['🧳', 'luggage suitcase валіза багаж'],
    ['🎒', 'backpack рюкзак'],
    ['🛂', 'passport паспорт кордон'],
    ['🎫', 'ticket квиток'],
    ['🏕️', 'camping кемпінг табір'],
    ['⛺', 'tent намет'],
    ['🏔️', 'snowy mountain гори'],
    ['⛰️', 'mountain гора'],
    ['🌋', 'volcano вулкан'],
    ['🏖️', 'beach пляж'],
    ['🏝️', 'island острів'],
    ['🌅', 'sunrise схід сонця'],
    ['🌄', 'sunrise mountains світанок гори'],
    ['🌇', 'sunset city захід місто'],
    ['🌃', 'night city нічне місто'],
    ['🏙️', 'city місто'],
    ['🌉', 'bridge міст'],
    ['🗽', 'statue liberty new york нью-йорк'],
    ['🗼', 'tower вежа'],
    ['🏰', 'castle замок'],
    ['⛪', 'church церква'],
    ['🏠', 'home house дім хата'],
    ['🌍', 'earth world europe світ земля'],
    ['🌎', 'earth world america світ'],
    ['🌏', 'earth world asia світ'],
    ['🛒', 'cart shopping візок покупки'],
    ['🛍️', 'shopping bags покупки пакети'],
    ['🧺', 'basket кошик'],
    ['🧾', 'receipt чек'],
    ['🥖', 'bread baguette хліб багет'],
    ['🥐', 'croissant круасан'],
    ['🧀', 'cheese сир'],
    ['🥚', 'egg яйце'],
    ['🧈', 'butter масло'],
    ['🍎', 'apple яблуко'],
    ['🍌', 'banana банан'],
    ['🍋', 'lemon лимон'],
    ['🍅', 'tomato помідор'],
    ['🥑', 'avocado авокадо'],
    ['🥕', 'carrot морква'],
    ['🥦', 'broccoli броколі'],
    ['🧅', 'onion цибуля'],
    ['🧄', 'garlic часник'],
    ['🥔', 'potato картопля'],
    ['🍗', 'chicken курка'],
    ['🥩', 'meat steak мʼясо стейк'],
    ['🍝', 'pasta паста'],
    ['🍕', 'pizza піца'],
    ['🍔', 'burger бургер'],
    ['🌭', 'hot dog хот-дог'],
    ['🍜', 'noodles ramen локшина'],
    ['🍣', 'sushi суші'],
    ['☕', 'coffee кава'],
    ['🍷', 'wine вино'],
    ['🍺', 'beer пиво'],
    ['🧃', 'juice сік'],
    ['🍫', 'chocolate шоколад'],
    ['🍪', 'cookie печиво'],
    ['🎂', 'cake birthday торт день народження'],
    ['💰', 'money bag гроші мішок'],
    ['💵', 'dollar cash гроші долар'],
    ['💶', 'euro гроші євро'],
    ['💷', 'pound гроші фунт'],
    ['💸', 'money flying витрати гроші летять'],
    ['💳', 'card credit картка'],
    ['🪙', 'coin монета'],
    ['🏦', 'bank банк'],
    ['📈', 'chart up ріст графік'],
    ['📉', 'chart down падіння графік'],
    ['🤑', 'money face гроші'],
    ['💎', 'diamond gem діамант'],
    ['🏷️', 'tag price ціна ціник'],
    ['🧮', 'abacus рахувати рахівниця'],
    ['💹', 'chart market ринок'],
    ['🌊', 'wave sea хвиля море'],
    ['🌲', 'pine tree сосна ялина'],
    ['🌳', 'tree дерево'],
    ['🌸', 'flower blossom квітка'],
    ['🌻', 'sunflower соняшник'],
    ['🍂', 'autumn leaves осінь листя'],
    ['❄️', 'snow winter сніг зима'],
    ['☀️', 'sun сонце'],
    ['🌙', 'moon night місяць ніч'],
    ['🌈', 'rainbow веселка'],
    ['☁️', 'cloud хмара'],
    ['🌧️', 'rain дощ'],
    ['⛈️', 'storm гроза'],
    ['🐕', 'dog собака пес'],
    ['🐦', 'bird птах'],
    ['🦆', 'duck качка'],
    ['🦋', 'butterfly метелик'],
    ['🎁', 'gift present подарунок'],
    ['🎉', 'party celebration свято вечірка'],
    ['🎈', 'balloon кулька'],
    ['🎧', 'headphones навушники музика'],
    ['🎵', 'music note музика нота'],
    ['🎸', 'guitar гітара'],
    ['🕹️', 'joystick game гра джойстик'],
    ['🏆', 'trophy win кубок перемога'],
    ['🥇', 'gold medal first медаль перше'],
    ['🎯', 'target ціль'],
    ['🧩', 'puzzle пазл'],
    ['📚', 'books книги'],
    ['✏️', 'pencil олівець'],
    ['📌', 'pin кнопка'],
    ['🗓️', 'calendar календар'],
    ['⌛', 'hourglass пісочний годинник']
]);
const ICONS = [
    { t: 'Photo & video', k: 'фото відео камера плівка музика', i: ['camera', 'camera-fill', 'camera2', 'camera-reels-fill', 'film', 'image', 'images', 'aspect-ratio', 'crop', 'sliders', 'palette-fill', 'brush-fill', 'magic', 'play-fill', 'play-circle-fill', 'pause-fill', 'stop-fill', 'record-circle', 'record-fill', 'skip-forward-fill', 'mic-fill', 'music-note-beamed', 'headphones', 'volume-up-fill', 'vinyl-fill', 'cassette-fill', 'badge-4k-fill', 'badge-hd-fill', 'tv-fill', 'phone-fill'] },
    { t: 'Arrows & marks', k: 'стрілки знаки галочка хрестик цифри', i: ['arrow-right', 'arrow-left', 'arrow-up', 'arrow-down', 'arrow-up-right', 'arrow-down-right', 'arrow-right-circle-fill', 'arrow-repeat', 'chevron-double-right', 'check-circle-fill', 'x-circle-fill', 'exclamation-triangle-fill', 'exclamation-circle-fill', 'question-circle-fill', 'info-circle-fill', 'plus-circle-fill', 'dash-circle-fill', '1-circle-fill', '2-circle-fill', '3-circle-fill', '4-circle-fill', '5-circle-fill'] },
    { t: 'Moto & auto', k: 'мото авто машина дорога бензин знак', i: ['car-front-fill', 'car-front', 'truck', 'truck-front-fill', 'bus-front-fill', 'scooter', 'bicycle', 'fuel-pump-fill', 'fuel-pump-diesel-fill', 'ev-station-fill', 'speedometer2', 'speedometer', 'signpost-2-fill', 'signpost-split-fill', 'sign-turn-right-fill', 'sign-stop-fill', 'sign-railroad-fill', 'stoplights-fill', 'cone-striped', 'p-circle-fill', 'tools', 'wrench-adjustable', 'gear-fill', 'shield-fill-check'] },
    { t: 'Travel', k: 'подорож літак мапа карта валіза', i: ['airplane-fill', 'airplane-engines-fill', 'train-front-fill', 'globe-europe-africa', 'globe-americas', 'map-fill', 'geo-alt-fill', 'pin-map-fill', 'compass-fill', 'luggage-fill', 'suitcase-lg-fill', 'backpack-fill', 'passport-fill', 'ticket-perforated-fill', 'building-fill', 'house-fill', 'tree-fill', 'sunrise-fill', 'umbrella-fill', 'cloud-sun-fill', 'snow', 'binoculars-fill', 'flag-fill'] },
    { t: 'Shopping & money', k: 'покупки гроші магазин кошик чек картка', i: ['cart-fill', 'cart4', 'basket2-fill', 'basket-fill', 'bag-fill', 'bag-check-fill', 'shop', 'receipt', 'receipt-cutoff', 'wallet-fill', 'wallet2', 'credit-card-fill', 'cash-stack', 'cash-coin', 'coin', 'piggy-bank-fill', 'bank2', 'currency-dollar', 'currency-euro', 'currency-exchange', 'percent', 'tag-fill', 'tags-fill', 'graph-up-arrow', 'graph-down-arrow', 'calculator-fill', 'gift-fill', 'cup-hot-fill', 'egg-fried'] },
    { t: 'Everything else', k: 'інше серце зірка вогонь', i: ['stopwatch-fill', 'hourglass-split', 'thermometer-half', 'droplet-fill', 'sun-fill', 'moon-fill', 'lightning-charge-fill', 'star-fill', 'stars', 'heart-fill', 'fire', 'gem', 'award-fill', 'trophy-fill', 'patch-check-fill', 'bookmark-fill', 'bell-fill', 'lightbulb-fill', 'eye-fill', 'search', 'clock-fill', 'calendar-event-fill', 'scissors', 'box-seam-fill', 'emoji-smile-fill', 'emoji-heart-eyes-fill', 'emoji-dizzy-fill', 'emoji-surprise-fill', 'hand-thumbs-up-fill', 'hand-thumbs-down-fill', 'hand-index-thumb-fill', 'chat-fill', 'chat-quote-fill', 'chat-heart-fill', 'person-fill', 'people-fill', 'youtube', 'instagram', 'telegram', 'tiktok'] }
];
// Graphics: drawn shapes, plus the film illustrations from Film Dev.
const GRAPHIC_SHAPES = [
    ['scribble', 'Drawn circle'], ['scribblebox', 'Drawn box'], ['arrowline', 'Arrow'], ['curved', 'Curved arrow'], ['underline', 'Underline'], ['cross', 'Cross'], ['check', 'Tick'], ['tick', 'Tick (simple)'], ['bolt', 'Lightning split'],
    ['sparkle', 'Sparkle'], ['burst', 'Burst'], ['arrow', 'Block arrow'], ['ellipse', 'Ellipse'], ['rect', 'Rectangle']
];
const STROKE_SHAPES = ['scribble', 'scribblebox', 'arrowline', 'curved', 'underline', 'cross', 'check', 'tick', 'bolt'];

// Pictures: the Film Dev illustrations plus sticker sets drawn for this app.
const PICTURES = [
    { t: 'Flags', k: 'прапори прапор україна європа єс канада провінції територія flag', dir: '../thumbnail/flags', ext: 'svg', i: ['ukraine', 'eu', 'canada', 'british-columbia', 'alberta', 'saskatchewan', 'manitoba', 'ontario', 'quebec', 'new-brunswick', 'nova-scotia', 'prince-edward-island', 'newfoundland-labrador', 'yukon', 'northwest-territories', 'nunavut'] },
    { t: 'Clip art · Travel', k: 'подорож літак куля паспорт глобус кемпер travel', dir: '../thumbnail/clipart', i: ['plane-propeller', 'jet-plane', 'hot-air-balloon', 'passport', 'globe', 'camper-van'] },
    { t: 'Clip art · Cars & moto', k: 'авто машина мото мотоцикл скутер шолом каністра', dir: '../thumbnail/clipart', i: ['classic-car', 'scooter', 'cafe-racer', 'dirt-bike', 'moto-helmet', 'jerry-can'] },
    { t: 'Clip art · Bikes & outdoors', k: 'велосипед ровер намет похід каяк рюкзак черевики', dir: '../thumbnail/clipart', i: ['road-bike', 'mountain-bike', 'tent-camp', 'kayak', 'backpack', 'hiking-boots'] },
    { t: 'Clip art · Food', k: 'їжа кава круасан бургер піца авокадо морозиво', dir: '../thumbnail/clipart', i: ['coffee', 'croissant', 'burger', 'pizza', 'avocado', 'ice-cream'] },
    { t: 'Clip art · Home & family', k: 'дім сімʼя родина візок собака серце торт пікнік', dir: '../thumbnail/clipart', i: ['house', 'stroller', 'dog', 'heart-balloon', 'birthday-cake', 'picnic-basket'] },
    { t: 'Clip art · Everyday', k: 'ноутбук навушники рослина годинник книжки телефон', dir: '../thumbnail/clipart', i: ['laptop', 'headphones', 'plant', 'alarm-clock', 'books', 'smartphone'] },
    { t: 'Clip art · Shopping & money', k: 'покупки продукти візок пакет кошик гроші монети картка гаманець', dir: '../thumbnail/clipart', i: ['shopping-cart', 'grocery-bag', 'fruit-basket', 'coins', 'credit-card', 'wallet'] },
    { t: 'Clip art · Nature', k: 'природа погода сонце дощ гори пальма хвиля ялина', dir: '../thumbnail/clipart', i: ['sun', 'rain-cloud', 'mountain', 'palm-tree', 'wave', 'pine-tree'] },
    { t: 'Clip art · Film photography', k: 'плівка фото камера обʼєктив штатив негатив', dir: '../thumbnail/clipart', i: ['film-roll', 'instant-camera', 'lens', 'tripod', 'negatives', 'rangefinder'] },
    { t: 'Family', k: 'сімʼя софійка дитина кіт', dir: '../thumbnail/stickers', i: ['sofia-photographer', 'sofia-serious', 'cat-sunbathing'] },
    { t: 'Cats', k: 'коти кіт котик мем', dir: '../thumbnail/stickers', i: ['cat-sunbathing', 'cat-shocked', 'cat-crying-thumbs-up', 'cat-sunglasses', 'cat-side-eye', 'cat-screaming', 'cat-loaf', 'cat-rich', 'cat-groceries', 'cat-biker', 'cat-photographer', 'cat-in-cart', 'cat-driver'] },
    { t: 'Moto & travel', k: 'мото мотоцикл подорож шолом валіза карта намет', dir: '../thumbnail/stickers', i: ['moto-adventure-bike', 'moto-helmet', 'travel-suitcase', 'travel-map', 'travel-campfire', 'travel-thermos', 'travel-mountains-badge', 'travel-compass'] },
    { t: 'Auto & road', k: 'авто машина дорога бензин кемпер', dir: '../thumbnail/stickers', i: ['auto-retro-car', 'auto-camper-van', 'auto-fuel-pump', 'auto-winding-road'] },
    { t: 'Groceries & money', k: 'продукти покупки гроші гаманець чек квитанція receipt візок', dir: '../thumbnail/stickers', i: ['shop-cart', 'shop-receipt', 'shop-receipt-simple', 'shop-veggie-bag', 'shop-price-tag', 'money-piggy-bank', 'money-wallet', 'money-flying-away', 'money-empty-wallet'] },
    { t: 'Film', k: 'плівка проявка бачок хімія', dir: '../film-dev/art', i: ['tank', 'canister', 'stopwatch', 'thermometer', 'developer', 'bleach', 'fixer', 'stabilizer', 'pour', 'drain', 'wash', 'drying', 'loading'] }
];

const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

function stickerFont(l) {
    return l.kind === 'icon' ? `${l.size}px "bootstrap-icons"` : `${l.size}px ${EMOJI_FONT}`;
}

function stickerBox(l) {
    measureCtx.font = stickerFont(l);
    setSpacing(measureCtx, 0);
    const m = measureCtx.measureText(l.glyph);
    // Zero is a real edge (many icons sit right on the baseline); only an empty measurement falls back.
    const empty = !(m.actualBoundingBoxLeft + m.actualBoundingBoxRight) || !(m.actualBoundingBoxAscent + m.actualBoundingBoxDescent);
    const left = empty ? 0 : m.actualBoundingBoxLeft;
    const right = empty ? l.size : m.actualBoundingBoxRight;
    const asc = empty ? l.size * 0.8 : m.actualBoundingBoxAscent;
    const desc = empty ? l.size * 0.2 : m.actualBoundingBoxDescent;
    const gw = Math.max(1, left + right);
    const gh = Math.max(1, asc + desc);
    const ol = l.outline * l.size;
    let bw = gw + ol * 2 + 4;
    let bh = gh + ol * 2 + 4;

    if (l.badge !== 'none') {
        bw = bh = Math.max(gw, gh) * (1 + l.badgePad * 2) + ol * 2;
    }

    return { left, right, asc, desc, gw, gh, bw, bh };
}

// An icon the same colour as its badge would vanish, so it switches to black or white.
function iconInk(l) {
    if (l.badge === 'none' || String(l.color).toLowerCase() !== String(l.badgeColor).toLowerCase()) {
        return l.color;
    }

    const [r, g, b] = hexToRgb(l.badgeColor);
    return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#111111' : '#ffffff';
}

let iconFontReady = false;

function stickerCanvas(l, s) {
    if (l.kind === 'icon' && !iconFontReady) {
        document.fonts.load('40px "bootstrap-icons"', l.glyph).then(() => {
            iconFontReady = true;
            fontsVersion++;
            textCache.clear();
            requestRender();
        });
    }

    const key = `${textKey(l)}|${s}|${fontsVersion}`;
    const hit = textCache.get(l.id);

    if (hit && hit.key === key) {
        return hit;
    }

    const box = stickerBox(l);
    const m = Math.ceil(l.size * 0.35 + l.shadow * l.size * 2 + 8);
    const W2 = (box.bw + m * 2) * s;
    const H2 = (box.bh + m * 2) * s;
    const canvas = canvasOf(W2, H2);
    const ctx = canvas.getContext('2d');
    const cx = m + box.bw / 2;
    const cy = m + box.bh / 2;

    // The glyph alone.
    const glyph = canvasOf(W2, H2);
    const g = glyph.getContext('2d');
    g.scale(s, s);
    g.font = stickerFont(l);
    g.textBaseline = 'alphabetic';
    g.textAlign = 'left';
    g.fillStyle = l.kind === 'icon' ? iconInk(l) : '#000000';
    g.fillText(l.glyph, cx - (box.right - box.left) / 2, cy + (box.asc - box.desc) / 2);

    // Die-cut outline: the glyph's silhouette stamped all around it.
    const art = canvasOf(W2, H2);
    const a = art.getContext('2d');

    if (l.outline > 0) {
        const sil = canvasOf(W2, H2);
        const sc = sil.getContext('2d');
        sc.drawImage(glyph, 0, 0);
        sc.globalCompositeOperation = 'source-in';
        sc.fillStyle = l.outlineColor;
        sc.fillRect(0, 0, W2, H2);
        const r = l.outline * l.size * s;

        for (let i = 0; i < 24; i++) {
            const t = (i / 24) * Math.PI * 2;
            a.drawImage(sil, Math.cos(t) * r, Math.sin(t) * r);
        }

        a.drawImage(sil, 0, 0);
    }

    a.drawImage(glyph, 0, 0);

    if (l.badge !== 'none') {
        ctx.save();
        ctx.scale(s, s);

        if (l.shadow > 0) {
            ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
            ctx.shadowBlur = l.shadow * l.size * s;
            ctx.shadowOffsetY = l.shadow * l.size * 0.3 * s;
        }

        ctx.fillStyle = l.badgeColor;
        ctx.beginPath();

        if (l.badge === 'circle') {
            ctx.arc(cx, cy, box.bw / 2, 0, Math.PI * 2);
        } else {
            addRoundRect(ctx, m, m, box.bw, box.bh, box.bw * 0.22);
        }

        ctx.fill();
        ctx.restore();
        ctx.drawImage(art, 0, 0);
    } else {
        ctx.save();

        if (l.shadow > 0) {
            ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
            ctx.shadowBlur = l.shadow * l.size * s;
            ctx.shadowOffsetY = l.shadow * l.size * 0.3 * s;
        }

        ctx.drawImage(art, 0, 0);
        ctx.restore();
    }

    const out = { key, canvas, m, box };
    textCache.set(l.id, out);
    return out;
}

// Bootstrap Icons glyphs, read from the icon font's CSS so names stay names.
const iconChars = new Map();

function iconChar(name) {
    if (!iconChars.has(name)) {
        const i = document.createElement('i');
        i.className = `bi bi-${name}`;
        i.style.position = 'absolute';
        i.style.visibility = 'hidden';
        document.body.append(i);
        const content = getComputedStyle(i, '::before').content;
        i.remove();
        const ch = content && content !== 'none' && content !== 'normal' ? content.replace(/^["']|["']$/g, '') : '';
        iconChars.set(name, ch);
    }

    return iconChars.get(name);
}

/* ---------------------------------------------------------------- layers */

function drawShapeLayer(ctx, l, s) {
    const { w, h } = l;
    ctx.save();

    if (l.shadow > 0) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
        ctx.shadowBlur = l.shadow * s;
        ctx.shadowOffsetY = l.shadow * 0.3 * s;
    }

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (l.shape === 'scribble') {
        const R = rng(l.seed);
        const a0 = R() * Math.PI * 2;
        const turns = 1.8 + R() * 0.15;
        const steps = 120;
        ctx.beginPath();

        for (let k = 0; k <= steps; k++) {
            const t = k / steps;
            const a = a0 + t * turns * Math.PI * 2;
            const wob = 1 + Math.sin(a * 3 + l.seed) * 0.015 + (t - 0.5) * 0.09;
            const x = Math.cos(a) * (w / 2) * wob;
            const y = Math.sin(a) * (h / 2) * wob;

            if (k) {
                ctx.lineTo(x, y);
            } else {
                ctx.moveTo(x, y);
            }
        }

        ctx.strokeStyle = l.stroke;
        ctx.lineWidth = Math.max(1, l.strokeW);
        ctx.stroke();
        ctx.restore();
        return;
    }

    if (STROKE_SHAPES.includes(l.shape) && l.shape !== 'scribble') {
        const R = rng(l.seed);
        const j = () => (R() - 0.5) * Math.min(w, h) * 0.06;
        const lw = Math.max(1, l.strokeW);
        ctx.strokeStyle = l.stroke;
        ctx.lineWidth = lw;
        ctx.beginPath();

        if (l.shape === 'arrowline') {
            // Along the layer's x axis, tail at the left, head at the right, bowed by `bend`.
            const x0 = -w / 2 + lw / 2;
            const x1 = w / 2 - lw / 2;
            const cyp = -(l.bend ?? 0.3) * h + j() * 0.5;
            const head = Math.min(w * 0.35, lw * 3.2 + 18);
            ctx.moveTo(x0, 0);
            ctx.quadraticCurveTo(j() * 0.5, cyp, x1, 0);
            const back = Math.atan2(cyp, -x1);
            const tip = [x1, 0];
            const wing = (da) => [x1 + Math.cos(back + da) * head, Math.sin(back + da) * head];

            if (l.head === 'filled') {
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(x1 + Math.cos(back) * -lw * 0.6, Math.sin(back) * -lw * 0.6);
                ctx.lineTo(...wing(-0.45));
                ctx.lineTo(...wing(0.45));
                ctx.closePath();
                ctx.fillStyle = l.stroke;
                ctx.fill();
                ctx.stroke();
                ctx.restore();
                return;
            }

            ctx.moveTo(...wing(-0.5));
            ctx.lineTo(...tip);
            ctx.lineTo(...wing(0.5));
        } else if (l.shape === 'scribblebox') {
            // Two quick passes around the box, corners overshooting a little like a marker.
            for (let pass = 0; pass < 2; pass++) {
                const o = pass * lw * 0.4;
                const c = [[-w / 2 + j(), -h / 2 + j() - o], [w / 2 + j() + o, -h / 2 + j()], [w / 2 + j(), h / 2 + j() + o], [-w / 2 + j() - o, h / 2 + j()]];
                ctx.moveTo(c[0][0] - lw * 0.6, c[0][1]);

                for (let i = 1; i <= 4; i++) {
                    const [x, y] = c[i % 4];
                    ctx.lineTo(x + (i === 4 ? lw * 0.8 : 0), y);
                }

                if (pass === 0 && R() < 0.5) {
                    break;
                }
            }
        } else if (l.shape === 'curved') {
            const x0 = -w / 2 + lw;
            const y0 = h / 2 - lw;
            const x1 = w / 2 - lw;
            const y1 = -h / 2 + lw * 1.5;
            const cxp = -w * 0.15 + j();
            const cyp = -h * 0.55 + j();
            ctx.moveTo(x0, y0);
            ctx.quadraticCurveTo(cxp, cyp, x1, y1);
            const tx = x1 - cxp;
            const ty = y1 - cyp;
            const tl = Math.hypot(tx, ty) || 1;
            const head = Math.min(w, h) * 0.32 + lw;
            const back = Math.atan2(-ty / tl, -tx / tl);

            for (const da of [-0.5, 0.5]) {
                ctx.moveTo(x1, y1);
                ctx.lineTo(x1 + Math.cos(back + da) * head, y1 + Math.sin(back + da) * head);
            }
        } else if (l.shape === 'underline') {
            ctx.moveTo(-w / 2, -h * 0.15 + j());
            ctx.quadraticCurveTo(0, -h * 0.35 + j(), w / 2, -h * 0.25 + j());
            ctx.quadraticCurveTo(w * 0.1, -h * 0.05, -w * 0.38, h * 0.3 + j());
            ctx.quadraticCurveTo(0, h * 0.12, w * 0.42, h * 0.2 + j());
        } else if (l.shape === 'cross') {
            ctx.moveTo(-w / 2 + j(), -h / 2 + j());
            ctx.quadraticCurveTo(j(), j(), w / 2 + j(), h / 2 + j());
            ctx.moveTo(w / 2 + j(), -h / 2 + j());
            ctx.quadraticCurveTo(j(), j(), -w / 2 + j(), h / 2 + j());
        } else if (l.shape === 'bolt') {
            // A jagged lightning line top to bottom: splits the frame into "this" vs "that".
            const zig = [[0.1, -0.5], [-0.12, -0.18], [0.14, -0.06], [-0.1, 0.22], [0.12, 0.3], [-0.08, 0.5]];
            zig.forEach(([fx, fy], i) => {
                const x = fx * w;
                const y = fy * h;

                if (i) {
                    ctx.lineTo(x, y);
                } else {
                    ctx.moveTo(x, y);
                }
            });
        } else if (l.shape === 'tick') {
            // One clean stroke: short leg down, long leg up. No wobble, no curl.
            ctx.moveTo(-w / 2 + lw, h * 0.02);
            ctx.lineTo(-w * 0.14, h / 2 - lw);
            ctx.lineTo(w / 2 - lw, -h / 2 + lw);
        } else {
            ctx.moveTo(-w / 2 + lw, h * 0.05);
            ctx.quadraticCurveTo(-w * 0.3, h * 0.2, -w * 0.12, h / 2 - lw);
            ctx.quadraticCurveTo(w * 0.05, -h * 0.1, w / 2 - lw, -h / 2 + lw);
        }

        ctx.stroke();
        ctx.restore();
        return;
    }

    ctx.beginPath();

    if (l.shape === 'sparkle') {
        const p = [[0, -h / 2], [w / 2, 0], [0, h / 2], [-w / 2, 0]];
        ctx.moveTo(...p[0]);

        for (let i = 1; i <= 4; i++) {
            ctx.quadraticCurveTo(0, 0, ...p[i % 4]);
        }

        ctx.closePath();
    } else if (l.shape === 'burst') {
        const n = 16;

        for (let i = 0; i < n * 2; i++) {
            const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
            const k = i % 2 ? 0.74 : 1;
            const x = Math.cos(a) * (w / 2) * k;
            const y = Math.sin(a) * (h / 2) * k;

            if (i) {
                ctx.lineTo(x, y);
            } else {
                ctx.moveTo(x, y);
            }
        }

        ctx.closePath();
    } else if (l.shape === 'ellipse') {
        ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
    } else if (l.shape === 'arrow') {
        const head = Math.min(w * 0.45, h);
        const shaft = h * 0.42;
        ctx.moveTo(-w / 2, -shaft / 2);
        ctx.lineTo(w / 2 - head, -shaft / 2);
        ctx.lineTo(w / 2 - head, -h / 2);
        ctx.lineTo(w / 2, 0);
        ctx.lineTo(w / 2 - head, h / 2);
        ctx.lineTo(w / 2 - head, shaft / 2);
        ctx.lineTo(-w / 2, shaft / 2);
        ctx.closePath();
    } else {
        addRoundRect(ctx, -w / 2, -h / 2, w, h, l.radius);
    }

    if (l.fillOn) {
        ctx.fillStyle = l.fill;
        ctx.fill();
        ctx.shadowColor = 'transparent';
    }

    if (l.strokeW > 0) {
        ctx.strokeStyle = l.stroke;
        ctx.lineWidth = l.strokeW;
        ctx.stroke();
    }

    ctx.restore();
}

function shapeFromDrag(l, p0, p, square) {
    const dx = p.x - p0.x;
    const dy = p.y - p0.y;

    if (l.shape === 'arrowline') {
        const len = Math.hypot(dx, dy);
        Object.assign(l, { x: (p0.x + p.x) / 2, y: (p0.y + p.y) / 2, w: Math.max(20, len), h: Math.max(40, len * 0.3), rot: (Math.atan2(dy, dx) * 180) / Math.PI });
    } else {
        let w = Math.abs(dx);
        let h = Math.abs(dy);

        if (square) {
            w = h = Math.max(w, h);
        }

        // Ring a little wider than the box you dragged, so it goes around the thing.
        const grow = l.shape === 'scribble' ? 1.12 : 1.04;
        Object.assign(l, { x: p0.x + (Math.sign(dx) * w) / 2, y: p0.y + (Math.sign(dy) * h) / 2, w: Math.max(20, w * grow), h: Math.max(20, h * grow), rot: 0 });
    }
}
