/**
 * Explication des catégories de cookies d'un bandeau : pour chacune, ce qui est collecté, ce que
 * cela permet de faire sur la personne et ce qu'elle perd si elle refuse. L'explication générale
 * est toujours marquée « dit par la page » ou « non précisé par la page », et les passages de la
 * page sont cités tels quels.
 */
import type { Aspect, CategoryReport, CookieCategoryId } from '../consent/categories';
import { t, type MessageKey } from '../shared/i18n';
import { append, h } from './dom';

type CategoryKey =
  | 'ads'
  | 'third_parties'
  | 'account'
  | 'geolocation'
  | 'social'
  | 'personalization'
  | 'audience'
  | 'device'
  | 'functional'
  | 'essential';

const KEY_OF: Record<CookieCategoryId, CategoryKey> = {
  ads: 'ads',
  'third-parties': 'third_parties',
  account: 'account',
  geolocation: 'geolocation',
  social: 'social',
  personalization: 'personalization',
  audience: 'audience',
  device: 'device',
  functional: 'functional',
  essential: 'essential',
};

const ASPECT_LABEL: Record<Aspect, MessageKey> = {
  collected: 'catCollected',
  use: 'catUse',
  refuse: 'catRefuse',
};

export function categoryLabel(id: CookieCategoryId): string {
  return t(`cat_${KEY_OF[id]}` as const);
}

export function categoryText(id: CookieCategoryId, aspect: Aspect): string {
  return t(`cat_${KEY_OF[id]}_${aspect}` as const);
}

/** Libellé lisible d'une source de citation (« Bandeau », titre d'un document). */
export type SourceLabel = (source: string) => string;

function aspectRow(report: CategoryReport, aspect: Aspect): HTMLElement {
  const said = report.covered.includes(aspect);
  return h(
    'div',
    { class: 'aspect' },
    h('dt', {}, t(ASPECT_LABEL[aspect])),
    h(
      'dd',
      {},
      categoryText(report.id, aspect),
      ' ',
      h('span', { class: said ? 'tag said' : 'tag unsaid' }, said ? t('catSaid') : t('catNotSaid')),
    ),
  );
}

export function renderCategory(report: CategoryReport, sourceLabel: SourceLabel): HTMLElement {
  const summary = h(
    'summary',
    {},
    h('span', { class: 'cat-name' }, categoryLabel(report.id)),
    report.partners !== undefined
      ? h('span', { class: 'cat-count' }, t('catPartners', report.partners))
      : null,
    h('span', { class: 'cat-line' }, categoryText(report.id, 'use')),
  );
  const details = h('details', { class: `category cat-${report.id}` }, summary);
  append(
    details,
    h(
      'dl',
      { class: 'aspects' },
      aspectRow(report, 'collected'),
      aspectRow(report, 'use'),
      aspectRow(report, 'refuse'),
    ),
  );
  if (report.toggles.length > 0) {
    const list = h('ul', { class: 'toggle-states' });
    for (const toggle of report.toggles) {
      append(
        list,
        h('li', {}, toggle.title, ' : ', toggle.checked ? t('catToggleOn') : t('catToggleOff')),
      );
    }
    append(details, list);
  }
  if (report.quotes.length === 0) {
    append(details, h('p', { class: 'muted' }, t('catNothingInPage')));
    return details;
  }
  append(details, h('h4', {}, t('catFromPage')));
  for (const quote of report.quotes) {
    const tags = quote.aspects.map((aspect) => t(ASPECT_LABEL[aspect])).join(' · ');
    append(
      details,
      h(
        'figure',
        { class: 'cat-quote' },
        h('blockquote', { attrs: { 'aria-label': t('quoteLabel') } }, quote.quote),
        h(
          'figcaption',
          { class: 'muted' },
          sourceLabel(quote.source),
          ' · ',
          tags,
          quote.general ? ` · ${t('catGeneral')}` : '',
        ),
      ),
    );
  }
  return details;
}

export function renderCategories(
  reports: readonly CategoryReport[],
  sourceLabel: SourceLabel,
): HTMLElement | null {
  if (reports.length === 0) return null;
  const section = h('div', { class: 'categories' }, h('h3', {}, t('catTitle')));
  for (const report of reports) append(section, renderCategory(report, sourceLabel));
  return section;
}
