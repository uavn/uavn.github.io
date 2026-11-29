'use strict';

/*
 * Video Track — text and pictures pinned to things in a video.
 *
 * Every layer has an anchor. The anchor either stays put, follows a tracked
 * target (patch tracking with normalised cross-correlation, coarse to fine),
 * or both, and on top of that it can drift at a set speed in a set direction.
 * The item sits at an offset from its anchor, optionally with a leader line.
 * All positions are in the video's own pixels; the preview and the export
 * draw the same scene at different scales.
 *
 * The text look (fonts, backgrounds, outlines…) comes from text-engine.js,
 * shared with ../thumbnail.
 */

const S = {
    video: null,
    url: '',
    name: '',
    sig: '',
    vw: 1280,
    vh: 720,
    duration: 0,
    fps: 30,
    layers: [],
    selectedId: null,
    tool: 'select',
    targetKind: 'object',
    tracking: null,
    exporting: null,
    drag: null,
    view: { ox: 0, oy: 0, k: 1, dpr: 1, cw: 0, ch: 0 }
};

const images = new Map();
const canvas = $('canvas');
const ctx = canvas.getContext('2d');
const tl = $('timeline');
const tctx = tl.getContext('2d');

/* ---------------------------------------------------------------- layers */

function baseLayer(type) {
    return {
        id: uid(), type, name: '',
        x: S.vw / 2, y: S.vh / 2, ox: 0, oy: 0, rot: 0, opacity: 1, hidden: false,
        start: 0, end: null, fade: 0,
        follow: 'xy', fixX: S.vw / 2, fixY: S.vh / 2, followScale: false, smooth: 2,
        line: false, lineColor: '#ffffff', lineWidth: Math.max(2, Math.round(S.vh / 300)), dot: true,
        speed: 0, angle: 0, wrap: false,
        float: false, floatWin: 0.5,
        track: null
    };
}

function makeText(over = {}) {
    return {
        ...baseLayer('text'),
        text: 'Text', font: 'futura', size: Math.round((S.vh * 92) / 720), upper: false, align: 'center', spacing: 0, lineHeight: 1.05,
        fill: 'solid', color: '#ffffff', color2: '#f5a500',
        stroke: 0, strokeColor: '#000000',
        shadow: 0, shadowOffset: 0.04, shadowColor: '#000000', shadowAlpha: 0.6,
        bg: 'none', bgColor: '#f5a500', bgColor2: '#000000', padX: 0.4, padY: 0.2, radius: 0.12, seed: newSeed(),
        distress: 0,
        ...over
    };
}

function makeImage(over = {}) {
    return {
        ...baseLayer('image'),
        name: 'Picture', imageId: '', w: S.vw * 0.25, h: S.vw * 0.25, aspect: 1, flip: false,
        border: 0, borderColor: '#ffffff', radius: 0, shadow: 0,
        ...over
    };
}

// Sizes follow ../thumbnail, which designs at 720 px tall.
const px720 = v => Math.round((v * S.vh) / 720);

function makeSticker(over = {}) {
    return {
        ...baseLayer('sticker'),
        kind: 'emoji', glyph: '📷', icon: '', size: px720(150), color: '#f5a500',
        outline: 0, outlineColor: '#ffffff', shadow: 0, badge: 'none', badgeColor: '#f5a500', badgePad: 0.22,
        ...over
    };
}

function makeShape(over = {}) {
    return {
        ...baseLayer('shape'),
        name: 'Shape', shape: 'scribble', w: px720(360), h: px720(220), bend: 0.3, head: 'open',
        fillOn: false, fill: '#f5a500', strokeW: px720(12), stroke: '#f5a500', radius: px720(18), shadow: 0, seed: newSeed(),
        ...over
    };
}

// Fields that move or time a layer don't change how its text looks.
['float', 'floatWin', 'ox', 'oy', 'start', 'end', 'fade', 'follow', 'fixX', 'fixY', 'followScale', 'smooth', 'line', 'lineColor', 'lineWidth', 'dot', 'speed', 'angle', 'wrap', 'track']
    .forEach(k => TEXT_KEY_SKIP.add(k));

function defaultFor(target, key) {
    const make = { text: makeText, image: makeImage, sticker: makeSticker, shape: makeShape }[target.type];
    return make ? getPath(make(), key) : undefined;
}

function selected() {
    return S.layers.find(l => l.id === S.selectedId) || null;
}

function layerName(l) {
    if (l.type === 'text') {
        return l.name || l.text.split('\n')[0].trim() || 'Text';
    }

    if (l.type === 'sticker') {
        return l.name || (l.kind === 'icon' ? l.icon.replace(/-fill$/, '').replace(/-/g, ' ') : `Emoji ${l.glyph}`);
    }

    if (l.type === 'shape') {
        return l.name && l.name !== 'Shape' ? l.name : (GRAPHIC_SHAPES.find(([k]) => k === l.shape) || [0, 'Shape'])[1];
    }

    return l.name || 'Picture';
}

/* ---------------------------------------------------------------- time */

const frameCount = () => Math.max(1, Math.floor(S.duration * S.fps + 1e-6));
const frameAt = t => clamp(Math.floor(t * S.fps + 1e-4), 0, frameCount() - 1);
const timeOfFrame = f => Math.min((f + 0.5) / S.fps, Math.max(0, S.duration - 0.0005));
const now = () => (S.video ? S.video.currentTime : 0);

function fmtTime(t) {
    const m = Math.floor(t / 60);
    const s = t - m * 60;
    return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
}

function once(target, ev) {
    return new Promise(res => target.addEventListener(ev, res, { once: true }));
}

async function seekTo(t) {
    const v = S.video;

    if (Math.abs(v.currentTime - t) < 1e-6 && !v.seeking) {
        return;
    }

    const done = once(v, 'seeked');
    v.currentTime = t;
    await done;
}

const seekFrame = f => seekTo(timeOfFrame(clamp(f, 0, frameCount() - 1)));

/* ---------------------------------------------------------------- track data */

const sortedCache = new Map();

function trackFrames(l) {
    const tr = l.track;

    if (!tr) {
        return [];
    }

    const hit = sortedCache.get(l.id);

    if (hit && hit.v === tr.v && hit.tr === tr) {
        return hit.arr;
    }

    const arr = Object.keys(tr.samples).map(Number).sort((a, b) => a - b);
    sortedCache.set(l.id, { v: tr.v, tr, arr });
    return arr;
}

function touchTrack(l) {
    l.track.v = (l.track.v || 0) + 1;
}

// Speed (px per frame) over the last or first dozen samples, by least squares.
const speedCache = new Map();

function endSpeed(l, atEnd) {
    const key = `${l.id}|${atEnd}`;
    const hit = speedCache.get(key);

    if (hit && hit.v === l.track.v && hit.tr === l.track) {
        return hit.val;
    }

    const val = endSpeedRaw(l, atEnd);
    speedCache.set(key, { v: l.track.v, tr: l.track, val });
    return val;
}

function endSpeedRaw(l, atEnd) {
    const arr = trackFrames(l);
    const sm = l.track.samples;
    const part = atEnd ? arr.slice(-12) : arr.slice(0, 12);

    if (part.length < 3) {
        return [0, 0];
    }

    const mf = part.reduce((a, f) => a + f, 0) / part.length;
    const mx = part.reduce((a, f) => a + sm[f][0], 0) / part.length;
    const my = part.reduce((a, f) => a + sm[f][1], 0) / part.length;
    let sff = 0;
    let sfx = 0;
    let sfy = 0;

    for (const f of part) {
        sff += (f - mf) ** 2;
        sfx += (f - mf) * (sm[f][0] - mx);
        sfy += (f - mf) * (sm[f][1] - my);
    }

    return sff ? [sfx / sff, sfy / sff] : [0, 0];
}

/*
 * The tracked point at a frame: exact, between two samples, or past the
 * ends. Past an end it stays put, unless the target left the frame there:
 * then it keeps going the way it was going, so whatever follows it slides
 * out of the frame (or in, before the start) with it.
 */
function rawAt(l, f) {
    const arr = trackFrames(l);
    const sm = l.track.samples;

    if (!arr.length) {
        return null;
    }

    if (f <= arr[0]) {
        const p = sm[arr[0]];

        if (l.track.exitStart && f < arr[0]) {
            const [vx, vy] = endSpeed(l, false);
            return [p[0] + vx * (f - arr[0]), p[1] + vy * (f - arr[0]), p[2]];
        }

        return p;
    }

    if (f >= arr[arr.length - 1]) {
        const p = sm[arr[arr.length - 1]];

        if (l.track.exitEnd && f > arr[arr.length - 1]) {
            const [vx, vy] = endSpeed(l, true);
            const d = f - arr[arr.length - 1];
            return [p[0] + vx * d, p[1] + vy * d, p[2]];
        }

        return p;
    }

    let lo = 0;
    let hi = arr.length - 1;

    while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;

        if (arr[mid] <= f) {
            lo = mid;
        } else {
            hi = mid;
        }
    }

    const a = sm[arr[lo]];

    if (arr[lo] === f) {
        return a;
    }

    const b = sm[arr[hi]];
    const k = (f - arr[lo]) / (arr[hi] - arr[lo]);
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function anchorAt(l, f, smooth = true) {
    let x = l.x;
    let y = l.y;
    let s = 1;
    const tracked = l.track && trackFrames(l).length;

    if (tracked) {
        const n = smooth ? Math.round(l.smooth) : 0;

        if (n > 0) {
            let sx = 0;
            let sy = 0;
            let ss = 0;
            let cnt = 0;
            const last = frameCount() - 1;

            for (let g = Math.max(0, f - n); g <= Math.min(last, f + n); g++) {
                const p = rawAt(l, g);
                sx += p[0];
                sy += p[1];
                ss += p[2];
                cnt++;
            }

            x = sx / cnt;
            y = sy / cnt;
            s = ss / cnt;
        } else {
            [x, y, s] = rawAt(l, f);
        }

        if (l.float && l.track.kind === 'surface') {
            [x, y] = floatAt(l, f, x, y);
        }

        if (l.follow === 'x') {
            y = l.fixY;
        } else if (l.follow === 'y') {
            x = l.fixX;
        }
    }

    return { x, y, s, tracked: !!tracked };
}

/*
 * Float in place: the water's own flow (its average over floatWin seconds
 * either way) is taken out, leaving the bobbing of the waves around where the
 * target was picked.
 */
function floatAt(l, f, x, y) {
    const arr = trackFrames(l);
    const home = rawAt(l, l.track.keys.length ? Math.min(...l.track.keys) : arr[0]);
    const W = Math.max(1, Math.round(S.fps * (l.floatWin || 0.5)));
    const a = Math.max(arr[0], f - W);
    const b = Math.min(arr[arr.length - 1], f + W);
    let sx = 0;
    let sy = 0;
    let n = 0;

    for (let g = a; g <= b; g++) {
        const p = rawAt(l, g);
        sx += p[0];
        sy += p[1];
        n++;
    }

    if (!n) {
        return [home[0], home[1]];
    }

    return [home[0] + x - sx / n, home[1] + y - sy / n];
}

/* ---------------------------------------------------------------- geometry */

function itemSize(l) {
    if (l.type === 'text') {
        const b = textBox(l);
        return { w: b.bw, h: b.bh };
    }

    if (l.type === 'sticker') {
        const b = stickerBox(l);
        return { w: b.bw, h: b.bh };
    }

    return { w: l.w, h: l.h };
}

// Where a layer is at time t: anchor, item centre, scale, rotation, opacity.
function placeAt(l, t) {
    const f = frameAt(t);
    const a = anchorAt(l, f);
    const sc = l.followScale && a.tracked ? a.s : 1;
    const dt = Math.max(0, t - l.start);
    const rad = (l.angle * Math.PI) / 180;
    const dx = Math.cos(rad) * l.speed * dt;
    const dy = Math.sin(rad) * l.speed * dt;
    let ax = a.x + dx;
    let ay = a.y + dy;
    let cx = ax + l.ox * sc;
    let cy = ay + l.oy * sc;
    const { w, h } = itemSize(l);

    // Wrap around: whatever leaves one edge comes back in at the other, like a news ticker.
    if (l.wrap && l.speed > 0) {
        const spanX = S.vw + w * sc;
        const spanY = S.vh + h * sc;
        const nx = ((cx + (w * sc) / 2) % spanX + spanX) % spanX - (w * sc) / 2;
        const ny = ((cy + (h * sc) / 2) % spanY + spanY) % spanY - (h * sc) / 2;
        ax += nx - cx;
        ay += ny - cy;
        cx = nx;
        cy = ny;
    }

    const end = l.end == null ? S.duration : l.end;
    const visible = !l.hidden && t >= l.start - 1e-6 && t <= end + 1e-6;
    let alpha = l.opacity;

    if (l.fade > 0) {
        alpha *= clamp01(Math.min((t - l.start) / l.fade, (end - t) / l.fade));
    }

    return { ax, ay, cx, cy, sc, w: w * sc, h: h * sc, rot: (l.rot * Math.PI) / 180, alpha, visible, tracked: a.tracked, as: a.s };
}

function toLocal(p, g) {
    const c = Math.cos(-g.rot);
    const s = Math.sin(-g.rot);
    const dx = p.x - g.cx;
    const dy = p.y - g.cy;
    return { x: dx * c - dy * s, y: dx * s + dy * c };
}

function hitItem(l, p, t, pad = 0) {
    const g = placeAt(l, t);

    if (!g.visible) {
        return false;
    }

    const q = toLocal(p, g);
    return Math.abs(q.x) <= g.w / 2 + pad && Math.abs(q.y) <= g.h / 2 + pad;
}

/* ---------------------------------------------------------------- drawing */

// Text is rendered at a stepped scale so following a target's size doesn't redraw it every frame.
const stepScale = s => 2 ** (Math.ceil(Math.log2(Math.max(0.05, s)) * 4) / 4);

function drawItem(c, l, g, s) {
    c.save();
    c.globalAlpha = g.alpha;
    c.translate(g.cx, g.cy);
    c.rotate(g.rot);
    c.scale(g.sc, g.sc);

    if (l.type === 'text') {
        const t = textCanvas(l, stepScale(s * g.sc));
        const { bw, bh } = t.box;
        c.imageSmoothingQuality = 'high';
        c.drawImage(t.canvas, -bw / 2 - t.m, -bh / 2 - t.m, bw + t.m * 2, bh + t.m * 2);
    } else if (l.type === 'sticker') {
        const t = stickerCanvas(l, stepScale(s * g.sc));
        const { bw, bh } = t.box;
        c.imageSmoothingQuality = 'high';
        c.drawImage(t.canvas, -bw / 2 - t.m, -bh / 2 - t.m, bw + t.m * 2, bh + t.m * 2);
    } else if (l.type === 'shape') {
        drawShapeLayer(c, l, s * g.sc);
    } else {
        drawPicture(c, l, s * g.sc);
    }

    c.restore();
}

