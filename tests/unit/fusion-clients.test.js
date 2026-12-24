// Fusion de doublons clients non destructive (D59) : alias, soldes avant / après (somme identique à l'unité près), détection. Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  construireAliases, resoudreClientId, sourcesDe, rattacher, soldesAvecFusion, replierSoldes, sommeSoldes, appliquerFusions, cleNom, clePhone,
  detecterDoublons, validerFusion, patchFusion, patchDefusion, fusionsFaites, ficheUnifiee,
} from '../../src/core/fusion-clients.js';
import { releveClient } from '../../src/core/documents.js';
import { creancesFinPeriode } from '../../src/core/resultat.js';
import { soldesClients, soldeClient, resteAEncaisser, clientsARelancer } from '../../src/core/debts.js';
import { filtrerParNom } from '../../src/core/recherche.js';

const cl = (id, nom, o = {}) => ({ id, nom, nomRecherche: nom.toLowerCase(), telephone: '', archive: false, soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, createdAt: 1000, ...o });
const op = (id, clientId, prixDzd, statut = 'termine') => ({ id, clientId, prixDzd, statut });
const vente = (id, clientId, prixDzd) => ({ id, clientId, prixDzd });
const enc = (id, clientId, montantDzd) => ({ id, clientId, montantDzd });
const lig = (id, clientId, dzd) => ({ id, clientId, dzd });
const remb = (id, clientId, montantDzd) => ({ id, clientId, montantDzd, annule: false });

// Jeu de données : A (doublon) et B (cible) avec ouvertures, sponsorings (dont un « probleme »), ventes, paiements, sponsor ouvert, + C sans rapport.
function jeu() {
  const clients = [
    cl('A', 'Client Alpha', { soldeOuvertureDzd: 1000 }),
    cl('B', 'Client Alpha ', { soldeOuvertureDzd: -200 }),
    cl('C', 'Client Gamma', { soldeOuvertureDzd: 50 }),
  ];
  const operations = [op('o1', 'A', 12000), op('o2', 'A', 5000, 'probleme'), op('o3', 'B', 8000, 'lance'), op('o4', 'C', 3000)];
  const ventes = [vente('v1', 'A', 700), vente('v2', 'B', 300)];
  const encaissements = [enc('e1', 'A', 4000), enc('e2', 'B', 9000), enc('e3', 'C', 500)];
  const lignes = [lig('l1', 'A', 1500), lig('l2', 'B', 2500)];
  return { clients, operations, ventes, encaissements, lignes };
}
const caches = (j) => {
  const m = soldesClients(j.clients, j.operations, j.ventes, j.encaissements, j.lignes);
  return j.clients.map((c) => ({ ...c, soldeDzd: m.get(c.id) }));
};

test('alias : résolution simple, chaîne A→B→C, id inconnu inchangé, cible finale', () => {
  const clients = [cl('A', 'a', { fusionneDans: 'B' }), cl('B', 'b', { fusionneDans: 'C' }), cl('C', 'c'), cl('D', 'd')];
  const al = construireAliases(clients);
  assert.equal(al.get('A'), 'C');
  assert.equal(al.get('B'), 'C');
  assert.equal(al.has('C'), false);
  assert.equal(resoudreClientId('A', al), 'C');
  assert.equal(resoudreClientId('A', clients), 'C');
  assert.equal(resoudreClientId('D', al), 'D');
  assert.equal(resoudreClientId('inconnu', al), 'inconnu');
  assert.deepEqual(sourcesDe('C', al), ['A', 'B']);
  assert.deepEqual(sourcesDe('D', al), []);
});

