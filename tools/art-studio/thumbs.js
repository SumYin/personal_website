/**
 * tools/art-studio/thumbs.js — thumbnail generation (dev only)
 * ---------------------------------------------------------------------------
 * Thumbnails are scripts/generate-thumbs.sh's job, and this module's first move
 * is always to hand the work to it: the script walks images/, and for anything
 * whose thumbnail is missing or older than its original it resizes to 1600px and
 * encodes WebP at quality 82 into images/thumbs/. One upload therefore just makes
 * one more file "stale", and the script picks it up.
 *
 * The script needs macOS `sips` and `cwebp`. When those are not on PATH — a
 * Windows box, or a Mac without Homebrew — the same rule (1600px, q82, never
 * upscaled, same output name) is applied one file at a time by whichever of
 * magick / ffmpeg / cwebp is installed, so the studio keeps working. `describe()`
 * reports which of the two is actually in charge, and why.
 *
 * Child processes are always spawned with ignored stdio and results written to a
 * log file: no pipes, so a chatty encoder can never deadlock the server, and this
 * keeps working where creating named pipes is not allowed.
 */

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const REPO_SCRIPT = path.join(ROOT, 'scripts', 'generate-thumbs.sh');
const IMAGES_DIR = path.join(ROOT, 'images');
const THUMBS_DIR = path.join(IMAGES_DIR, 'thumbs');

const DEFAULT_WIDTH = 1600;
const DEFAULT_QUALITY = 82;
const WIN = process.platform === 'win32';

let scratchDir = null;
function scratch() {
    if (!scratchDir) scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'art-studio-'));
    return scratchDir;
}

function logFile() {
    return path.join(scratch(), `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.log`);
}

/* ==========================================================================
   Detection helpers — all of them avoid stdio pipes
   ========================================================================== */

/** Look for an executable on PATH by hand, so nothing has to be captured. */
function findOnPath(names) {
    const dirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
    for (const dir of dirs) {
        for (const name of names) {
            const candidate = path.join(dir, name);
            try {
                if (fs.statSync(candidate).isFile()) return candidate;
            } catch { /* keep looking */ }
        }
    }
    return null;
}

function binary(names) {
    return findOnPath(WIN ? names.map((n) => `${n}.exe`) : names);
}

/** Does this command exist and exit 0? */
function canRun(command, args) {
    const result = spawnSync(command, args, { stdio: 'ignore', windowsHide: true });
    return !result.error && result.status === 0;
}

/**
 * Git Bash, in that order. Windows' own C:\Windows\System32\bash.exe is the WSL
 * launcher, which cannot open a `C:/...` script path the way the repo script
 * expects, so it is deliberately skipped.
 */
function detectBash() {
    const known = [
        'C:/Program Files/Git/bin/bash.exe',
        'C:/Program Files/Git/usr/bin/bash.exe',
        '/bin/bash',
        '/usr/bin/bash',
        '/usr/local/bin/bash',
    ];
    for (const candidate of known) {
        if (fs.existsSync(candidate)) return candidate;
    }
    const found = binary(['bash']);
    if (found && !/system32[\\/]bash\.exe$/i.test(found)) return found;
    return null;
}

let cachedScript;
/** Can scripts/generate-thumbs.sh actually run here? */
function detectScript() {
    if (cachedScript) return cachedScript;

    const unavailable = (reason) => {
        cachedScript = { available: false, reason };
        return cachedScript;
    };

    if (!fs.existsSync(REPO_SCRIPT)) return unavailable('scripts/generate-thumbs.sh is missing');
    const bash = detectBash();
    if (!bash) return unavailable('no bash on PATH');
    if (!binary(['sips'])) return unavailable('the script needs macOS sips');
    if (!binary(['cwebp'])) return unavailable('the script needs cwebp');

    cachedScript = { available: true, bash, script: REPO_SCRIPT, reason: null };
    return cachedScript;
}

let cachedEngine;
/** The single-file fallback engine, or null if the machine has none. */
function detectEngine() {
    if (cachedEngine !== undefined) return cachedEngine;

    if (binary(['magick']) && canRun(binary(['magick']), ['-version'])) {
        cachedEngine = { id: 'magick', label: 'ImageMagick', detail: 'magick', downscalesOnly: true };
        return cachedEngine;
    }

    if (binary(['ffmpeg']) && canRun(binary(['ffmpeg']), ['-version'])) {
        cachedEngine = { id: 'ffmpeg', label: 'ffmpeg (libwebp)', detail: 'ffmpeg', downscalesOnly: true };
        return cachedEngine;
    }

    if (binary(['cwebp']) && canRun(binary(['cwebp']), ['-version'])) {
        cachedEngine = {
            id: 'cwebp',
            label: 'cwebp',
            detail: 'cwebp',
            downscalesOnly: false,
            note: 'cwebp resizes to the target width even when the source is smaller.',
        };
        return cachedEngine;
    }

    cachedEngine = null;
    return cachedEngine;
}

