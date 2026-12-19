// Observations publicitaires (lot 18, mode observation) : schéma, id déterministe, créneaux d'Alger,
// fraîcheur, comparaison CRM ↔ plateforme à périmètre compatible, alertes confirmées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAMPS_OBS, CHAMPS_OBLIGATOIRES_OBS, STATUTS_PLATEFORME, QUALITES_OBS, MAX_CENTS_OBS, TYPES_RESULTAT,
  creneauDe, msCreneau, idObservation, creneauPrevu, dernierCreneauAttendu, validerObservation, fraicheur,
  budgetCrm, comparerBudget, depenseCrmSponsorOuvert, comparerDepense, formatMontantDevise,
  derniereParSponsor, problemesConfirmes, trierObservations,
} from '../../src/core/observations-pub.js';

// 19/12/2026 11:20 à Alger = 10:20 UTC
const H = 3_600_000;
const ms = (j, h, m = 0) => Date.UTC(Number(j.slice(0, 4)), Number(j.slice(5, 7)) - 1, Number(j.slice(8, 10)), h - 1, m);
const NOW = ms('2026-12-19', 11, 20);

const obs = (over = {}) => ({
  sponsorId: 'so_abc', sponsorType: 'ouvert', plateforme: 'meta', comptePubId: 'pub_1', compteExterne: 'act_123',
  campagneId: '120200001', annonceId: null, statutPlateforme: 'actif', budgetType: 'quotidien', budgetCents: 1000,
  devise: 'USD', depenseCents: 850, resultats: 12, periodeDu: '2026-12-19', periodeAu: '2026-12-19',
  collecteLe: ms('2026-12-19', 11, 5), creneau: '2026121911', qualite: 'complete', source: 'assistant',
  createdAt: ms('2026-12-19', 11, 5), createdBy: 'u_assistant', ...over,
});
const codes = (r) => r.erreurs.map((e) => `${e.champ}:${e.code}`);

// ---------------------------------------------------------------------------
// Créneaux et id
// ---------------------------------------------------------------------------
test('creneauDe : heure d\'Alger (UTC+1), format AAAAMMJJHH', () => {
  assert.equal(creneauDe(ms('2026-12-19', 9, 0)), '2026121909');
  assert.equal(creneauDe(ms('2026-12-19', 0, 30)), '2026121900');   // 23:30 UTC la veille
  assert.equal(creneauDe(Date.UTC(2026, 11, 31, 23, 10)), '2027010100'); // passage d'année
  assert.equal(creneauDe(NaN), null);
  assert.equal(creneauDe('x'), null);
});

test('msCreneau : inverse de creneauDe ; null si invalide (jour inexistant, heure 24)', () => {
  assert.equal(msCreneau('2026121909'), ms('2026-12-19', 9));
  assert.equal(creneauDe(msCreneau('2026121913')), '2026121913');
  assert.equal(msCreneau('2026023009'), null);
  assert.equal(msCreneau('2026121924'), null);
  assert.equal(msCreneau('20261219'), null);
  assert.equal(msCreneau(null), null);
});

test('idObservation : {sponsorId}_{creneau}, déterministe ; refus des ids invalides', () => {
  assert.equal(idObservation('so_abc', '2026121909'), 'so_abc_2026121909');
  assert.equal(idObservation('so_abc', '2026121909'), idObservation('so_abc', '2026121909'));
  assert.equal(idObservation('so/abc', '2026121909'), null);
  assert.equal(idObservation('', '2026121909'), null);
  assert.equal(idObservation('so_abc', '2026-12-19'), null);
});

test('creneauPrevu : 09, 11 ou 13 h d\'Alger, fenêtre de 2 h ; hors fenêtre → null', () => {
  assert.equal(creneauPrevu(ms('2026-12-19', 9, 0)), '2026121909');
  assert.equal(creneauPrevu(ms('2026-12-19', 10, 59)), '2026121909');
  assert.equal(creneauPrevu(ms('2026-12-19', 11, 0)), '2026121911');
  assert.equal(creneauPrevu(ms('2026-12-19', 14, 30)), '2026121913');
  assert.equal(creneauPrevu(ms('2026-12-19', 15, 0)), null);
  assert.equal(creneauPrevu(ms('2026-12-19', 8, 59)), null);
});

