import { useParams } from 'react-router-dom';
import { set } from 'lodash-es';
import {
  act,
  buildCatalogInventoryResponse,
  buildCompanyStateWith,
  builder,
  buildGlobalStateWith,
  bulk,
  faker,
  graphql,
  HttpResponse,
  quickAddBySkuHandler,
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

import { SearchProductsResponse } from '@/shared/service/b2b/graphql/product';
import { CustomerShoppingListB2B } from '@/shared/service/b2b/graphql/shoppingList';
import { GetCart } from '@/shared/service/bc/graphql/cart';
import { setLocales } from '@/store/slices/global';
import { CompanyStatus, CustomerRole, ShoppingListStatus, UserTypes } from '@/types';

import ShoppingListDetailsContent from '.';

vitest.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useParams: vitest.fn(),
}));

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

const { server } = startMockServer();

type ShoppingListProductEdge =
  CustomerShoppingListB2B['data']['shoppingList']['products']['edges'][number];

const buildShoppingListProductEdgeWith = builder<ShoppingListProductEdge>(() => ({
  node: {
    id: faker.number.int().toString(),
    createdAt: faker.date.past().getTime(),
    updatedAt: faker.date.recent().getTime(),
    productId: faker.number.int(),
    variantId: faker.number.int(),
    quantity: faker.number.int({ min: 1, max: 10 }),
    productName: faker.commerce.productName(),
    optionList: JSON.stringify([
      { option_id: faker.number.int().toString(), option_value: faker.word.sample() },
    ]),
    itemId: faker.number.int(),
    baseSku: faker.string.alphanumeric(5),
    variantSku: faker.string.alphanumeric(5),
    basePrice: faker.commerce.price(),
    discount: faker.commerce.price(),
    tax: faker.commerce.price(),
    enteredInclusive: faker.datatype.boolean(),
    productUrl: faker.internet.url(),
    primaryImage: faker.image.url(),
    productNote: faker.lorem.sentence(),
  },
}));

const buildShoppingListGraphQLResponseWith = builder<CustomerShoppingListB2B>(() => {
  const shoppingListProductEdges = bulk(buildShoppingListProductEdgeWith, 'WHATEVER_VALUES').times(
    faker.number.int({ min: 1, max: 12 }),
  );

  return {
    data: {
      shoppingList: {
        id: faker.number.int().toString(),
        createdAt: faker.date.past().getTime(),
        updatedAt: faker.date.recent().getTime(),
        name: faker.commerce.productName(),
        description: faker.commerce.productDescription(),
        status: faker.helpers.arrayElement([0, 20, 30, 40, 50]),
        reason: faker.lorem.sentence(),
        customerInfo: {
          firstName: faker.person.firstName(),
          lastName: faker.person.lastName(),
          userId: faker.number.int(),
          email: faker.internet.email(),
          role: faker.string.alpha(),
        },
        isOwner: faker.datatype.boolean(),
        grandTotal: faker.commerce.price(),
        totalDiscount: faker.commerce.price(),
        totalTax: faker.commerce.price(),
        isShowGrandTotal: faker.datatype.boolean(),
        channelId: faker.number.int().toString(),
        channelName: faker.company.name(),
        approvedFlag: faker.datatype.boolean(),
        companyInfo: {
          companyId: faker.number.int().toString(),
          companyName: faker.company.name(),
          companyAddress: faker.location.streetAddress(),
          companyCountry: faker.location.country(),
          companyState: faker.location.state(),
          companyCity: faker.location.city(),
          companyZipCode: faker.location.zipCode(),
          phoneNumber: faker.phone.number(),
          bcId: faker.number.int().toString(),
        },
        products: {
          totalCount: faker.number.int({ min: shoppingListProductEdges.length }),
          edges: shoppingListProductEdges,
        },
      },
    },
  };
});

const b2bCompanyWithShoppingListPermissions = buildCompanyStateWith({
  companyInfo: { status: CompanyStatus.APPROVED },
  customer: { userType: UserTypes.MULTIPLE_B2C, role: CustomerRole.SENIOR_BUYER },
  permissions: [
    { code: 'create_shopping_list', permissionLevel: 1 },
    { code: 'approve_draft_shopping_list', permissionLevel: 1 },
    { code: 'purchase_enable', permissionLevel: 1 },
  ],
});

type SearchB2BProduct = SearchProductsResponse['data']['productsSearch'][number];
type SearchB2BProductV3Option = SearchB2BProduct['optionsV3'][number];
type SearchB2BProductV3OptionValue = SearchB2BProductV3Option['option_values'][number];
type SearchB2BProductVariants = SearchB2BProduct['variants'][number];

const buildSearchB2BProductV3OptionValueWith = builder<SearchB2BProductV3OptionValue>(() => ({
  id: faker.number.int(),
  label: faker.commerce.productAdjective(),
  sort_order: faker.number.int(),
  value_data: null,
  is_default: faker.datatype.boolean(),
}));

const buildSearchB2BProductV3OptionWith = builder<SearchB2BProductV3Option>(() => ({
  id: faker.number.int(),
  product_id: faker.number.int(),
  name: faker.commerce.productName(),
  display_name: faker.commerce.productName(),
  type: faker.helpers.arrayElement(['rectangles', 'swatch']),
  sort_order: faker.number.int(),
  option_values: bulk(buildSearchB2BProductV3OptionValueWith, 'WHATEVER_VALUES').times(
    faker.number.int({ min: 0, max: 3 }),
  ),
  config: [],
}));

const buildSearchB2BProductVariantWith = builder<SearchB2BProductVariants>(() => ({
  variant_id: faker.number.int({ min: 1, max: 10000 }),
  product_id: faker.number.int(),
  sku: faker.number.int().toString(),
  option_values: Array.from({ length: faker.number.int({ min: 0, max: 3 }) }, () => ({
    id: faker.number.int(),
    label: faker.commerce.productAdjective(),
    option_id: faker.number.int(),
    option_display_name: faker.commerce.productName(),
  })),
  calculated_price: Number(faker.commerce.price()),
  image_url: faker.image.url(),
  has_price_list: faker.datatype.boolean(),
  bulk_prices: [],
  purchasing_disabled: faker.datatype.boolean(),
  cost_price: Number(faker.commerce.price()),
  inventory_level: faker.number.int(),
  bc_calculated_price: {
    as_entered: Number(faker.commerce.price()),
    tax_inclusive: Number(faker.commerce.price()),
    tax_exclusive: Number(faker.commerce.price()),
    entered_inclusive: faker.datatype.boolean(),
  },
  available_to_sell: faker.number.int(),
  unlimited_backorder: faker.datatype.boolean(),
}));

const buildSearchB2BProductWith = builder<SearchB2BProduct>(() => ({
  id: faker.number.int(),
  name: faker.commerce.productName(),
  sku: faker.number.int().toString(),
  costPrice: faker.commerce.price(),
  inventoryLevel: faker.number.int(),
  inventoryTracking: faker.helpers.arrayElement(['none', 'simple', 'variant']),
  availability: faker.helpers.arrayElement(['available', 'unavailable']),
  orderQuantityMinimum: faker.number.int(),
  orderQuantityMaximum: faker.number.int(),
  variants: bulk(buildSearchB2BProductVariantWith, 'WHATEVER_VALUES').times(
    faker.number.int({ min: 0, max: 3 }),
  ),
  currencyCode: faker.finance.currencyCode(),
  imageUrl: faker.image.url(),
  modifiers: [],
  options: Array.from({ length: faker.number.int({ min: 0, max: 3 }) }, () => ({
    option_id: faker.number.int(),
    display_name: faker.commerce.productName(),
    sort_order: faker.number.int(),
    is_required: faker.datatype.boolean(),
  })),
  optionsV3: bulk(buildSearchB2BProductV3OptionWith, 'WHATEVER_VALUES').times(
    faker.number.int({ min: 0, max: 3 }),
  ),
  channelId: [],
  productUrl: faker.internet.url(),
  taxClassId: faker.number.int(),
  isPriceHidden: faker.datatype.boolean(),
  availableToSell: faker.number.int(),
  unlimitedBackorder: faker.datatype.boolean(),
}));

const buildSearchProductsResponseWith = builder<SearchProductsResponse>(() => ({
  data: {
    productsSearch: bulk(buildSearchB2BProductWith, 'WHATEVER_VALUES').times(
      faker.number.int({ min: 0, max: 12 }),
    ),
  },
}));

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

const buildPrice = builder(() => ({
  asEntered: Number(faker.commerce.price()),
  enteredInclusive: faker.datatype.boolean(),
  taxExclusive: Number(faker.commerce.price()),
  taxInclusive: Number(faker.commerce.price()),
  calculatedPrice: Number(faker.commerce.price()),
}));

const buildProductPriceWith = builder(() => ({
  productId: faker.number.int(),
  variantId: faker.number.int(),
  options: [],
  referenceRequest: {
    productId: faker.number.int(),
    variantId: faker.number.int(),
    options: null,
  },
  retailPrice: null,
  salePrice: null,
  minimumAdvertisedPrice: null,
  saved: null,
  price: buildPrice('WHATEVER_VALUES'),
  calculatedPrice: buildPrice('WHATEVER_VALUES'),
  priceRange: {
    minimum: buildPrice('WHATEVER_VALUES'),
    maximum: buildPrice('WHATEVER_VALUES'),
  },
  retailPriceRange: null,
  bulkPricing: [],
}));

const buildShoppingListItemWith = builder(() => ({
  itemId: faker.number.int(),
  productId: faker.number.int(),
  variantId: faker.number.int(),
  productName: faker.commerce.productName(),
  variantSku: faker.string.uuid(),
  quantity: faker.number.int({ min: 1, max: 10 }),
  optionList: JSON.stringify([]),
  basePrice: faker.commerce.price(),
  tax: '0.00',
  discount: '0.00',
}));

const buildB2BShoppingListsItemsCreateResponseWith = builder(() => ({
  data: {
    shoppingListsItemsCreate: {
      shoppingListsItems: bulk(buildShoppingListItemWith, 'WHATEVER_VALUES').times(
        faker.number.int({ min: 1, max: 5 }),
      ),
    },
  },
}));

const buildCSVProductWith = builder(() => ({
  id: faker.string.uuid(),
  products: {
    productId: faker.number.int().toString(),
    variantId: faker.number.int().toString(),
    itemId: faker.number.int(),
    productName: faker.commerce.productName(),
    variantSku: faker.string.uuid(),
    quantity: faker.number.int({ min: 1, max: 10 }),
    basePrice: faker.commerce.price(),
    option: [],
    modifiers: [],
    purchasingDisabled: '0',
  },
  qty: faker.number.int({ min: 1, max: 10 }).toString(),
}));

const buildProductUploadResponseWith = builder(() => ({
  data: {
    productUpload: {
      result: {
        errorFile: '',
        errorProduct: [],
        validProduct: bulk(buildCSVProductWith, 'WHATEVER_VALUES')
          .times(faker.number.int({ min: 1, max: 5 }))
          .map((product) => ({
            ...product,
            id: faker.number.int(),
            products: {
              ...product.products,
              itemId: parseInt(product.products.variantId, 10),
              id: faker.number.int(),
            },
            row: faker.number.int(),
          })),
        stockErrorFile: '',
        stockErrorSkus: [],
      },
    },
  },
}));

it('displays a summary of products within the shopping list', async () => {
  vitest.mocked(useParams).mockReturnValue({ id: '272989' });

  const lovelySocks = buildShoppingListProductEdgeWith({ node: { productName: 'Lovely socks' } });
  const fancyHat = buildShoppingListProductEdgeWith({ node: { productName: 'Fancy hat' } });

  const shoppingListResponse = buildShoppingListGraphQLResponseWith({
    data: {
      shoppingList: {
        grandTotal: '500',
        totalTax: '40',
        products: { totalCount: 2, edges: [lovelySocks, fancyHat] },
      },
    },
  });

  server.use(
    graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
    graphql.query('SearchProducts', () =>
      HttpResponse.json(buildSearchProductsResponseWith({ data: { productsSearch: [] } })),
    ),
  );

  renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
    preloadedState: { company: b2bCompanyWithShoppingListPermissions },
  });

  await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

  await waitFor(() => {
    expect(screen.getByText(/2 products \(\$460\.00\)/)).toBeVisible();
  });

  expect(screen.getByRole('row', { name: /Lovely socks/ })).toBeVisible();
  expect(screen.getByRole('row', { name: /Fancy hat/ })).toBeVisible();
});

it('displays the details of each product', async () => {
  vitest.mocked(useParams).mockReturnValue({ id: '272989' });

  const lovelySocksProductEdge = buildShoppingListProductEdgeWith({
    node: {
      productName: 'Lovely socks',
      productId: 73737,
      variantSku: 'LVLY-SK-123',
      variantId: 7001,
      productNote: 'Decorative wool socks',
      primaryImage: 'https://example.com/socks.jpg',
      basePrice: '49.00',
      tax: '0.00',
      discount: '0.00',
      quantity: 2,
      optionList: JSON.stringify([
        { valueLabel: 'color', valueText: 'red' },
        { valueLabel: 'size', valueText: 'large' },
      ]),
    },
  });

  const shoppingListResponse = buildShoppingListGraphQLResponseWith({
    data: { shoppingList: { products: { totalCount: 1, edges: [lovelySocksProductEdge] } } },
  });

  const lovelySocksSearchProduct = buildSearchB2BProductWith({
    id: lovelySocksProductEdge.node.productId,
    name: lovelySocksProductEdge.node.productName,
    isPriceHidden: false,
    optionsV3: [
      buildSearchB2BProductV3OptionWith({
        display_name: 'Size',
        option_values: [
          buildSearchB2BProductV3OptionValueWith({ label: 'large', is_default: true }),
        ],
      }),
    ],
  });

  const searchProductsQuerySpy = vi.fn();
  server.use(
    graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
    graphql.query('SearchProducts', ({ query }) => {
      searchProductsQuerySpy(query);

      return HttpResponse.json(
        buildSearchProductsResponseWith({ data: { productsSearch: [lovelySocksSearchProduct] } }),
      );
    }),
  );

  renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
    preloadedState: { company: b2bCompanyWithShoppingListPermissions },
  });

  await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

  expect(searchProductsQuerySpy).toHaveBeenCalledWith(
    expect.stringContaining('productIds: [73737]'),
  );

  const row = screen.getByRole('row', { name: /Lovely socks/ });

  expect(within(row).getByRole('img')).toHaveAttribute('src', 'https://example.com/socks.jpg');
  expect(within(row).getByText('Lovely socks')).toBeVisible();
  expect(within(row).getByText('Size: large')).toBeVisible();
  expect(within(row).getByText('LVLY-SK-123')).toBeVisible();
  expect(within(row).getByText('Decorative wool socks')).toBeVisible();
  expect(within(row).getByRole('cell', { name: '$49.00' })).toBeVisible();
  expect(within(row).getByRole('cell', { name: '2' })).toBeVisible();
  expect(within(row).getByRole('cell', { name: '$98.00' })).toBeVisible();
});

describe('when the user clicks on a product name', () => {
  it('navigates to the product details page', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    // crude spy to intercept the window.location.href setter
    const hrefSpy = vitest.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue(
      Object.defineProperty({ ...window.location }, 'href', { set: hrefSpy }),
    );

    const lovelySocksProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Lovely socks',
        productId: 73737,
        productUrl: '/products/73737/lovely-socks',
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: { shoppingList: { products: { totalCount: 1, edges: [lovelySocksProductEdge] } } },
    });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', () =>
        HttpResponse.json(buildSearchProductsResponseWith('WHATEVER_VALUES')),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: { company: b2bCompanyWithShoppingListPermissions },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const row = screen.getByRole('row', { name: /Lovely socks/ });

    await userEvent.click(within(row).getByText('Lovely socks'));

    expect(hrefSpy).toHaveBeenCalledWith(`${window.location.origin}/products/73737/lovely-socks`);
  });
});

it('shows "Add to list" panel for draft shopping lists', async () => {
  vitest.mocked(useParams).mockReturnValue({ id: '272989' });

  const draftStatusCode = 30;
  const shoppingListResponse = buildShoppingListGraphQLResponseWith({
    data: {
      shoppingList: {
        name: 'Shopping List 1',
        status: draftStatusCode,
      },
    },
  });

  server.use(
    graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
    graphql.query('SearchProducts', () =>
      HttpResponse.json(buildSearchProductsResponseWith({ data: { productsSearch: [] } })),
    ),
  );

  renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
    preloadedState: { company: b2bCompanyWithShoppingListPermissions },
  });

  await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

  expect(screen.getByText('Shopping List 1')).toBeVisible();
  expect(screen.getByText(/add to list/i)).toBeVisible();
});

it('hides "Add to list" panel from b2b users for rejected shopping lists', async () => {
  vitest.mocked(useParams).mockReturnValue({ id: '272989' });

  const rejectedStatusCode = 50;
  const shoppingListResponse = buildShoppingListGraphQLResponseWith({
    data: {
      shoppingList: {
        name: 'Shopping List 1',
        status: rejectedStatusCode,
      },
    },
  });

  server.use(
    graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
    graphql.query('SearchProducts', () =>
      HttpResponse.json(buildSearchProductsResponseWith({ data: { productsSearch: [] } })),
    ),
  );

  renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
    preloadedState: { company: b2bCompanyWithShoppingListPermissions },
  });

  await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

  expect(screen.getByText('Shopping List 1')).toBeVisible();
  expect(screen.queryByText(/add to list/i)).not.toBeInTheDocument();
});

