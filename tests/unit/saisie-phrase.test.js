// Lot 30 — « Saisie rapide par phrase » : analyse 100 % locale (aucune IA, aucun réseau). Phrases réelles variées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyserPhrase, valeursFormulaire, cleNom } from '../../src/core/saisie-phrase.js';

const clients = [
  { id: 'c_amo', nom: 'Ammo Meuble' },
  { id: 'c_dark', nom: 'Darkoum Meuble' },
  { id: 'c_nour', nom: 'Boutique Nour' },
  { id: 'c_nour2', nom: 'Nour Coiffure' },
  { id: 'c_hich', nom: 'Hichem Auto', aliasCampagnes: ['HM Auto'] },
  { id: 'c_sara', nom: 'Sara Beauté' },
  { id: 'c_sarah', nom: 'Sarah Beauty' },
  { id: 'c_kar', nom: 'Karim Phone' },
  { id: 'c_samir', nom: 'Samir Store' },
  { id: 'c_ali', nom: 'Ali Pizza' },
  { id: 'c_alic', nom: 'Ali Coiffure' },
  { id: 'c_kaci', nom: 'Kaci Auto' },
  { id: 'c_khal', nom: 'Khalid Store' },
];
const offres = [
  { id: 'o_start', nom: 'Pack Starter', prixDzd: 5000, budgetUsdCents: 1400, dureeJours: 5 },
  { id: 'o_pro', nom: 'Pack Pro', prixDzd: 15000, budgetUsdCents: 4000, dureeJours: 10 },
  { id: 'o_pro2', nom: 'Pack Pro Plus', prixDzd: 25000, budgetUsdCents: 7000, dureeJours: 14 },
  { id: 'o_7', nom: 'Pack 7 jours', prixDzd: 30000, budgetUsdCents: 10000, dureeJours: 7 },
];
const ctx = { clients, offres };
const A = (p, choix) => analyserPhrase(p, ctx, choix);
const sansOffres = { clients, offres: [] };

test('l\'exemple du dirigeant : « 3amo 5000 14 5 jours »', () => {
  const a = A('3amo 5000 14 5 jours');
  assert.equal(a.client.statut, 'trouve');
  assert.equal(a.client.client.id, 'c_amo');
  assert.equal(a.prixDzd, 5000);
  assert.equal(a.budgetUsdCents, 1400);
  assert.equal(a.dureeJours, 5);
  assert.deepEqual(a.ambigus, []);
  assert.equal(a.offre.offre.id, 'o_start', 'offre reconnue par le prix, sans contradiction');
});

test('avec unités : « ammo 5000 DA 14$ 5j »', () => {
  const a = analyserPhrase('ammo 5000 DA 14$ 5j', sansOffres);
  assert.equal(a.client.client.id, 'c_amo');
  assert.deepEqual([a.prixDzd, a.budgetUsdCents, a.dureeJours], [5000, 1400, 5]);
  assert.equal(a.offre.statut, 'aucune');
});

test('unités collées et mots : dollars, dzd, jours', () => {
  const a = analyserPhrase('Darkoum 30000 dzd 100 dollars 7 jours', sansOffres);
  assert.equal(a.client.client.id, 'c_dark');
  assert.deepEqual([a.prixDzd, a.budgetUsdCents, a.dureeJours], [30000, 10000, 7]);
  const b = analyserPhrase('darkom meuble 4500da 12usd 3j', sansOffres);
  assert.equal(b.client.client.id, 'c_dark', 'faute de frappe (darkom)');
  assert.deepEqual([b.prixDzd, b.budgetUsdCents, b.dureeJours], [4500, 1200, 3]);
});

test('séparateurs de milliers et décimales : 5 000, 5.000, 15,5 $', () => {
  const a = analyserPhrase('samir 5 000 15 5 jours', sansOffres);
  assert.deepEqual([a.prixDzd, a.budgetUsdCents, a.dureeJours], [5000, 1500, 5]);
  const b = analyserPhrase('samir 5.000 DA 15,5 $ 5 j', sansOffres);
  assert.deepEqual([b.prixDzd, b.budgetUsdCents, b.dureeJours], [5000, 1550, 5]);
  const c = analyserPhrase('samir 12 500 da 40 usd 10 jours', sansOffres);
  assert.deepEqual([c.prixDzd, c.budgetUsdCents, c.dureeJours], [12500, 4000, 10]);
});

test('« 5k » = 5000 DA ; chiffres arabes indiens', () => {
  assert.equal(analyserPhrase('ali pizza 5k 14 5j', sansOffres).prixDzd, 5000);
  const a = analyserPhrase('ali pizza ٥٠٠٠ ١٤ ٥ ايام', sansOffres);
  assert.deepEqual([a.prixDzd, a.budgetUsdCents, a.dureeJours], [5000, 1400, 5]);
});

