// Portail « Tracking client » (lot 19) : code secret, projection en liste blanche, devise, fraîcheur, validation (miroir des règles).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  genererCode, RE_CODE, LONGUEUR_CODE, projeterPourClient, sponsorsSuivis, validerProjection, projectionRevoquee,
  CHAMPS_PROJECTION, CHAMPS_SPONSOR, MAX_SPONSORS, montantAffiche, fraicheurPublication, codeDepuisFragment, lienSuivi,
  documentLien, CHAMPS_LIEN, messageWhatsApp, AGE_ANCIEN_MS, cleTitreSponsor, apercuClient,
} from '../../src/core/tracking.js';
import { readFileSync } from 'node:fs';
import { creneauDe, idObservation, validerObservation } from '../../src/core/observations-pub.js';
import { ajouterJours, jourDe } from '../../src/core/dates.js';

const NOW = Date.UTC(2026, 11, 19, 13, 30); // 14:30 à Alger
const TODAY = jourDe(NOW);
const J = (n) => ajouterJours(TODAY, n);

const client = {
  id: 'cli_secret_1', nom: '  Boutique   Amina ', telephone: '0555123456', telKey: '555123456', instagram: 'amina.shop',
  soldeDzd: 12000, soldeOuvertureDzd: 3000, notes: 'NOTE_INTERNE', creditMaxDzd: 50000, promesse: { date: J(3), montantDzd: 9000 },
  detteDepuis: J(-30), createdBy: 'uid_employe', updatedBy: 'uid_employe', champFuturClient: 'SECRET_CLIENT',
};
const meta = { createdAt: NOW - 86_400_000, createdBy: 'uid_employe', updatedAt: NOW, updatedBy: 'uid_employe', source: 'app' };
const op = (over) => ({
  clientId: client.id, clientNom: client.nom, offreId: 'off_or', libelle: 'Pack Or', plateforme: 'meta', comptePubId: 'cp_interne',
  prixDzd: 15000, budgetUsdCents: 3000, tauxAchat: 255.5, dureeJours: 7, date: J(-2), commandeLe: NOW - 2 * 86_400_000,
  statut: 'lance', executePar: 'douaa', enregistrePar: 'uid_employe', dateExecution: NOW - 2 * 86_400_000, jourExecution: J(-2),
  verifiePar: null, verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true,
  note: 'NOTE_OP', champFuturOp: 'SECRET_OP', ...meta, ...over,
});
const operations = [
  op({ id: 'op_std' }),
  op({ id: 'op_perso', offreId: null, libelle: 'Campagne perso', plateforme: 'tiktok', prixDzd: 40000, budgetUsdCents: 10000, statut: 'verifie',
    jourExecution: J(-1), dureeJours: 10, verifiePar: 'ryma', verifieParUid: 'uid_v' }),
  op({ id: 'op_att', libelle: 'Pack Argent', statut: 'en_attente', dateExecution: null, jourExecution: null, date: TODAY }),
  op({ id: 'op_fini', statut: 'termine' }),
  op({ id: 'op_pb', statut: 'probleme', erreur: { motif: 'MOTIF_INTERNE', le: NOW, parUid: 'uid_employe' } }),
  op({ id: 'ope_so_vieux', statut: 'lance' }), // récapitulatif d'un sponsor ouvert clôturé
  op({ id: 'op_vieux', jourExecution: J(-40), dureeJours: 7 }), // fini depuis plus de 7 jours, jamais clôturé
  op({ id: 'op_recent', libelle: 'Pack Bronze', jourExecution: J(-10), dureeJours: 7 }), // fini depuis 4 jours
];
const so = (over) => ({
  clientId: client.id, clientNom: client.nom, plateforme: 'meta', comptePubId: null, executePar: 'ryma', enregistrePar: 'uid_employe',
  debut: J(-3), fin: null, statut: 'actif', paliers: [{ du: J(-3), budgetUsdCents: 500, tauxVente: 360, parUid: 'uid_employe', le: NOW - 3 * 86_400_000 }],
  tauxAchat: 249, note: 'NOTE_SO', arreteLe: null, arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null,
  clotureLe: null, clotureParUid: null, ...meta, ...over,
});
const sponsorsOuverts = [so({ id: 'so_actif' }), so({ id: 'so_clos', statut: 'cloture' })];
const lignes = [
  { id: `so_actif_${J(-3)}`, sponsorId: 'so_actif', clientId: client.id, jour: J(-3), estimeUsdCents: 500, tauxVente: 360, usdCents: 470, dzd: 1692, statut: 'confirme', confirmeParUid: 'uid_employe' },
  { id: `so_actif_${J(-2)}`, sponsorId: 'so_actif', clientId: client.id, jour: J(-2), estimeUsdCents: 500, tauxVente: 360, usdCents: 500, dzd: 1800, statut: 'estime' },
  { id: 'autre_x', sponsorId: 'so_autre_client', clientId: 'cli_autre', jour: J(-2), usdCents: 99999, statut: 'confirme' },
];