// Status code 20 was previously misused as Rejected in the frontend, which is actually Deleted
// For now we treat Deleted as Rejected so that the shopping lists that were previously rejected remain the same behavior
it('hides "Add to list" panel from b2b users for deleted shopping lists', async () => {
  vitest.mocked(useParams).mockReturnValue({ id: '272989' });

  const deletedStatusCode = 20;
  const shoppingListResponse = buildShoppingListGraphQLResponseWith({
    data: {
      shoppingList: {
        name: 'Shopping List 1',
        status: deletedStatusCode,
      },
    },
  });

  server.use(
    graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
    graphql.query('SearchProducts', () =>
      HttpResponse.json(buildSearchProductsResponseWith({ data: { productsSearch: [] } })),
    ),
  );

  renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
    preloadedState: { company: b2bCompanyWithShoppingListPermissions },
  });

  await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

  expect(screen.getByText('Shopping List 1')).toBeVisible();
  expect(screen.queryByText(/add to list/i)).not.toBeInTheDocument();
});

describe('when user approves a shopping list', () => {
  it('fires a request to update shopping list status to approved', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const readyForApprovalStatusCode = 40;
    const approvedStatusCode = 0;
    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: { shoppingList: { name: 'Shopping List 1', status: readyForApprovalStatusCode } },
    });

    const updateB2BShoppingListVariablesSpy = vi.fn();

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', () =>
        HttpResponse.json(buildSearchProductsResponseWith({ data: { productsSearch: [] } })),
      ),
      graphql.mutation('UpdateB2BShoppingList', ({ variables }) => {
        updateB2BShoppingListVariablesSpy(variables);

        return HttpResponse.json({
          data: {
            shoppingListsUpdate: {
              ...shoppingListResponse.data.shoppingList,
              status: approvedStatusCode,
            },
          },
        });
      }),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: { company: b2bCompanyWithShoppingListPermissions },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    expect(screen.getByText('Shopping List 1')).toBeVisible();

    await userEvent.click(await screen.findByRole('button', { name: /approve/i }));

    expect(updateB2BShoppingListVariablesSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 272989,
        shoppingListData: expect.objectContaining({ status: approvedStatusCode }),
      }),
    );
  });
});

describe('when user rejects a shopping list', () => {
  it('fires a request to update shopping list status to rejected', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const readyForApprovalStatusCode = 40;
    const rejectedStatusCode = 50;
    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: { name: 'Shopping List 1', status: readyForApprovalStatusCode },
      },
    });

    const updateB2BShoppingListVariablesSpy = vi.fn();

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', () =>
        HttpResponse.json(buildSearchProductsResponseWith({ data: { productsSearch: [] } })),
      ),
      graphql.mutation('UpdateB2BShoppingList', ({ variables }) => {
        updateB2BShoppingListVariablesSpy(variables);

        return HttpResponse.json({
          data: {
            shoppingListsUpdate: {
              ...shoppingListResponse.data.shoppingList,
              status: rejectedStatusCode,
            },
          },
        });
      }),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: { company: b2bCompanyWithShoppingListPermissions },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    expect(screen.getByText('Shopping List 1')).toBeVisible();

    await userEvent.click(await screen.findByRole('button', { name: /reject/i }));

    expect(updateB2BShoppingListVariablesSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 272989,
        shoppingListData: expect.objectContaining({ status: rejectedStatusCode }),
      }),
    );
  });
});

describe("when a product's quantity is increased", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('displays an updated total amount for that product', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const twoLovelySocks = buildShoppingListProductEdgeWith({
      node: { productName: 'Lovely socks', quantity: 2, basePrice: '49.00' },
    });

    const threeLovelySocks = buildShoppingListProductEdgeWith({
      node: { ...twoLovelySocks.node, quantity: 3 },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: { shoppingList: { status: 0, products: { totalCount: 1, edges: [twoLovelySocks] } } },
    });

    const getShoppingList = vi.fn().mockReturnValueOnce(shoppingListResponse);

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(getShoppingList())),
      graphql.query('SearchProducts', () =>
        HttpResponse.json(buildSearchProductsResponseWith({ data: { productsSearch: [] } })),
      ),
      graphql.mutation('B2BUpdateShoppingListItems', () =>
        HttpResponse.json({
          data: { shoppingListsItemsUpdate: { shoppingListsItem: threeLovelySocks.node } },
        }),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: { company: b2bCompanyWithShoppingListPermissions },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const rowOfLovelySocks = screen.getByRole('row', { name: /Lovely socks/ });
    expect(within(rowOfLovelySocks).getByRole('cell', { name: '$98.00' })).toBeVisible();

    getShoppingList.mockReturnValueOnce(
      buildShoppingListGraphQLResponseWith({
        data: {
          shoppingList: { status: 0, products: { totalCount: 1, edges: [threeLovelySocks] } },
        },
      }),
    );

    const quantityInput = within(rowOfLovelySocks).getByRole('spinbutton');

    await userEvent.type(quantityInput, '3', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });

    expect(within(rowOfLovelySocks).getByRole('cell', { name: '$147.00' })).toBeVisible();
  });

  it('should keep checkbox selection even after the product Qty update', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const twoLovelyBoots = buildShoppingListProductEdgeWith({
      node: { productName: 'Lovely boots', quantity: 2, basePrice: '49.00' },
    });

    const threeLovelyBoots = buildShoppingListProductEdgeWith({
      node: { ...twoLovelyBoots.node, quantity: 3 },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: { shoppingList: { status: 0, products: { totalCount: 1, edges: [twoLovelyBoots] } } },
    });

    const getShoppingList = vi.fn().mockReturnValueOnce(shoppingListResponse);

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(getShoppingList())),
      graphql.query('SearchProducts', () =>
        HttpResponse.json(buildSearchProductsResponseWith({ data: { productsSearch: [] } })),
      ),
      graphql.mutation('B2BUpdateShoppingListItems', () =>
        HttpResponse.json({
          data: { shoppingListsItemsUpdate: { shoppingListsItem: threeLovelyBoots.node } },
        }),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: { company: b2bCompanyWithShoppingListPermissions },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const rowOfLovelyBoots = screen.getByRole('row', { name: /Lovely boots/ });
    await userEvent.click(within(rowOfLovelyBoots).getByRole('checkbox'));

    getShoppingList.mockReturnValueOnce(
      buildShoppingListGraphQLResponseWith({
        data: {
          shoppingList: { status: 0, products: { totalCount: 1, edges: [threeLovelyBoots] } },
        },
      }),
    );

    const quantityInput = within(rowOfLovelyBoots).getByRole('spinbutton');
    await userEvent.type(quantityInput, '3', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });
    expect(getShoppingList).toHaveBeenCalledTimes(2);
    await userEvent.tab();

    await waitFor(() => {
      expect(getShoppingList).toHaveBeenCalledTimes(3);
    });
    expect(within(rowOfLovelyBoots).getByRole('checkbox')).toBeChecked();
  });
});

describe('when the user updates the product notes', () => {
  it('updates the product note in the shopping list', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const lovelySocks = buildShoppingListProductEdgeWith({
      node: { itemId: 12345, productName: 'Lovely socks', productNote: 'Initial note' },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: { shoppingList: { products: { totalCount: 1, edges: [lovelySocks] } } },
    });

    const getShoppingList = vi.fn().mockReturnValueOnce(shoppingListResponse);
    const updateShoppingLists = vi.fn();

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(getShoppingList())),
      graphql.query('SearchProducts', () =>
        HttpResponse.json(buildSearchProductsResponseWith({ data: { productsSearch: [] } })),
      ),
      graphql.mutation('B2BUpdateShoppingListItems', ({ query }) =>
        HttpResponse.json(updateShoppingLists(query)),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: { company: b2bCompanyWithShoppingListPermissions },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const rowOfLovelySocks = screen.getByRole('row', { name: /Lovely socks/ });

    expect(within(rowOfLovelySocks).getByText('Initial note')).toBeVisible();

    await userEvent.hover(rowOfLovelySocks);

    await userEvent.click(within(rowOfLovelySocks).getByTestId('StickyNote2Icon'));

    const noteModal = screen.getByRole('dialog');

    const noteInput = within(noteModal).getByPlaceholderText('Add notes to products');
    await userEvent.clear(noteInput);

    await userEvent.type(noteInput, 'Updated note');

    const lovelySocksUpdated = buildShoppingListProductEdgeWith({
      node: { ...lovelySocks.node, productNote: 'Updated note' },
    });

    when(updateShoppingLists)
      .calledWith(stringContainingAll('itemId: 12345', 'productNote: "Updated note"'))
      .thenReturn({
        data: { shoppingListsItemsUpdate: { shoppingListsItem: lovelySocksUpdated.node } },
      });

    const shoppingListResponseUpdated = buildShoppingListGraphQLResponseWith({
      data: { shoppingList: { products: { totalCount: 1, edges: [lovelySocksUpdated] } } },
    });

    getShoppingList.mockReturnValueOnce(shoppingListResponseUpdated);

    await userEvent.click(within(noteModal).getByRole('button', { name: 'save' }));

    expect(await within(rowOfLovelySocks).findByText('Updated note')).toBeVisible();
  });
});

describe('when the shopping list is ready for approval', () => {
  it('does not display the "add to list" section', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const readyForApprovalStatusCode = 40;
    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: { name: 'Shopping List 1', status: readyForApprovalStatusCode },
      },
    });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', () =>
        HttpResponse.json(buildSearchProductsResponseWith({ data: { productsSearch: [] } })),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: { company: b2bCompanyWithShoppingListPermissions },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    expect(screen.queryByRole('heading', { name: 'Add to list' })).not.toBeInTheDocument();
  });
});

describe('when shopping list products verify inventory into add to cart', () => {
  it('errors on exceed product inventory', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const variantInfo = buildVariantInfoWith({
      variantSku: 'LVLY-SK-123',
      productId: '73737',
      variantId: '7001',
      minQuantity: 0,
      purchasingDisabled: '0',
      isStock: '1',
      stock: 1,
    });

    const getVariantInfoBySkus = when(vi.fn())
      .calledWith(expect.stringContaining('variantSkus: ["LVLY-SK-123"]'))
      .thenReturn(buildVariantInfoResponseWith({ data: { variantSku: [variantInfo] } }));

    const lovelySocksProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Lovely socks',
        productId: 73737,
        variantSku: 'LVLY-SK-123',
        variantId: 7001,
        productNote: 'Decorative wool socks',
        primaryImage: 'https://example.com/socks.jpg',
        basePrice: '49.00',
        tax: '0.00',
        discount: '0.00',
        quantity: 2,
        optionList: JSON.stringify([
          { valueLabel: 'color', valueText: 'red' },
          { valueLabel: 'size', valueText: 'large' },
        ]),
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: { products: { totalCount: 1, edges: [lovelySocksProductEdge] }, status: 0 },
      },
    });

    const lovelySocksSearchProduct = buildSearchB2BProductWith({
      id: lovelySocksProductEdge.node.productId,
      name: lovelySocksProductEdge.node.productName,
      isPriceHidden: false,
      optionsV3: [
        buildSearchB2BProductV3OptionWith({
          display_name: 'Size',
          option_values: [
            buildSearchB2BProductV3OptionValueWith({ label: 'large', is_default: true }),
          ],
        }),
      ],
    });

    const searchProductsQuerySpy = vi.fn();
    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', ({ query }) => {
        searchProductsQuerySpy(query);

        return HttpResponse.json(
          buildSearchProductsResponseWith({ data: { productsSearch: [lovelySocksSearchProduct] } }),
        );
      }),
      quickAddBySkuHandler(({ query }) => HttpResponse.json(getVariantInfoBySkus(query))),
      graphql.query('CatalogInventory', () =>
        HttpResponse.json(buildCatalogInventoryResponse([variantInfo])),
      ),
      graphql.query('getCart', () =>
        HttpResponse.json<GetCart>({ data: { site: { cart: null } } }),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: { company: b2bCompanyWithShoppingListPermissions },
      initialGlobalContext: { productQuoteEnabled: true, shoppingListEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    expect(searchProductsQuerySpy).toHaveBeenCalledWith(
      expect.stringContaining('productIds: [73737]'),
    );

    const row = screen.getByRole('row', { name: /Lovely socks/ });

    expect(within(row).getByText('Lovely socks')).toBeVisible();
    expect(within(row).getByRole('cell', { name: '2' })).toBeVisible();

    const checkbox = within(row).getByRole('checkbox');

    await userEvent.click(checkbox);

    expect(within(row).getByRole('checkbox')).toBeChecked();

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));

    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to cart/ }));

    await screen.findByText('1 product(s) were not added to cart, please change the quantity');
  });

  it('errors on min quantity not reached', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const variantInfo = buildVariantInfoWith({
      variantSku: 'LVLY-SK-123',
      productId: '73737',
      variantId: '7001',
      minQuantity: 3,
      purchasingDisabled: '0',
      isStock: '1',
      stock: 5,
    });

    const getVariantInfoBySkus = when(vi.fn())
      .calledWith(expect.stringContaining('variantSkus: ["LVLY-SK-123"]'))
      .thenReturn(buildVariantInfoResponseWith({ data: { variantSku: [variantInfo] } }));

    const lovelySocksProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Lovely socks',
        productId: 73737,
        variantSku: 'LVLY-SK-123',
        variantId: 7001,
        productNote: 'Decorative wool socks',
        primaryImage: 'https://example.com/socks.jpg',
        basePrice: '49.00',
        tax: '0.00',
        discount: '0.00',
        quantity: 2,
        optionList: JSON.stringify([
          { valueLabel: 'color', valueText: 'red' },
          { valueLabel: 'size', valueText: 'large' },
        ]),
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: { products: { totalCount: 1, edges: [lovelySocksProductEdge] }, status: 0 },
      },
    });

    const lovelySocksSearchProduct = buildSearchB2BProductWith({
      id: lovelySocksProductEdge.node.productId,
      name: lovelySocksProductEdge.node.productName,
      isPriceHidden: false,
      optionsV3: [
        buildSearchB2BProductV3OptionWith({
          display_name: 'Size',
          option_values: [
            buildSearchB2BProductV3OptionValueWith({ label: 'large', is_default: true }),
          ],
        }),
      ],
    });

    const searchProductsQuerySpy = vi.fn();
    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', ({ query }) => {
        searchProductsQuerySpy(query);

        return HttpResponse.json(
          buildSearchProductsResponseWith({ data: { productsSearch: [lovelySocksSearchProduct] } }),
        );
      }),
      quickAddBySkuHandler(({ query }) => HttpResponse.json(getVariantInfoBySkus(query))),
      graphql.query('CatalogInventory', () =>
        HttpResponse.json(buildCatalogInventoryResponse([variantInfo])),
      ),
      graphql.query('getCart', () =>
        HttpResponse.json<GetCart>({ data: { site: { cart: null } } }),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: { company: b2bCompanyWithShoppingListPermissions },
      initialGlobalContext: { productQuoteEnabled: true, shoppingListEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    expect(searchProductsQuerySpy).toHaveBeenCalledWith(
      expect.stringContaining('productIds: [73737]'),
    );

    const row = screen.getByRole('row', { name: /Lovely socks/ });

    expect(within(row).getByText('Lovely socks')).toBeVisible();
    expect(within(row).getByRole('cell', { name: '2' })).toBeVisible();

    const checkbox = within(row).getByRole('checkbox');

    await userEvent.click(checkbox);

    expect(within(row).getByRole('checkbox')).toBeChecked();

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));

    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to cart/ }));

    await screen.findByText('1 product(s) were not added to cart, please change the quantity');
  });

  it('errors on max quantity exceed', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const variantInfo = buildVariantInfoWith({
      variantSku: 'LVLY-SK-123',
      productId: '73737',
      variantId: '7001',
      maxQuantity: 3,
      purchasingDisabled: '0',
      isStock: '1',
      stock: 5,
    });

    const getVariantInfoBySkus = when(vi.fn())
      .calledWith(expect.stringContaining('variantSkus: ["LVLY-SK-123"]'))
      .thenReturn(buildVariantInfoResponseWith({ data: { variantSku: [variantInfo] } }));

    const lovelySocksProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Lovely socks',
        productId: 73737,
        variantSku: 'LVLY-SK-123',
        variantId: 7001,
        productNote: 'Decorative wool socks',
        primaryImage: 'https://example.com/socks.jpg',
        basePrice: '49.00',
        tax: '0.00',
        discount: '0.00',
        quantity: 4,
        optionList: JSON.stringify([
          { valueLabel: 'color', valueText: 'red' },
          { valueLabel: 'size', valueText: 'large' },
        ]),
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: { products: { totalCount: 1, edges: [lovelySocksProductEdge] }, status: 0 },
      },
    });

    const lovelySocksSearchProduct = buildSearchB2BProductWith({
      id: lovelySocksProductEdge.node.productId,
      name: lovelySocksProductEdge.node.productName,
      isPriceHidden: false,
      optionsV3: [
        buildSearchB2BProductV3OptionWith({
          display_name: 'Size',
          option_values: [
            buildSearchB2BProductV3OptionValueWith({ label: 'large', is_default: true }),
          ],
        }),
      ],
    });

    const searchProductsQuerySpy = vi.fn();
    const getShoppingList = vi.fn();

    when(getShoppingList).calledWith().thenReturn(shoppingListResponse);

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', ({ query }) => {
        searchProductsQuerySpy(query);

        return HttpResponse.json(
          buildSearchProductsResponseWith({ data: { productsSearch: [lovelySocksSearchProduct] } }),
        );
      }),
      quickAddBySkuHandler(({ query }) => HttpResponse.json(getVariantInfoBySkus(query))),
      graphql.query('CatalogInventory', () =>
        HttpResponse.json(buildCatalogInventoryResponse([variantInfo])),
      ),
      graphql.query('getCart', () =>
        HttpResponse.json<GetCart>({ data: { site: { cart: null } } }),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: { company: b2bCompanyWithShoppingListPermissions },
      initialGlobalContext: { productQuoteEnabled: true, shoppingListEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    expect(searchProductsQuerySpy).toHaveBeenCalledWith(
      expect.stringContaining('productIds: [73737]'),
    );

    const row = screen.getByRole('row', { name: /Lovely socks/ });

    expect(within(row).getByText('Lovely socks')).toBeVisible();
    expect(within(row).getByRole('cell', { name: '4' })).toBeVisible();

    const checkbox = within(row).getByRole('checkbox');

    await userEvent.click(checkbox);

    expect(within(row).getByRole('checkbox')).toBeChecked();

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));

    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to cart/ }));

    await screen.findByText('1 product(s) were not added to cart, please change the quantity');
  });
});

