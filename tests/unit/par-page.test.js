// D45 — « Suivi par page » : logique pure (src/core/par-page.js). Noms de clients et de pages INVENTÉS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  MAX_PAGE_ID, SANS_PAGE, normaliserPageId, champPageId, pagesDe, pageDe, pageObligatoire, pageParDefaut, validerPageSponsor,
  repartirProrata, calculerParPage, libellePage,
} from '../../src/core/par-page.js';
import { validerOperation, validerSponsorOuvert } from '../../src/core/validation.js';
import { nouvelleOperation } from '../../src/core/operations.js';
import { validerPayload, saisieDeValidation, CHAMPS_PAYLOAD_FACULTATIFS } from '../../src/core/propositions.js';
import { recapCloture } from '../../src/core/sponsors-ouverts.js';

const NOW = 1_800_000_000_000;
const codes = (r, champ = 'pageId') => r.erreurs.filter((e) => e.champ === champ).map((e) => e.code);
const PA = { plateforme: 'facebook', pageId: 'pA', nom: 'Page Alpha', lien: '', principale: true };
const PB = { plateforme: 'instagram', pageId: 'pB', nom: 'Page Beta', lien: '', principale: false };
const clientDe = (pages) => ({ id: 'c1', nom: 'Client Test', pages });

test('normaliserPageId : trim, espaces réduits, non-texte → chaîne vide ; champPageId : {} si vide', () => {
  assert.equal(normaliserPageId('  pA  '), 'pA');
  assert.equal(normaliserPageId('p  A'), 'p A');
  for (const v of [null, undefined, 5, {}, []]) assert.equal(normaliserPageId(v), '');
  assert.deepEqual(champPageId(''), {});
  assert.deepEqual(champPageId('   '), {});
  assert.deepEqual(champPageId(undefined), {});
  assert.deepEqual(champPageId(' pA '), { pageId: 'pA' });
  assert.equal(MAX_PAGE_ID, 64);
});

test('pagesDe / pageDe / pageObligatoire / pageParDefaut', () => {
  assert.deepEqual(pagesDe(null), []);
  assert.deepEqual(pagesDe({}), []);
  assert.deepEqual(pagesDe(clientDe('x')), []);
  assert.equal(pagesDe(clientDe([PA, PB])).length, 2);
  assert.equal(pageDe(clientDe([PA, PB]), ' pb ').nom, 'Page Beta');            // casse et espaces ignorés
  assert.equal(pageDe(clientDe([PA, PB]), 'zz'), null);
  assert.equal(pageDe(clientDe([PA, PB]), ''), null);
  assert.equal(pageObligatoire(clientDe([PA, PB])), true);
  assert.equal(pageObligatoire(clientDe([PA])), false);
  assert.equal(pageObligatoire(clientDe([])), false);
  assert.equal(pageParDefaut(clientDe([PA])), 'pA');
  assert.equal(pageParDefaut(clientDe([PA, PB])), null);
  assert.equal(pageParDefaut(clientDe([])), null);
  assert.equal(libellePage(PA), 'Page Alpha (facebook)');
});

test('validerPageSponsor : obligatoire dès 2 pages, auto à 1, toléré à 0, jamais une page inconnue', () => {
  const deux = clientDe([PA, PB]);
  assert.deepEqual(codes(validerPageSponsor(deux, '')), ['requis']);
  assert.deepEqual(codes(validerPageSponsor(deux, undefined)), ['requis']);
  assert.equal(validerPageSponsor(deux, '', { facultatif: true }).ok, true);        // proposition de l'assistante, ancien historique
  assert.equal(validerPageSponsor(deux, 'pA').ok, true);
  assert.deepEqual(codes(validerPageSponsor(deux, 'zz')), ['valeur_inconnue']);
  assert.deepEqual(codes(validerPageSponsor(deux, 'zz', { facultatif: true })), ['valeur_inconnue']);
  assert.deepEqual(codes(validerPageSponsor(deux, 'x'.repeat(65))), ['trop_long']);
  assert.deepEqual(codes(validerPageSponsor(deux, 5)), ['valeur_inconnue']);
  assert.equal(validerPageSponsor(clientDe([PA]), '').ok, true);                   // 1 page : posée automatiquement par l'appelant
  assert.equal(validerPageSponsor(clientDe([PA]), 'pA').ok, true);
  assert.equal(validerPageSponsor(clientDe([]), '').ok, true);                     // 0 page : « sans page »
  assert.equal(validerPageSponsor(clientDe([]), undefined).ok, true);
  assert.deepEqual(codes(validerPageSponsor(clientDe([]), 'pA')), ['valeur_inconnue']);
});

