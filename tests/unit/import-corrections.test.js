// Corrections d'import par client (ARCHITECTURE §42, D49). Fixture 100 % SYNTHÉTIQUE : noms inventés, montants inventés.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { preparerImport, texteRapport, texteCorrections, apercu } from '../../src/import/index.js';
import { ecrireImport, rapportTronque } from '../../src/import/ecrire.js';
import { lireCorrections, cleNom, apparier, MAX_ENTREES } from '../../src/import/corrections.js';
import { soldesClients } from '../../src/core/debts.js';

const NOW = Date.UTC(2026, 11, 30, 9);
const UID = 'uid_admin_test';
const T = 1796115600000;

/** Sauvegarde synthétique (format B) : dettes, avance, paiements en deux caisses, studio, doublon de nom. */
function sauvegarde() {
  return {
    clients: [
      { id: 'cl_zinnia', name: 'Atelier Zinnia', phone: '0555 00 00 01', unpaid: 30000, createdAt: T },
      { id: 'cl_lilas', name: 'Boutique Lilas', phone: '0555 00 00 02', unpaid: -5000, createdAt: T },
      { id: 'cl_mimosa', name: 'Café Mimosa', phone: '0555 00 00 03', unpaid: 12000, createdAt: T },
      { id: 'cl_pivoine1', name: 'Duo Pivoine', unpaid: 1000, createdAt: T },
      { id: 'cl_pivoine2', name: 'duo  pivoine', unpaid: 2000, createdAt: T },
      { id: 'cl_tulipe', name: 'Éclat Tulipe', unpaid: 7000, createdAt: T },
    ],
    offers: [{ id: 'of1', name: 'Pack test', priceDzd: 10000, price: 40, createdAt: T }],
    transactions: [
      { id: 'tx_z1', clientId: 'cl_zinnia', clientName: 'Atelier Zinnia', offerId: 'of1', priceDzd: 30000, amount: 100, paid: false, status: 'active', date: '2026-12-01', buyRate: 250, createdAt: T },
      { id: 'tx_m1', clientId: 'cl_mimosa', clientName: 'Café Mimosa', offerId: 'of1', priceDzd: 8000, amount: 30, paid: true, paidAccount: 'liquide', status: 'active', date: '2026-12-02', buyRate: 250, createdAt: T },
      { id: 'tx_m2', clientId: 'cl_mimosa', clientName: 'Café Mimosa', offerId: 'of1', priceDzd: 16000, amount: 60, paid: false, status: 'active', date: '2026-12-03', buyRate: 250, createdAt: T },
      { id: 'tx_t1', clientId: 'cl_tulipe', clientName: 'Éclat Tulipe', offerId: 'of1', priceDzd: 7000, amount: 25, paid: false, status: 'active', date: '2026-12-03', buyRate: 250, createdAt: T },
    ],
    payments: [
      { id: 'pay_m1', clientId: 'cl_mimosa', clientName: 'Café Mimosa', date: '2026-12-10', amount: 4000, method: 'BaridiMob', createdAt: T },
      { id: 'pay_l1', clientId: 'cl_lilas', clientName: 'Boutique Lilas', date: '2026-12-10', amount: 5000, method: 'liquide', createdAt: T },
    ],
    globalConfig: {
      rates: { buy: 250, sell: 357 },
      ext: { studioBookings: [
        { id: 'rdv_m1', clientName: 'Café Mimosa', phone: '0555 00 00 03', date: '2026-12-12', start: '10:00', price: 6000, status: 'Terminé', payments: [{ amount: 3000, date: '2026-12-12', account: 'liquide' }] },
        { id: 'rdv_t1', clientName: 'Éclat Tulipe', date: '2026-12-13', start: '10:00', price: 2000, status: 'Terminé', payments: [{ amount: 2000, date: '2026-12-13', account: 'liquide' }] },
      ] },
    },
    manualBalances: { liquide: 0, baridimob: 0, usdt: 0 },
  };
}
const TEXTE = JSON.stringify(sauvegarde());
const corr = (liste) => lireCorrections(JSON.stringify({ corrections: liste })).corrections;
const prep = (liste, o = {}) => preparerImport(TEXTE, { now: NOW, uid: UID, nomFichier: 'sauv.json', ...(liste ? { corrections: corr(liste), nomFichierCorrections: 'corr.json' } : {}), ...o });
const parNom = (plan, nom) => plan.collections.clients.find((c) => c.nom === nom);
const base = prep(null);

