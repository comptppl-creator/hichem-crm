# Discussion avec l'assistante depuis le CRM (conception)

## But
Le dirigeant et les employés posent une question à Claude depuis le CRM (« dettes de tel client », « combien de sponsors
actifs », « nom de sa page », « dernier paiement »). Aucun serveur, aucune clé API, aucun service payant.

## Chemin retenu
écran (droits du compte) → `discussions/{uid}_{jour}_{n}` (question + extrait filtré) → relais PC du lot 6 (compte assistant)
→ `claude -p` sans aucun outil → réponse écrite dans le même document.

**Écarté :** le relais qui lit lui-même la base (le compte assistant lit TOUT : il faudrait recopier les droits dans le
programme, une erreur = fuite) ; un serveur ou une clé API (payant).

Comme c'est le navigateur qui lit, avec les droits du compte, le relais n'ajoute jamais une donnée : un employé qui
fabriquerait son extrait ne recevrait que ce qu'il a lui-même écrit. En contrepartie, une réponse ne vaut pas preuve :
un compte peut glisser de fausses données dans sa propre question. La réponse ne sert qu'à son auteur et n'écrit rien dans
le CRM (un dirigeant qui relit l'échange d'un employé doit le savoir). Les champs interdits à l'équipe sont exclus de
l'extrait même quand les règles les laissent lisibles (ex. taux d'achat d'un sponsoring).

## Contrat `discussions` (voir `src/core/discussion.js`)
| Champ | Qui l'écrit |
|---|---|
| `uid`, `auteurNom` (≤ 60), `jour`, `question` (≤ 500), `contexte` (JSON texte ≤ 20 000), `langue` (fr/ar), `creeLe`, `etat: 'en_attente'` | auteur, à la création (admin ou équipe actif) |
| `etat`, `priseLe`, `reponse` (≤ 4000), `reponduLe`, `erreur` (code ≤ 80) | relais (compte assistant actif), rien d'autre |

- 20 questions par jour et par compte : l'identifiant impose `n` de 1 à 20, et aucune suppression.
- Lecture : chacun les siennes, l'admin et l'assistant toutes. Comptable : rien.
- Transitions : `en_attente → en_cours → repondu | erreur | en_attente`.
- Requêtes sans index composé : `uid ==` + `jour in [hier, aujourd’hui]` (écran), `jour in […]` (admin), `etat ==` (relais). La limite reste par jour.
- PC éteint : pas de prise en charge après 60 s → l'écran le dit, la question attend. Aucune écriture de « présence ».

## Contenu de l'extrait
Liste blanche dans `filtrerContexte` : clients nommés (solde, dette, promesse, pages, paiements, sponsors), compteurs de
sponsors actifs, « mes paiements », et pour l'admin seul les totaux de dettes. Jamais, pour personne en version 1 :
coût, marge, taux d'achat, budget en dollars, paie, performance, écarts de caisse, notes internes.
Depuis le 25/12 (demande du chef de projet : « nom et numéro de sa page ») : le numéro de la page (`pageId`) et le
téléphone du client nommé sont envoyés ; l'équipe les voit déjà sur la fiche. Aucun autre téléphone.

## Claude sur le PC
`--tools ""`, `--strict-mcp-config` (aucun connecteur), `--setting-sources project`, `--disable-slash-commands`,
`--permission-mode dontAsk`, dossier de travail vide, environnement sans `RELAIS_*` ni `ANTHROPIC_*`. Le relais jette la
réponse si le démarrage annonce le moindre outil ou connecteur. Question et fiches sont placées dans des blocs de données.
La réponse est affichée en texte brut.

**Mentions de fichiers.** `claude -p` joint le fichier désigné par un « @chemin » écrit dans la demande, même sans aucun
outil (défaut trouvé à la relecture, reproduit, corrigé) : pièces jointes coupées (`CLAUDE_CODE_DISABLE_ATTACHMENTS`) et
« @ » échappé dans les données, dans les deux usages du relais. `tests/mention.test.mjs` le vérifie avec le vrai claude.
Après toute mise à jour de Claude Code, relancer `npm test` dans le relais.

## Limites
- Version 1 : une question à la fois, sans mémoire des précédentes.
- Une question sans nom de client reconnaissable n'a que les compteurs et totaux.
- Comme pour la vérification des sponsors, le mot de passe du compte assistant est sur le PC (`.env`, jamais dans le dépôt).