/** What the studio should say it is using, and what it would rather use. */
function describe() {
    const script = detectScript();
    const engine = detectEngine();

    let primary = null;
    if (script.available) {
        primary = {
            id: 'script',
            label: 'scripts/generate-thumbs.sh',
            detail: path.basename(script.bash),
            downscalesOnly: true,
            note: null,
        };
    } else if (engine) {
        primary = { ...engine };
    }

    return {
        primary,
        script: { available: script.available, reason: script.reason },
        engine: engine ? { id: engine.id, label: engine.label, detail: engine.detail, downscalesOnly: engine.downscalesOnly, note: engine.note || null } : null,
    };
}

/* ==========================================================================
   Running things
   ========================================================================== */

/** Spawn with no pipes; stdout and stderr land in a log file we can quote back. */
function run(command, args) {
    const log = logFile();
    const fd = fs.openSync(log, 'w');

    return new Promise((resolve) => {
        let child;
        try {
            child = spawn(command, args, { stdio: ['ignore', fd, fd], windowsHide: true });
        } catch (error) {
            fs.closeSync(fd);
            resolve({ code: -1, log, spawnError: String(error && error.message) });
            return;
        }

        child.on('error', (error) => {
            fs.closeSync(fd);
            resolve({ code: -1, log, spawnError: error.message });
        });

        child.on('close', (code) => {
            fs.closeSync(fd);
            resolve({ code, log });
        });
    });
}

function tail(file, lines = 4) {
    try {
        const text = fs.readFileSync(file, 'utf8').trim();
        if (!text) return '';
        return text.split(/\r?\n/).filter(Boolean).slice(-lines).join(' | ').slice(0, 400);
    } catch {
        return '';
    }
}

async function runRepoScript() {
    const script = detectScript();
    if (!script.available) return { ok: false, error: script.reason };

    const { code, log, spawnError } = await run(script.bash, [script.script.replace(/\\/g, '/')]);
    if (spawnError) return { ok: false, error: `could not run bash: ${spawnError}` };
    if (code !== 0) return { ok: false, error: `scripts/generate-thumbs.sh exited ${code}${tail(log) ? ` — ${tail(log)}` : ''}` };
    return { ok: true, log };
}

/* ==========================================================================
   Paths
   ========================================================================== */

/** "images/conscious0.png" → "images/thumbs/conscious0.webp" (mirrors js/main.js). */
function thumbRelFor(imageRel) {
    const normalised = String(imageRel || '').replace(/\\/g, '/');
    const slash = normalised.lastIndexOf('/');
    const dir = slash === -1 ? '' : normalised.slice(0, slash);
    const file = slash === -1 ? normalised : normalised.slice(slash + 1);
    const dot = file.lastIndexOf('.');
    const stem = dot === -1 ? file : file.slice(0, dot);
    return `${dir}/thumbs/${stem}.webp`;
}

function absFromRel(rel) {
    const normalised = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
    const resolved = path.resolve(ROOT, normalised);
    if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) {
        throw new Error(`path escapes the repo: ${rel}`);
    }
    return resolved;
}

/** A thumbnail is stale when it is missing or older than its original. */
function isStale(srcAbs, outAbs) {
    try {
        if (!fs.existsSync(outAbs)) return true;
        return fs.statSync(outAbs).mtimeMs < fs.statSync(srcAbs).mtimeMs;
    } catch {
        return true;
    }
}

/* ==========================================================================
   Generation
   ========================================================================== */

/**
 * Generate one thumbnail.
 *
 * @param {boolean} [options.useScript=true] let the repo script try first
 * @returns {Promise<{ok: boolean, backend: string, out: string, bytes: number,
 *                    ms: number, skipped?: boolean, error?: string}>}
 */