// ---------------------------------------------------------------- lecture et appariement
test('lireCorrections : format valide, entrées invalides gardées avec leur erreur, fichier illisible refusé', () => {
  const ok = lireCorrections(JSON.stringify({ corrections: [
    { client: 'A', action: 'dette_zero', note: 'x' }, { client: 'B', action: 'solde_final', soldeDzd: 12345 }, { client: 'C', action: 'garder' },
    { client: 'D', action: 'solde_final', soldeDzd: 12.5 }, { client: 'E', action: 'solde_final' }, { client: 'F', action: 'bizarre' }, { action: 'exclure' }, 'texte',
  ] }));
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.corrections.map((c) => c.erreur), [null, null, null, 'solde_invalide', 'solde_invalide', 'action_inconnue', 'client_manquant', 'invalide']);
  assert.equal(ok.corrections[1].soldeDzd, 12345);
  assert.equal(lireCorrections(JSON.stringify([{ client: 'A', action: 'garder' }])).ok, true); // liste nue acceptée
  for (const mauvais of ['', '   ', '{pas json', '{"autre": 1}', '{"corrections": 3}', JSON.stringify({ corrections: Array(MAX_ENTREES + 1).fill({ client: 'a', action: 'garder' }) })]) {
    assert.equal(lireCorrections(mauvais).ok, false, mauvais.slice(0, 20));
  }
  assert.equal(lireCorrections('\uFEFF{"corrections": []}').ok, true);
});

test('cleNom : minuscules, accents, espaces et ponctuation ignorés', () => {
  assert.equal(cleNom('  Café   MIMOSA. '), 'cafe mimosa');
  assert.equal(cleNom('Atelier-Zinnia !'), 'atelier zinnia');
  assert.equal(cleNom('عمر  أحمد'), cleNom('عمر أحمد'));
  assert.notEqual(cleNom('عمر أحمد'), cleNom('عمر احمد'.replace('ا', 'ب')));
});

test('apparier : exact après normalisation ; ambigu, introuvable, invalide et doublon de correction ne corrigent rien', () => {
  const clients = [{ id: 'a', nom: 'Atelier Zinnia' }, { id: 'p1', nom: 'Duo Pivoine' }, { id: 'p2', nom: 'duo  pivoine' }];
  const l = apparier(corr([
    { client: 'atelier ZINNIA', action: 'dette_zero' }, { client: 'Duo Pivoine', action: 'exclure' }, { client: 'Zinnia', action: 'exclure' },
    { client: 'Atelier Zinnia', action: 'exclure' }, { client: 'X', action: 'nimporte' },
  ]), clients);
  assert.deepEqual(l.map((x) => [x.statut, x.raison]), [['a_appliquer', null], ['non_appliquee', 'ambigue'], ['non_appliquee', 'introuvable'], ['non_appliquee', 'deja_corrige'], ['non_appliquee', 'invalide']]);
});

// ---------------------------------------------------------------- sans corrections
test('sans corrections : plan identique (aucune section, aucun détail local)', () => {
  const a = prep([]);
  assert.equal(a.rapport.corrections, undefined);
  assert.deepEqual(a.collections, base.collections);
  assert.equal(base.detailsCorrections, null);
  assert.deepEqual(texteCorrections(base), []);
});

