import {
  act,
  buildCompanyStateWith,
  builder,
  buildGlobalStateWith,
  buildSfGqlMoneyWith,
  buildSiteOrderStatusesResponse,
  buildStoreInfoStateWith,
  bulk,
  faker,
  getUnixTime,
  graphql,
  HttpResponse,
  renderWithProviders,
  screen,
  startMockServer,
  stringContainingAll,
  userEvent,
  waitFor,
  waitForElementToBeRemoved,
  within,
} from 'tests/test-utils';
import { vi } from 'vitest';
import { when } from 'vitest-when';

import type {
  GetCustomerOrdersResponse,
  Order,
  OrderPlacedBy,
} from '@/shared/service/bc/graphql/orders';
import { setTimeFormat } from '@/store';
import { CompanyStatus, CustomerRole, UserTypes } from '@/types';

import type { CompanyOrderNode, GetCompanyOrders } from '../order/orders';
import {
  CompanyOrderStatuses,
  CustomerOrderStatues,
  OrderStatus as LegacyOrderStatus,
} from '../order/orders';

import MyOrders from '.';

const { server } = startMockServer();

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

const buildPlacedByWith = builder<OrderPlacedBy>(() => ({
  entityId: faker.number.int({ min: 1, max: 9999 }),
  firstName: faker.person.firstName(),
  lastName: faker.person.lastName(),
  email: faker.internet.email(),
}));

const buildSfGqlOrderWith = builder<Order>(() => ({
  entityId: faker.number.int({ min: 1000, max: 99999 }),
  orderedAt: { utc: faker.date.past().toISOString() },
  updatedAt: { utc: faker.date.past().toISOString() },
  status: { value: 'AWAITING_FULFILLMENT', label: 'Awaiting fulfillment' },
  billingAddress: {
    firstName: faker.person.firstName(),
    lastName: faker.person.lastName(),
    company: faker.company.name(),
    address1: faker.location.streetAddress(),
    address2: null,
    city: faker.location.city(),
    stateOrProvince: faker.location.state(),
    postalCode: faker.location.zipCode(),
    country: faker.location.country(),
    countryCode: faker.location.countryCode(),
    phone: faker.phone.number(),
    email: faker.internet.email(),
  },
  subTotal: buildSfGqlMoneyWith({ value: 100 }),
  discountedSubTotal: null,
  shippingCostTotal: buildSfGqlMoneyWith({ value: 9.99 }),
  handlingCostTotal: buildSfGqlMoneyWith({ value: 0 }),
  wrappingCostTotal: buildSfGqlMoneyWith({ value: 0 }),
  taxTotal: buildSfGqlMoneyWith({ value: 5 }),
  totalIncTax: buildSfGqlMoneyWith({ value: 114.99 }),
  isTaxIncluded: false,
  taxes: [{ name: 'Tax', amount: buildSfGqlMoneyWith({ value: 5 }) }],
  discounts: {
    couponDiscounts: [],
    nonCouponDiscountTotal: buildSfGqlMoneyWith({ value: 0 }),
    totalDiscount: null,
  },
  customerMessage: null,
  totalProductQuantity: 2,
  consignments: null,
  reference: faker.string.alphanumeric(8),
  poNumber: faker.string.alphanumeric(6),
  company: { entityId: faker.number.int({ min: 1, max: 999 }), name: faker.company.name() },
  placedBy: buildPlacedByWith('WHATEVER_VALUES'),
  history: [],
  invoice: null,
}));

const buildSfGqlB2COrderWith = builder<Order>(() => ({
  ...buildSfGqlOrderWith('WHATEVER_VALUES'),
  reference: null,
  poNumber: null,
  company: null,
  placedBy: null,
}));

const buildSfGqlCustomerOrdersResponseWith = builder<GetCustomerOrdersResponse>(() => {
  const numberOfOrders = faker.number.int({ min: 1, max: 5 });
  return {
    data: {
      customer: {
        orders: {
          edges: bulk(
            builder(() => ({
              node: buildSfGqlOrderWith('WHATEVER_VALUES'),
              cursor: faker.string.alphanumeric(20),
            })),
            'WHATEVER_VALUES',
          ).times(numberOfOrders),
          pageInfo: {
            hasNextPage: false,
            hasPreviousPage: false,
            startCursor: faker.string.alphanumeric(20),
            endCursor: faker.string.alphanumeric(20),
          },
        },
      },
    },
  };
});

// TODO: Needs to be removed when order statuses api gets added to unified graphql api
const buildLegacyOrderStatusWith = builder<LegacyOrderStatus>(() => ({
  statusCode: faker.number.int().toString(),
  systemLabel: faker.word.noun(),
  customLabel: faker.word.noun(),
}));

const buildLegacyOrderStatusesResponseWith = builder<CustomerOrderStatues>(() => ({
  data: {
    bcOrderStatuses: bulk(buildLegacyOrderStatusWith, 'WHATEVER_VALUES').times(3),
  },
}));

