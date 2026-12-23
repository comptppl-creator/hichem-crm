// =============================================================================
// tests/e2e/ui-envoyer-resultats.test.mjs — Lot 31 « Envoyer les résultats » (navigateur 390 px + émulateurs) :
//   fiche client › détail du sponsoring et sponsor ouvert ; message prérempli depuis la dernière observation, MODIFIABLE ;
//   wa.me exact (encodeURIComponent) ; jamais de dollars / budget dans le texte (refus si l'employé en ajoute) ;
//   variante arabe ; message neutre sans observation ; bouton désactivé sans téléphone ; aucun appel externe hors wa.me.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-envoyer-resultats.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';
import { creneauDe, jourCreneau } from '../../src/core/observations-pub.js';

let S;
let urlBase;
const SO = 'so_res000000001';

const observation = (sponsorId, sponsorType, collecteLe, over = {}) => {
  const creneau = creneauDe(collecteLe);
  const jour = jourCreneau(creneau);
  return {
    sponsorId, sponsorType, plateforme: 'meta', comptePubId: null, compteExterne: 'act_777', campagneId: '120200555', annonceId: null,
    statutPlateforme: 'actif', budgetType: 'total', budgetCents: 1400, devise: 'USD', depenseCents: 900, resultats: 12, typeResultat: 'messages',
    periodeDu: jour, periodeAu: jour, collecteLe, creneau, qualite: 'complete', source: 'assistant', createdAt: collecteLe, createdBy: 'u_x', ...over,
  };
};

async function semer() {
  S = await semerBase();
  const { now, today, meta, uids } = S;
  const client = (id, nom, telephone, telKey) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone, telKey, instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
  await client('cli_a', 'Client Résultats', '0555123456', '555123456');
  await client('cli_n', 'Client Sans Tel', '12 34', '');
  await client('cli_v', 'Client Sans Obs', '0555987654', '555987654');
  const op = (id, clientId, clientNom, libelle) => adminSet(`operations/${id}`, {
    clientId, clientNom, offreId: null, libelle, plateforme: 'meta', comptePubId: null,
    prixDzd: 10000, budgetUsdCents: 1400, tauxAchat: 255, dureeJours: 7, date: ajouterJours(today, -2), commandeLe: now, statut: 'lance',
    executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now, jourExecution: ajouterJours(today, -2), verifiePar: null,
    verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin,
  });
  await op('ope_res', 'cli_a', 'Client Résultats', 'Pack résultats');
  await op('ope_tel', 'cli_n', 'Client Sans Tel', 'Pack sans téléphone');
  await op('ope_vide', 'cli_v', 'Client Sans Obs', 'Pack sans observation');
  const H = 3_600_000;
  for (const [i, o] of [
    observation('ope_res', 'operation', now - 4 * H, { resultats: 12, typeResultat: 'messages' }),
    observation('ope_res', 'operation', now - 8 * H, { resultats: 3400, typeResultat: 'couverture' }),
    observation('ope_tel', 'operation', now - 4 * H, { resultats: 7, typeResultat: 'clics' }),
    observation(SO, 'ouvert', now - 4 * H, { resultats: 25, typeResultat: 'clics', budgetType: 'quotidien', budgetCents: 500 }),
  ].entries()) await adminSet(`observationsPub/${o.sponsorId}_${o.creneau}_${i}`, o);
  await adminSet(`sponsorsOuverts/${SO}`, {
    clientId: 'cli_a', clientNom: 'Client Résultats', plateforme: 'meta', comptePubId: null, executePar: 'douaa', enregistrePar: uids.admin,
    debut: ajouterJours(today, -3), fin: null, statut: 'actif',
    paliers: [{ du: ajouterJours(today, -3), budgetUsdCents: 500, tauxVente: 360, parUid: uids.admin, le: now - 3 * 86_400_000 }],
    tauxAchat: 255, note: '', arreteLe: null, arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null,
    clotureLe: null, clotureParUid: null, ...meta,
  });
}