const H13 = Date.UTC(2026, 11, 19, 12, 10); // créneau 13 h (Alger)
const H11 = Date.UTC(2026, 11, 19, 10, 5); //  créneau 11 h
function obs(sponsorId, sponsorType, collecteLe, over = {}) {
  const creneau = creneauDe(collecteLe);
  const d = {
    sponsorId, sponsorType, plateforme: 'meta', comptePubId: null, compteExterne: 'act_EXTERNE', campagneId: '120200999', annonceId: null,
    statutPlateforme: 'actif', budgetType: 'total', budgetCents: 10000, devise: 'USD', depenseCents: 4200, resultats: 33,
    typeResultat: 'messages', erreur: null, periodeDu: J(-1), periodeAu: TODAY, collecteLe, creneau, qualite: 'complete',
    source: 'assistant', createdAt: collecteLe, createdBy: 'uid_assistant', ...over,
  };
  return { id: idObservation(sponsorId, d.creneau), ...d };
}
const observations = [
  obs('op_perso', 'operation', H13),
  obs('so_actif', 'ouvert', H13, { qualite: 'erreur', budgetType: null, budgetCents: null, depenseCents: null, resultats: null, erreur: 'TOKEN_EXPIRE' }),
  obs('so_actif', 'ouvert', H11, { budgetType: 'quotidien', budgetCents: 500, depenseCents: 300, resultats: 7, periodeDu: TODAY }),
  obs('op_autre_client', 'operation', H13, { resultats: 999 }),
];

const sources = { client, operations, sponsorsOuverts, lignes, observations, now: NOW };
const parRef = (p) => Object.fromEntries(p.sponsors.map((s) => [s.ref, s]));
/** L'offre personnalisée n'a pas de `ref` publiée (libellé interne) : on la retrouve par sa forme (USD, budget total). */
const persoDe = (p) => p.sponsors.find((s) => s.devise === 'USD' && s.budgetType === 'total');
const V = (d) => validerProjection(d, { now: NOW });

test('fixtures : les observations sont valides pour core/observations-pub', () => {
  for (const { id, ...d } of observations) assert.deepEqual(validerObservation(d, { id, now: NOW }).erreurs, []);
});