const buildLegacyB2BOrderStatusesResponseWith = builder<CompanyOrderStatuses>(() => ({
  data: {
    orderStatuses: bulk(buildLegacyOrderStatusWith, 'WHATEVER_VALUES').times(3),
  },
}));

const buildLegacyOrderNodeWith = builder<CompanyOrderNode>(() => ({
  node: {
    orderId: faker.number.int().toString(),
    firstName: faker.person.firstName(),
    lastName: faker.person.lastName(),
    createdAt: getUnixTime(faker.date.past()),
    totalIncTax: faker.number.float(),
    poNumber: faker.number.int().toString(),
    status: faker.word.noun(),
    companyInfo: { companyName: faker.company.name() },
  },
}));

const buildLegacyOrdersResponseWith = builder<GetCompanyOrders>(() => ({
  data: {
    allOrders: {
      totalCount: 1,
      pageInfo: { hasNextPage: false, hasPreviousPage: false },
      edges: bulk(buildLegacyOrderNodeWith, 'WHATEVER_VALUES').times(1),
    },
  },
}));

// ---------------------------------------------------------------------------
// Preloaded states
// ---------------------------------------------------------------------------

const flagOn = { 'B2B-4613.buyer_portal_unified_sf_gql_orders': true } as const;
const flagOff = { 'B2B-4613.buyer_portal_unified_sf_gql_orders': false } as const;

const b2cStateWithFlag = (featureFlags: Record<string, boolean>) => ({
  company: buildCompanyStateWith({
    customer: { role: CustomerRole.B2C },
  }),
  global: buildGlobalStateWith({ featureFlags }),
  storeInfo: buildStoreInfoStateWith({ timeFormat: { display: 'j F Y' } }),
});

const b2bStateWithFlag = (featureFlags: Record<string, boolean>) => ({
  company: buildCompanyStateWith({
    customer: { role: CustomerRole.ADMIN, userType: UserTypes.MULTIPLE_B2C },
    companyInfo: { id: '123', companyName: 'Test Corp', status: CompanyStatus.APPROVED },
  }),
  global: buildGlobalStateWith({ featureFlags }),
  storeInfo: buildStoreInfoStateWith({ timeFormat: { display: 'j F Y' } }),
});

