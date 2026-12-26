// Section Studio : rdvStudio, rdvStudioJours (index anti-chevauchement), shootingsStudio, studioReglages.
// Chaque cas teste l'autorisé ET le refusé. Les écritures liées passent par un lot (writeBatch), comme l'application.
import { test } from 'node:test';
import { writeBatch } from 'firebase/firestore';
import { env, U, nid, seed, maj, ok, ko, creer, modifier, supprimer, lire, sans, db, doc, NOW, TODAY } from './helpers.mjs';
import * as F from './fabriques.mjs';

await env();

// Jour propre à ce processus (l'index du jour est un document partagé par date).
let k = 0;
const jourLibre = () => {
  k += 1;
  const d = new Date(Date.UTC(2030, 0, 1) + ((process.pid % 300) * 40 + k) * 86_400_000);
  return d.toISOString().slice(0, 10);
};
const meta = (uid) => ({ source: 'app', createdAt: NOW, createdBy: uid, updatedAt: NOW, updatedBy: uid });
const rdv = (uid, over = {}) => ({
  clientId: 'cli_1', clientNom: 'Client Test', telephone: '0555123456', date: '2030-01-01', heure: '10:00',
  dureeMin: 120, debut: 600, fin: 720, type: 'Portrait', prixDzd: 15000, versements: [], statut: 'confirme',
  venteId: null, note: '', ...meta(uid), ...over,
});
const shooting = (uid, over = {}) => ({
  clientId: 'cli_1', clientNom: 'Client Test', telephone: '', produit: 'Parfum', dateShooting: TODAY, dateRemise: TODAY,
  prixDzd: 8000, versements: [], statut: 'a_faire', livreLe: null, venteId: null, note: '', ...meta(uid), ...over,
});
const jourDoc = (uid, creneaux) => ({ creneaux, updatedAt: Date.now(), updatedBy: uid });

/** Lot : écritures [[chemin, data, 'set'|'update'|'delete']] faites par `uid`. */
async function lot(uid, ecritures) {
  const d = await db(uid);
  const b = writeBatch(d);
  for (const [p, data, mode = 'set'] of ecritures) {
    if (mode === 'delete') b.delete(doc(d, p));
    else if (mode === 'update') b.update(doc(d, p), data);
    else b.set(doc(d, p), data);
  }
  return b.commit();
}

// ---------------------------------------------------------------- lecture
test('studio : lecture équipe autorisée, anonyme / inactif refusés', async () => {
  const p = `rdvStudio/${nid('rdv')}`; await seed(p, rdv(U.admin));
  await ok(lire(U.douaa, p));
  await ko(lire(null, p));
  await ko(lire(U.inactif, p));
  const s = `shootingsStudio/${nid('sht')}`; await seed(s, shooting(U.admin));
  await ok(lire(U.ryma, s));
  await ko(lire(U.sansProfil, s));
});

// ---------------------------------------------------------------- création d'un rendez-vous
test('rdv : création avec l\'index du jour dans le même lot : autorisée', async () => {
  const j = jourLibre(); const id = nid('rdv');
  await ok(lot(U.douaa, [[`rdvStudio/${id}`, rdv(U.douaa, { date: j })], [`rdvStudioJours/${j}`, jourDoc(U.douaa, { [id]: { debut: 600, fin: 720 } })]]));
});
test('rdv : création SANS index du jour, ou index aux mauvaises minutes : refusée', async () => {
  const j = jourLibre(); const id = nid('rdv');
  await ko(creer(U.douaa, `rdvStudio/${id}`, rdv(U.douaa, { date: j })));
  await ko(lot(U.douaa, [[`rdvStudio/${id}`, rdv(U.douaa, { date: j })], [`rdvStudioJours/${j}`, jourDoc(U.douaa, { [id]: { debut: 600, fin: 660 } })]]));
});
for (const [nom, over] of [
  ['fin ≠ début + durée', { fin: 700 }],
  ['début ≠ heure', { debut: 610, fin: 730 }],
  ['durée trop courte', { dureeMin: 10, fin: 610 }],
  ['dépasse minuit', { heure: '23:00', debut: 1380, dureeMin: 120, fin: 1500 }],
  ['prix flottant', { prixDzd: 10.5 }],
  ['statut inconnu', { statut: 'paye' }],
  ['créé déjà terminé', { statut: 'termine' }],
  ['vente posée à la création', { venteId: 'ven_x' }],
  ['champ en trop', { payePar: 'x' }],
  ['createdBy ≠ auth', { createdBy: U.ryma }],
]) {
  test(`rdv : création refusée — ${nom}`, async () => {
    const j = jourLibre(); const id = nid('rdv'); const d = rdv(U.douaa, { date: j, ...over });
    await ko(lot(U.douaa, [[`rdvStudio/${id}`, d], [`rdvStudioJours/${j}`, jourDoc(U.douaa, { [id]: { debut: d.debut, fin: d.fin } })]]));
  });
}
test('rdv : champ requis manquant : refusé', async () => {
  const j = jourLibre(); const id = nid('rdv');
  await ko(lot(U.douaa, [[`rdvStudio/${id}`, sans(rdv(U.douaa, { date: j }), 'versements')], [`rdvStudioJours/${j}`, jourDoc(U.douaa, { [id]: { debut: 600, fin: 720 } })]]));
});