test('dernierCreneauAttendu : dernier créneau passé depuis au moins la marge (60 min)', () => {
  assert.equal(dernierCreneauAttendu(ms('2026-12-19', 11, 20)).creneau, '2026121909'); // 11 h + 60 min pas encore atteint
  assert.equal(dernierCreneauAttendu(ms('2026-12-19', 12, 0)).creneau, '2026121911');  // pile à la marge : inclus
  assert.equal(dernierCreneauAttendu(ms('2026-12-19', 20, 0)).creneau, '2026121913');
  assert.equal(dernierCreneauAttendu(ms('2026-12-19', 9, 30)).creneau, '2026121813');  // avant 10 h : la veille 13 h
  assert.equal(dernierCreneauAttendu(ms('2027-01-01', 0, 10)).creneau, '2026123113');
  assert.equal(dernierCreneauAttendu(ms('2026-12-19', 9, 30), { margeMin: 0 }).creneau, '2026121909');
  assert.equal(dernierCreneauAttendu(NaN), null);
});

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------
test('validerObservation : document complet valide, id cohérent', () => {
  const r = validerObservation(obs(), { id: 'so_abc_2026121911', now: NOW });
  assert.deepEqual(r.erreurs, []);
  assert.equal(r.ok, true);
});

test('validerObservation : champs obligatoires (null permis quand prévu) et champs inconnus refusés', () => {
  for (const champ of CHAMPS_OBLIGATOIRES_OBS) {
    const d = obs(); delete d[champ];
    assert.ok(codes(validerObservation(d, { now: NOW })).includes(`${champ}:requis`), champ);
  }
  assert.ok(codes(validerObservation(obs({ secret: 'x' }), { now: NOW })).includes('secret:champ_inconnu'));
  assert.ok(CHAMPS_OBLIGATOIRES_OBS.every((c) => CHAMPS_OBS.includes(c)));
  // Facultatifs absents : valide
  assert.equal(validerObservation(obs(), { now: NOW }).ok, true);
  assert.equal(validerObservation(obs({ typeResultat: 'messages', erreur: null }), { now: NOW }).ok, true);
  assert.equal(validerObservation(null, { now: NOW }).ok, false);
});

test('validerObservation : listes fermées (plateforme, type, statut, qualité, source, type de budget)', () => {
  const cas = { plateforme: 'snap', sponsorType: 'client', statutPlateforme: 'supprime', qualite: 'bonne', source: 'equipe', budgetType: 'mensuel' };
  for (const [champ, v] of Object.entries(cas)) {
    assert.ok(codes(validerObservation(obs({ [champ]: v }), { now: NOW })).includes(`${champ}:valeur_invalide`), champ);
  }
  for (const s of STATUTS_PLATEFORME) assert.equal(validerObservation(obs({ statutPlateforme: s }), { now: NOW }).ok, true, s);
  for (const q of QUALITES_OBS.filter((x) => x !== 'erreur')) assert.equal(validerObservation(obs({ qualite: q }), { now: NOW }).ok, true, q);
  assert.equal(validerObservation(obs({ source: 'admin' }), { now: NOW }).ok, true);
});

test('validerObservation : montants entiers bornés, jamais décimaux ni négatifs', () => {
  for (const champ of ['budgetCents', 'depenseCents', 'resultats']) {
    assert.ok(codes(validerObservation(obs({ [champ]: 10.5 }), { now: NOW })).includes(`${champ}:entier_attendu`), champ);
    assert.ok(codes(validerObservation(obs({ [champ]: -1 }), { now: NOW })).includes(`${champ}:hors_bornes`), champ);
    assert.ok(codes(validerObservation(obs({ [champ]: '100' }), { now: NOW })).includes(`${champ}:entier_attendu`), champ);
  }
  assert.ok(codes(validerObservation(obs({ budgetCents: MAX_CENTS_OBS + 1 }), { now: NOW })).includes('budgetCents:hors_bornes'));
  assert.equal(validerObservation(obs({ budgetCents: MAX_CENTS_OBS, depenseCents: 0, resultats: 0 }), { now: NOW }).ok, true);
  // null permis (donnée non lue)
  assert.equal(validerObservation(obs({ depenseCents: null, resultats: null, qualite: 'partielle' }), { now: NOW }).ok, true);
});

test('validerObservation : type de budget et montant vont ensemble', () => {
  assert.ok(codes(validerObservation(obs({ budgetType: null }), { now: NOW })).includes('budgetType:incoherent'));
  assert.ok(codes(validerObservation(obs({ budgetCents: null }), { now: NOW })).includes('budgetType:incoherent'));
  assert.equal(validerObservation(obs({ budgetType: null, budgetCents: null, qualite: 'partielle' }), { now: NOW }).ok, true);
});

