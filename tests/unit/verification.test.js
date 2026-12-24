// Demande de vérification d'un sponsor lancé (D57) : états, ids, anti-doublon, verdicts, alertes. Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ETATS, TRANSITIONS, transitionPermise, idVerification, numeroDe, derniereDemande, etatDemande, idVerificationSuivant, creerDemandeVerification,
  preparerVerificationAuto, sponsorDeOperation, sponsorDeSponsorOuvert, controleurExecutantOk, CIBLAGE_VIDE,
  validerDemandeVerification, validerReponse, evaluerVerification, verdictDe, badgeDemande, alertesVerification, criteresTousOk,
} from '../../src/core/verification.js';
import { alertesAutomatiques } from '../../src/core/alertes.js';

const NOW = Date.UTC(2026, 11, 24, 10, 0, 0);
const cib = { ageMin: 18, ageMax: 45, genre: 'femmes', placements: ['facebook', 'instagram'] };
const sponsor = { id: 'ope_x1', type: 'operation', plateforme: 'meta', compteId: 'act_1', pageId: 'facebook:p1', budgetCrmUsdCents: 5000, dateDebut: '2026-12-20', dateFin: '2026-12-26' };
const client = { id: 'cli_1', nom: 'Client Test' };
const creer = (existantes = [], over = {}) => creerDemandeVerification({ sponsor, client, ciblage: cib, uid: 'u_douaa', now: NOW, existantes, ...over });
const reponse = (doc, over) => ({ ...doc, ...over });

test('états et transitions : en_attente → en_cours → verifie | ecart ; en_cours peut revenir ; verdict définitif', () => {
  assert.deepEqual(ETATS, ['en_attente', 'en_cours', 'verifie', 'ecart']);
  assert.ok(transitionPermise('en_attente', 'en_cours'));
  assert.ok(transitionPermise('en_attente', 'verifie'));
  assert.ok(transitionPermise('en_attente', 'ecart'));
  assert.ok(transitionPermise('en_cours', 'en_attente'));
  assert.ok(transitionPermise('en_cours', 'verifie'));
  assert.equal(transitionPermise('verifie', 'ecart'), false);
  assert.equal(transitionPermise('ecart', 'en_attente'), false);
  assert.equal(transitionPermise('en_attente', 'en_attente'), false);
  assert.deepEqual(TRANSITIONS.verifie, []);
});

test('ids : ver_{sponsorId} puis ver_{sponsorId}_{n} (n ≥ 2) ; numeroDe inverse', () => {
  assert.equal(idVerification('ope_x1'), 'ver_ope_x1');
  assert.equal(idVerification('ope_x1', 1), 'ver_ope_x1');
  assert.equal(idVerification('ope_x1', 2), 'ver_ope_x1_2');
  assert.equal(idVerification('ope_x1', 12), 'ver_ope_x1_12');
  assert.throws(() => idVerification('a/b'));
  assert.throws(() => idVerification('ope_x1', 0));
  assert.equal(numeroDe('ver_ope_x1', 'ope_x1'), 1);
  assert.equal(numeroDe('ver_ope_x1_3', 'ope_x1'), 3);
  assert.equal(numeroDe('ver_ope_x1_1', 'ope_x1'), null);
  assert.equal(numeroDe('ver_autre', 'ope_x1'), null);
});

test('anti-doublon : une seule demande ACTIVE ; après verdict, la suivante prend le numéro suivant', () => {
  assert.deepEqual({ ...etatDemande([], 'ope_x1'), derniere: null }, { peutDemander: true, motif: null, etat: null, id: 'ver_ope_x1', n: 1, derniere: null });
  const d1 = { id: 'ver_ope_x1', sponsorId: 'ope_x1', etat: 'en_attente', demandeLe: 1 };
  assert.equal(etatDemande([d1], 'ope_x1').peutDemander, false);
  assert.equal(etatDemande([d1], 'ope_x1').motif, 'deja_demandee');
  assert.equal(etatDemande([{ ...d1, etat: 'en_cours' }], 'ope_x1').peutDemander, false);
  const j1 = { ...d1, etat: 'ecart' };
  const e2 = etatDemande([j1], 'ope_x1');
  assert.equal(e2.peutDemander, true);
  assert.equal(e2.id, 'ver_ope_x1_2');
  const d2 = { id: 'ver_ope_x1_2', sponsorId: 'ope_x1', etat: 'en_attente', demandeLe: 2 };
  assert.equal(etatDemande([j1, d2], 'ope_x1').peutDemander, false);
  assert.equal(etatDemande([d2, j1], 'ope_x1').derniere.id, 'ver_ope_x1_2');
  assert.equal(etatDemande([{ ...d2, etat: 'verifie' }, j1], 'ope_x1').id, 'ver_ope_x1_3');
  // autre sponsor ignoré
  assert.equal(etatDemande([{ id: 'ver_ope_y', sponsorId: 'ope_y', etat: 'en_attente' }], 'ope_x1').peutDemander, true);
  assert.throws(() => creer([d1]), /deja_demandee/);
});

