import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  TRANSITIONS, peutPasser, nouvelleOperation, transitionOperation, effetDette, campagne,
  avertissementsOperation, campagnesARenouveler, delaiLancementMinutes, estTracable, indicateurs, performanceMembres,
} from '../../src/core/operations.js';
import { msDe } from '../../src/core/dates.js';
import { ErreurMetier } from '../../src/core/erreurs.js';
import { STATUTS } from '../../src/core/constants.js';

const NOW = msDe('2026-12-17', '10:00');
const MIN = 60_000;
const ctx = { uid: 'uidA', now: NOW, today: '2026-12-17' };

function saisie(extra = {}) {
  return {
    clientId: 'cli_1', clientNom: 'Sami', offreId: 'off_1', libelle: 'Pack 7 jours', plateforme: 'meta',
    comptePubId: 'pub_1', prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 255, dureeJours: 7,
    executePar: 'douaa', lanceMaintenant: false, ...extra,
  };
}

function erreur(code) {
  return (e) => e instanceof ErreurMetier && e.code === code;
}

function op(extra = {}) {
  return { id: 'ope_1', ...nouvelleOperation(saisie(), ctx), ...extra };
}

describe('TRANSITIONS / peutPasser', () => {
  const autorisees = new Set(['en_attente>lance', 'en_attente>probleme', 'lance>verifie', 'lance>probleme',
    'verifie>termine', 'verifie>probleme', 'probleme>en_attente', 'probleme>lance']);
  for (const de of STATUTS) {
    for (const vers of STATUTS) {
      const attendu = autorisees.has(`${de}>${vers}`);
      test(`${de} → ${vers} : ${attendu}`, () => assert.equal(peutPasser(de, vers), attendu));
    }
  }
  test('termine : aucune sortie', () => assert.deepEqual([...TRANSITIONS.termine], []));
  test('statuts inconnus', () => {
    assert.equal(peutPasser('inconnu', 'lance'), false);
    assert.equal(peutPasser('en_attente', 'inconnu'), false);
    assert.equal(peutPasser(undefined, 'lance'), false);
    assert.equal(peutPasser('toString', 'lance'), false);
    assert.equal(peutPasser('__proto__', 'lance'), false);
  });
  test('TRANSITIONS est figé', () => {
    assert.throws(() => { 'use strict'; TRANSITIONS.termine = ['lance']; });
  });
});

describe('nouvelleOperation', () => {
  test('en attente : document complet, champs null par défaut', () => {
    const d = nouvelleOperation(saisie(), ctx);
    assert.deepEqual(d, {
      clientId: 'cli_1', clientNom: 'Sami', offreId: 'off_1', libelle: 'Pack 7 jours', plateforme: 'meta',
      comptePubId: 'pub_1', prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 255, dureeJours: 7,
      date: '2026-12-17', commandeLe: NOW, statut: 'en_attente', executePar: 'douaa', enregistrePar: 'uidA',
      dateExecution: null, jourExecution: null, verifiePar: null, verifieParUid: null, verifieLe: null,
      erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
      createdAt: NOW, createdBy: 'uidA', updatedAt: NOW, updatedBy: 'uidA',
    });
    for (const v of Object.values(d)) assert.notEqual(v, undefined);
  });
  test('lancé maintenant : statut lance, jourExecution à Alger', () => {
    const exec = Date.UTC(2026, 11, 16, 23, 30); // 00:30 à Alger le 17
    const d = nouvelleOperation(saisie({ lanceMaintenant: true, dateExecution: exec }), { ...ctx, now: exec + MIN });
    assert.equal(d.statut, 'lance');
    assert.equal(d.dateExecution, exec);
    assert.equal(d.jourExecution, '2026-12-17');
  });
  test('dateExecution ignorée si non lancé', () => {
    const d = nouvelleOperation(saisie({ dateExecution: NOW }), ctx);
    assert.equal(d.dateExecution, null);
    assert.equal(d.jourExecution, null);
  });
  test('commandeLe saisi conservé ; note conservée', () => {
    const d = nouvelleOperation(saisie({ commandeLe: NOW - 3600_000, note: 'urgent' }), ctx);
    assert.equal(d.commandeLe, NOW - 3600_000);
    assert.equal(d.note, 'urgent');
  });
  test('offre personnalisée et organique : null', () => {
    const d = nouvelleOperation(saisie({ offreId: undefined, comptePubId: null }), ctx);
    assert.equal(d.offreId, null);
    assert.equal(d.comptePubId, null);
  });
  test('enregistrePar = createdBy = updatedBy = uid (automatique, la saisie ne peut pas le forcer)', () => {
    const d = nouvelleOperation(saisie({ enregistrePar: 'pirate', createdBy: 'x' }), ctx);
    assert.equal(d.enregistrePar, 'uidA');
    assert.equal(d.createdBy, 'uidA');
    assert.equal(d.updatedBy, 'uidA');
  });
  test('la saisie ne peut pas forcer statut, vérification ni source', () => {
    const d = nouvelleOperation(saisie({ statut: 'termine', verifiePar: 'ryma', source: 'import', stockUsd: false, nbErreurs: 5 }), ctx);
    assert.equal(d.statut, 'en_attente');
    assert.equal(d.verifiePar, null);
    assert.equal(d.source, 'app');
    assert.equal(d.stockUsd, true);
    assert.equal(d.nbErreurs, 0);
  });
  for (const v of [undefined, null, '']) {
    test(`executePar ${JSON.stringify(v)} → executant_requis (aucune valeur par défaut)`, () => {
      assert.throws(() => nouvelleOperation(saisie({ executePar: v }), ctx), erreur('executant_requis'));
    });
  }
  test('executePar absent de la saisie → executant_requis', () => {
    const s = saisie(); delete s.executePar;
    assert.throws(() => nouvelleOperation(s, ctx), erreur('executant_requis'));
  });
  for (const v of ['inconnu', 'Douaa', 'hichem', 'admin', 42]) {
    test(`executePar ${JSON.stringify(v)} hors liste → valeur_inconnue`, () => {
      assert.throws(() => nouvelleOperation(saisie({ executePar: v }), ctx), erreur('valeur_inconnue'));
    });
  }
  test('les 5 exécutants sont acceptés', () => {
    for (const m of ['douaa', 'ryma', 'wissem', 'ali', 'dirigeant']) {
      assert.equal(nouvelleOperation(saisie({ executePar: m }), ctx).executePar, m);
    }
  });
  test('saisie nulle → executant_requis', () => {
    assert.throws(() => nouvelleOperation(null, ctx), erreur('executant_requis'));
  });
  test('lancé sans dateExecution → date_execution_requise', () => {
    assert.throws(() => nouvelleOperation(saisie({ lanceMaintenant: true }), ctx), erreur('date_execution_requise'));
    assert.throws(() => nouvelleOperation(saisie({ lanceMaintenant: true, dateExecution: 12.5 }), ctx), erreur('date_execution_requise'));
    assert.throws(() => nouvelleOperation(saisie({ lanceMaintenant: true, dateExecution: '2026-12-17' }), ctx), erreur('date_execution_requise'));
  });
  test('dateExecution > now + 5 min → date_future ; = now + 5 min accepté', () => {
    assert.throws(() => nouvelleOperation(saisie({ lanceMaintenant: true, dateExecution: NOW + 5 * MIN + 1 }), ctx), erreur('date_future'));
    assert.equal(nouvelleOperation(saisie({ lanceMaintenant: true, dateExecution: NOW + 5 * MIN }), ctx).statut, 'lance');
  });
  test('dateExecution dans le passé acceptée (saisie a posteriori)', () => {
    const d = nouvelleOperation(saisie({ lanceMaintenant: true, dateExecution: msDe('2026-12-15', '18:00') }), ctx);
    assert.equal(d.jourExecution, '2026-12-15');
  });
  test('uid absent → requis ; now invalide → requis ; today invalide → date_invalide', () => {
    assert.throws(() => nouvelleOperation(saisie(), { ...ctx, uid: '' }), erreur('requis'));
    assert.throws(() => nouvelleOperation(saisie(), { ...ctx, uid: undefined }), erreur('requis'));
    assert.throws(() => nouvelleOperation(saisie(), { ...ctx, now: undefined }), erreur('requis'));
    assert.throws(() => nouvelleOperation(saisie(), { ...ctx, today: '2026-02-30' }), erreur('date_invalide'));
  });
  test('ne modifie pas la saisie', () => {
    const s = saisie({ lanceMaintenant: true, dateExecution: NOW });
    const copie = structuredClone(s);
    nouvelleOperation(s, ctx);
    assert.deepEqual(s, copie);
  });
});

