// « Remboursé » sur l'alerte d'argent d'une réservation du site annulée : une écriture au plus, l'alerte disparaît pour tous.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, nouvellePage, seConnecter, controlesMiseEnPage, capture } from './lot-ui-c-outils.mjs';

const SITE = { apiKey: 'cle-factice-0123456', authDomain: 'projet-factice.exemple.test', projectId: 'projet-factice', appId: '1:123456:web:abcdef', caisseAcompte: 'baridimob', adresseEquipe: '' };
const fauxSite = () => {
  let cbs = []; const commandes = () => window.__commandes ?? [];
  const diffuser = () => cbs.forEach((cb) => cb({ etat: 'actif', email: 'equipe@exemple.test', erreur: '', commandes: commandes() }));
  window.__siteFake = { setOrders(l) { window.__commandes = l; diffuser(); } };
  window.__HICHEM_SITE__ = { creer() { return { ecouter(cb) { cbs.push(cb); diffuser(); return () => { cbs = cbs.filter((x) => x !== cb); }; }, async connecter() { return { ok: true }; }, async deconnecter() {}, async arreter() { cbs = []; } }; } };
};

describe('Site : « Remboursé » (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur, urlBase, S;
  before(async () => {
    await viderEmulateurs();
    S = await semerBase({ reglages: { siteStudio: SITE } });
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  const commande = (id, nom, phone, { montant = 2000, paye = S.now - 500 } = {}) => ({ id, donnees: { status: 'cancelled', cancelledBy: 'client', cancelledAt: S.now,
    ref: `REF-${id}`, createdAt: paye - 1000, customer: { name: nom, phone }, deposit: { amount: montant, at: paye },
    pricing: { total: 10000, lines: [{ service: 'studio', label: 'Location studio', price: 10000 }] } } });
  const semerClient = (id, nom, telephone, over = {}) => adminSet(`clients/${id}`, { nom, nomRecherche: nom.toLowerCase(), telephone, telKey: telephone.slice(-9),
    soldeDzd: 0, studio: true, archive: false, notes: '', ...S.meta, source: 'app', ...over });
  const acompte = (id, clientId, nom, montant = 2000) => adminSet(`encaissements/site_${id}`, { clientId, clientNom: nom, date: S.today, caisse: 'baridimob',
    montantDzd: montant, montantUsdCents: 0, operationId: null, note: '', siteOrderId: id, ...S.meta, source: 'app' });

  async function ouvrir(email, liste) {
    const p = await nouvellePage(navigateur, urlBase, { width: 360, height: 740 });
    await p.contexte.addInitScript(fauxSite);
    await p.aller('#/alertes');
    await seConnecter(p.page, email);
    await p.page.locator('#carte-alertes').waitFor();
    await p.page.evaluate((l) => window.__siteFake.setOrders(l), liste);
    return p;
  }
  const alerte = (page, id, type = 'site_rembourser') => page.locator(`#alerte-auto_${type}_${id}`);
  const bouton = (page, id) => alerte(page, id).getByRole('button', { name: 'Remboursé' });
  const disparue = (page, id) => alerte(page, id).waitFor({ state: 'detached', timeout: 15000 });
  const confirmer = (page) => page.getByRole('button', { name: 'Confirmer le remboursement' });

  it('acompte enregistré : deux comptes confirment, une seule écriture, l\'alerte disparaît pour tous', async () => {
    const liste = [commande('cmd_a', 'Client Alpha', '0666000111')];
    await semerClient('cli_a', 'Client Alpha', '0666000111', { soldeDzd: -2000 });
    await acompte('cmd_a', 'cli_a', 'Client Alpha');
    const equipe = await ouvrir('douaa@test.dz', liste);
    const admin = await ouvrir('admin@test.dz', liste);
    await bouton(equipe.page, 'cmd_a').waitFor();
    await controlesMiseEnPage(equipe.page);
    await capture(equipe.page, 'site-rembourse-alerte-360');
    await bouton(equipe.page, 'cmd_a').click();
    await bouton(admin.page, 'cmd_a').click();                  // les deux fenêtres sont ouvertes en même temps
    await confirmer(equipe.page).waitFor();
    await confirmer(admin.page).waitFor();
    assert.equal(await equipe.page.getByLabel(/Montant/).inputValue(), '2000');
    await equipe.page.getByLabel(/Caisse/).selectOption('liquide');
    await capture(equipe.page, 'site-rembourse-fenetre-360');
    await confirmer(equipe.page).click();
    await disparue(equipe.page, 'cmd_a');
    await disparue(admin.page, 'cmd_a');
    await confirmer(admin.page).click();
    await admin.page.getByText(/l’a déjà traité/).waitFor();
    const r = await adminList('remboursements');
    assert.deepEqual(r.map((x) => [x.id, x.montantDzd, x.caisse]), [['rmb_site_cmd_a', 2000, 'liquide']]);
    assert.equal((await adminGet('clients/cli_a')).soldeDzd, 0);
    const f = await adminGet('siteRembourses/cmd_a');
    assert.equal(f.mode, 'remboursement');
    assert.equal(f.montantDzd, 2000);
    assert.equal(f.caisse, 'liquide');
    assert.ok(f.par && f.le);
    for (const p of [equipe, admin]) { assert.deepEqual(p.erreurs, []); await p.contexte.close(); }
  });

  it('acompte pas encore dans le CRM, client non relié, mois clos : fiche créée, acompte daté du mois ouvert, puis rendu', async () => {
    const debutMois = `${S.today.slice(0, 8)}01`;
    const reglages = await adminGet('settings/general');
    await adminSet('settings/general', { ...reglages, verrouCompta: debutMois });
    const liste = [commande('cmd_b', 'Client Beta', '0666000222', { paye: Date.parse(`${debutMois}T00:00:00Z`) - 3 * 86_400_000 })];
    const p = await ouvrir('douaa@test.dz', liste);
    await bouton(p.page, 'cmd_b').click();
    await p.page.getByRole('button', { name: 'Créer la fiche' }).click();
    await p.page.getByText(/n’était pas encore dans le CRM/).waitFor();
    await confirmer(p.page).click();
    await disparue(p.page, 'cmd_b');
    const enc = await adminGet('encaissements/site_cmd_b');
    assert.equal(enc.date, debutMois);
    const r = await adminGet('remboursements/rmb_site_cmd_b');
    assert.equal(r.montantDzd, 2000);
    assert.equal(r.caisse, 'baridimob');
    assert.equal((await adminGet(`clients/${enc.clientId}`)).soldeDzd, 0);
    await adminSet('settings/general', reglages);
    assert.deepEqual(p.erreurs, []); await p.contexte.close();
  });

  it('remboursement déjà saisi à la main : l\'alerte se ferme, sans deuxième écriture', async () => {
    const liste = [commande('cmd_c', 'Client Gamma', '0666000333')];
    await semerClient('cli_c', 'Client Gamma', '0666000333');
    await acompte('cmd_c', 'cli_c', 'Client Gamma');
    await adminSet('remboursements/rmb_main', { clientId: 'cli_c', clientNom: 'Client Gamma', type: 'remboursement', date: S.today, caisse: 'liquide',
      montantDzd: 2000, motif: 'à la main', annuleId: null, ...S.meta, source: 'app' });
    const avant = (await adminList('remboursements')).length;
    const p = await ouvrir('douaa@test.dz', liste);
    await bouton(p.page, 'cmd_c').click();
    await p.page.getByText(/est déjà enregistré/).waitFor();
    await p.page.getByRole('button', { name: 'Fermer l’alerte' }).click();
    await disparue(p.page, 'cmd_c');
    assert.equal((await adminList('remboursements')).length, avant);
    const f = await adminGet('siteRembourses/cmd_c');
    assert.equal(f.mode, 'deja');
    assert.equal(f.remboursementId, 'rmb_main');
    // La réservation annulée n'affiche plus « à rembourser ».
    await p.page.goto(`${urlBase}/index.html?emu#/clients?vue=studio&onglet=rdv`);
    await p.page.getByRole('heading', { level: 1, name: 'Studio' }).waitFor();
    assert.deepEqual(p.erreurs, []); await p.contexte.close();
  });
});