// ---------------------------------------------------------------- dette_zero
test('dette_zero positif : dette effacée, aucune écriture d\'argent, caisses et documents inchangés', () => {
  const p = prep([{ client: 'atelier zinnia', action: 'dette_zero', note: 'test interne' }]);
  const c = parNom(p, 'Atelier Zinnia');
  assert.equal(c.soldeDzd, 0);
  assert.equal(c.detteDepuis, null);
  assert.equal(c.soldeOuvertureDzd, -30000);                       // solde reporté ajusté : seule trace dans les données
  for (const col of ['operations', 'encaissements', 'ventes', 'depenses', 'achatsUsd']) assert.deepEqual(p.collections[col], base.collections[col], col);
  assert.deepEqual(p.ouvertureCaisses, base.ouvertureCaisses);
  const recalc = soldesClients(p.collections.clients, p.collections.operations, p.collections.ventes, p.collections.encaissements);
  assert.equal(recalc.get('cl_zinnia'), 0);                          // le recalcul des soldes redonne 0
  const l = p.rapport.corrections.lignes[0];
  assert.deepEqual([l.statut, l.effet, l.ancienSoldeDzd, l.soldeImposeDzd, l.ecartDzd], ['appliquee', 'dette_effacee', 30000, 0, -30000]);
  assert.equal(p.rapport.totaux.detteTotaleDzd, base.rapport.totaux.detteTotaleDzd - 30000);
  assert.equal(p.rapport.corrections.totaux.avant.detteTotaleDzd, base.rapport.totaux.detteTotaleDzd);
});

test('dette_zero négatif : avance effacée SANS écriture d\'argent artificielle, écart tracé', () => {
  const p = prep([{ client: 'Boutique Lilas', action: 'dette_zero' }]);
  const c = parNom(p, 'Boutique Lilas');
  assert.equal(c.soldeDzd, 0);
  assert.equal(c.soldeOuvertureDzd, 5000);
  assert.deepEqual(p.collections.encaissements, base.collections.encaissements);   // le paiement réel de 5 000 DA reste
  assert.deepEqual(p.collections.ventes, base.collections.ventes);
  assert.deepEqual(p.ouvertureCaisses, base.ouvertureCaisses);
  const l = p.rapport.corrections.lignes[0];
  assert.deepEqual([l.effet, l.ancienSoldeDzd, l.ecartDzd], ['avance_effacee', -5000, 5000]);
  assert.equal(p.rapport.totaux.avancesTotalesDzd, 0);
  assert.equal(p.rapport.corrections.totaux.avant.avancesTotalesDzd, 5000);
});

// ---------------------------------------------------------------- solde_final
test('solde_final : dette imposée par le solde reporté, encaissements réels intacts, recalcul cohérent', () => {
  const p = prep([{ client: 'Éclat Tulipe', action: 'solde_final', soldeDzd: 12345 }]);
  const c = parNom(p, 'Éclat Tulipe');
  assert.equal(c.soldeDzd, 12345);
  assert.equal(c.detteDepuis !== null, true);
  assert.deepEqual(p.collections.encaissements, base.collections.encaissements);
  assert.deepEqual(p.collections.operations, base.collections.operations);
  assert.deepEqual(p.ouvertureCaisses, base.ouvertureCaisses);
  const recalc = soldesClients(p.collections.clients, p.collections.operations, p.collections.ventes, p.collections.encaissements);
  assert.equal(recalc.get('cl_tulipe'), 12345);
  assert.equal(c.soldeOuvertureDzd, 12345 - (recalc.get('cl_tulipe') - c.soldeOuvertureDzd));
  const l = p.rapport.corrections.lignes[0];
  assert.deepEqual([l.effet, l.ancienSoldeDzd, l.soldeImposeDzd, l.ecartDzd], ['solde_impose', 7000, 12345, 5345]);
  assert.equal(p.rapport.totaux.detteTotaleDzd, base.rapport.totaux.detteTotaleDzd + 5345);
  // solde_final 0 sur une dette = dette effacée ; sur une avance, l'avance disparaît du solde
  assert.equal(parNom(prep([{ client: 'Éclat Tulipe', action: 'solde_final', soldeDzd: 0 }]), 'Éclat Tulipe').soldeDzd, 0);
});

