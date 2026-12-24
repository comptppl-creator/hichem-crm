/* =============================================================================
   src/ui/fete-badges.js — Badges de réussite, dessinés en SVG (aucune image externe).

   Famille « écussons » : chaque badge a sa propre silhouette ET sa propre couleur,
   un liseré clair à l'intérieur, un reflet en haut et un emblème blanc.
   Pas encore obtenu : même silhouette, à plat en gris, contour en pointillés et
   petit cadenas. Aucun texte dans le SVG : les noms sont traduits à l'extérieur.
   Uniquement des attributs de présentation (compatible CSP).
   ============================================================================= */

const SVG = 'http://www.w3.org/2000/svg';

export const IDS_BADGES = Object.freeze([
  'premiere-tache', 'cinq-du-jour', 'journee-bouclee', 'semaine-reussie',
  'lanceur', 'verificateur', 'relanceur',
]);

let compteur = 0;

const GRIS = { fond: '#F1F5F9', bord: '#64748B', filet: '#CBD5E1', plein: '#94A3B8', accent: '#B6C2D1', creux: '#E2E8F0' };

function el(nom, attrs = {}) {
  const n = document.createElementNS(SVG, nom);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}

/* Raccourcis d'emblème. `c` = couleurs du badge : plein (blanc), accent, creux (foncé). */
const forme = (d, fill, extra = {}) => el('path', { d, fill, ...extra });
const trait = (d, stroke, largeur, extra = {}) => el('path', {
  d, fill: 'none', stroke, 'stroke-width': largeur,
  'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...extra,
});
const rond = (cx, cy, r, fill, extra = {}) => el('circle', { cx, cy, r, fill, ...extra });

