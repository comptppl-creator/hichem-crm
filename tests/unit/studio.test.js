import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  minutesDe, heureDeMinutes, reglagesStudio, conflitRdv, creneauxLibres, creneauxVersListe, indexApres,
  etatPaiement, payeDe, validerRdv, validerShooting, erreurVersement, transitionRdvPermise,
  etatRemise, transitionShootingPermise, rembourseDepuisVersement, filtrerRdv, trierRdv, filtrerShootings, trierShootings, resumeRdv, resumeShootings,
  periodeStudio, alertesStudio, tacheStudio, libelleVente, venteNecessaire, STATUTS_RDV, STATUTS_SHOOTING,
} from '../../src/core/studio.js';

const R = (id, date, heure, dureeMin, over = {}) => {
  const debut = minutesDe(heure);
  return { id, date, heure, dureeMin, debut, fin: debut + dureeMin, statut: 'confirme', prixDzd: 0, versements: [], ...over };
};

test('heures : HH:MM ↔ minutes', () => {
  assert.equal(minutesDe('09:30'), 570);
  assert.equal(minutesDe('00:00'), 0);
  assert.ok(Number.isNaN(minutesDe('9h')));
  assert.ok(Number.isNaN(minutesDe('24:00')));
  assert.equal(heureDeMinutes(570), '09:30');
  assert.equal(heureDeMinutes(1440), '24:00');
});

test('réglages : défauts et valeurs incohérentes ignorées', () => {
  assert.deepEqual(reglagesStudio(null), { ouverture: '09:00', fermeture: '19:00', dureeDefautMin: 120, unParJour: false });
  assert.deepEqual(reglagesStudio({ ouverture: '10:00', fermeture: '08:00', dureeDefautMin: -5, unParJour: true }),
    { ouverture: '09:00', fermeture: '19:00', dureeDefautMin: 120, unParJour: true });
});

test('chevauchement : même jour, créneaux qui se superposent → conflit', () => {
  const rdvs = [R('a', '2026-12-20', '10:00', 120)];
  assert.equal(conflitRdv({ date: '2026-12-20', heure: '11:00', dureeMin: 60 }, rdvs)?.id, 'a');
  assert.equal(conflitRdv({ date: '2026-12-20', heure: '09:00', dureeMin: 90 }, rdvs)?.id, 'a');
  assert.equal(conflitRdv({ date: '2026-12-20', heure: '09:30', dureeMin: 240 }, rdvs)?.id, 'a', 'englobe');
});

test('chevauchement : bout à bout, autre jour, annulé, lui-même → pas de conflit', () => {
  const rdvs = [R('a', '2026-12-20', '10:00', 120), R('b', '2026-12-20', '14:00', 60, { statut: 'annule' })];
  assert.equal(conflitRdv({ date: '2026-12-20', heure: '12:00', dureeMin: 60 }, rdvs), null);
  assert.equal(conflitRdv({ date: '2026-12-20', heure: '08:00', dureeMin: 120 }, rdvs), null);
  assert.equal(conflitRdv({ date: '2026-12-21', heure: '10:00', dureeMin: 60 }, rdvs), null);
  assert.equal(conflitRdv({ date: '2026-12-20', heure: '14:00', dureeMin: 60 }, rdvs), null);
  assert.equal(conflitRdv({ id: 'a', date: '2026-12-20', heure: '11:00', dureeMin: 60 }, rdvs), null);
});

test('chevauchement : option « un seul par jour » bloque toute la journée ; un rendez-vous terminé occupe aussi', () => {
  const rdvs = [R('a', '2026-12-20', '10:00', 60, { statut: 'termine' })];
  assert.equal(conflitRdv({ date: '2026-12-20', heure: '15:00', dureeMin: 60 }, rdvs), null);
  assert.equal(conflitRdv({ date: '2026-12-20', heure: '15:00', dureeMin: 60 }, rdvs, { unParJour: true })?.id, 'a');
  assert.equal(conflitRdv({ date: '2026-12-20', heure: '10:30', dureeMin: 60 }, rdvs)?.id, 'a');
});

test('chevauchement : fin calculée si `fin` absent (ancienne donnée)', () => {
  const rdvs = [{ id: 'x', date: '2026-12-20', heure: '10:00', dureeMin: 60, statut: 'confirme' }];
  assert.equal(conflitRdv({ date: '2026-12-20', heure: '10:30', dureeMin: 30 }, rdvs)?.id, 'x');
});