function drawPicture(c, l, s) {
    const img = images.get(l.imageId);
    const { w, h } = l;
    const b = l.border;
    const r = l.radius * Math.min(w, h);

    if (!img) {
        c.fillStyle = 'rgba(255, 255, 255, 0.1)';
        c.fillRect(-w / 2, -h / 2, w, h);
        return;
    }

    if (l.shadow > 0 || b > 0) {
        c.save();

        if (l.shadow > 0) {
            c.shadowColor = 'rgba(0, 0, 0, 0.55)';
            c.shadowBlur = l.shadow * s;
            c.shadowOffsetY = l.shadow * 0.35 * s;
        }

        if (b > 0 || r > 0) {
            c.fillStyle = b > 0 ? l.borderColor : '#000000';
            rr(c, -w / 2 - b, -h / 2 - b, w + b * 2, h + b * 2, r + (r ? b : 0));
            c.fill();
        } else {
            // A plain cut-out casts a shadow in its own shape.
            if (l.flip) {
                c.scale(-1, 1);
            }

            c.drawImage(img.src, -w / 2, -h / 2, w, h);
            c.restore();
            return;
        }

        c.restore();
    }

    c.save();

    if (r > 0) {
        rr(c, -w / 2, -h / 2, w, h, r);
        c.clip();
    }

    if (l.flip) {
        c.scale(-1, 1);
    }

    c.imageSmoothingQuality = 'high';
    c.drawImage(img.src, -w / 2, -h / 2, w, h);
    c.restore();
}

// The leader line runs from the anchor to the edge of the item.
function drawLine(c, l, g) {
    const d = { x: g.ax - g.cx, y: g.ay - g.cy };
    const cs = Math.cos(-g.rot);
    const sn = Math.sin(-g.rot);
    const lx = d.x * cs - d.y * sn;
    const ly = d.x * sn + d.y * cs;
    const k = Math.min(Math.abs(lx) > 1e-6 ? g.w / 2 / Math.abs(lx) : Infinity, Math.abs(ly) > 1e-6 ? g.h / 2 / Math.abs(ly) : Infinity);

    if (k >= 1) {
        return;
    }

    const ex = g.cx + d.x * k;
    const ey = g.cy + d.y * k;
    const lw = l.lineWidth * (l.followScale ? g.sc : 1);
    c.save();
    c.globalAlpha = g.alpha;
    c.strokeStyle = l.lineColor;
    c.fillStyle = l.lineColor;
    c.lineWidth = lw;
    c.lineCap = 'round';
    c.shadowColor = 'rgba(0, 0, 0, 0.5)';
    c.shadowBlur = lw * 1.5;
    c.beginPath();
    c.moveTo(ex, ey);
    c.lineTo(g.ax, g.ay);
    c.stroke();

    if (l.dot) {
        c.beginPath();
        c.arc(g.ax, g.ay, lw * 2, 0, Math.PI * 2);
        c.fill();
    }

    c.restore();
}

// The scene in video pixels; s is how many device pixels one video pixel covers.
function drawScene(c, t, s) {
    for (const l of S.layers) {
        const g = placeAt(l, t);

        if (!g.visible || g.alpha <= 0) {
            continue;
        }

        if (l.line) {
            drawLine(c, l, g);
        }

        drawItem(c, l, g, s);
    }
}

function layoutCanvas() {
    const vp = $('viewport');
    const r = vp.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const cw = Math.max(1, r.width);
    const ch = Math.max(1, r.height);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    // A margin around the frame, so things outside it can be seen and grabbed.
    const pad = Math.max(16, Math.min(cw, ch) * 0.07);
    const k = Math.min((cw - pad * 2) / S.vw, (ch - pad * 2) / S.vh);
    S.view = { k, dpr, cw, ch, ox: (cw - S.vw * k) / 2, oy: (ch - S.vh * k) / 2 };
    layoutTimeline();
    requestRender();
}

let dirty = true;

function requestRender() {
    dirty = true;
}

function paint() {
    const { k, dpr, ox, oy, cw, ch } = S.view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    if (!S.video || !S.video.videoWidth) {
        paintTimeline();
        return;
    }

    if (S.exporting) {
        ctx.drawImage(S.exporting.canvas, ox, oy, S.vw * k, S.vh * k);
        paintTimeline();
        return;
    }

    const t = now();
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(k, k);
    ctx.drawImage(S.video, 0, 0, S.vw, S.vh);
    drawScene(ctx, t, k * dpr);
    ctx.restore();
    // Outside the frame is shown dimmed: it won't be in the video.
    ctx.save();
    ctx.fillStyle = 'rgba(3, 6, 4, 0.5)';
    ctx.beginPath();
    ctx.rect(0, 0, cw, ch);
    ctx.rect(ox, oy, S.vw * k, S.vh * k);
    ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(57, 255, 136, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox - 0.5, oy - 0.5, S.vw * k + 1, S.vh * k + 1);
    ctx.restore();
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(k, k);
    drawOverlay(t);
    ctx.restore();
    paintTimeline();
    updateTimecode();
}