test('repartirProrata : somme exacte (plus grands restes), plafonnée au poids total, entiers', () => {
  assert.deepEqual(repartirProrata(6500, [23100, 10000, 3600]), { parts: [4091, 1771, 638], nonReparti: 0 });
  assert.deepEqual(repartirProrata(2500, [23100, 10000, 3600]), { parts: [1574, 681, 245], nonReparti: 0 });
  assert.deepEqual(repartirProrata(0, [5, 5]), { parts: [0, 0], nonReparti: 0 });
  assert.deepEqual(repartirProrata(100, [0, 0]), { parts: [0, 0], nonReparti: 100 });          // rien à répartir : on n'invente rien
  assert.deepEqual(repartirProrata(100, [30, 20]), { parts: [30, 20], nonReparti: 50 });       // plafonné à ce qui reste dû
  assert.deepEqual(repartirProrata(10, [-5, 40]), { parts: [0, 10], nonReparti: 0 });          // reste négatif (page payée en trop) = poids 0
  assert.deepEqual(repartirProrata(1, [1, 1, 1]), { parts: [1, 0, 0], nonReparti: 0 });        // égalité : premier
  // gros montants : pas de dépassement d'entier
  const g = repartirProrata(1_000_000_000, [999_999_999, 1_000_000_000, 7]);
  assert.equal(g.parts.reduce((a, b) => a + b, 0), 1_000_000_000);
  for (const p of g.parts) assert.ok(Number.isSafeInteger(p) && p >= 0);
  // entrées non entières : ignorées
  assert.deepEqual(repartirProrata(NaN, [1]), { parts: [0], nonReparti: 0 });
});

// ---------------------------------------------------------------------------------------------------------
const op = (id, o = {}) => ({ id, clientId: 'c1', statut: 'lance', prixDzd: 0, budgetUsdCents: 0, jourExecution: null, ...o });
const lg = (sponsorId, jour, dzd, usdCents) => ({ id: `${sponsorId}_${jour}`, sponsorId, clientId: 'c1', jour, dzd, usdCents, statut: 'confirme' });
const enc = (id, date, montantDzd, o = {}) => ({ id, clientId: 'c1', date, montantDzd, caisse: 'liquide', ...o });
function jeu() {
  return {
    client: clientDe([PA, PB]),
    mois: '2026-12',
    operations: [
      op('o1', { pageId: 'pA', jourExecution: '2026-12-05', prixDzd: 10000, budgetUsdCents: 3800 }),
      op('o2', { pageId: 'pB', statut: 'verifie', jourExecution: '2026-12-10', prixDzd: 4000, budgetUsdCents: 1500 }),
      op('o3', { pageId: 'pA', statut: 'termine', jourExecution: '2026-11-28', prixDzd: 6000, budgetUsdCents: 2200 }),   // autre mois : dû seulement
      op('o4', { pageId: 'pB', statut: 'en_attente', prixDzd: 5000, budgetUsdCents: 1900 }),                           // pas encore réalisé : dû seulement
      op('o5', { pageId: 'pA', statut: 'probleme', jourExecution: '2026-12-06', prixDzd: 7000, budgetUsdCents: 2500 }), // problème : ni dû ni dépensé
      op('o6', { jourExecution: '2026-12-12', prixDzd: 2000, budgetUsdCents: 800 }),                                    // ancien : sans page
      op('o7', { pageId: 'zzz', statut: 'termine', jourExecution: '2026-12-20', prixDzd: 1000, budgetUsdCents: 400 }),  // page retirée de la fiche : sans page
      op('ope_so_1', { pageId: 'pA', jourExecution: '2026-12-15', prixDzd: 9000, budgetUsdCents: 3000 }),               // récapitulatif d'un sponsor ouvert : ignoré (les lignes comptent)
      op('autre', { clientId: 'c2', pageId: 'pA', jourExecution: '2026-12-05', prixDzd: 99999, budgetUsdCents: 99999 }),
    ],
    sponsorsOuverts: [
      { id: 'so_1', clientId: 'c1', pageId: 'pA', statut: 'cloture' },
      { id: 'so_2', clientId: 'c1', pageId: 'pB', statut: 'actif' },
      { id: 'so_3', clientId: 'c1', statut: 'actif' },
      { id: 'so_4', clientId: 'c1', pageId: 'pA', statut: 'annule' },
    ],
    lignes: [
      lg('so_1', '2026-11-30', 3000, 1000), lg('so_1', '2026-12-01', 3500, 1100), lg('so_1', '2026-12-02', 3600, 1200),
      lg('so_2', '2026-12-03', 2000, 700), lg('so_3', '2026-12-04', 500, 200), lg('so_x', '2026-12-06', 100, 50),
      lg('so_4', '2026-12-07', 777, 77),
    ],
    encaissements: [
      enc('e1', '2026-12-08', 3000, { pageId: 'pA' }), enc('e2', '2026-11-20', 1000, { pageId: 'pB' }),
      enc('e3', '2026-12-09', 2000), enc('e4', '2026-11-15', 4000), enc('e5', '2026-12-11', 500, { pageId: 'inconnue' }),
      enc('e6', '2026-12-09', 12345, { clientId: 'c2' }),
    ],
  };
}