describe('transitionOperation', () => {
  const p = { uid: 'uidB', now: NOW + 60 * MIN };

  test('en_attente → lance : dateExecution, jourExecution, métadonnées', () => {
    const exec = msDe('2026-12-17', '10:30');
    const patch = transitionOperation(op(), 'lance', { ...p, dateExecution: exec });
    assert.deepEqual(patch, { statut: 'lance', updatedAt: p.now, updatedBy: 'uidB', dateExecution: exec, jourExecution: '2026-12-17' });
  });
  test('→ lance sans date → date_execution_requise', () => {
    assert.throws(() => transitionOperation(op(), 'lance', p), erreur('date_execution_requise'));
    assert.throws(() => transitionOperation(op(), 'lance', { ...p, dateExecution: null }), erreur('date_execution_requise'));
  });
  test('→ lance dans le futur (> 5 min) → date_future', () => {
    assert.throws(() => transitionOperation(op(), 'lance', { ...p, dateExecution: p.now + 6 * MIN }), erreur('date_future'));
    assert.equal(transitionOperation(op(), 'lance', { ...p, dateExecution: p.now + 5 * MIN }).statut, 'lance');
  });
  test('→ lance : jour d\'Alger (23h30 UTC = lendemain)', () => {
    const exec = Date.UTC(2026, 11, 16, 23, 30);
    assert.equal(transitionOperation(op(), 'lance', { uid: 'u', now: exec, dateExecution: exec }).jourExecution, '2026-12-17');
  });

  const lancee = () => op({ statut: 'lance', dateExecution: NOW, jourExecution: '2026-12-17' });

  test('lance → verifie par un autre membre', () => {
    const patch = transitionOperation(lancee(), 'verifie', { ...p, verifiePar: 'ryma', membreConnecte: 'ryma' });
    assert.deepEqual(patch, { statut: 'verifie', updatedAt: p.now, updatedBy: 'uidB', verifiePar: 'ryma', verifieParUid: 'uidB', verifieLe: p.now });
  });
  test('vérificateur = exécutant → verificateur_identique', () => {
    assert.throws(() => transitionOperation(lancee(), 'verifie', { ...p, verifiePar: 'douaa' }), erreur('verificateur_identique'));
    assert.throws(() => transitionOperation(lancee(), 'verifie', { ...p, verifiePar: 'douaa', membreConnecte: 'douaa' }), erreur('verificateur_identique'));
  });
  test('vérificateur absent → verificateur_requis', () => {
    assert.throws(() => transitionOperation(lancee(), 'verifie', p), erreur('verificateur_requis'));
    assert.throws(() => transitionOperation(lancee(), 'verifie', { ...p, verifiePar: '' }), erreur('verificateur_requis'));
    assert.throws(() => transitionOperation(lancee(), 'verifie', { ...p, verifiePar: null }), erreur('verificateur_requis'));
  });
  test('vérificateur hors liste → valeur_inconnue', () => {
    assert.throws(() => transitionOperation(lancee(), 'verifie', { ...p, verifiePar: 'hichem' }), erreur('valeur_inconnue'));
  });
  test('vérification au nom d\'un autre membre que le compte connecté → refuse', () => {
    assert.throws(() => transitionOperation(lancee(), 'verifie', { ...p, verifiePar: 'ryma', membreConnecte: 'wissem' }), erreur('refuse'));
  });
  test('compte partagé (membreConnecte null) : vérifie au nom de n\'importe quel autre membre', () => {
    assert.equal(transitionOperation(lancee(), 'verifie', { ...p, verifiePar: 'wissem', membreConnecte: null }).verifiePar, 'wissem');
    assert.equal(transitionOperation(lancee(), 'verifie', { ...p, verifiePar: 'dirigeant' }).verifiePar, 'dirigeant');
  });

  const verifiee = () => ({ ...lancee(), statut: 'verifie', verifiePar: 'ryma', verifieParUid: 'uidR', verifieLe: NOW });

  test('verifie → termine pose termineLe', () => {
    assert.deepEqual(transitionOperation(verifiee(), 'termine', p), { statut: 'termine', updatedAt: p.now, updatedBy: 'uidB', termineLe: p.now });
  });
  test('verifie → termine sans vérificateur (donnée incohérente) → verificateur_requis', () => {
    assert.throws(() => transitionOperation({ ...verifiee(), verifiePar: null }, 'termine', p), erreur('verificateur_requis'));
  });

  for (const statut of ['en_attente', 'lance', 'verifie']) {
    test(`${statut} → probleme : motif, erreur, nbErreurs + 1`, () => {
      const o = { ...verifiee(), statut, nbErreurs: 2 };
      const patch = transitionOperation(o, 'probleme', { ...p, motif: '  Mauvais visuel  ' });
      assert.deepEqual(patch, { statut: 'probleme', updatedAt: p.now, updatedBy: 'uidB',
        erreur: { motif: 'Mauvais visuel', le: p.now, parUid: 'uidB' }, nbErreurs: 3 });
    });
  }
  test('→ probleme sans motif / motif vide / trop long → motif_requis', () => {
    assert.throws(() => transitionOperation(lancee(), 'probleme', p), erreur('motif_requis'));
    assert.throws(() => transitionOperation(lancee(), 'probleme', { ...p, motif: '   ' }), erreur('motif_requis'));
    assert.throws(() => transitionOperation(lancee(), 'probleme', { ...p, motif: 'x'.repeat(201) }), erreur('motif_requis'));
    assert.throws(() => transitionOperation(lancee(), 'probleme', { ...p, motif: 12 }), erreur('motif_requis'));
    assert.equal(transitionOperation(lancee(), 'probleme', { ...p, motif: 'x'.repeat(200) }).erreur.motif.length, 200);
  });
  test('nbErreurs absent ou invalide compte pour 0', () => {
    assert.equal(transitionOperation({ ...lancee(), nbErreurs: undefined }, 'probleme', { ...p, motif: 'm' }).nbErreurs, 1);
    assert.equal(transitionOperation({ ...lancee(), nbErreurs: 1.5 }, 'probleme', { ...p, motif: 'm' }).nbErreurs, 1);
  });

  const enProbleme = () => ({ ...verifiee(), statut: 'probleme', nbErreurs: 1, erreur: { motif: 'm', le: NOW, parUid: 'u' } });

  test('probleme → en_attente : efface exécution et vérification, garde l\'historique', () => {
    const patch = transitionOperation(enProbleme(), 'en_attente', p);
    assert.deepEqual(patch, { statut: 'en_attente', updatedAt: p.now, updatedBy: 'uidB', dateExecution: null,
      jourExecution: null, verifiePar: null, verifieParUid: null, verifieLe: null });
    assert.equal('erreur' in patch, false);
    assert.equal('nbErreurs' in patch, false);
  });
  test('probleme → lance : nouvelle date, vérification remise à zéro', () => {
    const exec = msDe('2026-12-17', '10:45');
    const patch = transitionOperation(enProbleme(), 'lance', { ...p, dateExecution: exec });
    assert.deepEqual(patch, { statut: 'lance', updatedAt: p.now, updatedBy: 'uidB', dateExecution: exec,
      jourExecution: '2026-12-17', verifiePar: null, verifieParUid: null, verifieLe: null });
  });
  test('probleme → lance sans date → date_execution_requise', () => {
    assert.throws(() => transitionOperation(enProbleme(), 'lance', p), erreur('date_execution_requise'));
  });

  const interdites = [
    ['en_attente', 'verifie'], ['en_attente', 'termine'], ['en_attente', 'en_attente'],
    ['lance', 'termine'], ['lance', 'en_attente'], ['lance', 'lance'],
    ['verifie', 'lance'], ['verifie', 'en_attente'], ['verifie', 'verifie'],
    ['probleme', 'verifie'], ['probleme', 'termine'], ['probleme', 'probleme'],
    ['termine', 'en_attente'], ['termine', 'lance'], ['termine', 'verifie'], ['termine', 'probleme'], ['termine', 'termine'],
  ];
  for (const [de, vers] of interdites) {
    test(`${de} → ${vers} interdit → transition_interdite`, () => {
      const params = { ...p, dateExecution: NOW, verifiePar: 'ryma', motif: 'm' };
      assert.throws(() => transitionOperation({ ...verifiee(), statut: de }, vers, params), (e) =>
        e instanceof ErreurMetier && e.code === 'transition_interdite' && e.details.de === de && e.details.vers === vers);
    });
  }
  test('statut cible inconnu → transition_interdite', () => {
    assert.throws(() => transitionOperation(op(), 'annule', p), erreur('transition_interdite'));
  });
  test('ne modifie pas l\'opération', () => {
    const o = lancee();
    const copie = structuredClone(o);
    transitionOperation(o, 'probleme', { ...p, motif: 'm' });
    assert.deepEqual(o, copie);
  });
});