describe('Envoyer les résultats (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  const surveiller = (contexte) => {
    const externes = [];
    contexte.on('request', (r) => {
      const u = new URL(r.url());
      if (!['127.0.0.1', 'localhost'].includes(u.hostname) && !['www.gstatic.com', 'wa.me', 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(u.hostname)) externes.push(r.url());
    });
    return externes;
  };

  async function ouvrirDetail(page, opId) {
    await page.locator('#onglet-sponsors').click();
    await page.locator(`#fsp-${opId}`).waitFor();
    await page.locator(`#fsp-${opId} .carte-res-lien`).click();
  }

  it('fiche client : message prérempli, modifiable, wa.me exact, jamais de dollars', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_a', titre: 'Fiche client' });
    const externes = surveiller(contexte);
    await contexte.route('https://wa.me/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }));
    const avant = JSON.stringify(await adminGet('operations/ope_res'));
    await ouvrirDetail(page, 'ope_res');
    const bouton = page.locator('#btn-envoyer-resultats');
    await bouton.waitFor();
    assert.equal(await bouton.isDisabled(), false);
    assert.ok((await bouton.boundingBox()).height >= 48, 'bouton ≥ 48 px');
    await bouton.click();
    const zone = page.locator('#message-resultats');
    await zone.waitFor();
    const v = await zone.inputValue();
    assert.match(v, /^Bonjour Client Résultats, votre campagne a généré 12 messages \(couverture 3\u202F400\) et se termine le \d{2}\/\d{2}\/\d{4}\.$/);
    assert.doesNotMatch(v, /\$|USD|dollar|budget|1400|900|14/i, 'aucun montant USD / budget');
    const b = await zone.boundingBox();
    assert.ok(b.x >= 0 && b.x + b.width <= 390, 'tient dans 390 px');
    const ouvrir = page.getByRole('button', { name: 'Ouvrir WhatsApp' });
    assert.ok((await ouvrir.boundingBox()).height >= 48);
    await controlesMiseEnPage(page);

    // Un montant ajouté à la main est refusé : WhatsApp ne s'ouvre pas
    await zone.fill(`${v} Budget : 14 $`);
    await page.evaluate(() => document.getElementById('toasts')?.replaceChildren());
    await ouvrir.click();
    await page.getByText(/ne doit contenir ni dollars/).waitFor();
    assert.equal(contexte.pages().length, 1, 'aucune fenêtre WhatsApp ouverte');

    // Variante arabe puis message modifié : URL wa.me exacte
    await page.locator('select[name="langueWa"]').selectOption('ar');
    assert.match(await zone.inputValue(), /^مرحبا Client Résultats، حققت حملتك الإعلانية الرسائل: 12 \(الوصول: 3\u202F400\) وتنتهي بتاريخ \d{2}\/\d{2}\/\d{4}\.$/);
    await page.locator('select[name="langueWa"]').selectOption('fr');
    await zone.fill('Bonjour ! 12 messages & 3 400 personnes atteintes ?\nMerci.');
    const [popup] = await Promise.all([contexte.waitForEvent('page'), ouvrir.click()]);
    await popup.waitForLoadState('domcontentloaded');
    assert.equal(popup.url(), 'https://wa.me/213555123456?text=' + encodeURIComponent('Bonjour ! 12 messages & 3 400 personnes atteintes ?\nMerci.'));
    await popup.close();
    assert.equal(JSON.stringify(await adminGet('operations/ope_res')), avant, 'rien n\'est écrit');
    assert.deepEqual(externes, []);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('sans observation : message neutre ; sans téléphone : bouton désactivé avec explication', async () => {
    let o = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_v', titre: 'Fiche client' });
    await ouvrirDetail(o.page, 'ope_vide');
    await o.page.locator('#btn-envoyer-resultats').click();
    await o.page.locator('#message-resultats').waitFor();
    assert.match(await o.page.locator('#message-resultats').inputValue(), /^Bonjour Client Sans Obs, les résultats de votre campagne arrivent bientôt/);
    await o.page.locator('#res-etat').getByText(/Aucune observation/).waitFor();
    await o.contexte.close();

    o = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_n', titre: 'Fiche client' });
    await ouvrirDetail(o.page, 'ope_tel');
    await o.page.locator('#btn-envoyer-resultats').waitFor();
    assert.equal(await o.page.locator('#btn-envoyer-resultats').isDisabled(), true);
    await o.page.getByText(/numéro de téléphone du client est absent/).waitFor();
    assert.deepEqual(o.erreurs, []);
    await o.contexte.close();
  });

  it('sponsor ouvert : bouton, message depuis la dernière observation (clics), 390 px', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: `#/sponsor-ouvert/${SO}`, titre: 'Sponsor ouvert' });
    await contexte.route('https://wa.me/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }));
    const bouton = page.locator('#btn-so-resultats');
    await bouton.waitFor();
    assert.ok((await bouton.boundingBox()).height >= 48);
    await bouton.click();
    const zone = page.locator('#message-resultats');
    await zone.waitFor();
    assert.equal(await zone.inputValue(), 'Bonjour Client Résultats, votre campagne a généré 25 clics.');
    const [popup] = await Promise.all([contexte.waitForEvent('page'), page.getByRole('button', { name: 'Ouvrir WhatsApp' }).click()]);
    await popup.waitForLoadState('domcontentloaded');
    assert.equal(popup.url(), 'https://wa.me/213555123456?text=' + encodeURIComponent('Bonjour Client Résultats, votre campagne a généré 25 clics.'));
    await popup.close();
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