test('darija translittéré : 7 = ح, 9 = ق, 5 = خ, 3 = ع', () => {
  assert.equal(analyserPhrase('7ichem 7000 25 5j', sansOffres).client.client.id, 'c_hich');
  assert.equal(analyserPhrase('9aci 4000 10 3 jours', sansOffres).client.client.id, 'c_kaci');
  assert.equal(analyserPhrase('5alid 6000 20 7j', sansOffres).client.client.id, 'c_khal');
  assert.equal(analyserPhrase('3amo 5000', sansOffres).client.client.id, 'c_amo');
});

test('fautes courantes : hicham → Hichem, karime → Karim', () => {
  assert.equal(analyserPhrase('hicham 7000 25$ 10 jours', sansOffres).client.client.id, 'c_hich');
  assert.equal(analyserPhrase('karime 3000 da 8 usd 2 semaines', sansOffres).client.client.id, 'c_kar');
});

test('alias du client (aliasCampagnes) : « hm auto »', () => {
  const a = analyserPhrase('hm auto 6000 20 7j', sansOffres);
  assert.equal(a.client.client.id, 'c_hich');
  assert.equal(a.dureeJours, 7);
});

test('arabe : « سمير 5000 14 5 ايام » et « سمير 5000 دج 14 دولار 7 يوم »', () => {
  const a = analyserPhrase('سمير 5000 14 5 ايام', sansOffres);
  assert.equal(a.client.client.id, 'c_samir');
  assert.deepEqual([a.prixDzd, a.budgetUsdCents, a.dureeJours], [5000, 1400, 5]);
  const b = analyserPhrase('سمير 5000 دج 14 دولار 7 يوم', sansOffres);
  assert.deepEqual([b.prixDzd, b.budgetUsdCents, b.dureeJours], [5000, 1400, 7]);
  assert.equal(analyserPhrase('عمو 5000 14 5 أيام', sansOffres).client.client.id, 'c_amo');
});

test('semaine = 7 jours ; « 2 semaines » = 14', () => {
  assert.equal(analyserPhrase('ali pizza semaine 5000 14', sansOffres).dureeJours, 7);
  assert.equal(analyserPhrase('ali pizza 5000 14 une semaine', sansOffres).dureeJours, 7);
  assert.equal(analyserPhrase('ali pizza 5000 14 2 semaines', sansOffres).dureeJours, 14);
  assert.equal(analyserPhrase('ali pizza 5000 14 اسبوع', sansOffres).dureeJours, 7);
});

test('plateforme : facebook/insta/meta → meta ; tiktok → tiktok ; les deux → ambigu', () => {
  assert.equal(analyserPhrase('ali pizza facebook 5000 14 5 jours', sansOffres).plateforme, 'meta');
  assert.equal(analyserPhrase('ali pizza insta 5000 14 5j', sansOffres).plateforme, 'meta');
  assert.equal(analyserPhrase('ali pizza tiktok 5000 14 5j', sansOffres).plateforme, 'tiktok');
  const a = analyserPhrase('ali pizza meta tiktok 5000', sansOffres);
  assert.equal(a.plateforme, null);
  assert.ok(a.ambigus.some((x) => x.champ === 'plateforme'));
});

test('client ambigu : « nour » = Boutique Nour ou Nour Coiffure → candidats, rien deviné', () => {
  const a = A('nour 8000 10 3 jours');
  assert.equal(a.client.statut, 'ambigu');
  assert.deepEqual(a.client.candidats.map((c) => c.id).sort(), ['c_nour', 'c_nour2']);
  assert.equal(a.client.client, null);
  assert.equal(valeursFormulaire(a, ctx).client, undefined, 'le client n\'est pas rempli');
  assert.equal(a.prixDzd, 8000);
});

test('client ambigu : « sara » = Sara Beauté ou Sarah Beauty', () => {
  const a = A('sara 4000');
  assert.equal(a.client.statut, 'ambigu');
  assert.equal(a.client.candidats.length, 2);
});

test('nom complet exact : « ali pizza » ne confond pas avec Ali Coiffure ; « ali » seul est ambigu', () => {
  assert.equal(A('ali pizza 5000 14 5 jours').client.client.id, 'c_ali');
  assert.equal(A('ali 5000 14 5 jours').client.statut, 'ambigu');
});

test('choix de l\'employé sur un candidat : résout l\'ambiguïté', () => {
  const a = A('nour 8000 10 3 jours', { clientId: 'c_nour2' });
  assert.equal(a.client.statut, 'trouve');
  assert.equal(a.client.client.id, 'c_nour2');
});

