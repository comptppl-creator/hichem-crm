// Lot 29 (D31) — le rôle `assistant` ACTIF LIT toutes les collections du CRM (get ET list), sans rien écrire de plus.
// Décision du dirigeant : « Tout lire ». Ce fichier est la matrice de référence :
//   1. assistant actif : lecture (get + list) de CHAQUE collection, y compris RH, paie, primes, réglages, journal,
//      liens secrets de suivi (trackingLiens), projections (trackingPublic), propositions, audit, compteurs ;
//   2. assistant désactivé / anonyme / connecté sans profil / admin désactivé : rien, nulle part ;
//   3. l'ÉQUIPE ne gagne AUCUN droit (lecture identique à avant) ;
//   4. l'assistant n'écrit rien de nouveau : aucune création, modification ni suppression hors de ses droits existants.
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  env, U, SETTINGS, ROLES, ROLE_UID, seed, maj, ok, ko, creer, modifier, lire, supprimer, nid, db, getDocs, collection,
  query, where, doc, setDoc, deleteDoc, updateDoc, NOW, TODAY,
} from './helpers.mjs';
import * as F from './fabriques.mjs';

await env();

// Les documents semés ici ont un id préfixé `l29_` pour ne JAMAIS écraser un document partagé (settings/general, etc.).
// Seul le compteur de propositions garde son id imposé par les règles (les autres fichiers le repartent de zéro).
const cheminDe = (col, id) => (col === 'compteursAssistant' && id === 'propositions' ? `${col}/${id}` : `${col}/l29_${id}`);

