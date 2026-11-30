'use strict';

/*
 * Film Dev: a development timer that works out the times (push/pull, developer
 * temperature, chemistry reuse) and then talks you through every step: when to
 * pour, agitate, invert and drain, with a pause between steps.
 *
 * Times are approximate starting points from kit sheets and common practice;
 * every process can be edited, duplicated and saved in the browser.
 */

const PRESETS = [
    {
        id: 'kodak-c41',
        name: 'Kodak Flexicolor C-41',
        note: 'Kodak Z-131, sink line / small tank: developer 3:15 at 37.8 ± 0.15 °C (water bath 38.5 °C); bleach and fixer 6:30, washes 3:15, stabilizer 1:30, all 24–41 °C. Push (Portra 400UC/800): +1 → 3:45, +2 → 4:15, other baths unchanged. Unreplenished, 1 L of developer does 3 rolls of 135-36 ISO 400+ (4 of ISO 100–200; 120: 2 / 3) and is then discarded. Kodak gives no extra time for reuse; +2% developer time per roll already through it is common home practice. Bleach, fixer and stabilizer last twice as many rolls.',
        pushMode: 'add', pushAdd: 30, pullAdd: 30, pushPct: 25, pullPct: 20, pushTable: {},
        tempCoef: 15, reusePct: 2, reuseAdd: 0, capacity: 3, colour: true,
        steps: [
            { name: 'Pre-warm', bath: '', kind: 'prep', temp: 38.5, time: 60, agitation: [0, 0, 0], note: 'Rinse the tank with warm water under the tap' },
            { name: 'Developer', bath: '1', kind: 'dev', temp: 37.8, time: 195, agitation: [30, 15, 2], note: 'Keep it at 37.8 °C — water bath 38.5 °C' },
            { name: 'Bleach', bath: '2', kind: 'chem', temp: 24, tempMax: 41, time: 390, agitation: [30, 30, 2] },
            { name: 'Wash', bath: '', kind: 'wash', temp: 24, tempMax: 41, time: 195, agitation: [0, 0, 0] },
            { name: 'Fixer', bath: '3', kind: 'chem', temp: 24, tempMax: 41, time: 390, agitation: [30, 30, 3], note: '2–3 inversions' },
            { name: 'Wash', bath: '', kind: 'wash', temp: 24, tempMax: 41, time: 195, agitation: [0, 0, 0] },
            { name: 'Stabilizer', bath: '4', kind: 'chem', temp: 24, tempMax: 41, time: 90, agitation: [30, 0, 0], note: 'Agitate only the first 30 s' }
        ]
    },
    {
        id: 'jobo-c41',
        name: 'JOBO C-41 (#9240)',
        note: 'JOBO #9240 sheet (2022.10), rotary, 1 L per 16 rolls: developer 3:15 at 38.0 ± 0.3 °C; rolls 5–8 3:30, 9–12 3:45, 13–16 4:00; bleach 6:30 → 8:00 the same way (+30 s every 4 rolls). Times include 10 s drain. Working developer keeps 1 week. JOBO gives no push or temperature table: +30 s a stop and 15 %/°C are the usual C-41 starting points. In a hand tank agitate more than usual: the kit is made for rotation.',
        pushMode: 'add', pushAdd: 30, pullAdd: 30, pushPct: 25, pullPct: 20, pushTable: {},
        tempCoef: 15, reusePct: 0, reuseAdd: 15, reuseBatch: 4, capacity: 16, colour: true,
        steps: [
            { name: 'Prewash', bath: '', kind: 'prep', temp: 38, time: 180, agitation: [0, 0, 0], note: '38 ± 1 °C water; no need to change it' },
            { name: 'Developer', bath: 'N1', kind: 'dev', temp: 38, time: 195, agitation: [30, 15, 2], note: '38.0 ± 0.3 °C — pour it in quickly' },
            { name: 'Bleach', bath: 'N2', kind: 'chem', temp: 35, tempMax: 41, time: 390, reuseAdd: 30, agitation: [30, 30, 2], note: '38 ± 3 °C' },
            { name: 'Fixer', bath: 'N3', kind: 'chem', temp: 35, tempMax: 41, time: 260, agitation: [30, 30, 2], note: '38 ± 3 °C' },
            { name: 'Wash', bath: '', kind: 'wash', temp: 24, tempMax: 41, time: 180, agitation: [0, 0, 0], note: 'Change the water every 30–45 s' },
            { name: 'Stabilizer', bath: 'N4', kind: 'chem', temp: 24, tempMax: 26, time: 60, agitation: [0, 0, 0], note: 'JOBO: in a separate tray, no agitation; rinse anything it touches' }
        ]
    },
    {
        id: 'cinestill-cs41',
        name: 'CineStill Cs41 (2-bath)',
        note: 'CineStill Cs41 sheet: developer 3:30 at 102 °F (39 °C); without a water bath (inversions) start the developer 2 °F (1 °C) warmer. Lower temperatures from CineStill’s chart: 95 °F 5:45, 90 °F 8:30, 85 °F 13:00, 80 °F 21:00, 75 °F 35:00, 72 °F 50:00 (agitate less at the long times). Push +1 ×1.30, +2 ×1.75, +3 ×2.50, pull −1 2:45. Reuse (1 L): +2% developer time per roll already developed (500 ml: 4%, 2 L: 1%); not for push. 1 L does 8 rolls reliably, up to 24 with the reuse rule. Blix time never changes.',
        pushMode: 'table', pushAdd: 30, pullAdd: 30, pushPct: 30, pullPct: 20, pushTable: { '-1': 165, 1: 273, 2: 368, 3: 525 },
        tempCoef: 16, tempTable: { 38.9: 210, 35: 345, 32.2: 510, 29.4: 780, 26.7: 1260, 23.9: 2100, 22.2: 3000 }, reusePct: 2, reuseAdd: 0, capacity: 24, colour: true,
        steps: [
            { name: 'Pre-soak', bath: '', kind: 'prep', temp: 38.9, time: 60, agitation: [0, 0, 0], note: 'Optional: water at the developer temperature' },
            { name: 'Developer', bath: '1', kind: 'dev', temp: 38.9, time: 210, agitation: [10, 30, 4], note: '102 °F; +2 °F without a water bath' },
            { name: 'Blix', bath: '2', kind: 'chem', temp: 24, tempMax: 40, time: 480, agitation: [10, 30, 4], note: 'No extra time when reused' },
            { name: 'Wash', bath: '', kind: 'wash', temp: 24, tempMax: 40, time: 180, agitation: [0, 0, 0], note: 'Running water, or fill and empty the tank 7 times' },
            { name: 'Stabilizer', bath: '3', kind: 'chem', temp: 20, tempMax: 25, time: 60, agitation: [15, 0, 0], note: 'Optional for modern films; room temperature, 0:30–1:00' }
        ]
    },
    {
        id: 'tetenal-e6',
        name: 'Tetenal Colortec E-6 (3-bath)',
        note: 'Tetenal Colortec E-6 3-bath sheet (2021), 1 L for 12 rolls, 4 rolls a use: first developer 6:15 / 6:30 / 6:45, colour developer and blix 6:00 / 7:00 / 8:00 for the 1st, 2nd and 3rd use. Tetenal prefers one-shot. Push +1 → +2:00, +2 → +5:30, pull −1 → −2:00 (first developer only); pull −2 / −3: same time at 31 / 29 °C. Pushing wears the first developer faster: 500 ml does 4 rolls at +1, 3 at +2. Times run from pouring in to pouring in the next bath.',
        pushMode: 'table', pushAdd: 120, pullAdd: 120, pushPct: 30, pullPct: 25, pushTable: { '-1': 255, 1: 495, 2: 705 },
        tempCoef: 10, reusePct: 0, reuseAdd: 15, reuseBatch: 4, capacity: 12, colour: true, filmType: 'slide',
        steps: [
            { name: 'Pre-warm', bath: '', kind: 'prep', temp: 37.5, tempMax: 38.5, time: 120, agitation: [0, 0, 0], note: 'Warm water at 38 °C' },
            { name: 'First developer', bath: 'FD', kind: 'dev', temp: 38, time: 375, agitation: [15, 15, 1], note: '38 ± 0.3 °C — the critical bath' },
            { name: 'Wash', bath: '', kind: 'wash', temp: 37.5, tempMax: 38.5, time: 150, agitation: [0, 0, 0] },
            { name: 'Colour developer', bath: 'CD', kind: 'chem', temp: 38, time: 360, reuseAdd: 60, agitation: [15, 15, 1], note: '38 ± 0.3 °C' },
            { name: 'Wash', bath: '', kind: 'wash', temp: 33, tempMax: 39, time: 150, agitation: [0, 0, 0] },
            { name: 'Blix', bath: 'BX', kind: 'chem', temp: 33, tempMax: 39, time: 360, reuseAdd: 60, agitation: [15, 15, 1] },
            { name: 'Wash', bath: '', kind: 'wash', temp: 33, tempMax: 39, time: 240, agitation: [0, 0, 0], note: 'Change the water every 30 s; the tank can be open' },
            { name: 'Stabilizer', bath: 'STAB', kind: 'chem', temp: 20, tempMax: 39, time: 60, agitation: [15, 0, 0], note: 'Mixed with demineralised water' }
        ]
    },
    {
        id: 'bw-d76-trix',
        name: 'B&W · Kodak D-76 stock · Tri-X 400',
        note: 'Kodak F-4017, small tank, 20 °C: EI 400 6:45, EI 1600 9:30, EI 3200 11:00. Kodak says EI 800 develops fine at the normal time; 8:00 here is the usual compromise. Pull is −20%.',
        pushMode: 'table', pushAdd: 60, pullAdd: 45, pushPct: 15, pullPct: 20, pushTable: { '-1': 330, 1: 480, 2: 570, 3: 660 },
        tempCoef: 9, tempTable: { 18: 480, 20: 405, 21: 375, 22: 330, 24: 285 }, reusePct: 0, reuseAdd: 0,
        steps: [
            { name: 'Pre-soak', bath: '', kind: 'prep', temp: 20, time: 60, agitation: [0, 0, 0], note: 'Optional: plain water' },
            { name: 'Developer', bath: '1', kind: 'dev', temp: 20, time: 405, agitation: [5, 18, 5], note: 'Kodak: 5–7 inversions every 30 s' },
            { name: 'Stop bath', bath: '2', kind: 'chem', temp: 18, tempMax: 24, time: 60, agitation: [60, 0, 0] },
            { name: 'Fixer', bath: '3', kind: 'chem', temp: 18, tempMax: 24, time: 300, agitation: [30, 30, 5] },
            { name: 'Wash', bath: '', kind: 'wash', temp: 18, tempMax: 24, time: 600, agitation: [0, 0, 0] },
            { name: 'Wetting agent', bath: '4', kind: 'chem', temp: 18, tempMax: 24, time: 30, agitation: [0, 0, 0] }
        ]
    },
    {
        id: 'bw-hc110-trix',
        name: 'B&W · Kodak HC-110 dil. B · Tri-X 400',
        note: 'Kodak F-4017, small tank, 20 °C: EI 400 3:45, EI 1600 6:00 (1+31). Kodak warns that tank times under 5 min can develop unevenly. EI 800 4:45 is interpolated.',
        pushMode: 'table', pushAdd: 60, pullAdd: 45, pushPct: 20, pullPct: 20, pushTable: { 1: 285, 2: 360 },
        tempCoef: 10, tempTable: { 18: 270, 20: 225, 21: 210, 22: 180, 24: 150 }, reusePct: 0, reuseAdd: 0,
        steps: [
            { name: 'Pre-soak', bath: '', kind: 'prep', temp: 20, time: 60, agitation: [0, 0, 0], note: 'Optional: plain water' },
            { name: 'Developer', bath: '1', kind: 'dev', temp: 20, time: 225, agitation: [5, 18, 5], note: 'Kodak: 5–7 inversions every 30 s' },
            { name: 'Stop bath', bath: '2', kind: 'chem', temp: 18, tempMax: 24, time: 60, agitation: [60, 0, 0] },
            { name: 'Fixer', bath: '3', kind: 'chem', temp: 18, tempMax: 24, time: 300, agitation: [30, 30, 5] },
            { name: 'Wash', bath: '', kind: 'wash', temp: 18, tempMax: 24, time: 600, agitation: [0, 0, 0] },
            { name: 'Wetting agent', bath: '4', kind: 'chem', temp: 18, tempMax: 24, time: 30, agitation: [0, 0, 0] }
        ]
    },
    {
        id: 'bw-id11-hp5',
        name: 'B&W · Ilford ID-11 stock · HP5 Plus',
        note: 'Ilford, 20 °C: EI 400 7:30, EI 800 10:30, EI 1600 14:00. For EI 3200 Ilford suggests DD-X or Microphen. Agitation: 10 s, then 4 inversions every minute.',
        pushMode: 'table', pushAdd: 60, pullAdd: 45, pushPct: 30, pullPct: 20, pushTable: { 1: 630, 2: 840 },
        tempCoef: 10, reusePct: 0, reuseAdd: 0,
        steps: [
            { name: 'Developer', bath: '1', kind: 'dev', temp: 20, time: 450, agitation: [10, 60, 4] },
            { name: 'Stop bath', bath: '2', kind: 'chem', temp: 18, tempMax: 24, time: 10, agitation: [10, 0, 0] },
            { name: 'Fixer', bath: '3', kind: 'chem', temp: 18, tempMax: 24, time: 300, agitation: [10, 60, 4] },
            { name: 'Wash', bath: '', kind: 'wash', temp: 18, tempMax: 24, time: 300, agitation: [0, 0, 0], note: 'Ilford method: fill and invert 5, 10, 20 times' },
            { name: 'Wetting agent', bath: '4', kind: 'chem', temp: 18, tempMax: 24, time: 30, agitation: [0, 0, 0] }
        ]
    }
];

