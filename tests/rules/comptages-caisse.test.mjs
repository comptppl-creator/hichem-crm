// « Clôture de caisse » (D55, §48) — comptagesCaisse/{AAAA-MM-JJ}_{16h|fin} : création par l'équipe et l'admin (uid = auth),
// jour d'Alger en cours, id déterministe, montant entier ≥ 0, écart cohérent, jamais avant `caisses.depuis`, horodatage serveur ;
// UNE correction de l'auteur dans les 10 minutes ; jamais de suppression ; lecture : soi (get), admin et assistant (get + liste).
import { test } from 'node:test';
import { serverTimestamp, getDocs, collection, query, where } from 'firebase/firestore';
import { PROFILS, env, U, ok, ko, seed, creer, modifier, lire, supprimer, db, sans, TODAY, NOW, jourDe, deleteDoc, doc, SETTINGS } from './helpers.mjs';

await env();
const H24 = 86_400_000;
// Préparation : retire un document SANS règles (chaque créneau du jour ne se crée qu'une fois).
async function efface(path) { const e = await env(); await e.withSecurityRulesDisabled(async (ctx) => { await deleteDoc(doc(ctx.firestore(), path)); }); }
const ch = (jour, cre = '16h') => `comptagesCaisse/${jour}_${cre}`;
const comptage = (uid, over = {}) => ({
  date: TODAY, creneau: '16h', uid, nom: PROFILS[uid]?.nom ?? 'Douaa', montantDzd: 112000, theoriqueDzd: null, ecartDzd: null, note: '',
  creeLe: serverTimestamp(), corrige: false, corrigeLe: null, montantInitialDzd: null, ...over,
});
// Document déjà là (préparé sans règles), créé il y a `ageMs` ; chaque test utilise son propre créneau/jour pour rester indépendant.
const fige = (jour, cre, uid, ageMs = 60_000, over = {}) => seed(ch(jour, cre), {
  ...comptage(uid, { date: jour, creneau: cre, creeLe: new Date(Date.now() - ageMs) }), ...over,
});

test('équipe et admin : créent le comptage « 16h » puis « fin » du jour (écart nul, négatif, positif ; note ; théorique négatif)', async () => {
  await efface(ch(TODAY)); await efface(ch(TODAY, 'fin'));
  // à l'aveugle : un compte équipe n'enregistre ni théorique ni écart
  await ko(creer(U.ryma, ch(TODAY), comptage(U.ryma, { montantDzd: 500, theoriqueDzd: 500, ecartDzd: 0 })));
  await ko(creer(U.ryma, ch(TODAY), comptage(U.ryma, { theoriqueDzd: 500 })));
  await ok(creer(U.ryma, ch(TODAY), comptage(U.ryma, { montantDzd: 500 })));
  await ok(creer(U.admin, ch(TODAY, 'fin'), comptage(U.admin, { creneau: 'fin', montantDzd: 900, theoriqueDzd: 500, ecartDzd: 400, note: 'billets en plus' })));
  // Le créneau est déjà pris : un 2e comptage est une modification, pas une création → refusé (hors correction de l'auteur)
  await ko(creer(U.douaa, ch(TODAY, 'fin'), comptage(U.douaa, { creneau: 'fin' })));
  await efface(ch(TODAY)); await efface(ch(TODAY, 'fin'));
  await ok(creer(U.partage, ch(TODAY, 'fin'), comptage(U.partage, { creneau: 'fin', montantDzd: 0 })));
  await efface(ch(TODAY, 'fin'));
});

