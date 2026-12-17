// Génération et contrôle d'identifiants (docs/ARCHITECTURE.md §2.3, §7.5).
import { ErreurMetier } from './erreurs.js';

const RE_ID = /^[A-Za-z0-9_-]{1,120}$/;
const RE_PREFIXE = /^[A-Za-z0-9_-]{1,100}$/;

/** `${prefixe}_${16 caractères hexadécimaux}` */
export function nouvelId(prefixe) {
  if (typeof prefixe !== 'string' || prefixe === '') throw new ErreurMetier('requis', { champ: 'prefixe' });
  if (!RE_PREFIXE.test(prefixe)) throw new ErreurMetier('valeur_inconnue', { champ: 'prefixe' });
  const octets = globalThis.crypto.getRandomValues(new Uint8Array(8));
  let hex = '';
  for (const o of octets) hex += o.toString(16).padStart(2, '0');
  return `${prefixe}_${hex}`;
}

/** Identifiant sûr pour un chemin Firestore (et pour l'import). */
export function idSur(id) {
  return typeof id === 'string' && RE_ID.test(id);
}