// ---------------------------------------------------------------- versement à la création
test('rdv : premier versement lié à un encaissement du même client et montant : autorisé ; montant différent : refusé', async () => {
  const j = jourLibre(); const id = nid('rdv'); const enc = nid('enc');
  const v = { encaissementId: enc, montantDzd: 5000, date: TODAY, caisse: 'liquide' };
  await ko(lot(U.douaa, [
    [`rdvStudio/${id}`, rdv(U.douaa, { date: j, versements: [{ ...v, montantDzd: 6000 }] })],
    [`rdvStudioJours/${j}`, jourDoc(U.douaa, { [id]: { debut: 600, fin: 720 } })],
    [`encaissements/${enc}`, F.encaissement(U.douaa, { montantDzd: 5000 })]]));
  await ko(lot(U.douaa, [
    [`rdvStudio/${id}`, rdv(U.douaa, { date: j, versements: [v] })],
    [`rdvStudioJours/${j}`, jourDoc(U.douaa, { [id]: { debut: 600, fin: 720 } })]]), 'sans encaissement');
  await ok(lot(U.douaa, [
    [`rdvStudio/${id}`, rdv(U.douaa, { date: j, versements: [v] })],
    [`rdvStudioJours/${j}`, jourDoc(U.douaa, { [id]: { debut: 600, fin: 720 } })],
    [`encaissements/${enc}`, F.encaissement(U.douaa, { montantDzd: 5000 })]]));
});