describe('Add to quote', () => {
  it('add shopping list to draft quote', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const searchProductsQuerySpy = vi.fn();

    const variantInfo = buildVariantInfoWith({
      variantSku: 'LVLY-SK-123',
      productId: '73737',
      variantId: '7001',
      maxQuantity: 3,
      purchasingDisabled: '0',
      isStock: '1',
      stock: 5,
    });

    const getVariantInfoBySkus = when(vi.fn())
      .calledWith(expect.stringContaining('variantSkus: ["LVLY-SK-123"]'))
      .thenReturn(buildVariantInfoResponseWith({ data: { variantSku: [variantInfo] } }));

    const lovelySocksProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Lovely socks',
        productId: 73737,
        variantSku: 'LVLY-SK-123',
        variantId: 7001,
        productNote: 'Decorative wool socks',
        primaryImage: 'https://example.com/socks.jpg',
        basePrice: '49.00',
        tax: '0.00',
        discount: '0.00',
        quantity: 4,
        optionList: JSON.stringify([
          { valueLabel: 'color', valueText: 'red' },
          { valueLabel: 'size', valueText: 'large' },
        ]),
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: { products: { totalCount: 1, edges: [lovelySocksProductEdge] }, status: 0 },
      },
    });

    const lovelySocksSearchProduct = buildSearchB2BProductWith({
      id: lovelySocksProductEdge.node.productId,
      name: lovelySocksProductEdge.node.productName,
      isPriceHidden: false,
      sku: lovelySocksProductEdge.node.variantSku,
      variants: [
        buildSearchB2BProductVariantWith({
          sku: lovelySocksProductEdge.node.variantSku,
        }),
      ],
      optionsV3: [
        buildSearchB2BProductV3OptionWith({
          display_name: 'Size',
          option_values: [
            buildSearchB2BProductV3OptionValueWith({ label: 'large', is_default: true }),
          ],
        }),
      ],
    });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', ({ query }) => {
        searchProductsQuerySpy(query);

        return HttpResponse.json(
          buildSearchProductsResponseWith({ data: { productsSearch: [lovelySocksSearchProduct] } }),
        );
      }),
      quickAddBySkuHandler(({ query }) => HttpResponse.json(getVariantInfoBySkus(query))),
      graphql.query('CatalogInventory', () =>
        HttpResponse.json(buildCatalogInventoryResponse([variantInfo])),
      ),
      graphql.query('getCart', () =>
        HttpResponse.json<GetCart>({ data: { site: { cart: null } } }),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: { company: b2bCompanyWithShoppingListPermissions },
      initialGlobalContext: { productQuoteEnabled: true, shoppingListEnabled: true },
    });

    await screen.findByRole('heading', { name: /add to list/i });

    const row = screen.getByRole('row', { name: /Lovely socks/ });

    expect(within(row).getByText('Lovely socks')).toBeVisible();
    expect(within(row).getByRole('cell', { name: '4' })).toBeVisible();

    const checkbox = within(row).getByRole('checkbox');

    await userEvent.click(checkbox);

    expect(within(row).getByRole('checkbox')).toBeChecked();

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));

    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to quote/ }));

    await screen.findByText('Products were added to your quote');
  });

  it('calls validateProducts query when NP/OOS flag is enabled', async () => {
    const backorderEnabled = true;

    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const searchProductsQuerySpy = vi.fn();

    const variantInfo = buildVariantInfoWith({
      variantSku: 'LVLY-SK-123',
      productId: '73737',
      variantId: '7001',
      maxQuantity: 3,
      purchasingDisabled: '0',
      isStock: '1',
      stock: 5,
    });

    const getVariantInfoBySkus = when(vi.fn())
      .calledWith(expect.stringContaining('variantSkus: ["LVLY-SK-123"]'))
      .thenReturn(buildVariantInfoResponseWith({ data: { variantSku: [variantInfo] } }));

    const lovelySocksProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Lovely socks',
        productId: 73737,
        variantSku: 'LVLY-SK-123',
        variantId: 7001,
        productNote: 'Decorative wool socks',
        primaryImage: 'https://example.com/socks.jpg',
        basePrice: '49.00',
        tax: '0.00',
        discount: '0.00',
        quantity: 4,
        optionList: JSON.stringify([
          { valueLabel: 'color', valueText: 'red', option_id: '1', option_value: 'red' },
          { valueLabel: 'size', valueText: 'large', option_id: '2', option_value: 'large' },
        ]),
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: { products: { totalCount: 1, edges: [lovelySocksProductEdge] }, status: 0 },
      },
    });

    const lovelySocksSearchProduct = buildSearchB2BProductWith({
      id: lovelySocksProductEdge.node.productId,
      name: lovelySocksProductEdge.node.productName,
      isPriceHidden: false,
      sku: lovelySocksProductEdge.node.variantSku,
      variants: [
        buildSearchB2BProductVariantWith({
          sku: lovelySocksProductEdge.node.variantSku,
        }),
      ],
      optionsV3: [
        buildSearchB2BProductV3OptionWith({
          display_name: 'Size',
          option_values: [
            buildSearchB2BProductV3OptionValueWith({ label: 'large', is_default: true }),
          ],
        }),
      ],
    });

    const validateProducts = when(vi.fn())
      .calledWith({
        products: [
          {
            productId: 73737,
            variantId: lovelySocksProductEdge.node.variantId,
            quantity: 4,
            productOptions: [
              { optionId: 1, optionValue: 'red' },
              { optionId: 2, optionValue: 'large' },
            ],
          },
        ],
      })
      .thenReturn({
        data: {
          validateProducts: {
            products: [{ responseType: 'SUCCESS', message: '' }],
          },
        },
      });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', ({ query }) => {
        searchProductsQuerySpy(query);

        return HttpResponse.json(
          buildSearchProductsResponseWith({ data: { productsSearch: [lovelySocksSearchProduct] } }),
        );
      }),
      quickAddBySkuHandler(({ query }) => HttpResponse.json(getVariantInfoBySkus(query))),
      graphql.query('CatalogInventory', () =>
        HttpResponse.json(buildCatalogInventoryResponse([variantInfo])),
      ),
      graphql.query('getCart', () =>
        HttpResponse.json<GetCart>({ data: { site: { cart: null } } }),
      ),
      graphql.query('ValidateProducts', ({ variables }) =>
        HttpResponse.json(validateProducts(variables)),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: {
        company: b2bCompanyWithShoppingListPermissions,
        global: buildGlobalStateWith({
          backorderEnabled,
          blockPendingQuoteNonPurchasableOOS: { isEnableProduct: true },
        }),
      },
      initialGlobalContext: { productQuoteEnabled: true, shoppingListEnabled: true },
    });

    await screen.findByRole('heading', { name: /add to list/i });

    const row = screen.getByRole('row', { name: /Lovely socks/ });

    expect(within(row).getByText('Lovely socks')).toBeVisible();
    expect(within(row).getByRole('cell', { name: '4' })).toBeVisible();

    const checkbox = within(row).getByRole('checkbox');

    await userEvent.click(checkbox);

    expect(within(row).getByRole('checkbox')).toBeChecked();

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));

    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to quote/ }));

    expect(await screen.findByText('Products were added to your quote')).toBeVisible();
  });

  it('adds to quote when threshold error occurs and NP/OOS flag is enabled', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const getVariantInfoBySkus = vi.fn();
    const searchProductsQuerySpy = vi.fn();

    const variantInfo = buildVariantInfoWith({
      variantSku: 'LVLY-SK-123',
      productId: '73737',
      variantId: '7001',
      maxQuantity: 3,
      purchasingDisabled: '0',
      isStock: '1',
      stock: 5,
    });

    when(getVariantInfoBySkus)
      .calledWith(expect.stringContaining('variantSkus: ["LVLY-SK-123"]'))
      .thenDo(() => buildVariantInfoResponseWith({ data: { variantSku: [variantInfo] } }));

    const lovelySocksProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Lovely socks',
        productId: 73737,
        variantSku: 'LVLY-SK-123',
        variantId: 7001,
        productNote: 'Decorative wool socks',
        primaryImage: 'https://example.com/socks.jpg',
        basePrice: '49.00',
        tax: '0.00',
        discount: '0.00',
        quantity: 4,
        optionList: JSON.stringify([
          { valueLabel: 'color', valueText: 'red', option_id: '1', option_value: 'red' },
          { valueLabel: 'size', valueText: 'large', option_id: '2', option_value: 'large' },
        ]),
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: { products: { totalCount: 1, edges: [lovelySocksProductEdge] }, status: 0 },
      },
    });

    const lovelySocksSearchProduct = buildSearchB2BProductWith({
      id: lovelySocksProductEdge.node.productId,
      name: lovelySocksProductEdge.node.productName,
      isPriceHidden: false,
      sku: lovelySocksProductEdge.node.variantSku,
      variants: [
        buildSearchB2BProductVariantWith({
          sku: lovelySocksProductEdge.node.variantSku,
        }),
      ],
      optionsV3: [
        buildSearchB2BProductV3OptionWith({
          display_name: 'Size',
          option_values: [
            buildSearchB2BProductV3OptionValueWith({ label: 'large', is_default: true }),
          ],
        }),
      ],
    });

    const validateProducts = when(vi.fn())
      .calledWith({
        products: [
          {
            productId: 73737,
            variantId: lovelySocksProductEdge.node.variantId,
            quantity: 4,
            productOptions: expect.any(Array),
          },
        ],
      })
      .thenReturn({
        data: {
          validateProducts: {
            products: [
              {
                responseType: 'ERROR',
                message: 'You need to purchase a minimum of 5 of the LVLY-SK-123 per order.',
                errorCode: 'OTHER',
                product: {
                  availableToSell: 0,
                },
              },
            ],
          },
        },
      });

    server.use(
      graphql.query('B2BShoppingListDetails', async () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', ({ query }) => {
        searchProductsQuerySpy(query);

        return HttpResponse.json(
          buildSearchProductsResponseWith({ data: { productsSearch: [lovelySocksSearchProduct] } }),
        );
      }),
      quickAddBySkuHandler(({ query }) => HttpResponse.json(getVariantInfoBySkus(query))),
      graphql.query('CatalogInventory', () =>
        HttpResponse.json(buildCatalogInventoryResponse([variantInfo])),
      ),
      graphql.query('getCart', () =>
        HttpResponse.json<GetCart>({ data: { site: { cart: null } } }),
      ),
      graphql.query('ValidateProducts', ({ variables }) =>
        HttpResponse.json(validateProducts(variables)),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: {
        company: b2bCompanyWithShoppingListPermissions,
        global: buildGlobalStateWith({
          backorderEnabled: true,
          blockPendingQuoteNonPurchasableOOS: { isEnableProduct: true },
        }),
      },
      initialGlobalContext: { productQuoteEnabled: true, shoppingListEnabled: true },
    });

    await screen.findByRole('heading', { name: /add to list/i });

    const row = screen.getByRole('row', { name: /Lovely socks/ });
    const checkbox = within(row).getByRole('checkbox');
    await userEvent.click(checkbox);

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to quote/ }));

    expect(await screen.findByText('Products were added to your quote')).toBeInTheDocument();
  });

  it('adds to quote when threshold error occurs and NP/OOS flag is disabled', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const getVariantInfoBySkus = vi.fn();
    const searchProductsQuerySpy = vi.fn();

    const variantInfo = buildVariantInfoWith({
      variantSku: 'LVLY-SK-123',
      productId: '73737',
      variantId: '7001',
      maxQuantity: 3,
      purchasingDisabled: '0',
      isStock: '1',
      stock: 5,
    });

    when(getVariantInfoBySkus)
      .calledWith(expect.stringContaining('variantSkus: ["LVLY-SK-123"]'))
      .thenDo(() => buildVariantInfoResponseWith({ data: { variantSku: [variantInfo] } }));

    const lovelySocksProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Lovely socks',
        productId: 73737,
        variantSku: 'LVLY-SK-123',
        variantId: 7001,
        productNote: 'Decorative wool socks',
        primaryImage: 'https://example.com/socks.jpg',
        basePrice: '49.00',
        tax: '0.00',
        discount: '0.00',
        quantity: 4,
        optionList: JSON.stringify([
          { valueLabel: 'color', valueText: 'red', option_id: '1', option_value: 'red' },
          { valueLabel: 'size', valueText: 'large', option_id: '2', option_value: 'large' },
        ]),
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: { products: { totalCount: 1, edges: [lovelySocksProductEdge] }, status: 0 },
      },
    });

    const lovelySocksSearchProduct = buildSearchB2BProductWith({
      id: lovelySocksProductEdge.node.productId,
      name: lovelySocksProductEdge.node.productName,
      isPriceHidden: false,
      sku: lovelySocksProductEdge.node.variantSku,
      variants: [
        buildSearchB2BProductVariantWith({
          sku: lovelySocksProductEdge.node.variantSku,
        }),
      ],
      optionsV3: [
        buildSearchB2BProductV3OptionWith({
          display_name: 'Size',
          option_values: [
            buildSearchB2BProductV3OptionValueWith({ label: 'large', is_default: true }),
          ],
        }),
      ],
    });

    const validateProducts = when(vi.fn())
      .calledWith({
        products: [
          {
            productId: 73737,
            variantId: lovelySocksProductEdge.node.variantId,
            quantity: 4,
            productOptions: expect.any(Array),
          },
        ],
      })
      .thenReturn({
        data: {
          validateProducts: {
            products: [
              {
                responseType: 'ERROR',
                message: 'You need to purchase a minimum of 5 of the LVLY-SK-123 per order.',
                errorCode: 'OTHER',
                product: {
                  availableToSell: 0,
                },
              },
            ],
          },
        },
      });

    server.use(
      graphql.query('B2BShoppingListDetails', async () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', ({ query }) => {
        searchProductsQuerySpy(query);

        return HttpResponse.json(
          buildSearchProductsResponseWith({ data: { productsSearch: [lovelySocksSearchProduct] } }),
        );
      }),
      quickAddBySkuHandler(({ query }) => HttpResponse.json(getVariantInfoBySkus(query))),
      graphql.query('CatalogInventory', () =>
        HttpResponse.json(buildCatalogInventoryResponse([variantInfo])),
      ),
      graphql.query('getCart', () =>
        HttpResponse.json<GetCart>({ data: { site: { cart: null } } }),
      ),
      graphql.query('ValidateProducts', ({ variables }) =>
        HttpResponse.json(validateProducts(variables)),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: {
        company: b2bCompanyWithShoppingListPermissions,
        global: buildGlobalStateWith({
          backorderEnabled: true,
          blockPendingQuoteNonPurchasableOOS: { isEnableProduct: false },
        }),
      },
      initialGlobalContext: { productQuoteEnabled: true, shoppingListEnabled: true },
    });

    await screen.findByRole('heading', { name: /add to list/i });

    const row = screen.getByRole('row', { name: /Lovely socks/ });
    const checkbox = within(row).getByRole('checkbox');
    await userEvent.click(checkbox);

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to quote/ }));
    expect(screen.getByText('Products were added to your quote')).toBeInTheDocument();
  });
});