const b2bStateWithCurrency = (featureFlags: Record<string, boolean>) => ({
  ...b2bStateWithFlag(featureFlags),
  storeConfigs: {
    currencies: {
      currencies: [
        {
          id: '1',
          is_default: true,
          last_updated: '',
          country_iso2: 'US',
          default_for_country_codes: ['USD'],
          currency_code: 'USD',
          currency_exchange_rate: '1.0000000000',
          name: 'United States Dollar',
          token: '$',
          auto_update: false,
          decimal_token: '.',
          decimal_places: 2,
          enabled: true,
          is_transactional: true,
          token_location: 'left' as const,
          thousands_token: ',',
        },
      ],
      channelCurrencies: {
        channel_id: 1,
        enabled_currencies: ['USD'],
        default_currency: 'USD',
      },
      enteredInclusiveTax: false,
    },
    activeCurrency: { node: { isActive: true, entityId: 1 } },
  },
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('My Orders — unified SF GQL orders (B2B-4613)', () => {
  beforeEach(() => {
    server.use(
      graphql.query('GetCustomerOrderStatuses', () =>
        HttpResponse.json(buildLegacyOrderStatusesResponseWith('WHATEVER_VALUES')),
      ),
      graphql.query('GetOrderStatuses', () =>
        HttpResponse.json(buildLegacyB2BOrderStatusesResponseWith('WHATEVER_VALUES')),
      ),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('flag OFF — old path unchanged', () => {
    it('does not call the SF GQL query', async () => {
      const sfGqlHandler = vi.fn();

      server.use(
        graphql.query('GetCustomerOrders', ({ query }) => {
          if (query.includes('orderedAt')) {
            sfGqlHandler();
          }
          return HttpResponse.json(buildSfGqlCustomerOrdersResponseWith('WHATEVER_VALUES'));
        }),
      );

      renderWithProviders(<MyOrders />, { preloadedState: b2cStateWithFlag(flagOff) });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(sfGqlHandler).not.toHaveBeenCalled();
    });
  });

  describe('flag ON — unified SF GQL path', () => {
    it('renders B2B orders with all fields', async () => {
      server.use(
        graphql.query('GetAllOrders', () =>
          HttpResponse.json({
            data: {
              allOrders: {
                totalCount: 1,
                pageInfo: { hasNextPage: false, hasPreviousPage: false },
                edges: [
                  {
                    node: {
                      orderId: '12345',
                      createdAt: Math.floor(new Date('2025-03-13T00:00:00Z').getTime() / 1000),
                      totalIncTax: 250,
                      money: null,
                      poNumber: 'PO-9876',
                      status: 'Completed',
                      firstName: 'Jane',
                      lastName: 'Doe',
                      companyInfo: { companyName: 'Acme Corp' },
                    },
                  },
                ],
              },
            },
          }),
        ),
      );

      renderWithProviders(<MyOrders />, { preloadedState: b2bStateWithFlag(flagOn) });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      const row = screen.getByRole('row', { name: /12345/ });
      expect(row).toBeInTheDocument();
      expect(within(row).getByText('PO-9876')).toBeInTheDocument();
      expect(within(row).getByText(/Acme Corp/)).toBeInTheDocument();
      expect(within(row).getByText(/Completed/)).toBeInTheDocument();
    });

    it('renders B2C orders with null B2B fields', async () => {
      const order = buildSfGqlB2COrderWith({
        entityId: 55555,
        status: { value: 'PENDING', label: 'Pending' },
        totalIncTax: buildSfGqlMoneyWith({ value: 50 }),
        orderedAt: { utc: '2025-06-01T00:00:00Z' },
      });

      server.use(
        graphql.query('GetCustomerOrders', () =>
          HttpResponse.json({
            data: {
              customer: {
                orders: {
                  edges: [{ node: order, cursor: 'def' }],
                  pageInfo: {
                    hasNextPage: false,
                    hasPreviousPage: false,
                    startCursor: 'def',
                    endCursor: 'def',
                  },
                },
              },
            },
          } satisfies GetCustomerOrdersResponse),
        ),
      );

      renderWithProviders(<MyOrders />, { preloadedState: b2cStateWithFlag(flagOn) });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      const row = screen.getByRole('row', { name: /55555/ });
      expect(row).toBeInTheDocument();
      expect(within(row).getByText('–')).toBeInTheDocument();
    });

    it('preserves column visibility — company hidden for B2C', async () => {
      server.use(
        graphql.query('GetCustomerOrders', () =>
          HttpResponse.json(buildSfGqlCustomerOrdersResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<MyOrders />, { preloadedState: b2cStateWithFlag(flagOn) });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      const table = screen.getByRole('table');
      const headers = within(table).getAllByRole('columnheader');
      const headerTexts = headers.map((h) => h.textContent);

      expect(headerTexts).not.toContain('Company');
      expect(headerTexts).not.toContain('Placed by');
    });

    it('preserves column visibility — company visible for B2B', async () => {
      server.use(
        graphql.query('GetAllOrders', () =>
          HttpResponse.json(buildLegacyOrdersResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<MyOrders />, { preloadedState: b2bStateWithFlag(flagOn) });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      const table = screen.getByRole('table');
      const headers = within(table).getAllByRole('columnheader');
      const headerTexts = headers.map((h) => h.textContent);

      expect(headerTexts).toContain('Company');
    });

    it('renders My Orders column headers as sortable (hybrid fallback handles unsupported sorts)', async () => {
      server.use(
        graphql.query('GetAllOrders', () =>
          HttpResponse.json(buildLegacyOrdersResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<MyOrders />, { preloadedState: b2bStateWithFlag(flagOn) });

      expect(await screen.findByRole('columnheader', { name: 'Order' })).toBeInTheDocument();
      const sortableHeaders = screen
        .getAllByRole('columnheader')
        .filter((h) => h.querySelector('.MuiTableSortLabel-root'));
      expect(sortableHeaders.length).toBeGreaterThan(0);
    });

    it('sends orderBy on the default legacy orders query (B2B uses GetAllOrders)', async () => {
      let capturedQuery = '';

      server.use(
        graphql.query('GetAllOrders', ({ query }) => {
          capturedQuery = query;
          return HttpResponse.json(buildLegacyOrdersResponseWith('WHATEVER_VALUES'));
        }),
      );

      renderWithProviders(<MyOrders />, { preloadedState: b2bStateWithFlag(flagOn) });

      await waitFor(() => expect(capturedQuery).toContain('orderBy'));
      expect(capturedQuery).not.toContain('sortBy');
    });

    it('renders the search box and the company selector on the unified customer path when hierarchy is enabled', async () => {
      server.use(
        graphql.query('GetAllOrders', () =>
          HttpResponse.json({
            data: {
              allOrders: {
                totalCount: 1,
                edges: [
                  {
                    node: {
                      orderId: '100',
                      createdAt: Date.now() / 1000,
                      totalIncTax: 100,
                      money: null,
                      poNumber: null,
                      status: 'Pending',
                      firstName: 'Gary',
                      lastName: 'Admin',
                      companyInfo: { companyName: 'Test Corp' },
                    },
                  },
                ],
              },
            },
          }),
        ),
      );

      renderWithProviders(<MyOrders />, {
        preloadedState: {
          ...b2bStateWithFlag(flagOn),
          company: buildCompanyStateWith({
            customer: { role: CustomerRole.ADMIN, userType: UserTypes.MULTIPLE_B2C },
            companyInfo: { id: '123', companyName: 'Test Corp', status: CompanyStatus.APPROVED },
            companyHierarchyInfo: { isEnabledCompanyHierarchy: true },
            pagesSubsidiariesPermission: { order: true },
          }),
        },
      });

      expect(await screen.findByRole('table')).toBeInTheDocument();
      expect(screen.getByPlaceholderText('Search')).toBeInTheDocument();
      expect(screen.getByRole('combobox', { name: /compan/i })).toBeInTheDocument();
    });

    it('renders no Company field in more filters for a super admin who is not agenting', async () => {
      server.use(
        graphql.query('GetAllOrders', () =>
          HttpResponse.json(buildLegacyOrdersResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<MyOrders />, {
        preloadedState: {
          ...b2bStateWithFlag(flagOn),
          company: buildCompanyStateWith({
            customer: { role: CustomerRole.SUPER_ADMIN, userType: UserTypes.MULTIPLE_B2C },
            companyInfo: { id: '123', companyName: 'Test Corp', status: CompanyStatus.APPROVED },
          }),
        },
      });

      expect(await screen.findByRole('table')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: /edit/ }));

      const dialog = await screen.findByRole('dialog', { name: 'Filters' });

      expect(within(dialog).queryByRole('textbox', { name: /compan/i })).not.toBeInTheDocument();
    });

    it("displays the order's own currency via legacy money field when available", async () => {
      const moneyFormat = {
        currency_location: 'left',
        currency_token: '€',
        decimal_token: '.',
        decimal_places: 2,
        thousands_token: ',',
      };
      const moneyValue = JSON.stringify(JSON.stringify(moneyFormat));

      server.use(
        graphql.query('GetAllOrders', () =>
          HttpResponse.json({
            data: {
              allOrders: {
                totalCount: 1,
                pageInfo: { hasNextPage: false, hasPreviousPage: false },
                edges: [
                  {
                    node: {
                      orderId: '90909',
                      createdAt: getUnixTime(new Date()),
                      totalIncTax: 319.95,
                      money: moneyValue,
                      poNumber: null,
                      status: 'Completed',
                      firstName: 'Jane',
                      lastName: 'Doe',
                      companyInfo: { companyName: 'Acme Corp' },
                    },
                  },
                ],
              },
            },
          }),
        ),
      );

      renderWithProviders(<MyOrders />, {
        preloadedState: b2bStateWithCurrency(flagOn),
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      const row = screen.getByRole('row', { name: /90909/ });
      expect(within(row).getByText('€319.95')).toBeVisible();
    });

    it('formats date correctly', async () => {
      server.use(
        graphql.query('GetAllOrders', () =>
          HttpResponse.json({
            data: {
              allOrders: {
                totalCount: 1,
                pageInfo: { hasNextPage: false, hasPreviousPage: false },
                edges: [
                  {
                    node: {
                      orderId: '88888',
                      createdAt: Math.floor(new Date('2025-03-13T00:00:00Z').getTime() / 1000),
                      totalIncTax: 100,
                      money: null,
                      poNumber: null,
                      status: 'Pending',
                      firstName: 'Jane',
                      lastName: 'Doe',
                      companyInfo: { companyName: 'Test Corp' },
                    },
                  },
                ],
              },
            },
          }),
        ),
      );

      renderWithProviders(<MyOrders />, { preloadedState: b2bStateWithFlag(flagOn) });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      const row = screen.getByRole('row', { name: /88888/ });
      expect(within(row).getByText(/13 March 2025/)).toBeInTheDocument();
    });

    describe('filter behavior', () => {
      const filteredOrderResponse = (entityId: number): GetCustomerOrdersResponse => ({
        data: {
          customer: {
            orders: {
              edges: [
                {
                  node: buildSfGqlOrderWith({ entityId }),
                  cursor: 'filtered',
                },
              ],
              pageInfo: {
                hasNextPage: false,
                hasPreviousPage: false,
                startCursor: 'filtered',
                endCursor: 'filtered',
              },
            },
          },
        },
      });

      describe('as a B2C customer', () => {
        it('filters by status and date together', async () => {
          vi.setSystemTime(new Date('21 November 2022'));

          const getOrders = vi
            .fn()
            .mockReturnValue(buildSfGqlCustomerOrdersResponseWith('WHATEVER_VALUES'));

          server.use(
            graphql.query('GetCustomerOrderStatuses', () =>
              HttpResponse.json(
                buildLegacyOrderStatusesResponseWith({
                  data: {
                    bcOrderStatuses: [
                      buildLegacyOrderStatusWith({
                        systemLabel: 'Pending',
                        customLabel: 'Pending',
                      }),
                    ],
                  },
                }),
              ),
            ),
            graphql.query('GetCustomerOrders', ({ variables }) =>
              HttpResponse.json(getOrders(variables)),
            ),
          );

          renderWithProviders(<MyOrders />, { preloadedState: b2cStateWithFlag(flagOn) });

          await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

          when(getOrders)
            .calledWith(
              expect.objectContaining({
                filters: expect.objectContaining({
                  status: 'PENDING',
                  dateRange: { from: '2022-11-15T00:00:00.000Z', to: '2022-11-26T23:59:59.999Z' },
                }),
              }),
            )
            .thenReturn(filteredOrderResponse(66996));

          await userEvent.click(screen.getByRole('button', { name: /edit/ }));

          const dialog = await screen.findByRole('dialog', { name: 'Filters' });

          await userEvent.click(within(dialog).getByRole('combobox', { name: 'Order status' }));
          await userEvent.click(screen.getByRole('option', { name: 'Pending' }));

          await userEvent.click(within(dialog).getByRole('textbox', { name: 'From' }));
          await userEvent.click(screen.getByRole('gridcell', { name: /15/ }));

          await userEvent.click(within(dialog).getByRole('textbox', { name: 'To' }));
          await userEvent.click(screen.getByRole('gridcell', { name: /26/ }));

          await userEvent.click(screen.getByRole('button', { name: 'Apply' }));

          await waitFor(() => {
            expect(screen.getByRole('row', { name: /66996/ })).toBeInTheDocument();
          });
        });

        it('filters by date range', async () => {
          vi.setSystemTime(new Date('21 November 2022'));

          const getOrders = vi
            .fn()
            .mockReturnValue(buildSfGqlCustomerOrdersResponseWith('WHATEVER_VALUES'));

          server.use(
            graphql.query('GetCustomerOrders', ({ variables }) =>
              HttpResponse.json(getOrders(variables)),
            ),
          );

          renderWithProviders(<MyOrders />, { preloadedState: b2cStateWithFlag(flagOn) });

          await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

          when(getOrders)
            .calledWith(
              expect.objectContaining({
                filters: expect.objectContaining({
                  dateRange: { from: '2022-11-15T00:00:00.000Z', to: '2022-11-26T23:59:59.999Z' },
                }),
              }),
            )
            .thenReturn(filteredOrderResponse(66996));

          await userEvent.click(screen.getByRole('button', { name: /edit/ }));

          const dialog = await screen.findByRole('dialog', { name: 'Filters' });

          await userEvent.click(within(dialog).getByRole('textbox', { name: 'From' }));
          await userEvent.click(screen.getByRole('gridcell', { name: /15/ }));

          await userEvent.click(within(dialog).getByRole('textbox', { name: 'To' }));
          await userEvent.click(screen.getByRole('gridcell', { name: /26/ }));

          await userEvent.click(screen.getByRole('button', { name: 'Apply' }));

          await waitFor(() => {
            expect(screen.getByRole('row', { name: /66996/ })).toBeInTheDocument();
          });
        });

        it('re-filters by store-timezone days once the store timezone loads', async () => {
          vi.setSystemTime(new Date('21 November 2022'));
          const newYorkStandardOffset = -5 * 60 * 60;

          const getOrders = vi
            .fn()
            .mockReturnValue(buildSfGqlCustomerOrdersResponseWith('WHATEVER_VALUES'));

          server.use(
            graphql.query('GetCustomerOrders', ({ variables }) =>
              HttpResponse.json(getOrders(variables)),
            ),
          );

          const { store } = renderWithProviders(<MyOrders />, {
            preloadedState: {
              ...b2cStateWithFlag(flagOn),
              storeInfo: buildStoreInfoStateWith({ timeFormat: { display: 'j F Y', offset: 0 } }),
            },
          });

          await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

          when(getOrders)
            .calledWith(
              expect.objectContaining({
                filters: expect.objectContaining({
                  dateRange: { from: '2022-11-15T05:00:00.000Z', to: '2022-11-27T04:59:59.999Z' },
                }),
              }),
            )
            .thenReturn(filteredOrderResponse(66996));

          await userEvent.click(screen.getByRole('button', { name: /edit/ }));

          const dialog = await screen.findByRole('dialog', { name: 'Filters' });

          await userEvent.click(within(dialog).getByRole('textbox', { name: 'From' }));
          await userEvent.click(screen.getByRole('gridcell', { name: /15/ }));

          await userEvent.click(within(dialog).getByRole('textbox', { name: 'To' }));
          await userEvent.click(screen.getByRole('gridcell', { name: /26/ }));

          await userEvent.click(screen.getByRole('button', { name: 'Apply' }));

          await waitFor(() => {
            expect(getOrders).toHaveBeenCalledWith(
              expect.objectContaining({
                filters: expect.objectContaining({
                  dateRange: { from: '2022-11-15T00:00:00.000Z', to: '2022-11-26T23:59:59.999Z' },
                }),
              }),
            );
          });

          act(() => {
            store.dispatch(
              setTimeFormat({
                ...store.getState().storeInfo.timeFormat,
                offset: newYorkStandardOffset,
              }),
            );
          });

          await waitFor(() => {
            expect(screen.getByRole('row', { name: /66996/ })).toBeInTheDocument();
          });
        });

        it('resolves custom status label to the OrderStatusValue enum before sending', async () => {
          const getOrders = vi
            .fn()
            .mockReturnValue(buildSfGqlCustomerOrdersResponseWith('WHATEVER_VALUES'));

          server.use(
            graphql.query('GetCustomerOrderStatuses', () =>
              HttpResponse.json(
                buildLegacyOrderStatusesResponseWith({
                  data: {
                    bcOrderStatuses: [
                      buildLegacyOrderStatusWith({
                        systemLabel: 'Pending',
                        customLabel: 'Awaiting',
                      }),
                    ],
                  },
                }),
              ),
            ),
            graphql.query('GetCustomerOrders', ({ variables }) =>
              HttpResponse.json(getOrders(variables)),
            ),
          );

          renderWithProviders(<MyOrders />, { preloadedState: b2cStateWithFlag(flagOn) });

          await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

          when(getOrders)
            .calledWith(
              expect.objectContaining({
                filters: expect.objectContaining({ status: 'PENDING' }),
              }),
            )
            .thenReturn(filteredOrderResponse(66996));

          await userEvent.click(screen.getByRole('button', { name: /edit/ }));

          const dialog = await screen.findByRole('dialog', { name: 'Filters' });

          await userEvent.click(within(dialog).getByRole('combobox', { name: 'Order status' }));
          await userEvent.click(screen.getByRole('option', { name: 'Awaiting' }));

          await userEvent.click(screen.getByRole('button', { name: 'Apply' }));

          await waitFor(() => {
            expect(screen.getByRole('row', { name: /66996/ })).toBeInTheDocument();
          });
        });

        it('sends the OrderStatusValue enum member when a status filter is applied', async () => {
          const getOrders = vi
            .fn()
            .mockReturnValue(buildSfGqlCustomerOrdersResponseWith('WHATEVER_VALUES'));

          server.use(
            graphql.query('GetCustomerOrderStatuses', () =>
              HttpResponse.json(
                buildLegacyOrderStatusesResponseWith({
                  data: {
                    bcOrderStatuses: [
                      buildLegacyOrderStatusWith({
                        systemLabel: 'Awaiting Fulfillment',
                        customLabel: 'Being packed',
                      }),
                    ],
                  },
                }),
              ),
            ),
            graphql.query('GetCustomerOrders', ({ variables }) =>
              HttpResponse.json(getOrders(variables)),
            ),
          );

          renderWithProviders(<MyOrders />, { preloadedState: b2cStateWithFlag(flagOn) });

          await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

          when(getOrders)
            .calledWith(
              expect.objectContaining({
                filters: expect.objectContaining({ status: 'AWAITING_FULFILLMENT' }),
              }),
            )
            .thenReturn(filteredOrderResponse(66996));

          await userEvent.click(screen.getByRole('button', { name: /edit/ }));

          const dialog = await screen.findByRole('dialog', { name: 'Filters' });

          await userEvent.click(within(dialog).getByRole('combobox', { name: 'Order status' }));
          await userEvent.click(screen.getByRole('option', { name: 'Being packed' }));

          await userEvent.click(screen.getByRole('button', { name: 'Apply' }));

          await waitFor(() => {
            expect(screen.getByRole('row', { name: /66996/ })).toBeInTheDocument();
          });
        });
      });

      describe('as a B2C customer with the display translated order statuses experiment on', () => {
        it('filters by a site order status and shows its label', async () => {
          const getOrders = vi
            .fn()
            .mockReturnValue(buildSfGqlCustomerOrdersResponseWith('WHATEVER_VALUES'));
          const getLegacyStatuses = vi.fn();

          server.use(
            graphql.query('GetSiteOrderStatuses', () =>
              HttpResponse.json(
                buildSiteOrderStatusesResponse([
                  { entityId: 11, origin: 'Being packed', translation: null },
                ]),
              ),
            ),
            graphql.query('GetCustomerOrderStatuses', () => {
              getLegacyStatuses();
              return HttpResponse.json(buildLegacyOrderStatusesResponseWith('WHATEVER_VALUES'));
            }),
            graphql.query('GetCustomerOrders', ({ variables }) =>
              HttpResponse.json(getOrders(variables)),
            ),
          );

          renderWithProviders(<MyOrders />, {
            preloadedState: b2cStateWithFlag({
              ...flagOn,
              'LOCAL-3680.B2B_display_translated_order_statuses': true,
            }),
          });

          await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

          when(getOrders)
            .calledWith(
              expect.objectContaining({
                filters: expect.objectContaining({ status: 'AWAITING_FULFILLMENT' }),
              }),
            )
            .thenReturn(filteredOrderResponse(66996));

          await userEvent.click(await screen.findByRole('button', { name: /edit/ }));

          const dialog = await screen.findByRole('dialog', { name: 'Filters' });

          await userEvent.click(within(dialog).getByRole('combobox', { name: 'Order status' }));
          await userEvent.click(screen.getByRole('option', { name: 'Being packed' }));

          await userEvent.click(screen.getByRole('button', { name: 'Apply' }));

          const row = await screen.findByRole('row', { name: /66996/ });

          expect(within(row).getByRole('cell', { name: 'Being packed' })).toBeInTheDocument();
          expect(getLegacyStatuses).not.toHaveBeenCalled();
        });
      });

      describe('as a B2B customer', () => {
        it('filters by status and date together', async () => {
          vi.setSystemTime(new Date('21 November 2022'));

          const getOrders = vi
            .fn()
            .mockReturnValue(buildLegacyOrdersResponseWith('WHATEVER_VALUES'));

          server.use(
            graphql.query('GetOrderStatuses', () =>
              HttpResponse.json(
                buildLegacyB2BOrderStatusesResponseWith({
                  data: {
                    orderStatuses: [
                      buildLegacyOrderStatusWith({
                        systemLabel: 'Pending',
                        customLabel: 'Pending',
                      }),
                    ],
                  },
                }),
              ),
            ),
            graphql.query('GetAllOrders', ({ query }) => HttpResponse.json(getOrders(query))),
          );

          renderWithProviders(<MyOrders />, { preloadedState: b2bStateWithFlag(flagOn) });

          await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

          when(getOrders)
            .calledWith(
              stringContainingAll(
                'status: "Pending"',
                'beginDateAt: "2022-11-15"',
                'endDateAt: "2022-11-26"',
              ),
            )
            .thenReturn(
              buildLegacyOrdersResponseWith({
                data: {
                  allOrders: {
                    totalCount: 1,
                    edges: [buildLegacyOrderNodeWith({ node: { orderId: '66996' } })],
                  },
                },
              }),
            );

          await userEvent.click(screen.getByRole('button', { name: /edit/ }));

          const dialog = await screen.findByRole('dialog', { name: 'Filters' });

          await userEvent.click(within(dialog).getByRole('combobox', { name: 'Order status' }));
          await userEvent.click(screen.getByRole('option', { name: 'Pending' }));

          await userEvent.click(within(dialog).getByRole('textbox', { name: 'From' }));
          await userEvent.click(screen.getByRole('gridcell', { name: /15/ }));

          await userEvent.click(within(dialog).getByRole('textbox', { name: 'To' }));
          await userEvent.click(screen.getByRole('gridcell', { name: /26/ }));

          await userEvent.click(screen.getByRole('button', { name: 'Apply' }));

          await waitFor(() => {
            expect(screen.getByRole('row', { name: /66996/ })).toBeInTheDocument();
          });
        });

        it('filters by date range', async () => {
          vi.setSystemTime(new Date('21 November 2022'));

          const getOrders = vi
            .fn()
            .mockReturnValue(buildLegacyOrdersResponseWith('WHATEVER_VALUES'));

          server.use(
            graphql.query('GetAllOrders', ({ query }) => HttpResponse.json(getOrders(query))),
          );

          renderWithProviders(<MyOrders />, { preloadedState: b2bStateWithFlag(flagOn) });

          await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

          when(getOrders)
            .calledWith(stringContainingAll('beginDateAt: "2022-11-15"', 'endDateAt: "2022-11-26"'))
            .thenReturn(
              buildLegacyOrdersResponseWith({
                data: {
                  allOrders: {
                    totalCount: 1,
                    edges: [buildLegacyOrderNodeWith({ node: { orderId: '66996' } })],
                  },
                },
              }),
            );

          await userEvent.click(screen.getByRole('button', { name: /edit/ }));

          const dialog = await screen.findByRole('dialog', { name: 'Filters' });

          await userEvent.click(within(dialog).getByRole('textbox', { name: 'From' }));
          await userEvent.click(screen.getByRole('gridcell', { name: /15/ }));

          await userEvent.click(within(dialog).getByRole('textbox', { name: 'To' }));
          await userEvent.click(screen.getByRole('gridcell', { name: /26/ }));

          await userEvent.click(screen.getByRole('button', { name: 'Apply' }));

          await waitFor(() => {
            expect(screen.getByRole('row', { name: /66996/ })).toBeInTheDocument();
          });
        });

        it('resolves custom status label to the legacy status before sending', async () => {
          const getOrders = vi
            .fn()
            .mockReturnValue(buildLegacyOrdersResponseWith('WHATEVER_VALUES'));

          server.use(
            graphql.query('GetOrderStatuses', () =>
              HttpResponse.json(
                buildLegacyB2BOrderStatusesResponseWith({
                  data: {
                    orderStatuses: [
                      buildLegacyOrderStatusWith({
                        systemLabel: 'Pending',
                        customLabel: 'Awaiting',
                      }),
                    ],
                  },
                }),
              ),
            ),
            graphql.query('GetAllOrders', ({ query }) => HttpResponse.json(getOrders(query))),
          );

          renderWithProviders(<MyOrders />, { preloadedState: b2bStateWithFlag(flagOn) });

          await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

          when(getOrders)
            .calledWith(stringContainingAll('status: "Pending"'))
            .thenReturn(
              buildLegacyOrdersResponseWith({
                data: {
                  allOrders: {
                    totalCount: 1,
                    edges: [buildLegacyOrderNodeWith({ node: { orderId: '66996' } })],
                  },
                },
              }),
            );

          await userEvent.click(screen.getByRole('button', { name: /edit/ }));

          const dialog = await screen.findByRole('dialog', { name: 'Filters' });

          await userEvent.click(within(dialog).getByRole('combobox', { name: 'Order status' }));
          await userEvent.click(screen.getByRole('option', { name: 'Awaiting' }));

          await userEvent.click(screen.getByRole('button', { name: 'Apply' }));

          await waitFor(() => {
            expect(screen.getByRole('row', { name: /66996/ })).toBeInTheDocument();
          });
        });

        it('sends companyIds and isShowMy on the legacy GetAllOrders path', async () => {
          const getOrders = vi
            .fn()
            .mockReturnValue(buildLegacyOrdersResponseWith('WHATEVER_VALUES'));

          server.use(
            graphql.query('GetAllOrders', ({ query }) => HttpResponse.json(getOrders(query))),
          );

          renderWithProviders(<MyOrders />, { preloadedState: b2bStateWithFlag(flagOn) });

          await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

          expect(getOrders).toHaveBeenCalled();
          const lastCallQuery = getOrders.mock.calls[0][0] as string;
          expect(lastCallQuery).toContain('isShowMy');
          // b2bStateWithFlag sets companyInfo.id to '123', so the request must be scoped to it
          expect(lastCallQuery).toMatch(/companyIds:\s*\[\s*123\s*,?\s*\]/);
        });
      });
    });

    describe('cursor pagination', () => {
      const buildPagedResponse = (
        orders: Array<{ entityId: number }>,
        pageInfo: {
          hasNextPage: boolean;
          hasPreviousPage: boolean;
          startCursor: string | null;
          endCursor: string | null;
        },
      ): GetCustomerOrdersResponse => ({
        data: {
          customer: {
            orders: {
              edges: orders.map((o) => ({
                node: buildSfGqlOrderWith(o),
                cursor: `cursor-${o.entityId}`,
              })),
              pageInfo,
            },
          },
        },
      });

      it('passes after cursor when navigating to the next page', async () => {
        const page1Response = buildPagedResponse([{ entityId: 1001 }, { entityId: 1002 }], {
          hasNextPage: true,
          hasPreviousPage: false,
          startCursor: 'cursor-1001',
          endCursor: 'cursor-1002',
        });

        const getOrders = vi.fn().mockReturnValue(page1Response);

        // Page 2 when after cursor is sent
        when(getOrders)
          .calledWith(expect.objectContaining({ after: 'cursor-1002' }))
          .thenReturn(
            buildPagedResponse([{ entityId: 2001 }, { entityId: 2002 }], {
              hasNextPage: false,
              hasPreviousPage: true,
              startCursor: 'cursor-2001',
              endCursor: 'cursor-2002',
            }),
          );

        server.use(
          graphql.query('GetCustomerOrders', ({ variables }) =>
            HttpResponse.json(getOrders(variables)),
          ),
        );

        renderWithProviders(<MyOrders />, { preloadedState: b2cStateWithFlag(flagOn) });

        await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));
        expect(screen.getByRole('row', { name: /1001/ })).toBeInTheDocument();

        // Navigate to page 2
        await userEvent.click(screen.getByRole('button', { name: /next page/ }));

        await waitFor(() => {
          expect(screen.getByRole('row', { name: /2001/ })).toBeInTheDocument();
        });
      });

      it('passes before cursor when navigating to the previous page', async () => {
        const page1Response = buildPagedResponse([{ entityId: 1001 }], {
          hasNextPage: true,
          hasPreviousPage: false,
          startCursor: 'cursor-1001',
          endCursor: 'cursor-1001',
        });

        const getOrders = vi.fn().mockReturnValue(page1Response);

        // Page 2
        when(getOrders)
          .calledWith(expect.objectContaining({ after: 'cursor-1001' }))
          .thenReturn(
            buildPagedResponse([{ entityId: 2001 }], {
              hasNextPage: false,
              hasPreviousPage: true,
              startCursor: 'cursor-2001',
              endCursor: 'cursor-2001',
            }),
          );

        // Back to page 1 via before cursor
        when(getOrders)
          .calledWith(expect.objectContaining({ before: 'cursor-2001' }))
          .thenReturn(page1Response);

        server.use(
          graphql.query('GetCustomerOrders', ({ variables }) =>
            HttpResponse.json(getOrders(variables)),
          ),
        );

        renderWithProviders(<MyOrders />, { preloadedState: b2cStateWithFlag(flagOn) });

        await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

        // Go to page 2
        await userEvent.click(screen.getByRole('button', { name: /next page/ }));
        await waitFor(() => {
          expect(screen.getByRole('row', { name: /2001/ })).toBeInTheDocument();
        });

        // Go back to page 1
        await userEvent.click(screen.getByRole('button', { name: /previous page/ }));
        await waitFor(() => {
          expect(screen.getByRole('row', { name: /1001/ })).toBeInTheDocument();
        });
      });

      it('hides total count and shows range-only pagination label', async () => {
        server.use(
          graphql.query('GetCustomerOrders', () =>
            HttpResponse.json(
              buildPagedResponse([{ entityId: 1001 }, { entityId: 1002 }, { entityId: 1003 }], {
                hasNextPage: true,
                hasPreviousPage: false,
                startCursor: 'cursor-1001',
                endCursor: 'cursor-1003',
              }),
            ),
          ),
        );

        renderWithProviders(<MyOrders />, { preloadedState: b2cStateWithFlag(flagOn) });

        await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

        // With count=-1, pagination should not display "-1" as the total
        expect(screen.queryByText(/-1/)).not.toBeInTheDocument();
      });
    });
  });
});