async function generate(srcAbs, outAbs, options = {}) {
    const width = options.width || DEFAULT_WIDTH;
    const quality = options.quality || DEFAULT_QUALITY;
    const started = Date.now();

    if (!options.force && !isStale(srcAbs, outAbs)) {
        return { ok: true, skipped: true, backend: 'none', out: outAbs, bytes: fs.statSync(outAbs).size, ms: 0 };
    }

    const problems = [];

    if (options.useScript !== false && detectScript().available) {
        const result = await runRepoScript();
        if (result.ok && !isStale(srcAbs, outAbs)) {
            return { ok: true, backend: 'script', out: outAbs, bytes: fs.statSync(outAbs).size, ms: Date.now() - started };
        }
        problems.push(result.error || 'the script left that thumbnail stale');
    }

    const engine = detectEngine();
    if (!engine) {
        problems.push('no single-file encoder on PATH (install ImageMagick, ffmpeg or cwebp)');
        return { ok: false, backend: 'none', out: outAbs, bytes: 0, ms: Date.now() - started, error: problems.join(' · ') };
    }

    fs.mkdirSync(path.dirname(outAbs), { recursive: true });
    let command;
    let args;

    if (engine.id === 'magick') {
        command = binary(['magick']);
        // 1600x> = shrink to fit width 1600, never enlarge.
        args = [srcAbs, '-auto-orient', '-resize', `${width}x>`, '-quality', String(quality), '-define', 'webp:method=6', outAbs];
    } else if (engine.id === 'ffmpeg') {
        command = binary(['ffmpeg']);
        args = [
            '-nostdin', '-y', '-loglevel', 'error',
            '-i', srcAbs,
            '-frames:v', '1',
            '-vf', `scale='min(${width},iw)':-2:flags=lanczos`,
            '-c:v', 'libwebp', '-quality', String(quality), '-compression_level', '6',
            outAbs,
        ];
    } else {
        command = binary(['cwebp']);
        args = ['-quiet', '-q', String(quality), '-m', '6', '-resize', String(width), '0', srcAbs, '-o', outAbs];
    }

    const { code, log, spawnError } = await run(command, args);
    const ok = !spawnError && code === 0 && fs.existsSync(outAbs) && fs.statSync(outAbs).size > 0;

    if (!ok) problems.push(spawnError || `${engine.label} exited ${code}${tail(log) ? ` — ${tail(log)}` : ''}`);

    return {
        ok,
        backend: ok ? engine.id : 'none',
        out: outAbs,
        bytes: ok ? fs.statSync(outAbs).size : 0,
        ms: Date.now() - started,
        error: ok ? undefined : problems.join(' · '),
    };
}

/**
 * Generate a batch, one at a time, reporting as it goes. The repo script gets
 * one shot at the whole folder first — that is its natural shape — and anything
 * it could not fix falls through to the single-file engine.
 *
 * @param {Array<{image: string}|string>} entries repo-relative image paths
 */
async function generateMany(entries, options = {}) {
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
    const report = { total: entries.length, done: 0, generated: 0, skipped: 0, failed: 0, results: [], failures: [], engine: null };

    const items = entries.map((entry) => {
        const rel = typeof entry === 'string' ? entry : entry.image;
        const srcAbs = absFromRel(rel);
        const outAbs = absFromRel(thumbRelFor(rel));
        return { rel, srcAbs, outAbs, staleBefore: options.force || isStale(srcAbs, outAbs) };
    });

    const wantsWork = items.some((item) => item.staleBefore);
    const script = detectScript();
    let scriptRan = false;

    if (wantsWork && options.useScript !== false && script.available) {
        const result = await runRepoScript();
        scriptRan = result.ok;
        if (!result.ok) report.failures.push({ image: '(scripts/generate-thumbs.sh)', error: result.error });
    }

    for (const item of items) {
        let result;
        const freshNow = !options.force && !isStale(item.srcAbs, item.outAbs);

        if (scriptRan && item.staleBefore && freshNow) {
            // The script did this one; no need to open it again.
            result = { ok: true, backend: 'script', out: item.outAbs, bytes: fs.statSync(item.outAbs).size, ms: 0 };
        } else {
            try {
                result = await generate(item.srcAbs, item.outAbs, { ...options, useScript: false });
            } catch (error) {
                result = { ok: false, backend: 'none', out: item.outAbs, bytes: 0, ms: 0, error: error.message };
            }
        }

        report.done += 1;
        if (result.ok && result.skipped) report.skipped += 1;
        else if (result.ok) report.generated += 1;
        else {
            report.failed += 1;
            report.failures.push({ image: item.rel, error: result.error });
        }

        report.results.push({ image: item.rel, ...result });
        onProgress(report, item.rel);
    }

    report.engine = describe().primary ? describe().primary.label : null;
    return report;
}

module.exports = {
    ROOT,
    IMAGES_DIR,
    THUMBS_DIR,
    REPO_SCRIPT,
    DEFAULT_WIDTH,
    DEFAULT_QUALITY,
    describe,
    detectScript,
    detectEngine,
    generate,
    generateMany,
    isStale,
    thumbRelFor,
    absFromRel,
    runRepoScript,
};