describe('CSV upload and add to quote flow', () => {
  it('should successfully upload CSV products and add them to quote', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const initialShoppingList = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: {
          name: 'Shopping List 1',
          id: '272989',
          status: 0,
          products: {
            totalCount: 0,
            edges: [],
          },
        },
      },
    });

    const csvProducts = [
      buildCSVProductWith({
        id: 'CSV-001',
        products: {
          productId: '73737',
          variantId: '12345',
          itemId: 12346,
          productName: 'CSV Product 1',
          variantSku: 'CSV-001',
          quantity: 2,
          basePrice: '29.99',
        },
        qty: '2',
      }),
      buildCSVProductWith({
        id: 'CSV-002',
        products: {
          productId: '73738',
          variantId: '12346',
          itemId: 12345,
          productName: 'CSV Product 2',
          variantSku: 'CSV-002',
          quantity: 3,
          basePrice: '19.99',
        },
        qty: '3',
      }),
    ];

    const updatedShoppingList = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: {
          status: 0,
          products: {
            totalCount: csvProducts.length,
            edges: csvProducts.map((csvProduct) =>
              buildShoppingListProductEdgeWith({
                node: {
                  productId: parseInt(csvProduct.products.productId, 10),
                  variantId: parseInt(csvProduct.products.variantId, 10),
                  productName: csvProduct.products.productName,
                  variantSku: csvProduct.products.variantSku,
                  quantity: parseInt(csvProduct.qty, 10),
                  basePrice: csvProduct.products.basePrice,
                  tax: '0.00',
                  discount: '0.00',
                  optionList: '[]',
                },
              }),
            ),
          },
        },
      },
    });

    let currentShoppingList = initialShoppingList;

    server.use(
      graphql.query('B2BShoppingListDetails', () => {
        return HttpResponse.json(currentShoppingList);
      }),
      graphql.mutation('B2BShoppingListsItemsCreate', () => {
        const shoppingListProducts = csvProducts.map((csvProduct) =>
          buildShoppingListProductEdgeWith({
            node: {
              itemId: csvProduct.products.itemId,
              productId: parseInt(csvProduct.products.productId, 10),
              variantId: parseInt(csvProduct.products.variantId, 10),
              productName: csvProduct.products.productName,
              variantSku: csvProduct.products.variantSku,
              quantity: parseInt(csvProduct.qty, 10),
              basePrice: '29.99',
              tax: '0.00',
              discount: '0.00',
              optionList: JSON.stringify([]),
              primaryImage: '',
              productNote: '',
            },
          }),
        );

        // Update the current shopping list to include the newly added products
        currentShoppingList = buildShoppingListGraphQLResponseWith({
          data: {
            shoppingList: {
              name: 'Shopping List 1',
              status: 30,
              id: '272989',
              products: {
                totalCount: csvProducts.length,
                edges: shoppingListProducts,
              },
            },
          },
        });

        return HttpResponse.json(
          buildB2BShoppingListsItemsCreateResponseWith({
            data: {
              shoppingListsItemsCreate: {
                shoppingListsItems: csvProducts.map((csvProduct) =>
                  buildShoppingListItemWith({
                    itemId: parseInt(csvProduct.products.variantId, 10),
                    productId: parseInt(csvProduct.products.productId, 10),
                    variantId: parseInt(csvProduct.products.variantId, 10),
                    productName: csvProduct.products.productName,
                    variantSku: csvProduct.products.variantSku,
                    quantity: parseInt(csvProduct.qty, 10),
                  }),
                ),
              },
            },
          }),
        );
      }),
      graphql.query('SearchProducts', () => {
        const response = {
          data: {
            productsSearch: csvProducts.map((csvProduct) =>
              buildSearchB2BProductWith({
                id: parseInt(csvProduct.products.productId, 10),
                name: csvProduct.products.productName,
                sku: csvProduct.products.variantSku,
                isPriceHidden: false,
                variants: [
                  buildSearchB2BProductVariantWith({
                    sku: csvProduct.products.variantSku,
                    variant_id: parseInt(csvProduct.products.variantId, 10),
                  }),
                ],
              }),
            ),
          },
        };
        return HttpResponse.json(response);
      }),
      quickAddBySkuHandler(() => {
        const response = buildVariantInfoResponseWith({
          data: {
            variantSku: csvProducts.map((csvProduct) =>
              buildVariantInfoWith({
                productId: csvProduct.products.productId,
                variantId: csvProduct.products.variantId,
                variantSku: csvProduct.products.variantSku,
                productName: csvProduct.products.productName,
                isStock: '1',
                stock: 100,
                purchasingDisabled: '0',
              }),
            ),
          },
        });
        return HttpResponse.json(response);
      }),
      graphql.query('priceProducts', () => {
        return HttpResponse.json({
          data: {
            priceProducts: csvProducts.map((csvProduct) =>
              buildProductPriceWith({
                productId: parseInt(csvProduct.products.productId, 10),
                variantId: parseInt(csvProduct.products.variantId, 10),
                options: [],
              }),
            ),
          },
        });
      }),
      graphql.mutation('AddItemsToShoppingList', () => {
        return HttpResponse.json({
          data: {
            shoppingListsItemsCreate: {
              shoppingListsItems: csvProducts.map((csvProduct) =>
                buildShoppingListItemWith({
                  itemId: parseInt(csvProduct.products.variantId, 10),
                  productId: parseInt(csvProduct.products.productId, 10),
                  variantId: parseInt(csvProduct.products.variantId, 10),
                  productName: csvProduct.products.productName,
                  variantSku: csvProduct.products.variantSku,
                  quantity: parseInt(csvProduct.qty, 10),
                }),
              ),
            },
          },
        });
      }),
      graphql.mutation('ProductUpload', () => {
        currentShoppingList = updatedShoppingList;
        return HttpResponse.json(
          buildProductUploadResponseWith({
            data: {
              productUpload: {
                result: {
                  validProduct: csvProducts.map((product, index) => ({
                    ...product,
                    id: 33223,
                    products: {
                      ...product.products,
                      itemId: parseInt(product.products.variantId, 10),
                      id: 33223,
                    },
                    row: index + 1,
                  })),
                },
              },
            },
          }),
        );
      }),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: { company: b2bCompanyWithShoppingListPermissions },
      initialGlobalContext: {
        productQuoteEnabled: true,
        shoppingListEnabled: true,
      },
    });

    await screen.findByRole('heading', { name: /add to list/i });

    const uploadButton = screen.getByRole('button', { name: /bulk upload csv/i });
    await userEvent.click(uploadButton);

    const dialog = await screen.findByRole('dialog', { name: /bulk upload/i });

    const csvContent = 'variant_sku,qty\nCSV-001,2\nCSV-002,3';
    const file = new File([csvContent], 'products.csv', { type: 'text/csv' });

    const dropzoneInput = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    if (!dropzoneInput) {
      throw new Error('File input not found');
    }

    const files = [file];

    await userEvent.upload(dropzoneInput, files);

    await within(dialog).findByText('products.csv');
    await within(dialog).findByText('products.csv');

    const addToListButton = screen.getByRole('button', { name: /add to list/i });
    await userEvent.click(addToListButton);

    expect(await screen.findByText('CSV Product 1')).toBeVisible();
    expect(await screen.findByText('CSV Product 2')).toBeVisible();

    const row = screen.getByRole('row', { name: /CSV Product 1/i });

    const checkbox = within(row).getByRole('checkbox');

    await userEvent.click(checkbox);

    expect(within(row).getByRole('checkbox')).toBeChecked();

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));

    const addToQuoteOption = screen.getByRole('menuitem', { name: /add selected to quote/i });
    await userEvent.click(addToQuoteOption);

    await screen.findByText(/products were added to your quote/i);
    expect(screen.getByText(/view quote/i)).toBeVisible();
  });
});

