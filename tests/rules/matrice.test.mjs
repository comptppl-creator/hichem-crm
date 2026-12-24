// Matrice d'accès (ARCHITECTURE.md §4.2) : pour chaque collection du §3 et chaque rôle
// (anonyme, connecté sans profil, profil désactivé, admin désactivé, équipe, admin),
// lecture / création / modification / suppression, autorisées ET refusées.
import { test } from 'node:test';
import {
  env, ROLES, ROLE_UID, U, nid, seed, maj, ok, ko, creer, modifier, lire, supprimer, profil,
  db, getDocs, collection, query, where,
} from './helpers.mjs';
import * as F from './fabriques.mjs';

const E = ['equipe', 'admin'];
const EA = ['equipe', 'admin', 'assistant']; // alertes, campagnes : l'assistant y ÉCRIT aussi (création / modification)
// Lot 29 (D31) : l'assistant ACTIF LIT toutes les collections (get et list). Sa colonne « lecture » est donc ajoutée
// automatiquement ; ses droits d'écriture restent ceux listés (création / modif / suppression) : voir assistant-lecture.test.mjs.
const avecAssistant = (liste) => (liste.includes('assistant') ? liste : [...liste, 'assistant']);
const A = ['admin'];
const AUCUN = [];

const MEMBRE = { [U.douaa]: 'douaa', [U.admin]: 'dirigeant' };
let jourN = 0;
const jourUnique = () => {
  const d = new Date(Date.UTC(2027, 0, 1) + (jourN++) * 86_400_000);
  return d.toISOString().slice(0, 10);
};

