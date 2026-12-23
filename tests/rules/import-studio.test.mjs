// Import studio (phase 2, ARCHITECTURE §41, D48) : l'admin écrit rendez-vous, shootings, réglages et index des jours
// repris de l'ancien CRM (source 'import', historique, ventes et versements déjà là) ; personne d'autre ne le peut ;
// l'écriture normale de l'application garde ses garde-fous. Chaque cas teste l'autorisé ET le refusé.
import { test } from 'node:test';
import { writeBatch } from 'firebase/firestore';
import { env, U, nid, seed, maj, ok, ko, creer, modifier, sans, db, doc, NOW, TODAY } from './helpers.mjs';

await env();

let k = 0;
const jourLibre = () => {
  k += 1;
  const d = new Date(Date.UTC(2031, 0, 1) + ((process.pid % 300) * 40 + k) * 86_400_000);
  return d.toISOString().slice(0, 10);
};
const metaImp = (uid, over = {}) => ({ source: 'import', createdAt: 1_700_000_000_000, createdBy: uid, updatedAt: NOW, updatedBy: uid, ...over });
const rdvImp = (uid, over = {}) => ({
  clientId: 'cli_1', clientNom: 'Client Test', telephone: '0555123456', date: '2030-01-01', heure: '10:00',
  dureeMin: 120, debut: 600, fin: 720, type: 'Portrait', prixDzd: 15000,
  versements: [{ encaissementId: 'enc_stu_1_0', montantDzd: 3000, date: '2026-12-07', caisse: 'liquide' }, { encaissementId: 'enc_stu_1_1', montantDzd: 5000, date: '2026-12-09', caisse: 'baridimob' }],
  statut: 'termine', venteId: 'ven_stu_1_0', note: '', importe: true, ...metaImp(uid), ...over,
});
const shootingImp = (uid, over = {}) => ({
  clientId: 'cli_1', clientNom: 'Client Test', telephone: '', produit: 'Parfum', dateShooting: '2026-12-10', dateRemise: '2026-12-20',
  prixDzd: 8000, versements: [{ encaissementId: 'enc_sht_1_0', montantDzd: 8000, date: '2026-12-10', caisse: 'liquide' }],
  statut: 'livre', livreLe: '2026-12-20', venteId: 'ven_sht_1_0', note: '', ...metaImp(uid), ...over,
});
const jourImp = (uid, creneaux, over = {}) => ({ creneaux, updatedAt: Date.now(), updatedBy: uid, source: 'import', ...over });
const jourApp = (uid, creneaux) => ({ creneaux, updatedAt: Date.now(), updatedBy: uid });
const creneaux = (n, base = 'imp_rdv') => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${base}_${i}`, { debut: i * 10, fin: i * 10 + 5 }]));

async function lot(uid, ecritures) {
  const d = await db(uid);
  const b = writeBatch(d);
  for (const [p, data] of ecritures) b.set(doc(d, p), data);
  return b.commit();
}

// ---------------------------------------------------------------- rendez-vous
test('import rdv : admin crée un terminé avec vente et 2 versements, marqué importe, SANS index ni encaissement dans le lot', async () => {
  const j = jourLibre();
  await ok(creer(U.admin, `rdvStudio/${nid('imp_rdv')}`, rdvImp(U.admin, { date: j })));
});
test('import rdv : chevauche + importe acceptés (true seulement) ; annulé et confirmé aussi', async () => {
  const j = jourLibre();
  await ok(creer(U.admin, `rdvStudio/${nid('imp_rdv')}`, rdvImp(U.admin, { date: j, chevauche: true, statut: 'confirme', venteId: null })));
  await ok(creer(U.admin, `rdvStudio/${nid('imp_rdv')}`, rdvImp(U.admin, { date: j, statut: 'annule', venteId: null, versements: [] })));
  await ko(creer(U.admin, `rdvStudio/${nid('imp_rdv')}`, rdvImp(U.admin, { date: j, importe: false })));
  await ko(creer(U.admin, `rdvStudio/${nid('imp_rdv')}`, rdvImp(U.admin, { date: j, chevauche: 'oui' })));
  await ko(creer(U.admin, `rdvStudio/${nid('imp_rdv')}`, rdvImp(U.admin, { date: j, ancien: { id: 'x' } })));
});
test('import rdv : l\'équipe ne peut PAS écrire source import ; un RDV normal ne porte pas importe', async () => {
  const j = jourLibre(); const id = nid('imp_rdv');
  await ko(creer(U.douaa, `rdvStudio/${id}`, rdvImp(U.douaa, { date: j })));
  const d = rdvImp(U.douaa, { date: j, source: 'app', createdAt: NOW, statut: 'confirme', venteId: null, versements: [] });
  await ko(lot(U.douaa, [[`rdvStudio/${id}`, d], [`rdvStudioJours/${j}`, jourApp(U.douaa, { [id]: { debut: 600, fin: 720 } })]]));
  await ok(lot(U.douaa, [[`rdvStudio/${id}`, sans(d, 'importe')], [`rdvStudioJours/${j}`, jourApp(U.douaa, { [id]: { debut: 600, fin: 720 } })]]));
});
test('import rdv : valeurs hors format toujours refusées (heure, durée, prix, date, client)', async () => {
  const j = jourLibre();
  for (const over of [{ fin: 999 }, { dureeMin: 10, fin: 610 }, { prixDzd: 1.5 }, { date: '2030-1-1' }, { clientId: '' }, { statut: 'paye' }, { versements: Array.from({ length: 51 }, () => ({})) }]) {
    await ko(creer(U.admin, `rdvStudio/${nid('imp_rdv')}`, rdvImp(U.admin, { date: j, ...over })));
  }
});
test('import rdv : 50 versements (maximum) passent dans le budget d\'expressions', async () => {
  const j = jourLibre();
  const versements = Array.from({ length: 50 }, (_, i) => ({ encaissementId: `enc_x_${i}`, montantDzd: 10, date: '2026-12-07', caisse: 'liquide' }));
  await ok(creer(U.admin, `rdvStudio/${nid('imp_rdv')}`, rdvImp(U.admin, { date: j, versements, prixDzd: 600 })));
});
test('rdv importé : l\'équipe le modifie normalement (note) tant que l\'index du jour le contient', async () => {
  const j = jourLibre(); const id = nid('imp_rdv');
  await seed(`rdvStudio/${id}`, rdvImp(U.admin, { date: j, statut: 'confirme', venteId: null, versements: [] }));
  await seed(`rdvStudioJours/${j}`, jourImp(U.admin, { [id]: { debut: 600, fin: 720 } }));
  await ok(modifier(U.douaa, `rdvStudio/${id}`, { note: 'ok', ...maj(U.douaa) }));
});

// ---------------------------------------------------------------- shootings
test('import shooting : livré avec vente et versement déjà en place : admin accepté ; équipe refusée ; hors format refusé', async () => {
  await ok(creer(U.admin, `shootingsStudio/${nid('imp_sht')}`, shootingImp(U.admin)));
  await ok(creer(U.admin, `shootingsStudio/${nid('imp_sht')}`, shootingImp(U.admin, { statut: 'retouche', livreLe: null, venteId: 'ven_sht_3_0', dateShooting: null })));
  await ko(creer(U.douaa, `shootingsStudio/${nid('imp_sht')}`, shootingImp(U.douaa)));
  await ko(creer(U.admin, `shootingsStudio/${nid('imp_sht')}`, shootingImp(U.admin, { produit: '' })));
  await ko(creer(U.admin, `shootingsStudio/${nid('imp_sht')}`, shootingImp(U.admin, { dateShooting: '2027-01-01' })));
  await ko(creer(U.admin, `shootingsStudio/${nid('imp_sht')}`, shootingImp(U.admin, { importe: true })));
});
test('shooting normal : création avec vente posée refusée comme avant', async () => {
  await ko(creer(U.douaa, `shootingsStudio/${nid('sht')}`, shootingImp(U.douaa, { source: 'app', createdAt: NOW })));
});

// ---------------------------------------------------------------- index des jours
test('import index : plusieurs rendez-vous d\'un jour d\'un coup, admin seulement et seulement avec source import', async () => {
  await ok(creer(U.admin, `rdvStudioJours/${jourLibre()}`, jourImp(U.admin, creneaux(5))));
  await ko(creer(U.admin, `rdvStudioJours/${jourLibre()}`, jourApp(U.admin, creneaux(5))));          // sans source : 1 entrée au plus
  await ko(creer(U.douaa, `rdvStudioJours/${jourLibre()}`, jourImp(U.douaa, creneaux(5))));          // équipe : pas d'import
  await ko(creer(U.admin, `rdvStudioJours/${jourLibre()}`, jourImp(U.admin, creneaux(5), { source: 'app' })));
  await ok(creer(U.douaa, `rdvStudioJours/${jourLibre()}`, jourApp(U.douaa, creneaux(1))));          // comme avant
});
test('import index : 48 entrées (maximum) passent ; 49 refusées', async () => {
  await ok(creer(U.admin, `rdvStudioJours/${jourLibre()}`, jourImp(U.admin, creneaux(48))));
  await ko(creer(U.admin, `rdvStudioJours/${jourLibre()}`, jourImp(U.admin, creneaux(49))));
});
test('import index : un jour existant est COMPLÉTÉ (ajouts) ; retirer ou changer une entrée est refusé', async () => {
  const j = jourLibre();
  await seed(`rdvStudioJours/${j}`, jourApp(U.admin, { rdv_app: { debut: 900, fin: 960 } }));
  await ok(modifier(U.admin, `rdvStudioJours/${j}`, jourImp(U.admin, { rdv_app: { debut: 900, fin: 960 }, a: { debut: 1, fin: 2 }, b: { debut: 3, fin: 4 }, c: { debut: 5, fin: 6 } })));
  await ko(modifier(U.admin, `rdvStudioJours/${j}`, jourImp(U.admin, { a: { debut: 1, fin: 2 }, b: { debut: 3, fin: 4 }, c: { debut: 5, fin: 6 } })));            // retire rdv_app
  await ko(modifier(U.admin, `rdvStudioJours/${j}`, jourImp(U.admin, { rdv_app: { debut: 901, fin: 960 }, a: { debut: 1, fin: 2 }, b: { debut: 3, fin: 4 }, c: { debut: 5, fin: 6 } })));  // change une entrée
});
test('index : l\'équipe garde sa règle « une entrée à la fois »', async () => {
  const j = jourLibre();
  await seed(`rdvStudioJours/${j}`, jourApp(U.admin, { a: { debut: 1, fin: 2 } }));
  await ok(modifier(U.douaa, `rdvStudioJours/${j}`, { creneaux: { a: { debut: 1, fin: 2 }, b: { debut: 3, fin: 4 } }, ...maj(U.douaa) }));
  await ko(modifier(U.douaa, `rdvStudioJours/${j}`, { creneaux: { a: { debut: 1, fin: 2 }, b: { debut: 3, fin: 4 }, c: { debut: 5, fin: 6 }, d: { debut: 7, fin: 8 } }, ...maj(U.douaa) }));
});

// ---------------------------------------------------------------- réglages
test('réglages studio importés : document de 6 champs, admin seulement', async () => {
  const d = { ouverture: '08:30', fermeture: '20:00', dureeDefautMin: 90, unParJour: false, updatedAt: NOW, updatedBy: U.admin };
  await ok(creer(U.admin, 'studioReglages/general', d));
  await ko(creer(U.douaa, 'studioReglages/general', { ...d, updatedBy: U.douaa }));
  await ko(creer(U.admin, 'studioReglages/general', { ...d, source: 'import' }));
});