test('calculerParPage : dépensé du mois, sponsors, payé du mois, reste dû par page (exemple chiffré à la main)', () => {
  const r = calculerParPage(jeu());
  assert.equal(r.mois, '2026-12');
  assert.equal(r.aDesPages, true);
  const [a, b] = r.cartes;
  assert.equal(a.pageId, 'pA'); assert.equal(b.pageId, 'pB');
  assert.equal(a.nom, 'Page Alpha'); assert.equal(a.plateforme, 'facebook');
  // Dépensé du mois : valeurs RÉELLES (DA et centimes du sponsor / de la ligne), jamais recalculées.
  assert.deepEqual([a.nbSponsors, a.depenseDzd, a.depenseUsdCents], [2, 17100, 6100]);
  assert.deepEqual([b.nbSponsors, b.depenseDzd, b.depenseUsdCents], [2, 6000, 2200]);
  assert.deepEqual([r.sansPage.nbSponsors, r.sansPage.depenseDzd, r.sansPage.depenseUsdCents], [4, 3600, 1450]);
  assert.deepEqual([r.total.nbSponsors, r.total.depenseDzd, r.total.depenseUsdCents], [8, 26700, 9750]);
  // Dû (tous temps) : opérations hors problème, lignes des sponsors non annulés ; récapitulatifs ignorés.
  assert.deepEqual([a.duDzd, b.duDzd, r.sansPage.duDzd, r.total.duDzd], [26100, 11000, 3600, 40700]);
  // Affecté
  assert.deepEqual([a.payeAffecteDzd, b.payeAffecteDzd, r.sansPage.payeAffecteDzd], [3000, 1000, 0]);
  // Non affecté (e3, e4, e5 : page inconnue = non affecté), réparti en lecture seule au prorata de ce qui reste dû
  assert.deepEqual(r.nonAffecte, { totalDzd: 6500, moisDzd: 2500, repartiDzd: 6500, nonRepartiDzd: 0 });
  assert.deepEqual([a.partRepartieDzd, b.partRepartieDzd, r.sansPage.partRepartieDzd], [4091, 1771, 638]);
  assert.deepEqual([a.resteDuDzd, b.resteDuDzd, r.sansPage.resteDuDzd, r.total.resteDuDzd], [19009, 8229, 2962, 30200]);
  // Payé du mois = affecté du mois + part répartie de la part non affectée du mois
  assert.deepEqual([a.payeMoisDzd, b.payeMoisDzd, r.sansPage.payeMoisDzd, r.total.payeMoisDzd], [4574, 681, 245, 5500]);
  assert.equal(r.total.payeMoisDzd, 3000 + 2500);                 // égal à Σ encaissements du client du mois
  assert.equal(r.total.resteDuDzd, 40700 - 3000 - 1000 - 6500);   // égal à dû − tous les encaissements
});

