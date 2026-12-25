// Données de test fictives.
export const DEMANDE = {
  sponsorId: 'ope_1', type: 'operation', clientId: 'cli_1', clientNom: 'Client Test', plateforme: 'meta', compteId: 'act_1',
  budgetCrmUsdCents: 5000, dateDebut: '2026-12-20', dateFin: '2026-12-27',
  ciblageAttendu: { ageMin: 18, ageMax: 45, genre: 'femmes', placements: ['facebook', 'instagram'] },
  etat: 'en_attente', demandePar: 'u_equipe', demandeLe: 1766000000000, source: 'crm',
};
export const EXTRACTION = {
  trouve: true, raison: null, budgetUsdCents: 5000, devise: 'USD', dateDebut: '2026-12-20', dateFin: '2026-12-27',
  ageMin: 18, ageMax: 45, genre: 'femmes', placements: ['facebook', 'instagram'], autresPlacements: [], campagnes: ['111'],
};
/** Imite la sortie `claude -p --output-format stream-json`. */
export function flux({ outil = 'mcp__m__ads_get_ad_entities', outilEnErreur = false, sortie = EXTRACTION, erreur = false } = {}) {
  const l = [{ type: 'system', subtype: 'init' }];
  if (outil) {
    l.push({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: outil, input: {} }] } });
    l.push({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: outilEnErreur, content: '…' }] } });
  }
  l.push({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't2', name: 'StructuredOutput', input: sortie }] } });
  l.push({ type: 'result', subtype: erreur ? 'error_during_execution' : 'success', is_error: erreur, structured_output: sortie });
  return l.map((x) => JSON.stringify(x)).join('\n') + '\n';
}
/** Imite la sortie de claude pour la discussion (sans schéma : la réponse est dans `result`). */
export function fluxDiscussion({ reponse = 'Il y a 4 sponsors actifs.', tools = [], mcp = [], outil = null, erreur = false, sansInit = false } = {}) {
  const l = sansInit ? [] : [{ type: 'system', subtype: 'init', tools, mcp_servers: mcp }];
  if (outil) l.push({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: outil, input: {} }] } });
  l.push({ type: 'assistant', message: { content: [{ type: 'text', text: reponse }] } });
  l.push({ type: 'result', subtype: erreur ? 'error_during_execution' : 'success', is_error: erreur, result: reponse });
  return l.map((x) => JSON.stringify(x)).join('\n') + '\n';
}
