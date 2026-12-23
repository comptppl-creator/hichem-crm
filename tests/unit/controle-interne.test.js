import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  SEUILS_CONTROLE, CODES_CONTROLE, NIVEAUX_CONTROLE, medianeEntiere, ecart, controlerOperation, controlerEncaissement,
  controlerPeriode, planifierPublication, idAlerteControle, contenuAlerte, estPubliable,
} from '../../src/core/controle-interne.js';
import { validerAlerte } from '../../src/core/alertes.js';
import { msDe } from '../../src/core/dates.js';

const TODAY = '2026-12-17';
const NOW = msDe(TODAY, '15:00');
let n = 0;
const op = (over = {}) => ({
  id: `ope_${++n}`, clientId: 'cli_a', clientNom: 'Client A', offreId: null, libelle: 'Pack', plateforme: 'meta', prixDzd: 10000,
  budgetUsdCents: 2000, dureeJours: 7, date: '2026-12-10', statut: 'lance', executePar: 'douaa', jourExecution: '2026-12-10',
  dateExecution: msDe('2026-12-10', '10:00'), createdAt: msDe('2026-12-10', '10:00') + n, note: '', source: 'app', ...over,
});
const histo = (k = 6, over = {}) => Array.from({ length: k }, (_, i) => op({ date: `2026-11-${String(i + 1).padStart(2, '0')}`,
  createdAt: msDe(`2026-11-${String(i + 1).padStart(2, '0')}`, '10:00'), jourExecution: `2026-11-${String(i + 1).padStart(2, '0')}`, ...over }));
const codes = (r) => r.map((c) => c.code);
const ctrl = (o, h = histo(), extra = {}) => controlerOperation(o, { historique: h, toutes: [...h, o], client: { id: 'cli_a', archive: false }, ...extra });

describe('statistiques de base', () => {
  test('médiane entière', () => {
    assert.equal(medianeEntiere([]), null);
    assert.equal(medianeEntiere([5]), 5);
    assert.equal(medianeEntiere([3, 1, 2]), 2);
    assert.equal(medianeEntiere([1, 2, 3, 4]), 3);
  });
  test('écart fort / modéré / aucun', () => {
    assert.equal(ecart(20000, 10000), 'fort');
    assert.equal(ecart(5000, 10000), 'fort');
    assert.equal(ecart(15000, 10000), 'modere');
    assert.equal(ecart(6000, 10000), 'modere');
    assert.equal(ecart(11000, 10000), null);
    assert.equal(ecart(100, 0), null);
  });
});

describe('opération conforme', () => {
  test('aucune fausse alerte', () => assert.deepEqual(ctrl(op()), []));
  test('niveaux et codes fermés', () => {
    assert.deepEqual(NIVEAUX_CONTROLE, ['certain', 'a_verifier', 'inhabituel', 'donnees_insuffisantes']);
    assert.equal(Object.values(CODES_CONTROLE).flat().length, 19);
  });
});