// ---------------------------------------------------------------- exclure
test('exclure : client, sponsorings, paiements et studio liés retirés, comptés « exclus par correction »', () => {
  const p = prep([{ client: 'cafe mimosa', action: 'exclure' }]);
  assert.equal(parNom(p, 'Café Mimosa'), undefined);
  for (const col of ['operations', 'encaissements', 'ventes', 'rdvStudio', 'shootingsStudio']) {
    assert.equal(p.collections[col].some((d) => d.clientId === 'cl_mimosa' || /mimosa/i.test(d.clientNom ?? '')), false, col);
  }
  assert.deepEqual(p.rapport.corrections.exclus, { clients: 1, sponsorings: 2, paiements: 1, ventes: 0, studio: 1, reclamations: 0, autres: 0 });
  assert.equal(p.rapport.ignores.filter((i) => i.raison === 'exclu_correction').length, 5);
  assert.equal(p.collections.clients.length, base.collections.clients.length - 1);
  assert.equal(p.collections.operations.length, base.collections.operations.length - 2);
  assert.equal(p.collections.encaissements.length, base.collections.encaissements.length - 3);   // paiement + vente payée + versement studio
  // les autres clients ne bougent pas
  assert.deepEqual(parNom(p, 'Atelier Zinnia'), parNom(base, 'Atelier Zinnia'));
  assert.equal(p.rapport.corrections.lignes[0].effet, 'exclu');
  assert.equal(p.rapport.corrections.lignes[0].ancienSoldeDzd, 12000);
});

test('exclure : les caisses ne gardent PAS l\'argent du client exclu (effet montré dans le rapport)', () => {
  const p = prep([{ client: 'Café Mimosa', action: 'exclure' }]);
  const k = p.rapport.corrections.caisses;
  // liquide : vente payée 8 000 + versement studio 3 000 ; BaridiMob : paiement 4 000 ; USDT : le budget des 2 sponsorings n'est plus consommé
  assert.deepEqual(k.ecart, { liquideDzd: -11000, baridimobDzd: -4000, usdtCents: 9000 });
  assert.equal(p.ouvertureCaisses.liquideDzd, base.ouvertureCaisses.liquideDzd - 11000);
  assert.equal(p.ouvertureCaisses.baridimobDzd, base.ouvertureCaisses.baridimobDzd - 4000);
  assert.equal(p.ouvertureCaisses.usdtCents, base.ouvertureCaisses.usdtCents + 9000);
  assert.deepEqual(k.avant, { liquideDzd: base.ouvertureCaisses.liquideDzd, baridimobDzd: base.ouvertureCaisses.baridimobDzd, usdtCents: base.ouvertureCaisses.usdtCents });
  assert.deepEqual(p.rapport.anciennesCaisses, { liquideDzd: p.ouvertureCaisses.liquideDzd, baridimobDzd: p.ouvertureCaisses.baridimobDzd, usdtCents: p.ouvertureCaisses.usdtCents });
  const t = texteCorrections(p).join('\n');
  assert.match(t, /Effet sur les caisses/);
  assert.match(t, /liquide -11\u00A0000\u00A0DA/);
  // une correction sans exclusion n'a aucun effet sur les caisses
  assert.match(texteCorrections(prep([{ client: 'Atelier Zinnia', action: 'dette_zero' }])).join('\n'), /Aucun effet sur les caisses/);
});

test('exclure puis totaux avant/après', () => {
  const p = prep([{ client: 'Café Mimosa', action: 'exclure' }]);
  assert.deepEqual(p.rapport.corrections.totaux.avant, base.rapport.totaux);
  assert.equal(p.rapport.corrections.totaux.apres.detteTotaleDzd, base.rapport.totaux.detteTotaleDzd - 12000);
  assert.equal(p.rapport.corrections.totaux.apres.nbClientsEnDette, base.rapport.totaux.nbClientsEnDette - 1);
});

