const app = document.getElementById("app");
const modalRoot = document.getElementById("modal-root");
const toastRegion = document.getElementById("toast-region");
const role = () => localStorage.getItem("gym_role");
const token = () => localStorage.getItem("gym_token");
let unreadCount = 0;
let memberSort = { key: "nom", direction: 1 };
let activeDay = "";
let planningReservations = [];

const routeNames = {
  "/": "Accueil", "/login": "Connexion", "/register": "Inscription",
  "/planning": "Planning", "/member/dashboard": "Tableau de bord",
  "/member/planning": "Planning", "/member/reservations": "Mes réservations",
  "/member/subscription": "Mon abonnement", "/member/notifications": "Notifications",
  "/coach/courses": "Mes cours", "/coach/notifications": "Notifications",
  "/admin/dashboard": "Tableau de bord", "/admin/members": "Membres",
  "/admin/coaches": "Coachs", "/admin/courses": "Cours",
  "/admin/access": "Accès", "/admin/turnstile": "Tourniquet",
  "/member/turnstile": "Tourniquet", "/not-found": "Page introuvable",
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function parseRoute() {
  const hash = location.hash.startsWith("#/") ? location.hash.slice(1) : "/";
  return routeNames[hash] || /^\/coach\/courses\/\d+$/.test(hash) ? hash : "/not-found";
}

function navigate(path, replace = false) {
  if (replace) history.replaceState(null, "", `#${path}`);
  else location.hash = path;
}

function formatPrice(value) {
  return new Intl.NumberFormat("fr-FR").format(value).replace(/[\u202f ]/g, "\u00a0");
}

function dayKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dateLabel(value) {
  const date = new Date(value);
  const today = new Date();
  const tomorrow = new Date();
  tomorrow.setDate(today.getDate() + 1);
  const key = dayKey(date);
  const time = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" }).format(date);
  let day;
  if (key === dayKey(today)) day = "Aujourd'hui";
  else if (key === dayKey(tomorrow)) day = "Demain";
  else {
    const weekday = new Intl.DateTimeFormat("fr-FR", { weekday: "short" }).format(date);
    const dayMonth = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" }).format(date);
    day = `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${dayMonth}`;
  }
  return `${day} · ${time}`;
}

function courseDateRange(course) {
  const start = new Date(course.date_heure_debut);
  const end = new Date(start.getTime() + course.duree_minutes * 60000);
  const startTime = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" }).format(start);
  const endTime = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" }).format(end);
  return `${dateLabel(course.date_heure_debut)} – ${endTime}`;
}

function regularCourseHours(course) {
  const hour = new Date(course.date_heure_debut).getHours();
  return hour >= 6 && hour < 21;
}

function humanStatus(value) {
  return ({
    "CONFIRMÉE": "Confirmée", "EN_ATTENTE": "En attente", "ANNULÉE": "Annulée",
    "PRÉSENT": "Présent", "ABSENT_NON_EXCUSÉ": "Absent non excusé",
    "ACTIF": "Actif", "EXPIRÉ": "Expiré", "SUSPENDU": "Suspendu",
    "DÉSACTIVÉ": "Désactivé", "PLANIFIÉ": "Planifié", "ANNULÉ": "Annulé",
    "TERMINÉ": "Terminé", "AUTORISÉ": "Autorisé", "REFUSÉ": "Refusé",
  })[value] || value || "—";
}

function statusClass(value) {
  if (["CONFIRMÉE", "ACTIF", "AUTORISÉ"].includes(value)) return "status-success";
  if (value === "EN_ATTENTE" || value === "SUSPENDU") return "status-waiting";
  if (value === "PRÉSENT") return "status-present";
  if (["ABSENT_NON_EXCUSÉ", "REFUSÉ"].includes(value)) return "status-absent";
  if (["ANNULÉE", "EXPIRÉ", "DÉSACTIVÉ", "ANNULÉ"].includes(value)) return "status-cancelled";
  return "status-neutral";
}

function statusBadge(value) {
  return `<span class="status ${statusClass(value)}">${escapeHtml(humanStatus(value))}</span>`;
}

function showToast(message, type = "success") {
  const item = document.createElement("div");
  item.className = `toast${type === "error" ? " error" : ""}`;
  item.setAttribute("role", "status");
  item.textContent = message;
  toastRegion.append(item);
  window.setTimeout(() => item.remove(), 3800);
}

async function api(path, options = {}) {
  const active = document.activeElement;
  const button = active instanceof HTMLButtonElement ? active : null;
  const oldContents = button?.innerHTML;
  if (button && !button.disabled) {
    button.disabled = true;
    button.innerHTML = `<span class="spinner" aria-hidden="true"></span><span>Chargement</span>`;
  }
  try {
    const headers = { ...(options.headers || {}) };
    if (options.body && !(options.body instanceof FormData)) headers["Content-Type"] = "application/json";
    if (token()) headers.Authorization = `Bearer ${token()}`;
    const response = await fetch(path, { ...options, headers });
    const data = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 401 && token()) {
        localStorage.removeItem("gym_token");
        localStorage.removeItem("gym_role");
        showToast("Votre session a expiré. Veuillez vous reconnecter.", "error");
        navigate("/login");
      }
      const details = Array.isArray(data?.detail) ? data.detail : [];
      const issue = details[0];
      const field = issue?.loc?.[issue.loc.length - 1];
      const message = typeof data?.detail === "string" ? data.detail
        : field === "email" ? "Veuillez saisir une adresse e-mail valide."
          : field === "mot_de_passe" ? "Le mot de passe doit contenir au moins 6 caractères."
            : field ? "Vérifiez les champs saisis." : "Une erreur est survenue. Réessayez.";
      const error = new Error(message);
      error.field = field;
      error.status = response.status;
      throw error;
    }
    return data;
  } finally {
    if (button && button.isConnected) {
      button.disabled = false;
      button.innerHTML = oldContents;
    }
  }
}

function confirmModal(title, message, confirmLabel = "Confirmer", danger = false) {
  return new Promise(resolve => {
    modalRoot.innerHTML = `<div class="modal-backdrop" role="presentation">
      <section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <h2 id="modal-title">${escapeHtml(title)}</h2><p>${escapeHtml(message)}</p>
        <div class="modal-actions"><button class="btn btn-secondary" data-modal-choice="no">Retour</button>
        <button class="btn ${danger ? "btn-danger" : ""}" data-modal-choice="yes">${escapeHtml(confirmLabel)}</button></div>
      </section></div>`;
    const finish = answer => {
      modalRoot.innerHTML = "";
      resolve(answer);
    };
    modalRoot.querySelector('[data-modal-choice="no"]').addEventListener("click", () => finish(false));
    modalRoot.querySelector('[data-modal-choice="yes"]').addEventListener("click", () => finish(true));
    modalRoot.querySelector(".modal-backdrop").addEventListener("click", event => {
      if (event.target === event.currentTarget) finish(false);
    });
    modalRoot.querySelector('[data-modal-choice="no"]').focus();
  });
}