const SPECS = [
  { col: 'users', fab: (uid) => F.userDoc(uid), patch: (uid) => ({ nom: 'Renommé', ...maj(uid) }),
    lecture: E, creation: A, modif: A, suppr: A },
  { col: 'clients', fab: F.client, patch: (uid) => ({ notes: 'maj', ...maj(uid) }),
    lecture: E, creation: E, modif: E, suppr: A },
  { col: 'offres', fab: F.offre, patch: (uid) => ({ nom: 'Pack modifié', ...maj(uid) }),
    lecture: E, creation: A, modif: A, suppr: A },
  { col: 'operations', fab: F.operation, patch: (uid) => ({ note: 'maj', ...maj(uid) }),
    lecture: E, creation: E, modif: E, suppr: A },
  { col: 'encaissements', fab: F.encaissement, patch: (uid) => ({ note: 'maj', ...maj(uid) }),
    lecture: E, creation: E, modif: A, suppr: A },
  { col: 'ventes', fab: F.vente, patch: (uid) => ({ note: 'maj', ...maj(uid) }),
    lecture: E, creation: E, modif: A, suppr: A },
  { col: 'depenses', fab: F.depense, patch: (uid) => ({ note: 'maj', ...maj(uid) }),
    lecture: E, creation: E, modif: A, suppr: A },
  { col: 'achatsUsd', fab: F.achatUsd, patch: (uid) => ({ fournisseur: 'Autre', ...maj(uid) }),
    lecture: E, creation: A, modif: A, suppr: A },
  { col: 'mouvementsCaisse', fab: F.ajustement, patch: (uid) => ({ motif: 'Autre', ...maj(uid) }),
    lecture: E, creation: A, modif: AUCUN, suppr: A },
  { col: 'chargesFixes', fab: F.chargeFixe, patch: (uid) => ({ montantDzd: 31000, ...maj(uid) }),
    lecture: A, creation: A, modif: A, suppr: A },
  { col: 'comptesPub', fab: F.comptePub, patch: (uid) => ({ nom: 'Renommé', ...maj(uid) }),
    lecture: E, creation: A, modif: A, suppr: A },
  { col: 'pubPaiements', fab: F.pubPaiement, patch: (uid) => ({ note: 'maj', ...maj(uid) }),
    lecture: E, creation: E, modif: AUCUN, suppr: A },
  { col: 'pixels', fab: F.pixel, patch: (uid) => ({ nom: 'Renommé', ...maj(uid) }),
    lecture: E, creation: E, modif: E, suppr: A },
  { col: 'services',
    fab: (uid) => { const j = jourUnique(); const m = MEMBRE[uid] ?? 'wissem'; return F.service(uid, m, { jour: j }); },
    id: (data) => `${data.jour}_${data.membre}`,
    patch: (uid) => ({ compteRendu: 'Complété', ...maj(uid) }),
    lecture: E, creation: E, modif: E, suppr: A },
  { col: 'reclamations', fab: F.reclamation, patch: (uid) => ({ resolution: 'En cours', ...maj(uid) }),
    lecture: E, creation: E, modif: E, suppr: A },
  { col: 'employes', fab: F.employe, patch: (uid) => ({ objectifMensuel: 150, ...maj(uid) }),
    lecture: E, creation: A, modif: A, suppr: A },
  { col: 'tachesPerf', fab: F.tachePerf, patch: (uid) => ({ nombre: 4, ...maj(uid) }),
    lecture: E, creation: A, modif: A, suppr: A },
  { col: 'absences', fab: F.absence, patch: (uid) => ({ justifiee: true, ...maj(uid) }),
    lecture: E, creation: A, modif: A, suppr: A },
  { col: 'contratsPaie', fab: F.contratPaie, patch: (uid) => ({ salaireBaseDzd: 45000, ...maj(uid) }),
    lecture: A, creation: A, modif: A, suppr: A },
  { col: 'avancesSalaire', fab: F.avanceSalaire, patch: (uid) => ({ actif: false, ...maj(uid) }),
    lecture: A, creation: A, modif: A, suppr: A },
  { col: 'paieMois', fab: F.paieMois, patch: (uid) => ({ lignes: { douaa: {} } }),
    lecture: A, creation: A, modif: A, suppr: A },
  { col: 'journal', fab: F.journal, patch: () => ({ action: 'falsifie' }),
    lecture: A, creation: E, modif: AUCUN, suppr: AUCUN },
  { col: 'imports', fab: F.importRapport, patch: () => ({ etat: 'termine' }),
    lecture: A, creation: A, modif: A, suppr: A },
  // L'assistant écrit des alertes de source 'assistant' sous l'id 'cle_' + cle ; l'équipe, des notes.
  { col: 'alertes', fab: (uid) => (uid === U.assistant ? F.alerteAssistant(uid) : F.alerte(uid)),
    id: (data) => (data.cle ? `cle_${data.cle}` : nid('alr')),
    patch: (uid) => ({ texte: 'Mis à jour', ...maj(uid) }),
    lecture: EA, creation: EA, modif: EA, suppr: A },
  // Observations pub (lot 18) : l'assistant (et l'admin) CRÉENT seulement, id {sponsorId}_{AAAAMMJJHH} ; historique jamais
  // modifié ; lecture équipe + admin (l'assistant ne lit qu'un id inexistant : voir observations-pub.test.mjs).
  { col: 'observationsPub', fab: (uid) => F.observationPub(uid), id: F.idObs,
    patch: () => ({ statutPlateforme: 'en_pause' }),
    lecture: E, creation: ['admin', 'assistant'], modif: AUCUN, suppr: A },
  // Campagnes d'un compte pub (lot 23) : écrites par l'assistant (ou l'admin), lues par l'équipe, l'admin et l'assistant ;
  // suppression admin seulement. Détails : tests/rules/campagnes.test.mjs.
  { col: 'campagnesPub', fab: (uid) => F.campagnesPub(uid), id: () => `meta_act_${nid('m')}`,
    patch: () => ({ compteNom: 'Renommé' }),
    lecture: EA, creation: ['admin', 'assistant'], modif: ['admin', 'assistant'], suppr: A },
];

await env();

