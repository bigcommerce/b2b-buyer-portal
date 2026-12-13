import {
  builder,
  faker,
  graphql,
  HttpResponse,
  searchProductsHandler,
  startMockServer,
} from 'tests/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { when } from 'vitest-when';

import { PriceProductsResponse } from '@/shared/service/b2b/graphql/global';
import {
  SearchProductsResponse,
  ValidateProductResponse,
} from '@/shared/service/b2b/graphql/product';
import { getProductOptionList } from '@/utils/b3AddToShoppingList';
import b2bLogger from '@/utils/b3Logger';
import { addQuoteDraftProduce } from '@/utils/b3Product/b3Product';
import { globalSnackbar } from '@/utils/b3Tip';

import { addProductFromProductPageToQuote } from './utils';

const { server } = startMockServer();

vi.mock('@/utils/b3Tip', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/utils/b3Tip')>();

  return {
    ...original,
    globalSnackbar: {
      error: vi.fn(),
      success: vi.fn(),
      warning: vi.fn(),
    },
  };
});

vi.mock('@/utils/b3AddToShoppingList', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/utils/b3AddToShoppingList')>();

  return {
    ...original,
    getProductOptionList: vi.fn(),
  };
});

vi.mock('@/utils/b3Product/b3Product', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/utils/b3Product/b3Product')>();

  return {
    ...original,
    addQuoteDraftProduce: vi.fn(),
  };
});

vi.mock('@/utils/b3Logger', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/utils/b3Logger')>();

  return {
    ...original,
    default: {
      error: vi.fn(),
    },
  };
});

function createDOM({ productId, qty, sku }: { productId: number; qty: number; sku: string }) {
  document.body.innerHTML = `
    <div class="productView">
      <input name="product_id" value="${productId}" />
      <input name="qty[]" value="${qty}" />
      <span data-product-sku>${sku}</span>
      <form data-cart-item-add></form>
    </div>
  `;

  return document.querySelector('.productView') as HTMLElement;
}

const b3Lang = (key: string, params?: any) => {
  switch (key) {
    case 'quoteDraft.productPageToQuote.outOfStock':
      return `outOfStock:${params?.name}:${params?.qty}`;
    case 'quoteDraft.notification.openQuote':
      return 'openQuote';
    case 'global.notification.addProductSingular':
      return 'addProductSingular';
    case 'global.notification.maximumPurchaseExceed':
      return 'maximumPurchaseExceed';
    case 'quoteDraft.notification.cantAddProductsNoSku':
      return 'cantAddNoSku';
    case 'quoteDraft.productPageToQuote.unavailable':
      return 'unavailable';
    default:
      return key;
  }
};

type PriceProduct = PriceProductsResponse['data']['priceProducts'][number];
type Price = PriceProduct['price'];
type SearchB2BProduct = SearchProductsResponse['data']['productsSearch'][number];
type ProductVariant = SearchB2BProduct['variants'][number];
type ValidateProduct = ValidateProductResponse['data']['validateProduct'];

const buildPriceWith = builder<Price>(() => ({
  asEntered: Number(faker.commerce.price()),
  enteredInclusive: faker.datatype.boolean(),
  taxExclusive: Number(faker.commerce.price()),
  taxInclusive: Number(faker.commerce.price()),
}));

const buildProductPriceWith = builder<PriceProduct>(() => ({
  productId: faker.number.int({ min: 1 }),
  variantId: faker.number.int({ min: 1 }),
  options: [],
  referenceRequest: {
    productId: faker.number.int({ min: 1 }),
    variantId: faker.number.int({ min: 1 }),
    options: null,
  },
  retailPrice: null,
  salePrice: null,
  minimumAdvertisedPrice: null,
  saved: null,
  price: buildPriceWith('WHATEVER_VALUES'),
  calculatedPrice: buildPriceWith('WHATEVER_VALUES'),
  priceRange: {
    minimum: buildPriceWith('WHATEVER_VALUES'),
    maximum: buildPriceWith('WHATEVER_VALUES'),
  },
  retailPriceRange: null,
  bulkPricing: [],
}));

