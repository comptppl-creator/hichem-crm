import test from 'node:test';
import assert from 'node:assert/strict';
import {
  avanceDisponibleDzd, deltaSolde, idAnnulation, estAnnule, validerRemboursement, validerAnnulation, controleRemboursement,
  documentRemboursement, documentAnnulation, remboursementsDuClient, totalRenduDzd, CAISSES_REMBOURSEMENT, rendusParCompte,
  avanceFusionDzd, repartirAvance,
} from '../../src/core/remboursements.js';
import { preparerRapport } from '../../src/core/services.js';
import { creancesFinPeriode } from '../../src/core/resultat.js';
import { controlerPeriode, idAlerteControle, contenuAlerte, planifierPublication } from '../../src/core/controle-interne.js';
import { soldeClient, soldesClients, historiqueClient, ecartsSoldes } from '../../src/core/debts.js';
import { lignesCaisse, soldes, livre, flux, alertesCaisses } from '../../src/core/ledger.js';

// Données inventées. Le client « Atelier Test » a payé 10 000 DA d'avance : solde −10 000.
const client = { id: 'cli_a', nom: 'Atelier Test', soldeOuvertureDzd: 0, soldeDzd: -10000 };
const enc = { id: 'enc_1', clientId: 'cli_a', date: '2026-12-10', montantDzd: 10000, caisse: 'liquide', createdAt: 1 };
const rmb = (extra = {}) => ({ id: 'rmb_1', clientId: 'cli_a', clientNom: 'Atelier Test', type: 'remboursement', date: '2026-12-12',
  caisse: 'liquide', montantDzd: 4000, motif: '', annuleId: null, createdAt: 2, source: 'app', ...extra });
const codes = (r) => r.erreurs.map((e) => `${e.champ}:${e.code}`);

test('avance disponible : max(0, −solde)', () => {
  assert.equal(avanceDisponibleDzd(client), 10000);
  assert.equal(avanceDisponibleDzd({ soldeDzd: 0 }), 0);
  assert.equal(avanceDisponibleDzd({ soldeDzd: 2500 }), 0);
  assert.equal(avanceDisponibleDzd(null), 0);
  assert.equal(avanceDisponibleDzd({ soldeDzd: 'x' }), 0);
});

test('validation : saisie correcte, plafond = avance, entiers seulement', () => {
  const ok = { clientId: 'cli_a', date: '2026-12-12', caisse: 'baridimob', montantDzd: 10000, motif: 'Demande du client' };
  assert.deepEqual(validerRemboursement(ok, { client }), { ok: true, erreurs: [] });
  assert.deepEqual(codes(validerRemboursement({ ...ok, montantDzd: 10001 }, { client })), ['montantDzd:trop_grand']);
  assert.deepEqual(codes(validerRemboursement({ ...ok, montantDzd: 0 }, { client })), ['montantDzd:positif_attendu']);
  assert.deepEqual(codes(validerRemboursement({ ...ok, montantDzd: -5 }, { client })), ['montantDzd:positif_attendu']);
  assert.deepEqual(codes(validerRemboursement({ ...ok, montantDzd: 10.5 }, { client })), ['montantDzd:montant_invalide']);
  assert.deepEqual(codes(validerRemboursement({ ...ok, montantDzd: '500' }, { client })), ['montantDzd:montant_invalide']);
  assert.deepEqual(codes(validerRemboursement({ ...ok, montantDzd: undefined }, { client })), ['montantDzd:requis']);
  // un client qui doit de l'argent (ou soldé) n'a aucune avance à rendre
  assert.deepEqual(codes(validerRemboursement({ ...ok, montantDzd: 1 }, { client: { ...client, soldeDzd: 300 } })), ['montantDzd:trop_grand']);
  assert.deepEqual(codes(validerRemboursement({ ...ok, montantDzd: 1 }, { client: { ...client, soldeDzd: 0 } })), ['montantDzd:trop_grand']);
});