describe('effetDette', () => {
  const o = (statut) => ({ statut, prixDzd: 30000 });
  test('entrée en probleme : −prix', () => assert.equal(effetDette(o('lance'), { statut: 'probleme' }), -30000));
  test('sortie de probleme : +prix', () => {
    assert.equal(effetDette(o('probleme'), { statut: 'en_attente' }), 30000);
    assert.equal(effetDette(o('probleme'), { statut: 'lance' }), 30000);
  });
  test('autres transitions : 0', () => {
    assert.equal(effetDette(o('en_attente'), { statut: 'lance' }), 0);
    assert.equal(effetDette(o('lance'), { statut: 'verifie' }), 0);
    assert.equal(effetDette(o('verifie'), { statut: 'termine' }), 0);
    assert.equal(effetDette(o('probleme'), { updatedAt: 1 }), 0);
    assert.equal(effetDette(o('probleme'), { statut: 'probleme' }), 0);
  });
  test('prix invalide compte pour 0', () => {
    assert.equal(effetDette({ statut: 'lance', prixDzd: 12.5 }, { statut: 'probleme' }), 0);
    assert.equal(effetDette({ statut: 'lance', prixDzd: 0 }, { statut: 'probleme' }), 0);
  });
  test('cohérence avec transitionOperation', () => {
    const base = op({ statut: 'lance', dateExecution: NOW, jourExecution: '2026-12-17' });
    const patch = transitionOperation(base, 'probleme', { uid: 'u', now: NOW, motif: 'm' });
    assert.equal(effetDette(base, patch), -30000);
  });
});

