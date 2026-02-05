/**
 * Neobrutalist Personal Website - Main JavaScript
 * ================================================
 * Data-driven architecture: loads content from JSON files
 * - data/projects.json  Art gallery
 * - data/experience.json  Timeline & Gantt views
 */

document.addEventListener('DOMContentLoaded', function() {
    
    // Detect which page we're on
    const isArtPage = document.querySelector('.neo-gallery') !== null;
    const isIndexPage = document.getElementById('timeline-view') !== null;

    // ============================================
    // DATA LOADING & RENDERING
    // ============================================
    
    if (isArtPage) {
        loadProjects();
    }
    
    if (isIndexPage) {
        loadExperience();
    }

    // ============================================
    // PROJECTS / ART GALLERY
    // ============================================
    
    async function loadProjects() {
        try {
            const response = await fetch('/data/projects.json');
            const data = await response.json();
            renderGallery(data.projects);
        } catch (error) {
            console.error('Failed to load projects:', error);
        }
    }

    function renderGallery(projects) {
        const gallery = document.querySelector('.neo-gallery');
        if (!gallery) return;

        // Clear existing content
        gallery.innerHTML = '';

        // Render each project
        projects.forEach(project => {
            const item = document.createElement('div');
            item.className = 'neo-gallery-item';
            item.dataset.category = (project.category || '').toLowerCase();
            const imageUrl = project.image && project.image.startsWith('/')
                ? project.image
                : `/${project.image || ''}`;
            
            if (project.behance) {
                item.dataset.behance = project.behance;
            } else {
                item.dataset.image = imageUrl;
            }

            item.innerHTML = `
                <div class="neo-project-card">
                    <div class="neo-project-image">
                        <img src="${imageUrl}" alt="${project.alt || project.title}">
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

        // After rendering, initialize gallery features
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

        // Re-append in shuffled order and assign random sizes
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

        // Initialize filter buttons
        initFilterButtons(galleryItems);
        
        // Initialize modal for gallery items
        initGalleryModal(galleryItems);
        
        // Initialize scroll animations for gallery
        initScrollAnimations();
    }

    function initFilterButtons(galleryItems) {
        const filterButtons = document.querySelectorAll('.neo-filter-btn');

        filterButtons.forEach(button => {
            button.addEventListener('click', function() {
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
            });
        });
    }

    function initGalleryModal(galleryItems) {
        const modal = document.getElementById('projectModal');
        const modalClose = document.getElementById('modalClose');
        const modalTitle = document.getElementById('modalTitle');
        const modalImage = document.getElementById('modalImage');

        galleryItems.forEach(item => {
            item.addEventListener('click', function() {
                const behanceUrl = this.getAttribute('data-behance');
                const imageUrl = this.getAttribute('data-image');
                const projectTitle = this.querySelector('.neo-project-title').textContent;
                
                if (behanceUrl) {
                    window.open(behanceUrl, '_blank');
                } else if (imageUrl && modal) {
                    modalTitle.textContent = projectTitle;
                    modalImage.src = imageUrl;
                    modalImage.alt = projectTitle;
                    modalImage.style.display = 'block';
                    modal.classList.add('active');
                    document.body.style.overflow = 'hidden';
                }
            });
        });

        // Close modal handlers
        function closeModal() {
            if (modal) {
                modal.classList.remove('active');
                if (modalImage) {
                    modalImage.src = '';
                    modalImage.style.display = 'none';
                }
                document.body.style.overflow = '';
            }
        }

        if (modalClose) {
            modalClose.addEventListener('click', closeModal);
        }

        if (modal) {
            modal.addEventListener('click', function(e) {
                if (e.target === modal) {
                    closeModal();
                }
            });
        }

        document.addEventListener('keydown', function(e) {
            if (e.key === 'Escape') {
                closeModal();
            }
        });
    }

    // ============================================
    // EXPERIENCE / TIMELINE & GANTT
    // ============================================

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

        experiences.forEach(exp => {
            const item = document.createElement('div');
            item.className = 'neo-timeline-item';
            
            const markerClass = exp.type === 'education' ? 'neo-timeline-marker neo-timeline-marker-alt' : 'neo-timeline-marker';
            
            // Build links HTML
            let linksHtml = '';
            if (exp.links && exp.links.length > 0) {
                linksHtml = exp.links.map(link => 
                    `<a href="${link.url}" target="_blank">${link.text}</a>`
                ).join(' ');
            }

            // Build tags HTML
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
        
        // Build year markers
        let yearsHtml = '';
        for (let year = range.start; year <= range.end; year++) {
            yearsHtml += `<span class="neo-gantt-year">${year}</span>`;
        }

        // Build grid lines
        let gridHtml = '';
        for (let i = 0; i <= totalYears; i++) {
            gridHtml += '<div class="neo-gantt-gridline"></div>';
        }

        // Build experience rows
        let rowsHtml = '';
        experiences.forEach(exp => {
            const barClass = exp.type === 'education' ? 'neo-gantt-bar neo-gantt-bar-alt' : 'neo-gantt-bar';
            
            // Calculate position and width
            const startDecimal = exp.startYear + (exp.startMonth - 1) / 12;
            const endDecimal = exp.endYear + (exp.endMonth - 1) / 12;
            const leftPercent = ((startDecimal - range.start) / totalYears) * 100;
            const widthPercent = ((endDecimal - startDecimal) / totalYears) * 100;

            // Build links HTML for gantt detail
            let linksHtml = '';
            if (exp.links && exp.links.length > 0) {
                linksHtml = exp.links.map(link => 
                    `<a href="${link.url}" target="_blank">${link.text}</a>`
                ).join(' ');
            }

            // Build tags HTML
            let tagsHtml = '';
            if (exp.tags && exp.tags.length > 0) {
                tagsHtml = `
                    <div class="neo-timeline-tags">
                        ${exp.tags.map(tag => `<span class="neo-tag">${tag}</span>`).join('')}
                    </div>
                `;
            }

            rowsHtml += `
                <div class="neo-gantt-row">
                    <div class="${barClass}" style="left: ${leftPercent}%; width: ${widthPercent}%;">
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

        ganttView.innerHTML = `
            <div class="neo-gantt-years">${yearsHtml}</div>
            <div class="neo-gantt-grid">${gridHtml}</div>
            <div class="neo-gantt-rows">${rowsHtml}</div>
        `;
    }

    function initTimelineFeatures() {
        // Timeline View Toggle
        const toggleButtons = document.querySelectorAll('.neo-toggle-btn');
        const timelineView = document.getElementById('timeline-view');
        const ganttView = document.getElementById('gantt-view');

        toggleButtons.forEach(btn => {
            btn.addEventListener('click', function() {
                const view = this.getAttribute('data-view');
                
                toggleButtons.forEach(b => b.classList.remove('active'));
                this.classList.add('active');
                
                if (view === 'timeline') {
                    timelineView.classList.add('active');
                    ganttView.classList.remove('active');
                } else {
                    ganttView.classList.add('active');
                    timelineView.classList.remove('active');
                }
            });
        });

        // Gantt bar interactivity
        const ganttBars = document.querySelectorAll('.neo-gantt-bar');
        const ganttRows = document.querySelectorAll('.neo-gantt-row');

        ganttBars.forEach(bar => {
            bar.addEventListener('click', function(e) {
                e.stopPropagation();
                const parentRow = this.closest('.neo-gantt-row');
                
                ganttRows.forEach(row => {
                    if (row !== parentRow) {
                        row.classList.remove('active');
                    }
                });
                
                parentRow.classList.toggle('active');
            });
        });

        document.addEventListener('click', function(e) {
            if (!e.target.closest('.neo-gantt-row')) {
                ganttRows.forEach(row => row.classList.remove('active'));
            }
        });

        // Initialize scroll animations
        initScrollAnimations();
    }

    // ============================================
    // SHARED UTILITIES
    // ============================================

    function initScrollAnimations() {
        const observerOptions = {
            root: null,
            rootMargin: '0px',
            threshold: 0.1
        };

        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('neo-animate');
                    observer.unobserve(entry.target);
                }
            });
        }, observerOptions);

        document.querySelectorAll('.neo-card, .neo-skill-card, .neo-gantt-row, .neo-timeline-item, .neo-project-card').forEach(el => {
            el.style.opacity = '0';
            observer.observe(el);
        });
    }

    // ============================================
    // Smooth Scroll for Anchor Links
    // ============================================
    document.querySelectorAll('a[href^="#"]').forEach(anchor => {
        anchor.addEventListener('click', function(e) {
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

    // ============================================
    // Active Nav Link on Scroll
    // ============================================
    const sections = document.querySelectorAll('section[id]');
    const navLinks = document.querySelectorAll('.neo-link');

    function updateActiveNav() {
        const scrollPosition = window.scrollY + 100;

        sections.forEach(section => {
            const sectionTop = section.offsetTop;
            const sectionHeight = section.offsetHeight;
            const sectionId = section.getAttribute('id');

            if (scrollPosition >= sectionTop && scrollPosition < sectionTop + sectionHeight) {
                navLinks.forEach(link => {
                    link.classList.remove('neo-link-active');
                    if (link.getAttribute('href') === `#${sectionId}` || 
                        link.getAttribute('href') === `index.html#${sectionId}`) {
                        link.classList.add('neo-link-active');
                    }
                });
            }
        });
    }

    window.addEventListener('scroll', updateActiveNav);

    // ============================================
    // Mobile Menu Close on Link Click
    // ============================================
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

    // ============================================
    // Console Easter Egg
    // ============================================
    console.log('%c Hello there!', 'font-size: 24px; font-weight: bold;');
    console.log('%cInterested in the code? Check out the repo!', 'font-size: 14px;');
    console.log('%c github.com/SumYin/personal_website', 'font-size: 12px; color: #22c55e;');

});