test('validation : caisse (dinars seulement), date (jour valide, verrou), client, motif facultatif ≤ 200', () => {
  const ok = { clientId: 'cli_a', date: '2026-12-12', caisse: 'liquide', montantDzd: 100 };
  assert.deepEqual(CAISSES_REMBOURSEMENT, ['liquide', 'baridimob']);
  assert.deepEqual(codes(validerRemboursement({ ...ok, caisse: 'usdt' }, { client })), ['caisse:valeur_inconnue']);
  assert.deepEqual(codes(validerRemboursement({ ...ok, caisse: 'ccp' }, { client })), ['caisse:valeur_inconnue']);
  assert.deepEqual(codes(validerRemboursement({ ...ok, caisse: '' }, { client })), ['caisse:requis']);
  assert.deepEqual(codes(validerRemboursement({ ...ok, date: '2026-13-40x' }, { client })), ['date:date_invalide']);
  assert.deepEqual(codes(validerRemboursement({ ...ok, date: undefined }, { client })), ['date:requis']);
  assert.deepEqual(codes(validerRemboursement(ok, { client, depuis: '2027-01-01' })), ['date:date_verrouillee']);
  assert.deepEqual(codes(validerRemboursement({ ...ok, date: '2027-01-01' }, { client, depuis: '2027-01-01' })), []);
  assert.deepEqual(codes(validerRemboursement({ ...ok, clientId: 'autre' }, { client })), ['clientId:client_introuvable']);
  assert.deepEqual(codes(validerRemboursement(ok, {})), ['clientId:client_introuvable']);
  assert.deepEqual(codes(validerRemboursement({ ...ok, motif: 'x'.repeat(201) }, { client })), ['motif:trop_long']);
  assert.deepEqual(codes(validerRemboursement({ ...ok, motif: 'x'.repeat(200) }, { client })), []);
  assert.deepEqual(codes(validerRemboursement(null, { client })), ['clientId:client_introuvable', 'date:requis', 'caisse:requis', 'montantDzd:requis']);
});

test('aperçu : avance restante, caisse après paiement, avertissement si la caisse deviendrait négative', () => {
  const sc = { liquide: 5000, baridimob: 100000, usdt: 0 };
  assert.deepEqual(controleRemboursement({ client, montantDzd: 4000, caisse: 'liquide', soldesCaisses: sc }),
    { avanceDzd: 10000, avanceApresDzd: 6000, caisseApresDzd: 1000, confirmations: [] });
  assert.deepEqual(controleRemboursement({ client, montantDzd: 5000, caisse: 'liquide', soldesCaisses: sc }).confirmations, []); // tombe à 0 : pas négative
  const neg = controleRemboursement({ client, montantDzd: 5001, caisse: 'liquide', soldesCaisses: sc });
  assert.deepEqual(neg.confirmations, ['caisse_negative']);
  assert.equal(neg.caisseApresDzd, -1);
  assert.deepEqual(controleRemboursement({ client, montantDzd: 5001, caisse: 'baridimob', soldesCaisses: sc }).confirmations, []);
  assert.equal(controleRemboursement({ client, montantDzd: 100, caisse: 'liquide' }).caisseApresDzd, null);
});

test('deltaSolde : remboursement +montant, annulation −montant, le reste 0', () => {
  assert.equal(deltaSolde(rmb()), 4000);
  assert.equal(deltaSolde(rmb({ type: 'annulation' })), -4000);
  assert.equal(deltaSolde(rmb({ type: 'autre' })), 0);
  assert.equal(deltaSolde(rmb({ montantDzd: 0 })), 0);
  assert.equal(deltaSolde(rmb({ montantDzd: 2.5 })), 0);
  assert.equal(deltaSolde(null), 0);
});

