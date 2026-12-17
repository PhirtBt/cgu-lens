/**
 * Textes du verdict : titre (2 à 4 mots), mots-clés et phrase d'explication de chaque raison.
 * Aucune formulation alarmiste aux niveaux « normal » et « à noter ».
 */
import { t, type MessageKey } from '../shared/i18n';
import type { Level, Reason, ReasonId, Verdict } from './verdict';

const LABELS: Record<ReasonId, MessageKey> = {
  'banner-ads': 'rsnBannerAds',
  'banner-partners': 'rsnBannerPartners',
  'banner-hard-refusal': 'rsnBannerHardRefusal',
  'banner-penalized-refusal': 'rsnBannerPenalizedRefusal',
  'banner-no-refusal': 'rsnBannerNoRefusal',
  'banner-paid-refusal': 'rsnBannerPaidRefusal',
  'cross-site-tracking': 'rsnCrossSiteTracking',
  'data-sale': 'rsnDataSale',
  'outside-eu': 'rsnOutsideEu',
  'outside-eu-framed': 'rsnOutsideEuFramed',
  'ai-training': 'rsnAiTraining',
  'content-license': 'rsnContentLicense',
  'content-license-wide': 'rsnContentLicenseWide',
  'content-license-service': 'rsnContentLicenseService',
  'waived-remedies': 'rsnWaivedRemedies',
  'unannounced-changes': 'rsnUnannouncedChanges',
  'changes-anytime': 'rsnChangesAnytime',
  'kept-forever': 'rsnKeptForever',
  'kept-forever-anonymised': 'rsnKeptForeverAnonymised',
  'auto-renewal': 'rsnAutoRenewal',
  'partner-sharing': 'rsnPartnerSharing',
};

const WHY: Record<ReasonId, MessageKey> = {
  'banner-ads': 'whyBannerAds',
  'banner-partners': 'whyBannerPartners',
  'banner-hard-refusal': 'whyBannerHardRefusal',
  'banner-penalized-refusal': 'whyBannerPenalizedRefusal',
  'banner-no-refusal': 'whyBannerNoRefusal',
  'banner-paid-refusal': 'whyBannerPaidRefusal',
  'cross-site-tracking': 'whyCrossSiteTracking',
  'data-sale': 'whyDataSale',
  'outside-eu': 'whyOutsideEu',
  'outside-eu-framed': 'whyOutsideEuFramed',
  'ai-training': 'whyAiTraining',
  'content-license': 'whyContentLicense',
  'content-license-wide': 'whyContentLicenseWide',
  'content-license-service': 'whyContentLicenseService',
  'waived-remedies': 'whyWaivedRemedies',
  'unannounced-changes': 'whyUnannouncedChanges',
  'changes-anytime': 'whyChangesAnytime',
  'kept-forever': 'whyKeptForever',
  'kept-forever-anonymised': 'whyKeptForeverAnonymised',
  'auto-renewal': 'whyAutoRenewal',
  'partner-sharing': 'whyPartnerSharing',
};

export const LEVEL_KEYS: Record<Level, MessageKey> = {
  normal: 'levelNormal',
  note: 'levelNote',
  risky: 'levelRisky',
  abusive: 'levelAbusive',
};

export function reasonLabel(reason: Reason): string {
  return t(LABELS[reason.id], reason.count ?? '');
}

export function reasonWhy(reason: Reason): string {
  if (reason.id === 'cross-site-tracking' && reason.level === 'note') {
    return t('whyCrossSiteTrackingRefusable');
  }
  return t(WHY[reason.id], reason.count ?? '');
}

function lowerFirst(text: string): string {
  const [first = '', ...rest] = text;
  // Sigle en tête (« IA », « UE ») : la casse est gardée.
  if (rest.length > 0 && rest[0] === rest[0]?.toUpperCase() && /\p{L}/u.test(rest[0] ?? '')) {
    return text;
  }
  return first.toLowerCase() + rest.join('');
}

/** Titre du verdict, en 2 à 4 mots : il porte le niveau sans pastille séparée. */
export function verdictTitle(verdict: Verdict): string {
  if (!verdict.headline) return t('verdictNormal');
  const label = reasonLabel(verdict.headline);
  return verdict.level === 'abusive' ? t('verdictAbusive', lowerFirst(label)) : label;
}

/** Phrase unique qui résume la raison principale (tableau des essais, Détails). */
export function verdictSentence(verdict: Verdict): string {
  return verdict.headline ? reasonWhy(verdict.headline) : t('whyNormal');
}
