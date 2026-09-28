/**
 * tools/why.js — dev only
 * ---------------------------------------------------------------------------
 * Asks Chrome which CSS rules actually apply to an element and which one wins.
 * Uses the CDP CSS domain, i.e. the same resolver the DevTools Styles pane
 * shows, instead of guessing at specificity from the source order.
 *
 *   node tools/why.js <url> "<selector>" [--theme=light|dark] [property]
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
    const [url, selector, ...rest] = process.argv.slice(2);
    if (!url || !selector) {
        console.error('usage: node tools/why.js <url> "<selector>" [--theme=dark] [property]');
        process.exit(1);
    }
    const themeFlag = rest.find((a) => a.startsWith('--theme='));
    const property = rest.find((a) => !a.startsWith('--')) || null;
    const theme = themeFlag ? themeFlag.split('=')[1] : null;

    const port = 9222 + Math.floor(Math.random() * 800);
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'why-'));
    const chrome = spawn(findChrome(), [
        '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
        '--no-first-run', '--no-default-browser-check', '--disable-gpu', 'about:blank',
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
        let loaded = null;
        ws.addEventListener('message', (event) => {
            const msg = JSON.parse(event.data);
            if (msg.id && pending.has(msg.id)) {
                const { resolve, reject } = pending.get(msg.id);
                pending.delete(msg.id);
                if (msg.error) reject(new Error(JSON.stringify(msg.error)));
                else resolve(msg.result);
                return;
            }
            if (msg.method === 'Page.loadEventFired' && loaded) loaded();
        });

        const send = (method, params) => new Promise((resolve, reject) => {
            const msgId = ++id;
            pending.set(msgId, { resolve, reject });
            ws.send(JSON.stringify({ id: msgId, method, params: params || {} }));
        });

        await send('Runtime.enable');
        await send('DOM.enable');
        await send('CSS.enable');
        await send('Page.enable');

        if (theme) {
            await send('Page.addScriptToEvaluateOnNewDocument', {
                source: `try { localStorage.setItem('sumyin-theme-preference', ${JSON.stringify(theme)}); } catch (e) {}
                         try { document.documentElement.setAttribute('data-theme', ${JSON.stringify(theme)}); } catch (e) {}`,
            });
        }

        const loadPromise = new Promise((resolve) => { loaded = resolve; });
        await send('Page.navigate', { url });
        await loadPromise;
        await sleep(2000);

        const doc = await send('DOM.getDocument', { depth: -1 });
        const found = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector });
        if (!found.nodeId) throw new Error(`selector matched nothing: ${selector}`);

        // --hover forces :hover through the CSS domain. Real mouse events are
        // unreliable for *measuring* a hover style: the transition is still
        // running when you read, so you get an interpolated value rather than
        // the style the rule actually produces.
        if (rest.includes('--hover')) {
            await send('CSS.forcePseudoState', {
                nodeId: found.nodeId,
                forcedPseudoClasses: ['hover'],
            });
            await sleep(250);
        }

        const matched = await send('CSS.getMatchedStylesForNode', { nodeId: found.nodeId, includeInherited: true });
        const computed = await send('CSS.getComputedStyleForNode', { nodeId: found.nodeId });

        if (property) {
            const entry = computed.computedStyle.find((p) => p.name === property);
            console.log(`computed ${property}: ${entry ? entry.value : '(not set)'}`);
            console.log('');
        }

        console.log(`matched rules for ${selector}  (${matched.matchedCSSRules.length})`);
        for (const m of matched.matchedCSSRules) {
            const rule = m.rule;
            const origin = rule.origin || 'regular';
            const media = (rule.media || []).map((x) => x.text).join(' ');
            // Print every declared property, so a rule that sets padding via a
            // shorthand or a longhand we did not ask about is still visible.
            const props = rule.style.cssProperties
                .filter((p) => p.name && p.value && p.name !== 'box-sizing')
                .map((p) => `${p.name}: ${p.value}${p.important ? ' !important' : ''}`);

            const where = rule.styleSheetId !== undefined ? `sheet#${rule.styleSheetId}` : '';
            console.log(`  ${rule.selectorList.text}   [${origin} ${where}${media ? ' @' + media : ''}]`);
            if (props.length) console.log(`      ${props.join('; ')}`);
        }

        if (matched.inherited.length) {
            console.log('\ninherited:');
            for (const inh of matched.inherited) {
                for (const m of inh.matchedCSSRules) {
                    const props = m.rule.style.cssProperties
                        .filter((p) => p.name === property)
                        .map((p) => `${p.name}: ${p.value}`);
                    if (props.length) {
                        console.log(`  ${inh.inlineStyle ? 'inline' : ''} ${m.rule.selectorList.text}  ${props.join('; ')}`);
                    }
                }
            }
        }
    } finally {
        if (ws) try { ws.close(); } catch {}
        chrome.kill();
        await sleep(300);
        try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
    }
}

main().catch((err) => { console.error('why failed:', err.message); process.exit(1); });