test('index du jour : liste, ajout, retrait', () => {
  const idx = indexApres({}, 'a', { debut: 600, fin: 720 });
  assert.deepEqual(idx, { a: { debut: 600, fin: 720 } });
  const l = creneauxVersListe(idx, '2026-12-20');
  assert.equal(conflitRdv({ date: '2026-12-20', heure: '11:00', dureeMin: 30 }, l)?.id, 'a');
  assert.deepEqual(indexApres(idx, 'a', null), {});
  assert.deepEqual(idx, { a: { debut: 600, fin: 720 } }, 'non modifié');
});

test('créneaux libres : pas de 30 min dans les heures d\'ouverture, 8 au plus', () => {
  const rdvs = [R('a', '2026-12-20', '10:00', 120)];
  const l = creneauxLibres('2026-12-20', 60, rdvs, { ouverture: '09:00', fermeture: '13:00' });
  assert.deepEqual(l, ['09:00', '12:00']);
  assert.equal(creneauxLibres('2026-12-21', 30, [], {}).length, 8);
  assert.deepEqual(creneauxLibres('2026-12-20', 60, rdvs, { unParJour: true }), []);
});

test('paiement : rien versé / acompte / payé en totalité', () => {
  assert.deepEqual(etatPaiement({ prixDzd: 10000, versements: [] }), { etat: 'rien', payeDzd: 0, resteDzd: 10000 });
  assert.deepEqual(etatPaiement({ prixDzd: 10000, versements: [{ montantDzd: 3000 }, { montantDzd: 2000 }] }), { etat: 'acompte', payeDzd: 5000, resteDzd: 5000 });
  assert.deepEqual(etatPaiement({ prixDzd: 10000, versements: [{ montantDzd: 10000 }] }), { etat: 'total', payeDzd: 10000, resteDzd: 0 });
  assert.equal(payeDe({ versements: [{ montantDzd: 1.5 }, { montantDzd: 100 }] }), 100, 'un montant non entier compte 0');
  assert.deepEqual(etatPaiement({ prixDzd: 0 }), { etat: 'rien', payeDzd: 0, resteDzd: 0 });
});

test('versement : montant positif et pas plus que le reste', () => {
  const r = { prixDzd: 10000, versements: [{ montantDzd: 4000 }] };
  assert.equal(erreurVersement(r, 6000), null);
  assert.equal(erreurVersement(r, 6001), 'trop_grand');
  assert.equal(erreurVersement(r, 0), 'positif_attendu');
  assert.equal(erreurVersement(r, 10.5), 'montant_invalide');
  assert.equal(erreurVersement({ prixDzd: 0, versements: [] }, 5000), null, 'prix non fixé : libre');
});

test('validerRdv : champs requis, durée, fin dans la journée, premier versement ≤ prix', () => {
  const ok = { clientId: 'cli_1', date: '2026-12-20', heure: '10:00', dureeMin: 120, prixDzd: 15000, type: 'Portrait', note: '' };
  assert.equal(validerRdv(ok).ok, true);
  const champs = (s) => validerRdv(s).erreurs.map((e) => `${e.champ}:${e.code}`);
  assert.deepEqual(champs({ ...ok, clientId: '' }), ['clientId:requis']);
  assert.deepEqual(champs({ ...ok, date: '20/12/2026' }), ['date:date_invalide']);
  assert.deepEqual(champs({ ...ok, heure: '25:00' }), ['heure:heure_invalide']);
  assert.deepEqual(champs({ ...ok, dureeMin: 10 }), ['dureeMin:positif_attendu']);
  assert.deepEqual(champs({ ...ok, dureeMin: 800 }), ['dureeMin:trop_grand']);
  assert.deepEqual(champs({ ...ok, heure: '23:00', dureeMin: 120 }), ['dureeMin:heure_invalide']);
  assert.deepEqual(champs({ ...ok, prixDzd: -1 }), ['prixDzd:positif_attendu']);
  assert.deepEqual(champs({ ...ok, prixDzd: 1.5 }), ['prixDzd:montant_invalide']);
  assert.deepEqual(champs({ ...ok, premierVersementDzd: 20000 }), ['premierVersementDzd:trop_grand']);
  assert.deepEqual(champs({ ...ok, type: 'x'.repeat(61) }), ['type:trop_long']);
});