describe('campagne (décision D3 : dernierJour = début + durée − 1)', () => {
  const o = { jourExecution: '2026-12-10', dureeJours: 7 };
  test('exemple du contrat', () => {
    assert.deepEqual(campagne(o, '2026-12-16'), { debut: '2026-12-10', dernierJour: '2026-12-16', etat: 'en_cours', joursRestants: 0 });
    assert.deepEqual(campagne(o, '2026-12-17'), { debut: '2026-12-10', dernierJour: '2026-12-16', etat: 'finie', joursRestants: 0 });
  });
  test('J−1, premier jour, avant le début', () => {
    assert.equal(campagne(o, '2026-12-15').joursRestants, 1);
    assert.deepEqual(campagne(o, '2026-12-10'), { debut: '2026-12-10', dernierJour: '2026-12-16', etat: 'en_cours', joursRestants: 6 });
    assert.deepEqual(campagne(o, '2026-12-09'), { debut: '2026-12-10', dernierJour: '2026-12-16', etat: 'a_venir', joursRestants: 7 });
  });
  test('durée 1 jour : se termine le jour même', () => {
    assert.deepEqual(campagne({ jourExecution: '2026-12-17', dureeJours: 1 }, '2026-12-17'),
      { debut: '2026-12-17', dernierJour: '2026-12-17', etat: 'en_cours', joursRestants: 0 });
  });
  test('fin de mois, février, fin d\'année', () => {
    assert.equal(campagne({ jourExecution: '2027-02-25', dureeJours: 7 }, '2027-02-25').dernierJour, '2027-03-03');
    assert.equal(campagne({ jourExecution: '2028-02-25', dureeJours: 7 }, '2028-02-25').dernierJour, '2028-03-02');
    assert.equal(campagne({ jourExecution: '2026-12-28', dureeJours: 7 }, '2026-12-28').dernierJour, '2027-01-03');
    assert.equal(campagne({ jourExecution: '2026-01-31', dureeJours: 30 }, '2026-01-31').dernierJour, '2026-03-01');
  });
  test('sans jourExecution → null', () => {
    assert.equal(campagne({ jourExecution: null, dureeJours: 7 }, '2026-12-17'), null);
    assert.equal(campagne({ dureeJours: 7 }, '2026-12-17'), null);
    assert.equal(campagne(null, '2026-12-17'), null);
  });
  test('durée invalide ou ≤ 0 : traitée comme 1 jour', () => {
    assert.equal(campagne({ jourExecution: '2026-12-10', dureeJours: 0 }, '2026-12-10').dernierJour, '2026-12-10');
    assert.equal(campagne({ jourExecution: '2026-12-10', dureeJours: null }, '2026-12-10').dernierJour, '2026-12-10');
  });
});

