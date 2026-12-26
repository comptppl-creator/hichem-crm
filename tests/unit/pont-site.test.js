// Pont du site de réservation du studio — logique pure (aucune donnée réelle : noms et numéros inventés).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  commandeDepuis, lignesPlanning, conflitSite, resteSite, prestationRendue, etatLiaison, clientsParTelephone, alertesSite,
  autresServices, reglagesSite, configFirebaseSite, msDeHorodatage, libelleVenteSite, jourVente, jourOuvert, delaiDepasse,
  idEncaissementAcompte, idVente, prefixeReste, commandeRecente,
} from '../../src/core/pont-site.js';
import { msDe } from '../../src/core/dates.js';

const T0 = msDe('2026-12-30', '08:00');
const brute = (o = {}) => ({
  status: 'confirmed', ref: 'STU-2026-000001', customer: { name: 'Client Test', phone: '0555 12 34 56' },
  deposit: { amount: 1000, at: { toMillis: () => msDe('2026-12-29', '10:00') } },
  holdExpiresAt: null, createdAt: { seconds: Math.floor(msDe('2026-12-28', '09:00') / 1000) },
  pricing: { total: 5000, lines: [{ service: 'studio', label: 'Location studio', price: 5000, booking: { date: '2026-12-31', start: '10:00', durationMinutes: 120 } }] },
  ...o,
});
const cmd = (id = 'abc123', o = {}) => commandeDepuis(id, brute(o));

test('commandeDepuis : lit les champs génériques, arrondit, accepte les horodatages Firestore', () => {
  const c = cmd('Cmd_01');
  assert.equal(c.id, 'Cmd_01');
  assert.equal(c.statut, 'confirmed');
  assert.equal(c.totalDzd, 5000);
  assert.equal(c.acompteDzd, 1000);
  assert.equal(c.acompteLe, msDe('2026-12-29', '10:00'));
  assert.equal(c.creeLe, msDe('2026-12-28', '09:00'));
  assert.equal(c.client.cle, '555123456');
  assert.deepEqual(c.lignes[0].rdv, { date: '2026-12-31', heure: '10:00', debut: 600, dureeMin: 120, fin: 720 });
});

test('commandeDepuis : id illisible → null ; statut inconnu → « autre » ; prix sur devis → null', () => {
  assert.equal(commandeDepuis('a/b', brute()), null);
  assert.equal(commandeDepuis('', brute()), null);
  assert.equal(commandeDepuis('x'.repeat(91), brute()), null);
  assert.equal(commandeDepuis('ok1', brute({ status: 'bizarre' })).statut, 'autre');
  const devis = commandeDepuis('ok2', brute({ pricing: { total: null, lines: [{ service: 'ad', label: 'Pub', price: null }] } }));
  assert.equal(devis.totalDzd, null);
  assert.equal(devis.lignes[0].prixDzd, null);
  assert.equal(devis.lignes[0].rdv, null);
});

test('commandeDepuis : durée absente = 60 min ; fin plafonnée à minuit ; booking illisible = pas de créneau ; données vides sans erreur', () => {
  const c = commandeDepuis('ok3', brute({ pricing: { total: 100, lines: [
    { service: 'studio', price: 100, booking: { date: '2026-12-31', start: '23:30' } },
    { service: 'studio', price: 0, booking: { date: 'pas-un-jour', start: '10:00' } },
  ] } }));
  assert.equal(c.lignes[0].rdv.dureeMin, 60);
  assert.equal(c.lignes[0].rdv.fin, 1440);
  assert.equal(c.lignes[1].rdv, null);
  const vide = commandeDepuis('ok4', null);
  assert.equal(vide.statut, 'autre');
  assert.equal(vide.acompteDzd, 0);
  assert.deepEqual(vide.lignes, []);
});

