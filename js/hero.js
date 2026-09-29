/**
 * js/hero.js — the register plate for the home page hero.
 *
 * Three halftone screens (C 15°, M 30°, Y 45°) print the sheet's own fbm noise
 * field at a ruling that follows the width. The sheet, the crop mark and the
 * copy are css/style.css's.
 *
 * The screen and the pointer are rebuilt from Opal Camera's footer, which is a
 * WebGL halftone fed by a small feedback buffer:
 *
 *   https://web.archive.org/web/20230823143735/https://opalcamera.com/
 *
 * The screen: a dot sits on every corner of a cell `ruling` px square turned to
 * the screen's angle, its radius the density under it raised to 1.125 and
 * multiplied by 0.9 of a cell. That is not the square root a true halftone
 * takes, so a cell with ink on it goes solid and the screen is read at the edge
 * of what it prints. The density under a dot is the field sampled three times:
 * at the dot, and at either end of a diameter 0.66 of a cell long whose angle
 * is hashed from the dot. One field feeds all three screens, the way their one
 * texture did, which leaves the colour to wherever the lattices overlap — cyan
 * where only the 15° screen lands, magenta for the 30°, yellow for the 45°,
 * black where all three do.
 *
 * The pointer: a 64x64 buffer holds the trail, decaying 0.997 a frame but only
 * while the velocity that sizes the splat is still settling, which is why the
 * plate goes still rather than fading to nothing. A splat lands where the
 * pointer is, as wide as the pointer is fast. A dot gives up the eighth power
 * of the trail before its radius is taken, so only the last few percent of a
 * fading splat do anything and the plate closes behind the cursor over about
 * two seconds.
 *
 * Three deliberate departures: the field is ours, where theirs was a black and
 * white mask of their own wordmark; the trail is sampled once per dot rather
 * than once per pixel; and TRAIL_SPEED widens their cursor ramp.
 */
