import { chunk, uniqBy } from 'lodash-es';

import { storefrontGQLRequest } from './client';

/**
 * SKU-aliased replacement for the B2B `variantSku` query, used by the two Quick Add forms.
 *
 * Quick Add only has a typed SKU, so the lookup is `site.product(sku:)` once per SKU, aliased in
 * one request. The Storefront API rejects a request scoring over 10,000 complexity, so SKUs are
 * split into requests of at most `QUICK_ADD_SKUS_PER_REQUEST` and the rows are merged afterwards.
 *
 * Rows have the B2B `variantSku` row shape (the fields Quick Add reads) so the forms keep working.
 */

/**
 * Details phase, products per request. Measured on a real store: 5 aliases fit with modifiers,
 * 6 scored 10,116 and failed.
 */
export const QUICK_ADD_SKUS_PER_REQUEST = 6;
export const QUICK_ADD_SKUS_PER_REQUEST_WITH_MODIFIERS = 5;
/**
 * Resolve phase, SKUs per request. Each alias lists up to `RESOLVE_VARIANTS_PER_PRODUCT` variants
 * (id and sku only). Not yet measured against a real store: size it from `x-bc-graphql-complexity`.
 */
export const QUICK_ADD_RESOLVE_SKUS_PER_REQUEST = 4;
const RESOLVE_VARIANTS_PER_PRODUCT = 250;
const QUICK_ADD_MAX_PARALLEL_REQUESTS = 4;

type QuickAddVariantRow = CustomFieldItems & {
  variantSku: string;
  productId: string;
  variantId: string;
};

interface Edges<T> {
  edges?: { node: T }[] | null;
}

interface ProductOptionNode {
  __typename: string;
  entityId: number;
  isRequired?: boolean | null;
  isVariantOption?: boolean | null;
  checkedByDefault?: boolean | null;
  checkedOptionValueEntityId?: number | null;
  textDefault?: string | null;
  multiLineDefault?: string | null;
  numberDefault?: number | null;
  dateDefault?: string | null;
  values?: Edges<{
    entityId: number;
    isDefault?: boolean | null;
    productId?: number | null;
  }> | null;
}

interface ProductNode {
  entityId: number;
  minPurchaseQuantity?: number | null;
  maxPurchaseQuantity?: number | null;
  inventory?: {
    isStockTracked?: boolean | null;
    hasVariantInventory?: boolean | null;
    aggregated?: { availableOnHand?: number | null } | null;
  } | null;
  variants?: Edges<{
    entityId: number;
    sku: string;
    isPurchasable?: boolean | null;
    inventory?: { aggregated?: { availableOnHand?: number | null } | null } | null;
    options?: Edges<{
      entityId: number;
      values?: Edges<{ entityId: number }> | null;
    }> | null;
  }> | null;
  productOptions?: Edges<ProductOptionNode> | null;
}

interface QuickAddModifier {
  id: number;
  type: string;
  display_name: string;
  required: boolean;
  config?: { default_value?: string };
  option_values: {
    id: number;
    is_default: boolean;
    value_data?: { product_id?: number; checked_value?: boolean };
  }[];
}

const productFields = (includeModifiers: boolean) => `
  entityId
  minPurchaseQuantity
  maxPurchaseQuantity
  inventory {
    isStockTracked
    hasVariantInventory
    aggregated { availableOnHand }
  }
  variants(entityIds: $variantIds, first: $variantFirst) {
    edges {
      node {
        entityId
        sku
        isPurchasable
        inventory { aggregated { availableOnHand } }
        options(first: 10) {
          edges { node { entityId values(first: 1) { edges { node { entityId } } } } }
        }
      }
    }
  }
  ${
    includeModifiers
      ? `productOptions(first: 10) {
    edges {
      node {
        __typename
        entityId
        isRequired
        isVariantOption
        ... on CheckboxOption { checkedByDefault checkedOptionValueEntityId }
        ... on TextFieldOption { textDefault: defaultValue }
        ... on MultiLineTextFieldOption { multiLineDefault: defaultValue }
        ... on NumberFieldOption { numberDefault: defaultValue }
        ... on DateFieldOption { dateDefault: defaultValue }
        ... on MultipleChoiceOption {
          values(first: 10) {
            edges {
              node {
                entityId
                isDefault
                ... on ProductPickListOptionValue { productId }
              }
            }
          }
        }
      }
    }
  }`
      : ''
  }
`;