// ---------------------------------------------------------------------------
// Code secret
// ---------------------------------------------------------------------------
test('genererCode : 128 bits, 22 caractères URL-safe, sans remplissage', () => {
  const c = genererCode();
  assert.equal(c.length, LONGUEUR_CODE);
  assert.match(c, /^[A-Za-z0-9_-]{22}$/);
  assert.match(c, RE_CODE);
});
test('genererCode : utilise crypto.getRandomValues (16 octets) et encode en base64url', () => {
  let demande = 0;
  const zeros = { getRandomValues: (a) => { demande = a.length; return a; } };
  assert.equal(genererCode(zeros), 'A'.repeat(22));
  assert.equal(demande, 16);
  const uns = { getRandomValues: (a) => a.fill(255) };
  assert.equal(genererCode(uns), `${'_'.repeat(21)}w`);
});
test('genererCode : 2 000 codes tous différents', () => {
  const s = new Set();
  for (let i = 0; i < 2000; i += 1) s.add(genererCode());
  assert.equal(s.size, 2000);
});
test('genererCode : refuse de fonctionner sans générateur cryptographique (jamais Math.random)', () => {
  assert.throws(() => genererCode({}), /crypto/);
  assert.throws(() => genererCode(null), /crypto/);
});
test('codeDepuisFragment : seul un code valide est accepté', () => {
  const c = genererCode();
  assert.equal(codeDepuisFragment(`#${c}`), c);
  assert.equal(codeDepuisFragment(c), c);
  for (const x of ['', '#', '#abc', '#../x', `#${c}?x=1`, `#${c}/`, null, undefined, 42, `#${'a'.repeat(65)}`]) assert.equal(codeDepuisFragment(x), null);
});
test('lienSuivi : tracking.html à côté du CRM, code dans le fragment (jamais envoyé au serveur), sans paramètre', () => {
  assert.equal(lienSuivi('https://x.github.io/crm/index.html?emu#/clients/c1', 'A'.repeat(22)), `https://x.github.io/crm/tracking.html#${'A'.repeat(22)}`);
  assert.equal(lienSuivi('https://x.github.io/crm/', 'B'.repeat(22)), `https://x.github.io/crm/tracking.html#${'B'.repeat(22)}`);
  assert.throws(() => lienSuivi('https://x.github.io/', 'court'));
});
test('messageWhatsApp : lien wa.me vers le client avec le texte court', () => {
  const u = messageWhatsApp('0555123456', 'Suivez vos sponsors : https://x/tracking.html#abc');
  assert.match(u, /^https:\/\/wa\.me\/213555123456\?text=/);
  assert.match(messageWhatsApp('', 'x'), /^https:\/\/wa\.me\/\?text=x$/);
});

// ---------------------------------------------------------------------------
// Sélection des sponsors actifs
// ---------------------------------------------------------------------------
test('sponsorsSuivis : actifs seulement (pas terminé, problème, récapitulatif, sponsor clôturé, fini depuis > 7 j)', () => {
  const { suivis, autres } = sponsorsSuivis({ operations, sponsorsOuverts, today: TODAY });
  const ids = suivis.map((x) => x.doc.id).sort();
  assert.deepEqual(ids, ['op_att', 'op_perso', 'op_recent', 'op_std', 'so_actif']);
  assert.equal(autres, 0);
});
test('sponsorsSuivis : au plus 8, le reste compté dans « autres »', () => {
  const beaucoup = Array.from({ length: 13 }, (_, i) => op({ id: `op_${i}`, jourExecution: J(-i % 5) }));
  const { suivis, autres } = sponsorsSuivis({ operations: beaucoup, sponsorsOuverts: [], today: TODAY });
  assert.equal(suivis.length, MAX_SPONSORS);
  assert.equal(autres, 5);
  const p = projeterPourClient({ ...sources, operations: beaucoup, sponsorsOuverts: [] });
  assert.equal(p.sponsors.length, MAX_SPONSORS);
  assert.equal(p.autres, 5);
});

