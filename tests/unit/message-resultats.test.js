import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  messageResultats, contientMontantInterdit, libelleResultat, observationsUtiles, gabaritResultats, formaterNombre, dateCourte,
  langueMessage, MODELE_RESULTATS,
} from '../../src/core/message-resultats.js';
import { TYPES_RESULTAT } from '../../src/core/observations-pub.js';

const obs = (o = {}) => ({ id: 'o1', sponsorId: 's1', sponsorType: 'operation', typeResultat: 'messages', resultats: 12, qualite: 'complete',
  collecteLe: 1_800_000_000_000, budgetCents: 1400, depenseCents: 900, devise: 'USD', ...o });

describe('libellés', () => {
  it('tous les types ont un libellé fr et ar', () => {
    for (const ty of TYPES_RESULTAT) {
      assert.match(libelleResultat(ty, 5, 'fr'), /^5 \S+/);
      assert.match(libelleResultat(ty, 5, 'ar'), /: 5$/);
    }
  });
  it('singulier et pluriel, type inconnu → résultats', () => {
    assert.equal(libelleResultat('messages', 1), '1 message');
    assert.equal(libelleResultat('messages', 0), '0 message');
    assert.equal(libelleResultat('messages', 2), '2 messages');
    assert.equal(libelleResultat('truc', 3), '3 résultats');
    assert.equal(libelleResultat('clics', 3, 'zz'), '3 clics');
  });
  it('nombre, date, langue', () => {
    assert.equal(formaterNombre(3400), '3\u202F400');
    assert.equal(formaterNombre(-1), '0');
    assert.equal(dateCourte('2027-01-05'), '05/01/2027');
    assert.equal(dateCourte('x'), '');
    assert.equal(langueMessage('ar'), 'ar');
    assert.equal(langueMessage(undefined), 'fr');
  });
});

describe('observationsUtiles', () => {
  it('prend la plus récente lisible, ignore l’erreur et les autres sponsors', () => {
    const r = observationsUtiles([
      obs({ id: 'a', collecteLe: 1_800_000_000_000, resultats: 5 }),
      obs({ id: 'b', collecteLe: 1_800_000_100_000, qualite: 'erreur', resultats: null }),
      obs({ id: 'c', collecteLe: 1_800_000_200_000, sponsorId: 'autre', resultats: 99 }),
    ], 's1');
    assert.equal(r.principale.id, 'a');
    assert.equal(r.couverture, null);
  });
  it('couverture = dernière observation de type couverture', () => {
    const r = observationsUtiles([obs({ id: 'a', collecteLe: 3 }), obs({ id: 'b', collecteLe: 2, typeResultat: 'couverture', resultats: 3400 })], 's1');
    assert.equal(r.couverture, 3400);
  });
  it('type absent ou résultats null : inutilisable', () => {
    assert.equal(observationsUtiles([obs({ typeResultat: undefined }), obs({ resultats: null })], 's1').principale, null);
  });
});

