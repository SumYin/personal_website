/**
 * Neobrutalist Personal Website - Main JavaScript
 * ================================================
 * Handles interactions for the portfolio website including:
 * - Gallery filtering
 * - Modal functionality for Behance embeds
 * - Smooth scrolling
 * - Animation triggers
 */

document.addEventListener('DOMContentLoaded', function() {
    
    // ============================================
    // Random Gallery Order & Size Assignment
    // ============================================
    const gallery = document.querySelector('.neo-gallery');
    const galleryItems = Array.from(document.querySelectorAll('.neo-gallery-item'));
    const sizeClasses = ['', '', '', 'size-large', 'size-tall', 'size-featured']; // More empty = more normal sized
    
    // Shuffle gallery items randomly
    if (gallery && galleryItems.length > 0) {
        // Fisher-Yates shuffle
        for (let i = galleryItems.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [galleryItems[i], galleryItems[j]] = [galleryItems[j], galleryItems[i]];
        }
        
        // Re-append in shuffled order and assign random sizes
        galleryItems.forEach((item, index) => {
            gallery.appendChild(item);
            
            // Assign random size, but ensure first item is always featured for visual impact
            if (index === 0) {
                item.classList.add('size-featured');
            } else {
                const randomSize = sizeClasses[Math.floor(Math.random() * sizeClasses.length)];
                if (randomSize) {
                    item.classList.add(randomSize);
                }
            }
        });
    }

    // ============================================
    // Gallery Filter Functionality
    // ============================================
    const filterButtons = document.querySelectorAll('.neo-filter-btn');

    filterButtons.forEach(button => {
        button.addEventListener('click', function() {
            // Remove active class from all buttons
            filterButtons.forEach(btn => btn.classList.remove('active'));
            // Add active class to clicked button
            this.classList.add('active');

            const filter = this.getAttribute('data-filter');

            galleryItems.forEach(item => {
                const category = item.getAttribute('data-category');
                
                if (filter === 'all' || category === filter) {
                    item.classList.remove('hidden');
                    item.style.animation = 'neo-fade-in 0.4s ease forwards';
                } else {
                    item.classList.add('hidden');
                }
            });
        });
    });

    // ============================================
    // Modal Functionality for Images & Behance Links
    // ============================================
    const modal = document.getElementById('projectModal');
    const modalClose = document.getElementById('modalClose');
    const modalTitle = document.getElementById('modalTitle');
    const modalImage = document.getElementById('modalImage');

    // Handle click on gallery items
    galleryItems.forEach(item => {
        item.addEventListener('click', function() {
            const behanceUrl = this.getAttribute('data-behance');
            const imageUrl = this.getAttribute('data-image');
            const projectTitle = this.querySelector('.neo-project-title').textContent;
            
            if (behanceUrl) {
                // Open Behance gallery in new tab
                window.open(behanceUrl, '_blank');
            } else if (imageUrl && modal) {
                // Open image in modal
                modalTitle.textContent = projectTitle;
                modalImage.src = imageUrl;
                modalImage.alt = projectTitle;
                modalImage.style.display = 'block';
                modal.classList.add('active');
                document.body.style.overflow = 'hidden';
            }
        });
    });

    // Close modal functions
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

    // Close modal when clicking outside content
    if (modal) {
        modal.addEventListener('click', function(e) {
            if (e.target === modal) {
                closeModal();
            }
        });
    }

    // Close modal with Escape key
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') {
            closeModal();
        }
    });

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
                    const navHeight = document.querySelector('.neo-navbar').offsetHeight;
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
    // Timeline View Toggle
    // ============================================
    const toggleButtons = document.querySelectorAll('.neo-toggle-btn');
    const timelineView = document.getElementById('timeline-view');
    const ganttView = document.getElementById('gantt-view');

    toggleButtons.forEach(btn => {
        btn.addEventListener('click', function() {
            const view = this.getAttribute('data-view');
            
            // Update button states
            toggleButtons.forEach(b => b.classList.remove('active'));
            this.classList.add('active');
            
            // Show/hide views
            if (view === 'timeline') {
                timelineView.classList.add('active');
                ganttView.classList.remove('active');
            } else {
                ganttView.classList.add('active');
                timelineView.classList.remove('active');
            }
        });
    });

    // ============================================
    // Gantt Timeline Interactivity
    // ============================================
    const ganttBars = document.querySelectorAll('.neo-gantt-bar');
    const ganttRows = document.querySelectorAll('.neo-gantt-row');

    ganttBars.forEach(bar => {
        bar.addEventListener('click', function(e) {
            e.stopPropagation();
            const parentRow = this.closest('.neo-gantt-row');
            
            // Close other open rows
            ganttRows.forEach(row => {
                if (row !== parentRow) {
                    row.classList.remove('active');
                }
            });
            
            // Toggle current row
            parentRow.classList.toggle('active');
        });
    });

    // Close gantt details when clicking outside
    document.addEventListener('click', function(e) {
        if (!e.target.closest('.neo-gantt-row')) {
            ganttRows.forEach(row => row.classList.remove('active'));
        }
    });

    // ============================================
    // Scroll Animations (Intersection Observer)
    // ============================================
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

    // Observe elements that should animate on scroll
    document.querySelectorAll('.neo-card, .neo-skill-card, .neo-gantt-row, .neo-timeline-item, .neo-project-card').forEach(el => {
        el.style.opacity = '0';
        observer.observe(el);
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

    navLinks.forEach(link => {
        link.addEventListener('click', () => {
            if (navbarCollapse.classList.contains('show')) {
                navbarToggler.click();
            }
        });
    });

    // ============================================
    // Form Submission Handler (Optional)
    // ============================================
    const contactForm = document.querySelector('.neo-form');
    
    if (contactForm) {
        contactForm.addEventListener('submit', function(e) {
            // Add loading state to button
            const submitBtn = this.querySelector('button[type="submit"]');
            const originalText = submitBtn.textContent;
            submitBtn.textContent = 'Sending...';
            submitBtn.disabled = true;

            // The form will submit normally to Formspree
            // This just adds visual feedback
            
            // Re-enable after submission (Formspree will redirect)
            setTimeout(() => {
                submitBtn.textContent = originalText;
                submitBtn.disabled = false;
            }, 5000);
        });
    }

    // ============================================
    // Typing Effect for Hero Title (Optional)
    // ============================================
    function typeWriter(element, text, speed = 100) {
        let i = 0;
        element.textContent = '';
        
        function type() {
            if (i < text.length) {
                element.textContent += text.charAt(i);
                i++;
                setTimeout(type, speed);
            }
        }
        
        type();
    }

    // Uncomment to enable typing effect on hero title
    // const heroTitle = document.querySelector('.neo-title');
    // if (heroTitle) {
    //     typeWriter(heroTitle, heroTitle.textContent, 80);
    // }

    // ============================================
    // Console Easter Egg
    // ============================================
    console.log('%c👋 Hello there!', 'font-size: 24px; font-weight: bold;');
    console.log('%cInterested in the code? Check out the repo!', 'font-size: 14px;');
    console.log('%c→ github.com/yourusername/personal_website', 'font-size: 12px; color: #ff5722;');

});

/**
 * Utility: Debounce function for scroll events
 */
function debounce(func, wait = 10, immediate = true) {
    let timeout;
    return function() {
        const context = this, args = arguments;
        const later = function() {
            timeout = null;
            if (!immediate) func.apply(context, args);
        };
        const callNow = immediate && !timeout;
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
        if (callNow) func.apply(context, args);
    };
}