describe('avertissementsOperation', () => {
  const reglages = { doublonMinutes: 15, margeMinDzdParUsd: 40 };
  const existante = (extra = {}) => ({ id: 'ope_x', clientId: 'cli_1', prixDzd: 30000, offreId: 'off_1', libelle: 'Pack 7 jours', createdAt: NOW - 10 * MIN, ...extra });
  const s = (extra = {}) => saisie({ tauxAchat: 255, ...extra });
  const codes = (r) => r.map((a) => a.code);

  test('rien à signaler', () => {
    assert.deepEqual(avertissementsOperation(s(), { operations: [], client: { soldeDzd: 0, creditMaxDzd: null }, reglages, now: NOW }), []);
  });
  test('doublon dans la fenêtre (10 min)', () => {
    const r = avertissementsOperation(s(), { operations: [existante()], reglages, now: NOW });
    assert.deepEqual(r, [{ code: 'doublon', vars: { operationId: 'ope_x', minutes: 10, n: 1 } }]);
  });
  test('doublon à la limite exacte (15 min) : signalé ; 15 min + 1 ms : non', () => {
    assert.deepEqual(codes(avertissementsOperation(s(), { operations: [existante({ createdAt: NOW - 15 * MIN })], reglages, now: NOW })), ['doublon']);
    assert.deepEqual(codes(avertissementsOperation(s(), { operations: [existante({ createdAt: NOW - 15 * MIN - 1 })], reglages, now: NOW })), []);
  });
  test('hors fenêtre (16 min) : pas de doublon', () => {
    assert.deepEqual(avertissementsOperation(s(), { operations: [existante({ createdAt: NOW - 16 * MIN })], reglages, now: NOW }), []);
  });
  test('fenêtre réglable', () => {
    const ops = [existante({ createdAt: NOW - 20 * MIN })];
    assert.deepEqual(codes(avertissementsOperation(s(), { operations: ops, reglages: { doublonMinutes: 30 }, now: NOW })), ['doublon']);
    assert.deepEqual(codes(avertissementsOperation(s(), { operations: ops, reglages: null, now: NOW })), []); // défaut 15
  });
  test('autre client, autre prix, autre offre : pas de doublon', () => {
    for (const ex of [{ clientId: 'cli_2' }, { prixDzd: 30001 }, { offreId: 'off_2' }, { offreId: null }]) {
      assert.deepEqual(avertissementsOperation(s(), { operations: [existante(ex)], reglages, now: NOW }), [], JSON.stringify(ex));
    }
  });
  test('offre personnalisée : même libellé normalisé = doublon', () => {
    const r = avertissementsOperation(s({ offreId: null, libelle: '  Boost  ÉTÉ ' }),
      { operations: [existante({ offreId: null, libelle: 'boost ete' })], reglages, now: NOW });
    assert.deepEqual(codes(r), ['doublon']);
    const r2 = avertissementsOperation(s({ offreId: null, libelle: 'Boost hiver' }),
      { operations: [existante({ offreId: null, libelle: 'boost ete' })], reglages, now: NOW });
    assert.deepEqual(r2, []);
  });
  test('plusieurs doublons : le plus récent, n = 2', () => {
    const r = avertissementsOperation(s(), { operations: [existante({ id: 'a', createdAt: NOW - 12 * MIN }), existante({ id: 'b', createdAt: NOW - 2 * MIN })], reglages, now: NOW });
    assert.deepEqual(r[0], { code: 'doublon', vars: { operationId: 'b', minutes: 2, n: 2 } });
  });
  test('createdAt absent : ignoré', () => {
    assert.deepEqual(avertissementsOperation(s(), { operations: [existante({ createdAt: null })], reglages, now: NOW }), []);
  });
  test('marge faible (29 000 / 100 $ à 260 = 30) et marge limite (40) ', () => {
    const r = avertissementsOperation(s({ prixDzd: 29000, tauxAchat: 260 }), { operations: [], reglages, now: NOW });
    assert.deepEqual(r, [{ code: 'marge_faible', vars: { margeParDollar: 30, min: 40 } }]);
    assert.deepEqual(avertissementsOperation(s({ prixDzd: 30000, tauxAchat: 260 }), { operations: [], reglages, now: NOW }), []);
  });
  test('vente à perte : marge faible + vente à perte', () => {
    const r = avertissementsOperation(s({ prixDzd: 25000, tauxAchat: 255 }), { operations: [], reglages, now: NOW });
    assert.deepEqual(r, [
      { code: 'marge_faible', vars: { margeParDollar: -5, min: 40 } },
      { code: 'vente_a_perte', vars: { prixDzd: 25000, coutDzd: 25500 } },
    ]);
  });
  test('prix 0 avec budget : vente à perte (marge non calculable)', () => {
    assert.deepEqual(codes(avertissementsOperation(s({ prixDzd: 0 }), { operations: [], reglages, now: NOW })), ['vente_a_perte']);
  });
  test('budget 0 : ni marge ni perte', () => {
    assert.deepEqual(avertissementsOperation(s({ budgetUsdCents: 0, prixDzd: 5000 }), { operations: [], reglages, now: NOW }), []);
  });
  test('taux invalide : pas d\'exception', () => {
    assert.deepEqual(avertissementsOperation(s({ tauxAchat: 0 }), { operations: [], reglages, now: NOW }), []);
  });
  test('plafond dépassé, paiement immédiat déduit', () => {
    const client = { soldeDzd: 50000, creditMaxDzd: 70000 };
    assert.deepEqual(avertissementsOperation(s(), { operations: [], client, reglages, now: NOW }),
      [{ code: 'plafond_depasse', vars: { soldeApresDzd: 80000, creditMaxDzd: 70000 } }]);
    assert.deepEqual(avertissementsOperation(s({ paiement: { caisse: 'liquide', montantDzd: 10000 } }), { operations: [], client, reglages, now: NOW }), []);
    assert.deepEqual(avertissementsOperation(s(), { operations: [], client: { soldeDzd: 40000, creditMaxDzd: 70000 }, reglages, now: NOW }), []); // = plafond
  });
  test('plafond 0 ou null : aucun plafond ; avance du client absorbe', () => {
    assert.deepEqual(avertissementsOperation(s(), { operations: [], client: { soldeDzd: 900000, creditMaxDzd: 0 }, reglages, now: NOW }), []);
    assert.deepEqual(avertissementsOperation(s(), { operations: [], client: { soldeDzd: 900000, creditMaxDzd: null }, reglages, now: NOW }), []);
    assert.deepEqual(avertissementsOperation(s(), { operations: [], client: { soldeDzd: -10000, creditMaxDzd: 20000 }, reglages, now: NOW }), []);
  });
  test('ordre : doublon, marge_faible, vente_a_perte, plafond_depasse', () => {
    const r = avertissementsOperation(s({ prixDzd: 20000 }), {
      operations: [existante({ prixDzd: 20000 })], client: { soldeDzd: 0, creditMaxDzd: 1000 }, reglages, now: NOW });
    assert.deepEqual(codes(r), ['doublon', 'marge_faible', 'vente_a_perte', 'plafond_depasse']);
  });
});

