import type { OrderProductItem } from '@/types';

// A picklist child is a $0 bundled line under a kit that already carries it as an option.
export const omitBundledChildren = (products: OrderProductItem[]) => {
  const lineIds = new Set(products.map((product) => product.id));

  return products.filter(
    (product) => !(product.is_bundled_product && lineIds.has(product.parent_order_product_id)),
  );
};

const getOptionsKey = (product: OrderProductItem) =>
  JSON.stringify(
    (product.product_options || [])
      .map((option) => [option.product_option_id, option.value])
      .sort(),
  );

// Lines of one variant with different option choices (e.g. a kit's picklist) must stay separate rows.
export const getLineKey = (product: OrderProductItem) =>
  `${Number(product.variant_id)}:${getOptionsKey(product)}`;
