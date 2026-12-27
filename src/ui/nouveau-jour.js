// Passage de minuit, application restée ouverte : les formulaires gardaient la date de la veille (et l'interdisaient de la
// dépasser) et les totaux « aujourd'hui » restaient ceux d'hier. Au changement de jour (vérifié chaque minute et au retour
// sur l'application) : les dates par défaut passent au nouveau jour, puis l'écran est rechargé s'il n'y a aucune saisie en
// cours ; sinon rien n'est effacé, on prévient seulement.
export function surveillerNouveauJour({ jour, actif, rafraichir, prevenir, intervalle = 60_000, doc = document, fenetre = window }) {
  let connu = jour();
  doc.addEventListener('input', (ev) => { if (ev.isTrusted && ev.target?.dataset) ev.target.dataset.saisi = '1'; }, true);

  function verifier() {
    const nouveau = jour();
    if (nouveau === connu) return;
    const ancien = connu;
    connu = nouveau;
    if (!actif()) return;
    for (const champ of doc.querySelectorAll('input[type="date"]')) {
      if (champ.max === ancien) champ.max = nouveau;
      if (champ.value === ancien && !champ.dataset.saisi) champ.value = nouveau;
    }
    if (doc.querySelector('dialog[open], #contenu [data-saisi]')) prevenir(nouveau);
    else rafraichir();
  }

  const minuteur = fenetre.setInterval(verifier, intervalle);
  fenetre.addEventListener('focus', verifier);
  doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') verifier(); });
  return { verifier, arreter: () => fenetre.clearInterval(minuteur) };
}
