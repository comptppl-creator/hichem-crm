// « Arrêter et facturer le consommé » : saisie des dollars consommés, aperçu du nouveau prix, puis écriture (data/metier).
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { formatDzd, formatUsd, lireUsdCents, entier } from '../core/money.js';
import { planArret } from '../core/arret-sponsor.js';
import { modaleSaisie } from './clients-commun.js';

const usd = (c) => C.isoler(formatUsd(c));
const dzd = (m) => C.isoler(formatDzd(m));

export async function demanderArret(ctx, { op, metier }) {
  const lignes = await metier.lignesProlongation(op);
  const total = (champ) => [op, ...lignes.filter((l) => l.statut !== 'probleme')].reduce((s, l) => s + entier(l[champ]), 0);
  const champ = C.champ({ nom: 'consomme', libelle: t('arret.consomme'), requis: true, aide: t('arret.formule') });
  champ.input.id = 'arret-consomme';
  champ.input.inputMode = 'decimal';
  const apercu = C.el('p', { class: 'modale-texte', id: 'arret-apercu', attrs: { 'aria-live': 'polite' } });
  champ.input.addEventListener('input', () => {
    const c = lireUsdCents(champ.input.value);
    let p = null;
    try { if (c !== null) p = planArret(op, lignes, c); } catch { /* signalé à la validation */ }
    apercu.textContent = p ? t('arret.apercu', { nouveau: dzd(p.totalNouveau), ancien: dzd(p.totalAncien), baisse: dzd(-p.delta) }) : '';
  });
  const code = () => {
    const c = lireUsdCents(champ.input.value);
    if (c === null) return 'montant_invalide';
    try { planArret(op, lignes, c); return null; } catch (e) { return e.code; }
  };
  return modaleSaisie({
    titre: t('arret.titre', { libelle: op.libelle ?? '' }), champs: [champ], ok: t('arret.confirmer'), danger: true,
    contenu: [C.el('p', { class: 'modale-texte', text: t('arret.info', { prix: dzd(total('prixDzd')), budget: usd(total('budgetUsdCents')) }) }), apercu],
    valider: () => { const e = code(); return e ? [{ champ: 'consomme', code: e, message: t(`erreur.${e}`) }] : []; },
    onValider: async () => {
      const consomme = lireUsdCents(champ.input.value);
      await metier.arreterSponsor(op.id, consomme, (plan, client) => ({
        titre: t('arret.alerte_titre', { client: client.nom ?? '' }),
        texte: t('arret.alerte_texte', {
          libelle: op.libelle ?? '', consomme: formatUsd(consomme), budget: formatUsd(plan.totalBudget),
          ancien: formatDzd(plan.totalAncien), nouveau: formatDzd(plan.totalNouveau), qui: ctx.session?.nom || ctx.session?.email || '',
        }),
      }));
    },
  });
}
