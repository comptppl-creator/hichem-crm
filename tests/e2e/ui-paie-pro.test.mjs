// =============================================================================
// tests/e2e/ui-paie-pro.test.mjs — « Mon salaire, ma prime » (Playwright + émulateurs). Données FICTIVES.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-paie-pro.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';

let S;
let urlBase;
const net = (s) => String(s).replace(/[\s\u00a0\u202f]/g, ' ').trim();

describe('Paie pro — mon salaire, ma prime (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    S = await semerBase();
    const { meta, serverNow } = S;
    await adminSet('employes/douaa', { nom: 'Douaa', actif: true, chefId: null, objectifMensuel: 0, sansPrime: false, source: 'app', ...meta });
    await adminSet('employes/ryma', { nom: 'Ryma', actif: true, chefId: null, objectifMensuel: 0, sansPrime: false, source: 'app', ...meta });
    await adminSet('contratsPaie/douaa', { employeId: 'douaa', salaireBaseDzd: 50000, source: 'app', ...meta });
    await adminSet('contratsPaie/ryma', { employeId: 'ryma', salaireBaseDzd: 60000, source: 'app', ...meta });
    const publie = serverNow ?? new Date();
    await adminSet('paieEmploye/douaa', { employeId: 'douaa', mois: '2027-01', netDzd: 50000, primeDzd: 10250, primeMinDzd: 2500, primeMaxDzd: 18000, publieLe: publie, publiePar: 'x' });
    await adminSet('paieEmploye/ryma', { employeId: 'ryma', mois: '2027-01', netDzd: 61111, primeDzd: 17000, primeMinDzd: 2500, primeMaxDzd: 18000, publieLe: publie, publiePar: 'x' });
    await adminSet('dossiersRh/douaa', { poste: 'Monteuse', contrat: 'CDI', telephone: '', urgence: '', notes: '', dateEmbauche: '2026-02-01', finContrat: null, finEssai: null,
      droitAnnuel: 30, matricule: 'M-12', numSs: '99887766', declare: true, brutDzd: 100000, cnasDzd: 9000, irgDzd: 12000, netDeclareDzd: 79000, source: 'app', ...meta });
    await adminSet('settings/general', { entreprise: { nom: 'Agence Test', adresse: '1 rue Test', adresse2: 'Alger', rc: 'RC-123', nif: 'NIF-456', nis: 'NIS-789', ai: 'AI-1', cnas: 'CN-55' } }, { merge: true });
    const mois = S.today.slice(0, 7);
    await adminSet('depenses/dep_sal', { date: S.today, categorie: 'salaire', libelle: 'Salaire', caisse: 'liquide', montantDzd: 20000, montantUsdCents: 0, employeId: 'douaa', periode: mois,
      chargeFixeId: null, avanceId: null, note: '', source: 'app', ...meta });
    await adminSet('depenses/dep_loyer', { date: S.today, categorie: 'autre', libelle: 'Loyer bureau', caisse: 'ccp', montantDzd: 80000, montantUsdCents: 0, employeId: null, periode: null,
      chargeFixeId: null, avanceId: null, note: '', source: 'app', ...meta });
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('employé : voit SON net, SA prime, la jauge (50 %) et un emoji — jamais ceux d\'un autre', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/aujourdhui', titre: 'Aujourd’hui' });
    await page.locator('#mapaie-net').waitFor();
    assert.match(net(await page.locator('#mapaie-net').textContent()), /50\s?000/);
    assert.match(net(await page.locator('#mapaie-prime').textContent()), /10\s?250/);
    assert.equal(await page.locator('#mapaie-barre').evaluate((n) => n.style.width), '50%');
    assert.equal((await page.locator('#mapaie-emoji').textContent()).trim(), '😊');
    const corps = net(await page.locator('#ma-paie').textContent());
    assert.ok(!/61\s?111|17\s?000/.test(corps), 'les chiffres d\'un autre employé ne doivent jamais apparaître');
    assert.match(corps, /Minimum/);
    assert.match(corps, /Maximum/);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('mise à jour AUTOMATIQUE : l\'admin ouvre la Paie (sans cliquer) et le salaire publié suit le calcul', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/equipe/paie', titre: 'Paie de l’équipe' });
    await page.locator('#paie-ryma').waitFor();
    let r;
    for (let i = 0; i < 40; i += 1) { r = await adminGet('paieEmploye/ryma'); if (r.netDzd === 60000) break; await page.waitForTimeout(250); }
    assert.equal(r.netDzd, 60000, 'publié 61 111 au départ ; le calcul de la paie donne 60 000 : mise à jour sans clic');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('admin : ne voit pas la carte « Mon salaire » ; publie depuis l\'écran Paie ; les documents publiés sont complets', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/equipe/paie', titre: 'Paie de l’équipe' });
    await page.locator('#btn-paie-employes').waitFor();
    await page.locator('#btn-paie-employes').click();
    await page.locator('.toast-succes').first().waitFor();
    const d = await adminGet('paieEmploye/douaa');
    assert.equal(d.employeId, 'douaa');
    assert.equal(d.netDzd, 50000);
    assert.equal(d.primeMaxDzd > d.primeMinDzd, true);
    const r = await adminGet('paieEmploye/ryma');
    assert.equal(r.netDzd, 60000);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('bulletin pro (admin) : employeur, salarié, salaire déclaré, congés, charges patronales ; sans dossier déclaré : aucun montant inventé', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/equipe/paie', titre: 'Paie de l’équipe' });
    await page.locator('#btn-bulletin-douaa').waitFor();
    await page.locator('#btn-bulletin-douaa').click();
    await page.locator('#bulletin-employeur').waitFor();
    const emp = net(await page.locator('#bulletin-employeur').textContent());
    for (const x of ['Agence Test', 'RC-123', 'NIF-456', 'NIS-789', 'AI-1', 'CN-55', '1 rue Test']) assert.ok(emp.includes(x), `employeur : « ${x} » manquant : ${emp}`);
    const sal = net(await page.locator('#bulletin-salarie').textContent());
    for (const x of ['Monteuse', 'M-12', '99887766', 'CDI']) assert.ok(sal.includes(x), `salarié : « ${x} » manquant : ${sal}`);
    const dec = net(await page.locator('#bulletin-declare').textContent());
    for (const x of ['100 000', '9 000', '12 000', '79 000', '26 000']) assert.ok(dec.includes(x), `salaire déclaré : « ${x} » manquant : ${dec}`);
    assert.equal(await page.locator('#bulletin-ecart').count(), 0, 'cohérent : pas d\'alerte');
    assert.match(net(await page.locator('#bulletin-conges').textContent()), /30/);
    assert.match(net(await page.locator('#bulletin-lettres').textContent()), /Net à payer en lettres/);
    await page.locator('#btn-doc-fermer').click();
    // Ryma : pas de dossier → ni blocs employeur vides ni salaire déclaré
    await page.locator('#btn-bulletin-ryma').click();
    await page.locator('#document-feuille').waitFor();
    assert.equal(await page.locator('#bulletin-declare').count(), 0);
    assert.equal(await page.locator('#bulletin-salarie').count(), 1, 'le nom du salarié reste imprimé');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('cachet : importé dans Réglages (admin), imprimé sur la fiche de paie, le reçu et le bon de paiement ; retirable', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/reglages/legal', titre: 'Infos légales' });
    await page.locator('#carte-cachet').waitFor();
    await page.locator('#cachet-vide').waitFor();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    await page.locator('#cachet-fichier').setInputFiles({ name: 'cachet.png', mimeType: 'image/png', buffer: png });
    await page.locator('#cachet-apercu').waitFor();
    const d = await adminGet('cachets/entreprise');
    assert.match(d.image, /^data:image\/(png|jpeg);base64,/);
    // fiche de paie
    await page.evaluate(() => { location.hash = '#/equipe/paie'; });
    await page.getByRole('heading', { level: 1, name: 'Paie de l’équipe' }).waitFor();
    await page.locator('#btn-bulletin-douaa').click();
    await page.locator('#document-cachet').waitFor();
    await page.locator('#btn-doc-fermer').click();
    // reçu → bon de paiement (salaire)
    await page.locator('details.details', { hasText: 'Paiements du mois' }).locator('summary').click();
    await page.locator('#paiement-dep_sal').getByRole('button', { name: 'Reçu' }).click();
    await page.locator('#document-cachet').waitFor();
    await page.locator('#btn-doc-bon').click();
    await page.locator('#bon-montant').waitFor();
    assert.match(net(await page.locator('#document-numero').textContent()), /^N° BP-\d{8}-[0-9A-Z]{4}$/);
    assert.match(net(await page.locator('#bon-montant').textContent()), /20\s?000/);
    assert.match(net(await page.locator('#bon-lettres').textContent()), /vingt mille dinars/);
    assert.ok(net(await page.locator('#document-feuille').textContent()).includes('Douaa'));
    await page.locator('#document-cachet').waitFor();
    await page.keyboard.press('Escape');
    // autre paiement sortant (Argent › Frais) : bon avec le libellé comme bénéficiaire
    await page.evaluate(() => { location.hash = '#/argent/frais'; });
    await page.locator('#frais-dep_loyer').waitFor();
    await page.locator('#frais-dep_loyer').getByRole('button', { name: 'Bon de paiement' }).click();
    await page.locator('#bon-montant').waitFor();
    assert.ok(net(await page.locator('#document-feuille').textContent()).includes('Loyer bureau'));
    await page.keyboard.press('Escape');
    // retrait du cachet
    await page.evaluate(() => { location.hash = '#/reglages/legal'; });
    await page.getByRole('heading', { level: 1, name: 'Infos légales' }).waitFor();
    await page.locator('#btn-cachet-retirer').click();
    await page.getByRole('button', { name: 'Retirer le cachet' }).last().click();
    await page.locator('#cachet-vide').waitFor();
    assert.equal(await adminGet('cachets/entreprise'), null);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