/** Phase 1: which product and variant does each typed SKU belong to? */
export const buildQuickAddResolveQuery = (skuCount: number) => {
  const indexes = Array.from({ length: skuCount }, (_, index) => index);
  const variableDefinitions = indexes.map((index) => `$sku${index}: String!`).join(', ');
  const aliases = indexes.map((index) => `p${index}: product(sku: $sku${index}) { ...Resolved }`);

  return `
query QuickAddResolve(${variableDefinitions}) {
  site {
    ${aliases.join('\n    ')}
  }
}

fragment Resolved on Product {
  entityId
  variants(first: ${RESOLVE_VARIANTS_PER_PRODUCT}) {
    edges { node { entityId sku } }
  }
}`;
};

/** Phase 2: the data Quick Add reads, for exactly the resolved variants. */
export const buildQuickAddDetailsQuery = (includeModifiers: boolean) => `
query QuickAddDetails(
  $productIds: [Int!]!
  $variantIds: [Int!]!
  $productFirst: Int!
  $variantFirst: Int!
) {
  site {
    products(entityIds: $productIds, first: $productFirst) {
      edges { node { ...QuickAddProduct } }
    }
  }
}

fragment QuickAddProduct on Product {${productFields(includeModifiers)}}`;

const nodesOf = <T>(connection?: Edges<T> | null): T[] =>
  (connection?.edges ?? []).map((edge) => edge.node);

const toModifier = (option: ProductOptionNode): QuickAddModifier | null => {
  const base = {
    id: option.entityId,
    display_name: '',
    required: Boolean(option.isRequired),
  };

  switch (option.__typename) {
    case 'CheckboxOption':
      return {
        ...base,
        type: 'checkbox',
        option_values:
          option.checkedOptionValueEntityId == null
            ? []
            : [
                {
                  id: option.checkedOptionValueEntityId,
                  is_default: Boolean(option.checkedByDefault),
                  value_data: { checked_value: true },
                },
              ],
      };
    case 'TextFieldOption':
      return {
        ...base,
        type: 'text',
        config: { default_value: option.textDefault ?? '' },
        option_values: [],
      };
    case 'MultiLineTextFieldOption':
      return {
        ...base,
        type: 'multi_line_text',
        config: { default_value: option.multiLineDefault ?? '' },
        option_values: [],
      };
    case 'NumberFieldOption':
      return {
        ...base,
        type: 'numbers_only_text',
        config: {
          default_value: option.numberDefault == null ? '' : String(option.numberDefault),
        },
        option_values: [],
      };
    case 'DateFieldOption':
      return {
        ...base,
        type: 'date',
        config: { default_value: option.dateDefault ?? '' },
        option_values: [],
      };
    case 'FileUploadFieldOption':
      return { ...base, type: 'file', option_values: [] };
    case 'MultipleChoiceOption': {
      const values = nodesOf(option.values);
      const isPicklist = values.some((value) => value.productId != null);

      return {
        ...base,
        type: isPicklist ? 'product_list' : 'dropdown',
        option_values: values.map((value) => ({
          id: value.entityId,
          is_default: Boolean(value.isDefault),
          ...(value.productId == null ? {} : { value_data: { product_id: value.productId } }),
        })),
      };
    }
    default:
      return null;
  }
};

type VariantNode = NonNullable<NonNullable<ProductNode['variants']>['edges']>[number]['node'];

const normalizeQuickAddVariant = (
  product: ProductNode,
  variant: VariantNode,
  includeModifiers: boolean,
): QuickAddVariantRow => {
  const isTracked = Boolean(product.inventory?.isStockTracked);
  const aggregated = product.inventory?.hasVariantInventory
    ? variant.inventory?.aggregated
    : product.inventory?.aggregated;

  const option = nodesOf(variant.options)
    .map((item) => ({ option_id: item.entityId, id: nodesOf(item.values)[0]?.entityId }))
    .filter((item) => item.id !== undefined)
    .map((item) => JSON.stringify(item));

  const row: QuickAddVariantRow = {
    variantSku: variant.sku,
    productId: String(product.entityId),
    variantId: String(variant.entityId),
    option,
    purchasingDisabled: variant.isPurchasable ? '0' : '1',
    isStock: isTracked ? '1' : '0',
    stock: isTracked ? (aggregated?.availableOnHand ?? 0) : 0,
    minQuantity: product.minPurchaseQuantity ?? 0,
    maxQuantity: product.maxPurchaseQuantity ?? 0,
  };

  if (includeModifiers) {
    row.modifiers = nodesOf(product.productOptions)
      .filter((item) => !item.isVariantOption)
      .map(toModifier)
      .filter((item): item is QuickAddModifier => item !== null);
  }

  return row;
};