// ---------------------------------------------------------------------------
// Liste blanche
// ---------------------------------------------------------------------------
test('projection : exactement les champs de la liste blanche (racine et chaque sponsor)', () => {
  const p = projeterPourClient(sources);
  assert.deepEqual(Object.keys(p).sort(), [...CHAMPS_PROJECTION].sort());
  for (const s of p.sponsors) assert.deepEqual(Object.keys(s).sort(), [...CHAMPS_SPONSOR].sort());
  assert.equal(p.v, 1);
  assert.ok(!JSON.stringify(p).includes('Campagne perso'), 'libellé interne d\'une offre personnalisée publié');
  assert.equal(p.actif, true);
  assert.equal(p.client, 'Boutique Amina');
  assert.equal(p.publieLe, NOW);
  assert.deepEqual(V(p).erreurs, []);
});
test('projection : aucune donnée interne ne passe, même un champ ajouté plus tard au client ou à une opération', () => {
  const json = JSON.stringify(projeterPourClient(sources));
  for (const interdit of ['SECRET_CLIENT', 'SECRET_OP', 'NOTE_INTERNE', 'NOTE_OP', 'NOTE_SO', 'MOTIF_INTERNE', 'TOKEN_EXPIRE', 'uid_employe', 'uid_assistant',
    'uid_v', 'douaa', 'ryma', '0555123456', '555123456', 'amina.shop', 'cli_secret_1', 'op_std', 'op_perso', 'so_actif', 'off_or', 'cp_interne',
    'act_EXTERNE', '120200999', '255.5', '249', '12000', '50000', '9000', 'soldeDzd', 'tauxAchat', 'executePar', 'createdBy', 'clientId', 'cli_autre', '99999', '999']) {
    assert.ok(!json.includes(interdit), `fuite : ${interdit}`);
  }
});
test('projection : chaque sponsor est reconstruit champ par champ (aucune recopie d\'objet)', () => {
  const avecObjet = [op({ id: 'op_x', libelle: { toString: () => 'SECRET' }, plateforme: 'inconnue' })];
  const p = projeterPourClient({ ...sources, operations: avecObjet, sponsorsOuverts: [] });
  assert.equal(p.sponsors[0].ref, '');
  assert.equal(p.sponsors[0].plateforme, 'autre');
  assert.deepEqual(V(p).erreurs, []);
});

