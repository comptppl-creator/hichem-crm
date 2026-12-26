// Lot 4 : clôture mensuelle (totaux figés, mois verrouillé, correction par écriture inverse) et rôle « comptable » en lecture seule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeBatch } from 'firebase/firestore';
import {
  env, U, NOW, TODAY, SETTINGS, nid, seed, ok, ko, lire, creer, modifier, supprimer, lireSansRegles, meta, maj, db, profil,
  doc, getDocs, collection, query, where, setDoc, deleteDoc,
} from './helpers.mjs';
import * as F from './fabriques.mjs';

const e = await env();
const COMPTA = 'u_comptable';
const COMPTA_OFF = 'u_comptable_inactif';
await seed(`users/${COMPTA}`, profil(U.admin, { role: 'comptable', membre: null, nom: 'Compta', actif: true }));
await seed(`users/${COMPTA_OFF}`, profil(U.admin, { role: 'comptable', membre: null, nom: 'Compta off', actif: false }));

// Mois M = le mois précédent (terminé) ; M2 = l'avant-dernier.
const moisAvant = (n) => {
  const d = new Date(Date.UTC(Number(TODAY.slice(0, 4)), Number(TODAY.slice(5, 7)) - 1 - n, 1));
  return d.toISOString().slice(0, 7);
};
const premierJourApres = (mois) => new Date(Date.UTC(Number(mois.slice(0, 4)), Number(mois.slice(5, 7)), 1)).toISOString().slice(0, 10);
const M = moisAvant(1);
const COURANT = TODAY.slice(0, 7);
const DANS_M = `${M}-15`;
const VERROU = premierJourApres(M);

const reglages = (extra = {}) => ({ ...SETTINGS, ...extra });
const deverrouiller = () => e.withSecurityRulesDisabled(async (c) => {
  const d = c.firestore();
  await setDoc(doc(d, 'settings', 'general'), SETTINGS);
});
const verrouiller = () => seed('settings/general', reglages({ verrouCompta: VERROU }));

const totaux = (mois, over = {}) => ({
  mois, ouvertDepuis: premierJourApres(mois), caDzd: 100, coutPubDzd: 50, margeBruteDzd: 50, encaisseDzd: 100,
  depensesHorsPaieDzd: 10, achatsUsdDzd: 0, achatsUsdCents: 0, rembourseDzd: 0, annuleRembourseDzd: 0, rembourseNetDzd: 0,
  creancesDzd: 0, nbSponsoring: 1, nbVentes: 0, nbEncaissements: 1, nbDepenses: 1, nbRemboursements: 0,
  source: 'app', ...meta(U.admin), ...over,
});
const prive = (mois, over = {}) => ({
  mois, paieDzd: 40000, depensesDzd: 40010, resultatDzd: -39960, liquideDzd: 0, baridimobDzd: 0, usdtCents: 0,
  source: 'app', ...meta(U.admin), ...over,
});

/** Lot atomique de clôture, comme l'application : totaux + partie privée + verrou. */
async function cloturer(uid, mois, { sansPrive = false, sansVerrou = false, verrou, t = {}, p = {} } = {}) {
  const d = await db(uid);
  const b = writeBatch(d);
  b.set(doc(d, 'cloturesMois', mois), totaux(mois, { ...meta(uid), ...t }));
  if (!sansPrive) b.set(doc(d, 'cloturesMoisPrive', mois), prive(mois, { ...meta(uid), ...p }));
  if (!sansVerrou) b.update(doc(d, 'settings', 'general'), { verrouCompta: verrou ?? premierJourApres(mois), ...maj(uid) });
  return b.commit();
}
async function effacerClotures() {
  await e.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    for (const col of ['cloturesMois', 'cloturesMoisPrive']) {
      const s = await getDocs(collection(d, col));
      for (const x of s.docs) { await deleteDoc(x.ref); }
    }
  });
  await deverrouiller();
}

// ---------------------------------------------------------------------------
// Clôture
// ---------------------------------------------------------------------------
test('clôture : admin, mois terminé, totaux + partie privée + verrou dans le même lot', async () => {
  await effacerClotures();
  await ok(cloturer(U.admin, M));
  assert.equal((await lireSansRegles('settings/general')).verrouCompta, VERROU);
});