// Editing marks: the target box, the track path, the anchor dot, the item's frame.
function drawOverlay(t) {
    const { k } = S.view;
    const px = 1 / k;
    const l = selected();
    const d = S.drag;

    if (d?.mode === 'pick') {
        ctx.strokeStyle = '#39ff88';
        ctx.lineWidth = 2 * px;
        ctx.setLineDash([6 * px, 4 * px]);
        ctx.strokeRect(Math.min(d.x0, d.x1), Math.min(d.y0, d.y1), Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
        ctx.setLineDash([]);
    }

    if (!l || S.tool === 'pick' && !S.tracking) {
        return;
    }

    const g = placeAt(l, t);
    const f = frameAt(t);

    if (l.track) {
        const arr = trackFrames(l);
        const from = f - Math.round(S.fps * 3);
        const to = f + Math.round(S.fps * 3);
        ctx.strokeStyle = 'rgba(57, 255, 136, 0.55)';
        ctx.lineWidth = 1.5 * px;
        ctx.beginPath();
        let started = false;

        for (const fr of arr) {
            if (fr < from || fr > to) {
                continue;
            }

            const p = l.track.samples[fr];

            if (started) {
                ctx.lineTo(p[0], p[1]);
            } else {
                ctx.moveTo(p[0], p[1]);
                started = true;
            }
        }

        ctx.stroke();
        ctx.fillStyle = '#ffd400';

        for (const kf of l.track.keys) {
            if (kf < from || kf > to) {
                continue;
            }

            const p = l.track.samples[kf];

            if (p) {
                ctx.save();
                ctx.translate(p[0], p[1]);
                ctx.rotate(Math.PI / 4);
                ctx.fillRect(-3 * px, -3 * px, 6 * px, 6 * px);
                ctx.restore();
            }
        }

        // The box being tracked, at its tracked size.
        const raw = anchorAt(l, f, false);
        const bw = l.track.bw * raw.s;
        const bh = l.track.bh * raw.s;
        // Green where tracked, amber where it is carried along its path, red where only held.
        const outside = !arr.length || f < arr[0] || f > arr[arr.length - 1];
        const carried = outside ? (f > arr[arr.length - 1] ? l.track.exitEnd : l.track.exitStart) : !!rawAt(l, f)[3] || !!l.track.samples[f]?.[3];
        ctx.strokeStyle = carried ? '#ffb020' : outside ? '#ff4f6d' : 'rgba(57, 255, 136, 0.9)';
        ctx.lineWidth = 1.5 * px;
        ctx.setLineDash([5 * px, 4 * px]);
        ctx.strokeRect(raw.x - bw / 2, raw.y - bh / 2, bw, bh);
        ctx.setLineDash([]);
    }

    // Drift direction.
    if (l.speed > 0) {
        const rad = (l.angle * Math.PI) / 180;
        const len = 60 * px;
        const ex = g.cx + Math.cos(rad) * len;
        const ey = g.cy + Math.sin(rad) * len;
        ctx.strokeStyle = '#00c2d1';
        ctx.fillStyle = '#00c2d1';
        ctx.lineWidth = 2 * px;
        ctx.beginPath();
        ctx.moveTo(g.cx, g.cy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(ex + Math.cos(rad) * 8 * px, ey + Math.sin(rad) * 8 * px);
        ctx.lineTo(ex + Math.cos(rad + 2.4) * 8 * px, ey + Math.sin(rad + 2.4) * 8 * px);
        ctx.lineTo(ex + Math.cos(rad - 2.4) * 8 * px, ey + Math.sin(rad - 2.4) * 8 * px);
        ctx.fill();
    }

    // The item's frame.
    ctx.save();
    ctx.translate(g.cx, g.cy);
    ctx.rotate(g.rot);
    ctx.strokeStyle = g.visible ? 'rgba(255, 255, 255, 0.85)' : 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 1 * px;
    ctx.setLineDash([4 * px, 3 * px]);
    ctx.strokeRect(-g.w / 2, -g.h / 2, g.w, g.h);
    ctx.setLineDash([]);
    ctx.restore();

    // Resize corner and rotate dot.
    if (g.visible && S.tool === 'select') {
        const h = handlesOf(l, t);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
        ctx.lineWidth = 1 * px;
        ctx.beginPath();
        const top = { x: g.cx + Math.sin(g.rot) * (g.h / 2), y: g.cy - Math.cos(g.rot) * (g.h / 2) };
        ctx.moveTo(top.x, top.y);
        ctx.lineTo(h.rotate.x, h.rotate.y);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#001a0a';
        ctx.lineWidth = 1.5 * px;
        ctx.fillRect(h.scale.x - 5 * px, h.scale.y - 5 * px, 10 * px, 10 * px);
        ctx.strokeRect(h.scale.x - 5 * px, h.scale.y - 5 * px, 10 * px, 10 * px);
        ctx.beginPath();
        ctx.arc(h.rotate.x, h.rotate.y, 5 * px, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
    }

    if (showsAnchor(l)) {
        ctx.strokeStyle = 'rgba(57, 255, 136, 0.5)';
        ctx.lineWidth = 1 * px;
        ctx.beginPath();
        ctx.moveTo(g.ax, g.ay);
        ctx.lineTo(g.cx, g.cy);
        ctx.stroke();
        ctx.fillStyle = '#001a0a';
        ctx.strokeStyle = '#39ff88';
        ctx.lineWidth = 2 * px;
        ctx.beginPath();
        ctx.arc(g.ax, g.ay, 7 * px, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(g.ax - 4 * px, g.ay);
        ctx.lineTo(g.ax + 4 * px, g.ay);
        ctx.moveTo(g.ax, g.ay - 4 * px);
        ctx.lineTo(g.ax, g.ay + 4 * px);
        ctx.stroke();
    }
}

const showsAnchor = l => !!(l.track || l.line);

function loop() {
    if (dirty || (S.video && !S.video.paused)) {
        dirty = false;
        paint();
    }

    requestAnimationFrame(loop);
}

/* ---------------------------------------------------------------- timeline */

const TL = { ruler: 24, row: 20, label: 0 };

function layoutTimeline() {
    const wrap = $('timeline-wrap');
    const dpr = window.devicePixelRatio || 1;
    const w = wrap.clientWidth;
    const h = TL.ruler + Math.max(2, S.layers.length) * TL.row + 6;
    tl.style.height = `${h}px`;
    tl.width = Math.round(w * dpr);
    tl.height = Math.round(h * dpr);
}

const tlX = t => 12 + (t / (S.duration || 1)) * (tl.clientWidth - 24);
const tlT = x => clamp(((x - 12) / (tl.clientWidth - 24)) * (S.duration || 0), 0, S.duration || 0);

function paintTimeline() {
    const dpr = window.devicePixelRatio || 1;
    const w = tl.clientWidth;
    const h = tl.clientHeight;

    if (tl.height !== Math.round(h * dpr) || tl.width !== Math.round(w * dpr)) {
        tl.width = Math.round(w * dpr);
        tl.height = Math.round(h * dpr);
    }

    const c = tctx;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);

    if (!S.duration) {
        return;
    }

    // Ruler.
    c.fillStyle = '#3d7552';
    c.font = '10px "JetBrains Mono", monospace';
    c.textBaseline = 'middle';
    const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
    const step = steps.find(s => (s / S.duration) * (w - 24) > 60) || 600;

    for (let t = 0; t <= S.duration + 1e-6; t += step) {
        const x = tlX(t);
        c.fillRect(x, 16, 1, 8);
        c.fillText(fmtTime(t).replace(/\.00$/, ''), x + 3, 9);
    }

    // Rows, top of the list first.
    const order = [...S.layers].reverse();
    order.forEach((l, i) => {
        const y = TL.ruler + i * TL.row;
        const sel = l.id === S.selectedId;

        if (sel) {
            c.fillStyle = 'rgba(57, 255, 136, 0.06)';
            c.fillRect(0, y, w, TL.row);
        }

        const end = l.end == null ? S.duration : l.end;
        const x0 = tlX(l.start);
        const x1 = tlX(end);
        c.fillStyle = l.hidden ? 'rgba(57, 255, 136, 0.08)' : 'rgba(57, 255, 136, 0.22)';
        rr(c, x0, y + 4, Math.max(2, x1 - x0), TL.row - 8, 3);
        c.fill();

        if (sel) {
            c.fillStyle = '#39ff88';
            c.fillRect(x0, y + 3, 3, TL.row - 6);
            c.fillRect(x1 - 3, y + 3, 3, TL.row - 6);
        }

        if (l.track) {
            const arr = trackFrames(l);
            let runStart = null;
            let prev = null;
            let runPred = false;
            const flush = () => {
                if (runStart != null) {
                    const a = tlX(runStart / S.fps);
                    const b = tlX((prev + 1) / S.fps);
                    c.fillStyle = runPred ? '#ffb020' : '#39ff88';
                    c.fillRect(a, y + 8, Math.max(1, b - a), TL.row - 16);
                }
            };

            for (const f of arr) {
                const pred = !!l.track.samples[f][3];

                if (prev == null || f !== prev + 1 || pred !== runPred) {
                    flush();
                    runStart = f;
                    runPred = pred;
                }

                prev = f;
            }

            flush();

            // Carrying on past the ends.
            c.strokeStyle = '#ffb020';
            c.setLineDash([3, 3]);
            c.lineWidth = 2;

            if (l.track.exitEnd && arr.length) {
                c.beginPath();
                c.moveTo(tlX((arr[arr.length - 1] + 1) / S.fps), y + TL.row / 2);
                c.lineTo(tlX(l.end == null ? S.duration : l.end), y + TL.row / 2);
                c.stroke();
            }

            if (l.track.exitStart && arr.length) {
                c.beginPath();
                c.moveTo(tlX(l.start), y + TL.row / 2);
                c.lineTo(tlX(arr[0] / S.fps), y + TL.row / 2);
                c.stroke();
            }

            c.setLineDash([]);
            c.fillStyle = '#ffd400';

            for (const kf of l.track.keys) {
                const x = tlX((kf + 0.5) / S.fps);
                c.save();
                c.translate(x, y + TL.row / 2);
                c.rotate(Math.PI / 4);
                c.fillRect(-3, -3, 6, 6);
                c.restore();
            }

            if (l.track.lost != null) {
                c.fillStyle = '#ff4f6d';
                c.fillRect(tlX(l.track.lost / S.fps) - 1, y + 2, 3, TL.row - 4);
            }
        }

        c.fillStyle = sel ? '#c6f8d5' : '#63b07e';
        c.font = '10.5px Inter, sans-serif';
        const label = layerName(l);
        c.fillText(label.length > 28 ? `${label.slice(0, 27)}…` : label, Math.max(16, x0 + 6), y + TL.row / 2);
    });

    // Playhead.
    const x = tlX(now());
    c.fillStyle = '#ff4f6d';
    c.fillRect(x - 0.5, 0, 1.5, h);
    c.beginPath();
    c.moveTo(x - 5, 0);
    c.lineTo(x + 5, 0);
    c.lineTo(x, 7);
    c.fill();
}

function timelineHit(e) {
    const r = tl.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const order = [...S.layers].reverse();
    const i = Math.floor((y - TL.ruler) / TL.row);
    const l = y >= TL.ruler ? order[i] : null;
    return { x, y, l };
}

function initTimeline() {
    tl.addEventListener('pointerdown', (e) => {
        if (!S.duration || busy()) {
            return;
        }

        const h = timelineHit(e);
        let mode = 'scrub';

        if (h.l) {
            const end = h.l.end == null ? S.duration : h.l.end;

            if (h.l.id === S.selectedId && Math.abs(h.x - tlX(h.l.start)) < 7) {
                mode = 'start';
            } else if (h.l.id === S.selectedId && Math.abs(h.x - tlX(end)) < 7) {
                mode = 'end';
            } else if (h.l.id !== S.selectedId) {
                select(h.l.id);
            }
        }

        tl.setPointerCapture(e.pointerId);
        const l = h.l;
        const move = (ev) => {
            const t = tlT(timelineHit(ev).x);

            if (mode === 'start') {
                l.start = Math.min(t, (l.end == null ? S.duration : l.end) - 1 / S.fps);
                syncProps();
            } else if (mode === 'end') {
                const v = Math.max(t, l.start + 1 / S.fps);
                l.end = v >= S.duration - 0.5 / S.fps ? null : v;
                syncProps();
            }

            pause();
            S.video.currentTime = t;
            requestRender();
        };
        move(e);
        const up = () => {
            tl.removeEventListener('pointermove', move);
            tl.removeEventListener('pointerup', up);
            tl.removeEventListener('pointercancel', up);

            if (mode !== 'scrub') {
                commit();
            }
        };
        tl.addEventListener('pointermove', move);
        tl.addEventListener('pointerup', up);
        tl.addEventListener('pointercancel', up);
    });

    tl.addEventListener('pointermove', (e) => {
        if (e.buttons) {
            return;
        }

        const h = timelineHit(e);
        const l = h.l;
        let edge = false;

        if (l && l.id === S.selectedId) {
            const end = l.end == null ? S.duration : l.end;
            edge = Math.abs(h.x - tlX(l.start)) < 7 || Math.abs(h.x - tlX(end)) < 7;
        }

        tl.style.cursor = edge ? 'ew-resize' : 'pointer';
    });
}

/* ---------------------------------------------------------------- tracker */

const PROC_MAX = 960;
const LOST_SCORE = 0.45;
const proc = { w: 0, h: 0, k: 1, canvas: null, ctx: null };

function setupProc() {
    proc.k = Math.min(1, PROC_MAX / Math.max(S.vw, S.vh));
    proc.w = Math.max(16, Math.round(S.vw * proc.k));
    proc.h = Math.max(16, Math.round(S.vh * proc.k));
    proc.canvas = canvasOf(proc.w, proc.h);
    proc.ctx = proc.canvas.getContext('2d', { willReadFrequently: true });
}

function grabGray() {
    const { w, h } = proc;
    proc.ctx.drawImage(S.video, 0, 0, w, h);
    const d = proc.ctx.getImageData(0, 0, w, h).data;
    const g = new Float32Array(w * h);

    for (let i = 0, j = 0; i < g.length; i++, j += 4) {
        g[i] = d[j] * 0.299 + d[j + 1] * 0.587 + d[j + 2] * 0.114;
    }

    return g;
}

// A gw×gh grid of bilinear samples centred on (cx, cy), `step` image pixels apart.
function sampleGrid(g, cx, cy, step, gw, gh, out = new Float32Array(gw * gh)) {
    const { w, h } = proc;
    const x0 = cx - ((gw - 1) / 2) * step;
    const y0 = cy - ((gh - 1) / 2) * step;
    let o = 0;

    for (let j = 0; j < gh; j++) {
        const y = clamp(y0 + j * step, 0, h - 1.001);
        const yi = y | 0;
        const fy = y - yi;
        const r0 = yi * w;
        const r1 = r0 + w;

        for (let i = 0; i < gw; i++) {
            const x = clamp(x0 + i * step, 0, w - 1.001);
            const xi = x | 0;
            const fx = x - xi;
            const a = g[r0 + xi] + (g[r0 + xi + 1] - g[r0 + xi]) * fx;
            const b = g[r1 + xi] + (g[r1 + xi + 1] - g[r1 + xi]) * fx;
            out[o++] = a + (b - a) * fy;
        }
    }

    return out;
}

// Half resolution, pairing pixels from (px, py): 0 or 1 in each direction.
function halve(src, w, h, px = 0, py = 0) {
    const hw = (w - px) >> 1;
    const hh = (h - py) >> 1;
    const out = new Float32Array(hw * hh);

    for (let j = 0; j < hh; j++) {
        for (let i = 0; i < hw; i++) {
            const p = (j * 2 + py) * w + i * 2 + px;
            out[j * hw + i] = (src[p] + src[p + 1] + src[p + w] + src[p + w + 1]) * 0.25;
        }
    }

    return { d: out, w: hw, h: hh };
}

function zeroMean(t) {
    let m = 0;

    for (let i = 0; i < t.length; i++) {
        m += t[i];
    }

    m /= t.length;
    const z = new Float32Array(t.length);
    let n = 0;

    for (let i = 0; i < t.length; i++) {
        z[i] = t[i] - m;
        n += z[i] * z[i];
    }

    return { z, norm: Math.sqrt(n) };
}

// Normalised cross-correlation of a zero-mean template with the region at (ox, oy).
function ncc(reg, rw, ox, oy, T, tw, th) {
    let si = 0;
    let si2 = 0;
    let sti = 0;
    const z = T.z;

    for (let j = 0; j < th; j++) {
        let p = (oy + j) * rw + ox;
        let q = j * tw;

        for (let i = 0; i < tw; i++, p++, q++) {
            const v = reg[p];
            si += v;
            si2 += v * v;
            sti += z[q] * v;
        }
    }

    const n = tw * th;
    const varI = si2 - (si * si) / n;

    if (varI <= 1e-3 || T.norm <= 1e-3) {
        return 0;
    }

    return sti / (T.norm * Math.sqrt(varI));
}

function parabola(l, c, r) {
    const d = l - 2 * c + r;
    return Math.abs(d) < 1e-9 ? 0 : clamp((l - r) / (2 * d), -0.5, 0.5);
}

class Tracker {
    // surface: water, smoke, grass… whose look keeps changing. Then each frame is
    // matched against the one before instead of against the first look.
    constructor(g, cx, cy, bw, bh, s, followScale, surface = false) {
        this.bw = bw;
        this.bh = bh;
        const side = Math.max(bw, bh);
        this.step0 = side > 64 ? side / 64 : 1;
        this.gw = Math.max(8, Math.round(bw / this.step0));
        this.gh = Math.max(8, Math.round(bh / this.step0));
        this.s = s;
        this.x = cx;
        this.y = cy;
        this.vx = 0;
        this.vy = 0;
        this.surface = surface;
        this.followScale = followScale && !surface;
        this.lostScore = surface ? 0.3 : LOST_SCORE;
        this.T = sampleGrid(g, cx, cy, this.step0 * s, this.gw, this.gh);
        this.prep();
        // The first look, kept to recognise the target when it shows up again.
        this.first = { Tz: this.Tz, Th: this.Th };
        this.lostFor = 0;
        // Surfaces hand over to a fresh patch here when theirs drifts out of the frame.
        this.homeX = cx;
        this.homeY = cy;
        this.offX = 0;
        this.offY = 0;
        this.handovers = 0;
    }

    step(g, gap = 1) {
        const r = this.stepInner(g, gap);
        const out = { ...r, x: r.x + this.offX, y: r.y + this.offY };

        if (this.surface) {
            this.handOver(g);
        }

        return out;
    }

    /*
     * Water and the like flow past: any one patch soon leaves the frame. When
     * it gets to the edge, a fresh patch back where tracking started takes
     * over, and the motion so far carries on from there, so the flow is known
     * for as long as the video lasts.
     */
    handOver(g) {
        const hw = (this.bw * this.s) / 2;
        const hh = (this.bh * this.s) / 2;
        const W = proc.w;
        const H = proc.h;
        const atEdge = (x, y) => x - hw < 2 || y - hh < 2 || x + hw > W - 2 || y + hh > H - 2;

        if (!atEdge(this.x, this.y)) {
            return;
        }

        let hx = this.homeX;
        let hy = this.homeY;

        if (atEdge(hx, hy)) {
            hx = W / 2;
            hy = H / 2;
        }

        this.offX += this.x - hx;
        this.offY += this.y - hy;
        this.x = hx;
        this.y = hy;
        this.T = sampleGrid(g, hx, hy, this.step0 * this.s, this.gw, this.gh);
        this.prep();
        this.prevG = g;
        this.handovers++;
    }

    /*
     * After losing the target: carry on along the path it was on, and keep
     * looking for its first look near there. Surfaces (water…) change too
     * much to be recognised again, so they only carry on.
     */
    predictStep(g, gap) {
        const px = this.x + this.vx * gap;
        const py = this.y + this.vy * gap;
        this.x = px;
        this.y = py;
        this.lostFor += gap;
        this.prevG = g;

        if (!this.surface) {
            const step = this.step0 * this.s;
            const reach = Math.max(this.bw, this.bh) * this.s * 0.6 + Math.hypot(this.vx, this.vy) * gap * 2 + this.lostFor * 0.5;
            const m = this.search(g, px, py, this.first.Tz, this.first.Th, clamp(Math.ceil(reach / step), 4, 48));

            if (m.score >= 0.7) {
                this.lostFor = 0;
                this.coast = 0;
                this.x = m.x;
                this.y = m.y;
                this.T = sampleGrid(g, m.x, m.y, step, this.gw, this.gh);
                this.prep();
                return { x: m.x, y: m.y, s: this.s, score: m.score, found: true };
            }
        }

        return { x: px, y: py, s: this.s, score: 0, predicted: true };
    }

    prep() {
        this.Tz = zeroMean(this.T);
        const h = halve(this.T, this.gw, this.gh);
        this.Th = { ...zeroMean(h.d), w: h.w, h: h.h };
    }

    get flat() {
        return this.Tz.norm / Math.sqrt(this.T.length) < 4;
    }

    /*
     * Finds the template (Tz, Th: full and half resolution) within R grid cells
     * of (cx, cy). Among near-equal matches the one closest to the centre wins,
     * so a target that looks like its surroundings doesn't flip between them.
     */
    search(g, cx, cy, Tz, Th, R, usePrior = true) {
        const { gw, gh } = this;
        const step = this.step0 * this.s;
        const rw = gw + R * 2;
        const rh = gh + R * 2;
        const reg = sampleGrid(g, cx, cy, step, rw, rh);
        const prior = usePrior ? (ox, oy) => 0.12 * ((ox - R) ** 2 + (oy - R) ** 2) / (R * R) : () => 0;

        /*
         * Coarse: at half resolution. The region is halved in all four pairings
         * so a shift by an odd number of pixels lines up with the template too;
         * with a single pairing the true spot can score worse than a lookalike.
         */
        let best = -9;
        let cx2 = R;
        let cy2 = R;

        for (let py = 0; py < 2; py++) {
            for (let px = 0; px < 2; px++) {
                const H2 = halve(reg, rw, rh, px, py);

                for (let oy = 0; oy <= H2.h - Th.h; oy++) {
                    for (let ox = 0; ox <= H2.w - Th.w; ox++) {
                        const fx = ox * 2 + px;
                        const fy = oy * 2 + py;
                        const v = ncc(H2.d, H2.w, ox, oy, Th, Th.w, Th.h) - prior(fx, fy);

                        if (v > best) {
                            best = v;
                            cx2 = fx;
                            cy2 = fy;
                        }
                    }
                }
            }
        }

        // Fine: ±2 around the coarse match, then a sub-pixel fit.
        const at = new Map();
        const score = (ox, oy) => {
            if (ox < 0 || oy < 0 || ox > rw - gw || oy > rh - gh) {
                return -2;
            }

            const key = oy * 10000 + ox;

            if (!at.has(key)) {
                at.set(key, ncc(reg, rw, ox, oy, Tz, gw, gh));
            }

            return at.get(key);
        };
        let fx = cx2;
        let fy = cy2;
        let fb = -9;

        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const v = score(cx2 + dx, cy2 + dy) - prior(cx2 + dx, cy2 + dy);

                if (v > fb) {
                    fb = v;
                    fx = cx2 + dx;
                    fy = cy2 + dy;
                }
            }
        }

        const fs = score(fx, fy);
        const sx = parabola(score(fx - 1, fy), fs, score(fx + 1, fy));
        const sy = parabola(score(fx, fy - 1), fs, score(fx, fy + 1));
        return { x: cx + (fx + sx - R) * step, y: cy + (fy + sy - R) * step, score: fs };
    }

    templateAt(g, x, y) {
        const T = sampleGrid(g, x, y, this.step0 * this.s, this.gw, this.gh);
        const h = halve(T, this.gw, this.gh);
        return { Tz: zeroMean(T), Th: { ...zeroMean(h.d), w: h.w, h: h.h } };
    }

    // gap: how many frames since the last step (playback can skip some).
    stepInner(g, gap = 1) {
        if (this.lostFor) {
            return this.predictStep(g, gap);
        }

        const { gw, gh } = this;
        const px = this.x + this.vx * gap;
        const py = this.y + this.vy * gap;
        const step = this.step0 * this.s;
        const speed = Math.hypot(this.vx, this.vy) * gap;
        const reach = Math.max(14, 0.5 * Math.max(this.bw, this.bh) * this.s) + speed * 0.5;
        const R = clamp(Math.ceil(reach / step), 4, 48);
        let m = this.search(g, px, py, this.Tz, this.Th, R);

        /*
         * Jump check. Real motion is smooth at video frame rates, so a match far
         * from where the target was heading is suspect. It is kept only if
         * tracking it back lands where we came from; otherwise we look close to
         * the prediction, and failing that coast on the current speed a while.
         */
        const dev = Math.hypot(m.x - px, m.y - py);
        // The usual wobble raises the bar, but only up to a point: otherwise a run
        // of bad jumps would teach it that jumping is normal.
        const base = Math.max(2.5, 0.06 * Math.max(this.bw, this.bh) * this.s);
        const limit = Math.max(base, (this.devAvg || 0) * 3 + 1.5) * Math.sqrt(gap);
        this.jump = null;

        if (dev > limit && this.prevG) {
            const back = this.templateAt(g, m.x, m.y);
            // No pull towards the centre here: the check must be free to disagree.
            const rb = this.search(this.prevG, this.x, this.y, back.Tz, back.Th, clamp(Math.ceil((dev + 6) / step), 4, 48), false);
            const fbErr = Math.hypot(rb.x - this.x, rb.y - this.y);

            if (fbErr > Math.max(1.5, step * 1.5)) {
                const near = this.search(g, px, py, this.Tz, this.Th, clamp(Math.ceil(limit / step), 2, 48));

                if (near.score >= this.lostScore && Math.hypot(near.x - px, near.y - py) <= limit * 1.2) {
                    m = near;
                    this.jump = 'corrected';
                } else {
                    m = { x: px, y: py, score: Math.max(this.lostScore, m.score) };
                    this.jump = 'coasting';
                }
            }
        }

        this.coast = this.jump === 'coasting' ? (this.coast || 0) + gap : 0;

        // Lost: from here on the point follows its path (see predictStep).
        if (m.score < this.lostScore || this.coast > 10) {
            this.lostFor = gap;
            this.x = px;
            this.y = py;
            this.prevG = g;
            return { x: px, y: py, s: this.s, score: m.score, predicted: true };
        }

        const wobble = this.jump ? base : Math.min(Math.hypot(m.x - px, m.y - py), base * 2);
        this.devAvg = this.devAvg == null ? wobble : this.devAvg * 0.9 + wobble * 0.1;
        this.prevG = g;
        const nx = m.x;
        const ny = m.y;
        const fs = m.score;

        // Size: compare a slightly smaller and larger patch with the template.
        if (this.followScale) {
            const tryS = k => {
                const p = sampleGrid(g, nx, ny, this.step0 * this.s * k, gw, gh);
                return ncc(p, gw, 0, 0, this.Tz, gw, gh);
            };
            const lo = tryS(0.96);
            const mid = tryS(1);
            const hi = tryS(1.04);
            const off = parabola(lo, mid, hi);

            if (Math.max(lo, hi) > mid || Math.abs(off) > 0.05) {
                this.s = clamp(this.s * (1 + off * 0.08), 0.15, 8);
            }
        }

        this.vx = ((nx - this.x) / gap) * 0.7 + this.vx * 0.3;
        this.vy = ((ny - this.y) / gap) * 0.7 + this.vy * 0.3;
        this.x = nx;
        this.y = ny;

        if (this.jump) {
            this.fixes = (this.fixes || 0) + 1;
        }

        if (this.surface) {
            this.T = sampleGrid(g, nx, ny, this.step0 * this.s, gw, gh);
            this.prep();
        } else if (fs > 0.7 && this.jump !== 'coasting') {
            // Let the template slowly take on the target's current look.
            const p = sampleGrid(g, nx, ny, this.step0 * this.s, gw, gh);

            for (let i = 0; i < p.length; i++) {
                this.T[i] = this.T[i] * 0.9 + p[i] * 0.1;
            }

            this.prep();
        }

        return { x: nx, y: ny, s: this.s, score: fs };
    }
}

const busy = () => !!(S.tracking || S.exporting);

// Speed per step from [step, x, y] samples, by least squares.
function recentSpeed(pts) {
    if (pts.length < 3) {
        return [0, 0];
    }

    const n = pts.length;
    const mf = pts.reduce((a, p) => a + p[0], 0) / n;
    const mx = pts.reduce((a, p) => a + p[1], 0) / n;
    const my = pts.reduce((a, p) => a + p[2], 0) / n;
    let sff = 0;
    let sx = 0;
    let sy = 0;

    for (const p of pts) {
        sff += (p[0] - mf) ** 2;
        sx += (p[0] - mf) * (p[1] - mx);
        sy += (p[0] - mf) * (p[2] - my);
    }

    return sff ? [sx / sff, sy / sff] : [0, 0];
}

async function track(dir) {
    const l = selected();

    if (!S.video || busy()) {
        return;
    }

    if (!l || !l.track) {
        setStatus('Pick a target first: press Pick target (P) and drag a box around the thing to follow.', true);
        return;
    }

    pause();
    const tr = l.track;
    const f0 = frameAt(now());
    const startRaw = anchorAt({ ...l, follow: 'xy' }, f0, false);

    if (!tr.samples[f0]) {
        tr.samples[f0] = [startRaw.x, startRaw.y, startRaw.s];
    }

    if (!tr.keys.includes(f0)) {
        tr.keys.push(f0);
    }

    // Re-tracking replaces what came after this frame, up to the next frame fixed by hand.
    const keysAhead = tr.keys.filter(k => (k - f0) * dir > 0).sort((a, b) => (a - b) * dir);
    const stopAt = keysAhead.length ? keysAhead[0] : null;

    for (const k of Object.keys(tr.samples).map(Number)) {
        if ((k - f0) * dir > 0 && (stopAt == null || (k - stopAt) * dir < 0)) {
            delete tr.samples[k];
        }
    }

    if (tr.lost != null && (tr.lost - f0) * dir >= 0) {
        tr.lost = null;
    }

    if (dir > 0) {
        tr.exitEnd = false;
    } else {
        tr.exitStart = false;
    }

    touchTrack(l);
    await seekFrame(f0);
    const p = tr.samples[f0];
    const tracker = new Tracker(grabGray(), p[0] * proc.k, p[1] * proc.k, tr.bw * proc.k, tr.bh * proc.k, p[2], l.followScale, tr.kind === 'surface');

    if (tracker.flat) {
        setStatus('That spot is very plain — the tracker may slip. A box with more detail (edges, texture) tracks better.', true);
    }

    const job = { stop: false, layer: l };
    S.tracking = job;
    updateBusy();
    const last = frameCount() - 1;
    const total = dir > 0 ? (stopAt ?? last) - f0 : f0 - (stopAt ?? 0);
    const st = { done: 0, lost: false, lastPaint: 0, recent: [], predFrom: null, found: 0 };
    const progress = (f) => {
        if (performance.now() - st.lastPaint > 100) {
            st.lastPaint = performance.now();
            const rate = S.video.paused ? '' : ` · ${S.video.playbackRate.toFixed(2)}×`;
            $('track-badge-text').textContent = `Tracking ${dir > 0 ? '▶' : '◀'} ${Math.round((Math.abs(f - f0) / Math.max(1, total)) * 100)}% · frame ${f}${rate}`;
            requestRender();
        }
    };
    // About a third of the box past the edge of the frame counts as gone
    // (unless it started that way).
    const nearEdge = (x, y, sc) => {
        const hw = (tr.bw * proc.k * sc) / 2;
        const hh = (tr.bh * proc.k * sc) / 2;
        return x < hw * 0.4 || y < hh * 0.4 || x > proc.w - hw * 0.4 || y > proc.h - hh * 0.4;
    };
    const startOut = nearEdge(p[0] * proc.k, p[1] * proc.k, p[2]);
    // Returns false when the target is lost.
    const record = (f, r) => {
        // A surface's flow is followed past the edge (see handOver), so only objects leave.
        const out = tr.kind !== 'surface' && !startOut && nearEdge(r.x, r.y, r.s);

        if (out) {
            // Not lost: it went out of the frame, and the track carries on that way.
            st.lost = 'edge';
            return false;
        }

        if (r.predicted) {
            if (st.predFrom == null) {
                st.predFrom = f;
                // Head off the way the last good stretch was going, not the last wobble.
                const v = recentSpeed(st.recent);
                tracker.vx = v[0];
                tracker.vy = v[1];
            }

            // Give up looking after a few seconds; the track then carries on along its path.
            if (tracker.lostFor > S.fps * 4) {
                tr.lost = st.predFrom;
                st.lost = 'lost';

                for (const k of Object.keys(tr.samples).map(Number)) {
                    if (tr.samples[k][3] && (k - st.predFrom) * dir >= 0 && (k - f) * dir <= 0) {
                        delete tr.samples[k];
                    }
                }

                touchTrack(l);
                return false;
            }

            tr.samples[f] = [round1(r.x / proc.k), round1(r.y / proc.k), Math.round(r.s * 1000) / 1000, 1];
            touchTrack(l);
            st.done++;
            progress(f);
            return true;
        }

        if (st.predFrom != null) {
            st.found++;
            st.predFrom = null;
        }

        st.recent.push([f * dir, r.x, r.y]);

        if (st.recent.length > 12) {
            st.recent.shift();
        }

        tr.samples[f] = [round1(r.x / proc.k), round1(r.y / proc.k), Math.round(r.s * 1000) / 1000];
        touchTrack(l);
        st.done++;
        progress(f);
        return true;
    };

    if (dir > 0 && 'requestVideoFrameCallback' in S.video) {
        await trackByPlaying(job, tracker, f0, stopAt, record);
    } else {
        for (let f = f0 + dir; f >= 0 && f <= last; f += dir) {
            if (job.stop || (stopAt != null && f === stopAt)) {
                break;
            }

            await seekFrame(f);

            if (!record(f, tracker.step(grabGray()))) {
                break;
            }

            if (performance.now() - st.lastPaint < 5) {
                await new Promise(requestAnimationFrame);
            }
        }
    }

    const done = st.done;
    const lost = st.lost;
    const span = trackFrames(l);
    const spikes = despike(l, Math.min(f0, dir > 0 ? f0 : span[0]), Math.max(f0, dir > 0 ? span[span.length - 1] : f0));
    const fixed = (tracker.fixes || 0) + spikes;
    const fixNote = (fixed ? ` Ignored ${fixed} jump${fixed === 1 ? '' : 's'}.` : '')
        + (st.found ? ` Lost it and found it again ${st.found} time${st.found === 1 ? '' : 's'}.` : '');

    S.tracking = null;
    updateBusy();
    touchTrack(l);
    requestRender();
    syncProps();
    commit();

    if (lost) {
        if (st.lost === 'edge') {
            if (dir > 0) {
                tr.exitEnd = true;
            } else {
                tr.exitStart = true;
            }

            touchTrack(l);
            const edgeF = dir > 0 ? span[span.length - 1] : span[0];
            setStatus(`The target ${dir > 0 ? 'leaves' : 'comes into'} the frame at ${fmtTime(edgeF / S.fps)}; whatever follows it ${dir > 0 ? 'goes out' : 'comes in'} with it.${fixNote}`);
        } else {
            // It carries on along its path from where it was lost.
            if (dir > 0) {
                tr.exitEnd = true;
            } else {
                tr.exitStart = true;
            }

            touchTrack(l);
            const hint = tr.kind === 'surface' ? '' : ' If it is water, smoke or grass, set Target to Surface.';
            setStatus(`Lost the target at ${fmtTime(tr.lost / S.fps)}; from there it carries on along its path. To fix, drag the dot onto it where it shows again and press Track.${hint}`, true);
        }
    } else if (job.stop) {
        setStatus(`Stopped after ${done} frames.${fixNote}`);
    } else {
        setStatus(`Tracked ${done} frames.${fixNote}`);
    }
}

/*
 * Cleans one-off spikes out of a track: a point that leaps away from its
 * neighbours for a few frames and comes back is replaced by their median.
 * Frames fixed by hand are left alone. Returns how many points were fixed.
 */
function despike(l, from = -Infinity, to = Infinity) {
    const tr = l.track;
    const fs = trackFrames(l).filter(f => f >= from && f <= to);

    if (fs.length < 7) {
        return 0;
    }

    const P = fs.map(f => tr.samples[f]);
    const keys = new Set(tr.keys);
    const thr = Math.max(6, 0.012 * Math.max(S.vw, S.vh));
    const W = 6;
    const med = (a) => {
        const b = [...a].sort((x, y) => x - y);
        return b[b.length >> 1];
    };
    let n = 0;
    const out = P.map((p, i) => {
        if (keys.has(fs[i])) {
            return p;
        }

        const win = P.slice(Math.max(0, i - W), Math.min(P.length, i + W + 1));
        const mx = med(win.map(q => q[0]));
        const my = med(win.map(q => q[1]));
        const mad = med(win.map(q => Math.hypot(q[0] - mx, q[1] - my)));

        if (Math.hypot(p[0] - mx, p[1] - my) > Math.max(thr, mad * 4)) {
            n++;
            return [round1(mx), round1(my), p[2]];
        }

        return p;
    });

    fs.forEach((f, i) => {
        tr.samples[f] = out[i];
    });
    touchTrack(l);
    return n;
}

/*
 * Forward tracking plays the video (muted) and tracks each frame as it is
 * shown, which is far quicker than seeking frame by frame. The speed adapts
 * to how long a frame takes to process; frames skipped on the way are filled
 * in between their neighbours.
 */
function trackByPlaying(job, tracker, f0, stopAt, record) {
    const v = S.video;
    const wasMuted = v.muted;
    v.muted = true;
    let lastF = f0;
    let cost = 0;
    v.playbackRate = 0.5;

    return new Promise((resolve) => {
        let finished = false;
        const finish = () => {
            if (finished) {
                return;
            }

            finished = true;
            v.pause();
            v.playbackRate = 1;
            v.muted = wasMuted;
            v.removeEventListener('ended', finish);
            clearInterval(watch);
            resolve();
        };
        const watch = setInterval(() => job.stop && finish(), 100);
        const onFrame = (_, md) => {
            if (finished) {
                return;
            }

            const f = frameAt(md.mediaTime + 0.25 / S.fps);

            if (f > lastF) {
                if (stopAt != null && f >= stopAt) {
                    finish();
                    return;
                }

                const t0 = performance.now();
                const ok = record(f, tracker.step(grabGray(), f - lastF));
                lastF = f;

                if (!ok) {
                    finish();
                    return;
                }

                // Keep the playback just slow enough for every frame to get processed.
                const ms = performance.now() - t0;
                cost = cost ? cost * 0.9 + ms * 0.1 : ms;
                const want = clamp(0.7 / (S.fps * (cost + 4) / 1000), 0.1, 1);

                if (Math.abs(want - v.playbackRate) > 0.05) {
                    v.playbackRate = Math.round(want * 20) / 20;
                }
            }

            v.requestVideoFrameCallback(onFrame);
        };
        v.addEventListener('ended', finish);
        v.requestVideoFrameCallback(onFrame);
        v.play().catch(finish);
    });
}

const round1 = v => Math.round(v * 10) / 10;

function stopTracking() {
    if (S.tracking) {
        S.tracking.stop = true;
    }
}

// A new target for a layer (made for the purpose if none is selected), then track forward.
function setTarget(box) {
    let l = selected();

    if (!l) {
        l = makeText();
        l.x = box.cx;
        l.y = box.cy - box.h / 2 - l.size * 0.9;
        l.start = Math.max(0, now() - 0.0001);
        addLayer(l);
    }

    const f = frameAt(now());
    const before = placeAt(l, now());
    const keepX = before.cx;
    const keepY = before.cy;
    // On water and the like, text usually should stay put and bob rather than flow away.
    l.float = S.targetKind === 'surface';
    l.track = { kind: S.targetKind, bw: box.w, bh: box.h, samples: { [f]: [box.cx, box.cy, 1] }, keys: [f], lost: null, v: 1 };
    l.fixX = box.cx;
    l.fixY = box.cy;
    // The item stays where it was on screen and now hangs off the target.
    l.speed = 0;
    l.ox = keepX - box.cx;
    l.oy = keepY - box.cy;
    setTool('select');
    renderProps();
    renderLayerList();
    requestRender();
    track(1);
}

/* ---------------------------------------------------------------- canvas input */

function toVideo(e) {
    const r = canvas.getBoundingClientRect();
    const { ox, oy, k } = S.view;
    return { x: (e.clientX - r.left - ox) / k, y: (e.clientY - r.top - oy) / k };
}

function itemAt(p, t) {
    for (let i = S.layers.length - 1; i >= 0; i--) {
        if (hitItem(S.layers[i], p, t, 4 / S.view.k)) {
            return S.layers[i];
        }
    }

    return null;
}

const TOOL_SHAPES = { arrow: 'arrowline', circle: 'scribble', box: 'scribblebox' };

// The resize corner and the rotate dot of the selected item, in video pixels.
function handlesOf(l, t) {
    const g = placeAt(l, t);
    const px = 1 / S.view.k;
    const c = Math.cos(g.rot);
    const s = Math.sin(g.rot);
    const at = (x, y) => ({ x: g.cx + x * c - y * s, y: g.cy + x * s + y * c });
    return { g, scale: at(g.w / 2, g.h / 2), rotate: at(0, -g.h / 2 - 26 * px) };
}

function handleAt(l, p, t) {
    if (!l || l.hidden) {
        return null;
    }

    const h = handlesOf(l, t);
    const r = 9 / S.view.k;

    if (!h.g.visible) {
        return null;
    }

    if (Math.hypot(p.x - h.scale.x, p.y - h.scale.y) < r) {
        return 'scale';
    }

    if (Math.hypot(p.x - h.rotate.x, p.y - h.rotate.y) < r) {
        return 'rotate';
    }

    return null;
}

function initCanvasInput() {
    canvas.addEventListener('pointerdown', (e) => {
        if (!S.video || busy() || e.button !== 0) {
            return;
        }

        const p = toVideo(e);
        const t = now();
        canvas.setPointerCapture(e.pointerId);

        // A click on a playing video pauses it, like any player.
        if (!S.video.paused) {
            pause();
            S.drag = { mode: 'none' };
            return;
        }

        if (S.tool === 'pick') {
            S.drag = { mode: 'pick', x0: p.x, y0: p.y, x1: p.x, y1: p.y };
            return;
        }

        if (TOOL_SHAPES[S.tool]) {
            const l = makeShape({ shape: TOOL_SHAPES[S.tool], fillOn: false, x: p.x, y: p.y, w: 1, h: 1 });
            l.start = Math.max(0, t - 0.0001);
            S.layers.push(l);
            S.selectedId = l.id;
            S.drag = { mode: 'create', l, p0: p };
            layoutTimeline();
            renderLayerList();
            requestRender();
            return;
        }

        const l = selected();
        const k = S.view.k;
        const handle = handleAt(l, p, t);

        if (handle) {
            const g = placeAt(l, t);
            S.drag = { mode: handle, l, p0: p, c: { x: g.cx, y: g.cy }, st: { size: l.size, w: l.w, h: l.h, rot: l.rot }, d0: Math.max(1, Math.hypot(p.x - g.cx, p.y - g.cy)) };
            return;
        }

        if (l && showsAnchor(l)) {
            const g = placeAt(l, t);

            if (Math.hypot(p.x - g.ax, p.y - g.ay) < 10 / k) {
                S.drag = { mode: 'anchor', l, p0: p, a0: { x: g.ax, y: g.ay }, f: frameAt(t) };
                return;
            }
        }

        const hit = (l && hitItem(l, p, t, 4 / k)) ? l : itemAt(p, t);

        if (!hit) {
            // On an empty spot: the first click lets go of the selection, the next one plays.
            S.drag = { mode: 'empty', p0: p, hadSelection: !!l };
            select(null);
            return;
        }

        if (hit.id !== S.selectedId) {
            select(hit.id);
        }

        // Untracked layers without a line simply move; otherwise the item moves relative to its anchor.
        const moveAnchor = !hit.track && !hit.line;
        S.drag = { mode: 'item', l: hit, p0: p, moveAnchor, o0: moveAnchor ? { x: hit.x, y: hit.y } : { x: hit.ox, y: hit.oy }, sc: placeAt(hit, t).sc };
    });

    canvas.addEventListener('pointermove', (e) => {
        const d = S.drag;
        const p = toVideo(e);

        if (!d) {
            hoverCursor(p);
            return;
        }

        if (d.p0 && Math.hypot(p.x - d.p0.x, p.y - d.p0.y) * S.view.k > 3) {
            d.moved = true;
        }

        if (d.mode === 'none' || d.mode === 'empty') {
            return;
        }

        if (d.mode === 'pick') {
            d.x1 = p.x;
            d.y1 = p.y;
            requestRender();
            return;
        }

        const l = d.l;

        if (d.mode === 'create') {
            shapeFromDrag(l, d.p0, p, e.shiftKey);
            requestRender();
            return;
        }

        if (d.mode === 'scale') {
            const kk = Math.max(0.05, Math.hypot(p.x - d.c.x, p.y - d.c.y) / d.d0);

            if (l.type === 'text' || l.type === 'sticker') {
                l.size = clamp(Math.round(d.st.size * kk), 4, Math.round(S.vh * 1.5));
            } else if (l.type === 'shape' && !e.shiftKey) {
                // Shapes stretch freely; Shift keeps their proportions.
                const g = placeAt(l, now());
                const q = toLocal(p, g);
                l.w = Math.max(12, (Math.abs(q.x) * 2) / g.sc);
                l.h = Math.max(12, (Math.abs(q.y) * 2) / g.sc);
            } else {
                l.w = Math.max(8, d.st.w * kk);
                l.h = Math.max(8, d.st.h * kk);
            }

            requestRender();
            syncProps();
            return;
        }

        if (d.mode === 'rotate') {
            let a = (Math.atan2(p.y - d.c.y, p.x - d.c.x) * 180) / Math.PI + 90;
            a = ((a + 540) % 360) - 180;

            if (e.shiftKey) {
                a = Math.round(a / 15) * 15;
            } else if (Math.abs(a - Math.round(a / 90) * 90) < 4) {
                a = Math.round(a / 90) * 90;
            }

            l.rot = Math.round(a * 10) / 10;
            requestRender();
            syncProps();
            return;
        }

        let dx = p.x - d.p0.x;
        let dy = p.y - d.p0.y;

        // Shift keeps the move to one axis.
        if (e.shiftKey) {
            if (Math.abs(dx) > Math.abs(dy)) {
                dy = 0;
            } else {
                dx = 0;
            }
        }

        if (d.mode === 'item') {
            if (d.moveAnchor) {
                l.x = d.o0.x + dx;
                l.y = d.o0.y + dy;
            } else {
                l.ox = d.o0.x + dx / d.sc;
                l.oy = d.o0.y + dy / d.sc;
            }
        } else if (d.mode === 'anchor') {
            const x = d.a0.x + dx;
            const y = d.a0.y + dy;

            if (l.track) {
                // A correction: this frame is now fixed by hand.
                const raw = anchorAt({ ...l, follow: 'xy' }, d.f, false);
                const drift = placeAt({ ...l, ox: 0, oy: 0, wrap: false, track: null, x: 0, y: 0 }, now());
                const nx = x - drift.ax;
                const ny = y - drift.ay;
                l.track.samples[d.f] = [round1(l.follow === 'y' ? raw.x : nx), round1(l.follow === 'x' ? raw.y : ny), raw.s];

                if (l.follow === 'y') {
                    l.fixX = nx;
                } else if (l.follow === 'x') {
                    l.fixY = ny;
                }

                if (!l.track.keys.includes(d.f)) {
                    l.track.keys.push(d.f);
                }

                touchTrack(l);
            } else {
                // Moving the line's point leaves the item where it is.
                const g = placeAt(l, now());
                const cx = g.cx;
                const cy = g.cy;
                l.x += x - g.ax;
                l.y += y - g.ay;
                const g2 = placeAt(l, now());
                l.ox += cx - g2.cx;
                l.oy += cy - g2.cy;
            }
        }

        requestRender();
    });

    const up = () => {
        const d = S.drag;
        S.drag = null;

        if (!d || d.mode === 'none') {
            return;
        }

        if (d.mode === 'empty') {
            if (!d.moved && !d.hadSelection) {
                togglePlay();
            }

            return;
        }

        if (d.mode === 'pick') {
            let w = Math.abs(d.x1 - d.x0);
            let h = Math.abs(d.y1 - d.y0);
            let cx = (d.x0 + d.x1) / 2;
            let cy = (d.y0 + d.y1) / 2;

            // A click instead of a drag picks a small square around that point.
            if (w * S.view.k < 8 && h * S.view.k < 8) {
                w = h = Math.round(Math.min(S.vw, S.vh) * 0.08);
                cx = d.x0;
                cy = d.y0;
            }

            w = Math.max(w, 12);
            h = Math.max(h, 12);
            setTarget({ cx, cy, w, h });
            return;
        }

        if (d.mode === 'create') {
            // A click rather than a drag drops a shape of the usual size.
            if (!d.moved) {
                Object.assign(d.l, { w: px720(d.l.shape === 'arrowline' ? 300 : 360), h: px720(d.l.shape === 'arrowline' ? 90 : 220) });
            }

            setTool('select');
            renderProps();
            renderLayerList();
        }

        if (d.mode === 'anchor' && d.l.track) {
            setStatus('Fixed by hand on this frame. Press Track ▶ (Enter) to re-track from here.');
        }

        requestRender();
        syncProps();
        commit();
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);

    canvas.addEventListener('dblclick', (e) => {
        const l = itemAt(toVideo(e), now());

        if (l?.type === 'text') {
            select(l.id);
            const ta = $('props').querySelector('textarea');
            ta?.focus();
            ta?.select();
        }
    });
}

function hoverCursor(p) {
    if (!S.video || S.tool !== 'select') {
        canvas.style.cursor = S.video && S.tool !== 'select' ? 'crosshair' : '';
        return;
    }

    const t = now();
    const l = selected();
    const h = handleAt(l, p, t);

    if (h) {
        canvas.style.cursor = h === 'scale' ? 'nwse-resize' : 'grab';
        return;
    }

    if (l && showsAnchor(l)) {
        const g = placeAt(l, t);

        if (Math.hypot(p.x - g.ax, p.y - g.ay) < 10 / S.view.k) {
            canvas.style.cursor = 'crosshair';
            return;
        }
    }

    canvas.style.cursor = itemAt(p, t) ? 'move' : 'pointer';
}

function setTool(t) {
    S.tool = t;
    document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('is-on', b.dataset.tool === t));
    $('viewport').classList.toggle('is-pick', t !== 'select');

    if (t !== 'select') {
        pause();
    }

    if (t === 'pick') {
        setStatus('Drag a box around the thing to follow (or click on it).');
    } else if (TOOL_SHAPES[t]) {
        setStatus(t === 'arrow' ? 'Drag from the tail to the tip of the arrow.' : 'Drag around the thing to mark. Then Pick target to make it follow.');
    }

    requestRender();
}

