import { chunk, uniq } from 'lodash-es';

import { channelId } from '@/utils/basicConfig';

import { storefrontGQLRequest } from './client';

/**
 * Storefront GraphQL replacement for the B2B `productsSearch` operation when products are looked
 * up by id (`site.products(entityIds:)`). Every caller of the id mode reads the result through
 * `conversionProductsList`, which expects REST shaped products (`variants`, `optionsV3`,
 * `modifiers`, snake_case variant fields), so the response is normalized into that shape.
 *
 * Pricing is resolved by the Storefront API for the session's customer group, so `companyId` and
 * `customerGroupId` are not sent. When prices are hidden for the group the API returns no prices,
 * which is reported as `isPriceHidden`.
 */

/** Tunables: size them from the `x-bc-graphql-complexity` header on a real store. */
export const PRODUCTS_PER_REQUEST = 10;
const VARIANTS_PER_PRODUCT = 50;
const MAX_PARALLEL_REQUESTS = 4;
/** Location whose backorder message is shown. B2B uses a single store-level message. */
const BACKORDER_MESSAGE_LOCATION_IDS = [1];

const aggregatedFields = `aggregated { availableOnHand availableToSell unlimitedBackorder }`;

/** `backorderMessage` exists only on the variant level inventory, not on the product's. */
const variantInventoryFields = `
  ${aggregatedFields}
  byLocation(locationEntityIds: [${BACKORDER_MESSAGE_LOCATION_IDS.join(', ')}]) {
    edges { node { backorderMessage } }
  }
`;

const productsByIdsQuery = `
query ProductsByIds($productIds: [Int!]!, $productFirst: Int!, $currencyCode: currencyCode) {
  site {
    products(entityIds: $productIds, first: $productFirst) {
      edges { node { ...ProductFields } }
    }
  }
}

fragment ProductFields on Product {
  entityId
  name
  sku
  path
  defaultImage { url(width: 500) }
  availabilityV2 { status }
  minPurchaseQuantity
  maxPurchaseQuantity
  inventory {
    isStockTracked
    hasVariantInventory
    ${aggregatedFields}
  }
  variants(first: ${VARIANTS_PER_PRODUCT}) {
    edges {
      node {
        entityId
        sku
        isPurchasable
        defaultImage { url(width: 500) }
        inventory { ${variantInventoryFields} }
        prices(currencyCode: $currencyCode) { price { value currencyCode } basePrice { value } }
        priceIncTax: prices(includeTax: true, currencyCode: $currencyCode) { price { value } }
        priceExTax: prices(includeTax: false, currencyCode: $currencyCode) { price { value } }
        options(first: 10) {
          edges {
            node {
              entityId
              displayName
              values(first: 1) { edges { node { entityId label } } }
            }
          }
        }
      }
    }
  }
  productOptions(first: 10) {
    edges {
      node {
        __typename
        entityId
        displayName
        isRequired
        isVariantOption
        ... on CheckboxOption { label checkedByDefault checkedOptionValueEntityId }
        ... on TextFieldOption { textDefault: defaultValue }
        ... on MultiLineTextFieldOption { multiLineDefault: defaultValue }
        ... on NumberFieldOption { numberDefault: defaultValue }
        ... on DateFieldOption { dateDefault: defaultValue }
        ... on MultipleChoiceOption {
          displayStyle
          values(first: 10) {
            edges {
              node {
                entityId
                label
                isDefault
                ... on SwatchOptionValue { hexColors imageUrl(width: 200) }
                ... on ProductPickListOptionValue { productId }
              }
            }
          }
        }
      }
    }
  }
}`;

interface Edges<T> {
  edges?: { node: T }[] | null;
}

interface Aggregated {
  availableOnHand?: number | null;
  availableToSell?: number | null;
  unlimitedBackorder?: boolean | null;
}

