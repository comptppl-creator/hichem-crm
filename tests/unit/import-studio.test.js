// Import studio (phase 2, ARCHITECTURE §41, D48) : rendez-vous, shootings, réglages, argent, conflits.
// Fixture 100 % synthétique : tests/fixtures/ancien-studio.json. Aucune donnée réelle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { preparerImport, texteRapport } from '../../src/import/index.js';
import { ecrireImport } from '../../src/import/ecrire.js';
import {
  evaluerStudio, heureNormalisee, reglagesStudioDepuis, ficheRdv, ficheShooting, marquerChevauchements, memeContenu,
  totauxAnciens, DEPART_COMPTABLE_DEFAUT,
} from '../../src/import/studio.js';
import { soldeClient } from '../../src/core/debts.js';
import { conflitRdv } from '../../src/core/studio.js';

const NOW = Date.UTC(2026, 11, 30, 9); // 30/12/2026
const UID = 'uid_admin_test';
const FIX = new URL('../fixtures/', import.meta.url);
const texte = readFileSync(new URL('ancien-studio.json', FIX), 'utf8');
const plan = (o = {}, t = texte) => preparerImport(t, { now: NOW, uid: UID, nomFichier: 'ancien-studio.json', ...o });
const parId = (l) => Object.fromEntries((l ?? []).map((d) => [d.id, d]));
const existantsDe = (p, noms = ['rdvStudio', 'shootingsStudio', 'studioReglages', 'rdvStudioJours', 'ventes', 'encaissements']) =>
  Object.fromEntries(noms.map((n) => [n, new Map((p.collections[n] ?? []).map((d) => [d.id, structuredClone(d)]))]));

// ---------------------------------------------------------------- petites fonctions
test('heureNormalisee : H:MM, HH:MM, secondes ; le reste est refusé', () => {
  assert.equal(heureNormalisee('8:30'), '08:30');
  assert.equal(heureNormalisee('10:00:15'), '10:00');
  for (const v of ['midi', '24:00', '10:60', '', null, undefined, '1030']) assert.equal(heureNormalisee(v), null);
});

test('réglages du studio : horaires, durée par défaut, un par jour ; incohérents → défauts signalés ; vides → rien', () => {
  assert.deepEqual(reglagesStudioDepuis({ open: '8:30', close: '20:00', defaultMin: 90, onePerDay: 1 }),
    { ouverture: '08:30', fermeture: '20:00', dureeDefautMin: 90, unParJour: true, avertissements: [] });
  const r = reglagesStudioDepuis({ open: '20:00', close: '09:00', defaultMin: 5 });
  assert.equal(r.ouverture, '09:00');
  assert.equal(r.fermeture, '19:00');
  assert.equal(r.dureeDefautMin, 120);
  assert.equal(r.avertissements[0].code, 'studio_horaires_defaut');
  assert.equal(reglagesStudioDepuis({}), null);
  assert.equal(reglagesStudioDepuis(undefined), null);
});

test('ficheRdv : durée par défaut / bornée à minuit, statut inconnu, date ou heure illisibles refusées', () => {
  const ok = ficheRdv({ date: '2026-12-07', start: '9:15', price: 1200.4, status: 'Terminé' });
  assert.equal(ok.ok, true);
  assert.deepEqual([ok.fiche.heure, ok.fiche.debut, ok.fiche.dureeMin, ok.fiche.fin, ok.fiche.statut, ok.fiche.prixDzd], ['09:15', 555, 120, 675, 'termine', 1200]);
  const nuit = ficheRdv({ date: '2026-12-07', start: '23:30', durationMin: 300 });
  assert.equal(nuit.fiche.dureeMin, 30);
  assert.equal(nuit.avertissements[0].code, 'studio_duree_corrigee');
  assert.equal(ficheRdv({ date: '2026-12-07', start: '23:50', durationMin: 60 }).raison, 'heure_invalide'); // < 15 min avant minuit
  assert.equal(ficheRdv({ date: null, start: '10:00' }).raison, 'date_invalide');
  assert.equal(ficheRdv({ date: '2026-12-07', start: 'midi' }).raison, 'heure_invalide');
  const inconnu = ficheRdv({ date: '2026-12-07', start: '10:00', status: 'bizarre' });
  assert.equal(inconnu.fiche.statut, 'confirme');
  assert.equal(inconnu.avertissements[0].code, 'studio_statut_inconnu');
  assert.equal(ficheRdv({ date: '2026-12-07', start: '10:00', price: -5 }).fiche.prixDzd, 0);
  assert.equal(ficheRdv({ date: '2026-12-07', start: '10:00' }, { reglages: { dureeDefautMin: 45 } }).fiche.dureeMin, 45);
});