/* ---------------------------------------------------------------- playback */

function pause() {
    if (S.video && !S.video.paused) {
        S.video.pause();
    }
}

function togglePlay() {
    if (!S.video || busy()) {
        return;
    }

    if (S.video.paused) {
        if (S.video.ended || now() >= S.duration - 0.01) {
            S.video.currentTime = 0;
        }

        S.video.play().catch(() => {});
    } else {
        S.video.pause();
    }
}

async function stepFrames(n) {
    if (!S.video || busy()) {
        return;
    }

    pause();
    await seekFrame(frameAt(now()) + n);
    requestRender();
}

function updateTimecode() {
    const t = now();
    $('timecode').textContent = `${fmtTime(t)} / ${fmtTime(S.duration)}`;
    $('frame-no').textContent = S.duration ? `frame ${frameAt(t)}` : '';
    const playing = S.video && !S.video.paused;
    $('play').innerHTML = `<i class="bi bi-${playing ? 'pause-fill' : 'play-fill'}"></i>`;
}

/* ---------------------------------------------------------------- video loading */

const FPS_CHOICES = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 120];

async function detectFps(url) {
    if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) {
        return 30;
    }

    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = url;

    try {
        await Promise.race([once(v, 'loadeddata'), new Promise((_, rej) => setTimeout(rej, 4000))]);
    } catch {
        return 30;
    }

    return new Promise((resolve) => {
        const times = [];
        let finished = false;
        const finish = () => {
            if (finished) {
                return;
            }

            finished = true;
            v.pause();
            v.removeAttribute('src');
            v.load();
            const diffs = [];

            for (let i = 1; i < times.length; i++) {
                const d = times[i] - times[i - 1];

                if (d > 0.002) {
                    diffs.push(d);
                }
            }

            if (diffs.length < 3) {
                resolve(30);
                return;
            }

            diffs.sort((a, b) => a - b);
            const fps = 1 / diffs[Math.floor(diffs.length * 0.25)];
            const near = FPS_CHOICES.reduce((a, b) => (Math.abs(b - fps) < Math.abs(a - fps) ? b : a));
            resolve(Math.abs(near - fps) / fps < 0.04 ? near : Math.round(fps));
        };
        const cb = (_, md) => {
            times.push(md.mediaTime);

            if (times.length < 20) {
                v.requestVideoFrameCallback(cb);
            } else {
                finish();
            }
        };
        v.requestVideoFrameCallback(cb);
        v.play().catch(finish);
        setTimeout(finish, 3000);
    });
}