test('validerShooting : produit, client, remise requise et pas avant le shooting', () => {
  const ok = { produit: 'Parfum', clientId: 'cli_1', dateShooting: '2026-12-20', dateRemise: '2026-12-22', prixDzd: 8000 };
  assert.equal(validerShooting(ok).ok, true);
  assert.equal(validerShooting({ ...ok, dateShooting: null }).ok, true);
  const champs = (s) => validerShooting(s).erreurs.map((e) => `${e.champ}:${e.code}`);
  assert.deepEqual(champs({ ...ok, produit: '' }), ['produit:requis']);
  assert.deepEqual(champs({ ...ok, dateRemise: '' }), ['dateRemise:requis']);
  assert.deepEqual(champs({ ...ok, dateShooting: '2026-12-23' }), ['dateRemise:date_invalide']);
  assert.deepEqual(champs({ ...ok, premierVersementDzd: 9000 }), ['premierVersementDzd:trop_grand']);
});

test('transitions de rendez-vous', () => {
  assert.equal(transitionRdvPermise('confirme', 'termine'), true);
  assert.equal(transitionRdvPermise('confirme', 'annule'), true);
  assert.equal(transitionRdvPermise('annule', 'confirme'), true);
  assert.equal(transitionRdvPermise('termine', 'annule'), false);
  assert.equal(transitionRdvPermise('annule', 'termine'), false);
  assert.deepEqual(STATUTS_RDV, ['confirme', 'termine', 'annule']);
  assert.deepEqual(STATUTS_SHOOTING, ['a_faire', 'shooting_fait', 'retouche', 'livre']);
});

test('vente nécessaire : prix > 0, pas encore de vente, statut final', () => {
  assert.equal(venteNecessaire({ prixDzd: 5000, venteId: null }, 'termine'), true);
  assert.equal(venteNecessaire({ prixDzd: 5000, venteId: 'ven_1' }, 'termine'), false);
  assert.equal(venteNecessaire({ prixDzd: 0, venteId: null }, 'livre'), false);
  assert.equal(venteNecessaire({ prixDzd: 5000, venteId: null }, 'annule'), false);
  assert.equal(venteNecessaire({ prixDzd: 5000, venteId: null }, 'livre'), true);
});

test('libellé de vente ≤ 80 caractères', () => {
  assert.equal(libelleVente('rdv', { date: '2026-12-20', heure: '10:00', type: 'Portrait' }), 'Rendez-vous studio 20/12/2026 10:00 · Portrait');
  assert.equal(libelleVente('shooting', { produit: 'Parfum' }), 'Shooting produit · Parfum');
  assert.ok(libelleVente('shooting', { produit: 'x'.repeat(200) }).length <= 80);
});

test('état de remise : livré, en retard, aujourd\'hui, sous 2 jours, plus tard', () => {
  const t = '2026-12-18';
  assert.deepEqual(etatRemise({ statut: 'livre', dateRemise: '2026-12-10' }, t), { etat: 'livre', jours: null });
  assert.deepEqual(etatRemise({ statut: 'a_faire', dateRemise: '2026-12-15' }, t), { etat: 'retard', jours: 3 });
  assert.deepEqual(etatRemise({ statut: 'retouche', dateRemise: t }, t), { etat: 'aujourdhui', jours: 0 });
  assert.deepEqual(etatRemise({ statut: 'a_faire', dateRemise: '2026-12-20' }, t), { etat: 'bientot', jours: 2 });
  assert.deepEqual(etatRemise({ statut: 'a_faire', dateRemise: '2026-12-25' }, t), { etat: 'plus_tard', jours: 7 });
});

test('périodes : jour, semaine (dimanche-samedi), mois', () => {
  assert.deepEqual(periodeStudio('jour', '2026-12-18'), { du: '2026-12-18', au: '2026-12-18' });
  assert.deepEqual(periodeStudio('semaine', '2026-12-18'), { du: '2026-12-13', au: '2026-12-19' });
  assert.deepEqual(periodeStudio('mois', '2026-12-18'), { du: '2026-12-01', au: '2026-12-31' });
  assert.deepEqual(periodeStudio('inconnu', '2026-12-18'), { du: '2026-12-13', au: '2026-12-19' });
});

