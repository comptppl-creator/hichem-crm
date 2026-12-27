// Normalisation de texte, téléphone, WhatsApp, gabarits (docs/ARCHITECTURE.md §7.4).

export function normaliser(s) {
  if (s === null || s === undefined) return '';
  return String(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function chiffres(s) {
  if (s === null || s === undefined) return '';
  // Un clavier arabe saisit ٠-٩ ou ۰-۹ : ce sont les mêmes chiffres.
  return String(s).replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 0xF)).replace(/[^0-9]/g, '');
}

/** Note montrée à l'écran et sur les reçus : les anciennes notes automatiques (« vente ven_… ») ne disent rien au client. */
export function noteAffichable(note) {
  return /^(vente|studio|shooting) (ven|rdv|sht)_[\w-]+$/.test(note ?? '') ? '' : note ?? '';
}

/** Clé de rapprochement : les 9 chiffres du numéro algérien national, '' si invalide. */
export function telKey(tel) {
  let d = chiffres(tel);
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 13 && d.startsWith('2130')) d = d.slice(4); // « +213 (0)5… »
  else if (d.length === 12 && d.startsWith('213')) d = d.slice(3);
  else if (d.length === 10 && d.startsWith('0')) d = d.slice(1);
  return d.length === 9 && !d.startsWith('0') ? d : ''; // « 0555 1234 5 » est un numéro incomplet, pas 213055…
}

export function numeroWhatsApp(tel) {
  const k = telKey(tel);
  return k ? '213' + k : null;
}

export function lienWhatsApp(tel, message) {
  const n = numeroWhatsApp(tel);
  if (!n) return null;
  return `https://wa.me/${n}?text=${encodeURIComponent(message === null || message === undefined ? '' : String(message))}`;
}

/** Chiffres à chercher dans un numéro : « +213 (0)555… », « 00213555… » et « 0555… » reviennent à « 555… ». */
export function numeroCherche(saisie) {
  const brut = String(saisie ?? '').trim();
  let d = chiffres(brut);
  const international = brut.startsWith('+') || d.startsWith('00');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('213') && (international || d.length >= 12)) d = d.slice(3);
  return d.replace(/^0+/, '');
}

/** Liens de contact direct d'un client (null = pas de bouton). Aucun message prérempli, rien n'est envoyé tout seul. */
export function liensContact(client) {
  const n = numeroWhatsApp(client?.telephone);
  const brut = chiffres(client?.telephone); // numéro fixe : appelable mais pas de WhatsApp
  const compte = instagramPropre(client?.instagram);
  const fixe = brut.replace(/^(00)?2130?/, '0'); // « +213 21… » : le même fixe, écrit en international
  return {
    whatsapp: n ? `https://wa.me/${n}` : null,
    // 9 chiffres commençant par 05/06/07 = mobile auquel il manque un chiffre : pas de bouton
    appel: n ? `tel:+${n}` : /^0[234]\d{7}$/.test(fixe) ? `tel:${fixe}` : null,
    instagram: /^[A-Za-z0-9._]{1,30}$/.test(compte) ? `https://www.instagram.com/${compte}/` : null,
  };
}

/** Remplace `{cle}` ; une clé absente (ou null) donne ''. */
export function remplir(gabarit, vars) {
  if (typeof gabarit !== 'string') return '';
  const v = vars !== null && typeof vars === 'object' ? vars : {};
  return gabarit.replace(/\{([A-Za-z0-9_]+)\}/g, (_, cle) => {
    if (!Object.prototype.hasOwnProperty.call(v, cle)) return '';
    const x = v[cle];
    return x === null || x === undefined ? '' : String(x);
  });
}

export function instagramPropre(s) {
  if (s === null || s === undefined) return '';
  const saisi = String(s).replace(/[\u200e\u200f]/g, '').trim();
  let r = saisi.replace(/@\s+/g, '@');
  // Deux comptes ou deux mots : ne pas les coller, cela donnerait le lien d'un autre compte.
  if (/\s/.test(r) || r.indexOf('@') !== r.lastIndexOf('@')) return saisi;
  r = r.replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, '');
  r = r.replace(/[?#].*$/, '').replace(/\/+$/, '');
  return r.replace(/@/g, '');
}