test('alias : cycle, auto-référence, chaîne trop longue, valeurs invalides → aucun alias (rien ne disparaît)', () => {
  const cycle = [cl('A', 'a', { fusionneDans: 'B' }), cl('B', 'b', { fusionneDans: 'A' }), cl('C', 'c', { fusionneDans: 'C' })];
  assert.equal(construireAliases(cycle).size, 0);
  const longue = Array.from({ length: 14 }, (_, i) => cl(`n${i}`, `n${i}`, i < 13 ? { fusionneDans: `n${i + 1}` } : {}));
  const al = construireAliases(longue);
  assert.equal(al.has('n0'), false, 'chaîne de 13 sauts : refusée');
  assert.equal(al.get('n4'), 'n13');
  const bizarres = [cl('A', 'a', { fusionneDans: '' }), cl('B', 'b', { fusionneDans: 5 }), cl('C', 'c', { fusionneDans: null }), null, { nom: 'sans id', fusionneDans: 'A' }];
  assert.equal(construireAliases(bizarres).size, 0);
});

test('rattacher : clientId résolu, origine conservée, entrées non modifiées', () => {
  const clients = [cl('A', 'a', { fusionneDans: 'B' }), cl('B', 'b')];
  const lignes = [{ id: 1, clientId: 'A' }, { id: 2, clientId: 'B' }, null];
  const gel = JSON.stringify(lignes);
  const r = rattacher(lignes, clients);
  assert.deepEqual(r[0], { id: 1, clientId: 'B', clientIdOrigine: 'A' });
  assert.deepEqual(r[1], { id: 2, clientId: 'B' });
  assert.equal(JSON.stringify(lignes), gel);
});

test('SOLDES avant / après fusion : somme identique, B = B + A, A = 0 ; calcul brut inchangé', () => {
  const j = jeu();
  const avant = soldesClients(j.clients, j.operations, j.ventes, j.encaissements, j.lignes);
  // A : 1000 + 12000 (+5000 problème exclu) + 700 + 1500 − 4000 = 11200 ; B : −200 + 8000 + 300 + 2500 − 9000 = 1600 ; C : 50 + 3000 − 500 = 2550
  assert.deepEqual([avant.get('A'), avant.get('B'), avant.get('C')], [11200, 1600, 2550]);
  const fus = j.clients.map((c) => (c.id === 'A' ? { ...c, archive: true, fusionneDans: 'B', fusionneLe: 1 } : c));
  const apres = soldesAvecFusion(fus, j.operations, j.ventes, j.encaissements, j.lignes);
  assert.equal(apres.get('B'), 11200 + 1600);
  assert.equal(apres.get('A'), 0);
  assert.equal(apres.get('C'), 2550);
  assert.equal(sommeSoldes(apres), sommeSoldes(avant));
  assert.equal(sommeSoldes(avant), 11200 + 1600 + 2550);
  // le brut ne change PAS avec la fusion (aucune ligne réécrite) : même Map qu'avant
  assert.deepEqual([...soldesClients(fus, j.operations, j.ventes, j.encaissements, j.lignes)], [...avant]);
});

test('SOLDES : défusion → retour exact à l\'état d\'avant (réversible)', () => {
  const j = jeu();
  const avant = soldesAvecFusion(j.clients, j.operations, j.ventes, j.encaissements, j.lignes);
  const fus = j.clients.map((c) => (c.id === 'A' ? { ...c, ...patchFusion(c, j.clients[1], j.clients, { now: 5 }) } : c));
  const pendant = soldesAvecFusion(fus, j.operations, j.ventes, j.encaissements, j.lignes);
  assert.notDeepEqual([...pendant], [...avant]);
  const def = fus.map((c) => (c.id === 'A' ? { ...c, ...patchDefusion(c) } : c));
  const apres = soldesAvecFusion(def, j.operations, j.ventes, j.encaissements, j.lignes);
  assert.deepEqual([...apres], [...avant]);
});