describe('certain', () => {
  test('prix ≤ 0', () => {
    for (const p of [0, -5]) assert.ok(codes(ctrl(op({ prixDzd: p }))).includes('prix_invalide'));
  });
  test('dates incohérentes : lancement avant la commande, fin avant le début', () => {
    assert.ok(codes(ctrl(op({ jourExecution: '2026-12-01' }))).includes('dates_incoherentes'));
    assert.ok(codes(ctrl(op({ termineLe: msDe('2026-12-09', '10:00') }))).includes('dates_incoherentes'));
  });
  test('montant ≠ offre sans motif ; avec note : rien', () => {
    const offres = new Map([['off_1', { id: 'off_1', nom: 'Pack 10', prixDzd: 10000 }]]);
    const bad = ctrl(op({ offreId: 'off_1', prixDzd: 9000 }), histo(), { offres });
    const c = bad.find((x) => x.code === 'montant_offre');
    assert.equal(c.niveau, 'certain');
    assert.match(c.explication, /Saisi : 9\s000\sDA\. Attendu : 10\s000\sDA/);
    assert.ok(!codes(ctrl(op({ offreId: 'off_1', prixDzd: 9000, note: 'remise fidélité' }), histo(), { offres })).includes('montant_offre'));
    assert.ok(!codes(ctrl(op({ offreId: 'off_1', prixDzd: 10000 }), histo(), { offres })).includes('montant_offre'));
  });
  test('doublon exact : seule la seconde saisie est signalée', () => {
    const a = op({ createdAt: 1000 }); const b = op({ createdAt: 2000 });
    const h = histo();
    assert.deepEqual(codes(controlerOperation(a, { historique: h, toutes: [a, b, ...h], client: {} })).filter((x) => x === 'doublon'), []);
    assert.deepEqual(codes(controlerOperation(b, { historique: h, toutes: [a, b, ...h], client: {} })).filter((x) => x === 'doublon'), ['doublon']);
    const autrePf = op({ createdAt: 3000, plateforme: 'tiktok' });
    assert.ok(!codes(controlerOperation(autrePf, { historique: h, toutes: [a, autrePf, ...h], client: {} })).includes('doublon'));
  });
  test('client archivé avec sponsoring actif', () => {
    const r = ctrl(op(), histo(), { client: { id: 'cli_a', archive: true } });
    assert.equal(r.find((x) => x.code === 'client_archive').niveau, 'certain');
    assert.ok(!codes(ctrl(op({ statut: 'termine' }), histo(), { client: { archive: true } })).includes('client_archive'));
  });
  test('paiement supérieur à la dette sans avance ; avec avance ou dette suffisante : rien', () => {
    const e = { id: 'enc_1', clientId: 'cli_a', clientNom: 'A', montantDzd: 15000, date: '2026-12-15', createdAt: 5, note: '' };
    const r = controlerEncaissement(e, { client: { id: 'cli_a', soldeDzd: -5000 }, encaissementsClient: [e] });
    assert.equal(r.length, 1);
    assert.equal(r[0].niveau, 'certain');
    assert.equal(r[0].encaissementId, 'enc_1');
    assert.deepEqual(controlerEncaissement({ ...e, note: 'Avance pour la suite' }, { client: { soldeDzd: -5000 }, encaissementsClient: [e] }), []);
    assert.deepEqual(controlerEncaissement(e, { client: { soldeDzd: 0 }, encaissementsClient: [e] }), []);
    assert.deepEqual(controlerEncaissement(e, { client: { soldeDzd: 3000 }, encaissementsClient: [e] }), []);
    const plusTard = { ...e, id: 'enc_2', date: '2026-12-16' };
    assert.deepEqual(controlerEncaissement(e, { client: { soldeDzd: -5000 }, encaissementsClient: [e, plusTard] }), []);
  });
});