interface InventoryNode {
  aggregated?: Aggregated | null;
  byLocation?: Edges<{ backorderMessage?: string | null }> | null;
}

interface PriceNode {
  price?: { value: number; currencyCode?: string | null } | null;
  basePrice?: { value: number } | null;
}

interface VariantNode {
  entityId: number;
  sku: string;
  isPurchasable?: boolean | null;
  defaultImage?: { url: string } | null;
  inventory?: InventoryNode | null;
  prices?: PriceNode | null;
  priceIncTax?: PriceNode | null;
  priceExTax?: PriceNode | null;
  options?: Edges<{
    entityId: number;
    displayName: string;
    values?: Edges<{ entityId: number; label: string }> | null;
  }> | null;
}

interface ProductOptionNode {
  __typename: string;
  entityId: number;
  displayName: string;
  isRequired?: boolean | null;
  isVariantOption?: boolean | null;
  label?: string | null;
  checkedByDefault?: boolean | null;
  checkedOptionValueEntityId?: number | null;
  textDefault?: string | null;
  multiLineDefault?: string | null;
  numberDefault?: number | null;
  dateDefault?: string | null;
  displayStyle?: string | null;
  values?: Edges<{
    entityId: number;
    label: string;
    isDefault?: boolean | null;
    hexColors?: string[] | null;
    imageUrl?: string | null;
    productId?: number | null;
  }> | null;
}

interface ProductNode {
  entityId: number;
  name: string;
  sku: string;
  path?: string | null;
  defaultImage?: { url: string } | null;
  availabilityV2?: { status?: string | null } | null;
  minPurchaseQuantity?: number | null;
  maxPurchaseQuantity?: number | null;
  inventory?:
    | ({
        isStockTracked?: boolean | null;
        hasVariantInventory?: boolean | null;
      } & InventoryNode)
    | null;
  variants?: Edges<VariantNode> | null;
  productOptions?: Edges<ProductOptionNode> | null;
}

interface ProductsByIdsResponse {
  errors?: { message: string }[] | null;
  data?: { site?: { products?: Edges<ProductNode> | null } | null } | null;
}

type OptionValueRow = {
  id: number;
  label: string;
  sort_order: number;
  is_default: boolean;
  value_data: Record<string, unknown> | null;
};

const nodesOf = <T>(connection?: Edges<T> | null): T[] =>
  (connection?.edges ?? []).map((edge) => edge.node);

const toAvailability = (status?: string | null) => {
  switch (status) {
    case 'Available':
      return 'available';
    case 'Preorder':
      return 'preorder';
    default:
      return 'disabled';
  }
};

const toTracking = (product: ProductNode): 'none' | 'product' | 'variant' => {
  if (!product.inventory?.isStockTracked) return 'none';

  return product.inventory.hasVariantInventory ? 'variant' : 'product';
};

const toInventory = (node?: InventoryNode | null) => ({
  availableToSell: node?.aggregated?.availableToSell ?? 0,
  unlimitedBackorder: node?.aggregated?.unlimitedBackorder ?? false,
  totalOnHand: node?.aggregated?.availableOnHand ?? 0,
  backorderMessage: nodesOf(node?.byLocation)[0]?.backorderMessage ?? null,
});

const toChoiceType = (option: ProductOptionNode) => {
  const style = (option.displayStyle ?? '').toLowerCase();
  const isPicklist = nodesOf(option.values).some((value) => value.productId != null);

  if (isPicklist) return style.includes('image') ? 'product_list_with_images' : 'product_list';
  if (style.includes('swatch')) return 'swatch';
  if (style.includes('rectangle')) return 'rectangles';
  if (style.includes('radio')) return 'radio_buttons';

  return 'dropdown';
};

type OptionValueNode = {
  productId?: number | null;
  hexColors?: string[] | null;
  imageUrl?: string | null;
};