test('msDeHorodatage : nombre, Timestamp, secondes, absent', () => {
  assert.equal(msDeHorodatage(1_800_000_000_000), 1_800_000_000_000);
  assert.equal(msDeHorodatage({ toMillis: () => 5 }), 5);
  assert.equal(msDeHorodatage({ seconds: 2, nanoseconds: 500_000_000 }), 2500);
  assert.equal(msDeHorodatage(null), 0);
  assert.equal(msDeHorodatage('x'), 0);
});

test('lignesPlanning : une ligne par location, annulées exclues, statut confirmé / terminé / attente, payé = acompte + restes', () => {
  const l1 = cmd('c1');
  const l2 = cmd('c2', { status: 'pending', deposit: null });
  const l3 = cmd('c3', { status: 'cancelled' });
  const l4 = cmd('c4', { status: 'done' });
  const lignes = lignesPlanning([l1, l2, l3, l4], new Map([['c1', { clientId: 'cli_x', restesDzd: 500 }]]), T0);
  assert.deepEqual(lignes.map((l) => [l.orderId, l.statut]), [['c1', 'confirme'], ['c2', 'attente'], ['c4', 'termine']]);
  assert.equal(lignes[0].id, 'site_c1_0');
  assert.equal(lignes[0].clientId, 'cli_x');
  assert.deepEqual(lignes[0].versements, [{ montantDzd: 1500 }]);
  assert.equal(lignes[1].versements.length, 0);
  assert.equal(lignes[0].site, true);
});

test('lignesPlanning : l\'acompte n\'est compté que sur la première ligne ; délai dépassé signalé', () => {
  const c = commandeDepuis('c5', brute({ status: 'pending', holdExpiresAt: { toMillis: () => T0 - 1000 }, pricing: { total: 9000, lines: [
    { service: 'studio', price: 4000, booking: { date: '2026-12-31', start: '09:00', durationMinutes: 60 } },
    { service: 'studio', price: 5000, booking: { date: '2027-01-02', start: '09:00', durationMinutes: 60 } },
  ] } }));
  const l = lignesPlanning([c], new Map(), T0);
  assert.equal(l.length, 2);
  assert.equal(l[0].versements[0].montantDzd, 1000);
  assert.equal(l[1].versements.length, 0);
  assert.equal(l[0].expire, true);
  assert.equal(delaiDepasse(c, T0), true);
  assert.equal(delaiDepasse(c, T0 - 5000), false);
});

test('conflitSite : chevauchement refusé, bout à bout permis, autre jour libre, annulée sans effet, un par jour', () => {
  const lignes = lignesPlanning([cmd('c1'), cmd('c3', { status: 'cancelled' }), cmd('c2', { status: 'pending' })], new Map(), T0);
  assert.equal(conflitSite({ date: '2026-12-31', heure: '11:00', dureeMin: 60 }, lignes)?.orderId, 'c1');
  assert.equal(conflitSite({ date: '2026-12-31', heure: '12:00', dureeMin: 60 }, lignes), null, 'bout à bout');
  assert.equal(conflitSite({ date: '2026-12-31', heure: '08:00', dureeMin: 120 }, lignes), null, 'finit à 10:00');
  assert.equal(conflitSite({ date: '2026-12-31', heure: '09:00', dureeMin: 61 }, lignes)?.orderId, 'c1');
  assert.equal(conflitSite({ date: '2027-01-01', heure: '10:00', dureeMin: 60 }, lignes), null);
  const seul = lignesPlanning([cmd('c3', { status: 'cancelled' })], new Map(), T0);
  assert.equal(conflitSite({ date: '2026-12-31', heure: '10:00', dureeMin: 60 }, seul), null, 'annulée = créneau libre');
  assert.ok(conflitSite({ date: '2026-12-31', heure: '18:00', dureeMin: 60 }, lignes, { unParJour: true }), 'un seul par jour');
  assert.equal(conflitSite({ date: 'x', heure: '10:00', dureeMin: 60 }, lignes), null);
});