const BLANK_RECIPE = {
    name: 'My process',
    note: '',
    pushMode: 'percent', pushAdd: 30, pullAdd: 30, pushPct: 30, pullPct: 20, pushTable: {},
    tempCoef: 10, reusePct: 0, reuseAdd: 0,
    steps: [
        { name: 'Developer', bath: '1', kind: 'dev', temp: 20, time: 360, agitation: [30, 30, 4] },
        { name: 'Fixer', bath: '2', kind: 'chem', temp: 20, time: 300, agitation: [30, 60, 4] },
        { name: 'Wash', bath: '', kind: 'wash', temp: 20, time: 300, agitation: [0, 0, 0] }
    ]
};

const DEFAULT_SETTINGS = {
    recipeId: 'kodak-c41',
    stops: 0,
    expiredDecades: 0,
    storage: 'room',
    devTemp: null,
    rollsUsed: 0,
    smoothReuse: true,
    pauseMode: 'manual',
    pauseSeconds: 15,
    drainLead: 0,
    prepLead: 30,
    voice: true,
    voiceLang: 'en',
    beeps: true
};

// How long one inversion of the tank takes (over and back).
const INVERT_SECONDS = 2.5;

const KEYS = { settings: 'filmDevSettings', recipes: 'filmDevRecipes', run: 'filmDevRun' };

const $ = id => document.getElementById(id);

/* ------------------------------------------------------------------ storage */

function readJson(key, fallback) {
    try {
        const value = JSON.parse(localStorage.getItem(key) || 'null');
        return value === null ? fallback : value;
    } catch (error) {
        return fallback;
    }
}

function writeJson(key, value) {
    try {
        if (value === null) {
            localStorage.removeItem(key);
        } else {
            localStorage.setItem(key, JSON.stringify(value));
        }
    } catch (error) {
        // Private mode: works, just won't remember.
    }
}

let settings = { ...DEFAULT_SETTINGS, voiceLang: guessLang(), ...readJson(KEYS.settings, {}) };
// The developer always runs at the process temperature.
settings.devTemp = null;

// v2: draining starts when the step's time is up; the early warning is optional.
if ((settings.v || 1) < 2) {
    settings.drainLead = 0;
    settings.v = 2;
}
settings.stops = Math.max(-3, Math.min(3, Math.round(settings.stops) || 0));
delete settings.isoBox;
delete settings.isoShot;
delete settings.pushDir;
let customRecipes = readJson(KEYS.recipes, []);
let run = readJson(KEYS.run, null);

const saveSettings = () => writeJson(KEYS.settings, settings);
const saveRecipes = () => writeJson(KEYS.recipes, customRecipes);
const saveRun = () => writeJson(KEYS.run, run);