// ---------------------------------------------------------------- ambigu, introuvable, garder
test('ambigu et introuvable : rien n\'est corrigé, signalé dans le rapport, l\'import continue', () => {
  const p = prep([{ client: 'Duo Pivoine', action: 'exclure' }, { client: 'Inconnu Total', action: 'dette_zero' }, { client: 'Atelier Zinnia', action: 'bizarre' }]);
  assert.deepEqual(p.collections, base.collections);
  assert.deepEqual(p.ouvertureCaisses, base.ouvertureCaisses);
  assert.deepEqual(p.rapport.corrections.lignes.map((l) => [l.statut, l.raison]), [['non_appliquee', 'ambigue'], ['non_appliquee', 'introuvable'], ['non_appliquee', 'invalide']]);
  const t = texteCorrections(p).join('\n');
  assert.match(t, /ambigu/);
  assert.match(t, /introuvable/);
  assert.match(t, /3 non appliquée/);
});

test('garder : enregistré comme « confirmé », rien ne change', () => {
  const p = prep([{ client: 'Atelier Zinnia', action: 'garder' }]);
  assert.deepEqual(p.collections, base.collections);
  const l = p.rapport.corrections.lignes[0];
  assert.deepEqual([l.statut, l.effet, l.ancienSoldeDzd, l.soldeImposeDzd, l.ecartDzd], ['confirmee', 'confirme', 30000, 30000, 0]);
  assert.match(texteCorrections(p).join('\n'), /1 confirmée/);
});

// ---------------------------------------------------------------- idempotence
test('idempotence : même fichier de corrections → même plan, mêmes ids ; deux écritures = mêmes documents, sans doublon', async () => {
  const liste = [{ client: 'Café Mimosa', action: 'exclure' }, { client: 'Atelier Zinnia', action: 'solde_final', soldeDzd: 12345 }, { client: 'Boutique Lilas', action: 'dette_zero' }];
  const a = prep(liste);
  const b = prep(liste);
  assert.deepEqual(a.collections, b.collections);
  assert.deepEqual(a.rapport, b.rapport);
  assert.deepEqual(a.ouvertureCaisses, b.ouvertureCaisses);
  const store = new Map();
  let n = 0;
  const deps = {
    uid: () => UID, now: () => NOW + 1000, nouvelId: (p) => `${p}_${String(++n).padStart(16, '0')}`,
    async lireReglages() { return store.get('settings/general') ?? null; },
    async ecrireReglages(doc) { store.set('settings/general', structuredClone(doc)); },
    async ecrireLot(col, docs) { for (const d of docs) store.set(`${col}/${d.id}`, structuredClone(d)); },
    async creerImport(data, id) { store.set(`imports/${id}`, { ...data }); },
    async majImport(id, patch) { Object.assign(store.get(`imports/${id}`), patch); },
    async recalculerSoldesClients() { return { corriges: 0 }; },
  };
  await ecrireImport(a, {}, deps);
  const docs1 = new Map([...store].filter(([k]) => !k.startsWith('imports/')));
  await ecrireImport(b, {}, deps);
  const docs2 = new Map([...store].filter(([k]) => !k.startsWith('imports/')));
  assert.deepEqual([...docs2.keys()], [...docs1.keys()]);
  assert.deepEqual(Object.fromEntries(docs2), Object.fromEntries(docs1));
  assert.equal([...store.keys()].some((k) => k.startsWith('clients/') && k.includes('cl_mimosa')), false);   // rien du client exclu n'a été écrit
  assert.equal(store.get('clients/cl_zinnia').soldeDzd, 12345);
  const imp = [...store].find(([k]) => k.startsWith('imports/'))[1];
  assert.equal(imp.rapport.corrections.lignes.length, 3);
});

