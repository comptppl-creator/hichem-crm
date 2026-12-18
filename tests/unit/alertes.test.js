import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  NIVEAUX_ALERTE, CATEGORIES_ALERTE, RE_CLE, idDepuisCle, validerAlerte, nouvelleNote, alerteAssistant,
  reglement, reouverture, alertesAutomatiques, dedoublonner, trierParUrgence, filtrerAlertes, compterAlertes,
  nbUrgentesOuvertes, CHAMPS_ALERTE, changementStatut, statutNormalise, estActive,
} from '../../src/core/alertes.js';
import { msDe } from '../../src/core/dates.js';
import { estErreurMetier } from '../../src/core/erreurs.js';

const TODAY = '2026-12-17';
const NOW = msDe(TODAY, '10:00');
const cli = (id, extra = {}) => ({ id, nom: `Client ${id}`, soldeDzd: 0, archive: false, detteDepuis: null, creditMaxDzd: null,
  promesse: null, derniereRelance: null, ...extra });

describe('clé et identifiant', () => {
  test('id déterministe dérivé de la clé', () => {
    assert.equal(idDepuisCle('pub:act_123:seuil'), 'cle_pub:act_123:seuil');
    assert.equal(idDepuisCle('a'), idDepuisCle('a'));
  });
  test('clé invalide refusée', () => {
    for (const c of ['', 'a/b', 'avec espace', 'x'.repeat(101), null, 12, '__x__/']) {
      assert.equal(RE_CLE.test(String(c ?? '')) && typeof c === 'string', false, String(c));
      assert.throws(() => idDepuisCle(c), (e) => estErreurMetier(e));
    }
  });
  test('listes fermées', () => {
    assert.deepEqual(NIVEAUX_ALERTE, ['urgent', 'attention', 'info']);
    assert.deepEqual(CATEGORIES_ALERTE, ['compte', 'pub', 'paiement', 'rappel', 'suivi']);
  });
});

describe('validerAlerte', () => {
  const ok = { titre: 'Compte bloqué', texte: 'Le compte Meta 2 est bloqué.', niveau: 'urgent', categorie: 'compte', lien: null };
  test('saisie valide', () => { assert.deepEqual(validerAlerte(ok), { ok: true, erreurs: [] }); });
  test('titre requis, textes bornés, listes fermées', () => {
    const r = validerAlerte({ titre: '', texte: 'x'.repeat(2001), niveau: 'grave', categorie: 'autre' });
    const champs = r.erreurs.map((e) => `${e.champ}:${e.code}`);
    assert.ok(champs.includes('titre:requis'));
    assert.ok(champs.includes('texte:trop_long'));
    assert.ok(champs.includes('niveau:valeur_inconnue'));
    assert.ok(champs.includes('categorie:valeur_inconnue'));
  });
  test('lien : type fermé, nom borné', () => {
    assert.equal(validerAlerte({ ...ok, lien: { type: 'client', id: 'cli_1', nom: 'Amine' } }).ok, true);
    assert.equal(validerAlerte({ ...ok, lien: { type: 'autre', id: null, nom: 'Fournisseur USDT' } }).ok, true);
    assert.equal(validerAlerte({ ...ok, lien: { type: 'banque', id: null, nom: 'x' } }).ok, false);
    assert.equal(validerAlerte({ ...ok, lien: { type: 'autre', id: null, nom: 'x'.repeat(121) } }).ok, false);
    assert.equal(validerAlerte({ ...ok, lien: { type: 'client', id: 'a/b', nom: 'x' } }).ok, false);
  });
});