test('validerObservation : devise ISO en 3 majuscules', () => {
  for (const d of ['usd', 'US', 'USDT', '', null, 'U$D']) {
    assert.ok(codes(validerObservation(obs({ devise: d }), { now: NOW })).includes('devise:valeur_invalide'), String(d));
  }
  assert.equal(validerObservation(obs({ devise: 'EUR' }), { now: NOW }).ok, true);
});

test('validerObservation : identifiants (sponsor, compte CRM, compte externe, campagne, annonce)', () => {
  assert.ok(codes(validerObservation(obs({ sponsorId: 'a/b' }), { now: NOW })).includes('sponsorId:valeur_invalide'));
  assert.ok(codes(validerObservation(obs({ comptePubId: 'x y' }), { now: NOW })).includes('comptePubId:valeur_invalide'));
  assert.ok(codes(validerObservation(obs({ compteExterne: 'act 1' }), { now: NOW })).includes('compteExterne:valeur_invalide'));
  assert.ok(codes(validerObservation(obs({ campagneId: 'x'.repeat(65) }), { now: NOW })).includes('campagneId:valeur_invalide'));
  assert.ok(codes(validerObservation(obs({ annonceId: 12 }), { now: NOW })).includes('annonceId:valeur_invalide'));
  assert.equal(validerObservation(obs({ comptePubId: null, compteExterne: null, campagneId: null, annonceId: 'ad:1.2-3' }), { now: NOW }).ok, true);
});

test('validerObservation : période (jours, du ≤ au, jamais après le jour de collecte)', () => {
  assert.ok(codes(validerObservation(obs({ periodeDu: '2026-12-20', periodeAu: '2026-12-19' }), { now: NOW })).includes('periodeAu:avant_debut'));
  assert.ok(codes(validerObservation(obs({ periodeDu: '19/12/2026' }), { now: NOW })).includes('periodeDu:date_invalide'));
  assert.ok(codes(validerObservation(obs({ periodeAu: '2026-12-20' }), { now: NOW })).includes('periodeAu:apres_collecte'));
  assert.equal(validerObservation(obs({ periodeDu: '2026-12-01', periodeAu: '2026-12-18' }), { now: NOW }).ok, true);
});

test('validerObservation : collecte dans la fenêtre de 2 h du créneau, jamais dans le futur', () => {
  assert.ok(codes(validerObservation(obs({ collecteLe: ms('2026-12-19', 13, 1) }), { now: NOW + 3 * H })).includes('collecteLe:hors_creneau'));
  assert.ok(codes(validerObservation(obs({ collecteLe: ms('2026-12-19', 10, 59) }), { now: NOW })).includes('collecteLe:hors_creneau'));
  assert.ok(codes(validerObservation(obs({ creneau: '2026121924' }), { now: NOW })).includes('creneau:valeur_invalide'));
  const futur = ms('2026-12-19', 11, 40);
  assert.ok(codes(validerObservation(obs({ collecteLe: futur }), { now: NOW })).includes('collecteLe:futur'));
  assert.equal(validerObservation(obs({ collecteLe: ms('2026-12-19', 11, 24) }), { now: NOW }).ok, true); // ≤ 5 min d'avance
  assert.ok(codes(validerObservation(obs({ collecteLe: 1.5 }), { now: NOW })).includes('collecteLe:date_invalide'));
});

test('validerObservation : id ≠ sponsorId_creneau refusé', () => {
  assert.ok(codes(validerObservation(obs(), { id: 'so_abc_2026121909', now: NOW })).includes('id:incoherent'));
  assert.ok(codes(validerObservation(obs(), { id: 'autre', now: NOW })).includes('id:incoherent'));
});

test('validerObservation : qualité « erreur » ⇒ aucun chiffre ; message d\'erreur borné', () => {
  assert.ok(codes(validerObservation(obs({ qualite: 'erreur' }), { now: NOW })).includes('qualite:chiffres_interdits'));
  assert.equal(validerObservation(obs({ qualite: 'erreur', budgetType: null, budgetCents: null, depenseCents: null, resultats: null, erreur: 'Délai dépassé' }), { now: NOW }).ok, true);
  assert.ok(codes(validerObservation(obs({ erreur: 'x'.repeat(301) }), { now: NOW })).includes('erreur:trop_long'));
  assert.ok(codes(validerObservation(obs({ typeResultat: 'x'.repeat(41) }), { now: NOW })).includes('typeResultat:valeur_invalide'));
});