test('clôture : totaux figés — ni modification ni suppression, même par l\'admin, ni seconde clôture', async () => {
  await effacerClotures();
  await ok(cloturer(U.admin, M));
  await ko(modifier(U.admin, `cloturesMois/${M}`, { caDzd: 1, ...maj(U.admin) }));
  await ko(modifier(U.admin, `cloturesMoisPrive/${M}`, { paieDzd: 1, ...maj(U.admin) }));
  await ko(supprimer(U.admin, `cloturesMois/${M}`));
  await ko(supprimer(U.admin, `cloturesMoisPrive/${M}`));
  await ko(cloturer(U.admin, M));
});

test('clôture refusée : mois en cours, sans verrou, sans partie privée, mauvais verrou, champ en trop, montant non entier', async () => {
  await effacerClotures();
  await ko(cloturer(U.admin, COURANT));
  await ko(cloturer(U.admin, M, { sansVerrou: true }));
  await ko(cloturer(U.admin, M, { sansPrive: true }));
  await ko(cloturer(U.admin, M, { verrou: DANS_M }));
  await ko(cloturer(U.admin, M, { verrou: premierJourApres(COURANT) }));
  await ko(cloturer(U.admin, M, { t: { paieDzd: 40000 } }));
  await ko(cloturer(U.admin, M, { t: { caDzd: 10.5 } }));
});

test('clôture : la mention « comptage » exige un nouveau départ daté du 1er jour suivant', async () => {
  await effacerClotures();
  await ko(cloturer(U.admin, M, { p: { comptage: true } }));
  await seed('settings/general', reglages({ caisses: { ...SETTINGS.caisses, depuis: premierJourApres(M) } }));
  await ko(cloturer(U.admin, M, { p: { comptage: false } }));
  await ko(cloturer(U.admin, M, { t: { comptage: true } }));
  await ok(cloturer(U.admin, M, { p: { comptage: true } }));
  await seed('settings/general', SETTINGS);
});

test('clôture : mois consécutifs seulement (pas de trou, pas de retour en arrière)', async () => {
  await effacerClotures();
  await ok(cloturer(U.admin, moisAvant(3)));
  await ko(cloturer(U.admin, moisAvant(1)));      // trou
  await ko(cloturer(U.admin, moisAvant(4)));      // en arrière
  await ok(cloturer(U.admin, moisAvant(2)));
  await ok(cloturer(U.admin, moisAvant(1)));
});

test('clôture : équipe, assistant et comptable ne clôturent pas', async () => {
  await effacerClotures();
  for (const uid of [U.douaa, U.assistant, COMPTA]) await ko(cloturer(uid, M));
});

test('verrou : l\'admin ne peut ni le poser sans clôture, ni le retirer, ni le reculer', async () => {
  await effacerClotures();
  await ko(modifier(U.admin, 'settings/general', { verrouCompta: VERROU, ...maj(U.admin) }));
  await ok(cloturer(U.admin, M));
  await ko(creer(U.admin, 'settings/general', reglages({ updatedAt: Date.now() })));                       // réécriture sans verrou
  await ko(creer(U.admin, 'settings/general', reglages({ verrouCompta: '2026-02-01', updatedAt: Date.now() })));
  await ok(creer(U.admin, 'settings/general', reglages({ verrouCompta: VERROU, nomEntreprise: 'X', updatedAt: Date.now() })));
});

// ---------------------------------------------------------------------------
// Mois clos : plus aucune écriture d'argent datée dedans
// ---------------------------------------------------------------------------
const ECRITURES = [
  ['encaissements', (u, date) => F.encaissement(u, { date }), { note: 'x' }],
  ['ventes', (u, date) => F.vente(u, { date }), { note: 'x' }],
  ['depenses', (u, date) => F.depense(u, { date }), { note: 'x' }],
  ['achatsUsd', (u, date) => F.achatUsd(u, { date }), { fournisseur: 'x' }],
  ['mouvementsCaisse', (u, date) => F.ajustement(u, { date }), null],
];

for (const [col, fab, patch] of ECRITURES) {
  test(`mois clos — ${col} : ni création, ni modification, ni suppression ; mois ouvert inchangé`, async () => {
    await effacerClotures();
    const vieux = `${col}/${nid('old')}`;
    await seed(vieux, fab(U.admin, DANS_M));
    await verrouiller();
    await ko(creer(U.admin, `${col}/${nid('x')}`, fab(U.admin, DANS_M)));
    await ko(creer(U.admin, `${col}/${nid('x')}`, { ...fab(U.admin, DANS_M), source: 'import' }));
    if (patch) {
      await ko(modifier(U.admin, vieux, { ...patch, ...maj(U.admin) }));
      await ko(modifier(U.admin, vieux, { date: TODAY, ...maj(U.admin) }));
    }
    await ko(supprimer(U.admin, vieux));
    const neuf = `${col}/${nid('new')}`;
    await ok(creer(U.admin, neuf, fab(U.admin, TODAY)));
    if (patch) await ko(modifier(U.admin, neuf, { date: DANS_M, ...maj(U.admin) }));
    await ok(supprimer(U.admin, neuf));
  });
}