// Custom recipes with a preset's id override that preset.
function allRecipes() {
    const list = PRESETS.map(preset => customRecipes.find(item => item.id === preset.id) || preset);
    return list.concat(customRecipes.filter(item => !PRESETS.some(preset => preset.id === item.id)));
}

function currentRecipe() {
    const list = allRecipes();
    return list.find(item => item.id === settings.recipeId) || list[0];
}

const isPreset = id => PRESETS.some(preset => preset.id === id);
const isOverridden = id => isPreset(id) && customRecipes.some(item => item.id === id);

/* ---------------------------------------------------------------- formatting */

function fmt(seconds) {
    const s = Math.max(0, Math.round(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

function parseTime(text) {
    const value = String(text).trim();

    if (!value) {
        return NaN;
    }

    if (value.includes(':')) {
        const [m, s] = value.split(':').map(Number);
        return m * 60 + (s || 0);
    }

    return Number(value);
}

function fmtStops(stops) {
    const thirds = Math.round(stops * 3);

    if (thirds === 0) {
        return '±0';
    }

    const sign = thirds > 0 ? '+' : '−';
    const whole = Math.floor(Math.abs(thirds) / 3);
    const rest = Math.abs(thirds) % 3;
    const frac = rest ? `${rest}/3` : '';
    return `${sign}${whole ? whole : ''}${whole && frac ? ' ' : ''}${frac}`;
}

function tempText(step) {
    if (step.tempMax && step.tempMax !== step.temp) {
        return `${step.temp}–${step.tempMax} °C`;
    }

    return step.temp ? `${step.temp} °C` : '';
}

function agitationText(step) {
    const [initial, every, count] = step.agitation || [0, 0, 0];
    const parts = [];

    if (initial) {
        parts.push(t('agitText', initial));
    }

    if (every && count) {
        parts.push(t('invertText', count, every, parts.length > 0));
    }

    return parts.join(', ');
}

/* ------------------------------------------------------------ expired film */

// Rough loss of speed per decade past the date: colour negative about a stop,
// B&W about half (a stop per 20 years); slide film is listed too but shouldn't
// be given much extra exposure. Cold storage slows it all down.
const LOSS_PER_DECADE = { neg: 1, bw: 0.5, slide: 0.5 };
const STORAGE = {
    frozen: { label: 'Frozen', factor: 0.25 },
    fridge: { label: 'Fridge', factor: 0.5 },
    room: { label: 'Room temperature', factor: 1 },
    hot: { label: 'Hot / unknown', factor: 1.5 }
};

function filmType(recipe) {
    return recipe.filmType || (recipe.colour ? 'neg' : 'bw');
}

function lostStops(recipe) {
    const decades = Math.max(0, settings.expiredDecades || 0);
    return decades * (LOSS_PER_DECADE[filmType(recipe)] ?? 1) * (STORAGE[settings.storage]?.factor ?? 1);
}

// Development is for what the film can still do: shooting old 400 film at EI
// 400 when it now behaves like ISO 100 is a two-stop push.
function effectiveStops(recipe) {
    // Half a stop either way is within the film's latitude: round towards normal.
    const raw = settings.stops + lostStops(recipe);
    const whole = Math.sign(raw) * Math.floor(Math.abs(raw) + 0.49);
    return Math.max(-3, Math.min(4, whole));
}

// The maker's table stops here: past it the chemistry is spent (JOBO: 16 rolls per litre).
const overCapacity = recipe => recipe.capacity > 0 && settings.rollsUsed >= recipe.capacity;

// Everything about this run that isn't a standard, fresh, box-speed development.
function nonStandard(recipe) {
    const items = [];
    const dev = recipe.steps.find(step => step.kind === 'dev');
    const eff = effectiveStops(recipe);

    if (settings.stops !== 0) {
        items.push(t('nsShot', settings.stops > 0, fmtStops(settings.stops)));
    }

    if (settings.expiredDecades > 0) {
        items.push(t('nsExpired', settings.expiredDecades * 10));
    }

    if (eff !== 0) {
        items.push(t('develop', eff > 0, fmtStops(eff)));
    }

    if (dev && Number.isFinite(settings.devTemp) && Math.abs(settings.devTemp - dev.temp) >= 0.1) {
        items.push(t('nsDevTemp', settings.devTemp, dev.temp));
    }

    if (settings.rollsUsed > 0 && (recipe.reusePct || recipe.reuseAdd)) {
        items.push(t('nsReused', settings.rollsUsed));
    }

    if (overCapacity(recipe)) {
        items.push(t('nsSpent', settings.rollsUsed, recipe.capacity));
    }

    return items;
}

function renderNonStandard() {
    const items = nonStandard(currentRecipe());
    const box = $('nonstd');
    box.hidden = !items.length || run?.phase === 'done';
    box.innerHTML = items.length ? `<b>${escapeHtml(t('nsBadge'))}</b> ${items.map(escapeHtml).join(' · ')}` : '';
}

/* -------------------------------------------------------------- calculation */

function pushTableTime(recipe, base, stops) {
    const table = recipe.pushTable || {};
    const known = n => (n === 0 ? base : Number.isFinite(table[n]) ? table[n] : null);

    if (known(stops) !== null) {
        return known(stops);
    }

    // Not in the table: start from the nearest known stop towards normal and
    // carry on with percent per stop from there.
    const dir = stops > 0 ? -1 : 1;
    let from = stops;

    while (known(from) === null) {
        from += dir;
    }

    const extra = Math.abs(stops - from);
    const factor = stops > 0 ? 1 + (recipe.pushPct || 20) / 100 : 1 - (recipe.pullPct || 20) / 100;
    return known(from) * Math.pow(factor, extra);
}

// How much longer (>1) or shorter (<1) development takes at `actual` than at `ref`.
function tempFactor(recipe, ref, actual) {
    const coef = (recipe.tempCoef || 0) / 100;
    const points = Object.entries(recipe.tempTable || {})
        .map(([t, s]) => [Number(t), Number(s)])
        .filter(([t, s]) => Number.isFinite(t) && s > 0)
        .sort((a, b) => a[0] - b[0]);

    // Log of the time at temperature t, from the table where it covers t.
    const logTime = t => {
        if (points.length < 2) {
            return null;
        }

        const lo = points[0];
        const hi = points[points.length - 1];

        if (t <= lo[0]) {
            return Math.log(lo[1]) + (lo[0] - t) * Math.log(1 + coef);
        }

        if (t >= hi[0]) {
            return Math.log(hi[1]) - (t - hi[0]) * Math.log(1 + coef);
        }

        for (let i = 1; i < points.length; i++) {
            const [t0, s0] = points[i - 1];
            const [t1, s1] = points[i];

            if (t <= t1) {
                const f = (t - t0) / (t1 - t0);
                return Math.log(s0) + (Math.log(s1) - Math.log(s0)) * f;
            }
        }

        return null;
    };

    const a = logTime(actual);
    const b = logTime(ref);

    if (a !== null && b !== null) {
        return Math.exp(a - b);
    }

    return Math.pow(1 + coef, ref - actual);
}

// How many "batches" of extra time the chemistry has earned. Kits give it in
// steps (JOBO: +15 s for rolls 5–8, 9–12, 13–16). Smooth mode adds a little
// every roll instead, drawn so the first and the last roll of the kit's table
// land exactly on the maker's times (JOBO developer: +3 s a roll, 3:15 → 4:00).
function reuseBatches(recipe) {
    const used = Math.max(0, settings.rollsUsed || 0);
    const batch = Math.max(1, recipe.reuseBatch || 1);

    if (!settings.smoothReuse || batch === 1) {
        return Math.floor(used / batch);
    }

    const last = (recipe.capacity || 0) - 1;
    return last >= batch ? used * Math.floor(last / batch) / last : used / batch;
}

// The time of one step after push/pull, temperature and reuse corrections.
function stepTime(recipe, step) {
    let t = Number(step.time) || 0;

    if (step.kind !== 'dev') {
        // Some kits lengthen other baths with use too (JOBO bleach: +30 s every 4 rolls).
        return Math.round(t + (step.reuseAdd || 0) * reuseBatches(recipe));
    }

    const stops = effectiveStops(recipe);

    if (recipe.pushMode === 'table') {
        t = pushTableTime(recipe, t, stops);
    } else if (recipe.pushMode === 'percent') {
        t *= stops >= 0 ? Math.pow(1 + recipe.pushPct / 100, stops) : Math.pow(1 - recipe.pullPct / 100, -stops);
    } else {
        t += stops >= 0 ? stops * recipe.pushAdd : stops * recipe.pullAdd;
    }

    if (Number.isFinite(settings.devTemp) && step.temp && settings.devTemp !== step.temp) {
        // Colder developer works slower: the maker's table where there is one,
        // otherwise tempCoef % per degree.
        t *= tempFactor(recipe, step.temp, settings.devTemp);
    }

    const rolls = Math.max(0, settings.rollsUsed || 0);
    t *= 1 + ((recipe.reusePct || 0) / 100) * rolls;
    // Seconds are added per batch of rolls (Tetenal: +15 s every 4 films).
    t += (recipe.reuseAdd || 0) * reuseBatches(recipe);

    return Math.max(5, Math.round(t));
}

function buildPlan(recipe) {
    return recipe.steps.map(step => ({ ...step, base: Number(step.time) || 0, time: stepTime(recipe, step) }));
}

// What happens during a step, in seconds from its start.
function stepEvents(plan, index, T) {
    const step = plan[index];
    const next = plan[index + 1];
    const [initial, every, count] = step.agitation || [0, 0, 0];
    // Optional heads-up before the end; the drain itself starts when time is up.
    const drainAt = settings.drainLead > 0 && step.kind !== 'prep' && T > settings.drainLead + 10 ? T - settings.drainLead : null;
    const events = [{ at: 0, type: 'pour' }];

    if (initial > 0) {
        events.push({ at: 0, type: 'agitate', until: Math.min(initial, T) });
        events.push({ at: Math.min(initial, T), type: 'rest' });
    }

    if (every > 0 && count > 0) {
        // A round of inversions takes time; the rest is counted from its end,
        // and the last round finishes before the drain warning.
        const round = count * INVERT_SECONDS;
        const limit = (drainAt ?? T) - 2;

        for (let t = initial + every; t + round <= limit; t += round + every) {
            events.push({ at: t, type: 'invert', count, until: t + round });
        }
    }

    if (next && settings.prepLead > 0 && T > settings.prepLead + 15) {
        events.push({ at: T - settings.prepLead, type: 'prep' });
    }

    if (drainAt !== null) {
        events.push({ at: drainAt, type: 'drainSoon' });
    }

    events.push({ at: T, type: 'end' });
    return events.sort((a, b) => a.at - b.at);
}

/* ------------------------------------------------------------ voice + beeps */

let audio = null;

function unlockAudio() {
    if (!audio) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        audio = Ctx ? new Ctx() : null;
    }

    audio?.resume?.();
}

function tone(freq, at, duration, gain = 0.25, type = 'sine') {
    if (!audio || !settings.beeps) {
        return;
    }

    const start = audio.currentTime + at;
    const osc = audio.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const amp = audio.createGain();
    amp.gain.setValueAtTime(0, start);
    amp.gain.linearRampToValueAtTime(gain, start + 0.01);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(amp).connect(audio.destination);
    osc.start(start);
    osc.stop(start + duration + 0.05);
}

const BEEPS = {
    pour: () => { tone(660, 0, 0.18); tone(880, 0.2, 0.3); },
    agitate: () => { tone(880, 0, 0.12); tone(880, 0.16, 0.12); },
    rest: () => tone(520, 0, 0.2, 0.15),
    invert: count => { for (let i = 0; i < count; i++) tone(990, i * 0.22, 0.12, 0.22); },
    prep: () => tone(600, 0, 0.35, 0.15, 'triangle'),
    drainSoon: () => tone(700, 0, 0.3, 0.15, 'triangle'),
    end: () => { tone(880, 0, 0.18); tone(700, 0.22, 0.18); tone(520, 0.44, 0.35); },
    endWait: () => { tone(880, 0, 0.18); tone(700, 0.22, 0.18); tone(520, 0.44, 0.35); },
    finish: () => { [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.18, 0.5, 0.18)); }
};

function speak(text) {
    if (!settings.voice || !('speechSynthesis' in window) || !text) {
        return;
    }

    const lang = LANGS[settings.voiceLang] || LANGS.en;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    const voice = speechSynthesis.getVoices().find(v => v.lang && v.lang.toLowerCase().startsWith(lang.slice(0, 2)));

    if (voice) {
        utterance.voice = voice;
    }

    utterance.rate = 1.02;
    speechSynthesis.speak(utterance);
}

function announce(type, step, extra) {
    const phrases = t('voice_');
    const arg = type === 'invert' ? extra : step && { ...step, label: stepName(step.name) };
    BEEPS[type]?.(extra);
    // Let the beep land first.
    setTimeout(() => speak(phrases[type]?.(arg)), settings.beeps ? 350 : 0);

    if (navigator.vibrate) {
        navigator.vibrate(['end', 'endWait', 'finish'].includes(type) ? [200, 100, 200] : 120);
    }
}

/* ---------------------------------------------------------------- wake lock */

let wakeLock = null;
let awakeVideo = null;

// Fallback for phones without a working Wake Lock (older iOS, the iOS home-screen
// app before 18.4, a framed page): a tiny silent video playing on a loop keeps
// the screen on, the same trick NoSleep.js uses.
function awakeVideoOn(on) {
    if (!on) {
        awakeVideo?.pause();
        return;
    }

    if (!awakeVideo) {
        awakeVideo = document.createElement('video');
        awakeVideo.src = './art/awake.mp4';
        awakeVideo.muted = true;
        awakeVideo.loop = true;
        awakeVideo.playsInline = true;
        awakeVideo.setAttribute('muted', '');
        awakeVideo.setAttribute('playsinline', '');
        awakeVideo.setAttribute('aria-hidden', 'true');
        awakeVideo.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0.01;pointer-events:none;';
        document.body.append(awakeVideo);
    }

    awakeVideo.play().catch(() => {});
}

async function keepAwake(on) {
    if (!on) {
        awakeVideoOn(false);
    }

    try {
        if (on && !wakeLock && 'wakeLock' in navigator) {
            wakeLock = await navigator.wakeLock.request('screen');
            wakeLock.addEventListener('release', () => { wakeLock = null; });
        } else if (!on && wakeLock) {
            await wakeLock.release();
            wakeLock = null;
        }
    } catch (error) {
        // Not allowed here (or the page is hidden); the video below takes over.
    }

    // iOS home-screen apps before 18.4 hand out a lock that does nothing, so
    // iPhones and iPads always get the video too.
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    if (on && (!wakeLock || ios)) {
        awakeVideoOn(true);
    }
}

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && run && run.phase !== 'done') {
        keepAwake(true);
    }
});