const BADGES = {
  // Rond : une jeune pousse qui sort de terre.
  'premiere-tache': {
    silhouette: 'M60 8a52 52 0 1 1 0 104a52 52 0 1 1 0-104z',
    centre: [60, 60],
    teintes: { clair: '#22A06B', fonce: '#11653E', bord: '#0A4429', accent: '#BFF0D3' },
    emblème: (c) => [
      trait('M60 83V55', c.plein, 7),
      forme('M57 62C40 64 30 54 30 39C47 37 58 46 57 62z', c.plein),
      forme('M63 54C62 37 73 27 91 29C91 45 80 56 63 54z', c.accent),
      forme('M35 90C40 78 80 78 85 90C72 96 48 96 35 90z', c.plein),
    ],
  },
  // Pentagone : cinq pétales autour d'une coche.
  'cinq-du-jour': {
    silhouette: 'M54.7 9.800Q60 6 65.300 9.800L108.500 41.200Q113.800 45 111.800 51.200L95.300 102Q93.300 108 86.800 108H33.200Q26.700 108 24.700 102L8.200 51.200Q6.200 45 11.500 41.200z',
    centre: [60, 63],
    teintes: { clair: '#D97706', fonce: '#A34B00', bord: '#6B3100', accent: '#FFE3A8' },
    emblème: (c) => [
      ...[0, 72, 144, 216, 288].map((a) => forme(
        'M60 52C50 45 48 28 60 27C72 28 70 45 60 52z', c.plein,
        { transform: `rotate(${a} 60 63)` })),
      rond(60, 63, 13.5, c.accent),
      trait('M53.500 63.500l4.500 4.500l8.500-9', c.creux, 4.5),
    ],
  },
  // Bord festonné (soleil) : la boucle de la journée se referme.
  'journee-bouclee': {
    silhouette: 'M60 6Q71 6 76.500 15Q87 13 94.500 21.500Q103.500 27 103 38Q112 45 111 56Q116 66 109 75Q109 87 99.500 93Q95 103 83.500 104Q76 113 65 110.500Q60 115 55 110.500Q44 113 36.500 104Q25 103 20.500 93Q11 87 11 75Q4 66 9 56Q8 45 17 38Q16.500 27 25.500 21.500Q33 13 43.500 15Q49 6 60 6z',
    centre: [60, 60],
    teintes: { clair: '#2F6FEB', fonce: '#1C47B0', bord: '#122E75', accent: '#FFD873' },
    emblème: (c) => [
      trait('M75 34.020A30 30 0 1 1 60 30', c.plein, 8),
      forme('M57 19L75 30.500L58 41z', c.plein),
      rond(60, 60, 17, c.accent),
      trait('M52 60.500l5.500 5.500l11-11.500', c.creux, 5.5),
    ],
  },
  // Blason : sommet atteint, drapeau planté, sept points pour les sept jours.
  'semaine-reussie': {
    silhouette: 'M18 14Q39 16 60 6Q81 16 102 14Q108 14 108 20V55C108 84 89 102 60 114C31 102 12 84 12 55V20Q12 14 18 14z',
    centre: [60, 58],
    teintes: { clair: '#5B52EA', fonce: '#3730A3', bord: '#221C6B', accent: '#FFD873' },
    emblème: (c) => [
      trait('M59 58V27', c.plein, 5),
      forme('M60 26L84 33L60 43z', c.accent),
      forme('M27 77L52 52Q59 46 66 53L93 77z', c.plein),
      forme('M49 55L59 49L70 57L64 61L59 57L54 62z', c.accent),
      ...[[30, 82], [39, 87], [49, 90], [60, 91.5], [71, 90], [81, 87], [90, 82]]
        .map(([x, y]) => rond(x, y, 3.4, c.plein)),
    ],
  },
  // Ogive (pointe vers le haut) : une fusée qui décolle.
  lanceur: {
    silhouette: 'M60 5C88 20 108 45 108 74C108 98 92 110 76 110H44C28 110 12 98 12 74C12 45 32 20 60 5z',
    centre: [60, 68],
    teintes: { clair: '#B43FD0', fonce: '#7B1FA2', bord: '#511269', accent: '#FFC857' },
    emblème: (c) => [
      forme('M47 62L32 77V89L48 80z', c.accent),
      forme('M73 62L88 77V89L72 80z', c.accent),
      forme('M60 24C74 35 79 52 72 82H48C41 52 46 35 60 24z', c.plein),
      rond(60, 52, 8.5, c.creux),
      forme('M50 87H70Q69 99 60 105Q51 99 50 87z', c.accent),
    ],
  },
  // Octogone : une loupe qui contient une coche.
  verificateur: {
    silhouette: 'M37 8H83Q87 8 90 11L109 30Q112 33 112 37V83Q112 87 109 90L90 109Q87 112 83 112H37Q33 112 30 109L11 90Q8 87 8 83V37Q8 33 11 30L30 11Q33 8 37 8z',
    centre: [60, 60],
    teintes: { clair: '#0E8C8C', fonce: '#0B5D66', bord: '#063F46', accent: '#B8F2EC' },
    emblème: (c) => [
      trait('M70 70L89 89', c.plein, 13),
      rond(52, 52, 27, c.accent),
      rond(52, 52, 27, 'none', { stroke: c.plein, 'stroke-width': 7 }),
      trait('M40 53l8.500 8.500L65 44', c.creux, 7.5),
    ],
  },
  // Bulle de discussion : un combiné et la flèche « on rappelle ».
  relanceur: {
    silhouette: 'M32 10H88Q112 10 112 34V66Q112 90 88 90H58L28 113Q22 117 23 109L27 89Q8 84 8 66V34Q8 10 32 10z',
    centre: [60, 52],
    teintes: { clair: '#D9486B', fonce: '#A8234B', bord: '#741333', accent: '#FFD9A0' },
    emblème: (c) => [
      forme('M36 29Q41 24 45 29L52 39Q54 43 50 46L47 49Q52 61 64 67L68 63Q71 60 75 62L85 68Q89 72 85 76Q77 85 66 81Q40 71 31 47Q28 37 36 29z', c.plein),
      trait('M58 34C73 24 90 33 88 50', c.accent, 6.5),
      forme('M79 46L97.500 46.500L87.500 61z', c.accent),
    ],
  },
};