test('mois clos — remboursements : pas d\'écriture datée dedans ; l\'écriture inverse datée du mois ouvert passe', async () => {
  await effacerClotures();
  const c = nid('cli');
  await seed(`clients/${c}`, F.client(U.admin, { soldeDzd: -10000 }));
  const base = { clientId: c, clientNom: 'Client Test', type: 'remboursement', date: DANS_M, caisse: 'liquide', montantDzd: 4000,
    motif: 'x', annuleId: null, source: 'app', ...meta(U.admin) };
  const id = nid('rmb');
  await seed(`remboursements/${id}`, base);
  await verrouiller();
  await ko(creer(U.admin, `remboursements/${nid('rmb')}`, base));
  await ok(creer(U.admin, `remboursements/ann_${id}`, { ...base, type: 'annulation', date: TODAY, annuleId: id, motif: 'Erreur' }));
});

test('mois clos — opérations : montant, statut « problème » et suppression bloqués ; avancement et nom de campagne permis', async () => {
  await effacerClotures();
  const jour = DANS_M;
  const ms = Date.parse(`${jour}T12:00:00Z`);
  const id = nid('ope');
  await seed(`operations/${id}`, F.operation(U.admin, { statut: 'lance', date: jour, commandeLe: ms, dateExecution: ms, jourExecution: jour }));
  await verrouiller();
  await ko(modifier(U.admin, `operations/${id}`, { prixDzd: 1, ...maj(U.admin) }));
  await ko(modifier(U.admin, `operations/${id}`, { statut: 'probleme', erreur: { motif: 'x' }, nbErreurs: 1, ...maj(U.admin) }));
  await ko(modifier(U.admin, `operations/${id}`, { jourExecution: TODAY, dateExecution: NOW, ...maj(U.admin) }));
  await ko(supprimer(U.admin, `operations/${id}`));
  await ko(creer(U.admin, `operations/${nid('ope')}`, F.operation(U.admin, { statut: 'lance', date: jour, dateExecution: ms, jourExecution: jour })));
  await ok(modifier(U.admin, `operations/${id}`, { statut: 'verifie', verifiePar: 'dirigeant', verifieParUid: U.admin, verifieLe: Date.now(), ...maj(U.admin) }));
  await ok(modifier(U.admin, `operations/${id}`, { campagne: 'Nom', ...maj(U.admin) }));
  await ok(creer(U.douaa, `operations/${nid('ope')}`, F.operationLancee(U.douaa)));
});

// ---------------------------------------------------------------------------
// Écriture inverse (contre-passation) : montant opposé, motif obligatoire, id imposé, une seule fois, jamais effaçable
// ---------------------------------------------------------------------------
const inverse = (orig, id, champsMontant, over = {}) => {
  const o = { ...orig, ...meta(U.admin), date: TODAY, note: 'Saisi en double', inverseDe: id };
  for (const k of champsMontant) o[k] = -orig[k];
  return { ...o, ...over };
};
const INVERSES = [
  ['encaissements', (d) => F.encaissement(U.admin, { date: d }), ['montantDzd', 'montantUsdCents'], 'montantDzd'],
  ['ventes', (d) => F.vente(U.admin, { date: d }), ['prixDzd'], 'prixDzd'],
  ['depenses', (d) => F.depense(U.admin, { date: d }), ['montantDzd', 'montantUsdCents'], 'montantDzd'],
  ['achatsUsd', (d) => F.achatUsd(U.admin, { date: d }), ['usdCents', 'totalDzd'], 'totalDzd'],
];