test('solde client recalculé avec remboursements et annulations (écritures seules)', () => {
  const ecritures = [rmb({ id: 'rmb_1', montantDzd: 4000 }), rmb({ id: 'rmb_2', montantDzd: 1000, createdAt: 3 })];
  assert.equal(soldeClient(client, [], [], [enc], [], []), -10000);
  assert.equal(soldeClient({ ...client, soldeDzd: 0 }, [], [], [enc], [], ecritures), -5000);
  const avecAnnul = [...ecritures, rmb({ id: 'ann_rmb_2', type: 'annulation', annuleId: 'rmb_2', montantDzd: 1000, createdAt: 4 })];
  assert.equal(soldeClient(client, [], [], [enc], [], avecAnnul), -6000);
  assert.equal(totalRenduDzd('cli_a', avecAnnul), 4000);
  assert.equal(totalRenduDzd('autre', avecAnnul), 0);
  // un autre client n'est pas touché
  assert.equal(soldeClient({ id: 'cli_b', soldeOuvertureDzd: 0 }, [], [], [], [], ecritures), 0);
  const m = soldesClients([client, { id: 'cli_b', soldeOuvertureDzd: 700 }], [], [], [enc], [], avecAnnul);
  assert.equal(m.get('cli_a'), -6000);
  assert.equal(m.get('cli_b'), 700);
  // sans le 6e argument : calcul historique inchangé
  assert.equal(soldesClients([client], [], [], [enc]).get('cli_a'), -10000);
  assert.equal(soldeClient(client, [], [], [enc]), -10000);
});

test('contrôle des soldes : le cache correct avec remboursement ne signale aucun écart ; sans prise en compte il en signalerait un', () => {
  const ecritures = [rmb({ montantDzd: 4000 })];
  const cache = { ...client, soldeDzd: -6000 };
  assert.deepEqual(ecartsSoldes([cache], soldesClients([cache], [], [], [enc], [], ecritures)), []);
  assert.equal(ecartsSoldes([cache], soldesClients([cache], [], [], [enc], [], [])).length, 1);
});

test('historique client : lignes de remboursement et annulation, solde cumulé exact', () => {
  const ecritures = [rmb({ id: 'rmb_1', montantDzd: 4000, date: '2026-12-12' }),
    rmb({ id: 'ann_rmb_1', type: 'annulation', annuleId: 'rmb_1', montantDzd: 4000, date: '2026-12-13', createdAt: 5, motif: 'Erreur de saisie' })];
  const h = historiqueClient({ ...client, soldeDzd: -10000 }, [], [], [enc], [], ecritures);
  assert.deepEqual(h.map((l) => [l.type, l.debitDzd, l.creditDzd, l.soldeDzd]), [
    ['encaissement', 0, 10000, -10000], ['remboursement', 4000, 0, -6000], ['remboursement_annule', 0, 4000, -10000]]);
  assert.equal(h[2].libelle, 'Erreur de saisie');
  assert.equal(historiqueClient(client, [], [], [enc]).length, 1);
});

test('caisses : le remboursement SORT de la caisse qui paie, l\'annulation la REMET ; USDT et import exclus', () => {
  const ecritures = [rmb({ id: 'rmb_1', caisse: 'liquide', montantDzd: 4000 }),
    rmb({ id: 'rmb_2', caisse: 'baridimob', montantDzd: 1500, createdAt: 3 }),
    rmb({ id: 'ann_rmb_2', type: 'annulation', annuleId: 'rmb_2', caisse: 'baridimob', montantDzd: 1500, createdAt: 4, date: '2026-12-14' })];
  const lignes = lignesCaisse({ encaissements: [enc], remboursements: ecritures }, { depuis: '2026-12-01' });
  assert.deepEqual(lignes.filter((l) => l.type === 'RMB').map((l) => [l.caisse, l.entree, l.sortie, l.ref.col]),
    [['liquide', 0, 4000, 'remboursements'], ['baridimob', 0, 1500, 'remboursements'], ['baridimob', 1500, 0, 'remboursements']]);
  const s = soldes({ liquide: 20000, baridimob: 0, usdt: 0 }, lignes);
  assert.deepEqual(s, { liquide: 20000 + 10000 - 4000, baridimob: 0, usdt: 0 });
  // livre d'une caisse : solde cumulé
  assert.deepEqual(livre(lignes, 'liquide', 20000).map((l) => l.solde), [30000, 26000]);
  // exclusions
  const exclus = lignesCaisse({ remboursements: [rmb({ caisse: 'usdt' }), rmb({ source: 'import' }), rmb({ montantDzd: 0 }), rmb({ type: 'x' }),
    rmb({ date: '2026-11-30' }), rmb({ date: 'pas-une-date' })] }, { depuis: '2026-12-01' });
  assert.deepEqual(exclus, []);
  // sans le champ : calcul historique inchangé
  assert.equal(lignesCaisse({ encaissements: [enc] }, {}).length, 1);
});

