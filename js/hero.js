/* Animated halftone plates for the home page hero. */
(function () {
    'use strict';

    const TAU = Math.PI * 2;

    const PITCH = 18;
    const MAX_R = PITCH * 0.52;
    const REACH = 60;
    const SHRINK = 1;
    const RISE_RESPONSE = 50;
    const FALL_RESPONSE = 2;
    const RIPPLE = 1;
    const RIPPLE_RATE = 0.72;
    const LENS_STRENGTH = 0.08;
    const FIELD_MORPH_EVERY = 5;
    const FIELD_MORPH_RESPONSE = 5;
    const MAX_FPS = 165;

    const PLATE_ANGLES = [15, 75, 0, 45];
    const FALLBACK_INKS = ['#00a9e0', '#e5007d', '#ffe800', '#101010'];

     const FIELD_PHASE = 31.4 * 0.333333;
     const FIELD_RATE = 0.025 * 0.333333;
     const FIELD_SPAN = 0.1;
    const SPREAD_LO = -0.70;
    const SPREAD_HI = 2.0;
    const CONTENT_CLEAR_STRENGTH = 1;
    const CONTENT_FEATHER = REACH*2;

    function clamp01(value) {
        return value < 0 ? 0 : value > 1 ? 1 : value;
    }

    function smoothstep(t) {
        return t * t * (3 - 2 * t);
    }

    function parseColor(value) {
        const text = String(value).trim();
        const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
        if (hex) {
            const digits = hex[1].length === 3
                ? hex[1].replace(/./g, (c) => c + c)
                : hex[1];
            return [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16));
        }
        const rgb = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(text);
        return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : [255, 255, 255];
    }

    function isDark(color) {
        const [r, g, b] = parseColor(color);
        return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.5;
    }

    function initRegisterHero() {
        const stage = document.querySelector('.neo-hero');
        const canvas = stage ? stage.querySelector('[data-hero-canvas]') : null;
        if (!canvas || !canvas.getContext) return;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const content = stage.querySelector('.neo-hero__content');
        const dotsOut = stage.querySelector('[data-hero-dots]');
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const hasPointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

        let inks = FALLBACK_INKS.slice();
        let blend = 'multiply';

        let plates = [];
        let w = 0;
        let h = 0;
        let dpr = 1;
        let time = 0;
        let phase = FIELD_PHASE;
        const seedX = Math.random() * 1000;
        const seedY = Math.random() * 1000;
        let fieldLo = 0.4;
        let fieldHi = 0.6;
        let fieldMorphTime = 0;
        let last = 0;
        let frameLast = 0;
        let running = false;
        let raf = 0;
        let resizeTimer = 0;
        const pointer = { x: 0, y: 0, tx: 0, ty: 0, active: false };
        const contentZone = { left: 0, top: 0, right: 0, bottom: 0 };
        const turn = [0, 0];

        function readPalette() {
            const styles = getComputedStyle(stage);
            const declared = String(styles.getPropertyValue('--neo-hero-inks'))
                .trim()
                .split(/\s+/)
                .filter(Boolean);
            if (declared.length === 4) inks = declared;
            blend = isDark(styles.backgroundColor) ? 'screen' : 'multiply';
        }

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

        function focus(x, y) {
            const dx = x - w * 0.68;
            const dy = y - h * 0.32;
            const d = Math.sqrt(dx * dx + dy * dy);
            return 1 - clamp01(d / (Math.hypot(w, h) * 0.72));
        }

        function inkFor(plate, x, y) {
            const value = structure(x, y) * 1.15 + focus(x, y) * 0.30 - 0.30;
            let ink;
            if (plate === 2) ink = clamp01(value * 1.06);
            else if (plate === 0 || plate === 1) ink = clamp01(value * 1.12);
            else ink = clamp01(value * 1.62 - 0.58);
            return ink;
        }

        function build() {
            phase = FIELD_PHASE + time * FIELD_RATE;

            calibrate();

            const span = Math.ceil(Math.hypot(w, h) / 2 / PITCH) + 2;
            let total = 0;
            plates = [];

            for (let p = 0; p < 4; p += 1) {
                const angle = PLATE_ANGLES[p] * Math.PI / 180;
                const ca = Math.cos(angle);
                const sa = Math.sin(angle);
                const xs = [];
                const ys = [];
                const radii = [];
                const phases = [];
                const depths = [];

                for (let gy = -span; gy <= span; gy += 1) {
                    for (let gx = -span; gx <= span; gx += 1) {
                        const lx = gx * PITCH;
                        const ly = gy * PITCH;
                        const x = w / 2 + lx * ca - ly * sa;
                        const y = h / 2 + lx * sa + ly * ca;
                        if (x < -PITCH || x > w + PITCH || y < -PITCH || y > h + PITCH) continue;

                        const ink = inkFor(p, x, y);
                        if (ink < 0.035) continue;

                        xs.push(x);
                        ys.push(y);
                        radii.push(MAX_R * Math.sqrt(ink));
                        phases.push(Math.random() * TAU);
                        depths.push(0.35 + Math.random() * 0.9);
                    }
                }

                plates.push({
                    x: Float32Array.from(xs),
                    y: Float32Array.from(ys),
                    r: Float32Array.from(radii),
                    base: Float32Array.from(radii),
                    tr: Float32Array.from(radii),
                    s: new Float32Array(xs.length),
                    ph: Float32Array.from(phases),
                    am: Float32Array.from(depths),
                    n: xs.length
                });
                total += xs.length;
            }

            if (dotsOut) dotsOut.textContent = String(total);
        }

        function update(dt) {
            const active = pointer.active;
            const px = pointer.x;
            const py = pointer.y;
            const reach2 = REACH * REACH;
            time += dt;
            fieldMorphTime += dt;
            const morphEase = 1 - Math.exp(-FIELD_MORPH_RESPONSE * dt);

            if (fieldMorphTime >= FIELD_MORPH_EVERY) {
                fieldMorphTime -= FIELD_MORPH_EVERY;
                phase = FIELD_PHASE + time * FIELD_RATE;
                calibrate();
                for (let p = 0; p < 4; p += 1) {
                    const plate = plates[p];
                    for (let i = 0; i < plate.n; i += 1) {
                        const fullTarget = MAX_R * Math.sqrt(inkFor(p, plate.x[i], plate.y[i]));
                        plate.tr[i] = fullTarget;
                    }
                }
            }

            for (let p = 0; p < 4; p += 1) {
                const plate = plates[p];
                const xs = plate.x;
                const ys = plate.y;
                const ss = plate.s;
                const rs = plate.r;
                const trs = plate.tr;
                for (let i = 0; i < plate.n; i += 1) {
                    const contentDx = Math.max(contentZone.left - xs[i], 0, xs[i] - contentZone.right);
                    const contentDy = Math.max(contentZone.top - ys[i], 0, ys[i] - contentZone.bottom);
                    const contentDistance = Math.hypot(contentDx, contentDy);
                    const contentClear = CONTENT_CLEAR_STRENGTH
                        * (1 - smoothstep(clamp01(contentDistance / CONTENT_FEATHER)));
                    let target = contentClear;
                    if (active) {
                        const dx = xs[i] - px;
                        const dy = ys[i] - py;
                        if (dx * dx + dy * dy < reach2) target = 1;
                    }
                    const shrink = ss[i];
                    const response = target > shrink ? RISE_RESPONSE : FALL_RESPONSE;
                    const ease = 1 - Math.exp(-response * dt);
                    ss[i] = shrink + (target - shrink) * ease;
                    rs[i] += (trs[i] - rs[i]) * morphEase;
                }
            }
        }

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
            let running = false;
            let raf = 0;
            let last = 0;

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
                if (!running) return;
                const dt = last ? (timestamp - last) / 1000 : 1 / 60;
                last = timestamp;
                const ease = 1 - Math.exp(-RESPONSE * dt);
                items.forEach((item) => {
                    if (pointer.active) {
                        const dx = pointer.tx - item.cx;
                        const dy = pointer.ty - item.cy;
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
                raf = requestAnimationFrame(step);
            }

            return {
                start() {
                    if (running) return;
                    running = true;
                    last = 0;
                    measure();
                    raf = requestAnimationFrame(step);
                },
                stop() {
                    running = false;
                    last = 0;
                    cancelAnimationFrame(raf);
                },
                measure
            };
        }

        function draw() {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

            for (let p = 0; p < 4; p += 1) {
                const plate = plates[p];
                if (!plate.n) continue;

                ctx.globalCompositeOperation = p === 0 ? 'source-over' : blend;
                ctx.fillStyle = inks[p];
                ctx.beginPath();

                const xs = plate.x;
                const ys = plate.y;
                const rs = plate.r;
                const ss = plate.s;
                const ps = plate.ph;
                const am = plate.am;
                const lensRadius = Math.max(1, Math.hypot(w, h) * 0.5);
                const lensCenterX = w * 0.5;
                const lensCenterY = h * 0.5;
                for (let i = 0; i < plate.n; i += 1) {
                    let r = rs[i] * (1 - SHRINK * ss[i]);
                    if (r < 0.3) continue;
                    const ripple = RIPPLE * (0.7 + am[i] * 0.55);
                    const waveX = time * RIPPLE_RATE + ys[i] * 0.018 + ps[i] * 0.35;
                    const waveY = time * RIPPLE_RATE * 0.82 + xs[i] * 0.014 + ps[i] * 0.35;
                    const rippleX = Math.sin(waveX) * ripple;
                    const rippleY = Math.cos(waveY) * ripple;
                    r *= 1 + 0.08 * Math.sin((waveX + waveY) * 0.5);
                    const dx = xs[i] + rippleX - lensCenterX;
                    const dy = ys[i] + rippleY - lensCenterY;
                    const distance = Math.hypot(dx, dy);
                    const lens = (1 - clamp01(distance / lensRadius)) ** 2 * LENS_STRENGTH;
                    const x = lensCenterX + dx * (1 + lens);
                    const y = lensCenterY + dy * (1 + lens);
                    r *= 1 + lens * 0.35;
                    ctx.moveTo(x + r, y);
                    ctx.arc(x, y, r, 0, TAU);
                }

                ctx.fill();
            }

            ctx.globalCompositeOperation = 'source-over';
        }

        function step(timestamp) {
            if (!running) return;

            if (timestamp - frameLast < 1000 / MAX_FPS) {
                raf = requestAnimationFrame(step);
                return;
            }
            const dt = last ? (timestamp - last) / 1000 : 1 / 60;
            last = timestamp;
            frameLast = timestamp;

            pointer.x = pointer.tx;
            pointer.y = pointer.ty;

            update(dt);
            draw();

            raf = requestAnimationFrame(step);
        }

        function start() {
            if (running) return;
            running = true;
            last = 0;
            frameLast = 0;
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

        const magnets = initMagnets();

        if (hasPointer) {
            stage.addEventListener('pointermove', (evt) => {
                const rect = stage.getBoundingClientRect();
                pointer.tx = evt.clientX - rect.left;
                pointer.ty = evt.clientY - rect.top;
                if (!pointer.active) {
                    pointer.x = pointer.tx;
                    pointer.y = pointer.ty;
                }
                pointer.active = true;
            }, { passive: true });

            stage.addEventListener('pointerleave', () => {
                pointer.active = false;
            });
        }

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
