// LISTE BLANCHE : les seuls outils que claude peut utiliser. Tous en LECTURE SEULE, écrits un par un (jamais de « * »).
// TikTok : l'exécuteur générique « tool_execute » est volontairement ABSENT (il permettrait aussi d'écrire).
const LECTURE = {
  meta: ['ads_get_ad_accounts', 'ads_get_ad_entities', 'ads_get_field_context', 'ads_get_async_result'],
  tiktok: ['auth_advertiser_get', 'advertiser_info_get', 'smart_plus_campaign_get', 'smart_plus_adgroup_get', 'smart_plus_ad_get', 'report_integrated_get'],
};

export function outilsAutorises(plateforme, config) {
  if (!Object.hasOwn(LECTURE, plateforme)) throw new Error('plateforme inconnue');
  const serveur = plateforme === 'meta' ? config.serveurMeta : config.serveurTiktok;
  return LECTURE[plateforme].map((nom) => `mcp__${serveur}__${nom}`);
}
