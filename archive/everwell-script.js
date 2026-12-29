(() => {
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Trigger sequential load choreography once DOM & first paint settle
  window.addEventListener("DOMContentLoaded", () => {
    requestAnimationFrame(() => {
      document.body.classList.remove("is-loading");
      document.body.classList.add("is-ready");
    });
  });

  // Subtle background parallax on scroll + frosted nav bar transition
  const heroParallax = document.getElementById("heroParallax");
  const siteNav = document.getElementById("siteNav");
  let ticking = false;

  const updateOnScroll = () => {
    const scrollY = window.scrollY || window.pageYOffset;

    if (siteNav) {
      siteNav.classList.toggle("is-scrolled", scrollY > 36);
    }

    if (scrollY < 120) {
      navLinks.forEach((link) => {
        link.classList.toggle("is-active", link.getAttribute("href") === "#home");
      });
    }

    if (heroParallax && !prefersReducedMotion) {
      const heroHeight = window.innerHeight || 900;
      if (scrollY <= heroHeight * 1.4) {
        const offset = Math.min(scrollY * 0.22, 160);
        heroParallax.style.transform = `translate3d(0, ${offset.toFixed(2)}px, 0)`;
      }
    }

    ticking = false;
  };

  window.addEventListener(
    "scroll",
    () => {
      if (!ticking) {
        window.requestAnimationFrame(updateOnScroll);
        ticking = true;
      }
    },
    { passive: true }
  );

  // Active nav link highlight & scroll reveals for continuation sections
  const navLinks = Array.from(document.querySelectorAll(".nav-link"));
  const sections = navLinks
    .map((link) => document.querySelector(link.getAttribute("href")))
    .filter(Boolean);

  if ("IntersectionObserver" in window) {
    const revealObserver = new IntersectionObserver(
      (entries, observer) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.16 }
    );

    document.querySelectorAll(".reveal-on-scroll").forEach((el) => revealObserver.observe(el));

    const sectionObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const id = `#${entry.target.id}`;
            navLinks.forEach((link) => {
              link.classList.toggle("is-active", link.getAttribute("href") === id);
            });
          }
        });
      },
      { rootMargin: "-45% 0px -45% 0px" }
    );

    sections.forEach((sec) => sectionObserver.observe(sec));
  } else {
    document.querySelectorAll(".reveal-on-scroll").forEach((el) => el.classList.add("is-visible"));
  }

  // Mobile navigation drawer
  const mobileToggle = document.getElementById("mobileMenuToggle");
  const mobileDrawer = document.getElementById("mobileDrawer");

  const closeMobileMenu = () => {
    if (!mobileToggle || !mobileDrawer) return;
    mobileToggle.setAttribute("aria-expanded", "false");
    mobileDrawer.classList.remove("is-open");
    mobileDrawer.setAttribute("aria-hidden", "true");
  };

  if (mobileToggle && mobileDrawer) {
    mobileToggle.addEventListener("click", () => {
      const isOpen = mobileDrawer.classList.toggle("is-open");
      mobileToggle.setAttribute("aria-expanded", String(isOpen));
      mobileDrawer.setAttribute("aria-hidden", String(!isOpen));
    });

    mobileDrawer.querySelectorAll("a, button").forEach((item) => {
      item.addEventListener("click", closeMobileMenu);
    });
  }

  // Interactive Modal for Login / Get Started / Volunteer
  const modalBackdrop = document.getElementById("modalBackdrop");
  const modalClose = document.getElementById("modalClose");
  const modalEyebrow = document.getElementById("modalEyebrow");
  const modalTitle = document.getElementById("modalTitle");
  const modalSubtitle = document.getElementById("modalSubtitle");
  const modalSubmit = document.getElementById("modalSubmit");
  const modalForm = document.getElementById("modalForm");
  const modalFeedback = document.getElementById("modalFeedback");
  const nameField = document.getElementById("nameField");
  const roleField = document.getElementById("roleField");

  const modalConfigs = {
    login: {
      eyebrow: "Member Access",
      title: "Welcome back to EverBond",
      subtitle: "Sign in to view your upcoming visits, messages, and matched homes.",
      submit: "Sign In",
      showExtras: false,
      feedback: "A secure sign-in link has been sent to your email."
    },
    "get-started": {
      eyebrow: "Begin with EverBond",
      title: "Create your connection",
      subtitle: "Join as a volunteer or connect your old-age home with compassionate visitors.",
      submit: "Get Started",
      showExtras: true,
      feedback: "Thank you for joining EverBond. Our coordinator will reach out shortly."
    },
    volunteer: {
      eyebrow: "Volunteer Application",
      title: "Become a Volunteer",
      subtitle: "Share an hour a week and bring warmth, conversation, and companionship to an elder.",
      submit: "Request Match",
      showExtras: true,
      feedback: "Application received. We'll match you with a nearby home within 48 hours."
    }
  };

  let activeMode = "get-started";

  const openModal = (mode) => {
    activeMode = modalConfigs[mode] ? mode : "get-started";
    const cfg = modalConfigs[activeMode];
    modalEyebrow.textContent = cfg.eyebrow;
    modalTitle.textContent = cfg.title;
    modalSubtitle.textContent = cfg.subtitle;
    modalSubmit.textContent = cfg.submit;
    nameField.style.display = cfg.showExtras ? "flex" : "none";
    roleField.style.display = cfg.showExtras ? "flex" : "none";
    modalFeedback.textContent = "";
    modalForm.reset();
    modalBackdrop.classList.add("is-open");
    modalBackdrop.setAttribute("aria-hidden", "false");
  };

  const closeModal = () => {
    modalBackdrop.classList.remove("is-open");
    modalBackdrop.setAttribute("aria-hidden", "true");
  };

  document.querySelectorAll("[data-open-modal]").forEach((trigger) => {
    trigger.addEventListener("click", () => {
      openModal(trigger.getAttribute("data-open-modal"));
    });
  });

  if (modalClose) {
    modalClose.addEventListener("click", closeModal);
  }

  if (modalBackdrop) {
    modalBackdrop.addEventListener("click", (event) => {
      if (event.target === modalBackdrop) closeModal();
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeModal();
      closeMobileMenu();
    }
  });

  if (modalForm) {
    modalForm.addEventListener("submit", (event) => {
      event.preventDefault();
      modalFeedback.textContent = modalConfigs[activeMode].feedback;
    });
  }
})();