test('creerDemandeVerification : champs exacts, ciblage 4 champs, facultatifs seulement si présents', () => {
  const { id, doc } = creer();
  assert.equal(id, 'ver_ope_x1');
  assert.deepEqual(Object.keys(doc).sort(), ['budgetCrmUsdCents', 'ciblageAttendu', 'clientId', 'clientNom', 'compteId', 'dateDebut', 'dateFin', 'demandeLe', 'demandePar', 'etat', 'pageId', 'plateforme', 'source', 'sponsorId', 'type']);
  assert.equal(doc.etat, 'en_attente');
  assert.equal(doc.source, 'crm');
  assert.equal(doc.demandePar, 'u_douaa');
  assert.deepEqual(Object.keys(doc.ciblageAttendu).sort(), ['ageMax', 'ageMin', 'genre', 'placements']);
  assert.equal(validerDemandeVerification(doc, id, { now: NOW }).ok, true);
  const nu = creer([], { sponsor: { id: 'so_9', type: 'sponsorOuvert', plateforme: 'tiktok', dateDebut: '2026-12-01', dateFin: null } });
  assert.equal(nu.doc.dateFin, null);
  assert.equal('budgetCrmUsdCents' in nu.doc, false);
  assert.equal(validerDemandeVerification(nu.doc, nu.id, { now: NOW }).ok, true);
  assert.throws(() => creer([], { ciblage: { ...cib, ageMin: 3 } }), /ciblage_invalide/);
});

test('validerDemandeVerification : refuse champs de réponse, état ≠ en_attente, id incohérent, instants, plateforme', () => {
  const { id, doc } = creer();
  const code = (d, i = id) => validerDemandeVerification(d, i, { now: NOW }).erreurs.map((e) => `${e.champ}:${e.code}`);
  assert.ok(code({ ...doc, verdict: 'ok' }).includes('verdict:champ_reponse_interdit'));
  assert.ok(code({ ...doc, verifiePar: 'u_assistant' }).includes('verifiePar:champ_reponse_interdit'));
  assert.ok(code({ ...doc, etat: 'verifie' }).includes('etat:etat_initial_interdit'));
  assert.ok(code(doc, 'ver_autre').includes('id:id_incoherent'));
  assert.ok(code({ ...doc, plateforme: 'autre' }).includes('plateforme:valeur_inconnue'));
  assert.ok(code({ ...doc, demandeLe: 5 }).includes('demandeLe:instant_invalide'));
  assert.ok(code({ ...doc, demandeLe: NOW + 3_600_000 }).includes('demandeLe:instant_invalide'));
  assert.ok(code({ ...doc, dateFin: '2026-12-01' }).includes('dateFin:avant_debut'));
  assert.ok(code({ ...doc, ciblageAttendu: { ...doc.ciblageAttendu, note: 'x' } }).includes('ciblageAttendu:invalide'));
  const { source, ...sans } = doc;
  assert.ok(code(sans).includes('source:obligatoire'));
});

test('evaluerVerification : tout conforme → verifie/ok ; un écart → ecart/a_corriger avec détail', () => {
  const { doc } = creer();
  const bon = { budgetUsdCents: 5000, dateDebut: '2026-12-20', dateFin: '2026-12-26', ...cib };
  const r = evaluerVerification(doc, bon);
  assert.equal(r.verdict, 'ok');
  assert.equal(r.etat, 'verifie');
  assert.equal(criteresTousOk(r.criteres), true);
  const budget = evaluerVerification(doc, { ...bon, budgetUsdCents: 6000 });
  assert.equal(budget.etat, 'ecart');
  assert.equal(budget.criteres.budget.ecart, 1000);
  const dates = evaluerVerification(doc, { ...bon, dateFin: '2026-12-30' });
  assert.equal(dates.criteres.dates.ok, false);
  const cibl = evaluerVerification(doc, { ...bon, genre: 'tous', placements: ['facebook'] });
  assert.equal(cibl.criteres.ciblage.ok, false);
  assert.equal(cibl.criteres.ciblage.ecarts.length, 2);
  assert.equal(verdictDe(cibl.criteres), 'a_corriger');
  // budget absent côté CRM ou plateforme : jamais « ok » par défaut
  assert.equal(evaluerVerification({ ...doc, budgetCrmUsdCents: undefined }, bon).etat, 'ecart');
});

