// =============================================================================
// src/ui/mon-tableau.js — « Mon tableau du jour » (lot 27, ARCHITECTURE §24, D30).
// sectionMonTableau(ctx, tableau, {metier: () => module métier, recharger}) → HTMLElement
//   `tableau` = core/mon-tableau.tableauDuJour(…), calculé à l'OUVERTURE de l'accueil (aucune tâche de fond).
//   Un groupe par sujet, 7 lignes puis « Voir plus » (affichage local : tout est déjà en mémoire, aucune lecture de plus).
//   Chaque ligne est cliquable vers la fiche concernée ; « Relancer » ouvre le message WhatsApp existant (clients-commun).
//   Aucun chiffre de plus en tête de l'accueil : les nombres sont dans les titres de groupes.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { formatDzd } from '../core/money.js';
import { TAILLE_LISTE } from '../core/mon-tableau.js';
import { relancerClient } from './clients-commun.js';

const TONS = { fins: 'alerte', relances: 'alerte', liens: 'info', rappels: 'neutre' };

function texteLigne(g, l) {
  const v = l.vars;
  switch (g.type) {
    case 'fins':
      return { titre: `${v.client} — ${v.libelle}`, detail: v.joursRestants === 0 ? t('tableau.fins.aujourdhui') : t('tableau.fins.dans', { n: v.joursRestants, date: formatDate(v.dernierJour) }) };
    case 'relances':
      return { titre: v.client, detail: v.jours > 0 ? t('afaire.relancer.detail_jours', { montant: C.isoler(formatDzd(v.soldeDzd)), jours: v.jours })
        : t('afaire.relancer.detail', { montant: C.isoler(formatDzd(v.soldeDzd)) }) };
    case 'liens':
      return { titre: `${v.client} — ${v.libelle}`, detail: t('tableau.liens.detail', { plateforme: t(`tableau.plateforme.${v.plateforme}`) }) };
    default:
      return { titre: v.titre, detail: t(`tableau.rappels.niveau.${l.niveau}`) };
  }
}

function groupe(ctx, g, getMetier, recharger) {
  const zone = C.el('div', { class: 'tableau-lignes' });
  const lignes = g.lignes.map((l) => {
    const { titre, detail: det } = texteLigne(g, l);
    // Fin de journée (D41) : « reportée hier » (avec la raison) et « fait aujourd'hui », sans retirer la ligne.
    const detail = l.reporteeHier && l.raisonReport ? `${det} · ${t('fin.raison_detail', { raison: l.raisonReport })}` : det;
    const marque = l.reporteeHier ? C.badge(t('fin.badge.reportee_hier'), 'alerte') : (l.faitAujourdhui ? C.badge(t('fin.badge.fait'), 'succes') : null);
    return C.ligneCliquable({
      titre, detail, badge: marque, ton: l.type === 'rappels' && l.niveau === 'urgent' ? 'danger' : TONS[g.type], lien: l.lien, id: `tableau-${l.id.replace(/[^A-Za-z0-9_-]/g, '_')}`,
      action: g.type === 'relances' && l.client ? { libelle: t('bouton.relancer'), variante: 'secondaire',
        onClick: async () => { if (await relancerClient(ctx, l.client, getMetier())) await recharger(); } } : null,
    });
  });
  let montres = Math.min(TAILLE_LISTE, lignes.length);
  const dessiner = () => {
    C.vider(zone).append(C.liste(lignes.slice(0, montres), { etiquette: t(`tableau.groupe.${g.type}`) }));
    if (montres < lignes.length) {
      const reste = lignes.length - montres;
      zone.append(C.bouton({ libelle: t('commun.voir_plus', { n: Math.min(TAILLE_LISTE, reste) }), variante: 'secondaire', plein: true, id: `tableau-${g.type}-plus`,
        onClick: () => { montres = Math.min(lignes.length, montres + TAILLE_LISTE); dessiner(); } }));
    }
  };
  dessiner();
  return C.el('div', { class: 'tableau-groupe', id: `tableau-${g.type}` },
    C.el('h3', { class: 'tableau-groupe-titre', text: t(`tableau.groupe.${g.type}`, { n: g.total }) }), zone);
}

export function sectionMonTableau(ctx, tableau, { metier, recharger, bilan = null } = {}) {
  return C.carte({
    id: 'mon-tableau', titre: t(ctx.estAdmin ? 'tableau.titre_admin' : 'tableau.titre'),
    enfants: tableau.groupes.length === 0
      ? [C.etatVide({ titre: t('tableau.vide'), texte: t('tableau.vide_detail'), icone: 'check' })]
      : [...tableau.groupes.map((g) => groupe(ctx, g, metier, recharger)), bilan].filter(Boolean),
  });
}