test('resteSite : total − acompte − restes ; devis = null ; jamais négatif', () => {
  const c = cmd('c1');
  assert.equal(resteSite(c, null), 4000);
  assert.equal(resteSite(c, { restesDzd: 1500 }), 2500);
  assert.equal(resteSite(c, { restesDzd: 99999 }), 0);
  assert.equal(resteSite(commandeDepuis('d', brute({ pricing: { total: null, lines: [] } })), null), null);
});

test('prestationRendue : terminée, ou confirmée dont tous les créneaux de studio sont passés ; mixte = seulement terminée', () => {
  const c = cmd('c1');                                      // 31/12 10:00-12:00 (heure d'Alger)
  assert.equal(prestationRendue(c, msDe('2026-12-31', '11:59')), false);
  assert.equal(prestationRendue(c, msDe('2026-12-31', '12:00')), true);
  assert.equal(prestationRendue(cmd('c2', { status: 'done' }), T0), true);
  assert.equal(prestationRendue(cmd('c3', { status: 'pending' }), msDe('2027-02-01')), false);
  const mixte = commandeDepuis('m', brute({ pricing: { total: 9000, lines: [
    { service: 'studio', price: 5000, booking: { date: '2026-12-31', start: '10:00', durationMinutes: 60 } },
    { service: 'video', label: 'Vidéo', price: 4000 },
  ] } }));
  assert.equal(prestationRendue(mixte, msDe('2027-02-01')), false);
  assert.equal(prestationRendue({ ...mixte, statut: 'done' }, T0), true);
});

test('jourVente / jourOuvert', () => {
  assert.equal(jourVente(cmd('c1'), '2027-01-05'), '2026-12-31');
  assert.equal(jourVente(cmd('c1'), '2026-12-30'), '2026-12-30', 'jamais dans le futur');
  assert.equal(jourOuvert('2026-12-01', '2027-01-01'), '2027-01-01');
  assert.equal(jourOuvert('2027-01-03', '2027-01-01'), '2027-01-03');
  assert.equal(jourOuvert('2027-01-03', null), '2027-01-03');
});

test('etatLiaison : chaque cas de la chaîne acompte → vente', () => {
  const dep = '2027-01-01';
  const apres = msDe('2027-01-05', '12:00');
  const c = (o = {}) => commandeDepuis('c1', brute({ deposit: { amount: 1000, at: msDe('2027-01-02', '10:00') }, ...o }));
  assert.equal(etatLiaison(c({ status: 'pending' }), null, { depuis: dep, now: apres }).etat, 'sans_effet');
  assert.equal(etatLiaison(c({ status: 'cancelled' }), null, { depuis: dep, now: apres }).etat, 'sans_effet');
  assert.equal(etatLiaison(c({ deposit: null }), null, { depuis: dep, now: apres }).etat, 'sans_effet');
  const devis = c({ pricing: { total: null, lines: [{ service: 'studio', price: null, booking: { date: '2026-12-31', start: '10:00', durationMinutes: 60 } }] } });
  assert.equal(etatLiaison(devis, null, { depuis: dep, now: apres }).etat, 'client_a_relier', 'devis avec acompte payé : à relier');
  assert.equal(etatLiaison(devis, { clientId: 'cli_x', acompteDzd: null, venteDzd: null }, { depuis: dep, now: apres }).etape, 'acompte');
  assert.deepEqual(etatLiaison(devis, { clientId: 'cli_x', acompteDzd: 1000, venteDzd: null }, { depuis: dep, now: apres }), { etat: 'a_jour', etape: null, ecarts: [] }, 'pas de vente sans prix');
  assert.deepEqual(etatLiaison(devis, { clientId: 'cli_x', acompteDzd: 1000, venteDzd: 9000 }, { depuis: dep, now: apres }).ecarts, [], 'prix saisi à la main : pas un écart');
  const ancien = c({ deposit: { amount: 1000, at: msDe('2026-12-20', '10:00') } });
  assert.equal(etatLiaison(ancien, null, { depuis: dep, now: apres }).etat, 'ancienne', 'avant le nouveau départ');
  assert.equal(etatLiaison(c(), null, { depuis: dep, now: apres }).etat, 'client_a_relier');
  assert.equal(etatLiaison(c(), { clientId: 'cli_x', acompteDzd: null, venteDzd: null }, { depuis: dep, now: apres }).etape, 'acompte');
  // créneau 31/12 : déjà passé le 05/01 → vente à faire
  const passe = c();
  assert.equal(etatLiaison(passe, { clientId: 'cli_x', acompteDzd: 1000, venteDzd: null }, { depuis: dep, now: apres }).etape, 'vente');
  // créneau futur : rien tant que ce n'est pas rendu
  const futur = c({ pricing: { total: 5000, lines: [{ service: 'studio', price: 5000, booking: { date: '2027-02-01', start: '10:00', durationMinutes: 60 }}] } });
  assert.equal(etatLiaison(futur, { clientId: 'cli_x', acompteDzd: 1000, venteDzd: null }, { depuis: dep, now: apres }).etat, 'a_jour');
  assert.equal(etatLiaison(passe, { clientId: 'cli_x', acompteDzd: 1000, venteDzd: 5000 }, { depuis: dep, now: apres }).etat, 'a_jour');
});