test('SOLDES : exhaustif — toutes les combinaisons de signes (dette / avance / zéro), la somme est conservée', () => {
  const valeurs = [-7000, -1, 0, 1, 2500, 123456];
  for (const a of valeurs) for (const b of valeurs) for (const c of valeurs) {
    const clients = [cl('A', 'a', { soldeOuvertureDzd: a, fusionneDans: 'B' }), cl('B', 'b', { soldeOuvertureDzd: b }), cl('C', 'c', { soldeOuvertureDzd: c })];
    const brut = soldesClients(clients, [], [], []);
    const apres = replierSoldes(brut, clients);
    assert.equal(sommeSoldes(apres), a + b + c);
    assert.equal(apres.get('B'), a + b);
    assert.equal(apres.get('A'), 0);
    assert.equal(apres.get('C'), c);
  }
});

test('SOLDES : chaîne A→B→C, deux sources vers une cible, cible absente de la liste (rien ne se perd)', () => {
  const clients = [cl('A', 'a', { soldeOuvertureDzd: 100, fusionneDans: 'B' }), cl('B', 'b', { soldeOuvertureDzd: 20, fusionneDans: 'C' }), cl('C', 'c', { soldeOuvertureDzd: 3 }), cl('D', 'd', { soldeOuvertureDzd: 4, fusionneDans: 'C' })];
  const apres = replierSoldes(soldesClients(clients, [], [], []), clients);
  assert.deepEqual([apres.get('A'), apres.get('B'), apres.get('C'), apres.get('D')], [0, 0, 127, 0]);
  assert.equal(sommeSoldes(apres), 127);
  const partielle = clients.filter((c) => c.id !== 'C');                          // la cible finale n'est pas dans la liste lue
  const ap2 = replierSoldes(soldesClients(partielle, [], [], []), partielle);
  assert.equal(sommeSoldes(ap2), 124, 'rien ne disparaît');
  assert.deepEqual([ap2.get('A'), ap2.get('B'), ap2.get('D')], [100, 20, 4], 'cible finale absente : chaque solde reste chez sa source');
});

test('appliquerFusions : cible = somme, source = 0 (affichage), caches stockés intacts, dette la plus ancienne', () => {
  const clients = [
    cl('A', 'Client Alpha', { soldeDzd: 5000, detteDepuis: '2026-10-01', fusionneDans: 'B', archive: true }),
    cl('B', 'Client Alpha 2', { soldeDzd: 2000, detteDepuis: '2026-11-15' }),
    cl('C', 'Autre', { soldeDzd: 300, detteDepuis: '2026-12-01' }),
  ];
  const gel = JSON.stringify(clients);
  const r = appliquerFusions(clients);
  assert.equal(JSON.stringify(clients), gel, 'entrées non modifiées');
  const [a, b, c] = r;
  assert.deepEqual([a.soldeDzd, a.soldePropreDzd, a.fusionneDansResolu, a.detteDepuis], [0, 5000, 'B', null]);
  assert.deepEqual([b.soldeDzd, b.soldePropreDzd, b.detteDepuis, b.detteDepuis === '2026-10-01'], [7000, 2000, '2026-10-01', true]);
  assert.deepEqual(b.fusionnes, ['A']);
  assert.deepEqual(b.autresNoms, ['Client Alpha']);
  assert.equal(c, clients[2], 'client ordinaire : même objet');
  assert.equal(r.reduce((s, x) => s + x.soldeDzd, 0), clients.reduce((s, x) => s + x.soldeDzd, 0), 'somme conservée');
});

test('appliquerFusions : avance de A compensant la dette de B ; solde cumulé ≤ 0 → plus de dette ; cible absente → source inchangée', () => {
  const clients = [cl('A', 'a', { soldeDzd: -3000, fusionneDans: 'B', archive: true }), cl('B', 'b', { soldeDzd: 2000, detteDepuis: '2026-11-01' })];
  const [, b] = appliquerFusions(clients);
  assert.deepEqual([b.soldeDzd, b.detteDepuis], [-1000, null]);
  const seule = appliquerFusions([clients[0]]);
  assert.equal(seule[0].soldeDzd, -3000, 'cible absente : on ne perd rien');
  const [, b2] = appliquerFusions([cl('A', 'a', { soldeDzd: 1000, detteDepuis: null, fusionneDans: 'B', archive: true }), cl('B', 'b', { soldeDzd: 500, detteDepuis: '2026-11-01' })]);
  assert.deepEqual([b2.soldeDzd, b2.detteDepuis], [1500, '2026-11-01']);
});

