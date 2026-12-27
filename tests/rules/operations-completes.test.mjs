// Sponsoring « bien rempli » (offre, compte pub, campagne, page, note) par l'ÉQUIPE : toutes les écritures courantes doivent passer
// malgré la limite de 1000 expressions des règles (création lancée, prolongation, lancement, vérification, problème, pause).
import { test } from 'node:test';
import { env, U, nid, seed, maj, ok, ko, creer, modifier, NOW } from './helpers.mjs';
import { operation, operationLancee } from './fabriques.mjs';

await env();
const P = () => `operations/${nid('ope')}`;
const plein = { offreId: 'off_1', comptePubId: 'pub_1', campagne: 'Promo fictive', pageId: 'facebook:100000000000000', note: 'n'.repeat(500), clientNom: 'C'.repeat(80) };

test('équipe : création lancée ou en attente, avec toutes les combinaisons des champs facultatifs', async () => {
  const cles = Object.keys(plein);
  for (const base of [operation, operationLancee]) {
    for (let m = 0; m < 2 ** cles.length; m += 1) {
      const over = Object.fromEntries(cles.filter((_, i) => m & (1 << i)).map((k) => [k, plein[k]]));
      await ok(creer(U.douaa, P(), base(U.douaa, over)));
    }
  }
});

test('équipe : sponsoring plein — lancer, vérifier, terminer, problème, relancer', async () => {
  const p = P();
  await seed(p, operation(U.douaa, plein));
  await ok(modifier(U.douaa, p, { statut: 'lance', dateExecution: operationLancee(U.douaa).dateExecution, jourExecution: operationLancee(U.douaa).jourExecution, ...maj(U.douaa) }));
  await ok(modifier(U.ryma, p, { statut: 'verifie', verifiePar: 'ryma', verifieParUid: U.ryma, verifieLe: Date.now(), ...maj(U.ryma) }));
  await ok(modifier(U.douaa, p, { statut: 'termine', termineLe: Date.now(), ...maj(U.douaa) }));
  const q = P();
  await seed(q, operationLancee(U.douaa, plein));
  await ok(modifier(U.douaa, q, { statut: 'probleme', erreur: { motif: 'Compte refusé', parUid: U.douaa, le: Date.now() }, nbErreurs: 1, ...maj(U.douaa) }));
  await ok(modifier(U.douaa, q, { statut: 'lance', ...maj(U.douaa) }));
});

test('équipe : la création reste refusée si elle est incohérente', async () => {
  for (const over of [
    { statut: 'verifie' }, { verifiePar: 'ryma', verifieParUid: U.ryma, verifieLe: NOW }, { nbErreurs: 1 }, { stockUsd: false },
    { erreur: { motif: 'x' } }, { dateExecution: null, jourExecution: null }, { jourExecution: null }, { prixDzd: -1 },
    { executePar: 'bob' }, { dureeJours: 0 }, { libelle: '' }, { plateforme: 'autre_chose' }, { tauxAchat: 0 },
  ]) await ko(creer(U.douaa, P(), operationLancee(U.douaa, { ...plein, ...over })));
  await ko(creer(U.douaa, P(), operation(U.douaa, { ...plein, dateExecution: NOW, jourExecution: null })));
});

test('équipe : un sponsor prolongé ne peut pas être mis en « problème » (l’admin, si)', async () => {
  const p = P();
  await seed(p, operationLancee(U.douaa, { suite: { jours: 3, dzd: 3000 } }));
  const annuler = (uid) => modifier(uid, p, { statut: 'probleme', erreur: { motif: 'Erreur', parUid: uid, le: Date.now() }, nbErreurs: 1, ...maj(uid) });
  await ko(annuler(U.douaa));
  await ok(annuler(U.admin));
});

test('équipe : un sponsor seulement mis en pause (jamais prolongé) peut encore être signalé « problème »', async () => {
  for (const pause of [true, false]) {
    const p = P();
    await seed(p, operationLancee(U.douaa, { suite: { pause, pauseLe: NOW, pausePar: U.douaa } }));
    await ok(modifier(U.douaa, p, { statut: 'probleme', erreur: { motif: 'Erreur', parUid: U.douaa, le: Date.now() }, nbErreurs: 1, ...maj(U.douaa) }));
  }
});

test('équipe : un sponsoring ne naît pas avec un cumul de prolongation', async () => {
  await ko(creer(U.douaa, P(), operationLancee(U.douaa, { suite: { jours: 3, dzd: 3000, usd: 100 } })));
});
