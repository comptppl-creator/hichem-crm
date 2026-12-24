// =============================================================================
// tests/e2e/ui-cloture-caisse.test.mjs — « Clôture de caisse » (D55, §48) : navigateur 390 px + émulateurs.
//   Horloge SIMULÉE (context.clock.setFixedTime) : l'heure d'Alger du test ne dépend pas de l'heure réelle ; le jour reste le jour
//   réel (les règles comparent le jour au temps du serveur). Employé : bandeau, comptage À L'AVEUGLE (théorique caché avant la
//   saisie, montré après), jamais les autres caisses ; admin : écart en alerte + historique filtrable ; correction 10 min ;
//   avant 16:00 et avant `caisses.depuis` : rien ; réglage de l'heure de fermeture.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-cloture-caisse.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, FS, PROJET, playwright, adminSet, adminGet, creerCompte, viderEmulateurs, semerBase, serveurStatique, nouvellePage, seConnecter, controlesMiseEnPage, jourAlger,
} from './lot-ui-c-outils.mjs';
import { msDe, ajouterJours } from '../../src/core/dates.js';

// Les montants sont isolés (marques bidi U+2066-2069) pour l'affichage : on les retire avant de comparer
const net = (x) => x.replace(/[\u2066-\u2069]/g, '');
let S;
let urlBase;
let F;            // horloge simulée : aujourd'hui (jour réel d'Alger) à 17:00, ou l'heure réelle si elle est plus tardive
let aujourdhui;

async function semer() {
  S = await semerBase({ caisses: { liquideDzd: 100000, baridimobDzd: 200000, usdtCents: 20000 }, reglages: { heureFermeture: '23:58' } });
  const { now, today, uids } = S;
  aujourdhui = today;
  F = Math.max(now, msDe(today, '17:00'));
  const m = { source: 'app', createdAt: now - 60_000, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin };
  // Théorique du liquide à 17:00 = 100 000 (ouverture) + 10 000 − 2 500 = 107 500 ; BaridiMob (50 000) ne compte pas
  await adminSet('encaissements/enc_c1', { clientId: 'cli_c', clientNom: 'Client C', montantDzd: 10000, montantUsdCents: 0, caisse: 'liquide', date: today, mode: 'liquide', note: '', ...m });
  await adminSet('encaissements/enc_c2', { clientId: 'cli_c', clientNom: 'Client C', montantDzd: 50000, montantUsdCents: 0, caisse: 'baridimob', date: today, mode: 'baridimob', note: '', ...m });
  await adminSet('depenses/dep_c1', { libelle: 'Café', categorie: 'autre', montantDzd: 2500, montantUsdCents: 0, caisse: 'liquide', date: today, note: '', ...m });
}

const comptageBrut = (id, over) => ({
  date: today(), creneau: '16h', uid: 'uid_ryma', nom: 'Ryma', montantDzd: 1000, theoriqueDzd: 1000, ecartDzd: 0, note: '', creeLe: S.now - 3_600_000,
  corrige: false, corrigeLe: null, montantInitialDzd: null, ...over,
});
const today = () => aujourdhui;

async function ouvrir(navigateur, email, instant, { hash = '#/aujourdhui' } = {}) {
  const o = await nouvellePage(navigateur, urlBase, { width: 390, height: 844 });
  await o.contexte.clock.setFixedTime(instant);
  await o.aller(hash);
  await seConnecter(o.page, email);
  await o.page.locator('#app .coquille').waitFor();
  return o;
}