test('validerReponse : prise en charge, abandon, verdict cohérent ; champs figés ; verdict définitif', () => {
  const { id, doc } = creer();
  const ancien = { ...doc };
  const prise = reponse(doc, { etat: 'en_cours', priseEnChargeLe: NOW });
  assert.equal(validerReponse(ancien, prise, { now: NOW }).ok, true);
  assert.equal(validerReponse(ancien, reponse(doc, { etat: 'en_cours' }), { now: NOW }).ok, false);   // priseEnChargeLe obligatoire
  assert.equal(validerReponse(prise, { ...prise, etat: 'en_attente' }, { now: NOW }).ok, true);          // abandon : retour en_attente (priseEnChargeLe reste)
  const bon = evaluerVerification(doc, { budgetUsdCents: 5000, dateDebut: '2026-12-20', dateFin: '2026-12-26', ...cib });
  const verifie = reponse(prise, { etat: 'verifie', verifieLe: NOW, verifiePar: 'u_assistant', criteres: bon.criteres, verdict: 'ok', note: 'Tout est conforme.' });
  assert.equal(validerReponse(prise, verifie, { now: NOW }).ok, true);
  const direct = reponse(doc, { etat: 'verifie', verifieLe: NOW, verifiePar: 'u_assistant', criteres: bon.criteres, verdict: 'ok' });
  assert.equal(validerReponse(ancien, direct, { now: NOW }).ok, true);                                 // direct en_attente → verifie
  // verdict incohérent avec l'état ou les critères
  assert.equal(validerReponse(prise, { ...verifie, verdict: 'a_corriger' }, { now: NOW }).ok, false);
  const mauvais = evaluerVerification(doc, { budgetUsdCents: 1, dateDebut: '2026-12-20', dateFin: '2026-12-26', ...cib });
  assert.equal(validerReponse(prise, { ...verifie, criteres: mauvais.criteres }, { now: NOW }).ok, false);   // « verifie » avec un écart
  const ecart = reponse(prise, { etat: 'ecart', verifieLe: NOW, verifiePar: 'u_assistant', criteres: mauvais.criteres, verdict: 'a_corriger' });
  assert.equal(validerReponse(prise, ecart, { now: NOW }).ok, true);
  assert.equal(validerReponse(prise, { ...ecart, criteres: bon.criteres }, { now: NOW }).ok, false);          // « ecart » sans écart
  // identité figée, note trop longue, verdict définitif
  assert.equal(validerReponse(prise, { ...verifie, clientId: 'autre' }, { now: NOW }).ok, false);
  assert.equal(validerReponse(prise, { ...verifie, note: 'x'.repeat(501) }, { now: NOW }).ok, false);
  assert.equal(validerReponse(verifie, ecart, { now: NOW }).ok, false);
  assert.equal(validerReponse(ecart, ancien, { now: NOW }).ok, false);
  assert.equal(id, 'ver_ope_x1');
});

test('badgeDemande : verdict ok seul donne « vérifié » ; écart = À corriger', () => {
  assert.deepEqual(badgeDemande({ etat: 'verifie' }), { cle: 'verifie', ton: 'bon' });
  assert.deepEqual(badgeDemande({ etat: 'ecart' }), { cle: 'a_corriger', ton: 'danger' });
  assert.equal(badgeDemande({ etat: 'en_attente' }).cle, 'attente');
  assert.equal(badgeDemande({ etat: 'en_cours' }).cle, 'cours');
  assert.equal(badgeDemande(null).cle, 'aucune');
});