/* -------------------------------------------------------------------- timer */

const now = () => Date.now();

function stepDuration() {
    return run.plan[run.index].time + (run.extra || 0);
}

function elapsed() {
    return ((run.pausedAt ?? now()) - run.startedAt) / 1000;
}

// Start, but if anything about this run is non-standard, confirm it first.
function requestStart() {
    const recipe = currentRecipe();
    const items = nonStandard(recipe);

    if (!items.length) {
        startRun();
        return;
    }

    unlockAudio();
    const dev = buildPlan(recipe).find(step => step.kind === 'dev');
    $('confirm-list').innerHTML = items.map(item => `<li>${escapeHtml(item)}</li>`).join('');
    $('confirm-time').textContent = dev && dev.time !== dev.base ? t('insteadOf', stepName(dev.name), fmt(dev.time), fmt(dev.base)) : '';
    $('confirm').showModal();
    $('confirm-start').focus();
}

function startRun() {
    unlockAudio();
    const recipe = currentRecipe();
    run = {
        recipe: recipe.name,
        plan: buildPlan(recipe),
        index: 0,
        phase: 'step',
        startedAt: now(),
        pausedAt: null,
        extra: 0,
        fired: [],
        betweenEndsAt: null
    };
    keepAwake(true);
    saveRun();
    render();
    tick();

    const items = nonStandard(recipe);

    if (items.length) {
        speak(t('voice_').headsUp(items.join(', ')));
    }
}

function startStep(index) {
    run.index = index;
    run.phase = 'step';
    run.startedAt = now();
    run.pausedAt = null;
    run.extra = 0;
    run.fired = [];
    run.betweenEndsAt = null;
    saveRun();
    render();
    tick();
}

