// operations/{id} : traçabilité (executePar, enregistrePar, verifiePar), montants, verrou, transitions.
import { test } from 'node:test';
import {
  env, U, nid, seed, maj, ok, ko, creer, modifier, sans, deleteField, NOW, TODAY, jourDe,
  AVANT_VERROU, MS_AVANT_VERROU,
} from './helpers.mjs';
import { operation, operationLancee, MS_LANCE } from './fabriques.mjs';

await env();
const P = () => `operations/${nid('ope')}`;
const seedOp = async (data) => { const p = P(); await seed(p, data); return p; };

// ---------------------------------------------------------------- création
test('équipe : création en_attente valide autorisée', async () => {
  await ok(creer(U.douaa, P(), operation(U.douaa)));
});
test('équipe : création lancée (dateExecution + jourExecution) autorisée', async () => {
  await ok(creer(U.douaa, P(), operationLancee(U.douaa)));
});
test('compte partagé : création pour n\'importe quel exécutant autorisée', async () => {
  await ok(creer(U.partage, P(), operation(U.partage, { executePar: 'wissem' })));
});
test('compte partagé : création pour Ali (exécutant) autorisée', async () => {
  await ok(creer(U.partage, P(), operation(U.partage, { executePar: 'ali' })));
});
const refusCreation = [
  ['executePar absent', (u) => sans(operation(u), 'executePar')],
  ['executePar null', (u) => operation(u, { executePar: null })],
  ['executePar hors liste', (u) => operation(u, { executePar: 'bob' })],
  ['executePar inconnu hors import', (u) => operation(u, { executePar: 'inconnu' })],
  ['enregistrePar ≠ auth.uid', (u) => operation(u, { enregistrePar: U.ryma })],
  ['createdBy ≠ auth.uid', (u) => operation(u, { createdBy: U.ryma })],
  ['updatedBy ≠ auth.uid', (u) => operation(u, { updatedBy: U.ryma })],
  ['createdAt dans le futur', (u) => operation(u, { createdAt: NOW + 3_600_000 })],
  ['champ en trop', (u) => operation(u, { remise: 10 })],
  ['champ manquant (note)', (u) => sans(operation(u), 'note')],
  ['prix négatif', (u) => operation(u, { prixDzd: -1 })],
  ['prix non entier', (u) => operation(u, { prixDzd: 20000.5 })],
  ['prix en texte', (u) => operation(u, { prixDzd: '20000' })],
  ['budget négatif', (u) => operation(u, { budgetUsdCents: -100 })],
  ['budget non entier', (u) => operation(u, { budgetUsdCents: 10.06 })],
  ['taux nul', (u) => operation(u, { tauxAchat: 0 })],
  ['durée 0', (u) => operation(u, { dureeJours: 0 })],
  ['plateforme inconnue', (u) => operation(u, { plateforme: 'snap' })],
  ['date mal formée', (u) => operation(u, { date: '17/12/2026' })],
  ['statut inconnu', (u) => operation(u, { statut: 'payee' })],
  ['lancée sans dateExecution', (u) => operation(u, { statut: 'lance' })],
  ['dateExecution sans jourExecution', (u) => operation(u, { dateExecution: MS_LANCE })],
  ['jourExecution incohérent avec dateExecution', (u) => operationLancee(u, { jourExecution: '2026-12-31' })],
  ['dateExecution dans le futur (> 5 min)', (u) => operationLancee(u, { dateExecution: NOW + 3_600_000, jourExecution: jourDe(NOW + 3_600_000) })],
  ['dateExecution avant le verrou', (u) => operationLancee(u, { dateExecution: MS_AVANT_VERROU, jourExecution: jourDe(MS_AVANT_VERROU) })],
  ['statut verifie à la création', (u) => operationLancee(u, { statut: 'verifie', verifiePar: 'ryma', verifieParUid: U.ryma, verifieLe: NOW })],
  ['statut termine à la création', (u) => operationLancee(u, { statut: 'termine', termineLe: NOW })],
  ['verifiePar posé à la création', (u) => operationLancee(u, { verifiePar: 'ryma', verifieParUid: u, verifieLe: NOW })],
  ['probleme à la création', (u) => operation(u, { statut: 'probleme', erreur: { motif: 'x', le: NOW, parUid: u }, nbErreurs: 1 })],
  ['stockUsd false hors import', (u) => operation(u, { stockUsd: false })],
  ['source import par l\'équipe', (u) => operation(u, { source: 'import', executePar: 'inconnu' })],
  ['source absente', (u) => sans(operation(u), 'source')],
  ['libellé vide', (u) => operation(u, { libelle: '' })],
];
for (const [nom, fab] of refusCreation) {
  test(`équipe : création refusée — ${nom}`, async () => { await ko(creer(U.douaa, P(), fab(U.douaa))); });
}
test('admin : import historique (inconnu, termine, ancien, avant verrou) autorisé', async () => {
  await ok(creer(U.admin, P(), operation(U.admin, {
    source: 'import', executePar: 'inconnu', statut: 'termine', termineLe: 1_600_000_000_000,
    dateExecution: 1_600_000_000_000, jourExecution: '2020-09-13', date: '2020-09-13',
    stockUsd: false, createdAt: 1_600_000_000_000, ancien: { id: 'x', statut: 'completed' },
  })));
});
test('admin : création avec executePar hors liste refusée', async () => {
  await ko(creer(U.admin, P(), operation(U.admin, { executePar: 'bob' })));
});
test('admin : import avec executePar hors liste refusé', async () => {
  await ko(creer(U.admin, P(), operation(U.admin, { source: 'import', executePar: 'bob' })));
});

