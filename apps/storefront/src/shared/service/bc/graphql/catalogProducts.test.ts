import {
  buildProductsByIdsResponse,
  graphql,
  HttpResponse,
  startMockServer,
} from 'tests/test-utils';

import {
  getCatalogProductsByIds,
  PRODUCTS_PER_REQUEST,
  searchCatalogProducts,
} from './catalogProducts';

const { server } = startMockServer();

const row = (id: number, overrides: Record<string, unknown> = {}) => ({
  id,
  name: `Product ${id}`,
  sku: `SKU-${id}`,
  currencyCode: 'USD',
  availability: 'available',
  inventoryTracking: 'none',
  isPriceHidden: false,
  variants: [
    {
      variant_id: id * 10,
      product_id: id,
      sku: `SKU-${id}-V`,
      calculated_price: 12.5,
      price: 12.5,
      option_values: [],
      purchasing_disabled: false,
    },
  ],
  optionsV3: [],
  modifiers: [],
  options: [],
  ...overrides,
});

const respondWithRows = (calls: number[][]) =>
  graphql.query('ProductsByIds', ({ variables }) => {
    const ids = variables.productIds as number[];

    calls.push(ids);

    return HttpResponse.json(buildProductsByIdsResponse(ids.map((id) => row(id))));
  });

describe('getCatalogProductsByIds', () => {
  it('returns REST shaped products', async () => {
    const calls: number[][] = [];

    server.use(respondWithRows(calls));

    const [product] = await getCatalogProductsByIds([5], { currencyCode: 'USD' });

    expect(product).toEqual(
      expect.objectContaining({
        id: 5,
        name: 'Product 5',
        isPriceHidden: false,
        variants: [
          expect.objectContaining({ variant_id: 50, sku: 'SKU-5-V', calculated_price: 12.5 }),
        ],
      }),
    );
  });

  it('de-duplicates ids and splits them into batches', async () => {
    const calls: number[][] = [];

    server.use(respondWithRows(calls));

    const ids = Array.from({ length: PRODUCTS_PER_REQUEST + 3 }, (_, index) => index + 1);
    const result = await getCatalogProductsByIds([...ids, 1, 2]);

    expect(result).toHaveLength(ids.length);
    expect(calls).toHaveLength(2);
    expect(calls.flat().sort((a, b) => a - b)).toEqual(ids);
  });

  it('does not send a request without valid ids', async () => {
    const calls: number[][] = [];

    server.use(respondWithRows(calls));

    await expect(getCatalogProductsByIds([0, Number.NaN])).resolves.toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('flags the product as price hidden when no variant has a price', async () => {
    server.use(
      graphql.query('ProductsByIds', () =>
        HttpResponse.json(buildProductsByIdsResponse([row(7, { isPriceHidden: true })])),
      ),
    );

    const [product] = await getCatalogProductsByIds([7]);

    expect(product.isPriceHidden).toBe(true);
  });

  it('throws the first GraphQL error', async () => {
    server.use(
      graphql.query('ProductsByIds', () =>
        HttpResponse.json({ data: null, errors: [{ message: 'Query is too complex' }] }),
      ),
    );

    await expect(getCatalogProductsByIds([1])).rejects.toThrow('Query is too complex');
  });

  it('asks for the backorder message on variants only', async () => {
    const queries: string[] = [];

    server.use(
      graphql.query('ProductsByIds', ({ query }) => {
        queries.push(query);

        return HttpResponse.json(buildProductsByIdsResponse([row(3)]));
      }),
    );

    await getCatalogProductsByIds([3]);

    const [query] = queries;
    const variantsPart = query.slice(query.indexOf('variants(first'));
    const productPart = query.slice(0, query.indexOf('variants(first'));

    expect(productPart).not.toContain('backorderMessage');
    expect(variantsPart).toContain('backorderMessage');
  });

  it('uses the first variant message as the product message when stock is tracked on the product', async () => {
    server.use(
      graphql.query('ProductsByIds', () =>
        HttpResponse.json(
          buildProductsByIdsResponse([
            row(4, { inventoryTracking: 'product', backorderMessage: 'Ships in 2 weeks' }),
          ]),
        ),
      ),
    );

    const [product] = await getCatalogProductsByIds([4]);

    expect(product.backorderMessage).toBe('Ships in 2 weeks');
    expect(product.variants[0].backorder_message).toBe('Ships in 2 weeks');
  });
});

describe('searchCatalogProducts', () => {
  const searchIdsResponse = (ids: number[]) => ({
    data: {
      site: {
        search: {
          searchProducts: { products: { edges: ids.map((entityId) => ({ node: { entityId } })) } },
        },
      },
    },
  });

  it('sends the search term and returns the products in the order of the search', async () => {
    const variables: Record<string, unknown>[] = [];

    server.use(
      graphql.query('SearchProductIds', ({ variables: sent }) => {
        variables.push(sent);

        return HttpResponse.json(searchIdsResponse([9, 3, 6]));
      }),
      graphql.query('ProductsByIds', ({ variables: sent }) =>
        HttpResponse.json(
          // The Storefront API does not return the products in the order of the ids.
          buildProductsByIdsResponse(
            [...(sent.productIds as number[])].sort().map((id) => row(id)),
          ),
        ),
      ),
    );

    const result = await searchCatalogProducts('towel', { currencyCode: 'USD' });

    expect(variables).toEqual([{ searchTerm: 'towel', first: 20 }]);
    expect(result.map((product) => product.id)).toEqual([9, 3, 6]);
  });

  it('does not load products when nothing matches', async () => {
    const calls: number[][] = [];

    server.use(
      graphql.query('SearchProductIds', () => HttpResponse.json(searchIdsResponse([]))),
      respondWithRows(calls),
    );

    await expect(searchCatalogProducts('nothing')).resolves.toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('throws the first GraphQL error', async () => {
    server.use(
      graphql.query('SearchProductIds', () =>
        HttpResponse.json({ data: null, errors: [{ message: 'Search is unavailable' }] }),
      ),
    );

    await expect(searchCatalogProducts('towel')).rejects.toThrow('Search is unavailable');
  });
});