test('validerObservation : typeResultat dans une LISTE FERMÉE (jamais de texte libre publiable chez le client)', () => {
  assert.ok(TYPES_RESULTAT.length >= 5 && TYPES_RESULTAT.includes('messages') && TYPES_RESULTAT.includes('autre'));
  for (const k of TYPES_RESULTAT) assert.equal(validerObservation(obs({ typeResultat: k }), { now: NOW }).ok, true, k);
  for (const x of ['Appelez le 0555 00 00 00', 'Messages', 'messages ', 'promo -50%', '', 42]) {
    assert.ok(codes(validerObservation(obs({ typeResultat: x }), { now: NOW })).includes('typeResultat:valeur_invalide'), String(x));
  }
  assert.equal(validerObservation(obs({ typeResultat: null }), { now: NOW }).ok, true);
});

test('validerObservation : métadonnées (createdBy texte, createdAt instant plausible)', () => {
  assert.ok(codes(validerObservation(obs({ createdBy: '' }), { now: NOW })).includes('createdBy:requis'));
  assert.ok(codes(validerObservation(obs({ createdAt: 100 }), { now: NOW })).includes('createdAt:date_invalide'));
});

// ---------------------------------------------------------------------------
// Fraîcheur
// ---------------------------------------------------------------------------
test('fraicheur : à jour / périmée / jamais, selon le dernier créneau attendu', () => {
  assert.equal(fraicheur(null, NOW).etat, 'jamais');
  assert.equal(fraicheur(obs({ collecteLe: 'x' }), NOW).etat, 'jamais');
  // 11:20 → attendu 09 h ; collecte 11:05 → à jour
  const a = fraicheur(obs(), NOW);
  assert.equal(a.etat, 'a_jour'); assert.equal(a.ageMin, 15); assert.equal(a.attendu, '2026121909');
  // collecte 09:05 : encore à jour à 11:20 (créneau 11 h pas encore dû), périmée à 12:00
  const o9 = obs({ collecteLe: ms('2026-12-19', 9, 5), creneau: '2026121909' });
  assert.equal(fraicheur(o9, NOW).etat, 'a_jour');
  assert.equal(fraicheur(o9, ms('2026-12-19', 12, 0)).etat, 'perime');
  // collecte la veille 13:10 : à jour jusqu'à 10 h, périmée après
  const veille = obs({ collecteLe: ms('2026-12-18', 13, 10), creneau: '2026121813' });
  assert.equal(fraicheur(veille, ms('2026-12-19', 9, 59)).etat, 'a_jour');
  assert.equal(fraicheur(veille, ms('2026-12-19', 10, 0)).etat, 'perime');
  // La plus récente d'une liste
  assert.equal(fraicheur([veille, obs()], NOW).etat, 'a_jour');
  assert.equal(fraicheur([], NOW).etat, 'jamais');
});

// ---------------------------------------------------------------------------
// Comparaison CRM ↔ plateforme
// ---------------------------------------------------------------------------
const so = {
  id: 'so_abc', statut: 'actif', paliers: [
    { du: '2026-12-01', budgetUsdCents: 1000, tauxVente: 357, parUid: 'u', le: 1 },
    { du: '2026-12-20', budgetUsdCents: 1500, tauxVente: 357, parUid: 'u', le: 2 },
  ],
};
const op = { id: 'ope_1', budgetUsdCents: 5000, dureeJours: 5 };

test('budgetCrm : sponsor ouvert = budget quotidien USD du jour ; sponsoring = budget total USD', () => {
  assert.deepEqual(budgetCrm(so, 'ouvert', '2026-12-19'), { type: 'quotidien', cents: 1000, devise: 'USD' });
  assert.deepEqual(budgetCrm(so, 'ouvert', '2026-12-20'), { type: 'quotidien', cents: 1500, devise: 'USD' });
  assert.deepEqual(budgetCrm(op, 'operation', '2026-12-19'), { type: 'total', cents: 5000, devise: 'USD' });
  assert.equal(budgetCrm(null, 'ouvert', '2026-12-19'), null);
  assert.equal(budgetCrm({ paliers: [] }, 'ouvert', '2026-12-19'), null);
  assert.equal(budgetCrm({ budgetUsdCents: 1.5 }, 'operation', '2026-12-19'), null);
  assert.equal(budgetCrm(op, 'autre', '2026-12-19'), null);
});