describe('when backend validation is enabled', () => {
  const preloadedState = {
    company: b2bCompanyWithShoppingListPermissions,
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

  it('errors on exceed product inventory', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const variantInfo = buildVariantInfoWith({
      variantSku: 'LVLY-SK-123',
      productId: '73737',
      variantId: '7001',
      inventoryTracking: 'product',
      availableToSell: 4,
      unlimitedBackorder: false,
      totalOnHand: 2,
      backorderMessage: 'Lead time: 2-4 weeks',
    });

    const getVariantInfoBySkus = when(vi.fn())
      .calledWith(expect.stringContaining('variantSkus: ["LVLY-SK-123"]'))
      .thenReturn(buildVariantInfoResponseWith({ data: { variantSku: [variantInfo] } }));

    const lovelySocksProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Lovely socks',
        productId: 73737,
        variantSku: 'LVLY-SK-123',
        variantId: 7001,
        quantity: 4,
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: { products: { totalCount: 1, edges: [lovelySocksProductEdge] }, status: 0 },
      },
    });

    const searchProductsQuery = when(vi.fn())
      .calledWith(expect.stringContaining('productIds: [73737]'))
      .thenReturn(
        buildSearchProductsResponseWith({
          data: {
            productsSearch: [
              buildSearchB2BProductWith({
                id: lovelySocksProductEdge.node.productId,
                name: lovelySocksProductEdge.node.productName,
                inventoryTracking: 'product',
                availableToSell: 2,
                unlimitedBackorder: false,
                orderQuantityMaximum: 0,
                orderQuantityMinimum: 0,
                variants: [],
              }),
            ],
          },
        }),
      );

    const validateProducts = when(vi.fn())
      .calledWith({
        products: [
          {
            productId: lovelySocksProductEdge.node.productId,
            variantId: lovelySocksProductEdge.node.variantId,
            quantity: lovelySocksProductEdge.node.quantity,
            productOptions: expect.any(Array),
          },
        ],
        target: 'CART',
      })
      .thenReturn({
        data: {
          validateProducts: {
            products: [
              {
                responseType: 'ERROR',
                message: 'Out of stock',
                errorCode: 'OOS',
                product: { availableToSell: 1 },
              },
            ],
          },
        },
      });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', ({ query }) => HttpResponse.json(searchProductsQuery(query))),
      quickAddBySkuHandler(({ query }) => HttpResponse.json(getVariantInfoBySkus(query))),
      graphql.query('CatalogInventory', () =>
        HttpResponse.json(buildCatalogInventoryResponse([variantInfo])),
      ),
      graphql.query('getCart', () =>
        HttpResponse.json<GetCart>({ data: { site: { cart: null } } }),
      ),
      graphql.mutation('createCartSimple', () =>
        HttpResponse.json({
          data: { cart: { addCartLineItems: null } },
          errors: [{ message: 'Cart add failed' }],
        }),
      ),
      graphql.query('ValidateProducts', ({ variables }) =>
        HttpResponse.json(validateProducts(variables)),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState,
      initialGlobalContext: { productQuoteEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const table = screen.getByRole('table');
    await userEvent.click(within(table).getAllByRole('checkbox')[0]); // select-all checkbox

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));

    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to cart/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Add to cart' });

    expect(
      within(dialog).getByText('1 product(s) were not added to cart, please change the quantity'),
    ).toBeVisible();

    expect(within(dialog).getByText('1 available')).toBeVisible();
    expect(within(dialog).getByText('2 ready to ship')).toBeVisible();
    expect(within(dialog).getByText('2 will be backordered')).toBeVisible();
    expect(within(dialog).getByText('Lead time: 2-4 weeks')).toBeVisible();
  });

  it('respects unlimited backorder stock', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const variantInfo = buildVariantInfoWith({ variantSku: 'LVLY-SK-123' });

    const getVariantInfoBySkus = when(vi.fn())
      .calledWith(expect.stringContaining('variantSkus: ["LVLY-SK-123"]'))
      .thenReturn(buildVariantInfoResponseWith({ data: { variantSku: [variantInfo] } }));

    const lovelySocksProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Lovely socks',
        productId: 73737,
        variantSku: 'LVLY-SK-123',
        variantId: 7001,
        quantity: 4,
      },
    });

    const searchProductsQuery = when(vi.fn())
      .calledWith(expect.stringContaining('productIds: [73737]'))
      .thenReturn(
        buildSearchProductsResponseWith({
          data: {
            productsSearch: [
              buildSearchB2BProductWith({
                id: lovelySocksProductEdge.node.productId,
                name: lovelySocksProductEdge.node.productName,
                inventoryTracking: 'product',
                availableToSell: 2, // 2 available to sell
                unlimitedBackorder: true, // unlimited backorder
                orderQuantityMaximum: 0,
                orderQuantityMinimum: 0,
                variants: [],
              }),
            ],
          },
        }),
      );

    const validateProducts = when(vi.fn())
      .calledWith({
        products: [
          {
            productId: lovelySocksProductEdge.node.productId,
            variantId: lovelySocksProductEdge.node.variantId,
            quantity: lovelySocksProductEdge.node.quantity,
            productOptions: expect.any(Array),
          },
        ],
        target: 'CART',
      })
      .thenReturn({
        data: {
          validateProducts: {
            products: [
              {
                responseType: 'ERROR',
                message: 'Failed validation',
                errorCode: 'OTHER',
                product: { availableToSell: 1 },
              },
            ],
          },
        },
      });

    server.use(
      graphql.query('B2BShoppingListDetails', () =>
        HttpResponse.json(
          buildShoppingListGraphQLResponseWith({
            data: {
              shoppingList: {
                products: { totalCount: 1, edges: [lovelySocksProductEdge] },
                status: 0,
              },
            },
          }),
        ),
      ),
      graphql.query('SearchProducts', ({ query }) => HttpResponse.json(searchProductsQuery(query))),
      quickAddBySkuHandler(({ query }) => HttpResponse.json(getVariantInfoBySkus(query))),
      graphql.query('CatalogInventory', () =>
        HttpResponse.json(buildCatalogInventoryResponse([variantInfo])),
      ),
      graphql.query('getCart', () =>
        HttpResponse.json<GetCart>({ data: { site: { cart: null } } }),
      ),
      graphql.mutation('createCartSimple', () =>
        HttpResponse.json({
          data: { cart: { addCartLineItems: null } },
          errors: [{ message: 'Cart add failed' }],
        }),
      ),
      graphql.query('ValidateProducts', ({ variables }) =>
        HttpResponse.json(validateProducts(variables)),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState,
      initialGlobalContext: { productQuoteEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    expect(searchProductsQuery).toHaveBeenCalledWith(
      expect.stringContaining('productIds: [73737]'),
    );

    const table = screen.getByRole('table');
    await userEvent.click(within(table).getAllByRole('checkbox')[0]); // select-all checkbox

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));

    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to cart/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Add to cart' });

    expect(
      within(dialog).getByText('1 product(s) were not added to cart, please change the quantity'),
    ).toBeVisible();

    expect(within(dialog).queryByText('1 available')).not.toBeInTheDocument();
  });

  it('errors on min quantity not reached', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const variantInfo = buildVariantInfoWith({ variantSku: 'LVLY-SK-123' });

    const getVariantInfoBySkus = when(vi.fn())
      .calledWith(expect.stringContaining('variantSkus: ["LVLY-SK-123"]'))
      .thenReturn(buildVariantInfoResponseWith({ data: { variantSku: [variantInfo] } }));

    const lovelySocksProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Lovely socks',
        productId: 73737,
        variantSku: 'LVLY-SK-123',
        variantId: 7001,
        quantity: 2,
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: { products: { totalCount: 1, edges: [lovelySocksProductEdge] }, status: 0 },
      },
    });

    const searchProductsQuery = when(vi.fn())
      .calledWith(expect.stringContaining('productIds: [73737]'))
      .thenReturn(
        buildSearchProductsResponseWith({
          data: {
            productsSearch: [
              buildSearchB2BProductWith({
                id: lovelySocksProductEdge.node.productId,
                name: lovelySocksProductEdge.node.productName,
                inventoryTracking: 'product',
                availableToSell: 20,
                unlimitedBackorder: false,
                orderQuantityMaximum: 0,
                orderQuantityMinimum: 5,
                variants: [],
              }),
            ],
          },
        }),
      );

    const validateProducts = when(vi.fn())
      .calledWith({
        products: [
          {
            productId: lovelySocksProductEdge.node.productId,
            variantId: lovelySocksProductEdge.node.variantId,
            quantity: lovelySocksProductEdge.node.quantity,
            productOptions: expect.any(Array),
          },
        ],
        target: 'CART',
      })
      .thenReturn({
        data: {
          validateProducts: {
            products: [
              {
                responseType: 'ERROR',
                message: 'Min quantity not reached',
                errorCode: 'OTHER',
                product: { availableToSell: 20 },
              },
            ],
          },
        },
      });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', ({ query }) => HttpResponse.json(searchProductsQuery(query))),
      quickAddBySkuHandler(({ query }) => HttpResponse.json(getVariantInfoBySkus(query))),
      graphql.query('CatalogInventory', () =>
        HttpResponse.json(buildCatalogInventoryResponse([variantInfo])),
      ),
      graphql.query('getCart', () =>
        HttpResponse.json<GetCart>({ data: { site: { cart: null } } }),
      ),
      graphql.mutation('createCartSimple', () =>
        HttpResponse.json({
          data: { cart: { addCartLineItems: null } },
          errors: [{ message: 'Cart add failed' }],
        }),
      ),
      graphql.query('ValidateProducts', ({ variables }) =>
        HttpResponse.json(validateProducts(variables)),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState,
      initialGlobalContext: { productQuoteEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const table = screen.getByRole('table');
    await userEvent.click(within(table).getAllByRole('checkbox')[0]); // select-all checkbox

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));

    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to cart/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Add to cart' });

    expect(
      within(dialog).getByText('1 product(s) were not added to cart, please change the quantity'),
    ).toBeVisible();

    expect(within(dialog).getByText('Min is 5')).toBeVisible();
  });

  it('errors on max quantity exceed', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const variantInfo = buildVariantInfoWith({ variantSku: 'LVLY-SK-123' });

    const getVariantInfoBySkus = when(vi.fn())
      .calledWith(expect.stringContaining('variantSkus: ["LVLY-SK-123"]'))
      .thenReturn(buildVariantInfoResponseWith({ data: { variantSku: [variantInfo] } }));

    const lovelySocksProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Lovely socks',
        productId: 73737,
        variantSku: 'LVLY-SK-123',
        variantId: 7001,
        quantity: 4,
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: { products: { totalCount: 1, edges: [lovelySocksProductEdge] }, status: 0 },
      },
    });

    const searchProductsQuery = when(vi.fn())
      .calledWith(expect.stringContaining('productIds: [73737]'))
      .thenReturn(
        buildSearchProductsResponseWith({
          data: {
            productsSearch: [
              buildSearchB2BProductWith({
                id: lovelySocksProductEdge.node.productId,
                name: lovelySocksProductEdge.node.productName,
                inventoryTracking: 'product',
                isPriceHidden: false,
                availableToSell: 0,
                unlimitedBackorder: true,
                orderQuantityMaximum: 3,
                orderQuantityMinimum: 0,
                variants: [],
              }),
            ],
          },
        }),
      );

    const validateProducts = when(vi.fn())
      .calledWith({
        products: [
          {
            productId: lovelySocksProductEdge.node.productId,
            variantId: lovelySocksProductEdge.node.variantId,
            quantity: lovelySocksProductEdge.node.quantity,
            productOptions: expect.any(Array),
          },
        ],
        target: 'CART',
      })
      .thenReturn({
        data: {
          validateProducts: {
            products: [
              {
                responseType: 'ERROR',
                message: 'Max quantity exceeded',
                errorCode: 'OTHER',
                product: { availableToSell: 0 },
              },
            ],
          },
        },
      });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', ({ query }) => HttpResponse.json(searchProductsQuery(query))),
      quickAddBySkuHandler(({ query }) => HttpResponse.json(getVariantInfoBySkus(query))),
      graphql.query('CatalogInventory', () =>
        HttpResponse.json(buildCatalogInventoryResponse([variantInfo])),
      ),
      graphql.query('getCart', () =>
        HttpResponse.json<GetCart>({ data: { site: { cart: null } } }),
      ),
      graphql.mutation('createCartSimple', () =>
        HttpResponse.json({
          data: { cart: { addCartLineItems: null } },
          errors: [{ message: 'Cart add failed' }],
        }),
      ),
      graphql.query('ValidateProducts', ({ variables }) =>
        HttpResponse.json(validateProducts(variables)),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState,
      initialGlobalContext: { productQuoteEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const table = screen.getByRole('table');
    await userEvent.click(within(table).getAllByRole('checkbox')[0]); // select-all checkbox

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));

    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to cart/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Add to cart' });

    expect(
      within(dialog).getByText('1 product(s) were not added to cart, please change the quantity'),
    ).toBeVisible();

    expect(within(dialog).getByText('Max is 3')).toBeVisible();
  });

  it('renders out of stock message on exceeded product inventory', async () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const variantInfo = buildVariantInfoWith({ variantSku: 'LVLY-SK-123' });

    const getVariantInfoBySkus = when(vi.fn())
      .calledWith(expect.stringContaining('variantSkus: ["LVLY-SK-123"]'))
      .thenReturn(buildVariantInfoResponseWith({ data: { variantSku: [variantInfo] } }));

    const lovelySocksProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Lovely socks',
        productId: 73737,
        variantSku: 'LVLY-SK-123',
        variantId: 7001,
        quantity: 2,
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: { products: { totalCount: 1, edges: [lovelySocksProductEdge] }, status: 0 },
      },
    });

    const searchProductsQuery = when(vi.fn())
      .calledWith(expect.stringContaining('productIds: [73737]'))
      .thenReturn(
        buildSearchProductsResponseWith({
          data: {
            productsSearch: [
              buildSearchB2BProductWith({
                id: lovelySocksProductEdge.node.productId,
                name: lovelySocksProductEdge.node.productName,
                inventoryTracking: 'product',
                availableToSell: 0,
                unlimitedBackorder: false,
                orderQuantityMaximum: 0,
                orderQuantityMinimum: 0,
                variants: [],
              }),
            ],
          },
        }),
      );

    const validateProducts = when(vi.fn())
      .calledWith({
        products: [
          {
            productId: lovelySocksProductEdge.node.productId,
            variantId: lovelySocksProductEdge.node.variantId,
            quantity: lovelySocksProductEdge.node.quantity,
            productOptions: expect.any(Array),
          },
        ],
        target: 'CART',
      })
      .thenReturn({
        data: {
          validateProducts: {
            products: [
              {
                responseType: 'ERROR',
                message: 'Lovely socks, out of stock',
                errorCode: 'OOS',
                product: { availableToSell: 0 },
              },
            ],
          },
        },
      });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', ({ query }) => HttpResponse.json(searchProductsQuery(query))),
      quickAddBySkuHandler(({ query }) => HttpResponse.json(getVariantInfoBySkus(query))),
      graphql.query('CatalogInventory', () =>
        HttpResponse.json(buildCatalogInventoryResponse([variantInfo])),
      ),
      graphql.query('getCart', () =>
        HttpResponse.json<GetCart>({ data: { site: { cart: null } } }),
      ),
      graphql.mutation('createCartSimple', () =>
        HttpResponse.json({
          data: { cart: { addCartLineItems: null } },
          errors: [{ message: 'Cart add failed' }],
        }),
      ),
      graphql.query('ValidateProducts', ({ variables }) =>
        HttpResponse.json(validateProducts(variables)),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState,
      initialGlobalContext: { productQuoteEnabled: true, shoppingListEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const table = screen.getByRole('table');
    await userEvent.click(within(table).getAllByRole('checkbox')[0]); // select-all checkbox

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));

    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to cart/ }));

    await screen.findByText('1 product(s) were not added to cart, please change the quantity');

    await screen.findByText('Out of stock');
  });

  it('shows only the most recent error for the product added to the cart', async () => {
    vi.mocked(useParams).mockReturnValue({ id: '272989' });

    const outOfStockVariantSku = 'OOS-SK-123';

    const variantInfo = buildVariantInfoWith({
      variantSku: outOfStockVariantSku,
      minQuantity: 0,
    });

    const getVariantInfoBySkus = vi.fn(() =>
      buildVariantInfoResponseWith({ data: { variantSku: [variantInfo] } }),
    );

    const outOfStockProduct = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Out of stock socks',
        productId: 73737,
        variantId: 737,
        variantSku: outOfStockVariantSku,
        quantity: 2,
      },
    });

    const lovelySocksProduct = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Lovely socks',
        productId: 44443,
        variantSku: 'LS-123',
        variantId: 443,
        quantity: 2,
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: {
          products: { totalCount: 2, edges: [lovelySocksProduct, outOfStockProduct] },
          status: ShoppingListStatus.Approved,
        },
      },
    });

    const lovelySocksSearchProduct = buildSearchB2BProductWith({
      id: lovelySocksProduct.node.productId,
      name: lovelySocksProduct.node.productName,
      optionsV3: [],
    });

    const outOfStockSearchProduct = buildSearchB2BProductWith({
      id: outOfStockProduct.node.productId,
      name: outOfStockProduct.node.productName,
      optionsV3: [],
    });

    const searchProductsQuerySpy = when(vi.fn())
      .calledWith(expect.stringContaining('productIds: [44443,73737]'))
      .thenReturn(
        buildSearchProductsResponseWith({
          data: { productsSearch: [lovelySocksSearchProduct, outOfStockSearchProduct] },
        }),
      );

    const cart = {
      entityId: '1e194b813e28',
      lineItems: {
        physicalItems: [],
        digitalItems: [],
        giftCertificates: [],
        customItems: [],
      },
    };

    const addCartLineItemsMutation = when(
      vi.fn().mockReturnValue(HttpResponse.json({ errors: [{ message: 'Cart add failed' }] })),
    )
      .calledWith({
        addCartLineItemsInput: {
          cartEntityId: '1e194b813e28',
          data: {
            lineItems: [
              {
                quantity: lovelySocksProduct.node.quantity,
                productEntityId: lovelySocksProduct.node.productId,
                variantEntityId: lovelySocksProduct.node.variantId,
                selectedOptions: { multipleChoices: [], textFields: [] },
              },
            ],
          },
        },
      })
      .thenReturn(HttpResponse.json({ data: { cart: { addCartLineItems: { cart } } } }));

    const validateProducts = when(vi.fn())
      .calledWith({
        products: [
          {
            productId: outOfStockProduct.node.productId,
            variantId: outOfStockProduct.node.variantId,
            quantity: outOfStockProduct.node.quantity,
            productOptions: expect.any(Array),
          },
        ],
        target: 'CART',
      })
      .thenReturn({
        data: {
          validateProducts: {
            products: [
              {
                responseType: 'ERROR',
                message: 'Out of stock',
                errorCode: 'OOS',
                product: { availableToSell: 0 },
              },
            ],
          },
        },
      });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', ({ query }) =>
        HttpResponse.json(searchProductsQuerySpy(query)),
      ),
      quickAddBySkuHandler(() => HttpResponse.json(getVariantInfoBySkus())),
      graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart } } })),
      graphql.mutation('addCartLineItemsTwo', ({ variables }) =>
        addCartLineItemsMutation(variables),
      ),
      graphql.query('ValidateProducts', ({ variables }) =>
        HttpResponse.json(validateProducts(variables)),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={vi.fn()} />, {
      preloadedState,
      initialGlobalContext: { productQuoteEnabled: true, shoppingListEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const lovelySocksRow = screen.getByRole('row', { name: /Lovely socks/ });

    await userEvent.click(within(lovelySocksRow).getByRole('checkbox'));

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to cart/ }));

    await waitFor(() => {
      expect(screen.getByText('Products were added to cart')).toBeVisible();
    });

    await userEvent.click(within(lovelySocksRow).getByRole('checkbox'));

    const outOfStockSocksRow = screen.getByRole('row', { name: /Out of stock socks/ });

    await userEvent.click(within(outOfStockSocksRow).getByRole('checkbox'));

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to cart/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Add to cart' });

    expect(
      within(dialog).getByText('1 product(s) were not added to cart, please change the quantity'),
    ).toBeVisible();

    expect(within(dialog).queryByText('1 product(s) were added to cart')).not.toBeInTheDocument();
  });

  it('succeeds adding to cart when initial add works (no validation needed)', async () => {
    vi.mocked(useParams).mockReturnValue({ id: '272989' });

    set(window, 'b2b.callbacks.dispatchEvent', vi.fn());

    const productEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Happy product',
        productId: 12345,
        variantId: 123,
        variantSku: 'HAPPY-123',
        quantity: 2,
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: {
          products: { totalCount: 1, edges: [productEdge] },
          status: 0,
        },
      },
    });

    const searchProductsResponse = buildSearchProductsResponseWith({
      data: {
        productsSearch: [
          buildSearchB2BProductWith({
            id: productEdge.node.productId,
            name: productEdge.node.productName,
            optionsV3: [],
          }),
        ],
      },
    });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', () => HttpResponse.json(searchProductsResponse)),
      graphql.query('getCart', () =>
        HttpResponse.json<GetCart>({ data: { site: { cart: null } } }),
      ),
      graphql.mutation('createCartSimple', () =>
        HttpResponse.json({
          data: { cart: { createCart: { cart: { entityId: 'new-cart-id' } } } },
        }),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState,
      initialGlobalContext: { productQuoteEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const table = screen.getByRole('table');
    await userEvent.click(within(table).getAllByRole('checkbox')[0]); // select-all checkbox

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to cart/ }));

    await screen.findByText('Products were added to cart');
    expect(screen.queryByRole('dialog', { name: 'Add to cart' })).not.toBeInTheDocument();
  });

  it('adds valid products to cart while showing failed products in dialog', async () => {
    vi.mocked(useParams).mockReturnValue({ id: '272989' });

    set(window, 'b2b.callbacks.dispatchEvent', vi.fn());

    const validProduct = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Valid product',
        productId: 11111,
        variantId: 111,
        variantSku: 'VALID-123',
        quantity: 2,
        optionList: JSON.stringify([{ option_id: '101', option_value: 'Red' }]),
      },
    });

    const invalidProduct = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Invalid product',
        productId: 22222,
        variantId: 222,
        variantSku: 'INVALID-456',
        quantity: 5,
        optionList: JSON.stringify([{ option_id: '202', option_value: 'Large' }]),
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: {
          products: { totalCount: 2, edges: [validProduct, invalidProduct] },
          status: 0,
        },
      },
    });

    const searchProductsResponse = buildSearchProductsResponseWith({
      data: {
        productsSearch: [
          buildSearchB2BProductWith({
            id: validProduct.node.productId,
            name: validProduct.node.productName,
            optionsV3: [],
          }),
          buildSearchB2BProductWith({
            id: invalidProduct.node.productId,
            name: invalidProduct.node.productName,
            optionsV3: [],
          }),
        ],
      },
    });

    const validateProducts = when(vi.fn())
      .calledWith({
        products: [
          {
            productId: validProduct.node.productId,
            variantId: validProduct.node.variantId,
            quantity: validProduct.node.quantity,
            productOptions: [{ optionId: 101, optionValue: 'Red' }],
          },
          {
            productId: invalidProduct.node.productId,
            variantId: invalidProduct.node.variantId,
            quantity: invalidProduct.node.quantity,
            productOptions: [{ optionId: 202, optionValue: 'Large' }],
          },
        ],
        target: 'CART',
      })
      .thenReturn({
        data: {
          validateProducts: {
            products: [
              {
                responseType: 'SUCCESS',
                message: '',
              },
              {
                responseType: 'ERROR',
                message: 'Out of stock',
                errorCode: 'OOS',
                product: { availableToSell: 0 },
              },
            ],
          },
        },
      });

    const createCartMock = vi
      .fn()
      .mockReturnValue(HttpResponse.json({ errors: [{ message: 'Cart add failed' }] }));

    when(createCartMock)
      .calledWith({
        createCartInput: {
          lineItems: [expect.objectContaining({ productEntityId: validProduct.node.productId })],
        },
      })
      .thenReturn(
        HttpResponse.json({
          data: { cart: { createCart: { cart: { entityId: 'new-cart-id' } } } },
        }),
      );

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', () => HttpResponse.json(searchProductsResponse)),
      graphql.query('getCart', () =>
        HttpResponse.json<GetCart>({ data: { site: { cart: null } } }),
      ),
      graphql.mutation('createCartSimple', ({ variables }) => createCartMock(variables)),
      graphql.query('ValidateProducts', ({ variables }) =>
        HttpResponse.json(validateProducts(variables)),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState,
      initialGlobalContext: { productQuoteEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const table = screen.getByRole('table');
    await userEvent.click(within(table).getAllByRole('checkbox')[0]); // select-all checkbox

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to cart/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Add to cart' });

    expect(createCartMock).toHaveBeenCalledTimes(2);

    expect(
      within(dialog).getByText('1 product(s) were not added to cart, please change the quantity'),
    ).toBeVisible();
    expect(within(dialog).getByText('1 product(s) were added to cart')).toBeVisible();

    expect(within(dialog).getByText('Invalid product')).toBeVisible();
    expect(within(dialog).queryByText('Valid product')).not.toBeInTheDocument();
  });

  it('shows all products as failed when all validation fails', async () => {
    vi.mocked(useParams).mockReturnValue({ id: '272989' });

    const product1 = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Failed product 1',
        productId: 11111,
        variantId: 111,
        variantSku: 'FAIL-1',
        quantity: 2,
      },
    });

    const product2 = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Failed product 2',
        productId: 22222,
        variantId: 222,
        variantSku: 'FAIL-2',
        quantity: 3,
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: {
          products: { totalCount: 2, edges: [product1, product2] },
          status: 0,
        },
      },
    });

    const searchProductsResponse = buildSearchProductsResponseWith({
      data: {
        productsSearch: [
          buildSearchB2BProductWith({
            id: product1.node.productId,
            name: product1.node.productName,
            optionsV3: [],
          }),
          buildSearchB2BProductWith({
            id: product2.node.productId,
            name: product2.node.productName,
            optionsV3: [],
          }),
        ],
      },
    });

    const validateProducts = when(vi.fn())
      .calledWith({
        products: [
          {
            productId: product1.node.productId,
            variantId: product1.node.variantId,
            quantity: product1.node.quantity,
            productOptions: expect.any(Array),
          },
          {
            productId: product2.node.productId,
            variantId: product2.node.variantId,
            quantity: product2.node.quantity,
            productOptions: expect.any(Array),
          },
        ],
        target: 'CART',
      })
      .thenReturn({
        data: {
          validateProducts: {
            products: [
              {
                responseType: 'ERROR',
                message: 'Out of stock',
                errorCode: 'OOS',
                product: { availableToSell: 0 },
              },
              {
                responseType: 'ERROR',
                message: 'Out of stock',
                errorCode: 'OOS',
                product: { availableToSell: 0 },
              },
            ],
          },
        },
      });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', () => HttpResponse.json(searchProductsResponse)),
      graphql.query('getCart', () =>
        HttpResponse.json<GetCart>({ data: { site: { cart: null } } }),
      ),
      graphql.mutation('createCartSimple', () =>
        HttpResponse.json({
          data: { cart: { addCartLineItems: null } },
          errors: [{ message: 'Cart add failed' }],
        }),
      ),
      graphql.query('ValidateProducts', ({ variables }) =>
        HttpResponse.json(validateProducts(variables)),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState,
      initialGlobalContext: { productQuoteEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const table = screen.getByRole('table');
    await userEvent.click(within(table).getAllByRole('checkbox')[0]); // select-all checkbox

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to cart/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Add to cart' });

    expect(
      within(dialog).getByText('2 product(s) were not added to cart, please change the quantity'),
    ).toBeVisible();
    expect(within(dialog).queryByText(/were added to cart/)).not.toBeInTheDocument();
  });

  it('treats products with WARNING validation response as failures', async () => {
    vi.mocked(useParams).mockReturnValue({ id: '272989' });

    const warningProduct = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Low stock product',
        productId: 33333,
        variantId: 333,
        variantSku: 'LOW-STOCK',
        quantity: 10,
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: {
          products: { totalCount: 1, edges: [warningProduct] },
          status: 0,
        },
      },
    });

    const searchProductsResponse = buildSearchProductsResponseWith({
      data: {
        productsSearch: [
          buildSearchB2BProductWith({
            id: warningProduct.node.productId,
            name: warningProduct.node.productName,
            optionsV3: [],
          }),
        ],
      },
    });

    const validateProducts = when(vi.fn())
      .calledWith({
        products: [
          {
            productId: warningProduct.node.productId,
            variantId: warningProduct.node.variantId,
            quantity: warningProduct.node.quantity,
            productOptions: expect.any(Array),
          },
        ],
        target: 'CART',
      })
      .thenReturn({
        data: {
          validateProducts: {
            products: [
              {
                responseType: 'WARNING',
                message: 'Some warning message',
              },
            ],
          },
        },
      });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', () => HttpResponse.json(searchProductsResponse)),
      graphql.query('getCart', () =>
        HttpResponse.json<GetCart>({ data: { site: { cart: null } } }),
      ),
      graphql.mutation('createCartSimple', () =>
        HttpResponse.json({
          data: { cart: { addCartLineItems: null } },
          errors: [{ message: 'Cart add failed' }],
        }),
      ),
      graphql.query('ValidateProducts', ({ variables }) =>
        HttpResponse.json(validateProducts(variables)),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState,
      initialGlobalContext: { productQuoteEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const table = screen.getByRole('table');
    await userEvent.click(within(table).getAllByRole('checkbox')[0]); // select-all checkbox

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to cart/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Add to cart' });

    expect(
      within(dialog).getByText('1 product(s) were not added to cart, please change the quantity'),
    ).toBeVisible();
    expect(within(dialog).queryByText(/were added to cart/)).not.toBeInTheDocument();
    expect(within(dialog).getByText('Low stock product')).toBeVisible();
  });

  it('shows all products as failed when second cart add fails after validation', async () => {
    vi.mocked(useParams).mockReturnValue({ id: '272989' });
    when(vi.spyOn(console, 'error'))
      .calledWith(expect.objectContaining({ message: 'Cart add failed' }))
      .thenReturn();

    const product = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Retry fail product',
        productId: 44444,
        variantId: 444,
        variantSku: 'RETRY-FAIL',
        quantity: 3,
        optionList: JSON.stringify([{ option_id: '303', option_value: 'Blue' }]),
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: {
          products: { totalCount: 1, edges: [product] },
          status: 0,
        },
      },
    });

    const searchProductsResponse = buildSearchProductsResponseWith({
      data: {
        productsSearch: [
          buildSearchB2BProductWith({
            id: product.node.productId,
            name: product.node.productName,
            optionsV3: [],
          }),
        ],
      },
    });

    const validateProducts = when(vi.fn())
      .calledWith({
        products: [
          {
            productId: product.node.productId,
            variantId: product.node.variantId,
            quantity: product.node.quantity,
            productOptions: [{ optionId: 303, optionValue: 'Blue' }],
          },
        ],
        target: 'CART',
      })
      .thenReturn({
        data: {
          validateProducts: {
            products: [
              {
                responseType: 'SUCCESS',
                message: '',
              },
            ],
          },
        },
      });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', () => HttpResponse.json(searchProductsResponse)),
      graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
      graphql.mutation('createCartSimple', () =>
        HttpResponse.json({
          data: { cart: { addCartLineItems: null } },
          errors: [{ message: 'Cart add failed' }],
        }),
      ),
      graphql.query('ValidateProducts', ({ variables }) =>
        HttpResponse.json(validateProducts(variables)),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState,
      initialGlobalContext: { productQuoteEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const table = screen.getByRole('table');
    await userEvent.click(within(table).getAllByRole('checkbox')[0]); // select-all checkbox

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to cart/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Add to cart' });

    expect(
      within(dialog).getByText('1 product(s) were not added to cart, please change the quantity'),
    ).toBeVisible();
  });

  it('does not validate products on network error and shows all products as failed', async () => {
    vi.mocked(useParams).mockReturnValue({ id: '272989' });
    when(vi.spyOn(console, 'error'))
      .calledWith(expect.objectContaining({ message: 'Failed to fetch' }))
      .thenReturn();

    const product = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Happy Product',
        productId: 55555,
        variantId: 555,
        variantSku: 'PR-123',
        quantity: 2,
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: {
          products: { totalCount: 1, edges: [product] },
          status: 0,
        },
      },
    });

    const searchProductsResponse = buildSearchProductsResponseWith({
      data: {
        productsSearch: [
          buildSearchB2BProductWith({
            id: product.node.productId,
            name: product.node.productName,
            optionsV3: [],
          }),
        ],
      },
    });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', () => HttpResponse.json(searchProductsResponse)),
      graphql.query('getCart', () => HttpResponse.json({ data: { site: { cart: null } } })),
      graphql.mutation('createCartSimple', () => HttpResponse.error()),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState,
      initialGlobalContext: { productQuoteEnabled: true },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const table = screen.getByRole('table');
    await userEvent.click(within(table).getAllByRole('checkbox')[0]); // select-all checkbox

    await userEvent.click(screen.getByRole('button', { name: /Add selected to/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Add selected to cart/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Add to cart' });

    expect(
      within(dialog).getByText('1 product(s) were not added to cart, please change the quantity'),
    ).toBeVisible();
    expect(within(dialog).getByText('Happy Product')).toBeVisible();
  });
});