test('etatLiaison : écarts signalés, jamais corrigés seuls ; annulée après acompte', () => {
  const dep = '2027-01-01';
  const apres = msDe('2027-01-05', '12:00');
  const c = commandeDepuis('c1', brute({ deposit: { amount: 1500, at: msDe('2027-01-02', '10:00') }, pricing: { total: 6000, lines: [] } }));
  const e = etatLiaison(c, { clientId: 'cli_x', acompteDzd: 1000, venteDzd: 5000 }, { depuis: dep, now: apres });
  assert.deepEqual(e.ecarts, ['acompte', 'prix']);
  assert.equal(e.etape, null, 'ni correction automatique ni nouvelle vente');
  const annulee = commandeDepuis('c2', brute({ status: 'cancelled' }));
  assert.deepEqual(etatLiaison(annulee, { clientId: 'x', acompteDzd: 1000, venteDzd: null }, { depuis: dep, now: apres }).ecarts, ['annulee_apres_acompte']);
});

test('une acompte déjà enregistré reste enregistré même si le « nouveau départ » est recalé après', () => {
  const c = commandeDepuis('c1', brute({ deposit: { amount: 1000, at: msDe('2026-12-20', '10:00') } }));
  const e = etatLiaison(c, { clientId: 'cli_x', acompteDzd: 1000, venteDzd: null }, { depuis: '2027-01-01', now: msDe('2027-01-05') });
  assert.notEqual(e.etat, 'ancienne');
});

test('clientsParTelephone : 9 derniers chiffres, formats variés, archivés exclus, jamais de correspondance sur numéro vide', () => {
  const clients = [
    { id: 'a', nom: 'A', telKey: '555123456' },
    { id: 'b', nom: 'B', telephone: '+213 555 12 34 56' },
    { id: 'c', nom: 'C', telKey: '555123456', archive: true },
    { id: 'd', nom: 'D', telKey: '661000000' },
    { id: 'e', nom: 'E', telKey: '' },
  ];
  assert.deepEqual(clientsParTelephone(clients, '0555 12 34 56').map((c) => c.id), ['a', 'b']);
  assert.deepEqual(clientsParTelephone(clients, '00213555123456').map((c) => c.id), ['a', 'b']);
  assert.deepEqual(clientsParTelephone(clients, ''), []);
  assert.deepEqual(clientsParTelephone(clients, '12345'), []);
});