test('comparerBudget : même type, même devise ⇒ écart signé en centimes et en %', () => {
  const crm = budgetCrm(so, 'ouvert', '2026-12-19');
  assert.deepEqual(comparerBudget(obs(), crm), { comparable: true, ecart: { cents: 0, pourcent: 0, sens: 'egal' }, motif: null, crmCents: 1000, plateformeCents: 1000 });
  const r = comparerBudget(obs({ budgetCents: 1200 }), crm);
  assert.equal(r.comparable, true); assert.deepEqual(r.ecart, { cents: 200, pourcent: 20, sens: 'plus' });
  const m = comparerBudget(obs({ budgetCents: 333 }), crm);
  assert.deepEqual(m.ecart, { cents: -667, pourcent: -67, sens: 'moins' });
  // CRM à 0 : pas de pourcentage inventé
  assert.deepEqual(comparerBudget(obs({ budgetCents: 100 }), { type: 'quotidien', cents: 0, devise: 'USD' }).ecart, { cents: 100, pourcent: null, sens: 'plus' });
});

test('comparerBudget : jamais de conclusion hors périmètre compatible (motifs)', () => {
  const crm = { type: 'quotidien', cents: 1000, devise: 'USD' };
  const motif = (o, c = crm) => { const r = comparerBudget(o, c); assert.equal(r.comparable, false); assert.equal(r.ecart, null); return r.motif; };
  assert.equal(motif(null), 'aucune_observation');
  assert.equal(motif(obs({ qualite: 'erreur', budgetType: null, budgetCents: null, depenseCents: null, resultats: null })), 'qualite_erreur');
  assert.equal(motif(obs({ budgetType: null, budgetCents: null, qualite: 'partielle' })), 'budget_plateforme_absent');
  assert.equal(motif(obs(), null), 'budget_crm_absent');
  assert.equal(motif(obs({ budgetType: 'total' })), 'type_budget_different');
  assert.equal(motif(obs({ devise: 'EUR' })), 'devise_differente');
  assert.equal(motif(obs({ budgetCents: 1.5 })), 'observation_invalide');
});

test('depenseCrmSponsorOuvert : somme des jours de la période ; complet seulement si chaque jour existe', () => {
  const lignes = [
    { jour: '2026-12-16', usdCents: 900 }, { jour: '2026-12-17', usdCents: 1000 }, { jour: '2026-12-18', usdCents: 1100 },
    { jour: '2026-12-10', usdCents: 5000 },
  ];
  assert.deepEqual(depenseCrmSponsorOuvert(lignes, '2026-12-16', '2026-12-18'), { cents: 3000, du: '2026-12-16', au: '2026-12-18', complet: true, devise: 'USD', nbJours: 3 });
  const inc = depenseCrmSponsorOuvert(lignes, '2026-12-16', '2026-12-19');
  assert.equal(inc.complet, false); assert.equal(inc.cents, 3000);
  assert.equal(depenseCrmSponsorOuvert(lignes, '2026-12-19', '2026-12-16'), null);
  assert.equal(depenseCrmSponsorOuvert(null, '2026-12-16', '2026-12-16').complet, false);
});

test('comparerDepense : même période exacte, même devise, jours CRM complets', () => {
  const crm = { cents: 3000, du: '2026-12-16', au: '2026-12-18', complet: true, devise: 'USD' };
  const o = obs({ periodeDu: '2026-12-16', periodeAu: '2026-12-18', depenseCents: 3150, qualite: 'periodee' });
  const r = comparerDepense(o, crm);
  assert.equal(r.comparable, true); assert.deepEqual(r.ecart, { cents: 150, pourcent: 5, sens: 'plus' });
  const motif = (x, c = crm) => { const v = comparerDepense(x, c); assert.equal(v.comparable, false); assert.equal(v.ecart, null); return v.motif; };
  assert.equal(motif(obs({ periodeDu: '2026-12-17', periodeAu: '2026-12-18' })), 'periode_differente');
  assert.equal(motif(o, { ...crm, complet: false }), 'periode_incomplete');
  assert.equal(motif(obs({ ...o, depenseCents: null, qualite: 'partielle' })), 'depense_plateforme_absente');
  assert.equal(motif(o, null), 'depense_crm_absente');
  assert.equal(motif(obs({ ...o, devise: 'EUR' })), 'devise_differente');
  assert.equal(motif(obs({ ...o, qualite: 'erreur', budgetType: null, budgetCents: null, depenseCents: null, resultats: null })), 'qualite_erreur');
});