describe('when backorder messaging is enabled on shopping list products', () => {
  const variantSku = 'SL-BO-123';

  const backorderPreloadedState = {
    company: b2bCompanyWithShoppingListPermissions,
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

  const setupShoppingListTable = ({
    totalOnHand = 2,
    availableToSell = 4,
    backorderMessage = 'Lead time: 2-4 weeks',
    inventoryFetchFails = false,
  }: {
    totalOnHand?: number;
    availableToSell?: number;
    backorderMessage?: string;
    inventoryFetchFails?: boolean;
  } = {}) => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const productEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Bistro Pro Literide Clog',
        productId: 73737,
        variantId: 7001,
        variantSku,
        quantity: 1,
        basePrice: '100',
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: {
          products: { totalCount: 1, edges: [productEdge] },
          status: 0,
          grandTotal: '100',
          totalTax: '0',
        },
      },
    });

    const variantInfo = buildVariantInfoWith({
      variantSku,
      productId: '73737',
      variantId: '7001',
      inventoryTracking: 'variant',
      availableToSell,
      unlimitedBackorder: false,
      totalOnHand,
      backorderMessage,
    });

    const getVariantInfoBySkus = when(vi.fn())
      .calledWith(expect.stringContaining(`variantSkus: ["${variantSku}"]`))
      .thenReturn(buildVariantInfoResponseWith({ data: { variantSku: [variantInfo] } }));

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', () =>
        HttpResponse.json(buildSearchProductsResponseWith({ data: { productsSearch: [] } })),
      ),
      quickAddBySkuHandler(({ query }) =>
        inventoryFetchFails ? HttpResponse.error() : HttpResponse.json(getVariantInfoBySkus(query)),
      ),
      graphql.query('CatalogInventory', () =>
        inventoryFetchFails
          ? HttpResponse.error()
          : HttpResponse.json(buildCatalogInventoryResponse([variantInfo])),
      ),
    );
  };

  it('shows backorder lines by default when qty exceeds on hand', async () => {
    setupShoppingListTable();

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: backorderPreloadedState,
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    expect(await screen.findByText('Bistro Pro Literide Clog')).toBeInTheDocument();

    const table = screen.getByRole('table');
    const quantityInput = within(table).getByRole('spinbutton');

    await userEvent.type(quantityInput, '10', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });

    expect(await screen.findByRole('checkbox', { name: /Backorder details/i })).toBeChecked();

    await waitFor(() => {
      expect(screen.getByText('2 ready to ship')).toBeVisible();
    });
    expect(screen.getByText('2 will be backordered')).toBeVisible();
    expect(screen.getByText('Lead time: 2-4 weeks')).toBeVisible();
  });

  it('hides backorder lines when toggle is turned off', async () => {
    setupShoppingListTable();

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: backorderPreloadedState,
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    expect(await screen.findByText('Bistro Pro Literide Clog')).toBeInTheDocument();

    const table = screen.getByRole('table');
    const quantityInput = within(table).getByRole('spinbutton');

    await userEvent.type(quantityInput, '10', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });

    const backorderToggle = await screen.findByRole('checkbox', { name: /Backorder details/i });
    expect(backorderToggle).toBeChecked();
    expect(await screen.findByText('2 will be backordered')).toBeVisible();

    await userEvent.click(backorderToggle);

    expect(screen.queryByText('2 ready to ship')).not.toBeInTheDocument();
    expect(screen.queryByText('2 will be backordered')).not.toBeInTheDocument();
    expect(screen.queryByText('Lead time: 2-4 weeks')).not.toBeInTheDocument();
  });

  it('hides backorder toggle and lines when qty is within on hand', async () => {
    setupShoppingListTable({ totalOnHand: 9, availableToSell: 10 });

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: backorderPreloadedState,
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    expect(await screen.findByText('Bistro Pro Literide Clog')).toBeInTheDocument();

    const table = screen.getByRole('table');
    const quantityInput = within(table).getByRole('spinbutton');

    await userEvent.type(quantityInput, '2', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });

    await waitFor(() => {
      expect(
        screen.queryByRole('checkbox', { name: /Backorder details/i }),
      ).not.toBeInTheDocument();
    });
    expect(screen.queryByText('will be backordered', { exact: false })).not.toBeInTheDocument();
  });

  it('hides backorder toggle and lines when messaging is disabled', async () => {
    setupShoppingListTable();

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: { company: b2bCompanyWithShoppingListPermissions },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    expect(await screen.findByText('Bistro Pro Literide Clog')).toBeInTheDocument();

    const table = screen.getByRole('table');
    const quantityInput = within(table).getByRole('spinbutton');

    await userEvent.type(quantityInput, '10', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });

    expect(screen.queryByRole('checkbox', { name: /Backorder details/i })).not.toBeInTheDocument();
    expect(screen.queryByText('will be backordered', { exact: false })).not.toBeInTheDocument();
  });

  it('still shows shopping list products without backorder UI when inventory fetch fails', async () => {
    setupShoppingListTable({ inventoryFetchFails: true });

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: backorderPreloadedState,
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    expect(await screen.findByText('Bistro Pro Literide Clog')).toBeInTheDocument();

    const table = screen.getByRole('table');
    const quantityInput = within(table).getByRole('spinbutton');

    await userEvent.type(quantityInput, '10', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });

    await waitFor(() => {
      expect(
        screen.queryByRole('checkbox', { name: /Backorder details/i }),
      ).not.toBeInTheDocument();
    });
    expect(screen.queryByText('will be backordered', { exact: false })).not.toBeInTheDocument();
  });

  describe('on mobile', () => {
    beforeEach(() => {
      vi.spyOn(document.body, 'clientWidth', 'get').mockReturnValue(500);
    });

    it('shows backorder lines in the card view by default when qty exceeds on hand', async () => {
      setupShoppingListTable();

      renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
        preloadedState: backorderPreloadedState,
      });

      await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

      expect(await screen.findByText('Bistro Pro Literide Clog')).toBeInTheDocument();

      await waitFor(() => {
        expect(screen.queryByRole('table')).not.toBeInTheDocument();
      });

      const productCard = screen
        .getByText('Bistro Pro Literide Clog')
        .closest('.MuiCardContent-root');
      const quantityInput = within(productCard as HTMLElement).getByRole('spinbutton');

      await userEvent.type(quantityInput, '10', {
        initialSelectionStart: 0,
        initialSelectionEnd: Infinity,
      });

      expect(await screen.findByRole('checkbox', { name: /Backorder details/i })).toBeChecked();

      await waitFor(() => {
        expect(screen.getByText('2 ready to ship')).toBeVisible();
      });
      expect(screen.getByText('2 will be backordered')).toBeVisible();
      expect(screen.getByText('Lead time: 2-4 weeks')).toBeVisible();
    });
  });
});

describe('when a shopping list product is a picklist with a backordered child', () => {
  const parentVariantSku = 'SL-PICK-PARENT';
  const parentProductId = 73737;
  const modifierId = 70;
  const optionValueId = 501;
  const picklistProductId = 70000;

  const backorderPreloadedState = {
    company: b2bCompanyWithShoppingListPermissions,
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

  const setupPicklistShoppingList = ({
    parentTotalOnHand = 20,
    childTotalOnHand = 3,
  }: { parentTotalOnHand?: number; childTotalOnHand?: number } = {}) => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const productEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'PICKLE KIT',
        productId: parentProductId,
        variantId: 7001,
        variantSku: parentVariantSku,
        quantity: 7,
        basePrice: '22.00',
        optionList: JSON.stringify([
          { option_id: `attribute[${modifierId}]`, option_value: `${optionValueId}` },
        ]),
      },
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: {
          products: { totalCount: 1, edges: [productEdge] },
          status: 0,
          grandTotal: '154.00',
          totalTax: '0',
        },
      },
    });

    const parentProduct = buildSearchB2BProductWith({
      id: parentProductId,
      name: 'PICKLE KIT',
      sku: 'PK',
      optionsV3: [],
      isPriceHidden: false,
      variants: [],
      modifiers: [
        {
          id: modifierId,
          type: 'product_list',
          display_name: 'Pickly Picky',
          option_values: [
            {
              id: optionValueId,
              label: 'Mining Pick',
              is_default: true,
              option_id: modifierId,
              value_data: { product_id: picklistProductId },
            },
          ],
        },
      ],
    });

    const picklistChildProduct = buildSearchB2BProductWith({
      id: picklistProductId,
      name: 'Mining Pick',
      inventoryTracking: 'product',
      availableToSell: 20,
      unlimitedBackorder: false,
      totalOnHand: childTotalOnHand,
      backorderMessage: 'Backorders Schmackorders',
      variants: [],
    });

    const parentVariantInfo = buildVariantInfoWith({
      variantSku: parentVariantSku,
      productId: String(parentProductId),
      variantId: '7001',
      inventoryTracking: 'product',
      availableToSell: 20,
      unlimitedBackorder: false,
      totalOnHand: parentTotalOnHand,
      backorderMessage: 'Parent lead time: 2-4 weeks',
    });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', () =>
        HttpResponse.json(
          buildSearchProductsResponseWith({
            data: { productsSearch: [parentProduct, picklistChildProduct] },
          }),
        ),
      ),
      quickAddBySkuHandler(() =>
        HttpResponse.json(
          buildVariantInfoResponseWith({ data: { variantSku: [parentVariantInfo] } }),
        ),
      ),
      graphql.query('CatalogInventory', () =>
        HttpResponse.json(buildCatalogInventoryResponse([parentVariantInfo])),
      ),
    );
  };

  it('shows the picklist child backorder lines by default', async () => {
    setupPicklistShoppingList();

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: backorderPreloadedState,
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    expect(await screen.findByText('PICKLE KIT')).toBeVisible();

    expect(await screen.findByRole('checkbox', { name: /Backorder details/i })).toBeChecked();

    expect(await screen.findByText('Pickly Picky:')).toBeVisible();
    expect(screen.getByText('3 ready to ship')).toBeVisible();
    expect(screen.getByText('4 will be backordered')).toBeVisible();
    expect(screen.getByText('Backorders Schmackorders')).toBeVisible();
  });

  it('hides the picklist child backorder lines when the toggle is turned off', async () => {
    setupPicklistShoppingList();

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: backorderPreloadedState,
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    expect(await screen.findByText('PICKLE KIT')).toBeVisible();

    const backorderToggle = await screen.findByRole('checkbox', { name: /Backorder details/i });
    expect(backorderToggle).toBeChecked();
    expect(await screen.findByText('Pickly Picky:')).toBeVisible();

    await userEvent.click(backorderToggle);

    expect(screen.queryByText('Pickly Picky:')).toBeNull();
    expect(screen.queryByText('4 will be backordered')).toBeNull();
    expect(screen.queryByText('Backorders Schmackorders')).toBeNull();
  });

  it('shows both the parent and the child backorder lines when both are backordered', async () => {
    setupPicklistShoppingList({ parentTotalOnHand: 3 });

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: backorderPreloadedState,
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    expect(await screen.findByText('PICKLE KIT')).toBeVisible();

    await screen.findByText('Pickly Picky:');
    expect(screen.getAllByText('3 ready to ship')).toHaveLength(2);
    expect(screen.getAllByText('4 will be backordered')).toHaveLength(2);
    expect(screen.getByText('Parent lead time: 2-4 weeks')).toBeVisible();
    expect(screen.getByText('Backorders Schmackorders')).toBeVisible();
  });

  it('hides the picklist child backorder lines when messaging is disabled', async () => {
    setupPicklistShoppingList();

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: { company: b2bCompanyWithShoppingListPermissions },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    expect(await screen.findByText('PICKLE KIT')).toBeVisible();

    expect(screen.queryByRole('checkbox', { name: /Backorder details/i })).toBeNull();
    expect(screen.queryByText('Pickly Picky:')).toBeNull();
    expect(screen.queryByText('Backorders Schmackorders')).toBeNull();
  });

  describe('on mobile', () => {
    beforeEach(() => {
      vi.spyOn(document.body, 'clientWidth', 'get').mockReturnValue(500);
    });

    it('shows the picklist child backorder lines in the card view by default', async () => {
      setupPicklistShoppingList();

      renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
        preloadedState: backorderPreloadedState,
      });

      await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

      expect(await screen.findByText('PICKLE KIT')).toBeVisible();

      await waitFor(() => {
        expect(screen.queryByRole('table')).toBeNull();
      });

      expect(await screen.findByRole('checkbox', { name: /Backorder details/i })).toBeChecked();

      expect(await screen.findByText('Pickly Picky:')).toBeVisible();
      expect(screen.getByText('3 ready to ship')).toBeVisible();
      expect(screen.getByText('4 will be backordered')).toBeVisible();
      expect(screen.getByText('Backorders Schmackorders')).toBeVisible();
    });
  });
});