interface ResolveResponse {
  data?: {
    site?: Record<
      string,
      { entityId: number; variants?: Edges<{ entityId: number; sku: string }> | null } | null
    > | null;
  } | null;
}

interface DetailsResponse {
  data?: { site?: { products?: Edges<ProductNode> | null } | null } | null;
}

interface ResolvedVariant {
  productId: number;
  variantId: number;
}

const runWithLimit = async <T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> => {
  const results: R[] = [];

  for (let index = 0; index < items.length; index += limit) {
    // eslint-disable-next-line no-await-in-loop
    results.push(...(await Promise.all(items.slice(index, index + limit).map(worker))));
  }

  return results;
};

const resolveVariants = async (skus: string[]): Promise<ResolvedVariant[]> => {
  const batches = chunk(skus, QUICK_ADD_RESOLVE_SKUS_PER_REQUEST);

  const resolvedPerBatch = await runWithLimit(
    batches,
    QUICK_ADD_MAX_PARALLEL_REQUESTS,
    async (batch) => {
      const response = await storefrontGQLRequest<ResolveResponse>({
        query: buildQuickAddResolveQuery(batch.length),
        variables: Object.fromEntries(batch.map((sku, index) => [`sku${index}`, sku])),
      });

      return batch.flatMap((sku, index) => {
        const product = response.data?.site?.[`p${index}`];
        const variant = nodesOf(product?.variants).find(
          (item) => item.sku.toUpperCase() === sku.toUpperCase(),
        );

        return product && variant
          ? [{ productId: product.entityId, variantId: variant.entityId }]
          : [];
      });
    },
  );

  return uniqBy(resolvedPerBatch.flat(), (item) => item.variantId);
};

/**
 * Looks up variants by SKU in two phases: resolve each SKU to its product and variant, then
 * fetch the details for exactly those variants. A SKU can belong to any variant of a product, so
 * it cannot be found by reading a fixed page of the product's variants.
 *
 * SKUs are de-duplicated case-insensitively and each phase is split into requests that stay under
 * the complexity limit; results are merged. SKUs that match no variant are absent from the result,
 * like the B2B call.
 */
export const getQuickAddVariantsBySkus = async (
  skus: string[],
  { includeModifiers = false }: { includeModifiers?: boolean } = {},
): Promise<QuickAddVariantRow[]> => {
  const uniqueSkus = uniqBy(
    skus.filter((sku) => sku.trim().length > 0),
    (sku) => sku.toUpperCase(),
  );

  if (uniqueSkus.length === 0) return [];

  const resolved = await resolveVariants(uniqueSkus);

  if (resolved.length === 0) return [];

  const variantsByProduct = new Map<number, number[]>();
  resolved.forEach(({ productId, variantId }) => {
    variantsByProduct.set(productId, [...(variantsByProduct.get(productId) ?? []), variantId]);
  });

  const batches = chunk(
    [...variantsByProduct.entries()],
    includeModifiers ? QUICK_ADD_SKUS_PER_REQUEST_WITH_MODIFIERS : QUICK_ADD_SKUS_PER_REQUEST,
  );

  const rowsPerBatch = await runWithLimit(
    batches,
    QUICK_ADD_MAX_PARALLEL_REQUESTS,
    async (batch) => {
      const variantIds = batch.flatMap(([, ids]) => ids);

      const response = await storefrontGQLRequest<DetailsResponse>({
        query: buildQuickAddDetailsQuery(includeModifiers),
        variables: {
          productIds: batch.map(([productId]) => productId),
          variantIds,
          productFirst: batch.length,
          variantFirst: Math.max(...batch.map(([, ids]) => ids.length)),
        },
      });

      return nodesOf(response.data?.site?.products).flatMap((product) =>
        nodesOf(product.variants)
          .filter((variant) => variantIds.includes(variant.entityId))
          .map((variant) => normalizeQuickAddVariant(product, variant, includeModifiers)),
      );
    },
  );

  return uniqBy(rowsPerBatch.flat(), (row) => row.variantId);
};