test('dettes : le reste à encaisser et « à relancer » comptent la dette de A (archivé) via B ; la somme ne change pas', () => {
  const clients = [
    cl('A', 'Client Alpha', { soldeDzd: 4000, detteDepuis: '2026-09-01', fusionneDans: 'B', archive: true }),
    cl('B', 'Client Alpha bis', { soldeDzd: 1000, detteDepuis: '2026-12-10' }),
  ];
  assert.equal(resteAEncaisser(clients), 1000, 'sans résolveur, la dette de A (archivé) disparaîtrait du total');
  const r = appliquerFusions(clients);
  assert.equal(resteAEncaisser(r), 5000);
  const rel = clientsARelancer(r, '2026-12-24', 3);
  assert.equal(rel.length, 1);
  assert.deepEqual([rel[0].client.id, rel[0].soldeDzd, rel[0].jours], ['B', 5000, 114]);
});

test('soldeClient brut inchangé pour chaque client (la fusion n\'écrit rien dans les calculs de base)', () => {
  const j = jeu();
  const fus = j.clients.map((c) => (c.id === 'A' ? { ...c, archive: true, fusionneDans: 'B' } : c));
  for (const c of fus) assert.equal(soldeClient(c, j.operations, j.ventes, j.encaissements, j.lignes), soldesClients(j.clients, j.operations, j.ventes, j.encaissements, j.lignes).get(c.id));
});

test('recherche : le nom d\'un client fusionné retrouve sa cible (autresNoms)', () => {
  const clients = appliquerFusions([cl('A', 'Samir Boutique', { fusionneDans: 'B', archive: true }), cl('B', 'Samir B.')]);
  assert.deepEqual(filtrerParNom(clients, 'boutique').map((c) => c.id), ['A', 'B']);
  assert.deepEqual(filtrerParNom(clients.filter((c) => !c.archive), 'boutique').map((c) => c.id), ['B']);
  assert.deepEqual(filtrerParNom([cl('X', 'Sans alias')], 'alias').map((c) => c.id), ['X']);
});

test('clés : nom sans accents / casse / espaces / ponctuation ; téléphone national sur 9 chiffres', () => {
  assert.equal(cleNom('  Élodie  Ben-Ali '), 'elodiebenali');
  assert.equal(cleNom('ÉLODIE BENALI'), 'elodiebenali');
  assert.equal(cleNom('   '), '');
  assert.equal(cleNom(null), '');
  assert.equal(clePhone({ telephone: '0555 12 34 56' }), '555123456');
  assert.equal(clePhone({ telephone: '+213 555 12 34 56' }), '555123456');
  assert.equal(clePhone({ telephone: '123' }), '');
  assert.equal(clePhone({ telephone: '', telKey: '555123456' }), '555123456');
});

