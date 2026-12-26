// « Arrêter et facturer le consommé » : un employé arrête depuis la fiche client (données FICTIVES).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SAUTER, playwright, adminGet, adminList, adminSet, viderEmulateurs, semerBase, serveurStatique, nouvellePage, seConnecter, controlesMiseEnPage, texte, capture } from './lot-ui-c-outils.mjs';

describe('Arrêter et facturer le consommé (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur, urlBase, S;
  before(async () => {
    await viderEmulateurs();
    S = await semerBase();
    await adminSet('clients/cli_a', { nom: 'Client Alpha', nomRecherche: 'client alpha', telephone: '0555 12 34 56', telKey: '555123456', instagram: '', notes: '',
      studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd: 1000, detteDepuis: S.today, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...S.meta });
    await adminSet('operations/ope_a', { clientId: 'cli_a', clientNom: 'Client Alpha', offreId: null, libelle: 'Campagne test', plateforme: 'meta', comptePubId: null,
      prixDzd: 9000, budgetUsdCents: 3000, tauxAchat: 255, dureeJours: 5, date: S.today, commandeLe: S.now, statut: 'lance', executePar: 'douaa',
      enregistrePar: S.uids?.douaa ?? 'u', dateExecution: S.now - 3600_000, jourExecution: S.today, verifiePar: null, verifieParUid: null, verifieLe: null,
      erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app', ...S.meta });
    await adminSet('encaissements/enc_a', { clientId: 'cli_a', clientNom: 'Client Alpha', date: S.today, caisse: 'liquide', montantDzd: 8000, montantUsdCents: 0, operationId: 'ope_a', note: '', source: 'app', ...S.meta });
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('sponsor prolongé : le consommé remplit l’origine puis la prolongation', async () => {
    const op = (o) => ({ clientId: 'cli_b', clientNom: 'Client Bravo', offreId: null, libelle: 'Prolongé', plateforme: 'meta', comptePubId: null,
      tauxAchat: 255, date: S.today, commandeLe: S.now, statut: 'lance', executePar: 'douaa', enregistrePar: 'u', dateExecution: S.now - 3600_000,
      jourExecution: S.today, verifiePar: null, verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true,
      note: '', source: 'app', ...S.meta, ...o });
    await adminSet('clients/cli_b', { nom: 'Client Bravo', nomRecherche: 'client bravo', telephone: '0666 00 01 11', telKey: '666000111', instagram: '', notes: '',
      studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd: 12000, detteDepuis: S.today, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...S.meta });
    await adminSet('operations/ope_b', op({ prixDzd: 9000, budgetUsdCents: 3000, dureeJours: 5, suite: { jours: 3, dzd: 3000, usd: 1000, derniere: 'pro_ope_b_1' } }));
    await adminSet('operations/pro_ope_b_1', op({ prixDzd: 3000, budgetUsdCents: 1000, dureeJours: 3 }));
    const { contexte, page, erreurs, aller } = await nouvellePage(navigateur, urlBase, { width: 390, height: 844 });
    await aller('#/clients/cli_b');
    await seConnecter(page, 'douaa@test.dz');
    await page.locator('#onglet-sponsors').click();
    await page.locator('#fsp-ope_b').click();
    await page.getByRole('button', { name: 'Arrêter et facturer le consommé' }).click();
    await page.locator('#arret-consomme').fill('35');
    await page.getByRole('button', { name: 'Arrêter et facturer', exact: true }).click();
    await page.locator('#fsp-ope_b').getByText(/Arrêté par le client/).waitFor();
    const [a, b] = [await adminGet('operations/ope_b'), await adminGet('operations/pro_ope_b_1')];
    assert.deepEqual([a.prixDzd, a.budgetUsdCents, a.suite.dzd, a.suite.usd, b.prixDzd, b.budgetUsdCents, b.statut], [9000, 3000, 1500, 500, 1500, 500, 'termine']);
    assert.equal((await adminGet('clients/cli_b')).soldeDzd, 10500);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('employé : saisie, aperçu, prix au prorata, avance, alerte dirigeant ; admin : annulation', async () => {
    const { contexte, page, erreurs, aller } = await nouvellePage(navigateur, urlBase, { width: 360, height: 740 });
    await aller('#/clients/cli_a');
    await seConnecter(page, 'douaa@test.dz');
    await page.locator('#onglet-sponsors').first().click();
    const carte = page.locator('#fsp-ope_a');
    await carte.waitFor();
    await carte.click();
    await page.getByRole('button', { name: 'Arrêter et facturer le consommé' }).click();
    await page.locator('#arret-consomme').fill('40');
    await page.getByRole('button', { name: 'Arrêter et facturer', exact: true }).click();
    assert.match(await texte(page, 'dialog[open]'), /dépasse le budget/);
    await page.locator('#arret-consomme').fill('10');
    assert.match((await texte(page, '#arret-apercu')).replace(/\s+/g, ' '), /3 000 DA.*9 000 DA.*6 000 DA/);
    await controlesMiseEnPage(page);
    await capture(page, 'arret-sponsor-360');
    await page.getByRole('button', { name: 'Arrêter et facturer', exact: true }).dblclick();
    await carte.getByText(/Arrêté par le client/).waitFor();

    const op = await adminGet('operations/ope_a');
    assert.deepEqual([op.statut, op.prixDzd, op.budgetUsdCents, op.arret.prixAvantDzd], ['termine', 3000, 1000, 9000]);
    assert.equal((await adminGet('clients/cli_a')).soldeDzd, -5000, 'trop-payé = avance');
    const alertes = (await adminList('alertes')).filter((x) => x.lien?.id === 'cli_a');
    assert.deepEqual(alertes.map((a) => [a.visibilite, a.niveau]), [['admin', 'urgent']]);
    assert.equal((await adminList('journal')).filter((j) => j.action === 'operation.arreter' && j.refId === 'ope_a').length, 1);
    assert.deepEqual(erreurs, []);
    await contexte.close();

    const a = await nouvellePage(navigateur, urlBase, { width: 1280, height: 800 });
    await a.aller('#/clients/cli_a');
    await seConnecter(a.page, 'admin@test.dz');
    await a.page.locator('#onglet-sponsors').first().click();
    await a.page.locator('#fsp-ope_a').click();
    await a.page.getByRole('button', { name: 'Annuler l\'arrêt' }).click();
    await a.page.locator('dialog[open]').getByRole('button', { name: 'Annuler l\'arrêt' }).click();
    await a.page.locator('#fsp-ope_a').getByText(/Arrêté par le client/).waitFor({ state: 'detached' });
    const apres = await adminGet('operations/ope_a');
    assert.deepEqual([apres.statut, apres.prixDzd, apres.budgetUsdCents, apres.arret], ['lance', 9000, 3000, null]);
    assert.equal((await adminGet('clients/cli_a')).soldeDzd, 1000);
    assert.deepEqual(a.erreurs, []);
    await a.contexte.close();
  });
});
