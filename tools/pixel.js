/**
 * tools/pixel.js — dev only
 * ---------------------------------------------------------------------------
 * Reads the exact colour of pixels out of a PNG without pulling in a decoder
 * library: Chrome is already on the machine (tools/shoot.js uses it), so this
 * just decodes the file in a throwaway canvas and prints the sample.
 *
 *   node tools/pixel.js <shot.png> <x,y> [<x,y> ...]
 */

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const CHROME_CANDIDATES = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];

const findChrome = () => {
    for (const p of CHROME_CANDIDATES) if (fs.existsSync(p)) return p;
    throw new Error('No Chrome/Edge binary found');
};

const getJson = (url) => new Promise((resolve, reject) => {
    http.get(url, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
    }).on('error', reject);
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
    const [file, ...coordArgs] = process.argv.slice(2);
    if (!file || !coordArgs.length) {
        console.error('usage: node tools/pixel.js <shot.png> <x,y> [<x,y> ...]');
        process.exit(1);
    }

    const coords = coordArgs.map((c) => c.split(',').map(Number));
    const dataUrl = 'data:image/png;base64,' + fs.readFileSync(file).toString('base64');

    const port = 9222 + Math.floor(Math.random() * 800);
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pixel-'));
    const chrome = spawn(findChrome(), [
        '--headless=new',
        `--remote-debugging-port=${port}`,
        `--user-data-dir=${profile}`,
        '--no-first-run', '--no-default-browser-check', '--disable-gpu',
        'about:blank',
    ], { stdio: 'ignore' });

    let ws;
    try {
        const deadline = Date.now() + 20000;
        while (Date.now() < deadline) {
            try { await getJson(`http://127.0.0.1:${port}/json/version`); break; } catch { await sleep(200); }
        }

        const target = await getJson(`http://127.0.0.1:${port}/json/new?about:blank`)
            .catch(async () => (await getJson(`http://127.0.0.1:${port}/json/list`)).find((t) => t.type === 'page'));

        ws = new WebSocket(target.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
            ws.addEventListener('open', resolve, { once: true });
            ws.addEventListener('error', reject, { once: true });
        });

        let id = 0;
        const pending = new Map();
        ws.addEventListener('message', (event) => {
            const msg = JSON.parse(event.data);
            if (msg.id && pending.has(msg.id)) {
                const { resolve, reject } = pending.get(msg.id);
                pending.delete(msg.id);
                if (msg.error) reject(new Error(JSON.stringify(msg.error)));
                else resolve(msg.result);
            }
        });

        const send = (method, params) => new Promise((resolve, reject) => {
            const msgId = ++id;
            pending.set(msgId, { resolve, reject });
            ws.send(JSON.stringify({ id: msgId, method, params: params || {} }));
        });

        await send('Runtime.enable');

        const expression = `(async () => {
            const img = new Image();
            img.src = ${JSON.stringify(dataUrl)};
            await img.decode();
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext('2d', { colorSpace: 'srgb' });
            ctx.drawImage(img, 0, 0);
            const samples = ${JSON.stringify(coords)}.map(([x, y]) => {
                const d = ctx.getImageData(x, y, 1, 1).data;
                const hex = '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
                return { x, y, hex, rgb: [d[0], d[1], d[2]] };
            });
            return { size: [img.naturalWidth, img.naturalHeight], samples };
        })()`;

        const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        const { size, samples } = res.result.value;
        console.log(`${path.basename(file)}  ${size[0]}x${size[1]}`);
        for (const s of samples) {
            console.log(`  ${String(s.x).padStart(5)},${String(s.y).padEnd(5)} ${s.hex}  rgb(${s.rgb.join(', ')})`);
        }
    } finally {
        if (ws) try { ws.close(); } catch {}
        chrome.kill();
        await sleep(300);
        try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
    }
}

main().catch((err) => { console.error('pixel failed:', err.message); process.exit(1); });