async function loadVideo(file) {
    if (busy()) {
        return;
    }

    if (S.video) {
        S.video.pause();
        URL.revokeObjectURL(S.url);
    }

    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.playsInline = true;
    v.preload = 'auto';
    v.src = url;
    setStatus('Opening…');

    try {
        await Promise.race([once(v, 'loadeddata'), once(v, 'error').then(() => { throw new Error('bad'); })]);
    } catch {
        setStatus('This browser can\'t play that video. MP4 (H.264) or WebM works everywhere.', true);
        URL.revokeObjectURL(url);
        return;
    }

    S.video = v;
    S.url = url;
    S.name = file.name;
    S.sig = `${file.name}|${file.size}|${Math.round(v.duration * 1000)}`;
    S.vw = v.videoWidth;
    S.vh = v.videoHeight;
    S.duration = v.duration;
    S.layers = [];
    S.selectedId = null;
    undoStack.length = 0;
    future.length = 0;
    setupProc();
    v.addEventListener('seeked', requestRender);
    v.addEventListener('play', requestRender);
    v.addEventListener('pause', requestRender);
    v.addEventListener('ended', requestRender);
    v.currentTime = 0;
    S.fps = await detectFps(url);
    fillFps();

    $('empty-state').hidden = true;
    $('video-info').hidden = false;
    $('video-name').textContent = file.name;
    $('video-name').title = file.name;
    $('video-size').textContent = `${S.vw}×${S.vh} · ${fmtTime(S.duration)}`;
    $('export').disabled = false;
    $('export-size').options[0].textContent = `Original (${Math.min(S.vw, S.vh)}p)`;

    const restored = await restoreProject();
    lastSaved = snapshot();
    undoStack.push(lastSaved);
    setStatus(restored ? `Restored your ${S.layers.length} layer${S.layers.length === 1 ? '' : 's'} for this video.` : 'Pause on the thing to follow and press Pick target (P).');
    layoutCanvas();
    renderLayerList();
    renderProps();
    updateUndoButtons();
}