test('détection : nom normalisé identique, même téléphone, liaison transitive ; archivés et déjà fusionnés exclus ; cible proposée = plus ancien', () => {
  const clients = [
    cl('c1', 'Élodie Ben Ali', { createdAt: 300, telephone: '0555 11 22 33' }),
    cl('c2', 'elodie benali', { createdAt: 100 }),
    cl('c3', 'Autre nom', { createdAt: 200, telephone: '+213 555 11 22 33' }),
    cl('c4', 'Quelqu\'un', { createdAt: 50 }),
    cl('c5', 'ELODIE BENALI', { createdAt: 10, archive: true }),
    cl('c6', 'Elodie Benali', { createdAt: 5, fusionneDans: 'c2' }),
    cl('c7', 'Tel seul', { createdAt: 1, telephone: '0661 00 00 00' }),
    cl('c8', 'Tel autre', { createdAt: 2, telephone: '0661000000' }),
  ];
  const g = detecterDoublons(clients);
  assert.equal(g.length, 2);
  const gE = g.find((x) => x.ids.includes('c1'));
  assert.deepEqual(gE.ids, ['c2', 'c3', 'c1'], 'transitif : c1~c2 (nom), c1~c3 (téléphone) ; ordre : plus ancien d\'abord');
  assert.equal(gE.propose, 'c2');
  assert.deepEqual(gE.raisons, ['nom', 'telephone']);
  const gT = g.find((x) => x.ids.includes('c7'));
  assert.deepEqual([gT.ids, gT.raisons, gT.propose], [['c7', 'c8'], ['telephone'], 'c7']);
  assert.equal(g.some((x) => x.ids.includes('c4')), false);
  assert.equal(g.some((x) => x.ids.includes('c5') || x.ids.includes('c6')), false);
  assert.deepEqual(detecterDoublons([]), []);
  assert.deepEqual(detecterDoublons(null), []);
});

test('validerFusion / patchFusion : refus (même client, déjà fusionné, cible fusionnée, cycle) ; patch = 3 champs seulement', () => {
  const a = cl('A', 'a'); const b = cl('B', 'b'); const c = cl('C', 'c', { fusionneDans: 'B', archive: true });
  assert.deepEqual(validerFusion(a, b, [a, b, c]), { ok: true, code: null });
  assert.equal(validerFusion(a, a, [a]).code, 'identique');
  assert.equal(validerFusion(c, a, [a, b, c]).code, 'deja_fusionne');
  assert.equal(validerFusion(a, c, [a, b, c]).code, 'cible_fusionnee');
  const bFus = { ...b, fusionneDans: 'A', archive: true };
  assert.equal(validerFusion(a, bFus, [a, bFus]).code, 'cycle');
  assert.equal(validerFusion(null, b, [b]).code, 'client_introuvable');
  assert.deepEqual(patchFusion(a, b, [a, b], { now: 1700000000000 }), { archive: true, fusionneDans: 'B', fusionneLe: 1700000000000 });
  assert.throws(() => patchFusion(a, a, [a], { now: 1 }), /identique/);
  assert.throws(() => patchFusion(a, b, [a, b], { now: 1.5 }), /now_invalide/);
  assert.deepEqual(patchDefusion(c), { archive: false, fusionneDans: null, fusionneLe: null });
  assert.throws(() => patchDefusion(a), /non_fusionne/);
});

test('fusionsFaites : plus récentes d\'abord', () => {
  const l = fusionsFaites([cl('A', 'a', { fusionneDans: 'B', fusionneLe: 10 }), cl('B', 'b'), cl('C', 'c', { fusionneDans: 'B', fusionneLe: 20 })]);
  assert.deepEqual(l.map((x) => x.id), ['C', 'A']);
});