test('filtres et tri des rendez-vous ; résumé calculé sur toute la liste filtrée', () => {
  const t = '2026-12-18';
  const l = [
    R('a', '2026-12-18', '15:00', 60, { clientId: 'c1', clientNom: 'Alpha', prixDzd: 10000, versements: [{ montantDzd: 4000 }] }),
    R('b', '2026-12-18', '09:00', 60, { clientId: 'c2', clientNom: 'Beta', prixDzd: 5000 }),
    R('c', '2026-12-19', '10:00', 60, { clientId: 'c1', clientNom: 'Alpha', statut: 'annule', prixDzd: 9000 }),
    R('d', '2026-12-25', '10:00', 60, { clientId: 'c3', clientNom: 'Éléonore', statut: 'termine', prixDzd: 3000, versements: [{ montantDzd: 3000 }] }),
  ];
  assert.deepEqual(trierRdv(l).map((x) => x.id), ['b', 'a', 'c', 'd']);
  assert.deepEqual(filtrerRdv(l, { du: '2026-12-18', au: '2026-12-19' }).map((x) => x.id).sort(), ['a', 'b', 'c']);
  assert.deepEqual(filtrerRdv(l, { statut: 'confirme' }).map((x) => x.id).sort(), ['a', 'b']);
  assert.deepEqual(filtrerRdv(l, { statut: 'a_encaisser' }).map((x) => x.id).sort(), ['a', 'b']);
  assert.deepEqual(filtrerRdv(l, { clientId: 'c1' }).map((x) => x.id).sort(), ['a', 'c']);
  assert.deepEqual(filtrerRdv(l, { q: 'eleo' }).map((x) => x.id), ['d']);
  assert.deepEqual(resumeRdv(l, t), { nb: 4, aujourdhui: 2, aVenir: 2, avecSolde: 2, resteDzd: 11000 });
});

test('filtres et tri des shootings ; résumé', () => {
  const t = '2026-12-18';
  const l = [
    { id: 's1', produit: 'Parfum', clientId: 'c1', clientNom: 'Alpha', statut: 'a_faire', dateRemise: '2026-12-15', prixDzd: 8000, versements: [] },
    { id: 's2', produit: 'Sac', clientId: 'c2', clientNom: 'Beta', statut: 'retouche', dateRemise: '2026-12-19', prixDzd: 5000, versements: [{ montantDzd: 5000 }] },
    { id: 's3', produit: 'Robe', clientId: 'c1', clientNom: 'Alpha', statut: 'livre', dateRemise: '2026-12-01', prixDzd: 6000, versements: [{ montantDzd: 1000 }] },
    { id: 's4', produit: 'Montre', clientId: 'c3', clientNom: 'Gamma', statut: 'shooting_fait', dateRemise: '2026-12-30', prixDzd: 0, versements: [] },
  ];
  assert.deepEqual(trierShootings(l).map((x) => x.id), ['s1', 's2', 's4', 's3']);
  assert.deepEqual(filtrerShootings(l, { filtre: 'en_cours' }).map((x) => x.id).sort(), ['s1', 's2', 's4']);
  assert.deepEqual(filtrerShootings(l, { filtre: 'a_encaisser' }).map((x) => x.id).sort(), ['s1', 's3']);
  assert.deepEqual(filtrerShootings(l, { filtre: 'livres' }).map((x) => x.id), ['s3']);
  assert.deepEqual(filtrerShootings(l, { filtre: 'tous', clientId: 'c1' }).map((x) => x.id).sort(), ['s1', 's3']);
  assert.deepEqual(filtrerShootings(l, { filtre: 'tous', q: 'sac' }).map((x) => x.id), ['s2']);
  assert.deepEqual(filtrerShootings(l, { filtre: 'tous', du: '2026-12-16', au: '2026-12-31' }).map((x) => x.id).sort(), ['s2', 's4']);
  assert.deepEqual(resumeShootings(l, t), { nb: 4, enCours: 3, enRetard: 1, bientot: 1, resteDzd: 13000 });
});

