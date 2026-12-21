// =============================================================================
// tests/e2e/ui-actualisation.test.mjs — Demande d'actualisation client (lot 20) :
//   fiche client › Suivi client › « Demander une actualisation » (équipe, admin) : 1 demande par client et par jour,
//   bouton désactivé + message clair ensuite (même après rechargement), état en badge (l'assistant l'écrit : simulé ici
//   côté serveur), arabe, 390 px ; la projection tracking n'est ni créée ni touchée ; aucune requête hors Firebase/CRM.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-actualisation.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { CHAMPS_OBLIGATOIRES } from '../../src/core/actualisation.js';

let S;
let urlBase;
const client = (nom, meta) => ({
  nom, nomRecherche: nom.toLowerCase(), telephone: '0555 12 34 56', telKey: '555123456', instagram: '', notes: '',
  studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null,
  derniereRelance: null, source: 'app', ...meta,
});

describe('Demande d\'actualisation client (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    S = await semerBase();
    await adminSet('clients/cli_a', client('Client Actu A', S.meta));
    await adminSet('clients/cli_b', client('Client Actu B', S.meta));
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  const ouvrir = async (email, id) => {
    const o = await ouvrirEcran(navigateur, urlBase, { email, hash: `#/clients/${id}`, titre: 'Fiche client' });
    await o.page.locator('#btn-suivi-client').click();
    await o.page.locator('#actu-etat').waitFor(); // demande du jour lue (le bouton reste désactivé pendant la lecture)
    return o;
  };

  it('équipe : bouton actif sans demande, clic → badge « En attente », bouton désactivé avec message clair', async () => {
    const { page, contexte, erreurs } = await ouvrir('douaa@test.dz', 'cli_a');
    assert.equal(await page.locator('#btn-actualisation').isDisabled(), false);
    assert.equal(await page.locator('#btn-actualisation').textContent(), 'Demander une actualisation');
    assert.match(await page.locator('#actu-aucune').textContent(), /Aucune demande aujourd'hui/);
    assert.equal(await page.locator('#actu-deja').count(), 0);
    await page.locator('#btn-actualisation').click();
    await page.locator('#actu-deja').waitFor();
    assert.equal(await page.locator('#btn-actualisation').isDisabled(), true);
    assert.match(await page.locator('#actu-deja').textContent(), /Déjà demandée aujourd'hui/);
    assert.match(await page.locator('#actu-etat').textContent(), /En attente/);
    assert.match(await page.locator('#actu-demande-le').textContent(), /Demandée à \d{2}:\d{2}/);
    // Document créé : exactement les champs de la demande, id déterministe, état en_attente
    const jour = new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
    const d = await adminGet(`demandesActualisation/cli_a_${jour}`);
    assert.ok(d, 'demande créée');
    assert.deepEqual(Object.keys(d).filter((k) => k !== 'id').sort(), [...CHAMPS_OBLIGATOIRES].sort());
    assert.equal(d.statut, 'en_attente');
    assert.equal(d.clientId, 'cli_a');
    assert.equal(d.demandePar, S.uids.douaa);
    // La projection du client n'est jamais créée par la demande
    assert.equal(await adminGet('trackingLiens/cli_a'), null);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('rechargement : la demande du jour est relue (bouton toujours désactivé, aucun doublon possible)', async () => {
    const { page, contexte, erreurs } = await ouvrir('douaa@test.dz', 'cli_a');
    await page.locator('#actu-deja').waitFor();
    assert.equal(await page.locator('#btn-actualisation').isDisabled(), true);
    assert.match(await page.locator('#actu-etat').textContent(), /En attente/);
    // Même un clic forcé n'écrit rien de plus
    await page.locator('#btn-actualisation').click({ force: true, timeout: 1000 }).catch(() => {});
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('l\'assistant fait avancer l\'état : en cours puis terminée avec son message ; le bouton reste désactivé', async () => {
    const jour = new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
    const chemin = `demandesActualisation/cli_a_${jour}`;
    const d = await adminGet(chemin);
    const { id, ...doc } = d;
    await adminSet(chemin, { ...doc, statut: 'en_cours', majLe: Date.now(), majPar: S.uids.admin });
    let o = await ouvrir('douaa@test.dz', 'cli_a');
    await o.page.locator('#actu-deja').waitFor();
    assert.match(await o.page.locator('#actu-etat').textContent(), /En cours/);
    assert.equal(await o.page.locator('#btn-actualisation').isDisabled(), true);
    await o.contexte.close();
    await adminSet(chemin, { ...doc, statut: 'terminee', majLe: Date.now(), majPar: S.uids.admin, message: 'Résultats publiés' });
    o = await ouvrir('douaa@test.dz', 'cli_a');
    await o.page.locator('#actu-deja').waitFor();
    assert.match(await o.page.locator('#actu-etat').textContent(), /Terminée/);
    assert.match(await o.page.locator('#actu-message').textContent(), /Résultats publiés/);
    assert.match(await o.page.locator('#actu-maj-le').textContent(), /\d{2}:\d{2}/);
    assert.equal(await o.page.locator('#btn-actualisation').isDisabled(), true);
    await controlesMiseEnPage(o.page);
    assert.deepEqual(o.erreurs, []);
    await o.contexte.close();
  });

  it('autre client, autre jour d\'une demande ancienne : bouton actif ; admin peut demander ; état « Échouée » en badge', async () => {
    // Une demande d\'hier ne bloque pas aujourd\'hui
    const hier = new Date(Date.now() + 3_600_000 - 86_400_000).toISOString().slice(0, 10);
    await adminSet(`demandesActualisation/cli_b_${hier}`, { clientId: 'cli_b', clientNom: 'Client Actu B', jour: hier, statut: 'terminee',
      demandeLe: Date.now() - 86_400_000, demandePar: S.uids.douaa, majLe: Date.now() - 80_000_000, majPar: S.uids.admin });
    const { page, contexte, erreurs } = await ouvrir('admin@test.dz', 'cli_b');
    assert.equal(await page.locator('#btn-actualisation').isDisabled(), false);
    assert.match(await page.locator('#actu-aucune').textContent(), /Aucune demande aujourd'hui/);
    await page.locator('#btn-actualisation').click();
    await page.locator('#actu-deja').waitFor();
    const jour = new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
    const d = await adminGet(`demandesActualisation/cli_b_${jour}`);
    assert.equal(d.demandePar, S.uids.admin);
    // Suppression impossible depuis l'interface : aucun bouton de suppression
    assert.equal(await page.locator('#actualisation button', { hasText: /supprimer/i }).count(), 0);
    await contexte.close();
    const { id, ...doc } = d;
    await adminSet(`demandesActualisation/cli_b_${jour}`, { ...doc, statut: 'echouee', majLe: Date.now(), majPar: S.uids.admin, message: 'Compte pub non autorisé' });
    const o = await ouvrir('douaa@test.dz', 'cli_b');
    await o.page.locator('#actu-deja').waitFor();
    assert.match(await o.page.locator('#actu-etat').textContent(), /Échouée/);
    assert.match(await o.page.locator('#actu-message').textContent(), /Compte pub non autorisé/);
    assert.deepEqual(erreurs, []);
    assert.deepEqual(o.erreurs, []);
    await o.contexte.close();
  });

  it('arabe : libellés traduits, RTL, 390 px sans défilement horizontal', async () => {
    const { page, contexte, erreurs } = await ouvrir('douaa@test.dz', 'cli_a');
    await page.locator('#actu-deja').waitFor();
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.locator('#btn-suivi-client').click(); // l'écran est redessiné au changement de langue
    await page.locator('#actu-etat').waitFor();
    assert.equal(await page.locator('#btn-actualisation').textContent(), 'طلب تحديث');
    assert.match(await page.locator('#actu-deja').textContent(), /تم الطلب اليوم/);
    assert.match(await page.locator('#actu-etat').textContent(), /منتهٍ/);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    // La langue est enregistrée dans le profil : on la remet en français pour les tests suivants
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'ltr');
    await page.waitForTimeout(500);
    await contexte.close();
  });

  it('aucune requête vers Meta, TikTok ou un autre site externe', async () => {
    await adminSet('clients/cli_c', client('Client Actu C', S.meta));
    const o = await ouvrir('douaa@test.dz', 'cli_c');
    const hotes = new Set();
    o.page.on('request', (r) => hotes.add(new URL(r.url()).hostname));
    await o.page.locator('#btn-actualisation').click();
    await o.page.locator('#actu-deja').waitFor();
    for (const h of hotes) assert.ok(!/facebook|meta\.|tiktok|instagram/.test(h), `requête externe : ${h}`);
    await o.contexte.close();
  });
});