// -- Historique : flux fusionnés (fiche de la cible) ------------------------------------------------------------------
import { creerFlux, creerPaginateur, pagesMemoire, fusionnerFlux, comparerRecentsDabord } from '../../src/core/pagination-curseur.js';
const flux = (docs) => creerFlux(pagesMemoire([...docs].sort(comparerRecentsDabord)), { lot: 3 });
test('fusionnerFlux : les lignes de B et de A sont mêlées par date (récent d\'abord), toutes présentes, une seule fois', async () => {
  const b = [{ id: 'b1', date: '2026-12-20', createdAt: 5 }, { id: 'b2', date: '2026-12-01', createdAt: 1 }, { id: 'b3', date: '2026-11-01', createdAt: 1 }];
  const a = [{ id: 'a1', date: '2026-12-10', createdAt: 2 }, { id: 'a2', date: '2026-10-01', createdAt: 1 }, { id: 'a3', date: '2026-12-25', createdAt: 9 }, { id: 'a4', date: '2026-09-09', createdAt: 1 }];
  const f = fusionnerFlux([flux(b), flux(a)]);
  const pag = creerPaginateur({ flux: [f], comparer: comparerRecentsDabord });
  while (pag.encore) await pag.suivante();
  assert.deepEqual(pag.items.map((x) => x.id), ['a3', 'b1', 'a1', 'b2', 'b3', 'a2', 'a4']);
  assert.equal(f.fini, true);
  assert.equal(f.lus.length, 7);
  const seul = flux(b);
  assert.equal(fusionnerFlux([seul]), seul, 'un seul flux : renvoyé tel quel');
});

test('fiche unifiée : le relevé de la cible contient les mouvements et remboursements du client fusionné', () => {
  const b = { id: 'b', nom: 'Cible', soldeOuvertureDzd: 1000, soldeDzd: 1000 };
  const a = { id: 'a', nom: 'Doublon', soldeOuvertureDzd: 500, soldeDzd: 500, archive: true, fusionneDans: 'b' };
  const vide = { operations: [], ventes: [], encaissements: [], lignesOuvertes: [] };
  const u = ficheUnifiee(b, [a], [vide, { ...vide, encaissements: [{ id: 'e', clientId: 'a', date: '2026-12-01', montantDzd: 2000 }] }],
    [{ id: 'r', clientId: 'a', type: 'remboursement', date: '2026-12-02', montantDzd: 300, annuleId: null }]);
  const releve = releveClient(u);
  assert.equal(releve.soldeFinDzd, -200, '1000 + 500 − 2000 + 300');
  assert.deepEqual(releve.lignes.map((l) => l.type), ['ouverture', 'encaissement', 'remboursement']);
});

test('créances à une date passée : un mouvement d’un client fusionné compte sur la fiche principale', () => {
  const clients = appliquerFusions([
    { id: 'b', soldeDzd: 1000 }, { id: 'a', soldeDzd: 800, archive: true, fusionneDans: 'b' },
  ]);
  const remboursements = [{ id: 'r', clientId: 'a', type: 'remboursement', date: '2026-12-10', montantDzd: 300 }];
  assert.deepEqual(creancesFinPeriode({ clients, remboursements }, '2026-12-05'), { creancesDzd: 1500, nbClients: 1 });
});

test('familleFusion : chaîne A→B→C lue à la demande, sources récursives, cycle ignoré', async () => {
  const { familleFusion, appliquerFusions: appliquer } = await import('../../src/core/fusion-clients.js');
  const base = [
    { id: 'a', soldeDzd: 100, fusionneDans: 'b' }, { id: 'b', soldeDzd: 20, fusionneDans: 'c' }, { id: 'c', soldeDzd: 3 },
    { id: 'd', soldeDzd: 4000, fusionneDans: 'a' }, { id: 'x', soldeDzd: 7, fusionneDans: 'y' }, { id: 'y', soldeDzd: 9, fusionneDans: 'x' },
  ];
  const lire = async (id) => base.find((f) => f.id === id) ?? null;
  const sources = async (ids) => base.filter((f) => ids.includes(f.fusionneDans));
  for (const depart of ['a', 'b', 'c', 'd']) {
    const r = await familleFusion(await lire(depart), lire, sources);
    assert.equal(r.cible.id, 'c', depart);
    assert.equal(appliquer([r.cible, ...r.sources])[0].soldeDzd, 4123, depart);
  }
  const cycle = await familleFusion(await lire('x'), lire, sources);
  assert.equal(cycle.cible.id, 'x');
  assert.equal(appliquer([cycle.cible, ...cycle.sources])[0].soldeDzd, 7);
});