function publicLinks(path) {
  const active = path;
  return `<a class="nav-link ${active === "/" ? "active" : ""}" href="#/">Accueil</a>
    <a class="nav-link" href="#/" onclick="scrollHome('plans')">Formules</a>
    <a class="nav-link ${active === "/planning" ? "active" : ""}" href="#/planning">Planning</a>
    <a class="nav-link ${active === "/login" ? "active" : ""}" href="#/login">Se connecter</a>
    <a class="btn btn-small ${active === "/register" ? "active" : ""}" href="#/register">Créer un compte</a>`;
}

function roleLinks(path, currentRole) {
  const links = currentRole === "MEMBRE"
    ? [["/member/dashboard", "Tableau de bord"], ["/member/planning", "Planning"],
      ["/member/reservations", "Mes réservations"], ["/member/subscription", "Mon abonnement"],
      ["/member/notifications", `Notifications${unreadCount ? ` <span class="notification-count">${unreadCount}</span>` : ""}`]]
    : currentRole === "COACH"
      ? [["/coach/courses", "Mes cours"],
        ["/coach/notifications", `Notifications${unreadCount ? ` <span class="notification-count">${unreadCount}</span>` : ""}`]]
      : [["/admin/dashboard", "Tableau de bord"], ["/admin/members", "Membres"],
        ["/admin/coaches", "Coachs"], ["/admin/courses", "Cours"],
        ["/admin/access", "Accès"], ["/admin/turnstile", "Tourniquet"]];
  return links.map(([href, label]) => {
    const active = path === href || (href === "/coach/courses" && path.startsWith("/coach/courses/"));
    return `<a class="nav-link ${active ? "active" : ""}" href="#${href}">${label}</a>`;
  }).join("");
}

function navBar(path) {
  const currentRole = role();
  const links = currentRole ? roleLinks(path, currentRole) : publicLinks(path);
  const sessionActions = currentRole
    ? `<div class="nav-actions"><span class="user-name">${escapeHtml(localStorage.getItem("gym_prenom") || "Mon compte")}</span>
        <button class="btn btn-ghost btn-small" onclick="logout()">Déconnexion</button>
      </div>`
    : "";
  return `<header class="navbar">
    <div class="nav-inner">
      <a class="brand" href="#/" aria-label="Gym Fit, accueil">
        <span class="brand-mark" aria-hidden="true">G</span><span class="brand-name">Gym <span>Fit</span></span>
      </a>
      <nav class="nav-links" aria-label="Navigation principale">${links}</nav>
      ${sessionActions}
      <button class="menu-toggle" aria-label="Ouvrir le menu" aria-expanded="false" onclick="toggleMenu(this)">☰</button>
    </div>
    <nav class="mobile-links" aria-label="Navigation mobile">${links}${sessionActions}</nav>
  </header>`;
}

function footer() {
  return `<footer class="site-footer"><div class="container footer-inner">
    <div><strong>Gym Fit</strong><p>Projet UML – ITMA ESAIP</p></div>
    <nav class="footer-links" aria-label="Liens de pied de page">
      <a href="#/">Accueil</a><a href="#/planning">Planning</a>
      <a href="#/login">Se connecter</a><a href="#/register">Créer un compte</a>
    </nav>
  </div></footer>`;
}

function renderShell(path, body) {
  app.innerHTML = `${navBar(path)}<main class="page-content">${body}</main>${footer()}`;
}

function toggleMenu(button) {
  const menu = document.querySelector(".mobile-links");
  const expanded = button.getAttribute("aria-expanded") === "true";
  button.setAttribute("aria-expanded", String(!expanded));
  button.setAttribute("aria-label", expanded ? "Ouvrir le menu" : "Fermer le menu");
  button.textContent = expanded ? "☰" : "×";
  menu?.classList.toggle("open", !expanded);
}

function scrollHome(section) {
  if (parseRoute() !== "/") {
    navigate("/");
    setTimeout(() => document.getElementById(section)?.scrollIntoView({ behavior: "smooth" }), 80);
  } else {
    document.getElementById(section)?.scrollIntoView({ behavior: "smooth" });
  }
}

function logout() {
  const isHome = parseRoute() === "/";
  localStorage.removeItem("gym_token");
  localStorage.removeItem("gym_role");
  localStorage.removeItem("gym_prenom");
  unreadCount = 0;
  showToast("Vous êtes déconnecté(e).");
  if (isHome) return render();
  navigate("/");
}

function moneyPlans(plans, linkToSignup = false) {
  const benefits = {
    MENSUEL: ["Accès à la salle pendant 30 jours", "Cours collectifs inclus", "Badge RFID"],
    ANNUEL: ["Accès à la salle pendant 365 jours", "Cours collectifs inclus", "Badge RFID"],
    PREMIUM: ["Accès pendant 30 jours", "Réservation 14 jours à l'avance", "Badge RFID prioritaire"],
  };
  return `<div class="plan-grid">${plans.map(plan => `<article class="plan-card ${plan.type === "PREMIUM" ? "popular" : ""}">
    ${plan.type === "PREMIUM" ? '<span class="popular-tag">Populaire</span>' : ""}
    <p class="eyebrow">${escapeHtml(plan.type)}</p><h3>${plan.type === "PREMIUM" ? "L'expérience complète" : plan.type === "ANNUEL" ? "La formule longue durée" : "La liberté au mois"}</h3>
    <div class="plan-price">${formatPrice(plan.prix)} <small>FCFA</small></div>
    <p class="muted">${escapeHtml(plan.avantage)}</p>
    <ul class="benefit-list">${(benefits[plan.type] || []).map(item => `<li>${item}</li>`).join("")}</ul>
    ${linkToSignup ? `<a class="btn ${plan.type === "PREMIUM" ? "" : "btn-secondary"}" href="#/register">Choisir cette formule</a>` : `<button class="btn ${plan.type === "PREMIUM" ? "" : "btn-secondary"}" onclick="subscribe('${plan.type}')">Choisir ${plan.type.toLowerCase()}</button>`}
  </article>`).join("")}</div>`;
}