test('calculerParPage : autre mois, mois sans activité, entrées non modifiées', () => {
  const j = jeu();
  const copie = JSON.stringify(j);
  const nov = calculerParPage({ ...j, mois: '2026-11' });
  assert.deepEqual([nov.cartes[0].nbSponsors, nov.cartes[0].depenseDzd, nov.cartes[0].depenseUsdCents], [2, 6000 + 3000, 2200 + 1000]);
  assert.deepEqual([nov.cartes[1].nbSponsors, nov.cartes[1].depenseDzd], [0, 0]);
  assert.equal(nov.total.payeMoisDzd, 1000 + 4000);               // e2 (affecté B) + e4 (non affecté)
  const vide = calculerParPage({ ...j, mois: '2020-01' });
  assert.deepEqual([vide.total.nbSponsors, vide.total.depenseDzd, vide.total.payeMoisDzd], [0, 0, 0]);
  assert.equal(vide.total.resteDuDzd, 30200);                     // le reste dû ne dépend pas du mois
  assert.equal(JSON.stringify(j), copie);
});

test('calculerParPage : client sans page ou page unique ; données illisibles', () => {
  const j = jeu();
  const sans = calculerParPage({ ...j, client: clientDe([]) });
  assert.equal(sans.aDesPages, false);
  assert.equal(sans.cartes.length, 0);
  assert.equal(sans.sansPage.depenseDzd, 26700);
  assert.equal(sans.total.resteDuDzd, 30200);
  const une = calculerParPage({ ...j, client: clientDe([PA]) });
  assert.equal(une.cartes.length, 1);
  assert.equal(une.cartes[0].depenseDzd, 17100);
  assert.equal(une.sansPage.depenseDzd, 6000 + 3600);              // pB n'est plus une page de la fiche
  const rien = calculerParPage({ client: null, mois: '2026-12' });
  assert.deepEqual([rien.total.nbSponsors, rien.total.depenseDzd, rien.total.resteDuDzd, rien.cartes.length], [0, 0, 0, 0]);
  // montants non entiers : comptés pour 0 (jamais NaN)
  const bizarre = calculerParPage({ client: clientDe([PA]), mois: '2026-12', operations: [op('x', { pageId: 'pA', jourExecution: '2026-12-01', prixDzd: 'abc', budgetUsdCents: 1.5 })] });
  assert.deepEqual([bizarre.cartes[0].depenseDzd, bizarre.cartes[0].depenseUsdCents, bizarre.cartes[0].nbSponsors], [0, 0, 1]);
});

test('calculerParPage : paiement en trop → part non répartie, reste dû jamais négatif par la répartition', () => {
  const r = calculerParPage({
    client: clientDe([PA, PB]), mois: '2026-12',
    operations: [op('a', { pageId: 'pA', jourExecution: '2026-12-01', prixDzd: 1000, budgetUsdCents: 400 })],
    encaissements: [enc('e', '2026-12-02', 5000)],
  });
  assert.equal(r.cartes[0].resteDuDzd, 0);
  assert.deepEqual(r.nonAffecte, { totalDzd: 5000, moisDzd: 5000, repartiDzd: 1000, nonRepartiDzd: 4000 });
});

test('libellé : jamais de dollars dans un texte destiné au client — les modules client n\'importent pas par-page.js', () => {
  const dossier = new URL('../../src/', import.meta.url);
  const aVerifier = ['core/message-resultats.js', 'core/modeles-wa.js', 'ui/envoyer-resultats.js', 'core/tracking.js'];
  for (const f of aVerifier) {
    let src = '';
    try { src = readFileSync(new URL(f, dossier), 'utf8'); } catch { continue; }
    assert.ok(!/par-page/.test(src), `${f} ne doit pas dépendre du suivi par page`);
  }
  // aucun fichier tracking / résultats ne lit pageId
  for (const f of readdirSync(new URL('core/', dossier)).filter((x) => /tracking|message-resultats|modeles-wa/.test(x))) {
    assert.ok(!/pageId|par-page/.test(readFileSync(new URL(`core/${f}`, dossier), 'utf8')), `${f}`);
  }
});

