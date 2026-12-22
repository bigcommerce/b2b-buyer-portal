import { useParams } from 'react-router-dom';
import { set } from 'lodash-es';
import {
  buildCompanyStateWith,
  builder,
  buildGlobalStateWith,
  buildLangStateWith,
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
import { when } from 'vitest-when';

import * as b2bService from '@/shared/service/b2b';
import { AddressConfig } from '@/shared/service/b2b/graphql/address';
import {
  CustomerOrderNode,
  CustomerOrderShippingAddress,
  CustomerOrderStatues,
  CustomerOrderStatus,
  GetCustomerOrder,
  GetCustomerOrders,
  OrderProduct,
  Shipment,
} from '@/shared/service/b2b/graphql/orders';
import { CustomerRole, MoneyFormat } from '@/types';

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
  const numberOfAddressConfigs = faker.number.int({ min: 1, max: 5 });

  return {
    data: {
      addressConfig: bulk(buildAddressConfigWith, 'WHATEVER_VALUES').times(numberOfAddressConfigs),
    },
  };
});

const euro: MoneyFormat = {
  currency_location: 'left',
  currency_token: '€',
  decimal_token: ',',
  thousands_token: '.',
  decimal_places: 2,
  currency_exchange_rate: '0.85',
};

const pound: MoneyFormat = {
  currency_location: 'left',
  currency_token: '£',
  decimal_token: '.',
  thousands_token: ',',
  decimal_places: 2,
  currency_exchange_rate: '0.75',
};

const usd: MoneyFormat = {
  currency_location: 'left',
  currency_token: '$',
  decimal_token: '.',
  thousands_token: ',',
  decimal_places: 2,
  currency_exchange_rate: '1.0',
};

const buildProductOptionWith = builder<OrderProduct['product_options'][number]>(() => ({
  id: faker.number.int(),
  product_option_id: faker.number.int(),
  option_id: faker.number.int(),
  display_name: faker.word.noun(),
  display_value: faker.word.noun(),
  value: faker.word.noun(),
}));

const buildProductWith = builder<OrderProduct>(() => ({
  id: faker.number.int(),
  name: faker.commerce.productName(),
  sku: faker.number.int().toString(),
  quantity: faker.number.int(),
  price_ex_tax: faker.number.float({ min: 0, max: 200 }).toFixed(2),
  price_inc_tax: faker.number.float({ min: 0, max: 200 }).toFixed(2),
  base_price: faker.number.float({ min: 0, max: 200 }).toFixed(2),
  productUrl: faker.internet.url(),
  product_id: faker.number.int(),
  variant_id: faker.number.int(),
  imageUrl: faker.image.url(),
  product_options: bulk(buildProductOptionWith, 'WHATEVER_VALUES').times(3),
  order_address_id: faker.number.int(),
  quantity_shipped: faker.number.int(),
  type: faker.helpers.arrayElement(['physical', 'digital']),
}));

interface IdAndQuantity {
  id: number;
  productId: number;
  quantity: number;
}

const buildKitWith = ({ id, productId, quantity }: IdAndQuantity) =>
  buildProductWith({
    id,
    name: `Kit ${id}`,
    product_id: productId,
    variant_id: productId + 1000,
    quantity,
    price_ex_tax: '21.00',
    price_inc_tax: '21.00',
    base_price: '21.00',
    product_options: [],
    type: 'physical',
    is_bundled_product: false,
    parent_order_product_id: null,
  });

const buildToolWith = ({
  id,
  name,
  variantId,
  quantity,
  price,
  parentId,
}: {
  id: number;
  name: string;
  variantId: number;
  quantity: number;
  price: string;
  parentId: number | null;
}) =>
  buildProductWith({
    id,
    name,
    product_id: variantId + 100,
    variant_id: variantId,
    quantity,
    price_ex_tax: price,
    price_inc_tax: price,
    base_price: price,
    product_options: [],
    type: 'physical',
    is_bundled_product: parentId !== null,
    parent_order_product_id: parentId,
  });

const buildShippingAddressWith = builder<CustomerOrderShippingAddress>(() => ({
  id: faker.number.int(),
  zip: faker.location.zipCode(),
  city: faker.location.city(),
  email: faker.internet.email(),
  phone: faker.phone.number(),
  state: faker.location.state(),
  company: faker.company.name(),
  country: faker.location.country(),
  cost_tax: faker.number.float({ min: 0, max: 200 }).toFixed(2),
  order_id: faker.number.int(),
  street_1: faker.location.streetAddress(),
  street_2: faker.location.streetAddress(),
  base_cost: faker.number.float({ min: 0, max: 200 }).toFixed(2),
  last_name: faker.person.lastName(),
  first_name: faker.person.firstName(),
  cost_ex_tax: faker.number.float({ min: 0, max: 200 }).toFixed(2),
  cost_inc_tax: faker.number.float({ min: 0, max: 200 }).toFixed(2),
  country_iso2: faker.location.countryCode(),
  items_shipped: faker.number.int(),
  shipping_method: faker.lorem.sentence(2),
  shipping_zone_id: faker.number.int(),
  cost_tax_class_id: faker.number.int(),
  handling_cost_tax: faker.number.float({ min: 0, max: 200 }).toFixed(2),
  base_handling_cost: faker.number.float({ min: 0, max: 200 }).toFixed(2),
  shipping_zone_name: faker.location.country(),
  handling_cost_ex_tax: faker.number.float({ min: 0, max: 200 }).toFixed(2),
  handling_cost_inc_tax: faker.number.float({ min: 0, max: 200 }).toFixed(2),
  handling_cost_tax_class_id: 0,
  items_total: faker.number.int(),
}));

const buildCustomerOrderResponseWith = builder<GetCustomerOrder>(() => ({
  data: {
    customerOrder: {
      id: faker.number.int().toString(),
      poNumber: faker.helpers.maybe(() => faker.number.int().toString()),
      firstName: faker.person.firstName(),
      lastName: faker.person.lastName(),
      dateCreated: faker.date.recent().getTime(),
      totalTax: faker.number.float({ min: 0, max: 200 }),
      totalExTax: faker.number.float({ min: 0, max: 200 }),
      handlingCostExTax: faker.number.float({ min: 0, max: 200 }),
      subtotalExTax: faker.number.float({ min: 0, max: 200 }),
      shippingCostExTax: faker.number.float({ min: 0, max: 200 }),
      discountAmount: faker.number.float({ min: 0, max: 200 }),
      products: [],
      shippingAddress: [buildShippingAddressWith('WHATEVER_VALUES')],
      coupons: [],
      status: faker.word.noun(),
      statusId: faker.number.int(),
      paymentMethod: faker.lorem.sentence(3),
      shipments: false,
      billingAddress: {
        email: faker.internet.email(),
        first_name: faker.person.firstName(),
        last_name: faker.person.lastName(),
        phone: faker.phone.number(),
        company: faker.company.name(),
        street_1: faker.location.streetAddress(),
        street_2: faker.location.streetAddress(),
        zip: faker.location.zipCode(),
        city: faker.location.city(),
        state: faker.location.state(),
        country: faker.location.country(),
      },
      companyInfo: {
        companyId: null,
      },
      money: faker.helpers.arrayElement([euro, pound, usd]),
    },
  },
}));