(function () {
    'use strict';

    const TAU = Math.PI * 2;
    const FRAME = 1 / 60;

    /* ---- The pattern: the fbm field, its calibration and its inks ---- */

    const FIELD_PHASE = 31.4 * 0.333333;
    const FIELD_RATE = 0.025 * 0.333333;
    const FIELD_SPAN = 0.1;
    const SPREAD_LO = -0.70;
    const SPREAD_HI = 2.0;
    const FIELD_MORPH_EVERY = 5;
    const FIELD_MORPH_RESPONSE = 5;
    const FIELD_MORPH_TIME = 1.6;
    const FIELD_STEP = 10;
    const CONTENT_FEATHER = 120;

    /* ---- The screen ---- */

    const SCREEN_ANGLES = [15, 30, 45];
    const SCREENS = SCREEN_ANGLES.length;
    const FALLBACK_INKS = ['#00ffff', '#ff00ff', '#ffff00'];

    /* 18px at Opal's 1648px design width, and it follows the sheet from there:
       a wider window gets bigger dots rather than more of them, which keeps the
       dot count — and the frame — roughly the same size. */
    const RULING = 18;
    const RULING_DESIGN_W = 1648;
    const RULING_MIN = 8;
    const RULING_MAX = 24;

    const DOT_MAX = 0.9;
    const DOT_GAMMA = 1.125;
    const SMEAR = 0.66;
    const SMEAR_TAPS = 2;
    const MIN_R = 0.3;

    /* ---- The cursor ---- */

    const TRAIL_SIZE = 64;
    const TRAIL_DECAY = 0.997;
    const TRAIL_SPLAT = 0.5 * 0.4;
    const TRAIL_ERASE = 8;

    /* Opal's splat is full width from 1000px/s, which is an unhurried sweep, so
       every deliberate move opened their widest hole and its size stopped
       carrying anything. 2.5px/ms leaves a normal move near a third of the
       width and saves the full fifth for a flick. 1 is theirs. */
    const TRAIL_SPEED = 2.5;

    const VEL_LERP = 0.1;
    const VEL_LERP_FAST = 0.5;
    const VEL_FAST = 5;
    const VEL_EPSILON = 1e-6;

    function clamp01(value) {
        return value < 0 ? 0 : value > 1 ? 1 : value;
    }

    function smoothstep(t) {
        return t * t * (3 - 2 * t);
    }

    /* The hero's own background decides whether the screens print on paper or
       on black, so re-inking it is a token edit and never a script edit. */
    function isDark(color) {
        const rgb = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(String(color));
        if (!rgb) return false;
        const r = Number(rgb[1]);
        const g = Number(rgb[2]);
        const b = Number(rgb[3]);
        return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.5;
    }

    /* Opal damps a fixed fraction a frame. `ratio` is the frame as a multiple of
       a 60Hz one, so this damps at the same rate on any display. */
    function damp(amount, ratio) {
        return 1 - Math.exp(Math.log(1 - amount) * ratio);
    }

    /* The smear angle, hashed out of the dot's whole-pixel position. */
    function hash(x, y) {
        const value = Math.sin(Math.floor(x) * 12.9898 + Math.floor(y) * 78.233) * 43758.5453;
        return value - Math.floor(value);
    }

    function initRegisterHero() {
        const stage = document.querySelector('.neo-hero');
        const canvas = stage ? stage.querySelector('[data-hero-canvas]') : null;
        if (!canvas || !canvas.getContext) return;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const content = stage.querySelector('.neo-hero__content');
        const dotsOut = stage.querySelector('[data-hero-dots]');
        const rulingOut = stage.querySelector('[data-hero-pitch]');
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const hasPointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

        let inks = FALLBACK_INKS.slice();
        let blend = 'multiply';
        let screens = [];
        let w = 0;
        let h = 0;
        let dpr = 1;
        let ruling = RULING;
        let scale = RULING * DOT_MAX;
        let drawInk = 0;
        let time = 0;
        let phase = FIELD_PHASE;
        let fieldLo = 0.4;
        let fieldHi = 0.6;
        let fieldClock = 0;
        let morphClock = 0;
        let last = 0;
        let running = false;
        let dirty = true;
        let raf = 0;
        let resizeTimer = 0;
        const seedX = Math.random() * 1000;
        const seedY = Math.random() * 1000;
        const contentZone = { left: 0, top: 0, right: 0, bottom: 0 };
        const turn = [0, 0];

        /* The field, sampled into a coarse grid: a dot needs three looks at it
           and the fbm costs thirty-six sines a look. Built with the field,
           never a frame. */
        let field = null;
        let fieldW = 0;
        let fieldH = 0;

        const trail = new Float32Array(TRAIL_SIZE * TRAIL_SIZE);
        const pointer = { x: 0, y: 0, active: false };
        const vel = [{ curr: 0, targ: 0 }, { curr: 0, targ: 0 }];
        let pointerTime = 0;
        let pointerMoved = false;

        function readPalette() {
            const styles = getComputedStyle(stage);
            const declared = String(styles.getPropertyValue('--neo-hero-inks'))
                .trim()
                .split(/\s+/)
                .filter(Boolean);
            if (declared.length >= SCREENS) inks = declared.slice(0, SCREENS);
            blend = isDark(styles.backgroundColor) ? 'screen' : 'multiply';
        }

        /* ---- The field ---- */

        function noise(x, y) {
            return Math.sin(x * 10) * Math.sin(y * (3 + Math.sin(phase * 0.090909))) + 0.2;
        }

        function spin(x, y, angle, out) {
            const c = Math.cos(angle);
            const s = Math.sin(angle);
            out[0] = c * x + s * y;
            out[1] = -s * x + c * y;
            return out;
        }

        function fbm(x, y) {
            x *= 1.1;
            y *= 1.1;
            let f = 0;
            let amp = 0.5;

            f += amp * noise(x, y);

            spin(x, y, phase * 0.02, turn);
            x = turn[0] * 2;
            y = turn[1] * 2;
            amp *= 0.454545;
            f += amp * noise(x, y);

            spin(x, y, phase * 0.02, turn);
            x = turn[0] * 2;
            y = turn[1] * 2;
            amp *= 0.454545;
            f += amp * noise(x, y);

            return f;
        }

        function pattern(x, y) {
            const qx = fbm(x + 1, y + 1);
            spin(x, y, 0.1 * phase, turn);
            const qy = fbm(turn[0] + 1, turn[1] + 1);
            spin(qx, qy, 0.1, turn);
            const rx = fbm(turn[0], turn[1]);
            const ry = fbm(qx, qy);
            return fbm(x + rx, y + ry);
        }

        function rawField(x, y) {
            return pattern((x / w) * FIELD_SPAN + seedX, (1 - y / h) * FIELD_SPAN + seedY);
        }

        /* The field is normalised against its own mean and spread so the
           separation lands the same way whatever the seed draws. */
        function calibrate() {
            let sum = 0;
            let sum2 = 0;
            let n = 0;
            const step = 48;
            for (let y = step / 2; y < h; y += step) {
                for (let x = step / 2; x < w; x += step) {
                    const value = rawField(x, y);
                    sum += value;
                    sum2 += value * value;
                    n += 1;
                }
            }
            if (!n) return;
            const mean = sum / n;
            const sd = Math.sqrt(Math.max(1e-6, sum2 / n - mean * mean));
            fieldLo = mean + SPREAD_LO * sd;
            fieldHi = mean + SPREAD_HI * sd;
        }

        function structure(x, y) {
            return smoothstep(clamp01((rawField(x, y) - fieldLo) / (fieldHi - fieldLo)));
        }

        /* The sheet is inked towards one corner of it, so the plate has a heavy
           side instead of reading as wallpaper. */
        function focus(x, y) {
            const dx = x - w * 0.68;
            const dy = y - h * 0.32;
            const d = Math.sqrt(dx * dx + dy * dy);
            return 1 - clamp01(d / (Math.hypot(w, h) * 0.72));
        }

        function density(value) {
            return clamp01(value * 1.12);
        }

        function bakeField() {
            fieldW = Math.max(2, Math.ceil(w / FIELD_STEP) + 1);
            fieldH = Math.max(2, Math.ceil(h / FIELD_STEP) + 1);
            field = new Float32Array(fieldW * fieldH);
            for (let gy = 0; gy < fieldH; gy += 1) {
                for (let gx = 0; gx < fieldW; gx += 1) {
                    field[gy * fieldW + gx] = structure(gx * FIELD_STEP, gy * FIELD_STEP);
                }
            }
        }

        function sampleField(x, y) {
            let fx = x / FIELD_STEP;
            let fy = y / FIELD_STEP;
            if (fx < 0) fx = 0; else if (fx > fieldW - 1) fx = fieldW - 1;
            if (fy < 0) fy = 0; else if (fy > fieldH - 1) fy = fieldH - 1;
            const x0 = Math.floor(fx);
            const y0 = Math.floor(fy);
            const x1 = x0 + 1 < fieldW ? x0 + 1 : x0;
            const y1 = y0 + 1 < fieldH ? y0 + 1 : y0;
            const tx = fx - x0;
            const ty = fy - y0;
            const top = field[y0 * fieldW + x0] + (field[y0 * fieldW + x1] - field[y0 * fieldW + x0]) * tx;
            const bottom = field[y1 * fieldW + x0] + (field[y1 * fieldW + x1] - field[y1 * fieldW + x0]) * tx;
            return top + (bottom - top) * ty;
        }

        /* Opal's three taps, on our field. */
        function smearedStructure(x, y) {
            const angle = hash(x, y) * TAU;
            const radius = ruling * SMEAR;
            let total = sampleField(x, y);
            for (let i = 0; i < SMEAR_TAPS; i += 1) {
                const a = angle + Math.PI * i;
                total += sampleField(x + Math.cos(a) * radius, y + Math.sin(a) * radius);
            }
            return total / (SMEAR_TAPS + 1);
        }

        /* ---- The sheet ---- */

        /* Every corner of every cell of every screen, inked or not: the field
           re-prints itself every few seconds and a dot has to be able to come
           back where it went out. */
        function layout() {
            const span = Math.ceil(Math.hypot(w, h) / 2 / ruling) + 2;
            drawInk = Math.pow(MIN_R / (ruling * DOT_MAX), 1 / DOT_GAMMA);
            scale = ruling * DOT_MAX;
            screens = [];

            for (let p = 0; p < SCREENS; p += 1) {
                const angle = SCREEN_ANGLES[p] * Math.PI / 180;
                const ca = Math.cos(angle);
                const sa = Math.sin(angle);
                const xs = [];
                const ys = [];
                const base = [];
                const fade = [];

                for (let gy = -span; gy <= span; gy += 1) {
                    for (let gx = -span; gx <= span; gx += 1) {
                        const lx = gx * ruling;
                        const ly = gy * ruling;
                        const x = w / 2 + lx * ca - ly * sa;
                        const y = h / 2 + lx * sa + ly * ca;
                        if (x < -ruling || x > w + ruling || y < -ruling || y > h + ruling) continue;

                        /* The copy's own clear zone, measured off its box and
                           feathered so the screen does not end on a line. */
                        const dx = Math.max(contentZone.left - x, 0, x - contentZone.right);
                        const dy = Math.max(contentZone.top - y, 0, y - contentZone.bottom);
                        const clear = 1 - smoothstep(clamp01(Math.hypot(dx, dy) / CONTENT_FEATHER));

                        xs.push(x);
                        ys.push(y);
                        base.push(focus(x, y) * 0.30 - 0.30);
                        fade.push(1 - clear);
                    }
                }

                const n = xs.length;
                screens.push({
                    x: Float32Array.from(xs),
                    y: Float32Array.from(ys),
                    base: Float32Array.from(base),
                    fade: Float32Array.from(fade),
                    ink: new Float32Array(n),
                    tr: new Float32Array(n),
                    n: n
                });
            }
        }

        function retarget() {
            let total = 0;
            for (let p = 0; p < SCREENS; p += 1) {
                const screen = screens[p];
                const xs = screen.x;
                const ys = screen.y;
                const base = screen.base;
                const tr = screen.tr;
                for (let i = 0; i < screen.n; i += 1) {
                    const amount = density(smearedStructure(xs[i], ys[i]) * 1.15 + base[i]);
                    tr[i] = amount;
                    if (amount >= drawInk) total += 1;
                }
            }
            if (dotsOut) dotsOut.textContent = String(total);
        }

        /* A resize is a new sheet, printed once. The five-second re-print keeps
           the sheet and eases the ink onto the new field: the noise is seeded
           into the thousands and the fbm multiplies its coordinates up from
           there, so a step of a hundredth of a phase is a whole new field
           rather than a nudge. */
        function build() {
            phase = FIELD_PHASE + time * FIELD_RATE;
            calibrate();
            layout();
            bakeField();
            retarget();
            for (let p = 0; p < SCREENS; p += 1) screens[p].ink.set(screens[p].tr);
            morphClock = 0;
        }

        function reprint() {
            phase = FIELD_PHASE + time * FIELD_RATE;
            calibrate();
            bakeField();
            retarget();
            morphClock = FIELD_MORPH_TIME;
        }

        /* ---- The trail ---- */

        function sampleTrail(x, y) {
            let fx = (x / w) * TRAIL_SIZE - 0.5;
            let fy = (y / h) * TRAIL_SIZE - 0.5;
            if (fx < 0) fx = 0; else if (fx > TRAIL_SIZE - 1) fx = TRAIL_SIZE - 1;
            if (fy < 0) fy = 0; else if (fy > TRAIL_SIZE - 1) fy = TRAIL_SIZE - 1;
            const x0 = Math.floor(fx);
            const y0 = Math.floor(fy);
            const x1 = x0 + 1 < TRAIL_SIZE ? x0 + 1 : x0;
            const y1 = y0 + 1 < TRAIL_SIZE ? y0 + 1 : y0;
            const tx = fx - x0;
            const ty = fy - y0;
            const top = trail[y0 * TRAIL_SIZE + x0] + (trail[y0 * TRAIL_SIZE + x1] - trail[y0 * TRAIL_SIZE + x0]) * tx;
            const bottom = trail[y1 * TRAIL_SIZE + x0] + (trail[y1 * TRAIL_SIZE + x1] - trail[y1 * TRAIL_SIZE + x0]) * tx;
            return top + (bottom - top) * ty;
        }

        /* Opal's buffer pass: decay the lot, then lay a splat over the pointer as
           wide as the pointer is fast. Distance is taken in sheet heights, so
           the splat stays round on a wide sheet. */
        function updateTrail(dt) {
            const decay = Math.pow(TRAIL_DECAY, dt / FRAME);
            for (let i = 0; i < trail.length; i += 1) trail[i] *= decay;

            const speed = Math.hypot(vel[0].curr, vel[1].curr);
            const radius = TRAIL_SPLAT * clamp01(speed / TRAIL_SPEED);
            if (radius <= 0) return;

            const aspect = w / h;
            const px = (pointer.x / w) * TRAIL_SIZE;
            const py = (pointer.y / h) * TRAIL_SIZE;
            const ry = radius * TRAIL_SIZE;
            const rx = (radius / aspect) * TRAIL_SIZE;
            const y0 = Math.max(0, Math.floor(py - ry));
            const y1 = Math.min(TRAIL_SIZE - 1, Math.ceil(py + ry));
            const x0 = Math.max(0, Math.floor(px - rx));
            const x1 = Math.min(TRAIL_SIZE - 1, Math.ceil(px + rx));

            for (let ty = y0; ty <= y1; ty += 1) {
                const dy = (ty + 0.5 - py) / TRAIL_SIZE;
                for (let tx = x0; tx <= x1; tx += 1) {
                    const dx = ((tx + 0.5 - px) / TRAIL_SIZE) * aspect;
                    const d = Math.hypot(dx, dy);
                    if (d >= radius) continue;
                    const k = smoothstep(clamp01((radius - d) / radius));
                    const i = ty * TRAIL_SIZE + tx;
                    trail[i] += (1 - trail[i]) * k;
                }
            }
        }

        /* The eighth power is the whole trick: a splat has to be nearly white to
           take any ink off a dot. */
        function eraseAt(x, y) {
            const value = sampleTrail(x, y);
            return value <= 0 ? 0 : Math.pow(value, TRAIL_ERASE);
        }

        /* ---- The pointer ---- */

        function stepPointer(dt) {
            const ratio = Math.min(dt / FRAME, 4);

            if (!pointerMoved) {
                vel[0].targ = 0;
                vel[1].targ = 0;
            }
            pointerMoved = false;

            const fast = Math.hypot(vel[0].targ, vel[1].targ) > VEL_FAST;
            const k = damp(fast ? VEL_LERP_FAST : VEL_LERP, ratio);
            let damping = false;
            for (let i = 0; i < 2; i += 1) {
                if (Math.abs(vel[i].curr - vel[i].targ) > VEL_EPSILON) {
                    vel[i].curr += (vel[i].targ - vel[i].curr) * k;
                    damping = true;
                }
            }

            return damping;
        }

        /* The buttons lean toward the pointer — the hero's other pointer
           affordance, and nothing to do with the plate. */
        function initMagnets() {
            const off = { start() {}, stop() {}, measure() {} };
            if (reduceMotion || !hasPointer) return off;

            const nodes = Array.from(stage.querySelectorAll('[data-magnetic]'));
            if (!nodes.length) return off;

            const STRENGTH = 16;
            const RESPONSE = 10.5;
            const items = nodes.map((el) => ({
                el: el, x: 0, y: 0, tx: 0, ty: 0, cx: 0, cy: 0, reach: 240
            }));
            let magnetRunning = false;
            let magnetRaf = 0;
            let magnetLast = 0;

            function measure() {
                const base = stage.getBoundingClientRect();
                items.forEach((item) => {
                    const rect = item.el.getBoundingClientRect();
                    item.cx = rect.left - base.left + rect.width / 2 - item.x;
                    item.cy = rect.top - base.top + rect.height / 2 - item.y;
                    item.reach = Math.max(rect.width, rect.height) * 1.9;
                });
            }

            function step(timestamp) {
                if (!magnetRunning) return;
                const dt = magnetLast ? (timestamp - magnetLast) / 1000 : FRAME;
                magnetLast = timestamp;
                const ease = 1 - Math.exp(-RESPONSE * dt);
                items.forEach((item) => {
                    if (pointer.active) {
                        const dx = pointer.x - item.cx;
                        const dy = pointer.y - item.cy;
                        const dist = Math.hypot(dx, dy) || 1;
                        const pull = smoothstep(clamp01(1 - dist / item.reach)) * STRENGTH;
                        item.tx = (dx / dist) * pull;
                        item.ty = (dy / dist) * pull;
                    } else {
                        item.tx = 0;
                        item.ty = 0;
                    }
                    item.x += (item.tx - item.x) * ease;
                    item.y += (item.ty - item.y) * ease;
                    item.el.style.transform = `translate3d(${item.x.toFixed(2)}px, ${item.y.toFixed(2)}px, 0)`;
                });
                magnetRaf = requestAnimationFrame(step);
            }

            return {
                start() {
                    if (magnetRunning) return;
                    magnetRunning = true;
                    magnetLast = 0;
                    measure();
                    magnetRaf = requestAnimationFrame(step);
                },
                stop() {
                    magnetRunning = false;
                    magnetLast = 0;
                    cancelAnimationFrame(magnetRaf);
                },
                measure
            };
        }

        /* ---- Drawing ---- */

        function draw() {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

            for (let p = 0; p < SCREENS; p += 1) {
                const screen = screens[p];
                const xs = screen.x;
                const ys = screen.y;
                const ink = screen.ink;
                const fade = screen.fade;
                let drawn = 0;

                ctx.globalCompositeOperation = p === 0 ? 'source-over' : blend;
                ctx.fillStyle = inks[p];
                ctx.beginPath();

                for (let i = 0; i < screen.n; i += 1) {
                    const f = fade[i];
                    if (f < 0.02) continue;
                    const amount = ink[i];
                    if (amount < drawInk) continue;
                    const coverage = amount - eraseAt(xs[i], ys[i]);
                    if (coverage <= 0) continue;
                    const r = Math.pow(coverage, DOT_GAMMA) * scale * f;
                    if (r < MIN_R) continue;
                    ctx.moveTo(xs[i] + r, ys[i]);
                    ctx.arc(xs[i], ys[i], r, 0, TAU);
                    drawn += 1;
                }

                if (drawn) ctx.fill();
            }

            ctx.globalCompositeOperation = 'source-over';
        }

        function step(timestamp) {
            if (!running) return;

            const dt = last ? Math.min((timestamp - last) / 1000, 0.1) : FRAME;
            last = timestamp;
            time += dt;
            fieldClock += dt;

            const damping = stepPointer(dt);

            if (fieldClock >= FIELD_MORPH_EVERY) {
                fieldClock -= FIELD_MORPH_EVERY;
                reprint();
                dirty = true;
            }

            if (morphClock > 0) {
                morphClock -= dt;
                const ease = 1 - Math.exp(-FIELD_MORPH_RESPONSE * dt);
                for (let p = 0; p < SCREENS; p += 1) {
                    const screen = screens[p];
                    const ink = screen.ink;
                    const tr = screen.tr;
                    for (let i = 0; i < screen.n; i += 1) ink[i] += (tr[i] - ink[i]) * ease;
                }
                if (morphClock <= 0) {
                    for (let p = 0; p < SCREENS; p += 1) screens[p].ink.set(screens[p].tr);
                }
                dirty = true;
            }

            /* The trail is the only clock the plate has: Opal stops advancing
               it the moment the pointer's velocity has settled. */
            if (damping) {
                updateTrail(dt);
                dirty = true;
            }

            if (dirty) {
                draw();
                dirty = false;
            }

            raf = requestAnimationFrame(step);
        }

        function start() {
            if (running) return;
            running = true;
            last = 0;
            raf = requestAnimationFrame(step);
        }

        function stop() {
            running = false;
            cancelAnimationFrame(raf);
        }

        function resize() {
            const rect = stage.getBoundingClientRect();
            w = Math.max(1, Math.round(rect.width));
            h = Math.max(1, Math.round(rect.height));
            if (content) {
                const contentRect = content.getBoundingClientRect();
                contentZone.left = contentRect.left - rect.left;
                contentZone.top = contentRect.top - rect.top;
                contentZone.right = contentRect.right - rect.left;
                contentZone.bottom = contentRect.bottom - rect.top;
            }
            ruling = Math.min(RULING_MAX, Math.max(RULING_MIN, RULING * w / RULING_DESIGN_W));
            if (rulingOut) rulingOut.textContent = ruling.toFixed(ruling < 10 ? 1 : 0);
            dpr = Math.min(1.6, window.devicePixelRatio || 1);
            canvas.width = Math.floor(w * dpr);
            canvas.height = Math.floor(h * dpr);
            build();
            draw();
        }

        function requestResize() {
            if (resizeTimer) clearTimeout(resizeTimer);
            resizeTimer = setTimeout(() => {
                resizeTimer = 0;
                resize();
                magnets.measure();
            }, 120);
        }

        if (hasPointer) {
            window.addEventListener('pointermove', (evt) => {
                const rect = stage.getBoundingClientRect();
                const x = evt.clientX - rect.left;
                const y = evt.clientY - rect.top;
                pointer.active = x > 0 && x < w && y > 0 && y < h;

                /* pointerTime starts at zero, as Opal's clock does, so the first
                   move of the page measures against the whole page life and
                   opens no hole. */
                const now = evt.timeStamp || performance.now();
                const elapsed = Math.max(now - pointerTime, 1);
                pointerTime = now;
                vel[0].targ = (x - pointer.x) / elapsed;
                vel[1].targ = (y - pointer.y) / elapsed;
                pointer.x = x;
                pointer.y = y;
                pointerMoved = true;
            }, { passive: true });
        }

        const magnets = initMagnets();

        window.addEventListener('resize', requestResize);
        if (window.ResizeObserver) new ResizeObserver(requestResize).observe(stage);
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(requestResize);

        window.addEventListener('neo-theme-change', () => {
            readPalette();
            draw();
        });

        readPalette();
        resize();

        if (reduceMotion || !hasPointer) return;

        if (!('IntersectionObserver' in window)) {
            start();
            magnets.start();
            return;
        }

        const observer = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    start();
                    magnets.start();
                } else {
                    stop();
                    magnets.stop();
                }
            });
        }, { rootMargin: '150px 0px' });
        observer.observe(stage);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initRegisterHero);
    } else {
        initRegisterHero();
    }
})();
