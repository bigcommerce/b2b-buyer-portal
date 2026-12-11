import type { SiteOrderStatus } from '@/shared/service/bc/graphql/orders';
import type { OrderStatusItem } from '@/types';

import { orderStatusTranslationVariables } from './getOrderStatus';
import { orderStatusIdToSystemLabel } from './orderStatusValue';

interface OrderStatusLabelContext {
  isDefaultLanguage: boolean;
  translations: Record<string, string>;
}

const getOwnTranslation = (translations: Record<string, string>, key: string) =>
  Object.prototype.hasOwnProperty.call(translations, key) ? translations[key] : undefined;

const getCsvTranslation = (status: SiteOrderStatus, translations: Record<string, string>) => {
  const messageKey = orderStatusTranslationVariables[orderStatusIdToSystemLabel(status.entityId)];

  return (
    (messageKey && getOwnTranslation(translations, messageKey)) ||
    getOwnTranslation(translations, status.origin)
  );
};

const resolveOrderStatusLabel = (
  status: SiteOrderStatus,
  { isDefaultLanguage, translations }: OrderStatusLabelContext,
): string =>
  (isDefaultLanguage && getCsvTranslation(status, translations)) ||
  status.translation ||
  status.origin;

export const toOrderStatusItems = (
  statuses: SiteOrderStatus[],
  context: OrderStatusLabelContext,
): OrderStatusItem[] =>
  statuses.map((status) => {
    const systemLabel = orderStatusIdToSystemLabel(status.entityId);

    return {
      systemLabel: systemLabel || status.origin,
      customLabel: resolveOrderStatusLabel(status, context),
      statusCode: String(status.entityId),
    };
  });