for (const [col, fab, champs, principal] of INVERSES) {
  test(`écriture inverse — ${col} : montant opposé et motif, une seule fois, figée`, async () => {
    await effacerClotures();
    const id = nid('o');
    const orig = fab(DANS_M);
    if (col === 'achatsUsd') orig.note = '';
    await seed(`${col}/${id}`, orig);
    const chemin = `${col}/inv_${id}`;
    const inv = inverse(orig, id, champs);
    await ko(creer(U.admin, chemin, inv));                                             // mois d'origine encore ouvert
    await verrouiller();
    await ko(creer(U.admin, `${col}/${nid('libre')}`, inv));                           // id libre
    await ko(creer(U.admin, chemin, { ...inv, [principal]: -orig[principal] + 1 }));   // montant différent
    await ko(creer(U.admin, chemin, { ...inv, [principal]: orig[principal] }));        // même signe
    await ko(creer(U.admin, chemin, { ...inv, note: '' }));                            // sans motif
    await ko(creer(U.admin, chemin, { ...inv, date: DANS_M }));                        // datée du mois clos
    await ko(creer(U.douaa, chemin, { ...inv, ...meta(U.douaa) }));
    await ko(creer(COMPTA, chemin, { ...inv, ...meta(COMPTA) }));
    await ok(creer(U.admin, chemin, inv));
    await ko(modifier(U.admin, chemin, { note: 'autre', ...maj(U.admin) }));
    await ko(supprimer(U.admin, chemin));
    await ko(creer(U.admin, `${col}/inv_inv_${id}`, inverse(inv, `inv_${id}`, champs, { [principal]: orig[principal] })));
  });
}

test('écriture inverse d\'un sponsoring clos : vente négative du prix exact, une seule fois', async () => {
  await effacerClotures();
  const ms = Date.parse(`${DANS_M}T12:00:00Z`);
  const id = nid('ope');
  await seed(`operations/${id}`, F.operation(U.admin, { statut: 'lance', date: DANS_M, commandeLe: ms, dateExecution: ms, jourExecution: DANS_M }));
  await verrouiller();
  const v = F.vente(U.admin, { type: 'autre', libelle: 'Annulation sponsoring', prixDzd: -20000, note: 'Jamais diffusé', inverseDe: id, inverseCol: 'operations' });
  await ko(creer(U.admin, `ventes/inv_op_${id}`, { ...v, prixDzd: -19999 }));
  await ko(creer(U.admin, `ventes/inv_op_${id}`, { ...v, clientId: 'autre' }));
  await ok(creer(U.admin, `ventes/inv_op_${id}`, v));
  await ko(supprimer(U.admin, `ventes/inv_op_${id}`));
});

test('hors écriture inverse, « inverseDe » et les montants négatifs restent refusés', async () => {
  await deverrouiller();
  await ko(creer(U.douaa, `depenses/${nid('d')}`, F.depense(U.douaa, { inverseDe: 'x' })));
  await ko(creer(U.douaa, `ventes/${nid('v')}`, F.vente(U.douaa, { inverseDe: 'x' })));
  await ko(creer(U.douaa, `ventes/${nid('v')}`, F.vente(U.douaa, { prixDzd: -100 })));
});

// ---------------------------------------------------------------------------
// Rôle « comptable » : lecture seule
// ---------------------------------------------------------------------------
const LISIBLES = ['encaissements', 'ventes', 'achatsUsd', 'mouvementsCaisse', 'remboursements', 'cloturesMois'];
const INTERDITES = [
  'clients', 'operations', 'offres', 'chargesFixes', 'comptesPub', 'pubPaiements', 'pixels', 'services', 'reclamations', 'employes',
  'tachesPerf', 'absences', 'contratsPaie', 'avancesSalaire', 'paieMois', 'evaluationsPrimes', 'journal', 'imports', 'sponsorsOuverts',
  'lignesSponsorOuvert', 'dossiersRh', 'conges', 'alertes', 'observationsPub', 'campagnesPub', 'rdvStudio', 'shootingsStudio',
  'demandesActualisation', 'demandesVerification', 'bilansJour', 'objectifsSemaine', 'comptagesCaisse', 'relances',
  'propositionsAssistant', 'compteursAssistant', 'auditAssistant', 'paieAssistant', 'trackingLiens', 'trackingPublic',
  'cloturesMoisPrive', 'settings', 'users', 'studioReglages', 'rdvStudioJours',
];
const HORS_PAIE = ['loyer', 'internet_telephone', 'transport', 'materiel', 'pub_interne', 'autre'];

test('comptable : lit les écritures d\'argent et les clôtures ; compte désactivé : rien', async () => {
  for (const col of LISIBLES) {
    await seed(`${col}/lisible_1`, { x: 1 });
    await ok(lire(COMPTA, `${col}/lisible_1`));
    await ok(getDocs(collection(await db(COMPTA), col)));
    await ko(lire(COMPTA_OFF, `${col}/lisible_1`));
  }
  await ok(lire(COMPTA, `users/${COMPTA}`));
});