describe('à vérifier et inhabituel (statistiques)', () => {
  test('écart fort = « à vérifier », jamais « incohérence »', () => {
    const r = ctrl(op({ prixDzd: 50000 }));
    const c = r.find((x) => x.code === 'prix_ecart_fort');
    assert.equal(c.niveau, 'a_verifier');
    assert.ok(!r.some((x) => x.niveau === 'certain'));
    assert.match(c.titre, /éloigné/);
    assert.match(c.explication, /Pas forcément une erreur/);
    assert.match(c.explication, /Période : du 2026-11-17 au 2026-12-17|Période : du /);
  });
  test('budget et durée très inhabituels', () => {
    const r = ctrl(op({ budgetUsdCents: 20000, dureeJours: 60 }));
    assert.ok(codes(r).includes('budget_ecart_fort') && codes(r).includes('duree_ecart_fort'));
  });
  test('écart modéré = « inhabituel »', () => {
    const r = ctrl(op({ prixDzd: 16000 }));
    assert.equal(r.find((x) => x.code === 'prix_inhabituel').niveau, 'inhabituel');
    assert.ok(!codes(r).includes('prix_ecart_fort'));
  });
  test('plateforme jamais utilisée', () => {
    assert.equal(ctrl(op({ plateforme: 'tiktok' })).find((x) => x.code === 'plateforme_inedite').niveau, 'a_verifier');
  });
  test('saisie de nuit ; en journée : rien ; week-end configurable', () => {
    assert.ok(codes(ctrl(op({ createdAt: msDe('2026-12-10', '02:30') }))).includes('hors_horaires'));
    assert.ok(!codes(ctrl(op({ createdAt: msDe('2026-12-10', '14:00') }))).includes('hors_horaires'));
    const vendredi = msDe('2026-12-11', '14:00'); // vendredi
    assert.ok(!codes(ctrl(op({ createdAt: vendredi }))).includes('hors_horaires'));
    assert.ok(codes(ctrl(op({ createdAt: vendredi }), histo(), { seuils: { joursWeekend: [5] } })).includes('hors_horaires'));
  });
  test('sans exécutant (sauf import)', () => {
    assert.ok(codes(ctrl(op({ executePar: null }))).includes('sans_executant'));
    assert.ok(!codes(ctrl(op({ executePar: 'inconnu', source: 'import' }))).includes('sans_executant'));
  });
  test('rythme : 3e saisie du même client le même jour', () => {
    const t0 = msDe('2026-12-10', '10:00');
    const a = op({ libelle: 'X1', createdAt: t0 + 1 }); const b = op({ libelle: 'X2', createdAt: t0 + 2 }); const c = op({ libelle: 'X3', createdAt: t0 + 3 });
    const h = histo();
    const r = controlerOperation(c, { historique: h, toutes: [a, b, c, ...h], client: {} });
    assert.equal(r.find((x) => x.code === 'frequence_inhabituelle').niveau, 'inhabituel');
    assert.ok(!codes(controlerOperation(b, { historique: h, toutes: [a, b, c, ...h], client: {} })).includes('frequence_inhabituelle'));
  });
  test('seuils configurables', () => {
    assert.deepEqual(codes(ctrl(op({ prixDzd: 50000 }), histo(), { seuils: { ecartForte: 10, ecartModere: 8 } })), []);
    assert.equal(SEUILS_CONTROLE.minHistorique, 5);
  });
});

describe('données insuffisantes', () => {
  test('moins de N opérations : on ne conclut pas (aucun écart statistique), constat non publiable', () => {
    const r = ctrl(op({ prixDzd: 900000, plateforme: 'tiktok' }), histo(3));
    assert.deepEqual(codes(r), ['donnees_insuffisantes']);
    assert.equal(estPubliable(r[0]), false);
  });
  test('les incohérences certaines restent détectées sans historique', () => {
    assert.deepEqual(codes(ctrl(op({ prixDzd: 0 }), [])).sort(), ['donnees_insuffisantes', 'prix_invalide']);
  });
  test('seul l\'historique ANTÉRIEUR compte', () => {
    const o = op({ createdAt: msDe('2026-10-01', '10:00'), date: '2026-10-01' });
    assert.deepEqual(codes(ctrl(o, histo())), ['donnees_insuffisantes']);
  });
});

