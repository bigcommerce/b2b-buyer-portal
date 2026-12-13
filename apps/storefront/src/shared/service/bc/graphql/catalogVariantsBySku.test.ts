import {
  buildQuickAddDetailsResponse,
  buildQuickAddResolveResponse,
  graphql,
  HttpResponse,
  startMockServer,
} from 'tests/test-utils';

import {
  buildQuickAddDetailsQuery,
  buildQuickAddResolveQuery,
  getQuickAddVariantsBySkus,
  QUICK_ADD_RESOLVE_SKUS_PER_REQUEST,
  QUICK_ADD_SKUS_PER_REQUEST,
  QUICK_ADD_SKUS_PER_REQUEST_WITH_MODIFIERS,
} from './catalogVariantsBySku';

const { server } = startMockServer();

const row = (sku: string, productId: number, variantId = productId + 1000) => ({
  variantSku: sku,
  productId: String(productId),
  variantId: String(variantId),
  option: [JSON.stringify({ option_id: 7, id: variantId + 1 })],
  purchasingDisabled: '0',
  isStock: '1',
  stock: 5,
  minQuantity: 0,
  maxQuantity: 0,
});

type Row = ReturnType<typeof row>;

const requestedSkus = (variables: Record<string, unknown>) =>
  Object.keys(variables)
    .sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)))
    .map((key) => String(variables[key]));

/** Serves both phases from a fixed catalog of rows. */
const serveCatalog = (rows: Row[]) => {
  const calls = { resolve: [] as string[][], details: [] as Record<string, unknown>[] };

  server.use(
    graphql.query('QuickAddResolve', ({ variables }) => {
      const skus = requestedSkus(variables);
      calls.resolve.push(skus);

      return HttpResponse.json(buildQuickAddResolveResponse(skus, rows));
    }),
    graphql.query('QuickAddDetails', ({ variables }) => {
      calls.details.push(variables);

      return HttpResponse.json(
        buildQuickAddDetailsResponse(
          rows.filter((item) =>
            (variables.variantIds as number[]).includes(Number(item.variantId)),
          ),
        ),
      );
    }),
  );

  return calls;
};

describe('query builders', () => {
  it('aliases one product per SKU variable in the resolve query', () => {
    const query = buildQuickAddResolveQuery(3);

    expect(query).toContain('$sku0: String!, $sku1: String!, $sku2: String!');
    expect(query).toContain('p2: product(sku: $sku2)');
    expect(query).not.toContain('productOptions');
  });

  it('filters the details query to the resolved variants', () => {
    expect(buildQuickAddDetailsQuery(false)).toContain(
      'variants(entityIds: $variantIds, first: $variantFirst)',
    );
  });

  it('only requests productOptions when modifiers are needed', () => {
    expect(buildQuickAddDetailsQuery(false)).not.toContain('productOptions');
    expect(buildQuickAddDetailsQuery(true)).toContain('productOptions');
  });
});