// [collection, id du document semé, lecture équipe ? (get), liste équipe ?]
//   'E' = équipe et admin ; 'A' = admin seul ; sinon un objet {equipeGet, equipeList, adminGet, adminList}.
const E = { equipeGet: true, equipeList: true, adminGet: true, adminList: true };
const A = { equipeGet: false, equipeList: false, adminGet: true, adminList: true };
const COLLECTIONS = [
  ['users', 'u_cible', E],
  ['settings', 'general', { equipeGet: true, equipeList: false, adminGet: true, adminList: true }],
  ['clients', 'c1', E], ['offres', 'o1', E], ['operations', 'op1', E], ['encaissements', 'en1', E], ['ventes', 've1', E],
  // paie privée : sans catégorie hors paie l'équipe ne lit aucune dépense (détail : audit-roles.test.mjs)
  ['depenses', 'de1', A], ['achatsUsd', 'ac1', E], ['mouvementsCaisse', 'mo1', E], ['chargesFixes', 'ch1', A],
  ['comptesPub', 'cp1', E], ['pubPaiements', 'pp1', E], ['pixels', 'px1', E], ['services', '2027-01-01_douaa', E],
  ['reclamations', 're1', E], ['employes', 'em1', E], ['tachesPerf', 'ta1', E], ['absences', 'ab1', E],
  ['contratsPaie', 'co1', A], ['avancesSalaire', 'av1', A], ['paieMois', '2099-11', A], ['evaluationsPrimes', '2099-11', A],
  ['journal', 'jo1', A], ['imports', 'im1', A],
  ['sponsorsOuverts', 'so1', E], ['lignesSponsorOuvert', 'so1_2027-01-01', E],
  ['dossiersRh', 'em1', A], ['conges', 'cg1', A],
  ['observationsPub', 'sp1_2027010110', E], ['campagnesPub', 'meta_act_1', E],
  ['rdvStudio', 'rv1', E], ['rdvStudioJours', '2027-01-01', E], ['shootingsStudio', 'sh1', E], ['studioReglages', 'general', E],
  ['trackingPublic', 'Zx9Zx9Zx9Zx9Zx9Zx9Zx9Zx9', { equipeGet: true, equipeList: false, adminGet: true, adminList: false }],
  ['trackingLiens', 'c1', { equipeGet: true, equipeList: false, adminGet: true, adminList: true }],
  ['demandesActualisation', 'c1_2027-01-01', E],
  // D57 : demandes de vérification — l'équipe ne lit que SES demandes (testé dans verification.test.mjs) ; admin et assistant : tout.
  ['demandesVerification', 'ver_sp1', { equipeGet: false, equipeList: false, adminGet: true, adminList: true }],
  // D41 : l'employé ne lit (get) que SON bilan (id = son uid + jour : testé dans bilans-jour.test.mjs) ; ici l'id (préfixé l29_) n'est pas le sien ; jamais en liste.
  ['bilansJour', 'x_2027-01-01', { equipeGet: false, equipeList: false, adminGet: true, adminList: true }],
  // D43 : relances tracées lues par l'équipe, l'admin et l'assistant (écriture : bloc dédié, testé dans relances.test.mjs).
  ['relances', 're1', E],
  // D54 : objectifs de la semaine — global (id = semaine) lu par l'admin et l'assistant ; l'employé lit seulement SON document (testé dans objectifs-semaine.test.mjs).
  ['objectifsSemaine', '2027-S01', { equipeGet: false, equipeList: false, adminGet: true, adminList: true }],
  // D55 : clôture de caisse — l'équipe lit (get) seulement SES comptages (id absent permis) ; ici le document semé a un autre uid.
  ['comptagesCaisse', '2027-01-01_16h', { equipeGet: false, equipeList: false, adminGet: true, adminList: true }],
  // D51/D61 : avances rendues aux clients — lues par l'équipe, l'admin et l'assistant (écriture : remboursements.test.mjs).
  ['remboursements', 'rm1', E],
  // §52 : compteurs d'activité — l'employé lit seulement les siens (testé dans activite.test.mjs) ; admin et assistant : tout.
  ['activiteJour', 'x_2027-01-01', { equipeGet: false, equipeList: false, adminGet: true, adminList: true }],
  // §59 : anomalies détectées — écrites par l'équipe (création seule, anomalies.test.mjs), lues par l'admin et l'assistante seulement.
  ['anomalies', '2027-01-01_x', { equipeGet: false, equipeList: false, adminGet: true, adminList: true }],
  // « Mon salaire, ma prime » : l'employé lit seulement SON document (testé dans paie-employe.test.mjs) ; admin et assistant : tout.
  ['paieEmploye', 'x', { equipeGet: false, equipeList: false, adminGet: true, adminList: true }],
  ['propositionsAssistant', 'pa_x1', A],
  ['compteursAssistant', 'propositions', { equipeGet: false, equipeList: false, adminGet: true, adminList: false }],
  ['auditAssistant', 'pa_x1_creation', A], ['paieAssistant', 'em1', A],
  // Lots 9, 10 et planning (écriture : lots-9-10-planning.test.mjs). Fiche : l'employé ne lit que la sienne (ici : pas la sienne).
  ['planningSemaines', '2027-01-03', E], ['planningHoraires', '2027-01-03', E], ['planningConges', 'cge1', E], ['planningFeries', '2027-01-01', E], ['problemes', 'pb1', E],
  ['rapportsMidi', '2027-01-01_x', E], ['passationsSoir', '2027-01-01_x', E],
  ['fichesJour', '2027-01-01_x', { equipeGet: false, equipeList: false, adminGet: true, adminList: true }],
  ['cloturesMois', '2026-01', A], ['cloturesMoisPrive', '2026-01', A],   // LOT4
  // Discussion avec l'assistante : chacun les siennes (testé dans discussion.test.mjs) ; admin et assistant : tout.
  ['discussions', 'x_2027-01-01_1', { equipeGet: false, equipeList: false, adminGet: true, adminList: true }],
];