describe('nouvelleNote (équipe)', () => {
  test('document complet, source équipe, ouvert, sans clé', () => {
    const d = nouvelleNote({ titre: ' Rappeler Amine ', texte: 'Demain', niveau: 'info', categorie: 'rappel', lien: null },
      { uid: 'u1', now: NOW, today: TODAY, nom: 'Douaa' });
    assert.deepEqual(Object.keys(d).sort(), [...CHAMPS_ALERTE].filter((k) => k in d).sort());
    assert.equal(d.titre, 'Rappeler Amine');
    assert.equal(d.source, 'equipe');
    assert.equal(d.statut, 'nouvelle');
    assert.equal(d.visibilite, 'equipe');
    assert.equal(d.cle, null);
    assert.equal(d.date, TODAY);
    assert.equal(d.createdBy, 'u1');
    assert.equal(d.auteurNom, 'Douaa');
    assert.equal(d.resoluPar, null);
    assert.equal(d.resoluLe, null);
  });
  test('saisie invalide : ErreurMetier', () => {
    assert.throws(() => nouvelleNote({ titre: '', niveau: 'info', categorie: 'rappel' }, { uid: 'u1', now: NOW, today: TODAY }),
      (e) => estErreurMetier(e) && e.code === 'requis');
  });
});

describe('alerteAssistant : même clé = même alerte (dédoublonnage)', () => {
  const saisie = { cle: 'pub:act_1:seuil', titre: 'Compte proche du seuil', texte: '85 %', niveau: 'attention', categorie: 'pub' };
  test('création : id dérivé de la clé, source forcée à assistant', () => {
    const r = alerteAssistant({ ...saisie, source: 'equipe' }, null, { uid: 'bot', now: NOW, today: TODAY });
    assert.equal(r.creation, true);
    assert.equal(r.id, 'cle_pub:act_1:seuil');
    assert.equal(r.doc.source, 'assistant');
    assert.equal(r.doc.createdBy, 'bot');
    assert.equal(r.doc.statut, 'nouvelle');
    assert.equal(r.doc.visibilite, 'equipe');
    assert.equal(alerteAssistant({ ...saisie, visibilite: 'admin' }, null, { uid: 'bot', now: NOW, today: TODAY }).doc.visibilite, 'admin');
    assert.throws(() => alerteAssistant({ ...saisie, visibilite: 'tous' }, null, { uid: 'bot', now: NOW, today: TODAY }), (e) => estErreurMetier(e));
  });
  test('répétition : mise à jour du même document, création conservée, pas de doublon', () => {
    const premier = alerteAssistant(saisie, null, { uid: 'bot', now: NOW, today: TODAY });
    const stocke = { id: premier.id, ...premier.doc };
    const plusTard = NOW + 3_600_000;
    const r = alerteAssistant({ ...saisie, texte: '92 %', niveau: 'urgent' }, stocke, { uid: 'bot', now: plusTard, today: TODAY });
    assert.equal(r.creation, false);
    assert.equal(r.id, premier.id);
    assert.equal(r.patch.texte, '92 %');
    assert.equal(r.patch.niveau, 'urgent');
    assert.equal(r.patch.updatedAt, plusTard);
    assert.equal('createdAt' in r.patch, false);
    assert.equal('source' in r.patch, false);
    assert.equal('cle' in r.patch, false);
  });
  test('une alerte d\'une autre source ne peut pas être reprise par l\'assistant', () => {
    assert.throws(() => alerteAssistant(saisie, { id: 'cle_pub:act_1:seuil', source: 'equipe' }, { uid: 'bot', now: NOW, today: TODAY }),
      (e) => estErreurMetier(e) && e.code === 'refuse');
  });
  test('clé obligatoire', () => {
    assert.throws(() => alerteAssistant({ ...saisie, cle: '' }, null, { uid: 'bot', now: NOW, today: TODAY }), (e) => estErreurMetier(e));
  });
  test('dedoublonner : une seule entrée par clé (la plus récente)', () => {
    const a = { id: 'cle_x', cle: 'x', titre: 'ancienne', updatedAt: 1 };
    const b = { id: 'cle_x', cle: 'x', titre: 'récente', updatedAt: 5 };
    const c = { id: 'alr_1', cle: null, titre: 'note', updatedAt: 3 };
    const r = dedoublonner([a, c, b]);
    assert.equal(r.length, 2);
    assert.equal(r.find((x) => x.cle === 'x').titre, 'récente');
  });
});