test('alertes « À corriger » : dernière demande en écart seulement ; employé = les siennes ; id déterministe', () => {
  const crit = { budget: { ok: false }, dates: { ok: true }, ciblage: { ok: true } };
  const e1 = { id: 'ver_s1', sponsorId: 's1', etat: 'ecart', demandePar: 'u_douaa', clientId: 'c1', clientNom: 'Client A', plateforme: 'meta', type: 'operation', criteres: crit, verifieLe: NOW, demandeLe: 1 };
  const e1bis = { ...e1, id: 'ver_s1_2', etat: 'en_attente', demandeLe: 2, criteres: undefined };   // redemandée : l'ancienne alerte disparaît
  const e2 = { ...e1, id: 'ver_s2', sponsorId: 's2', demandePar: 'u_ryma', clientNom: 'Client B' };
  const ok3 = { ...e1, id: 'ver_s3', sponsorId: 's3', etat: 'verifie', demandeLe: 3 };
  assert.deepEqual(alertesVerification([e1, e1bis, e2, ok3], { estAdmin: true, today: '2026-12-24' }).map((a) => a.sponsorId), ['s2']);
  assert.deepEqual(alertesVerification([e1, e2], { uid: 'u_douaa', today: '2026-12-24' }).map((a) => a.sponsorId), ['s1']);
  assert.deepEqual(alertesVerification([e1, e2], { estAdmin: true, today: '2026-12-24' }).map((a) => a.sponsorId).sort(), ['s1', 's2']);
  assert.deepEqual(alertesVerification([e1], { uid: 'u_ryma', today: '2026-12-24' }), []);
  const auto = alertesAutomatiques({ today: '2026-12-24', now: NOW, verifications: [e1], moi: { uid: 'u_douaa', estAdmin: false } }).filter((a) => a.type === 'verification');
  assert.equal(auto.length, 1);
  assert.equal(auto[0].id, 'auto_verification_s1');
  assert.equal(auto[0].source, 'auto');
  assert.equal(auto[0].niveau, 'urgent');
  assert.equal(auto[0].vars.criteres, 'budget');
  assert.equal(derniereDemande([e1, e1bis], 's1').id, 'ver_s1_2');
});

// -- Création automatique au lancement (D58) ---------------------------------------------------------------------------
const opLancee = { id: 'ope_a1', statut: 'lance', plateforme: 'meta', jourExecution: '2026-12-24', dureeJours: 7, budgetUsdCents: 5000, pageId: 'facebook:p1', comptePubId: 'act_1' };
test('auto : sponsoring lancé Meta/TikTok → infos (fin = début + durée − 1) ; non lancé, autre plateforme → null', () => {
  const s = sponsorDeOperation(opLancee);
  assert.deepEqual([s.type, s.dateDebut, s.dateFin, s.budgetCrmUsdCents, s.compteId], ['operation', '2026-12-24', '2026-12-30', 5000, 'act_1']);
  assert.equal(sponsorDeOperation({ ...opLancee, statut: 'en_attente' }), null);
  assert.equal(sponsorDeOperation({ ...opLancee, plateforme: 'google' }), null);
  assert.equal(sponsorDeOperation({ ...opLancee, jourExecution: null }), null);
  assert.equal(sponsorDeOperation({ ...opLancee, plateforme: 'tiktok' }).plateforme, 'tiktok');
});
test('auto : sponsor ouvert actif → budget du dernier palier ; arrêté / autre plateforme → null', () => {
  const so = { id: 'so_1', statut: 'actif', plateforme: 'tiktok', debut: '2026-12-24', fin: null, paliers: [{ budgetUsdCents: 500 }, { budgetUsdCents: 800 }] };
  const s = sponsorDeSponsorOuvert(so);
  assert.deepEqual([s.type, s.budgetCrmUsdCents, s.dateFin], ['sponsorOuvert', 800, null]);
  assert.equal(sponsorDeSponsorOuvert({ ...so, statut: 'arrete' }), null);
  assert.equal(sponsorDeSponsorOuvert({ ...so, plateforme: 'google' }), null);
});
test('auto : demande en_attente, source crm, controleur assistant, executant = auteur ; ciblage de la fiche sinon vide ; valide', () => {
  const sp = sponsorDeOperation(opLancee);
  const p = preparerVerificationAuto({ sponsor: sp, client, uid: 'u_douaa', now: NOW });
  assert.equal(p.id, 'ver_ope_a1');
  assert.deepEqual([p.doc.etat, p.doc.source, p.doc.demandePar, p.doc.controleur, p.doc.executant], ['en_attente', 'crm', 'u_douaa', 'assistant', 'u_douaa']);
  assert.deepEqual(p.doc.ciblageAttendu, CIBLAGE_VIDE);
  assert.ok(validerDemandeVerification(p.doc, p.id, { now: NOW }).ok);
  const avecFiche = preparerVerificationAuto({ sponsor: sp, client: { ...client, ciblageAttendu: { ...cib, note: 'x' } }, uid: 'u_douaa', now: NOW });
  assert.deepEqual(avecFiche.doc.ciblageAttendu, cib);
  assert.ok(validerDemandeVerification(avecFiche.doc, avecFiche.id, { now: NOW }).ok);
});
test('auto : anti-doublon (active → null) ; après verdict → numéro suivant ; entrées invalides → null sans lever', () => {
  const sp = sponsorDeOperation(opLancee);
  const active = { id: 'ver_ope_a1', sponsorId: 'ope_a1', etat: 'en_cours', demandeLe: 1 };
  assert.equal(preparerVerificationAuto({ sponsor: sp, client, uid: 'u', now: NOW, existantes: [active] }), null);
  const jugee = { ...active, etat: 'ecart' };
  assert.equal(preparerVerificationAuto({ sponsor: sp, client, uid: 'u', now: NOW, existantes: [jugee] }).id, 'ver_ope_a1_2');
  assert.equal(preparerVerificationAuto({ sponsor: null, client, uid: 'u', now: NOW }), null);
  assert.equal(preparerVerificationAuto({ sponsor: sp, client: null, uid: 'u', now: NOW }), null);
  assert.equal(preparerVerificationAuto({ sponsor: sp, client, uid: '', now: NOW }), null);
  assert.equal(preparerVerificationAuto({ sponsor: { ...sp, id: 'a/b' }, client, uid: 'u', now: NOW }), null);
});
test('contrôleur ≠ exécutant : assistant toujours permis, uid humain ≠ exécutant ; champs optionnels (demande manuelle intacte)', () => {
  assert.ok(controleurExecutantOk(undefined, 'u1'));
  assert.ok(controleurExecutantOk('assistant', 'u1'));
  assert.ok(controleurExecutantOk('u2', 'u1'));
  assert.equal(controleurExecutantOk('u1', 'u1'), false);
  const base = creer().doc;
  assert.ok(validerDemandeVerification(base, 'ver_ope_x1', { now: NOW }).ok);                       // sans controleur/executant : valide
  const ok = { ...base, controleur: 'u_assistante', executant: 'u_douaa' };
  assert.ok(validerDemandeVerification(ok, 'ver_ope_x1', { now: NOW }).ok);
  assert.equal(validerDemandeVerification({ ...ok, controleur: 'u_douaa' }, 'ver_ope_x1', { now: NOW }).erreurs[0].code, 'controleur_egal_executant');
  assert.equal(validerDemandeVerification({ ...base, controleur: '' }, 'ver_ope_x1', { now: NOW }).ok, false);
});

