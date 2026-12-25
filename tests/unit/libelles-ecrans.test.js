// Rien de technique à l'écran : chaque route réservée et chaque membre ont un libellé FR et AR.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { t, definirLangue } from '../../src/i18n/index.js';
import { EXECUTANTS } from '../../src/core/constants.js';

const app = fs.readFileSync(new URL('../../src/ui/app.js', import.meta.url), 'utf8');
const routes = [...app.match(/SOUS_ROUTES_ADMIN = new Set\(\[([\s\S]*?)\]\)/)[1].matchAll(/'([a-z_/-]+)'/g)].map((m) => m[1]);

describe('libellés visibles', () => {
  it('Supervision nomme chaque sous-écran réservé, en français et en arabe', async () => {
    const { libelleEcran } = await import('../../src/ui/supervision.js');
    for (const l of ['fr', 'ar']) {
      definirLangue(l);
      for (const r of routes) assert.doesNotMatch(libelleEcran(r), /[a-z]+\.[a-z_]+|› [a-z]/, `${l} ${r} : ${libelleEcran(r)}`);
      for (const m of EXECUTANTS) assert.notEqual(t(`executant.${m}`), `executant.${m}`, `${l} ${m}`);
    }
    definirLangue('fr');
  });
});