// ---------------------------------------------------------------- vérification
const verif = (uid, membre) => ({ statut: 'verifie', verifiePar: membre, verifieParUid: uid, verifieLe: Date.now(), ...maj(uid) });

test('Ryma vérifie une opération de Douaa : autorisé', async () => {
  const p = await seedOp(operationLancee(U.douaa));
  await ok(modifier(U.ryma, p, verif(U.ryma, 'ryma')));
});
test('vérificateur = exécutant : refusé', async () => {
  const p = await seedOp(operationLancee(U.douaa, { executePar: 'ryma' }));
  await ko(modifier(U.ryma, p, verif(U.ryma, 'ryma')));
});
test('admin : vérificateur = exécutant refusé aussi', async () => {
  const p = await seedOp(operationLancee(U.douaa, { executePar: 'dirigeant' }));
  await ko(modifier(U.admin, p, verif(U.admin, 'dirigeant')));
});
test('vérification au nom d\'un autre membre : refusée', async () => {
  const p = await seedOp(operationLancee(U.douaa, { executePar: 'wissem' }));
  await ko(modifier(U.douaa, p, verif(U.douaa, 'ryma')));
});
test('vérification avec verifieParUid d\'un autre compte : refusée', async () => {
  const p = await seedOp(operationLancee(U.douaa));
  await ko(modifier(U.ryma, p, { ...verif(U.ryma, 'ryma'), verifieParUid: U.admin }));
});
test('vérification avec verifiePar hors liste : refusée', async () => {
  const p = await seedOp(operationLancee(U.douaa));
  await ko(modifier(U.partage, p, verif(U.partage, 'bob')));
});
test('compte partagé : vérifie au nom de Wissem : autorisé', async () => {
  const p = await seedOp(operationLancee(U.douaa));
  await ok(modifier(U.partage, p, verif(U.partage, 'wissem')));
});
test('verifie sans vérificateur (update partiel du statut) : refusé', async () => {
  const p = await seedOp(operationLancee(U.douaa));
  await ko(modifier(U.ryma, p, { statut: 'verifie', ...maj(U.ryma) }));
});
test('réécrire verifieParUid seul (falsifier qui a vérifié) : refusé', async () => {
  const p = await seedOp(operationLancee(U.douaa, { statut: 'verifie', verifiePar: 'ryma', verifieParUid: U.ryma, verifieLe: NOW }));
  await ko(modifier(U.douaa, p, { verifieParUid: U.douaa, ...maj(U.douaa) }));
});
test('réécrire verifieLe seul : refusé', async () => {
  const p = await seedOp(operationLancee(U.douaa, { statut: 'verifie', verifiePar: 'ryma', verifieParUid: U.ryma, verifieLe: NOW }));
  await ko(modifier(U.douaa, p, { verifieLe: 1_600_000_000_000, ...maj(U.douaa) }));
});
test('verifiePar sans verifieLe : refusé', async () => {
  const p = await seedOp(operationLancee(U.douaa));
  await ko(modifier(U.ryma, p, { statut: 'verifie', verifiePar: 'ryma', verifieParUid: U.ryma, verifieLe: null, ...maj(U.ryma) }));
});