// ---------------------------------------------------------------- confidentialité du rapport
test('rapport par défaut : « client n°k », aucun nom ni note ; la case « inclure les noms » les affiche (local)', () => {
  const p = prep([{ client: 'Atelier Zinnia', action: 'solde_final', soldeDzd: 12345, note: 'note interne inventée' }, { client: 'Café Mimosa', action: 'exclure' }]);
  const masque = texteCorrections(p).join('\n');
  assert.match(masque, /client n°1/);
  assert.match(masque, /client n°2/);
  assert.equal(/Zinnia|Mimosa|note interne/i.test(masque), false);
  const avecNoms = texteCorrections(p, { inclureNoms: true }).join('\n');
  assert.match(avecNoms, /client n°1 \(Atelier Zinnia\)/);
  assert.match(avecNoms, /note interne inventée/);
  // le rapport enregistré (imports/{id}) ne contient ni nom ni note de CORRECTION
  const persiste = JSON.stringify(rapportTronque(p.rapport).corrections);
  assert.equal(/Zinnia|Mimosa|note interne|corr\.json.*Zinnia/i.test(persiste), false);
  assert.equal(JSON.stringify(p.rapport.corrections).includes('Zinnia'), false);
  assert.match(texteRapport(p), /Corrections \(fichier local : corr\.json\)/);
  assert.equal(/note interne/.test(texteRapport(p)), false);
  assert.match(texteRapport(p, { inclureNoms: true }), /note interne inventée/);
  assert.ok(apercu(p).some((l) => l.cle === 'corrections'));
});

test('rapportTronque : les lignes de corrections sont plafonnées à 200, le total est conservé', () => {
  const lignes = Array.from({ length: 450 }, (_, i) => ({ n: i + 1, action: 'garder', statut: 'non_appliquee', raison: 'introuvable' }));
  const r = rapportTronque({ ignores: [], avertissements: [], doublonsClients: [], ecartsAnciens: [], corrections: { lignes } });
  assert.equal(r.corrections.lignes.length, 200);
  assert.equal(r.totauxListes.corrections, 450);
});

// ---------------------------------------------------------------- format N (sauvegarde du nouveau CRM)
test('format N : exclusion et solde imposé, caisses reprises sans l\'argent du client exclu', () => {
  const brutN = JSON.parse(readFileSync(new URL('../fixtures/nouveau-n.json', import.meta.url), 'utf8'));
  brutN.collections.clients.push({ id: 'cli_0000000000000009', nom: 'Pharmacie Lierre', soldeDzd: 0, soldeOuvertureDzd: 0, archive: false, studio: false, createdAt: 1796115600000 });
  const texteN = JSON.stringify(brutN);
  const optsN = { now: Date.UTC(2026, 11, 17, 9), uid: UID };
  const n0 = preparerImport(texteN, optsN);
  const avecCorr = (liste) => preparerImport(texteN, { ...optsN, corrections: corr(liste), nomFichierCorrections: 'c.json' });
  const nx = avecCorr([{ client: 'fleuriste azur', action: 'exclure' }]);
  assert.equal(nx.collections.clients.some((c) => c.nom === 'Fleuriste Azur'), false);
  assert.equal(nx.collections.operations.length, 0);
  assert.equal(nx.collections.encaissements.length, 0);
  assert.equal(nx.collections.reclamations.length, 0);
  assert.equal(nx.rapport.corrections.exclus.sponsorings, 1);
  assert.equal(nx.rapport.corrections.exclus.paiements, 1);
  assert.equal(nx.ouvertureCaisses.liquideDzd, n0.ouvertureCaisses.liquideDzd - 10000);      // l'encaissement de 10 000 DA n'est plus compté
  assert.equal(nx.rapport.corrections.caisses.ecart.liquideDzd, -10000);
  const ns = avecCorr([{ client: 'Fleuriste Azur', action: 'solde_final', soldeDzd: 12345 }]);
  const c = ns.collections.clients.find((x) => x.nom === 'Fleuriste Azur');
  assert.equal(c.soldeDzd, 12345);
  assert.equal(soldesClients(ns.collections.clients, ns.collections.operations, ns.collections.ventes, ns.collections.encaissements).get(c.id), 12345);
  assert.deepEqual(ns.collections.encaissements, n0.collections.encaissements);
  assert.deepEqual(ns.ouvertureCaisses, n0.ouvertureCaisses);
  assert.equal(ns.rapport.corrections.lignes[0].ancienSoldeDzd, 20000);
  assert.equal(ns.rapport.totaux.detteTotaleDzd, 12345);
  assert.deepEqual(avecCorr([{ client: 'Fleuriste Azur', action: 'dette_zero' }]).collections.clients.find((x) => x.nom === 'Fleuriste Azur').soldeDzd, 0);
});