test('ficheShooting : correspondance des statuts, produit et remise obligatoires, dates inversées', () => {
  const base = { product: 'Bougies', deliveryDate: '2026-12-20', price: 3000 };
  assert.deepEqual(['todo', 'shot', 'edit', 'done'].map((s) => ficheShooting({ ...base, status: s }).fiche.statut), ['a_faire', 'shooting_fait', 'retouche', 'livre']);
  assert.equal(ficheShooting({ ...base, status: 'done', deliveredAt: Date.UTC(2026, 11, 19, 10) }).fiche.livreLe, '2026-12-19');
  assert.equal(ficheShooting({ ...base, status: 'done' }).fiche.livreLe, '2026-12-20'); // repli : la remise
  assert.equal(ficheShooting({ ...base, status: 'todo' }).fiche.livreLe, null);
  assert.equal(ficheShooting({ ...base, product: ' ' }).raison, 'produit_manquant');
  assert.equal(ficheShooting({ product: 'X' }).raison, 'date_remise_manquante');
  const inv = ficheShooting({ ...base, shootDate: '2026-12-25' });
  assert.equal(inv.fiche.dateShooting, null);
  assert.equal(inv.avertissements[0].code, 'studio_dates_inversees');
  assert.equal(ficheShooting({ ...base, shootDate: '2026-12-10' }).fiche.dateShooting, '2026-12-10');
});

test('chevauchements : bout à bout permis, annulés ignorés, « un par jour » marque tout', () => {
  const d = (id, debut, fin, statut = 'confirme', date = '2027-01-05') => ({ id, date, debut, fin, statut });
  const l = [d('a', 600, 720), d('b', 720, 780), d('c', 700, 730), d('x', 600, 900, 'annule'), d('t', 600, 660, 'termine', '2027-01-06')];
  const paires = marquerChevauchements(l, false);
  assert.deepEqual(paires.map((p) => p.ids), [['a', 'c'], ['c', 'b']]);
  assert.deepEqual(l.map((x) => !!x.chevauche), [true, true, true, false, false]);
  const m = [d('a', 600, 660), d('b', 900, 960)];
  assert.equal(marquerChevauchements(m, true).length, 1);
  assert.equal(marquerChevauchements([d('a', 600, 660), d('b', 900, 960)], false).length, 0);
});

test('memeContenu : ignore les métadonnées d\'écriture et l\'ordre des clés', () => {
  assert.equal(memeContenu({ id: 'a', x: 1, y: { b: 2, a: 1 }, updatedAt: 1, createdBy: 'u' }, { y: { a: 1, b: 2 }, x: 1, updatedAt: 9 }), true);
  assert.equal(memeContenu({ x: 1 }, { x: 2 }), false);
  assert.equal(memeContenu({ x: 1, z: null }, { x: 1 }), false);
});

