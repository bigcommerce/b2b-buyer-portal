import { graphql, HttpResponse, startMockServer } from 'tests/test-utils';

import {
  getCatalogInventoryByVariants,
  normalizeCatalogInventory,
  PRODUCTS_PER_REQUEST,
} from './catalogInventory';

const { server } = startMockServer();

interface ProductFixture {
  entityId: number;
  sku?: string;
  isStockTracked?: boolean;
  hasVariantInventory?: boolean;
  min?: number | null;
  max?: number | null;
  productAggregated?: Record<string, unknown> | null;
  variants: {
    entityId: number;
    sku: string;
    isPurchasable?: boolean;
    aggregated?: Record<string, unknown> | null;
    backorderMessage?: string | null;
  }[];
}

const buildProductNode = (product: ProductFixture) => ({
  node: {
    entityId: product.entityId,
    sku: product.sku ?? `BASE-${product.entityId}`,
    minPurchaseQuantity: product.min ?? null,
    maxPurchaseQuantity: product.max ?? null,
    inventory: {
      isStockTracked: product.isStockTracked ?? false,
      hasVariantInventory: product.hasVariantInventory ?? false,
      aggregated: product.productAggregated ?? null,
    },
    variants: {
      edges: product.variants.map((variant) => ({
        node: {
          entityId: variant.entityId,
          sku: variant.sku,
          isPurchasable: variant.isPurchasable ?? true,
          inventory: {
            aggregated: variant.aggregated ?? null,
            byLocation: {
              edges: variant.backorderMessage
                ? [{ node: { backorderMessage: variant.backorderMessage } }]
                : [],
            },
          },
        },
      })),
    },
  },
});

const buildResponse = (products: ProductFixture[]) => ({
  data: { site: { products: { edges: products.map(buildProductNode) } } },
});

describe('normalizeCatalogInventory', () => {
  it('returns only the requested variants of a product', () => {
    const rows = normalizeCatalogInventory(
      buildResponse([
        {
          entityId: 10,
          variants: [
            { entityId: 101, sku: 'SHIRT-S' },
            { entityId: 102, sku: 'SHIRT-M' },
          ],
        },
      ]),
      new Set([102]),
    );

    expect(rows.map((row) => row.variantSku)).toEqual(['SHIRT-M']);
  });

  it('applies the same defaults B2B returned for untracked items', () => {
    const [row] = normalizeCatalogInventory(
      buildResponse([
        { entityId: 10, sku: 'SHIRT', variants: [{ entityId: 101, sku: 'SHIRT-S' }] },
      ]),
      new Set([101]),
    );

    expect(row).toMatchObject({
      variantSku: 'SHIRT-S',
      variantId: '101',
      productId: '10',
      baseSku: 'SHIRT',
      inventoryTracking: 'none',
      isStock: '0',
      stock: 0,
      minQuantity: 0,
      maxQuantity: 0,
      purchasingDisabled: '0',
      availableToSell: 0,
      unlimitedBackorder: false,
      totalOnHand: 0,
      backorderMessage: null,
    });
  });

  it('reads variant-level inventory and the backorder message for variant tracking', () => {
    const [row] = normalizeCatalogInventory(
      buildResponse([
        {
          entityId: 10,
          isStockTracked: true,
          hasVariantInventory: true,
          min: 2,
          max: 50,
          productAggregated: { availableToSell: 999, availableOnHand: 999 },
          variants: [
            {
              entityId: 101,
              sku: 'SHIRT-S',
              isPurchasable: false,
              aggregated: { availableToSell: 130, availableOnHand: 100, unlimitedBackorder: false },
              backorderMessage: 'Shipping delayed',
            },
          ],
        },
      ]),
      new Set([101]),
    );

    expect(row).toMatchObject({
      inventoryTracking: 'variant',
      isStock: '1',
      stock: 100,
      availableToSell: 130,
      totalOnHand: 100,
      backorderMessage: 'Shipping delayed',
      minQuantity: 2,
      maxQuantity: 50,
      purchasingDisabled: '1',
    });
  });

  it('reads product-level inventory when tracking is by product', () => {
    const [row] = normalizeCatalogInventory(
      buildResponse([
        {
          entityId: 10,
          isStockTracked: true,
          hasVariantInventory: false,
          productAggregated: { availableToSell: 40, availableOnHand: 25, unlimitedBackorder: true },
          variants: [
            {
              entityId: 101,
              sku: 'SHIRT-S',
              aggregated: { availableToSell: 1, availableOnHand: 1 },
            },
          ],
        },
      ]),
      new Set([101]),
    );

    expect(row).toMatchObject({
      inventoryTracking: 'product',
      availableToSell: 40,
      totalOnHand: 25,
      unlimitedBackorder: true,
    });
  });
});