const buildCustomerOrderNodeWith = builder<CustomerOrderNode>(() => ({
  node: {
    orderId: faker.number.int().toString(),
    firstName: faker.person.firstName(),
    lastName: faker.person.lastName(),
    createdAt: getUnixTime(faker.date.past()),
    updatedAt: getUnixTime(faker.date.recent()),
    isArchived: faker.datatype.boolean(),
    isInvoiceOrder: faker.helpers.arrayElement(['A_1', 'A_0']),
    totalIncTax: faker.number.float(),
    currencyCode: faker.finance.currencyCode(),
    usdIncTax: faker.number.float(),
    items: faker.number.int(),
    userId: faker.number.int(),
    poNumber: faker.number.int().toString(),
    referenceNumber: faker.number.int().toString(),
    status: faker.word.noun(),
    customStatus: faker.word.noun(),
    statusCode: faker.number.int(),
    ipStatus: faker.helpers.arrayElement(['A_0', 'A_1', 'A_2']),
    flag: faker.helpers.arrayElement(['A_0', 'A_1', 'A_2', 'A_3']),
    billingName: faker.person.fullName(),
    merchantEmail: faker.internet.email(),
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

const buildGetCustomerOrdersWith = builder<GetCustomerOrders>(() => {
  const numberOfOrders = faker.number.int({ min: 1, max: 10 });

  return {
    data: {
      customerOrders: {
        totalCount: faker.number.int({ min: numberOfOrders, max: 100 }),
        pageInfo: {
          hasNextPage: faker.datatype.boolean(),
          hasPreviousPage: faker.datatype.boolean(),
        },
        edges: bulk(buildCustomerOrderNodeWith, 'WHATEVER_VALUES').times(numberOfOrders),
      },
    },
  };
});

const buildShipmentWith = builder<Shipment>(() => ({
  id: faker.number.int(),
  items: [
    {
      quantity: 55,
      order_product_id: 577,
    },
  ],
  date_created: faker.date.recent().toJSON(),
  shipping_method: faker.lorem.sentence(2),
  shipping_provider_display_name: faker.company.name(),
  order_address_id: faker.number.int(),
  tracking_link: faker.internet.url(),
  tracking_number: faker.number.int().toString(),
  generated_tracking_link: faker.internet.url(),
}));

const buildCustomerShoppingListNodeWith = builder(() => ({
  node: {
    id: faker.number.int().toString(),
    name: faker.lorem.word(),
    description: faker.lorem.sentence(),
    updatedAt: getUnixTime(faker.date.recent()),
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

interface VariantInfo {
  isStock: '1' | '0';
  stock: number;
  calculatedPrice: string;
  productId: string;
  variantId: string;
  baseSku: string;
  productName: string;
  categories: string[];
  option: unknown[];
  isVisible: '1' | '0';
  minQuantity: number;
  maxQuantity: number;
  modifiers: unknown[];
  purchasingDisabled: '1' | '0';
  variantSku: string;
  imageUrl: string;
  inventoryTracking?: string;
  availableToSell?: number;
  unlimitedBackorder?: boolean;
  totalOnHand?: number | null;
  backorderMessage?: string | null;
}

interface VariantInfoResponse {
  data: {
    variantSku: VariantInfo[];
  };
}

const buildVariantInfoWith = builder<VariantInfo>(() => ({
  isStock: faker.helpers.arrayElement(['0', '1']),
  stock: faker.number.int(),
  calculatedPrice: faker.commerce.price(),
  productId: faker.number.int().toString(),
  variantId: faker.number.int().toString(),
  baseSku: faker.string.uuid(),
  productName: faker.commerce.productName(),
  categories: Array.from({ length: faker.number.int({ min: 0, max: 3 }) }, () =>
    faker.number.int().toString(),
  ),
  imageUrl: faker.image.url(),
  option: [],
  isVisible: faker.helpers.arrayElement(['0', '1']),
  minQuantity: faker.number.int(),
  maxQuantity: faker.number.int(),
  modifiers: [],
  purchasingDisabled: faker.helpers.arrayElement(['0', '1']),
  variantSku: faker.string.uuid(),
}));

const buildVariantInfoResponseWith = builder<VariantInfoResponse>(() => ({
  data: {
    variantSku: bulk(buildVariantInfoWith, 'WHATEVER_VALUES').times(
      faker.number.int({ min: 1, max: 5 }),
    ),
  },
}));

beforeEach(() => {
  set(window, 'b2b.callbacks.dispatchEvent', vi.fn());

  server.use(
    graphql.query('GetOrderBackorderHistory', () =>
      HttpResponse.json({ data: { site: { order: null } } }),
    ),
  );
});

describe('when a personal customer visits an order', () => {
  const preloadedState = {
    company: buildCompanyStateWith({
      customer: {
        role: CustomerRole.B2C,
      },
    }),
    storeInfo: buildStoreInfoStateWith({ timeFormat: { display: 'j F Y' } }),
  };

  beforeEach(() => {
    vi.mocked(useParams).mockReturnValue({ id: faker.number.int().toString() });
  });

  it('renders the order header', async () => {
    vi.mocked(useParams).mockReturnValue({ id: '6696' });

    server.use(
      graphql.query('GetCustomerOrderStatuses', () =>
        HttpResponse.json(
          buildCustomerOrderStatusesWith({
            data: {
              bcOrderStatuses: [
                buildOrderStatusWith({ systemLabel: 'Pending', customLabel: 'Pending' }),
                buildOrderStatusWith('WHATEVER_VALUES'),
              ],
            },
          }),
        ),
      ),
      graphql.query('AddressConfig', () =>
        HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
      ),
      graphql.query('GetCustomerOrder', () =>
        HttpResponse.json(
          buildCustomerOrderResponseWith({
            data: {
              customerOrder: {
                status: 'Pending',
                poNumber: '',
              },
            },
          }),
        ),
      ),
    );

    renderWithProviders(<OrderDetails />, { preloadedState });

    await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

    expect(await screen.findByRole('heading', { name: /Order #6696/ })).toBeVisible();
    expect(screen.getByText('Pending')).toBeVisible();
  });

  it('labels an order awaiting payment with no PO as awaiting payment', async () => {
    vi.mocked(useParams).mockReturnValue({ id: '6696' });

    server.use(
      graphql.query('GetCustomerOrderStatuses', () =>
        HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
      ),
      graphql.query('AddressConfig', () =>
        HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
      ),
      graphql.query('GetCustomerOrder', () =>
        HttpResponse.json(
          buildCustomerOrderResponseWith({
            data: {
              customerOrder: {
                status: 'Pending',
                statusId: 7,
                poNumber: '',
              },
            },
          }),
        ),
      ),
    );

    renderWithProviders(<OrderDetails />, { preloadedState });

    await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

    const paymentBox = screen.getByRole('heading', { name: 'Payment' }).parentElement!;
    expect(within(paymentBox).getByText('Awaiting Payment')).toBeVisible();
    expect(within(paymentBox).queryByText(/Paid in full/)).not.toBeInTheDocument();
    expect(within(paymentBox).queryByText(/PO Submitted/)).not.toBeInTheDocument();
  });

  it('can navigate back to the orders listing page', async () => {
    server.use(
      graphql.query('GetCustomerOrderStatuses', () =>
        HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
      ),
      graphql.query('AddressConfig', () =>
        HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
      ),
      graphql.query('GetCustomerOrder', () =>
        HttpResponse.json(buildCustomerOrderResponseWith('WHATEVER_VALUES')),
      ),
    );

    const { navigation } = renderWithProviders(<OrderDetails />, {
      preloadedState,
      initialEntries: [
        {
          state: {
            isCompanyOrder: false,
          },
        },
      ],
    });

    await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

    await userEvent.click(screen.getByText('Back to orders'));

    expect(navigation).toHaveBeenCalledWith('/orders');
  });

  it('renders the order details', async () => {
    const mikeWazowskiAddress = buildShippingAddressWith({
      first_name: 'Mike',
      last_name: 'Wazowski',
      company: 'Monsters Inc.',
      street_1: '1200 Scare Floor',
      zip: '48123',
      city: 'Monstropolis',
      state: 'Monstana',
      country: 'USA',
    });

    const screamCanister = buildProductWith({
      order_address_id: mikeWazowskiAddress.id,
      name: 'Scream Canister',
      sku: 'MI-SCREAM-001',
      quantity: 443,
      quantity_shipped: 0,
      price_ex_tax: '333.00',
      type: 'physical',
      product_options: [
        buildProductOptionWith({
          display_name: 'Size',
          display_value: 'Large',
        }),
        buildProductOptionWith({
          display_name: 'Color',
          display_value: 'Red',
        }),
      ],
    });

    server.use(
      graphql.query('GetCustomerOrderStatuses', () =>
        HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
      ),
      graphql.query('AddressConfig', () =>
        HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
      ),
      graphql.query('GetCustomerOrder', () =>
        HttpResponse.json(
          buildCustomerOrderResponseWith({
            data: {
              customerOrder: {
                money: euro,
                shippingAddress: [mikeWazowskiAddress],
                products: [screamCanister],
              },
            },
          }),
        ),
      ),
    );

    renderWithProviders(<OrderDetails />, {
      preloadedState,
      initialGlobalContext: { shoppingListEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

    const heading = await screen.findByRole('heading', { name: 'Mike Wazowski – Monsters Inc.' });
    const addressInformation = screen.getByRole('heading', {
      name: '1200 Scare Floor, Monstropolis, Monstana 48123, USA',
    });

    expect(heading).toBeVisible();
    expect(addressInformation).toBeVisible();

    expect(screen.getByText('Not shipped yet')).toBeVisible();

    expect(screen.getByText('Product')).toBeVisible();
    expect(screen.getByText('Price')).toBeVisible();
    expect(screen.getByText('Qty')).toBeVisible();
    expect(screen.getByText('Total')).toBeVisible();

    expect(screen.getByText('Scream Canister')).toBeVisible();
    expect(screen.getByText('MI-SCREAM-001')).toBeVisible();
    expect(screen.getByText('Size: Large')).toBeVisible();
    expect(screen.getByText('Color: Red')).toBeVisible();
    expect(screen.getByText('€333,00')).toBeVisible();
    expect(screen.getByText('443')).toBeVisible();
    expect(screen.getByText('€147.519,00')).toBeVisible();
  });

  it('renders multiple addresses', async () => {
    const mikeWazowskiAddress = buildShippingAddressWith({
      first_name: 'Mike',
      last_name: 'Wazowski',
      company: 'Monsters Inc.',
      street_1: '1200 Scare Floor',
      zip: '48123',
      city: 'Monstropolis',
      state: 'Monstana',
      country: 'USA',
    });

    const jamesSullivanAddress = buildShippingAddressWith({
      first_name: 'James',
      last_name: 'Sullivan',
      company: 'Monsters Inc.',
      street_1: '44 Boo Lane',
      zip: '48123',
      city: 'Salem',
      state: 'Monstana',
      country: 'USA',
    });

    const physicalProduct1 = buildProductWith({
      order_address_id: mikeWazowskiAddress.id,
      type: 'physical',
    });

    const physicalProduct2 = buildProductWith({
      order_address_id: jamesSullivanAddress.id,
      type: 'physical',
    });

    server.use(
      graphql.query('GetCustomerOrderStatuses', () =>
        HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
      ),
      graphql.query('AddressConfig', () =>
        HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
      ),
      graphql.query('GetCustomerOrder', () =>
        HttpResponse.json(
          buildCustomerOrderResponseWith({
            data: {
              customerOrder: {
                shippingAddress: [mikeWazowskiAddress, jamesSullivanAddress],
                products: [physicalProduct1, physicalProduct2],
              },
            },
          }),
        ),
      ),
    );

    renderWithProviders(<OrderDetails />, {
      preloadedState,
      initialGlobalContext: { shoppingListEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

    expect(
      await screen.findByRole('heading', { name: 'Mike Wazowski – Monsters Inc.' }),
    ).toBeVisible();
    expect(
      screen.getByRole('heading', {
        name: '1200 Scare Floor, Monstropolis, Monstana 48123, USA',
      }),
    ).toBeVisible();

    expect(screen.getByRole('heading', { name: 'James Sullivan – Monsters Inc.' })).toBeVisible();
    expect(
      screen.getByRole('heading', {
        name: '44 Boo Lane, Salem, Monstana 48123, USA',
      }),
    ).toBeVisible();
  });

  describe('when the order is not fully shipped', () => {
    it('renders a -not shipped products- section', async () => {
      const address = buildShippingAddressWith('WHATEVER_VALUES');

      const screamCanister = buildProductWith({
        order_address_id: address.id,
        name: 'Scream Canister',
        quantity: 1,
        quantity_shipped: 0,
        type: 'physical',
      });

      const laughCanister = buildProductWith({
        order_address_id: address.id,
        name: 'Laugh Canister',
        quantity: 1,
        quantity_shipped: 0,
        type: 'physical',
      });

      const doorStationPanel = buildProductWith({
        order_address_id: address.id,
        name: 'Door Station Panel',
        quantity: 1,
        quantity_shipped: 0,
        type: 'physical',
      });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  money: euro,
                  shippingAddress: [address],
                  products: [screamCanister, laughCanister, doorStationPanel],
                },
              },
            }),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(await screen.findByText('Not shipped yet')).toBeVisible();

      expect(screen.getByText('Scream Canister')).toBeVisible();
      expect(screen.getByText('Laugh Canister')).toBeVisible();
      expect(screen.getByText('Door Station Panel')).toBeVisible();
    });
  });

  describe('when part of the order is shipped', () => {
    it('renders a -shipped products- section', async () => {
      const address = buildShippingAddressWith('WHATEVER_VALUES');

      const screamCanister = buildProductWith({
        id: 577,
        order_address_id: address.id,
        name: 'Scream Canister',
        sku: 'MI-SCREAM-001',
        price_ex_tax: '333.00',
        quantity: 55,
        quantity_shipped: 55,
        product_options: [],
        type: 'physical',
      });

      const laughCanister = buildProductWith({
        id: 499,
        order_address_id: address.id,
        name: 'Laugh Canister',
        sku: 'MI-LAUGH-002',
        price_ex_tax: '123.00',
        quantity: 21,
        quantity_shipped: 21,
        product_options: [],
        type: 'physical',
      });

      const dhlShipmentOfAllLaughCanistersToAddress1 = buildShipmentWith({
        id: 1,
        date_created: '21 May 2022',
        shipping_method: 'Free Shipping',
        shipping_provider_display_name: 'DHL',
        order_address_id: address.id,
        items: [
          {
            quantity: laughCanister.quantity_shipped,
            order_product_id: laughCanister.id,
          },
        ],
      });

      const uspsShipmentOfAllScreamCanistersToAddress1 = buildShipmentWith({
        id: 2,
        date_created: '12 June 2022',
        shipping_method: 'Express Shipping',
        shipping_provider_display_name: 'USPS',
        order_address_id: address.id,
        items: [
          {
            quantity: screamCanister.quantity_shipped,
            order_product_id: screamCanister.id,
          },
        ],
      });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  money: euro,
                  shipments: [
                    dhlShipmentOfAllLaughCanistersToAddress1,
                    uspsShipmentOfAllScreamCanistersToAddress1,
                  ],
                  shippingAddress: [address, buildShippingAddressWith('WHATEVER_VALUES')],
                  products: [screamCanister, laughCanister],
                },
              },
            }),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(await screen.findByText('Shipment 1 –')).toBeVisible();
      expect(screen.getByText('shipped on May, 21, by DHL, Free Shipping')).toBeVisible();

      expect(screen.getByText('Scream Canister')).toBeVisible();
      expect(screen.getByText('MI-SCREAM-001')).toBeVisible();
      expect(screen.getByText('55')).toBeVisible();
      expect(screen.getByText('€333,00')).toBeVisible();

      expect(await screen.findByText('Shipment 2 –')).toBeVisible();
      expect(screen.getByText('shipped on June, 12, by USPS, Express Shipping')).toBeVisible();

      expect(screen.getByText('Laugh Canister')).toBeVisible();
      expect(screen.getByText('MI-LAUGH-002')).toBeVisible();
      expect(screen.getByText('21')).toBeVisible();
      expect(screen.getByText('€123,00')).toBeVisible();
    });

    describe('with the date localization flag enabled', () => {
      const originalLocation = window.location;

      afterEach(() => {
        Object.defineProperty(window, 'location', { value: originalLocation, writable: true });
      });

      const renderShippedOrderOnStorefront = async (code: string) => {
        Object.defineProperty(window, 'location', {
          value: { ...originalLocation, href: `https://store.example.com/${code}` },
          writable: true,
        });

        const address = buildShippingAddressWith('WHATEVER_VALUES');
        const laughCanister = buildProductWith({
          id: 499,
          order_address_id: address.id,
          name: 'Laugh Canister',
          quantity: 21,
          quantity_shipped: 21,
          product_options: [],
          type: 'physical',
        });
        const dhlShipment = buildShipmentWith({
          id: 1,
          date_created: '21 May 2022',
          shipping_method: 'Free Shipping',
          shipping_provider_display_name: 'DHL',
          order_address_id: address.id,
          items: [
            {
              quantity: laughCanister.quantity_shipped,
              order_product_id: laughCanister.id,
            },
          ],
        });

        server.use(
          graphql.query('GetCustomerOrderStatuses', () =>
            HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
          ),
          graphql.query('AddressConfig', () =>
            HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
          ),
          graphql.query('GetCustomerOrder', () =>
            HttpResponse.json(
              buildCustomerOrderResponseWith({
                data: {
                  customerOrder: {
                    money: euro,
                    shipments: [dhlShipment],
                    shippingAddress: [address],
                    products: [laughCanister],
                  },
                },
              }),
            ),
          ),
        );

        renderWithProviders(<OrderDetails />, {
          preloadedState: {
            ...preloadedState,
            global: buildGlobalStateWith({
              featureFlags: {
                'LOCAL-3191.B2B_multi_language': true,
                'LOCAL-3509.Translate_b2b_dates': true,
              },
              locales: [
                { code: 'en', isDefault: true, fullPath: 'https://store.example.com/' },
                { code, isDefault: false, fullPath: `https://store.example.com/${code}` },
              ],
            }),
          },
        });

        await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));
      };

      it('renders the shipment sentence with a French month name', async () => {
        await renderShippedOrderOnStorefront('fr');

        expect(await screen.findByText('shipped on 21 mai, by DHL, Free Shipping')).toBeVisible();
      });

      it('keeps the English month name for a language the portal ships no translations for', async () => {
        await renderShippedOrderOnStorefront('uk');

        expect(await screen.findByText('shipped on May, 21, by DHL, Free Shipping')).toBeVisible();
      });

      it('keeps the legacy shipment sentence on an English storefront', async () => {
        await renderShippedOrderOnStorefront('en');

        expect(await screen.findByText('shipped on May, 21, by DHL, Free Shipping')).toBeVisible();
      });
    });
  });

  describe('when the order contains digital products', () => {
    it('renders a -digital products- section', async () => {
      const digitalProduct = buildProductWith({
        name: 'Scare Floor Operations Manual (eBook)',
        sku: 'MI-EBOOK-101',
        price_ex_tax: '22.34',
        quantity: 112,
        product_options: [
          buildProductOptionWith({
            display_name: 'Format',
            display_value: 'ePub',
          }),
        ],
        type: 'digital',
      });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  money: euro,
                  products: [digitalProduct],
                },
              },
            }),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(screen.getByText('Digital products')).toBeVisible();

      expect(screen.getByText('Scare Floor Operations Manual (eBook)')).toBeVisible();
      expect(screen.getByText('MI-EBOOK-101')).toBeVisible();

      expect(screen.getByText('€22,34')).toBeVisible();
      expect(screen.getByText('112')).toBeVisible();
      expect(screen.getByText('€2.502,08')).toBeVisible();
      expect(screen.getByText('Format: ePub')).toBeVisible();
    });

    it('displays the view files link for digital products in an order', async () => {
      const digitalProduct = buildProductWith({
        name: 'Digital Product',
        sku: 'DIGI-001',
        price_ex_tax: '10.00',
        quantity: 1,
        product_options: [],
        type: 'digital',
        product_id: 1234,
      });

      const digitalNode = {
        name: '',
        downloadPageUrl: '',
        downloadFileUrls: ['cat.com', 'meow.com'],
        productEntityId: 1234,
      };

      const digitalDownloadElements = buildDigitalProductNodeWith({
        data: {
          site: {
            order: {
              consignments: {
                downloads: [
                  {
                    lineItems: {
                      edges: [{ node: { ...digitalNode } }],
                    },
                  },
                ],
              },
            },
          },
        },
      });

      server.use(
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  money: euro,
                  products: [digitalProduct],
                },
              },
            }),
          ),
        ),
        graphql.query('GetDigitalDownloadLinks', () => HttpResponse.json(digitalDownloadElements)),
      );

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(screen.getByText('Digital products')).toBeVisible();
      expect(await screen.findByText('View files')).toBeVisible();
      await userEvent.click(await screen.findByText('View files'));

      // validate if digital files dialog is opened and renders a download button for each url
      expect(screen.getByText('Files to download')).toBeVisible();

      await waitFor(() => {
        expect(screen.getAllByRole('button', { name: 'Download' })).toHaveLength(2);
      });
    });

    it('does not render the view files link for physical products and digital products with no file in an order', async () => {
      const address = buildShippingAddressWith('WHATEVER_VALUES');
      const physicalProduct = buildProductWith({
        id: 123,
        order_address_id: address.id,
        name: 'Phone',
        price_ex_tax: '100.00',
        quantity: 2,
        quantity_shipped: 2,
        type: 'physical',
      });
      const digitalProduct = buildProductWith({
        name: 'How to meow',
        price_ex_tax: '10.00',
        quantity: 1,
        product_options: [],
        type: 'digital',
      });
      const shipmentOfAllPhysicalProduct = buildShipmentWith({
        id: 2,
        shipping_method: 'Test Shipping',
        order_address_id: address.id,
        items: [
          {
            quantity: physicalProduct.quantity_shipped,
            order_product_id: physicalProduct.id,
          },
        ],
      });

      server.use(
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  money: euro,
                  products: [physicalProduct, digitalProduct],
                  shippingAddress: [address, buildShippingAddressWith('WHATEVER_VALUES')],
                  shipments: [shipmentOfAllPhysicalProduct],
                },
              },
            }),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(await screen.findByText('Phone')).toBeVisible();
      expect(await screen.findByText('How to meow')).toBeVisible();
      expect(screen.queryByText('View files')).not.toBeInTheDocument();
    });
  });

  it('renders the order summary', async () => {
    server.use(
      graphql.query('GetCustomerOrderStatuses', () =>
        HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
      ),
      graphql.query('AddressConfig', () =>
        HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
      ),
      graphql.query('GetCustomerOrder', () =>
        HttpResponse.json(
          buildCustomerOrderResponseWith({
            data: {
              customerOrder: {
                dateCreated: new Date('4 May 2025').getTime(),
                firstName: 'Mike',
                lastName: 'Wazowski',
                money: euro,
                totalTax: 13.5,
                totalExTax: 100,
                handlingCostExTax: 22.2,
                discountAmount: 37.93,
                subtotalExTax: 102,
                shippingCostExTax: 332,
              },
            },
          }),
        ),
      ),
    );

    renderWithProviders(<OrderDetails />, {
      preloadedState,
      initialGlobalContext: { shoppingListEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

    expect(screen.getByRole('heading', { name: 'Summary' })).toBeVisible();

    expect(screen.getByText('Purchased by Mike Wazowski on 4 May 2025.')).toBeVisible();

    const tax = screen.getByRole('group', { name: 'Tax' });
    expect(tax).toHaveTextContent('Tax €13,50');

    const discountAmount = screen.getByRole('group', { name: 'Discount amount' });
    expect(discountAmount).toHaveTextContent('Discount amount -€37,93');

    const subTotal = screen.getByRole('group', { name: 'Sub total' });
    expect(subTotal).toHaveTextContent('Sub total €102,00');

    const shipping = screen.getByRole('group', { name: 'Shipping' });
    expect(shipping).toHaveTextContent('Shipping €332,00');

    const handlingFee = screen.getByRole('group', { name: 'Handling Fee' });
    expect(handlingFee).toHaveTextContent('Handling Fee €22,20');

    const grandTotal = screen.getByRole('group', { name: 'Grand total' });
    expect(grandTotal).toHaveTextContent('Grand total €100,00');

    expect(screen.getByRole('button', { name: 'Re-Order' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'ADD TO SHOPPING LIST' })).toBeVisible();
  });

  it('omits the handling fee row when cost is zero', async () => {
    server.use(
      graphql.query('GetCustomerOrderStatuses', () =>
        HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
      ),
      graphql.query('AddressConfig', () =>
        HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
      ),
      graphql.query('GetCustomerOrder', () =>
        HttpResponse.json(
          buildCustomerOrderResponseWith({
            data: {
              customerOrder: {
                handlingCostExTax: 0,
              },
            },
          }),
        ),
      ),
    );

    renderWithProviders(<OrderDetails />, {
      preloadedState,
      initialGlobalContext: { shoppingListEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

    expect(screen.queryByRole('group', { name: 'Handling Fee' })).not.toBeInTheDocument();
  });

  describe('when there is no order history', () => {
    it('does not render the order history section', async () => {
      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  orderHistoryEvent: [],
                },
              },
            }),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(screen.queryByRole('heading', { name: 'History' })).not.toBeInTheDocument();
    });
  });

  describe('when there are order history events', () => {
    it('renders the order history section', async () => {
      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  orderHistoryEvent: [
                    {
                      id: 1,
                      eventType: 1,
                      status: 'Pending',
                      createdAt: getUnixTime(new Date('1 May 2025 03:44')),
                    },
                    {
                      id: 2,
                      eventType: 2,
                      status: 'Shipped',
                      createdAt: getUnixTime(new Date('4 May 2025 07:22')),
                    },
                  ],
                },
              },
            }),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(screen.getByRole('heading', { name: 'History' })).toBeVisible();

      const table = screen.getByRole('table');

      const columnHeaders = within(table).getAllByRole('columnheader');

      expect(columnHeaders[0]).toHaveTextContent('Date');
      expect(columnHeaders[1]).toHaveTextContent('Status');

      const pendingRow = within(within(table).getByRole('row', { name: /Pending/ }));

      expect(pendingRow.getByRole('cell', { name: 'Pending' })).toBeVisible();
      expect(pendingRow.getByRole('cell', { name: 'May 1 2025 @ 3:44 AM' })).toBeVisible();

      const shippedRow = within(within(table).getByRole('row', { name: /Shipped/ }));

      expect(shippedRow.getByRole('cell', { name: 'Shipped' })).toBeVisible();
      expect(shippedRow.getByRole('cell', { name: 'May 4 2025 @ 7:22 AM' })).toBeVisible();
    });
  });

  describe('when the order was paid in full', () => {
    it('renders the payment details section', async () => {
      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  dateCreated: new Date('4 May 2025').getTime(),
                  poNumber: '',
                  paymentMethod: 'Monopoly Money',
                  billingAddress: {
                    first_name: 'James',
                    last_name: 'Sullivan',
                    company: 'Monsters Inc.',
                    street_1: '1200 Scare Floor',
                    zip: '48123',
                    city: 'Monstropolis',
                    state: 'Monstana',
                    country: 'USA',
                  },
                },
              },
            }),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(screen.getByRole('heading', { name: 'Payment' })).toBeVisible();

      expect(screen.getByText('Paid in full on 4 May 2025')).toBeVisible();
      expect(screen.getByText('Payment by Monopoly Money')).toBeVisible();
      expect(screen.getByText('James Sullivan')).toBeVisible();
      expect(screen.getByText('1200 Scare Floor')).toBeVisible();
      expect(screen.getByText('Monstropolis, Monstana 48123, USA')).toBeVisible();
    });
  });

  describe('when it is a Purchase Order (includes poNumber)', () => {
    it('renders the poNumber in the header', async () => {
      vi.mocked(useParams).mockReturnValue({ id: '6696' });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  poNumber: '3405',
                },
              },
            }),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(screen.getByRole('heading', { name: 'Order #6696, 3405' })).toBeVisible();
    });

    it('renders the payment details section', async () => {
      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  poNumber: '3405',
                  dateCreated: new Date('4 May 2025').getTime(),
                },
              },
            }),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(screen.getByRole('heading', { name: 'Payment' })).toBeVisible();

      expect(screen.getByText('PO Submitted on 4 May 2025')).toBeVisible();
    });
  });

  describe('when they have navigated from MyOrders', () => {
    it('shows the next/prev buttons to navigate through orders', async () => {
      vi.mocked(useParams).mockReturnValue({ id: '1' });

      const getAllOrders = vi.fn();
      const getCustomerOrderResponse = vi.fn();

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', (query) =>
          HttpResponse.json(getCustomerOrderResponse(query)),
        ),
        graphql.query('GetCustomerOrders', ({ query }) => HttpResponse.json(getAllOrders(query))),
      );

      when(getCustomerOrderResponse)
        .calledWith(stringContainingAll('id: "1"'))
        .thenReturn(buildCustomerOrderResponseWith({ data: { customerOrder: { id: '1' } } }));

      when(getCustomerOrderResponse)
        .calledWith(stringContainingAll('id: "2"'))
        .thenReturn(buildCustomerOrderResponseWith({ data: { customerOrder: { id: '2' } } }));

      when(getCustomerOrderResponse)
        .calledWith(stringContainingAll('id: "3"'))
        .thenReturn(buildCustomerOrderResponseWith({ data: { customerOrder: { id: '3' } } }));

      when(getAllOrders)
        .calledWith(
          stringContainingAll(
            'beginDateAt: 1672531200000',
            'endDateAt: 1680307200000',
            'first: 3',
            'offset: 0',
            'orderBy: "-createdAt"',
          ),
        )
        .thenReturn(
          buildGetCustomerOrdersWith({
            data: {
              customerOrders: {
                edges: [
                  buildCustomerOrderNodeWith({ node: { orderId: '1' } }),
                  buildCustomerOrderNodeWith({ node: { orderId: '2' } }),
                  buildCustomerOrderNodeWith({ node: { orderId: '3' } }),
                ],
                totalCount: 10,
              },
            },
          }),
        );

      when(getAllOrders)
        .calledWith(
          stringContainingAll(
            'beginDateAt: 1672531200000',
            'endDateAt: 1680307200000',
            'first: 3',
            'offset: 1',
            'orderBy: "-createdAt"',
          ),
        )
        .thenReturn(
          buildGetCustomerOrdersWith({
            data: {
              customerOrders: {
                edges: [
                  buildCustomerOrderNodeWith({ node: { orderId: '2' } }),
                  buildCustomerOrderNodeWith({ node: { orderId: '3' } }),
                  buildCustomerOrderNodeWith({ node: { orderId: '4' } }),
                ],
                totalCount: 10,
              },
            },
          }),
        );

      when(getAllOrders)
        .calledWith(
          stringContainingAll(
            'beginDateAt: 1672531200000',
            'endDateAt: 1680307200000',
            'first: 3',
            'offset: 2',
            'orderBy: "-createdAt"',
          ),
        )
        .thenReturn(
          buildGetCustomerOrdersWith({
            data: {
              customerOrders: {
                edges: [
                  buildCustomerOrderNodeWith({ node: { orderId: '3' } }),
                  buildCustomerOrderNodeWith({ node: { orderId: '4' } }),
                  buildCustomerOrderNodeWith({ node: { orderId: '5' } }),
                ],
                totalCount: 10,
              },
            },
          }),
        );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [
          {
            state: {
              isCompanyOrder: false,
              currentIndex: 0,
              totalCount: 10,
              beginDateAt: new Date('2023-01-01').getTime(),
              endDateAt: new Date('2023-04-01').getTime(),
              searchParams: {
                offset: 5,
              },
            },
          },
        ],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      const navigation = await screen.findByRole('navigation', { name: 'Order 1 of 10' });

      expect(screen.getByRole('heading', { name: 'Order #1,' })).toBeVisible();

      const [prev, next] = within(navigation).getAllByRole('button');

      await userEvent.click(next);

      expect(await screen.findByRole('heading', { name: 'Order #2,' })).toBeVisible();
      expect(screen.getByRole('navigation', { name: 'Order 2 of 10' })).toBeVisible();

      await userEvent.click(next);

      expect(await screen.findByRole('heading', { name: 'Order #3,' })).toBeVisible();
      expect(screen.getByRole('navigation', { name: 'Order 3 of 10' })).toBeVisible();

      await userEvent.click(prev);

      expect(await screen.findByRole('heading', { name: 'Order #2,' })).toBeVisible();
      expect(screen.getByRole('navigation', { name: 'Order 2 of 10' })).toBeVisible();
    });

    it('honours the orderBy parameter', async () => {
      vi.mocked(useParams).mockReturnValue({ id: '1' });

      const getAllOrders = vi.fn();
      const getCustomerOrderResponse = vi.fn();

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', (query) =>
          HttpResponse.json(getCustomerOrderResponse(query)),
        ),
        graphql.query('GetCustomerOrders', ({ query }) => HttpResponse.json(getAllOrders(query))),
      );

      when(getCustomerOrderResponse)
        .calledWith(stringContainingAll('id: "1"'))
        .thenReturn(buildCustomerOrderResponseWith({ data: { customerOrder: { id: '1' } } }));

      when(getAllOrders)
        .calledWith(
          stringContainingAll(
            'beginDateAt: 1672531200000',
            'endDateAt: 1680307200000',
            'first: 3',
            'offset: 0',
            'orderBy: "status"',
          ),
        )
        .thenReturn(
          buildGetCustomerOrdersWith({
            data: {
              customerOrders: {
                edges: [
                  buildCustomerOrderNodeWith({ node: { orderId: '1' } }),
                  buildCustomerOrderNodeWith({ node: { orderId: '2' } }),
                  buildCustomerOrderNodeWith({ node: { orderId: '3' } }),
                ],
                totalCount: 10,
              },
            },
          }),
        );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialEntries: [
          {
            state: {
              isCompanyOrder: false,
              currentIndex: 0,
              totalCount: 10,
              beginDateAt: new Date('2023-01-01').getTime(),
              endDateAt: new Date('2023-04-01').getTime(),
              searchParams: {
                orderBy: 'status',
                offset: 5,
              },
            },
          },
        ],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      const navigation = await screen.findByRole('navigation', { name: 'Order 1 of 10' });

      expect(screen.getByRole('heading', { name: 'Order #1,' })).toBeVisible();

      const [prev, next] = within(navigation).getAllByRole('button');

      await waitFor(() => {
        expect(next).toBeEnabled();
      });

      expect(prev).toBeDisabled();
    });
  });

  describe('when the customer wants to re-order', () => {
    it('can re-order a single product', async () => {
      const screamCanister = buildProductWith({ name: 'Scream Canister', quantity: 2 });
      const laughCanister = buildProductWith({
        name: 'Laugh Canister',
        quantity: 1,
        product_options: [buildProductOptionWith({ product_option_id: 22, value: 'bar' })],
      });

      const createCartSimple = vi.fn();

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [screamCanister, laughCanister] } },
            }),
          ),
        ),
        graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
        graphql.mutation('createCartSimple', ({ variables }) =>
          HttpResponse.json(createCartSimple(variables)),
        ),
      );

      when(createCartSimple)
        .calledWith({
          createCartInput: {
            lineItems: [
              {
                quantity: 1,
                productEntityId: laughCanister.product_id,
                variantEntityId: laughCanister.variant_id,
                selectedOptions: {
                  multipleChoices: [],
                  textFields: [{ optionEntityId: 22, text: 'bar' }],
                },
              },
            ],
          },
        })
        .thenReturn({ data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } } });

      renderWithProviders(<OrderDetails />, { preloadedState });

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

    describe('when the order contains picklist kits', () => {
      const mockOrderWithProducts = (products: OrderProduct[]) => {
        server.use(
          graphql.query('GetCustomerOrderStatuses', () =>
            HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
          ),
          graphql.query('AddressConfig', () =>
            HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
          ),
          graphql.query('GetCustomerOrder', () =>
            HttpResponse.json(
              buildCustomerOrderResponseWith({ data: { customerOrder: { products } } }),
            ),
          ),
          graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
        );
      };

      const openReorderDialog = async () => {
        renderWithProviders(<OrderDetails />, { preloadedState });

        await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

        await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

        return screen.findByRole('dialog', { name: 'Re-Order' });
      };

      const openShoppingListDialog = async () => {
        renderWithProviders(<OrderDetails />, {
          preloadedState,
          initialGlobalContext: { shoppingListEnabled: true },
        });

        await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

        await userEvent.click(screen.getByRole('button', { name: 'ADD TO SHOPPING LIST' }));

        return screen.findByRole('dialog', { name: 'Add to shopping list' });
      };

      it('lists two ordinary lines of the same product as one row with the combined quantity', async () => {
        const firstLine = buildProductWith({
          name: 'Scream Canister',
          product_id: 70,
          variant_id: 7,
          quantity: 1,
          product_options: [],
          type: 'physical',
        });
        const secondLine = buildProductWith({
          name: 'Scream Canister',
          product_id: 70,
          variant_id: 7,
          quantity: 2,
          product_options: [],
          type: 'physical',
        });

        mockOrderWithProducts([firstLine, secondLine]);

        const dialog = await openReorderDialog();

        const rows = within(dialog).getAllByRole('group', { name: 'Scream Canister' });

        expect(rows).toHaveLength(1);
        expect(within(rows[0]).getByRole('spinbutton')).toHaveValue(3);
      });

      it.each([
        { shape: 'more standalone than picklist units', childQuantity: 1, standaloneQuantity: 2 },
        { shape: 'as many standalone as picklist units', childQuantity: 1, standaloneQuantity: 1 },
        { shape: 'fewer standalone than picklist units', childQuantity: 2, standaloneQuantity: 1 },
      ])(
        'offers the kit and only the separately purchased units at their usual price with $shape',
        async ({ childQuantity, standaloneQuantity }) => {
          const kit = buildKitWith({ id: 33, productId: 33, quantity: childQuantity });
          const freeMiningPick = buildToolWith({
            id: 34,
            name: 'Mining Pick',
            variantId: 89,
            quantity: childQuantity,
            price: '0.00',
            parentId: 33,
          });
          const paidMiningPick = buildToolWith({
            id: 35,
            name: 'Mining Pick',
            variantId: 89,
            quantity: standaloneQuantity,
            price: '1.00',
            parentId: null,
          });

          mockOrderWithProducts([kit, freeMiningPick, paidMiningPick]);

          const dialog = await openReorderDialog();

          const miningPickRows = within(dialog).getAllByRole('group', { name: 'Mining Pick' });

          expect(within(dialog).getByRole('group', { name: 'Kit 33' })).toBeInTheDocument();
          expect(miningPickRows).toHaveLength(1);
          expect(within(miningPickRows[0]).getByRole('spinbutton')).toHaveValue(standaloneQuantity);
          expect(within(miningPickRows[0]).getAllByText('$1.00').length).toBeGreaterThan(0);
          expect(within(dialog).queryByText('$0.00')).not.toBeInTheDocument();
        },
      );

      it('adds only the kit and the separately purchased units to the cart on select all', async () => {
        const kit = buildKitWith({ id: 33, productId: 33, quantity: 1 });
        const freeMiningPick = buildToolWith({
          id: 34,
          name: 'Mining Pick',
          variantId: 89,
          quantity: 1,
          price: '0.00',
          parentId: 33,
        });
        const paidMiningPick = buildToolWith({
          id: 35,
          name: 'Mining Pick',
          variantId: 89,
          quantity: 2,
          price: '1.00',
          parentId: null,
        });
        const createCartSimple = vi.fn();

        mockOrderWithProducts([kit, freeMiningPick, paidMiningPick]);
        server.use(
          graphql.mutation('createCartSimple', ({ variables }) =>
            HttpResponse.json(createCartSimple(variables)),
          ),
        );
        when(createCartSimple)
          .calledWith({
            createCartInput: {
              lineItems: [
                {
                  quantity: 1,
                  productEntityId: kit.product_id,
                  variantEntityId: kit.variant_id,
                  selectedOptions: { multipleChoices: [], textFields: [] },
                },
                {
                  quantity: 2,
                  productEntityId: paidMiningPick.product_id,
                  variantEntityId: paidMiningPick.variant_id,
                  selectedOptions: { multipleChoices: [], textFields: [] },
                },
              ],
            },
          })
          .thenReturn({ data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } } });

        await openReorderDialog();

        const checkboxes = await screen.findAllByRole('checkbox');

        await userEvent.click(checkboxes[0]); // Select all checkbox

        await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

        expect(await screen.findByText('Products are added to cart')).toBeVisible();
      });

      it('does not offer the bundled child when adding to a shopping list', async () => {
        mockOrderWithProducts([
          buildKitWith({ id: 33, productId: 33, quantity: 1 }),
          buildToolWith({
            id: 34,
            name: 'Mining Pick',
            variantId: 89,
            quantity: 1,
            price: '0.00',
            parentId: 33,
          }),
          buildToolWith({
            id: 35,
            name: 'Mining Pick',
            variantId: 89,
            quantity: 2,
            price: '1.00',
            parentId: null,
          }),
        ]);

        const dialog = await openShoppingListDialog();

        const miningPickRows = within(dialog).getAllByRole('group', { name: 'Mining Pick' });

        expect(within(dialog).getByRole('group', { name: 'Kit 33' })).toBeInTheDocument();
        expect(miningPickRows).toHaveLength(1);
        expect(within(miningPickRows[0]).getByRole('spinbutton')).toHaveValue(2);
      });

      it('hides the free children of several kits and keeps every separate purchase', async () => {
        mockOrderWithProducts([
          buildKitWith({ id: 1, productId: 10, quantity: 1 }),
          buildToolWith({
            id: 2,
            name: 'Mining Pick',
            variantId: 89,
            quantity: 1,
            price: '0.00',
            parentId: 1,
          }),
          buildKitWith({ id: 3, productId: 11, quantity: 2 }),
          buildToolWith({
            id: 4,
            name: 'Mining Axe',
            variantId: 90,
            quantity: 2,
            price: '0.00',
            parentId: 3,
          }),
          buildToolWith({
            id: 5,
            name: 'Mining Pick',
            variantId: 89,
            quantity: 2,
            price: '1.00',
            parentId: null,
          }),
          buildToolWith({
            id: 6,
            name: 'Mining Axe',
            variantId: 90,
            quantity: 3,
            price: '2.00',
            parentId: null,
          }),
        ]);

        const dialog = await openReorderDialog();

        const [pickRow] = within(dialog).getAllByRole('group', { name: 'Mining Pick' });
        const [axeRow] = within(dialog).getAllByRole('group', { name: 'Mining Axe' });

        expect(within(dialog).getAllByRole('group', { name: 'Mining Pick' })).toHaveLength(1);
        expect(within(dialog).getAllByRole('group', { name: 'Mining Axe' })).toHaveLength(1);
        expect(within(pickRow).getByRole('spinbutton')).toHaveValue(2);
        expect(within(axeRow).getByRole('spinbutton')).toHaveValue(3);
      });

      it('keeps two lines of the same kit with different picklist choices as separate rows', async () => {
        const pickChoice = buildProductOptionWith({ product_option_id: 501, value: '601' });
        const axeChoice = buildProductOptionWith({ product_option_id: 501, value: '602' });
        const kitSku = faker.string.alphanumeric(10);

        mockOrderWithProducts([
          buildProductWith({
            ...buildKitWith({ id: 1, productId: 10, quantity: 1 }),
            name: 'Pickle Kit',
            sku: kitSku,
            product_options: [pickChoice],
          }),
          buildProductWith({
            ...buildKitWith({ id: 3, productId: 10, quantity: 2 }),
            name: 'Pickle Kit',
            sku: kitSku,
            product_options: [axeChoice],
          }),
        ]);

        const dialog = await openReorderDialog();

        const kitRows = within(dialog).getAllByRole('group', { name: 'Pickle Kit' });

        expect(kitRows).toHaveLength(2);
        expect(within(kitRows[0]).getByRole('spinbutton')).toHaveValue(1);
        expect(within(kitRows[1]).getByRole('spinbutton')).toHaveValue(2);
      });

      it('flags the row that exceeds the maximum quantity when two rows of the same kit share a sku', async () => {
        const kitSku = faker.string.alphanumeric(10);
        const maxQuantity = 3;
        const createCartSimple = vi.fn();
        const pickChoice = buildProductOptionWith({ product_option_id: 501, value: '601' });
        const axeChoice = buildProductOptionWith({ product_option_id: 501, value: '602' });
        const withinMaxQuantity = {
          ...buildProductWith({
            ...buildKitWith({ id: 1, productId: 10, quantity: 1 }),
            name: 'Pickle Kit',
            sku: kitSku,
            product_options: [pickChoice],
          }),
          isVisible: true,
        };
        const aboveMaxQuantity = {
          ...buildProductWith({
            ...buildKitWith({ id: 3, productId: 10, quantity: maxQuantity + 2 }),
            name: 'Pickle Kit',
            sku: kitSku,
            product_options: [axeChoice],
          }),
          isVisible: true,
        };

        mockOrderWithProducts([withinMaxQuantity, aboveMaxQuantity]);
        server.use(
          graphql.query('GetVariantInfoBySkus', () =>
            HttpResponse.json(
              buildVariantInfoResponseWith({
                data: {
                  variantSku: [
                    buildVariantInfoWith({
                      variantSku: kitSku,
                      isStock: '0',
                      minQuantity: 0,
                      maxQuantity,
                    }),
                  ],
                },
              }),
            ),
          ),
          graphql.mutation('createCartSimple', ({ variables }) =>
            HttpResponse.json(createCartSimple(variables)),
          ),
        );

        const dialog = await openReorderDialog();

        const [firstRow, secondRow] = within(dialog).getAllByRole('group', { name: 'Pickle Kit' });

        await userEvent.click(within(firstRow).getByRole('checkbox'));
        await userEvent.click(within(secondRow).getByRole('checkbox'));
        await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

        expect(await within(secondRow).findByText(`Max Quantity ${maxQuantity}`)).toBeVisible();
        expect(within(firstRow).queryByText(`Max Quantity ${maxQuantity}`)).not.toBeInTheDocument();
        expect(createCartSimple).not.toHaveBeenCalled();
      });

      it('keeps a bundled line visible when its parent kit is not part of the order', async () => {
        mockOrderWithProducts([
          buildToolWith({
            id: 2,
            name: 'Mining Pick',
            variantId: 89,
            quantity: 1,
            price: '0.00',
            parentId: 999,
          }),
        ]);

        const dialog = await openReorderDialog();

        expect(within(dialog).getAllByRole('group', { name: 'Mining Pick' })).toHaveLength(1);
      });

      it('keeps the bundled child as its own line on the order page', async () => {
        const address = buildShippingAddressWith('WHATEVER_VALUES');
        const kit = buildProductWith({
          ...buildKitWith({ id: 33, productId: 33, quantity: 1 }),
          order_address_id: address.id,
          quantity_shipped: 0,
        });
        const freeMiningPick = buildProductWith({
          ...buildToolWith({
            id: 34,
            name: 'Free Mining Pick',
            variantId: 89,
            quantity: 2,
            price: '0.00',
            parentId: 33,
          }),
          order_address_id: address.id,
          quantity_shipped: 1,
        });
        const shipment = buildShipmentWith({
          order_address_id: address.id,
          items: [{ order_product_id: freeMiningPick.id, quantity: 1 }],
        });

        server.use(
          graphql.query('GetCustomerOrderStatuses', () =>
            HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
          ),
          graphql.query('AddressConfig', () =>
            HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
          ),
          graphql.query('GetCustomerOrder', () =>
            HttpResponse.json(
              buildCustomerOrderResponseWith({
                data: {
                  customerOrder: {
                    money: euro,
                    shippingAddress: [address],
                    shipments: [shipment],
                    products: [kit, freeMiningPick],
                  },
                },
              }),
            ),
          ),
        );

        renderWithProviders(<OrderDetails />, { preloadedState });

        await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

        // Shipped section lists the child that went out alone, the kit still waits to ship.
        expect(await screen.findByText('Not shipped yet')).toBeVisible();
        expect(screen.getAllByText('Free Mining Pick')).toHaveLength(2);
        expect(screen.getByText('Kit 33')).toBeVisible();
      });
    });

    it('can adjust the quantity of a product', async () => {
      const screamCanister = buildProductWith({
        name: 'Scream Canister',
        quantity: 1,
        product_options: [],
      });

      const createCartSimple = vi.fn();

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [screamCanister] } },
            }),
          ),
        ),
        graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
        graphql.mutation('createCartSimple', ({ variables }) =>
          HttpResponse.json(createCartSimple(variables)),
        ),
      );

      when(createCartSimple)
        .calledWith({
          createCartInput: {
            lineItems: [
              {
                quantity: 2,
                productEntityId: screamCanister.product_id,
                variantEntityId: screamCanister.variant_id,
                selectedOptions: { multipleChoices: [], textFields: [] },
              },
            ],
          },
        })
        .thenReturn({ data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } } });

      renderWithProviders(<OrderDetails />, { preloadedState });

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
      const screamCanister = buildProductWith({
        name: 'Scream Canister',
        quantity: 2,
        product_options: [],
      });
      const laughCanister = buildProductWith({
        name: 'Laugh Canister',
        quantity: 1,
        product_options: [],
      });

      const createCartSimple = vi.fn();

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [screamCanister, laughCanister] } },
            }),
          ),
        ),
        graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
        graphql.mutation('createCartSimple', ({ variables }) =>
          HttpResponse.json(createCartSimple(variables)),
        ),
      );

      when(createCartSimple)
        .calledWith({
          createCartInput: {
            lineItems: [
              {
                quantity: 2,
                productEntityId: screamCanister.product_id,
                variantEntityId: screamCanister.variant_id,
                selectedOptions: { multipleChoices: [], textFields: [] },
              },
              {
                quantity: 1,
                productEntityId: laughCanister.product_id,
                variantEntityId: laughCanister.variant_id,
                selectedOptions: { multipleChoices: [], textFields: [] },
              },
            ],
          },
        })
        .thenReturn({ data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } } });

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const checkboxes = await screen.findAllByRole('checkbox');

      await userEvent.click(checkboxes[0]); // Select all checkbox

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('Products are added to cart')).toBeVisible();
      });

      expect(window.b2b.callbacks.dispatchEvent).toHaveBeenCalledWith('on-cart-created', {
        cartId: 'foo-bar',
      });
    });

    it('shows a warning if no product is selected', async () => {
      const screamCanister = buildProductWith({ name: 'Scream Canister', quantity: 2 });
      const laughCanister = buildProductWith({ name: 'Laugh Canister', quantity: 1 });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [screamCanister, laughCanister] } },
            }),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('Please select at least one item')).toBeVisible();
      });
    });
  });

  describe('when the customer wants to re-order - backend validation enabled', () => {
    const preloadedState = {
      company: buildCompanyStateWith({
        customer: {
          role: CustomerRole.B2C,
        },
      }),
      storeInfo: buildStoreInfoStateWith({ timeFormat: { display: 'j F Y' } }),
      global: buildGlobalStateWith({
        backorderEnabled: true,
      }),
    };

    it('can re-order a single product', async () => {
      const screamCanister = buildProductWith({ name: 'Scream Canister', quantity: 2 });
      const laughCanister = buildProductWith({
        product_id: 123,
        variant_id: 456,
        name: 'Laugh Canister',
        quantity: 1,
        product_options: [buildProductOptionWith({ product_option_id: 22, value: 'bar' })],
      });

      const createCartSimple = vi.fn();

      const validateProducts = when(vi.fn())
        .calledWith({
          productId: 123,
          variantId: 456,
          quantity: 1,
          productOptions: [{ optionId: 22, optionValue: 'bar' }],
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
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [screamCanister, laughCanister] } },
            }),
          ),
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
                productEntityId: laughCanister.product_id,
                variantEntityId: laughCanister.variant_id,
                selectedOptions: {
                  multipleChoices: [],
                  textFields: [{ optionEntityId: 22, text: 'bar' }],
                },
              },
            ],
          },
        })
        .thenReturn({ data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } } });

      renderWithProviders(<OrderDetails />, { preloadedState });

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
      const laughCanister = buildProductWith({
        product_id: 123,
        variant_id: 456,
        name: 'Laugh Canister',
        quantity: 1,
        product_options: [],
      });

      const validateProducts = when(vi.fn())
        .calledWith({
          productId: 123,
          variantId: 456,
          quantity: 1,
          productOptions: [],
          target: 'CART',
        })
        .thenReturn({
          data: {
            validateProduct: {
              errorCode: 'OOS',
              responseType: 'ERROR',
              message: 'A message from the backend',
              product: { availableToSell: 7 },
            },
          },
        });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [laughCanister] } },
            }),
          ),
        ),
        graphql.query('ValidateProduct', ({ variables }) =>
          HttpResponse.json(validateProducts(variables)),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState });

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

      expect(within(dialog).getByText('Only 7 available')).toBeVisible();

      expect(window.b2b.callbacks.dispatchEvent).not.toHaveBeenCalled();
    });

    it('shows a snackbar when all selected products return validation warnings', async () => {
      const laughCanister = buildProductWith({
        product_id: 123,
        variant_id: 456,
        name: 'Laugh Canister',
        quantity: 1,
        product_options: [],
      });

      const validateProducts = when(vi.fn())
        .calledWith({
          productId: 123,
          variantId: 456,
          quantity: 1,
          productOptions: [],
          target: 'CART',
        })
        .thenReturn({
          data: {
            validateProduct: {
              responseType: 'WARNING',
              message: 'A warning message from the backend',
            },
          },
        });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [laughCanister] } },
            }),
          ),
        ),
        graphql.query('ValidateProduct', ({ variables }) =>
          HttpResponse.json(validateProducts(variables)),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const dialog = await screen.findByRole('dialog', { name: 'Re-Order' });

      await userEvent.click(within(dialog).getAllByRole('checkbox')[0]);

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(
          screen.getByText(
            'There was an issue with adding products to the cart. Please check the errors below.',
          ),
        ).toBeVisible();
      });

      expect(
        screen.queryByText('Some items were not added to the cart. Please adjust quantities.'),
      ).not.toBeInTheDocument();

      expect(within(dialog).getByText('A warning message from the backend')).toBeVisible();

      expect(window.b2b.callbacks.dispatchEvent).not.toHaveBeenCalled();
    });

    it('shows banner and only-available line when one product fails validation and another succeeds', async () => {
      const screamCanister = buildProductWith({
        name: 'Scream Canister',
        quantity: 2,
        product_id: 999,
        variant_id: 100,
        product_options: [],
      });
      const laughCanister = buildProductWith({
        product_id: 123,
        variant_id: 456,
        name: 'Laugh Canister',
        quantity: 1,
        product_options: [],
      });

      const createCartSimple = vi.fn();

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [screamCanister, laughCanister] } },
            }),
          ),
        ),
        graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
        graphql.mutation('createCartSimple', ({ variables }) =>
          HttpResponse.json(createCartSimple(variables)),
        ),
        graphql.query('ValidateProduct', ({ variables }) => {
          const v = variables as { variantId: number };
          if (v.variantId === 456) {
            return HttpResponse.json({
              data: {
                validateProduct: {
                  errorCode: 'OOS',
                  responseType: 'ERROR',
                  message: '',
                  product: { availableToSell: 2 },
                },
              },
            });
          }
          return HttpResponse.json({
            data: {
              validateProduct: {
                responseType: 'SUCCESS',
                message: '',
              },
            },
          });
        }),
      );

      when(createCartSimple)
        .calledWith({
          createCartInput: {
            lineItems: [
              {
                quantity: 2,
                productEntityId: 999,
                variantEntityId: 100,
                selectedOptions: {
                  multipleChoices: [],
                  textFields: [],
                },
              },
            ],
          },
        })
        .thenReturn({ data: { cart: { createCart: { cart: { entityId: 'partial-cart' } } } } });

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const dialog = await screen.findByRole('dialog', { name: 'Re-Order' });

      await userEvent.click(within(dialog).getAllByRole('checkbox')[0]);

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(
          screen.getByText('Some items were not added to the cart. Please adjust quantities.'),
        ).toBeVisible();
      });

      const laughGroup = within(dialog).getByRole('group', { name: 'Laugh Canister' });
      expect(within(laughGroup).getByText('Only 2 available')).toBeVisible();

      await waitFor(() => {
        expect(
          screen.getByText('1 Product was added to the cart.', { exact: false }),
        ).toBeVisible();
      });

      expect(window.b2b.callbacks.dispatchEvent).toHaveBeenCalledWith('on-cart-created', {
        cartId: 'partial-cart',
      });
    });

    it('displays an error when a network error occurs', async () => {
      const laughCanister = buildProductWith({
        product_id: 123,
        variant_id: 456,
        name: 'Laugh Canister',
        quantity: 1,
        product_options: [],
      });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [laughCanister] } },
            }),
          ),
        ),
        graphql.query('ValidateProduct', () => HttpResponse.error()),
      );

      renderWithProviders(<OrderDetails />, { preloadedState });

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

      expect(
        screen.queryByText('Some items were not added to the cart. Please adjust quantities.'),
      ).not.toBeInTheDocument();

      expect(within(dialog).getByText('Add failed, try again.')).toBeVisible();
    });

    it('can adjust the quantity of a product', async () => {
      const screamCanister = buildProductWith({
        product_id: 123,
        variant_id: 456,
        name: 'Scream Canister',
        quantity: 1,
        product_options: [],
      });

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
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [screamCanister] } },
            }),
          ),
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
                productEntityId: screamCanister.product_id,
                variantEntityId: screamCanister.variant_id,
                selectedOptions: { multipleChoices: [], textFields: [] },
              },
            ],
          },
        })
        .thenReturn({ data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } } });

      renderWithProviders(<OrderDetails />, { preloadedState });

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
      const screamCanister = buildProductWith({
        name: 'Scream Canister',
        quantity: 2,
        product_options: [],
      });
      const laughCanister = buildProductWith({
        name: 'Laugh Canister',
        quantity: 1,
        product_options: [],
      });

      const createCartSimple = vi.fn();
      const validateProducts = when(vi.fn())
        .calledWith({
          productId: laughCanister.product_id,
          variantId: laughCanister.variant_id,
          quantity: 1,
          productOptions: [],
          target: 'CART',
        })
        .thenReturn({ data: { validateProduct: { responseType: 'SUCCESS', message: '' } } });

      when(validateProducts)
        .calledWith({
          productId: screamCanister.product_id,
          variantId: screamCanister.variant_id,
          quantity: 2,
          productOptions: [],
          target: 'CART',
        })
        .thenReturn({ data: { validateProduct: { responseType: 'SUCCESS', message: '' } } });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [screamCanister, laughCanister] } },
            }),
          ),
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
                productEntityId: screamCanister.product_id,
                variantEntityId: screamCanister.variant_id,
                selectedOptions: { multipleChoices: [], textFields: [] },
              },
              {
                quantity: 1,
                productEntityId: laughCanister.product_id,
                variantEntityId: laughCanister.variant_id,
                selectedOptions: { multipleChoices: [], textFields: [] },
              },
            ],
          },
        })
        .thenReturn({ data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } } });

      renderWithProviders(<OrderDetails />, { preloadedState });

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
      const productWithError = buildProductWith({
        name: 'Product with Error',
        quantity: 2,
        product_options: [],
      });

      const productWithWarning = buildProductWith({
        name: 'Product with Warning',
        quantity: 2,
        product_options: [],
      });

      const laughCanister = buildProductWith({
        name: 'Laugh Canister',
        quantity: 1,
        product_options: [],
      });

      const createCartSimple = vi.fn();
      const validateProducts = when(vi.fn())
        .calledWith({
          productId: laughCanister.product_id,
          variantId: laughCanister.variant_id,
          quantity: 1,
          productOptions: [],
          target: 'CART',
        })
        .thenReturn({ data: { validateProduct: { responseType: 'SUCCESS', message: '' } } });

      when(validateProducts)
        .calledWith({
          productId: productWithWarning.product_id,
          variantId: productWithWarning.variant_id,
          quantity: 2,
          productOptions: [],
          target: 'CART',
        })
        .thenReturn({
          data: {
            validateProduct: {
              responseType: 'WARNING',
              message: 'A warning message from the backend',
            },
          },
        });

      when(validateProducts)
        .calledWith({
          productId: productWithError.product_id,
          variantId: productWithError.variant_id,
          quantity: 2,
          productOptions: [],
          target: 'CART',
        })
        .thenReturn({
          data: {
            validateProduct: {
              responseType: 'ERROR',
              message: 'An error message from the backend',
              errorCode: 'OOS',
              product: { availableToSell: 5 },
            },
          },
        });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: { products: [productWithError, productWithWarning, laughCanister] },
              },
            }),
          ),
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
                productEntityId: laughCanister.product_id,
                variantEntityId: laughCanister.variant_id,
                selectedOptions: { multipleChoices: [], textFields: [] },
              },
            ],
          },
        })
        .thenReturn({ data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } } });

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const dialog = await screen.findByRole('dialog', { name: 'Re-Order' });

      const checkboxes = await within(dialog).findAllByRole('checkbox');

      await userEvent.click(checkboxes[0]); // Select all checkbox

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('1 Product was added to the cart.')).toBeVisible();
      });

      expect(
        screen.getByText('Some items were not added to the cart. Please adjust quantities.'),
      ).toBeVisible();

      expect(window.b2b.callbacks.dispatchEvent).toHaveBeenCalledWith('on-cart-created', {
        cartId: 'foo-bar',
      });

      expect(dialog).toBeVisible();

      const groupWithError = within(dialog).getByRole('group', { name: 'Product with Error' });

      expect(within(groupWithError).getByRole('checkbox')).toBeChecked();
      expect(within(groupWithError).getByText('Only 5 available')).toBeVisible();

      const groupWithWarning = within(dialog).getByRole('group', { name: 'Product with Warning' });
      expect(within(groupWithWarning).getByRole('checkbox')).toBeChecked();
      expect(
        within(groupWithWarning).getByText('A warning message from the backend'),
      ).toBeVisible();

      const groupWithLaughCanister = within(dialog).getByRole('group', { name: 'Laugh Canister' });
      expect(within(groupWithLaughCanister).getByRole('checkbox')).not.toBeChecked();
    });

    it('shows a warning if no product is selected', async () => {
      const screamCanister = buildProductWith({ name: 'Scream Canister', quantity: 2 });
      const laughCanister = buildProductWith({ name: 'Laugh Canister', quantity: 1 });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [screamCanister, laughCanister] } },
            }),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('Please select at least one item')).toBeVisible();
      });
    });
  });

  describe('when the customer wants to add to a shopping list', () => {
    it('can add a single product to an existing shopping list', async () => {
      const screamCanister = buildProductWith({ name: 'Scream Canister', quantity: 2 });
      const laughCanister = buildProductWith({
        name: 'Laugh Canister',
        quantity: 2,
        product_id: 123,
        variant_id: 456,
        product_options: [buildProductOptionWith({ product_option_id: 22, value: 'bar' })],
      });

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
                      optionId: 'attribute[22]',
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
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [screamCanister, laughCanister] } },
            }),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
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
      const screamCanister = buildProductWith({ name: 'Scream Canister', quantity: 2 });
      const laughCanister = buildProductWith({
        name: 'Laugh Canister',
        quantity: 2,
        product_id: 123,
        variant_id: 456,
        product_options: [buildProductOptionWith({ product_option_id: 22, value: 'bar' })],
      });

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
                      optionId: 'attribute[22]',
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
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [screamCanister, laughCanister] } },
            }),
          ),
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
      const screamCanister = buildProductWith({ name: 'Scream Canister', quantity: 2 });
      const laughCanister = buildProductWith({
        name: 'Laugh Canister',
        quantity: 1,
        product_id: 123,
        variant_id: 456,
        product_options: [buildProductOptionWith({ product_option_id: 22, value: 'bar' })],
      });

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
                      optionId: 'attribute[22]',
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
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [screamCanister, laughCanister] } },
            }),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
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
      const screamCanister = buildProductWith({
        name: 'Scream Canister',
        quantity: 2,
        product_id: 789,
        variant_id: 1011,
        product_options: [],
      });
      const laughCanister = buildProductWith({
        name: 'Laugh Canister',
        quantity: 1,
        product_id: 123,
        variant_id: 456,
        product_options: [],
      });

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
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [screamCanister, laughCanister] } },
            }),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState,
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

    it('can add all products in one go', async () => {
      const screamCanister = buildProductWith({
        name: 'Scream Canister',
        quantity: 2,
        product_options: [],
      });
      const laughCanister = buildProductWith({
        name: 'Laugh Canister',
        quantity: 1,
        product_options: [],
      });

      const createCartSimple = vi.fn();

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [screamCanister, laughCanister] } },
            }),
          ),
        ),
        graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
        graphql.mutation('createCartSimple', ({ variables }) =>
          HttpResponse.json(createCartSimple(variables)),
        ),
      );

      when(createCartSimple)
        .calledWith({
          createCartInput: {
            lineItems: [
              {
                quantity: 2,
                productEntityId: screamCanister.product_id,
                variantEntityId: screamCanister.variant_id,
                selectedOptions: { multipleChoices: [], textFields: [] },
              },
              {
                quantity: 1,
                productEntityId: laughCanister.product_id,
                variantEntityId: laughCanister.variant_id,
                selectedOptions: { multipleChoices: [], textFields: [] },
              },
            ],
          },
        })
        .thenReturn({ data: { cart: { createCart: { cart: { entityId: 'foo-bar' } } } } });

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const checkboxes = await screen.findAllByRole('checkbox');

      await userEvent.click(checkboxes[0]); // Select all checkbox

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('Products are added to cart')).toBeVisible();
      });

      expect(window.b2b.callbacks.dispatchEvent).toHaveBeenCalledWith('on-cart-created', {
        cartId: 'foo-bar',
      });
    });

    it('shows a warning if no product is selected', async () => {
      const screamCanister = buildProductWith({ name: 'Scream Canister', quantity: 2 });
      const laughCanister = buildProductWith({ name: 'Laugh Canister', quantity: 1 });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [screamCanister, laughCanister] } },
            }),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('Please select at least one item')).toBeVisible();
      });
    });
  });

  describe('when reorder ATS validation is gated behind backorder flags', () => {
    const variantSku = 'REORDER-ATS-SKU';

    const basePreloadedState = {
      company: buildCompanyStateWith({
        customer: {
          role: CustomerRole.B2C,
        },
      }),
      storeInfo: buildStoreInfoStateWith({ timeFormat: { display: 'j F Y' } }),
    };

    const buildVisibleReorderProduct = () => ({
      ...buildProductWith({
        name: 'Tracked Product',
        sku: variantSku,
        quantity: 1,
        product_options: [],
      }),
      isVisible: true,
    });

    it('does not show ATS helper when backorders are disabled', async () => {
      const product = buildVisibleReorderProduct();

      const variantInfo = buildVariantInfoWith({
        variantSku,
        inventoryTracking: 'variant',
        isStock: '0',
        stock: 100,
        minQuantity: 0,
        maxQuantity: 0,
      });

      const createCartSimple = vi.fn();
      const validateProductHandler = vi.fn();

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [product] } },
            }),
          ),
        ),
        graphql.query('GetVariantInfoBySkus', ({ query }) => {
          if (query.includes(`"${variantSku}"`)) {
            return HttpResponse.json(
              buildVariantInfoResponseWith({ data: { variantSku: [variantInfo] } }),
            );
          }

          return HttpResponse.json(buildVariantInfoResponseWith({ data: { variantSku: [] } }));
        }),
        graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
        graphql.mutation('createCartSimple', ({ variables }) =>
          HttpResponse.json(createCartSimple(variables)),
        ),
        graphql.query('ValidateProduct', () => {
          validateProductHandler();
          return HttpResponse.json({
            data: { validateProduct: { responseType: 'SUCCESS', message: '' } },
          });
        }),
      );

      when(createCartSimple)
        .calledWith({
          createCartInput: {
            lineItems: [
              {
                quantity: 5,
                productEntityId: product.product_id,
                variantEntityId: product.variant_id,
                selectedOptions: { multipleChoices: [], textFields: [] },
              },
            ],
          },
        })
        .thenReturn({ data: { cart: { createCart: { cart: { entityId: 'cart-1' } } } } });

      renderWithProviders(<OrderDetails />, {
        preloadedState: {
          ...basePreloadedState,
          global: buildGlobalStateWith({
            backorderEnabled: false,
          }),
        },
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const dialog = await screen.findByRole('dialog', { name: 'Re-Order' });
      const productGroup = within(dialog).getByRole('group', { name: 'Tracked Product' });

      await userEvent.click(within(productGroup).getByRole('checkbox'));

      await userEvent.type(within(productGroup).getByRole('spinbutton'), '5', {
        initialSelectionStart: 0,
        initialSelectionEnd: Infinity,
      });

      expect(within(dialog).queryByText('Only 0 available')).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      await waitFor(() => {
        expect(screen.getByText('Products are added to cart')).toBeVisible();
      });

      expect(validateProductHandler).not.toHaveBeenCalled();
    });

    it('shows ATS helper when backorders are enabled', async () => {
      const product = buildVisibleReorderProduct();

      const variantInfo = buildVariantInfoWith({
        variantSku,
        inventoryTracking: 'variant',
        availableToSell: 2,
        unlimitedBackorder: false,
        isStock: '1',
        stock: 2,
        minQuantity: 0,
        maxQuantity: 0,
      });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [product] } },
            }),
          ),
        ),
        graphql.query('GetVariantInfoBySkus', ({ query }) => {
          if (query.includes(`"${variantSku}"`)) {
            return HttpResponse.json(
              buildVariantInfoResponseWith({ data: { variantSku: [variantInfo] } }),
            );
          }

          return HttpResponse.json(buildVariantInfoResponseWith({ data: { variantSku: [] } }));
        }),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState: {
          ...basePreloadedState,
          global: buildGlobalStateWith({
            backorderEnabled: true,
          }),
        },
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const dialog = await screen.findByRole('dialog', { name: 'Re-Order' });
      const productGroup = within(dialog).getByRole('group', { name: 'Tracked Product' });

      await userEvent.type(within(productGroup).getByRole('spinbutton'), '5', {
        initialSelectionStart: 0,
        initialSelectionEnd: Infinity,
      });

      await waitFor(() => {
        expect(within(dialog).getByText('Only 2 available')).toBeVisible();
      });
    });
  });

  describe('when backorder messaging is enabled in add to shopping list dialog', () => {
    const variantSku = 'ORDER-SKU-001';
    const productName = 'Cast Iron Skillet';

    const backorderPreloadedState = {
      company: buildCompanyStateWith({
        customer: {
          role: CustomerRole.B2C,
        },
      }),
      storeInfo: buildStoreInfoStateWith({ timeFormat: { display: 'j F Y' } }),
      global: buildGlobalStateWith({
        backorderEnabled: true,
        backorderDisplaySettings: {
          showQuantityOnBackorder: true,
          showQuantityOnHand: true,
          showBackorderMessage: true,
          showDefaultShippingExpectationPrompt: false,
          defaultShippingExpectationPrompt: '',
        },
      }),
    };

    const setupAddToShoppingListModal = () => {
      const skillet = {
        ...buildProductWith({
          name: productName,
          sku: variantSku,
          quantity: 2,
          product_options: [],
        }),
        isVisible: true,
      };

      const variantInfo = buildVariantInfoWith({
        variantSku,
        inventoryTracking: 'variant',
        availableToSell: 10,
        unlimitedBackorder: false,
        totalOnHand: 9,
        backorderMessage: 'Lead time: 2-4 weeks',
      });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [skillet] } },
            }),
          ),
        ),
        graphql.query('GetVariantInfoBySkus', ({ query }) => {
          if (query.includes(`"${variantSku}"`)) {
            return HttpResponse.json(
              buildVariantInfoResponseWith({ data: { variantSku: [variantInfo] } }),
            );
          }

          return HttpResponse.json(buildVariantInfoResponseWith({ data: { variantSku: [] } }));
        }),
      );
    };

    it('shows backorder prompts when qty exceeds on hand', async () => {
      setupAddToShoppingListModal();

      renderWithProviders(<OrderDetails />, {
        preloadedState: backorderPreloadedState,
        initialGlobalContext: { shoppingListEnabled: true },
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'ADD TO SHOPPING LIST' }));

      const dialog = await screen.findByRole('dialog', { name: 'Add to shopping list' });
      const productGroup = within(dialog).getByRole('group', { name: productName });
      const quantityInput = within(productGroup).getByRole('spinbutton');

      await userEvent.type(quantityInput, '10', {
        initialSelectionStart: 0,
        initialSelectionEnd: Infinity,
      });

      await waitFor(() => {
        expect(within(dialog).getByText('9 ready to ship')).toBeVisible();
      });
      expect(within(dialog).getByText('1 will be backordered')).toBeVisible();
      expect(within(dialog).getByText('Lead time: 2-4 weeks')).toBeVisible();
      expect(quantityInput.closest('.MuiTextField-root')).not.toHaveClass('Mui-error');
    });

    it('hides backorder lines when messaging is disabled', async () => {
      setupAddToShoppingListModal();

      renderWithProviders(<OrderDetails />, {
        preloadedState,
        initialGlobalContext: { shoppingListEnabled: true },
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'ADD TO SHOPPING LIST' }));

      const dialog = await screen.findByRole('dialog', { name: 'Add to shopping list' });
      const productGroup = within(dialog).getByRole('group', { name: productName });
      const quantityInput = within(productGroup).getByRole('spinbutton');

      await userEvent.type(quantityInput, '10', {
        initialSelectionStart: 0,
        initialSelectionEnd: Infinity,
      });

      await waitFor(() => {
        expect(within(dialog).getByText(productName)).toBeVisible();
      });
      expect(
        within(dialog).queryByText('will be backordered', { exact: false }),
      ).not.toBeInTheDocument();
    });
  });

  describe('when the order has backordered items', () => {
    const backorderPreloadedState = {
      company: buildCompanyStateWith({
        customer: {
          role: CustomerRole.B2C,
        },
      }),
      storeInfo: buildStoreInfoStateWith({ timeFormat: { display: 'j F Y' } }),
      global: buildGlobalStateWith({
        backorderEnabled: true,
        backorderDisplaySettings: {
          showQuantityOnBackorder: true,
          showQuantityOnHand: true,
          showBackorderMessage: true,
          showDefaultShippingExpectationPrompt: true,
          defaultShippingExpectationPrompt: '',
        },
      }),
    };

    const buildBackorderHistoryResponse = (
      lineItems: Array<{
        entityId: number;
        backorderedQuantity: number;
        backorderMessage?: string;
      }>,
      backorderShippingExpectationMessage: string | null = null,
    ) => ({
      data: {
        site: {
          order: {
            entityId: 1,
            backorderShippingExpectationMessage,
            consignments: {
              shipping: {
                edges: [
                  {
                    node: {
                      lineItems: {
                        edges: lineItems.map((item) => ({ node: item })),
                      },
                    },
                  },
                ],
              },
            },
          },
        },
      },
    });

    it('shows backorder details on unshipped items and the shipping-expectation message directly under Shipping', async () => {
      const address = buildShippingAddressWith('WHATEVER_VALUES');

      const pickleKit = buildProductWith({
        id: 501,
        order_address_id: address.id,
        name: 'Pickle Kit',
        sku: 'PK',
        quantity: 5,
        quantity_shipped: 0,
        product_options: [],
        type: 'physical',
      });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  shippingAddress: [address],
                  products: [pickleKit],
                },
              },
            }),
          ),
        ),
        graphql.query('GetOrderBackorderHistory', () =>
          HttpResponse.json(
            buildBackorderHistoryResponse(
              [
                {
                  entityId: 501,
                  backorderedQuantity: 1,
                  backorderMessage: 'Backorders Schmackorders',
                },
              ],
              "We'll ship your in-stock items right away.",
            ),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState: backorderPreloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(await screen.findByText('4 ready to ship')).toBeVisible();
      expect(screen.getByText('1 will be backordered')).toBeVisible();
      expect(screen.getByText('Backorders Schmackorders')).toBeVisible();

      const summaryHeading = screen.getByRole('heading', { name: 'Summary' });
      const summaryCard = summaryHeading.closest('.MuiCard-root') as HTMLElement;

      expect(
        within(summaryCard).getByText("We'll ship your in-stock items right away."),
      ).toBeVisible();

      const cardText = summaryCard.textContent || '';
      const shippingIndex = cardText.indexOf('Shipping');
      const messageIndex = cardText.indexOf("We'll ship your in-stock items right away.");
      const grandTotalIndex = cardText.indexOf('Grand total');

      expect(shippingIndex).toBeLessThan(messageIndex);
      expect(messageIndex).toBeLessThan(grandTotalIndex);
    });

    it('shows the same backorder details when the order is reached via Company Orders', async () => {
      const address = buildShippingAddressWith('WHATEVER_VALUES');

      const pickleKit = buildProductWith({
        id: 502,
        order_address_id: address.id,
        name: 'Pickle Kit',
        sku: 'PK',
        quantity: 5,
        quantity_shipped: 0,
        product_options: [],
        type: 'physical',
      });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  shippingAddress: [address],
                  products: [pickleKit],
                },
              },
            }),
          ),
        ),
        graphql.query('GetOrderBackorderHistory', () =>
          HttpResponse.json(
            buildBackorderHistoryResponse([
              {
                entityId: 502,
                backorderedQuantity: 1,
                backorderMessage: 'Backorders Schmackorders',
              },
            ]),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState: backorderPreloadedState,
        initialEntries: [{ state: { isCompanyOrder: true } }],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(await screen.findByText('4 ready to ship')).toBeVisible();
      expect(screen.getByText('1 will be backordered')).toBeVisible();
      expect(screen.getByText('Backorders Schmackorders')).toBeVisible();
    });

    it('hides the shipping-expectation message when disabled, even when other backorder information is set to show and backorders exist', async () => {
      const address = buildShippingAddressWith('WHATEVER_VALUES');

      const pickleKit = buildProductWith({
        id: 511,
        order_address_id: address.id,
        name: 'Pickle Kit',
        sku: 'PK',
        quantity: 5,
        quantity_shipped: 0,
        product_options: [],
        type: 'physical',
      });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  shippingAddress: [address],
                  products: [pickleKit],
                },
              },
            }),
          ),
        ),
        graphql.query('GetOrderBackorderHistory', () =>
          HttpResponse.json(
            buildBackorderHistoryResponse(
              [
                {
                  entityId: 511,
                  backorderedQuantity: 1,
                  backorderMessage: 'Backorders Schmackorders',
                },
              ],
              "We'll ship your in-stock items right away.",
            ),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState: {
          ...backorderPreloadedState,
          global: buildGlobalStateWith({
            ...backorderPreloadedState.global,
            backorderDisplaySettings: {
              ...backorderPreloadedState.global.backorderDisplaySettings,
              showDefaultShippingExpectationPrompt: false,
            },
          }),
        },
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(await screen.findByText('4 ready to ship')).toBeVisible();
      expect(screen.getByText('1 will be backordered')).toBeVisible();
      expect(
        screen.queryByText("We'll ship your in-stock items right away."),
      ).not.toBeInTheDocument();
    });

    it('displays distinct backorder figures for two separate lines sharing the same SKU', async () => {
      const address = buildShippingAddressWith('WHATEVER_VALUES');

      const lineOne = buildProductWith({
        id: 601,
        order_address_id: address.id,
        name: 'Widget',
        sku: 'DUPE-SKU',
        quantity: 10,
        quantity_shipped: 0,
        product_options: [],
        type: 'physical',
      });

      const lineTwo = buildProductWith({
        id: 602,
        order_address_id: address.id,
        name: 'Widget',
        sku: 'DUPE-SKU',
        quantity: 4,
        quantity_shipped: 0,
        product_options: [],
        type: 'physical',
      });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  shippingAddress: [address],
                  products: [lineOne, lineTwo],
                },
              },
            }),
          ),
        ),
        graphql.query('GetOrderBackorderHistory', () =>
          HttpResponse.json(
            buildBackorderHistoryResponse([
              { entityId: 601, backorderedQuantity: 3, backorderMessage: 'Line one message' },
              { entityId: 602, backorderedQuantity: 1, backorderMessage: 'Line two message' },
            ]),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState: backorderPreloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(await screen.findByText('7 ready to ship')).toBeVisible();
      expect(screen.getByText('3 will be backordered')).toBeVisible();
      expect(screen.getByText('Line one message')).toBeVisible();

      expect(screen.getByText('3 ready to ship')).toBeVisible();
      expect(screen.getByText('1 will be backordered')).toBeVisible();
      expect(screen.getByText('Line two message')).toBeVisible();
    });

    it('does not fetch backorder history when backorder messaging is disabled', async () => {
      const address = buildShippingAddressWith('WHATEVER_VALUES');
      const product = buildProductWith({
        id: 701,
        order_address_id: address.id,
        quantity: 5,
        quantity_shipped: 0,
        product_options: [],
        type: 'physical',
      });

      const historyHandler = vi.fn();

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { shippingAddress: [address], products: [product] } },
            }),
          ),
        ),
        graphql.query('GetOrderBackorderHistory', () => {
          historyHandler();
          return HttpResponse.json(buildBackorderHistoryResponse([]));
        }),
      );

      renderWithProviders(<OrderDetails />, { preloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(historyHandler).not.toHaveBeenCalled();
    });

    it('renders the order normally when the backorder history request fails', async () => {
      const address = buildShippingAddressWith('WHATEVER_VALUES');
      const product = buildProductWith({
        id: 801,
        order_address_id: address.id,
        name: 'Resilient Product',
        quantity: 5,
        quantity_shipped: 0,
        product_options: [],
        type: 'physical',
      });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  shippingAddress: [address],
                  products: [product],
                },
              },
            }),
          ),
        ),
        graphql.query('GetOrderBackorderHistory', () => HttpResponse.error()),
      );

      renderWithProviders(<OrderDetails />, { preloadedState: backorderPreloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(await screen.findByText('Resilient Product')).toBeVisible();
      expect(screen.queryByText('will be backordered', { exact: false })).not.toBeInTheDocument();
    });

    it('shows only the remaining backordered count once part of the backordered units have shipped', async () => {
      const address = buildShippingAddressWith('WHATEVER_VALUES');

      const partiallyShippedProduct = buildProductWith({
        id: 1001,
        order_address_id: address.id,
        name: 'Partially Shipped',
        quantity: 4,
        quantity_shipped: 2,
        product_options: [],
        type: 'physical',
      });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  shippingAddress: [address],
                  products: [partiallyShippedProduct],
                },
              },
            }),
          ),
        ),
        graphql.query('GetOrderBackorderHistory', () =>
          HttpResponse.json(
            buildBackorderHistoryResponse([
              {
                entityId: 1001,
                backorderedQuantity: 3,
                backorderMessage: 'Backorders Schmackorders',
              },
            ]),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState: backorderPreloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(await screen.findByText('Partially Shipped')).toBeVisible();
      expect(screen.getByText('2 will be backordered')).toBeVisible();
      expect(screen.queryByText('ready to ship', { exact: false })).not.toBeInTheDocument();
    });

    it('hides the backorder blob once all backordered units have shipped', async () => {
      const address = buildShippingAddressWith('WHATEVER_VALUES');

      const fullyShippedProduct = buildProductWith({
        id: 1002,
        order_address_id: address.id,
        name: 'Fully Shipped',
        quantity: 5,
        quantity_shipped: 5,
        product_options: [],
        type: 'physical',
      });

      const shipment = buildShipmentWith({
        id: 1,
        order_address_id: address.id,
        items: [{ quantity: 5, order_product_id: fullyShippedProduct.id }],
      });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  shipments: [shipment],
                  shippingAddress: [address],
                  products: [fullyShippedProduct],
                },
              },
            }),
          ),
        ),
        graphql.query('GetOrderBackorderHistory', () =>
          HttpResponse.json(
            buildBackorderHistoryResponse([
              { entityId: 1002, backorderedQuantity: 2, backorderMessage: 'Should not show' },
            ]),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState: backorderPreloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(await screen.findByText('Fully Shipped')).toBeVisible();
      expect(screen.queryByText('Should not show')).not.toBeInTheDocument();
      expect(screen.queryByText('will be backordered', { exact: false })).not.toBeInTheDocument();
    });

    it('never shows backorder info in the shipped section, even for a line that also has a remaining backorder in Not shipped yet', async () => {
      const address = buildShippingAddressWith('WHATEVER_VALUES');

      const partiallyShippedProduct = buildProductWith({
        id: 1003,
        order_address_id: address.id,
        name: 'Pickle Kit',
        quantity: 5,
        quantity_shipped: 4,
        product_options: [],
        type: 'physical',
      });

      const shipment = buildShipmentWith({
        id: 1,
        order_address_id: address.id,
        items: [{ quantity: 4, order_product_id: partiallyShippedProduct.id }],
      });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  shipments: [shipment],
                  shippingAddress: [address],
                  products: [partiallyShippedProduct],
                },
              },
            }),
          ),
        ),
        graphql.query('GetOrderBackorderHistory', () =>
          HttpResponse.json(
            buildBackorderHistoryResponse([
              {
                entityId: 1003,
                backorderedQuantity: 1,
                backorderMessage: 'Backorders Schmackorders',
              },
            ]),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState: backorderPreloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(await screen.findByText('Not shipped yet')).toBeVisible();
      expect(screen.getAllByText('1 will be backordered')).toHaveLength(1);
      expect(screen.getAllByText('Backorders Schmackorders')).toHaveLength(1);
    });

    it('hides the order-level shipping-expectation message once every backordered unit has been shipped', async () => {
      const address = buildShippingAddressWith('WHATEVER_VALUES');

      const fullyShippedProduct = buildProductWith({
        id: 1004,
        order_address_id: address.id,
        name: 'Fully Shipped Order',
        quantity: 5,
        quantity_shipped: 5,
        product_options: [],
        type: 'physical',
      });

      const shipment = buildShipmentWith({
        id: 1,
        order_address_id: address.id,
        items: [{ quantity: 5, order_product_id: fullyShippedProduct.id }],
      });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  shipments: [shipment],
                  shippingAddress: [address],
                  products: [fullyShippedProduct],
                },
              },
            }),
          ),
        ),
        graphql.query('GetOrderBackorderHistory', () =>
          HttpResponse.json(
            buildBackorderHistoryResponse(
              [{ entityId: 1004, backorderedQuantity: 2, backorderMessage: 'Should not show' }],
              "We'll ship your in-stock items right away.",
            ),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState: backorderPreloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(await screen.findByText('Fully Shipped Order')).toBeVisible();
      expect(
        screen.queryByText("We'll ship your in-stock items right away."),
      ).not.toBeInTheDocument();
    });

    it('clears a stale shipping-expectation message when navigating to an order whose backorder history fetch fails', async () => {
      vi.mocked(useParams).mockReturnValue({ id: '1' });

      const address = buildShippingAddressWith('WHATEVER_VALUES');

      const orderOneProduct = buildProductWith({
        id: 601,
        order_address_id: address.id,
        name: 'Order One Product',
        quantity: 5,
        quantity_shipped: 0,
        product_options: [],
        type: 'physical',
      });

      const orderTwoProduct = buildProductWith({
        id: 602,
        order_address_id: address.id,
        name: 'Order Two Product',
        quantity: 5,
        quantity_shipped: 0,
        product_options: [],
        type: 'physical',
      });

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', ({ query }) => {
          if (!query.includes('id: 2')) {
            return HttpResponse.json(
              buildCustomerOrderResponseWith({
                data: {
                  customerOrder: {
                    id: '1',
                    shippingAddress: [address],
                    products: [orderOneProduct],
                  },
                },
              }),
            );
          }

          return HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  id: '2',
                  shippingAddress: [address],
                  products: [orderTwoProduct],
                },
              },
            }),
          );
        }),
        graphql.query('GetCustomerOrders', () =>
          HttpResponse.json(
            buildGetCustomerOrdersWith({
              data: {
                customerOrders: {
                  edges: [
                    buildCustomerOrderNodeWith({ node: { orderId: '1' } }),
                    buildCustomerOrderNodeWith({ node: { orderId: '2' } }),
                  ],
                  totalCount: 2,
                },
              },
            }),
          ),
        ),
        graphql.query('GetOrderBackorderHistory', ({ variables }) => {
          if (variables.entityId === 1) {
            return HttpResponse.json(
              buildBackorderHistoryResponse(
                [
                  {
                    entityId: 601,
                    backorderedQuantity: 1,
                    backorderMessage: 'Backorders Schmackorders',
                  },
                ],
                'Order one shipping message',
              ),
            );
          }

          return HttpResponse.error();
        }),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState: backorderPreloadedState,
        initialEntries: [
          {
            state: {
              isCompanyOrder: false,
              currentIndex: 0,
              totalCount: 2,
            },
          },
        ],
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      expect(await screen.findByText('Order one shipping message')).toBeVisible();

      const navigation = await screen.findByRole('navigation', { name: 'Order 1 of 2' });
      const [, next] = within(navigation).getAllByRole('button');

      await userEvent.click(next);

      expect(await screen.findByText('Order Two Product')).toBeVisible();
      expect(screen.queryByText('Order one shipping message')).not.toBeInTheDocument();
    });
  });

  describe('when the reordered product is a picklist', () => {
    const parentSku = 'BUNDLE-PARENT';
    const modifierId = 113;
    const optionValueId = 98;
    const picklistProductId = 113000;

    const backorderPreloadedState = {
      company: buildCompanyStateWith({
        customer: {
          role: CustomerRole.B2C,
        },
      }),
      storeInfo: buildStoreInfoStateWith({ timeFormat: { display: 'j F Y' } }),
      global: buildGlobalStateWith({
        backorderEnabled: true,
        backorderDisplaySettings: {
          showQuantityOnBackorder: true,
          showQuantityOnHand: true,
          showBackorderMessage: true,
          showDefaultShippingExpectationPrompt: false,
          defaultShippingExpectationPrompt: '',
        },
      }),
    };

    const childSku = 'BUNDLE-CHILD';

    function buildPicklistOrderProducts() {
      const parentProduct = {
        ...buildProductWith({
          id: 5,
          name: 'BUNDLE PARENT',
          sku: parentSku,
          quantity: 5,
          product_options: [
            buildProductOptionWith({
              value: String(optionValueId),
              option_id: 33,
              display_name: 'Bundle option',
              display_value: 'Bundle child',
              product_option_id: modifierId,
            }),
          ],
        }),
        isVisible: true,
      };

      const childProduct = {
        ...buildProductWith({
          id: 6,
          name: 'Bundle child',
          sku: childSku,
          product_id: picklistProductId,
          quantity: 5,
        }),
        isVisible: true,
        parent_order_product_id: parentProduct.id,
      };

      const parentVariantInfo = buildVariantInfoWith({
        variantSku: parentSku,
        inventoryTracking: 'variant',
        availableToSell: 100,
        unlimitedBackorder: false,
        modifiers: [
          {
            id: modifierId,
            type: 'product_list',
            display_name: 'Bundle option',
            option_values: [{ id: optionValueId, value_data: { product_id: picklistProductId } }],
          },
        ],
      });

      const childLineItemVariantInfo = buildVariantInfoWith({
        variantSku: childSku,
        productId: String(picklistProductId),
        inventoryTracking: 'product',
        availableToSell: 10,
        unlimitedBackorder: false,
        totalOnHand: 7,
        backorderMessage: 'Line-item row message',
      });

      const childSearchProduct = {
        id: picklistProductId,
        inventoryTracking: 'product',
        availableToSell: 10,
        unlimitedBackorder: false,
        totalOnHand: 3,
        backorderMessage: 'Restocks in 3 weeks',
        variants: [],
      };

      return {
        parentProduct,
        childProduct,
        parentVariantInfo,
        childLineItemVariantInfo,
        childSearchProduct,
      };
    }

    it('shows the picklist child backorder details nested under the parent product', async () => {
      const {
        parentProduct,
        childProduct,
        parentVariantInfo,
        childLineItemVariantInfo,
        childSearchProduct,
      } = buildPicklistOrderProducts();
      const searchProductsSpy = vi.spyOn(b2bService, 'searchProducts');

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [parentProduct, childProduct] } },
            }),
          ),
        ),
        graphql.query('GetVariantInfoBySkus', () =>
          HttpResponse.json(
            buildVariantInfoResponseWith({
              data: { variantSku: [parentVariantInfo, childLineItemVariantInfo] },
            }),
          ),
        ),
        graphql.query('SearchProducts', () =>
          HttpResponse.json({ data: { productsSearch: [childSearchProduct] } }),
        ),
      );

      renderWithProviders(<OrderDetails />, { preloadedState: backorderPreloadedState });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'Re-Order' }));

      const dialog = await screen.findByRole('dialog', { name: 'Re-Order' });
      const productGroup = within(dialog).getByRole('group', { name: 'BUNDLE PARENT' });

      expect(await within(productGroup).findByText('Bundle option:')).toBeVisible();
      expect(within(productGroup).getByText('3 ready to ship')).toBeVisible();
      expect(within(productGroup).getByText('2 will be backordered')).toBeVisible();
      expect(within(productGroup).getByText('Restocks in 3 weeks')).toBeVisible();
      expect(searchProductsSpy).toHaveBeenCalledWith(
        expect.objectContaining({ productIds: [picklistProductId] }),
      );
    });

    it('shows the picklist child backorder details nested under the parent product in the add to shopping list dialog', async () => {
      const {
        parentProduct,
        childProduct,
        parentVariantInfo,
        childLineItemVariantInfo,
        childSearchProduct,
      } = buildPicklistOrderProducts();
      const searchProductsSpy = vi.spyOn(b2bService, 'searchProducts');

      server.use(
        graphql.query('GetCustomerOrderStatuses', () =>
          HttpResponse.json(buildCustomerOrderStatusesWith('WHATEVER_VALUES')),
        ),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: { customerOrder: { products: [parentProduct, childProduct] } },
            }),
          ),
        ),
        graphql.query('GetVariantInfoBySkus', () =>
          HttpResponse.json(
            buildVariantInfoResponseWith({
              data: { variantSku: [parentVariantInfo, childLineItemVariantInfo] },
            }),
          ),
        ),
        graphql.query('SearchProducts', () =>
          HttpResponse.json({ data: { productsSearch: [childSearchProduct] } }),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState: backorderPreloadedState,
        initialGlobalContext: { shoppingListEnabled: true },
      });

      await waitForElementToBeRemoved(() => screen.queryAllByRole('progressbar'));

      await userEvent.click(screen.getByRole('button', { name: 'ADD TO SHOPPING LIST' }));

      const dialog = await screen.findByRole('dialog', { name: 'Add to shopping list' });
      const productGroup = within(dialog).getByRole('group', { name: 'BUNDLE PARENT' });

      expect(await within(productGroup).findByText('Bundle option:')).toBeVisible();
      expect(within(productGroup).getByText('3 ready to ship')).toBeVisible();
      expect(within(productGroup).getByText('2 will be backordered')).toBeVisible();
      expect(within(productGroup).getByText('Restocks in 3 weeks')).toBeVisible();
      expect(searchProductsSpy).toHaveBeenCalledWith(
        expect.objectContaining({ productIds: [picklistProductId] }),
      );
    });
  });
});

