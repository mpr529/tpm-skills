/**
 * Slide and prompt constants shared by build_requests.ts and check_deck.ts, so the checker does not
 * load the whole builder to read two lists.
 */

export type KtFieldToken =
  | 'KT_HORIZON'
  | 'KT_OWNER'
  | 'KT_RELATED'
  | 'KT_CONTEXT'
  | 'KT_OPTIONS'
  | 'KT_ASK';

/** The template slides the builder fills or copies. */
export const TEMPLATE_PAGES = [
  's01_pg',
  's02_pg',
  's03_pg',
  's04_pg',
  'kt1_pg',
  'kt2_pg',
  'kt3_pg',
  's10_pg',
  'dm_pg',
  's11_pg',
  's12_pg',
  's13_pg',
];

/** The key topic prompts the builder writes where the sources did not support a field. */
export const KT_PLACEHOLDERS: { list: string } & Record<KtFieldToken, string> = {
  list: '[Key topic titles]',
  KT_HORIZON: '[Now / next quarter / next year]',
  KT_OWNER: '[Owner]',
  KT_RELATED: '[Solution or launch it supports]',
  KT_CONTEXT: '[Where we are: what changed and why it needs senior leadership now]',
  KT_OPTIONS: '[Options considered, recommended option first]',
  KT_ASK: '[The decision or support needed from senior leadership]',
};

export function isTemplatePage(id: string): boolean {
  return TEMPLATE_PAGES.includes(id);
}

export function keyTopicPrompts(): ReadonlySet<string> {
  return new Set(Object.values(KT_PLACEHOLDERS));
}
