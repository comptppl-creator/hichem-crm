// Renfort « argent » : totaux affichés contre écritures (logique pure, données inventées).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classementClients, totauxClassement } from '../../src/core/clients-rentables.js';
import { calculerParPage } from '../../src/core/par-page.js';
import { ficheUnifiee } from '../../src/core/fusion-clients.js';
import { contrepassation } from '../../src/core/cloture-mois.js';

const op = (o) => ({ id: 'o1', clientId: 'c1', statut: 'lance', prixDzd: 20000, budgetUsdCents: 4000, tauxAchat: 250,
  date: '2026-11-02', jourExecution: '2026-11-02', ...o });

test('clients rentables : un sponsoring contre-passé ne compte plus dans le chiffre d’affaires', () => {
  const o = op();
  const inverse = { id: 'inv_op_o1', ...contrepassation('operations', o, { date: '2026-12-01', motif: 'annulé' }).doc };
  const t = totauxClassement(classementClients({ operations: [o], ventes: [inverse], clients: [{ id: 'c1', nom: 'A' }] }));
  assert.equal(t.caDzd, 0);
  assert.equal(t.margeDzd, -10000);     // le coût publicitaire, réel, reste
  assert.equal(t.nbSponsors, 1);
});

test('clients rentables : une vente studio négative ne touche pas les sponsorings', () => {
  const inverse = { id: 'inv_v1', clientId: 'c1', date: '2026-12-01', prixDzd: -3000, inverseDe: 'v1' };
  const t = totauxClassement(classementClients({ operations: [op()], ventes: [inverse] }));
  assert.equal(t.caDzd, 20000);
});

test('clients rentables : un client fusionné compte sur la fiche principale', () => {
  const clients = [{ id: 'c1', nom: 'A', archive: true, fusionneDans: 'c2' }, { id: 'c2', nom: 'B' }];
  const lignes = classementClients({ operations: [op(), op({ id: 'o2', clientId: 'c2' })], clients });
  assert.deepEqual(lignes.map((l) => [l.clientId, l.caDzd, l.nb]), [['c2', 40000, 2]]);
});

const page = { plateforme: 'facebook', pageId: '1', nom: 'Page' };

test('par page : les sponsors et paiements du client fusionné entrent dans les totaux', () => {
  const principal = { id: 'c2', nom: 'B', pages: [page] };
  const source = { id: 'c1', nom: 'A' };
  const vide = { operations: [], ventes: [], encaissements: [], lignesOuvertes: [], sponsorsOuverts: [], lignesSo: [] };
  const u = ficheUnifiee(principal, [source], [vide, {
    ...vide, operations: [op()], sponsorsOuverts: [{ id: 's1', clientId: 'c1', statut: 'actif' }],
    lignesSo: [{ id: 'l1', clientId: 'c1', sponsorId: 's1', jour: '2026-11-03', dzd: 1000, usdCents: 100 }],
    encaissements: [{ id: 'e1', clientId: 'c1', date: '2026-11-04', montantDzd: 5000 }],
  }]);
  const r = calculerParPage({ client: u.client, operations: u.operations, sponsorsOuverts: u.sponsorsOuverts,
    lignes: u.lignesSo, encaissements: u.encaissements, mois: '2026-11' });
  assert.equal(r.total.duDzd, 21000);
  assert.equal(r.total.resteDuDzd, 16000);
});

const rmb = (o) => ({ id: 'r1', clientId: 'c1', type: 'remboursement', date: '2026-11-10', montantDzd: 10000, ...o });

test('par page : une avance rendue n’est plus comptée comme payée', () => {
  const client = { id: 'c1', pages: [page] };
  const encaissements = [{ id: 'e1', clientId: 'c1', date: '2026-11-04', montantDzd: 10000 }];
  const operations = [op({ prixDzd: 5000, jourExecution: '2026-11-20', date: '2026-11-20' })];
  const r = calculerParPage({ client, operations, encaissements, remboursements: [rmb()], mois: '2026-11' });
  assert.equal(r.total.resteDuDzd, 5000);
  assert.equal(r.total.payeMoisDzd, 0);
});

test('par page : avance affectée à une page puis rendue ; remboursement annulé sans effet', () => {
  const client = { id: 'c1', pages: [page] };
  const encaissements = [{ id: 'e1', clientId: 'c1', date: '2026-11-04', montantDzd: 10000, pageId: 'facebook:1' }];
  const operations = [op({ prixDzd: 4000, pageId: 'facebook:1' })];
  const rendu = calculerParPage({ client, operations, encaissements, remboursements: [rmb({ montantDzd: 6000 })], mois: '2026-11' });
  assert.equal(rendu.total.resteDuDzd, 0);
  assert.equal(rendu.cartes[0].payeAffecteDzd, 4000);
  const annule = calculerParPage({ client, operations, encaissements,
    remboursements: [rmb({ montantDzd: 6000 }), rmb({ id: 'ann_r1', type: 'annulation', montantDzd: 6000 })], mois: '2026-11' });
  assert.equal(annule.total.resteDuDzd, -6000);
});

test('par page : une avance d’ouverture rendue ne retire rien aux paiements des sponsors', () => {
  const client = { id: 'c1', pages: [page], soldeOuvertureDzd: -5000 };
  const encaissements = [{ id: 'e1', clientId: 'c1', date: '2026-11-21', montantDzd: 3000 }];
  const r = calculerParPage({ client, operations: [op({ prixDzd: 3000 })], encaissements,
    remboursements: [rmb({ montantDzd: 5000 })], mois: '2026-11' });
  assert.equal(r.total.resteDuDzd, 0);
});