// ---------------------------------------------------------------- modifications
async function rdvSeme(over = {}) {
  const j = jourLibre(); const id = nid('rdv'); const d = rdv(U.admin, { date: j, ...over });
  await seed(`rdvStudio/${id}`, d);
  await seed(`rdvStudioJours/${j}`, jourDoc(U.admin, d.statut === 'annule' ? {} : { [id]: { debut: d.debut, fin: d.fin } }));
  return { id, j, p: `rdvStudio/${id}`, d };
}
test('rdv : versement ajouté avec son encaissement : autorisé ; versement retiré par l\'équipe : refusé', async () => {
  const { p } = await rdvSeme();
  const enc = nid('enc'); const v = { encaissementId: enc, montantDzd: 3000, date: TODAY, caisse: 'baridimob' };
  await ok(lot(U.ryma, [[p, { versements: [v], ...maj(U.ryma) }, 'update'], [`encaissements/${enc}`, F.encaissement(U.ryma, { montantDzd: 3000, caisse: 'baridimob' })]]));
  await ko(modifier(U.ryma, p, { versements: [], ...maj(U.ryma) }));
  await ok(modifier(U.admin, p, { versements: [], ...maj(U.admin) }));
});
test('rdv : annuler en retirant l\'index : autorisé ; annuler sans retirer l\'index : refusé', async () => {
  const { p, id, j } = await rdvSeme();
  await ko(modifier(U.douaa, p, { statut: 'annule', ...maj(U.douaa) }));
  await ok(lot(U.douaa, [[p, { statut: 'annule', ...maj(U.douaa) }, 'update'], [`rdvStudioJours/${j}`, jourDoc(U.douaa, {})]]));
  void id;
});
test('rdv : déplacer à une autre date met à jour les deux index ; sinon refusé', async () => {
  const { p, id, j } = await rdvSeme();
  const j2 = jourLibre();
  await ko(lot(U.douaa, [[p, { date: j2, ...maj(U.douaa) }, 'update'], [`rdvStudioJours/${j2}`, jourDoc(U.douaa, { [id]: { debut: 600, fin: 720 } })]]));
  await ok(lot(U.douaa, [[p, { date: j2, ...maj(U.douaa) }, 'update'],
    [`rdvStudioJours/${j2}`, jourDoc(U.douaa, { [id]: { debut: 600, fin: 720 } })],
    [`rdvStudioJours/${j}`, jourDoc(U.douaa, {})]]));
});
test('rdv : terminé avec la vente du même prix : autorisé ; vente d\'un autre prix : refusé ; ensuite prix figé', async () => {
  const { p } = await rdvSeme();
  const v1 = nid('ven');
  await ko(lot(U.douaa, [[p, { statut: 'termine', venteId: v1, ...maj(U.douaa) }, 'update'], [`ventes/${v1}`, F.vente(U.douaa, { prixDzd: 9999 })]]));
  const v2 = nid('ven');
  await ok(lot(U.douaa, [[p, { statut: 'termine', venteId: v2, ...maj(U.douaa) }, 'update'], [`ventes/${v2}`, F.vente(U.douaa, { prixDzd: 15000 })]]));
  await ko(modifier(U.douaa, p, { prixDzd: 20000, ...maj(U.douaa) }));
  await ko(modifier(U.douaa, p, { venteId: null, ...maj(U.douaa) }));
});
test('rdv : un terminé ne redevient pas confirmé (équipe) ; admin peut corriger', async () => {
  const { p } = await rdvSeme({ statut: 'termine' });
  await ko(modifier(U.douaa, p, { statut: 'confirme', ...maj(U.douaa) }));
  await ok(modifier(U.admin, p, { statut: 'confirme', ...maj(U.admin) }));
});
test('rdv : changer de client sans versement : autorisé ; avec versement : refusé (équipe)', async () => {
  const a = await rdvSeme();
  await ok(modifier(U.douaa, a.p, { clientId: 'cli_2', ...maj(U.douaa) }));
  const b = await rdvSeme({ versements: [{ encaissementId: 'enc_x', montantDzd: 100, date: TODAY, caisse: 'liquide' }] });
  await ko(modifier(U.douaa, b.p, { clientId: 'cli_2', ...maj(U.douaa) }));
});

// ---------------------------------------------------------------- suppression
test('rdv : suppression admin seulement, sans versement ni vente, index retiré', async () => {
  const a = await rdvSeme({ statut: 'annule' });
  await ko(supprimer(U.douaa, a.p));
  await ok(supprimer(U.admin, a.p));
  const b = await rdvSeme();
  await ko(supprimer(U.admin, b.p));
  await ok(lot(U.admin, [[b.p, null, 'delete'], [`rdvStudioJours/${b.j}`, jourDoc(U.admin, {})]]));
  const c = await rdvSeme({ statut: 'annule', versements: [{ encaissementId: 'enc_x', montantDzd: 100, date: TODAY, caisse: 'liquide' }] });
  await ko(supprimer(U.admin, c.p));
  const e = await rdvSeme({ statut: 'annule', venteId: 'ven_x' });
  await ko(supprimer(U.admin, e.p));
});

// ---------------------------------------------------------------- index du jour
test('index du jour : une entrée à la fois ; forme stricte ; anonyme refusé', async () => {
  const j = jourLibre();
  await ok(creer(U.douaa, `rdvStudioJours/${j}`, jourDoc(U.douaa, { a: { debut: 600, fin: 660 } })));
  await ko(modifier(U.douaa, `rdvStudioJours/${j}`, { creneaux: { a: { debut: 600, fin: 660 }, b: { debut: 700, fin: 760 }, c: { debut: 800, fin: 860 } }, ...maj(U.douaa) }));
  await ok(modifier(U.douaa, `rdvStudioJours/${j}`, { creneaux: { a: { debut: 600, fin: 660 }, b: { debut: 700, fin: 760 } }, ...maj(U.douaa) }));
  await ko(creer(U.douaa, `rdvStudioJours/${jourLibre()}`, { ...jourDoc(U.douaa, {}), extra: 1 }));
  await ko(creer(null, `rdvStudioJours/${jourLibre()}`, jourDoc('anonyme', {})));
  await ko(creer(U.douaa, 'rdvStudioJours/pas-un-jour', jourDoc(U.douaa, {})));
});