describe('delaiLancementMinutes', () => {
  test('commande → exécution', () => {
    assert.equal(delaiLancementMinutes({ commandeLe: NOW, dateExecution: NOW + 25 * MIN }), 25);
    assert.equal(delaiLancementMinutes({ commandeLe: NOW, dateExecution: NOW + 90_000 }), 2); // 1,5 → 2
  });
  test('exécution avant la commande : 0', () => {
    assert.equal(delaiLancementMinutes({ commandeLe: NOW, dateExecution: NOW - 10 * MIN }), 0);
  });
  test('sans dateExecution : null', () => {
    assert.equal(delaiLancementMinutes({ commandeLe: NOW, dateExecution: null }), null);
    assert.equal(delaiLancementMinutes(null), null);
  });
  test('commandeLe absent : createdAt ; les deux absents : null', () => {
    assert.equal(delaiLancementMinutes({ createdAt: NOW, dateExecution: NOW + 3 * MIN }), 3);
    assert.equal(delaiLancementMinutes({ dateExecution: NOW }), null);
  });
});

function complete(extra = {}) {
  return {
    id: 'o', executePar: 'douaa', enregistrePar: 'uidA', dateExecution: NOW, jourExecution: '2026-12-17',
    verifiePar: 'ryma', verifieLe: NOW + MIN, nbErreurs: 0, erreur: null, statut: 'verifie', source: 'app',
    commandeLe: NOW - 10 * MIN, ...extra,
  };
}

describe('estTracable', () => {
  test('complète', () => assert.equal(estTracable(complete()), true));
  test('avec erreur motivée', () => assert.equal(estTracable(complete({ nbErreurs: 1, erreur: { motif: 'x', le: NOW, parUid: 'u' } })), true));
  const manques = {
    'exécutant inconnu': { executePar: 'inconnu' },
    'sans enregistrePar': { enregistrePar: '' },
    'sans dateExecution': { dateExecution: null },
    'sans vérificateur': { verifiePar: null },
    'vérificateur = exécutant': { verifiePar: 'douaa' },
    'vérificateur hors liste': { verifiePar: 'hichem' },
    'sans verifieLe': { verifieLe: null },
    'erreur sans motif': { nbErreurs: 1, erreur: null },
    'erreur motif vide': { nbErreurs: 2, erreur: { motif: '  ' } },
  };
  for (const [nom, ex] of Object.entries(manques)) {
    test(`non traçable : ${nom}`, () => assert.equal(estTracable(complete(ex)), false));
  }
  test('null', () => assert.equal(estTracable(null), false));
});

