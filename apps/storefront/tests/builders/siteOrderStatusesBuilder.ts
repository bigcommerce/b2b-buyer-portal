import { faker } from '@faker-js/faker';

import type { SiteOrderStatus } from '@/shared/service/bc/graphql/orders';

export const buildSiteOrderStatusesResponse = (statuses: SiteOrderStatus[]) => ({
  data: { site: { settings: { orders: { statuses } } } },
});

export const buildSiteOrderStatusesErrorResponse = (code?: string) => ({
  data: { site: { settings: { orders: { statuses: null } } } },
  errors: [{ message: faker.lorem.sentence(), ...(code && { extensions: { code } }) }],
});
