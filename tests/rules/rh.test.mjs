// RH : dossiersRh/{employeId} et conges/{id} — admin seulement (lecture comprise). Autorisé ET refusé.
import { test } from 'node:test';
import { env, U, ROLES, ROLE_UID, seed, maj, ok, ko, creer, modifier, lire, supprimer, sans, nid, meta, db, getDocs, collection } from './helpers.mjs';

await env();

const dossier = (uid, over = {}) => ({ poste: 'Media buyer', contrat: 'CDD', dateEmbauche: '2026-01-05', finContrat: '2027-01-04', finEssai: null,
  telephone: '0550', urgence: '', notes: 'ok', droitAnnuel: 30, source: 'app', ...meta(uid), ...over });
const conge = (uid, over = {}) => ({ employeId: 'douaa', type: 'annuel', du: '2026-03-01', au: '2026-03-05', jours: 5, note: '', source: 'app', ...meta(uid), ...over });

for (const role of ROLES) {
  const permis = role === 'admin';
  const uid = ROLE_UID[role];
  // Lot 29 (D31) : l'assistant actif lit aussi les dossiers RH (écriture : jamais).
  const lecteurRh = permis || role === 'assistant';
  test(`dossiersRh — lecture par ${role} : ${lecteurRh ? 'autorisée' : 'refusée'}`, async () => {
    const id = nid('emp'); await seed(`dossiersRh/${id}`, dossier(U.admin));
    await (lecteurRh ? ok : ko)(lire(uid, `dossiersRh/${id}`));
  });
  test(`dossiersRh — création par ${role} : ${permis ? 'autorisée' : 'refusée'}`, async () => {
    await (permis ? ok : ko)(creer(uid, `dossiersRh/${nid('emp')}`, dossier(uid)));
  });
  // Lot 24 (D27) : le compte assistant lit les congés (rappels) ; il n'y écrit jamais (création / suppression refusées).
  const lecteur = permis || role === 'assistant';
  test(`conges — lecture par ${role} : ${lecteur ? 'autorisée' : 'refusée'}`, async () => {
    const id = nid('cge'); await seed(`conges/${id}`, conge(U.admin));
    await (lecteur ? ok : ko)(lire(uid, `conges/${id}`));
  });
  test(`conges — création par ${role} : ${permis ? 'autorisée' : 'refusée'}`, async () => {
    await (permis ? ok : ko)(creer(uid, `conges/${nid('cge')}`, conge(uid)));
  });
  test(`conges — suppression par ${role} : ${permis ? 'autorisée' : 'refusée'}`, async () => {
    const id = nid('cge'); await seed(`conges/${id}`, conge(U.admin));
    await (permis ? ok : ko)(supprimer(uid, `conges/${id}`));
  });
}

test('RH — requête de collection : admin oui, équipe non', async () => {
  await ok(getDocs(collection(await db(U.admin), 'conges')));
  await ko(getDocs(collection(await db(U.douaa), 'conges')));
  await ko(getDocs(collection(await db(U.douaa), 'dossiersRh')));
  await ko(getDocs(collection(await db(U.ryma), 'dossiersRh')));
});

test('dossiersRh — l\'équipe ne modifie ni ne supprime ; personne ne supprime', async () => {
  const id = nid('emp'); await seed(`dossiersRh/${id}`, dossier(U.admin));
  await ko(modifier(U.douaa, `dossiersRh/${id}`, { notes: 'x', ...maj(U.douaa) }));
  await ko(supprimer(U.douaa, `dossiersRh/${id}`));
  await ok(modifier(U.admin, `dossiersRh/${id}`, { notes: 'mis à jour', ...maj(U.admin) }));
  await ko(supprimer(U.admin, `dossiersRh/${id}`));
});

for (const [nom, over] of [
  ['contrat inconnu', { contrat: 'Pirate' }], ['date invalide', { dateEmbauche: '05/01/2026' }], ['champ inconnu', { salaire: 1 }],
  ['droit annuel flottant', { droitAnnuel: 2.5 }], ['droit annuel énorme', { droitAnnuel: 999 }], ['notes trop longues', { notes: 'x'.repeat(2001) }],
  ['createdBy d\'un autre', { createdBy: U.douaa }],
]) {
  test(`dossiersRh — création refusée : ${nom}`, async () => { await ko(creer(U.admin, `dossiersRh/${nid('emp')}`, dossier(U.admin, over))); });
}
test('dossiersRh — dossier minimal (champs facultatifs absents) accepté', async () => {
  await ok(creer(U.admin, `dossiersRh/${nid('emp')}`, { ...meta(U.admin), source: 'app' }));
});

for (const [nom, over] of [
  ['type inconnu', { type: 'vacances' }], ['fin avant début', { du: '2026-03-05', au: '2026-03-01' }], ['0 jour', { jours: 0 }],
  ['jours flottants', { jours: 2.5 }], ['91 jours', { jours: 91 }], ['date invalide', { du: 'demain' }], ['champ inconnu', { paye: true }],
  ['note trop longue', { note: 'x'.repeat(121) }],
]) {
  test(`conges — création refusée : ${nom}`, async () => { await ko(creer(U.admin, `conges/${nid('cge')}`, conge(U.admin, over))); });
}
test('conges — champ requis manquant refusé', async () => { await ko(creer(U.admin, `conges/${nid('cge')}`, sans(conge(U.admin), 'jours'))); });
test('conges — modification par l\'admin autorisée, par l\'équipe refusée', async () => {
  const id = nid('cge'); await seed(`conges/${id}`, conge(U.admin));
  await ok(modifier(U.admin, `conges/${id}`, { note: 'corrigé', ...maj(U.admin) }));
  await ko(modifier(U.douaa, `conges/${id}`, { note: 'x', ...maj(U.douaa) }));
});

// Paie pro : matricule, n° de sécurité sociale et salaire déclaré (brut, CNAS, IRG, net) — admin seul, entiers positifs ou absents.
test('dossiersRh — salaire déclaré : accepté (entiers ≥ 0 ou null), refusé si négatif, décimal, texte, trop long ou champ inconnu', async () => {
  const bon = { matricule: 'M-12', numSs: '000000000000', declare: true, brutDzd: 100000, cnasDzd: 9000, irgDzd: 12000, netDeclareDzd: 79000 };
  await ok(creer(U.admin, `dossiersRh/${nid('emp')}`, dossier(U.admin, bon)));
  await ok(creer(U.admin, `dossiersRh/${nid('emp')}`, dossier(U.admin, { declare: false, brutDzd: null, netDeclareDzd: null })));
  for (const m of [{ brutDzd: -1 }, { cnasDzd: 1.5 }, { irgDzd: '12000' }, { netDeclareDzd: 2000000000 }, { declare: 'oui' },
    { matricule: 'x'.repeat(31) }, { numSs: 'y'.repeat(31) }, { salaireNet: 5 }]) {
    await ko(creer(U.admin, `dossiersRh/${nid('emp')}`, dossier(U.admin, m)), JSON.stringify(m));
  }
  await ko(creer(U.douaa, `dossiersRh/${nid('emp')}`, dossier(U.douaa, bon)));
});
