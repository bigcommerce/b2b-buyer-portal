import { buildQuickAddResponse, graphql, HttpResponse, startMockServer } from 'tests/test-utils';

import {
  buildQuickAddQuery,
  getQuickAddVariantsBySkus,
  QUICK_ADD_SKUS_PER_REQUEST,
  QUICK_ADD_SKUS_PER_REQUEST_WITH_MODIFIERS,
} from './catalogVariantsBySku';

const { server } = startMockServer();

const row = (sku: string, id: number, extra: Record<string, unknown> = {}) => ({
  variantSku: sku,
  productId: String(id),
  variantId: String(id + 1000),
  option: [JSON.stringify({ option_id: 7, id: id + 1 })],
  purchasingDisabled: '0',
  isStock: '1',
  stock: 5,
  minQuantity: 0,
  maxQuantity: 0,
  ...extra,
});

const respondFromRows = (rows: ReturnType<typeof row>[]) =>
  graphql.query('QuickAddBySku', ({ variables }) => {
    const skus = Object.keys(variables)
      .sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)))
      .map((key) => String(variables[key]));

    return HttpResponse.json(buildQuickAddResponse(skus, rows));
  });

describe('buildQuickAddQuery', () => {
  it('aliases one product per SKU variable', () => {
    const query = buildQuickAddQuery(3, false);

    expect(query).toContain('$sku0: String!, $sku1: String!, $sku2: String!');
    expect(query).toContain('p2: product(sku: $sku2)');
    expect(query).not.toContain('productOptions');
  });

  it('only requests productOptions when modifiers are needed', () => {
    expect(buildQuickAddQuery(1, true)).toContain('productOptions');
  });
});

describe('getQuickAddVariantsBySkus', () => {
  it('returns legacy shaped rows for a single request', async () => {
    server.use(respondFromRows([row('SKU-A', 1, { stock: 9, minQuantity: 2, maxQuantity: 8 })]));

    const rows = await getQuickAddVariantsBySkus(['sku-a']);

    expect(rows).toEqual([
      {
        variantSku: 'SKU-A',
        productId: '1',
        variantId: '1001',
        option: [JSON.stringify({ option_id: 7, id: 2 })],
        purchasingDisabled: '0',
        isStock: '1',
        stock: 9,
        minQuantity: 2,
        maxQuantity: 8,
      },
    ]);
  });

  it('omits SKUs that match no variant', async () => {
    server.use(respondFromRows([row('SKU-A', 1)]));

    const rows = await getQuickAddVariantsBySkus(['SKU-A', 'MISSING']);

    expect(rows.map((item) => item.variantSku)).toEqual(['SKU-A']);
  });

  it('splits SKUs into requests of 6 and merges the rows', async () => {
    const skus = Array.from({ length: 14 }, (_, index) => `SKU-${index}`);
    const requestSizes: number[] = [];

    server.use(
      graphql.query('QuickAddBySku', ({ variables }) => {
        const requested = Object.keys(variables)
          .sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)))
          .map((key) => String(variables[key]));

        requestSizes.push(requested.length);

        return HttpResponse.json(
          buildQuickAddResponse(
            requested,
            requested.map((sku) => row(sku, Number(sku.split('-')[1]) + 1)),
          ),
        );
      }),
    );

    const rows = await getQuickAddVariantsBySkus(skus);

    expect(requestSizes.sort()).toEqual([
      2,
      QUICK_ADD_SKUS_PER_REQUEST,
      QUICK_ADD_SKUS_PER_REQUEST,
    ]);
    expect(QUICK_ADD_SKUS_PER_REQUEST).toBe(6);
    expect(rows.map((item) => item.variantSku).sort()).toEqual([...skus].sort());
  });

  it('uses smaller requests when modifiers are requested', async () => {
    const skus = Array.from({ length: 6 }, (_, index) => `SKU-${index}`);
    let requests = 0;

    server.use(
      graphql.query('QuickAddBySku', () => {
        requests += 1;

        return HttpResponse.json({ data: { site: {} } });
      }),
    );

    await getQuickAddVariantsBySkus(skus, { includeModifiers: true });

    expect(QUICK_ADD_SKUS_PER_REQUEST_WITH_MODIFIERS).toBe(5);
    expect(requests).toBe(2);
  });

  it('de-duplicates SKUs case-insensitively', async () => {
    const requested: string[][] = [];

    server.use(
      graphql.query('QuickAddBySku', ({ variables }) => {
        requested.push(Object.values(variables).map(String));

        return HttpResponse.json(buildQuickAddResponse(['SKU-A'], [row('SKU-A', 1)]));
      }),
    );

    const rows = await getQuickAddVariantsBySkus(['SKU-A', 'sku-a', ' ']);

    expect(requested).toEqual([['SKU-A']]);
    expect(rows).toHaveLength(1);
  });

  it('does not call the API for an empty list', async () => {
    const handler = vi.fn();
    server.use(graphql.query('QuickAddBySku', handler));

    expect(await getQuickAddVariantsBySkus([])).toEqual([]);
    expect(handler).not.toHaveBeenCalled();
  });

  it('only matches the variant whose SKU was requested', async () => {
    server.use(
      graphql.query('QuickAddBySku', () =>
        HttpResponse.json(buildQuickAddResponse(['CHILD'], [row('OTHER', 1)])),
      ),
    );

    expect(await getQuickAddVariantsBySkus(['CHILD'])).toEqual([]);
  });

  it('maps product options to REST shaped modifiers, skipping variant options', async () => {
    server.use(
      graphql.query('QuickAddBySku', () =>
        HttpResponse.json({
          data: {
            site: {
              p0: {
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