// ---------------------------------------------------------------------------
// Statut, dates, devise, performance
// ---------------------------------------------------------------------------
test('offre standard du catalogue : montants en DZD (prix de l\'offre), rien d\'estimé, pas de taux', () => {
  const s = parRef(projeterPourClient(sources))['Pack Or'];
  assert.equal(s.devise, 'DZD');
  assert.equal(s.budget, 15000);
  assert.equal(s.depense, null);
  assert.equal(s.restant, null);
  assert.equal(s.tauxDzd, null);
  assert.equal(s.statut, 'en_cours');
  assert.equal(s.debut, J(-2));
  assert.equal(s.fin, J(4));
  assert.equal(s.fraicheur, null);
  assert.equal(s.resultats, null);
});
test('offre personnalisée : USD, dépensé réel de la dernière observation, budget restant, aucun taux dans le modèle', () => {
  const s = persoDe(projeterPourClient(sources));
  assert.equal(s.devise, 'USD');
  assert.equal(s.budget, 10000);
  assert.equal(s.budgetType, 'total');
  assert.equal(s.depense, 4200);
  assert.equal(s.restant, 5800);
  assert.equal(s.tauxDzd, null);
  assert.equal(s.plateforme, 'tiktok');
  assert.equal(s.resultats, 33);
  assert.equal(s.typeResultat, 'messages');
  assert.equal(s.depensePlateforme, 4200);
  assert.equal(s.budgetPlateforme, 10000);
  assert.equal(s.devisePlateforme, 'USD');
  assert.equal(s.fraicheur, 'a_jour');
  assert.equal(s.observeLe, H13);
});
test('offre personnalisée : pas de dépensé réel si l\'observation ne couvre pas tout le sponsor ou est dans une autre devise', () => {
  const partielle = observations.map((o) => (o.sponsorId === 'op_perso' ? { ...o, periodeDu: TODAY } : o));
  let s = persoDe(projeterPourClient({ ...sources, observations: partielle }));
  assert.equal(s.depense, null);
  assert.equal(s.restant, null);
  assert.equal(s.depensePlateforme, 4200);
  const eur = observations.map((o) => (o.sponsorId === 'op_perso' ? { ...o, devise: 'EUR' } : o));
  s = persoDe(projeterPourClient({ ...sources, observations: eur }));
  assert.equal(s.depense, null);
  assert.equal(s.devisePlateforme, 'EUR');
  const depasse = observations.map((o) => (o.sponsorId === 'op_perso' ? { ...o, depenseCents: 12000 } : o));
  s = persoDe(projeterPourClient({ ...sources, observations: depasse }));
  assert.equal(s.restant, 0);
});
test('sponsor ouvert : USD par jour, dépensé = lignes du CRM (estimé signalé), taux de vente du sponsor', () => {
  const p = projeterPourClient(sources);
  const s = p.sponsors.find((x) => x.budgetType === 'quotidien');
  assert.equal(s.devise, 'USD');
  assert.equal(s.budget, 500);
  assert.equal(s.depense, 970);
  assert.equal(s.depenseEstimee, true);
  assert.equal(s.restant, null);
  assert.equal(s.tauxDzd, 360);
  assert.equal(s.fin, null);
  assert.equal(s.statut, 'en_cours');
  // la dernière observation est en erreur : « en échec », chiffres de la dernière lisible
  assert.equal(s.fraicheur, 'echec');
  assert.equal(s.resultats, 7);
  assert.equal(s.observeLe, H11);
});
test('sponsor ouvert : paliers à taux différents → aucun taux (bouton masqué), jamais inventé', () => {
  const deux = [so({ id: 'so_actif', paliers: [
    { du: J(-3), budgetUsdCents: 500, tauxVente: 360, parUid: 'u', le: 1 }, { du: J(-1), budgetUsdCents: 800, tauxVente: 365, parUid: 'u', le: 2 }] })];
  const s = projeterPourClient({ ...sources, sponsorsOuverts: deux }).sponsors.find((x) => x.budgetType === 'quotidien');
  assert.equal(s.tauxDzd, null);
  assert.equal(s.budget, 800);
});
test('sponsor ouvert arrêté : « arrete » avec sa date de fin, « termine » une fois la fin passée', () => {
  let s = projeterPourClient({ ...sources, operations: [], sponsorsOuverts: [so({ id: 'so_a', statut: 'arrete', fin: TODAY })] }).sponsors[0];
  assert.equal(s.statut, 'arrete');
  assert.equal(s.fin, TODAY);
  s = projeterPourClient({ ...sources, operations: [], sponsorsOuverts: [so({ id: 'so_a', statut: 'arrete', fin: J(-2) })] }).sponsors[0];
  assert.equal(s.statut, 'termine');
});
test('statuts client : en attente = « a_lancer » (durée connue, pas de dates), fini depuis peu = « termine »', () => {
  const p = projeterPourClient(sources);
  const att = p.sponsors.find((x) => x.statut === 'a_lancer');
  assert.equal(att.debut, null);
  assert.equal(att.fin, null);
  assert.equal(att.dureeJours, 7);
  assert.equal(p.sponsors.filter((x) => x.statut === 'termine').length, 1);
  assert.equal(p.sponsors[0].statut, 'en_cours'); // en cours d'abord
});
test('fraîcheur : « ancien » quand la dernière observation lisible a passé un créneau', () => {
  const s = persoDe(projeterPourClient({ ...sources, now: NOW + 86_400_000 }));
  assert.equal(s.fraicheur, 'ancien');
});
test('observation invalide (champ inconnu, autre type de sponsor) : ignorée', () => {
  const bizarres = [{ ...observations[0], champPirate: 'x' }, { ...observations[0], sponsorType: 'ouvert' }];
  const s = persoDe(projeterPourClient({ ...sources, observations: bizarres }));
  assert.equal(s.fraicheur, null);
  assert.equal(s.resultats, null);
});