describe('when backorder messaging is enabled in add to list search modal', () => {
  const variantSku = 'SL-SEARCH-123';
  const productName = 'Cast Iron Skillet';
  const searchTerm = 'Skillet';

  const backorderPreloadedState = {
    company: b2bCompanyWithShoppingListPermissions,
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

  const setupSearchAddToListModal = ({
    totalOnHand = 2,
    availableToSell = 4,
    backorderMessage = 'Lead time: 2-4 weeks',
    inventoryFetchFails = false,
  }: {
    totalOnHand?: number;
    availableToSell?: number;
    backorderMessage?: string;
    inventoryFetchFails?: boolean;
  } = {}) => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const listProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Existing list item',
        productId: 8000,
        variantSku: 'LIST-SKU-001',
        quantity: 1,
        basePrice: '10.00',
      },
    });

    const variant = buildSearchB2BProductVariantWith({
      sku: variantSku,
      variant_id: 9101,
      purchasing_disabled: false,
      bc_calculated_price: {
        as_entered: 199.95,
        tax_inclusive: 199.95,
        tax_exclusive: 199.95,
        entered_inclusive: false,
      },
    });

    const searchProduct = buildSearchB2BProductWith({
      id: 9001,
      name: productName,
      sku: variantSku,
      optionsV3: [],
      isPriceHidden: false,
      variants: [variant],
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: {
          products: { totalCount: 1, edges: [listProductEdge] },
          status: 0,
          grandTotal: '10.00',
          totalTax: '0',
        },
      },
    });

    const searchVariantInfo = buildVariantInfoWith({
      variantSku,
      productId: '9001',
      variantId: '9101',
      inventoryTracking: 'variant',
      availableToSell,
      unlimitedBackorder: false,
      totalOnHand,
      backorderMessage,
    });

    const getVariantInfoBySkus = vi.fn(({ query }: { query: string }) => {
      if (inventoryFetchFails) {
        return HttpResponse.error();
      }

      if (query.includes(`"${variantSku}"`)) {
        return HttpResponse.json(
          buildVariantInfoResponseWith({ data: { variantSku: [searchVariantInfo] } }),
        );
      }

      return HttpResponse.json(buildVariantInfoResponseWith({ data: { variantSku: [] } }));
    });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', ({ query }) => {
        if (/productIds: \[\d/.test(query)) {
          return HttpResponse.json(
            buildSearchProductsResponseWith({ data: { productsSearch: [] } }),
          );
        }

        return HttpResponse.json(
          buildSearchProductsResponseWith({ data: { productsSearch: [searchProduct] } }),
        );
      }),
      quickAddBySkuHandler(({ query }) => getVariantInfoBySkus({ query })),
      graphql.query('CatalogInventory', () =>
        inventoryFetchFails
          ? HttpResponse.error()
          : HttpResponse.json(buildCatalogInventoryResponse([searchVariantInfo])),
      ),
    );
  };

  const openAddToListSearchDialog = async () => {
    await screen.findByRole('heading', { name: /add to list/i });

    const searchBox = screen.getByPlaceholderText('Search products');
    await userEvent.type(searchBox, searchTerm);
    await userEvent.click(screen.getByRole('button', { name: /Search product/i }));

    return screen.findByRole('dialog', { name: 'Add to list' });
  };

  it('shows backorder lines when qty exceeds on hand', async () => {
    setupSearchAddToListModal();

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: backorderPreloadedState,
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const dialog = await openAddToListSearchDialog();
    const quantityInput = within(dialog).getByRole('spinbutton');

    await userEvent.type(quantityInput, '10', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });

    await waitFor(() => {
      expect(within(dialog).getByText('2 ready to ship')).toBeVisible();
    });
    expect(within(dialog).getByText('2 will be backordered')).toBeVisible();
    expect(within(dialog).getByText('Lead time: 2-4 weeks')).toBeVisible();
  });

  it('does not show ATS error helper when qty exceeds available to sell', async () => {
    setupSearchAddToListModal();

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: backorderPreloadedState,
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const dialog = await openAddToListSearchDialog();
    const quantityInput = within(dialog).getByRole('spinbutton');

    await userEvent.type(quantityInput, '10', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });

    await waitFor(() => {
      expect(within(dialog).getByText('2 will be backordered')).toBeVisible();
    });

    expect(within(dialog).queryByText('4 available')).not.toBeInTheDocument();
    expect(quantityInput.closest('.MuiTextField-root')).not.toHaveClass('Mui-error');
  });

  it('hides backorder lines when qty is within on hand', async () => {
    setupSearchAddToListModal({ totalOnHand: 9, availableToSell: 10 });

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: backorderPreloadedState,
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const dialog = await openAddToListSearchDialog();
    const quantityInput = within(dialog).getByRole('spinbutton');

    await userEvent.type(quantityInput, '2', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });

    await waitFor(() => {
      expect(
        within(dialog).queryByText('will be backordered', { exact: false }),
      ).not.toBeInTheDocument();
    });
    expect(within(dialog).queryByText('ready to ship', { exact: false })).not.toBeInTheDocument();
  });

  it('hides backorder lines when messaging is disabled', async () => {
    setupSearchAddToListModal();

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: { company: b2bCompanyWithShoppingListPermissions },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const dialog = await openAddToListSearchDialog();
    const quantityInput = within(dialog).getByRole('spinbutton');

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

  it('still shows search results without backorder UI when inventory fetch fails', async () => {
    setupSearchAddToListModal({ inventoryFetchFails: true });

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: backorderPreloadedState,
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const dialog = await openAddToListSearchDialog();
    const quantityInput = within(dialog).getByRole('spinbutton');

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

  it('clears stale backorder inventory while refetching after a new search', async () => {
    const sharedSku = 'SL-SHARED-SKU';
    const otherSku = 'SL-OTHER-SKU';
    const secondProductName = 'Cast Iron Pan';
    let resolveSecondInventoryFetch!: (value: HttpResponse<Record<string, unknown>>) => void;
    let sharedSkuFetchCount = 0;

    const pendingSecondInventoryFetch = new Promise<HttpResponse<Record<string, unknown>>>(
      (resolve) => {
        resolveSecondInventoryFetch = resolve;
      },
    );

    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const listProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Existing list item',
        productId: 8000,
        variantSku: 'LIST-SKU-001',
        quantity: 1,
        basePrice: '10.00',
      },
    });

    const buildSearchVariant = (sku: string, variantId: number) =>
      buildSearchB2BProductVariantWith({
        sku,
        variant_id: variantId,
        purchasing_disabled: false,
        bc_calculated_price: {
          as_entered: 199.95,
          tax_inclusive: 199.95,
          tax_exclusive: 199.95,
          entered_inclusive: false,
        },
      });

    const firstSearchProduct = buildSearchB2BProductWith({
      id: 9001,
      name: productName,
      sku: sharedSku,
      optionsV3: [],
      isPriceHidden: false,
      variants: [buildSearchVariant(sharedSku, 9101)],
    });

    const secondSearchProduct = buildSearchB2BProductWith({
      id: 9002,
      name: secondProductName,
      sku: sharedSku,
      optionsV3: [],
      isPriceHidden: false,
      variants: [buildSearchVariant(sharedSku, 9102)],
    });

    const otherSearchProduct = buildSearchB2BProductWith({
      id: 9003,
      name: 'Silicone Spatula',
      sku: otherSku,
      optionsV3: [],
      isPriceHidden: false,
      variants: [buildSearchVariant(otherSku, 9103)],
    });

    const lowInventoryVariantInfo = buildVariantInfoWith({
      variantSku: sharedSku,
      productId: '9001',
      variantId: '9101',
      inventoryTracking: 'variant',
      availableToSell: 4,
      unlimitedBackorder: false,
      totalOnHand: 2,
      backorderMessage: 'Lead time: 2-4 weeks',
    });

    const highInventoryVariantInfo = buildVariantInfoWith({
      variantSku: sharedSku,
      productId: '9002',
      variantId: '9102',
      inventoryTracking: 'variant',
      availableToSell: 10,
      unlimitedBackorder: false,
      totalOnHand: 9,
      backorderMessage: 'Lead time: 2-4 weeks',
    });

    const otherInventoryVariantInfo = buildVariantInfoWith({
      variantSku: otherSku,
      productId: '9003',
      variantId: '9103',
      inventoryTracking: 'variant',
      availableToSell: 10,
      unlimitedBackorder: false,
      totalOnHand: 9,
    });

    const getCatalogInventory = vi.fn(
      (
        productIds: number[],
      ): HttpResponse<Record<string, unknown>> | Promise<HttpResponse<Record<string, unknown>>> => {
        if (!productIds.includes(9001) && !productIds.includes(9002)) {
          return HttpResponse.json(buildCatalogInventoryResponse([]));
        }

        sharedSkuFetchCount += 1;

        if (sharedSkuFetchCount === 1) {
          return HttpResponse.json(buildCatalogInventoryResponse([lowInventoryVariantInfo]));
        }

        return pendingSecondInventoryFetch;
      },
    );

    server.use(
      graphql.query('B2BShoppingListDetails', () =>
        HttpResponse.json(
          buildShoppingListGraphQLResponseWith({
            data: {
              shoppingList: {
                products: { totalCount: 1, edges: [listProductEdge] },
                status: 0,
                grandTotal: '10.00',
                totalTax: '0',
              },
            },
          }),
        ),
      ),
      graphql.query('SearchProducts', ({ query }) => {
        if (/productIds: \[\d/.test(query)) {
          return HttpResponse.json(
            buildSearchProductsResponseWith({ data: { productsSearch: [] } }),
          );
        }

        if (query.includes('Pan')) {
          return HttpResponse.json(
            buildSearchProductsResponseWith({
              data: { productsSearch: [secondSearchProduct, otherSearchProduct] },
            }),
          );
        }

        return HttpResponse.json(
          buildSearchProductsResponseWith({ data: { productsSearch: [firstSearchProduct] } }),
        );
      }),
      graphql.query('CatalogInventory', ({ variables }) =>
        getCatalogInventory(variables.productIds as number[]),
      ),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: backorderPreloadedState,
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const dialog = await openAddToListSearchDialog();
    const quantityInput = within(dialog).getByRole('spinbutton');

    await userEvent.type(quantityInput, '10', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });

    await waitFor(() => {
      expect(within(dialog).getByText('2 ready to ship')).toBeVisible();
    });

    const dialogSearchBox = within(dialog).getByDisplayValue(searchTerm);
    await userEvent.clear(dialogSearchBox);
    await userEvent.type(dialogSearchBox, 'Pan{Enter}');

    await waitFor(() => {
      expect(within(dialog).getByText(secondProductName)).toBeVisible();
    });

    const refreshedQuantityInput = within(dialog).getAllByRole('spinbutton')[0];
    await userEvent.type(refreshedQuantityInput, '10', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });

    expect(within(dialog).queryByText('2 ready to ship')).not.toBeInTheDocument();
    expect(
      within(dialog).queryByText('will be backordered', { exact: false }),
    ).not.toBeInTheDocument();

    await waitFor(() => {
      expect(sharedSkuFetchCount).toBeGreaterThan(1);
    });

    resolveSecondInventoryFetch(
      HttpResponse.json(
        buildCatalogInventoryResponse([highInventoryVariantInfo, otherInventoryVariantInfo]),
      ),
    );

    await waitFor(() => {
      expect(
        within(dialog).queryByText('will be backordered', { exact: false }),
      ).not.toBeInTheDocument();
    });
  });

  it('does not show backorder lines for complex products before choosing options', async () => {
    const complexSearchTerm = 'Fog Towel';
    const productId = 9001;
    const optionId = 50;
    const sizeM = 102;

    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const listProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Existing list item',
        productId: 8000,
        variantSku: 'LIST-SKU-001',
        quantity: 1,
        basePrice: '10.00',
      },
    });

    const variantM = buildSearchB2BProductVariantWith({
      product_id: productId,
      sku: 'TOWEL-M',
      purchasing_disabled: false,
      available_to_sell: 10,
      unlimited_backorder: false,
      total_on_hand: 2,
      backorder_message: 'Lead time: 2-4 weeks',
      option_values: [
        {
          id: sizeM,
          label: 'M',
          option_id: optionId,
          option_display_name: 'Size',
        },
      ],
      bc_calculated_price: {
        tax_exclusive: 50,
        tax_inclusive: 55,
        as_entered: 50,
        entered_inclusive: false,
      },
    });

    const variantS = buildSearchB2BProductVariantWith({
      product_id: productId,
      sku: 'TOWEL-S',
      purchasing_disabled: false,
      option_values: [
        {
          id: 101,
          label: 'S',
          option_id: optionId,
          option_display_name: 'Size',
        },
      ],
      bc_calculated_price: {
        tax_exclusive: 45,
        tax_inclusive: 50,
        as_entered: 45,
        entered_inclusive: false,
      },
    });

    const sizeOption = buildSearchB2BProductV3OptionWith({
      id: optionId,
      product_id: productId,
      type: 'rectangles',
      display_name: 'Size',
      option_values: [
        buildSearchB2BProductV3OptionValueWith({
          id: 101,
          label: 'S',
          is_default: false,
        }),
        buildSearchB2BProductV3OptionValueWith({
          id: sizeM,
          label: 'M',
          is_default: true,
        }),
      ],
    });

    const searchProduct = buildSearchB2BProductWith({
      id: productId,
      name: 'Fog Towel',
      sku: 'TOWEL-BASE',
      inventoryTracking: 'variant',
      optionsV3: [sizeOption],
      isPriceHidden: false,
      orderQuantityMinimum: 0,
      orderQuantityMaximum: 0,
      variants: [variantS, variantM],
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: {
          products: { totalCount: 1, edges: [listProductEdge] },
          status: 0,
          grandTotal: '10.00',
          totalTax: '0',
        },
      },
    });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', ({ query }) => {
        if (/productIds: \[\d/.test(query)) {
          return HttpResponse.json(
            buildSearchProductsResponseWith({ data: { productsSearch: [] } }),
          );
        }

        return HttpResponse.json(
          buildSearchProductsResponseWith({ data: { productsSearch: [searchProduct] } }),
        );
      }),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: backorderPreloadedState,
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    await screen.findByRole('heading', { name: /add to list/i });

    const searchBox = screen.getByPlaceholderText('Search products');
    await userEvent.type(searchBox, complexSearchTerm);
    await userEvent.click(screen.getByRole('button', { name: /Search product/i }));

    const dialog = await screen.findByRole('dialog', { name: 'Add to list' });
    const quantityInput = within(dialog).getByRole('spinbutton');

    expect(within(dialog).getByRole('button', { name: 'Choose options' })).toBeVisible();

    await userEvent.type(quantityInput, '10', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });

    await waitFor(() => {
      expect(within(dialog).getByText('Fog Towel')).toBeVisible();
    });
    expect(
      within(dialog).queryByText('will be backordered', { exact: false }),
    ).not.toBeInTheDocument();
    expect(within(dialog).queryByText('ready to ship', { exact: false })).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Lead time: 2-4 weeks')).not.toBeInTheDocument();
  });
});