describe('période et publication', () => {
  const clients = [{ id: 'cli_a', nom: 'Client A', archive: false, soldeDzd: 0 }];
  test('hors fenêtre de 30 jours ignoré ; tri par gravité', () => {
    const vieux = op({ date: '2026-10-01', prixDzd: 0 });
    const recent = op({ prixDzd: 0 });
    const r = controlerPeriode({ today: TODAY, operations: [vieux, recent], historiqueParClient: { cli_a: histo() }, clients });
    assert.ok(r.every((c) => c.operationId === recent.id));
    assert.equal(r[0].niveau, 'certain');
  });
  test('champs d\'un constat', () => {
    const o = op({ prixDzd: 0 });
    const c = controlerPeriode({ today: TODAY, operations: [o], historiqueParClient: { cli_a: histo() }, clients })[0];
    for (const k of ['code', 'niveau', 'titre', 'explication', 'operationId', 'clientId', 'employe', 'date']) assert.ok(k in c, k);
    assert.equal(c.employe, 'douaa');
    assert.match(c.explication, /Saisi/); assert.match(c.explication, /Attendu/); assert.match(c.explication, /Période/);
  });
  test('création conforme au schéma des alertes, visibilité admin, source controle', () => {
    const o = op({ prixDzd: 0 });
    const cs = controlerPeriode({ today: TODAY, operations: [o], historiqueParClient: { cli_a: histo() }, clients });
    const p = planifierPublication(cs, [], { uid: 'adm', now: NOW, today: TODAY });
    assert.equal(p.creations.length, 1);
    const { id, doc } = p.creations[0];
    assert.match(id, /^ctl_prix_invalide_ope_\d+$/);
    assert.equal(doc.source, 'controle'); assert.equal(doc.visibilite, 'admin'); assert.equal(doc.cle, null); assert.equal(doc.statut, 'nouvelle');
    assert.equal(doc.niveau, 'urgent');
    assert.ok(validerAlerte(doc).ok);
  });
  test('réexécuter ne crée aucun doublon ; un doublon d\'événement non plus', () => {
    const o = op({ prixDzd: 0 });
    const cs = controlerPeriode({ today: TODAY, operations: [o, o], historiqueParClient: { cli_a: histo() }, clients });
    const p1 = planifierPublication([...cs, ...cs], [], { uid: 'adm', now: NOW, today: TODAY });
    assert.equal(p1.creations.length, 1);
    const stockees = p1.creations.map(({ id, doc }) => ({ id, ...doc }));
    const p2 = planifierPublication(cs, stockees, { uid: 'adm', now: NOW + 1, today: TODAY });
    assert.deepEqual([p2.creations.length, p2.majs.length, p2.inchanges], [0, 0, 1]);
  });
  test('alerte ignorée ou résolue : jamais rouverte si la valeur est la même ; rouverte si elle a changé', () => {
    const o = op({ prixDzd: 0 });
    const cs1 = controlerPeriode({ today: TODAY, operations: [o], historiqueParClient: { cli_a: histo() }, clients });
    const { creations } = planifierPublication(cs1, [], { uid: 'adm', now: NOW, today: TODAY });
    for (const statut of ['ignoree', 'resolue']) {
      const close = [{ id: creations[0].id, ...creations[0].doc, statut, resoluPar: 'adm', resoluLe: NOW }];
      assert.deepEqual(planifierPublication(cs1, close, { uid: 'adm', now: NOW, today: TODAY }).majs, []);
      const cs2 = controlerPeriode({ today: TODAY, operations: [{ ...o, prixDzd: -3 }], historiqueParClient: { cli_a: histo() }, clients });
      const p = planifierPublication(cs2, close, { uid: 'adm', now: NOW, today: TODAY });
      assert.equal(p.majs.length, 1);
      assert.equal(p.majs[0].patch.statut, 'nouvelle');
      assert.equal(p.majs[0].patch.resoluLe, null);
    }
    // active : l'état est gardé, le contenu est mis à jour
    const enCours = [{ id: creations[0].id, ...creations[0].doc, statut: 'en_cours' }];
    const cs3 = controlerPeriode({ today: TODAY, operations: [{ ...o, prixDzd: -3 }], historiqueParClient: { cli_a: histo() }, clients });
    const p = planifierPublication(cs3, enCours, { uid: 'adm', now: NOW, today: TODAY });
    assert.ok(!('statut' in p.majs[0].patch));
  });
  test('identifiant stable et valide', () => {
    const c = { code: 'doublon', operationId: 'ope_ab/12 x' };
    assert.equal(idAlerteControle(c), idAlerteControle({ ...c }));
    assert.match(idAlerteControle(c), /^ctl_[A-Za-z0-9_-]+$/);
  });
  test('statistique présentée « À vérifier » dans le titre, jamais « Incohérence »', () => {
    const cs = controlerPeriode({ today: TODAY, operations: [op({ prixDzd: 50000 })], historiqueParClient: { cli_a: histo() }, clients });
    const k = contenuAlerte(cs.find((c) => c.code === 'prix_ecart_fort'));
    assert.match(k.titre, /^À vérifier/);
    assert.equal(k.niveau, 'attention');
    assert.ok(k.titre.length <= 120);
  });
  test('aucune donnée d\'entrée n\'est modifiée (montants, paiements, dettes)', () => {
    const ops = [op({ prixDzd: 0 }), op({ prixDzd: 50000 })];
    const encs = [{ id: 'enc_1', clientId: 'cli_a', clientNom: 'A', montantDzd: 9000, date: '2026-12-15', createdAt: 1, note: '' }];
    const cl = [{ id: 'cli_a', nom: 'A', archive: false, soldeDzd: -2000 }];
    const h = { cli_a: histo() };
    const avantJson = JSON.stringify([ops, encs, cl, h]);
    const cs = controlerPeriode({ today: TODAY, operations: ops, historiqueParClient: h, clients: cl, encaissements: encs });
    planifierPublication(cs, [], { uid: 'adm', now: NOW, today: TODAY });
    assert.equal(JSON.stringify([ops, encs, cl, h]), avantJson);
    assert.ok(cs.some((c) => c.code === 'paiement_sup_dette'));
  });
});

