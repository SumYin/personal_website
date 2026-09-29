/**
 * tools/art-studio/studio.js — the studio's behaviour (dev only)
 * ---------------------------------------------------------------------------
 * Three screens over one idea:
 *
 *   Add      drop images, name them, fill the gallery fields, publish in a batch
 *   Library  everything already in data/projects.json: edit, reorder, rename, delete
 *   Health   what the store says vs what is on disk: orphans, missing files,
 *            missing and stale thumbnails, and the backups folder
 *
 * The server owns every write; this file never rewrites data/projects.json
 * itself. Form state lives in the DOM, so a re-render is always a truth pass
 * from state. `syncDom()` is the one exception: it pushes state back into the
 * inputs without touching whichever input has focus, so typing never jumps.
 */

(function () {
    'use strict';

    const API = '/__studio/api';
    const SETTINGS_KEY = 'art-studio-settings';
    const CATEGORY_SUGGESTIONS = ['cgi', 'space', 'genga', 'drawings'];
    const IMAGE_EXT = /\.(png|jpe?g|jfif|webp|gif|bmp|tiff?|avif)$/i;

    const $ = (selector, root) => (root || document).querySelector(selector);
    const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));

    /* ======================================================================
       State
       ====================================================================== */

    const state = {
        tab: 'add',
        queue: [],
        queueSeq: 0,
        projects: [],
        health: null,
        backend: null,
        script: null,
        engine: null,
        backups: [],
        categories: [],
        selection: new Set(),
        library: { search: '', category: 'all', dirty: false, loadedCount: null },
        settings: {
            category: 'cgi',
            behance: '',
            sameProject: false,
            touchSitemap: true,
        },
    };

    function saveSettings() {
        try {
            window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
        } catch { /* private mode; defaults are fine */ }
    }

    function loadSettings() {
        try {
            const stored = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || '{}');
            Object.assign(state.settings, stored);
        } catch { /* keep defaults */ }
    }

    /* ======================================================================
       Small helpers
       ====================================================================== */

    function esc(value) {
        return String(value === undefined || value === null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function slugify(value) {
        return String(value || '')
            .toLowerCase()
            .normalize('NFKD')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'project';
    }

    /** Mirror of server.js titleFromFilename, so the preview matches what lands. */
    function titleFromFilename(filename) {
        let stem = String(filename || '').replace(/\.[^.]+$/, '');
        stem = stem.replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim();
        stem = stem.replace(/\s*\(\d+\)\s*$/, '');
        stem = stem.replace(/\s+\d+$/, '');
        stem = stem.replace(/(?<=[a-z]{2})\d{1,2}$/i, '');
        stem = stem.replace(/\s+/g, ' ').trim() || 'Untitled';
        return stem.split(' ')
            .map((word) => (word.length > 1 ? word[0].toUpperCase() + word.slice(1) : word.toUpperCase()))
            .join(' ');
    }

    function extOf(filename) {
        const match = /\.[a-z0-9]+$/i.exec(String(filename || ''));
        return (match ? match[0] : '.png').toLowerCase();
    }

    /** conscious-0, conscious-1 … the convention already in data/projects.json. */
    function nextId(title, taken) {
        const slug = slugify(title);
        const pattern = new RegExp(`^${slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d+)$`);
        let max = -1;
        for (const id of taken) {
            const match = pattern.exec(String(id));
            if (match) max = Math.max(max, Number(match[1]));
        }
        let candidate = `${slug}-${max + 1}`;
        let bump = max + 1;
        while (taken.has(candidate)) {
            bump += 1;
            candidate = `${slug}-${bump}`;
        }
        return candidate;
    }

    function takenIds(exceptKey) {
        const taken = new Set(state.projects.map((project) => project.id));
        for (const item of state.queue) {
            if (item.key !== exceptKey) taken.add(item.meta.id);
        }
        return taken;
    }

    function humanBytes(bytes) {
        if (!bytes) return '0 B';
        const units = ['B', 'KB', 'MB', 'GB'];
        const power = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
        return `${(bytes / 1024 ** power).toFixed(power === 0 ? 0 : 1)} ${units[power]}`;
    }

    function b64(text) {
        const bytes = new TextEncoder().encode(text);
        let binary = '';
        bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
        return window.btoa(binary);
    }

    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    function toast(title, message, kind) {
        const node = document.createElement('div');
        node.className = `studio-toast${kind ? ` is-${kind}` : ''}`;
        node.innerHTML = `<strong>${esc(title)}</strong>${message ? esc(message) : ''}`;
        $('#toasts').appendChild(node);
        setTimeout(() => node.remove(), kind === 'bad' ? 12000 : 7000);
    }

    /* ======================================================================
       API
       ====================================================================== */

    async function parse(response) {
        let payload = {};
        try {
            payload = await response.json();
        } catch {
            throw new Error(`The server returned ${response.status} with no JSON.`);
        }
        if (!response.ok || payload.ok === false) {
            const error = new Error(payload.error || `Request failed (${response.status}).`);
            error.code = payload.code || null;
            error.status = response.status;
            error.payload = payload;
            throw error;
        }
        return payload;
    }

    const apiGet = (route) => window.fetch(`${API}/${route}`).then(parse);

    const apiPost = (route, body) => window.fetch(`${API}/${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Art-Studio': '1' },
        body: JSON.stringify(body || {}),
    }).then(parse);

    const apiUpload = (file, meta) => window.fetch(`${API}/upload`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/octet-stream',
            'X-Art-Studio': '1',
            'X-Art-Meta': b64(JSON.stringify(meta)),
        },
        body: file,
    }).then(parse);

    /* ======================================================================
       Status bar
       ====================================================================== */

    function showStatus(text, ratio) {
        $('#statusBar').hidden = false;
        $('#statusText').textContent = text;
        $('#statusFill').style.width = ratio === undefined ? '0%' : `${Math.round(ratio * 100)}%`;
    }

    function hideStatus() {
        $('#statusBar').hidden = true;
    }

    /* ======================================================================
       Add — the queue
       ====================================================================== */

    function readDimensions(url) {
        return new Promise((resolve) => {
            const image = new Image();
            image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
            image.onerror = () => resolve({ width: null, height: null });
            image.src = url;
        });
    }

    async function addFiles(fileList) {
        const files = Array.from(fileList || []);
        const skipped = [];

        for (const file of files) {
            if (!/^image\//.test(file.type) && !IMAGE_EXT.test(file.name)) {
                skipped.push(file.name);
                continue;
            }

            const url = URL.createObjectURL(file);
            const size = await readDimensions(url);
            const title = titleFromFilename(file.name);
            const id = nextId(title, takenIds());

            state.queue.push({
                key: `q${(state.queueSeq += 1)}`,
                file,
                url,
                width: size.width,
                height: size.height,
                bytes: file.size,
                status: 'ready',
                error: null,
                result: null,
                overwrite: false,
                allowMissingThumb: false,
                idTouched: false,
                fileTouched: false,
                altTouched: false,
                meta: {
                    id,
                    title,
                    category: state.settings.category,
                    alt: title,
                    behance: state.settings.behance,
                    filename: `${id}${extOf(file.name)}`,
                },
            });
        }

        if (skipped.length) toast('Skipped', `${skipped.join(', ')} — not an image.`, 'warn');
        if (state.settings.sameProject && state.queue.length > 1) applySameProject();
        renderQueue();
    }

    function queueItem(key) {
        return state.queue.find((item) => item.key === key) || null;
    }

    /** When "same project" is on the first card is the leader: title, category
     *  and Behance link are shared, but every file keeps its own id and name. */
    function applySameProject() {
        const leader = state.queue[0];
        if (!leader) return;

        const taken = new Set(state.projects.map((project) => project.id));
        state.queue.forEach((item, index) => {
            item.meta.title = leader.meta.title;
            item.meta.category = leader.meta.category;
            item.meta.behance = leader.meta.behance;
            item.idTouched = false;
            item.fileTouched = false;

            const id = nextId(leader.meta.title, taken);
            taken.add(id);
            item.meta.id = id;
            item.meta.filename = `${id}${extOf(item.file.name)}`;
            if (!item.altTouched) {
                item.meta.alt = index === 0 ? leader.meta.alt : `${leader.meta.alt} ${index + 1}`;
            }
        });
    }

    function refreshDerived(item) {
        const taken = takenIds(item.key);
        if (!item.idTouched) {
            item.meta.id = nextId(item.meta.title, taken);
        }
        if (!item.fileTouched) {
            item.meta.filename = `${item.meta.id}${extOf(item.file.name)}`;
        }
    }

    function statusPill(item) {
        switch (item.status) {
            case 'saving': return '<span class="studio-pill">thumbnailing…</span>';
            case 'done': return '<span class="studio-pill is-ok">published</span>';
            case 'conflict': return '<span class="studio-pill is-warn">file exists</span>';
            case 'thumberror': return '<span class="studio-pill is-warn">no thumbnail</span>';
            case 'error': return '<span class="studio-pill is-bad">failed</span>';
            default: return '<span class="studio-pill">ready</span>';
        }
    }

    function cardHtml(item) {
        const thumb = item.result
            ? `<img src="${encodeURI('/' + item.result.thumb.rel)}?v=${Date.now()}" alt="">`
            : `<img src="${item.url}" alt="">`;

        const actions = [];

        if (item.status === 'conflict') {
            actions.push('<button class="neo-btn neo-btn-primary" data-action="overwrite">Overwrite existing file</button>');
            actions.push('<button class="neo-btn neo-btn-secondary" data-action="rename">Pick another name</button>');
        }
        if (item.status === 'thumberror') {
            actions.push('<button class="neo-btn neo-btn-primary" data-action="force-thumb">Publish without a thumbnail</button>');
        }
        if (item.status === 'error' || item.status === 'thumberror' || item.status === 'conflict') {
            actions.push('<button class="neo-btn neo-btn-secondary" data-action="retry">Retry</button>');
        }
        if (item.status === 'done') {
            actions.push(`<a class="neo-btn neo-btn-secondary" href="/art/" target="_blank" rel="noopener">View in gallery</a>`);
            actions.push(`<a class="neo-btn neo-btn-secondary" href="/images/${encodeURIComponent(item.meta.filename)}" target="_blank" rel="noopener">Open full size</a>`);
        }
        actions.push('<button class="neo-btn neo-btn-secondary" data-action="remove">Remove</button>');

        return `
            <article class="studio-card${item.status === 'done' ? ' is-done' : ''}${item.status === 'error' || item.status === 'thumberror' ? ' is-error' : ''}" data-key="${item.key}">
                <div>
                    <div class="studio-card__preview">${thumb}</div>
                    <div class="studio-card__meta">
                        <span title="${esc(item.file.name)}">${esc(item.file.name)}</span>
                        <span>${item.width ? `${item.width} × ${item.height}` : 'size unknown'} · ${humanBytes(item.bytes)}</span>
                        <span>→ images/${esc(item.meta.filename)}</span>
                    </div>
                </div>
                <div>
                    <div class="studio-card__head">
                        <span class="studio-card__file">${esc(item.meta.id)}</span>
                        ${statusPill(item)}
                    </div>
                    <div class="studio-card__fields">
                        <div class="studio-field">
                            <label class="studio-label" for="${item.key}-title">Title</label>
                            <input class="studio-input" id="${item.key}-title" data-field="title" value="${esc(item.meta.title)}">
                        </div>
                        <div class="studio-field">
                            <label class="studio-label" for="${item.key}-category">Category</label>
                            <input class="studio-input" id="${item.key}-category" data-field="category" list="categoryOptions" value="${esc(item.meta.category)}">
                        </div>
                        <div class="studio-field">
                            <label class="studio-label" for="${item.key}-filename">File name in images/</label>
                            <input class="studio-input studio-input--mono" id="${item.key}-filename" data-field="filename" value="${esc(item.meta.filename)}">
                        </div>
                        <div class="studio-field">
                            <label class="studio-label" for="${item.key}-id">Gallery id</label>
                            <input class="studio-input studio-input--mono" id="${item.key}-id" data-field="id" value="${esc(item.meta.id)}">
                        </div>
                        <div class="studio-field">
                            <label class="studio-label" for="${item.key}-alt">Alt text</label>
                            <input class="studio-input" id="${item.key}-alt" data-field="alt" value="${esc(item.meta.alt)}">
                        </div>
                        <div class="studio-field">
                            <label class="studio-label" for="${item.key}-behance">Behance link (optional)</label>
                            <input class="studio-input studio-input--mono" id="${item.key}-behance" data-field="behance" value="${esc(item.meta.behance)}" placeholder="https://www.behance.net/gallery/…">
                        </div>
                    </div>
                    ${item.error ? `<p class="studio-card__error">${esc(item.error)}</p>` : ''}
                    <div class="studio-card__actions">${actions.join('')}</div>
                </div>
            </article>
        `;
    }

    function renderQueue() {
        const queue = $('#queue');
        const ready = state.queue.filter((item) => item.status !== 'done');

        queue.innerHTML = state.queue.map(cardHtml).join('');
        $('#queueEmpty').hidden = state.queue.length > 0;
        $('#batchBar').hidden = state.queue.length === 0;

        const counter = $('[data-batch-count]');
        if (counter) counter.textContent = String(ready.length);
        $('#publishBtn').disabled = ready.length === 0;
        $('#publishBtn').textContent = ready.length > 1 ? `Publish ${ready.length}` : 'Publish';
        $('#sameProject').checked = state.settings.sameProject;
        $('#touchSitemap').checked = state.settings.touchSitemap;
    }

    /** Push state back into inputs without disturbing the one being typed in. */
    function syncDom() {
        const active = document.activeElement;
        for (const item of state.queue) {
            const card = $(`[data-key="${item.key}"]`);
            if (!card) continue;
            for (const input of $$('[data-field]', card)) {
                if (input === active) continue;
                const value = item.meta[input.dataset.field];
                if (input.value !== value) input.value = value;
            }
        }
    }

    function validateQueue() {
        const problems = [];
        const seenIds = new Set();
        const seenFiles = new Set();

        for (const item of state.queue) {
            if (item.status === 'done') continue;
            const { id, title, filename } = item.meta;

            if (!title.trim()) problems.push(`${item.file.name}: needs a title.`);
            if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) problems.push(`${item.file.name}: the id "${id}" must be lowercase letters, numbers and dashes.`);
            if (!/^[a-zA-Z0-9][a-zA-Z0-9._ -]*\.[a-z0-9]+$/.test(filename)) problems.push(`${item.file.name}: the file name "${filename}" is not allowed.`);
            if (seenIds.has(id)) problems.push(`${item.file.name}: the id "${id}" is used twice in this batch.`);
            if (seenFiles.has(filename.toLowerCase())) problems.push(`${item.file.name}: the file name "${filename}" is used twice in this batch.`);
            seenIds.add(id);
            seenFiles.add(filename.toLowerCase());
        }

        return problems;
    }

    async function publish() {
        const problems = validateQueue();
        if (problems.length) {
            toast('Fix these first', problems.slice(0, 3).join(' '), 'bad');
            return;
        }

        const pending = state.queue.filter((item) => item.status !== 'done');
        if (!pending.length) return;

        $('#publishBtn').disabled = true;
        let published = 0;
        let warned = 0;
        const notes = [];

        for (let index = 0; index < pending.length; index += 1) {
            const item = pending[index];
            item.status = 'saving';
            item.error = null;
            renderQueue();
            showStatus(`Publishing ${index + 1} of ${pending.length} · ${item.meta.filename}`, index / pending.length);

            try {
                const response = await apiUpload(item.file, {
                    ...item.meta,
                    overwrite: item.overwrite,
                    allowMissingThumb: item.allowMissingThumb,
                    touchSitemap: state.settings.touchSitemap,
                });
                item.status = 'done';
                item.result = response;
                // The server is the authority on the final id and file name.
                item.meta.id = response.entry.id;
                item.meta.filename = String(response.entry.image).replace(/^images\//, '');
                item.meta.category = response.entry.category;
                item.meta.behance = response.entry.behance || '';
                published += 1;
                if (response.warnings && response.warnings.length) notes.push(...response.warnings);
                if (response.thumb && response.thumb.warning) {
                    warned += 1;
                    item.error = `Published, but the thumbnail failed: ${response.thumb.warning}`;
                }
            } catch (error) {
                if (error.code === 'EXISTS') {
                    item.status = 'conflict';
                    item.error = error.message;
                } else if (error.code === 'THUMB_FAILED') {
                    item.status = 'thumberror';
                    item.error = error.message;
                } else {
                    item.status = 'error';
                    item.error = error.message;
                }
            }
        }

        showStatus('Refreshing the library…', 1);
        await refresh();
        hideStatus();
        renderQueue();

        if (published) {
            const first = pending.find((item) => item.status === 'done');
            if (first) {
                state.settings.category = first.meta.category || state.settings.category;
                state.settings.behance = first.meta.behance || '';
                saveSettings();
            }
            toast('Published', `${published} image${published === 1 ? '' : 's'} added to the gallery and thumbnailed.`);
        }
        if (warned) toast('Thumbnail trouble', `${warned} image(s) published without a fine thumbnail — see Health.`, 'warn');
        if (notes.length) toast('Heads up', notes.join(' '), 'warn');
        const failed = pending.filter((item) => item.status === 'error' || item.status === 'conflict' || item.status === 'thumberror').length;
        if (failed) toast('Some did not publish', `${failed} of ${pending.length} need attention.`, 'bad');
    }

    /* ======================================================================
       Library
       ====================================================================== */

    function healthById() {
        const map = new Map();
        if (state.health) {
            for (const entry of state.health.entries) map.set(entry.id, entry);
        }
        return map;
    }

    function visibleProjects() {
        const search = state.library.search.trim().toLowerCase();
        return state.projects.filter((project) => {
            if (state.library.category !== 'all' && (project.category || '') !== state.library.category) return false;
            if (!search) return true;
            return [project.title, project.id, project.image, project.alt, project.category, project.behance]
                .some((value) => String(value || '').toLowerCase().includes(search));
        });
    }

    function libraryRowHtml(project, index, list) {
        const health = healthById().get(project.id);
        const thumb = health ? health.thumbRel : `${String(project.image || '').replace(/\.[^.]+$/, '')}.webp`;
        const stamp = Date.now();
        const filename = String(project.image || '').replace(/^images\//, '');

        return `
            <div class="studio-row studio-row--library" data-id="${esc(project.id)}">
                <input type="checkbox" class="studio-pick" ${state.selection.has(project.id) ? 'checked' : ''} aria-label="Select ${esc(project.title)}">
                <img class="studio-row__thumb" src="/${esc(thumb)}?v=${stamp}" alt=""
                     onerror="this.onerror=null;this.src='/${esc(project.image)}?v=${stamp}';">
                <span class="studio-row__cell studio-row__cell--mono" title="${esc(project.id)}">${esc(project.id)}</span>
                <input class="studio-input" data-field="title" value="${esc(project.title)}">
                <input class="studio-input" data-field="category" list="categoryOptions" value="${esc(project.category || '')}">
                <input class="studio-input" data-field="alt" value="${esc(project.alt || '')}">
                <input class="studio-input studio-input--mono" data-field="behance" value="${esc(project.behance || '')}" placeholder="—">
                <span class="studio-row__cell studio-row__cell--mono">
                    <input class="studio-input studio-input--mono" data-field="filename" value="${esc(filename)}" title="Renaming moves the file on disk and rebuilds its thumbnail.">
                </span>
                <span class="studio-row__actions">
                    <button class="neo-btn neo-btn-secondary" data-action="rename" title="Rename the file on disk">rename</button>
                    <button class="neo-btn neo-btn-secondary" data-action="thumb" title="Rebuild this thumbnail">⟳</button>
                    <button class="neo-btn neo-btn-secondary" data-action="up" ${index === 0 ? 'disabled' : ''} title="Move up">↑</button>
                    <button class="neo-btn neo-btn-secondary" data-action="down" ${index === list.length - 1 ? 'disabled' : ''} title="Move down">↓</button>
                    <button class="neo-btn neo-btn-secondary" data-action="delete" title="Remove this entry">✕</button>
                </span>
            </div>
        `;
    }

    function renderLibrary() {
        const list = visibleProjects();
        const table = $('#libraryTable');

        const head = `
            <div class="studio-row studio-row--library studio-row--head">
                <input type="checkbox" id="selectAll" aria-label="Select all">
                <span></span>
                <span>id</span>
                <span>title</span>
                <span>category</span>
                <span>alt</span>
                <span>behance</span>
                <span>file</span>
                <span style="text-align:right">actions</span>
            </div>
        `;

        if (!state.projects.length) {
            table.innerHTML = '<p class="studio-empty" style="padding:1rem">The gallery is empty. Publish something from the Add tab.</p>';
        } else if (!list.length) {
            table.innerHTML = '<p class="studio-empty" style="padding:1rem">Nothing matches that search.</p>';
        } else {
            table.innerHTML = head + list.map((project, index) => libraryRowHtml(project, index, list)).join('');
        }

        const selectAll = $('#selectAll');
        if (selectAll) {
            selectAll.checked = state.selection.size > 0 && state.selection.size === list.length;
            selectAll.indeterminate = state.selection.size > 0 && state.selection.size < list.length;
        }

        $('#saveLibraryBtn').disabled = !state.library.dirty;
        $('#saveLibraryBtn').textContent = state.library.dirty ? 'Save changes *' : 'Save changes';
        $('#librarySelectionNote').textContent = state.selection.size ? `${state.selection.size} selected` : '';
        $('[data-count="library"]').textContent = String(state.projects.length);

        renderCategoryOptions();
    }

    function markLibraryDirty() {
        state.library.dirty = true;
        $('#saveLibraryBtn').disabled = false;
        $('#saveLibraryBtn').textContent = 'Save changes *';
    }

    async function saveLibrary() {
        try {
            showStatus('Saving data/projects.json…');
            const response = await apiPost('projects', {
                projects: state.projects,
                // The server refuses a write that would truncate the gallery
                // because this page fell behind the file on disk.
                expected: state.library.loadedCount,
            });
            state.library.dirty = false;
            toast('Saved', `${response.projects} entries written${response.backup ? ` · backup ${response.backup}` : ''}.`);
            if (response.warnings && response.warnings.length) {
                toast('Heads up', response.warnings.join(' '), 'warn');
            }
            await refresh();
        } catch (error) {
            if (error.code === 'STALE') {
                toast('Not saved — the gallery moved on', `${error.message} Your edits are still on screen; copy anything you need, then reload.`, 'bad');
            } else {
                toast('Not saved', error.message, 'bad');
            }
        } finally {
            hideStatus();
        }
    }

    function reorder(id, direction) {
        const visible = visibleProjects();
        const from = visible.findIndex((project) => project.id === id);
        const to = from + direction;
        if (from === -1 || to < 0 || to >= visible.length) return;

        const a = state.projects.findIndex((project) => project.id === visible[from].id);
        const b = state.projects.findIndex((project) => project.id === visible[to].id);
        const [moved] = state.projects.splice(a, 1);
        state.projects.splice(b, 0, moved);

        markLibraryDirty();
        renderLibrary();
    }

    async function renameProject(project) {
        const row = $(`.studio-row[data-id="${project.id}"]`);
        const input = row ? $('[data-field="filename"]', row) : null;
        const filename = input ? input.value.trim() : '';
        if (!filename) return;

        const apply = async (overwrite) => apiPost('rename', { id: project.id, filename, overwrite });

        try {
            showStatus(`Renaming to ${filename}…`);
            let response;
            try {
                response = await apply(false);
            } catch (error) {
                if (error.code !== 'EXISTS') throw error;
                if (!window.confirm(`${error.message}\n\nReplace the existing file? This deletes it.`)) return;
                response = await apply(true);
            }

            if (!response.changed) {
                toast('Unchanged', 'That is already the file name.');
            } else if (response.thumb && response.thumb.warning) {
                toast('Renamed with a warning', `images/${filename} — thumbnail: ${response.thumb.warning}`, 'warn');
            } else {
                toast('Renamed', `images/${filename}`);
            }
            await refresh();
        } catch (error) {
            toast('Rename failed', error.message, 'bad');
        } finally {
            hideStatus();
        }
    }

    async function deleteSelected(withFiles) {
        const ids = Array.from(state.selection);
        if (!ids.length) return;
        const label = withFiles
            ? `Delete ${ids.length} entr${ids.length === 1 ? 'y' : 'ies'} AND their image files? This cannot be undone from here.`
            : `Remove ${ids.length} entr${ids.length === 1 ? 'y' : 'ies'} from data/projects.json? The image files stay on disk.`;
        if (!window.confirm(label)) return;

        try {
            showStatus('Deleting…');
            const response = await apiPost('delete', { ids, files: withFiles });
            state.selection.clear();
            toast('Deleted', `${response.removed} removed${withFiles ? ' with their files' : ''} · ${response.total} left.`);
            await refresh();
        } catch (error) {
            toast('Delete failed', error.message, 'bad');
        } finally {
            hideStatus();
        }
    }

    async function deleteOne(project) {
        if (!window.confirm(`Remove "${project.title}" from the gallery? The image file stays on disk.`)) return;
        try {
            await apiPost('delete', { ids: [project.id], files: false });
            toast('Removed', `${project.id} is out of data/projects.json.`);
            await refresh();
        } catch (error) {
            toast('Delete failed', error.message, 'bad');
        }
    }

    /* ======================================================================
       Health
       ====================================================================== */

    function issueRow(title, meta, actions) {
        return `
            <div class="studio-row studio-row--issue">
                <span class="studio-row__cell">${title}</span>
                <span class="studio-row__cell studio-row__cell--mono">${meta}</span>
                <span class="studio-row__actions">${actions}</span>
            </div>
        `;
    }

    function renderHealth() {
        const health = state.health;
        const cards = $('#healthCards');
        const issues = $('#healthIssues');
        if (!health) return;

        const backend = state.backend;
        const totals = health.totals;
        const problems = health.missing.length + health.thumbsMissing.length + health.thumbsStale.length + health.orphans.length;

        const stat = (label, value, bad) => `
            <div class="studio-card-stat${bad ? ' is-bad' : ''}">
                <div class="studio-card-stat__value">${esc(value)}</div>
                <div class="studio-card-stat__label">${esc(label)}</div>
            </div>
        `;

        cards.innerHTML = [
            stat('Gallery entries', totals.projects),
            stat('Images on disk', totals.images),
            stat('Thumbnails', totals.thumbs),
            stat('Orphan images', health.orphans.length, health.orphans.length > 0),
            stat('Missing thumbnails', health.thumbsMissing.length, health.thumbsMissing.length > 0),
            stat('Stale thumbnails', health.thumbsStale.length, health.thumbsStale.length > 0),
            stat('Broken entries', health.missing.length, health.missing.length > 0),
            stat('Originals', humanBytes(totals.sourceBytes)),
            stat('Thumbnails size', humanBytes(totals.thumbBytes)),
            stat('Engine', backend ? backend.label : 'none', !backend),
        ].join('');

        $('[data-count="health"]').textContent = String(problems);

        const sections = [];

        const script = state.script || { available: false, reason: 'not reported by the server' };

        const engineNote = backend
            ? (backend.id === 'script'
                ? `<code>${esc(backend.label)}</code> is run over <code>images/</code> by ${esc(backend.detail)} · thumbnails are 1600px WebP at quality 82, never upscaled.`
                : `${esc(backend.label)} · thumbnails are 1600px WebP at quality 82, never upscaled.${backend.note ? ` ${esc(backend.note)}` : ''}`
                  + (script.available
                        ? ' <code>scripts/generate-thumbs.sh</code> does the folder-wide pass.'
                        : ` <code>scripts/generate-thumbs.sh</code> cannot run here (${esc(script.reason)}), so each file is converted on its own.`))
            : 'No thumbnails can be built. <code>scripts/generate-thumbs.sh</code> needs macOS sips and cwebp; otherwise install ImageMagick, ffmpeg or cwebp.';

        sections.push(`
            <h2 class="studio-section-title">Engine</h2>
            <p class="studio-note">${engineNote}</p>
            <div class="studio-row studio-row--issue" style="margin-top:0.5rem">
                <span class="studio-row__cell">Thumbnails</span>
                <span class="studio-row__cell studio-row__cell--mono">${health.thumbsMissing.length + health.thumbsStale.length} need building</span>
                <span class="studio-row__actions">
                    <button class="neo-btn neo-btn-primary" data-health="build-missing">Build missing</button>
                    <button class="neo-btn neo-btn-secondary" data-health="build-all">Rebuild all…</button>
                </span>
            </div>
        `);

        if (health.missing.length) {
            sections.push(`<h2 class="studio-section-title">Broken entries — the image is gone (${health.missing.length})</h2>`);
            sections.push('<div class="studio-table">' + health.missing.map((entry) => issueRow(
                `${esc(entry.title)} <span class="studio-row__cell--mono">${esc(entry.id)}</span>`,
                esc(entry.image),
                `<button class="neo-btn neo-btn-secondary" data-health="drop-missing" data-id="${esc(entry.id)}">Remove entry</button>`
            )).join('') + '</div>');
        }

        if (health.thumbsMissing.length || health.thumbsStale.length) {
            const list = [...health.thumbsMissing, ...health.thumbsStale];
            sections.push(`<h2 class="studio-section-title">Thumbnails to build (${list.length})</h2>`);
            sections.push('<div class="studio-table">' + list.map((entry) => issueRow(
                esc(entry.title),
                `${esc(entry.image)} → ${entry.thumbExists ? 'stale' : 'missing'}`,
                `<button class="neo-btn neo-btn-secondary" data-health="build-one" data-id="${esc(entry.id)}">Build</button>`
            )).join('') + '</div>');
        }

        if (health.orphans.length) {
            sections.push(`<h2 class="studio-section-title">On disk but not in the gallery (${health.orphans.length})</h2>`);
            sections.push(`
                <div class="studio-toolbar">
                    <span class="studio-toolbar__note">Adopting builds the thumbnail and adds a gallery entry, using the file name as the title.</span>
                    <span class="studio-toolbar__spacer"></span>
                    <select class="studio-input" id="adoptCategory">${categoryOptionsHtml(state.settings.category)}</select>
                    <button class="neo-btn neo-btn-primary" data-health="adopt-all">Adopt all</button>
                </div>
            `);
            sections.push('<div class="studio-table">' + health.orphans.map((orphan) => issueRow(
                esc(orphan.file),
                `${humanBytes(orphan.bytes)} · ${orphan.thumbExists ? (orphan.thumbStale ? 'stale thumbnail' : 'thumbnail ok') : 'no thumbnail'}`,
                `<button class="neo-btn neo-btn-secondary" data-health="adopt-one" data-file="${esc(orphan.file)}">Adopt</button>`
            )).join('') + '</div>');
        }

        if (health.unreferencedThumbs.length) {
            sections.push(`<h2 class="studio-section-title">Thumbnails with no original (${health.unreferencedThumbs.length})</h2>`);
            sections.push(`<p class="studio-note">${health.unreferencedThumbs.map(esc).join(', ')} — leftovers in images/thumbs/. Nothing reads them, nothing breaks; delete them by hand if you want the folder tidy.</p>`);
        }

        sections.push(`
            <h2 class="studio-section-title">Site</h2>
            <div class="studio-row studio-row--issue">
                <span class="studio-row__cell">sitemap.xml</span>
                <span class="studio-row__cell studio-row__cell--mono">/art/ lastmod</span>
                <span class="studio-row__actions"><button class="neo-btn neo-btn-secondary" data-health="sitemap">Stamp today</button></span>
            </div>
        `);

        sections.push(`<h2 class="studio-section-title">Backups (${state.backups.length})</h2>`);
        if (!state.backups.length) {
            sections.push('<p class="studio-note">No backups yet. Every write to data/projects.json drops one in _studio/backups/ first.</p>');
        } else {
            sections.push('<div class="studio-table">' + state.backups.map((backup) => `
                <div class="studio-row studio-row--backup">
                    <span class="studio-row__cell studio-row__cell--mono">${esc(backup.name)}</span>
                    <span class="studio-row__cell">${backup.count === null ? '—' : `${backup.count} entries`}</span>
                    <span class="studio-row__cell studio-row__cell--mono">${humanBytes(backup.bytes)}</span>
                    <span class="studio-row__actions"><button class="neo-btn neo-btn-secondary" data-health="restore" data-name="${esc(backup.name)}">Restore</button></span>
                </div>
            `).join('') + '</div>');
        }

        issues.innerHTML = sections.join('');
    }

    function categoryOptionsHtml(selected) {
        return categoryList().map((category) => `<option value="${esc(category)}"${category === selected ? ' selected' : ''}>${esc(category)}</option>`).join('');
    }

    function categoryList() {
        const set = new Set([...CATEGORY_SUGGESTIONS, ...state.categories, ...state.projects.map((p) => p.category).filter(Boolean)]);
        return Array.from(set).sort();
    }

    function renderCategoryOptions() {
        const options = categoryList();
        $('#categoryOptions').innerHTML = options.map((category) => `<option value="${esc(category)}"></option>`).join('');

        const libraryFilter = $('#libraryCategory');
        const current = state.library.category;
        libraryFilter.innerHTML = `<option value="all">All categories</option>${options.map((category) => `<option value="${esc(category)}">${esc(category)}</option>`).join('')}`;
        libraryFilter.value = options.includes(current) || current === 'all' ? current : 'all';

        $('#bulkCategory').innerHTML = `<option value="">Set category…</option>${options.map((category) => `<option value="${esc(category)}">${esc(category)}</option>`).join('')}`;
    }

    /* ======================================================================
       Jobs
       ====================================================================== */

    async function runThumbJob(body, label) {
        try {
            const response = await apiPost('thumbnails', body);
            if (!response.job) {
                toast('Nothing to do', response.message || 'Every thumbnail is already up to date.');
                await refresh();
                return;
            }

            showStatus(`${label} · starting…`, 0);

            for (;;) {
                const { job } = await apiGet(`jobs/${response.job.id}`);
                const progress = job.progress;
                const ratio = progress && progress.total ? progress.done / progress.total : 0;

                showStatus(`${label} · ${progress ? `${progress.done}/${progress.total}` : 'working'}`, ratio);

                if (job.state === 'done') {
                    const report = job.report || { generated: 0, skipped: 0, failed: 0, failures: [] };
                    if (report.failed) {
                        toast('Thumbnails', `${report.generated} built · ${report.failed} failed. ${report.failures[0] ? report.failures[0].error : ''}`, 'bad');
                    } else {
                        toast('Thumbnails', `${report.generated} built · ${report.skipped} already fresh.`);
                    }
                    break;
                }

                if (job.state === 'failed') {
                    toast('Thumbnail job failed', job.error, 'bad');
                    break;
                }

                await sleep(500);
            }

            await refresh();
        } catch (error) {
            toast('Thumbnails', error.message, 'bad');
        } finally {
            hideStatus();
        }
    }

    /* ======================================================================
       Refresh + render
       ====================================================================== */

    async function refresh() {
        const data = await apiGet('state');
        state.projects = data.projects || [];
        state.health = data.health || null;
        state.backend = data.backend || null;
        state.script = data.script || { available: false, reason: 'not reported by the server' };
        state.engine = data.engine || null;
        state.backups = data.backups || [];
        state.categories = data.categories || [];
        // What the server had when this page last agreed with it.
        state.library.loadedCount = state.projects.length;

        for (const id of Array.from(state.selection)) {
            if (!state.projects.some((project) => project.id === id)) state.selection.delete(id);
        }

        const badge = $('#backendBadge');
        badge.textContent = state.backend ? `thumbnails: ${state.backend.label}` : 'thumbnails: none';
        badge.classList.toggle('is-bad', !state.backend);
        $('#rootPath').textContent = data.root;

        renderCategoryOptions();
        renderLibrary();
        renderHealth();
        renderQueue();
    }

    /* ======================================================================
       Events
       ====================================================================== */

    function bindEvents() {
        const dropzone = $('#dropzone');
        const fileInput = $('#fileInput');

        dropzone.addEventListener('click', () => fileInput.click());
        dropzone.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                fileInput.click();
            }
        });
        fileInput.addEventListener('change', () => {
            addFiles(fileInput.files);
            fileInput.value = '';
        });

        ['dragenter', 'dragover'].forEach((type) => {
            dropzone.addEventListener(type, (event) => {
                event.preventDefault();
                dropzone.classList.add('is-over');
            });
        });
        ['dragleave', 'drop'].forEach((type) => {
            dropzone.addEventListener(type, (event) => {
                event.preventDefault();
                if (type === 'dragleave' && dropzone.contains(event.relatedTarget)) return;
                dropzone.classList.remove('is-over');
            });
        });
        dropzone.addEventListener('drop', (event) => {
            event.preventDefault();
            if (event.dataTransfer && event.dataTransfer.files) addFiles(event.dataTransfer.files);
        });

        // The window itself should not navigate away from a missed drop.
        window.addEventListener('dragover', (event) => event.preventDefault());
        window.addEventListener('drop', (event) => event.preventDefault());

        // ---- tabs ----
        for (const tab of $$('.studio-tab')) {
            tab.addEventListener('click', () => {
                state.tab = tab.dataset.tab;
                $$('.studio-tab').forEach((other) => other.classList.toggle('is-active', other === tab));
                $$('.studio-panel').forEach((panel) => panel.classList.toggle('is-active', panel.dataset.panel === state.tab));
            });
        }

        // ---- queue ----
        $('#queue').addEventListener('input', (event) => {
            const card = event.target.closest('[data-key]');
            const field = event.target.dataset.field;
            if (!card || !field) return;

            const item = queueItem(card.dataset.key);
            if (!item) return;

            item.meta[field] = event.target.value;
            if (field === 'id') item.idTouched = true;
            if (field === 'filename') item.fileTouched = true;
            if (field === 'alt') item.altTouched = true;
            // Alt text follows the title until it is written by hand.
            if (field === 'title' && !item.altTouched) item.meta.alt = event.target.value;

            if (state.settings.sameProject && item === state.queue[0]) {
                applySameProject();
            } else {
                refreshDerived(item);
            }

            if (item.error) {
                item.error = null;
                if (item.status === 'error' || item.status === 'conflict' || item.status === 'thumberror') item.status = 'ready';
            }

            syncDom();
        });

        $('#queue').addEventListener('change', (event) => {
            const card = event.target.closest('[data-key]');
            if (!card) return;
            const item = queueItem(card.dataset.key);
            if (!item) return;

            if (event.target.dataset.field === 'category') {
                state.settings.category = event.target.value;
                saveSettings();
            }
            if (state.settings.sameProject && event.target.dataset.field) applySameProject();
        });

        $('#queue').addEventListener('click', async (event) => {
            const button = event.target.closest('[data-action]');
            if (!button) return;

            const card = button.closest('[data-key]');
            const item = queueItem(card.dataset.key);
            if (!item) return;

            switch (button.dataset.action) {
                case 'remove':
                    URL.revokeObjectURL(item.url);
                    state.queue = state.queue.filter((other) => other !== item);
                    renderQueue();
                    break;
                case 'overwrite':
                    item.overwrite = true;
                    item.status = 'ready';
                    await publish();
                    break;
                case 'force-thumb':
                    item.allowMissingThumb = true;
                    item.status = 'ready';
                    await publish();
                    break;
                case 'rename': {
                    const input = $(`[data-field="filename"]`, card);
                    input.focus();
                    input.select();
                    break;
                }
                case 'retry':
                    item.overwrite = false;
                    item.allowMissingThumb = false;
                    item.status = 'ready';
                    item.error = null;
                    renderQueue();
                    break;
                default:
                    break;
            }
        });

        $('#sameProject').addEventListener('change', (event) => {
            state.settings.sameProject = event.target.checked;
            saveSettings();
            if (state.settings.sameProject) applySameProject();
            renderQueue();
        });

        $('#touchSitemap').addEventListener('change', (event) => {
            state.settings.touchSitemap = event.target.checked;
            saveSettings();
        });

        $('#clearQueue').addEventListener('click', () => {
            state.queue.forEach((item) => URL.revokeObjectURL(item.url));
            state.queue = [];
            renderQueue();
        });

        $('#publishBtn').addEventListener('click', publish);

        // ---- library ----
        $('#librarySearch').addEventListener('input', (event) => {
            state.library.search = event.target.value;
            renderLibrary();
        });

        $('#libraryCategory').addEventListener('change', (event) => {
            state.library.category = event.target.value;
            renderLibrary();
        });

        $('#libraryTable').addEventListener('input', (event) => {
            const row = event.target.closest('[data-id]');
            const field = event.target.dataset.field;
            if (!row || !field || field === 'filename') return;

            const project = state.projects.find((candidate) => candidate.id === row.dataset.id);
            if (!project) return;

            project[field] = event.target.value;
            markLibraryDirty();
        });

        $('#libraryTable').addEventListener('change', (event) => {
            if (!event.target.classList.contains('studio-pick')) return;
            const row = event.target.closest('[data-id]');
            if (event.target.checked) state.selection.add(row.dataset.id);
            else state.selection.delete(row.dataset.id);
            renderLibrary();
        });

        $('#libraryTable').addEventListener('click', async (event) => {
            if (event.target.id === 'selectAll') {
                const list = visibleProjects();
                if (event.target.checked) list.forEach((project) => state.selection.add(project.id));
                else state.selection.clear();
                renderLibrary();
                return;
            }

            const button = event.target.closest('[data-action]');
            if (!button) return;

            const row = button.closest('[data-id]');
            const project = state.projects.find((candidate) => candidate.id === row.dataset.id);
            if (!project) return;

            switch (button.dataset.action) {
                case 'rename': await renameProject(project); break;
                case 'thumb': await runThumbJob({ ids: [project.id], force: true }, `Thumbnail ${project.id}`); break;
                case 'up': reorder(project.id, -1); break;
                case 'down': reorder(project.id, 1); break;
                case 'delete': await deleteOne(project); break;
                default: break;
            }
        });

        $('#libraryTable').addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' || event.target.dataset.field !== 'filename') return;
            const row = event.target.closest('[data-id]');
            const project = state.projects.find((candidate) => candidate.id === row.dataset.id);
            if (project) renameProject(project);
        });

        $('#saveLibraryBtn').addEventListener('click', saveLibrary);
        $('#bulkDeleteBtn').addEventListener('click', () => deleteSelected(false));
        $('#bulkDeleteFilesBtn').addEventListener('click', () => deleteSelected(true));

        $('#bulkCategory').addEventListener('change', (event) => {
            const category = event.target.value;
            if (!category || !state.selection.size) return;
            for (const project of state.projects) {
                if (state.selection.has(project.id)) project.category = category;
            }
            event.target.value = '';
            markLibraryDirty();
            renderLibrary();
        });

        // ---- health ----
        $('#healthIssues').addEventListener('click', async (event) => {
            const button = event.target.closest('[data-health]');
            if (!button) return;
            const action = button.dataset.health;

            if (action === 'build-missing') await runThumbJob({}, 'Building missing thumbnails');
            if (action === 'build-all') {
                if (window.confirm(`Rebuild all ${state.health.totals.projects} thumbnails from their originals?`)) {
                    await runThumbJob({ force: true }, 'Rebuilding every thumbnail');
                }
            }
            if (action === 'build-one') await runThumbJob({ ids: [button.dataset.id], force: true }, `Thumbnail ${button.dataset.id}`);
            if (action === 'drop-missing') {
                if (window.confirm('Remove that entry from data/projects.json?')) {
                    await apiPost('delete', { ids: [button.dataset.id] });
                    await refresh();
                }
            }
            if (action === 'adopt-one') await adopt([button.dataset.file]);
            if (action === 'adopt-all') await adopt(state.health.orphans.map((orphan) => orphan.file));
            if (action === 'restore') {
                if (window.confirm(`Restore ${button.dataset.name}? The current data/projects.json is backed up first.`)) {
                    try {
                        const response = await apiPost('restore', { name: button.dataset.name });
                        toast('Restored', `${response.total} entries.`);
                        await refresh();
                    } catch (error) {
                        toast('Restore failed', error.message, 'bad');
                    }
                }
            }
            if (action === 'sitemap') {
                const response = await apiPost('sitemap');
                toast('sitemap.xml', response.updated ? `lastmod set to ${response.lastmod}.` : 'Already up to date.');
            }
        });

        $('#revealBtn').addEventListener('click', async () => {
            const response = await apiPost('reveal');
            if (!response.ok) toast('Could not open the folder', response.error, 'warn');
        });

        // ---- shortcuts ----
        document.addEventListener('keydown', (event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === 's') {
                event.preventDefault();
                if (state.tab === 'library' && state.library.dirty) saveLibrary();
            }
        });
    }

    async function adopt(files) {
        if (!files.length) return;
        const category = $('#adoptCategory') ? $('#adoptCategory').value : state.settings.category;

        try {
            showStatus(`Adopting ${files.length} file(s)…`);
            const response = await apiPost('adopt', { files, category });
            const skipped = response.skipped.length ? ` · ${response.skipped.length} skipped` : '';
            toast('Adopted', `${response.added.length} added to the gallery${skipped}.`);
            await refresh();
        } catch (error) {
            toast('Adopt failed', error.message, 'bad');
        } finally {
            hideStatus();
        }
    }

    /* ======================================================================
       Go
       ====================================================================== */

    async function init() {
        loadSettings();
        state.settings.sameProject = Boolean(state.settings.sameProject);
        bindEvents();

        try {
            await refresh();
        } catch (error) {
            toast('Cannot reach the studio server', error.message, 'bad');
            return;
        }

        if (!state.backend) {
            toast('No thumbnail engine', 'scripts/generate-thumbs.sh needs macOS sips + cwebp; otherwise install ImageMagick, ffmpeg or cwebp, then reload.', 'bad');
        }
    }

    document.addEventListener('DOMContentLoaded', init);
})();