// ---------------------------------------------------------------- mappage de la fixture
test('fixture : comptes, ids déterministes imp_rdv_ / imp_sht_, aucun nom dans les identifiants', () => {
  const p = plan();
  const c = p.collections;
  assert.equal(c.rdvStudio.length, 9);
  assert.equal(c.shootingsStudio.length, 4);
  assert.equal(c.studioReglages.length, 1);
  assert.deepEqual(c.studioReglages[0], { id: 'general', ouverture: '08:30', fermeture: '20:00', dureeDefautMin: 90, unParJour: false, updatedAt: NOW, updatedBy: UID });
  assert.deepEqual(c.rdvStudio.map((d) => d.id).sort(),
    ['stu_a1', 'stu_a2', 'stu_f1', 'stu_f2', 'stu_nf', 'stu_t1', 'stu_t2', 'stu_t3', 'stu_z'].map((x) => `imp_rdv_${x}`));
  assert.deepEqual(c.shootingsStudio.map((d) => d.id).sort(), ['sht_1', 'sht_2', 'sht_3', 'sht_z'].map((x) => `imp_sht_${x}`));
  for (const d of c.rdvStudio) {
    assert.equal(d.source, 'import');
    assert.equal(d.importe, true);
    assert.equal(d.createdBy, UID);
    assert.equal(d.fin, d.debut + d.dureeMin);
  }
  // le doublon d'id et le supprimé ne créent rien
  assert.equal(p.rapport.ignores.filter((i) => i.collection === 'studioBookings' && i.raison === 'doublon_id').length, 1);
});

test('fixture : refusés avec leur raison, par catégorie ; l\'argent d\'un rendez-vous refusé est quand même repris', () => {
  const p = plan();
  const { categories } = evaluerStudio(p, {});
  assert.deepEqual(categories.rdv.raisonsRefus, { doublon_id: 1, supprime: 1, date_invalide: 1, heure_invalide: 1 });
  assert.deepEqual(categories.shootings.raisonsRefus, { produit_manquant: 1, date_remise_manquante: 1 });
  assert.equal(categories.rdv.lus, 13);
  assert.equal(categories.rdv.crees + categories.rdv.refuses, 13);
  assert.equal(categories.shootings.lus, 6);
  assert.equal(categories.shootings.crees + categories.shootings.refuses, 6);
  assert.deepEqual(categories.versements.raisonsRefus, { montant_invalide: 1 });
  assert.equal(categories.versements.crees, 11);
  // stu_x1 (date illisible, refusé) a un versement de 500 : encaissement + vente conservés, comme avant l'extension
  const enc = parId(p.collections.encaissements);
  assert.equal(enc.enc_stu_x1_0.montantDzd, 500);
  assert.ok(!p.collections.rdvStudio.some((d) => d.id === 'imp_rdv_stu_x1'));
});

test('client du rendez-vous : id connu, sinon téléphone, sinon nom, sinon comptoir', () => {
  const c = parId(plan().collections.rdvStudio);
  assert.equal(c.imp_rdv_stu_t1.clientId, 'client_s1');
  assert.equal(c.imp_rdv_stu_t2.clientId, 'client_s2');            // par le nom « café mirabelle »
  assert.equal(c.imp_rdv_stu_nf.clientId, 'cli_studio_comptoir');  // ni nom ni téléphone
  assert.equal(c.imp_rdv_stu_nf.clientNom, 'Clients studio (comptoir)');
});

// ---------------------------------------------------------------- argent (D20, sans doublon)
test('argent : un versement = l\'encaissement de l\'ancien CRM cité par le rendez-vous ; aucune écriture en plus', () => {
  const p = plan();
  const enc = parId(p.collections.encaissements);
  const ven = parId(p.collections.ventes);
  for (const d of [...p.collections.rdvStudio, ...p.collections.shootingsStudio]) {
    for (const v of d.versements) {
      assert.ok(enc[v.encaissementId], v.encaissementId);
      assert.equal(enc[v.encaissementId].montantDzd, v.montantDzd);
      assert.equal(enc[v.encaissementId].caisse, v.caisse);
      assert.equal(enc[v.encaissementId].clientId, d.clientId);
    }
  }
  // exactement les ids de l'ancien CRM : enc_{id}_{i} / ven_{id}_{i}, plus UNE vente « reste » (stu_t3)
  const idsVen = Object.keys(ven).sort();
  assert.deepEqual(idsVen, ['ven_sht_2_0', 'ven_sht_3_0', 'ven_stu_a1_0', 'ven_stu_t1_0', 'ven_stu_t1_1', 'ven_stu_t2_0', 'ven_stu_t3_0', 'ven_stu_t3_reste', 'ven_stu_x1_0']);
  // jamais plus de ventes que le prix de la prestation
  const totalVentes = (prefixe) => Object.entries(ven).filter(([k]) => k.startsWith(prefixe)).reduce((s, [, v]) => s + v.prixDzd, 0);
  assert.equal(totalVentes('ven_stu_t1_'), 8000);
  assert.equal(totalVentes('ven_stu_t3_'), 9000);
});