test('refusé : montant décimal, négatif, texte, trop grand ; écart incohérent ; théorique non entier', async () => {
  for (const [k, v] of [['montantDzd', 1.5], ['montantDzd', -1], ['montantDzd', '100'], ['montantDzd', 1_000_000_001], ['montantDzd', null]]) {
    await ko(creer(U.douaa, ch(TODAY), comptage(U.douaa, { [k]: v })));
  }
  await ko(creer(U.douaa, ch(TODAY), comptage(U.douaa, { ecartDzd: 0 })));              // écart sans théorique
  await ko(creer(U.admin, ch(TODAY), comptage(U.admin, { theoriqueDzd: 112500, ecartDzd: 0 })));   // compté − théorique ≠ 0
  await ko(creer(U.admin, ch(TODAY), comptage(U.admin, { theoriqueDzd: 112500.5, ecartDzd: -500.5 })));
  await ko(creer(U.admin, ch(TODAY), comptage(U.admin, { theoriqueDzd: 2_000_000_000, ecartDzd: 112000 - 2_000_000_000 })));
});

test('refusé : uid d\'un autre, créneau inconnu, id qui ne correspond pas, jour passé ou futur, jour absurde', async () => {
  await ko(creer(U.douaa, ch(TODAY), comptage(U.ryma)));
  await ko(creer(U.douaa, ch(TODAY, '17h'), comptage(U.douaa, { creneau: '17h' })));
  await ko(creer(U.douaa, ch(TODAY, 'fin'), comptage(U.douaa)));                           // id « fin » mais créneau 16h
  await ko(creer(U.douaa, ch(jourDe(NOW - H24)), comptage(U.douaa, { date: jourDe(NOW - H24) })));
  await ko(creer(U.douaa, ch(jourDe(NOW + H24)), comptage(U.douaa, { date: jourDe(NOW + H24) })));
  await ko(creer(U.douaa, 'comptagesCaisse/2026-13-40_16h', comptage(U.douaa, { date: '2026-13-40' })));
});

test('refusé : champ en trop ou manquant, note trop longue, horodatage client, drapeaux de correction faux à la création', async () => {
  const c = comptage(U.douaa);
  await ko(creer(U.douaa, ch(TODAY), { ...c, caisse: 'baridimob' }));
  for (const k of Object.keys(c)) await ko(creer(U.douaa, ch(TODAY), sans(c, k)));
  await ko(creer(U.douaa, ch(TODAY), comptage(U.douaa, { note: 'x'.repeat(141) })));
  await ko(creer(U.douaa, ch(TODAY), comptage(U.douaa, { nom: 'x'.repeat(61) })));
  await ko(creer(U.douaa, ch(TODAY), comptage(U.douaa, { creeLe: NOW })));
  await ko(creer(U.douaa, ch(TODAY), comptage(U.douaa, { corrige: true })));
  await ko(creer(U.douaa, ch(TODAY), comptage(U.douaa, { montantInitialDzd: 5 })));
  await ko(creer(U.douaa, ch(TODAY), comptage(U.douaa, { corrigeLe: serverTimestamp() })));
});

test('refusé : comptes sans droit (anonyme, sans profil, inactif, admin inactif, assistant)', async () => {
  for (const uid of ['anonyme', U.sansProfil, U.inactif, U.adminInactif, U.assistant, U.assistantInactif]) {
    await ko(creer(uid, ch(TODAY), comptage(uid)));
  }
});

test('avant `caisses.depuis` : refus (verrou de caisse) — même un jour d\'aujourd\'hui quand le départ est dans le futur', async () => {
  await efface(ch(TODAY));
  const reglages = (depuis) => ({ ...SETTINGS, caisses: { ...SETTINGS.caisses, depuis } });
  try {
    await seed('settings/general', reglages(jourDe(NOW + H24)));      // départ comptable demain : aujourd'hui est AVANT le verrou
    await ko(creer(U.douaa, ch(TODAY), comptage(U.douaa)));
  } finally { await seed('settings/general', SETTINGS); }
  await ok(creer(U.douaa, ch(TODAY), comptage(U.douaa)));
  await efface(ch(TODAY));
});

