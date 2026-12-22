import { useParams } from 'react-router-dom';
import { set } from 'lodash-es';
import {
  buildCompanyStateWith,
  buildDraftQuoteItemWith,
  builder,
  buildGlobalStateWith,
  buildQuoteInfoStateWith,
  buildSfGqlMoneyWith,
  buildStoreInfoStateWith,
  bulk,
  faker,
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
import { when } from 'vitest-when';

import { permissionLevels } from '@/constants';
import { AddressConfig } from '@/shared/service/b2b/graphql/address';
import { CustomerOrderStatues, CustomerOrderStatus } from '@/shared/service/b2b/graphql/orders';
import type { GetOrderDetailResponse, Money, Order } from '@/shared/service/bc/graphql/orders';
import { OrderHistoryEventType } from '@/shared/service/bc/graphql/orders';
import { CompanyStatus, Currency, CustomerRole, UserTypes } from '@/types';
import type {
  UserMasqueradingCompanyBeginResponse,
  UserMasqueradingCompanyBeginVariables,
} from '@/types/gql/masquerading';

import { DigitalDownloadElementsResponse } from './components/getDigitalDownloadElements';
import OrderDetails from '.';

vi.mock('react-router-dom');

const { server } = startMockServer();

const buildOrderStatusWith = builder<CustomerOrderStatus>(() => ({
  statusCode: faker.number.int().toString(),
  systemLabel: faker.word.noun(),
  customLabel: faker.word.noun(),
}));

const buildCustomerOrderStatusesWith = builder<CustomerOrderStatues>(() => ({
  data: {
    bcOrderStatuses: bulk(buildOrderStatusWith, 'WHATEVER_VALUES').times(3),
  },
}));

const buildAddressConfigWith = builder<AddressConfig>(() => ({
  key: [faker.word.noun(), faker.word.noun()].join('_'),
  isEnabled: faker.helpers.arrayElement(['0', '1']),
}));

const buildAddressConfigResponseWith = builder(() => {
  const n = faker.number.int({ min: 1, max: 5 });
  return {
    data: {
      addressConfig: bulk(buildAddressConfigWith, 'WHATEVER_VALUES').times(n),
    },
  };
});

const buildCurrencyWith = builder<Currency>(() => ({
  id: faker.string.uuid(),
  is_default: true,
  last_updated: faker.date.past().toUTCString(),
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
  token_location: 'left',
  thousands_token: ',',
}));

const buildUnifiedOrderWith = builder<Order>(() => ({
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
  shippingCostTotal: buildSfGqlMoneyWith({ value: 0 }),
  handlingCostTotal: buildSfGqlMoneyWith({ value: 0 }),
  wrappingCostTotal: buildSfGqlMoneyWith({ value: 0 }),
  taxTotal: buildSfGqlMoneyWith({ value: 0 }),
  totalIncTax: buildSfGqlMoneyWith({ value: 100 }),
  isTaxIncluded: false,
  taxes: [],
  discounts: {
    couponDiscounts: [],
    nonCouponDiscountTotal: buildSfGqlMoneyWith({ value: 0 }),
    totalDiscount: null,
  },
  customerMessage: null,
  totalProductQuantity: 0,
  consignments: null,
  reference: null,
  poNumber: null,
  company: null,
  placedBy: null,
  history: [],
  invoice: null,
}));

const buildOrderDetailResponseWith = builder<GetOrderDetailResponse>(() => ({
  data: {
    site: {
      order: buildUnifiedOrderWith('WHATEVER_VALUES'),
    },
  },
}));

const buildDigitalProductNodeWith = builder<DigitalDownloadElementsResponse>(() => ({
  data: {
    site: {
      order: {
        consignments: {
          downloads: [
            {
              lineItems: {
                edges: [
                  {
                    node: {
                      downloadFileUrls: [faker.internet.url(), faker.internet.url()],
                      downloadPageUrl: faker.internet.url(),
                      name: faker.commerce.productName(),
                      productEntityId: faker.number.int(),
                    },
                  },
                ],
              },
            },
          ],
        },
      },
    },
  },
}));

const buildCustomerShoppingListNodeWith = builder(() => ({
  node: {
    id: faker.number.int().toString(),
    name: faker.lorem.word(),
    description: faker.lorem.sentence(),
    updatedAt: Math.floor(faker.date.recent().getTime() / 1000),
    products: {
      totalCount: faker.number.int({ min: 0, max: 10 }),
    },
  },
}));

const buildCustomerShoppingListResponseWith = builder(() => {
  const totalCount = faker.number.int({ min: 1, max: 10 });

  return {
    data: {
      customerShoppingLists: {
        totalCount,
        pageInfo: {
          hasNextPage: faker.datatype.boolean(),
          hasPreviousPage: faker.datatype.boolean(),
        },
        edges: bulk(buildCustomerShoppingListNodeWith, 'WHATEVER_VALUES').times(totalCount),
      },
    },
  };
});

beforeEach(() => {
  set(window, 'b2b.callbacks.dispatchEvent', vi.fn());
});

const preloadedState = {
  company: buildCompanyStateWith({
    customer: { role: CustomerRole.B2C },
  }),
  global: buildGlobalStateWith({
    backorderEnabled: false,
    featureFlags: {
      'B2B-4613.buyer_portal_unified_sf_gql_orders': true,
    },
  }),
  storeInfo: buildStoreInfoStateWith({ timeFormat: { display: 'j F Y' } }),
};

interface UnifiedProductOption {
  name: string;
  value: string;
  productAttributeEntityId?: number;
  productAttributeValueEntityId?: number;
}

describe('Order detail path with unified SF GQL flag ON', () => {
  beforeEach(() => {
    vi.mocked(useParams).mockReturnValue({ id: '6696' });

    server.use(
      graphql.query('GetOrderDetail', () =>
        HttpResponse.json(
          buildOrderDetailResponseWith({
            data: {
              site: {
                order: buildUnifiedOrderWith({
                  entityId: 6696,
                  status: { value: 'AWAITING_FULFILLMENT', label: 'Awaiting fulfillment' },
                  reference: '',
                }),
              },
            },
          }),
        ),
      ),
      graphql.query('GetCustomerOrderStatuses', () =>
        HttpResponse.json(
          buildCustomerOrderStatusesWith({
            data: {
              bcOrderStatuses: [
                buildOrderStatusWith({
                  systemLabel: 'Awaiting Fulfillment',
                  customLabel: 'Awaiting Fulfillment',
                }),
                buildOrderStatusWith('WHATEVER_VALUES'),
              ],
            },
          }),
        ),
      ),
      graphql.query('AddressConfig', () =>
        HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
      ),
    );
  });

  async function renderOrderDetails(state: typeof preloadedState = preloadedState) {
    const view = renderWithProviders(<OrderDetails />, {
      preloadedState: state,
      initialEntries: [
        {
          state: {
            isCompanyOrder: false,
          },
        },
      ],
    });

    await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

    return view;
  }

  it('requests the line item image with an explicit width', async () => {
    let capturedQuery = '';
    server.use(
      graphql.query('GetOrderDetail', ({ query }) => {
        capturedQuery = query;
        return HttpResponse.json(
          buildOrderDetailResponseWith({
            data: {
              site: {
                order: buildUnifiedOrderWith({ entityId: 6696 }),
              },
            },
          }),
        );
      }),
    );

    await renderOrderDetails();

    expect(capturedQuery).toContain('url(width: 80)');
  });

  it('requests statusLabel on history and never createdBy', async () => {
    let capturedQuery = '';
    server.use(
      graphql.query('GetOrderDetail', ({ query }) => {
        capturedQuery = query;
        return HttpResponse.json(
          buildOrderDetailResponseWith({
            data: {
              site: {
                order: buildUnifiedOrderWith({ entityId: 6696 }),
              },
            },
          }),
        );
      }),
    );

    await renderOrderDetails();

    expect(capturedQuery).toContain('statusLabel');
    expect(capturedQuery).not.toMatch(/history\s*\{[^}]*\bstatus\b\s/);
    expect(capturedQuery).not.toContain('createdBy');
  });

  it('does not select fields the UI never reads', async () => {
    let capturedQuery = '';
    server.use(
      graphql.query('GetOrderDetail', ({ query }) => {
        capturedQuery = query;
        return HttpResponse.json(
          buildOrderDetailResponseWith({
            data: {
              site: {
                order: buildUnifiedOrderWith({ entityId: 6696 }),
              },
            },
          }),
        );
      }),
    );

    await renderOrderDetails();

    expect(capturedQuery).not.toContain('returnableQuantity');
    expect(capturedQuery).not.toContain('quote');
    expect(capturedQuery).not.toContain('extraFields');
  });

  it('renders the order header', async () => {
    await renderOrderDetails();

    expect(await screen.findByRole('heading', { name: /Order #6696/ })).toBeVisible();
    expect(screen.getByText('Awaiting Fulfillment')).toBeVisible();
  });

  it('renders the status tag when the resolver returns a sentence-case label', async () => {
    server.use(
      graphql.query('GetOrderDetail', () =>
        HttpResponse.json(
          buildOrderDetailResponseWith({
            data: {
              site: {
                order: buildUnifiedOrderWith({
                  entityId: 6696,
                  status: { value: 'AWAITING_FULFILLMENT', label: 'Awaiting fulfillment' },
                }),
              },
            },
          }),
        ),
      ),
    );

    await renderOrderDetails();

    expect(await screen.findByText('Awaiting Fulfillment')).toBeInTheDocument();
  });

  it('can navigate back to the orders listing page', async () => {
    const view = await renderOrderDetails();

    await userEvent.click(screen.getByText('Back to orders'));

    expect(view.navigation).toHaveBeenCalledWith('/orders');
  });

  it('renders the order summary', async () => {
    const euro = buildCurrencyWith({
      country_iso2: 'DE',
      default_for_country_codes: ['EUR'],
      currency_code: 'EUR',
      currency_exchange_rate: '0.85',
      name: 'Euro',
      token: '€',
      decimal_token: ',',
      thousands_token: '.',
    });

    const euroOrder = buildUnifiedOrderWith({
      entityId: 6696,
      orderedAt: { utc: '2025-05-04T00:00:00.000Z' },
      placedBy: {
        entityId: 1,
        firstName: 'Mike',
        lastName: 'Wazowski',
        email: 'mike@monstersinc.com',
      },
      subTotal: buildSfGqlMoneyWith({ currencyCode: 'EUR', value: 102, formattedV2: '€102.00' }),
      shippingCostTotal: buildSfGqlMoneyWith({
        currencyCode: 'EUR',
        value: 332,
        formattedV2: '€332.00',
      }),
      handlingCostTotal: buildSfGqlMoneyWith({
        currencyCode: 'EUR',
        value: 22.2,
        formattedV2: '€22.20',
      }),
      taxTotal: buildSfGqlMoneyWith({ currencyCode: 'EUR', value: 13.5, formattedV2: '€13.50' }),
      // 102 + 332 + 22.2 − 37.93 + 13.5
      totalIncTax: buildSfGqlMoneyWith({
        currencyCode: 'EUR',
        value: 431.77,
        formattedV2: '€431.77',
      }),
      discounts: {
        couponDiscounts: [],
        nonCouponDiscountTotal: buildSfGqlMoneyWith({
          currencyCode: 'EUR',
          value: 37.93,
          formattedV2: '€37.93',
        }),
        totalDiscount: null,
      },
    });

    server.use(
      graphql.query('GetOrderDetail', () =>
        HttpResponse.json(
          buildOrderDetailResponseWith({
            data: { site: { order: euroOrder } },
          }),
        ),
      ),
      graphql.query('GetCustomerOrderStatuses', () =>
        HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
      ),
      graphql.query('AddressConfig', () =>
        HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
      ),
    );

    renderWithProviders(<OrderDetails />, {
      preloadedState: {
        ...preloadedState,
        storeConfigs: {
          currencies: {
            currencies: [euro],
            channelCurrencies: {
              channel_id: 1,
              enabled_currencies: ['EUR'],
              default_currency: 'EUR',
            },
            enteredInclusiveTax: false,
          },
        },
      },
      initialEntries: [{ state: { isCompanyOrder: false } }],
    });

    await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

    expect(screen.getByRole('heading', { name: 'Summary' })).toBeVisible();
    expect(
      screen.getByText(
        new RegExp(
          `Purchased by ${euroOrder.placedBy!.firstName} ${euroOrder.placedBy!.lastName} on`,
        ),
      ),
    ).toBeVisible();

    expect(screen.getByRole('group', { name: 'Sub total' })).toHaveTextContent('€102.00');
    expect(screen.getByRole('group', { name: 'Shipping' })).toHaveTextContent('€332.00');
    expect(screen.getByRole('group', { name: 'Handling Fee' })).toHaveTextContent('€22.20');
    expect(screen.getByRole('group', { name: 'Tax' })).toHaveTextContent('€13.50');
    expect(screen.getByRole('group', { name: 'Discount amount' })).toHaveTextContent('-€37.93');
    expect(screen.getByRole('group', { name: 'Grand total' })).toHaveTextContent('€431.77');
  });

  it('omits the handling fee row when cost is zero', async () => {
    server.use(
      graphql.query('GetOrderDetail', () =>
        HttpResponse.json(
          buildOrderDetailResponseWith({
            data: {
              site: {
                order: buildUnifiedOrderWith({
                  handlingCostTotal: buildSfGqlMoneyWith({ value: 0 }),
                }),
              },
            },
          }),
        ),
      ),
      graphql.query('GetCustomerOrderStatuses', () =>
        HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
      ),
      graphql.query('AddressConfig', () =>
        HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
      ),
    );

    renderWithProviders(<OrderDetails />, {
      preloadedState,
      initialEntries: [{ state: { isCompanyOrder: false } }],
    });

    await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

    expect(screen.queryByRole('group', { name: 'Handling Fee' })).not.toBeInTheDocument();
  });

  describe('when there is no order history', () => {
    it('does not render the order history section', async () => {
      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(
            buildOrderDetailResponseWith({
              data: {
                site: {
                  order: buildUnifiedOrderWith({
                    history: [],
                  }),
                },
              },
            }),
          ),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(screen.queryByRole('heading', { name: 'History' })).not.toBeInTheDocument();
    });
  });

  describe('when it is a Purchase Order (includes reference/poNumber)', () => {
    it('renders the poNumber in the header', async () => {
      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(
            buildOrderDetailResponseWith({
              data: {
                site: {
                  order: buildUnifiedOrderWith({
                    entityId: 6696,
                    poNumber: '3405',
                  }),
                },
              },
            }),
          ),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(screen.getByRole('heading', { name: 'Order #6696, 3405' })).toBeVisible();
    });
  });

  it('shows the cross-company banner when the order belongs to a different company', async () => {
    server.use(
      graphql.query('GetOrderDetail', () =>
        HttpResponse.json(
          buildOrderDetailResponseWith({
            data: {
              site: {
                order: buildUnifiedOrderWith({
                  // Active company in Redux state is 100; order belongs to company 200
                  company: { entityId: 200, name: 'Other Company' },
                }),
              },
            },
          }),
        ),
      ),
      graphql.query('GetCustomerOrderStatuses', () =>
        HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
      ),
      graphql.query('AddressConfig', () =>
        HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
      ),
    );

    const crossCompanyState = {
      ...preloadedState,
      company: buildCompanyStateWith({
        customer: { role: CustomerRole.ADMIN },
        companyInfo: { id: '100' },
      }),
      global: buildGlobalStateWith({
        featureFlags: {
          'B2B-4613.buyer_portal_unified_sf_gql_orders': true,
        },
      }),
    };

    renderWithProviders(<OrderDetails />, {
      preloadedState: crossCompanyState,
      initialEntries: [{ state: { isCompanyOrder: false } }],
    });

    await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

    expect(
      screen.getByText(
        'This order is related to another company. To reorder, add to a shopping list, or perform other actions, you need to switch to that company.',
      ),
    ).toBeVisible();
  });

  describe('switch-company prompt on a cross-company order', () => {
    const buildCrossCompanyState = (overrides = {}) => ({
      ...preloadedState,
      company: buildCompanyStateWith({
        customer: { role: CustomerRole.ADMIN },
        companyInfo: { id: '100' },
        companyHierarchyInfo: {
          companyHierarchyAllList: [
            {
              companyId: 200,
              companyName: 'Other Company',
              parentCompanyId: null,
              channelFlag: true,
            },
          ],
        },
      }),
      global: buildGlobalStateWith({
        backorderEnabled: false,
        featureFlags: {
          'B2B-4613.buyer_portal_unified_sf_gql_orders': true,
        },
        cartNumber: 0,
      }),
      ...overrides,
    });

    const mockCrossCompanyOrder = (
      beginMasquerading: (
        variables: UserMasqueradingCompanyBeginVariables,
      ) => UserMasqueradingCompanyBeginResponse,
    ) => {
      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(
            buildOrderDetailResponseWith({
              data: {
                site: {
                  order: buildUnifiedOrderWith({
                    entityId: 6696,
                    // Active company is 100; this order belongs to 200.
                    company: { entityId: 200, name: 'Other Company' },
                  }),
                },
              },
            }),
          ),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.mutation<
          UserMasqueradingCompanyBeginResponse['data'],
          UserMasqueradingCompanyBeginVariables
        >('userMasqueradingCompanyBegin', ({ variables }) =>
          HttpResponse.json(beginMasquerading(variables)),
        ),
      );
    };

    const buildBeginMasqueradingMock = () =>
      vi
        .fn<
          (variables: UserMasqueradingCompanyBeginVariables) => UserMasqueradingCompanyBeginResponse
        >()
        .mockReturnValue({
          data: {
            userMasqueradingCompanyBegin: {
              userMasqueradingCompanyBegin: {
                companyId: 200,
                companyName: 'Other Company',
                bcId: '0',
              },
            },
          },
        });

    it('empties the draft quote after confirming the switch', async () => {
      // given - viewing a cross-company order with a non-empty draft quote
      const beginMasquerading = buildBeginMasqueradingMock();
      mockCrossCompanyOrder(beginMasquerading);

      const draftQuote = buildQuoteInfoStateWith({
        draftQuoteList: [buildDraftQuoteItemWith('WHATEVER_VALUES')],
        draftQuoteInfo: { contactInfo: { companyName: 'Company A' } },
      });

      const { store } = renderWithProviders(<OrderDetails />, {
        preloadedState: buildCrossCompanyState({ quoteInfo: draftQuote }),
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      // when - a buyer action on another company's order prompts a switch, and they confirm
      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const dialog = await screen.findByRole('dialog');
      expect(
        within(dialog).getByText(
          'To continue you have to switch company. Switching to a different company will refresh your shopping cart and draft quote.',
        ),
      ).toBeVisible();

      await userEvent.click(within(dialog).getByRole('button', { name: 'Switch company' }));

      // then
      await waitFor(() => {
        expect(store.getState().quoteInfo.draftQuoteList).toHaveLength(0);
      });
      expect(store.getState().quoteInfo.draftQuoteInfo.contactInfo.companyName).toBe('');
      expect(beginMasquerading).toHaveBeenCalledWith({ companyId: 200 });
    });

    it('switches directly without a confirmation prompt when cart and draft are empty', async () => {
      // given - viewing a cross-company order with empty cart and draft
      const beginMasquerading = buildBeginMasqueradingMock();
      mockCrossCompanyOrder(beginMasquerading);

      renderWithProviders(<OrderDetails />, {
        preloadedState: buildCrossCompanyState(),
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      // when
      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      // then - the switch runs directly, with no confirmation dialog
      await waitFor(() => {
        expect(beginMasquerading).toHaveBeenCalledWith({ companyId: 200 });
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('renders customer message comments', async () => {
    server.use(
      graphql.query('GetOrderDetail', () =>
        HttpResponse.json(
          buildOrderDetailResponseWith({
            data: {
              site: {
                order: buildUnifiedOrderWith({
                  customerMessage: 'Customer note: leave at reception\nPlease call before delivery',
                }),
              },
            },
          }),
        ),
      ),
      graphql.query('GetCustomerOrderStatuses', () =>
        HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
      ),
      graphql.query('AddressConfig', () =>
        HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
      ),
    );

    renderWithProviders(<OrderDetails />, {
      preloadedState,
      initialEntries: [{ state: { isCompanyOrder: false } }],
    });

    await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

    expect(screen.getByRole('heading', { name: 'Comments' })).toBeVisible();
    expect(screen.getByText('Customer note: leave at reception')).toBeVisible();
    expect(screen.getByText('Comments: Please call before delivery')).toBeVisible();
  });

  describe('B2B-4826: shipments', () => {
    function buildShippedOrder(overrides: Partial<Order> = {}) {
      return buildUnifiedOrderWith({
        entityId: 6696,
        status: { value: 'SHIPPED', label: 'Shipped' },
        consignments: {
          shipping: {
            edges: [
              {
                cursor: 'sc1',
                node: {
                  entityId: 1001,
                  shippingAddress: {
                    firstName: 'Jane',
                    lastName: 'Doe',
                    company: 'Acme Corp',
                    address1: '123 Main St',
                    address2: null,
                    city: 'Austin',
                    stateOrProvince: 'TX',
                    postalCode: '73301',
                    country: 'United States',
                    countryCode: 'US',
                    phone: null,
                    email: null,
                  },
                  shippingCost: buildSfGqlMoneyWith({ value: 15 }),
                  lineItems: {
                    edges: [
                      {
                        node: {
                          entityId: 2001,
                          productEntityId: 3001,
                          variantEntityId: 4001,
                          sku: 'WIDGET-A',
                          brand: 'WidgetCo',
                          name: 'Premium Widget',
                          quantity: 3,
                          productOptions: [],
                          subTotalListPrice: buildSfGqlMoneyWith({ value: 75 }),
                          subTotalSalePrice: buildSfGqlMoneyWith({ value: 75 }),
                          image: { url: 'https://example.com/widget.jpg' },
                          baseCatalogProduct: { path: '/widget/' },
                          parentLineItemEntityId: null,
                          addedByAttributeId: null,
                        },
                      },
                    ],
                  },
                  shipments: {
                    edges: [
                      {
                        node: {
                          entityId: 5001,
                          shippedAt: { utc: '2026-05-15T10:00:00Z' },
                          shippingMethodName: 'Standard Shipping',
                          shippingProviderName: 'FedEx',
                          tracking: {
                            number: '1Z999AA10123456784',
                            url: 'https://fedex.com/track/1Z999AA10123456784',
                          },
                          items: [{ lineItemId: 2001, quantity: 3 }],
                        },
                      },
                    ],
                  },
                },
              },
            ],
          },
          downloads: null,
        },
        payments: { edges: [{ node: { paymentMethodName: 'Credit Card' } }] },
        ...overrides,
      });
    }

    function setupServerWithOrder(order: Order) {
      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(
            buildCustomerOrderStatusesWith({
              data: {
                bcOrderStatuses: [
                  buildOrderStatusWith({ systemLabel: 'Shipped', customLabel: 'Shipped' }),
                ],
              },
            }),
          ),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );
    }

    async function renderAndWait() {
      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });
      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));
    }

    it('renders a shipped products section with tracking', async () => {
      setupServerWithOrder(buildShippedOrder());
      await renderAndWait();

      expect(await screen.findByText(/Shipment/)).toBeVisible();
      expect(screen.getByText(/FedEx/)).toBeVisible();
      expect(screen.getByText('1Z999AA10123456784')).toBeVisible();
      expect(screen.getByText('Premium Widget')).toBeVisible();
    });

    it('renders the shipping address', async () => {
      setupServerWithOrder(buildShippedOrder());
      await renderAndWait();

      expect(await screen.findByText(/Jane Doe/)).toBeVisible();
      expect(screen.getByText(/123 Main St/)).toBeVisible();
    });

    it('renders a not-shipped products section when no shipments exist', async () => {
      const unshippedOrder = buildShippedOrder({
        status: { value: 'PENDING', label: 'Pending' },
        consignments: {
          shipping: {
            edges: [
              {
                cursor: 'sc1',
                node: {
                  entityId: 1001,
                  shippingAddress: {
                    firstName: 'Jane',
                    lastName: 'Doe',
                    company: 'Acme Corp',
                    address1: '123 Main St',
                    address2: null,
                    city: 'Austin',
                    stateOrProvince: 'TX',
                    postalCode: '73301',
                    country: 'United States',
                    countryCode: 'US',
                    phone: null,
                    email: null,
                  },
                  shippingCost: buildSfGqlMoneyWith({ value: 15 }),
                  lineItems: {
                    edges: [
                      {
                        node: {
                          entityId: 2001,
                          productEntityId: 3001,
                          variantEntityId: 4001,
                          sku: 'WIDGET-A',
                          brand: 'WidgetCo',
                          name: 'Unshipped Widget',
                          quantity: 2,
                          productOptions: [],
                          subTotalListPrice: buildSfGqlMoneyWith({ value: 50 }),
                          subTotalSalePrice: buildSfGqlMoneyWith({ value: 50 }),
                          image: null,
                          baseCatalogProduct: null,
                          parentLineItemEntityId: null,
                          addedByAttributeId: null,
                        },
                      },
                    ],
                  },
                  shipments: { edges: [] },
                },
              },
            ],
          },
          downloads: null,
        },
      });

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(
            buildOrderDetailResponseWith({ data: { site: { order: unshippedOrder } } }),
          ),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(
            buildCustomerOrderStatusesWith({
              data: {
                bcOrderStatuses: [
                  buildOrderStatusWith({ systemLabel: 'Pending', customLabel: 'Pending' }),
                ],
              },
            }),
          ),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      await renderAndWait();

      expect(await screen.findByText('Not shipped yet')).toBeVisible();
      expect(screen.getByText('Unshipped Widget')).toBeVisible();
    });

    it('renders multiple shipping addresses', async () => {
      const multiAddressOrder = buildShippedOrder({
        consignments: {
          shipping: {
            edges: [
              {
                cursor: 'sc1',
                node: {
                  entityId: 1001,
                  shippingAddress: {
                    firstName: 'Jane',
                    lastName: 'Doe',
                    company: 'Acme Corp',
                    address1: '123 Main St',
                    address2: null,
                    city: 'Austin',
                    stateOrProvince: 'TX',
                    postalCode: '73301',
                    country: 'United States',
                    countryCode: 'US',
                    phone: null,
                    email: null,
                  },
                  shippingCost: buildSfGqlMoneyWith({ value: 10 }),
                  lineItems: {
                    edges: [
                      {
                        node: {
                          entityId: 2001,
                          productEntityId: 3001,
                          variantEntityId: 4001,
                          sku: 'W-A',
                          brand: null,
                          name: 'Widget A',
                          quantity: 1,
                          productOptions: [],
                          subTotalListPrice: buildSfGqlMoneyWith({ value: 25 }),
                          subTotalSalePrice: buildSfGqlMoneyWith({ value: 25 }),
                          image: null,
                          baseCatalogProduct: null,
                          parentLineItemEntityId: null,
                          addedByAttributeId: null,
                        },
                      },
                    ],
                  },
                  shipments: { edges: [] },
                },
              },
              {
                cursor: 'sc2',
                node: {
                  entityId: 1002,
                  shippingAddress: {
                    firstName: 'Bob',
                    lastName: 'Smith',
                    company: 'Acme Corp',
                    address1: '456 Oak Ave',
                    address2: 'Suite 200',
                    city: 'Dallas',
                    stateOrProvince: 'TX',
                    postalCode: '75201',
                    country: 'United States',
                    countryCode: 'US',
                    phone: null,
                    email: null,
                  },
                  shippingCost: buildSfGqlMoneyWith({ value: 12 }),
                  lineItems: {
                    edges: [
                      {
                        node: {
                          entityId: 2002,
                          productEntityId: 3002,
                          variantEntityId: 4002,
                          sku: 'W-B',
                          brand: null,
                          name: 'Widget B',
                          quantity: 2,
                          productOptions: [],
                          subTotalListPrice: buildSfGqlMoneyWith({ value: 50 }),
                          subTotalSalePrice: buildSfGqlMoneyWith({ value: 50 }),
                          image: null,
                          baseCatalogProduct: null,
                          parentLineItemEntityId: null,
                          addedByAttributeId: null,
                        },
                      },
                    ],
                  },
                  shipments: { edges: [] },
                },
              },
            ],
          },
          downloads: null,
        },
      });

      setupServerWithOrder(multiAddressOrder);
      await renderAndWait();

      expect(await screen.findByText(/Jane Doe/)).toBeVisible();
      expect(screen.getByText(/Bob Smith/)).toBeVisible();
      expect(screen.getByText(/123 Main St/)).toBeVisible();
      expect(screen.getByText(/456 Oak Ave/)).toBeVisible();
    });

    it('renders both shipped and not-shipped sections for a partial shipment', async () => {
      const partialOrder = buildShippedOrder({
        status: { value: 'PARTIALLY_SHIPPED', label: 'Partially Shipped' },
        consignments: {
          shipping: {
            edges: [
              {
                cursor: 'sc1',
                node: {
                  entityId: 1001,
                  shippingAddress: {
                    firstName: 'Jane',
                    lastName: 'Doe',
                    company: 'Acme Corp',
                    address1: '123 Main St',
                    address2: null,
                    city: 'Austin',
                    stateOrProvince: 'TX',
                    postalCode: '73301',
                    country: 'United States',
                    countryCode: 'US',
                    phone: null,
                    email: null,
                  },
                  shippingCost: buildSfGqlMoneyWith({ value: 15 }),
                  lineItems: {
                    edges: [
                      {
                        node: {
                          entityId: 2001,
                          productEntityId: 3001,
                          variantEntityId: 4001,
                          sku: 'WIDGET-A',
                          brand: 'WidgetCo',
                          name: 'Partially Shipped Widget',
                          quantity: 5,
                          productOptions: [],
                          subTotalListPrice: buildSfGqlMoneyWith({ value: 125 }),
                          subTotalSalePrice: buildSfGqlMoneyWith({ value: 125 }),
                          image: null,
                          baseCatalogProduct: null,
                          parentLineItemEntityId: null,
                          addedByAttributeId: null,
                        },
                      },
                    ],
                  },
                  shipments: {
                    edges: [
                      {
                        node: {
                          entityId: 5001,
                          shippedAt: { utc: '2026-05-15T10:00:00Z' },
                          shippingMethodName: 'Standard Shipping',
                          shippingProviderName: 'FedEx',
                          tracking: {
                            number: 'PARTIAL-TRACK-001',
                            url: 'https://fedex.com/track/PARTIAL-TRACK-001',
                          },
                          items: [{ lineItemId: 2001, quantity: 2 }],
                        },
                      },
                    ],
                  },
                },
              },
            ],
          },
          downloads: null,
        },
      });

      setupServerWithOrder(partialOrder);
      await renderAndWait();

      expect(await screen.findByText(/Shipment/)).toBeVisible();
      expect(screen.getByText('PARTIAL-TRACK-001')).toBeVisible();
      expect(screen.getByText('Not shipped yet')).toBeVisible();
      // Product appears in both shipped and not-shipped sections
      expect(screen.getAllByText('Partially Shipped Widget')).toHaveLength(2);
    });

    it('renders multiple shipments for different line items in the same consignment', async () => {
      const multiShipmentOrder = buildShippedOrder({
        consignments: {
          shipping: {
            edges: [
              {
                cursor: 'sc1',
                node: {
                  entityId: 1001,
                  shippingAddress: {
                    firstName: 'Jane',
                    lastName: 'Doe',
                    company: 'Acme Corp',
                    address1: '123 Main St',
                    address2: null,
                    city: 'Austin',
                    stateOrProvince: 'TX',
                    postalCode: '73301',
                    country: 'United States',
                    countryCode: 'US',
                    phone: null,
                    email: null,
                  },
                  shippingCost: buildSfGqlMoneyWith({ value: 20 }),
                  lineItems: {
                    edges: [
                      {
                        node: {
                          entityId: 2001,
                          productEntityId: 3001,
                          variantEntityId: 4001,
                          sku: 'W-A',
                          brand: null,
                          name: 'Widget Alpha',
                          quantity: 3,
                          productOptions: [],
                          subTotalListPrice: buildSfGqlMoneyWith({ value: 75 }),
                          subTotalSalePrice: buildSfGqlMoneyWith({ value: 75 }),
                          image: null,
                          baseCatalogProduct: null,
                          parentLineItemEntityId: null,
                          addedByAttributeId: null,
                        },
                      },
                      {
                        node: {
                          entityId: 2002,
                          productEntityId: 3002,
                          variantEntityId: 4002,
                          sku: 'W-B',
                          brand: null,
                          name: 'Widget Beta',
                          quantity: 4,
                          productOptions: [],
                          subTotalListPrice: buildSfGqlMoneyWith({ value: 100 }),
                          subTotalSalePrice: buildSfGqlMoneyWith({ value: 100 }),
                          image: null,
                          baseCatalogProduct: null,
                          parentLineItemEntityId: null,
                          addedByAttributeId: null,
                        },
                      },
                    ],
                  },
                  shipments: {
                    edges: [
                      {
                        node: {
                          entityId: 5001,
                          shippedAt: { utc: '2026-05-10T10:00:00Z' },
                          shippingMethodName: 'Standard Shipping',
                          shippingProviderName: 'FedEx',
                          tracking: {
                            number: 'MULTI-TRACK-001',
                            url: 'https://fedex.com/track/MULTI-TRACK-001',
                          },
                          items: [{ lineItemId: 2001, quantity: 3 }],
                        },
                      },
                      {
                        node: {
                          entityId: 5002,
                          shippedAt: { utc: '2026-05-12T14:00:00Z' },
                          shippingMethodName: 'Express Shipping',
                          shippingProviderName: 'UPS',
                          tracking: {
                            number: 'MULTI-TRACK-002',
                            url: 'https://ups.com/track/MULTI-TRACK-002',
                          },
                          items: [{ lineItemId: 2002, quantity: 2 }],
                        },
                      },
                    ],
                  },
                },
              },
            ],
          },
          downloads: null,
        },
      });

      setupServerWithOrder(multiShipmentOrder);
      await renderAndWait();

      expect(await screen.findByText('MULTI-TRACK-001')).toBeVisible();
      expect(screen.getByText('MULTI-TRACK-002')).toBeVisible();
      expect(screen.getByText('Widget Alpha')).toBeVisible();
      // Widget Beta appears in both shipped and not-shipped sections (2 of 4 shipped)
      expect(screen.getAllByText('Widget Beta')).toHaveLength(2);
      expect(screen.getByText('Not shipped yet')).toBeVisible();
    });
  });

  describe('B2B-4826: payment details', () => {
    it('renders payment details for a paid-in-full order', async () => {
      const paidOrder = buildUnifiedOrderWith({
        entityId: 6696,
        reference: null,
        orderedAt: { utc: '2026-05-01T12:00:00Z' },
        consignments: {
          shipping: {
            edges: [
              {
                cursor: 'sc1',
                node: {
                  entityId: 1001,
                  shippingAddress: {
                    firstName: 'Jane',
                    lastName: 'Doe',
                    company: '',
                    address1: '123 Main St',
                    address2: null,
                    city: 'Austin',
                    stateOrProvince: 'TX',
                    postalCode: '73301',
                    country: 'United States',
                    countryCode: 'US',
                    phone: null,
                    email: null,
                  },
                  shippingCost: buildSfGqlMoneyWith({ value: 0 }),
                  lineItems: {
                    edges: [
                      {
                        node: {
                          entityId: 2001,
                          productEntityId: 3001,
                          variantEntityId: null,
                          sku: 'SKU1',
                          brand: null,
                          name: 'Test Product',
                          quantity: 1,
                          productOptions: [],
                          subTotalListPrice: buildSfGqlMoneyWith({ value: 100 }),
                          subTotalSalePrice: buildSfGqlMoneyWith({ value: 100 }),
                          image: null,
                          baseCatalogProduct: null,
                          parentLineItemEntityId: null,
                          addedByAttributeId: null,
                        },
                      },
                    ],
                  },
                  shipments: { edges: [] },
                },
              },
            ],
          },
          downloads: null,
        },
        payments: { edges: [{ node: { paymentMethodName: 'Visa ending in 1234' } }] },
      });

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order: paidOrder } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(screen.getByRole('heading', { name: 'Payment' })).toBeVisible();
      expect(screen.getByText(/Paid in full/)).toBeVisible();
      expect(screen.getByText(/Visa ending in 1234/)).toBeVisible();
    });

    it('renders the payment method from the payments connection', async () => {
      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(
            buildOrderDetailResponseWith({
              data: {
                site: {
                  order: buildUnifiedOrderWith({
                    payments: { edges: [{ node: { paymentMethodName: 'Purchase Order' } }] },
                  }),
                },
              },
            }),
          ),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      await renderOrderDetails();

      expect(await screen.findByText(/Purchase Order/)).toBeInTheDocument();
    });

    it('renders payment details for a Purchase Order', async () => {
      const poOrder = buildUnifiedOrderWith({
        entityId: 6696,
        poNumber: 'PO-2026-001',
        orderedAt: { utc: '2026-05-01T12:00:00Z' },
        consignments: {
          shipping: {
            edges: [
              {
                cursor: 'sc1',
                node: {
                  entityId: 1001,
                  shippingAddress: {
                    firstName: 'Jane',
                    lastName: 'Doe',
                    company: '',
                    address1: '123 Main St',
                    address2: null,
                    city: 'Austin',
                    stateOrProvince: 'TX',
                    postalCode: '73301',
                    country: 'United States',
                    countryCode: 'US',
                    phone: null,
                    email: null,
                  },
                  shippingCost: buildSfGqlMoneyWith({ value: 0 }),
                  lineItems: {
                    edges: [
                      {
                        node: {
                          entityId: 2001,
                          productEntityId: 3001,
                          variantEntityId: null,
                          sku: 'SKU1',
                          brand: null,
                          name: 'Test Product',
                          quantity: 1,
                          productOptions: [],
                          subTotalListPrice: buildSfGqlMoneyWith({ value: 100 }),
                          subTotalSalePrice: buildSfGqlMoneyWith({ value: 100 }),
                          image: null,
                          baseCatalogProduct: null,
                          parentLineItemEntityId: null,
                          addedByAttributeId: null,
                        },
                      },
                    ],
                  },
                  shipments: { edges: [] },
                },
              },
            ],
          },
          downloads: null,
        },
        payments: { edges: [{ node: { paymentMethodName: 'Purchase Order' } }] },
      });

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order: poOrder } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(screen.getByRole('heading', { name: 'Payment' })).toBeVisible();
      expect(screen.getByText(/PO Submitted/)).toBeVisible();
    });

    it('labels an order awaiting payment with no PO as awaiting payment', async () => {
      const awaitingPaymentOrder = buildUnifiedOrderWith({
        entityId: 6696,
        reference: null,
        orderedAt: { utc: '2026-05-01T12:00:00Z' },
        status: { value: 'AWAITING_PAYMENT', label: 'Awaiting Payment' },
        payments: { edges: [{ node: { paymentMethodName: 'Cash on delivery' } }] },
      });

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(
            buildOrderDetailResponseWith({ data: { site: { order: awaitingPaymentOrder } } }),
          ),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      const paymentBox = screen.getByRole('heading', { name: 'Payment' }).parentElement!;
      expect(within(paymentBox).getByText('Awaiting Payment')).toBeVisible();
      expect(within(paymentBox).queryByText(/Paid in full/)).not.toBeInTheDocument();
      expect(within(paymentBox).queryByText(/PO Submitted/)).not.toBeInTheDocument();
    });
  });

  describe('when there are order history events', () => {
    it('renders the order history section', async () => {
      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(
            buildOrderDetailResponseWith({
              data: {
                site: {
                  order: buildUnifiedOrderWith({
                    history: [
                      {
                        id: '1',
                        eventType: OrderHistoryEventType.ORDER_CREATED,
                        statusLabel: 'Pending',
                        source: null,
                        createdAt: '2025-05-01T03:44:00.000Z',
                      },
                      {
                        id: '2',
                        eventType: OrderHistoryEventType.ORDER_UPDATED,
                        statusLabel: 'Shipped',
                        source: null,
                        createdAt: '2025-05-04T07:22:00.000Z',
                      },
                    ],
                  }),
                },
              },
            }),
          ),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(
            buildCustomerOrderStatusesWith({
              data: {
                bcOrderStatuses: [
                  buildOrderStatusWith({ systemLabel: 'Pending', customLabel: 'Pending' }),
                  buildOrderStatusWith({ systemLabel: 'Shipped', customLabel: 'Shipped' }),
                ],
              },
            }),
          ),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(screen.getByRole('heading', { name: 'History' })).toBeVisible();

      const table = screen.getByRole('table');
      expect(within(table).getByRole('columnheader', { name: 'Date' })).toBeVisible();
      expect(within(table).getByRole('columnheader', { name: 'Status' })).toBeVisible();

      const pendingRow = within(within(table).getByRole('row', { name: /Pending/ }));
      expect(pendingRow.getByRole('cell', { name: 'Pending' })).toBeVisible();
      expect(pendingRow.getByRole('cell', { name: 'May 1 2025 @ 3:44 AM' })).toBeVisible();

      const shippedRow = within(within(table).getByRole('row', { name: /Shipped/ }));
      expect(shippedRow.getByRole('cell', { name: 'Shipped' })).toBeVisible();
      expect(shippedRow.getByRole('cell', { name: 'May 4 2025 @ 7:22 AM' })).toBeVisible();
    });
  });

  describe('B2B-4826: digital products', () => {
    function buildOrderWithDigitalProducts(
      digitalItems: Array<{
        entityId: number;
        productEntityId: number;
        name: string;
        quantity: number;
        productOptions: Array<{ name: string; value: string }>;
        subTotalListPrice: Money;
        subTotalSalePrice: Money;
        parentLineItemEntityId?: number | null;
        addedByAttributeId?: string | null;
      }>,
      physicalConsignment?: Order['consignments'],
    ) {
      const downloads = [
        {
          recipientEmail: 'buyer@example.com',
          lineItems: {
            edges: digitalItems.map((item) => ({
              node: { parentLineItemEntityId: null, addedByAttributeId: null, ...item },
            })),
          },
        },
      ];

      const shipping = physicalConsignment?.shipping ?? { edges: [] };

      return buildUnifiedOrderWith({
        entityId: 6696,
        consignments: {
          shipping,
          downloads,
        },
      });
    }

    const euro = buildCurrencyWith({
      country_iso2: 'DE',
      default_for_country_codes: ['EUR'],
      currency_code: 'EUR',
      currency_exchange_rate: '0.85',
      name: 'Euro',
      token: '€',
      decimal_token: ',',
      thousands_token: '.',
    });

    const euroPreloadedState = {
      ...preloadedState,
      storeConfigs: {
        currencies: {
          currencies: [euro],
          channelCurrencies: {
            channel_id: 1,
            enabled_currencies: ['EUR'],
            default_currency: 'EUR',
          },
          enteredInclusiveTax: false,
        },
      },
    };

    it('renders a digital products section', async () => {
      const digitalOrder = buildOrderWithDigitalProducts([
        {
          entityId: 5001,
          productEntityId: 3001,
          name: 'Scare Floor Operations Manual (eBook)',
          quantity: 112,
          productOptions: [{ name: 'Format', value: 'ePub' }],
          subTotalListPrice: buildSfGqlMoneyWith({ value: 2502.08 }),
          subTotalSalePrice: buildSfGqlMoneyWith({ value: 2502.08 }),
        },
      ]);

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(
            buildOrderDetailResponseWith({ data: { site: { order: digitalOrder } } }),
          ),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState: euroPreloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(await screen.findByText('Digital products')).toBeVisible();
      expect(screen.getByText('Scare Floor Operations Manual (eBook)')).toBeVisible();
      expect(screen.getByText('112')).toBeVisible();
      expect(screen.getByText('Format: ePub')).toBeVisible();
    });

    it('selects downloads as a plain list with its bundling fields and renders its digital products', async () => {
      let capturedQuery = '';
      server.use(
        graphql.query('GetOrderDetail', ({ query }) => {
          capturedQuery = query;
          return HttpResponse.json(
            buildOrderDetailResponseWith({
              data: {
                site: {
                  order: buildUnifiedOrderWith({
                    entityId: 6696,
                    consignments: {
                      shipping: { edges: [] },
                      downloads: [
                        {
                          recipientEmail: 'buyer@example.com',
                          lineItems: {
                            edges: [
                              {
                                node: {
                                  entityId: 5001,
                                  productEntityId: 3001,
                                  name: 'Ebook',
                                  quantity: 1,
                                  productOptions: [],
                                  subTotalListPrice: buildSfGqlMoneyWith({ value: 10 }),
                                  subTotalSalePrice: buildSfGqlMoneyWith({ value: 10 }),
                                  parentLineItemEntityId: null,
                                  addedByAttributeId: null,
                                },
                              },
                            ],
                          },
                        },
                      ],
                    },
                  }),
                },
              },
            }),
          );
        }),
      );

      await renderOrderDetails();

      expect(await screen.findByText('Ebook')).toBeInTheDocument();
      expect(capturedQuery).not.toMatch(/downloads\s*\{\s*edges/);
      expect(capturedQuery).toMatch(
        /downloads\s*\{[\s\S]*parentLineItemEntityId[\s\S]*addedByAttributeId/,
      );
    });

    it('still lists a digital product bundled under another line in the digital products section', async () => {
      const digitalOrder = buildOrderWithDigitalProducts([
        {
          entityId: 5000,
          productEntityId: 3000,
          name: 'Digital Kit',
          quantity: 1,
          productOptions: [],
          subTotalListPrice: buildSfGqlMoneyWith({ value: 10 }),
          subTotalSalePrice: buildSfGqlMoneyWith({ value: 10 }),
        },
        {
          entityId: 5001,
          productEntityId: 3001,
          name: 'Bundled Ebook',
          quantity: 1,
          productOptions: [],
          subTotalListPrice: buildSfGqlMoneyWith({ value: 0 }),
          subTotalSalePrice: buildSfGqlMoneyWith({ value: 0 }),
          parentLineItemEntityId: 5000,
          addedByAttributeId: 'attribute-1',
        },
      ]);

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(
            buildOrderDetailResponseWith({ data: { site: { order: digitalOrder } } }),
          ),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(await screen.findByText('Digital products')).toBeVisible();
      expect(screen.getByText('Digital Kit')).toBeVisible();
      expect(screen.getByText('Bundled Ebook')).toBeVisible();
    });

    it('displays the view files link for digital products in an order', async () => {
      const digitalOrder = buildOrderWithDigitalProducts([
        {
          entityId: 5001,
          productEntityId: 1234,
          name: 'Digital Product',
          quantity: 1,
          productOptions: [],
          subTotalListPrice: buildSfGqlMoneyWith({ value: 10 }),
          subTotalSalePrice: buildSfGqlMoneyWith({ value: 10 }),
        },
      ]);

      const digitalDownloadElements = buildDigitalProductNodeWith({
        data: {
          site: {
            order: {
              consignments: {
                downloads: [
                  {
                    lineItems: {
                      edges: [
                        {
                          node: {
                            name: '',
                            downloadPageUrl: '',
                            downloadFileUrls: ['cat.com', 'meow.com'],
                            productEntityId: 1234,
                          },
                        },
                      ],
                    },
                  },
                ],
              },
            },
          },
        },
      });

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(
            buildOrderDetailResponseWith({ data: { site: { order: digitalOrder } } }),
          ),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetDigitalDownloadLinks', () => HttpResponse.json(digitalDownloadElements)),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(await screen.findByText('Digital products')).toBeVisible();
      expect(await screen.findByText('View files')).toBeVisible();
      await userEvent.click(await screen.findByText('View files'));

      expect(screen.getByText('Files to download')).toBeVisible();

      await waitFor(() => {
        expect(screen.getAllByRole('button', { name: 'Download' })).toHaveLength(2);
      });
    });

    it('does not render the view files link for physical products and digital products with no file in an order', async () => {
      const physicalConsignment: Order['consignments'] = {
        shipping: {
          edges: [
            {
              cursor: 'sc1',
              node: {
                entityId: 1001,
                shippingAddress: {
                  firstName: 'Jane',
                  lastName: 'Doe',
                  company: '',
                  address1: '123 Main St',
                  address2: null,
                  city: 'Austin',
                  stateOrProvince: 'TX',
                  postalCode: '73301',
                  country: 'United States',
                  countryCode: 'US',
                  phone: null,
                  email: null,
                },
                shippingCost: buildSfGqlMoneyWith({ value: 0 }),
                lineItems: {
                  edges: [
                    {
                      node: {
                        entityId: 2001,
                        productEntityId: 3001,
                        variantEntityId: 4001,
                        sku: 'PHONE-1',
                        brand: null,
                        name: 'Phone',
                        quantity: 2,
                        productOptions: [],
                        subTotalListPrice: buildSfGqlMoneyWith({ value: 200 }),
                        subTotalSalePrice: buildSfGqlMoneyWith({ value: 200 }),
                        image: null,
                        baseCatalogProduct: null,
                        parentLineItemEntityId: null,
                        addedByAttributeId: null,
                      },
                    },
                  ],
                },
                shipments: { edges: [] },
              },
            },
          ],
        },
        downloads: [
          {
            recipientEmail: 'buyer@example.com',
            lineItems: {
              edges: [
                {
                  node: {
                    entityId: 5001,
                    productEntityId: 3002,
                    name: 'How to meow',
                    quantity: 1,
                    productOptions: [],
                    subTotalListPrice: buildSfGqlMoneyWith({ value: 10 }),
                    subTotalSalePrice: buildSfGqlMoneyWith({ value: 10 }),
                    parentLineItemEntityId: null,
                    addedByAttributeId: null,
                  },
                },
              ],
            },
          },
        ],
      };

      const orderWithBoth = buildUnifiedOrderWith({
        entityId: 6696,
        consignments: physicalConsignment,
      });

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(
            buildOrderDetailResponseWith({ data: { site: { order: orderWithBoth } } }),
          ),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(await screen.findByText('Phone')).toBeVisible();
      expect(await screen.findByText('How to meow')).toBeVisible();
      expect(screen.queryByText('View files')).not.toBeInTheDocument();
    });
  });

  describe('reorder — frontend validation', () => {
    function buildUnifiedOrderWithProducts(
      products: Array<{
        entityId: number;
        productEntityId: number;
        variantEntityId: number | null;
        name: string;
        quantity: number;
        productOptions: UnifiedProductOption[];
      }>,
    ) {
      return buildUnifiedOrderWith({
        entityId: 6696,
        consignments: {
          shipping: {
            edges: [
              {
                cursor: 'sc1',
                node: {
                  entityId: 1001,
                  shippingAddress: {
                    firstName: 'Jane',
                    lastName: 'Doe',
                    company: '',
                    address1: '123 Main St',
                    address2: null,
                    city: 'Austin',
                    stateOrProvince: 'TX',
                    postalCode: '73301',
                    country: 'United States',
                    countryCode: 'US',
                    phone: null,
                    email: null,
                  },
                  shippingCost: buildSfGqlMoneyWith({ value: 0 }),
                  lineItems: {
                    edges: products.map((p) => ({
                      node: {
                        entityId: p.entityId,
                        productEntityId: p.productEntityId,
                        variantEntityId: p.variantEntityId,
                        sku: `SKU-${p.productEntityId}`,
                        brand: null,
                        name: p.name,
                        quantity: p.quantity,
                        productOptions: p.productOptions,
                        subTotalListPrice: buildSfGqlMoneyWith({ value: p.quantity * 10 }),
                        subTotalSalePrice: buildSfGqlMoneyWith({ value: p.quantity * 10 }),
                        image: null,
                        baseCatalogProduct: null,
                        parentLineItemEntityId: null,
                        addedByAttributeId: null,
                      },
                    })),
                  },
                  shipments: { edges: [] },
                },
              },
            ],
          },
          downloads: null,
        },
      });
    }

    it('can re-order a single product', async () => {
      const screamProduct = {
        entityId: 2001,
        productEntityId: 3001,
        variantEntityId: 4001,
        name: 'Scream Canister',
        quantity: 2,
        productOptions: [] as Array<{ name: string; value: string }>,
      };
      const laughProduct = {
        entityId: 2002,
        productEntityId: 3002,
        variantEntityId: 4002,
        name: 'Laugh Canister',
        quantity: 1,
        productOptions: [{ name: 'Color', value: 'bar' }],
      };

      const order = buildUnifiedOrderWithProducts([screamProduct, laughProduct]);
      const createCartSimple = vi.fn();

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
        graphql.mutation('createCartSimple', ({ variables }) =>
          HttpResponse.json(createCartSimple(variables)),
        ),
      );

      createCartSimple.mockReturnValue({
        data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } },
      });

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const dialog = await screen.findByRole('dialog', { name: 'Re-Order' });

      expect(within(dialog).getByText('Select products and quantity for reorder')).toBeVisible();

      const productGroup = within(dialog).getByRole('group', { name: 'Laugh Canister' });

      await userEvent.click(within(productGroup).getByRole('checkbox'));

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('Products are added to cart')).toBeVisible();
      });

      expect(createCartSimple).toHaveBeenCalledWith(
        expect.objectContaining({
          createCartInput: expect.objectContaining({
            lineItems: expect.arrayContaining([
              expect.objectContaining({
                quantity: 1,
                productEntityId: 3002,
                variantEntityId: 4002,
              }),
            ]),
          }),
        }),
      );

      expect(window.b2b.callbacks.dispatchEvent).toHaveBeenCalledWith('on-cart-created', {
        cartId: 'foo-bar',
      });
    });

    it('re-orders a product with the option value id rather than its label', async () => {
      const kit = {
        entityId: 2001,
        productEntityId: 3001,
        variantEntityId: 4001,
        name: 'Multi Kit',
        quantity: 1,
        productOptions: [
          {
            name: 'Slot One',
            value: 'Mining Pick',
            productAttributeEntityId: 501,
            productAttributeValueEntityId: 601,
          },
          {
            name: 'Slot Two',
            value: 'Mining Axe',
            productAttributeEntityId: 502,
            productAttributeValueEntityId: 602,
          },
        ],
      };

      const order = buildUnifiedOrderWithProducts([kit]);
      const createCartSimple = vi.fn().mockReturnValue({
        data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } },
      });

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
        graphql.mutation('createCartSimple', ({ variables }) =>
          HttpResponse.json(createCartSimple(variables)),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const dialog = await screen.findByRole('dialog', { name: 'Re-Order' });

      await userEvent.click(
        within(within(dialog).getByRole('group', { name: 'Multi Kit' })).getByRole('checkbox'),
      );

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('Products are added to cart')).toBeVisible();
      });

      expect(createCartSimple).toHaveBeenCalledWith({
        createCartInput: {
          lineItems: [
            {
              quantity: 1,
              productEntityId: 3001,
              variantEntityId: 4001,
              selectedOptions: {
                multipleChoices: [
                  { optionEntityId: 501, optionValueEntityId: 601 },
                  { optionEntityId: 502, optionValueEntityId: 602 },
                ],
                textFields: [],
              },
            },
          ],
        },
      });
    });

    it('re-orders a product whose option has no value id with the option text', async () => {
      const engraved = {
        entityId: 2001,
        productEntityId: 3001,
        variantEntityId: 4001,
        name: 'Engraved Mug',
        quantity: 1,
        productOptions: [
          {
            name: 'Engraving',
            value: 'Hello',
            productAttributeEntityId: 503,
          },
        ],
      };

      const order = buildUnifiedOrderWithProducts([engraved]);
      const createCartSimple = vi.fn().mockReturnValue({
        data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } },
      });

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
        graphql.mutation('createCartSimple', ({ variables }) =>
          HttpResponse.json(createCartSimple(variables)),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const dialog = await screen.findByRole('dialog', { name: 'Re-Order' });

      await userEvent.click(
        within(within(dialog).getByRole('group', { name: 'Engraved Mug' })).getByRole('checkbox'),
      );

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('Products are added to cart')).toBeVisible();
      });

      expect(createCartSimple).toHaveBeenCalledWith({
        createCartInput: {
          lineItems: [
            {
              quantity: 1,
              productEntityId: 3001,
              variantEntityId: 4001,
              selectedOptions: {
                multipleChoices: [],
                textFields: [{ optionEntityId: 503, text: 'Hello' }],
              },
            },
          ],
        },
      });
    });

    it('can adjust the quantity of a product', async () => {
      const screamProduct = {
        entityId: 2001,
        productEntityId: 3001,
        variantEntityId: 4001,
        name: 'Scream Canister',
        quantity: 1,
        productOptions: [] as Array<{ name: string; value: string }>,
      };

      const order = buildUnifiedOrderWithProducts([screamProduct]);
      const createCartSimple = vi.fn();

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
        graphql.mutation('createCartSimple', ({ variables }) =>
          HttpResponse.json(createCartSimple(variables)),
        ),
      );

      createCartSimple.mockReturnValue({
        data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } },
      });

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const dialog = await screen.findByRole('dialog', { name: 'Re-Order' });

      expect(within(dialog).getByText('Select products and quantity for reorder')).toBeVisible();

      const productGroup = within(dialog).getByRole('group', { name: 'Scream Canister' });

      await userEvent.click(within(productGroup).getByRole('checkbox'));

      await userEvent.type(within(productGroup).getByRole('spinbutton'), '2', {
        initialSelectionStart: 0,
        initialSelectionEnd: 1,
      });

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('Products are added to cart')).toBeVisible();
      });

      expect(createCartSimple).toHaveBeenCalledWith(
        expect.objectContaining({
          createCartInput: expect.objectContaining({
            lineItems: expect.arrayContaining([
              expect.objectContaining({
                quantity: 2,
                productEntityId: 3001,
                variantEntityId: 4001,
              }),
            ]),
          }),
        }),
      );

      expect(window.b2b.callbacks.dispatchEvent).toHaveBeenCalledWith('on-cart-created', {
        cartId: 'foo-bar',
      });
    });

    it('can re-order all products in one go', async () => {
      const screamProduct = {
        entityId: 2001,
        productEntityId: 3001,
        variantEntityId: 4001,
        name: 'Scream Canister',
        quantity: 2,
        productOptions: [] as Array<{ name: string; value: string }>,
      };
      const laughProduct = {
        entityId: 2002,
        productEntityId: 3002,
        variantEntityId: 4002,
        name: 'Laugh Canister',
        quantity: 1,
        productOptions: [] as Array<{ name: string; value: string }>,
      };

      const order = buildUnifiedOrderWithProducts([screamProduct, laughProduct]);
      const createCartSimple = vi.fn();

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
        graphql.mutation('createCartSimple', ({ variables }) =>
          HttpResponse.json(createCartSimple(variables)),
        ),
      );

      createCartSimple.mockReturnValue({
        data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } },
      });

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const checkboxes = await screen.findAllByRole('checkbox');

      await userEvent.click(checkboxes[0]); // Select all checkbox

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('Products are added to cart')).toBeVisible();
      });

      expect(createCartSimple).toHaveBeenCalledWith(
        expect.objectContaining({
          createCartInput: expect.objectContaining({
            lineItems: expect.arrayContaining([
              expect.objectContaining({
                quantity: 2,
                productEntityId: 3001,
                variantEntityId: 4001,
              }),
              expect.objectContaining({
                quantity: 1,
                productEntityId: 3002,
                variantEntityId: 4002,
              }),
            ]),
          }),
        }),
      );

      expect(window.b2b.callbacks.dispatchEvent).toHaveBeenCalledWith('on-cart-created', {
        cartId: 'foo-bar',
      });
    });

    it('can independently select products that share variant_id 0', async () => {
      const simpleProductA = {
        entityId: 2001,
        productEntityId: 3001,
        variantEntityId: null,
        name: 'Gift Card $50',
        quantity: 1,
        productOptions: [] as Array<{ name: string; value: string }>,
      };
      const simpleProductB = {
        entityId: 2002,
        productEntityId: 3002,
        variantEntityId: null,
        name: 'Gift Card $100',
        quantity: 1,
        productOptions: [] as Array<{ name: string; value: string }>,
      };

      const order = buildUnifiedOrderWithProducts([simpleProductA, simpleProductB]);

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const dialog = await screen.findByRole('dialog', { name: 'Re-Order' });

      const giftCard50 = within(dialog).getByRole('group', { name: 'Gift Card $50' });
      const giftCard100 = within(dialog).getByRole('group', { name: 'Gift Card $100' });

      await userEvent.click(within(giftCard50).getByRole('checkbox'));

      expect(within(giftCard50).getByRole('checkbox')).toBeChecked();
      expect(within(giftCard100).getByRole('checkbox')).not.toBeChecked();
    });

    it('shows a warning if no product is selected', async () => {
      const screamProduct = {
        entityId: 2001,
        productEntityId: 3001,
        variantEntityId: 4001,
        name: 'Scream Canister',
        quantity: 2,
        productOptions: [] as Array<{ name: string; value: string }>,
      };
      const laughProduct = {
        entityId: 2002,
        productEntityId: 3002,
        variantEntityId: 4002,
        name: 'Laugh Canister',
        quantity: 1,
        productOptions: [] as Array<{ name: string; value: string }>,
      };

      const order = buildUnifiedOrderWithProducts([screamProduct, laughProduct]);

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('Please select at least one item')).toBeVisible();
      });
    });
  });

  describe('B2B-4826: reorder — backend validation', () => {
    const backorderPreloadedState = {
      company: buildCompanyStateWith({
        customer: { role: CustomerRole.B2C },
      }),
      global: buildGlobalStateWith({
        backorderEnabled: true,
        featureFlags: {
          'B2B-4613.buyer_portal_unified_sf_gql_orders': true,
        },
      }),
      storeInfo: buildStoreInfoStateWith({ timeFormat: { display: 'j F Y' } }),
    };

    function buildUnifiedOrderWithProducts(
      products: Array<{
        entityId: number;
        productEntityId: number;
        variantEntityId: number | null;
        name: string;
        quantity: number;
        productOptions: UnifiedProductOption[];
      }>,
    ) {
      return buildUnifiedOrderWith({
        entityId: 6696,
        consignments: {
          shipping: {
            edges: [
              {
                cursor: 'sc1',
                node: {
                  entityId: 1001,
                  shippingAddress: {
                    firstName: 'Jane',
                    lastName: 'Doe',
                    company: '',
                    address1: '123 Main St',
                    address2: null,
                    city: 'Austin',
                    stateOrProvince: 'TX',
                    postalCode: '73301',
                    country: 'United States',
                    countryCode: 'US',
                    phone: null,
                    email: null,
                  },
                  shippingCost: buildSfGqlMoneyWith({ value: 0 }),
                  lineItems: {
                    edges: products.map((p) => ({
                      node: {
                        entityId: p.entityId,
                        productEntityId: p.productEntityId,
                        variantEntityId: p.variantEntityId,
                        sku: `SKU-${p.productEntityId}`,
                        brand: null,
                        name: p.name,
                        quantity: p.quantity,
                        productOptions: p.productOptions,
                        subTotalListPrice: buildSfGqlMoneyWith({ value: p.quantity * 10 }),
                        subTotalSalePrice: buildSfGqlMoneyWith({ value: p.quantity * 10 }),
                        image: null,
                        baseCatalogProduct: null,
                        parentLineItemEntityId: null,
                        addedByAttributeId: null,
                      },
                    })),
                  },
                  shipments: { edges: [] },
                },
              },
            ],
          },
          downloads: null,
        },
      });
    }

    it('validates a product with the option value id rather than its label', async () => {
      const kit = {
        entityId: 2001,
        productEntityId: 123,
        variantEntityId: 456,
        name: 'Multi Kit',
        quantity: 1,
        productOptions: [
          {
            name: 'Slot One',
            value: 'Mining Pick',
            productAttributeEntityId: 501,
            productAttributeValueEntityId: 601,
          },
        ],
      };

      const order = buildUnifiedOrderWithProducts([kit]);
      const validateProduct = vi.fn().mockReturnValue({
        data: { validateProduct: { responseType: 'SUCCESS', message: '' } },
      });

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
        graphql.mutation('createCartSimple', () =>
          HttpResponse.json({ data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } } }),
        ),
        graphql.query('ValidateProduct', ({ variables }) =>
          HttpResponse.json(validateProduct(variables)),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState: backorderPreloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const dialog = await screen.findByRole('dialog', { name: 'Re-Order' });

      await userEvent.click(
        within(within(dialog).getByRole('group', { name: 'Multi Kit' })).getByRole('checkbox'),
      );

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(validateProduct).toHaveBeenCalledWith({
          productId: 123,
          variantId: 456,
          quantity: 1,
          productOptions: [{ optionId: 501, optionValue: '601' }],
          target: 'CART',
        });
      });
    });

    it('can re-order a single product', async () => {
      const screamProduct = {
        entityId: 2001,
        productEntityId: 3001,
        variantEntityId: 4001,
        name: 'Scream Canister',
        quantity: 2,
        productOptions: [] as Array<{ name: string; value: string }>,
      };
      const laughProduct = {
        entityId: 2002,
        productEntityId: 123,
        variantEntityId: 456,
        name: 'Laugh Canister',
        quantity: 1,
        productOptions: [{ name: 'Color', value: 'bar' }],
      };

      const order = buildUnifiedOrderWithProducts([screamProduct, laughProduct]);
      const createCartSimple = vi.fn();

      const validateProducts = when(vi.fn())
        .calledWith({
          productId: 123,
          variantId: 456,
          quantity: 1,
          productOptions: [{ optionId: 0, optionValue: 'bar' }],
          target: 'CART',
        })
        .thenReturn({
          data: {
            validateProduct: {
              responseType: 'SUCCESS',
              message: '',
            },
          },
        });

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
        graphql.mutation('createCartSimple', ({ variables }) =>
          HttpResponse.json(createCartSimple(variables)),
        ),
        graphql.query('ValidateProduct', ({ variables }) =>
          HttpResponse.json(validateProducts(variables)),
        ),
      );

      when(createCartSimple)
        .calledWith({
          createCartInput: {
            lineItems: [
              {
                quantity: 1,
                productEntityId: 123,
                variantEntityId: 456,
                selectedOptions: {
                  multipleChoices: [],
                  textFields: [{ optionEntityId: 0, text: 'bar' }],
                },
              },
            ],
          },
        })
        .thenReturn({ data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } } });

      renderWithProviders(<OrderDetails />, {
        preloadedState: backorderPreloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const dialog = await screen.findByRole('dialog', { name: 'Re-Order' });

      expect(within(dialog).getByText('Select products and quantity for reorder')).toBeVisible();

      const productGroup = within(dialog).getByRole('group', { name: 'Laugh Canister' });

      await userEvent.click(within(productGroup).getByRole('checkbox'));

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('Products are added to cart')).toBeVisible();
      });

      expect(window.b2b.callbacks.dispatchEvent).toHaveBeenCalledWith('on-cart-created', {
        cartId: 'foo-bar',
      });
    });

    it('displays an error message when all products fail validation', async () => {
      const laughProduct = {
        entityId: 2001,
        productEntityId: 123,
        variantEntityId: 456,
        name: 'Laugh Canister',
        quantity: 1,
        productOptions: [] as Array<{ name: string; value: string }>,
      };

      const order = buildUnifiedOrderWithProducts([laughProduct]);

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('ValidateProduct', () =>
          HttpResponse.json({
            data: {
              validateProduct: {
                errorCode: 'OOS',
                responseType: 'ERROR',
                message: 'A message from the backend',
                product: { availableToSell: 5 },
              },
            },
          }),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState: backorderPreloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const dialog = await screen.findByRole('dialog', { name: 'Re-Order' });

      await userEvent.click(within(dialog).getAllByRole('checkbox')[0]); // Select all checkbox

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(
          screen.getByText('Some items were not added to the cart. Please adjust quantities.'),
        ).toBeVisible();
      });

      expect(within(dialog).getByText('Only 5 available')).toBeVisible();

      expect(window.b2b.callbacks.dispatchEvent).not.toHaveBeenCalled();
    });

    it('displays an error when a network error occurs', async () => {
      const laughProduct = {
        entityId: 2001,
        productEntityId: 123,
        variantEntityId: 456,
        name: 'Laugh Canister',
        quantity: 1,
        productOptions: [] as Array<{ name: string; value: string }>,
      };

      const order = buildUnifiedOrderWithProducts([laughProduct]);

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('ValidateProduct', () => HttpResponse.error()),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState: backorderPreloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const dialog = await screen.findByRole('dialog', { name: 'Re-Order' });

      await userEvent.click(within(dialog).getAllByRole('checkbox')[0]); // Select all checkbox

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(
          screen.getByText(
            'There was an issue with adding products to the cart. Please check the errors below.',
          ),
        ).toBeVisible();
      });

      expect(within(dialog).getByText('Add failed, try again.')).toBeVisible();
    });

    it('can adjust the quantity of a product', async () => {
      const screamProduct = {
        entityId: 2001,
        productEntityId: 123,
        variantEntityId: 456,
        name: 'Scream Canister',
        quantity: 1,
        productOptions: [] as Array<{ name: string; value: string }>,
      };

      const order = buildUnifiedOrderWithProducts([screamProduct]);
      const createCartSimple = vi.fn();

      const validateProducts = when(vi.fn())
        .calledWith({
          productId: 123,
          variantId: 456,
          quantity: 2,
          productOptions: [],
          target: 'CART',
        })
        .thenReturn({
          data: {
            validateProduct: {
              responseType: 'SUCCESS',
              message: '',
            },
          },
        });

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
        graphql.mutation('createCartSimple', ({ variables }) =>
          HttpResponse.json(createCartSimple(variables)),
        ),
        graphql.query('ValidateProduct', ({ variables }) =>
          HttpResponse.json(validateProducts(variables)),
        ),
      );

      when(createCartSimple)
        .calledWith({
          createCartInput: {
            lineItems: [
              {
                quantity: 2,
                productEntityId: 123,
                variantEntityId: 456,
                selectedOptions: { multipleChoices: [], textFields: [] },
              },
            ],
          },
        })
        .thenReturn({ data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } } });

      renderWithProviders(<OrderDetails />, {
        preloadedState: backorderPreloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const dialog = await screen.findByRole('dialog', { name: 'Re-Order' });

      expect(within(dialog).getByText('Select products and quantity for reorder')).toBeVisible();

      const productGroup = within(dialog).getByRole('group', { name: 'Scream Canister' });

      await userEvent.click(within(productGroup).getByRole('checkbox'));

      await userEvent.type(within(productGroup).getByRole('spinbutton'), '2', {
        initialSelectionStart: 0,
        initialSelectionEnd: 1,
      });

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('Products are added to cart')).toBeVisible();
      });

      expect(window.b2b.callbacks.dispatchEvent).toHaveBeenCalledWith('on-cart-created', {
        cartId: 'foo-bar',
      });
    });

    it('can re-order all products in one go', async () => {
      const screamProduct = {
        entityId: 2001,
        productEntityId: 3001,
        variantEntityId: 4001,
        name: 'Scream Canister',
        quantity: 2,
        productOptions: [] as Array<{ name: string; value: string }>,
      };
      const laughProduct = {
        entityId: 2002,
        productEntityId: 3002,
        variantEntityId: 4002,
        name: 'Laugh Canister',
        quantity: 1,
        productOptions: [] as Array<{ name: string; value: string }>,
      };

      const order = buildUnifiedOrderWithProducts([screamProduct, laughProduct]);
      const createCartSimple = vi.fn();

      const validateProducts = when(vi.fn())
        .calledWith({
          productId: 3002,
          variantId: 4002,
          quantity: 1,
          productOptions: [],
          target: 'CART',
        })
        .thenReturn({ data: { validateProduct: { responseType: 'SUCCESS', message: '' } } });

      when(validateProducts)
        .calledWith({
          productId: 3001,
          variantId: 4001,
          quantity: 2,
          productOptions: [],
          target: 'CART',
        })
        .thenReturn({ data: { validateProduct: { responseType: 'SUCCESS', message: '' } } });

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
        graphql.mutation('createCartSimple', ({ variables }) =>
          HttpResponse.json(createCartSimple(variables)),
        ),
        graphql.query('ValidateProduct', ({ variables }) =>
          HttpResponse.json(validateProducts(variables)),
        ),
      );

      when(createCartSimple)
        .calledWith({
          createCartInput: {
            lineItems: [
              {
                quantity: 2,
                productEntityId: 3001,
                variantEntityId: 4001,
                selectedOptions: { multipleChoices: [], textFields: [] },
              },
              {
                quantity: 1,
                productEntityId: 3002,
                variantEntityId: 4002,
                selectedOptions: { multipleChoices: [], textFields: [] },
              },
            ],
          },
        })
        .thenReturn({ data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } } });

      renderWithProviders(<OrderDetails />, {
        preloadedState: backorderPreloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      await userEvent.click(screen.getAllByRole('checkbox')[0]); // Select all checkbox

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('Products are added to cart')).toBeVisible();
      });

      expect(window.b2b.callbacks.dispatchEvent).toHaveBeenCalledWith('on-cart-created', {
        cartId: 'foo-bar',
      });
    });

    it('handles partial cart updates', async () => {
      const productWithErrorDef = {
        entityId: 2001,
        productEntityId: 3001,
        variantEntityId: 4001,
        name: 'Product with Error',
        quantity: 2,
        productOptions: [] as Array<{ name: string; value: string }>,
      };
      const productWithWarningDef = {
        entityId: 2002,
        productEntityId: 3002,
        variantEntityId: 4002,
        name: 'Product with Warning',
        quantity: 2,
        productOptions: [] as Array<{ name: string; value: string }>,
      };
      const laughProductDef = {
        entityId: 2003,
        productEntityId: 3003,
        variantEntityId: 4003,
        name: 'Laugh Canister',
        quantity: 1,
        productOptions: [] as Array<{ name: string; value: string }>,
      };

      const order = buildUnifiedOrderWithProducts([
        productWithErrorDef,
        productWithWarningDef,
        laughProductDef,
      ]);

      const createCartSimple = vi.fn().mockReturnValue({
        data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } },
      });

      const validateProductHandler = vi
        .fn()
        .mockImplementation((variables: { productId: number }) => {
          if (variables.productId === 3001) {
            return {
              data: {
                validateProduct: {
                  responseType: 'ERROR',
                  message: 'An error message from the backend',
                  errorCode: 'VALIDATION_ERROR',
                  product: { availableToSell: 0 },
                },
              },
            };
          }
          if (variables.productId === 3002) {
            return {
              data: {
                validateProduct: {
                  responseType: 'WARNING',
                  message: 'A warning message from the backend',
                },
              },
            };
          }
          return { data: { validateProduct: { responseType: 'SUCCESS', message: '' } } };
        });

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
        graphql.mutation('createCartSimple', ({ variables }) =>
          HttpResponse.json(createCartSimple(variables)),
        ),
        graphql.query('ValidateProduct', ({ variables }) =>
          HttpResponse.json(validateProductHandler(variables)),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState: backorderPreloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const dialog = await screen.findByRole('dialog', { name: 'Re-Order' });

      const checkboxes = await within(dialog).findAllByRole('checkbox');

      await userEvent.click(checkboxes[0]); // Select all checkbox

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('1 Product was added to the cart.')).toBeVisible();
      });

      await waitFor(() => {
        expect(
          screen.getByText('Some items were not added to the cart. Please adjust quantities.'),
        ).toBeVisible();
      });

      expect(window.b2b.callbacks.dispatchEvent).toHaveBeenCalledWith('on-cart-created', {
        cartId: 'foo-bar',
      });

      expect(dialog).toBeVisible();

      const groupWithError = within(dialog).getByRole('group', { name: 'Product with Error' });

      expect(within(groupWithError).getByRole('checkbox')).toBeChecked();
      expect(within(groupWithError).getByText('An error message from the backend')).toBeVisible();

      const groupWithWarning = within(dialog).getByRole('group', {
        name: 'Product with Warning',
      });
      expect(within(groupWithWarning).getByRole('checkbox')).toBeChecked();
      expect(
        within(groupWithWarning).getByText('A warning message from the backend'),
      ).toBeVisible();

      const groupWithLaughCanister = within(dialog).getByRole('group', {
        name: 'Laugh Canister',
      });
      expect(within(groupWithLaughCanister).getByRole('checkbox')).not.toBeChecked();
    });

    it('shows a warning if no product is selected', async () => {
      const screamProduct = {
        entityId: 2001,
        productEntityId: 3001,
        variantEntityId: 4001,
        name: 'Scream Canister',
        quantity: 2,
        productOptions: [] as Array<{ name: string; value: string }>,
      };
      const laughProduct = {
        entityId: 2002,
        productEntityId: 3002,
        variantEntityId: 4002,
        name: 'Laugh Canister',
        quantity: 1,
        productOptions: [] as Array<{ name: string; value: string }>,
      };

      const order = buildUnifiedOrderWithProducts([screamProduct, laughProduct]);

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState: backorderPreloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('Please select at least one item')).toBeVisible();
      });
    });
  });

  describe('B2B-4826: add to shopping list', () => {
    function buildUnifiedOrderWithProducts(
      products: Array<{
        entityId: number;
        productEntityId: number;
        variantEntityId: number | null;
        name: string;
        quantity: number;
        productOptions: UnifiedProductOption[];
      }>,
    ) {
      return buildUnifiedOrderWith({
        entityId: 6696,
        consignments: {
          shipping: {
            edges: [
              {
                cursor: 'sc1',
                node: {
                  entityId: 1001,
                  shippingAddress: {
                    firstName: 'Jane',
                    lastName: 'Doe',
                    company: '',
                    address1: '123 Main St',
                    address2: null,
                    city: 'Austin',
                    stateOrProvince: 'TX',
                    postalCode: '73301',
                    country: 'United States',
                    countryCode: 'US',
                    phone: null,
                    email: null,
                  },
                  shippingCost: buildSfGqlMoneyWith({ value: 0 }),
                  lineItems: {
                    edges: products.map((p) => ({
                      node: {
                        entityId: p.entityId,
                        productEntityId: p.productEntityId,
                        variantEntityId: p.variantEntityId,
                        sku: `SKU-${p.productEntityId}`,
                        brand: null,
                        name: p.name,
                        quantity: p.quantity,
                        productOptions: p.productOptions,
                        subTotalListPrice: buildSfGqlMoneyWith({ value: p.quantity * 10 }),
                        subTotalSalePrice: buildSfGqlMoneyWith({ value: p.quantity * 10 }),
                        image: null,
                        baseCatalogProduct: null,
                        parentLineItemEntityId: null,
                        addedByAttributeId: null,
                      },
                    })),
                  },
                  shipments: { edges: [] },
                },
              },
            ],
          },
          downloads: null,
        },
      });
    }

    it('adds a product to a shopping list with the option value id rather than its label', async () => {
      const kit = {
        entityId: 2001,
        productEntityId: 123,
        variantEntityId: 456,
        name: 'Multi Kit',
        quantity: 1,
        productOptions: [
          {
            name: 'Slot One',
            value: 'Mining Pick',
            productAttributeEntityId: 501,
            productAttributeValueEntityId: 601,
          },
        ],
      };

      const order = buildUnifiedOrderWithProducts([kit]);
      const addItemsToCustomerShoppingList = vi.fn().mockReturnValue({
        data: { customerShoppingListsItemsCreate: { shoppingListsItems: [] } },
      });

      const shoppingList = buildCustomerShoppingListNodeWith({
        node: { id: '992', name: 'Foo Bar Shopping List' },
      });

      server.use(
        graphql.query('CustomerShoppingLists', () =>
          HttpResponse.json(
            buildCustomerShoppingListResponseWith({
              data: { customerShoppingLists: { totalCount: 1, edges: [shoppingList] } },
            }),
          ),
        ),
        graphql.query('SearchProducts', () => HttpResponse.json({ data: { productsSearch: [] } })),
        graphql.mutation('AddItemsToCustomerShoppingList', ({ variables }) =>
          HttpResponse.json(addItemsToCustomerShoppingList({ variables })),
        ),
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
        initialGlobalContext: { shoppingListEnabled: true },
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'ADD TO SHOPPING LIST' }));

      const dialog = await screen.findByRole('dialog', { name: 'Add to shopping list' });

      await userEvent.click(
        within(within(dialog).getByRole('group', { name: 'Multi Kit' })).getByRole('checkbox'),
      );

      await userEvent.click(await screen.findByRole('button', { name: 'Add to shopping list' }));

      await userEvent.click(await screen.findByText('Foo Bar Shopping List'));

      await userEvent.click(screen.getByText('OK'));

      await waitFor(() => {
        expect(addItemsToCustomerShoppingList).toHaveBeenCalledWith({
          variables: expect.objectContaining({
            shoppingListId: 992,
            items: [
              expect.objectContaining({
                productId: 123,
                variantId: 456,
                optionList: [{ optionId: 'attribute[501]', optionValue: '601' }],
              }),
            ],
          }),
        });
      });
    });

    it('can add a single product to an existing shopping list', async () => {
      const screamProduct = {
        entityId: 2001,
        productEntityId: 3001,
        variantEntityId: 4001,
        name: 'Scream Canister',
        quantity: 2,
        productOptions: [] as Array<{ name: string; value: string }>,
      };
      const laughProduct = {
        entityId: 2002,
        productEntityId: 123,
        variantEntityId: 456,
        name: 'Laugh Canister',
        quantity: 2,
        productOptions: [{ name: 'Color', value: 'bar' }],
      };

      const order = buildUnifiedOrderWithProducts([screamProduct, laughProduct]);

      const addItemsToCustomerShoppingList = vi.fn();

      const shoppingList = buildCustomerShoppingListNodeWith({
        node: { id: '992', name: 'Foo Bar Shopping List' },
      });

      server.use(
        graphql.query('CustomerShoppingLists', () =>
          HttpResponse.json(
            buildCustomerShoppingListResponseWith({
              data: { customerShoppingLists: { totalCount: 1, edges: [shoppingList] } },
            }),
          ),
        ),
        graphql.query('SearchProducts', () => HttpResponse.json({ data: { productsSearch: [] } })),
        graphql.mutation('AddItemsToCustomerShoppingList', ({ variables }) =>
          HttpResponse.json(addItemsToCustomerShoppingList({ variables })),
        ),
      );

      when(addItemsToCustomerShoppingList)
        .calledWith(
          expect.objectContaining({
            variables: expect.objectContaining({
              shoppingListId: 992,
              items: expect.arrayContaining([
                expect.objectContaining({
                  productId: 123,
                  variantId: 456,
                  quantity: 2,
                  optionList: expect.arrayContaining([
                    expect.objectContaining({
                      optionId: 'attribute[0]',
                      optionValue: 'bar',
                    }),
                  ]),
                }),
              ]),
            }),
          }),
        )
        .thenReturn({
          data: {
            customerShoppingListsItemsCreate: {
              shoppingListsItems: [],
            },
          },
        });

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
        initialGlobalContext: { shoppingListEnabled: true },
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'ADD TO SHOPPING LIST' }));

      const dialog = await screen.findByRole('dialog', { name: 'Add to shopping list' });

      expect(
        within(dialog).getByText('Select products and quantity to add to shopping list'),
      ).toBeVisible();

      const productGroup = within(dialog).getByRole('group', { name: 'Laugh Canister' });

      await userEvent.click(within(productGroup).getByRole('checkbox'));

      await userEvent.click(await screen.findByRole('button', { name: 'Add to shopping list' }));

      await userEvent.click(await screen.findByText('Foo Bar Shopping List'));

      await userEvent.click(screen.getByText('OK'));

      await waitFor(() => {
        expect(screen.getByText('Products were added to your shopping list')).toBeVisible();
      });
    });

    it('can add a product to a new shopping list', async () => {
      const screamProduct = {
        entityId: 2001,
        productEntityId: 3001,
        variantEntityId: 4001,
        name: 'Scream Canister',
        quantity: 2,
        productOptions: [] as Array<{ name: string; value: string }>,
      };
      const laughProduct = {
        entityId: 2002,
        productEntityId: 123,
        variantEntityId: 456,
        name: 'Laugh Canister',
        quantity: 2,
        productOptions: [{ name: 'Color', value: 'bar' }],
      };

      const order = buildUnifiedOrderWithProducts([screamProduct, laughProduct]);

      const addItemsToCustomerShoppingList = vi.fn();
      const getCustomerShoppingLists = vi.fn().mockReturnValue(
        buildCustomerShoppingListResponseWith({
          data: { customerShoppingLists: { totalCount: 0, edges: [] } },
        }),
      );

      when(addItemsToCustomerShoppingList)
        .calledWith(
          expect.objectContaining({
            variables: expect.objectContaining({
              shoppingListId: 992,
              items: expect.arrayContaining([
                expect.objectContaining({
                  productId: 123,
                  variantId: 456,
                  quantity: 2,
                  optionList: expect.arrayContaining([
                    expect.objectContaining({
                      optionId: 'attribute[0]',
                      optionValue: 'bar',
                    }),
                  ]),
                }),
              ]),
            }),
          }),
        )
        .thenReturn({
          data: {
            customerShoppingListsItemsCreate: {
              shoppingListsItems: [],
            },
          },
        });

      const createCustomerShoppingList = vi.fn();

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('CustomerShoppingLists', ({ query }) =>
          HttpResponse.json(getCustomerShoppingLists(query)),
        ),
        graphql.query('SearchProducts', () => HttpResponse.json({ data: { productsSearch: [] } })),
        graphql.mutation('AddItemsToCustomerShoppingList', ({ variables }) =>
          HttpResponse.json(addItemsToCustomerShoppingList({ variables })),
        ),
        graphql.mutation('CreateCustomerShoppingList', ({ variables }) =>
          HttpResponse.json(createCustomerShoppingList(variables)),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
        initialGlobalContext: { shoppingListEnabled: true },
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'ADD TO SHOPPING LIST' }));

      const dialog = await screen.findByRole('dialog', { name: 'Add to shopping list' });

      const productGroup = within(dialog).getByRole('group', { name: 'Laugh Canister' });

      await userEvent.click(within(productGroup).getByRole('checkbox'));

      await userEvent.click(within(dialog).getByRole('button', { name: 'Add to shopping list' }));

      const createNewButton = await screen.findByRole('button', { name: 'Create new' });

      await userEvent.click(createNewButton);

      expect(await screen.findByRole('heading', { name: 'Create new' })).toBeVisible();

      const nameInput = screen.getByRole('textbox', { name: 'Name' });
      const descriptionInput = screen.getByRole('textbox', { name: 'Description' });

      await userEvent.type(nameInput, 'New Shopping List');
      await userEvent.type(descriptionInput, 'This is a new shopping list');

      const shoppingList = buildCustomerShoppingListNodeWith({
        node: { id: '992', name: 'New Shopping List' },
      });

      when(createCustomerShoppingList)
        .calledWith({
          shoppingListData: {
            name: 'New Shopping List',
            description: 'This is a new shopping list',
            channelId: 1,
          },
        })
        .thenResolve({});

      when(getCustomerShoppingLists, { times: 1 })
        .calledWith(stringContainingAll('first: 50', 'channelId: 1'))
        .thenReturn(
          buildCustomerShoppingListResponseWith({
            data: { customerShoppingLists: { totalCount: 0, edges: [shoppingList] } },
          }),
        );

      await userEvent.click(screen.getByRole('button', { name: 'Save' }));

      await userEvent.click(await screen.findByText('New Shopping List'));

      await userEvent.click(screen.getByRole('button', { name: 'OK' }));

      await waitFor(() => {
        expect(screen.getByText('Products were added to your shopping list')).toBeVisible();
      });
    });

    it('can adjust the quantity of a product', async () => {
      const screamProduct = {
        entityId: 2001,
        productEntityId: 3001,
        variantEntityId: 4001,
        name: 'Scream Canister',
        quantity: 2,
        productOptions: [] as Array<{ name: string; value: string }>,
      };
      const laughProduct = {
        entityId: 2002,
        productEntityId: 123,
        variantEntityId: 456,
        name: 'Laugh Canister',
        quantity: 1,
        productOptions: [{ name: 'Color', value: 'bar' }],
      };

      const order = buildUnifiedOrderWithProducts([screamProduct, laughProduct]);

      const addItemsToCustomerShoppingList = vi.fn();

      const shoppingList = buildCustomerShoppingListNodeWith({
        node: { id: '992', name: 'Foo Bar Shopping List' },
      });

      server.use(
        graphql.query('CustomerShoppingLists', () =>
          HttpResponse.json(
            buildCustomerShoppingListResponseWith({
              data: { customerShoppingLists: { totalCount: 1, edges: [shoppingList] } },
            }),
          ),
        ),
        graphql.query('SearchProducts', () => HttpResponse.json({ data: { productsSearch: [] } })),
        graphql.mutation('AddItemsToCustomerShoppingList', ({ variables }) =>
          HttpResponse.json(addItemsToCustomerShoppingList({ variables })),
        ),
      );

      when(addItemsToCustomerShoppingList)
        .calledWith(
          expect.objectContaining({
            variables: expect.objectContaining({
              shoppingListId: 992,
              items: expect.arrayContaining([
                expect.objectContaining({
                  productId: 123,
                  variantId: 456,
                  quantity: 2,
                  optionList: expect.arrayContaining([
                    expect.objectContaining({
                      optionId: 'attribute[0]',
                      optionValue: 'bar',
                    }),
                  ]),
                }),
              ]),
            }),
          }),
        )
        .thenReturn({
          data: {
            customerShoppingListsItemsCreate: {
              shoppingListsItems: [],
            },
          },
        });

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
        initialGlobalContext: { shoppingListEnabled: true },
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'ADD TO SHOPPING LIST' }));

      const dialog = await screen.findByRole('dialog', { name: 'Add to shopping list' });

      expect(
        within(dialog).getByText('Select products and quantity to add to shopping list'),
      ).toBeVisible();

      const productGroup = within(dialog).getByRole('group', { name: 'Laugh Canister' });

      await userEvent.click(within(productGroup).getByRole('checkbox'));

      await userEvent.type(within(productGroup).getByRole('spinbutton'), '2', {
        initialSelectionStart: 0,
        initialSelectionEnd: 1,
      });

      await userEvent.click(await screen.findByRole('button', { name: 'Add to shopping list' }));

      await userEvent.click(await screen.findByText('Foo Bar Shopping List'));

      await userEvent.click(screen.getByText('OK'));

      await waitFor(() => {
        expect(screen.getByText('Products were added to your shopping list')).toBeVisible();
      });
    });

    it('can add all the products in one go', async () => {
      const screamProduct = {
        entityId: 2001,
        productEntityId: 789,
        variantEntityId: 1011,
        name: 'Scream Canister',
        quantity: 2,
        productOptions: [] as Array<{ name: string; value: string }>,
      };
      const laughProduct = {
        entityId: 2002,
        productEntityId: 123,
        variantEntityId: 456,
        name: 'Laugh Canister',
        quantity: 1,
        productOptions: [] as Array<{ name: string; value: string }>,
      };

      const order = buildUnifiedOrderWithProducts([screamProduct, laughProduct]);

      const addItemsToCustomerShoppingList = vi.fn();

      const shoppingList = buildCustomerShoppingListNodeWith({
        node: { id: '992', name: 'Foo Bar Shopping List' },
      });

      server.use(
        graphql.query('CustomerShoppingLists', () =>
          HttpResponse.json(
            buildCustomerShoppingListResponseWith({
              data: { customerShoppingLists: { totalCount: 1, edges: [shoppingList] } },
            }),
          ),
        ),
        graphql.query('SearchProducts', () => HttpResponse.json({ data: { productsSearch: [] } })),
        graphql.mutation('AddItemsToCustomerShoppingList', ({ query, variables }) =>
          HttpResponse.json(addItemsToCustomerShoppingList({ query, variables })),
        ),
      );

      when(addItemsToCustomerShoppingList)
        .calledWith(
          expect.objectContaining({
            variables: expect.objectContaining({
              shoppingListId: 992,
              items: expect.arrayContaining([
                expect.objectContaining({
                  productId: 123,
                  variantId: 456,
                  quantity: 1,
                  optionList: [],
                }),
                expect.objectContaining({
                  productId: 789,
                  variantId: 1011,
                  quantity: 2,
                  optionList: [],
                }),
              ]),
            }),
          }),
        )
        .thenReturn({
          data: {
            customerShoppingListsItemsCreate: {
              shoppingListsItems: [],
            },
          },
        });

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
        initialGlobalContext: { shoppingListEnabled: true },
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'ADD TO SHOPPING LIST' }));

      const dialog = await screen.findByRole('dialog', { name: 'Add to shopping list' });

      const checkboxes = await within(dialog).findAllByRole('checkbox');

      await userEvent.click(checkboxes[0]); // Select all checkbox

      await userEvent.click(await screen.findByRole('button', { name: 'Add to shopping list' }));

      await userEvent.click(await screen.findByText('Foo Bar Shopping List'));

      await userEvent.click(screen.getByText('OK'));

      await waitFor(() => {
        expect(screen.getByText('Products were added to your shopping list')).toBeVisible();
      });
    });

    it('can add all products in one go via reorder', async () => {
      const screamProduct = {
        entityId: 2001,
        productEntityId: 3001,
        variantEntityId: 4001,
        name: 'Scream Canister',
        quantity: 2,
        productOptions: [] as Array<{ name: string; value: string }>,
      };
      const laughProduct = {
        entityId: 2002,
        productEntityId: 3002,
        variantEntityId: 4002,
        name: 'Laugh Canister',
        quantity: 1,
        productOptions: [] as Array<{ name: string; value: string }>,
      };

      const order = buildUnifiedOrderWithProducts([screamProduct, laughProduct]);
      const createCartSimple = vi.fn();

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
        graphql.mutation('createCartSimple', ({ variables }) =>
          HttpResponse.json(createCartSimple(variables)),
        ),
      );

      createCartSimple.mockReturnValue({
        data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } },
      });

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const checkboxes = await screen.findAllByRole('checkbox');

      await userEvent.click(checkboxes[0]); // Select all checkbox

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('Products are added to cart')).toBeVisible();
      });

      expect(createCartSimple).toHaveBeenCalledWith(
        expect.objectContaining({
          createCartInput: expect.objectContaining({
            lineItems: expect.arrayContaining([
              expect.objectContaining({
                quantity: 2,
                productEntityId: 3001,
                variantEntityId: 4001,
              }),
              expect.objectContaining({
                quantity: 1,
                productEntityId: 3002,
                variantEntityId: 4002,
              }),
            ]),
          }),
        }),
      );

      expect(window.b2b.callbacks.dispatchEvent).toHaveBeenCalledWith('on-cart-created', {
        cartId: 'foo-bar',
      });
    });

    it('shows a warning if no product is selected', async () => {
      const screamProduct = {
        entityId: 2001,
        productEntityId: 3001,
        variantEntityId: 4001,
        name: 'Scream Canister',
        quantity: 2,
        productOptions: [] as Array<{ name: string; value: string }>,
      };
      const laughProduct = {
        entityId: 2002,
        productEntityId: 3002,
        variantEntityId: 4002,
        name: 'Laugh Canister',
        quantity: 1,
        productOptions: [] as Array<{ name: string; value: string }>,
      };

      const order = buildUnifiedOrderWithProducts([screamProduct, laughProduct]);

      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('Please select at least one item')).toBeVisible();
      });
    });
  });

  describe('B2B-5368: picklist kits', () => {
    interface PicklistLineItem {
      entityId: number;
      productEntityId: number;
      variantEntityId: number;
      name: string;
      quantity: number;
      productOptions: Array<{
        name: string;
        value: string;
        productAttributeEntityId: number;
        productAttributeValueEntityId: number;
      }>;
      parentLineItemEntityId: number | null;
      addedByAttributeId: string | null;
    }

    const buildPicklistLineItemWith = builder<PicklistLineItem>(() => ({
      entityId: faker.number.int(),
      productEntityId: faker.number.int(),
      variantEntityId: faker.number.int(),
      name: faker.commerce.productName(),
      quantity: faker.number.int({ min: 1, max: 5 }),
      productOptions: [],
      parentLineItemEntityId: null,
      addedByAttributeId: null,
    }));

    const buildPicklistOptionWith = builder(() => ({
      name: faker.word.noun(),
      value: faker.word.noun(),
      productAttributeEntityId: faker.number.int(),
      productAttributeValueEntityId: faker.number.int(),
    }));

    const buildOrderWithConsignments = (
      consignments: PicklistLineItem[][],
      digitalItems: PicklistLineItem[] = [],
    ) =>
      buildUnifiedOrderWith({
        entityId: faker.number.int({ min: 1000, max: 99999 }),
        consignments: {
          shipping: {
            edges: consignments.map((lineItems) => ({
              cursor: faker.string.uuid(),
              node: {
                entityId: faker.number.int(),
                shippingAddress: {
                  firstName: faker.person.firstName(),
                  lastName: faker.person.lastName(),
                  company: '',
                  address1: faker.location.streetAddress(),
                  address2: null,
                  city: faker.location.city(),
                  stateOrProvince: faker.location.state(),
                  postalCode: faker.location.zipCode(),
                  country: faker.location.country(),
                  countryCode: faker.location.countryCode(),
                  phone: null,
                  email: null,
                },
                shippingCost: buildSfGqlMoneyWith({ value: 0 }),
                lineItems: {
                  edges: lineItems.map((lineItem) => ({
                    node: {
                      ...lineItem,
                      sku: `SKU-${lineItem.productEntityId}`,
                      brand: null,
                      subTotalListPrice: buildSfGqlMoneyWith({ value: lineItem.quantity * 10 }),
                      subTotalSalePrice: buildSfGqlMoneyWith({ value: lineItem.quantity * 10 }),
                      image: null,
                      baseCatalogProduct: null,
                    },
                  })),
                },
                shipments: { edges: [] },
              },
            })),
          },
          downloads: digitalItems.length
            ? [
                {
                  recipientEmail: 'buyer@example.com',
                  lineItems: {
                    edges: digitalItems.map((lineItem) => ({
                      node: {
                        ...lineItem,
                        subTotalListPrice: buildSfGqlMoneyWith({ value: lineItem.quantity * 10 }),
                        subTotalSalePrice: buildSfGqlMoneyWith({ value: lineItem.quantity * 10 }),
                      },
                    })),
                  },
                },
              ]
            : null,
        },
      });

    const mockOrder = (order: Order) => {
      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
      );
    };

    const openReorderDialog = async () => {
      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      return screen.findByRole('dialog', { name: 'Re-Order' });
    };

    const openShoppingListDialog = async () => {
      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
        initialGlobalContext: { shoppingListEnabled: true },
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'ADD TO SHOPPING LIST' }));

      return screen.findByRole('dialog', { name: 'Add to shopping list' });
    };

    const buildKitWithMiningPickAndSeparatePurchase = () => {
      const slot = buildPicklistOptionWith({ name: 'Slot One', value: 'Mining Pick' });
      const kit = buildPicklistLineItemWith({
        name: 'Picklist Kit',
        quantity: 1,
        productOptions: [slot],
      });
      const miningPickChild = buildPicklistLineItemWith({
        name: 'Mining Pick',
        quantity: 1,
        parentLineItemEntityId: kit.entityId,
        addedByAttributeId: faker.string.alphanumeric(16),
      });
      const separateMiningPick = buildPicklistLineItemWith({
        name: 'Mining Pick',
        productEntityId: miningPickChild.productEntityId,
        variantEntityId: miningPickChild.variantEntityId,
        quantity: 2,
      });

      return [kit, miningPickChild, separateMiningPick];
    };

    it('lists the kit and only the separately purchased units when re-ordering', async () => {
      mockOrder(buildOrderWithConsignments([buildKitWithMiningPickAndSeparatePurchase()]));

      const dialog = await openReorderDialog();

      const miningPickRows = within(dialog).getAllByRole('group', { name: 'Mining Pick' });

      expect(within(dialog).getByRole('group', { name: 'Picklist Kit' })).toBeInTheDocument();
      expect(miningPickRows).toHaveLength(1);
      expect(within(miningPickRows[0]).getByRole('spinbutton')).toHaveValue(2);
    });

    it('lists the kit and only the separately purchased units when adding to a shopping list', async () => {
      mockOrder(buildOrderWithConsignments([buildKitWithMiningPickAndSeparatePurchase()]));

      const dialog = await openShoppingListDialog();

      const miningPickRows = within(dialog).getAllByRole('group', { name: 'Mining Pick' });

      expect(within(dialog).getByRole('group', { name: 'Picklist Kit' })).toBeInTheDocument();
      expect(miningPickRows).toHaveLength(1);
      expect(within(miningPickRows[0]).getByRole('spinbutton')).toHaveValue(2);
    });

    it('lists a digital picklist child only through its kit when re-ordering', async () => {
      const kit = buildPicklistLineItemWith({ name: 'Picklist Kit', quantity: 1 });
      const digitalChild = buildPicklistLineItemWith({
        name: 'Bundled Ebook',
        quantity: 1,
        parentLineItemEntityId: kit.entityId,
        addedByAttributeId: faker.string.alphanumeric(16),
      });

      mockOrder(buildOrderWithConsignments([[kit]], [digitalChild]));

      const dialog = await openReorderDialog();

      expect(within(dialog).getByRole('group', { name: 'Picklist Kit' })).toBeInTheDocument();
      expect(
        within(dialog).queryByRole('group', { name: 'Bundled Ebook' }),
      ).not.toBeInTheDocument();
    });

    it('lists a digital picklist child only through its kit when adding to a shopping list', async () => {
      const kit = buildPicklistLineItemWith({ name: 'Picklist Kit', quantity: 1 });
      const digitalChild = buildPicklistLineItemWith({
        name: 'Bundled Ebook',
        quantity: 1,
        parentLineItemEntityId: kit.entityId,
        addedByAttributeId: faker.string.alphanumeric(16),
      });

      mockOrder(buildOrderWithConsignments([[kit]], [digitalChild]));

      const dialog = await openShoppingListDialog();

      expect(within(dialog).getByRole('group', { name: 'Picklist Kit' })).toBeInTheDocument();
      expect(
        within(dialog).queryByRole('group', { name: 'Bundled Ebook' }),
      ).not.toBeInTheDocument();
    });

    it('keeps a digital product bought on its own when re-ordering', async () => {
      const kit = buildPicklistLineItemWith({ name: 'Picklist Kit', quantity: 1 });
      const separateEbook = buildPicklistLineItemWith({ name: 'Standalone Ebook', quantity: 1 });

      mockOrder(buildOrderWithConsignments([[kit]], [separateEbook]));

      const dialog = await openReorderDialog();

      expect(within(dialog).getByRole('group', { name: 'Standalone Ebook' })).toBeInTheDocument();
    });

    it('keeps two lines of the same kit with different picklist choices as separate rows', async () => {
      const slotOne = { name: 'Slot One', productAttributeEntityId: faker.number.int() };
      const slotTwo = { name: 'Slot Two', productAttributeEntityId: faker.number.int() };
      const pick = { value: 'Mining Pick', productAttributeValueEntityId: faker.number.int() };
      const axe = { value: 'Mining Axe', productAttributeValueEntityId: faker.number.int() };
      const kitProduct = {
        name: 'Picklist Kit',
        productEntityId: faker.number.int(),
        variantEntityId: faker.number.int(),
      };
      const pickThenAxe = buildPicklistLineItemWith({
        ...kitProduct,
        quantity: 1,
        productOptions: [
          buildPicklistOptionWith({ ...slotOne, ...pick }),
          buildPicklistOptionWith({ ...slotTwo, ...axe }),
        ],
      });
      const axeThenPick = buildPicklistLineItemWith({
        ...kitProduct,
        quantity: 2,
        productOptions: [
          buildPicklistOptionWith({ ...slotOne, ...axe }),
          buildPicklistOptionWith({ ...slotTwo, ...pick }),
        ],
      });

      mockOrder(buildOrderWithConsignments([[pickThenAxe, axeThenPick]]));

      const dialog = await openReorderDialog();

      const kitRows = within(dialog).getAllByRole('group', { name: 'Picklist Kit' });

      expect(kitRows).toHaveLength(2);
      expect(within(kitRows[0]).getByRole('spinbutton')).toHaveValue(1);
      expect(within(kitRows[1]).getByRole('spinbutton')).toHaveValue(2);
    });

    it('combines a product shipped in two consignments into one row', async () => {
      const product = {
        name: 'Scream Canister',
        productEntityId: faker.number.int(),
        variantEntityId: faker.number.int(),
      };

      mockOrder(
        buildOrderWithConsignments([
          [buildPicklistLineItemWith({ ...product, quantity: 1 })],
          [buildPicklistLineItemWith({ ...product, quantity: 2 })],
        ]),
      );

      const dialog = await openReorderDialog();

      const rows = within(dialog).getAllByRole('group', { name: 'Scream Canister' });

      expect(rows).toHaveLength(1);
      expect(within(rows[0]).getByRole('spinbutton')).toHaveValue(3);
    });

    it('keeps listing the picklist child as its own line on the order page', async () => {
      mockOrder(buildOrderWithConsignments([buildKitWithMiningPickAndSeparatePurchase()]));

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [{ state: { isCompanyOrder: false } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(await screen.findAllByText('Mining Pick')).toHaveLength(2);
    });
  });

  describe('B2B-6193: view invoice', () => {
    const companyId = faker.number.int({ min: 1, max: 99999 });
    const buyerEmail = faker.internet.email();

    const b2bBuyerState = {
      ...preloadedState,
      company: buildCompanyStateWith({
        companyInfo: {
          id: String(companyId),
          status: CompanyStatus.APPROVED,
          companyName: faker.company.name(),
        },
        customer: {
          userType: UserTypes.MULTIPLE_B2C,
          role: CustomerRole.SENIOR_BUYER,
          emailAddress: buyerEmail,
        },
        permissions: [{ code: 'get_invoices', permissionLevel: permissionLevels.COMPANY }],
      }),
    };

    function buildPlacedByWith(email: string) {
      return {
        entityId: faker.number.int({ min: 1, max: 99999 }),
        firstName: faker.person.firstName(),
        lastName: faker.person.lastName(),
        email,
      };
    }

    function buildBuyerOrderWith(overrides: Partial<Order>) {
      return buildUnifiedOrderWith({
        entityId: 6696,
        company: { entityId: companyId, name: faker.company.name() },
        placedBy: buildPlacedByWith(faker.internet.email()),
        ...overrides,
      });
    }

    function serveOrder(order: Order) {
      server.use(
        graphql.query('GetOrderDetail', () =>
          HttpResponse.json(buildOrderDetailResponseWith({ data: { site: { order } } })),
        ),
      );
    }

    it('requests invoice entityId and never invoice id', async () => {
      let capturedQuery = '';
      server.use(
        graphql.query('GetOrderDetail', ({ query }) => {
          capturedQuery = query;
          return HttpResponse.json(
            buildOrderDetailResponseWith({
              data: { site: { order: buildUnifiedOrderWith({ entityId: 6696 }) } },
            }),
          );
        }),
      );

      await renderOrderDetails();

      expect(capturedQuery).toMatch(/invoice\s*\{\s*entityId\s*\}/);
      expect(capturedQuery).not.toMatch(/invoice\s*\{\s*id\s*\}/);
    });

    it('opens the invoice page with the invoice entityId', async () => {
      const entityId = faker.number.int({ min: 1, max: 99999 });
      serveOrder(buildBuyerOrderWith({ invoice: { entityId } }));

      const view = await renderOrderDetails(b2bBuyerState);

      await userEvent.click(await screen.findByRole('button', { name: /view invoice/i }));

      expect(view.navigation).toHaveBeenCalledWith(`/invoice?invoiceId=${entityId}`);
    });

    it('hides view invoice on an order without an invoice that the user did not place', async () => {
      serveOrder(buildBuyerOrderWith({ invoice: null }));

      await renderOrderDetails(b2bBuyerState);

      expect(await screen.findByRole('heading', { name: /Order #6696/ })).toBeVisible();
      expect(
        screen.queryByRole('button', { name: /(view|print) invoice/i }),
      ).not.toBeInTheDocument();
    });

    it('hides view invoice when the user cannot view invoices', async () => {
      serveOrder(
        buildBuyerOrderWith({ invoice: { entityId: faker.number.int({ min: 1, max: 99999 }) } }),
      );

      await renderOrderDetails({
        ...b2bBuyerState,
        company: { ...b2bBuyerState.company, permissions: [] },
      });

      expect(await screen.findByRole('heading', { name: /Order #6696/ })).toBeVisible();
      expect(
        screen.queryByRole('button', { name: /(view|print) invoice/i }),
      ).not.toBeInTheDocument();
    });

    it('offers print invoice instead of view invoice to a non-B2B user', async () => {
      serveOrder(
        buildBuyerOrderWith({ invoice: { entityId: faker.number.int({ min: 1, max: 99999 }) } }),
      );

      await renderOrderDetails();

      expect(await screen.findByRole('button', { name: /print invoice/i })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /view invoice/i })).not.toBeInTheDocument();
    });

    it('does not open the invoice page for an order without an invoice that the user placed', async () => {
      serveOrder(buildBuyerOrderWith({ invoice: null, placedBy: buildPlacedByWith(buyerEmail) }));

      const view = await renderOrderDetails(b2bBuyerState);

      await userEvent.click(await screen.findByRole('button', { name: /view invoice/i }));

      expect(view.navigation).not.toHaveBeenCalledWith(
        expect.stringContaining('/invoice?invoiceId='),
      );
    });
  });
});
