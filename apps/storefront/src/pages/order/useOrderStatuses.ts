import { useEffect, useMemo, useRef } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { getActiveLocale } from '@/lib/lang/getActiveLocale';
import { useB3Lang } from '@/lib/lang/useB3Lang';
import { getSiteOrderStatuses, SiteOrderStatusesError } from '@/shared/service/bc/graphql/orders';
import { useAppSelector } from '@/store';
import type { OrderStatusItem } from '@/types';
import { snackbar } from '@/utils/b3Tip';

import { toOrderStatusItems } from './shared/toOrderStatusItems';

interface OrderStatusesResult {
  orderStatuses: OrderStatusItem[];
  isError: boolean;
  isLoading: boolean;
}

const DEFAULT_ERROR_MESSAGE_KEY = 'orders.statuses.fetchError';
const NO_ORDER_STATUSES: OrderStatusItem[] = [];

const errorMessageKeys = new Map([['UPSTREAM_ERROR', 'orders.statuses.upstreamError']]);

const getErrorMessageKey = (error: Error) =>
  (error instanceof SiteOrderStatusesError && error.code && errorMessageKeys.get(error.code)) ||
  DEFAULT_ERROR_MESSAGE_KEY;

export function useOrderStatuses(enabled: boolean): OrderStatusesResult {
  const b3Lang = useB3Lang();
  const translations = useAppSelector(({ lang }) => lang.translations);
  const locales = useAppSelector(({ global }) => global.locales);

  const activeLocale = getActiveLocale(locales);
  const isDefaultLanguage = activeLocale?.isDefault !== false;

  const { data, error, isLoading } = useQuery({
    queryKey: ['siteOrderStatuses', activeLocale?.code],
    queryFn: async () => ({ statuses: await getSiteOrderStatuses(), isDefaultLanguage }),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    gcTime: Infinity,
  });

  const isError = enabled && Boolean(error) && !data;
  const notifiedErrorRef = useRef<Error | null>(null);

  useEffect(() => {
    if (!isError || !error || notifiedErrorRef.current === error) {
      return;
    }

    notifiedErrorRef.current = error;
    snackbar.error(b3Lang(getErrorMessageKey(error)));
  }, [b3Lang, error, isError]);

  const orderStatuses = useMemo(
    () =>
      data
        ? toOrderStatusItems(data.statuses, {
            translations,
            isDefaultLanguage: data.isDefaultLanguage,
          })
        : NO_ORDER_STATUSES,
    [data, translations],
  );

  return { orderStatuses, isError, isLoading };
}