test('caisse négative après remboursement : alerte de caisse ; le flux (entrées/dépenses) n\'est pas faussé', () => {
  const lignes = lignesCaisse({ remboursements: [rmb({ montantDzd: 4000 })] }, { depuis: null });
  const s = soldes({ liquide: 1000, baridimob: 0, usdt: 0 }, lignes);
  assert.deepEqual(alertesCaisses(s), [{ caisse: 'liquide', code: 'negatif' }]);
  // un remboursement n'est ni une dépense ni un encaissement : la forme de flux() reste celle de toujours
  assert.deepEqual(flux(lignes, null, null), { entreesDzd: 0, sortiesDzd: 0, achatsUsdDzd: 0, netDzd: 0 });
});

test('annulation : motif obligatoire, une seule par remboursement, jamais avant le remboursement ni avant le verrou', () => {
  const original = rmb();
  const ok = { date: '2026-12-13', motif: 'Saisi par erreur' };
  assert.deepEqual(validerAnnulation(ok, { original }), { ok: true, erreurs: [] });
  assert.deepEqual(codes(validerAnnulation({ ...ok, motif: '' }, { original })), ['motif:motif_requis']);
  assert.deepEqual(codes(validerAnnulation({ ...ok, motif: '   ' }, { original })), ['motif:motif_requis']);
  assert.deepEqual(codes(validerAnnulation({ ...ok, motif: 'x'.repeat(201) }, { original })), ['motif:trop_long']);
  assert.deepEqual(codes(validerAnnulation({ ...ok, date: '2026-12-11' }, { original })), ['date:date_invalide']);
  assert.deepEqual(codes(validerAnnulation(ok, { original, depuis: '2027-01-01' })), ['date:date_verrouillee']);
  assert.deepEqual(codes(validerAnnulation(ok, {})), ['annuleId:inconnue']);
  assert.deepEqual(codes(validerAnnulation(ok, { original: rmb({ type: 'annulation' }) })), ['annuleId:inconnue']);
  const deja = [rmb({ id: 'ann_rmb_1', type: 'annulation', annuleId: 'rmb_1' })];
  assert.equal(estAnnule(original, deja), true);
  assert.equal(estAnnule(original, []), false);
  assert.equal(estAnnule(rmb({ id: 'rmb_9' }), deja), false);
  assert.deepEqual(codes(validerAnnulation(ok, { original, toutes: deja })), ['annuleId:doublon']);
  assert.equal(idAnnulation('rmb_1'), 'ann_rmb_1');
});

test('documents stockés : champs fixes, annulation = copie inverse (même client, même caisse, même montant)', () => {
  const d = documentRemboursement({ client, saisie: { date: '2026-12-12', caisse: 'liquide', montantDzd: 4000, motif: '  Demande orale  ' } });
  assert.deepEqual(d, { clientId: 'cli_a', clientNom: 'Atelier Test', type: 'remboursement', date: '2026-12-12', caisse: 'liquide',
    montantDzd: 4000, motif: 'Demande orale', annuleId: null });
  const a = documentAnnulation({ original: rmb({ id: 'rmb_1' }), saisie: { date: '2026-12-13', motif: ' Erreur ' } });
  assert.deepEqual(a, { clientId: 'cli_a', clientNom: 'Atelier Test', type: 'annulation', date: '2026-12-13', caisse: 'liquide',
    montantDzd: 4000, motif: 'Erreur', annuleId: 'rmb_1' });
  assert.equal(documentRemboursement({ client, saisie: { date: '2026-12-12', caisse: 'liquide', montantDzd: 1 } }).motif, '');
});

test('liste d\'un client : la plus récente d\'abord, les autres clients ignorés', () => {
  const l = remboursementsDuClient('cli_a', [rmb({ id: 'a', date: '2026-12-10' }), rmb({ id: 'b', date: '2026-12-12', createdAt: 1 }),
    rmb({ id: 'c', date: '2026-12-12', createdAt: 9 }), rmb({ id: 'z', clientId: 'cli_b' })]);
  assert.deepEqual(l.map((x) => x.id), ['c', 'b', 'a']);
});