test('evaluerVerification : un critère non renseigné côté CRM (âge sans limite, aucun placement) n\'est pas un écart', () => {
  const doc = (att) => ({ ...creer().doc, ciblageAttendu: att });
  const reel = { budgetUsdCents: 5000, dateDebut: '2026-12-20', dateFin: '2026-12-26', ageMin: 18, ageMax: 45, genre: 'femmes', placements: ['facebook', 'instagram'] };
  // rien d'attendu sauf le genre : l'âge et les placements réels ne sont pas des écarts
  const libre = evaluerVerification(doc({ ageMin: null, ageMax: null, genre: 'femmes', placements: [] }), reel);
  assert.equal(libre.criteres.ciblage.ok, true);
  assert.deepEqual(libre.criteres.ciblage.ecarts, []);
  assert.equal(libre.etat, 'verifie');
  // une borne d'âge non renseignée ne se compare pas, l'autre oui
  assert.equal(evaluerVerification(doc({ ageMin: 18, ageMax: null, genre: 'femmes', placements: [] }), reel).criteres.ciblage.ok, true);
  assert.equal(evaluerVerification(doc({ ageMin: 20, ageMax: null, genre: 'femmes', placements: [] }), reel).criteres.ciblage.ok, false);
  // attendu renseigné mais réel absent / différent : écart
  assert.equal(evaluerVerification(doc(cib), { ...reel, ageMin: null, ageMax: null }).criteres.ciblage.ok, false);
  assert.equal(evaluerVerification(doc(cib), { ...reel, placements: ['facebook'] }).criteres.ciblage.ok, false);
  assert.equal(evaluerVerification(doc(cib), reel).criteres.ciblage.ok, true);
  // genre inchangé : attendu « femmes » ≠ réel « tous »
  assert.equal(evaluerVerification(doc({ ageMin: null, ageMax: null, genre: 'femmes', placements: [] }), { ...reel, genre: 'tous' }).criteres.ciblage.ok, false);
});

test('idVerificationSuivant : id suivant consécutif d\'un id refusé', () => {
  assert.equal(idVerificationSuivant('ver_ope_x1', 'ope_x1'), 'ver_ope_x1_2');
  assert.equal(idVerificationSuivant('ver_ope_x1_2', 'ope_x1'), 'ver_ope_x1_3');
  assert.equal(idVerificationSuivant('ver_ope_x1_999', 'ope_x1'), null);
  assert.equal(idVerificationSuivant('ver_autre', 'ope_x1'), null);
});