test('alertesSite : attente, délai dépassé, annulée par le client (7 j ou acompte à rembourser), clés stables', () => {
  const now = T0;
  const attente = cmd('c1', { status: 'pending', deposit: null });
  const delai = cmd('c2', { status: 'pending', deposit: null, holdExpiresAt: { toMillis: () => now - 1000 } });
  const annRecente = cmd('c3', { status: 'cancelled', deposit: null, cancelledBy: 'client', cancelledAt: { toMillis: () => now - 86400000 } });
  const annVieille = cmd('c4', { status: 'cancelled', deposit: null, cancelledBy: 'client', cancelledAt: { toMillis: () => now - 30 * 86400000 } });
  const annRemb = cmd('c5', { status: 'cancelled', cancelledBy: 'client', cancelledAt: { toMillis: () => now - 30 * 86400000 } });
  const annRembOk = cmd('c6', { status: 'cancelled', cancelledBy: 'client', refund: { amount: 1000 }, cancelledAt: { toMillis: () => now - 30 * 86400000 } });
  const annEquipe = cmd('c7', { status: 'cancelled', cancelledBy: 'staff', cancelledAt: { toMillis: () => now - 86400000 } });
  const a = alertesSite({ commandes: [attente, delai, annRecente, annVieille, annRemb, annRembOk, annEquipe], etat: 'actif', now, today: '2026-12-30' });
  const cles = a.map((x) => `${x.type}:${x.refId}`).sort();
  assert.deepEqual(cles, ['site_annulee:c3', 'site_attente:c1', 'site_delai:c2', 'site_rembourser:c5']);
  assert.equal(a.find((x) => x.type === 'site_delai').niveau, 'urgent');
  assert.equal(a.find((x) => x.type === 'site_attente').niveau, 'attention');
  assert.equal(a.find((x) => x.type === 'site_rembourser').vars.acompteDzd, 1000);
  // Remboursée sur le site mais acompte encore enregistré dans le CRM : à saisir, même après 7 jours
  const liaisons = new Map([[annRembOk.id, { clientId: 'x', acompteDzd: 1000, venteDzd: null, restesDzd: 0, nbRestes: 0 }]]);
  const b = alertesSite({ commandes: [annRembOk], liaisons, etat: 'actif', now: now + 30 * 86_400_000, today: '2027-01-29' });
  assert.deepEqual(b.map((x) => [x.type, x.vars.acompteDzd]), [['site_rembourse_crm', 1000]]);
  // même entrée → mêmes clés (stabilité)
  assert.deepEqual(alertesSite({ commandes: [attente, delai], etat: 'actif', now, today: '2026-12-30' }).map((x) => x.refId),
    alertesSite({ commandes: [attente, delai], etat: 'actif', now: now + 60000, today: '2026-12-30' }).map((x) => x.refId));
});

test('alertesSite : client à relier et écart ; site non relié réservé à l\'admin ; inactif = rien', () => {
  const now = msDe('2027-01-05', '12:00');
  const c = commandeDepuis('c1', brute({ deposit: { amount: 1000, at: msDe('2027-01-02', '10:00') } }));
  const a = alertesSite({ commandes: [c], etat: 'actif', now, today: '2027-01-05', depuis: '2027-01-01' });
  assert.deepEqual(a.map((x) => x.type), ['site_relier']);
  const liaisons = new Map([['c1', { clientId: 'cli_x', acompteDzd: 900, venteDzd: null }]]);
  const b = alertesSite({ commandes: [c], liaisons, etat: 'actif', now, today: '2027-01-05', depuis: '2027-01-01' });
  assert.deepEqual(b.map((x) => x.type), ['site_ecart']);
  assert.equal(alertesSite({ commandes: [c], etat: 'non_relie', now, today: '2027-01-05' }).length, 0, 'équipe : rien');
  assert.equal(alertesSite({ commandes: [c], etat: 'non_relie', now, today: '2027-01-05', estAdmin: true })[0].type, 'site_non_relie');
  assert.equal(alertesSite({ commandes: [c], etat: 'refuse', now, today: '2027-01-05' })[0].type, 'site_non_relie', 'compte refusé : tout le monde');
  assert.deepEqual(alertesSite({ commandes: [c], etat: 'inactif', now, today: '2027-01-05' }), []);
  assert.deepEqual(alertesSite({ commandes: [c], etat: 'actif', now, today: 'pas-un-jour' }), []);
});