// ---------------------------------------------------------------------------
// D61 : l'équipe crée aussi des remboursements (motif obligatoire) ; rapport de fin de service
// ---------------------------------------------------------------------------
test('D61 : motif OBLIGATOIRE pour l\'équipe (motifRequis), facultatif pour l\'admin ; plafond et verrou inchangés', () => {
  const base = { clientId: 'cli_a', date: '2026-12-12', caisse: 'liquide', montantDzd: 4000 };
  assert.deepEqual(validerRemboursement({ ...base, motif: '' }, { client }), { ok: true, erreurs: [] });
  assert.deepEqual(codes(validerRemboursement({ ...base, motif: '' }, { client, motifRequis: true })), ['motif:motif_requis']);
  assert.deepEqual(codes(validerRemboursement({ ...base, motif: '   ' }, { client, motifRequis: true })), ['motif:motif_requis']);
  assert.deepEqual(codes(validerRemboursement(base, { client, motifRequis: true })), ['motif:motif_requis']);
  assert.deepEqual(validerRemboursement({ ...base, motif: 'Client parti' }, { client, motifRequis: true }), { ok: true, erreurs: [] });
  assert.deepEqual(codes(validerRemboursement({ ...base, motif: 'x', montantDzd: 10001 }, { client, motifRequis: true })), ['montantDzd:trop_grand']);
  assert.deepEqual(codes(validerRemboursement({ ...base, motif: 'x', date: '2026-12-01' }, { client, motifRequis: true, depuis: '2026-12-05' })), ['date:date_verrouillee']);
});

test('D61 rendusParCompte : seulement les remboursements de CE compte ce jour-là, hors annulés, par caisse', () => {
  const a = rmb({ id: 'r1', createdBy: 'u1', montantDzd: 4000, caisse: 'liquide' });
  const b = rmb({ id: 'r2', createdBy: 'u1', montantDzd: 1500, caisse: 'baridimob' });
  const c = rmb({ id: 'r3', createdBy: 'u1', montantDzd: 700 });                       // annulé ci-dessous
  const ann = rmb({ id: 'ann_r3', type: 'annulation', annuleId: 'r3', createdBy: 'adm', montantDzd: 700 });
  const autreCompte = rmb({ id: 'r4', createdBy: 'u2', montantDzd: 999 });
  const autreJour = rmb({ id: 'r5', createdBy: 'u1', date: '2026-12-11', montantDzd: 888 });
  const toutes = [a, b, c, ann, autreCompte, autreJour];
  const avant = JSON.stringify(toutes);
  assert.deepEqual(rendusParCompte(toutes, { uid: 'u1', jour: '2026-12-12' }), { nb: 2, totalDzd: 5500, liquideDzd: 4000, baridimobDzd: 1500 });
  assert.deepEqual(rendusParCompte(toutes, { uid: 'u2', jour: '2026-12-12' }), { nb: 1, totalDzd: 999, liquideDzd: 999, baridimobDzd: 0 });
  assert.deepEqual(rendusParCompte(toutes, { uid: 'u3', jour: '2026-12-12' }), { nb: 0, totalDzd: 0, liquideDzd: 0, baridimobDzd: 0 });
  assert.deepEqual(rendusParCompte(toutes, { uid: '', jour: '2026-12-12' }).nb, 0);
  assert.deepEqual(rendusParCompte(null, { uid: 'u1', jour: '2026-12-12' }).nb, 0);
  assert.equal(JSON.stringify(toutes), avant);
});

test('D61 : le remboursement saisi par l\'employé est DÉJÀ dans la caisse attendue (même calcul que le rapport de fin de service)', () => {
  const ouverture = { liquide: 50000, baridimob: 0, usdt: 0 };
  const sans = soldes(ouverture, lignesCaisse({ encaissements: [enc] }, { depuis: '2026-12-01' }));
  const avec = soldes(ouverture, lignesCaisse({ encaissements: [enc], remboursements: [rmb({ createdBy: 'u1' })] }, { depuis: '2026-12-01' }));
  assert.equal(sans.liquide - avec.liquide, 4000);
});

