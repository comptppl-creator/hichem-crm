// « Mon salaire, ma prime » (accueil employé) : le net et la prime du mois, publiés par l'admin, avec une jauge du minimum
// au maximum de la prime et un emoji qui sourit de plus en plus. Aucun classement, aucun score, aucune comparaison.
// Un seul `get` (son propre document) ; une panne de lecture ne bloque jamais l'accueil.
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { formatDzd } from '../core/money.js';
import { jaugePrime, emojiPrime } from '../core/paie-pro.js';

const dzd = (n) => C.isoler(formatDzd(n));

function libelleMois(m) {
  const [a, mm] = String(m).split('-');
  return `${mm}/${a}`;
}

/** Contenu de la carte pour un document `paieEmploye` (pur côté DOM : testable sans réseau). */
export function contenuMaPaie(p) {
  const pct = jaugePrime({ primeDzd: p.primeDzd, minDzd: p.primeMinDzd, maxDzd: p.primeMaxDzd });
  const barre = C.el('div', { class: 'mapaie-barre', id: 'mapaie-barre' });
  barre.style.width = `${pct}%`;
  const publie = p.publieLe?.toMillis ? formatDate(new Date(p.publieLe.toMillis()).toISOString().slice(0, 10)) : '';
  return [
    C.el('p', { class: 'texte-discret', text: t('mapaie.mois', { mois: libelleMois(p.mois) }) }),
    C.el('dl', { class: 'liste-kv', id: 'mapaie-chiffres' },
      C.el('dt', { text: t('mapaie.salaire') }), C.el('dd', { id: 'mapaie-net', text: dzd(p.netDzd) }),
      C.el('dt', { text: t('mapaie.prime') }), C.el('dd', { id: 'mapaie-prime', text: dzd(p.primeDzd) })),
    C.el('div', { class: 'mapaie-jauge', id: 'mapaie-jauge' },
      C.el('span', { class: 'mapaie-emoji', id: 'mapaie-emoji', attrs: { 'aria-hidden': 'true' }, text: emojiPrime(pct) }),
      C.el('div', { class: 'mapaie-piste', attrs: { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct),
        'aria-label': t('mapaie.jauge_label') } }, barre)),
    C.el('div', { class: 'mapaie-bornes' },
      C.el('span', { id: 'mapaie-min', text: t('mapaie.min', { v: dzd(p.primeMinDzd) }) }),
      C.el('span', { id: 'mapaie-max', text: t('mapaie.max', { v: dzd(p.primeMaxDzd) }) })),
    publie ? C.el('p', { class: 'texte-discret', id: 'mapaie-maj', text: t('mapaie.maj', { date: publie }) }) : null,
  ].filter(Boolean);
}

/** Carte de l'accueil employé (null pour l'admin ou un compte sans membre). Remplie après coup, sans bloquer. */
export function carteMaPaie(ctx) {
  if (ctx.estAdmin || !ctx.session?.membre) return null;
  const corps = C.el('div', { class: 'pile' }, C.el('p', { class: 'texte-discret', text: t('commun.chargement') }));
  const carte = C.carte({ id: 'ma-paie', titre: t('mapaie.titre'), enfants: [corps] });
  import('../data/paie-employe.js').then((M) => M.lireMaPaie()).then((p) => {
    C.vider(corps);
    if (!p) { corps.append(C.el('p', { class: 'texte-discret', id: 'mapaie-vide', text: t('mapaie.vide') })); return; }
    corps.append(...contenuMaPaie(p));
  }).catch((e) => { console.warn('ma-paie', e); carte.remove(); });
  return carte;
}