// ---------------------------------------------------------------------------
// Affichage de la devise (seul l'affichage change)
// ---------------------------------------------------------------------------
test('montantAffiche : DZD tel quel, USD par défaut, « en dinar » avec le taux de CETTE offre uniquement', () => {
  assert.equal(montantAffiche(15000, 'DZD'), '15\u00a0000\u00a0DA');
  assert.equal(montantAffiche(4200, 'USD'), '42,00\u00a0$');
  assert.equal(montantAffiche(4200, 'USD', { enDinar: true, tauxDzd: 360 }), '15\u00a0120\u00a0DA');
  assert.equal(montantAffiche(4200, 'USD', { enDinar: true, tauxDzd: null }), '42,00\u00a0$');
  assert.equal(montantAffiche(null, 'USD'), '—');
  assert.equal(montantAffiche(15000, 'DZD', { enDinar: true, tauxDzd: 360 }), '15\u00a0000\u00a0DA');
});
test('fraicheurPublication : ancienne après 24 h, inconnue si absente', () => {
  assert.equal(fraicheurPublication(NOW, NOW + 60_000), 'a_jour');
  assert.equal(fraicheurPublication(NOW, NOW + AGE_ANCIEN_MS + 1), 'ancien');
  assert.equal(fraicheurPublication(null, NOW), 'inconnu');
});

// ---------------------------------------------------------------------------
// Validation (miroir des règles) et révocation
// ---------------------------------------------------------------------------
test('validerProjection : refuse un champ en trop (racine ou sponsor), > 8 sponsors, montants non entiers, révoquée avec contenu', () => {
  const p = projeterPourClient(sources);
  assert.equal(V({ ...p, clientId: 'x' }).ok, false);
  assert.equal(V({ ...p, sponsors: [{ ...p.sponsors[0], note: 'x' }] }).ok, false);
  assert.equal(V({ ...p, sponsors: Array.from({ length: 9 }, () => p.sponsors[0]) }).ok, false);
  assert.equal(V({ ...p, sponsors: [{ ...p.sponsors[0], budget: 10.5 }] }).ok, false);
  assert.equal(V({ ...p, sponsors: [{ ...p.sponsors[0], ref: 'x'.repeat(81) }] }).ok, false);
  assert.equal(V({ ...p, actif: false }).ok, false);
  assert.equal(V({ ...p, v: 2 }).ok, false);
});
test('projectionRevoquee : vide et valide (le client voit le message neutre)', () => {
  const r = projectionRevoquee(NOW);
  assert.deepEqual(r, { v: 1, actif: false, client: '', sponsors: [], autres: 0, publieLe: NOW });
  assert.deepEqual(V(r).erreurs, []);
});
test('documentLien : correspondance client → code réservée à l\'équipe, champs fixes', () => {
  const c = genererCode();
  const d = documentLien(c, { uid: 'u1', now: NOW });
  assert.deepEqual(Object.keys(d).sort(), [...CHAMPS_LIEN].sort());
  assert.deepEqual(d, { code: c, actif: true, creeLe: NOW, majLe: NOW, majPar: 'u1' });
  assert.throws(() => documentLien('court', { uid: 'u1', now: NOW }));
});