describe('régler / rouvrir', () => {
  test('régler trace qui et quand', () => {
    const p = reglement({ statut: 'nouvelle' }, { uid: 'u2', now: NOW, nom: 'Ryma', resolution: 'Payé' });
    assert.deepEqual(p, { statut: 'resolue', resoluPar: 'u2', resoluLe: NOW, resoluParNom: 'Ryma', resolution: 'Payé' });
  });
  test('rouvrir efface la résolution', () => {
    assert.deepEqual(reouverture({ statut: 'resolue' }), { statut: 'nouvelle', resoluPar: null, resoluLe: null, resoluParNom: null });
  });
  test('états : en cours et confirmée restent actives ; ignorée trace qui et quand', () => {
    assert.deepEqual(changementStatut({ statut: 'nouvelle' }, 'en_cours', { uid: 'u', now: NOW }).resoluPar, null);
    assert.equal(changementStatut({ statut: 'en_cours' }, 'confirmee', { uid: 'u', now: NOW }).statut, 'confirmee');
    const ig = changementStatut({ statut: 'nouvelle' }, 'ignoree', { uid: 'u', now: NOW });
    assert.equal(ig.resoluPar, 'u'); assert.equal(ig.resoluLe, NOW);
    assert.throws(() => changementStatut({}, 'ferme', { uid: 'u', now: NOW }), (e) => estErreurMetier(e));
  });
  test('anciens états lus proprement', () => {
    assert.equal(statutNormalise('ouvert'), 'nouvelle');
    assert.equal(statutNormalise('regle'), 'resolue');
    assert.equal(statutNormalise('confirmee'), 'confirmee');
    assert.equal(estActive({ statut: 'ouvert' }), true);
    assert.equal(estActive({ statut: 'regle' }), false);
    assert.equal(estActive({ statut: 'ignoree' }), false);
  });
  test('régler une alerte automatique est impossible (elle disparaît quand la cause est traitée)', () => {
    assert.throws(() => reglement({ statut: 'nouvelle', source: 'auto' }, { uid: 'u2', now: NOW }), (e) => estErreurMetier(e));
  });
});

describe('tri par urgence et filtres', () => {
  const L = [
    { id: 'a', statut: 'nouvelle', niveau: 'info', source: 'equipe', categorie: 'rappel', titre: 'Rappel loyer', updatedAt: 9 },
    { id: 'b', statut: 'en_cours', niveau: 'urgent', source: 'assistant', visibilite: 'admin', categorie: 'pub', titre: 'Compte bloqué', updatedAt: 1 },
    { id: 'c', statut: 'resolue', niveau: 'urgent', source: 'equipe', categorie: 'paiement', titre: 'Dette', updatedAt: 20 },
    { id: 'd', statut: 'nouvelle', niveau: 'attention', source: 'auto', categorie: 'paiement', cleTexte: 'x', vars: { client: 'Amine' }, ts: 5 },
    { id: 'e', statut: 'ouvert', niveau: 'urgent', source: 'equipe', categorie: 'compte', titre: 'Mot de passe', updatedAt: 4 },
  ];
  test('ouvertes d\'abord, puis urgent > attention > info, puis la plus récente', () => {
    assert.deepEqual(trierParUrgence(L).map((x) => x.id), ['e', 'b', 'd', 'a', 'c']);
  });
  test('filtres combinés', () => {
    assert.deepEqual(filtrerAlertes(L, { statut: 'actives', niveau: 'urgent' }).map((x) => x.id).sort(), ['b', 'e']);
    assert.deepEqual(filtrerAlertes(L, { statut: 'closes' }).map((x) => x.id), ['c']);
    assert.deepEqual(filtrerAlertes(L, { statut: 'nouvelle' }).map((x) => x.id).sort(), ['a', 'd', 'e']);
    assert.deepEqual(filtrerAlertes(L, { visibilite: 'admin' }).map((x) => x.id), ['b']);
    assert.deepEqual(filtrerAlertes(L, { source: 'auto' }).map((x) => x.id), ['d']);
    assert.deepEqual(filtrerAlertes(L, { categorie: 'paiement', statut: 'tous' }).map((x) => x.id).sort(), ['c', 'd']);
    assert.deepEqual(filtrerAlertes(L, { q: 'BLOQUE' }).map((x) => x.id), ['b']);
    assert.deepEqual(filtrerAlertes(L, { q: 'amine' }).map((x) => x.id), ['d']);
    assert.equal(filtrerAlertes(L, {}).length, 5);
  });
  test('compteurs sur l\'ensemble', () => {
    assert.deepEqual(compterAlertes(L), { total: 5, ouvertes: 4, urgentes: 2, attention: 1, info: 1 });
    assert.equal(nbUrgentesOuvertes(L), 2);
  });
});