test('D61 rapport de fin de service : rendusClients enregistré seulement s\'il y a eu des remboursements', () => {
  const base = { jour: '2026-12-12', membre: 'douaa', uid: 'u1', now: 1_800_000_000_000, soldesTheoriques: { liquide: 46000, baridimob: 0 }, caisseComptee: { liquideDzd: 46000, baridimobDzd: null } };
  const avec = preparerRapport({ ...base, rendusClients: { nb: 2, totalDzd: 5500, liquideDzd: 4000, baridimobDzd: 1500 } });
  assert.deepEqual(avec.rendusClients, { nb: 2, totalDzd: 5500, liquideDzd: 4000, baridimobDzd: 1500 });
  assert.equal(avec.ecart.liquideDzd, 0);                 // le théorique est déjà net du remboursement : pas d'écart
  assert.equal('rendusClients' in preparerRapport({ ...base, rendusClients: { nb: 0, totalDzd: 0, liquideDzd: 0, baridimobDzd: 0 } }), false);
  assert.equal('rendusClients' in preparerRapport(base), false);
});

test('D61 créances à la fin d\'un mois passé : les avances rendues APRÈS la fin sont retirées (comme les encaissements)', () => {
  // c1 avait 10 000 d'avance à fin novembre ; rendu 4 000 le 5 décembre → solde actuel −6 000, créance fin novembre : 0
  // c2 devait 2 000 à fin novembre, a payé 5 000 en décembre (avance 3 000) puis on lui a rendu 3 000 → solde actuel 0 ; fin novembre : 2 000
  const clients = [{ id: 'c1', soldeDzd: -6000 }, { id: 'c2', soldeDzd: 0 }];
  const apres = {
    encaissements: [{ id: 'e1', clientId: 'c2', date: '2026-12-03', montantDzd: 5000 }],
    remboursements: [rmb({ id: 'r1', clientId: 'c1', date: '2026-12-05', montantDzd: 4000 }), rmb({ id: 'r2', clientId: 'c2', date: '2026-12-06', montantDzd: 3000 }),
      rmb({ id: 'r3', clientId: 'c1', date: '2026-11-20', montantDzd: 777 })],   // avant la fin : ignoré ici
  };
  assert.deepEqual(creancesFinPeriode({ clients, ...apres }, '2026-11-30'), { creancesDzd: 2000, nbClients: 1 });
  // sans la prise en compte des remboursements (ancien calcul) : c1 → −6000 = avance, c2 → 0 + 5000 = 5000 (faux)
  assert.deepEqual(creancesFinPeriode({ clients, encaissements: apres.encaissements }, '2026-11-30'), { creancesDzd: 5000, nbClients: 1 });
  // annulation postérieure : retirée à l'envers
  const ann = rmb({ id: 'ann_r1', type: 'annulation', annuleId: 'r1', clientId: 'c1', date: '2026-12-07', montantDzd: 4000 });
  assert.deepEqual(creancesFinPeriode({ clients: [{ id: 'c1', soldeDzd: -10000 }], remboursements: [apres.remboursements[0], ann] }, '2026-11-30'), { creancesDzd: 0, nbClients: 0 });
});