// ---------------------------------------------------------------- réglages
test('réglages studio : admin valide autorisé ; équipe / valeurs fausses refusées', async () => {
  const r = { ouverture: '09:00', fermeture: '19:00', dureeDefautMin: 120, unParJour: false, updatedAt: Date.now(), updatedBy: U.admin };
  await ko(creer(U.douaa, 'studioReglages/general', { ...r, updatedBy: U.douaa }));
  await ko(creer(U.admin, 'studioReglages/general', { ...r, fermeture: '08:00' }));
  await ko(creer(U.admin, 'studioReglages/general', { ...r, dureeDefautMin: 5 }));
  await ko(creer(U.admin, 'studioReglages/autre', r));
  await ok(creer(U.admin, 'studioReglages/general', r));
  await ok(lire(U.douaa, 'studioReglages/general'));
});

// ---------------------------------------------------------------- shootings
test('shooting : création équipe valide autorisée ; remise avant shooting / produit vide / vente posée refusés', async () => {
  await ok(creer(U.douaa, `shootingsStudio/${nid('sht')}`, shooting(U.douaa)));
  await ok(creer(U.douaa, `shootingsStudio/${nid('sht')}`, shooting(U.douaa, { dateShooting: null })));
  await ko(creer(U.douaa, `shootingsStudio/${nid('sht')}`, shooting(U.douaa, { dateShooting: '2030-01-02', dateRemise: '2030-01-01' })));
  await ko(creer(U.douaa, `shootingsStudio/${nid('sht')}`, shooting(U.douaa, { produit: '' })));
  await ko(creer(U.douaa, `shootingsStudio/${nid('sht')}`, shooting(U.douaa, { venteId: 'ven_x' })));
  await ko(creer(U.douaa, `shootingsStudio/${nid('sht')}`, shooting(U.douaa, { statut: 'perdu' })));
  await ko(creer(null, `shootingsStudio/${nid('sht')}`, shooting('anonyme')));
});
test('shooting : livré avec vente du même prix autorisé ; versement sans encaissement refusé ; suppression admin', async () => {
  const p = `shootingsStudio/${nid('sht')}`; await seed(p, shooting(U.admin));
  await ko(modifier(U.douaa, p, { versements: [{ encaissementId: 'enc_absent', montantDzd: 100, date: TODAY, caisse: 'liquide' }], ...maj(U.douaa) }));
  await ok(modifier(U.douaa, p, { statut: 'retouche', ...maj(U.douaa) }));
  const v = nid('ven');
  await ok(lot(U.douaa, [[p, { statut: 'livre', livreLe: TODAY, venteId: v, ...maj(U.douaa) }, 'update'], [`ventes/${v}`, F.vente(U.douaa, { type: 'shooting', prixDzd: 8000 })]]));
  await ko(supprimer(U.admin, p), 'vente posée');
  const q = `shootingsStudio/${nid('sht')}`; await seed(q, shooting(U.admin));
  await ko(supprimer(U.douaa, q));
  await ok(supprimer(U.admin, q));
});

test('shooting annulé : permis à l\'équipe sans vente ; jamais annulé avec une vente', async () => {
  const p = `shootingsStudio/${nid('sht')}`; await seed(p, shooting(U.admin));
  await ok(modifier(U.douaa, p, { statut: 'annule', ...maj(U.douaa) }));
  await ok(modifier(U.douaa, p, { statut: 'a_faire', ...maj(U.douaa) }));
  const q = `shootingsStudio/${nid('sht')}`; await seed(q, shooting(U.admin, { venteId: 'ven_x', statut: 'retouche' }));
  await ko(modifier(U.douaa, q, { statut: 'annule', ...maj(U.douaa) }));
  await ko(modifier(U.admin, q, { statut: 'annule', ...maj(U.admin) }));
});