async function homePage(path) {
  const [plans, courses] = await Promise.all([api("/plans"), api("/cours")]);
  const upcoming = courses.filter(course => !course.passe && course.statut === "PLANIFIÉ" &&
    regularCourseHours(course)).slice(0, 6);
  const features = [
    ["🏋️", "Cours collectifs", "Des séances variées et adaptées à tous les niveaux."],
    ["🎫", "Accès par badge", "Un badge RFID personnel pour un accès simple et sécurisé."],
    ["📅", "Réservation en ligne", "Réservez une place ou rejoignez la liste d'attente en un instant."],
    ["🧑‍🏫", "Coachs certifiés", "Progressez avec une équipe passionnée et expérimentée."],
  ];
  return `<section class="hero"><div class="hero-inner">
    <div class="hero-copy"><div class="eyebrow">Bougez. Progressez. Recommencez.</div>
      <h1>Votre énergie mérite le meilleur terrain de jeu.</h1>
      <p>Entraînez-vous à votre rythme, découvrez des cours collectifs et réservez votre prochaine séance en quelques clics.</p>
      <div class="hero-actions"><a class="btn btn-primary" href="#/register">Créer un compte</a>
        <a class="btn btn-secondary" href="#/" onclick="scrollHome('plans')">Voir les formules</a></div>
    </div>
    <div class="hero-art" aria-hidden="true"><svg viewBox="0 0 360 300" role="img" aria-label="">
      <circle cx="180" cy="150" r="118" fill="rgba(255,255,255,.10)"/>
      <path d="M118 199c8-41 24-63 49-72l11-35c3-10 18-12 23-2l14 29 38 18c13 6 22 17 26 31l9 36h-35l-13-31-30-13-16 42h-76z" fill="#e1fff7"/>
      <circle cx="200" cy="57" r="19" fill="#ffb57d"/>
      <path d="M88 215h199" stroke="#a9eee0" stroke-width="8" stroke-linecap="round"/>
      <path d="M73 105h52m-26-26v52m158 70h52m-26-26v52" stroke="rgba(255,255,255,.7)" stroke-width="7" stroke-linecap="round"/>
    </svg></div>
  </div></section>
  <section class="section"><div class="container">
    <div class="section-heading"><div class="eyebrow">Pourquoi Gym Fit</div><h2>Tout ce qu'il faut pour garder le rythme</h2><p>Une expérience conçue pour vous aider à vous entraîner régulièrement et sereinement.</p></div>
    <div class="feature-grid">${features.map(([icon, title, text]) => `<article class="feature-card"><div class="feature-icon" aria-hidden="true">${icon}</div><h3>${title}</h3><p>${text}</p></article>`).join("")}</div>
  </div></section>
  <section class="section section-muted" id="plans"><div class="container">
    <div class="section-heading"><div class="eyebrow">Nos abonnements</div><h2>Choisissez la formule qui vous ressemble</h2><p>Des tarifs simples, un paiement simulé pour la démonstration et un badge créé à la souscription.</p></div>
    ${moneyPlans(plans, true)}
  </div></section>
  <section class="stats-band"><div class="container">
    <div><span class="stat-number">12+</span><span>Membres passionnés</span></div>
    <div><span class="stat-number">21</span><span>Cours par semaine</span></div>
    <div><span class="stat-number">3</span><span>Coachs certifiés</span></div>
  </div></section>
  <section class="section"><div class="container">
    <div class="section-heading"><div class="eyebrow">À venir</div><h2>Les prochains cours</h2><p>Un aperçu des six prochaines séances au planning.</p></div>
    ${upcoming.length ? `<div class="home-course-grid">${upcoming.map(course => `<article class="home-course">
      <span class="course-type"><span aria-hidden="true">${courseIcon(course.titre)}</span>${escapeHtml(course.titre)}</span>
      <h3>${escapeHtml(courseDateRange(course))}</h3><p class="muted">${escapeHtml(course.coach)} · ${escapeHtml(course.salle)}</p>
    </article>`).join("")}</div>` : `<div class="empty-state">Le planning des prochains cours sera bientôt disponible.</div>`}
    <div class="actions-row" style="justify-content:center;margin-top:24px"><a class="btn btn-secondary" href="#/planning">Voir tout le planning</a></div>
  </div></section>`;
}

function authPage(type) {
  const registering = type === "register";
  return `<div class="container"><div class="form-card card">
    <a class="btn btn-ghost btn-small" href="#/">← Retour à l'accueil</a>
    <h1 style="margin-top:22px">${registering ? "Créer un compte" : "Bienvenue chez Gym Fit"}</h1>
    <p class="form-intro">${registering ? "Inscrivez-vous pour choisir une formule et réserver vos cours." : "Connectez-vous pour accéder à votre espace personnel."}</p>
    <div id="auth-error" class="error-banner" hidden></div>
    <form id="auth-form" onsubmit="submitAuth(event,'${type}')">
      ${registering ? `<div class="form-field"><label for="nom">Nom</label><input id="nom" name="nom" class="input" autocomplete="family-name" placeholder="Ex. Traoré" required><div class="input-error" id="nom-error"></div></div>
      <div class="form-field"><label for="prenom">Prénom</label><input id="prenom" name="prenom" class="input" autocomplete="given-name" placeholder="Ex. Aïssata" required><div class="input-error" id="prenom-error"></div></div>` : ""}
      <div class="form-field"><label for="email">Adresse e-mail</label><input id="email" name="email" class="input" type="email" autocomplete="email" placeholder="vous@exemple.com" required><div class="input-error" id="email-error"></div></div>
      ${registering ? `<div class="form-field"><label for="telephone">Téléphone <span class="muted">(facultatif)</span></label><input id="telephone" name="telephone" class="input" type="tel" autocomplete="tel" placeholder="+223 70 00 00 00"></div>` : ""}
      <div class="form-field"><label for="password">Mot de passe</label><input id="password" name="mot_de_passe" class="input" type="password" autocomplete="${registering ? "new-password" : "current-password"}" placeholder="${registering ? "Au moins 6 caractères" : "Votre mot de passe"}" minlength="${registering ? "6" : "1"}" required><div class="input-error" id="password-error"></div></div>
      <div class="form-actions"><button class="btn" type="submit">${registering ? "Créer mon compte" : "Se connecter"}</button></div>
    </form>
    <p class="form-foot">${registering ? `Déjà inscrit ? <a href="#/login">Se connecter</a>` : `Pas de compte ? <a href="#/register">Créer un compte</a>`}</p>
  </div></div>`;
}

async function submitAuth(event, type) {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form));
  const errorBox = document.getElementById("auth-error");
  errorBox.hidden = true;
  try {
    if (type === "register") {
      await api("/auth/register", { method: "POST", body: JSON.stringify(values) });
      showToast("Compte créé. Vous pouvez maintenant vous connecter.");
      navigate("/login");
      return;
    }
    const data = await api("/auth/login", { method: "POST", body: JSON.stringify(values) });
    localStorage.setItem("gym_token", data.access_token);
    localStorage.setItem("gym_role", data.role);
    localStorage.setItem("gym_prenom", data.prenom);
    unreadCount = 0;
    const destination = data.role === "MEMBRE" ? "/member/dashboard"
      : data.role === "COACH" ? "/coach/courses" : "/admin/dashboard";
    showToast(`Bienvenue ${data.prenom} !`);
    navigate(destination);
  } catch (error) {
    const field = error.field === "mot_de_passe" ? "password" : error.field;
    const inlineError = field && document.getElementById(`${field}-error`);
    if (inlineError) {
      inlineError.textContent = error.message;
      errorBox.hidden = true;
    } else {
      const emailError = document.getElementById("email-error");
      if ([401, 409].includes(error.status) && emailError) emailError.textContent = error.message;
      else {
        errorBox.textContent = error.message;
        errorBox.hidden = false;
      }
    }
  }
}

function courseIcon(title) {
  return ({
    Yoga: "🧘", Pilates: "🤸", Zumba: "💃", Boxing: "🥊",
    Musculation: "🏋️", "Cross-training": "⚡",
  })[title] || "🏃";
}

