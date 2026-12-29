// Cachet de l'entreprise (Réglages › Informations légales, admin) : importer la photo, voir l'aperçu, la retirer.
// L'image est réduite dans le navigateur (≤ 400 px) puis stockée dans la base (jamais dans le dépôt public).
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { dimensionsReduites, cachetValide } from '../core/cachet.js';

/** Réduit un fichier image en data URL (PNG si assez léger, sinon JPEG) ; lève une erreur lisible si impossible. */
export async function reduireImage(fichier) {
  if (!fichier || !/^image\/(png|jpeg|webp)$/.test(fichier.type)) throw new Error('cachet_format');
  const bmp = await createImageBitmap(fichier);
  let cote = 400;
  for (let essai = 0; essai < 4; essai += 1) {
    const { largeur, hauteur } = dimensionsReduites(bmp.width, bmp.height, cote);
    const cv = document.createElement('canvas');
    cv.width = largeur; cv.height = hauteur;
    cv.getContext('2d').drawImage(bmp, 0, 0, largeur, hauteur);
    const png = cv.toDataURL('image/png');
    const out = cachetValide(png) && png.length <= 150000 ? png : cv.toDataURL('image/jpeg', 0.85);
    if (cachetValide(out)) { bmp.close?.(); return out; }
    cote = Math.round(cote * 0.7);
  }
  bmp.close?.();
  throw new Error('cachet_trop_gros');
}

export function carteCachet(ctx) {
  const zone = C.el('div', { class: 'pile', id: 'cachet-zone' });
  const entree = C.el('input', { type: 'file', id: 'cachet-fichier', class: 'cachet-fichier', attrs: { accept: 'image/png,image/jpeg,image/webp', 'aria-label': t('cachet.choisir') } });
  const afficher = async () => {
    const M = await import('../data/cachet.js');
    const img = await M.lireCachet();
    C.vider(zone);
    if (img) {
      zone.append(C.el('img', { class: 'cachet-apercu', id: 'cachet-apercu', attrs: { src: img, alt: t('cachet.alt') } }),
        C.bouton({ libelle: t('cachet.retirer'), variante: 'discret', id: 'btn-cachet-retirer', onClick: async () => {
          if (!(await ctx.confirmer(t('cachet.retirer_confirmer'), { ok: t('cachet.retirer') }))) return;
          try { await M.retirerCachet(); ctx.toast(t('cachet.retire'), 'succes'); await afficher(); } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
        } }));
    } else zone.append(C.el('p', { class: 'texte-discret', id: 'cachet-vide', text: t('cachet.vide') }));
  };
  entree.addEventListener('change', async () => {
    const f = entree.files?.[0];
    if (!f) return;
    try {
      const M = await import('../data/cachet.js');
      await M.enregistrerCachet(await reduireImage(f));
      ctx.toast(t('cachet.enregistre'), 'succes');
      await afficher();
    } catch (e) {
      console.error(e);
      ctx.toast(e?.message === 'cachet_format' ? t('cachet.err_format') : e?.message === 'cachet_trop_gros' ? t('cachet.err_gros') : C.messageErreur(e), 'erreur');
    } finally { entree.value = ''; }
  });
  afficher().catch((e) => console.warn('cachet', e));
  return C.carte({ id: 'carte-cachet', titre: t('cachet.titre'), enfants: [C.el('p', { class: 'texte-discret', text: t('cachet.aide') }), zone,
    C.el('label', { class: 'btn btn-secondaire', attrs: { for: 'cachet-fichier' } }, C.el('span', { class: 'btn-libelle', text: t('cachet.choisir') })), entree] });
}