describe.each([
  {
    experiment: 'on',
    source: 'site order statuses',
    featureFlags: { 'LOCAL-3680.B2B_display_translated_order_statuses': true },
    translations: {},
    requestsLegacyStatuses: false,
  },
  {
    experiment: 'off',
    source: 'custom translations',
    featureFlags: {},
    translations: {
      'orders.status.shipped': 'Sent out',
      'orders.status.awaitingFulfillment': 'Being packed',
    },
    requestsLegacyStatuses: true,
  },
])(
  'when the display translated order statuses experiment is $experiment',
  ({ source, featureFlags, translations, requestsLegacyStatuses }) => {
    it(`labels the order status and history with the ${source}`, async () => {
      vi.mocked(useParams).mockReturnValue({ id: '6696' });
      const getLegacyStatuses = vi.fn();

      server.use(
        graphql.query('GetSiteOrderStatuses', () =>
          HttpResponse.json(
            buildSiteOrderStatusesResponse([
              { entityId: 2, origin: 'Sent out', translation: null },
              { entityId: 11, origin: 'Being packed', translation: null },
            ]),
          ),
        ),
        graphql.query('GetCustomerOrderStatuses', () => {
          getLegacyStatuses();
          return HttpResponse.json(
            buildCustomerOrderStatusesWith({
              data: {
                bcOrderStatuses: [
                  buildOrderStatusWith({ systemLabel: 'Shipped', customLabel: 'Shipped' }),
                  buildOrderStatusWith({
                    systemLabel: 'Awaiting Fulfillment',
                    customLabel: 'Awaiting Fulfillment',
                  }),
                ],
              },
            }),
          );
        }),
        graphql.query('AddressConfig', () =>
          HttpResponse.json(buildAddressConfigResponseWith('WHATEVER_VALUES')),
        ),
        graphql.query('GetCustomerOrder', () =>
          HttpResponse.json(
            buildCustomerOrderResponseWith({
              data: {
                customerOrder: {
                  status: 'Shipped',
                  poNumber: '',
                  orderHistoryEvent: [
                    {
                      id: 1,
                      eventType: 1,
                      status: 'Awaiting Fulfillment',
                      createdAt: getUnixTime(new Date('1 May 2025 03:44')),
                    },
                  ],
                },
              },
            }),
          ),
        ),
      );

      renderWithProviders(<OrderDetails />, {
        preloadedState: {
          company: buildCompanyStateWith({ customer: { role: CustomerRole.B2C } }),
          global: buildGlobalStateWith({ featureFlags }),
          storeInfo: buildStoreInfoStateWith({ timeFormat: { display: 'j F Y' } }),
          lang: buildLangStateWith({ translations }),
        },
      });

      expect(await screen.findByRole('heading', { name: /Order #6696/ })).toBeVisible();

      const table = await screen.findByRole('table');

      await waitFor(() => {
        expect(within(table).getByRole('cell', { name: 'Being packed' })).toBeVisible();
      });
      expect(screen.getByText('Sent out')).toBeVisible();
      expect(getLegacyStatuses.mock.calls.length > 0).toBe(requestsLegacyStatuses);
    });
  },
);