describe('messageResultats', () => {
  const base = { client: 'Karim', sponsorId: 's1', fin: '2027-01-20', today: '2027-01-10' };
  it('français : résultats, couverture, date de fin', () => {
    const m = messageResultats({ ...base, observations: [obs(), obs({ id: 'o2', collecteLe: 5, typeResultat: 'couverture', resultats: 3400 })] });
    assert.equal(m.texte, 'Bonjour Karim, votre campagne a généré 12 messages (couverture 3\u202F400) et se termine le 20/01/2027.');
    assert.equal(m.sansResultats, false);
  });
  it('sponsor déjà terminé', () => {
    const m = messageResultats({ ...base, today: '2027-02-01', observations: [obs({ typeResultat: 'achats', resultats: 4 })] });
    assert.match(m.texte, /4 achats et s’est terminée le 20\/01\/2027\.$/);
  });
  it('sans date de fin', () => {
    const m = messageResultats({ client: 'Karim', observations: [obs({ typeResultat: 'clics', resultats: 1 })] });
    assert.equal(m.texte, 'Bonjour Karim, votre campagne a généré 1 clic.');
  });
  it('arabe', () => {
    const m = messageResultats({ ...base, langue: 'ar', observations: [obs()] });
    assert.equal(m.langue, 'ar');
    assert.match(m.texte, /^مرحبا Karim، حققت حملتك الإعلانية الرسائل: 12 وتنتهي بتاريخ 20\/01\/2027\.$/);
  });
  it('sans observation : message neutre fr et ar', () => {
    const fr = messageResultats({ client: 'Karim', observations: [] });
    assert.equal(fr.sansResultats, true);
    assert.match(fr.texte, /arrivent bientôt/);
    assert.match(messageResultats({ client: 'Karim', langue: 'ar' }).texte, /قريبا/);
  });
  it('modèle personnalisé : variables remplies ; modèle avec dollars refusé', () => {
    const ok = messageResultats({ ...base, observations: [obs()], agence: 'SPS', gabarit: 'Salut {client}: {resultats}, fin {fin} — {agence}' });
    assert.equal(ok.texte, 'Salut Karim: 12 messages, fin 20/01/2027 — SPS');
    const mauvais = messageResultats({ ...base, observations: [obs()], gabarit: 'Budget {client} 14 $' });
    assert.match(mauvais.texte, /^Bonjour Karim, votre campagne a généré 12 messages/);
    assert.equal(gabaritResultats({ modelesWhatsApp: { [MODELE_RESULTATS]: '  Hello {client}  ' } }), 'Hello {client}');
    assert.equal(gabaritResultats({ modelesWhatsApp: { [MODELE_RESULTATS]: 'coût 5 USD' } }), null);
    assert.equal(gabaritResultats({}), null);
    assert.equal(gabaritResultats(null), null);
  });
});

describe('RÈGLE ABSOLUE : jamais de dollars, budget, marge dans le texte client', () => {
  it('le détecteur reconnaît les termes interdits', () => {
    for (const s of ['14 $', '$14', '14$', '14 USD', 'usd', 'dollars', 'Dollar', 'votre budget', 'notre marge', '٣ دولار', 'ميزانية', 'هامش'])
      assert.equal(contientMontantInterdit(s), true, s);
    for (const s of ['12 messages (couverture 3 400)', 'prix 5 000 DA', 'مرحبا', '']) assert.equal(contientMontantInterdit(s), false, s);
    assert.equal(contientMontantInterdit('Bonjour Dollar Store', { ignorer: ['Dollar Store'] }), false);
  });
  it('aucun message généré ne contient de montant USD, même avec des observations pleines de budget/dépense', () => {
    for (const langue of ['fr', 'ar']) {
      for (const type of TYPES_RESULTAT) {
        for (const fin of [null, '2027-01-20', '2020-01-01']) {
          const m = messageResultats({
            client: 'Karim', langue, fin, today: '2027-01-10', sponsorId: 's1',
            observations: [obs({ typeResultat: type, resultats: 1234, budgetCents: 99_900, depenseCents: 55_500 }),
              obs({ id: 'c', collecteLe: 1, typeResultat: 'couverture', resultats: 80_000 })],
          });
          assert.equal(contientMontantInterdit(m.texte), false, m.texte);
          assert.doesNotMatch(m.texte, /\$|USD|dollar|budget|999|555|99900|55500/i, m.texte);
        }
      }
      assert.equal(contientMontantInterdit(messageResultats({ client: 'K', langue, observations: [] }).texte), false);
    }
  });
});

describe('réglage facultatif modelesWhatsApp.resultats', () => {
  it('accepté (≤ 500) ; trop long refusé ; absent = valide', async () => {
    const { validerReglages } = await import('../../src/core/validation.js');
    const ok = validerReglages({ modelesWhatsApp: { rappel: '', finSponsor: '', bienvenue: '', renouvellement: '', resultats: 'Salut {client}' } });
    assert.equal(ok.erreurs.filter((e) => String(e.champ).startsWith('modelesWhatsApp')).length, 0);
    const long = validerReglages({ modelesWhatsApp: { resultats: 'x'.repeat(501) } });
    assert.ok(long.erreurs.some((e) => e.champ === 'modelesWhatsApp.resultats'));
    const ancien = validerReglages({ modelesWhatsApp: { rappel: '', finSponsor: '', bienvenue: '', renouvellement: '' } });
    assert.equal(ancien.erreurs.filter((e) => String(e.champ).startsWith('modelesWhatsApp')).length, 0);
  });
});