describe('getCatalogInventoryByVariants', () => {
  it('looks up variants by product and variant id in one request', async () => {
    const requests: Record<string, unknown>[] = [];

    server.use(
      graphql.query('CatalogInventory', ({ variables }) => {
        requests.push(variables);

        return HttpResponse.json(
          buildResponse([
            { entityId: 10, variants: [{ entityId: 101, sku: 'SHIRT-S' }] },
            { entityId: 20, variants: [{ entityId: 201, sku: 'MUG' }] },
          ]),
        );
      }),
    );

    const rows = await getCatalogInventoryByVariants([
      { productId: 10, variantId: 101 },
      { productId: '20', variantId: '201' },
      { productId: 10, variantId: 101 },
    ]);

    expect(rows.map((row) => row.variantSku)).toEqual(['SHIRT-S', 'MUG']);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      productIds: [10, 20],
      variantIds: [101, 201],
      productFirst: 2,
      variantFirst: 1,
    });
  });

  it('sizes the variant page to the most variants requested for one product', async () => {
    const requests: Record<string, unknown>[] = [];

    server.use(
      graphql.query('CatalogInventory', ({ variables }) => {
        requests.push(variables);

        return HttpResponse.json(buildResponse([]));
      }),
    );

    await getCatalogInventoryByVariants([
      { productId: 10, variantId: 101 },
      { productId: 10, variantId: 102 },
      { productId: 10, variantId: 103 },
      { productId: 20, variantId: 201 },
    ]);

    expect(requests[0]).toMatchObject({ productFirst: 2, variantFirst: 3 });
  });

  it('splits large lookups into batches that stay under the batch size', async () => {
    const batchSizes: number[] = [];

    server.use(
      graphql.query('CatalogInventory', ({ variables }) => {
        batchSizes.push((variables.productIds as number[]).length);

        return HttpResponse.json(buildResponse([]));
      }),
    );

    const total = PRODUCTS_PER_REQUEST * 2 + 5;
    await getCatalogInventoryByVariants(
      Array.from({ length: total }, (_, index) => ({
        productId: index + 1,
        variantId: index + 1000,
      })),
    );

    expect(batchSizes.sort()).toEqual([5, PRODUCTS_PER_REQUEST, PRODUCTS_PER_REQUEST].sort());
  });

  it('does not send a request when there is nothing valid to look up', async () => {
    const rows = await getCatalogInventoryByVariants([
      { productId: 0, variantId: 5 },
      { productId: 'abc', variantId: 5 },
      { productId: 5, variantId: undefined as unknown as number },
    ]);

    expect(rows).toEqual([]);
  });

  it('attaches pick-list modifiers when asked to', async () => {
    server.use(
      graphql.query('CatalogInventory', () =>
        HttpResponse.json(
          buildResponse([{ entityId: 10, variants: [{ entityId: 101, sku: 'KIT' }] }]),
        ),
      ),
      graphql.query('CatalogPicklistModifiers', () =>
        HttpResponse.json({
          data: {
            site: {
              products: {
                edges: [
                  {
                    node: {
                      entityId: 10,
                      productOptions: {
                        edges: [
                          {
                            node: {
                              __typename: 'ProductPickListOption',
                              entityId: 7,
                              displayName: 'Add-on',
                              values: {
                                edges: [
                                  { node: { entityId: 70, isDefault: true, productId: 900 } },
                                ],
                              },
                            },
                          },
                          {
                            node: {
                              __typename: 'CheckboxOption',
                              entityId: 8,
                              displayName: 'Gift',
                            },
                          },
                        ],
                      },
                    },
                  },
                ],
              },
            },
          },
        }),
      ),
    );

    const [row] = await getCatalogInventoryByVariants([{ productId: 10, variantId: 101 }], {
      picklistProductIds: [10],
    });

    expect(row.modifiers).toEqual([
      {
        id: 7,
        type: 'product_list',
        display_name: 'Add-on',
        option_values: [{ id: 70, is_default: true, value_data: { product_id: 900 } }],
      },
    ]);
  });

  it('only asks for pick-list modifiers on the products it is told about', async () => {
    const modifierRequests: number[][] = [];

    server.use(
      graphql.query('CatalogInventory', () =>
        HttpResponse.json(
          buildResponse([
            { entityId: 10, variants: [{ entityId: 101, sku: 'KIT' }] },
            { entityId: 20, variants: [{ entityId: 201, sku: 'MUG' }] },
          ]),
        ),
      ),
      graphql.query('CatalogPicklistModifiers', ({ variables }) => {
        modifierRequests.push(variables.productIds as number[]);

        return HttpResponse.json({ data: { site: { products: { edges: [] } } } });
      }),
    );

    await getCatalogInventoryByVariants(
      [
        { productId: 10, variantId: 101 },
        { productId: 20, variantId: 201 },
      ],
      { picklistProductIds: [20, 999] },
    );

    expect(modifierRequests).toEqual([[20]]);
  });

  it('still returns inventory when the pick-list request fails', async () => {
    server.use(
      graphql.query('CatalogInventory', () =>
        HttpResponse.json(
          buildResponse([{ entityId: 10, variants: [{ entityId: 101, sku: 'KIT' }] }]),
        ),
      ),
      graphql.query('CatalogPicklistModifiers', () => HttpResponse.error()),
    );

    const rows = await getCatalogInventoryByVariants([{ productId: 10, variantId: 101 }], {
      picklistProductIds: [10],
    });

    expect(rows.map((row) => row.variantSku)).toEqual(['KIT']);
  });
});
