/** tools/shoot.js (dev only)
 * Screenshots a URL and prints its console output, via CDP.
 * node tools/shoot.js <url> <out.png> [w] [h] [flags]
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

function findChrome() {
    for (const p of CHROME_CANDIDATES) if (fs.existsSync(p)) return p;
    throw new Error('No Chrome/Edge binary found');
}

function getJson(url) {
    return new Promise((resolve, reject) => {
        http.get(url, (res) => {
            let body = '';
            res.on('data', (c) => (body += c));
            res.on('end', () => {
                try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
            });
        }).on('error', reject);
    });
}

async function waitForDevtools(port, timeoutMs = 20000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            return await getJson(`http://127.0.0.1:${port}/json/version`);
        } catch {
            await new Promise((r) => setTimeout(r, 250));
        }
    }
    throw new Error('DevTools endpoint never came up');
}

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

async function main() {
    const args = process.argv.slice(2);
    const positional = args.filter((a) => !a.startsWith('--'));
    const flags = args.filter((a) => a.startsWith('--'));

    const url = positional[0] || 'http://127.0.0.1:8899/';
    const out = positional[1] || 'shot.png';
    const width = parseInt(positional[2] || '1440', 10);
    const height = parseInt(positional[3] || '900', 10);
    const fullPage = flags.includes('--full');
    const evalFlag = flags.find((f) => f.startsWith('--eval='));
    const evalExpr = evalFlag ? evalFlag.slice('--eval='.length) : null;
    const settleMs = parseInt((flags.find((f) => f.startsWith('--settle=')) || '--settle=1400').split('=')[1], 10);

    const port = 9222 + Math.floor(Math.random() * 800);
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'shoot-'));

    const chrome = spawn(findChrome(), [
        '--headless=new',
        `--remote-debugging-port=${port}`,
        `--user-data-dir=${profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-gpu',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        `--window-size=${width},${height}`,
        'about:blank',
    ], { stdio: 'ignore' });

    const logs = [];
    let ws;

    try {
        await waitForDevtools(port);

        const target = await getJson(`http://127.0.0.1:${port}/json/new?about:blank`).catch(async () => {
            const list = await getJson(`http://127.0.0.1:${port}/json/list`);
            return list.find((t) => t.type === 'page');
        });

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
                return;
            }

            if (msg.method === 'Runtime.consoleAPICalled') {
                const text = (msg.params.args || [])
                    .map((a) => a.value ?? a.description ?? a.type)
                    .join(' ');
                logs.push(`[${msg.params.type}] ${text}`);
            }

            if (msg.method === 'Runtime.exceptionThrown') {
                const d = msg.params.exceptionDetails;
                logs.push(`[EXCEPTION] ${d.text} ${d.exception ? d.exception.description : ''}`);
            }

            if (msg.method === 'Log.entryAdded') {
                const e = msg.params.entry;
                if (e.level === 'error' || e.level === 'warning') {
                    logs.push(`[${e.level}] ${e.text} ${e.url || ''}`);
                }
            }
        });

        function send(method, params) {
            return new Promise((resolve, reject) => {
                const msgId = ++id;
                pending.set(msgId, { resolve, reject });
                ws.send(JSON.stringify({ id: msgId, method, params: params || {} }));
            });
        }

        await send('Runtime.enable');
        await send('Log.enable');
        await send('Page.enable');
        await send('Emulation.setDeviceMetricsOverride', {
            width, height, deviceScaleFactor: 1, mobile: false,
        });

        // --theme must be seeded before navigation: js/theme.js re-applies the
        // stored preference on load and overwrites a later attribute.
        const themeFlag = flags.find((f) => f.startsWith('--theme='));
        if (themeFlag) {
            const theme = themeFlag.split('=')[1];
            if (!['light', 'dark'].includes(theme)) {
                throw new Error(`--theme must be light or dark, got "${theme}"`);
            }
            await send('Page.addScriptToEvaluateOnNewDocument', {
                // documentElement can be null on the first pass; guard it.
                source: `try { localStorage.setItem('sumyin-theme-preference', ${JSON.stringify(theme)}); } catch (e) {}
                         try { document.documentElement.setAttribute('data-theme', ${JSON.stringify(theme)}); } catch (e) {}`,
            });
        }

        await send('Page.navigate', { url });
        await new Promise((resolve) => {
            const onLoad = (event) => {
                const msg = JSON.parse(event.data);
                if (msg.method === 'Page.loadEventFired') {
                    ws.removeEventListener('message', onLoad);
                    resolve();
                }
            };
            ws.addEventListener('message', onLoad);
        });

        await sleep(settleMs);

        // scroll-behavior: smooth makes scripted scrolls animate; the screenshot can
        // fire mid-flight. Disable it after the page settles.
        await send('Runtime.evaluate', {
            expression: "document.documentElement.style.scrollBehavior = 'auto';",
        });

        const hoverFlag = flags.find((f) => f.startsWith('--hover='));
        if (hoverFlag) {
            const [hx, hy] = hoverFlag.split('=')[1].split(',').map(Number);
            await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hx, y: hy, buttons: 0 });
            await sleep(1200);
        }

        const clickFlag = flags.find((f) => f.startsWith('--click='));
        if (clickFlag) {
            const [cx, cy] = clickFlag.split('=')[1].split(',').map(Number);
            for (const type of ['mousePressed', 'mouseReleased']) {
                await send('Input.dispatchMouseEvent', {
                    type, x: cx, y: cy, button: 'left', clickCount: 1, buttons: 1,
                });
            }
            await sleep(900);
        }

        if (evalExpr) {
            const res = await send('Runtime.evaluate', {
                expression: evalExpr,
                returnByValue: true,
                awaitPromise: true,
            });
            logs.push('[eval] ' + JSON.stringify(res.result && res.result.value));
        }

        let clip;
        if (fullPage) {
            const metrics = await send('Page.getLayoutMetrics');
            const size = metrics.cssContentSize || metrics.contentSize;
            clip = { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 };
            await send('Emulation.setDeviceMetricsOverride', {
                width: Math.ceil(size.width),
                height: Math.ceil(size.height),
                deviceScaleFactor: 1,
                mobile: false,
            });
            await sleep(500);
        }

        const shot = await send('Page.captureScreenshot', {
            format: 'png',
            captureBeyondViewport: !!fullPage,
            ...(clip ? { clip } : {}),
        });

        fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
        console.log(`wrote ${out}`);
        console.log('--- console ---');
        console.log(logs.length ? logs.join('\n') : '(clean)');
    } finally {
        if (ws) try { ws.close(); } catch {}
        chrome.kill();
        await sleep(300);
        try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
    }
}

main().catch((err) => {
    console.error('shoot failed:', err.message);
    process.exit(1);
});