function fillFps() {
    const sel = $('fps');
    const opts = [...new Set([...FPS_CHOICES, S.fps])].sort((a, b) => a - b);
    sel.innerHTML = opts.map(f => `<option value="${f}">${f} fps</option>`).join('');
    sel.value = String(S.fps);
}

/* ---------------------------------------------------------------- pictures */

async function addImageFiles(files) {
    if (!S.video) {
        setStatus('Open a video first.', true);
        return;
    }

    for (const file of files) {
        try {
            const id = uid();
            const img = await registerImage(id, file);
            const w = Math.min(S.vw * 0.3, img.w);
            const l = makeImage({ imageId: id, name: file.name.replace(/\.[^.]+$/, '') || 'Picture', w, h: (w * img.h) / img.w, aspect: img.w / img.h });
            l.start = Math.max(0, now() - 0.0001);
            addLayer(l);
        } catch {
            setStatus(`Couldn't open ${file.name}.`, true);
        }
    }
}

async function registerImage(id, blob) {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.src = url;
    await img.decode();
    const rec = { src: img, blob, w: img.naturalWidth, h: img.naturalHeight, url };
    images.set(id, rec);
    requestRender();
    return rec;
}

/* ---------------------------------------------------------------- emoji, icons, graphics (as in ../thumbnail) */

let pickerMode = 'add';
let pickerTab = 'emoji';

function openPicker(mode = 'add') {
    if (!S.video) {
        setStatus('Open a video first.', true);
        return;
    }

    pickerMode = mode;
    const l = selected();

    if (mode === 'replace' && l?.type === 'sticker') {
        pickerTab = l.kind === 'icon' ? 'icons' : 'emoji';
    }

    $('picker-search').value = '';
    renderPicker();
    $('picker').showModal();
    $('picker-search').focus();
}

function pickSticker(over) {
    $('picker').close();
    const l = selected();

    if (pickerMode === 'replace' && l?.type === 'sticker') {
        Object.assign(l, over);
        renderProps();
        renderLayerList();
        requestRender();
        commit();
        return;
    }

    const st = makeSticker(over);
    st.start = Math.max(0, now() - 0.0001);
    addLayer(st);
}

// SVG (flags) is drawn to a large bitmap once, so it stays sharp even full-frame.
function svgToBlob(src, width = 1600) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            const k = width / (img.naturalWidth || width);
            const c = canvasOf(width, (img.naturalHeight || width / 2) * k);
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
            c.toBlob(b => (b ? resolve(b) : reject(new Error('svg'))), 'image/png');
        };
        img.onerror = () => reject(new Error('svg'));
        img.src = src;
    });
}

async function addArt(src, name) {
    $('picker').close();

    try {
        const blob = src.endsWith('.svg') ? await svgToBlob(src) : await fetch(src).then((r) => {
            if (!r.ok) {
                throw new Error(r.status);
            }

            return r.blob();
        });
        const id = uid();
        const img = await registerImage(id, blob);
        const k = px720(300) / Math.max(img.w, img.h);
        const l = makeImage({ imageId: id, name: name.replace(/-/g, ' '), w: img.w * k, h: img.h * k, aspect: img.w / img.h });
        l.start = Math.max(0, now() - 0.0001);
        addLayer(l);
    } catch {
        setStatus(`Could not load ${name}`, true);
    }
}

function renderPicker() {
    document.querySelectorAll('[data-picker-tab]').forEach(b => b.classList.toggle('is-on', b.dataset.pickerTab === pickerTab));
    const grid = $('picker-grid');
    grid.innerHTML = '';
    grid.className = `picker-grid picker-grid--${pickerTab}`;
    const replacing = pickerMode === 'replace';
    const heading = (text) => {
        const h = document.createElement('h4');
        h.className = 'picker-group';
        h.textContent = text;
        grid.append(h);
    };

    // Search: every word must appear in the item's words, its group's title or group words.
    const words = ($('picker-search').value || '').toLowerCase().split(/\s+/).filter(Boolean);
    const hit = (...texts) => {
        const hay = texts.join(' ').toLowerCase();
        return words.every(w => hay.includes(w));
    };

    if (pickerTab === 'emoji') {
        EMOJI.forEach((group) => {
            const items = group.i.filter(e => hit(e, EMOJI_WORDS.get(e) || '', group.t, group.k || ''));

            if (!items.length) {
                return;
            }

            heading(group.t);
            items.forEach((e) => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'pick';
                b.textContent = e;
                b.addEventListener('click', () => pickSticker({ kind: 'emoji', glyph: e, icon: '' }));
                grid.append(b);
            });
        });
    } else if (pickerTab === 'icons') {
        ICONS.forEach((group) => {
            const items = group.i.filter(name => hit(name.replace(/-/g, ' '), group.t, group.k || ''));

            if (!items.length) {
                return;
            }

            heading(group.t);
            items.forEach((name) => {
                const ch = iconChar(name);

                if (!ch) {
                    return;
                }

                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'pick';
                b.title = name;
                b.innerHTML = `<i class="bi bi-${name}"></i>`;
                b.addEventListener('click', () => pickSticker({ kind: 'icon', glyph: ch, icon: name, ...(replacing ? {} : { size: px720(130) }) }));
                grid.append(b);
            });
        });
    } else {
        PICTURES.forEach((group) => {
            const items = group.i.filter(name => hit(name.replace(/-/g, ' '), group.t, group.k || ''));

            if (!items.length) {
                return;
            }

            heading(group.t);
            items.forEach((name) => {
                const src = `${group.dir}/${name}.${group.ext || 'webp'}`;
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'pick pick--graphic';
                b.title = name.replace(/-/g, ' ');
                b.innerHTML = `<img src="${src}" alt="${b.title}" loading="lazy" />`;
                b.addEventListener('click', () => addArt(src, name));
                grid.append(b);
            });
        });
    }

    if (!grid.children.length) {
        const p = document.createElement('p');
        p.className = 'picker-empty';
        p.textContent = 'Nothing found. Try another word, or another tab.';
        grid.append(p);
    }
}

/* ---------------------------------------------------------------- layer list */

function addLayer(l) {
    S.layers.push(l);
    S.selectedId = l.id;
    layoutTimeline();
    renderLayerList();
    renderProps();
    requestRender();
    commit();
}

function addText() {
    if (!S.video) {
        setStatus('Open a video first.', true);
        return;
    }

    const l = makeText();
    l.start = Math.max(0, now() - 0.0001);
    addLayer(l);
    const ta = $('props').querySelector('textarea');
    ta?.focus();
    ta?.select();
}

function select(id) {
    S.selectedId = id;
    const sl = S.layers.find(l => l.id === id);

    if (sl?.track?.kind) {
        S.targetKind = sl.track.kind;
        $('target-kind').value = sl.track.kind;
    }

    renderLayerList();
    renderProps();
    requestRender();
}

function deleteSelected() {
    const l = selected();

    if (!l) {
        return;
    }

    S.layers = S.layers.filter(x => x !== l);
    S.selectedId = null;
    layoutTimeline();
    renderLayerList();
    renderProps();
    requestRender();
    commit();
}

function duplicateSelected() {
    const l = selected();

    if (!l) {
        return;
    }

    const copy = JSON.parse(JSON.stringify(l));
    copy.id = uid();
    copy.ox += 30;
    copy.oy += 30;

    if (!copy.track && !copy.line) {
        copy.x += 30;
        copy.y += 30;
        copy.ox -= 30;
        copy.oy -= 30;
    }

    addLayer(copy);
}

let dragRow = null;

function renderLayerList() {
    const list = $('layer-list');
    list.innerHTML = '';

    if (!S.layers.length) {
        const li = document.createElement('li');
        li.className = 'empty';
        li.textContent = S.video ? 'No layers yet. Add Text or a Picture, or Pick target.' : 'Open a video first.';
        list.append(li);
        return;
    }

    [...S.layers].reverse().forEach((l) => {
        const li = document.createElement('li');
        li.className = `layer${l.id === S.selectedId ? ' is-selected' : ''}${l.hidden ? ' is-hidden' : ''}`;
        li.draggable = true;
        const grip = document.createElement('span');
        grip.className = 'icon-btn';
        grip.innerHTML = l.track ? '<i class="bi bi-crosshair" title="Follows a tracked target"></i>' : l.speed > 0 ? '<i class="bi bi-arrow-right" title="Drifts"></i>' : '<i class="bi bi-grip-vertical"></i>';
        const thumb = document.createElement('span');
        thumb.className = 'layer-thumb';

        if (l.type === 'image' && images.get(l.imageId)) {
            thumb.style.backgroundImage = `url("${images.get(l.imageId).url}")`;
            thumb.style.backgroundSize = 'contain';
        } else if (l.type === 'sticker') {
            thumb.innerHTML = l.kind === 'icon' ? `<i class="bi bi-${l.icon}"></i>` : '';

            if (l.kind !== 'icon') {
                thumb.textContent = l.glyph;
            }

            thumb.style.color = l.color;
        } else if (l.type === 'shape') {
            const icon = { scribble: 'circle', ellipse: 'circle', scribblebox: 'square', rect: 'square', arrowline: 'arrow-up-right', curved: 'arrow-return-right', arrow: 'arrow-right' }[l.shape] || 'bezier2';
            thumb.innerHTML = `<i class="bi bi-${icon}"></i>`;
            thumb.style.color = l.stroke;
        } else {
            const f = FONT_BY_ID[l.font] || FONTS[0];
            thumb.textContent = 'Aa';
            thumb.style.font = `${f.weight} 11px ${f.stack || `"${f.family}", sans-serif`}`;
            thumb.style.color = l.color;
        }

        const name = document.createElement('span');
        name.className = 'layer-name';
        name.textContent = layerName(l);
        const tools = document.createElement('span');
        tools.className = 'layer-tools';
        const eye = document.createElement('button');
        eye.type = 'button';
        eye.className = `icon-btn${l.hidden ? ' is-on' : ''}`;
        eye.title = l.hidden ? 'Show' : 'Hide';
        eye.innerHTML = `<i class="bi bi-${l.hidden ? 'eye-slash' : 'eye'}"></i>`;
        eye.addEventListener('click', (e) => {
            e.stopPropagation();
            l.hidden = !l.hidden;
            renderLayerList();
            requestRender();
            commit();
        });
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'icon-btn';
        del.title = 'Delete';
        del.innerHTML = '<i class="bi bi-trash3"></i>';
        del.addEventListener('click', (e) => {
            e.stopPropagation();
            S.selectedId = l.id;
            deleteSelected();
        });
        tools.append(eye, del);
        li.append(grip, thumb, name, tools);
        li.addEventListener('click', () => select(l.id));
        li.addEventListener('dragstart', () => {
            dragRow = l.id;
        });
        li.addEventListener('dragover', (e) => {
            e.preventDefault();
            const r = li.getBoundingClientRect();
            const above = e.clientY < r.top + r.height / 2;
            li.classList.toggle('is-drop-above', above);
            li.classList.toggle('is-drop-below', !above);
        });
        li.addEventListener('dragleave', () => li.classList.remove('is-drop-above', 'is-drop-below'));
        li.addEventListener('drop', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const r = li.getBoundingClientRect();
            const above = e.clientY < r.top + r.height / 2;

            if (dragRow && dragRow !== l.id) {
                const moving = S.layers.find(x => x.id === dragRow);
                S.layers = S.layers.filter(x => x !== moving);
                const i = S.layers.indexOf(l);
                // The list is drawn top layer first, so "above" means later in the array.
                S.layers.splice(above ? i + 1 : i, 0, moving);
                renderLayerList();
                requestRender();
                commit();
            }

            dragRow = null;
        });
        list.append(li);
    });
}

/* ---------------------------------------------------------------- properties */

function textDefs() {
    return [
        { type: 'text', key: 'text' },
        { type: 'heading', label: 'Presets' },
        {
            type: 'tiles', options: TEXT_PRESETS.map(p => ({ value: p.name, label: p.name, p: p.p })),
            draw: (c, opt, l) => drawTextTile(c, { ...opt.p, sample: 'Aa' }, { upper: l.upper }),
            after: () => {}
        },
        { type: 'heading', label: 'Type' },
        { key: 'font', label: 'Font', type: 'fontpick' },
        { key: 'size', label: 'Size', type: 'range', min: Math.round(S.vh * 0.015), max: Math.round(S.vh * 0.45), step: 1, format: pxf },
        { key: 'upper', label: 'Uppercase', type: 'check' },
        { key: 'align', label: 'Align', type: 'seg', options: [['left', '<i class="bi bi-text-left"></i>'], ['center', '<i class="bi bi-text-center"></i>'], ['right', '<i class="bi bi-text-right"></i>']] },
        { key: 'spacing', label: 'Spacing', type: 'range', min: -0.08, max: 0.5, step: 0.01, reset: 0, format: v => `${Math.round(v * 100)}` },
        { key: 'lineHeight', label: 'Line height', type: 'range', min: 0.7, max: 1.8, step: 0.05, reset: 1.05 },
        { key: 'fill', label: 'Fill', type: 'seg', options: [['solid', 'Solid'], ['gradient', 'Gradient']] },
        { key: 'color', label: 'Colour', type: 'color' },
        { key: 'color2', label: 'Colour 2', type: 'color', show: l => l.fill === 'gradient' },
        { key: 'stroke', label: 'Outline', type: 'range', min: 0, max: 0.25, step: 0.005, format: pct },
        { key: 'strokeColor', label: 'Outline col.', type: 'color', show: l => l.stroke > 0 },
        { key: 'shadow', label: 'Shadow', type: 'range', min: 0, max: 0.8, step: 0.01, format: pct },
        { key: 'shadowOffset', label: 'Shadow drop', type: 'range', min: -0.2, max: 0.3, step: 0.005, format: pct, show: l => l.shadow > 0 },
        { key: 'shadowColor', label: 'Shadow col.', type: 'color', show: l => l.shadow > 0 },
        { key: 'shadowAlpha', label: 'Shadow str.', type: 'range', min: 0, max: 1, step: 0.05, format: pct, show: l => l.shadow > 0 },
        { type: 'heading', label: 'Background' },
        {
            type: 'tiles', key: 'bg', options: TEXT_BGS.map(([value, label]) => ({ value, label })),
            draw: (c, opt, l) => drawTextTile(c, { bg: opt.value, ...(BG_COLOURS[opt.value] || {}), sample: 'Aa', shadow: 0, stroke: 0, distress: 0 }, { font: l.font, upper: false }),
            after: (l, v) => {
                Object.assign(l, BG_COLOURS[v] || {});

                if (v !== 'none' && l.stroke > 0.05 && ['box', 'pill', 'sticker', 'label'].includes(v)) {
                    l.stroke = 0;
                }

                syncProps();
            }
        },
        { key: 'bgColor', label: 'Colour', type: 'color', show: l => l.bg !== 'none' },
        { key: 'bgColor2', label: 'Colour 2', type: 'color', show: l => TWO_COLOUR_BGS.includes(l.bg) },
        { key: 'padX', label: 'Padding ↔', type: 'range', min: 0, max: 1.5, step: 0.02, format: pct, show: l => l.bg !== 'none' },
        { key: 'padY', label: 'Padding ↕', type: 'range', min: 0, max: 1, step: 0.02, format: pct, show: l => l.bg !== 'none' },
        { key: 'radius', label: 'Corners', type: 'range', min: 0, max: 0.6, step: 0.01, format: pct, show: l => RADIUS_BGS.includes(l.bg) },
        { type: 'buttons', show: l => ROUGH_BGS.includes(l.bg) || l.bg === 'burst' || l.distress > 0, buttons: [{ label: '<i class="bi bi-shuffle"></i> New shape', title: 'Another random edge, brush or wear pattern', onClick: (l) => { l.seed = newSeed(); } }] },
        { key: 'distress', label: 'Worn', type: 'range', min: 0, max: 1, step: 0.02, reset: 0, format: pct }
    ];
}

