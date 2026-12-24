// src/ui/fete-effets.js — effets de célébration « éclats de zellige » (styles : assets/fete.css).
//   lancerEffets(hote, { niveau: 'tache'|'jour'|'semaine', reduit, rtl }) → arreter()
// Étoiles à huit branches, pétales, losanges et rubans ; transform/opacity seulement (Web Animations),
// aucun minuteur ni boucle. Rythme : élan → éclat → rebond → repos.

export const DUREES = Object.freeze({ tache: 1600, jour: 3500, semaine: 4500 });

const SVG = 'http://www.w3.org/2000/svg';
const VIVES = ['#4F46E5', '#2563EB', '#E9A23B', '#EC6A5E', '#1F9D68', '#818CF8'];
const CLAIRES = ['#A5B4FC', '#93C5FD', '#FFD08A', '#FF9C8F', '#7FD7A8', '#FFFFFF'];
const ETOILE = 'M50 0 64.6 14.6H85.4V35.4L100 50 85.4 64.6V85.4H64.6L50 100 35.4 85.4H14.6V64.6L0 50 14.6 35.4V14.6H35.4Z';
const FORMES = {
  etoile: { d: ETOILE },
  petale: { d: 'M50 0C82 24 84 70 50 100 16 70 18 24 50 0Z' },
  losange: { d: 'M50 4 78 50 50 96 22 50Z' },
  ruban: { d: 'M50 4C84 22 16 38 50 54S84 82 50 96', trait: 15 },
  contour: { d: ETOILE, trait: 1.1 },
  filet: { d: ETOILE, trait: 0.6 },
};