test('D20 : prestation à venir après le départ = acompte en avance (encaissement seul, aucune vente) ; venteId null', () => {
  const p = plan();
  const ven = parId(p.collections.ventes);
  const r = parId(p.collections.rdvStudio);
  const s = parId(p.collections.shootingsStudio);
  assert.ok(!ven.ven_stu_f1_0);                       // RDV confirmé du 05/01/2027 avec acompte
  assert.ok(!ven.ven_stu_a2_0);                       // RDV annulé du 10/01/2027 avec acompte (avance à rembourser ou reporter)
  assert.ok(!ven.ven_sht_1_0);                        // shooting à faire, remise le 12/01/2027
  assert.equal(r.imp_rdv_stu_f1.venteId, null);
  assert.equal(r.imp_rdv_stu_a2.venteId, null);
  assert.equal(s.imp_sht_sht_1.venteId, null);
  assert.equal(r.imp_rdv_stu_f1.versements[0].encaissementId, 'enc_stu_f1_0');
  // le passage à « Terminé » créera la vente du prix entier : les 3 000 DA déjà versés ne comptent pas deux fois (acompte = avance)
  assert.equal(parId(p.collections.encaissements).enc_stu_f1_0.montantDzd, 3000);
});

test('historique (avant le départ) : ventes de versements gardées, venteId posé, aucune vente en plus ; reste non soldé = pas de dette', () => {
  const p = plan();
  const r = parId(p.collections.rdvStudio);
  const s = parId(p.collections.shootingsStudio);
  assert.equal(r.imp_rdv_stu_t1.venteId, 'ven_stu_t1_0');
  assert.equal(r.imp_rdv_stu_t2.venteId, 'ven_stu_t2_0');          // terminé non soldé (reste 4 000) : historique
  assert.equal(r.imp_rdv_stu_a1.venteId, 'ven_stu_a1_0');          // annulé avant le départ : l'argent reste compté comme avant
  assert.equal(s.imp_sht_sht_3.venteId, 'ven_sht_3_0');            // ouvert mais déjà dû : pas de 2e vente à « Livré »
  assert.equal(r.imp_rdv_stu_nf.venteId, null);                    // terminé, sans versement, avant le départ
  assert.ok(!parId(p.collections.ventes).ven_stu_t2_reste);
  const rap = p.rapport.studio;
  assert.equal(rap.depuis, DEPART_COMPTABLE_DEFAUT);
  assert.deepEqual(rap.historique, { rdv: 5, shootings: 3 });
  // terminés non soldés : t2 (4 000), t3 (5 000), nf (2 500, aucun versement)
  assert.deepEqual(rap.terminesNonSoldes, { nb: 3, resteDzd: 11500 });
  assert.equal(rap.detteCreeeDzd, 5000);                           // seulement t3 (daté après le départ)
});