function stickerDefs() {
    return [
        { type: 'buttons', buttons: [{ label: '<i class="bi bi-arrow-left-right"></i> Change…', onClick: () => openPicker('replace') }] },
        { key: 'size', label: 'Size', type: 'range', min: 8, max: Math.round(S.vh), step: 1, format: pxf },
        { key: 'color', label: 'Colour', type: 'color', show: l => l.kind === 'icon' },
        { key: 'outline', label: 'Die-cut edge', type: 'range', min: 0, max: 0.15, step: 0.005, reset: 0, format: pct },
        { key: 'outlineColor', label: 'Edge colour', type: 'color', show: l => l.outline > 0 },
        { key: 'shadow', label: 'Shadow', type: 'range', min: 0, max: 0.5, step: 0.01, reset: 0, format: pct },
        { key: 'badge', label: 'Badge', type: 'seg', options: [['none', 'None'], ['circle', '<i class="bi bi-circle-fill"></i>'], ['square', '<i class="bi bi-square-fill"></i>']] },
        { key: 'badgeColor', label: 'Badge colour', type: 'color', show: l => l.badge !== 'none' },
        { key: 'badgePad', label: 'Badge size', type: 'range', min: 0, max: 0.8, step: 0.02, format: pct, show: l => l.badge !== 'none' }
    ];
}

function shapeDefaults(kind) {
    if (STROKE_SHAPES.includes(kind)) {
        return { fillOn: false, strokeW: px720(12) };
    }

    if (kind === 'sparkle' || kind === 'burst' || kind === 'arrow') {
        return { fillOn: true, strokeW: 0 };
    }

    return {};
}

function shapeDefs() {
    return [
        { key: 'shape', label: 'Kind', type: 'select', options: GRAPHIC_SHAPES, after: (l, v) => { Object.assign(l, shapeDefaults(v)); syncProps(); } },
        { key: 'fillOn', label: 'Fill', type: 'check', show: l => !STROKE_SHAPES.includes(l.shape) },
        { key: 'fill', label: 'Fill colour', type: 'color', show: l => l.fillOn && !STROKE_SHAPES.includes(l.shape) },
        { key: 'strokeW', label: 'Line', type: 'range', min: 0, max: px720(60), step: 1, format: pxf },
        { key: 'bend', label: 'Bend', type: 'range', min: -1, max: 1, step: 0.02, reset: 0, format: signed, show: l => l.shape === 'arrowline' },
        { key: 'head', label: 'Head', type: 'seg', options: [['open', 'Open'], ['filled', 'Filled']], show: l => l.shape === 'arrowline' },
        { key: 'stroke', label: 'Line colour', type: 'color', show: l => l.strokeW > 0 },
        { key: 'radius', label: 'Corners', type: 'range', min: 0, max: px720(200), step: 1, format: pxf, show: l => l.shape === 'rect' },
        { key: 'shadow', label: 'Shadow', type: 'range', min: 0, max: px720(80), step: 1, reset: 0, format: pxf },
        { type: 'buttons', show: l => STROKE_SHAPES.includes(l.shape), buttons: [{ label: '<i class="bi bi-shuffle"></i> Redraw', onClick: (l) => { l.seed = newSeed(); } }] }
    ];
}

function imageDefs() {
    const maxW = Math.max(S.vw, S.vh) * 1.5;
    return [
        { key: 'w', label: 'Size', type: 'range', min: 8, max: Math.round(maxW), step: 1, format: pxf, after: (l) => { l.h = l.w / (l.aspect || 1); } },
        { key: 'flip', label: 'Mirror', type: 'check' },
        { key: 'radius', label: 'Corners', type: 'range', min: 0, max: 0.5, step: 0.01, format: pct },
        { key: 'border', label: 'Border', type: 'range', min: 0, max: Math.round(S.vh * 0.04), step: 1, format: pxf },
        { key: 'borderColor', label: 'Border col.', type: 'color', show: l => l.border > 0 },
        { key: 'shadow', label: 'Shadow', type: 'range', min: 0, max: Math.round(S.vh * 0.08), step: 1, format: pxf }
    ];
}

const DIRS = [[180, '<i class="bi bi-arrow-left"></i>', 'Left'], [270, '<i class="bi bi-arrow-up"></i>', 'Up'], [90, '<i class="bi bi-arrow-down"></i>', 'Down'], [0, '<i class="bi bi-arrow-right"></i>', 'Right']];

function setFollow(l, mode) {
    // Freeze the axis that stops following where the target is right now.
    const raw = anchorAt({ ...l, follow: 'xy' }, frameAt(now()), true);
    l.fixX = raw.x;
    l.fixY = raw.y;
    l.follow = mode;
}

function motionDefs() {
    return [
        { type: 'heading', label: 'Follow a target' },
        {
            type: 'buttons', buttons: [
                { label: '<i class="bi bi-bullseye"></i> Pick target', title: 'Drag a box around the thing to follow (P)', onClick: () => setTool('pick') },
                { label: '<i class="bi bi-skip-backward-fill"></i> Track', title: 'Track backwards from this frame (⇧Enter)', onClick: () => track(-1) },
                { label: 'Track <i class="bi bi-skip-forward-fill"></i>', title: 'Track forwards from this frame (Enter)', onClick: () => track(1) }
            ]
        },
        {
            type: 'buttons', show: l => !!l.track, buttons: [
                { label: '<i class="bi bi-scissors"></i> Clear after here', title: 'Forget the track after this frame', onClick: l => clearTrack(l, 1) },
                { label: '<i class="bi bi-scissors"></i> Before here', title: 'Forget the track before this frame', onClick: l => clearTrack(l, -1) },
                {
                    label: '<i class="bi bi-magic"></i> Remove jumps', title: 'Smooth out points that suddenly leap away and come back',
                    onClick: (l) => {
                        const n = despike(l);
                        setStatus(n ? `Fixed ${n} jumpy frame${n === 1 ? '' : 's'}.` : 'No jumps found.');
                        requestRender();
                    }
                },
                { label: '<i class="bi bi-x-lg"></i> Unpin', title: 'Stop following; the layer stays where it is now', onClick: l => unpin(l) }
            ]
        },
        {
            key: 'follow', label: 'Follow', type: 'seg', show: l => !!l.track,
            options: [['xy', 'Both', 'Follow in every direction'], ['x', '↔ only', 'Follow only left–right; height stays fixed'], ['y', '↕ only', 'Follow only up–down; left–right stays fixed']],
            onPick: null
        },
        {
            key: 'track.kind', label: 'Target', type: 'seg', show: l => !!l.track,
            options: [['object', 'Object', 'Something solid: a sign, a face, a car'], ['surface', 'Surface', 'Water, smoke, grass, a crowd — things that keep changing look. Use a big box.']],
            after: (l, v) => {
                S.targetKind = v;
                l.float = v === 'surface';
                $('target-kind').value = v;
                setStatus('Press Track to re-track with this setting.');
            }
        },
        { key: 'followScale', label: 'Grow & shrink', type: 'check', show: l => !!l.track && l.track.kind !== 'surface' },
        { key: 'float', label: 'Float in place', type: 'check', show: l => l.track?.kind === 'surface' },
        { key: 'floatWin', label: 'Wave motion', type: 'range', min: 0.15, max: 2, step: 0.05, reset: 0.5, format: v => (v < 0.4 ? 'calm' : v < 0.8 ? 'gentle' : v < 1.4 ? 'lively' : 'wild'), show: l => l.track?.kind === 'surface' && l.float },
        { type: 'note', label: 'Stays where you put it and only bobs with the waves, instead of flowing away with the water.', show: l => l.track?.kind === 'surface' },
        { key: 'smooth', label: 'Smoothing', type: 'range', min: 0, max: 15, step: 1, reset: 2, format: v => `${v} fr`, show: l => !!l.track },
        { type: 'heading', label: 'Drift' },
        { key: 'speed', label: 'Speed', type: 'range', min: 0, max: Math.round(Math.max(S.vw, S.vh)), step: 1, reset: 0, format: v => `${v} px/s` },
        { key: 'angle', label: 'Direction', type: 'range', min: 0, max: 359, step: 1, reset: 0, format: deg, show: l => l.speed > 0 },
        { key: 'angle', label: '', type: 'seg', options: DIRS, show: l => l.speed > 0 },
        { key: 'wrap', label: 'Wrap around', type: 'check', show: l => l.speed > 0 },
        { type: 'heading', label: 'Pointer line' },
        { key: 'line', label: 'Line to point', type: 'check' },
        { key: 'lineColor', label: 'Colour', type: 'color', show: l => l.line },
        { key: 'lineWidth', label: 'Width', type: 'range', min: 1, max: Math.round(S.vh * 0.02) + 2, step: 0.5, format: pxf, show: l => l.line },
        { key: 'dot', label: 'Dot at point', type: 'check', show: l => l.line }
    ];
}

function timingDefs() {
    return [
        { type: 'heading', label: 'Timing' },
        {
            type: 'buttons', buttons: [
                { label: '<i class="bi bi-chevron-bar-left"></i> Start here', title: 'Appear from this moment ([)', onClick: l => setStart(l) },
                { label: 'End here <i class="bi bi-chevron-bar-right"></i>', title: 'Disappear after this moment (])', onClick: l => setEnd(l) },
                { label: '<i class="bi bi-arrows"></i> Whole video', onClick: (l) => { l.start = 0; l.end = null; } }
            ]
        },
        { key: 'fade', label: 'Fade in/out', type: 'range', min: 0, max: 2, step: 0.05, reset: 0, format: v => `${v.toFixed(2)} s` },
        { type: 'heading', label: 'Layer' },
        { key: 'opacity', label: 'Opacity', type: 'range', min: 0, max: 1, step: 0.01, reset: 1, format: pct },
        { key: 'rot', label: 'Rotation', type: 'range', min: -180, max: 180, step: 0.5, reset: 0, format: deg },
        {
            type: 'buttons', buttons: [
                { label: '<i class="bi bi-copy"></i> Duplicate', onClick: () => duplicateSelected() },
                { label: '<i class="bi bi-trash3"></i> Delete', onClick: () => deleteSelected() }
            ]
        }
    ];
}

function setStart(l) {
    const end = l.end == null ? S.duration : l.end;
    l.start = Math.min(now(), end - 1 / S.fps);
}

function setEnd(l) {
    const v = Math.max(now(), l.start + 1 / S.fps);
    l.end = v >= S.duration - 0.5 / S.fps ? null : v;
}

function clearTrack(l, dir) {
    const f = frameAt(now());

    for (const k of Object.keys(l.track.samples).map(Number)) {
        if ((k - f) * dir > 0) {
            delete l.track.samples[k];
        }
    }

    l.track.keys = l.track.keys.filter(k => (k - f) * dir <= 0);

    if (l.track.lost != null && (l.track.lost - f) * dir > 0) {
        l.track.lost = null;
    }

    touchTrack(l);
}

function unpin(l) {
    const g = placeAt(l, now());
    const rad = (l.angle * Math.PI) / 180;
    const dt = Math.max(0, now() - l.start);
    l.track = null;
    l.x = g.ax - Math.cos(rad) * l.speed * dt;
    l.y = g.ay - Math.sin(rad) * l.speed * dt;
    l.ox = (g.cx - g.ax) / g.sc;
    l.oy = (g.cy - g.ay) / g.sc;
    renderProps();
    renderLayerList();
}

function trackStatus(l) {
    const tr = l.track;

    if (!tr) {
        return { text: 'Not following anything. Pick target, then drag a box around what this should stick to.', lost: false };
    }

    const arr = trackFrames(l);
    const a = arr[0];
    const b = arr[arr.length - 1];
    let text = `Tracked ${arr.length} frames (${fmtTime(a / S.fps)}–${fmtTime((b + 1) / S.fps)}), ${tr.keys.length} fixed by hand.`;

    if (tr.lost != null) {
        text += ` Lost at ${fmtTime(tr.lost / S.fps)}.`;
    }

    return { text, lost: tr.lost != null };
}

function section(host, title) {
    const sec = document.createElement('section');
    sec.className = 'section';
    const h = document.createElement('h3');
    h.textContent = title;
    sec.append(h);
    host.append(sec);
    return sec;
}

function renderProps() {
    const host = $('props');
    host.innerHTML = '';
    fieldRefreshers = [];
    const l = selected();

    if (!l) {
        const p = document.createElement('div');
        p.className = 'empty';
        p.textContent = S.video ? 'Click a layer on the video or in the list to edit it.' : 'Open a video to start.';
        host.append(p);
        return;
    }

    const onChange = (def) => {
        if (def.key === 'follow') {
            // seg sets the value directly; freeze the other axis at the current point.
            const mode = l.follow;
            l.follow = 'xy';
            setFollow(l, mode);
        }

        if (def.key === 'speed' || def.key === 'text' || def.key === 'track') {
            renderLayerList();
        }

        requestRender();
        commit();
    };

    const title = { text: 'Text', image: 'Picture', sticker: l.kind === 'icon' ? 'Icon' : 'Emoji', shape: 'Graphic' }[l.type];
    const defs = { text: textDefs, image: imageDefs, sticker: stickerDefs, shape: shapeDefs }[l.type]();
    const main = section(host, title);
    fieldRefreshers.push(buildFields(main, defs, selected, (def) => {
        if (def.type === 'tiles' && !def.key) {
            return;
        }

        if (def.key === 'text') {
            renderLayerList();
        }

        requestRender();
        commit();
    }));

    // Presets apply a whole look at once.
    if (l.type === 'text') {
        const tiles = main.querySelectorAll('.tiles')[0];
        tiles?.querySelectorAll('.tile').forEach((b, i) => {
            b.addEventListener('click', () => {
                Object.assign(l, TEXT_PRESETS[i].p);
                syncProps();
                requestRender();
                commit();
            });
        });
    }

    const mot = section(host, 'Motion');
    const status = document.createElement('p');
    status.className = 'track-status';
    mot.append(status);
    const refreshStatus = () => {
        const s = trackStatus(l);
        status.textContent = s.text;
        status.classList.toggle('is-lost', s.lost);
    };
    refreshStatus();
    fieldRefreshers.push(refreshStatus);
    fieldRefreshers.push(buildFields(mot, motionDefs(), selected, onChange));

    const tim = section(host, 'Timing & layer');
    const when = document.createElement('p');
    when.className = 'note';
    tim.append(when);
    const refreshWhen = () => {
        const end = l.end == null ? S.duration : l.end;
        when.textContent = `Shown ${fmtTime(l.start)} → ${fmtTime(end)}`;
    };
    refreshWhen();
    fieldRefreshers.push(refreshWhen);
    fieldRefreshers.push(buildFields(tim, timingDefs(), selected, (def) => {
        refreshWhen();
        requestRender();
        commit();
    }));
}