const toValueData = (value: OptionValueNode) => {
  if (value.productId != null) return { product_id: value.productId };

  if (!value.hexColors && !value.imageUrl) return null;

  return {
    ...(value.hexColors ? { colors: value.hexColors } : {}),
    ...(value.imageUrl ? { image_url: value.imageUrl } : {}),
  };
};

const toOptionValues = (option: ProductOptionNode): OptionValueRow[] =>
  nodesOf(option.values).map((value, index) => ({
    id: value.entityId,
    label: value.label,
    sort_order: index,
    is_default: Boolean(value.isDefault),
    value_data: toValueData(value),
  }));

const toRestOption = (option: ProductOptionNode, productId: number, sortOrder: number) => {
  const base = {
    id: option.entityId,
    product_id: productId,
    name: option.displayName,
    display_name: option.displayName,
    sort_order: sortOrder,
    required: Boolean(option.isRequired),
  };

  switch (option.__typename) {
    case 'CheckboxOption':
      return {
        ...base,
        type: 'checkbox',
        config: {
          checkbox_label: option.label ?? '',
          checked_by_default: Boolean(option.checkedByDefault),
        },
        option_values:
          option.checkedOptionValueEntityId == null
            ? []
            : [
                {
                  id: option.checkedOptionValueEntityId,
                  label: 'Yes',
                  sort_order: 0,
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
        config: { default_value: option.numberDefault == null ? '' : String(option.numberDefault) },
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
      return { ...base, type: 'file', config: {}, option_values: [] };
    case 'MultipleChoiceOption':
      return {
        ...base,
        type: toChoiceType(option),
        option_values: toOptionValues(option),
      };
    default:
      return null;
  }
};

const normalizeCatalogProduct = (product: ProductNode, currencyCode: string) => {
  const tracking = toTracking(product);
  const variantNodes = nodesOf(product.variants);
  // The product has no message of its own. When stock is tracked on the product, its variants
  // share that stock, so the first variant's message stands in for it.
  const productInventory = {
    ...toInventory(product.inventory),
    backorderMessage: toInventory(variantNodes[0]?.inventory).backorderMessage,
  };

  const variants = variantNodes.map((variant) => {
    const inventory = tracking === 'product' ? productInventory : toInventory(variant.inventory);
    const calculatedPrice = variant.prices?.price?.value ?? 0;

    return {
      variant_id: variant.entityId,
      product_id: product.entityId,
      sku: variant.sku,
      price: variant.prices?.basePrice?.value ?? calculatedPrice,
      option_values: nodesOf(variant.options).flatMap((option) =>
        nodesOf(option.values)
          .slice(0, 1)
          .map((value) => ({
            id: value.entityId,
            label: value.label,
            option_display_name: option.displayName,
            option_id: option.entityId,
          })),
      ),
      calculated_price: calculatedPrice,
      image_url: variant.defaultImage?.url ?? '',
      has_price_list: false,
      bulk_prices: [],
      purchasing_disabled: !variant.isPurchasable,
      inventory_level: inventory.totalOnHand,
      bc_calculated_price: {
        as_entered: calculatedPrice,
        entered_inclusive: false,
        tax_inclusive: variant.priceIncTax?.price?.value ?? calculatedPrice,
        tax_exclusive: variant.priceExTax?.price?.value ?? calculatedPrice,
      },
      available_to_sell: inventory.availableToSell,
      unlimited_backorder: inventory.unlimitedBackorder,
      total_on_hand: inventory.totalOnHand,
      backorder_message: inventory.backorderMessage,
    };
  });

  const options = nodesOf(product.productOptions);
  const restOptions = options
    .map((option, index) => ({
      isVariantOption: Boolean(option.isVariantOption),
      rest: toRestOption(option, product.entityId, index),
    }))
    .filter((item): item is { isVariantOption: boolean; rest: NonNullable<typeof item.rest> } =>
      Boolean(item.rest),
    );

  const hasPrice = variantNodes.some((variant) => variant.prices?.price != null);

  return {
    id: product.entityId,
    name: product.name,
    sku: product.sku,
    costPrice: '0',
    inventoryLevel: tracking === 'none' ? 0 : productInventory.totalOnHand,
    inventoryTracking: tracking,
    availability: toAvailability(product.availabilityV2?.status),
    orderQuantityMinimum: product.minPurchaseQuantity ?? 0,
    orderQuantityMaximum: product.maxPurchaseQuantity ?? 0,
    variants,
    currencyCode,
    imageUrl: product.defaultImage?.url ?? '',
    modifiers: restOptions.filter((item) => !item.isVariantOption).map((item) => item.rest),
    options: options.map((option, index) => ({
      display_name: option.displayName,
      is_required: Boolean(option.isRequired),
      option_id: option.entityId,
      sort_order: index,
    })),
    optionsV3: restOptions.filter((item) => item.isVariantOption).map((item) => item.rest),
    channelId: [Number(channelId)],
    productUrl: product.path ?? '',
    isPriceHidden: !hasPrice,
    ...(tracking === 'product'
      ? productInventory
      : { availableToSell: 0, unlimitedBackorder: false, totalOnHand: 0, backorderMessage: null }),
  };
};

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

/**
 * Returns REST shaped products for the given ids. Ids are de-duplicated and requested in batches
 * that stay under the Storefront complexity limit; products that do not exist are omitted.
 */
export const getCatalogProductsByIds = async (
  productIds: (number | string)[],
  { currencyCode = '' }: { currencyCode?: string } = {},
) => {
  const ids = uniq(productIds.map(Number)).filter((id) => Number.isInteger(id) && id > 0);

  if (ids.length === 0) return [];

  const responses = await runWithLimit(
    chunk(ids, PRODUCTS_PER_REQUEST),
    MAX_PARALLEL_REQUESTS,
    (batch) =>
      storefrontGQLRequest<ProductsByIdsResponse>({
        query: productsByIdsQuery,
        variables: {
          productIds: batch,
          productFirst: batch.length,
          ...(currencyCode ? { currencyCode } : {}),
        },
      }),
  );

  responses.forEach((response) => {
    if (response.errors?.length) {
      throw new Error(response.errors[0].message);
    }
  });

  return responses.flatMap((response) =>
    nodesOf(response.data?.site?.products).map((product) =>
      normalizeCatalogProduct(product, currencyCode),
    ),
  );
};

/** Products returned for a keyword search. */
const SEARCH_RESULTS_LIMIT = 20;

const searchProductIdsQuery = `
query SearchProductIds($searchTerm: String!, $first: Int!) {
  site {
    search {
      searchProducts(filters: { searchTerm: $searchTerm }) {
        products(first: $first) {
          edges { node { entityId } }
        }
      }
    }
  }
}`;

interface SearchProductIdsResponse {
  data?: {
    site?: {
      search?: {
        searchProducts?: { products?: Edges<{ entityId: number }> | null } | null;
      } | null;
    } | null;
  } | null;
  errors?: { message: string }[];
}

/**
 * Keyword search through the Storefront search engine. The search only returns ids, so the
 * products are then loaded with {@link getCatalogProductsByIds} and returned in relevance order.
 */
export const searchCatalogProducts = async (
  searchTerm: string,
  { currencyCode = '' }: { currencyCode?: string } = {},
) => {
  const response = await storefrontGQLRequest<SearchProductIdsResponse>({
    query: searchProductIdsQuery,
    variables: { searchTerm, first: SEARCH_RESULTS_LIMIT },
  });

  if (response.errors?.length) {
    throw new Error(response.errors[0].message);
  }

  const ids = nodesOf(response.data?.site?.search?.searchProducts?.products).map(
    (node) => node.entityId,
  );
  const products = await getCatalogProductsByIds(ids, { currencyCode });

  return ids.flatMap((id) => products.filter((product) => product.id === id));
};
