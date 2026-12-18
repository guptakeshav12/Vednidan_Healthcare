// Main Application Entry & Router

document.addEventListener('DOMContentLoaded', () => {
  App.init();
});

const App = {
  async init() {
    console.log("Initializing VedNidan Healthcare client application...");

    // Initialize individual modules
    await Shop.init();
    if (typeof HomeCarousel !== 'undefined') {
      HomeCarousel.init();
    }
    Cart.init();
    Doctor.init();
    Reader.init();
    if (typeof Tracking !== 'undefined') {
      Tracking.init();
    }

    this.setupRouter();
    this.setupSearch();
    this.setupMobileMenu();
    this.setupHeroActions();

    if (typeof BookingPaymentModal !== 'undefined' && typeof BookingPaymentModal.handleRedirectReturnIfPresent === 'function') {
      BookingPaymentModal.handleRedirectReturnIfPresent();
    }
  },

  navigateTo(targetId) {
    const sections = document.querySelectorAll('.page-section');
    const navLinks = document.querySelectorAll('.nav-link');
    
    sections.forEach(section => {
      if (section.id === targetId) {
        section.classList.add('active');
        section.style.display = 'block';
      } else {
        section.classList.remove('active');
        section.style.display = 'none';
      }
    });

    navLinks.forEach(link => {
      if (link.getAttribute('data-target') === targetId) {
        link.classList.add('active');
      } else {
        link.classList.remove('active');
      }
    });

    this.onPageEntered(targetId);
    if (window.VedNidanApp && typeof window.VedNidanApp.syncBottomNav === 'function') {
      window.VedNidanApp.syncBottomNav(targetId);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  onPageEntered(targetId) {
    if (targetId !== 'track-page' && typeof Tracking !== 'undefined' && typeof Tracking.stopLiveRefresh === 'function') {
      Tracking.stopLiveRefresh();
    }
    if (targetId === 'booking-page') {
      if (typeof Booking !== 'undefined' && typeof Booking.loadDoctors === 'function') Booking.loadDoctors();
      if (typeof TherapistBooking !== 'undefined' && typeof TherapistBooking.loadTherapists === 'function') TherapistBooking.loadTherapists();
    } else if (targetId === 'shop-page') {
      if (typeof HomeCarousel !== 'undefined' && typeof HomeCarousel.init === 'function') HomeCarousel.init();
    }
  },

  scrollToHomeSection(sectionId) {
    this.navigateTo('shop-page');
    setTimeout(() => {
      const el = document.getElementById(sectionId);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
  },

  subscribeNewsletter(event) {
    if (event) event.preventDefault();
    const input = document.getElementById('newsletter-email-input');
    const email = input ? input.value.trim() : '';
    if (!email || !email.includes('@')) {
      if (typeof showToast === 'function') showToast('Please enter a valid email address.', 'warning');
      return false;
    }
    if (input) input.value = '';
    if (typeof showToast === 'function') {
      showToast('Thank you for subscribing! Use code VEDNIDAN10 for extra savings.');
    }
    return false;
  },

  setupRouter() {
    const navLinks = document.querySelectorAll('.nav-link, #logo-btn');
    const sections = document.querySelectorAll('.page-section');

    navLinks.forEach(link => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        
        // Find target section
        let targetId = link.getAttribute('data-target');
        
        // If logo is clicked, route to shop page
        if (link.id === 'logo-btn') {
          targetId = 'shop-page';
          // Set active state on shop nav link
          document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
          const shopNav = document.getElementById('nav-shop');
          if (shopNav) shopNav.classList.add('active');
        } else {
          // Toggle active state on menu links
          document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
          link.classList.add('active');
        }

        if (!targetId) return;

        // Switch active pages
        sections.forEach(section => {
          if (section.id === targetId) {
            section.classList.add('active');
            section.style.display = 'block';
          } else {
            section.classList.remove('active');
            section.style.display = 'none';
          }
        });

        // Scroll to top of content & sync live page data immediately
        this.onPageEntered(targetId);
        window.scrollTo({ top: 0, behavior: 'smooth' });

        // Close mobile menu if open
        const navMenu = document.querySelector('.nav-menu');
        if (navMenu && navMenu.classList.contains('mobile-active')) {
          navMenu.classList.remove('mobile-active');
          navMenu.style.display = 'none';
        }
      });
    });
  },

  setupSearch() {
    const searchInput = document.getElementById('search-bar');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        const query = e.target.value;
        
        // If user is not on shop page, route them to shop page automatically when they type!
        const shopSection = document.getElementById('shop-page');
        if (shopSection && !shopSection.classList.contains('active')) {
          const shopNav = document.getElementById('nav-shop');
          if (shopNav) shopNav.click();
        }

        Shop.setSearchQuery(query);
      });
    }
  },

  setupMobileMenu() {
    const toggleBtn = document.getElementById('mobile-toggle');
    const navMenu = document.querySelector('.nav-menu');

    if (toggleBtn && navMenu) {
      toggleBtn.addEventListener('click', () => {
        navMenu.classList.toggle('mobile-active');
        if (navMenu.classList.contains('mobile-active')) {
          navMenu.style.display = 'flex';
          navMenu.style.flexDirection = 'column';
          navMenu.style.position = 'absolute';
          navMenu.style.top = '100%';
          navMenu.style.left = '0';
          navMenu.style.width = '100%';
          navMenu.style.backgroundColor = 'var(--surface)';
          navMenu.style.padding = '20px';
          navMenu.style.boxShadow = 'var(--shadow-md)';
          navMenu.style.borderBottom = '1px solid var(--accent)';
          navMenu.style.gap = '16px';
        } else {
          navMenu.style.display = 'none';
        }
      });
    }
  },

  setupHeroActions() {
    const consultBtn = document.getElementById('hero-consult-btn');
    const uploadBtn = document.getElementById('hero-upload-btn');
    const floatingChatBtn = document.getElementById('floating-chat-btn');

    if (consultBtn) {
      consultBtn.addEventListener('click', () => {
        const docNav = document.getElementById('nav-doctor');
        if (docNav) docNav.click();
      });
    }

    if (uploadBtn) {
      uploadBtn.addEventListener('click', () => {
        const readerNav = document.getElementById('nav-reader');
        if (readerNav) readerNav.click();
      });
    }

    if (floatingChatBtn) {
      floatingChatBtn.addEventListener('click', () => {
        const docNav = document.getElementById('nav-doctor');
        if (docNav) docNav.click();
      });
    }
  }
};