// ---------------------------------------------------------------------------
// Affichage, regroupement, alertes
// ---------------------------------------------------------------------------
test('formatMontantDevise : USD comme ailleurs, autres devises avec leur code, null → tiret', () => {
  assert.equal(formatMontantDevise(1000, 'USD'), '10,00\u00a0$');
  assert.equal(formatMontantDevise(123456, 'EUR'), '1\u00a0234,56\u00a0EUR');
  assert.equal(formatMontantDevise(-250, 'EUR'), '-2,50\u00a0EUR');
  assert.equal(formatMontantDevise(null, 'USD'), '—');
});

test('trierObservations et derniereParSponsor : la plus récente collecte gagne (puis l\'id)', () => {
  const a = obs({ id: 'so_abc_2026121909', collecteLe: ms('2026-12-19', 9, 5) });
  const b = obs({ id: 'so_abc_2026121911' });
  const c = obs({ id: 'so_x_2026121909', sponsorId: 'so_x', collecteLe: ms('2026-12-19', 9, 1) });
  assert.deepEqual(trierObservations([a, c, b]).map((x) => x.id), ['so_abc_2026121911', 'so_abc_2026121909', 'so_x_2026121909']);
  const m = derniereParSponsor([a, b, c, null]);
  assert.equal(m.get('so_abc').id, 'so_abc_2026121911');
  assert.equal(m.get('so_x').id, 'so_x_2026121909');
  assert.equal(m.size, 2);
});

test('problemesConfirmes : compte désactivé / annonce refusée sur la DERNIÈRE observation lisible seulement', () => {
  const refus = obs({ id: 'so_abc_2026121911', statutPlateforme: 'refuse' });
  const ancienRefus = obs({ id: 'so_y_2026121909', sponsorId: 'so_y', statutPlateforme: 'refuse', collecteLe: ms('2026-12-19', 9, 5) });
  const yActif = obs({ id: 'so_y_2026121911', sponsorId: 'so_y', statutPlateforme: 'actif' });
  const desac = obs({ id: 'so_z_2026121911', sponsorId: 'so_z', statutPlateforme: 'desactive', sponsorType: 'operation' });
  const erreur = obs({ id: 'so_e_2026121911', sponsorId: 'so_e', statutPlateforme: 'desactive', qualite: 'erreur', budgetType: null, budgetCents: null, depenseCents: null, resultats: null });
  const r = problemesConfirmes([refus, ancienRefus, yActif, desac, erreur]);
  assert.deepEqual(r.map((p) => `${p.sponsorId}:${p.probleme}`).sort(), ['so_abc:refuse', 'so_z:desactive']);
  assert.equal(r.find((p) => p.sponsorId === 'so_z').sponsorType, 'operation');
  assert.deepEqual(problemesConfirmes(null), []);
});

test('alertesAutomatiques : alerte « obs » à id stable pour un refus / une désactivation confirmés, visible par l\'équipe', async () => {
  const { alertesAutomatiques } = await import('../../src/core/alertes.js');
  const observations = [
    obs({ id: 'so_abc_2026121911', statutPlateforme: 'refuse', campagneId: 'c1' }),
    obs({ id: 'ope_9_2026121911', sponsorId: 'ope_9', sponsorType: 'operation', statutPlateforme: 'desactive', plateforme: 'tiktok' }),
    obs({ id: 'so_ok_2026121911', sponsorId: 'so_ok' }),
  ];
  const r = alertesAutomatiques({ today: '2026-12-19', now: NOW, observations }).filter((a) => a.type === 'observation');
  assert.deepEqual(r.map((a) => a.id).sort(), ['auto_observation_ope_9', 'auto_observation_so_abc']);
  const a = r.find((x) => x.id === 'auto_observation_so_abc');
  assert.equal(a.niveau, 'urgent'); assert.equal(a.categorie, 'pub'); assert.equal(a.visibilite, 'equipe');
  assert.equal(a.sponsorType, 'ouvert'); assert.equal(a.vars.probleme, 'refuse'); assert.equal(a.date, '2026-12-19');
  // Même entrée ⇒ même id (pas de doublon), et rien sans observations
  assert.deepEqual(alertesAutomatiques({ today: '2026-12-19', now: NOW, observations }).filter((x) => x.type === 'observation').map((x) => x.id).sort(), r.map((x) => x.id).sort());
  assert.equal(alertesAutomatiques({ today: '2026-12-19', now: NOW }).filter((x) => x.type === 'observation').length, 0);
});
