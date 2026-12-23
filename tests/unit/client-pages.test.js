// Lot « fiche client : pages en liste, pixel, site web, plateformes voulues » (D38) — logique pure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PLATEFORMES_PAGE, PLATEFORMES_VOULUES, MAX_PAGES, clePage, lienHttpsPage, normaliserPage, validerPage, validerPages, normaliserPages,
  validerExtras, appliquerPage, planifierLotPages, normaliserVoulues, pageEstPrincipale, archiverPage, pageEstArchivee, CHAMPS_ARCHIVE,
} from '../../src/core/client-pages.js';
import { validerClient } from '../../src/core/validation.js';

const codes = (r) => r.erreurs.map((e) => `${e.champ}:${e.code}`);
const fb = { plateforme: 'facebook', pageId: '1234567890', nom: 'Boutique Nour Officiel', lien: 'https://facebook.com/nour', principale: true };
const ig = { plateforme: 'instagram', pageId: 'nour.shop', nom: 'Nour Shop', lien: '', principale: false };

test('constantes', () => {
  assert.deepEqual(PLATEFORMES_PAGE, ['facebook', 'instagram', 'tiktok']);
  assert.deepEqual(PLATEFORMES_VOULUES, ['instagram', 'facebook', 'whatsapp', 'tiktok']);
  assert.equal(MAX_PAGES, 20);
});

test('lienHttpsPage : vide accepté (optionnel), https seulement, ≤ 300, sans espace', () => {
  assert.ok(lienHttpsPage(''));
  assert.ok(lienHttpsPage('https://facebook.com/nour'));
  for (const v of ['http://x.dz', 'javascript:alert(1)', 'ftp://x.dz', 'https://', 'https://a b.dz', `https://x.dz/${'a'.repeat(300)}`, 12, null]) assert.equal(lienHttpsPage(v), false, String(v));
});

test('normaliserPage : espaces nettoyés, lien vide par défaut, principale booléen strict', () => {
  assert.deepEqual(normaliserPage({ plateforme: 'tiktok', pageId: '  @nour  ', nom: '  Nour   Shop ', principale: 'oui' }),
    { plateforme: 'tiktok', pageId: '@nour', nom: 'Nour Shop', lien: '', principale: false });
  assert.deepEqual(normaliserPage(fb), fb);
});

test('validerPage : champs requis, plateforme connue, bornes, lien https', () => {
  assert.equal(validerPage(fb).ok, true);
  assert.equal(validerPage(ig).ok, true);
  assert.deepEqual(codes(validerPage({ ...fb, plateforme: 'youtube' })), ['plateforme:valeur_inconnue']);
  assert.deepEqual(codes(validerPage({ ...fb, plateforme: '' })), ['plateforme:requis']);
  assert.deepEqual(codes(validerPage({ ...fb, pageId: '' })), ['pageId:requis']);
  assert.deepEqual(codes(validerPage({ ...fb, pageId: 'x'.repeat(65) })), ['pageId:trop_long']);
  assert.equal(validerPage({ ...fb, pageId: 'x'.repeat(64) }).ok, true);
  assert.deepEqual(codes(validerPage({ ...fb, nom: '' })), ['nom:requis']);
  assert.deepEqual(codes(validerPage({ ...fb, nom: 'x'.repeat(121) })), ['nom:trop_long']);
  assert.deepEqual(codes(validerPage({ ...fb, lien: 'http://x.dz' })), ['lien:lien_invalide']);
  assert.deepEqual(codes(validerPage({ ...fb, principale: 'oui' })), ['principale:valeur_inconnue']);
  assert.deepEqual(codes(validerPage({ ...fb, extra: 1 })), ['extra:champ_inconnu']);
  assert.deepEqual(codes(validerPage(null)), ['page:requis']);
});

