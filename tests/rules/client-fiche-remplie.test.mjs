// Fiche client BIEN REMPLIE (alias, promesse, pages, pixel, site) : elle doit rester modifiable.
// Les règles sont limitées à 1000 expressions par requête : une modification ne revalide que les champs changés.
import { test } from 'node:test';
import { env, U, ok, ko, seed, modifier, nid, maj, TODAY } from './helpers.mjs';
import * as F from './fabriques.mjs';

await env();

const remplie = () => F.client(U.admin, {
  telephone: '0550000000', telKey: '550000000', instagram: 'client_fictif', notes: 'Une note', creditMaxDzd: 50000,
  soldeDzd: 15000, detteDepuis: TODAY, derniereRelance: TODAY, promesse: { date: TODAY, montantDzd: 15000 },
  aliasCampagnes: Array.from({ length: 10 }, (_, i) => `Campagne ${i}`),
  pages: Array.from({ length: 20 }, (_, i) => ({ plateforme: 'facebook', pageId: `p${i}`, nom: `Page ${i}`, lien: `https://facebook.com/p${i}`, principale: i === 0 })),
  pixel: '123456789012345', siteWeb: 'https://exemple.test', plateformesVoulues: ['instagram', 'facebook', 'whatsapp', 'tiktok'],
});

test('fiche remplie : l\'équipe et l\'admin modifient note, promesse, relance, archive, formulaire entier, alias', async () => {
  for (const uid of [U.douaa, U.admin]) {
    const id = nid('cli');
    await seed(`clients/${id}`, remplie());
    for (const patch of [
      { notes: 'autre' }, { promesse: { date: TODAY, montantDzd: 2000 } }, { promesse: null }, { derniereRelance: TODAY }, { archive: true },
      { nom: 'Client Fictif Deux', nomRecherche: 'client fictif deux', telephone: '0660000000', telKey: '660000000', instagram: 'fictif2', notes: 'x', studio: true, creditMaxDzd: null },
      { aliasCampagnes: Array.from({ length: 10 }, (_, i) => `Nom ${i}`) }, { siteWeb: 'https://autre.test', pixel: '' },
    ]) await ok(modifier(uid, `clients/${id}`, { ...patch, ...maj(uid) }));
  }
});

test('fiche remplie : les valeurs invalides restent refusées', async () => {
  const id = nid('cli');
  await seed(`clients/${id}`, remplie());
  for (const patch of [
    { nom: '' }, { nom: 'x'.repeat(81) }, { notes: 'x'.repeat(2001) }, { studio: 'oui' }, { archive: null }, { creditMaxDzd: -1 },
    { promesse: { date: 'demain', montantDzd: 1 } }, { promesse: { date: TODAY, montantDzd: 1.5 } }, { derniereRelance: 'hier' },
    { aliasCampagnes: Array.from({ length: 11 }, () => 'a') }, { aliasCampagnes: [''] }, { siteWeb: 'http://x' }, { soldeOuvertureDzd: 5 },
    { champInconnu: 1 }, { fusionneDans: 'autre' },
  ]) await ko(modifier(U.douaa, `clients/${id}`, { ...patch, ...maj(U.douaa) }));
});