test('correction : l\'auteur, une fois, dans les 10 minutes ; montant et écart seulement ; le théorique ne bouge jamais', async () => {
  const j = jourDe(NOW);
  await fige(j, '16h', U.douaa, 60_000);
  const maj = (over = {}) => ({ montantDzd: 112500, ecartDzd: null, note: 'faute de frappe', corrige: true, corrigeLe: serverTimestamp(), montantInitialDzd: 112000, ...over });
  await ko(modifier(U.ryma, ch(j), maj()));                                                  // pas l'auteur
  await ko(modifier(U.douaa, ch(j), maj({ ecartDzd: 7 })));                                  // écart incohérent
  await ko(modifier(U.douaa, ch(j), maj({ montantInitialDzd: 5 })));                         // ancien montant falsifié
  await ko(modifier(U.douaa, ch(j), maj({ corrigeLe: NOW })));
  await ko(modifier(U.douaa, ch(j), maj({ theoriqueDzd: 1, ecartDzd: 112499 })));            // théorique modifié
  await ko(modifier(U.douaa, ch(j), maj({ date: '2026-01-02' })));
  await ko(modifier(U.douaa, ch(j), maj({ uid: U.ryma })));
  await ko(modifier(U.douaa, ch(j), maj({ montantDzd: -1 })));
  await ko(modifier(U.douaa, ch(j), { montantDzd: 5 }));                                      // sans marquer la correction
  await ok(modifier(U.douaa, ch(j), maj()));
  await ko(modifier(U.douaa, ch(j), maj({ montantDzd: 111000, montantInitialDzd: 112500 })));   // une SEULE correction
});

test('correction : refusée après 10 minutes, refusée à l\'admin sur le comptage d\'un autre ; l\'admin corrige le sien', async () => {
  const j = jourDe(NOW);
  await fige(j, 'fin', U.douaa, 11 * 60_000, { creneau: 'fin' });
  const maj = { montantDzd: 100, ecartDzd: null, note: '', corrige: true, corrigeLe: serverTimestamp(), montantInitialDzd: 112000 };
  await ko(modifier(U.douaa, ch(j, 'fin'), maj));
  await ko(modifier(U.admin, ch(j, 'fin'), maj));
  const j2 = jourDe(NOW - H24);
  await fige(j2, '16h', U.admin, 120_000, { theoriqueDzd: 112500, ecartDzd: -500 });
  await ok(modifier(U.admin, ch(j2, '16h'), { ...maj, montantDzd: 112500, ecartDzd: 0 }));
});

test('suppression : refusée à tout le monde (admin compris)', async () => {
  const j = jourDe(NOW - 2 * H24);
  await fige(j, '16h', U.douaa);
  for (const uid of [U.douaa, U.admin, U.assistant, 'anonyme']) await ko(supprimer(uid, ch(j)));
});

test('lecture : l\'employé lit SON comptage et un créneau encore absent ; pas celui d\'un collègue (théorique caché) ; admin et assistant lisent tout', async () => {
  const j = jourDe(NOW - 3 * H24);
  await fige(j, '16h', U.douaa);
  await fige(j, 'fin', U.ryma, 60_000, { creneau: 'fin', nom: 'Ryma' });
  await ok(lire(U.douaa, ch(j)));
  await ko(lire(U.douaa, ch(j, 'fin')));
  await ok(lire(U.douaa, ch(jourDe(NOW - 20 * H24))));                                    // absent : lecture permise (document inexistant)
  await ko(lire(U.partage, ch(j)));
  await ko(lire('anonyme', ch(j)));
  await ko(lire(U.inactif, ch(j)));
  await ko(lire(U.sansProfil, ch(j)));
  for (const uid of [U.admin, U.assistant]) { await ok(lire(uid, ch(j))); await ok(lire(uid, ch(j, 'fin'))); }
});

test('liste : admin et assistant seulement (historique des comptages) ; jamais l\'équipe', async () => {
  for (const uid of [U.admin, U.assistant]) {
    await ok(getDocs(query(collection(await db(uid), 'comptagesCaisse'), where('date', '>=', '2000-01-01'))));
  }
  for (const uid of [U.douaa, U.partage, U.inactif, U.adminInactif, 'anonyme']) {
    await ko(getDocs(query(collection(await db(uid), 'comptagesCaisse'), where('date', '>=', '2000-01-01'))));
  }
  await ko(getDocs(collection(await db(U.douaa), 'comptagesCaisse')));
});
