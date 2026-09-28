/**
 * tools/audit-theme-scope.js — dev only
 * ---------------------------------------------------------------------------
 * Reports, for any block of CSS, which custom properties it reads and whether
 * each one is re-declared per theme. A token declared in BOTH theme blocks will
 * change value when the visitor flips the theme; anything the footer reads must
 * not, because the footer is the one surface that stays black either way.
 *
 *   node tools/audit-theme-scope.js "13. FOOTER" "14. UTILITIES"
 */

const fs = require('node:fs');
const path = require('node:path');

const [startMarker, endMarker] = process.argv.slice(2);
if (!startMarker || !endMarker) {
    console.error('usage: node tools/audit-theme-scope.js "<start comment>" "<end comment>"');
    process.exit(1);
}

const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');

const start = css.indexOf(startMarker);
const end = css.indexOf(endMarker);
if (start === -1 || end === -1) {
    console.error('markers not found in css/style.css');
    process.exit(1);
}
const block = css.slice(start, end);

// Theme blocks: dark lives in the first `:root {`, light in the data-theme one.
const lightStart = css.indexOf(':root[data-theme="light"]');
const aliasStart = css.indexOf('1c. Public aliases');
const darkBlock = css.slice(css.indexOf(':root {'), lightStart);
const lightBlock = css.slice(lightStart, aliasStart);

const token = (name) => new RegExp('(^|[\\s;{])' + name + '\\s*:', 'm');
const read = (haystack, name) => token(name).test(haystack);

const refs = [...new Set([...block.matchAll(/var\((--neo-[a-z0-9-]+)\)/g)].map((m) => m[1]))];

const local = refs.filter((v) => v.startsWith('--neo-footer-'));
const global = refs.filter((v) => !v.startsWith('--neo-footer-'));

console.log(`block: ${startMarker.trim()}  ->  ${endMarker.trim()}\n`);

console.log('FOOTER-LOCAL (defined inside the block)');
for (const v of local) console.log(`  ${v}`);

console.log('\nGLOBAL / ALIAS TOKENS READ BY THE BLOCK');
let risky = 0;
for (const v of global) {
    const inDark = read(darkBlock, v);
    const inLight = read(lightBlock, v);
    let verdict;
    if (inDark && inLight) {
        verdict = 'THEME-DEPENDENT — changes when the theme flips';
        risky += 1;
    } else if (inDark || inLight) {
        verdict = 'single theme block';
    } else {
        verdict = 'alias or scale — theme-independent';
    }
    console.log(`  ${v.padEnd(26)} dark:${inDark ? 'y' : 'n'} light:${inLight ? 'y' : 'n'}  ${verdict}`);
}

console.log(`\n${risky} theme-dependent token(s) referenced.`);
if (risky) {
    console.log('If this block must look identical in both themes, pin those values to literals.');
    process.exitCode = 1;
}