test('D20 : terminé non soldé APRÈS le départ = dette client (vente du reste), soldes alignés sur l\'ancien CRM + ce reste', () => {
  const p = plan();
  const v = parId(p.collections.ventes).ven_stu_t3_reste;
  assert.deepEqual([v.clientId, v.prixDzd, v.date, v.type], ['client_s2', 5000, '2027-01-03', 'studio']);
  assert.equal(parId(p.collections.rdvStudio).imp_rdv_stu_t3.venteId, 'ven_stu_t3_0');
  const clients = parId(p.collections.clients);
  // ancien « unpaid » 5 000 + reste 5 000 ; solde recalculé par la formule du nouveau CRM = solde posé
  assert.equal(clients.client_s2.soldeDzd, 10000);
  for (const c of p.collections.clients) assert.equal(soldeClient(c, p.collections.operations, p.collections.ventes, p.collections.encaissements), c.soldeDzd, c.id);
  assert.equal(clients.client_s2.detteDepuis, '2026-12-01');
  assert.deepEqual(p.studio.resteParClient, { client_s2: 5000 });
  assert.equal(p.rapport.totaux.detteTotaleDzd, 10000);
});

test('option « dette des terminés non soldés antérieurs » : le reste d\'un RDV d\'avant le départ devient une dette', () => {
  const p = plan({ detteStudio: true });
  const ven = parId(p.collections.ventes);
  assert.equal(ven.ven_stu_t2_reste.prixDzd, 4000);
  assert.equal(ven.ven_stu_t2_reste.date, '2026-12-10');
  assert.equal(ven.ven_stu_nf_reste.prixDzd, 2500);
  assert.equal(parId(p.collections.rdvStudio).imp_rdv_stu_t2.venteId, 'ven_stu_t2_0');
  assert.equal(p.rapport.studio.detteCreeeDzd, 5000 + 4000 + 2500);
  const clients = parId(p.collections.clients);
  assert.equal(clients.client_s2.soldeDzd, 5000 + 5000 + 4000);
  for (const c of p.collections.clients) assert.equal(soldeClient(c, p.collections.operations, p.collections.ventes, p.collections.encaissements), c.soldeDzd, c.id);
});

test('départ comptable choisi : un RDV de décembre devient « après » (D20) si le départ est avancé', () => {
  const p = plan({ depuis: '2026-12-01' });
  const ven = parId(p.collections.ventes);
  assert.equal(ven.ven_stu_t2_reste.prixDzd, 4000);               // terminé 10/12 non soldé, désormais après le départ
  assert.ok(!ven.ven_stu_a1_0);                                    // annulé 20/12 avec versement : avance
  assert.equal(p.rapport.studio.depuis, '2026-12-01');
});

// ---------------------------------------------------------------- chevauchement et index
test('chevauchement dans l\'ancien CRM : importé quand même, marqué importe + chevauche, signalé, index complet', () => {
  const p = plan();
  const r = parId(p.collections.rdvStudio);
  assert.equal(r.imp_rdv_stu_f1.chevauche, true);
  assert.equal(r.imp_rdv_stu_f2.chevauche, true);
  assert.equal(r.imp_rdv_stu_f1.importe, true);
  assert.equal(r.imp_rdv_stu_t1.chevauche, undefined);
  assert.deepEqual(p.rapport.studio.chevauchements, [{ jour: '2027-01-05', ids: ['imp_rdv_stu_f1', 'imp_rdv_stu_f2'] }]);
  assert.equal(p.rapport.avertissements.filter((a) => a.code === 'studio_chevauchement').length, 1);
  const jour = parId(p.collections.rdvStudioJours)['2027-01-05'];
  assert.deepEqual(jour.creneaux, { imp_rdv_stu_f1: { debut: 660, fin: 780 }, imp_rdv_stu_f2: { debut: 690, fin: 750 } });
  assert.equal(jour.source, 'import');
  // un RDV annulé n'est jamais dans l'index
  assert.ok(!parId(p.collections.rdvStudioJours)['2027-01-10']);
  // l'anti-chevauchement existant refuse maintenant un nouveau créneau sur ce jour
  const liste = Object.entries(jour.creneaux).map(([id, c]) => ({ id, date: jour.id, debut: c.debut, fin: c.fin, statut: 'confirme' }));
  assert.ok(conflitRdv({ date: '2027-01-05', heure: '12:00', dureeMin: 60 }, liste, { dureeDefautMin: 90 }));
  assert.equal(conflitRdv({ date: '2027-01-05', heure: '13:00', dureeMin: 60 }, liste, { dureeDefautMin: 90 }), null);
});