test('validerPages : max 20, doublon pageId+plateforme refusé, une seule principale par plateforme', () => {
  assert.equal(validerPages([]).ok, true);
  assert.equal(validerPages([fb, ig]).ok, true);
  assert.deepEqual(codes(validerPages('x')), ['pages:invalide']);
  assert.deepEqual(codes(validerPages([fb, { ...fb, nom: 'Autre', principale: false }])), ['pages:doublon']);
  // même pageId sur deux plateformes différentes : accepté ; casse ignorée
  assert.equal(validerPages([{ ...fb, pageId: 'nour' }, { ...ig, pageId: 'nour' }]).ok, true);
  assert.deepEqual(codes(validerPages([{ ...ig, pageId: 'Nour' }, { ...ig, pageId: 'nour' }])), ['pages:doublon']);
  assert.deepEqual(codes(validerPages([fb, { ...fb, pageId: '999', principale: true }])), ['pages:principale_multiple']);
  assert.equal(validerPages([fb, { ...fb, pageId: '999', principale: false }]).ok, true);
  const vingt = Array.from({ length: 20 }, (_, i) => ({ ...ig, pageId: `p${i}` }));
  assert.equal(validerPages(vingt).ok, true);
  assert.deepEqual(codes(validerPages([...vingt, { ...ig, pageId: 'p20' }])), ['pages:trop_long']);
  // l'erreur d'une entrée porte son rang
  assert.deepEqual(codes(validerPages([fb, { ...ig, nom: '' }])), ['pages.1.nom:requis']);
});

test('normaliserPages', () => {
  assert.deepEqual(normaliserPages([{ ...fb, nom: ' A  B ' }]), [{ ...fb, nom: 'A B' }]);
  assert.deepEqual(normaliserPages(undefined), []);
});

test('validerExtras : pixel ≤ 64, siteWeb https ≤ 300, plateformesVoulues sous-ensemble sans doublon', () => {
  assert.equal(validerExtras({}).ok, true);
  assert.equal(validerExtras({ pixel: '', siteWeb: '', plateformesVoulues: [] }).ok, true);
  assert.equal(validerExtras({ pixel: '123456789012345', siteWeb: 'https://nour.dz', plateformesVoulues: ['instagram', 'whatsapp'] }).ok, true);
  assert.deepEqual(codes(validerExtras({ pixel: 'x'.repeat(65) })), ['pixel:trop_long']);
  assert.deepEqual(codes(validerExtras({ pixel: 12 })), ['pixel:valeur_inconnue']);
  assert.deepEqual(codes(validerExtras({ siteWeb: 'http://nour.dz' })), ['siteWeb:lien_invalide']);
  assert.deepEqual(codes(validerExtras({ siteWeb: 'nour.dz' })), ['siteWeb:lien_invalide']);
  assert.deepEqual(codes(validerExtras({ plateformesVoulues: ['snapchat'] })), ['plateformesVoulues:valeur_inconnue']);
  assert.deepEqual(codes(validerExtras({ plateformesVoulues: ['tiktok', 'tiktok'] })), ['plateformesVoulues:valeur_inconnue']);
  assert.deepEqual(codes(validerExtras({ plateformesVoulues: 'instagram' })), ['plateformesVoulues:valeur_inconnue']);
});

test('normaliserVoulues : ordre canonique, sans doublon', () => {
  assert.deepEqual(normaliserVoulues(['tiktok', 'instagram', 'tiktok']), ['instagram', 'tiktok']);
  assert.deepEqual(normaliserVoulues(null), []);
});

test('validerClient : champs OPTIONNELS — un client sans ces champs reste valide ; avec, ils sont contrôlés', () => {
  assert.equal(validerClient({ nom: 'Nour' }).ok, true);
  assert.equal(validerClient({ nom: 'Nour', pages: undefined, pixel: null, siteWeb: null, plateformesVoulues: null }).ok, true);
  assert.equal(validerClient({ nom: 'Nour', pages: [fb, ig], pixel: '123', siteWeb: 'https://nour.dz', plateformesVoulues: ['instagram'] }).ok, true);
  assert.deepEqual(codes(validerClient({ nom: 'Nour', pages: [fb, { ...fb, principale: false }] })), ['pages:doublon']);
  assert.deepEqual(codes(validerClient({ nom: 'Nour', siteWeb: 'http://x.dz' })), ['siteWeb:lien_invalide']);
  assert.deepEqual(codes(validerClient({ nom: 'Nour', pixel: 'x'.repeat(65) })), ['pixel:trop_long']);
  assert.deepEqual(codes(validerClient({ nom: 'Nour', plateformesVoulues: ['x'] })), ['plateformesVoulues:valeur_inconnue']);
});

test('clePage / pageEstPrincipale', () => {
  assert.equal(clePage({ plateforme: 'facebook', pageId: ' ABC ' }), 'facebook:abc');
  assert.equal(pageEstPrincipale(fb), true);
  assert.equal(pageEstPrincipale(ig), false);
});