describe('anti-fautes a posteriori (lot 28) : offre inconnue / budget par jour', () => {
  const catalogue = [{ id: 'o14', nom: 'Pack 5 jours', prixDzd: 5000, budgetUsdCents: 1400, dureeJours: 5, actif: true }];
  const o5 = (over = {}) => op({ prixDzd: 5000, budgetUsdCents: 1400, dureeJours: 5, ...over });
  const avec = (o, extra = {}) => ctrl(o, histo(6, { prixDzd: 5000, budgetUsdCents: 1400, dureeJours: 5 }), { catalogue, ...extra });
  test('saisie conforme à une offre : rien ; sans catalogue : rien', () => {
    assert.deepEqual(avec(o5()), []);
    assert.deepEqual(ctrl(o5({ budgetUsdCents: 1300 }), histo(6, { prixDzd: 5000, budgetUsdCents: 1400, dureeJours: 5 })), []);
  });
  test('13 au lieu de 14 : offre_inconnue (inhabituel), même avec peu d\'historique', () => {
    const r = avec(o5({ budgetUsdCents: 1300 }));
    assert.ok(codes(r).includes('offre_inconnue'));
    assert.equal(r.find((c) => c.code === 'offre_inconnue').niveau, 'inhabituel');
    assert.ok(codes(controlerOperation(o5({ budgetUsdCents: 1300 }), { historique: [], toutes: [], catalogue })).includes('offre_inconnue'));
  });
  test('14 $ par jour saisis (70 $) : budget_par_jour (à vérifier)', () => {
    const r = avec(o5({ budgetUsdCents: 7000 }));
    assert.ok(codes(r).includes('budget_par_jour'));
    assert.equal(codes(r).includes('offre_inconnue'), false);
    assert.equal(r.find((c) => c.code === 'budget_par_jour').niveau, 'a_verifier');
  });
  test('une note, un import ou une offre choisie à un autre prix : pas de constat en double', () => {
    assert.equal(codes(avec(o5({ budgetUsdCents: 1300, note: 'promo voulue' }))).includes('offre_inconnue'), false);
    assert.equal(codes(avec(o5({ budgetUsdCents: 1300, source: 'import' }))).includes('offre_inconnue'), false);
    const mm = avec(o5({ offreId: 'o14', prixDzd: 4000 }), { offres: new Map([['o14', catalogue[0]]]) });
    assert.ok(codes(mm).includes('montant_offre'));
    assert.equal(codes(mm).includes('offre_inconnue'), false);
  });
  test('clé stable : code + opération, publié comme alerte sans doublon', () => {
    const o = o5({ budgetUsdCents: 7000 });
    const c = avec(o).find((x) => x.code === 'budget_par_jour');
    assert.equal(idAlerteControle(c), `ctl_budget_par_jour_${o.id}`);
  });
  test('controlerPeriode transmet le catalogue (tableau d\'offres)', () => {
    const o = o5({ budgetUsdCents: 1300, date: '2026-12-15' });
    const r = controlerPeriode({ today: TODAY, operations: [o], historiqueParClient: {}, clients: [{ id: 'cli_a' }], offres: catalogue, encaissements: [] });
    assert.ok(codes(r).includes('offre_inconnue'));
  });
});