describe('indicateurs', () => {
  // Exemple du contrat : 4 opérations de Douaa le 17, délais 10/20/30/100, 1 erreur, 3 vérifiées par Ryma.
  const exemple = [
    complete({ id: 'a', commandeLe: NOW - 10 * MIN }),
    complete({ id: 'b', commandeLe: NOW - 20 * MIN, nbErreurs: 1, erreur: { motif: 'm' } }),
    complete({ id: 'c', commandeLe: NOW - 30 * MIN }),
    complete({ id: 'd', commandeLe: NOW - 100 * MIN, verifiePar: null, verifieLe: null, statut: 'lance' }),
  ];
  test('exemple du contrat', () => {
    const r = indicateurs({ operations: exemple, reclamations: [], services: [] }, { du: '2026-12-17', au: '2026-12-17' });
    assert.equal(r.executes, 4);
    assert.equal(r.enErreur, 1);
    assert.equal(r.tauxErreurPct, 25);
    assert.deepEqual(r.delai, { n: 4, moyenneMin: 40, medianeMin: 25 });
    assert.equal(r.verifiees, 3);
    assert.equal(r.verifieesPct, 75);
    assert.equal(r.tracables, 3);
    assert.equal(r.tracablesPct, 75);
  });
  test('jour sans données : zéros et null', () => {
    assert.deepEqual(indicateurs({ operations: [], reclamations: [], services: [] }, { du: '2026-12-17', au: '2026-12-17' }), {
      executes: 0, enErreur: 0, tauxErreurPct: null, delai: { n: 0, moyenneMin: null, medianeMin: null },
      verifiees: 0, verifieesPct: null, enAttenteFinService: { rapports: 0, total: 0, dernier: null },
      tracables: 0, tracablesPct: null, reclamations: { total: 0, ouvertes: 0 },
    });
    assert.equal(indicateurs({}, {}).executes, 0);
  });
  test('période : bornes incluses ; hors période exclu ; en attente (sans jourExecution) exclu', () => {
    const ops = [
      complete({ id: '1', jourExecution: '2026-12-01' }), complete({ id: '2', jourExecution: '2026-12-31' }),
      complete({ id: '3', jourExecution: '2026-11-30' }), complete({ id: '4', jourExecution: '2027-01-01' }),
      complete({ id: '5', jourExecution: null, dateExecution: null, statut: 'en_attente' }),
    ];
    assert.equal(indicateurs({ operations: ops }, { du: '2026-12-01', au: '2026-12-31' }).executes, 2);
  });
  test('opération lancée puis en problème : exécutée, en erreur', () => {
    const r = indicateurs({ operations: [complete({ statut: 'probleme', nbErreurs: 1, erreur: { motif: 'x' } })] }, { du: '2026-12-17', au: '2026-12-17' });
    assert.equal(r.executes, 1);
    assert.equal(r.tauxErreurPct, 100);
  });
  test('filtre executePar ; sans filtre, « inconnu » exclu', () => {
    const ops = [complete({ id: '1' }), complete({ id: '2', executePar: 'ryma', verifiePar: 'douaa' }), complete({ id: '3', executePar: 'inconnu', source: 'import' })];
    const per = { du: '2026-12-17', au: '2026-12-17' };
    assert.equal(indicateurs({ operations: ops }, per).executes, 2);
    assert.equal(indicateurs({ operations: ops }, { ...per, executePar: 'ryma' }).executes, 1);
    assert.equal(indicateurs({ operations: ops }, { ...per, executePar: 'inconnu' }).executes, 1);
    assert.equal(indicateurs({ operations: ops }, { ...per, executePar: 'wissem' }).executes, 0);
  });
  test('délai : seulement source app ; médiane impaire ; arrondi', () => {
    const ops = [
      complete({ id: '1', commandeLe: NOW - 5 * MIN }), complete({ id: '2', commandeLe: NOW - 6 * MIN }),
      complete({ id: '3', commandeLe: NOW - 10 * MIN }), complete({ id: '4', commandeLe: NOW - 999 * MIN, source: 'import' }),
    ];
    assert.deepEqual(indicateurs({ operations: ops }, { du: '2026-12-17', au: '2026-12-17' }).delai, { n: 3, moyenneMin: 7, medianeMin: 6 });
    const pair = [complete({ id: '1', commandeLe: NOW - 5 * MIN }), complete({ id: '2', commandeLe: NOW - 6 * MIN })];
    assert.deepEqual(indicateurs({ operations: pair }, { du: '2026-12-17', au: '2026-12-17' }).delai, { n: 2, moyenneMin: 6, medianeMin: 6 }); // 5,5 → 6
  });
  test('taux arrondi à 0,1 : 1/3 → 33,3', () => {
    const ops = [complete({ id: '1', nbErreurs: 1, erreur: { motif: 'x' } }), complete({ id: '2' }), complete({ id: '3' })];
    assert.equal(indicateurs({ operations: ops }, { du: '2026-12-17', au: '2026-12-17' }).tauxErreurPct, 33.3);
  });
  test('vérification par l\'exécutant lui-même non comptée', () => {
    const r = indicateurs({ operations: [complete({ verifiePar: 'douaa' })] }, { du: '2026-12-17', au: '2026-12-17' });
    assert.equal(r.verifiees, 0);
    assert.equal(r.verifieesPct, 0);
  });
  test('en attente en fin de service : total, dernier (plus grand jour puis updatedAt), filtre membre', () => {
    const services = [
      { jour: '2026-12-16', membre: 'douaa', nbEnAttenteFin: 3, updatedAt: 5 },
      { jour: '2026-12-17', membre: 'ryma', nbEnAttenteFin: 1, updatedAt: 10 },
      { jour: '2026-12-17', membre: 'douaa', nbEnAttenteFin: 2, updatedAt: 20 },
      { jour: '2026-12-18', membre: 'douaa', nbEnAttenteFin: 9, updatedAt: 1 },
    ];
    const per = { du: '2026-12-16', au: '2026-12-17' };
    assert.deepEqual(indicateurs({ services }, per).enAttenteFinService, { rapports: 3, total: 6, dernier: 2 });
    assert.deepEqual(indicateurs({ services }, { ...per, executePar: 'ryma' }).enAttenteFinService, { rapports: 1, total: 1, dernier: 1 });
  });
  test('réclamations de la période, filtre exécutant', () => {
    const reclamations = [
      { date: '2026-12-17', statut: 'ouverte', executePar: 'douaa' },
      { date: '2026-12-17', statut: 'resolue', executePar: 'ryma' },
      { date: '2026-12-10', statut: 'ouverte', executePar: 'douaa' },
    ];
    const per = { du: '2026-12-17', au: '2026-12-17' };
    assert.deepEqual(indicateurs({ reclamations }, per).reclamations, { total: 2, ouvertes: 1 });
    assert.deepEqual(indicateurs({ reclamations }, { ...per, executePar: 'douaa' }).reclamations, { total: 1, ouvertes: 1 });
  });
  test('période non bornée (null)', () => {
    assert.equal(indicateurs({ operations: exemple }, { du: null, au: null }).executes, 4);
  });
});

describe('performanceMembres', () => {
  test('une ligne par exécutant, dans l\'ordre', () => {
    const ops = [
      complete({ id: '1', statut: 'verifie' }),
      complete({ id: '2', statut: 'probleme', nbErreurs: 1, erreur: { motif: 'x' }, verifiePar: null, verifieLe: null }),
      complete({ id: '3', executePar: 'ryma', verifiePar: 'douaa', statut: 'termine' }),
      complete({ id: '4', executePar: 'wissem', verifiePar: 'ryma', jourExecution: '2026-11-30', verifieLe: msDe('2026-11-30', '12:00') }),
    ];
    const r = performanceMembres({ operations: ops, reclamations: [{ date: '2026-12-17', executePar: 'douaa' }],
      tachesPerf: [{ employeId: 'wissem', date: '2026-12-05', nombre: 4 }] }, { du: '2026-12-01', au: '2026-12-31' });
    assert.deepEqual(r.map((x) => x.membre), ['douaa', 'ryma', 'wissem', 'ali', 'dirigeant']);
    assert.deepEqual(r[0], { membre: 'douaa', executes: 2, erreurs: 1, tauxErreurPct: 50, verificationsFaites: 1, taches: 1, reclamations: 1 });
    assert.deepEqual(r[1], { membre: 'ryma', executes: 1, erreurs: 0, tauxErreurPct: 0, verificationsFaites: 1, taches: 1, reclamations: 0 });
    assert.deepEqual(r[2], { membre: 'wissem', executes: 0, erreurs: 0, tauxErreurPct: null, verificationsFaites: 0, taches: 4, reclamations: 0 });
    assert.deepEqual(r[3], { membre: 'ali', executes: 0, erreurs: 0, tauxErreurPct: null, verificationsFaites: 0, taches: 0, reclamations: 0 });
    assert.deepEqual(r[4], { membre: 'dirigeant', executes: 0, erreurs: 0, tauxErreurPct: null, verificationsFaites: 0, taches: 0, reclamations: 0 });
  });
  test('vérifications datées par verifieLe (jour d\'Alger)', () => {
    const ops = [complete({ verifieLe: Date.UTC(2026, 11, 31, 23, 30) })]; // 1er janvier à Alger
    const r = performanceMembres({ operations: ops }, { du: '2026-12-01', au: '2026-12-31' });
    assert.equal(r[1].verificationsFaites, 0);
  });
  test('aucune donnée', () => {
    const r = performanceMembres({}, { du: '2026-12-01', au: '2026-12-31' });
    assert.equal(r.length, 5);
    assert.ok(r.every((x) => x.executes === 0 && x.tauxErreurPct === null));
  });
});