test('appliquerPage « ajouter » : ajoute ; déjà présente → refus ; 21e → refus', () => {
  const r = appliquerPage([], 'ajouter', fb);
  assert.deepEqual(r, { ok: true, pages: [fb], resultat: 'ajoutee' });
  assert.deepEqual(appliquerPage([fb], 'ajouter', { ...fb, nom: 'x' }), { ok: false, code: 'deja_presente' });
  const vingt = Array.from({ length: 20 }, (_, i) => ({ ...ig, pageId: `p${i}` }));
  assert.deepEqual(appliquerPage(vingt, 'ajouter', fb), { ok: false, code: 'trop_de_pages' });
});

test('appliquerPage « modifier » : met à jour par plateforme+pageId ; introuvable → refus ; ne touche pas aux autres', () => {
  const r = appliquerPage([fb, ig], 'modifier', { ...ig, nom: 'Nouveau nom', lien: 'https://instagram.com/nour.shop' });
  assert.equal(r.ok, true);
  assert.equal(r.resultat, 'modifiee');
  assert.deepEqual(r.pages, [fb, { ...ig, nom: 'Nouveau nom', lien: 'https://instagram.com/nour.shop' }]);
  assert.deepEqual(appliquerPage([fb], 'modifier', ig), { ok: false, code: 'introuvable' });
  assert.deepEqual(appliquerPage([fb], 'supprimer', fb), { ok: false, code: 'action_inconnue' });
  assert.deepEqual(appliquerPage([], 'ajouter', { ...fb, nom: '' }), { ok: false, code: 'page_invalide' });
});

test('appliquerPage : la nouvelle principale retire la principale précédente de la MÊME plateforme seulement', () => {
  const f2 = { ...fb, pageId: '777', nom: 'Seconde', principale: true };
  const r = appliquerPage([fb, ig], 'ajouter', f2);
  assert.equal(r.ok, true);
  assert.deepEqual(r.pages.map((p) => [p.pageId, p.principale]), [['1234567890', false], ['nour.shop', false], ['777', true]]);
  assert.equal(validerPages(r.pages).ok, true);
  // pas d'effet si la page ajoutée n'est pas principale
  assert.equal(appliquerPage([fb], 'ajouter', { ...fb, pageId: '5', principale: false }).pages[0].principale, true);
});

test('planifierLotPages : lignes validables vs bloquées (client absent, doublon, introuvable, 20 max) ; cumul par client', () => {
  const clients = [{ id: 'c1', nom: 'Nour', pages: [fb] }, { id: 'c2', nom: 'Sans pages' }];
  const prop = (id, clientId, action, page, statut = 'a_valider') => ({ id, type: 'client_pages', statut, payload: { clientId, action, page, note: '' } });
  const lot = [
    prop('pa_1', 'c2', 'ajouter', ig),
    prop('pa_2', 'c2', 'ajouter', ig),                               // même page que pa_1 : déjà présente après pa_1
    prop('pa_3', 'c1', 'ajouter', fb),                               // déjà présente
    prop('pa_4', 'c1', 'modifier', { ...fb, nom: 'Renommée' }),
    prop('pa_5', 'c1', 'modifier', ig),                              // introuvable
    prop('pa_6', 'cX', 'ajouter', ig),                               // client inconnu
    prop('pa_7', 'c1', 'ajouter', { ...ig, pageId: 'y' }, 'validee'), // déjà décidée : ignorée
    { id: 'pa_8', type: 'frais', statut: 'a_valider', payload: {} },  // autre type : ignoré
  ];
  const plan = planifierLotPages(lot, clients);
  assert.deepEqual(plan.aValider.map((p) => p.id), ['pa_1', 'pa_4']);
  assert.deepEqual(plan.bloquees.map((b) => [b.prop.id, b.raison]), [['pa_2', 'deja_presente'], ['pa_3', 'deja_presente'], ['pa_5', 'introuvable'], ['pa_6', 'client_introuvable']]);
  // le plan ne modifie pas les clients passés en entrée
  assert.deepEqual(clients[0].pages, [fb]);
});