function endStep() {
    const step = run.plan[run.index];
    run.endedAt = now();

    if (run.index >= run.plan.length - 1) {
        run.phase = 'done';
        run.pausedAt = null;
        announce('finish', step);
        keepAwake(false);
    } else if (settings.pauseMode === 'auto') {
        run.phase = 'between';
        run.betweenEndsAt = now() + Math.max(0, settings.pauseSeconds) * 1000;
        announce('end', step);
    } else {
        run.phase = 'between';
        run.betweenEndsAt = null;
        announce('endWait', step);
    }

    saveRun();
    render();
}

function togglePause() {
    if (!run || run.phase === 'done') {
        return;
    }

    if (run.pausedAt) {
        const delta = now() - run.pausedAt;
        run.startedAt += delta;

        if (run.betweenEndsAt) {
            run.betweenEndsAt += delta;
        }

        run.pausedAt = null;
    } else {
        run.pausedAt = now();
        speechSynthesis?.cancel?.();
    }

    saveRun();
    render();
}

function stopRun() {
    run = null;
    saveRun();
    keepAwake(false);
    speechSynthesis?.cancel?.();
    render();
}

function tick() {
    if (!run) {
        return;
    }

    if (run.phase === 'step' && !run.pausedAt) {
        const T = stepDuration();
        const e = elapsed();
        const step = run.plan[run.index];

        for (const event of stepEvents(run.plan, run.index, T)) {
            const key = `${event.type}@${event.at}`;

            if (event.at > e || run.fired.includes(key)) {
                continue;
            }

            run.fired.push(key);

            if (event.type === 'end') {
                saveRun();
                endStep();
                return;
            }

            // Only speak what is happening now (not catch-up after a reload).
            if (e - event.at < 3) {
                if (event.type === 'prep') {
                    announce('prep', run.plan[run.index + 1]);
                } else if (event.type === 'invert') {
                    announce('invert', step, event.count);
                } else if (event.type === 'agitate' && event.at === 0) {
                    // Already said with the pour.
                } else if (event.type !== 'rest' || step.agitation?.[1]) {
                    announce(event.type, step);
                }
            }

            saveRun();
        }
    }

    if (run.phase === 'between' && !run.pausedAt && run.betweenEndsAt && now() >= run.betweenEndsAt) {
        startStep(run.index + 1);
        return;
    }

    renderClock();
}

setInterval(tick, 200);

/* ------------------------------------------------------------------- render */

// How long the "drain" picture stays up after a step's time runs out.
const DRAIN_SHOW_MS = 12000;

function currentAction(step, T, e, events) {
    const soon = events.find(ev => ev.type === 'drainSoon');

    if (soon && e >= soon.at) {
        return { text: t('getReadyDrain'), cls: 'is-wait' };
    }

    const agitate = events.find(ev => ev.type === 'agitate');

    if (agitate && e < agitate.until) {
        return { text: t('agitate'), cls: 'is-alert' };
    }

    const invert = events.find(ev => ev.type === 'invert' && e >= ev.at && e < ev.until);

    if (invert) {
        return { text: t('invertX', invert.count), cls: 'is-alert' };
    }

    if (step.kind === 'wash') {
        return { text: t('washing'), cls: '' };
    }

    if (step.kind === 'prep') {
        return { text: stepName(step.name), cls: '' };
    }

    return { text: t('rest'), cls: '' };
}

function nextText(step, T, e, events) {
    const agitate = events.find(ev => ev.type === 'agitate');

    if (agitate && e < agitate.until) {
        return t('keepAgitating', fmt(Math.ceil(agitate.until - e)));
    }

    const inverting = events.find(ev => ev.type === 'invert' && e >= ev.at && e < ev.until);

    if (inverting) {
        return t('thenStand', Math.ceil(inverting.until - e), step.agitation[1]);
    }

    const upcoming = events.find(ev => ev.at > e && ['invert', 'end', 'agitate'].includes(ev.type));

    if (!upcoming) {
        return '';
    }

    const left = fmt(upcoming.at - e);
    const following = run.plan[run.index + 1];

    switch (upcoming.type) {
        case 'invert':
            return t('invertIn', upcoming.count, left);
        default:
            return following ? t('drainThen', left, stepName(following.name), following.bath) : t('drainLast', left);
    }
}

function drawMarks(events, T) {
    const box = $('marks');
    const pct = v => `${((v / T) * 100).toFixed(2)}%`;
    const html = T > 0 ? events.map(ev => {
        if (ev.type === 'agitate') {
            return `<span class="mark mark--agitate" style="left:0;width:${pct(ev.until)}"></span>`;
        }

        if (ev.type === 'invert') {
            return `<span class="mark mark--invert" style="left:${pct(ev.at)};width:${pct(ev.until - ev.at)}"></span>`;
        }

        if (ev.type === 'drainSoon') {
            return `<span class="mark mark--drain" style="left:${pct(ev.at)}"></span>`;
        }

        return '';
    }).join('') : '';

    if (box.dataset.html !== html) {
        box.innerHTML = html;
        box.dataset.html = html;
    }
}

function setProgress(fraction) {
    $('progress-fill').style.width = `${(Math.max(0, Math.min(1, fraction)) * 100).toFixed(2)}%`;
}

// The tank drawing: what to do with it right now.
function setTank(state, step, opts = {}) {
    const tank = $('tank');

    if (opts.art) {
        const src = `./art/${opts.art}.webp`;

        if (!$('tank-extra').src.endsWith(src.slice(1))) {
            $('tank-extra').src = src;
        }
    }

    const kind = step ? step.kind : 'chem';
    const key = `${state}|${opts.key ?? ''}`;

    tank.dataset.kind = kind;
    tank.style.setProperty('--inv', `${INVERT_SECONDS}s`);
    tank.style.setProperty('--count', String(opts.count || 1));
    tank.style.animationPlayState = '';
    tank.querySelectorAll('*').forEach(node => { node.style.animationPlayState = run?.pausedAt ? 'paused' : ''; });

    if (tank.dataset.key !== key) {
        // Restart CSS animations for each new round of inversions.
        tank.dataset.state = 'none';
        void tank.getBoundingClientRect();
        tank.dataset.state = state;
        tank.dataset.key = key;
    }

    const label = step && step.bath ? step.bath : '';

    if ($('tank-label').textContent !== label) {
        $('tank-label').textContent = label;
    }

    $('tank-caption').textContent = opts.caption || '';
}

