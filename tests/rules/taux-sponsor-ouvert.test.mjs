// Changement du taux d'un sponsor ouvert « pour la globalité » : dirigeant seul, mois clos intouchables.
import { test } from 'node:test';
import { env, U, seed, ok, ko, modifier, NOW, jourDe, meta, nid } from './helpers.mjs';

await env();
const J = (n) => jourDe(NOW + n * 86_400_000);
const palier = (over = {}) => ({ du: J(-5), budgetUsdCents: 1000, tauxVente: 357, parUid: U.douaa, le: NOW, ...over });
const sponsor = (over = {}) => ({
  clientId: 'c1', clientNom: 'C', plateforme: 'meta', comptePubId: null, executePar: 'douaa', enregistrePar: U.douaa,
  debut: J(-5), fin: null, statut: 'actif', paliers: [palier()], tauxAchat: 255, note: '',
  arreteLe: null, arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null, clotureLe: null, clotureParUid: null,
  source: 'app', ...meta(U.douaa), ...over,
});
const ligne = (sid, jour) => ({ sponsorId: sid, clientId: 'c1', jour, estimeUsdCents: 1000, tauxVente: 357, usdCents: 1000, dzd: 3570, statut: 'estime', confirmeParUid: null, confirmeLe: null, source: 'app', ...meta(U.douaa) });
const maj = (uid, over) => ({ ...over, updatedAt: NOW, updatedBy: uid });
async function preparer(over = {}) {
  const sid = nid('so');
  await seed(`sponsorsOuverts/${sid}`, sponsor(over));
  await seed(`lignesSponsorOuvert/${sid}_${J(-1)}`, ligne(sid, J(-1)));
  return { sid, l: `lignesSponsorOuvert/${sid}_${J(-1)}` };
}

test('ligne : le dirigeant change taux et dinars ; l’équipe non ; dinars incohérents refusés', async () => {
  const { l } = await preparer();
  await ko(modifier(U.douaa, l, maj(U.douaa, { tauxVente: 300, dzd: 3000 })));
  await ko(modifier(U.admin, l, maj(U.admin, { tauxVente: 300, dzd: 100 })));
  await ko(modifier(U.admin, l, maj(U.admin, { tauxVente: 300, dzd: 3000, usdCents: 900 })));
  await ok(modifier(U.admin, l, maj(U.admin, { tauxVente: 300, dzd: 3000 })));
});

test('ligne d’un mois clos ou d’un sponsor clôturé : intouchable', async () => {
  const a = await preparer({ statut: 'cloture' });
  await ko(modifier(U.admin, a.l, maj(U.admin, { tauxVente: 300, dzd: 3000 })));
  const b = await preparer();
  await seed('settings/general', { verrouCompta: J(0) });
  await ko(modifier(U.admin, b.l, maj(U.admin, { tauxVente: 300, dzd: 3000 })));
  await seed('settings/general', {});
});

test('paliers réécrits : dirigeant seul, même nombre, même début et même budget', async () => {
  const { sid } = await preparer({ statut: 'arrete', fin: J(-1), arreteLe: NOW, arreteJour: J(0), arreteParUid: U.douaa });
  const p = `sponsorsOuverts/${sid}`;
  await ko(modifier(U.douaa, p, maj(U.douaa, { paliers: [palier({ tauxVente: 300 })] })));
  await ko(modifier(U.admin, p, maj(U.admin, { paliers: [palier({ tauxVente: 300, budgetUsdCents: 1 })] })));
  await ko(modifier(U.admin, p, maj(U.admin, { paliers: [palier({ tauxVente: 300 }), palier()] , note: 'x' })));
  await ok(modifier(U.admin, p, maj(U.admin, { paliers: [palier({ tauxVente: 300 })] })));
});

test('jours à venir : le dirigeant ajoute un palier au nouveau taux (fiche complète)', async () => {
  const { sid } = await preparer({ campagne: 'Été', pageId: 'meta:1', ciblageAttendu: { ageMin: 18, ageMax: 40, genre: 'femmes', placements: ['facebook'] } });
  const p = `sponsorsOuverts/${sid}`;
  await ok(modifier(U.admin, p, maj(U.admin, { paliers: [palier(), palier({ du: J(1), tauxVente: 310, parUid: U.admin })] })));
});

test('budget par l’équipe : autorisé au même taux, refusé avec un autre taux ou sur un sponsor arrêté', async () => {
  const nouveau = (over = {}) => palier({ du: J(1), budgetUsdCents: 700, ...over });
  const a = await preparer();
  await ko(modifier(U.douaa, `sponsorsOuverts/${a.sid}`, maj(U.douaa, { paliers: [palier(), nouveau({ tauxVente: 300 })] })));
  await ok(modifier(U.douaa, `sponsorsOuverts/${a.sid}`, maj(U.douaa, { paliers: [palier(), nouveau()] })));
  const b = await preparer({ statut: 'arrete', fin: J(-1) });
  await ko(modifier(U.douaa, `sponsorsOuverts/${b.sid}`, maj(U.douaa, { paliers: [palier(), nouveau()] })));
});