test('autresServices : seulement les commandes ouvertes avec un service autre que le studio', () => {
  const mixte = commandeDepuis('m', brute({ pricing: { total: 9000, lines: [
    { service: 'studio', price: 5000, booking: { date: '2026-12-31', start: '10:00', durationMinutes: 60 } },
    { service: 'video', label: 'Vidéo', price: 4000 },
  ] } }));
  const studio = cmd('s1');
  const annulee = commandeDepuis('x', brute({ status: 'cancelled', pricing: { total: 1, lines: [{ service: 'ad', price: null }] } }));
  const r = autresServices([mixte, studio, annulee]);
  assert.equal(r.length, 1);
  assert.equal(r[0].commande.id, 'm');
  assert.deepEqual(r[0].lignes.map((l) => l.service), ['video']);
});

test('reglagesSite : vide par défaut, complète seulement avec les 4 champs, caisse limitée à liquide / baridimob', () => {
  const vide = reglagesSite({});
  assert.equal(vide.complete, false);
  assert.equal(vide.caisseAcompte, 'baridimob');
  assert.equal(reglagesSite(null).complete, false);
  const r = reglagesSite({ siteStudio: { apiKey: ' k1 ', authDomain: 'a.example', projectId: 'p1', appId: '1:2:web:3', caisseAcompte: 'usdt', adresseEquipe: 'https://x.example/' } });
  assert.equal(r.complete, true);
  assert.equal(r.apiKey, 'k1');
  assert.equal(r.caisseAcompte, 'baridimob', 'usdt refusé : repli');
  assert.deepEqual(Object.keys(configFirebaseSite(r)), ['apiKey', 'authDomain', 'projectId', 'appId']);
  assert.equal(reglagesSite({ siteStudio: { apiKey: 'k', authDomain: 'a', projectId: 'p' } }).complete, false);
  assert.equal(reglagesSite({ siteStudio: { caisseAcompte: 'liquide' } }).caisseAcompte, 'liquide');
});

test('identifiants déterministes et libellés bornés', () => {
  assert.equal(idEncaissementAcompte('abc'), 'site_abc');
  assert.equal(idVente('abc'), 'site_abc');
  assert.equal(prefixeReste('abc'), 'site_abc_r');
  const c = commandeDepuis('z'.repeat(20), brute({ ref: 'R'.repeat(60) }));
  assert.ok(libelleVenteSite(c).length <= 80);
  assert.ok(idEncaissementAcompte('z'.repeat(90)).length <= 100);
});

// ---- Réglages « siteStudio » (validation) et alertes automatiques du site (§39) ----
import { validerReglages } from '../../src/core/validation.js';
import { DEFAUTS_REGLAGES } from '../../src/core/constants.js';
import { alertesAutomatiques } from '../../src/core/alertes.js';
import { alertesSite as _alertesSite, commandeDepuis as _cmd } from '../../src/core/pont-site.js';

test('siteStudio : vide par défaut et valide ; valeurs invalides refusées', () => {
  assert.deepEqual(DEFAUTS_REGLAGES.siteStudio, { apiKey: '', authDomain: '', projectId: '', appId: '', caisseAcompte: 'baridimob', adresseEquipe: '' });
  assert.equal(validerReglages({ siteStudio: DEFAUTS_REGLAGES.siteStudio }).ok, true);
  const bon = { apiKey: 'cle-factice-0123', authDomain: 'projet-factice.exemple.test', projectId: 'projet-factice', appId: '1:123:web:abcdef', caisseAcompte: 'liquide', adresseEquipe: '' };
  assert.equal(validerReglages({ siteStudio: bon }).ok, true);
  for (const mauvais of [{ ...bon, projectId: 'X' }, { ...bon, caisseAcompte: 'usdt' }, { ...bon, authDomain: 'a b' }, { ...bon, adresseEquipe: 'http://x.test' }]) {
    assert.equal(validerReglages({ siteStudio: mauvais }).ok, false);
  }
});