test('comptable : ni paie, ni salaires, ni performance, ni le reste', async () => {
  for (const col of INTERDITES) {
    await seed(`${col}/secret_1`, { x: 1, visibilite: 'equipe', demandePar: 'x', uid: 'x' });
    await ko(lire(COMPTA, `${col}/secret_1`));
    await ko(getDocs(collection(await db(COMPTA), col)));
  }
});

test('comptable : dépenses hors paie seulement (get et requête filtrée)', async () => {
  await seed('depenses/c_loyer', F.depense(U.admin, { categorie: 'loyer' }));
  await ok(lire(COMPTA, 'depenses/c_loyer'));
  for (const categorie of ['salaire', 'acompte', 'prime', 'avance_salaire']) {
    await seed(`depenses/c_${categorie}`, F.depense(U.admin, { categorie, employeId: 'em1', periode: COURANT }));
    await ko(lire(COMPTA, `depenses/c_${categorie}`));
  }
  const d = await db(COMPTA);
  await ok(getDocs(query(collection(d, 'depenses'), where('categorie', 'in', HORS_PAIE))));
  await ko(getDocs(collection(d, 'depenses')));
});

test('comptable : AUCUNE écriture, nulle part', async () => {
  await deverrouiller();
  const d = await db(COMPTA);
  for (const col of [...LISIBLES, ...INTERDITES, 'depenses']) {
    await seed(`${col}/ecr_1`, { x: 1, visibilite: 'equipe', uid: COMPTA });
    await ko(setDoc(doc(d, col, nid('n')), { x: 1, ...meta(COMPTA) }));
    await ko(modifier(COMPTA, `${col}/ecr_1`, { x: 2, ...maj(COMPTA) }));
    await ko(supprimer(COMPTA, `${col}/ecr_1`));
  }
  await ko(creer(COMPTA, `encaissements/${nid('e')}`, F.encaissement(COMPTA)));
  await ko(creer(COMPTA, `depenses/${nid('e')}`, F.depense(COMPTA)));
  await ko(creer(COMPTA, `operations/${nid('e')}`, F.operationLancee(COMPTA)));
  await ko(creer(COMPTA, `journal/${nid('j')}`, F.journal(COMPTA)));
  await ko(modifier(COMPTA, `users/${COMPTA}`, { role: 'admin', ...maj(COMPTA) }));
  await ko(modifier(COMPTA, `users/${COMPTA}`, { langue: 'ar', ...maj(COMPTA) }));
});

test('comptable : créé par l\'admin seulement, jamais lié à un membre', async () => {
  await ok(creer(U.admin, `users/${nid('u')}`, F.userDoc(U.admin, { role: 'comptable', membre: null })));
  await ko(creer(U.admin, `users/${nid('u')}`, F.userDoc(U.admin, { role: 'comptable', membre: 'ali' })));
  await ko(creer(U.douaa, `users/${nid('u')}`, F.userDoc(U.douaa, { role: 'comptable', membre: null })));
});

test('lecture des clôtures : équipe et anonyme refusés ; partie privée : admin et assistant seulement', async () => {
  await effacerClotures();
  await ok(cloturer(U.admin, M));
  for (const uid of [U.douaa, 'anonyme']) { await ko(lire(uid, `cloturesMois/${M}`)); await ko(lire(uid, `cloturesMoisPrive/${M}`)); }
  await ok(lire(U.assistant, `cloturesMois/${M}`));
  await ok(lire(U.admin, `cloturesMoisPrive/${M}`));
  await ok(lire(U.assistant, `cloturesMoisPrive/${M}`));
  await ko(lire(COMPTA, `cloturesMoisPrive/${M}`));
  await effacerClotures();
});

test('écriture inverse — encaissement affecté à une page : même page, obligatoirement', async () => {
  await effacerClotures();
  const id = nid('o');
  const orig = { ...F.encaissement(U.admin, { date: DANS_M }), pageId: 'facebook:123' };
  await seed(`encaissements/${id}`, orig);
  await verrouiller();
  const inv = inverse(orig, id, ['montantDzd', 'montantUsdCents']);
  const { pageId, ...sansPage } = inv;
  await ko(creer(U.admin, `encaissements/inv_${id}`, sansPage));
  await ko(creer(U.admin, `encaissements/inv_${id}`, { ...inv, pageId: 'facebook:999' }));
  await ok(creer(U.admin, `encaissements/inv_${id}`, inv));
});
