/** tools/sync-footer.js (dev only)
 * Copies art/index.html's footer into index.html.
 * node tools/sync-footer.js [--write]
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = 'art/index.html';
const TARGETS = ['index.html'];
// Matches the footer banner; the '=' underline length is not pinned.
const START_RE = /<!-- =+\s*\n\s*Footer/;
const END = '</footer>';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function extractFooter(html, rel) {
    const match = START_RE.exec(html);
    if (!match) throw new Error(`${rel}: footer comment marker not found`);
    const start = match.index;
    const end = html.indexOf(END, start);
    if (end === -1) throw new Error(`${rel}: </footer> not found after marker`);
    return { block: html.slice(start, end + END.length), start, end: end + END.length };
}

const write = process.argv.includes('--write');
const source = extractFooter(read(SOURCE), SOURCE);
let drifted = 0;

for (const rel of TARGETS) {
    const html = read(rel);
    let current;
    try {
        current = extractFooter(html, rel);
    } catch (err) {
        // No marker yet (or malformed): splice over the raw <footer> block.
        const start = html.indexOf('<footer class="neo-footer"');
        const end = html.indexOf(END, start);
        if (start === -1 || end === -1) throw err;
        current = { block: html.slice(start, end + END.length), start, end: end + END.length };
    }

    if (current.block === source.block) {
        console.log(`ok    ${rel}`);
        continue;
    }

    drifted += 1;
    if (!write) {
        console.log(`DRIFT ${rel}  (${current.block.length} vs ${source.block.length} chars)`);
        continue;
    }

    fs.writeFileSync(
        path.join(ROOT, rel),
        html.slice(0, current.start) + source.block + html.slice(current.end)
    );
    console.log(`wrote ${rel}`);
}

if (!write && drifted) {
    console.log(`\n${drifted} file(s) out of sync — rerun with --write`);
    process.exitCode = 1;
} else if (!write) {
    console.log('\nfooter in sync');
}