export function lancerEffets(hote, { niveau = 'tache', reduit = false, rtl = false } = {}) {
  const calme = reduit || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!hote || calme || typeof hote.animate !== 'function') return () => {};

  const niv = DUREES[niveau] ? niveau : 'tache';
  const doc = hote.ownerDocument;
  const racine = hote.closest('.fete') || hote.parentElement;
  const carte = racine?.querySelector('.fete-carte');
  const L = hote.clientWidth || globalThis.innerWidth;
  const H = hote.clientHeight || globalThis.innerHeight;
  const etroit = L < 600;
  const sens = rtl ? -1 : 1;
  // Position de repos de la carte (offset* ignore les transformations en cours).
  const c = carte?.offsetWidth
    ? { x: carte.offsetLeft + carte.offsetWidth / 2, y: carte.offsetTop + carte.offsetHeight / 2, l: carte.offsetWidth, h: carte.offsetHeight }
    : { x: L / 2, y: niv === 'tache' ? 60 : H / 2, l: Math.min(L - 32, 380), h: niv === 'tache' ? 80 : 340 };

  const scene = doc.createElement('div');
  scene.className = 'fete-scene';
  scene.setAttribute('aria-hidden', 'true');
  hote.append(scene);
  const animations = [];

  // Aléa reproductible : la composition reste équilibrée d'une fois à l'autre.
  let graine = 7;
  const alea = (a = 0, b = 1) => { graine = (graine * 48271) % 2147483647; return a + (graine / 2147483647) * (b - a); };

  function piece(forme, couleur, taille, x, y, images, options) {
    const boite = doc.createElement('span');
    boite.className = 'fete-piece';
    Object.assign(boite.style, { width: `${taille}px`, height: `${taille}px`, left: `${x - taille / 2}px`, top: `${y - taille / 2}px` });
    const svg = doc.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    const trace = doc.createElementNS(SVG, 'path');
    const { d, trait } = FORMES[forme];
    trace.setAttribute('d', d);
    trace.setAttribute('fill', trait ? 'none' : couleur);
    if (trait) {
      trace.setAttribute('stroke', couleur);
      trace.setAttribute('stroke-width', String(trait));
      trace.setAttribute('stroke-linecap', 'round');
      trace.setAttribute('stroke-linejoin', 'round');
    }
    svg.append(trace);
    boite.append(svg);
    scene.append(boite);
    animations.push(boite.animate(images, { fill: 'both', ...options }));
  }

  const t = (x, y, r = 0, s = 1) => `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${r.toFixed(0)}deg) scale(${s})`;
  const forme = (i) => ['etoile', 'petale', 'losange', 'etoile', 'petale', 'ruban'][i % 6];

  // Éclat : départ du centre (cx, cy), jaillissement, léger rebond, puis repos en tombant.
  function eclat({ cx, cy, n, rx, ry, tailles, couleurs, delai, duree, chute, arc = [0, 360], depart = () => [0, 0] }) {
    for (let i = 0; i < n; i++) {
      const a = ((arc[0] + ((i + alea(0.15, 0.85)) / n) * (arc[1] - arc[0])) * Math.PI) / 180;
      const loin = alea(0.62, 1);
      const [ox, oy] = depart(a);
      const x = ox + Math.cos(a) * rx * loin * sens;
      const y = oy + Math.sin(a) * ry * loin;
      const r = alea(-220, 220) * sens;
      piece(forme(i), couleurs[i % couleurs.length], alea(...tailles), cx, cy, [
        { transform: t(ox, oy, 0, 0.2), opacity: 0, easing: 'cubic-bezier(.12,.8,.3,1)' },
        { transform: t(ox + (x - ox) * 0.3, oy + (y - oy) * 0.3, r * 0.3, 1), opacity: 1, offset: 0.08, easing: 'cubic-bezier(.12,.8,.3,1)' },
        { transform: t(x * 1.06, y * 1.06, r, 1.12), opacity: 1, offset: 0.4, easing: 'ease-in-out' },
        { transform: t(x, y, r * 1.08, 0.95), opacity: 1, offset: 0.55, easing: 'cubic-bezier(.45,0,.8,.6)' },
        { transform: t(x + alea(-20, 20), y + chute * alea(0.5, 1), r * 1.5, 0.7), opacity: 0 },
      ], { delay: delai + alea(0, 90), duration: duree * alea(0.85, 1) });
    }
  }

  // Grande étoile filaire qui s'ouvre derrière la carte et tourne doucement.
  function halo(forme_, couleur, taille, delai, tour, opacite) {
    piece(forme_, couleur, taille, c.x, c.y, [
      { transform: t(0, 0, -50 * tour, 0.2), opacity: 0 },
      { transform: t(0, 0, -4 * tour, 1.07), opacity: opacite, offset: 0.22 },
      { transform: t(0, 0, 0, 0.98), opacity: opacite, offset: 0.32 },
      { transform: t(0, 0, 14 * tour, 1), opacity: opacite },
    ], { delay: delai, duration: DUREES[niv] - delai, easing: 'ease-out' });
  }

  // Élan : des losanges se rassemblent vers le centre juste avant l'éclat.
  function elan(n, couleurs, duree) {
    const rayon = Math.min(L, H) * 0.46;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const deg = (a * 180) / Math.PI + 90;
      piece('losange', couleurs[i % couleurs.length], etroit ? 20 : 28, c.x, c.y, [
        { transform: t(Math.cos(a) * rayon, Math.sin(a) * rayon, deg, 0.4), opacity: 0 },
        { transform: t(Math.cos(a) * rayon * 0.8, Math.sin(a) * rayon * 0.8, deg, 1.1), opacity: 1, offset: 0.35 },
        { transform: t(0, 0, deg, 0.5), opacity: 0 },
      ], { duration: duree, easing: 'cubic-bezier(.6,0,.9,.5)' });
    }
  }

  // Pluie douce de pétales sur toute la largeur.
  function pluie(n, couleurs, delai, duree) {
    for (let i = 0; i < n; i++) {
      const x = ((i + alea(0.1, 0.9)) / n) * L;
      const d = alea(30, 70) * (i % 2 ? 1 : -1);
      const r = alea(-180, 180);
      piece(i % 3 ? 'petale' : 'etoile', couleurs[(i + 2) % couleurs.length], alea(10, 18), x, -20, [
        { transform: t(0, 0, r), opacity: 0 },
        { transform: t(d, H * 0.3, r + 120), opacity: 0.95, offset: 0.3 },
        { transform: t(-d * 0.4, H * 0.65, r + 240), opacity: 0.9, offset: 0.65 },
        { transform: t(d * 0.6, H * 0.95, r + 340), opacity: 0 },
      ], { delay: delai + alea(0, 500), duration: duree * alea(0.8, 1) });
    }
  }

  // Semaine : rosace (étoile + pétales en couronne) qui s'épanouit à un endroit donné.
  function rosace(x, y, rayon, couleur, delai) {
    const duree = 1900;
    piece('etoile', couleur, rayon * 0.62, x, y, [
      { transform: t(0, 0, -90, 0), opacity: 0 },
      { transform: t(0, 0, 10, 1.25), opacity: 1, offset: 0.25 },
      { transform: t(0, 0, 0, 1), opacity: 1, offset: 0.4 },
      { transform: t(0, 0, 45, 0.6), opacity: 0 },
    ], { delay: delai, duration: duree, easing: 'ease-out' });
    const n = etroit ? 8 : 10;
    for (let i = 0; i < n; i++) {
      const deg = (i / n) * 360;
      const a = (deg * Math.PI) / 180;
      const vers = (k, s) => t(Math.cos(a) * rayon * k, Math.sin(a) * rayon * k, deg + 90, s);
      piece('petale', i % 2 ? '#FFFFFF' : couleur, rayon * 0.34, x, y, [
        { transform: vers(0, 0.2), opacity: 0 },
        { transform: vers(1.14, 1.15), opacity: 1, offset: 0.28 },
        { transform: vers(0.96, 0.95), opacity: 1, offset: 0.45 },
        { transform: vers(1.3, 0.4), opacity: 0 },
      ], { delay: delai + 60, duration: duree, easing: 'ease-out' });
    }
  }

  // Semaine : rubans qui montent du bas, des deux côtés.
  function envol(n, couleurs, delai) {
    for (let i = 0; i < n; i++) {
      const x = ((i + alea(0.2, 0.8)) / n) * L;
      const d = alea(20, 60) * (i % 2 ? 1 : -1);
      piece(i % 4 === 3 ? 'etoile' : 'ruban', couleurs[i % couleurs.length], alea(22, 40), x, H + 30, [
        { transform: t(0, 0, d / 3), opacity: 0 },
        { transform: t(d, -H * 0.4, -d / 2), opacity: 1, offset: 0.3 },
        { transform: t(-d * 0.5, -H * 0.75, d / 2), opacity: 0.9, offset: 0.65 },
        { transform: t(d * 0.5, -H * 1.02, -d / 3), opacity: 0 },
      ], { delay: delai + alea(0, 900), duration: alea(1800, 2400), easing: 'ease-out' });
    }
  }

  if (niv === 'tache') {
    // Éventail court qui part du bord du bandeau, surtout vers le bas.
    eclat({
      cx: c.x, cy: c.y, n: etroit ? 12 : 18, rx: etroit ? 34 : 90, ry: 80,
      tailles: [10, 18], couleurs: VIVES, delai: 180, duree: 1150, chute: 40, arc: [-25, 205],
      depart: (a) => [Math.cos(a) * c.l * 0.44 * sens, Math.sin(a) * c.h * 0.45],
    });
  } else if (niv === 'jour') {
    const grand = Math.min(Math.max(c.l, c.h) * 1.5, Math.max(L, H));
    halo('contour', '#4F46E5', grand, 260, sens, 0.3);
    halo('filet', '#E9A23B', grand * 1.22, 330, -sens, 0.55);
    elan(8, VIVES, 320);
    eclat({
      cx: c.x, cy: c.y, n: etroit ? 34 : 54, rx: Math.min(L * 0.48, 460), ry: Math.min(H * 0.44, 380),
      tailles: etroit ? [14, 26] : [16, 34], couleurs: VIVES, delai: 290, duree: 2300, chute: H * 0.18,
    });
    pluie(etroit ? 10 : 20, VIVES, 1300, 1800);
  } else {
    const grand = Math.min(Math.max(c.l, c.h) * 1.55, Math.max(L, H) * 1.05);
    halo('contour', '#FFD08A', grand, 400, sens, 0.55);
    halo('filet', '#A5B4FC', grand * 1.25, 480, -sens, 0.8);
    halo('filet', '#FFFFFF', grand * 1.55, 560, sens, 0.28);
    elan(12, CLAIRES, 450);
    eclat({
      cx: c.x, cy: c.y, n: etroit ? 30 : 48, rx: Math.min(L * 0.48, 540), ry: Math.min(H * 0.46, 420),
      tailles: etroit ? [14, 28] : [18, 38], couleurs: CLAIRES, delai: 420, duree: 2400, chute: H * 0.2,
    });
    // Trois rosaces successives (≥ 0,6 s d'écart : aucun clignotement), hors de la carte autant que possible.
    const r = etroit ? 46 : 92;
    const haut = Math.max(r * 0.9, (c.y - c.h / 2) / 2);
    const bas = H - haut;
    const cote = etroit ? L * 0.2 : Math.max(r * 1.3, (c.x - c.l / 2) / 2);
    const debut = sens > 0 ? cote : L - cote;
    rosace(debut, etroit ? haut : H * 0.3, r, '#FFD08A', 800);
    rosace(L - debut, etroit ? haut * 1.15 : H * 0.42, r * 1.1, '#FF9C8F', 1500);
    rosace(etroit ? L / 2 : debut * 1.15, etroit ? bas : H * 0.74, r * 0.95, '#7FD7A8', 2200);
    envol(etroit ? 12 : 22, CLAIRES, 1900);
  }

  // Mise en mouvement de la carte (CSS). Seuls les effets s'effacent à la fin : la carte peut rester
  // plus longtemps (survol, focus) et ne doit jamais devenir invisible.
  racine?.classList.add('fete-anime');
  animations.push(scene.animate([{ opacity: 1 }, { opacity: 0 }], { delay: DUREES[niv] - 220, duration: 220, fill: 'forwards' }));

  let arrete = false;
  return function arreter() {
    if (arrete) return;
    arrete = true;
    for (const a of animations) a.cancel();
    animations.length = 0;
    scene.remove();
    racine?.classList.remove('fete-anime');
  };
}