function courseCard(course, options = {}) {
  const percent = Math.min(100, Math.round((course.places / course.capacite_max) * 100));
  const full = course.places >= course.capacite_max;
  let action = "";
  if (options.allowReservation && !course.passe && course.statut === "PLANIFIÉ") {
    const reservation = course.ma_reservation;
    if (reservation && ["CONFIRMÉE", "EN_ATTENTE"].includes(reservation.statut)) {
      action = `<button class="btn btn-danger" onclick="cancelReservation(${reservation.id},'${escapeHtml(reservation.date_heure)}','${escapeHtml(course.titre)}','${reservation.statut}')">Annuler ma réservation</button>`;
    } else {
      action = role() === "MEMBRE"
        ? `<button class="btn ${full ? "btn-secondary" : ""}" onclick="reserveCourse(${course.id})">${full ? "Rejoindre la liste d'attente" : "Réserver ma place"}</button>`
        : `<a class="btn btn-secondary" href="#/login">Se connecter pour réserver</a>`;
    }
  }
  if (options.manager && course.statut === "PLANIFIÉ") {
    action = `<button class="btn btn-danger btn-small" onclick="cancelCourse(${course.id})">Annuler le cours</button>`;
  }
  return `<article class="course-card">
    <div class="course-card-top"><span class="course-type type-${escapeHtml(course.titre.toLowerCase().replace(/[^a-z-]/g, ""))}">
      <span class="course-type-icon" aria-hidden="true">${courseIcon(course.titre)}</span>${escapeHtml(course.titre)}</span>
      ${statusBadge(course.statut)}</div>
    <div class="course-card-body">
      <h3>${escapeHtml(course.description || `Séance de ${course.titre}`)}</h3>
      <p class="course-time">${escapeHtml(courseDateRange(course))}</p>
      <div class="course-details"><span>🧑‍🏫 ${escapeHtml(course.coach)}</span>
        <span>📍 ${escapeHtml(course.salle)} · ${course.duree_minutes} min</span></div>
      <div class="capacity-row"><span>${course.places}/${course.capacite_max} ${course.capacite_max === 1 ? "place" : "places"}</span>
        ${full ? `<span class="status status-danger">Complet</span>` : `<span class="muted">${course.capacite_max - course.places} ${course.capacite_max - course.places === 1 ? "place restante" : "places restantes"}</span>`}</div>
      <div class="progress-track" role="progressbar" aria-label="Places réservées" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100">
        <div class="progress-value ${full ? "full" : ""}" style="width:${percent}%"></div></div>
      ${full && course.en_attente ? `<p><span class="status status-waiting">Liste d'attente : ${course.en_attente}</span></p>` : ""}
      ${action}
    </div>
  </article>`;
}

function getWeekDays() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  today.setDate(today.getDate() + 1);
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today);
    date.setDate(date.getDate() + index);
    return date;
  });
}

function dayTabLabel(date, index) {
  if (index === 0) return "Demain";
  return new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric" }).format(date);
}

async function planningPage(path) {
  const courses = await api("/cours");
  planningReservations = role() === "MEMBRE" ? await api("/reservations/me") : [];
  const days = getWeekDays();
  if (!activeDay || !days.some(date => dayKey(date) === activeDay)) activeDay = dayKey(days[0]);
  const typeNames = [...new Set(courses.map(course => course.titre))].sort();
  const coaches = [...new Map(courses.map(course => [course.coach_id, course.coach])).entries()];
  return `<div class="container">
    <div class="page-heading"><div class="eyebrow">Le planning</div><h1>Choisissez votre prochaine séance</h1>
      <p>Filtrez par jour, discipline ou coach. Les cours sont classés par heure de début.</p></div>
    <div class="filter-panel card">
      <div class="form-field"><label for="type-filter">Type de cours</label><select class="select" id="type-filter" onchange="applyCourseFilters()">
        <option value="">Tous les cours</option>${typeNames.map(name => `<option>${escapeHtml(name)}</option>`).join("")}</select></div>
      <div class="form-field"><label for="coach-filter">Coach</label><select class="select" id="coach-filter" onchange="applyCourseFilters()">
        <option value="">Tous les coachs</option>${coaches.map(([id, name]) => `<option value="${id}">${escapeHtml(name)}</option>`).join("")}</select></div>
    </div>
    <div class="day-tabs" role="tablist" aria-label="Choisir le jour">${days.map((date, index) => `<button role="tab" aria-selected="${dayKey(date) === activeDay}" class="day-tab ${dayKey(date) === activeDay ? "active" : ""}" onclick="selectDay('${dayKey(date)}')">
      ${escapeHtml(dayTabLabel(date, index))}</button>`).join("")}</div>
    <div id="planning-results"><div class="empty-state">Chargement du planning…</div></div>
  </div>`;
}

async function selectDay(key) {
  activeDay = key;
  const days = getWeekDays();
  document.querySelectorAll(".day-tab").forEach((button, index) => {
    button.setAttribute("aria-selected", String(dayKey(days[index]) === key));
    button.classList.toggle("active", dayKey(days[index]) === key);
  });
  await applyCourseFilters();
}

async function applyCourseFilters() {
  const results = document.getElementById("planning-results");
  if (!results) return;
  const selectedType = document.getElementById("type-filter")?.value || "";
  const selectedCoach = document.getElementById("coach-filter")?.value || "";
  const params = new URLSearchParams({ jour: activeDay });
  if (selectedType) params.set("type", selectedType);
  if (selectedCoach) params.set("coach_id", selectedCoach);
  try {
    let courses = await api(`/cours?${params.toString()}`);
    courses = courses.filter(regularCourseHours);
    courses = courses.map(course => ({
      ...course,
      ma_reservation: planningReservations.find(item =>
        item.cours_id === course.id && ["CONFIRMÉE", "EN_ATTENTE"].includes(item.statut)),
    }));
    courses = courses.sort((a, b) => new Date(a.date_heure_debut) - new Date(b.date_heure_debut));
    const selectedDate = new Date(`${activeDay}T00:00:00`);
    const title = dayTabLabel(selectedDate, getWeekDays().findIndex(date => dayKey(date) === activeDay));
    results.innerHTML = courses.length
      ? `<section class="day-group"><h2>${escapeHtml(title)}</h2><div class="course-grid">${courses.map(course => courseCard(course, { allowReservation: true })).join("")}</div></section>`
      : `<div class="empty-state">Aucun cours ne correspond aux filtres pour ce jour.</div>`;
  } catch (error) {
    results.innerHTML = `<div class="error-banner">${escapeHtml(error.message)}</div>`;
  }
}

async function subscribe(type) {
  const confirmed = await confirmModal("Confirmer votre souscription", `Le paiement simulé de la formule ${type} sera accepté.`, "Payer maintenant");
  if (!confirmed) return;
  try {
    const result = await api("/abonnements", { method: "POST", body: JSON.stringify({ type }) });
    showToast(`Abonnement ${result.type} activé. Votre badge RFID est prêt.`);
    navigate("/member/dashboard");
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function reserveCourse(courseId) {
  try {
    await api("/reservations", { method: "POST", body: JSON.stringify({ cours_id: courseId }) });
    showToast("Votre réservation a bien été enregistrée.");
    navigate("/member/reservations");
  } catch (error) {
    showToast(error.message, "error");
  }
}

function breadcrumb(label, backPath, backLabel = "Retour") {
  return `<nav class="breadcrumb" aria-label="Fil d'Ariane"><a href="#${backPath}">← ${backLabel}</a><span aria-hidden="true">/</span><span>${escapeHtml(label)}</span></nav>`;
}

async function memberDashboard() {
  const [me, courses, reservations] = await Promise.all([
    api("/me"), api("/cours"), api("/reservations/me"),
  ]);
  const nextReservations = reservations.filter(item => ["CONFIRMÉE", "EN_ATTENTE"].includes(item.statut))
    .sort((a, b) => new Date(a.date_heure) - new Date(b.date_heure)).slice(0, 3);
  const todayKey = dayKey(new Date());
  const nextCourses = courses.filter(course => !course.passe && course.statut === "PLANIFIÉ" && regularCourseHours(course) &&
    dayKey(new Date(course.date_heure_debut)) > todayKey).slice(0, 3);
  return `<div class="container">
    <div class="page-heading"><div class="eyebrow">Espace membre</div><h1>Bonjour ${escapeHtml(me.prenom)} 👋</h1>
      <p>Prêt(e) à vous entraîner ? Retrouvez ici votre abonnement et vos prochaines séances.</p></div>
    <div class="stats-grid">
      <article class="stat-card"><span class="muted">Formule active</span><strong>${escapeHtml(me.abonnement?.type || "Aucune")}</strong><span>${me.abonnement ? `Jusqu'au ${new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(me.abonnement.date_fin))}` : "Choisissez votre formule"}</span></article>
      <article class="stat-card"><span class="muted">Badge RFID</span><strong>${escapeHtml(me.badge?.numero_rfid || "Non créé")}</strong>${me.badge ? statusBadge(me.badge.statut) : `<a href="#/member/subscription">Souscrire pour obtenir un badge</a>`}</article>
      <article class="stat-card"><span class="muted">Réservations à venir</span><strong>${reservations.filter(item => ["CONFIRMÉE", "EN_ATTENTE"].includes(item.statut)).length}</strong><a href="#/member/reservations">Voir mes réservations</a></article>
      <article class="stat-card"><span class="muted">Notifications non lues</span><strong>${unreadCount}</strong><a href="#/member/notifications">Consulter</a></article>
    </div>
    <div class="dashboard-grid">
      <section class="card dashboard-card"><div class="toolbar"><h2>Mes prochaines séances</h2><a href="#/member/reservations">Tout voir</a></div>
        ${nextReservations.length ? nextReservations.map(item => `<div class="home-course"><h3>${escapeHtml(item.titre)}</h3><p>${escapeHtml(dateLabel(item.date_heure))}</p>${statusBadge(item.statut)}</div>`).join("") : `<div class="empty-state">Aucune séance réservée pour le moment.</div>`}
      </section>
      <section class="card dashboard-card"><div class="toolbar"><h2>À découvrir</h2><a href="#/member/planning">Tout le planning</a></div>
        ${nextCourses.map(course => `<div class="home-course"><span class="course-type">${courseIcon(course.titre)} ${escapeHtml(course.titre)}</span><p>${escapeHtml(courseDateRange(course))}</p></div>`).join("")}
      </section>
    </div>
  </div>`;
}

async function subscriptionPage() {
  const [plans, me] = await Promise.all([api("/plans"), api("/me")]);
  return `<div class="container"><div class="page-heading"><div class="eyebrow">Mon abonnement</div><h1>Votre formule Gym Fit</h1>
    <p>Les paiements sont simulés pour ce prototype. Une souscription crée ou réactive automatiquement votre badge.</p></div>
    ${me.abonnement ? `<div class="card" style="margin-bottom:24px"><div class="toolbar"><div><span class="muted">Formule en cours</span><h2>${escapeHtml(me.abonnement.type)}</h2><p>Valable jusqu'au ${new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(new Date(me.abonnement.date_fin))}</p></div>${statusBadge(me.abonnement.statut)}</div></div>` : ""}
    ${moneyPlans(plans)}</div>`;
}

async function reservationsPage() {
  const rows = await api("/reservations/me");
  rows.sort((a, b) => new Date(a.date_heure) - new Date(b.date_heure));
  return `<div class="container"><div class="page-heading"><div class="eyebrow">Mon espace</div><h1>Mes réservations</h1><p>Retrouvez le statut et l'heure de chaque séance réservée.</p></div>
    ${rows.length ? `<div class="course-grid">${rows.map(item => `<article class="course-card"><div class="course-card-top"><span class="course-type">${courseIcon(item.titre)} ${escapeHtml(item.titre)}</span>${statusBadge(item.statut)}</div>
      <div class="course-card-body"><h3>${escapeHtml(dateLabel(item.date_heure))}</h3>
      ${["CONFIRMÉE", "EN_ATTENTE"].includes(item.statut) ? `<button class="btn btn-danger" onclick="cancelReservation(${item.id},'${escapeHtml(item.date_heure)}','${escapeHtml(item.titre)}','${item.statut}')">Annuler ma réservation</button>` : ""}</div></article>`).join("")}</div>`
      : `<div class="empty-state">Vous n'avez pas encore de réservation. <a href="#/member/planning">Explorer le planning</a></div>`}</div>`;
}

async function cancelReservation(id, startAt, title, status) {
  const hoursLeft = (new Date(startAt).getTime() - Date.now()) / 3600000;
  const warning = status === "EN_ATTENTE"
    ? `Vous allez quitter la liste d'attente du cours « ${title} ». Aucune place confirmée ne sera libérée.`
    : hoursLeft < 2
    ? `Le cours « ${title} » commence dans moins de 2 heures. Votre place ne sera PAS réattribuée.`
    : `Le cours « ${title} » commence dans plus de 2 heures. Si une liste d'attente existe, la première personne sera automatiquement promue.`;
  if (!await confirmModal("Annuler cette réservation ?", warning, "Confirmer l'annulation", true)) return;
  try {
    await api(`/reservations/${id}`, { method: "DELETE" });
    showToast("Réservation annulée.");
    await render();
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function notificationsPage() {
  const rows = await api("/notifications");
  unreadCount = rows.filter(item => !item.lue).length;
  return `<div class="container"><div class="page-heading"><div class="eyebrow">Centre de messages</div><h1>Notifications</h1><p>Les nouvelles réservations, promotions et mises à jour de votre compte apparaissent ici.</p></div>
    ${rows.length ? `<div class="notification-grid">${rows.map(item => `<article class="card notification-card">
      <span class="notification-symbol" aria-hidden="true">${item.lue ? "✓" : "●"}</span><div><small>${escapeHtml(dateLabel(item.date_envoi))}</small>
      <p>${escapeHtml(item.message)}</p>${item.lue ? `<span class="muted">Déjà lue</span>` : `<button class="btn btn-secondary btn-small" onclick="markNotificationRead(${item.id})">Marquer comme lue</button>`}</div>
    </article>`).join("")}</div>` : `<div class="empty-state">Aucune notification pour le moment.</div>`}</div>`;
}

async function markNotificationRead(id) {
  try {
    await api(`/notifications/${id}/lue`, { method: "POST" });
    showToast("Notification marquée comme lue.");
    await render();
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function coachCourses() {
  const courses = await api("/coach/cours");
  return `<div class="container"><div class="page-heading"><div class="eyebrow">Espace coach</div><h1>Mes cours</h1><p>Consultez les participants et suivez les présences de vos séances.</p></div>
    ${courses.length ? `<div class="course-grid">${courses.map(course => `<article class="course-card"><div class="course-card-top"><span class="course-type">${courseIcon(course.titre)} ${escapeHtml(course.titre)}</span>${statusBadge(course.statut)}</div>
      <div class="course-card-body"><h3>${escapeHtml(dateLabel(course.date_heure_debut))}</h3><div class="course-details"><span>📍 ${escapeHtml(course.salle)}</span></div>
      <a class="btn btn-secondary" href="#/coach/courses/${course.id}">Participants et présence</a></div></article>`).join("")}</div>` : `<div class="empty-state">Aucun cours ne vous est attribué.</div>`}</div>`;
}

async function coachCourseDetail(courseId) {
  const rows = await api(`/cours/${courseId}/participants`);
  const courseList = await api("/coach/cours");
  const course = courseList.find(item => item.id === Number(courseId));
  if (!course) return `<div class="container">${breadcrumb("Mes cours", "/coach/courses")}<div class="empty-state">Cours introuvable.</div></div>`;
  return `<div class="container">${breadcrumb("Détail du cours", "/coach/courses", "Mes cours")}
    <div class="page-heading"><div class="eyebrow">${escapeHtml(course.salle)}</div><h1>${escapeHtml(course.titre)}</h1><p>${escapeHtml(dateLabel(course.date_heure_debut))}</p></div>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Participant</th><th>Statut</th><th>Présence</th></tr></thead><tbody>
      ${rows.length ? rows.map(item => `<tr><td>${escapeHtml(item.nom)}</td><td>${statusBadge(item.statut)}</td><td>${item.statut === "CONFIRMÉE"
        ? `<div class="table-actions"><button class="btn btn-small" onclick="markPresence(${item.id},'PRÉSENT')">Présent</button><button class="btn btn-danger btn-small" onclick="markPresence(${item.id},'ABSENT_NON_EXCUSÉ')">Absent</button></div>`
        : statusBadge(item.statut)}</td></tr>`).join("") : `<tr><td colspan="3">Aucun participant inscrit.</td></tr>`}
    </tbody></table></div></div>`;
}

async function markPresence(id, status) {
  try {
    await api(`/reservations/${id}/presence`, { method: "POST", body: JSON.stringify({ statut: status }) });
    showToast("Présence enregistrée.");
    await render();
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function adminDashboard() {
  const stats = await api("/admin/stats");
  return `<div class="container"><div class="page-heading"><div class="eyebrow">Espace gestionnaire</div><h1>Tableau de bord</h1><p>Vue d'ensemble de l'activité et des alertes de Gym Fit.</p></div>
    <div class="stats-grid">
      <article class="stat-card"><span class="muted">Membres actifs</span><strong>${stats.membres_actifs}</strong></article>
      <article class="stat-card"><span class="muted">Remplissage des cours</span><strong>${stats.taux_remplissage}%</strong></article>
      <article class="stat-card"><span class="muted">Revenus simulés</span><strong>${formatPrice(stats.revenus)} FCFA</strong></article>
      <article class="stat-card"><span class="muted">Alertes d'absence</span><strong>${stats.alertes_absences.length}</strong></article>
    </div>
    <div class="dashboard-grid">
      <section class="card dashboard-card"><h2>Abonnements par formule</h2>
        ${Object.entries(stats.abonnements_par_type).map(([name, count]) => `<p class="toolbar"><span>${escapeHtml(name)}</span><strong>${count}</strong></p>`).join("")}
      </section>
      <section class="card dashboard-card"><h2>Alertes d'absences</h2>
        ${stats.alertes_absences.length ? stats.alertes_absences.map(item => `<p>${escapeHtml(item.nom)} · <span class="status status-absent">${item.absences} absences ce mois</span></p>`).join("") : `<p class="muted">Aucune alerte d'absence ce mois-ci.</p>`}
      </section>
    </div>
    <section class="card dashboard-card" style="margin-top:18px"><div class="toolbar"><h2>Derniers accès</h2><button class="btn btn-secondary btn-small" onclick="updateExpirations()">Mettre à jour les abonnements</button></div>
      ${stats.derniers_acces.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Résultat</th><th>Motif</th></tr></thead><tbody>${stats.derniers_acces.map(item => `<tr><td>${escapeHtml(dateLabel(item.date_heure))}</td><td>${statusBadge(item.resultat)}</td><td>${escapeHtml(item.motif)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="muted">Aucun passage enregistré.</p>`}
    </section>
  </div>`;
}

async function updateExpirations() {
  try {
    const result = await api("/admin/expirations", { method: "POST" });
    showToast(`${result.expire} abonnement(s) passé(s) en statut expiré.`);
    await render();
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function adminMembers() {
  const members = await api("/admin/membres");
  return `<div class="container"><div class="page-heading"><div class="eyebrow">Gestion</div><h1>Membres</h1><p>Recherchez un membre, gérez son abonnement et activez son badge.</p></div>
    <div class="search-row"><input id="member-search" class="input" type="search" placeholder="Rechercher par nom ou e-mail" oninput="filterMembers(this.value)">
      <span class="muted">${members.length} membres</span></div>
    <div class="table-wrap"><table class="data-table"><thead><tr>
      <th><button class="btn btn-ghost btn-small" onclick="sortMembers('nom')">Membre ↕</button></th>
      <th><button class="btn btn-ghost btn-small" onclick="sortMembers('email')">E-mail ↕</button></th>
      <th>Abonnement</th><th>Badge</th><th>Actions</th></tr></thead>
      <tbody id="member-rows">${memberRows(members)}</tbody></table></div></div>`;
}

function memberRows(members) {
  return members.length ? members.map(member => `<tr>
    <td>${escapeHtml(member.prenom)} ${escapeHtml(member.nom)}</td><td>${escapeHtml(member.email)}</td>
    <td>${member.abonnement ? `${escapeHtml(member.abonnement.type)}<br>${statusBadge(member.abonnement.statut)}` : "Aucun"}</td>
    <td>${member.badge ? `${escapeHtml(member.badge.numero_rfid)}<br>${statusBadge(member.badge.statut)}` : "—"}</td>
    <td><div class="table-actions">
      ${member.abonnement ? `<button class="btn btn-secondary btn-small" onclick="changeMemberSubscription(${member.id},'${escapeHtml(member.abonnement.statut)}')">${member.abonnement.statut === "SUSPENDU" ? "Réactiver" : "Suspendre"}</button>` : ""}
      ${member.badge ? `<button class="btn btn-secondary btn-small" onclick="changeMemberBadge(${member.id},'${escapeHtml(member.badge.statut)}')">${member.badge.statut === "ACTIF" ? "Désactiver badge" : "Activer badge"}</button>` : ""}
    </div></td></tr>`).join("") : `<tr><td colspan="5">Aucun membre trouvé.</td></tr>`;
}

async function filterMembers(search) {
  try {
    let members = await api(`/admin/membres?search=${encodeURIComponent(search)}`);
    members.sort((a, b) => String(a[memberSort.key]).localeCompare(String(b[memberSort.key]), "fr") * memberSort.direction);
    const target = document.getElementById("member-rows");
    if (target) target.innerHTML = memberRows(members);
  } catch (error) {
    showToast(error.message, "error");
  }
}

function sortMembers(key) {
  memberSort = { key, direction: memberSort.key === key ? -memberSort.direction : 1 };
  filterMembers(document.getElementById("member-search")?.value || "");
}

async function changeMemberSubscription(id, currentStatus) {
  const next = currentStatus === "SUSPENDU" ? "ACTIF" : "SUSPENDU";
  try {
    await api(`/admin/membres/${id}/abonnement?statut=${encodeURIComponent(next)}`, { method: "PUT" });
    showToast("Statut d'abonnement mis à jour.");
    await render();
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function changeMemberBadge(id, currentStatus) {
  const next = currentStatus === "ACTIF" ? "DÉSACTIVÉ" : "ACTIF";
  try {
    await api(`/admin/membres/${id}/badge?statut=${encodeURIComponent(next)}`, { method: "PUT" });
    showToast("Statut du badge mis à jour.");
    await render();
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function adminCoaches() {
  const coaches = await api("/admin/coachs");
  return `<div class="container"><div class="page-heading"><div class="eyebrow">Équipe sportive</div><h1>Coachs</h1><p>Découvrez les coachs et leurs spécialités.</p></div>
    ${coaches.length ? `<div class="coach-grid">${coaches.map(coach => `<article class="card"><div class="feature-icon" aria-hidden="true">🧑‍🏫</div>
      <h2>${escapeHtml(coach.prenom)} ${escapeHtml(coach.nom)}</h2><p class="muted">${escapeHtml(coach.specialite || "Coach sportif")}</p><a href="mailto:${escapeHtml(coach.email)}">${escapeHtml(coach.email)}</a></article>`).join("")}</div>`
      : `<div class="empty-state">Aucun coach enregistré.</div>`}</div>`;
}

async function adminCourses() {
  const [courses, coaches] = await Promise.all([api("/cours"), api("/admin/coachs")]);
  return `<div class="container"><div class="page-heading"><div class="eyebrow">Planning</div><h1>Gestion des cours</h1><p>Créez ou annulez les cours du planning.</p></div>
    <section class="card dashboard-card" style="margin-bottom:22px"><h2>Créer un cours</h2>
      <form id="course-form" onsubmit="createCourse(event)">
        <div class="filter-panel" style="padding:0">
          <div class="form-field"><label for="course-title">Type de cours</label><select class="select" id="course-title" onchange="syncCourseDefaults()" required>
            ${["Yoga", "Pilates", "Zumba", "Boxing", "Musculation", "Cross-training"].map(name => `<option>${name}</option>`).join("")}</select></div>
          <div class="form-field"><label for="course-coach">Coach</label><select class="select" id="course-coach" required>
            ${coaches.map(coach => `<option value="${coach.id}" data-specialite="${escapeHtml(coach.specialite)}">${escapeHtml(coach.prenom)} ${escapeHtml(coach.nom)} · ${escapeHtml(coach.specialite)}</option>`).join("")}</select></div>
          <div class="form-field"><label for="course-room">Salle</label><select class="select" id="course-room" required>
            <option>Salle A</option><option>Salle B</option><option>Studio</option><option>Plateau</option><option>Salle Cross</option></select></div>
          <div class="form-field"><label for="course-start">Date et heure</label><input class="input" id="course-start" type="datetime-local" required></div>
          <div class="form-field"><label for="course-capacity">Capacité maximale</label><input class="input" id="course-capacity" type="number" min="1" max="100" value="10" required></div>
          <div class="form-field"><label for="course-duration">Durée (minutes)</label><input class="input" id="course-duration" type="number" min="15" max="240" value="60" required></div>
        </div><button class="btn" type="submit">Créer le cours</button>
      </form>
    </section>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Cours</th><th>Date</th><th>Coach</th><th>Places</th><th>Statut</th><th>Action</th></tr></thead><tbody>
      ${courses.map(course => `<tr><td>${courseIcon(course.titre)} ${escapeHtml(course.titre)}</td><td>${escapeHtml(courseDateRange(course))}</td>
        <td>${escapeHtml(course.coach)}</td><td>${course.places}/${course.capacite_max}</td><td>${statusBadge(course.statut)}</td>
        <td>${course.statut === "PLANIFIÉ" ? `<button class="btn btn-danger btn-small" onclick="cancelCourse(${course.id},'${escapeHtml(course.titre)}')">Annuler</button>` : "—"}</td></tr>`).join("")}
    </tbody></table></div></div>`;
}

function syncCourseDefaults() {
    const title = document.getElementById("course-title")?.value;
    const expectedSpecialty = {
      Yoga: "Yoga/Pilates", Pilates: "Yoga/Pilates",
      Zumba: "Zumba/Boxing", Boxing: "Zumba/Boxing",
      Musculation: "Musculation/Cross-training", "Cross-training": "Musculation/Cross-training",
    }[title];
    const defaultRoom = {
      Yoga: "Salle A", Pilates: "Salle A", Zumba: "Salle B", Boxing: "Salle B",
      Musculation: "Plateau", "Cross-training": "Salle Cross",
    }[title];
    const coachSelect = document.getElementById("course-coach");
    const matchingCoach = [...(coachSelect?.options || [])].find(option => option.dataset.specialite === expectedSpecialty);
    if (matchingCoach) coachSelect.value = matchingCoach.value;
    const roomSelect = document.getElementById("course-room");
    if (roomSelect && defaultRoom) roomSelect.value = defaultRoom;
}

async function createCourse(event) {
  event.preventDefault();
  const start = document.getElementById("course-start").value;
  const data = {
    titre: document.getElementById("course-title").value,
    coach_id: Number(document.getElementById("course-coach").value),
    salle: document.getElementById("course-room").value,
    date_heure_debut: new Date(start).toISOString(),
    duree_minutes: Number(document.getElementById("course-duration").value),
    capacite_max: Number(document.getElementById("course-capacity").value),
  };
  try {
    await api("/cours", { method: "POST", body: JSON.stringify(data) });
    showToast("Cours créé et ajouté au planning.");
    await render();
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function cancelCourse(id, title) {
  if (!await confirmModal("Annuler ce cours ?", `Le cours « ${title} » et les réservations associées seront annulés. Les membres concernés seront notifiés.`, "Annuler le cours", true)) return;
  try {
    await api(`/cours/${id}/annuler`, { method: "POST" });
    showToast("Cours annulé. Les participants ont été notifiés.");
    await render();
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function accessJournal() {
  const entries = await api("/acces");
  return `<div class="container"><div class="page-heading"><div class="eyebrow">Sécurité</div><h1>Journal des accès</h1><p>Historique des passages validés et refusés au tourniquet.</p></div>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Date et heure</th><th>Badge</th><th>Résultat</th><th>Motif</th></tr></thead><tbody>
      ${entries.length ? entries.map(item => `<tr><td>${escapeHtml(dateLabel(item.date_heure))}</td><td>${escapeHtml(item.numero_rfid)}</td><td>${statusBadge(item.resultat)}</td><td>${escapeHtml(item.motif)}</td></tr>`).join("") : `<tr><td colspan="4">Aucun accès enregistré.</td></tr>`}
    </tbody></table></div></div>`;
}

async function turnstilePage(path) {
  const entries = await api("/acces");
  return `<div class="container">${path === "/member/turnstile" ? breadcrumb("Tourniquet", "/member/dashboard") : ""}
    <section class="card access-panel"><div class="eyebrow">Contrôle d'accès simulé</div><h1>Simulateur de tourniquet</h1>
      <p class="muted">Saisissez le numéro imprimé sur le badge RFID pour vérifier l'accès.</p>
      <form onsubmit="validateAccess(event)"><div class="form-field"><label for="rfid-number">Numéro de badge</label>
        <input id="rfid-number" class="input" placeholder="Ex. RF-000001" autocomplete="off" required></div>
        <button class="btn" type="submit">Valider l'accès</button></form>
      <div id="access-result" aria-live="polite"></div>
      <div class="access-recent"><h2>Derniers passages</h2>
        ${entries.length ? entries.slice(0, 5).map(item => `<p>${escapeHtml(item.numero_rfid)} · ${statusBadge(item.resultat)} <small>${escapeHtml(item.motif)}</small></p>`).join("") : `<p class="muted">Aucun passage récent.</p>`}
      </div>
    </section></div>`;
}

async function validateAccess(event) {
  event.preventDefault();
  try {
    const number = document.getElementById("rfid-number").value.trim();
    const result = await api("/acces/valider", { method: "POST", body: JSON.stringify({ numero_rfid: number }) });
    document.getElementById("access-result").innerHTML = `<div class="access-result ${result.autorise ? "access-allowed" : "access-refused"}" role="status">
      ${result.autorise ? "ACCÈS AUTORISÉ" : "ACCÈS REFUSÉ"}<small>${escapeHtml(result.motif)}</small></div>`;
    showToast(result.autorise ? "Accès autorisé." : `Accès refusé : ${result.motif}`, result.autorise ? "success" : "error");
  } catch (error) {
    showToast(error.message, "error");
  }
}

function notFoundPage() {
  return `<div class="container"><section class="form-card card" style="text-align:center"><div class="eyebrow">Erreur 404</div>
    <h1>Cette page n'existe pas</h1><p class="muted">Le lien a peut-être changé ou n'est plus disponible.</p><a class="btn" href="#/">Retour à l'accueil</a></section></div>`;
}

function roleAllows(path) {
  if (path.startsWith("/member/")) return role() === "MEMBRE";
  if (path.startsWith("/coach/")) return role() === "COACH";
  if (path.startsWith("/admin/")) return role() === "GESTIONNAIRE";
  return true;
}

async function loadUnreadNotifications() {
  if (!token() || role() === "GESTIONNAIRE") return;
  try {
    const notifications = await api("/notifications");
    unreadCount = notifications.filter(item => !item.lue).length;
  } catch (error) {
    if (error.status !== 401) throw error;
  }
}

async function render() {
  const path = parseRoute();
  const dynamicCoachCourse = path.match(/^\/coach\/courses\/(\d+)$/);
  const knownDynamic = Boolean(dynamicCoachCourse);
  if (path !== "/not-found" && !knownDynamic && !routeNames[path]) {
    navigate("/not-found", true);
    return render();
  }
  if (!roleAllows(path)) {
    showToast(token() ? "Cette page n'est pas autorisée pour votre rôle." : "Connectez-vous pour accéder à cette page.", "error");
    navigate("/login", true);
    return render();
  }
  if (path === "/member/turnstile" || path === "/member/planning" ||
      path === "/member/reservations" || path === "/member/notifications" ||
      path === "/coach/notifications") {
    if (path === "/member/turnstile" && role() !== "MEMBRE") {
      showToast("Cette page n'est pas autorisée pour votre rôle.", "error");
      navigate("/login", true);
      return render();
    }
  }
  try {
    await loadUnreadNotifications();
    let body;
    if (path === "/") body = await homePage(path);
    else if (path === "/login" || path === "/register") body = authPage(path.slice(1));
    else if (path === "/planning" || path === "/member/planning") body = await planningPage(path);
    else if (path === "/member/dashboard") body = await memberDashboard();
    else if (path === "/member/subscription") body = await subscriptionPage();
    else if (path === "/member/reservations") body = await reservationsPage();
    else if (path === "/member/notifications" || path === "/coach/notifications") body = await notificationsPage();
    else if (path === "/coach/courses") body = await coachCourses();
    else if (dynamicCoachCourse) body = await coachCourseDetail(dynamicCoachCourse[1]);
    else if (path === "/admin/dashboard") body = await adminDashboard();
    else if (path === "/admin/members") body = await adminMembers();
    else if (path === "/admin/coaches") body = await adminCoaches();
    else if (path === "/admin/courses") body = await adminCourses();
    else if (path === "/admin/access") body = await accessJournal();
    else if (path === "/admin/turnstile" || path === "/member/turnstile") body = await turnstilePage(path);
    else body = notFoundPage();
    renderShell(path, body);
    if (path === "/admin/courses") syncCourseDefaults();
    if (path === "/planning" || path === "/member/planning") await applyCourseFilters();
  } catch (error) {
    if (error.status === 401) return;
    if (error.status === 403) {
      showToast("Cette page n'est pas autorisée pour votre rôle.", "error");
      navigate("/login");
      return;
    }
    renderShell(path, `<div class="container"><div class="error-banner">${escapeHtml(error.message)}</div></div>`);
  }
}

window.addEventListener("hashchange", () => {
  document.querySelector(".mobile-links")?.classList.remove("open");
  const menuButton = document.querySelector(".menu-toggle");
  menuButton?.setAttribute("aria-expanded", "false");
  menuButton?.setAttribute("aria-label", "Ouvrir le menu");
  if (menuButton) menuButton.textContent = "☰";
  render();
});
window.addEventListener("load", () => {
  if (!location.hash) history.replaceState(null, "", "#/");
});
render();
