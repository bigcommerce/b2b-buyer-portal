import {
  act,
  arriveLocale,
  buildLangStateWith,
  buildSiteOrderStatusesErrorResponse,
  buildSiteOrderStatusesResponse,
  deferred,
  graphql,
  HttpResponse,
  startMockServer,
  waitFor,
} from 'tests/test-utils';
import { renderHookWithProviders } from 'tests/utils/hook-test-utils';

import type { RootState } from '@/store';
import { getPageTranslations } from '@/store/appAsyncThunks';
import { snackbar } from '@/utils/b3Tip';

import { useOrderStatuses } from './useOrderStatuses';

const { server } = startMockServer();

const awaitingPayment = { entityId: 7, origin: 'Awaiting Payment', translation: null };

const statusesResponse = buildSiteOrderStatusesResponse([awaitingPayment]);

const errorResponse = buildSiteOrderStatusesErrorResponse('UPSTREAM_ERROR');

const renderOrderStatuses = ({
  enabled = true,
  preloadedState,
}: { enabled?: boolean; preloadedState?: Partial<RootState> } = {}) =>
  renderHookWithProviders(
    ({ enabled: isEnabled }: { enabled: boolean }) => useOrderStatuses(isEnabled),
    {
      initialProps: { enabled },
      preloadedState,
    },
  );

describe('useOrderStatuses', () => {
  it('reuses the loaded statuses without a new request within the session', async () => {
    const getStatuses = vi.fn();
    server.use(
      graphql.query('GetSiteOrderStatuses', () => {
        getStatuses();
        return HttpResponse.json(statusesResponse);
      }),
    );

    const { result: hook } = renderOrderStatuses();

    await waitFor(() => {
      expect(hook.result.current.orderStatuses).toHaveLength(1);
    });

    hook.rerender({ enabled: false });
    hook.rerender({ enabled: true });

    await expect(
      waitFor(
        () => {
          expect(getStatuses).toHaveBeenCalledTimes(2);
        },
        { timeout: 200 },
      ),
    ).rejects.toThrow();
    expect(hook.result.current.orderStatuses).toHaveLength(1);
  });

  it('keeps the default language labels until the statuses for an additional locale load', async () => {
    const localeStatuses = deferred();
    server.use(
      graphql.query('GetSiteOrderStatuses', () => HttpResponse.json(statusesResponse), {
        once: true,
      }),
      graphql.query('GetSiteOrderStatuses', async () => {
        await localeStatuses.promise;
        return HttpResponse.json(
          buildSiteOrderStatusesResponse([{ ...awaitingPayment, translation: 'En attente' }]),
        );
      }),
    );

    const { result: hook, store } = renderOrderStatuses({
      preloadedState: {
        lang: buildLangStateWith({
          translations: { 'orders.status.awaitingPayment': 'Waiting for money' },
        }),
      },
    });

    await waitFor(() => {
      expect(hook.result.current.orderStatuses[0]?.customLabel).toBe('Waiting for money');
    });

    arriveLocale(store, { code: 'fr', isDefault: false });

    expect(hook.result.current.orderStatuses[0]?.customLabel).toBe('Waiting for money');
    expect(hook.result.current.isLoading).toBe(false);

    localeStatuses.resolve();

    await waitFor(() => {
      expect(hook.result.current.orderStatuses[0]?.customLabel).toBe('En attente');
    });
  });

  it('reports an error when the request for a locale that loads later fails', async () => {
    server.use(
      graphql.query('GetSiteOrderStatuses', () => HttpResponse.json(statusesResponse), {
        once: true,
      }),
      graphql.query('GetSiteOrderStatuses', () => HttpResponse.json(errorResponse)),
    );

    const { result: hook, store } = renderOrderStatuses();

    await waitFor(() => {
      expect(hook.result.current.orderStatuses).toHaveLength(1);
    });

    arriveLocale(store, { code: 'en', isDefault: true });

    await waitFor(() => {
      expect(hook.result.current.isError).toBe(true);
    });
    expect(hook.result.current.orderStatuses).toEqual([]);
  });

  it('shows the error toast once when the component rerenders after the failure', async () => {
    const showError = vi.spyOn(snackbar, 'error');
    server.use(graphql.query('GetSiteOrderStatuses', () => HttpResponse.json(errorResponse)));

    const { result: hook } = renderOrderStatuses();

    await waitFor(() => {
      expect(hook.result.current.isError).toBe(true);
    });

    hook.rerender({ enabled: true });
    hook.rerender({ enabled: true });

    expect(showError).toHaveBeenCalledTimes(1);
  });

  it('reports no error when the query is disabled after a failure', async () => {
    const showError = vi.spyOn(snackbar, 'error');
    server.use(graphql.query('GetSiteOrderStatuses', () => HttpResponse.json(errorResponse)));

    const { result: hook } = renderOrderStatuses();

    await waitFor(() => {
      expect(hook.result.current.isError).toBe(true);
    });
    showError.mockClear();

    hook.rerender({ enabled: false });

    expect(hook.result.current.isError).toBe(false);
    expect(showError).not.toHaveBeenCalled();
  });

  it('returns the same empty list when translations change while there are no statuses', () => {
    const { result: hook, store } = renderOrderStatuses({ enabled: false });
    const initialStatuses = hook.result.current.orderStatuses;

    act(() => {
      store.dispatch(
        getPageTranslations.fulfilled(
          {
            pageTranslations: { 'orders.status.pending': 'Waiting' },
            page: 'orders',
            fetchedDependencyPages: [],
            multiLanguageEnabled: false,
          },
          'requestId',
          { channelId: 0, page: 'orders' },
        ),
      );
    });

    expect(hook.result.current.orderStatuses).toBe(initialStatuses);
  });
});
