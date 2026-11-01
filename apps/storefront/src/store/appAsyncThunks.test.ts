import { buildLangStateWith, http, HttpResponse, startMockServer } from 'tests/test-utils';

import { getPageTranslations } from './appAsyncThunks';
import { setupStore } from './index';

const { server } = startMockServer();

describe('getPageTranslations', () => {
  it('loads the order list translations when an order detail page is opened directly', async () => {
    const requestedPages: string[] = [];
    server.use(
      http.get('*/storefront/translation/:storeHash/:channelId/:page', ({ params }) => {
        const page = String(params.page);
        requestedPages.push(page);

        return HttpResponse.json({
          message:
            page === 'orders'
              ? { 'orders.status.awaitingPayment': 'Waiting for money' }
              : { 'orderDetail.reorder': 'Reorder' },
        });
      }),
    );

    const store = setupStore({ lang: buildLangStateWith('WHATEVER_VALUES') });

    await store.dispatch(getPageTranslations({ channelId: 0, page: 'orderDetail' }));

    expect(requestedPages).toEqual(['orderDetail', 'orders']);
    expect(store.getState().lang.translations).toMatchObject({
      'orders.status.awaitingPayment': 'Waiting for money',
      'orderDetail.reorder': 'Reorder',
    });
  });
});