/* ---------------------------------------------------------------- undo & saving */

const undoStack = [];
const future = [];
let lastSaved = '';
let commitTimer = 0;

function snapshot() {
    return JSON.stringify({ layers: S.layers, fps: S.fps });
}

function commit() {
    clearTimeout(commitTimer);
    commitTimer = setTimeout(() => {
        const snap = snapshot();

        if (snap === lastSaved) {
            return;
        }

        undoStack.push(snap);

        if (undoStack.length > 60) {
            undoStack.shift();
        }

        future.length = 0;
        lastSaved = snap;
        updateUndoButtons();
        saveProject();
    }, 300);
}

function restoreSnap(snap) {
    const d = JSON.parse(snap);
    S.layers = d.layers;
    lastSaved = snap;

    if (!S.layers.find(l => l.id === S.selectedId)) {
        S.selectedId = null;
    }

    sortedCache.clear();
    layoutTimeline();
    renderLayerList();
    renderProps();
    requestRender();
    updateUndoButtons();
    saveProject();
}

function undo() {
    if (busy() || undoStack.length < 2) {
        return;
    }

    future.push(undoStack.pop());
    restoreSnap(undoStack[undoStack.length - 1]);
}

function redo() {
    if (busy() || !future.length) {
        return;
    }

    const s = future.pop();
    undoStack.push(s);
    restoreSnap(s);
}

function updateUndoButtons() {
    $('undo').disabled = undoStack.length < 2;
    $('redo').disabled = !future.length;
}

const DB = {
    db: null,
    open() {
        if (this.db) {
            return Promise.resolve(this.db);
        }

        return new Promise((res, rej) => {
            const r = indexedDB.open('video-track', 1);
            r.onupgradeneeded = () => r.result.createObjectStore('projects');
            r.onsuccess = () => {
                this.db = r.result;
                res(this.db);
            };
            r.onerror = () => rej(r.error);
        });
    },
    async get(key) {
        const db = await this.open();
        return new Promise((res, rej) => {
            const r = db.transaction('projects').objectStore('projects').get(key);
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
        });
    },
    async put(key, value) {
        const db = await this.open();
        return new Promise((res, rej) => {
            const tx = db.transaction('projects', 'readwrite');
            tx.objectStore('projects').put(value, key);
            tx.oncomplete = res;
            tx.onerror = () => rej(tx.error);
        });
    }
};

let saveTimer = 0;

function saveProject() {
    if (!S.sig) {
        return;
    }

    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
        try {
            const used = {};
            S.layers.forEach((l) => {
                if (l.type === 'image' && images.get(l.imageId)) {
                    used[l.imageId] = images.get(l.imageId).blob;
                }
            });
            await DB.put(S.sig, { layers: S.layers, fps: S.fps, images: used, saved: Date.now() });
        } catch {
            // Private windows can refuse storage; the work just isn't kept.
        }
    }, 500);
}

async function restoreProject() {
    try {
        const d = await DB.get(S.sig);

        if (!d || !d.layers?.length) {
            return false;
        }

        for (const [id, blob] of Object.entries(d.images || {})) {
            if (!images.has(id)) {
                await registerImage(id, blob).catch(() => {});
            }
        }

        S.layers = d.layers;

        if (d.fps) {
            S.fps = d.fps;
            fillFps();
        }

        return true;
    } catch {
        return false;
    }
}

/* ---------------------------------------------------------------- export */

function pickMime() {
    const types = [
        'video/mp4;codecs=avc1.640028,mp4a.40.2',
        'video/mp4;codecs=avc1.4d0028,mp4a.40.2',
        'video/mp4;codecs=avc1,mp4a.40.2',
        'video/mp4',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm'
    ];
    return types.find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
}

let audioOut = null;

function audioTracks() {
    try {
        if (!audioOut) {
            const ac = new AudioContext();
            const src = ac.createMediaElementSource(S.video);
            const dest = ac.createMediaStreamDestination();
            src.connect(ac.destination);
            src.connect(dest);
            audioOut = { ac, dest, video: S.video };
        }

        if (audioOut.video !== S.video) {
            const src = audioOut.ac.createMediaElementSource(S.video);
            src.connect(audioOut.ac.destination);
            src.connect(audioOut.dest);
            audioOut.video = S.video;
        }

        audioOut.ac.resume();
        return audioOut.dest.stream.getAudioTracks();
    } catch {
        return [];
    }
}

async function exportVideo() {
    if (S.exporting) {
        S.exporting.cancel = true;
        S.video.pause();
        return;
    }

    if (!S.video || S.tracking) {
        return;
    }

    const mime = pickMime();

    if (!mime) {
        setStatus('This browser can\'t record video. Try Chrome or Safari.', true);
        return;
    }

    await document.fonts.ready;
    const short = Number($('export-size').value);
    const es = Math.min(1, 3840 / Math.max(S.vw, S.vh), short >= 2160 ? 1 : short / Math.min(S.vw, S.vh));
    const ec = canvasOf(Math.round(S.vw * es / 2) * 2, Math.round(S.vh * es / 2) * 2);
    const ectx = ec.getContext('2d');
    let stream = ec.captureStream(0);
    let vtrack = stream.getVideoTracks()[0];
    const manual = typeof vtrack.requestFrame === 'function';

    if (!manual) {
        stream = ec.captureStream(S.fps);
        vtrack = stream.getVideoTracks()[0];
    }

    audioTracks().forEach(t => stream.addTrack(t));
    const bitrate = Math.min(40e6, Math.max(4e6, ec.width * ec.height * S.fps * 0.1));
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate, audioBitsPerSecond: 192000 });
    const chunks = [];
    rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    const job = { canvas: ec, cancel: false };
    S.exporting = job;
    updateBusy();
    pause();
    await seekTo(0);

    const draw = (t) => {
        ectx.setTransform(es, 0, 0, es, 0, 0);
        ectx.drawImage(S.video, 0, 0, S.vw, S.vh);
        drawScene(ectx, t, es);

        if (manual) {
            vtrack.requestFrame();
        }

        const p = Math.min(1, t / S.duration);
        $('export-progress').firstElementChild.style.width = `${p * 100}%`;
        setStatus(`Recording… ${Math.round(p * 100)}%  (click again to cancel)`);
        requestRender();
    };

    draw(0);
    rec.start(1000);
    const finished = once(S.video, 'ended');
    const useVfc = 'requestVideoFrameCallback' in S.video;
    const onFrame = (_, md) => {
        if (S.exporting !== job) {
            return;
        }

        draw(md.mediaTime);
        S.video.requestVideoFrameCallback(onFrame);
    };
    const onRaf = () => {
        if (S.exporting !== job) {
            return;
        }

        draw(S.video.currentTime);
        requestAnimationFrame(onRaf);
    };

    if (useVfc) {
        S.video.requestVideoFrameCallback(onFrame);
    } else {
        requestAnimationFrame(onRaf);
    }

    try {
        await S.video.play();
    } catch {
        job.cancel = true;
    }

    await Promise.race([finished, new Promise(res => {
        const iv = setInterval(() => {
            if (job.cancel) {
                clearInterval(iv);
                res();
            }
        }, 100);
        finished.then(() => clearInterval(iv));
    })]);

    const stopped = once(rec, 'stop');
    rec.stop();
    await stopped;
    S.exporting = null;
    updateBusy();
    $('export-progress').firstElementChild.style.width = '0';
    requestRender();

    if (job.cancel) {
        setStatus('Export cancelled.');
        return;
    }

    const blob = new Blob(chunks, { type: mime.split(';')[0] });
    const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${S.name.replace(/\.[^.]+$/, '')}-tracked.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    setStatus(`Saved ${a.download} (${(blob.size / 1048576).toFixed(1)} MB).`);
}

function updateBusy() {
    const tracking = !!S.tracking;
    const exporting = !!S.exporting;
    $('track-badge').hidden = !tracking;
    $('export-progress').hidden = !exporting;
    $('export').innerHTML = exporting ? '<i class="bi bi-x-lg"></i> Cancel export' : '<i class="bi bi-download"></i> Export video';
    $('export').disabled = !S.video || tracking;
    ['track-fwd', 'track-back', 'play', 'step-back', 'step-fwd', 'add-text'].forEach((id) => {
        $(id).disabled = tracking || exporting;
    });
}

/* ---------------------------------------------------------------- misc */

function setStatus(text, error = false) {
    const el = $('status');
    el.textContent = text;
    el.classList.toggle('is-error', error);
}

function isTyping(e) {
    const t = e.target;
    return t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !['range', 'checkbox', 'color', 'file'].includes(t.type)) || t.isContentEditable);
}

function initKeys() {
    document.addEventListener('keydown', (e) => {
        if ($('picker').open) {
            return;
        }

        if (isTyping(e)) {
            if (e.key === 'Escape') {
                e.target.blur();
            }

            return;
        }

        const mod = e.metaKey || e.ctrlKey;
        const l = selected();

        if (mod && e.key.toLowerCase() === 'z') {
            e.preventDefault();

            if (e.shiftKey) {
                redo();
            } else {
                undo();
            }

            return;
        }

        if (mod && e.key.toLowerCase() === 'd') {
            e.preventDefault();
            duplicateSelected();
            return;
        }

        if (mod) {
            return;
        }

        switch (e.key) {
            case ' ':
                e.preventDefault();
                togglePlay();
                break;
            case 'ArrowLeft':
                e.preventDefault();
                stepFrames(e.shiftKey ? -10 : -1);
                break;
            case 'ArrowRight':
                e.preventDefault();
                stepFrames(e.shiftKey ? 10 : 1);
                break;
            case 'Enter':
                e.preventDefault();
                track(e.shiftKey ? -1 : 1);
                break;
            case 'Escape':
                if (S.tracking) {
                    stopTracking();
                } else if (S.tool === 'pick') {
                    S.drag = null;
                    setTool('select');
                } else {
                    select(null);
                }

                break;
            case 'p':
            case 'P':
                if (S.video && !busy()) {
                    setTool('pick');
                }

                break;
            case 'v':
            case 'V':
                setTool('select');
                break;
            case 'a':
            case 'A':
            case 'o':
            case 'O':
            case 'b':
            case 'B':
                if (S.video && !busy()) {
                    setTool({ a: 'arrow', o: 'circle', b: 'box' }[e.key.toLowerCase()]);
                }

                break;
            case 't':
            case 'T':
                if (!busy()) {
                    e.preventDefault();
                    addText();
                }

                break;
            case '[':
                if (l) {
                    setStart(l);
                    syncProps();
                    requestRender();
                    commit();
                }

                break;
            case ']':
                if (l) {
                    setEnd(l);
                    syncProps();
                    requestRender();
                    commit();
                }

                break;
            case 'Delete':
            case 'Backspace':
                if (l && !busy()) {
                    e.preventDefault();
                    deleteSelected();
                }

                break;
            default:
        }
    });
}

function initDrop() {
    let depth = 0;
    window.addEventListener('dragenter', (e) => {
        if (!e.dataTransfer?.types.includes('Files')) {
            return;
        }

        depth++;
        $('drop-hint').hidden = false;
    });
    window.addEventListener('dragleave', () => {
        depth = Math.max(0, depth - 1);

        if (!depth) {
            $('drop-hint').hidden = true;
        }
    });
    window.addEventListener('dragover', e => e.preventDefault());
    window.addEventListener('drop', (e) => {
        e.preventDefault();
        depth = 0;
        $('drop-hint').hidden = true;
        const files = [...(e.dataTransfer?.files || [])];
        const vid = files.find(f => f.type.startsWith('video/'));
        const imgs = files.filter(f => f.type.startsWith('image/'));

        if (vid) {
            loadVideo(vid).then(() => imgs.length && addImageFiles(imgs));
        } else if (imgs.length) {
            addImageFiles(imgs);
        }
    });
}

function init() {
    const pickVideo = (e) => {
        const f = e.target.files[0];
        e.target.value = '';

        if (f) {
            loadVideo(f);
        }
    };
    $('video-input').addEventListener('change', pickVideo);
    $('video-input-2').addEventListener('change', pickVideo);
    $('image-input').addEventListener('change', (e) => {
        const files = [...e.target.files];
        e.target.value = '';
        addImageFiles(files);
    });
    $('add-text').addEventListener('click', addText);
    $('undo').addEventListener('click', undo);
    $('redo').addEventListener('click', redo);
    $('play').addEventListener('click', togglePlay);
    $('step-back').addEventListener('click', () => stepFrames(-1));
    $('step-fwd').addEventListener('click', () => stepFrames(1));
    $('track-fwd').addEventListener('click', () => track(1));
    $('track-back').addEventListener('click', () => track(-1));
    $('track-stop').addEventListener('click', stopTracking);
    $('export').addEventListener('click', exportVideo);
    $('target-kind').addEventListener('change', (e) => {
        S.targetKind = e.target.value;
        const l = selected();

        if (l?.track) {
            l.track.kind = S.targetKind;
            l.float = S.targetKind === 'surface';
            syncProps();
            commit();
            setStatus('Press Track to re-track with this setting.');
        }

        e.target.blur();
    });
    $('fps').addEventListener('change', (e) => {
        S.fps = Number(e.target.value);
        sortedCache.clear();
        requestRender();
        commit();
        setStatus('Frame rate changed. Tracks made at the old rate may need re-tracking.');
    });
    document.querySelectorAll('[data-open-picker]').forEach((b) => {
        b.addEventListener('click', () => {
            pickerTab = b.dataset.openPicker;
            openPicker('add');
        });
    });
    document.querySelectorAll('[data-picker-tab]').forEach((b) => {
        b.addEventListener('click', () => {
            pickerTab = b.dataset.pickerTab;
            renderPicker();
            $('picker-search').focus();
        });
    });
    $('picker-search').addEventListener('input', renderPicker);
    $('picker-close').addEventListener('click', () => $('picker').close());
    $('picker').addEventListener('click', (e) => {
        if (e.target === $('picker')) {
            $('picker').close();
        }
    });
    document.querySelectorAll('[data-tool]').forEach((b) => {
        b.addEventListener('click', () => {
            if (S.video && !busy()) {
                setTool(b.dataset.tool);
            }
        });
    });
    initCanvasInput();
    initTimeline();
    initKeys();
    initDrop();
    new ResizeObserver(layoutCanvas).observe($('viewport'));
    new ResizeObserver(layoutTimeline).observe($('timeline-wrap'));
    window.addEventListener('resize', layoutCanvas);
    layoutCanvas();
    renderLayerList();
    renderProps();
    updateBusy();
    updateUndoButtons();
    updateTimecode();
    requestAnimationFrame(loop);
    window.VT = S;
}

init();
