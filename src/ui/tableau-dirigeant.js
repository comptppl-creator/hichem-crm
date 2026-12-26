// =============================================================================
// src/ui/tableau-dirigeant.js — « Tableau de bord » du dirigeant (#/tableau, admin ; ARCHITECTURE §52). Lecture seule.
//   1. Sponsors à contrôler  2. Dossiers en retard  3. Clôture de caisse  4. Activité de l'équipe aujourd'hui
// =============================================================================
import * as C from './composants.js';
import { t, formatDate, formatHeure } from '../i18n/index.js';
import { formatDzd } from '../core/money.js';
import { jourDe } from '../core/dates.js';
import { construireTableau } from '../core/tableau-dirigeant.js';
import { resumeActivite } from '../core/activite.js';
import { listePaginee } from './pagination.js';

const TON = { ecart: 'danger', probleme: 'danger', non_lance: 'alerte', sans_reponse: 'alerte', lance: 'info' };
const lienDe = (x) => (x.typeSponsor === 'sponsorOuvert' ? `#/sponsor-ouvert/${encodeURIComponent(x.id)}`
  : (x.clientId ? `#/clients/${encodeURIComponent(x.clientId)}` : undefined));

function sponsors(id, titre, vide, lignes) {
  const liste = listePaginee({ id: `${id}-liste`, etiquette: titre, items: lignes,
    vide: C.etatVide({ titre: vide, icone: 'check' }),
    rendreLigne: (x) => C.ligneCliquable({ id: `${id}-${x.id}`, titre: x.client, lien: lienDe(x), ton: TON[x.type],
      detail: [t(`dirigeant.motif.${x.type}`), x.ts ? formatDate(jourDe(x.ts)) : ''].filter(Boolean).join(' · ') }) });
  return C.carte({ id, titre: `${titre} (${lignes.length})`, enfants: [liste.el] });
}

function caisse({ creneaux, ecarts }) {
  const argent = (n) => C.isoler(formatDzd(n));
  const lignes = creneaux.map((c) => {
    let texte = c.ouvert ? t('dirigeant.caisse.manque') : t('dirigeant.caisse.pas_encore');
    if (c.fait) texte = t('dirigeant.caisse.fait', { nom: c.comptage.nom ?? '', ecart: argent(c.comptage.ecartDzd) });
    return C.el('li', { class: 'ligne-compteur', id: `dir-caisse-${c.creneau}` },
      C.el('span', { text: t(`cloture.creneau.${c.creneau}`) }), C.el('span', { text: texte }));
  });
  return C.carte({ id: 'dir-caisse', titre: t('cloture.titre'), enfants: [
    C.el('ul', { class: 'liste-compteurs' }, ...lignes),
    C.el('p', { class: 'texte-discret', id: 'dir-ecarts', text: t('dirigeant.caisse.ecarts', { n: ecarts.length }) }),
  ] });
}

function activite(lignes) {
  return C.carte({ id: 'dir-activite', titre: t('dirigeant.activite'), sousTitre: t('dirigeant.activite_aide'), enfants: [
    C.el('ul', { class: 'liste' }, ...lignes.map((l) => C.ligneCliquable({ id: `dir-emp-${l.uid}`, titre: l.nom,
      detail: l.premiereLe === null ? t('dirigeant.activite_aucune')
        : t('dirigeant.activite_ligne', { debut: formatHeure(l.premiereLe), fin: formatHeure(l.derniereLe), min: l.actifMin, n: l.saisies }) }))),
  ] });
}

export async function afficher(conteneur, ctx) {
  let actif = true;
  async function charger() {
    if (!actif) return;
    const entete = () => C.titreEcran(t('dirigeant.titre'), { retour: '#/aujourdhui',
      actions: [C.bouton({ libelle: t('bouton.actualiser'), variante: 'discret', icone: 'rafraichir', onClick: charger, id: 'btn-actualiser-tableau' })] });
    C.actualiser(conteneur, () => [entete(), C.chargement()]);
    try {
      const d = await (await import('../data/tableau-dirigeant.js')).chargerTableauDirigeant(ctx.today());
      if (!actif) return;
      const tb = construireTableau({ now: ctx.now(), today: ctx.today(), reglages: ctx.reglages, ...d });
      C.vider(conteneur).append(entete(),
        sponsors('dir-controle', t('dirigeant.controle'), t('dirigeant.controle_vide'), tb.aControler),
        sponsors('dir-retard', t('dirigeant.retard'), t('dirigeant.retard_vide'), tb.retard),
        caisse(tb.caisse),
        activite(resumeActivite(d.activite, d.utilisateurs)));
    } catch (e) {
      if (!actif) return;
      C.vider(conteneur).append(entete(), C.erreurLisible(e, { reessayer: charger }));
    }
  }
  await charger();
  return () => { actif = false; };
}