// ---------------------------------------------------------------------------------------------------------------------
// D47 — archiver une page (jamais la supprimer)
// ---------------------------------------------------------------------------------------------------------------------
test('D47 normaliserPage : archivee n\'existe que si true ; archiveeLe seulement pour une page archivée et un jour valide', () => {
  assert.deepEqual(normaliserPage({ ...ig, archivee: false, archiveeLe: '2026-12-01' }), ig);
  assert.deepEqual(normaliserPage({ ...ig, archivee: true, archiveeLe: '2026-12-01' }), { ...ig, archivee: true, archiveeLe: '2026-12-01' });
  assert.deepEqual(normaliserPage({ ...ig, archivee: true, archiveeLe: 'hier' }), { ...ig, archivee: true });
  assert.deepEqual(normaliserPage({ ...ig, archiveeLe: '2026-12-01' }), ig);
  assert.deepEqual(CHAMPS_ARCHIVE, ['archivee', 'archiveeLe']);
  assert.equal(pageEstArchivee({ archivee: true }), true);
  assert.equal(pageEstArchivee(ig), false);
});

test('D47 validerPage : archivée valide ; jamais principale ; archivee autre que true refusé ; archiveeLe sans archivage refusé', () => {
  assert.equal(validerPage({ ...ig, archivee: true, archiveeLe: '2026-12-01' }).ok, true);
  assert.equal(validerPage({ ...ig, archivee: true }).ok, true);
  assert.deepEqual(codes(validerPage({ ...fb, archivee: true, archiveeLe: '2026-12-01' })), ['principale:valeur_inconnue']);
  assert.deepEqual(codes(validerPage({ ...ig, archivee: false })), ['archivee:valeur_inconnue']);
  assert.deepEqual(codes(validerPage({ ...ig, archiveeLe: '2026-12-01' })), ['archiveeLe:valeur_inconnue']);
  assert.deepEqual(codes(validerPage({ ...ig, archivee: true, archiveeLe: '01/12/2026' })), ['archiveeLe:valeur_inconnue']);
  assert.equal(validerPages([fb, { ...ig, archivee: true, archiveeLe: '2026-12-01' }]).ok, true);
  assert.equal(validerClient({ nom: 'Client Test', pages: [fb, { ...ig, archivee: true, archiveeLe: '2026-12-01' }] }).ok, true);
});

test('D47 archiverPage : archive (date, plus principale), réactive (champs retirés), idempotent, introuvable, jour invalide', () => {
  const r = archiverPage([fb, ig], fb, true, '2026-12-23');
  assert.equal(r.ok, true);
  assert.equal(r.resultat, 'archivee');
  assert.deepEqual(r.pages[0], { ...fb, principale: false, archivee: true, archiveeLe: '2026-12-23' });
  assert.deepEqual(r.pages[1], ig);                                         // l'autre page ne bouge pas
  assert.equal(validerPages(r.pages).ok, true);
  const back = archiverPage(r.pages, fb, false);
  assert.equal(back.resultat, 'reactivee');
  assert.deepEqual(back.pages[0], { ...fb, principale: false });             // plus d'archivee/archiveeLe, non principale
  assert.equal('archivee' in back.pages[0], false);
  assert.equal(archiverPage(r.pages, fb, true, '2026-12-24').resultat, 'inchangee');
  assert.equal(archiverPage([fb], ig, true, '2026-12-23').code, 'introuvable');
  assert.equal(archiverPage([fb], fb, true, 'hier').code, 'date_invalide');
  assert.equal(archiverPage([fb], fb, true).code, 'date_invalide');
  assert.equal(archiverPage([fb, ig], { plateforme: 'facebook', pageId: '1234567890' }, true, '2026-12-23').resultat, 'archivee');
  assert.equal(archiverPage([fb], { plateforme: 'facebook', pageId: '1234567890' }, false).resultat, 'inchangee');
  assert.equal(archiverPage([fb, ig], fb, true, '2026-12-23').pages.length, 2);   // jamais de suppression de ligne
});

test('D47 appliquerPage « modifier » : garde l\'archivage (une proposition ne peut ni archiver ni réactiver) ; archivée jamais principale', () => {
  const arch = { ...ig, archivee: true, archiveeLe: '2026-12-01' };
  const r = appliquerPage([fb, arch], 'modifier', { ...ig, nom: 'Nom corrigé', principale: true });
  assert.equal(r.ok, true);
  assert.deepEqual(r.pages[1], { ...arch, nom: 'Nom corrigé' });
  assert.equal(r.pages[0].principale, true);                                 // la principale d'une autre plateforme n'est pas touchée
  assert.equal(appliquerPage([fb, arch], 'ajouter', ig).code, 'deja_presente');   // une page archivée ne se « rajoute » pas
});