// Le contenu des documents semés n'a aucune importance pour une LECTURE : seules les règles de lecture comptent.
// Couverture : TOUTES les collections déclarées dans firestore.rules figurent ici (alertes : test dédié ci-dessous).
test('couverture : chaque collection de firestore.rules est testée (aucune collection oubliée)', () => {
  const regles = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
  const dansRegles = [...regles.matchAll(/^\s{4}match \/([A-Za-z]+)\/\{/gm)].map((m) => m[1]).filter((c) => c !== 'databases');
  // cachets : lisible par l'ADMIN seul (pas même l'assistante ; testé dans cachets.test.mjs).
  // badges : lisible par son seul titulaire, pas même par l'assistant (testé dans badges.test.mjs).
  const testees = new Set([...COLLECTIONS.map(([c]) => c), 'alertes', 'badges', 'cachets', 'siteMasquees', 'siteRembourses']);
  const manquantes = dansRegles.filter((c) => !testees.has(c));
  const en_trop = [...testees].filter((c) => !dansRegles.includes(c));
  if (manquantes.length || en_trop.length) throw new Error(`manquantes : ${manquantes} ; en trop : ${en_trop}`);
});

for (const [col, id, droits] of COLLECTIONS) {
  test(`${col} — lecture (get et liste) : assistant actif AUTORISÉ ; désactivé, anonyme, sans profil, admin désactivé refusés ; équipe et admin inchangés`, async () => {
    const chemin = cheminDe(col, id);
    const donnee = col === 'trackingPublic' ? { v: 1, actif: true, client: 'X', sponsors: [], autres: 0, publieLe: NOW } : { a: 1, actif: true };
    await seed(chemin, donnee);
    const liste = async (uid) => getDocs(query(collection(await db(uid), col)));
    // assistant actif : TOUT
    await ok(lire(U.assistant, chemin));
    await ok(liste(U.assistant));
    // assistant désactivé et comptes sans droit : RIEN (sauf la projection publique ACTIVE, lisible par n'importe qui par `get`)
    for (const uid of [U.assistantInactif, U.inactif, U.adminInactif, U.sansProfil, 'anonyme']) {
      // trackingPublic ACTIF : `get` ouvert au public (par conception) ; on n'y teste que la liste
      if (col !== 'trackingPublic') await ko(lire(uid, chemin));
      await ko(liste(uid));
    }
    // équipe : exactement comme avant le lot 29 (aucun droit gagné)
    await (droits.equipeGet ? ok : ko)(lire(U.douaa, chemin));
    await (droits.equipeList ? ok : ko)(liste(U.douaa));
    await (droits.adminGet ? ok : ko)(lire(U.admin, chemin));
    await (droits.adminList ? ok : ko)(liste(U.admin));
  });
}

test('alertes — assistant actif lit TOUT (y compris visibilité admin et contrôle interne) ; équipe : seulement visibilité equipe ; désactivé : rien', async () => {
  const priv = nid('alr'); const pub = nid('alr');
  await seed(`alertes/${priv}`, F.alerte(U.admin, { visibilite: 'admin' }));
  await seed(`alertes/${pub}`, F.alerte(U.admin, { visibilite: 'equipe' }));
  await ok(lire(U.assistant, `alertes/${priv}`));
  await ok(lire(U.assistant, `alertes/${pub}`));
  await ok(getDocs(query(collection(await db(U.assistant), 'alertes'))));
  await ko(lire(U.douaa, `alertes/${priv}`));
  await ok(lire(U.douaa, `alertes/${pub}`));
  await ko(getDocs(query(collection(await db(U.douaa), 'alertes'))));
  await ok(getDocs(query(collection(await db(U.douaa), 'alertes'), where('visibilite', '==', 'equipe'))));
  for (const uid of [U.assistantInactif, U.inactif, U.adminInactif, U.sansProfil, 'anonyme']) await ko(lire(uid, `alertes/${pub}`));
});

test('settings/controle (supervision admin) : l\'assistant actif le lit ; l\'équipe jamais', async () => {
  await seed('settings/controle', { nbConstats: 1 });
  await ok(lire(U.assistant, 'settings/controle'));
  await ok(lire(U.admin, 'settings/controle'));
  await ko(lire(U.douaa, 'settings/controle'));
  await ko(lire(U.assistantInactif, 'settings/controle'));
});

test('compteursAssistant : l\'assistant lit n\'importe quel document ; l\'admin seulement `propositions` ; la liste reste refusée à l\'admin et à l\'équipe', async () => {
  await seed('compteursAssistant/autre', { n: 1, dernier: 'pa_x' });
  await ok(lire(U.assistant, 'compteursAssistant/autre'));
  await ko(lire(U.admin, 'compteursAssistant/autre'));
  await ko(lire(U.douaa, 'compteursAssistant/propositions'));
});

test('chemins inconnus et sous-collections : toujours refusés, même à l\'assistant (règle finale inchangée)', async () => {
  for (const chemin of ['inconnue/x', 'clients/c1/notes/n1', 'users/u_admin/prive/x', 'paieMois/2027-01/lignes/douaa', 'settings/general/secret/x']) {
    await seed(chemin, { a: 1 });
    await ko(lire(U.assistant, chemin));
  }
});

// ---------------------------------------------------------------------------------------------------------------
// ÉCRITURE : inchangée. L'assistant ne crée, ne modifie, ne supprime RIEN de plus.
// ---------------------------------------------------------------------------------------------------------------
test('écriture : aucune SUPPRESSION par l\'assistant, dans aucune collection', async () => {
  for (const [col, id] of COLLECTIONS) {
    const chemin = cheminDe(col, id);
    await seed(chemin, { a: 1 });
    await ko(supprimer(U.assistant, chemin));
  }
  const a = nid('alr'); await seed(`alertes/${a}`, F.alerteAssistant(U.assistant));
  await ko(supprimer(U.assistant, `alertes/${a}`));
});

test('écriture : aucune MODIFICATION par l\'assistant hors de ses droits existants (argent, clients, profils, rôles, réglages, paie, RH, tracking)', async () => {
  const patch = { updatedAt: Date.now(), updatedBy: U.assistant };
  const interdits = COLLECTIONS.filter(([col]) => !['campagnesPub', 'demandesActualisation', 'propositionsAssistant', 'compteursAssistant',
    'observationsPub'].includes(col));
  for (const [col, id] of interdits) {
    await seed(cheminDe(col, id), { a: 1 });
    await ko(modifier(U.assistant, cheminDe(col, id), patch));
  }
  // profils : ni rôle, ni actif, ni langue, ni le profil d'un autre
  await ko(modifier(U.assistant, `users/${U.assistant}`, { role: 'admin', ...patch }));
  await ko(modifier(U.assistant, `users/${U.assistant}`, { actif: true, ...patch }));
  await ko(modifier(U.assistant, `users/${U.douaa}`, { role: 'admin', ...patch }));
  await ko(modifier(U.assistant, `users/${U.admin}`, { actif: false, ...patch }));
  // l'historique des observations et les propositions existantes ne se modifient pas
  const o = F.observationPub(U.assistant); await seed(`observationsPub/${F.idObs(o)}`, o);
  await ko(modifier(U.assistant, `observationsPub/${F.idObs(o)}`, { statutPlateforme: 'en_pause' }));
  await seed('propositionsAssistant/pa_lot29', { statut: 'a_valider', source: 'assistant' });
  await ko(modifier(U.assistant, 'propositionsAssistant/pa_lot29', { statut: 'validee' }));
});

test('écriture : aucune CRÉATION par l\'assistant d\'argent, de client, de sponsor, de profil, de réglage, de paie, de journal, de tracking', async () => {
  const u = U.assistant;
  await ko(creer(u, `depenses/${nid('dep')}`, F.depense(u)));
  await ko(creer(u, `encaissements/${nid('enc')}`, F.encaissement(u)));
  await ko(creer(u, `ventes/${nid('ven')}`, F.vente(u)));
  await ko(creer(u, `clients/${nid('cli')}`, F.client(u)));
  await ko(creer(u, `operations/${nid('ope')}`, F.operation(u)));
  await ko(creer(u, `offres/${nid('off')}`, F.offre(u)));
  await ko(creer(u, `achatsUsd/${nid('ach')}`, F.achatUsd(u)));
  await ko(creer(u, `mouvementsCaisse/${nid('mou')}`, F.ajustement(u)));
  await ko(creer(u, `chargesFixes/${nid('chg')}`, F.chargeFixe(u)));
  await ko(creer(u, `contratsPaie/${nid('cpa')}`, F.contratPaie(u)));
  await ko(creer(u, `avancesSalaire/${nid('ava')}`, F.avanceSalaire(u)));
  await ko(creer(u, `paieMois/2099-01`, F.paieMois(u)));
  await ko(creer(u, `journal/${nid('jrn')}`, F.journal(u)));
  await ko(creer(u, `employes/${nid('emp')}`, F.employe(u)));
  await ko(creer(u, `users/${nid('usr')}`, F.userDoc(u, { role: 'admin' })));
  await ko(creer(u, `settings/general`, { ...SETTINGS, updatedBy: u }));
  await ko(creer(u, `settings/controle`, { nbConstats: 0 }));
  await ko(creer(u, `trackingPublic/${'A'.repeat(22)}`, { v: 1, actif: true, client: 'X', sponsors: [], autres: 0, publieLe: Date.now() }));
  await ko(creer(u, `trackingLiens/${nid('cli')}`, { code: 'A'.repeat(22), actif: true, creeLe: Date.now(), majLe: Date.now(), majPar: u }));
  await ko(creer(u, `dossiersRh/${nid('emp')}`, { poste: 'x', ...F.employe(u) }));
  await ko(creer(u, `paieAssistant/${nid('emp')}`, { employeId: 'x', nom: 'X' }));
  await ko(creer(u, `auditAssistant/pa_x_validation`, { action: 'validation' }));
  await ko(creer(u, `evaluationsPrimes/2099-01`, { mois: '2099-01', etat: 'brouillon' }));
  await ko(creer(u, `imports/${nid('imp')}`, F.importRapport(u)));
});

test('écriture : les droits d\'écriture DÉJÀ prévus restent ouverts (alerte, campagnes, observation) — non régression', async () => {
  const u = U.assistant;
  const a = F.alerteAssistant(u);
  await ok(creer(u, `alertes/cle_${a.cle}`, a));
  const c = F.campagnesPub(u);
  await ok(creer(u, `campagnesPub/meta_act_${nid('m')}`, c));
  const o = F.observationPub(u);
  await ok(creer(u, `observationsPub/${F.idObs(o)}`, o));
});

// ---------------------------------------------------------------------------------------------------------------
// Désactivation : « Réglages › Utilisateurs › Actif : non » coupe TOUT, immédiatement.
// ---------------------------------------------------------------------------------------------------------------
test('révocation : assistant désactivé = plus aucune lecture ; réactivé = lecture rendue ; rôle changé en équipe = lecture équipe seulement', async () => {
  const uid = U.assistantInactif;
  const profilAssistant = (actif, role = 'assistant') => ({ nom: uid, email: `${uid}@test.local`, langue: 'fr', role, membre: null, actif,
    createdAt: NOW, createdBy: 'console', updatedAt: NOW, updatedBy: 'console' });
  await seed('journal/jo_rev', { a: 1 }); await seed('contratsPaie/co_rev', { a: 1 }); await seed('clients/c_rev', { a: 1 });
  try {
    for (const chemin of ['journal/jo_rev', 'contratsPaie/co_rev', 'clients/c_rev', 'settings/general', `users/${U.admin}`]) await ko(lire(uid, chemin));
    await seed(`users/${uid}`, profilAssistant(true));
    for (const chemin of ['journal/jo_rev', 'contratsPaie/co_rev', 'clients/c_rev', 'settings/general', `users/${U.admin}`]) await ok(lire(uid, chemin));
    await seed(`users/${uid}`, profilAssistant(true, 'equipe'));
    await ok(lire(uid, 'clients/c_rev'));
    await ko(lire(uid, 'journal/jo_rev'));
    await ko(lire(uid, 'contratsPaie/co_rev'));
  } finally {
    await seed(`users/${uid}`, profilAssistant(false));
  }
  await ko(lire(uid, 'journal/jo_rev'));
});

test('équipe : aucun droit gagné — RH, paie, primes, journal, imports, propositions, audit, projection paie, liens secrets (liste) restent fermés', async () => {
  for (const [col, id] of [['dossiersRh', 'em1'], ['conges', 'cg1'], ['contratsPaie', 'co1'], ['avancesSalaire', 'av1'], ['paieMois', '2099-11'],
    ['evaluationsPrimes', '2099-11'], ['journal', 'jo1'], ['imports', 'im1'], ['chargesFixes', 'ch1'], ['propositionsAssistant', 'pa_x1'],
    ['auditAssistant', 'pa_x1_creation'], ['paieAssistant', 'em1'], ['compteursAssistant', 'propositions']]) {
    await seed(cheminDe(col, id), { a: 1 });
    await ko(lire(U.douaa, cheminDe(col, id)));
    await ko(getDocs(query(collection(await db(U.douaa), col))));
  }
  await ko(getDocs(query(collection(await db(U.douaa), 'trackingLiens'))));
  await ko(getDocs(query(collection(await db(U.douaa), 'settings'))));
  await ko(getDocs(query(collection(await db(U.douaa), 'trackingPublic'))));
});

void ROLES; void ROLE_UID; void TODAY; void maj; void doc; void setDoc; void deleteDoc; void updateDoc;