test('« un seul par jour » du studio importé : deux RDV le même jour sont signalés', () => {
  const t = JSON.parse(texte);
  t.globalConfig.ext.studioSettings.onePerDay = true;
  const p = plan({}, JSON.stringify(t));
  assert.equal(p.collections.studioReglages[0].unParJour, true);
  assert.ok(p.rapport.studio.chevauchements.some((c) => c.jour === '2027-01-05'));
});

// ---------------------------------------------------------------- idempotence, conflits, aucun écrasement
test('idempotence : tout est déjà présent et identique → rien à écrire (ignorés), aucun conflit', () => {
  const p = plan();
  const e = evaluerStudio(p, existantsDe(plan({}))); // 2e passage identique (now identique ici ; les métadonnées sont ignorées)
  for (const k of ['rdv', 'shootings', 'reglages', 'jours']) {
    assert.equal(e.categories[k].crees, 0, k);
    assert.equal(e.categories[k].conflits, 0, k);
  }
  assert.equal(e.categories.rdv.ignores, 9);
  assert.equal(e.categories.shootings.ignores, 4);
  assert.equal(e.categories.reglages.ignores, 1);
  assert.equal(e.categories.jours.ignores, 6);
  assert.equal(e.categories.versements.ignores, 11);
  assert.equal(e.categories.ventes.ignores, 9);
  assert.deepEqual(Object.values(e.aEcrire).map((l) => l.length), [0, 0, 0, 0]);
  // un second import plus tard (autre heure) reste identique
  const plus_tard = preparerImport(texte, { now: NOW + 86_400_000, uid: 'autre_admin', nomFichier: 'x.json' });
  const e2 = evaluerStudio(plus_tard, existantsDe(p));
  assert.equal(e2.categories.rdv.ignores, 9);
  assert.equal(e2.categories.rdv.conflits, 0);
});

test('conflit : un RDV modifié depuis l\'import n\'est PAS écrasé, il est compté et listé', () => {
  const p = plan();
  const ex = existantsDe(p);
  ex.rdvStudio.get('imp_rdv_stu_t1').note = 'modifié à la main dans le nouveau CRM';
  ex.shootingsStudio.get('imp_sht_sht_2').statut = 'a_faire';
  ex.studioReglages.get('general').ouverture = '10:00';
  ex.ventes.get('ven_stu_t1_0').prixDzd = 1;
  const e = evaluerStudio(p, ex);
  assert.deepEqual(e.categories.rdv.conflitsIds, ['imp_rdv_stu_t1']);
  assert.equal(e.categories.rdv.conflits, 1);
  assert.equal(e.categories.rdv.ignores, 8);
  assert.equal(e.categories.shootings.conflits, 1);
  assert.equal(e.categories.reglages.conflits, 1);
  assert.equal(e.categories.ventes.conflits, 1);
  assert.deepEqual(e.categories.ventes.conflitsIds, ['ven_stu_t1_0']);
  assert.equal(e.aEcrire.rdvStudio.length, 0);                 // rien n'est (ré)écrit
  assert.equal(e.aEcrire.studioReglages.length, 0);
  assert.ok(e.ignorer.ventes.has('ven_stu_t1_0'));             // la vente en conflit sera aussi sautée
});