test('alertesAutomatiques : alertes du site à clés stables, sans doublon', () => {
  const NOW = Date.parse('2026-12-20T10:00:00Z');
  const c = _cmd('cmd1', { status: 'pending', customer: { name: 'Client Test', phone: '0555000000' }, pricing: { lines: [], total: 1000, deposit: 500 }, holdExpiresAt: NOW + 3600000, createdAt: NOW - 1000 });
  const site = _alertesSite({ commandes: [c], liaisons: new Map(), etat: 'actif', now: NOW, today: '2026-12-20', estAdmin: true });
  const base = { today: '2026-12-20', now: NOW, clients: [], operations: [], comptesPub: [], reclamations: [], services: [], reglages: {}, observations: [], site };
  const a = alertesAutomatiques(base).filter((x) => String(x.type).startsWith('site_'));
  const b = alertesAutomatiques(base).filter((x) => String(x.type).startsWith('site_'));
  assert.equal(a.length, 1);
  assert.equal(a[0].type, 'site_attente');
  assert.deepEqual(a.map((x) => x.id), b.map((x) => x.id));
  assert.match(a[0].id, /^auto_site_attente_cmd1$/);
});

test('lignesPlanning : un acompte plus grand que le premier créneau se reporte sur les suivants (reste total juste)', () => {
  const ligne = (date) => ({ service: 'studio', price: 3000, booking: { date, start: '10:00', durationMinutes: 60 } });
  const c = cmd('deux', { deposit: { amount: 4000 }, pricing: { total: 6000, lines: [ligne('2026-12-31'), ligne('2027-01-02')] } });
  assert.deepEqual(lignesPlanning([c], new Map(), T0).map((l) => l.versements), [[{ montantDzd: 3000 }], [{ montantDzd: 1000 }]]);
});

test('commandeRecente : une commande ancienne avec un créneau à venir est encore relue', () => {
  const vieux = { createdAt: msDe('2026-01-05', '10:00'), deposit: { amount: 1000, at: msDe('2026-01-05', '10:00') } };
  assert.equal(commandeRecente(cmd('vieux1', vieux), T0), true);       // créneau du 31/12 à venir
  assert.equal(commandeRecente(cmd('vieux2', { ...vieux, pricing: { total: 100, lines: [] } }), T0), false);
});

test('alertesSite : créneau confirmé sur le site déjà pris par un rendez-vous du CRM', () => {
  const c = commandeDepuis('cfl1', brute({ status: 'confirmed', pricing: { total: 10000, lines: [{ service: 'studio', label: 'Studio', price: 10000, booking: { date: '2027-01-05', start: '11:00', durationMinutes: 60 } }] } }));
  const rdv = { id: 'r1', date: '2027-01-05', heure: '10:00', dureeMin: 120, debut: 600, fin: 720, statut: 'confirme', clientNom: 'Client CRM' };
  const conflits = (rdvCrm, today = '2026-12-30') => alertesSite({ commandes: [c], etat: 'actif', now: T0, today, rdvCrm }).filter((a) => a.type === 'site_conflit');
  assert.equal(conflits([rdv]).length, 1);
  assert.equal(conflits([rdv])[0].vars.autre, 'Client CRM');
  assert.equal(conflits([{ ...rdv, statut: 'annule' }]).length, 0);
  assert.equal(conflits([{ ...rdv, heure: '09:00', debut: 540, fin: 660 }]).length, 0);   // bout à bout : permis
  assert.equal(conflits([rdv], '2027-01-06').length, 0);                                 // passé : plus rien à déplacer
});