// ---------------------------------------------------------------- transitions et champs protégés
test('lancement par l\'équipe avec date : autorisé', async () => {
  const p = await seedOp(operation(U.douaa));
  await ok(modifier(U.douaa, p, { statut: 'lance', dateExecution: MS_LANCE, jourExecution: jourDe(MS_LANCE), ...maj(U.douaa) }));
});
test('lancement sans date : refusé', async () => {
  const p = await seedOp(operation(U.douaa));
  await ko(modifier(U.douaa, p, { statut: 'lance', ...maj(U.douaa) }));
});
test('lancement daté avant le verrou (update) : refusé', async () => {
  const p = await seedOp(operation(U.douaa));
  await ko(modifier(U.douaa, p, { statut: 'lance', dateExecution: MS_AVANT_VERROU, jourExecution: jourDe(MS_AVANT_VERROU), ...maj(U.douaa) }));
});
test('déplacer le jour d\'exécution avant le verrou : refusé (admin compris)', async () => {
  const p = await seedOp(operationLancee(U.douaa));
  await ko(modifier(U.admin, p, { dateExecution: MS_AVANT_VERROU, jourExecution: AVANT_VERROU, ...maj(U.admin) }));
});
test('jourExecution modifié seul (incohérent) : refusé', async () => {
  const p = await seedOp(operationLancee(U.douaa));
  await ko(modifier(U.douaa, p, { jourExecution: '2026-12-31', ...maj(U.douaa) }));
});
test('problème sans motif : refusé', async () => {
  const p = await seedOp(operationLancee(U.douaa));
  await ko(modifier(U.douaa, p, { statut: 'probleme', nbErreurs: 1, ...maj(U.douaa) }));
});
test('problème avec motif : autorisé', async () => {
  const p = await seedOp(operationLancee(U.douaa));
  await ok(modifier(U.douaa, p, { statut: 'probleme', nbErreurs: 1, erreur: { motif: 'Mauvais visuel', le: Date.now(), parUid: U.douaa }, ...maj(U.douaa) }));
});
test('équipe : remettre nbErreurs à 0 (effacer l\'historique) : refusé', async () => {
  const p = await seedOp(operationLancee(U.douaa, { nbErreurs: 2, erreur: { motif: 'x', le: NOW, parUid: U.douaa } }));
  await ko(modifier(U.douaa, p, { nbErreurs: 0, ...maj(U.douaa) }));
});
test('nbErreurs négatif : refusé (admin compris)', async () => {
  const p = await seedOp(operationLancee(U.douaa));
  await ko(modifier(U.admin, p, { nbErreurs: -1, ...maj(U.admin) }));
});
for (const [champ, val] of [['prixDzd', 1], ['budgetUsdCents', 0], ['tauxAchat', 200], ['clientId', 'cli_autre'],
  ['executePar', 'ryma'], ['stockUsd', false], ['commandeLe', NOW - 1000], ['ancien', { id: 'x' }]]) {
  test(`équipe : modifier ${champ} est refusé`, async () => {
    const p = await seedOp(operation(U.douaa));
    await ko(modifier(U.douaa, p, { [champ]: val, ...maj(U.douaa) }));
  });
}
test('admin : corriger le prix est autorisé', async () => {
  const p = await seedOp(operation(U.douaa));
  await ok(modifier(U.admin, p, { prixDzd: 18000, ...maj(U.admin) }));
});
test('admin : prix négatif refusé', async () => {
  const p = await seedOp(operation(U.douaa));
  await ko(modifier(U.admin, p, { prixDzd: -5, ...maj(U.admin) }));
});
test('admin : changer d\'exécutant (dans la liste) autorisé', async () => {
  const p = await seedOp(operation(U.douaa));
  await ok(modifier(U.admin, p, { executePar: 'wissem', ...maj(U.admin) }));
});
test('supprimer executePar par update partiel : refusé (admin compris)', async () => {
  const p = await seedOp(operation(U.douaa));
  await ko(modifier(U.admin, p, { executePar: deleteField(), ...maj(U.admin) }));
});
test('enregistrePar : immuable (admin compris)', async () => {
  const p = await seedOp(operation(U.douaa));
  await ko(modifier(U.admin, p, { enregistrePar: U.admin, ...maj(U.admin) }));
});
test('createdBy / source : immuables', async () => {
  const p = await seedOp(operation(U.douaa));
  await ko(modifier(U.douaa, p, { createdBy: U.ryma, ...maj(U.douaa) }));
  await ko(modifier(U.admin, p, { source: 'import', ...maj(U.admin) }));
});
test('updatedBy falsifié : refusé', async () => {
  const p = await seedOp(operation(U.douaa));
  await ko(modifier(U.douaa, p, { note: 'x', updatedAt: Date.now(), updatedBy: U.ryma }));
});
test('équipe : modifier une opération terminée : refusé ; admin : autorisé', async () => {
  const p = await seedOp(operationLancee(U.douaa, { statut: 'termine', termineLe: NOW, verifiePar: 'ryma', verifieParUid: U.ryma, verifieLe: NOW }));
  await ko(modifier(U.ryma, p, { note: 'x', ...maj(U.ryma) }));
  await ok(modifier(U.admin, p, { note: 'x', ...maj(U.admin) }));
});
test('terminer sans termineLe : refusé', async () => {
  const p = await seedOp(operationLancee(U.douaa, { statut: 'verifie', verifiePar: 'ryma', verifieParUid: U.ryma, verifieLe: NOW }));
  await ko(modifier(U.douaa, p, { statut: 'termine', ...maj(U.douaa) }));
});
test('terminer avec termineLe : autorisé', async () => {
  const p = await seedOp(operationLancee(U.douaa, { statut: 'verifie', verifiePar: 'ryma', verifieParUid: U.ryma, verifieLe: NOW }));
  await ok(modifier(U.douaa, p, { statut: 'termine', termineLe: Date.now(), ...maj(U.douaa) }));
});
test('équipe : ajouter un champ inconnu : refusé', async () => {
  const p = await seedOp(operation(U.douaa));
  await ko(modifier(U.douaa, p, { remise: 1000, ...maj(U.douaa) }));
});
test('équipe : dateExecution dans le futur : refusée', async () => {
  const p = await seedOp(operation(U.douaa));
  const t = Date.now() + 3_600_000;
  await ko(modifier(U.douaa, p, { statut: 'lance', dateExecution: t, jourExecution: jourDe(t), ...maj(U.douaa) }));
});
void TODAY;