test('chiffre non classé : deux petits nombres sans unité → budget ambigu, pas de devinette', () => {
  const a = analyserPhrase('ali pizza 3000 14 20 5 jours', sansOffres);
  assert.equal(a.budgetUsdCents, null);
  assert.deepEqual(a.ambigus.find((x) => x.champ === 'budget').valeurs, [1400, 2000]);
  assert.equal(a.dureeJours, 5);
  const b = A('ali pizza 5000 14 5');
  assert.equal(b.budgetUsdCents, null, '« 14 5 » sans « jours » : on ne sait pas');
  assert.ok(b.ambigus.some((x) => x.champ === 'budget'));
  const c = A('ali pizza 5000 14 20', { budgetUsdCents: 2000 });
  assert.equal(c.budgetUsdCents, 2000);
});

test('deux montants en DA → prix ambigu', () => {
  const a = analyserPhrase('ali pizza 5000 8000 14 3j', sansOffres);
  assert.equal(a.prixDzd, null);
  assert.deepEqual(a.ambigus.find((x) => x.champ === 'prix').valeurs, [5000, 8000]);
});

test('chiffres invalides : 0 ou durée absurde → non classés', () => {
  const a = analyserPhrase('ali pizza 0 5000 900 jours', sansOffres);
  assert.equal(a.prixDzd, 5000);
  assert.equal(a.dureeJours, null);
  assert.ok(a.nonClasses.includes('0'));
  assert.ok(a.nonClasses.includes('900 j'));
});

test('offre reconnue par son nom, la plus complète gagne (« pro plus » > « pro »)', () => {
  assert.equal(A('ali pizza pro plus 25000 70 14j').offre.offre.id, 'o_pro2');
  assert.equal(A('ali pizza pro 15000').offre.offre.id, 'o_pro');
  assert.equal(A('ali pizza pack 7 jours').offre.offre.id, 'o_7');
});

test('offre par nom : les valeurs manquantes viennent de l\'offre, la phrase prime', () => {
  const a = A('ali pizza starter');
  assert.equal(a.client.client.id, 'c_ali');
  assert.deepEqual(valeursFormulaire(a, ctx), { client: 'c_ali', offre: 'o_start', prix: '5000', budget: '14', duree: '5' });
  const b = A('ali pizza starter 4500 12,5 3j');
  assert.deepEqual(valeursFormulaire(b, ctx), { client: 'c_ali', offre: 'o_start', prix: '4500', budget: '12,5', duree: '3' });
});

test('offre : prix connu mais budget différent → pas d\'offre (contradiction)', () => {
  assert.equal(A('ali pizza 5000 99 5j').offre.statut, 'aucune');
  assert.equal(A('ali pizza 9999 14 5j').offre.statut, 'aucune');
});

test('mots de remplissage ignorés (pour, svp, sponsor, offre…)', () => {
  const a = analyserPhrase('sponsor pour ali pizza svp 5000 14 5 jours', sansOffres);
  assert.equal(a.client.client.id, 'c_ali');
  assert.equal(a.client.statut, 'trouve');
});

test('client inconnu ou absent → « aucun », valeurs numériques gardées', () => {
  const a = analyserPhrase('zzqx 5000 14 5 jours', sansOffres);
  assert.equal(a.client.statut, 'aucun');
  assert.equal(a.client.texte, 'zzqx');
  assert.equal(a.prixDzd, 5000);
  const b = analyserPhrase('5000 14 5 jours', sansOffres);
  assert.equal(b.client.statut, 'aucun');
  assert.equal(b.client.texte, '');
});

test('phrase vide, espaces, entrée absurde : rien reconnu, aucune exception', () => {
  for (const p of ['', '   ', null, undefined, 42, '???', '$$$']) {
    const a = analyserPhrase(p, ctx);
    assert.equal(a.vide, true, String(p));
  }
  assert.doesNotThrow(() => analyserPhrase('ali', { clients: null, offres: undefined }));
});

test('valeursFormulaire : chaînes prêtes à écrire, jamais de valeur devinée', () => {
  const a = analyserPhrase('3amo 5000 14,5 5 jours tiktok', sansOffres);
  assert.deepEqual(valeursFormulaire(a, sansOffres), { client: 'c_amo', prix: '5000', budget: '14,5', duree: '5', plateforme: 'tiktok' });
  assert.deepEqual(valeursFormulaire(analyserPhrase('', ctx), ctx), {});
});

test('cleNom : translittération commune latin / darija / arabe', () => {
  assert.equal(cleNom('3amo'), cleNom('Ammo'));
  assert.equal(cleNom('Darkoum'), cleNom('darkom'));
  assert.equal(cleNom('5alid'), cleNom('Khalid'));
  assert.equal(cleNom('عمو'), cleNom('3amo'));
});