function renderClock() {
    const label = $('step-label');
    const time = $('time');
    const action = $('action');
    const next = $('next');
    const hint = $('hint');

    if (!run) {
        const plan = buildPlan(currentRecipe());
        label.textContent = currentRecipe().name;
        time.textContent = fmt(plan.reduce((sum, step) => sum + step.time, 0));
        action.textContent = t('ready');
        action.className = 'action';
        next.textContent = t('summary', plan.length, effectiveStops(currentRecipe()) === 0 ? '' : fmtStops(effectiveStops(currentRecipe())));
        hint.textContent = t('hintSpace');
        setProgress(0);
        drawMarks([], 1);
        setTank('extra', null, { art: 'loading', caption: t('loadReel') });
        return;
    }

    const step = run.plan[run.index];

    // Right after a step's time is up: pour it out.
    const draining = run.endedAt && (run.pausedAt ?? now()) - run.endedAt < DRAIN_SHOW_MS;

    if (draining && run.phase !== 'step') {
        const done = run.plan[run.index];
        label.textContent = `${run.index + 1}/${run.plan.length} · ${stepName(done.name)}${done.bath ? ` · ${t('bath')} ${done.bath}` : ''}`;
        time.textContent = '0:00';
        action.textContent = t('drain');
        action.className = 'action is-drain is-alert';
        next.textContent = run.phase === 'done' ? t('lastStep')
            : run.betweenEndsAt ? t('nextIn', stepName(run.plan[run.index + 1].name), fmt(Math.ceil((run.betweenEndsAt - (run.pausedAt ?? now())) / 1000)))
            : t('nextPress', stepName(run.plan[run.index + 1].name));
        hint.textContent = '';
        setProgress(1);
        drawMarks([], 1);
        setTank('drain', done, { caption: t('pourItOut') });
        return;
    }

    if (run.phase === 'done') {
        label.textContent = t('done');
        time.textContent = '0:00';
        action.textContent = t('hangToDry');
        action.className = 'action';
        next.textContent = t('finished', run.recipe);
        hint.textContent = '';
        setProgress(1);
        drawMarks([], 1);
        setTank('extra', null, { art: 'drying', caption: t('hangItToDry') });
        return;
    }

    if (run.phase === 'between') {
        const following = run.plan[run.index + 1];
        label.textContent = t('nextOf', run.index + 2, run.plan.length);
        action.textContent = `${t('pour', stepName(following.name))}${following.bath ? ` · ${t('bath')} ${following.bath}` : ''}`;
        action.className = 'action is-wait';

        if (run.betweenEndsAt) {
            const left = ((run.pausedAt ?? now()) - run.betweenEndsAt) / -1000;
            time.textContent = fmt(Math.ceil(left));
            next.textContent = run.pausedAt ? t('paused') : t('startsIn', fmt(Math.ceil(left)));
            setProgress(1 - left / Math.max(1, settings.pauseSeconds));
        } else {
            time.textContent = fmt(following.time);
            next.textContent = t('pressNextPouring', tempText(following));
            setProgress(0);
        }

        hint.textContent = stepNote(following.note);
        drawMarks([], 1);
        const art = stepArt(following);
        setTank(art === 'wash' ? 'wash' : 'extra', following, { art: art === 'wash' ? null : art, caption: following.kind === 'wash' ? t('getWater') : t('getBath', following.bath || '') });
        return;
    }

    const T = stepDuration();
    const e = Math.min(elapsed(), T);
    const events = stepEvents(run.plan, run.index, T);
    const current = currentAction(step, T, e, events);

    label.textContent = `${run.index + 1}/${run.plan.length} · ${stepName(step.name)}${step.bath ? ` · ${t('bath')} ${step.bath}` : ''}`;
    time.textContent = fmt(Math.ceil(T - e));
    action.textContent = run.pausedAt ? t('paused') : current.text;
    action.className = `action ${run.pausedAt ? 'is-wait' : current.cls}`;
    next.textContent = nextText(step, T, e, events);
    hint.textContent = [tempText(step), stepNote(step.note)].filter(Boolean).join(' · ');
    setProgress(e / T);
    drawMarks(events, T);

    const agitate = events.find(ev => ev.type === 'agitate');
    const invert = events.find(ev => ev.type === 'invert' && e >= ev.at && e < ev.until);
    const each = t('eachSec', INVERT_SECONDS);

    if (step.kind === 'wash' || step.kind === 'prep') {
        setTank('wash', step, { caption: step.kind === 'wash' ? t('freshWater') : stepName(step.name) });
    } else if (e < 4) {
        setTank('pour', step, { caption: t('pourIn') });
    } else if (agitate && e < agitate.until) {
        setTank('agitate', step, { caption: t('keepInverting', each) });
    } else if (invert) {
        setTank('invert', step, { key: invert.at, count: invert.count, caption: t('invertEach', invert.count, each) });
    } else {
        setTank('rest', step, { caption: t('standStill') });
    }
}

function renderControls() {
    const running = Boolean(run) && run.phase !== 'done';
    document.body.classList.toggle('is-running', running);
    document.body.classList.toggle('is-moving', Boolean(run) && run.phase === 'step' && !run.pausedAt);
    $('q-voice').classList.toggle('is-on', settings.voice);
    $('q-beeps').classList.toggle('is-on', settings.beeps);
    $('start').hidden = running;
    $('start').innerHTML = run && run.phase === 'done' ? `<i class="bi bi-arrow-repeat"></i> ${t('startAgain')}` : `<i class="bi bi-play-fill"></i> ${t('start')}`;
    $('pause').hidden = !running;
    $('pause').innerHTML = run?.pausedAt ? `<i class="bi bi-play-fill"></i> ${t('resume')}` : `<i class="bi bi-pause-fill"></i> ${t('pause')}`;
    $('go-next').hidden = !(running && run.phase === 'between');
    $('plus10').hidden = !(running && run.phase === 'step');
    $('skip').hidden = !(running && run.phase === 'step');
    $('stop').hidden = !run;
    document.querySelectorAll('.setup input, .setup select, .setup button').forEach(node => {
        node.disabled = running && !['voice', 'voice-lang', 'beeps'].includes(node.id);
    });
}

// Which illustration goes with a step.
function stepArt(step) {
    const name = step.name.toLowerCase();

    if (step.kind === 'prep') {
        return 'thermometer';
    }

    if (step.kind === 'wash' || /wash|rinse|промив/.test(name)) {
        return 'wash';
    }

    if (/bleach|blix|відбіл/.test(name)) {
        return 'bleach';
    }

    if (/fix|фікс|stop|стоп/.test(name)) {
        return 'fixer';
    }

    if (/stab|wetting|photo-?flo|стаб|змочув/.test(name)) {
        return 'stabilizer';
    }

    return 'developer';
}

function renderPlan() {
    const recipe = currentRecipe();
    const plan = run ? run.plan : buildPlan(recipe);

    $('steps').innerHTML = plan.map((step, i) => {
        const changed = step.time !== step.base;
        const state = !run ? '' : run.phase === 'done' || i < run.index || (i === run.index && run.phase === 'between') ? 'is-done' : i === run.index ? 'is-current' : '';
        const meta = [tempText(step), agitationText(step), stepNote(step.note)].filter(Boolean).join(' · ');
        return `<li class="frame ${state}">
            <span class="frame-no">▸${i + 1}</span>
            ${step.bath ? `<span class="frame-bath">${escapeHtml(t('bath').toUpperCase())} ${escapeHtml(step.bath)}</span>` : ''}
            <div class="frame-name">${escapeHtml(stepName(step.name))}</div>
            <div class="frame-time">${changed ? `<s>${fmt(step.base)}</s> <span class="changed">${fmt(step.time)}</span>` : fmt(step.time)}</div>
            <div class="frame-meta">${escapeHtml(meta)}</div>
            <img class="frame-icon" src="./art/${stepArt(step)}.webp" alt="" loading="lazy" />
        </li>`;
    }).join('');

    $('total').textContent = `${fmt(plan.reduce((sum, step) => sum + step.time, 0))}`;

    const current = $('steps').querySelector('.is-current');

    if (current) {
        current.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    }

    // Edge print, like the rebate of a roll of film.
    const name = (run ? run.recipe : recipe.name).toUpperCase();
    const top = `${name}   ▸ SHOT ${fmtStops(settings.stops)}   ▸ DEV ${fmtStops(effectiveStops(recipe))}${settings.expiredDecades ? `   ▸ EXP ${settings.expiredDecades * 10}Y` : ''}   `;
    // Two identical halves, so moving by -50% loops without a jump; the speed
    // matches the sprocket holes (26 px a second).
    const fill = (node, unit) => {
        const half = unit.repeat(Math.max(1, Math.ceil(2400 / Math.max(1, unit.length * 7))));
        node.textContent = half + half;
        node.style.setProperty('--print-dur', `${(node.scrollWidth / 2 / 26).toFixed(1)}s`);
    };
    fill($('edge-top'), top);
    fill($('edge-bottom'), plan.map((step, i) => `▸${i + 1}   ${i + 1}A   `).join(''));
}