// ---------------------------------------------------------------------------
// Revue de sécurité (lot 19)
// ---------------------------------------------------------------------------
test('ref : publiée seulement pour une offre du CATALOGUE ; offre personnalisée / sponsor ouvert → titre générique', () => {
  const p = projeterPourClient(sources);
  assert.equal(parRef(p)['Pack Or'].devise, 'DZD');
  assert.equal(persoDe(p).ref, '');
  assert.equal(p.sponsors.find((s) => s.budgetType === 'quotidien').ref, '');
  assert.equal(cleTitreSponsor({ ref: 'Pack Or', budgetType: 'total', plateforme: 'meta' }), null);
  assert.equal(cleTitreSponsor({ ref: '', budgetType: 'total', plateforme: 'tiktok' }), 'track.plateforme.tiktok');
  assert.equal(cleTitreSponsor({ ref: '', budgetType: 'quotidien', plateforme: 'meta' }), 'track.sponsor_ouvert');
});
test('typeResultat : seule une clé de la liste fermée est publiée ; validerProjection refuse le texte libre', () => {
  const p = projeterPourClient(sources);
  assert.equal(persoDe(p).typeResultat, 'messages');
  assert.equal(V({ ...p, sponsors: [{ ...p.sponsors[0], typeResultat: 'Appelez le 0555' }] }).ok, false);
  assert.equal(V({ ...p, sponsors: [{ ...p.sponsors[0], typeResultat: 'clics' }] }).ok, true);
  // Observation au texte libre : invalide pour lot 18, donc ignorée entièrement (aucun chiffre publié)
  const libre = observations.map((o) => (o.sponsorId === 'op_perso' ? { ...o, typeResultat: 'Appelez le 0555' } : o));
  const s = persoDe(projeterPourClient({ ...sources, observations: libre }));
  assert.equal(s.typeResultat, null);
  assert.equal(s.resultats, null);
});
test('validerProjection : publieLe au plus maintenant + 5 min (comme la règle)', () => {
  const p = projeterPourClient(sources);
  assert.equal(V({ ...p, publieLe: NOW + 4 * 60_000 }).ok, true);
  assert.ok(V({ ...p, publieLe: NOW + 6 * 60_000 }).erreurs.some((e) => e.champ === 'publieLe'));
  // La page publique ne fait pas confiance à l'horloge du téléphone : borne haute désactivée avec now: null
  assert.equal(validerProjection({ ...p, publieLe: NOW + 3_600_000 }, { now: null }).ok, true);
});
test('texteCourt : coupe par points de code (jamais un emoji coupé en deux)', () => {
  const seul = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
  const a = projeterPourClient({ ...sources, client: { nom: `${'x'.repeat(59)}😀` } }).client;
  assert.equal(a, 'x'.repeat(59));
  assert.ok(!seul.test(a));
  const b = projeterPourClient({ ...sources, client: { nom: `${'x'.repeat(58)}😀z` } }).client;
  assert.equal(b, `${'x'.repeat(58)}😀`);
  assert.ok(b.length <= 60);
});
test('apercuClient : nom affiché et titres des sponsors exactement comme la page publique', () => {
  const t = (k) => `T:${k}`;
  const a = apercuClient(projeterPourClient(sources), t);
  assert.equal(a.client, 'Boutique Amina');
  assert.ok(a.sponsors.some((s) => s.titre === 'Pack Or'));
  assert.ok(a.sponsors.some((s) => s.titre === 'T:track.plateforme.tiktok'));
  assert.ok(a.sponsors.some((s) => s.titre === 'T:track.sponsor_ouvert'));
  assert.ok(a.sponsors.every((s) => s.statut.startsWith('T:track.statut.')));
  assert.equal(apercuClient(null, t), null);
});
test('tracking.html : CSP stricte (SDK Firebase à la version exacte, aucun hôte d\'émulateur dans le fichier déployé)', () => {
  const html = readFileSync(new URL('../../tracking.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../../src/ui/tracking-public.js', import.meta.url), 'utf8');
  const version = js.match(/firebasejs\/(\d+\.\d+\.\d+)\//)[1];
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const directive = (nom) => csp.split(';').map((x) => x.trim()).find((x) => x.startsWith(`${nom} `)).split(/\s+/).slice(1);
  assert.deepEqual(directive('script-src'), ["'self'", `https://www.gstatic.com/firebasejs/${version}/`]);
  assert.deepEqual(directive('connect-src'), ['https://firestore.googleapis.com']);
  assert.ok(!/127\.0\.0\.1|localhost/.test(html));
});