const buildProductVariantWith = builder<ProductVariant>(() => ({
  variant_id: faker.number.int({ min: 1 }),
  product_id: faker.number.int({ min: 1 }),
  sku: faker.number.int().toString(),
  option_values: Array.from({ length: faker.number.int({ min: 0, max: 10 }) }, () => ({
    id: faker.number.int({ min: 1 }),
    label: faker.commerce.productAdjective(),
    option_id: faker.number.int({ min: 1 }),
    option_display_name: faker.commerce.productMaterial(),
  })),
  calculated_price: Number(faker.commerce.price()),
  image_url: faker.image.url(),
  has_price_list: faker.datatype.boolean(),
  bulk_prices: [],
  purchasing_disabled: false,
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

const buildProductModifierWith = builder(() => ({
  id: faker.number.int({ min: 1 }),
  display_name: faker.commerce.productMaterial(),
  type: faker.helpers.arrayElement(['text', 'select', 'checkbox']),
  required: faker.datatype.boolean(),
  config: {
    default_value: faker.commerce.productDescription(),
    text_characters_limited: faker.datatype.boolean(),
    text_min_length: faker.number.int({ min: 0, max: 100 }),
    text_max_length: faker.number.int({ min: 100, max: 500 }),
  },
  option_values: [],
}));

const buildSearchB2BProductWith = builder<SearchB2BProduct>(() => ({
  id: faker.number.int({ min: 1 }),
  name: faker.commerce.productName(),
  sku: faker.number.int().toString(),
  costPrice: faker.commerce.price(),
  inventoryLevel: faker.number.int(),
  inventoryTracking: faker.helpers.arrayElement(['none', 'product', 'variant']),
  availability: faker.helpers.arrayElement(['available', 'disabled']),
  orderQuantityMinimum: faker.number.int(),
  orderQuantityMaximum: faker.number.int(),
  variants: Array.from({ length: faker.number.int({ min: 1, max: 10 }) }, buildProductVariantWith),
  currencyCode: faker.finance.currencyCode(),
  imageUrl: faker.image.url(),
  modifiers: [],
  options: [],
  optionsV3: [],
  channelId: [],
  productUrl: faker.internet.url(),
  taxClassId: faker.number.int({ min: 1 }),
  isPriceHidden: faker.datatype.boolean(),
  availableToSell: faker.number.int(),
  unlimitedBackorder: faker.datatype.boolean(),
}));

const buildValidateProductWith = builder<ValidateProduct>(() =>
  faker.helpers.arrayElement([
    {
      responseType: 'SUCCESS',
      message: faker.lorem.sentence(),
    },
    {
      responseType: 'WARNING',
      message: faker.lorem.sentence(),
    },
    {
      responseType: 'ERROR',
      message: faker.lorem.sentence(),
      errorCode: faker.helpers.arrayElement(['NON_PURCHASABLE', 'OOS', 'INVALID_FIELDS', 'OTHER']),
      product: {
        availableToSell: faker.number.int(),
      },
    },
  ]),
);

const priceProduct = vi.fn<(variables: unknown) => PriceProduct>();
const searchProduct = vi.fn<(query: string) => SearchB2BProduct>();
const setOpenPage = vi.fn();

beforeEach(() => {
  document.body.innerHTML = '';
  vi.clearAllMocks();

  server.use(
    graphql.query('priceProducts', async ({ variables }) =>
      HttpResponse.json({ data: { priceProducts: [priceProduct(variables)] } }),
    ),
    searchProductsHandler(({ query }) =>
      HttpResponse.json({
        data: {
          productsSearch: [searchProduct(query)],
        },
      }),
    ),
  );

  vi.mocked(getProductOptionList).mockReturnValue([]);
  vi.mocked(addQuoteDraftProduce).mockResolvedValue(undefined);
});

describe('addProductFromProductPageToQuote', () => {
  it('adds a product when storefront translation wraps the SKU in markup', async () => {
    createDOM({
      productId: 123,
      qty: 1,
      sku: '<font dir="auto" style="vertical-align: inherit;"><font dir="auto" style="vertical-align: inherit;">81006564</font></font>',
    });

    when(searchProduct)
      .calledWith(expect.stringContaining('productIds: [123]'))
      .thenReturn(
        buildSearchB2BProductWith({
          id: 123,
          sku: '81006564',
          name: 'Product Name',
          variants: [buildProductVariantWith({ sku: '81006564', product_id: 123 })],
        }),
      );

    when(priceProduct)
      .calledWith(
        expect.objectContaining({
          items: [expect.objectContaining({ productId: 123 })],
        }),
      )
      .thenReturn(buildProductPriceWith('WHATEVER_VALUES'));

    const { addToQuote } = addProductFromProductPageToQuote(setOpenPage, true, b3Lang, false, true);
    await addToQuote();

    expect(priceProduct).toHaveBeenCalled();
    expect(addQuoteDraftProduce).toHaveBeenCalled();
    expect(globalSnackbar.success).toHaveBeenCalled();
  });

  it('uses legacy SKU markup when B2B-3474 is disabled', async () => {
    createDOM({
      productId: 123,
      qty: 1,
      sku: '<font dir="auto">81006564</font>',
    });

    when(searchProduct)
      .calledWith(expect.stringContaining('productIds: [123]'))
      .thenReturn(
        buildSearchB2BProductWith({
          id: 123,
          sku: '81006564',
          name: 'Product Name',
          variants: [buildProductVariantWith({ sku: '81006564', product_id: 123 })],
        }),
      );

    const { addToQuote } = addProductFromProductPageToQuote(
      setOpenPage,
      true,
      b3Lang,
      false,
      false,
    );
    await addToQuote();

    expect(globalSnackbar.error).toHaveBeenCalledWith('Price error');
    expect(priceProduct).not.toHaveBeenCalled();
    expect(addQuoteDraftProduce).not.toHaveBeenCalled();
    expect(b2bLogger.error).not.toHaveBeenCalled();
  });

  it('shows error when SKU is missing from DOM', async () => {
    createDOM({ productId: 123, qty: 1, sku: '' });

    const { addToQuote } = addProductFromProductPageToQuote(
      setOpenPage,
      true,
      b3Lang,
      false,
      false,
    );
    await addToQuote();

    expect(globalSnackbar.error).toHaveBeenCalledWith('cantAddNoSku');
    expect(addQuoteDraftProduce).not.toHaveBeenCalled();
  });

  it('shows a price error without throwing when the DOM SKU does not match a variant', async () => {
    createDOM({ productId: 123, qty: 1, sku: 'DOM-SKU' });

    when(searchProduct)
      .calledWith(expect.stringContaining('productIds: [123]'))
      .thenReturn(
        buildSearchB2BProductWith({
          id: 123,
          sku: 'API-SKU',
          name: 'Product Name',
          variants: [buildProductVariantWith({ sku: 'API-SKU', product_id: 123 })],
        }),
      );

    const { addToQuote } = addProductFromProductPageToQuote(
      setOpenPage,
      true,
      b3Lang,
      false,
      false,
    );
    await addToQuote();

    expect(globalSnackbar.error).toHaveBeenCalledWith('Price error');
    expect(priceProduct).not.toHaveBeenCalled();
    expect(addQuoteDraftProduce).not.toHaveBeenCalled();
    expect(b2bLogger.error).not.toHaveBeenCalled();
  });

  it('shows a price error without throwing when an enabled SKU does not match a variant', async () => {
    createDOM({ productId: 123, qty: 1, sku: 'DOM-SKU' });

    when(searchProduct)
      .calledWith(expect.stringContaining('productIds: [123]'))
      .thenReturn(
        buildSearchB2BProductWith({
          id: 123,
          sku: 'API-SKU',
          name: 'Product Name',
          variants: [buildProductVariantWith({ sku: 'API-SKU', product_id: 123 })],
        }),
      );

    const { addToQuote } = addProductFromProductPageToQuote(setOpenPage, true, b3Lang, false, true);
    await addToQuote();

    expect(globalSnackbar.error).toHaveBeenCalledWith('Price error');
    expect(priceProduct).not.toHaveBeenCalled();
    expect(addQuoteDraftProduce).not.toHaveBeenCalled();
    expect(b2bLogger.error).not.toHaveBeenCalled();
  });

  it('shows error when required options are not filled', async () => {
    createDOM({ productId: 123, qty: 1, sku: 'SKU123' });

    when(searchProduct)
      .calledWith(expect.stringContaining('productIds: [123]'))
      .thenReturn(
        buildSearchB2BProductWith({
          id: 123,
          sku: 'SKU123',
          name: 'Product Name',
          variants: [buildProductVariantWith({ sku: 'SKU123', product_id: 123 })],
          modifiers: [buildProductModifierWith({ type: 'text', required: true })],
        }),
      );

    const { addToQuote } = addProductFromProductPageToQuote(
      setOpenPage,
      true,
      b3Lang,
      false,
      false,
    );
    await addToQuote();

    expect(globalSnackbar.error).toHaveBeenCalledWith('Please fill out product options first.');
    expect(addQuoteDraftProduce).not.toHaveBeenCalled();
  });

  it('shows maximum purchase exceeded error when quantity is too high', async () => {
    createDOM({ productId: 123, qty: 1000001, sku: 'SKU123' });

    when(searchProduct)
      .calledWith(expect.stringContaining('productIds: [123]'))
      .thenReturn(
        buildSearchB2BProductWith({
          id: 123,
          sku: 'SKU123',
          name: 'Product Name',
          variants: [buildProductVariantWith({ sku: 'SKU123', product_id: 123 })],
        }),
      );

    when(priceProduct)
      .calledWith(
        expect.objectContaining({
          items: [expect.objectContaining({ productId: 123 })],
        }),
      )
      .thenReturn(buildProductPriceWith('WHATEVER_VALUES'));

    const { addToQuote } = addProductFromProductPageToQuote(
      setOpenPage,
      true,
      b3Lang,
      false,
      false,
    );
    await addToQuote();

    expect(globalSnackbar.error).toHaveBeenCalledWith('maximumPurchaseExceed', expect.any(Object));
    expect(addQuoteDraftProduce).not.toHaveBeenCalled();
  });

  it('logs error when exception is thrown', async () => {
    server.use(searchProductsHandler(() => HttpResponse.json({ errors: [{ message: 'test' }] })));

    createDOM({ productId: 123, qty: 1, sku: 'SKU123' });

    const { addToQuote } = addProductFromProductPageToQuote(
      setOpenPage,
      true,
      b3Lang,
      false,
      false,
    );
    await addToQuote();

    expect(b2bLogger.error).toHaveBeenCalledWith(new Error('test'));
  });

  describe('when the feature flag is disabled', () => {
    describe('when NP&OOS setting is disabled', () => {
      it('shows error when product is unavailable', async () => {
        createDOM({ productId: 123, qty: 1, sku: 'SKU123' });

        when(searchProduct)
          .calledWith(expect.stringContaining('productIds: [123]'))
          .thenReturn(
            buildSearchB2BProductWith({
              id: 123,
              sku: 'SKU123',
              name: 'Product Name',
              variants: [buildProductVariantWith({ sku: 'SKU123' })],
              availability: 'disabled',
            }),
          );

        const { addToQuote } = addProductFromProductPageToQuote(
          setOpenPage,
          false,
          b3Lang,
          false,
          false,
        );
        await addToQuote();

        expect(globalSnackbar.error).toHaveBeenCalledWith('unavailable');
        expect(addQuoteDraftProduce).not.toHaveBeenCalled();
      });

      describe('product level inventory', () => {
        it('shows error when product is out of stock', async () => {
          createDOM({ productId: 123, qty: 11, sku: 'SKU123' });

          when(searchProduct)
            .calledWith(expect.stringContaining('productIds: [123]'))
            .thenReturn(
              buildSearchB2BProductWith({
                id: 123,
                sku: 'SKU123',
                name: 'Product Name',
                variants: [buildProductVariantWith({ sku: 'SKU123', product_id: 123 })],
                availability: 'available',
                inventoryLevel: 10,
                inventoryTracking: 'product',
              }),
            );

          const { addToQuote } = addProductFromProductPageToQuote(
            setOpenPage,
            false,
            b3Lang,
            false,
            false,
          );
          await addToQuote();

          expect(globalSnackbar.error).toHaveBeenCalledWith('outOfStock:Product Name:10');
          expect(addQuoteDraftProduce).not.toHaveBeenCalled();
        });

        it('adds product successfully when product is in stock', async () => {
          createDOM({ productId: 123, qty: 1, sku: 'SKU123' });

          when(searchProduct)
            .calledWith(expect.stringContaining('productIds: [123]'))
            .thenReturn(
              buildSearchB2BProductWith({
                id: 123,
                sku: 'SKU123',
                name: 'Product Name',
                variants: [buildProductVariantWith({ sku: 'SKU123', product_id: 123 })],
                availability: 'available',
                inventoryLevel: 10,
                inventoryTracking: 'product',
              }),
            );

          when(priceProduct)
            .calledWith(
              expect.objectContaining({
                items: [expect.objectContaining({ productId: 123 })],
              }),
            )
            .thenReturn(buildProductPriceWith('WHATEVER_VALUES'));

          const { addToQuote } = addProductFromProductPageToQuote(
            setOpenPage,
            false,
            b3Lang,
            false,
            false,
          );
          await addToQuote();

          expect(globalSnackbar.success).toHaveBeenCalled();
          expect(addQuoteDraftProduce).toHaveBeenCalled();
        });
      });

      describe('variant level inventory', () => {
        it('shows error when variant is out of stock', async () => {
          createDOM({ productId: 123, qty: 11, sku: 'SKU123' });

          when(searchProduct)
            .calledWith(expect.stringContaining('productIds: [123]'))
            .thenReturn(
              buildSearchB2BProductWith({
                id: 123,
                sku: 'SKU123',
                name: 'Product Name',
                variants: [
                  buildProductVariantWith({ sku: 'SKU123', product_id: 123, inventory_level: 10 }),
                ],
                availability: 'available',
                inventoryTracking: 'variant',
              }),
            );

          const { addToQuote } = addProductFromProductPageToQuote(
            setOpenPage,
            false,
            b3Lang,
            false,
            false,
          );
          await addToQuote();

          expect(globalSnackbar.error).toHaveBeenCalledWith('outOfStock:Product Name:10');
          expect(addQuoteDraftProduce).not.toHaveBeenCalled();
        });

        it('adds product successfully when variant is in stock', async () => {
          createDOM({ productId: 123, qty: 1, sku: 'SKU123' });

          when(searchProduct)
            .calledWith(expect.stringContaining('productIds: [123]'))
            .thenReturn(
              buildSearchB2BProductWith({
                id: 123,
                sku: 'SKU123',
                name: 'Product Name',
                variants: [
                  buildProductVariantWith({ sku: 'SKU123', product_id: 123, inventory_level: 10 }),
                ],
                availability: 'available',
                inventoryTracking: 'variant',
              }),
            );

          when(priceProduct)
            .calledWith(
              expect.objectContaining({
                items: [expect.objectContaining({ productId: 123 })],
              }),
            )
            .thenReturn(buildProductPriceWith('WHATEVER_VALUES'));

          const { addToQuote } = addProductFromProductPageToQuote(
            setOpenPage,
            false,
            b3Lang,
            false,
            false,
          );
          await addToQuote();

          expect(globalSnackbar.success).toHaveBeenCalled();
          expect(addQuoteDraftProduce).toHaveBeenCalled();
        });
      });
    });

    describe('when NP&OOS setting is enabled', () => {
      it('adds product successfully when product is unavailable', async () => {
        createDOM({ productId: 123, qty: 1, sku: 'SKU123' });

        when(searchProduct)
          .calledWith(expect.stringContaining('productIds: [123]'))
          .thenReturn(
            buildSearchB2BProductWith({
              id: 123,
              sku: 'SKU123',
              name: 'Product Name',
              variants: [buildProductVariantWith({ sku: 'SKU123', product_id: 123 })],
              availability: 'disabled',
            }),
          );

        when(priceProduct)
          .calledWith(
            expect.objectContaining({
              items: [expect.objectContaining({ productId: 123 })],
            }),
          )
          .thenReturn(buildProductPriceWith('WHATEVER_VALUES'));

        const { addToQuote } = addProductFromProductPageToQuote(
          setOpenPage,
          true,
          b3Lang,
          false,
          false,
        );
        await addToQuote();

        expect(globalSnackbar.success).toHaveBeenCalled();
        expect(addQuoteDraftProduce).toHaveBeenCalled();
      });

      describe('product level inventory', () => {
        it('adds product successfully when product is out of stock', async () => {
          createDOM({ productId: 123, qty: 11, sku: 'SKU123' });

          when(searchProduct)
            .calledWith(expect.stringContaining('productIds: [123]'))
            .thenReturn(
              buildSearchB2BProductWith({
                id: 123,
                sku: 'SKU123',
                name: 'Product Name',
                variants: [buildProductVariantWith({ sku: 'SKU123', product_id: 123 })],
                availability: 'available',
                inventoryLevel: 10,
                inventoryTracking: 'product',
              }),
            );

          when(priceProduct)
            .calledWith(
              expect.objectContaining({
                items: [expect.objectContaining({ productId: 123 })],
              }),
            )
            .thenReturn(buildProductPriceWith('WHATEVER_VALUES'));

          const { addToQuote } = addProductFromProductPageToQuote(
            setOpenPage,
            true,
            b3Lang,
            false,
            false,
          );
          await addToQuote();

          expect(addQuoteDraftProduce).toHaveBeenCalled();
          expect(globalSnackbar.success).toHaveBeenCalled();
        });

        it('adds product successfully when product is in stock', async () => {
          createDOM({ productId: 123, qty: 1, sku: 'SKU123' });

          when(searchProduct)
            .calledWith(expect.stringContaining('productIds: [123]'))
            .thenReturn(
              buildSearchB2BProductWith({
                id: 123,
                sku: 'SKU123',
                name: 'Product Name',
                variants: [buildProductVariantWith({ sku: 'SKU123', product_id: 123 })],
                availability: 'available',
                inventoryLevel: 10,
                inventoryTracking: 'product',
              }),
            );

          when(priceProduct)
            .calledWith(
              expect.objectContaining({
                items: [expect.objectContaining({ productId: 123 })],
              }),
            )
            .thenReturn(buildProductPriceWith('WHATEVER_VALUES'));

          const { addToQuote } = addProductFromProductPageToQuote(
            setOpenPage,
            true,
            b3Lang,
            false,
            false,
          );
          await addToQuote();

          expect(addQuoteDraftProduce).toHaveBeenCalled();
          expect(globalSnackbar.success).toHaveBeenCalled();
        });
      });

      describe('variant level inventory', () => {
        it('adds product successfully when variant is out of stock', async () => {
          createDOM({ productId: 123, qty: 11, sku: 'SKU123' });

          when(searchProduct)
            .calledWith(expect.stringContaining('productIds: [123]'))
            .thenReturn(
              buildSearchB2BProductWith({
                id: 123,
                sku: 'SKU123',
                name: 'Product Name',
                variants: [
                  buildProductVariantWith({ sku: 'SKU123', product_id: 123, inventory_level: 10 }),
                ],
                availability: 'available',
                inventoryTracking: 'variant',
              }),
            );

          when(priceProduct)
            .calledWith(
              expect.objectContaining({
                items: [expect.objectContaining({ productId: 123 })],
              }),
            )
            .thenReturn(buildProductPriceWith('WHATEVER_VALUES'));

          const { addToQuote } = addProductFromProductPageToQuote(
            setOpenPage,
            true,
            b3Lang,
            false,
            false,
          );
          await addToQuote();

          expect(addQuoteDraftProduce).toHaveBeenCalled();
          expect(globalSnackbar.success).toHaveBeenCalled();
        });

        it('adds product successfully when variant is in stock', async () => {
          createDOM({ productId: 123, qty: 1, sku: 'SKU123' });

          when(searchProduct)
            .calledWith(expect.stringContaining('productIds: [123]'))
            .thenReturn(
              buildSearchB2BProductWith({
                id: 123,
                sku: 'SKU123',
                name: 'Product Name',
                variants: [
                  buildProductVariantWith({ sku: 'SKU123', product_id: 123, inventory_level: 10 }),
                ],
                availability: 'available',
                inventoryTracking: 'variant',
              }),
            );

          when(priceProduct)
            .calledWith(
              expect.objectContaining({
                items: [expect.objectContaining({ productId: 123 })],
              }),
            )
            .thenReturn(buildProductPriceWith('WHATEVER_VALUES'));

          const { addToQuote } = addProductFromProductPageToQuote(
            setOpenPage,
            true,
            b3Lang,
            false,
            false,
          );
          await addToQuote();

          expect(addQuoteDraftProduce).toHaveBeenCalled();
          expect(globalSnackbar.success).toHaveBeenCalled();
        });
      });
    });
  });

  describe('when the feature flag is enabled', () => {
    const validateProducts = vi.fn();

    beforeEach(() => {
      server.use(
        graphql.query('ValidateProducts', ({ variables }) =>
          HttpResponse.json({
            data: { validateProducts: validateProducts(variables) },
          }),
        ),
      );
    });

    it('shows error when validation returns an error', async () => {
      createDOM({ productId: 123, qty: 1, sku: 'SKU123' });

      when(searchProduct)
        .calledWith(expect.stringContaining('productIds: [123]'))
        .thenReturn(
          buildSearchB2BProductWith({
            id: 123,
            sku: 'SKU123',
            name: 'Product Name',
            variants: [buildProductVariantWith({ variant_id: 1, sku: 'SKU123', product_id: 123 })],
          }),
        );

      when(priceProduct)
        .calledWith(
          expect.objectContaining({
            items: [expect.objectContaining({ productId: 123 })],
          }),
        )
        .thenReturn(buildProductPriceWith('WHATEVER_VALUES'));

      when(validateProducts)
        .calledWith(
          expect.objectContaining({
            products: [
              {
                productId: 123,
                variantId: 1,
                quantity: 1,
                productOptions: [],
              },
            ],
          }),
        )
        .thenReturn({
          products: [
            buildValidateProductWith({
              responseType: 'ERROR',
              message: 'test',
              errorCode: 'INVALID_FIELDS',
              product: {
                availableToSell: 10,
              },
            }),
          ],
        });

      const { addToQuote } = addProductFromProductPageToQuote(
        setOpenPage,
        false,
        b3Lang,
        true,
        false,
      );
      await addToQuote();

      expect(globalSnackbar.error).toHaveBeenCalledWith('unavailable');
      expect(addQuoteDraftProduce).not.toHaveBeenCalled();
    });

    it('adds product successfully when validation returns a warning', async () => {
      createDOM({ productId: 123, qty: 1, sku: 'SKU123' });

      when(searchProduct)
        .calledWith(expect.stringContaining('productIds: [123]'))
        .thenReturn(
          buildSearchB2BProductWith({
            id: 123,
            sku: 'SKU123',
            name: 'Product Name',
            variants: [buildProductVariantWith({ variant_id: 1, sku: 'SKU123', product_id: 123 })],
          }),
        );

      when(priceProduct)
        .calledWith(
          expect.objectContaining({
            items: [expect.objectContaining({ productId: 123 })],
          }),
        )
        .thenReturn(buildProductPriceWith('WHATEVER_VALUES'));

      when(validateProducts)
        .calledWith(
          expect.objectContaining({
            products: [
              {
                productId: 123,
                variantId: 1,
                quantity: 1,
                productOptions: [],
              },
            ],
          }),
        )
        .thenReturn({
          products: [buildValidateProductWith({ responseType: 'WARNING', message: 'test' })],
        });

      const { addToQuote } = addProductFromProductPageToQuote(
        setOpenPage,
        false,
        b3Lang,
        true,
        false,
      );
      await addToQuote();

      expect(addQuoteDraftProduce).toHaveBeenCalled();
    });

    it('adds product successfully when validation returns a success', async () => {
      createDOM({ productId: 123, qty: 1, sku: 'SKU123' });

      when(searchProduct)
        .calledWith(expect.stringContaining('productIds: [123]'))
        .thenReturn(
          buildSearchB2BProductWith({
            id: 123,
            sku: 'SKU123',
            name: 'Product Name',
            variants: [buildProductVariantWith({ variant_id: 1, sku: 'SKU123', product_id: 123 })],
          }),
        );

      when(priceProduct)
        .calledWith(
          expect.objectContaining({
            items: [expect.objectContaining({ productId: 123 })],
          }),
        )
        .thenReturn(buildProductPriceWith('WHATEVER_VALUES'));

      when(validateProducts)
        .calledWith(
          expect.objectContaining({
            products: [
              {
                productId: 123,
                variantId: 1,
                quantity: 1,
                productOptions: [],
              },
            ],
          }),
        )
        .thenReturn({
          products: [buildValidateProductWith({ responseType: 'SUCCESS', message: '' })],
        });

      const { addToQuote } = addProductFromProductPageToQuote(
        setOpenPage,
        false,
        b3Lang,
        true,
        false,
      );
      await addToQuote();

      expect(globalSnackbar.success).toHaveBeenCalled();
      expect(addQuoteDraftProduce).toHaveBeenCalled();
    });

    it('adds a product with special characters in its SKU to the quote', async () => {
      createDOM({ productId: 123, qty: 1, sku: 'A&B' });

      when(searchProduct)
        .calledWith(expect.stringContaining('productIds: [123]'))
        .thenReturn(
          buildSearchB2BProductWith({
            id: 123,
            sku: 'A&B',
            name: 'Product Name',
            variants: [buildProductVariantWith({ variant_id: 1, sku: 'A&B', product_id: 123 })],
          }),
        );

      when(priceProduct)
        .calledWith(
          expect.objectContaining({
            items: [expect.objectContaining({ productId: 123 })],
          }),
        )
        .thenReturn(buildProductPriceWith('WHATEVER_VALUES'));

      when(validateProducts)
        .calledWith(
          expect.objectContaining({
            products: [
              {
                productId: 123,
                variantId: 1,
                quantity: 1,
                productOptions: [],
              },
            ],
          }),
        )
        .thenReturn({
          products: [buildValidateProductWith({ responseType: 'SUCCESS', message: '' })],
        });

      when(getProductOptionList).calledWith(expect.any(Object)).thenReturn([]);

      const { addToQuote } = addProductFromProductPageToQuote(
        setOpenPage,
        false,
        b3Lang,
        true,
        true,
      );
      await addToQuote();

      expect(globalSnackbar.success).toHaveBeenCalledWith('addProductSingular', {
        action: {
          onClick: expect.any(Function),
          label: 'openQuote',
        },
      });
    });
  });
});