describe('Clôture de caisse (navigateur + émulateurs)', { skip: SAUTER, timeout: 900_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('avant 16:00 : aucun bandeau ; 16:00 : bandeau « Comptage de 16 h » (non bloquant) ; avant `caisses.depuis` : rien', async () => {
    let o = await ouvrir(navigateur, 'douaa@test.dz', msDe(aujourdhui, '15:59'));
    await o.page.locator('#btn-nouveau-sponsoring').waitFor();
    assert.equal(await o.page.locator('#cloture-caisse').count(), 0);
    await o.contexte.close();
    o = await ouvrir(navigateur, 'douaa@test.dz', msDe(aujourdhui, '16:00'));
    await o.page.locator('#cloture-caisse').waitFor();
    assert.ok(await o.page.locator('#cloture-16h-compter').isVisible());
    assert.match(net(await o.page.locator('#cloture-fin').textContent()), /à partir de 23:58/);       // fermeture réglée dans les réglages
    assert.ok(await o.page.locator('#btn-nouveau-sponsoring').isVisible(), 'bandeau non bloquant');
    assert.deepEqual(o.erreurs, []);
    await o.contexte.close();
    // Avant le départ comptable (depuis = il y a 40 jours) : un jour plus ancien → rien
    o = await ouvrir(navigateur, 'douaa@test.dz', msDe(ajouterJours(S.depuis, -1), '17:00'));
    await o.page.locator('#btn-nouveau-sponsoring').waitFor();
    assert.equal(await o.page.locator('#cloture-caisse').count(), 0);
    await o.contexte.close();
  });

  it('employé : comptage à l\'aveugle — théorique caché avant la saisie, montré après ; écart écrit ; jamais les autres caisses', async () => {
    const { uids } = S;
    const o = await ouvrir(navigateur, 'douaa@test.dz', F);
    const { page } = o;
    await page.locator('#cloture-16h-compter').waitFor();
    const avant = await page.locator('body').innerText();
    assert.ok(!/107\s?500/.test(avant), 'le théorique n\'est pas affiché avant la saisie');
    await page.locator('#cloture-16h-compter').click();
    const dlg = page.locator('dialog.modale');
    await dlg.waitFor();
    assert.ok(!/107\s?500/.test(await dlg.innerText()), 'ni dans la fenêtre de saisie');
    // 390 px : le message d'erreur vide ne laisse pas de pastille « ! » seule
    assert.equal(await dlg.locator('#cloture-msg').isVisible(), false, 'message d\'erreur vide masqué');
    // Saisie invalide : message, rien d'écrit
    await dlg.getByLabel('Liquide compté (DA)').fill('12,5');
    await dlg.locator('#cloture-enregistrer').click();
    assert.ok((await dlg.locator('#cloture-msg').textContent()).trim().length > 0);
    assert.equal(await adminGet(`comptagesCaisse/${aujourdhui}_16h`), null);
    await controlesMiseEnPage(page);
    await dlg.getByLabel('Liquide compté (DA)').fill('107 000');
    await dlg.getByLabel(/Note/).fill('billet de 500 manquant');
    await dlg.locator('#cloture-enregistrer').click();
    // Seulement maintenant : le théorique et l'écart
    await page.locator('#cloture-resultat').waitFor();
    const res = net(await page.locator('#cloture-resultat').textContent());
    assert.match(res, /Compté 107\s?000\s?DA/);
    assert.match(res, /attendu 107\s?500\s?DA/);
    assert.match(res, /écart de −500\s?DA \(en moins\)/);
    assert.match(res, /Rien n’a été corrigé dans la caisse/);
    await page.locator('#cloture-resultat-ok').click();
    await page.locator('#cloture-16h-fait').waitFor();
    assert.match(net(await page.locator('#cloture-16h-fait').textContent()), /Comptage de 16 h fait\..*Compté 107\s?000\s?DA.*attendu 107\s?500\s?DA.*écart −500/);
    const d = await adminGet(`comptagesCaisse/${aujourdhui}_16h`);
    assert.deepEqual([d.date, d.creneau, d.uid, d.nom, d.montantDzd, d.theoriqueDzd, d.ecartDzd, d.note, d.corrige, d.montantInitialDzd],
      [aujourdhui, '16h', uids.douaa, 'Douaa', 107000, 107500, -500, 'billet de 500 manquant', false, null]);
    const brut = await (await fetch(`http://${FS}/v1/projects/${PROJET}/databases/(default)/documents/comptagesCaisse/${aujourdhui}_16h`, { headers: { authorization: 'Bearer owner' } })).json();
    assert.ok(brut.fields.creeLe.timestampValue, 'creeLe = horodatage serveur');
    // Aucune autre caisse montrée à l'employé (BaridiMob : 50 000 encaissés et 200 000 d'ouverture ; USDT : 200 $)
    const apres = await page.locator('body').innerText();
    assert.ok(!/50\s?000/.test(apres) && !/200\s?000/.test(apres) && !/USDT|BaridiMob/i.test(apres), 'aucune autre caisse montrée');
    // Rien d'autre n'a bougé : aucun mouvement ni solde écrit
    assert.equal((await adminGet('settings/general')).caisses.liquideDzd, 100000);
    assert.deepEqual(o.erreurs, []);
    await o.contexte.close();
  });

  it('admin : l\'écart apparaît en alerte (employé, créneau, compté / attendu / écart) ; historique filtrable ; rien n\'est corrigé', async () => {
    const { uids } = S;
    await adminSet(`comptagesCaisse/${ajouterJours(aujourdhui, -1)}_fin`, comptageBrut('x', { date: ajouterJours(aujourdhui, -1), creneau: 'fin', uid: uids.douaa, nom: 'Douaa', montantDzd: 5000, theoriqueDzd: 5000, ecartDzd: 0 }));
    await adminSet(`comptagesCaisse/${ajouterJours(aujourdhui, -3)}_16h`, comptageBrut('y', { date: ajouterJours(aujourdhui, -3), creneau: '16h', montantDzd: 3200, theoriqueDzd: 3000, ecartDzd: 200, note: 'pièces en plus' }));
    await adminSet(`comptagesCaisse/${ajouterJours(aujourdhui, -20)}_fin`, comptageBrut('z', { date: ajouterJours(aujourdhui, -20), creneau: 'fin', montantDzd: 100, theoriqueDzd: 400, ecartDzd: -300 }));
    const o = await ouvrir(navigateur, 'admin@test.dz', F);
    const { page } = o;
    await page.locator('#ecarts-caisse-carte').waitFor();
    // 7 derniers jours : l'écart du jour (−500, Douaa) et celui d'il y a 3 jours (+200, Ryma) ; pas celui d'il y a 20 jours ni le comptage juste
    const lignes = page.locator('#ecarts-caisse-liste ul.liste > li');
    assert.equal(await lignes.count(), 2);
    const premiere = net(await lignes.first().textContent());
    assert.match(premiere, /Comptage de 16 h · Douaa/);
    assert.match(premiere, /Compté 107\s?000\s?DA · attendu 107\s?500\s?DA · écart −500/);
    assert.match(premiere, /billet de 500 manquant/);
    assert.match(net(await lignes.nth(1).textContent()), /Ryma.*écart \+200.*pièces en plus/s);
    assert.equal(await page.locator('#ecarts-caisse-carte').evaluate((n) => n.className.includes('ton-alerte')), true);
    // L'admin peut compter aussi (bandeau) mais voit les chiffres du comptage de Douaa sans le refaire
    assert.match(net(await page.locator('#cloture-16h-fait').textContent()), /fait par Douaa.*écart −500/);
    // Historique : replié, lu à l'ouverture ; filtres (30 jours, écarts seulement par défaut)
    await page.locator('#hist-ouvrir').click();
    await page.locator('#hist-stats').waitFor();
    assert.match(net(await page.locator('#hist-stats').textContent()), /3 comptage\(s\) · 3 écart\(s\) · cumul −600/);
    const f = (nom) => page.locator(`#hist-comptages [data-champ="${nom}"] select`);
    await f('affichage').selectOption('tous');
    assert.match(net(await page.locator('#hist-stats').textContent()), /4 comptage\(s\) · 3 écart\(s\) · cumul −600/);
    await f('periode').selectOption('7');
    assert.match(net(await page.locator('#hist-stats').textContent()), /3 comptage\(s\) · 2 écart\(s\) · cumul −300/);
    await f('creneau').selectOption('fin');
    assert.match(net(await page.locator('#hist-stats').textContent()), /1 comptage\(s\) · 0 écart\(s\) · cumul 0/);
    await f('creneau').selectOption('tous');
    await f('employe').selectOption('uid_ryma');
    assert.match(net(await page.locator('#hist-stats').textContent()), /1 comptage\(s\) · 1 écart\(s\) · cumul \+200/);
    await f('employe').selectOption('tous');
    await f('affichage').selectOption('ecarts');
    await f('periode').selectOption('90');
    assert.equal(await page.locator('#hist-comptages-liste-liste ul.liste > li').count(), 3);
    // Aucune correction automatique : le livre de caisse et les réglages n'ont pas bougé
    assert.equal((await adminGet('settings/general')).caisses.liquideDzd, 100000);
    await controlesMiseEnPage(page);
    assert.deepEqual(o.erreurs, []);
    await o.contexte.close();
  });

  it('employé : correction d\'une erreur de saisie une seule fois ; un collègue voit « déjà fait » sans aucun chiffre', async () => {
    const { uids, meta } = S;
    // Douaa a compté il y a 2 minutes (par rapport à l'horloge simulée) : horodatage Firestore posé par l'amorçage
    const iso = new Date(F - 120_000).toISOString();
    await fetch(`http://${FS}/v1/projects/${PROJET}/databases/(default)/documents/comptagesCaisse/${aujourdhui}_16h`, {
      method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
      body: JSON.stringify({ fields: {
        date: { stringValue: aujourdhui }, creneau: { stringValue: '16h' }, uid: { stringValue: uids.douaa }, nom: { stringValue: 'Douaa' },
        montantDzd: { integerValue: '107000' }, theoriqueDzd: { integerValue: '107500' }, ecartDzd: { integerValue: '-500' }, note: { stringValue: '' },
        creeLe: { timestampValue: iso }, corrige: { booleanValue: false }, corrigeLe: { nullValue: null }, montantInitialDzd: { nullValue: null },
      } }),
    });
    // Une collègue : jamais de bouton de correction ni de chiffres sur le comptage de Douaa
    const uidRyma = await creerCompte('ryma@test.dz');
    await adminSet(`users/${uidRyma}`, { nom: 'Ryma', email: 'ryma@test.dz', role: 'equipe', membre: 'ryma', actif: true, langue: 'fr', ...meta });
    const r = await ouvrir(navigateur, 'ryma@test.dz', F);
    await r.page.locator('#cloture-16h').waitFor();
    const txt = net(await r.page.locator('#cloture-16h').textContent());
    assert.match(txt, /déjà fait par un collègue/);
    assert.ok(!/107|500/.test(txt), 'aucun chiffre du comptage d\'un collègue');
    assert.equal(await r.page.locator('#cloture-16h-corriger').count(), 0);
    assert.equal(await r.page.locator('#cloture-16h-compter').count(), 0, 'le créneau est pris');
    await r.contexte.close();

    const p = await ouvrir(navigateur, 'douaa@test.dz', F);
    await p.page.locator('#cloture-16h-corriger').waitFor();
    await p.page.locator('#cloture-16h-corriger').click();
    const dlg = p.page.locator('dialog.modale');
    await dlg.getByLabel('Liquide compté (DA)').fill('107500');
    await dlg.locator('#cloture-enregistrer').click();
    await p.page.locator('#cloture-resultat').waitFor();
    assert.match(net(await p.page.locator('#cloture-resultat').textContent()), /la caisse est juste/);
    await p.page.locator('#cloture-resultat-ok').click();
    await p.page.locator('#cloture-16h-fait').waitFor();
    const d = await adminGet(`comptagesCaisse/${aujourdhui}_16h`);
    assert.deepEqual([d.montantDzd, d.ecartDzd, d.corrige, d.montantInitialDzd, d.theoriqueDzd], [107500, 0, true, 107000, 107500]);
    assert.match(net(await p.page.locator('#cloture-16h-fait').textContent()), /corrigé \(montant initial 107\s?000\s?DA\)/);
    assert.equal(await p.page.locator('#cloture-16h-corriger').count(), 0, 'une seule correction');
    assert.deepEqual(p.erreurs, []);
    await p.contexte.close();
  });

  it('admin : Réglages › Passation : l\'heure de fermeture se règle (défaut 20:00) et le bandeau « fin » suit', async () => {
    const o = await ouvrir(navigateur, 'admin@test.dz', msDe(aujourdhui, '17:00'), { hash: '#/reglages/passation' });
    await o.page.locator('#form-passation').waitFor();
    const champ = o.page.locator('#form-passation').getByLabel(/Heure de fermeture/);
    assert.equal(await champ.inputValue(), '23:58');
    await champ.fill('21:15');
    await o.page.locator('#form-passation').getByRole('button', { name: 'Enregistrer' }).click();
    await o.page.locator('.toast', { hasText: 'Réglages enregistrés' }).waitFor();
    assert.equal((await adminGet('settings/general')).heureFermeture, '21:15');
    await o.contexte.close();
    const p = await ouvrir(navigateur, 'douaa@test.dz', msDe(aujourdhui, '20:59'));
    await p.page.locator('#cloture-caisse').waitFor();
    assert.match(net(await p.page.locator('#cloture-fin').textContent()), /à partir de 21:15/);
    await p.contexte.close();
  });
});