test('alertes : rendez-vous du jour / demain, solde proche, remises en retard ou proches', () => {
  const t = '2026-12-18';
  const rdvs = [
    R('a', '2026-12-18', '10:00', 60, { prixDzd: 10000, versements: [{ montantDzd: 2000 }] }),
    R('b', '2026-12-19', '10:00', 60, { prixDzd: 5000, versements: [{ montantDzd: 5000 }] }),
    R('c', '2026-12-20', '10:00', 60, { prixDzd: 5000 }),
    R('d', '2026-12-18', '12:00', 60, { statut: 'annule', prixDzd: 5000 }),
    R('e', '2026-12-21', '12:00', 60, { prixDzd: 5000 }),
  ];
  const shootings = [
    { id: 's1', statut: 'a_faire', dateRemise: '2026-12-10' },
    { id: 's2', statut: 'retouche', dateRemise: '2026-12-20' },
    { id: 's3', statut: 'livre', dateRemise: '2026-12-10' },
    { id: 's4', statut: 'a_faire', dateRemise: '2026-12-28' },
  ];
  const a = alertesStudio({ today: t, rdvs, shootings });
  assert.deepEqual(a.rdvAujourdhui.map((x) => x.id), ['a']);
  assert.deepEqual(a.rdvDemain.map((x) => x.id), ['b']);
  assert.deepEqual(a.soldeProche.map((x) => x.id), ['a', 'c']);
  assert.deepEqual(a.remisesRetard.map((x) => x.id), ['s1']);
  assert.deepEqual(a.remisesBientot.map((x) => x.id), ['s2']);
  const tache = tacheStudio(a);
  assert.equal(tache.type, 'studio');
  assert.equal(tache.cle, 'afaire.studio');
  assert.equal(tache.ref, null);
  assert.deepEqual(tache.vars, { aujourdhui: 1, demain: 1, solde: 2, retard: 1, bientot: 1, n: 6 });
  assert.equal(tache.priorite, 6);
  assert.equal(tacheStudio(alertesStudio({ today: t, rdvs: [], shootings: [] })), null);
});

test('alertes : données imparfaites ignorées sans erreur', () => {
  const a = alertesStudio({ today: '2026-12-18', rdvs: [null, {}, { statut: 'confirme' }], shootings: [undefined, { statut: 'a_faire' }] });
  assert.equal(tacheStudio(a), null);
});

test('shooting annulé : hors « en cours », reste à encaisser et retards ; annulable tant que rien n\'est livré ni vendu', () => {
  const a = { id: 'a', statut: 'annule', dateRemise: '2026-12-01', prixDzd: 5000, versements: [{ montantDzd: 1000 }] };
  const b = { id: 'b', statut: 'livre', dateRemise: '2026-12-02', prixDzd: 0, versements: [] };
  assert.deepEqual(etatRemise(a, '2026-12-18'), { etat: 'annule', jours: null });
  assert.deepEqual(filtrerShootings([a], { filtre: 'en_cours' }), []);
  assert.deepEqual(filtrerShootings([a], { filtre: 'a_encaisser' }), []);
  assert.deepEqual(filtrerShootings([a, b], { filtre: 'annules' }), [a]);
  assert.deepEqual(trierShootings([a, b]).map((x) => x.id), ['b', 'a']);
  const r = resumeShootings([a], '2026-12-18');
  assert.deepEqual([r.enCours, r.enRetard, r.resteDzd], [0, 0, 0]);
  assert.equal(transitionShootingPermise({ statut: 'retouche' }, 'annule'), true);
  assert.equal(transitionShootingPermise({ statut: 'retouche', venteId: 'v' }, 'annule'), false);
  assert.equal(transitionShootingPermise({ statut: 'livre' }, 'annule'), false);
  assert.equal(transitionShootingPermise({ statut: 'annule' }, 'a_faire'), true);
  assert.equal(transitionShootingPermise({ statut: 'annule' }, 'livre'), false);
});

test('D2 : remboursé depuis le versement → pas de réactivation ; un remboursement annulé ou antérieur ne compte pas', () => {
  const r = { versements: [{ montantDzd: 5000, date: '2026-12-10' }] };
  const rmb = { id: 'm1', type: 'remboursement', date: '2026-12-11' };
  assert.equal(rembourseDepuisVersement(r, [rmb]), true);
  assert.equal(rembourseDepuisVersement(r, [{ ...rmb, date: '2026-12-09' }]), false);
  assert.equal(rembourseDepuisVersement(r, [rmb, { id: 'ann_m1', type: 'annulation', annuleId: 'm1', date: '2026-12-12' }]), false);
  assert.equal(rembourseDepuisVersement({ versements: [] }, [rmb]), false);
});