describe('when backorder messaging is enabled in choose options dialog', () => {
  const searchTerm = 'Fog Towel';
  const productId = 9001;
  const optionId = 50;
  const sizeM = 102;
  const variantSku = 'TOWEL-M';
  const variantId = 5001;

  const backorderPreloadedState = {
    company: b2bCompanyWithShoppingListPermissions,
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

  const setupChooseOptionsModal = () => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const listProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Existing list item',
        productId: 8000,
        variantSku: 'LIST-SKU-001',
        quantity: 1,
        basePrice: '10.00',
      },
    });

    const variantM = buildSearchB2BProductVariantWith({
      variant_id: variantId,
      product_id: productId,
      sku: variantSku,
      purchasing_disabled: false,
      option_values: [
        {
          id: sizeM,
          label: 'M',
          option_id: optionId,
          option_display_name: 'Size',
        },
      ],
      available_to_sell: 10,
      unlimited_backorder: false,
      total_on_hand: 2,
      backorder_message: 'Lead time: 2-4 weeks',
      bc_calculated_price: {
        tax_exclusive: 50,
        tax_inclusive: 55,
        as_entered: 50,
        entered_inclusive: false,
      },
    });

    const variantS = buildSearchB2BProductVariantWith({
      product_id: productId,
      sku: 'TOWEL-S',
      purchasing_disabled: false,
      option_values: [
        {
          id: 101,
          label: 'S',
          option_id: optionId,
          option_display_name: 'Size',
        },
      ],
      available_to_sell: 5,
      unlimited_backorder: false,
      total_on_hand: 5,
      bc_calculated_price: {
        tax_exclusive: 45,
        tax_inclusive: 50,
        as_entered: 45,
        entered_inclusive: false,
      },
    });

    const sizeOption = buildSearchB2BProductV3OptionWith({
      id: optionId,
      product_id: productId,
      type: 'rectangles',
      display_name: 'Size',
      option_values: [
        buildSearchB2BProductV3OptionValueWith({
          id: 101,
          label: 'S',
          is_default: false,
        }),
        buildSearchB2BProductV3OptionValueWith({
          id: sizeM,
          label: 'M',
          is_default: true,
        }),
      ],
    });

    const searchProduct = buildSearchB2BProductWith({
      id: productId,
      name: 'Fog Towel',
      sku: 'TOWEL-BASE',
      inventoryTracking: 'variant',
      optionsV3: [sizeOption],
      isPriceHidden: false,
      orderQuantityMinimum: 0,
      orderQuantityMaximum: 0,
      variants: [variantS, variantM],
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: {
          products: { totalCount: 1, edges: [listProductEdge] },
          status: 0,
          grandTotal: '10.00',
          totalTax: '0',
        },
      },
    });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', ({ query }) => {
        if (/productIds: \[\d/.test(query)) {
          return HttpResponse.json(
            buildSearchProductsResponseWith({ data: { productsSearch: [] } }),
          );
        }

        return HttpResponse.json(
          buildSearchProductsResponseWith({ data: { productsSearch: [searchProduct] } }),
        );
      }),
      graphql.query('priceProducts', () =>
        HttpResponse.json({
          data: {
            priceProducts: [
              buildProductPriceWith({
                productId,
                variantId,
              }),
            ],
          },
        }),
      ),
    );
  };

  const openChooseOptionsDialog = async () => {
    await screen.findByRole('heading', { name: /add to list/i });

    const searchBox = screen.getByPlaceholderText('Search products');
    await userEvent.type(searchBox, searchTerm);
    await userEvent.click(screen.getByRole('button', { name: /Search product/i }));

    const listDialog = await screen.findByRole('dialog', { name: 'Add to list' });
    await userEvent.click(within(listDialog).getByRole('button', { name: 'Choose options' }));

    return screen.findByRole('dialog', { name: 'Choose options' });
  };

  it('shows backorder prompts when a variant is selected', async () => {
    setupChooseOptionsModal();

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: backorderPreloadedState,
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const chooseOptionsDialog = await openChooseOptionsDialog();
    const quantityInput = within(chooseOptionsDialog).getByRole('spinbutton');

    await waitFor(() => {
      expect(within(chooseOptionsDialog).getByText(variantSku)).toBeInTheDocument();
    });

    await userEvent.type(quantityInput, '4', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });

    await waitFor(() => {
      expect(within(chooseOptionsDialog).getByText('2 ready to ship')).toBeVisible();
    });
    expect(within(chooseOptionsDialog).getByText('2 will be backordered')).toBeVisible();
    expect(within(chooseOptionsDialog).getByText('Lead time: 2-4 weeks')).toBeVisible();

    await userEvent.type(quantityInput, '15', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });

    await waitFor(() => {
      expect(within(chooseOptionsDialog).getByText('2 ready to ship')).toBeVisible();
    });
    expect(within(chooseOptionsDialog).getByText('8 will be backordered')).toBeVisible();
    expect(within(chooseOptionsDialog).queryByText('10 available')).not.toBeInTheDocument();
    expect(quantityInput.closest('.MuiTextField-root')).not.toHaveClass('Mui-error');

    await userEvent.type(quantityInput, '2', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });

    await waitFor(() => {
      expect(within(chooseOptionsDialog).queryByText('2 ready to ship')).not.toBeInTheDocument();
    });
    expect(
      within(chooseOptionsDialog).queryByText('2 will be backordered'),
    ).not.toBeInTheDocument();
    expect(within(chooseOptionsDialog).queryByText('Lead time: 2-4 weeks')).not.toBeInTheDocument();
    expect(within(chooseOptionsDialog).queryByText('10 available')).not.toBeInTheDocument();
  });

  it('hides backorder lines when messaging is disabled', async () => {
    setupChooseOptionsModal();

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: { company: b2bCompanyWithShoppingListPermissions },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const chooseOptionsDialog = await openChooseOptionsDialog();
    const quantityInput = within(chooseOptionsDialog).getByRole('spinbutton');

    await waitFor(() => {
      expect(within(chooseOptionsDialog).getByText(variantSku)).toBeInTheDocument();
    });

    await userEvent.type(quantityInput, '10', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });

    await waitFor(() => {
      expect(within(chooseOptionsDialog).getByText('Fog Towel')).toBeVisible();
    });
    expect(
      within(chooseOptionsDialog).queryByText('will be backordered', { exact: false }),
    ).not.toBeInTheDocument();
  });

  it('shows the picklist child backorder details when the selected modifier option is backordered', async () => {
    const modifierId = 70;
    const optionValueId = 501;
    const picklistProductId = 70000;

    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const listProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Existing list item',
        productId: 8000,
        variantSku: 'LIST-SKU-001',
        quantity: 1,
        basePrice: '10.00',
      },
    });

    const variant = buildSearchB2BProductVariantWith({
      variant_id: variantId,
      product_id: productId,
      sku: variantSku,
      purchasing_disabled: false,
      option_values: [],
      bc_calculated_price: {
        tax_exclusive: 50,
        tax_inclusive: 55,
        as_entered: 50,
        entered_inclusive: false,
      },
    });

    const searchProduct = buildSearchB2BProductWith({
      id: productId,
      name: 'Fog Towel',
      sku: 'TOWEL-BASE',
      optionsV3: [],
      isPriceHidden: false,
      variants: [variant],
      modifiers: [
        {
          id: modifierId,
          type: 'product_list',
          display_name: 'Pickly Picky',
          option_values: [
            {
              id: optionValueId,
              label: 'Mining Pick',
              is_default: true,
              option_id: modifierId,
              value_data: { product_id: picklistProductId },
            },
          ],
        },
      ],
    });

    const picklistChildProduct = buildSearchB2BProductWith({
      id: picklistProductId,
      inventoryTracking: 'product',
      availableToSell: 20,
      unlimitedBackorder: false,
      totalOnHand: 1,
      backorderMessage: 'Backorders Schmackorders',
      variants: [],
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: {
          products: { totalCount: 1, edges: [listProductEdge] },
          status: 0,
          grandTotal: '10.00',
          totalTax: '0',
        },
      },
    });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', ({ query }) => {
        if (/productIds: \[\d/.test(query)) {
          return HttpResponse.json({ data: { productsSearch: [picklistChildProduct] } });
        }

        return HttpResponse.json(
          buildSearchProductsResponseWith({ data: { productsSearch: [searchProduct] } }),
        );
      }),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: backorderPreloadedState,
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const chooseOptionsDialog = await openChooseOptionsDialog();
    const quantityInput = within(chooseOptionsDialog).getByRole('spinbutton');

    await within(chooseOptionsDialog).findByText('Pickly Picky');

    await userEvent.type(quantityInput, '7', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });

    expect(await within(chooseOptionsDialog).findByText('Pickly Picky:')).toBeVisible();
    expect(within(chooseOptionsDialog).getByText('1 ready to ship')).toBeVisible();
    expect(within(chooseOptionsDialog).getByText('6 will be backordered')).toBeVisible();
    expect(within(chooseOptionsDialog).getByText('Backorders Schmackorders')).toBeVisible();
  });

  it('updates the picklist backorder information when a different modifier option is selected', async () => {
    const modifierId = 70;
    const miningPickOptionValueId = 501;
    const icePickOptionValueId = 502;
    const miningPickProductId = 70000;
    const icePickProductId = 70001;

    vitest.mocked(useParams).mockReturnValue({ id: '272989' });

    const listProductEdge = buildShoppingListProductEdgeWith({
      node: {
        productName: 'Existing list item',
        productId: 8000,
        variantSku: 'LIST-SKU-001',
        quantity: 1,
        basePrice: '10.00',
      },
    });

    const variant = buildSearchB2BProductVariantWith({
      variant_id: variantId,
      product_id: productId,
      sku: variantSku,
      purchasing_disabled: false,
      option_values: [],
      bc_calculated_price: {
        tax_exclusive: 50,
        tax_inclusive: 55,
        as_entered: 50,
        entered_inclusive: false,
      },
    });

    const searchProduct = buildSearchB2BProductWith({
      id: productId,
      name: 'Fog Towel',
      sku: 'TOWEL-BASE',
      optionsV3: [],
      isPriceHidden: false,
      variants: [variant],
      modifiers: [
        {
          id: modifierId,
          type: 'product_list',
          display_name: 'Pickly Picky',
          option_values: [
            {
              id: miningPickOptionValueId,
              label: 'Mining Pick',
              is_default: true,
              option_id: modifierId,
              value_data: { product_id: miningPickProductId },
            },
            {
              id: icePickOptionValueId,
              label: 'Ice Pick',
              is_default: false,
              option_id: modifierId,
              value_data: { product_id: icePickProductId },
            },
          ],
        },
      ],
    });

    const miningPickChildProduct = buildSearchB2BProductWith({
      id: miningPickProductId,
      inventoryTracking: 'product',
      availableToSell: 20,
      unlimitedBackorder: false,
      totalOnHand: 1,
      backorderMessage: 'Restocks in 3 weeks',
      variants: [],
    });

    const icePickChildProduct = buildSearchB2BProductWith({
      id: icePickProductId,
      inventoryTracking: 'product',
      availableToSell: 20,
      unlimitedBackorder: false,
      totalOnHand: 2,
      backorderMessage: 'Restocks in 6 weeks',
      variants: [],
    });

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: {
          products: { totalCount: 1, edges: [listProductEdge] },
          status: 0,
          grandTotal: '10.00',
          totalTax: '0',
        },
      },
    });

    server.use(
      graphql.query('B2BShoppingListDetails', () => HttpResponse.json(shoppingListResponse)),
      graphql.query('SearchProducts', ({ query }) => {
        if (/productIds: \[\d/.test(query)) {
          return HttpResponse.json({
            data: { productsSearch: [miningPickChildProduct, icePickChildProduct] },
          });
        }

        return HttpResponse.json(
          buildSearchProductsResponseWith({ data: { productsSearch: [searchProduct] } }),
        );
      }),
    );

    renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: backorderPreloadedState,
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    const chooseOptionsDialog = await openChooseOptionsDialog();
    const quantityInput = within(chooseOptionsDialog).getByRole('spinbutton');

    await within(chooseOptionsDialog).findByText('Pickly Picky');

    await userEvent.type(quantityInput, '7', {
      initialSelectionStart: 0,
      initialSelectionEnd: Infinity,
    });

    expect(await within(chooseOptionsDialog).findByText('6 will be backordered')).toBeVisible();
    expect(within(chooseOptionsDialog).getByText('Restocks in 3 weeks')).toBeVisible();
    expect(within(chooseOptionsDialog).queryByText('Restocks in 6 weeks')).not.toBeInTheDocument();

    await userEvent.click(within(chooseOptionsDialog).getByRole('radio', { name: 'Ice Pick' }));

    expect(await within(chooseOptionsDialog).findByText('Restocks in 6 weeks')).toBeVisible();
    expect(within(chooseOptionsDialog).getByText('5 will be backordered')).toBeVisible();
    expect(within(chooseOptionsDialog).queryByText('Restocks in 3 weeks')).not.toBeInTheDocument();
    expect(
      within(chooseOptionsDialog).queryByText('6 will be backordered'),
    ).not.toBeInTheDocument();
  });
});

describe('when product translation is enabled and the store has several locales', () => {
  const locales = [
    { code: 'en', isDefault: true, fullPath: 'https://store.example.com' },
    { code: 'es', isDefault: false, fullPath: 'https://store.example.com/es' },
  ];

  const productTranslationState = buildGlobalStateWith({
    featureFlags: { 'LOCAL-3626.B2B_product_translation': true },
    locales,
  });

  const hint = 'Sorting by name is available only in the default language';

  const initialHref = window.location.href;

  afterEach(() => {
    window.location.href = initialHref;
  });

  const renderSortedList = async (href: string, global = productTranslationState) => {
    vitest.mocked(useParams).mockReturnValue({ id: '272989' });
    window.location.href = href;

    const shoppingListResponse = buildShoppingListGraphQLResponseWith({
      data: {
        shoppingList: {
          products: {
            totalCount: 2,
            edges: bulk(buildShoppingListProductEdgeWith, 'WHATEVER_VALUES').times(2),
          },
        },
      },
    });

    const getShoppingList = vi.fn().mockReturnValue(shoppingListResponse);

    server.use(
      graphql.query('B2BShoppingListDetails', ({ query }) =>
        HttpResponse.json(getShoppingList(query)),
      ),
      graphql.query('SearchProducts', () =>
        HttpResponse.json(buildSearchProductsResponseWith({ data: { productsSearch: [] } })),
      ),
    );

    const { store } = renderWithProviders(<ShoppingListDetailsContent setOpenPage={() => {}} />, {
      preloadedState: { company: b2bCompanyWithShoppingListPermissions, global },
    });

    await waitForElementToBeRemoved(() => screen.queryByText(/loading/i));

    return { getShoppingList, store };
  };

  it('lets the user sort by product name on the default locale', async () => {
    const { getShoppingList } = await renderSortedList('https://store.example.com/');

    const productHeader = await screen.findByRole('columnheader', { name: /Product/ });
    await userEvent.click(within(productHeader).getByRole('button', { name: 'Product' }));

    await waitFor(() =>
      expect(getShoppingList).toHaveBeenLastCalledWith(
        stringContainingAll('orderBy: "productName"'),
      ),
    );
  });

  it('disables sorting by product name and explains why on a non-default locale', async () => {
    const { getShoppingList } = await renderSortedList('https://store.example.com/es');

    const productHeader = await screen.findByRole('columnheader', { name: /Product/ });

    expect(within(productHeader).getByRole('button', { name: 'Product' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    const sortLabel = within(productHeader).getByTitle(hint);
    await userEvent.click(sortLabel);

    expect(await screen.findByRole('tooltip')).toHaveTextContent(hint);
    expect(sortLabel).toHaveFocus();
    expect(sortLabel).toHaveAccessibleDescription(hint);
    expect(getShoppingList).not.toHaveBeenCalledWith(stringContainingAll('orderBy: "productName"'));
  });

  it('resets the name sort once locales load on a non-default locale', async () => {
    const { getShoppingList, store } = await renderSortedList(
      'https://store.example.com/es',
      buildGlobalStateWith({ featureFlags: { 'LOCAL-3626.B2B_product_translation': true } }),
    );

    const productHeader = await screen.findByRole('columnheader', { name: /Product/ });
    await userEvent.click(within(productHeader).getByRole('button', { name: 'Product' }));

    await waitFor(() =>
      expect(getShoppingList).toHaveBeenLastCalledWith(
        stringContainingAll('orderBy: "productName"'),
      ),
    );

    act(() => {
      store.dispatch(setLocales(locales));
    });

    await waitFor(() =>
      expect(getShoppingList).toHaveBeenLastCalledWith(
        stringContainingAll('orderBy: "-updatedAt"'),
      ),
    );
  });

  it('keeps sorting by product name enabled when product translation is off', async () => {
    const { getShoppingList } = await renderSortedList(
      'https://store.example.com/es',
      buildGlobalStateWith({ locales }),
    );

    const productHeader = await screen.findByRole('columnheader', { name: /Product/ });
    await userEvent.click(within(productHeader).getByRole('button', { name: 'Product' }));

    await waitFor(() =>
      expect(getShoppingList).toHaveBeenLastCalledWith(
        stringContainingAll('orderBy: "productName"'),
      ),
    );
    expect(within(productHeader).queryByTitle(hint)).not.toBeInTheDocument();
  });
});