describe('alertesAutomatiques', () => {
  const clients = [
    cli('vieux', { soldeDzd: 50000, detteDepuis: '2026-11-01' }),          // > 30 j : urgent
    cli('moyen', { soldeDzd: 20000, detteDepuis: '2026-12-05' }),          // 12 j : attention
    cli('recent', { soldeDzd: 5000, detteDepuis: '2026-12-15' }),          // 2 j : rien
    cli('promis', { soldeDzd: 8000, detteDepuis: '2026-11-01', promesse: { date: '2026-12-15', montantDzd: 8000 } }),
    cli('archive', { soldeDzd: 99000, detteDepuis: '2026-01-01', archive: true }),
    cli('avance', { soldeDzd: -3000 }),
  ];
  const comptesPub = [
    { id: 'p1', nom: 'Meta 1', actif: true, seuilUsdCents: 10000, soldeDuUsdCents: 8500 },  // proche
    { id: 'p2', nom: 'Meta 2', actif: true, seuilUsdCents: 10000, soldeDuUsdCents: 10500 }, // à payer
    { id: 'p3', nom: 'Meta 3', actif: true, seuilUsdCents: 10000, soldeDuUsdCents: 1000 },
  ];
  const operations = [
    { id: 'o1', clientId: 'c9', clientNom: 'Sara', libelle: 'Pack 7j', statut: 'lance', jourExecution: '2026-12-11', dureeJours: 7, commandeLe: msDe('2026-12-11') },
  ];
  const reclamations = [
    { id: 'r1', statut: 'ouverte', clientId: 'moyen', date: '2026-12-16', motif: 'Pub non diffusée' },
    { id: 'r2', statut: 'ouverte', cible: 'compte', comptePubId: 'p1', comptePubNom: 'Meta 1', date: '2026-12-01', motif: 'Compte restreint' },
    { id: 'r3', statut: 'resolue', clientId: 'x', date: '2026-12-01', motif: 'ok' },
  ];
  const services = [
    { id: '2026-12-16_douaa', jour: '2026-12-16', membre: 'douaa', passation: { versMembre: 'ryma', faiteLe: NOW - 86_400_000, confirmeeLe: null, confirmeeParUid: null } },
    { id: '2026-12-17_ryma', jour: TODAY, membre: 'ryma', passation: { versMembre: 'douaa', faiteLe: NOW, confirmeeLe: null, confirmeeParUid: null } },
    { id: '2026-12-15_ali', jour: '2026-12-15', membre: 'ali', passation: { versMembre: 'ryma', faiteLe: NOW, confirmeeLe: NOW, confirmeeParUid: 'u' } },
    { id: '2026-12-14_wissem', jour: '2026-12-14', membre: 'wissem', passation: null },
  ];
  const r = alertesAutomatiques({ today: TODAY, now: NOW, clients, operations, comptesPub, reclamations, services, reglages: { seuilAlertePub: 0.8 } });
  const par = (id) => r.find((x) => x.id === id);

  test('toutes sont automatiques, ouvertes, avec un identifiant stable', () => {
    assert.ok(r.length > 0);
    for (const a of r) {
      assert.equal(a.source, 'auto');
      assert.equal(a.statut, 'nouvelle');
      assert.equal(a.visibilite, 'equipe');
      assert.match(a.id, /^auto_/);
      assert.ok(NIVEAUX_ALERTE.includes(a.niveau));
      assert.ok(CATEGORIES_ALERTE.includes(a.categorie));
      assert.match(a.cleTexte, /^alertes\.auto\./);
    }
    const r2 = alertesAutomatiques({ today: TODAY, now: NOW, clients, operations, comptesPub, reclamations, services, reglages: { seuilAlertePub: 0.8 } });
    assert.deepEqual(r2.map((x) => x.id), r.map((x) => x.id));
  });
  test('dettes en retard : > 30 j urgent, 8–30 j attention, ≤ 7 j et archivés ignorés', () => {
    assert.equal(par('auto_dette_vieux').niveau, 'urgent');
    assert.equal(par('auto_dette_moyen').niveau, 'attention');
    assert.equal(par('auto_dette_recent'), undefined);
    assert.equal(par('auto_dette_archive'), undefined);
    assert.equal(par('auto_dette_avance'), undefined);
    assert.equal(par('auto_dette_vieux').categorie, 'paiement');
    assert.deepEqual(par('auto_dette_vieux').lien, { type: 'client', id: 'vieux', nom: 'Client vieux' });
  });
  test('promesse échue : une seule alerte pour ce client (pas de doublon avec la dette)', () => {
    assert.equal(par('auto_promesse_promis').categorie, 'paiement');
    assert.equal(par('auto_dette_promis'), undefined);
  });
  test('comptes pub : à payer = urgent, proche du seuil = attention', () => {
    assert.equal(par('auto_pub_p2').niveau, 'urgent');
    assert.equal(par('auto_pub_p1').niveau, 'attention');
    assert.equal(par('auto_pub_p1').vars.pct, 85);
    assert.equal(par('auto_pub_p3'), undefined);
  });
  test('campagne à renouveler', () => {
    const a = par('auto_renouveler_o1');
    assert.ok(a);
    assert.equal(a.niveau, 'info');
    assert.equal(a.lien.type, 'client');
  });
  test('signalements et réclamations ouverts', () => {
    assert.equal(par('auto_reclamation_r1').niveau, 'attention');
    assert.equal(par('auto_reclamation_r2').categorie, 'compte');
    assert.equal(par('auto_reclamation_r2').niveau, 'urgent'); // ouverte depuis plus de 7 jours
    assert.equal(par('auto_reclamation_r3'), undefined);
  });
  test('passations non confirmées : la veille = urgent, le jour même = attention', () => {
    assert.equal(par('auto_passation_2026-12-16_douaa').niveau, 'urgent');
    assert.equal(par('auto_passation_2026-12-17_ryma').niveau, 'attention');
    assert.equal(par('auto_passation_2026-12-15_ali'), undefined);
    assert.equal(par('auto_passation_2026-12-14_wissem'), undefined);
  });
  test('données absentes : liste vide, aucune erreur', () => {
    assert.deepEqual(alertesAutomatiques({ today: TODAY }), []);
    assert.deepEqual(alertesAutomatiques(), []);
  });
});

describe('compte assistant (validerUtilisateur)', async () => {
  const { validerUtilisateur } = await import('../../src/core/validation.js');
  const base = { email: 'agent@exemple.dz', nom: 'Assistant', role: 'assistant', membre: null, langue: 'fr', motDePasse: 'x'.repeat(12) };
  test('rôle assistant sans membre : valide', () => { assert.equal(validerUtilisateur(base).ok, true); });
  test('rôle assistant lié à un membre : refusé', () => {
    assert.deepEqual(validerUtilisateur({ ...base, membre: 'douaa' }).erreurs, [{ champ: 'membre', code: 'valeur_inconnue' }]);
  });
});
