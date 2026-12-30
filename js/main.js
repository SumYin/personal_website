/**
 * Renders the site from data/projects.json (art gallery) and
 * data/experience.json (timeline and gantt).
 */

document.addEventListener('DOMContentLoaded', function () {

    const isArtPage = document.querySelector('.neo-gallery') !== null;
    const isIndexPage = document.getElementById('timeline-view') !== null;

    // ---- Data loading and rendering ----

    if (isArtPage) {
        loadProjects();
    }

    loadFooterGallery();

    if (isIndexPage) {
        loadExperience();
    }

    // A single observer handles reveals, including cards rendered later.
    initScrollAnimations();
    initCountUps();

    // ---- Projects and art gallery ----

    async function loadProjects() {
        try {
            const response = await fetch('/data/projects.json');
            const data = await response.json();
            renderGallery(data.projects);
        } catch (error) {
            console.error('Failed to load projects:', error);
        }
    }

    function getThumbUrl(imageUrl) {
        // "/images/foo.png" -> "/images/thumbs/foo.webp"
        var lastSlash = imageUrl.lastIndexOf('/');
        var dir = imageUrl.substring(0, lastSlash);
        var filename = imageUrl.substring(lastSlash + 1);
        var dotIndex = filename.lastIndexOf('.');
        var basename = dotIndex >= 0 ? filename.substring(0, dotIndex) : filename;
        return dir + '/thumbs/' + basename + '.webp';
    }

    async function loadFooterGallery() {
        const track = document.querySelector('[data-footer-gallery]');
        if (!track) return;

        try {
            const response = await fetch('/data/projects.json');
            const data = await response.json();
            const projects = data.projects || [];

            track.innerHTML = projects.map((project) => {
                const imageUrl = project.image && project.image.startsWith('/')
                    ? project.image
                    : `/${project.image || ''}`;
                const thumbUrl = getThumbUrl(imageUrl);
                const alt = project.alt || project.title || 'Artwork';

                return `
                    <span class="neo-footer__gallery-slide">
                        <img src="${thumbUrl}" alt="${alt}" loading="lazy">
                    </span>
                `;
            }).join('');

            initFooterGallery(track, projects.length);
        } catch (error) {
            console.error('Failed to load footer gallery:', error);
            initFooterGallery(track, track.children.length);
        }
    }

    function initFooterGallery(track, slideCount) {
        if (slideCount < 2) return;

        let currentIndex = 0;
        let timerId;
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const plate = track.closest('.neo-footer__plate--gallery');

        const showNext = () => {
            currentIndex += 1;
            if (currentIndex >= slideCount) {
                currentIndex = 0;
            }
            track.style.transform = `translateX(-${currentIndex * 100}%)`;
        };

        const stop = () => {
            window.clearInterval(timerId);
        };

        const start = () => {
            if (!reduceMotion) {
                stop();
                timerId = window.setInterval(showNext, 4500);
            }
        };

        if (plate) {
            plate.addEventListener('mouseenter', stop);
            plate.addEventListener('mouseleave', start);
            plate.addEventListener('focusin', stop);
            plate.addEventListener('focusout', start);
        }

        start();
    }

    function renderGallery(projects) {
        const gallery = document.querySelector('.neo-gallery');
        if (!gallery) return;

        gallery.innerHTML = '';

        projects.forEach(project => {
            const item = document.createElement('div');
            item.className = 'neo-gallery-item';
            item.dataset.reveal = 'scale';
            item.dataset.category = (project.category || '').toLowerCase();
            const imageUrl = project.image && project.image.startsWith('/')
                ? project.image
                : `/${project.image || ''}`;
            const thumbUrl = getThumbUrl(imageUrl);

            item.dataset.image = imageUrl;

            if (project.behance) {
                item.dataset.behance = project.behance;
            }

            item.innerHTML = `
                <div class="neo-project-card">
                    <div class="neo-project-image">
                        <img src="${thumbUrl}" alt="${project.alt || project.title}" loading="lazy"
                             onerror="this.onerror=null; this.src='${imageUrl}';">
                        <div class="neo-project-overlay">
                            <span class="neo-project-view">${project.behance ? 'View on Behance' : 'View Image'}</span>
                        </div>
                    </div>
                    <div class="neo-project-info">
                        <h3 class="neo-project-title">${project.title}</h3>
                        <p class="neo-project-category">${(project.category || '').toUpperCase()}</p>
                    </div>
                </div>
            `;

            gallery.appendChild(item);
        });

        initGalleryFeatures();
    }

    function initGalleryFeatures() {
        const gallery = document.querySelector('.neo-gallery');
        const galleryItems = Array.from(document.querySelectorAll('.neo-gallery-item'));
        const sizeClasses = ['', '', '', 'size-large', 'size-tall', 'size-featured'];

        if (!gallery || galleryItems.length === 0) return;

        // Fisher-Yates shuffle
        for (let i = galleryItems.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [galleryItems[i], galleryItems[j]] = [galleryItems[j], galleryItems[i]];
        }

        // Re-append in shuffled order, then deal sizes.
        galleryItems.forEach((item, index) => {
            gallery.appendChild(item);
            if (index === 0) {
                item.classList.add('size-featured');
            } else {
                const randomSize = sizeClasses[Math.floor(Math.random() * sizeClasses.length)];
                if (randomSize) {
                    item.classList.add(randomSize);
                }
            }
        });

        initFilterButtons(galleryItems);

        initGalleryModal(galleryItems);

        initScrollAnimations();
    }

    function updateGalleryCount() {
        const counter = document.querySelector('[data-gallery-count]');
        if (!counter) return;
        const visible = document.querySelectorAll('.neo-gallery-item:not(.hidden)').length;
        counter.textContent = String(visible).padStart(2, '0') + ' items';
    }

    function initFilterButtons(galleryItems) {
        const filterButtons = document.querySelectorAll('.neo-filter-btn');
        if (!filterButtons.length) return;

        filterButtons.forEach(button => {
            button.addEventListener('click', function () {
                filterButtons.forEach(btn => btn.classList.remove('active'));
                this.classList.add('active');

                const filter = (this.getAttribute('data-filter') || '').toLowerCase();

                galleryItems.forEach(item => {
                    const category = (item.getAttribute('data-category') || '').toLowerCase();

                    if (filter === 'all' || category === filter) {
                        item.classList.remove('hidden');
                        item.style.animation = 'neo-fade-in 0.4s ease forwards';
                    } else {
                        item.classList.add('hidden');
                    }
                });

                updateGalleryCount();
            });
        });

        updateGalleryCount();
    }

    function initGalleryModal(galleryItems) {
        const modal = document.getElementById('projectModal');
        const modalClose = document.getElementById('modalClose');
        const modalTitle = document.getElementById('modalTitle');
        const modalMedia = document.getElementById('modalMedia');
        const modalImage = document.getElementById('modalImage');
        const modalSpinner = document.getElementById('modalSpinner');
        const modalCounter = document.getElementById('modalCounter');
        if (!modal) return;

        let lastFocus = null;
        let activeLoadId = 0;
        let activeFullLoader = null;
        const loadedFullUrls = new Set();

        function cancelActiveLoad() {
            activeLoadId += 1;
            if (activeFullLoader) {
                activeFullLoader.onload = null;
                activeFullLoader.onerror = null;
                activeFullLoader.removeAttribute('src');
                activeFullLoader = null;
            }
        }

        function setModalLoading(isLoading) {
            if (modalSpinner) {
                modalSpinner.hidden = !isLoading;
            }
            if (modalMedia) {
                modalMedia.classList.toggle('is-loading', isLoading);
                if (isLoading) {
                    modalMedia.setAttribute('aria-busy', 'true');
                } else {
                    modalMedia.removeAttribute('aria-busy');
                }
            }
        }

        function applyMediaRatio(width, height) {
            if (modalMedia && width > 0 && height > 0) {
                modalMedia.style.setProperty('--neo-modal-ratio', String(width / height));
            }
        }

        function resolveHref(url) {
            try {
                return new URL(url, window.location.href).href;
            } catch {
                return url;
            }
        }

        function finishFullImage(loadId, fullUrl, fullImg) {
            if (loadId !== activeLoadId || !activeFullLoader) return;
            activeFullLoader = null;
            loadedFullUrls.add(fullUrl);
            if (fullImg.naturalWidth > 0 && fullImg.naturalHeight > 0) {
                applyMediaRatio(fullImg.naturalWidth, fullImg.naturalHeight);
            }
            if (modalImage) {
                modalImage.src = fullImg.currentSrc || fullUrl;
                modalImage.style.display = 'block';
            }
            setModalLoading(false);
        }

        function startFullImageDecode(loadId, fullUrl, fullImg) {
            if (typeof fullImg.decode === 'function') {
                fullImg.decode().then(
                    function () { finishFullImage(loadId, fullUrl, fullImg); },
                    function () { finishFullImage(loadId, fullUrl, fullImg); }
                );
            } else {
                finishFullImage(loadId, fullUrl, fullImg);
            }
        }

        function openFor(item) {
            const behanceUrl = item.getAttribute('data-behance');
            if (behanceUrl) {
                window.open(behanceUrl, '_blank', 'noopener');
                return;
            }

            const imageUrl = item.getAttribute('data-image');
            if (!imageUrl) return;

            cancelActiveLoad();
            const loadId = activeLoadId;

            const titleEl = item.querySelector('.neo-project-title');
            const catEl = item.querySelector('.neo-project-category');
            const label = titleEl ? titleEl.textContent : 'Project';
            const category = catEl ? catEl.textContent : '';
            const index = galleryItems.indexOf(item);

            if (modalTitle) {
                modalTitle.textContent = category ? `${label} · ${category}` : label;
            }
            if (modalCounter) {
                modalCounter.textContent =
                    String(index + 1).padStart(2, '0') + ' / ' + String(galleryItems.length).padStart(2, '0');
            }

            const cardImg = item.querySelector('.neo-project-image img');
            const fullUrl = resolveHref(imageUrl);
            const rawPreviewUrl = (cardImg && (cardImg.currentSrc || cardImg.getAttribute('src'))) || getThumbUrl(imageUrl);
            const previewUrl = resolveHref(rawPreviewUrl);
            const hasDistinctPreview = previewUrl !== fullUrl;
            const alreadyLoadedFull = loadedFullUrls.has(fullUrl);
            const hasCardSize = Boolean(cardImg && cardImg.complete && cardImg.naturalWidth > 0 && cardImg.naturalHeight > 0);

            if (modalMedia) {
                modalMedia.style.removeProperty('--neo-modal-ratio');
            }
            if (hasCardSize) {
                applyMediaRatio(cardImg.naturalWidth, cardImg.naturalHeight);
            }

            if (modalImage) {
                modalImage.onload = function () {
                    if (loadId !== activeLoadId) return;
                    if (modalMedia && !modalMedia.style.getPropertyValue('--neo-modal-ratio')) {
                        applyMediaRatio(modalImage.naturalWidth, modalImage.naturalHeight);
                    }
                };
                modalImage.onerror = null;
                modalImage.alt = label;
                modalImage.src = alreadyLoadedFull ? fullUrl : previewUrl;
                modalImage.style.display = 'block';
            }

            const shouldLoadFull = !alreadyLoadedFull && (hasDistinctPreview || !hasCardSize);

            if (shouldLoadFull) {
                setModalLoading(true);
                const fullImg = new Image();
                fullImg.decoding = 'async';
                activeFullLoader = fullImg;

                fullImg.onload = function () {
                    if (loadId !== activeLoadId) return;
                    startFullImageDecode(loadId, fullUrl, fullImg);
                };

                fullImg.onerror = function () {
                    if (loadId !== activeLoadId) return;
                    activeFullLoader = null;
                    setModalLoading(false);
                };

                fullImg.src = fullUrl;
                if (fullImg.complete && fullImg.naturalWidth > 0) {
                    startFullImageDecode(loadId, fullUrl, fullImg);
                }
            } else {
                setModalLoading(false);
            }

            lastFocus = document.activeElement;
            modal.classList.add('active');
            modal.setAttribute('aria-hidden', 'false');
            document.body.style.overflow = 'hidden';
            if (modalClose) modalClose.focus();
        }

        galleryItems.forEach(item => {
            item.addEventListener('click', function () { openFor(item); });
            item.addEventListener('keydown', function (e) {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openFor(item);
                }
            });
        });

        function closeModal() {
            cancelActiveLoad();
            setModalLoading(false);
            modal.classList.remove('active');
            modal.setAttribute('aria-hidden', 'true');
            if (modalImage) {
                modalImage.onload = null;
                modalImage.onerror = null;
                modalImage.removeAttribute('src');
                modalImage.style.display = 'none';
            }
            if (modalMedia) {
                modalMedia.style.removeProperty('--neo-modal-ratio');
            }
            document.body.style.overflow = '';
            if (lastFocus && lastFocus.focus) lastFocus.focus();
        }

        if (modalClose) {
            modalClose.addEventListener('click', closeModal);
        }

        modal.addEventListener('click', function (e) {
            if (e.target === modal) {
                closeModal();
            }
        });

        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') {
                closeModal();
            }
        });
    }

    // ---- Experience: timeline and gantt ----

    // Accent hue per entry, interpolated from start to end across the list.
    const ACCENT_START_HUE = 25;
    const ACCENT_END_HUE = 255;

    function getAccentHue(index, total) {
        const safeTotal = Math.max(total, 1);
        const t = safeTotal === 1 ? 0 : index / (safeTotal - 1);
        return Math.round(ACCENT_START_HUE + (ACCENT_END_HUE - ACCENT_START_HUE) * t);
    }

    // Solid colour for small marks (timeline dots, gantt labels).
    function getMarkerColor(index, total) {
        const hue = getAccentHue(index, total);
        return `hsl(${hue}, 74%, 58%)`;
    }

    // Glass fill and border, so light label text stays readable.
    function getBarStyle(index, total) {
        const hue = getAccentHue(index, total);
        return {
            background: `hsla(${hue}, 86%, 58%, 0.22)`,
            border: `hsla(${hue}, 90%, 64%, 0.55)`
        };
    }

    async function loadExperience() {
        try {
            const response = await fetch('/data/experience.json');
            const data = await response.json();
            renderTimeline(data.experiences);
            renderGantt(data.experiences, data.ganttRange);
            initTimelineFeatures();
        } catch (error) {
            console.error('Failed to load experience:', error);
        }
    }

    function renderTimeline(experiences) {
        const timelineView = document.getElementById('timeline-view');
        if (!timelineView) return;

        timelineView.innerHTML = '';

        experiences.forEach((exp, index) => {
            const item = document.createElement('div');
            item.className = 'neo-timeline-item';
            item.dataset.reveal = 'up';
            item.style.setProperty('--neo-item-color', getMarkerColor(index, experiences.length));

            const markerClass = exp.type === 'education' ? 'neo-timeline-marker neo-timeline-marker-alt' : 'neo-timeline-marker';

            let linksHtml = '';
            if (exp.links && exp.links.length > 0) {
                linksHtml = exp.links.map(link =>
                    `<a href="${link.url}" target="_blank">${link.text}</a>`
                ).join(' ');
            }

            let tagsHtml = '';
            if (exp.tags && exp.tags.length > 0) {
                tagsHtml = `
                    <div class="neo-timeline-tags">
                        ${exp.tags.map(tag => `<span class="neo-tag">${tag}</span>`).join('')}
                    </div>
                `;
            }

            item.innerHTML = `
                <div class="${markerClass}"></div>
                <div class="neo-timeline-content">
                    <span class="neo-timeline-date">${exp.dateDisplay}</span>
                    <h3 class="neo-timeline-title">${exp.title}</h3>
                    <p class="neo-timeline-company">${exp.company}</p>
                    <p class="neo-timeline-description">
                        ${exp.description} ${linksHtml}
                    </p>
                    ${tagsHtml}
                </div>
            `;

            timelineView.appendChild(item);
        });
    }

    function renderGantt(experiences, range) {
        const ganttView = document.getElementById('gantt-view');
        if (!ganttView) return;

        const totalYears = range.end - range.start;
        const today = new Date();
        const todayDecimal = today.getFullYear()
            + (today.getMonth() / 12)
            + ((today.getDate() - 1) / 365);
        const futureStartPercent = ((todayDecimal - range.start) / totalYears) * 100;
        const clampedFutureStart = Math.min(100, Math.max(0, futureStartPercent));
        const todayLabel = today.toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric'
        });

        let yearsHtml = '';
        for (let year = range.start; year <= range.end; year++) {
            yearsHtml += `<span class="neo-gantt-year">${year}</span>`;
        }

        let gridHtml = '';
        for (let i = 0; i <= totalYears; i++) {
            gridHtml += '<div class="neo-gantt-gridline"></div>';
        }

        function intervalsOverlap(aStart, aEnd, bStart, bEnd) {
            return aStart < bEnd && aEnd > bStart;
        }

        function packRows(items) {
            const rows = [];

            items.forEach(item => {
                let targetRow = null;

                for (const row of rows) {
                    const overlaps = row.some(existing =>
                        intervalsOverlap(
                            item.startDecimal,
                            item.endDecimal,
                            existing.startDecimal,
                            existing.endDecimal
                        )
                    );

                    if (!overlaps) {
                        targetRow = row;
                        break;
                    }
                }

                if (!targetRow) {
                    targetRow = [];
                    rows.push(targetRow);
                }

                targetRow.push(item);
            });

            return rows;
        }

        const packedExperiences = experiences.map((exp, index) => {
            const startDecimal = exp.startYear + (exp.startMonth - 1) / 12;
            const endDecimal = exp.endYear + (exp.endMonth - 1) / 12;

            return {
                exp,
                index,
                startDecimal,
                endDecimal,
                leftPercent: ((startDecimal - range.start) / totalYears) * 100,
                widthPercent: ((endDecimal - startDecimal) / totalYears) * 100,
                markerColor: getMarkerColor(index, experiences.length),
                barStyle: getBarStyle(index, experiences.length)
            };
        });

        const rows = packRows(packedExperiences);
        let rowsHtml = '';

        rows.forEach(row => {
            rowsHtml += '<div class="neo-gantt-row" data-reveal="up">';

            row.forEach(({ exp, leftPercent, widthPercent, markerColor, barStyle }) => {
                const barClass = exp.type === 'education' ? 'neo-gantt-bar neo-gantt-bar-alt' : 'neo-gantt-bar';

                let linksHtml = '';
                if (exp.links && exp.links.length > 0) {
                    linksHtml = exp.links.map(link =>
                        `<a href="${link.url}" target="_blank">${link.text}</a>`
                    ).join(' ');
                }

                let tagsHtml = '';
                if (exp.tags && exp.tags.length > 0) {
                    tagsHtml = `
                        <div class="neo-timeline-tags">
                            ${exp.tags.map(tag => `<span class="neo-tag">${tag}</span>`).join('')}
                        </div>
                    `;
                }

                const barStart = leftPercent;
                const barEnd = leftPercent + widthPercent;
                let futureOverlayHtml = '';

                if (widthPercent > 0 && clampedFutureStart < barEnd) {
                    const futureStartInBar = Math.max(0, clampedFutureStart - barStart);
                    const futureWidth = Math.max(0, 100 - (futureStartInBar / widthPercent) * 100);

                    if (futureWidth > 0) {
                        const futureLeft = Math.min(100, (futureStartInBar / widthPercent) * 100) + 0.2;
                        futureOverlayHtml = `
                            <span class="neo-gantt-bar-future" style="left: ${futureLeft}%; width: ${futureWidth}%;"></span>
                        `;
                    }
                }

                rowsHtml += `
                    <div class="neo-gantt-entry" style="--neo-item-color: ${markerColor}; --neo-bar-bg: ${barStyle.background}; --neo-bar-border: ${barStyle.border};">
                        <div class="${barClass}" style="left: ${leftPercent}%; width: ${widthPercent}%;">
                            ${futureOverlayHtml}
                            <span class="neo-gantt-bar-label">${exp.title}</span>
                        </div>
                        <div class="neo-gantt-detail">
                            <h3 class="neo-timeline-title">${exp.title}</h3>
                            <p class="neo-timeline-company">${exp.company} (${exp.dateDisplay})</p>
                            <p class="neo-timeline-description">
                                ${exp.description} ${linksHtml}
                            </p>
                            ${tagsHtml}
                        </div>
                    </div>
                `;
            });

            rowsHtml += '</div>';
        });

        const todayMarkerHtml = (clampedFutureStart > 0 && clampedFutureStart < 100)
            ? `
                <div class="neo-gantt-today" style="left: ${clampedFutureStart}%;">
                    <span class="neo-gantt-today-label">Today · ${todayLabel}</span>
                </div>
            `
            : '';

        ganttView.innerHTML = `
            <div class="neo-gantt-years">${yearsHtml}</div>
            <div class="neo-gantt-grid">${gridHtml}</div>
            ${todayMarkerHtml}
            <div class="neo-gantt-rows">${rowsHtml}</div>
        `;
    }

    function initTimelineFeatures() {
        const toggleButtons = document.querySelectorAll('.neo-toggle-btn');
        const timelineView = document.getElementById('timeline-view');
        const ganttView = document.getElementById('gantt-view');

        function setActiveView(view) {
            toggleButtons.forEach(b => {
                const isActive = b.getAttribute('data-view') === view;
                b.classList.toggle('active', isActive);
            });

            if (view === 'timeline') {
                timelineView.classList.add('active');
                ganttView.classList.remove('active');
            } else {
                ganttView.classList.add('active');
                timelineView.classList.remove('active');
            }
        }

        const prefersTimeline = window.matchMedia('(orientation: portrait)').matches
            || window.innerHeight > window.innerWidth;
        setActiveView(prefersTimeline ? 'timeline' : 'gantt');

        toggleButtons.forEach(btn => {
            btn.addEventListener('click', function () {
                const view = this.getAttribute('data-view');

                setActiveView(view);
            });
        });

        const ganttBars = document.querySelectorAll('.neo-gantt-bar');
        const ganttEntries = document.querySelectorAll('.neo-gantt-entry');
        const supportsHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

        function setEntryOpen(entry, isOpen) {
            entry.classList.toggle('is-open', isOpen);
        }

        function clearPinned(exceptEntry) {
            ganttEntries.forEach(entry => {
                if (entry !== exceptEntry) {
                    entry.classList.remove('is-pinned');
                }
            });
        }

        function closeUnpinned(exceptEntry) {
            ganttEntries.forEach(entry => {
                if (entry !== exceptEntry && !entry.classList.contains('is-pinned')) {
                    setEntryOpen(entry, false);
                }
            });
        }

        ganttEntries.forEach(entry => {
            if (supportsHover) {
                entry.addEventListener('mouseenter', function () {
                    setEntryOpen(entry, true);
                    closeUnpinned(entry);
                });

                entry.addEventListener('mouseleave', function () {
                    if (!entry.classList.contains('is-pinned')) {
                        setEntryOpen(entry, false);
                    }
                });
            }
        });

        ganttBars.forEach(bar => {
            bar.addEventListener('click', function (e) {
                e.stopPropagation();
                const parentEntry = this.closest('.neo-gantt-entry');
                const isPinned = parentEntry.classList.contains('is-pinned');

                if (isPinned) {
                    parentEntry.classList.remove('is-pinned');
                    if (!supportsHover || !parentEntry.matches(':hover')) {
                        setEntryOpen(parentEntry, false);
                    }
                    return;
                }

                clearPinned(parentEntry);
                closeUnpinned(parentEntry);
                parentEntry.classList.add('is-pinned');
                setEntryOpen(parentEntry, true);
            });
        });

        document.addEventListener('click', function (e) {
            if (!e.target.closest('.neo-gantt-entry')) {
                ganttEntries.forEach(entry => {
                    entry.classList.remove('is-pinned');
                    setEntryOpen(entry, false);
                });
            }
        });

        initScrollAnimations();
    }

    // ---- Shared utilities ----

    function initScrollAnimations() {
        const elements = document.querySelectorAll('[data-reveal]:not(.is-visible)');
        if (!elements.length) return;

        const showAll = () => elements.forEach(element => element.classList.add('is-visible'));
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches
            || !('IntersectionObserver' in window)) {
            showAll();
            return;
        }

        if (!initScrollAnimations.observer) {
            initScrollAnimations.observer = new IntersectionObserver((entries, observer) => {
                entries.forEach(entry => {
                    if (!entry.isIntersecting) return;
                    entry.target.classList.add('is-visible');
                    observer.unobserve(entry.target);
                });
            }, {
                rootMargin: '0px 0px -8% 0px',
                threshold: 0.08
            });
        }

        elements.forEach(element => initScrollAnimations.observer.observe(element));
    }

    window.neoInitScrollAnimations = initScrollAnimations;

    function initCountUps() {
        const counters = document.querySelectorAll('[data-count-target]:not([data-count-ready])');
        if (!counters.length) return;

        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const formatValue = (counter, value) => {
            const decimals = Number(counter.dataset.countDecimals || 0);
            const prefix = counter.dataset.countPrefix || '';
            const suffix = counter.dataset.countSuffix || '';
            return `${prefix}${value.toFixed(decimals)}${suffix}`;
        };

        const finish = counter => {
            const target = Number(counter.dataset.countTarget);
            counter.textContent = formatValue(counter, target);
            counter.dataset.countReady = 'true';
        };

        const animate = counter => {
            const target = Number(counter.dataset.countTarget);
            const startedAt = performance.now();
            const duration = 1100;

            const tick = now => {
                const progress = Math.min(1, (now - startedAt) / duration);
                const easedProgress = 1 - Math.pow(1 - progress, 3);
                counter.textContent = formatValue(counter, target * easedProgress);

                if (progress < 1) {
                    window.requestAnimationFrame(tick);
                } else {
                    finish(counter);
                }
            };

            counter.textContent = formatValue(counter, 0);
            window.requestAnimationFrame(tick);
        };

        if (reduceMotion || !('IntersectionObserver' in window)) {
            counters.forEach(finish);
            return;
        }

        const observer = new IntersectionObserver((entries, counterObserver) => {
            entries.forEach(entry => {
                if (!entry.isIntersecting) return;
                animate(entry.target);
                counterObserver.unobserve(entry.target);
            });
        }, { threshold: 0.35 });

        counters.forEach(counter => observer.observe(counter));
    }

    // ---- Smooth scroll for anchor links ----
    document.querySelectorAll('a[href^="#"]').forEach(anchor => {
        anchor.addEventListener('click', function (e) {
            const href = this.getAttribute('href');

            if (href !== '#') {
                e.preventDefault();
                const target = document.querySelector(href);

                if (target) {
                    const navbar = document.querySelector('.neo-navbar');
                    const navHeight = navbar ? navbar.offsetHeight : 0;
                    const targetPosition = target.getBoundingClientRect().top + window.pageYOffset - navHeight;

                    window.scrollTo({
                        top: targetPosition,
                        behavior: 'smooth'
                    });
                }
            }
        });
    });

    // ---- Active nav link on scroll ----
    const sections = Array.from(document.querySelectorAll('section[id]'));
    const navLinks = document.querySelectorAll('.neo-link[href]');

    function updateActiveNav() {
        if (sections.length === 0 || navLinks.length === 0) {
            return;
        }

        const navbar = document.querySelector('.neo-navbar');
        const navHeight = navbar ? navbar.offsetHeight : 0;
        const scrollPosition = window.scrollY + navHeight + 16;
        const pageBottom = window.scrollY + window.innerHeight;
        const docHeight = document.documentElement.scrollHeight;
        let activeSectionId = null;

        sections.forEach(section => {
            const sectionTop = section.offsetTop;
            const sectionBottom = sectionTop + section.offsetHeight;

            if (scrollPosition >= sectionTop && scrollPosition < sectionBottom) {
                activeSectionId = section.id;
            }
        });

        // The last section still activates when it is shorter than the viewport.
        if (pageBottom >= docHeight - 2) {
            activeSectionId = sections[sections.length - 1].id;
        }

        if (!activeSectionId) {
            return;
        }

        navLinks.forEach(link => {
            const href = link.getAttribute('href');
            const isMatch = href === `#${activeSectionId}`
                || href === `index.html#${activeSectionId}`
                || href === `/#${activeSectionId}`;
            link.classList.toggle('neo-link-active', isMatch);
        });
    }

    window.addEventListener('scroll', updateActiveNav);
    window.addEventListener('resize', updateActiveNav);
    updateActiveNav();

    // ---- Close the mobile menu on link click ----
    const navbarCollapse = document.querySelector('.navbar-collapse');
    const navbarToggler = document.querySelector('.navbar-toggler');

    if (navbarCollapse && navbarToggler) {
        navLinks.forEach(link => {
            link.addEventListener('click', () => {
                if (navbarCollapse.classList.contains('show')) {
                    navbarToggler.click();
                }
            });
        });
    }

    // ---- Console easter egg ----
    console.log('%c Hello there!', 'font-size: 24px; font-weight: bold;');
    console.log('%cInterested in the code? Check out the repo!', 'font-size: 14px;');
    console.log('%c github.com/SumYin/personal_website', 'font-size: 12px; color: #6633ff;');

});