// ---------------------------------------------------------------------------
// Campagnes à renouveler
// ---------------------------------------------------------------------------
describe('campagnesARenouveler', () => {
  const T = '2026-12-17';
  const op = (id, extra = {}) => ({ id, clientId: 'c1', clientNom: 'Sami', offreId: 'off_1', libelle: 'Pack 7 jours', statut: 'lance',
    dureeJours: 7, date: '2026-12-01', jourExecution: '2026-12-01', commandeLe: 1, createdAt: 1, ...extra });
  const ids = (l) => l.map((x) => x.operation.id);

  test('fin dans ≤ 2 jours : oui ; dans 3 jours : non', () => {
    // jourExecution 12-11 + 7 j → dernier jour 12-17 (aujourd'hui, 0 j restant)
    assert.deepEqual(ids(campagnesARenouveler([op('a', { jourExecution: '2026-12-11' })], T)), ['a']);
    assert.deepEqual(ids(campagnesARenouveler([op('b', { jourExecution: '2026-12-13' })], T)), ['b']); // dernier jour 12-19 : 2 j
    assert.deepEqual(campagnesARenouveler([op('c', { jourExecution: '2026-12-14' })], T), []);          // dernier jour 12-20 : 3 j
  });

  test('finie récemment (≤ 7 jours) : oui ; plus ancienne : non', () => {
    const r = campagnesARenouveler([op('f', { jourExecution: '2026-12-05' })], T); // dernier jour 12-11 : finie depuis 6 j
    assert.deepEqual([r[0].etat, r[0].joursDepuisFin, r[0].dernierJour], ['finie', 6, '2026-12-11']);
    assert.deepEqual(campagnesARenouveler([op('g', { jourExecution: '2026-12-01' })], T), []);       // dernier jour 12-07 : 10 j
    assert.deepEqual(campagnesARenouveler([op('g', { jourExecution: '2026-12-01' })], T, { joursApres: 10 }).length, 1);
    assert.equal(campagnesARenouveler([op('a', { jourExecution: '2026-12-11' })], T)[0].etat, 'bientot');
  });

  test('statuts : en_attente, probleme, campagne à venir ignorés ; verifie et termine comptent', () => {
    const ancien = { jourExecution: '2026-12-08' }; // dernier jour 12-14 : finie depuis 3 j
    assert.deepEqual(campagnesARenouveler([op('a', { ...ancien, statut: 'en_attente' }), op('b', { ...ancien, statut: 'probleme' }, )], T), []);
    assert.deepEqual(ids(campagnesARenouveler([op('v', { ...ancien, statut: 'verifie' })], T)), ['v']);
    assert.deepEqual(ids(campagnesARenouveler([op('t', { ...ancien, statut: 'termine' })], T)), ['t']);
    assert.deepEqual(campagnesARenouveler([op('f', { jourExecution: '2026-12-20' })], T), []);
  });

  test('déjà renouvelée : une commande plus récente de la même offre masque l\'ancienne', () => {
    const vieille = op('vieille', { jourExecution: '2026-12-08' });
    assert.equal(campagnesARenouveler([vieille], T).length, 1);
    const nouvelle = op('nouvelle', { statut: 'en_attente', jourExecution: null, date: '2026-12-16', commandeLe: 5, createdAt: 5 });
    assert.deepEqual(campagnesARenouveler([vieille, nouvelle], T), []);
    // autre offre ou autre client : ne masque pas
    assert.equal(campagnesARenouveler([vieille, { ...nouvelle, offreId: 'off_2', libelle: 'Autre' }], T).length, 1);
    assert.equal(campagnesARenouveler([vieille, { ...nouvelle, clientId: 'c2' }], T).length, 1);
  });

  test('offre personnalisée : regroupée par libellé normalisé', () => {
    const p = (id, extra) => op(id, { offreId: null, libelle: 'Pack Perso', ...extra });
    const r = campagnesARenouveler([p('p1', { jourExecution: '2026-12-08' }), p('p2', { jourExecution: '2026-12-09', libelle: 'pack  perso' })], T);
    assert.deepEqual(ids(r), ['p2']);
  });

  test('tri par dernier jour, entrées invalides tolérées, arguments inchangés', () => {
    const l = [op('b', { jourExecution: '2026-12-12', clientId: 'c2' }), op('a', { jourExecution: '2026-12-09', clientId: 'c3' }), null, {}, op('z', { clientId: '' })];
    const copie = JSON.stringify(l);
    assert.deepEqual(ids(campagnesARenouveler(l, T)), ['a', 'b']);
    assert.equal(JSON.stringify(l), copie);
    assert.deepEqual(campagnesARenouveler(undefined, T), []);
    assert.deepEqual(campagnesARenouveler([op('a')], 'faux'), []);
  });
});