// ---------------------------------------------------------------- cycle de vie complet par l'équipe
// (régression : la règle update dépassait la limite de 1000 expressions pour le rôle equipe)
test('cycle complet par l\'équipe : créer → lancer → vérifier → problème → relancer → vérifier → terminer', async () => {
  const p = P();
  await ok(creer(U.douaa, p, operation(U.douaa)));
  const t = Date.now() - 60_000;
  await ok(modifier(U.douaa, p, { statut: 'lance', dateExecution: t, jourExecution: jourDe(t), ...maj(U.douaa) }));
  await ok(modifier(U.ryma, p, verif(U.ryma, 'ryma')));
  await ok(modifier(U.ryma, p, { statut: 'probleme', nbErreurs: 1, erreur: { motif: 'Ciblage faux', le: Date.now(), parUid: U.ryma },
    verifiePar: null, verifieParUid: null, verifieLe: null, ...maj(U.ryma) }));
  await ok(modifier(U.douaa, p, { statut: 'lance', dateExecution: Date.now() - 1000, jourExecution: jourDe(Date.now() - 1000), ...maj(U.douaa) }));
  await ko(modifier(U.douaa, p, verif(U.douaa, 'douaa')));
  await ok(modifier(U.partage, p, verif(U.partage, 'wissem')));
  await ok(modifier(U.ryma, p, { statut: 'termine', termineLe: Date.now(), ...maj(U.ryma) }));
  await ko(modifier(U.ryma, p, { statut: 'probleme', erreur: { motif: 'x', le: Date.now(), parUid: U.ryma }, nbErreurs: 2, ...maj(U.ryma) }));
});
test('équipe : retirer un champ obligatoire (note) par update partiel : refusé', async () => {
  const p = await seedOp(operation(U.douaa));
  await ko(modifier(U.douaa, p, { note: deleteField(), ...maj(U.douaa) }));
});
test('équipe : ajouter « ancien » : refusé ; admin : autorisé', async () => {
  const p = await seedOp(operation(U.douaa));
  await ko(modifier(U.douaa, p, { ancien: { id: 'x' }, ...maj(U.douaa) }));
  await ok(modifier(U.admin, p, { ancien: { id: 'x' }, ...maj(U.admin) }));
});
test('profil désactivé : modifier une opération : refusé', async () => {
  const p = await seedOp(operation(U.douaa));
  await ko(modifier(U.inactif, p, { note: 'x', ...maj(U.inactif) }));
});