/* Identifiant inconnu : hexagone neutre avec un nœud de ruban. */
const DEFAUT = {
  silhouette: 'M55 8Q60 5 65 8L104 31Q108 34 108 39V81Q108 86 104 89L65 112Q60 115 55 112L16 89Q12 86 12 81V39Q12 34 16 31z',
  centre: [60, 60],
  teintes: { clair: '#64748B', fonce: '#475569', bord: '#1E293B', accent: '#CBD5E1' },
  emblème: (c) => [
    forme('M49 62L39 90L50 85L57 94L62 66z', c.accent),
    forme('M71 62L81 90L70 85L63 94L58 66z', c.accent),
    rond(60, 50, 23, c.plein),
    rond(60, 50, 11, c.creux),
  ],
};

/** Réduit la silhouette autour de son centre (pour le liseré intérieur). */
const reduire = ([x, y], k) => `translate(${x} ${y}) scale(${k}) translate(${-x} ${-y})`;

function cadenas() {
  const g = el('g', { class: 'fete-cadenas', transform: 'translate(20.16 20.16) scale(.82)' });
  g.append(
    rond(96, 96, 21, '#FFFFFF', { stroke: GRIS.bord, 'stroke-width': 3 }),
    trait('M89 95V90a7 7 0 0 1 14 0V95', '#475569', 4),
    el('rect', { x: 85, y: 93, width: 22, height: 16, rx: 4, fill: '#475569' }),
    rond(96, 101, 3, '#FFFFFF'),
  );
  return g;
}

export function dessinerBadge(id, { obtenu = true, taille = 96 } = {}) {
  const connu = Object.hasOwn(BADGES, id);
  const badge = connu ? BADGES[id] : DEFAUT;
  const { silhouette, centre, teintes } = badge;

  const svg = el('svg', {
    viewBox: '0 0 120 120', width: taille, height: taille,
    class: 'fete-svg', 'aria-hidden': 'true', focusable: 'false',
  });

  if (!obtenu) {
    svg.append(
      forme(silhouette, GRIS.fond, {
        stroke: GRIS.bord, 'stroke-width': 3.5, 'stroke-dasharray': '8 6', 'stroke-linejoin': 'round',
      }),
      forme(silhouette, 'none', { stroke: GRIS.filet, 'stroke-width': 2.5, transform: reduire(centre, 0.85) }),
    );
    const g = el('g');
    g.append(...badge.emblème({ plein: GRIS.plein, accent: GRIS.accent, creux: GRIS.creux }));
    svg.append(g, cadenas());
    return svg;
  }

  compteur += 1;
  const degrade = `fete-deg-${compteur}-${Math.random().toString(36).slice(2, 7)}`;
  const defs = el('defs');
  const lineaire = el('linearGradient', { id: degrade, x1: 0, y1: 0, x2: 0.4, y2: 1 });
  lineaire.append(
    el('stop', { offset: '0', 'stop-color': teintes.clair }),
    el('stop', { offset: '1', 'stop-color': teintes.fonce }),
  );
  defs.append(lineaire);

  const emblème = el('g');
  emblème.append(...badge.emblème({ plein: '#FFFFFF', accent: teintes.accent, creux: teintes.bord }));

  svg.append(
    defs,
    forme(silhouette, `url(#${degrade})`, { stroke: teintes.bord, 'stroke-width': 4, 'stroke-linejoin': 'round' }),
    // Reflet : la moitié haute du liseré est plus lumineuse.
    forme(silhouette, 'none', {
      stroke: '#FFFFFF', 'stroke-opacity': 0.45, 'stroke-width': 2.5, transform: reduire(centre, 0.86),
    }),
    emblème,
  );
  return svg;
}