test('index des jours existant : complété sans toucher aux autres entrées ; entrée différente = conflit ; chevauchement avec un RDV du CRM signalé', () => {
  const p = plan();
  const ex = existantsDe(p, ['rdvStudio', 'shootingsStudio', 'studioReglages']);
  ex.rdvStudioJours = new Map([
    // un RDV créé dans le nouveau CRM le même jour que stu_t1 (07/12), sans chevauchement
    ['2026-12-07', { creneaux: { rdv_app_1: { debut: 900, fin: 960 } }, updatedAt: 1, updatedBy: 'u' }],
    // un RDV créé dans le nouveau CRM qui chevauche stu_f1 / stu_f2 le 05/01/2027
    ['2027-01-05', { creneaux: { rdv_app_2: { debut: 700, fin: 800 } }, updatedAt: 1, updatedBy: 'u' }],
    // l'entrée de stu_t2 existe déjà mais avec d'autres minutes : conflit
    ['2026-12-10', { creneaux: { imp_rdv_stu_t2: { debut: 1, fin: 2 } }, updatedAt: 1, updatedBy: 'u' }],
  ]);
  const e = evaluerStudio(p, ex);
  const jours = parId(e.aEcrire.rdvStudioJours);
  assert.deepEqual(jours['2026-12-07'].creneaux, { rdv_app_1: { debut: 900, fin: 960 }, imp_rdv_stu_t1: { debut: 600, fin: 720 } });
  assert.deepEqual(Object.keys(jours['2027-01-05'].creneaux).sort(), ['imp_rdv_stu_f1', 'imp_rdv_stu_f2', 'rdv_app_2']);
  assert.ok(!jours['2026-12-10']);
  assert.deepEqual(e.categories.jours.conflitsIds, ['2026-12-10']);
  assert.equal(e.categories.jours.conflits, 1);
  assert.equal(e.categories.jours.crees, 5);                   // 2 complétés (07/12, 05/01) + 3 nouveaux (14/12, 15/12, 03/01)
});

test('totaux d\'argent : versements identiques ancien / nouveau, par caisse ; écarts de prix = fiches refusées', () => {
  const p = plan();
  const cmp = Object.fromEntries(p.rapport.studio.comparaison.map((l) => [l.cle, l]));
  for (const k of ['verse_total', 'verse_liquide', 'verse_baridimob', 'verse_usdt']) assert.equal(cmp[k].ecart, 0, k);
  assert.equal(cmp.verse_total.nouveau, 31000);
  assert.equal(cmp.prix_rdv.ecart, -3000);
  assert.equal(cmp.prix_rdv.refuses, 3000);
  assert.ok(p.rapport.studio.comparaison.every((l) => l.explique));
  const anc = totauxAnciens(JSON.parse(texte).globalConfig.ext);
  assert.equal(anc.rdv.nb, 13);
});