for (const s of SPECS) {
  const idDe = (data) => (s.id ? s.id(data) : nid(s.col.slice(0, 3)));
  for (const role of ROLES) {
    const uid = ROLE_UID[role];
    const attend = (liste) => (liste.includes(role) ? ok : ko);
    const verbe = (liste) => (liste.includes(role) ? 'autorisé' : 'refusé');
    const lecteurs = avecAssistant(s.lecture);

    test(`${s.col} — lecture par ${role} : ${verbe(lecteurs)}`, async () => {
      const data = s.fab(U.admin);
      const path = `${s.col}/${idDe(data)}`;
      await seed(path, data);
      await attend(lecteurs)(lire(uid, path));
    });

    test(`${s.col} — création par ${role} : ${verbe(s.creation)}`, async () => {
      const data = s.fab(uid);
      await attend(s.creation)(creer(uid, `${s.col}/${idDe(data)}`, data));
    });

    test(`${s.col} — modification par ${role} : ${verbe(s.modif)}`, async () => {
      const data = s.fab(uid);
      const path = `${s.col}/${idDe(data)}`;
      await seed(path, data);
      await attend(s.modif)(modifier(uid, path, s.patch(uid)));
    });

    test(`${s.col} — suppression par ${role} : ${verbe(s.suppr)}`, async () => {
      const data = s.fab(U.admin);
      const path = `${s.col}/${idDe(data)}`;
      await seed(path, data);
      await attend(s.suppr)(supprimer(uid, path));
    });
  }
}

// Requêtes (list) : mêmes droits que la lecture (+ assistant actif, lot 29)
for (const [col, rolesBruts] of [['operations', E], ['clients', E], ['contratsPaie', A], ['journal', A], ['chargesFixes', A],
  ['users', E], ['settings', A], ['encaissements', E], ['employes', E], ['paieMois', A], ['observationsPub', E], ['campagnesPub', EA],
  // Lot 24 (D27) : file « à valider » et audit = admin seul ; projection paie = admin + assistant (jamais l'équipe).
  // Lot 29 (D31) : l'assistant actif lit aussi ces collections (colonne ajoutée par avecAssistant).
  ['propositionsAssistant', A], ['auditAssistant', A], ['paieAssistant', ['admin', 'assistant']], ['compteursAssistant', AUCUN],
  ['evaluationsPrimes', A], ['avancesSalaire', A], ['imports', A], ['dossiersRh', A], ['conges', A], ['trackingLiens', A],
  ['sponsorsOuverts', E], ['lignesSponsorOuvert', E], ['rdvStudio', E], ['rdvStudioJours', E], ['shootingsStudio', E],
  ['studioReglages', E], ['offres', E], ['pixels', E], ['pubPaiements', E], ['depenses', E], ['ventes', E], ['achatsUsd', E],
  ['mouvementsCaisse', E], ['comptesPub', E], ['services', E], ['reclamations', E], ['tachesPerf', E], ['absences', E],
  ['demandesActualisation', EA], ['controlesSponsors', E], ['bilansJour', A], ['relances', E], ['trackingPublic', AUCUN]]) {
  const roles = avecAssistant(rolesBruts);
  for (const role of ROLES) {
    test(`${col} — requête par ${role} : ${roles.includes(role) ? 'autorisée' : 'refusée'}`, async () => {
      const q = query(collection(await db(ROLE_UID[role]), col));
      await (roles.includes(role) ? ok : ko)(getDocs(q));
    });
  }
}
test('operations — requête filtrée (statut == en_attente) par équipe : autorisée', async () => {
  await ok(getDocs(query(collection(await db(U.douaa), 'operations'), where('statut', '==', 'en_attente'))));
});

// users : un compte lit toujours SON profil (même désactivé, pour afficher « compte inactif »)
test('users — un profil désactivé lit le sien', async () => {
  await ok(lire(U.inactif, `users/${U.inactif}`));
});
test('users — un profil désactivé ne lit pas celui des autres', async () => {
  await ko(lire(U.inactif, `users/${U.douaa}`));
});
test('users — sans profil : lit son propre chemin (inexistant) mais pas les autres', async () => {
  await ok(lire(U.sansProfil, `users/${U.sansProfil}`));
  await ko(lire(U.sansProfil, `users/${U.admin}`));
});

// Tout le reste est interdit : collections inconnues, sous-collections
for (const path of ['inconnue/x', 'users/u_admin/prive/x', 'clients/c1/notes/n1', 'operations/o1/historique/h1',
  'settings/general/secret/x', 'paieMois/2026-12/lignes/douaa']) {
  test(`catch-all — ${path} : lecture et écriture refusées même pour l'admin`, async () => {
    await seed(path, { a: 1 });
    await ko(lire(U.admin, path));
    await ko(creer(U.admin, path, { a: 2 }));
    await ko(supprimer(U.admin, path));
    await ko(lire(U.douaa, path));
  });
}

void profil;
