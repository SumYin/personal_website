/* ============================================================================
   dither.js — 1-bit ordered (Bayer) dithering
   ----------------------------------------------------------------------------
   One job: generate a dithered field to stand in for a picture that doesn't
   exist. It is used by the Playground tile in the home page's "other two
   rooms" section, which has no photograph of its own.

   It is deliberately *not* applied over real work. An earlier pass dithered
   every gallery image, and it put a screen between the viewer and the art.

   How it works
    1. A scalar field — a slow diagonal sweep with a ripple — is evaluated per
       pixel.
    2. Each pixel's value is compared against a threshold taken from an 8x8
       Bayer matrix (built with the standard recursive rule).
    3. Pixels that pass are written out in the theme's ink colour, with alpha
       following the field so density ramps smoothly across the tile.

   Markup:
     <div class="neo-room-dither" data-room-dither></div>
   A dithered field is generated in place and appended to the host.
   ========================================================================= */

(function () {
    'use strict';

    /* ------------------------------------------------------------------ *
     * Bayer threshold matrix, normalised to 0..1
     *   M(2n) = [ 4M(n)+0  4M(n)+2 ]
     *           [ 4M(n)+3  4M(n)+1 ]
     * ------------------------------------------------------------------ */
    var matrixCache = Object.create(null);

    function bayerMatrix(size) {
        if (matrixCache[size]) return matrixCache[size];

        var m = [[0]];
        var n = 1;

        while (n < size) {
            var next = [];
            for (var i = 0; i < n * 2; i++) next.push(new Array(n * 2).fill(0));

            for (var y = 0; y < n; y++) {
                for (var x = 0; x < n; x++) {
                    var v = m[y][x] * 4;
                    next[y][x] = v;
                    next[y][x + n] = v + 2;
                    next[y + n][x] = v + 3;
                    next[y + n][x + n] = v + 1;
                }
            }

            m = next;
            n *= 2;
        }

        var total = size * size;
        var flat = new Float32Array(total);
        for (var r = 0; r < size; r++) {
            for (var c = 0; c < size; c++) {
                flat[r * size + c] = (m[r][c] + 0.5) / total;
            }
        }

        matrixCache[size] = flat;
        return flat;
    }

    /* ------------------------------------------------------------------ *
     * Ink colour, read from the active theme
     * ------------------------------------------------------------------ */
    function readInk(host) {
        var raw = getComputedStyle(host || document.documentElement)
            .getPropertyValue('--neo-dither-ink')
            .trim();

        if (!raw) return [242, 246, 241];

        var parts = raw.split(',').map(function (s) { return parseFloat(s); });
        if (parts.length < 3 || parts.some(isNaN)) return [242, 246, 241];
        return parts;
    }

    /* ------------------------------------------------------------------ *
     * Core: dither one image source
     * ------------------------------------------------------------------ */
    var resultCache = Object.create(null);
    var pending = Object.create(null);

    var DEFAULTS = {
        boxWidth: 450,    // frame box (CSS px) the pattern has to fill
        boxHeight: 300,
        supersample: 2,   // output buffer multiplier; 2 keeps fine grain legible
        grain: 1,         // output px per dither dot — 1 grain = 1 screen pixel
        matrix: 8,        // bayer order
        gamma: 0.95,      // <1 lifts midtones so the grain stays visible
        floor: 0.07,      // alpha at the dither threshold
        ceiling: 0.46,    // alpha at full white
        contrast: 1.22
    };

    function loadImage(src) {
        return new Promise(function (resolve, reject) {
            var img = new Image();
            img.decoding = 'async';
            img.onload = function () { resolve(img); };
            img.onerror = function () { reject(new Error('image failed: ' + src)); };
            img.src = src;
        });
    }

    /**
     * Dither an image and resolve with a PNG data URL (or null on failure).
     *
     * The output canvas is generated at the *frame's* aspect ratio and size,
     * not the photograph's, and the photo is drawn into it with the same
     * cover-crop the browser applies. That matters: if the canvas carried the
     * photo's own proportions, CSS `object-fit: cover` would scale the two axes
     * by different factors and the dither grain would come out stretched.
     * Generated this way, one grain maps to one screen pixel.
     */
    function ditherImage(src, options) {
        var opts = {};
        for (var k in DEFAULTS) opts[k] = DEFAULTS[k];
        for (var j in (options || {})) opts[j] = options[j];

        var grain = Math.max(1, Math.round(opts.grain || 1));
        var boxW = Math.max(1, Math.round(opts.boxWidth || 0));
        var boxH = Math.max(1, Math.round(opts.boxHeight || 0));
        var key = src + '|' + boxW + 'x' + boxH + '|' + grain + '|' + opts.supersample + '|' + opts.gamma;

        if (resultCache[key]) return Promise.resolve(resultCache[key]);
        if (pending[key]) return pending[key];

        pending[key] = loadImage(src).then(function (img) {
            // Output buffer = frame box × supersample factor. With SS=2 a 1px
            // grain downsamples to half a screen pixel, so the pattern reads as
            // a fine halftone instead of dissolving into flat grey.
            var ss = opts.supersample > 0 ? opts.supersample : 2;
            var outW = Math.min(2048, Math.max(1, Math.round(boxW * ss)));
            var outH = Math.min(2048, Math.max(1, Math.round(boxH * ss)));

            var work = document.createElement('canvas');
            work.width = outW;
            work.height = outH;

            var wctx = work.getContext('2d', { willReadFrequently: true });

            // Reproduce object-fit: cover for the photo inside the frame box.
            var cover = Math.max(outW / img.naturalWidth, outH / img.naturalHeight);
            var drawW = img.naturalWidth * cover;
            var drawH = img.naturalHeight * cover;
            wctx.drawImage(img, (outW - drawW) / 2, (outH - drawH) / 2, drawW, drawH);

            var source;
            try {
                source = wctx.getImageData(0, 0, outW, outH).data;
            } catch (err) {
                return null;   // tainted canvas — give up quietly
            }

            var out = wctx.createImageData(outW, outH);
            var dest = out.data;

            var bayer = bayerMatrix(opts.matrix);
            var order = opts.matrix;
            var ink = readInk(document.body || document.documentElement);
            var span = opts.ceiling - opts.floor;
            var invContrast = 1 / opts.contrast;

            for (var y = 0; y < outH; y++) {
                var gy = ((y / grain) | 0) % order;
                var row = gy * order;
                var di = y * outW * 4;

                for (var x = 0; x < outW; x++, di += 4) {
                    var threshold = bayer[row + (((x / grain) | 0) % order)];

                    var lum = (source[di] * 0.299 + source[di + 1] * 0.587 + source[di + 2] * 0.114) / 255;

                    // Push away from mid-grey so the dither reads as a decision
                    // rather than a mush, then lift the midtones.
                    lum = 0.5 + (lum - 0.5) * opts.contrast;
                    lum = lum < 0 ? 0 : (lum > 1 ? 1 : lum);
                    lum = Math.pow(lum, opts.gamma);

                    if (lum <= threshold) continue;   // pixel stays transparent

                    var strength = (lum - threshold) * invContrast + 0.3;
                    if (strength > 1) strength = 1;

                    dest[di] = ink[0];
                    dest[di + 1] = ink[1];
                    dest[di + 2] = ink[2];
                    dest[di + 3] = (opts.floor + span * strength) * 255;
                }
            }

            var outCanvas = document.createElement('canvas');
            outCanvas.width = outW;
            outCanvas.height = outH;
            outCanvas.getContext('2d').putImageData(out, 0, 0);

            var url = outCanvas.toDataURL('image/png');
            resultCache[key] = url;
            delete pending[key];
            return url;
        }).catch(function (err) {
            delete pending[key];
            console.warn('[dither]', err.message);
            return null;
        });

        return pending[key];
    }

    /* ------------------------------------------------------------------ *
     * Generated field, for tiles with no photograph
     * ------------------------------------------------------------------ */
    function fieldDataUrl(host) {
        var bayer = bayerMatrix(8);
        var ink = readInk(host);
        var w = 1268;
        var h = 714;
        // Coarser than the photo dither on purpose: this tile stands in for a
        // screenshot, and a visible dot structure sells that better than the
        // sub-pixel grain that suits a photograph.
        var grain = 3;

        var canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;

        var ctx = canvas.getContext('2d');
        var out = ctx.createImageData(w, h);
        var dest = out.data;

        for (var y = 0; y < h; y++) {
            var row = (((y / grain) | 0) % 8) * 8;
            var ly = y / h;
            var di = y * w * 4;

            for (var x = 0; x < w; x++, di += 4) {
                var lx = x / w;

                // A soft diagonal sweep with a slow ripple. The value range is
                // deliberately wide — a narrow one just fills the tile with an
                // even mesh, which reads as flat grey rather than as an image.
                var v = 0.26 + (lx * 0.5 + ly * 0.5) * 0.6;
                v += Math.sin(lx * 5.2 + ly * 3.1) * 0.1;
                v += Math.sin(ly * 9.0 - lx * 2.4) * 0.045;
                v = v < 0 ? 0 : (v > 1 ? 1 : v);

                var threshold = bayer[row + (((x / grain) | 0) % 8)];
                if (v <= threshold) continue;

                var strength = Math.min(1, (v - threshold) * 2.1 + 0.26);

                dest[di] = ink[0];
                dest[di + 1] = ink[1];
                dest[di + 2] = ink[2];
                dest[di + 3] = (0.05 + 0.5 * strength) * 255;
            }
        }

        ctx.putImageData(out, 0, 0);
        return canvas.toDataURL('image/png');
    }

    /* ------------------------------------------------------------------ *
     * Auto-init
     * ------------------------------------------------------------------ */
    function initCards(root) {
        var scope = root || document;

        // Photographs are left alone. The dither is reserved for tiles that have
        // no picture of their own (see the generated field below); applying it
        // over real work just puts a screen between the viewer and the image.
        scope.querySelectorAll('[data-room-dither]').forEach(function (host) {
            if (host.dataset.ditherReady === '1') return;
            host.dataset.ditherReady = '1';

            var img = document.createElement('img');
            img.className = 'neo-room-dither-field';
            img.alt = '';
            img.setAttribute('aria-hidden', 'true');
            img.src = fieldDataUrl(host);
            host.appendChild(img);
        });
    }

    function boot() {
        initCards(document);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    window.Dither = {
        image: ditherImage,
        matrix: bayerMatrix,
        init: initCards,
        field: fieldDataUrl
    };
})();