// ---------------------------------------------------------------- audit : graphe des statuts imposé à l'équipe
for (const [de, vers, extra] of [
  ['lance', 'en_attente', { dateExecution: null, jourExecution: null }],
  ['probleme', 'verifie', { verifiePar: 'ryma', verifieParUid: 'RYMA', verifieLe: 'NOW' }],
  ['en_attente', 'termine', { termineLe: 'NOW', verifiePar: 'ryma', verifieParUid: 'RYMA', verifieLe: 'NOW' }],
]) {
  test(`audit : équipe, transition ${de} → ${vers} hors graphe refusée`, async () => {
    const erreur = { motif: 'x', le: NOW, parUid: U.douaa };
    const base = de === 'en_attente' ? operation(U.douaa) : operationLancee(U.douaa, de === 'probleme' ? { statut: 'probleme', erreur, nbErreurs: 1 } : {});
    const p = await seedOp(base);
    const patch = Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, v === 'RYMA' ? U.ryma : v === 'NOW' ? Date.now() : v]));
    await ko(modifier(U.ryma, p, { statut: vers, ...patch, ...maj(U.ryma) }));
  });
}
test('audit : équipe, passer en problème sans incrémenter nbErreurs : refusé', async () => {
  const p = await seedOp(operationLancee(U.douaa, { nbErreurs: 1, erreur: { motif: 'ancien', le: NOW, parUid: U.douaa } }));
  await ko(modifier(U.douaa, p, { statut: 'probleme', erreur: { motif: 'Nouveau', le: Date.now(), parUid: U.douaa }, ...maj(U.douaa) }));
  await ok(modifier(U.douaa, p, { statut: 'probleme', nbErreurs: 2, erreur: { motif: 'Nouveau', le: Date.now(), parUid: U.douaa }, ...maj(U.douaa) }));
});
test('audit : équipe, relance probleme → en_attente autorisée', async () => {
  const p = await seedOp(operationLancee(U.douaa, { statut: 'probleme', nbErreurs: 1, erreur: { motif: 'x', le: NOW, parUid: U.douaa } }));
  await ok(modifier(U.douaa, p, { statut: 'en_attente', dateExecution: null, jourExecution: null, ...maj(U.douaa) }));
});