test('rapport texte : compteurs par catégorie, aucun nom de client ni de téléphone', () => {
  const p = plan();
  const t = texteRapport(p);
  assert.match(t, /STUDIO — départ comptable 2027-01-01/);
  assert.match(t, /Rendez-vous : lus 13 · créés 9 · ignorés \(déjà présents, identiques\) 0 · conflits 0 · refusés 4/);
  assert.match(t, /Shootings produits : lus 6 · créés 4/);
  assert.match(t, /Chevauchements dans l'ancien CRM : 1/);
  const studio = t.slice(t.indexOf('STUDIO —'));
  for (const interdit of ['Zinnia', 'Mirabelle', 'Lune', '0555', '661']) assert.ok(!studio.includes(interdit), interdit);
});

// ---------------------------------------------------------------- écriture sans écrasement
function fauxDepot(initial = {}) {
  const store = new Map(Object.entries(initial));
  const ecrits = [];
  let n = 0;
  const deps = {
    uid: () => UID,
    now: () => NOW + 1000,
    nouvelId: (p) => `${p}_${String(++n).padStart(16, '0')}`,
    async lireReglages() { return store.get('settings/general') ?? null; },
    async ecrireReglages(doc) { store.set('settings/general', structuredClone(doc)); },
    async ecrireLot(col, docs) { for (const d of docs) { ecrits.push(`${col}/${d.id}`); store.set(`${col}/${d.id}`, structuredClone(d)); } },
    async lireDocs(col, ids) { return new Map(ids.filter((i) => store.has(`${col}/${i}`)).map((i) => [i, store.get(`${col}/${i}`)])); },
    async creerImport(data, id) { store.set(`imports/${id}`, { ...data }); },
    async majImport(id, patch) { Object.assign(store.get(`imports/${id}`), patch); },
    async recalculerSoldesClients() { return { corriges: 0 }; },
  };
  return { store, ecrits, deps };
}

test('écriture : 1er passage crée tout, 2e passage n\'écrit AUCUN document studio ; un document modifié n\'est jamais écrasé', async () => {
  const { store, ecrits, deps } = fauxDepot();
  const p = plan();
  const r1 = await ecrireImport(p, { remplacerCaisses: true }, deps);
  assert.equal(r1.categoriesStudio.rdv.crees, 9);
  assert.equal(r1.categoriesStudio.jours.crees, 6);
  assert.equal(ecrits.filter((x) => x.startsWith('rdvStudio/')).length, 9);
  assert.equal(store.get('rdvStudio/imp_rdv_stu_t1').versements.length, 2);
  assert.equal(store.get('imports/' + r1.idImport).studio.rdv.crees, 9);
  // l'équipe modifie un RDV et un shooting dans le nouveau CRM, et crée un RDV le même jour qu'un RDV importé
  store.get('rdvStudio/imp_rdv_stu_t1').note = 'corrigé à la main';
  store.get('shootingsStudio/imp_sht_sht_1').statut = 'shooting_fait';
  store.set('rdvStudioJours/2026-12-07', { ...store.get('rdvStudioJours/2026-12-07'), creneaux: { ...store.get('rdvStudioJours/2026-12-07').creneaux, rdv_app_9: { debut: 900, fin: 960 } } });
  ecrits.length = 0;
  const r2 = await ecrireImport(plan(), { remplacerCaisses: false }, deps);
  assert.equal(r2.categoriesStudio.rdv.conflits, 1);
  assert.equal(r2.categoriesStudio.rdv.ignores, 8);
  assert.equal(r2.categoriesStudio.shootings.conflits, 1);
  assert.equal(store.get('rdvStudio/imp_rdv_stu_t1').note, 'corrigé à la main');
  assert.equal(store.get('shootingsStudio/imp_sht_sht_1').statut, 'shooting_fait');
  // l'index du 07/12 contient toujours l'entrée de l'équipe ET celle de l'import (rien à compléter : identique pour l'import)
  assert.ok(store.get('rdvStudioJours/2026-12-07').creneaux.rdv_app_9);
  assert.equal(ecrits.filter((x) => /^(rdvStudio|shootingsStudio|studioReglages|rdvStudioJours)\//.test(x)).length, 0);
  assert.equal(ecrits.filter((x) => /^(ventes|encaissements)\/(ven|enc)_(stu|sht)_/.test(x)).length, 0); // ni vente ni encaissement studio réécrits
  assert.equal(store.get('imports/' + r2.idImport).studio.rdv.conflits, 1);
});

test('écriture : un jour déjà écrit mais incomplet est complété (nouvelle entrée), jamais remplacé', async () => {
  const { store, deps } = fauxDepot();
  await ecrireImport(plan(), { remplacerCaisses: true }, deps);
  store.set('rdvStudioJours/2027-01-05', { creneaux: { imp_rdv_stu_f1: { debut: 660, fin: 780 }, rdv_app_2: { debut: 1000, fin: 1040 } }, source: 'import', updatedAt: 1, updatedBy: 'x' });
  store.delete('rdvStudio/imp_rdv_stu_f2');
  const r = await ecrireImport(plan(), {}, deps);
  assert.equal(r.categoriesStudio.rdv.crees, 1);                 // stu_f2 manquait : recréé
  assert.deepEqual(Object.keys(store.get('rdvStudioJours/2027-01-05').creneaux).sort(), ['imp_rdv_stu_f1', 'imp_rdv_stu_f2', 'rdv_app_2']);
});