test('D61 contrôle interne : une alerte admin par remboursement saisi par un employé (id stable), rien pour l\'admin ni pour une annulation', () => {
  const r = rmb({ id: 'rmb_x1', createdBy: 'u_emp', date: '2026-12-15', motif: 'Client parti', caisse: 'baridimob', montantDzd: 4000, clientNom: 'Atelier Test' });
  const auteurs = new Map([['u_emp', { nom: 'Douaa', role: 'equipe' }], ['u_adm', { nom: 'Chef', role: 'admin' }]]);
  const cs = controlerPeriode({ today: '2026-12-17', remboursements: [r, rmb({ id: 'rmb_a', createdBy: 'u_adm', date: '2026-12-15' }),
    rmb({ id: 'ann_x', type: 'annulation', annuleId: 'rmb_x1', createdBy: 'u_adm', date: '2026-12-16' }),
    rmb({ id: 'rmb_vieux', createdBy: 'u_emp', date: '2026-10-01' })], auteurs });
  assert.equal(cs.length, 1);
  assert.equal(cs[0].code, 'remboursement_equipe');
  assert.equal(cs[0].niveau, 'a_verifier');
  assert.equal(cs[0].remboursementId, 'rmb_x1');
  assert.equal(idAlerteControle(cs[0]), 'ctl_remboursement_equipe_rmb_x1');
  const k = contenuAlerte(cs[0]);
  assert.equal(k.categorie, 'paiement');
  assert.equal(k.niveau, 'attention');
  assert.deepEqual(k.lien, { type: 'client', id: 'cli_a', nom: 'Atelier Test' });
  assert.match(k.titre, /Douaa/);
  assert.match(k.texte, /Client parti/);
  assert.doesNotMatch(k.texte, /Saisi :/);
  assert.ok(k.titre.length <= 120);
  // l'alerte est visible admin, créée une seule fois (2e passage : rien) et valide pour le schéma d'alertes
  const plan = planifierPublication(cs, [], { uid: 'u_adm', now: 1_800_000_000_000, today: '2026-12-17' });
  assert.equal(plan.creations.length, 1);
  assert.equal(plan.creations[0].doc.visibilite, 'admin');
  assert.equal(plan.creations[0].doc.source, 'controle');
  const plan2 = planifierPublication(cs, [{ id: plan.creations[0].id, ...plan.creations[0].doc }], { uid: 'u_adm', now: 1_800_000_000_000, today: '2026-12-17' });
  assert.deepEqual([plan2.creations.length, plan2.majs.length, plan2.inchanges], [0, 0, 1]);
  // auteur inconnu = employé (jamais ignoré)
  assert.equal(controlerPeriode({ today: '2026-12-17', remboursements: [r] }).length, 1);
});

test('fiche fusionnée : avance = somme des avances par client (un client débiteur ne compte pas), répartition ≤ avance de chacun', () => {
  const cs = [{ id: 'p', nom: 'Principal', soldeDzd: 500 }, { id: 'a1', nom: 'Absorbé 1', soldeDzd: -800 }, { id: 'a2', nom: 'Absorbé 2', soldeDzd: -300 }];
  assert.equal(avanceFusionDzd(cs), 1100);
  assert.equal(avanceFusionDzd([]), 0);
  assert.deepEqual(repartirAvance(cs, 1000), { parts: [{ id: 'a1', nom: 'Absorbé 1', montantDzd: 800 }, { id: 'a2', nom: 'Absorbé 2', montantDzd: 200 }], resteDzd: 0 });
  assert.deepEqual(repartirAvance(cs, 300).parts, [{ id: 'a1', nom: 'Absorbé 1', montantDzd: 300 }]);
  assert.equal(repartirAvance(cs, 1101).resteDzd, 1, 'au-delà de la somme : un reste non nul (refus)');
  const p = [{ id: 'p', nom: 'P', soldeDzd: -200 }, { id: 'a', nom: 'A', soldeDzd: -500 }];
  assert.deepEqual(repartirAvance(p, 600).parts.map((x) => [x.id, x.montantDzd]), [['p', 200], ['a', 400]], 'le principal d\'abord');
  assert.deepEqual(repartirAvance(p, 0), { parts: [], resteDzd: 0 });
  const copie = JSON.stringify(p); repartirAvance(p, 100); assert.equal(JSON.stringify(p), copie, 'arguments non modifiés');
});

test('date future refusée : remboursement et annulation (l\'argent sort le jour où il est rendu)', () => {
  const client = { id: 'c1', soldeDzd: -10000 };
  const saisie = { clientId: 'c1', date: '2027-03-15', caisse: 'liquide', montantDzd: 500, motif: 'x' };
  assert.deepEqual(validerRemboursement(saisie, { client, today: '2026-12-25' }).erreurs, [{ champ: 'date', code: 'date_future' }]);
  assert.equal(validerRemboursement({ ...saisie, date: '2026-12-25' }, { client, today: '2026-12-25' }).ok, true);
  assert.deepEqual(validerAnnulation({ date: '2027-03-15', motif: 'x' }, { original: { type: 'remboursement', date: '2026-12-20' }, today: '2026-12-25' }).erreurs,
    [{ champ: 'date', code: 'date_future' }]);
});