function renderSetup() {
    applyStaticText();
    const recipes = allRecipes();
    const select = $('recipe');
    select.innerHTML = recipes.map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}${isOverridden(item.id) ? t('edited') : ''}</option>`).join('');
    select.value = currentRecipe().id;

    const recipe = currentRecipe();
    $('recipe-note').textContent = recipe.note || '';
    $('recipe-delete').disabled = isPreset(recipe.id) && !isOverridden(recipe.id);
    $('recipe-delete').title = isOverridden(recipe.id) ? t('resetPreset') : t('deleteProcess');

    document.querySelectorAll('[data-stops]').forEach(button => button.classList.toggle('is-on', Number(button.dataset.stops) === settings.stops));
    const eff = effectiveStops(recipe);
    const lost = lostStops(recipe);
    const shot = settings.stops === 0 ? t('shotAtBox') : t(settings.stops > 0 ? 'shotPushed' : 'shotPulled', fmtStops(settings.stops));
    $('stops-out').textContent = eff === 0 ? t('developNormally') : t('develop', eff > 0, fmtStops(eff));

    if (lost > 0) {
        $('stops-note').textContent = t('expiredNote', settings.expiredDecades * 10, t('storage')[settings.storage], fmtStops(lost).slice(1), shot);
    } else {
        $('stops-note').textContent = t('shotNote', shot);
    }

    const tips = [];

    if (lost > 0 && eff !== 0) {
        tips.push(t('tipRate', fmtStops(lost).slice(1)));
    }

    if (lost > 0 && eff > 0) {
        tips.push(t('tipPushOld'));
    }

    if (lost > 0 && filmType(recipe) === 'slide') {
        tips.push(t('tipSlide'));
    }

    $('expired-tip').textContent = tips.join(' ');
    document.querySelectorAll('[data-decades]').forEach(button => button.classList.toggle('is-on', Number(button.dataset.decades) === settings.expiredDecades));
    $('storage').value = settings.storage;
    $('storage').disabled = !settings.expiredDecades;

    const dev = recipe.steps.find(step => step.kind === 'dev');

    $('rolls-used').value = settings.rollsUsed;
    $('smooth-reuse').checked = settings.smoothReuse;
    $('smooth-reuse-field').hidden = !((recipe.reuseBatch || 1) > 1 && (recipe.reuseAdd || recipe.steps.some(step => step.reuseAdd)));
    $('capacity-tip').textContent = overCapacity(recipe) ? t('capacityTip', settings.rollsUsed, recipe.capacity) : '';


    document.querySelectorAll('input[name="pause"]').forEach(radio => { radio.checked = radio.value === settings.pauseMode; });
    $('pause-seconds').value = settings.pauseSeconds;
    $('drain-lead').value = settings.drainLead;
    $('prep-lead').value = settings.prepLead;
    $('voice').checked = settings.voice;
    $('voice-lang').value = settings.voiceLang;
    $('beeps').checked = settings.beeps;
}

function render() {
    renderNonStandard();
    renderSetup();
    renderPlan();
    renderControls();
    renderClock();
}

function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

/* ------------------------------------------------------------------- inputs */

function setSettings(patch) {
    settings = { ...settings, ...patch };
    saveSettings();
    render();
}

function bindSetup() {
    $('recipe').addEventListener('change', event => setSettings({ recipeId: event.target.value, devTemp: null }));

    document.querySelectorAll('[data-stops]').forEach(button => button.addEventListener('click', () => setSettings({ stops: Number(button.dataset.stops) })));
    document.querySelectorAll('[data-decades]').forEach(button => button.addEventListener('click', () => setSettings({ expiredDecades: Number(button.dataset.decades) })));
    $('storage').addEventListener('change', event => setSettings({ storage: event.target.value }));
    $('rolls-used').addEventListener('change', event => setSettings({ rollsUsed: Math.max(0, parseInt(event.target.value, 10) || 0) }));
    $('smooth-reuse').addEventListener('change', event => setSettings({ smoothReuse: event.target.checked }));

    document.querySelectorAll('input[name="pause"]').forEach(radio => radio.addEventListener('change', () => setSettings({ pauseMode: radio.value })));
    $('pause-seconds').addEventListener('change', event => setSettings({ pauseSeconds: Math.max(0, parseInt(event.target.value, 10) || 0) }));
    $('q-voice').addEventListener('click', () => setSettings({ voice: !settings.voice }));
    $('q-beeps').addEventListener('click', () => {
        unlockAudio();
        setSettings({ beeps: !settings.beeps });
    });
    $('drain-lead').addEventListener('change', event => setSettings({ drainLead: Math.max(0, parseInt(event.target.value, 10) || 0) }));
    $('prep-lead').addEventListener('change', event => setSettings({ prepLead: Math.max(0, parseInt(event.target.value, 10) || 0) }));
    $('voice').addEventListener('change', event => {
        setSettings({ voice: event.target.checked });

        if (event.target.checked) {
            speak(t('voice_').voiceOn());
        }
    });
    $('voice-lang').addEventListener('change', event => {
        setSettings({ voiceLang: event.target.value });
        speak(t('voice_').voiceOn());
    });
    $('beeps').addEventListener('change', event => {
        unlockAudio();
        setSettings({ beeps: event.target.checked });
        BEEPS.agitate();
    });

    $('recipe-edit').addEventListener('click', () => Editor.open(currentRecipe(), false));
    $('recipe-copy').addEventListener('click', () => Editor.open({ ...structuredClone(currentRecipe()), name: `${currentRecipe().name}${t('copySuffix')}` }, true));
    $('recipe-new').addEventListener('click', () => Editor.open({ ...structuredClone(BLANK_RECIPE), name: t('myProcess') }, true));
    $('recipe-delete').addEventListener('click', () => {
        const recipe = currentRecipe();
        const button = $('recipe-delete');

        // Two clicks, no dialog: the first one arms it.
        if (!button.dataset.armed) {
            button.dataset.armed = '1';
            button.innerHTML = isOverridden(recipe.id) ? t('resetQ') : t('deleteQ');
            setTimeout(() => {
                delete button.dataset.armed;
                button.innerHTML = '<i class="bi bi-trash3"></i>';
            }, 3000);
            return;
        }

        customRecipes = customRecipes.filter(item => item.id !== recipe.id);
        saveRecipes();
        delete button.dataset.armed;
        button.innerHTML = '<i class="bi bi-trash3"></i>';
        setSettings({ recipeId: isPreset(recipe.id) ? recipe.id : PRESETS[0].id });
    });

    $('start').addEventListener('click', requestStart);
    $('confirm-cancel').addEventListener('click', () => $('confirm').close());
    $('confirm-start').addEventListener('click', () => {
        $('confirm').close();
        startRun();
    });
    $('pause').addEventListener('click', togglePause);
    $('go-next').addEventListener('click', () => {
        unlockAudio();
        startStep(run.index + 1);
    });
    $('plus10').addEventListener('click', () => {
        run.extra = (run.extra || 0) + 10;
        saveRun();
        renderClock();
    });
    $('skip').addEventListener('click', () => {
        run.fired.push(`end@${stepDuration()}`);
        endStep();
    });
    $('stop').addEventListener('click', () => {
        const button = $('stop');

        if (run.phase !== 'done' && !button.dataset.armed) {
            button.dataset.armed = '1';
            button.innerHTML = `<i class="bi bi-stop-fill"></i> ${t('stopConfirm')}`;
            setTimeout(() => {
                delete button.dataset.armed;
                button.innerHTML = `<i class="bi bi-stop-fill"></i> <span data-i18n="stop">${t('stop')}</span>`;
            }, 3000);
            return;
        }

        delete button.dataset.armed;
        button.innerHTML = `<i class="bi bi-stop-fill"></i> <span data-i18n="stop">${t('stop')}</span>`;
        stopRun();
    });

    document.addEventListener('keydown', event => {
        if (event.target.closest('input, select, textarea, dialog') || event.code !== 'Space') {
            return;
        }

        event.preventDefault();

        if (!run || run.phase === 'done') {
            requestStart();
        } else if (run.phase === 'between') {
            unlockAudio();
            startStep(run.index + 1);
        } else {
            togglePause();
        }
    });
}

/* ------------------------------------------------------------------- editor */

const Editor = {
    recipe: null,
    isNew: false,
    open(recipe, isNew) {
        this.recipe = structuredClone(recipe);
        this.isNew = isNew;
        $('ed-name').value = this.recipe.name;
        $('ed-push-mode').value = this.recipe.pushMode || 'add';
        $('ed-push-add').value = this.recipe.pushAdd ?? 30;
        $('ed-pull-add').value = this.recipe.pullAdd ?? 30;
        $('ed-push-pct').value = this.recipe.pushPct ?? 30;
        $('ed-pull-pct').value = this.recipe.pullPct ?? 20;
        $('ed-push-table').value = Object.entries(this.recipe.pushTable || {})
            .sort((a, b) => Number(a[0]) - Number(b[0]))
            .map(([stops, seconds]) => `${Number(stops) > 0 ? '+' : ''}${stops}: ${fmt(seconds)}`).join(', ');
        $('ed-temp-coef').value = this.recipe.tempCoef ?? 0;
        $('ed-temp-table').value = Object.entries(this.recipe.tempTable || {})
            .sort((a, b) => Number(b[0]) - Number(a[0]))
            .map(([t, sec]) => `${t}: ${fmt(sec)}`).join(', ');
        $('ed-colour').checked = Boolean(this.recipe.colour);
        $('ed-film-type').value = filmType(this.recipe);
        $('ed-reuse-pct').value = this.recipe.reusePct ?? 0;
        $('ed-reuse-add').value = this.recipe.reuseAdd ?? 0;
        $('ed-reuse-batch').value = this.recipe.reuseBatch ?? 1;
        $('ed-capacity').value = this.recipe.capacity ?? 0;
        $('ed-note').value = this.recipe.note || '';
        this.syncPushFields();
        this.renderSteps();
        $('editor').showModal();
    },
    syncPushFields() {
        const mode = $('ed-push-mode').value;
        document.querySelectorAll('[data-push]').forEach(node => { node.hidden = node.dataset.push !== mode; });
    },
    renderSteps() {
        $('ed-steps').innerHTML = this.recipe.steps.map((step, i) => {
            const [initial, every, count] = step.agitation || [0, 0, 0];
            return `<div class="ed-step" data-i="${i}">
                <input type="text" data-f="name" value="${escapeHtml(step.name)}" aria-label="Step name" />
                <input type="text" data-f="bath" value="${escapeHtml(step.bath || '')}" aria-label="Bath" />
                <input type="number" data-f="temp" step="0.1" value="${step.temp ?? ''}" aria-label="Temperature" />
                <input type="number" data-f="tempMax" step="0.1" value="${step.tempMax ?? ''}" aria-label="Up to" />
                <input type="text" data-f="time" value="${fmt(step.time)}" aria-label="Time" />
                <input type="checkbox" data-f="dev" ${step.kind === 'dev' ? 'checked' : ''} title="Developer: push/pull, temperature and reuse apply" />
                <input type="number" data-f="initial" min="0" value="${initial}" aria-label="Agitate first, s" />
                <input type="number" data-f="every" min="0" value="${every}" aria-label="Invert every, s" />
                <input type="number" data-f="count" min="0" value="${count}" aria-label="Inversions" />
                <input type="text" data-f="note" value="${escapeHtml(step.note || '')}" aria-label="Note" />
                <span class="ed-step-actions">
                    <button type="button" class="btn" data-act="up" title="Move up"><i class="bi bi-arrow-up"></i></button>
                    <button type="button" class="btn" data-act="down" title="Move down"><i class="bi bi-arrow-down"></i></button>
                    <button type="button" class="btn btn--danger" data-act="del" title="Remove"><i class="bi bi-x-lg"></i></button>
                </span>
            </div>`;
        }).join('');
    },
    readSteps() {
        const rows = [...$('ed-steps').querySelectorAll('.ed-step')];
        this.recipe.steps = rows.map((row, i) => {
            const get = f => row.querySelector(`[data-f="${f}"]`);
            const num = f => {
                const v = parseFloat(get(f).value);
                return Number.isFinite(v) ? v : null;
            };
            const old = this.recipe.steps[i] || {};
            const name = get('name').value.trim() || 'Step';
            const time = parseTime(get('time').value);
            const isDev = get('dev').checked;
            const kind = isDev ? 'dev' : (old.kind === 'dev' ? 'chem' : old.kind) || (/wash|rinse|промив/i.test(name) ? 'wash' : 'chem');
            return {
                name,
                bath: get('bath').value.trim(),
                kind,
                temp: num('temp'),
                tempMax: num('tempMax'),
                time: Number.isFinite(time) && time > 0 ? Math.round(time) : 60,
                agitation: [num('initial') || 0, num('every') || 0, num('count') || 0],
                ...(old.reuseAdd && kind !== 'dev' ? { reuseAdd: old.reuseAdd } : {}),
                note: get('note').value.trim()
            };
        });
    },
    parseTable(text, allowZero = false) {
        const table = {};
        text.split(',').forEach(part => {
            const [stops, time] = part.split(/:(.+)/).map(s => s && s.trim());
            const s = Number(stops);
            const t = parseTime(time || '');

            if (Number.isFinite(s) && (allowZero || s !== 0) && Number.isFinite(t) && t > 0) {
                table[s] = Math.round(t);
            }
        });
        return table;
    },
    save() {
        this.readSteps();
        const r = this.recipe;
        r.name = $('ed-name').value.trim() || 'My process';
        r.pushMode = $('ed-push-mode').value;
        r.pushAdd = Number($('ed-push-add').value) || 0;
        r.pullAdd = Number($('ed-pull-add').value) || 0;
        r.pushPct = Number($('ed-push-pct').value) || 0;
        r.pullPct = Number($('ed-pull-pct').value) || 0;
        r.pushTable = this.parseTable($('ed-push-table').value);
        r.tempCoef = Number($('ed-temp-coef').value) || 0;
        r.tempTable = this.parseTable($('ed-temp-table').value, true);
        r.colour = $('ed-colour').checked;
        r.filmType = $('ed-film-type').value;
        r.reusePct = Number($('ed-reuse-pct').value) || 0;
        r.reuseAdd = Number($('ed-reuse-add').value) || 0;
        r.reuseBatch = Math.max(1, parseInt($('ed-reuse-batch').value, 10) || 1);
        r.capacity = Math.max(0, parseInt($('ed-capacity').value, 10) || 0);
        r.note = $('ed-note').value.trim();

        if (this.isNew || !r.id) {
            r.id = `custom-${Date.now()}`;
        }

        customRecipes = customRecipes.filter(item => item.id !== r.id).concat([r]);
        saveRecipes();
        $('editor').close();
        setSettings({ recipeId: r.id });
    },
    bind() {
        $('ed-push-mode').addEventListener('change', () => this.syncPushFields());
        $('ed-close').addEventListener('click', () => $('editor').close());
        $('ed-cancel').addEventListener('click', () => $('editor').close());
        $('ed-save').addEventListener('click', () => this.save());
        $('ed-add-step').addEventListener('click', () => {
            this.readSteps();
            this.recipe.steps.push({ name: t('newStep'), bath: '', kind: 'chem', temp: 20, time: 60, agitation: [30, 30, 2] });
            this.renderSteps();
        });
        $('ed-steps').addEventListener('click', event => {
            const button = event.target.closest('[data-act]');

            if (!button) {
                return;
            }

            this.readSteps();
            const i = Number(button.closest('.ed-step').dataset.i);
            const steps = this.recipe.steps;

            if (button.dataset.act === 'del') {
                steps.splice(i, 1);
            } else {
                const j = button.dataset.act === 'up' ? i - 1 : i + 1;

                if (j >= 0 && j < steps.length) {
                    [steps[i], steps[j]] = [steps[j], steps[i]];
                }
            }

            this.renderSteps();
        });
    }
};

/* --------------------------------------------------------------------- init */

bindSetup();
Editor.bind();

if (run && run.phase !== 'done') {
    keepAwake(true);
}

if ('speechSynthesis' in window) {
    // Voices load asynchronously in Chrome.
    speechSynthesis.getVoices();
    speechSynthesis.addEventListener?.('voiceschanged', () => speechSynthesis.getVoices());
}

render();

/* ------------------------------------------------- install as a phone app */

const Install = {
    prompt: null,

    init() {
        const button = $('install');
        const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
        const phone = matchMedia('(pointer: coarse)').matches;
        const ios = /iPad|iPhone|iPod/.test(navigator.userAgent)
            || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        const framed = window.top !== window;

        if ('serviceWorker' in navigator && !framed) {
            navigator.serviceWorker.register('./sw.js').catch(() => {});
        }

        if (standalone || !phone) {
            return;
        }

        // Inside the site's desktop window the browser can't install; open the app on its own first.
        if (framed) {
            button.hidden = false;
            button.addEventListener('click', () => { window.top.location.href = new URL('./', location.href).href; });
            return;
        }

        if (ios) {
            button.hidden = false;
            button.addEventListener('click', () => $('ios-install').showModal());
            $('ios-install-ok').addEventListener('click', () => $('ios-install').close());
            return;
        }

        window.addEventListener('beforeinstallprompt', (event) => {
            event.preventDefault();
            this.prompt = event;
            button.hidden = false;
        });
        window.addEventListener('appinstalled', () => { button.hidden = true; });
        button.addEventListener('click', async () => {
            if (!this.prompt) {
                return;
            }

            this.prompt.prompt();
            await this.prompt.userChoice.catch(() => null);
            this.prompt = null;
            button.hidden = true;
        });
    },
};

Install.init();
