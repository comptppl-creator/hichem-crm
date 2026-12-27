// siteRembourses/{commande} : alerte d'argent d'une annulation du site fermée par « Remboursé », une seule fois, pour tous.
import { test } from 'node:test';
import { env, U, ok, ko, seed, creer, lire, supprimer } from './helpers.mjs';

await env();
let n = 0;
const nom = () => `cmd_r${Date.now()}_${++n}`;
const sans = (uid, commande, over = {}) => ({ commandeId: commande, mode: 'sans_ecriture', montantDzd: 0, caisse: null, clientId: null, remboursementId: null, par: uid, le: Date.now(), ...over });
const chemin = (c) => `siteRembourses/${c}`;

test('équipe et admin ferment et lisent ; jamais modifiée ni supprimée (pas de 2e fermeture)', async () => {
  for (const uid of [U.douaa, U.admin]) {
    const c = nom();
    await ok(creer(uid, chemin(c), sans(uid, c)));
    await ok(lire(uid, chemin(c)));
    await ko(creer(uid, chemin(c), sans(uid, c)));
    await ko(supprimer(uid, chemin(c)));
  }
});

test('refusé : assistant, inactif, sans profil, anonyme ; au nom d\'un autre ; forme ou id faux', async () => {
  for (const uid of [U.assistant, U.inactif, U.sansProfil, 'anonyme']) { const c = nom(); await ko(creer(uid, chemin(c), sans(uid, c))); }
  const c = nom();
  await ko(creer(U.douaa, chemin(c), sans(U.admin, c)));
  await ko(creer(U.douaa, chemin(c), sans(U.douaa, 'autre')));
  await ko(creer(U.douaa, chemin(c), sans(U.douaa, c, { montantDzd: 500 })));
  await ko(creer(U.douaa, chemin(c), sans(U.douaa, c, { autre: 1 })));
  await ko(creer(U.douaa, chemin(c), sans(U.douaa, c, { le: 5 })));
});

test('la trace dit vrai : montant, caisse et client sont ceux du remboursement cité', async () => {
  const c = nom();
  await seed(`remboursements/rmb_site_${c}`, { type: 'remboursement', montantDzd: 2000, caisse: 'liquide', clientId: 'cli_x' });
  const bon = (over = {}) => sans(U.douaa, c, { mode: 'remboursement', montantDzd: 2000, caisse: 'liquide', clientId: 'cli_x', remboursementId: `rmb_site_${c}`, ...over });
  await ko(creer(U.douaa, chemin(c), bon({ montantDzd: 3000 })));
  await ko(creer(U.douaa, chemin(c), bon({ caisse: 'baridimob' })));
  await ko(creer(U.douaa, chemin(c), bon({ clientId: 'cli_y' })));
  await ko(creer(U.douaa, chemin(c), bon({ remboursementId: 'rmb_absent', mode: 'deja' })));
  await ok(creer(U.douaa, chemin(c), bon()));
});