describe('getQuickAddVariantsBySkus', () => {
  it('returns legacy shaped rows', async () => {
    serveCatalog([{ ...row('SKU-A', 1), stock: 9, minQuantity: 2, maxQuantity: 8 }]);

    expect(await getQuickAddVariantsBySkus(['sku-a'])).toEqual([
      {
        variantSku: 'SKU-A',
        productId: '1',
        variantId: '1001',
        option: [JSON.stringify({ option_id: 7, id: 1002 })],
        purchasingDisabled: '0',
        isStock: '1',
        stock: 9,
        minQuantity: 2,
        maxQuantity: 8,
      },
    ]);
  });

  it('omits SKUs that match no variant', async () => {
    serveCatalog([row('SKU-A', 1)]);

    const rows = await getQuickAddVariantsBySkus(['SKU-A', 'MISSING']);

    expect(rows.map((item) => item.variantSku)).toEqual(['SKU-A']);
  });

  it('does not request details when nothing resolves', async () => {
    const calls = serveCatalog([]);

    expect(await getQuickAddVariantsBySkus(['MISSING'])).toEqual([]);
    expect(calls.details).toHaveLength(0);
  });

  it('finds a variant that is not among the first variants of its product', async () => {
    const target = row('SLCTBS-5819AF19', 77, 36);
    const calls = serveCatalog([target]);

    server.use(
      graphql.query('QuickAddResolve', () =>
        HttpResponse.json({
          data: {
            site: {
              p0: {
                entityId: 77,
                variants: {
                  edges: Array.from({ length: 40 }, (_, index) => ({
                    node: {
                      entityId: index + 1,
                      sku: index + 1 === 36 ? 'SLCTBS-5819AF19' : `SLCTBS-OTHER-${index + 1}`,
                    },
                  })),
                },
              },
            },
          },
        }),
      ),
    );

    const rows = await getQuickAddVariantsBySkus(['slctbs-5819af19']);

    expect(rows.map((item) => item.variantId)).toEqual(['36']);
    expect(calls.details[0]).toMatchObject({ productIds: [77], variantIds: [36] });
  });

  it('requests two variants of one product together', async () => {
    const calls = serveCatalog([row('SIZE-S', 5, 51), row('SIZE-M', 5, 52)]);

    const rows = await getQuickAddVariantsBySkus(['SIZE-S', 'SIZE-M']);

    expect(rows.map((item) => item.variantId).sort()).toEqual(['51', '52']);
    expect(calls.details).toHaveLength(1);
    expect(calls.details[0]).toMatchObject({
      productIds: [5],
      variantIds: [51, 52],
      productFirst: 1,
      variantFirst: 2,
    });
  });

  it('splits both phases into small requests and merges the rows', async () => {
    const catalog = Array.from({ length: 14 }, (_, index) => row(`SKU-${index}`, index + 1));
    const calls = serveCatalog(catalog);

    const rows = await getQuickAddVariantsBySkus(catalog.map((item) => item.variantSku));

    expect(calls.resolve.map((batch) => batch.length).sort()).toEqual([2, 4, 4, 4]);
    expect(calls.details.map((vars) => (vars.productIds as number[]).length).sort()).toEqual([
      2,
      QUICK_ADD_SKUS_PER_REQUEST,
      QUICK_ADD_SKUS_PER_REQUEST,
    ]);
    expect(QUICK_ADD_RESOLVE_SKUS_PER_REQUEST).toBe(4);
    expect(QUICK_ADD_SKUS_PER_REQUEST).toBe(6);
    expect(rows.map((item) => item.variantSku).sort()).toEqual(
      catalog.map((item) => item.variantSku).sort(),
    );
  });

  it('uses smaller detail requests when modifiers are requested', async () => {
    const catalog = Array.from({ length: 6 }, (_, index) => row(`SKU-${index}`, index + 1));
    const calls = serveCatalog(catalog);

    await getQuickAddVariantsBySkus(
      catalog.map((item) => item.variantSku),
      { includeModifiers: true },
    );

    expect(QUICK_ADD_SKUS_PER_REQUEST_WITH_MODIFIERS).toBe(5);
    expect(calls.details).toHaveLength(2);
  });

  it('de-duplicates SKUs case-insensitively', async () => {
    const calls = serveCatalog([row('SKU-A', 1)]);

    const rows = await getQuickAddVariantsBySkus(['SKU-A', 'sku-a', ' ']);

    expect(calls.resolve).toEqual([['SKU-A']]);
    expect(rows).toHaveLength(1);
  });

  it('does not call the API for an empty list', async () => {
    const calls = serveCatalog([]);

    expect(await getQuickAddVariantsBySkus([])).toEqual([]);
    expect(calls.resolve).toHaveLength(0);
  });

  it('maps product options to REST shaped modifiers, skipping variant options', async () => {
    serveCatalog([row('SKU-A', 1, 11)]);

    server.use(
      graphql.query('QuickAddDetails', () =>
        HttpResponse.json({
          data: {
            site: {
              products: {
                edges: [
                  {
                    node: {
                      entityId: 1,
                      inventory: { isStockTracked: false },
                      variants: {
                        edges: [{ node: { entityId: 11, sku: 'SKU-A', isPurchasable: true } }],
                      },
                      productOptions: {
                        edges: [
                          {
                            node: {
                              __typename: 'MultipleChoiceOption',
                              entityId: 1,
                              isVariantOption: true,
                            },
                          },
                          {
                            node: {
                              __typename: 'TextFieldOption',
                              entityId: 2,
                              isRequired: true,
                              isVariantOption: false,
                              textDefault: 'hello',
                            },
                          },
                          {
                            node: {
                              __typename: 'MultipleChoiceOption',
                              entityId: 3,
                              isVariantOption: false,
                              values: {
                                edges: [{ node: { entityId: 31, isDefault: true, productId: 99 } }],
                              },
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

    const [result] = await getQuickAddVariantsBySkus(['SKU-A'], { includeModifiers: true });

    expect(result.isStock).toBe('0');
    expect(result.modifiers).toEqual([
      {
        id: 2,
        type: 'text',
        display_name: '',
        required: true,
        config: { default_value: 'hello' },
        option_values: [],
      },
      {
        id: 3,
        type: 'product_list',
        display_name: '',
        required: false,
        option_values: [{ id: 31, is_default: true, value_data: { product_id: 99 } }],
      },
    ]);
  });
});