// ---------------------------------------------------------------------------------------------------------
// pageId sur les saisies (validation, création, proposition assistante, récapitulatif de clôture)
const saisieOp = (o = {}) => ({ clientId: 'c1', libelle: 'Pack', plateforme: 'meta', prixDzd: 100, budgetUsdCents: 100, tauxAchat: 255, dureeJours: 7, executePar: 'douaa', ...o });
test('validerOperation / validerSponsorOuvert : pageId facultatif ≤ 64 (le lien avec la fiche est contrôlé par validerPageSponsor)', () => {
  assert.equal(validerOperation(saisieOp()).ok, true);
  assert.equal(validerOperation(saisieOp({ pageId: '' })).ok, true);
  assert.equal(validerOperation(saisieOp({ pageId: 'pA' })).ok, true);
  assert.deepEqual(codes(validerOperation(saisieOp({ pageId: 'x'.repeat(65) }))), ['trop_long']);
  assert.deepEqual(codes(validerOperation(saisieOp({ pageId: 5 }))), ['valeur_inconnue']);
  const so = { clientId: 'c1', plateforme: 'meta', executePar: 'douaa', budgetUsdCents: 1000, tauxVente: 357, debut: '2026-12-20' };
  assert.equal(validerSponsorOuvert(so, { today: '2026-12-23' }).ok, true);
  assert.equal(validerSponsorOuvert({ ...so, pageId: 'pA' }, { today: '2026-12-23' }).ok, true);
  assert.deepEqual(codes(validerSponsorOuvert({ ...so, pageId: 'x'.repeat(65) }, { today: '2026-12-23' })), ['trop_long']);
});

test('nouvelleOperation : pageId enregistré (trim) seulement s\'il n\'est pas vide', () => {
  const ctx = { uid: 'u', now: NOW, today: '2026-12-23' };
  assert.equal(nouvelleOperation(saisieOp({ pageId: ' pA ' }), ctx).pageId, 'pA');
  assert.equal('pageId' in nouvelleOperation(saisieOp({ pageId: '' }), ctx), false);
  assert.equal('pageId' in nouvelleOperation(saisieOp(), ctx), false);
});

test('proposition sponsor : pageId facultatif dans le payload, repris à la validation, jamais accepté pour un autre type', () => {
  assert.deepEqual([...CHAMPS_PAYLOAD_FACULTATIFS.sponsor].sort(), ['campagne', 'pageId']);
  const base = { clientId: null, clientNom: 'Boutique Nour', offreId: null, libelle: 'Pack', plateforme: 'meta', prixDzd: 30000, budgetUsdCents: 10000, dureeJours: 7, executePar: 'douaa', note: '' };
  assert.equal(validerPayload('sponsor', base).ok, true);
  assert.equal(validerPayload('sponsor', { ...base, pageId: 'pA' }).ok, true);
  assert.equal(validerPayload('sponsor', { ...base, pageId: '' }).ok, true);
  assert.equal(validerPayload('sponsor', { ...base, pageId: 'x'.repeat(64) }).ok, true);
  assert.equal(validerPayload('sponsor', { ...base, pageId: 'x'.repeat(65) }).ok, false);
  for (const v of [5, null, true, ['a']]) assert.equal(validerPayload('sponsor', { ...base, pageId: v }).ok, false);
  assert.equal(validerPayload('frais', { date: '2026-12-01', categorie: 'autre', libelle: 'x', caisse: 'liquide', montantDzd: 10, montantUsdCents: 0, note: '', pageId: 'pA' }).ok, false);
  const s = saisieDeValidation({ id: 'pa_s', type: 'sponsor', payload: { ...base, pageId: ' pA ' } }, { reglages: { tauxAchat: 255 }, clientId: 'cli_9' });
  assert.equal(s.saisie.pageId, 'pA');
  const sans = saisieDeValidation({ id: 'pa_s', type: 'sponsor', payload: base }, { reglages: { tauxAchat: 255 }, clientId: 'cli_9' });
  assert.equal('pageId' in sans.saisie, false);
});

test('récapitulatif de clôture d\'un sponsor ouvert : garde la page du sponsor', () => {
  const sponsor = { id: 'so_1', clientId: 'c1', clientNom: 'Client Test', plateforme: 'meta', debut: '2026-12-01', fin: '2026-12-02', tauxAchat: 255, executePar: 'douaa', pageId: 'pA' };
  const lignes = [lg('so_1', '2026-12-01', 3500, 1100), lg('so_1', '2026-12-02', 3500, 1100)];
  const r = recapCloture(sponsor, lignes, { today: '2026-12-10', now: NOW });
  assert.equal(r.saisieOperation.pageId, 'pA');
  const r2 = recapCloture({ ...sponsor, pageId: undefined }, lignes, { today: '2026-12-10', now: NOW });
  assert.equal('pageId' in r2.saisieOperation, false);
});
