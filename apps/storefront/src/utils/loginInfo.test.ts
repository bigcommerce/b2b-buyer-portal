import { graphql, HttpResponse, startMockServer } from 'tests/test-utils';

import * as b2bService from '@/shared/service/b2b';
import * as bcService from '@/shared/service/bc';
import { store } from '@/store';
import { setB2BToken, setBcGraphQLToken, setPermissionModules } from '@/store/slices/company';
import { CompanyStatus, CustomerRole, UserTypes } from '@/types';
import { snackbar } from '@/utils/b3Tip';
import * as basicConfig from '@/utils/basicConfig';
import { CompanyError } from '@/utils/companyUtils';

import b2bLogger from './b3Logger';
import { ensureBcGraphqlToken, getCurrentCustomerInfo } from './loginInfo';

const { server } = startMockServer();

const BC_AUTH_FLAG = 'PROJECT-7920.use_bc_login_and_authorisation';
// keeps the account-hierarchy branch (and its extra requests) out of the path under test
const COMBINED_QUERY_FLAG = 'B2B-3817.disable_masquerading_cleanup_on_login';
const OPTIMISE_FETCHES_FLAG = 'B2B-5408.optimise_bc_login_fetches';

const QUERY_PERMISSIONS = [{ code: 'get_orders', permissionLevel: 2 }];
const BC_PERMISSIONS = [
  { code: 'get_invoices', permissionLevel: 2 },
  { code: 'create_quote', permissionLevel: 1 },
];

const mockState = (featureFlags: Record<string, boolean>, currentCustomerJWT = 'bc-jwt') =>
  vi.spyOn(store, 'getState').mockReturnValue({
    company: { tokens: { B2BToken: 'b2b-token', currentCustomerJWT } },
    global: { featureFlags },
  } as unknown as ReturnType<typeof store.getState>);

const permissionsWereDispatched = () =>
  vi
    .mocked(store.dispatch)
    .mock.calls.some(
      ([action]) => (action as { type?: string }).type === setPermissionModules([]).type,
    );

const stubServices = () => {
  vi.spyOn(bcService, 'getCustomerInfo').mockResolvedValue({
    data: {
      customer: {
        entityId: '123',
        phone: '555-0100',
        firstName: 'First name',
        lastName: 'Last name',
        email: 'first.last@example.com',
        customerGroupId: 0,
      },
    },
  } as never);

  vi.spyOn(b2bService, 'getB2BCompanyUserInfo').mockResolvedValue({
    customerInfo: {
      userType: UserTypes.MULTIPLE_B2C,
      userInfo: { role: CustomerRole.SENIOR_BUYER, id: 456, companyRoleName: 'Senior Buyer' },
    },
  } as never);

  vi.spyOn(b2bService, 'getUserCompany').mockResolvedValue({
    userCompany: { id: '79', companyName: 'Acme', companyStatus: CompanyStatus.APPROVED },
  } as never);

  vi.spyOn(b2bService, 'b2bAuthorization').mockResolvedValue({
    authorization: { result: { permissions: BC_PERMISSIONS } },
  } as never);
};

describe('getCurrentCustomerInfo permissions source', () => {
  beforeEach(() => {
    vi.spyOn(store, 'dispatch').mockImplementation(() => undefined as never);
    vi.spyOn(b2bLogger, 'error').mockImplementation(() => undefined);
    stubServices();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sources permissions from the customer-info query on Catalyst when the BC login flag is on', async () => {
    vi.spyOn(basicConfig, 'isBigCommercePlatform').mockReturnValue(false);

    mockState({ [BC_AUTH_FLAG]: true, [COMBINED_QUERY_FLAG]: true });

    vi.spyOn(b2bService, 'getB2BCompanyUserInfo').mockResolvedValue({
      customerInfo: {
        userType: UserTypes.MULTIPLE_B2C,
        userInfo: { role: CustomerRole.SENIOR_BUYER, id: 456, companyRoleName: 'Senior Buyer' },
        permissions: QUERY_PERMISSIONS,
      },
    } as never);

    await getCurrentCustomerInfo();

    expect(b2bService.getB2BCompanyUserInfo).toHaveBeenCalledWith(true);
    expect(b2bService.b2bAuthorization).not.toHaveBeenCalled();
    expect(store.dispatch).toHaveBeenCalledWith(setPermissionModules(QUERY_PERMISSIONS));
  });

  it('sources permissions from b2bAuthorization when the BC login flag is on', async () => {
    mockState({ [BC_AUTH_FLAG]: true, [COMBINED_QUERY_FLAG]: true });

    const result = await getCurrentCustomerInfo();

    // the customer-info query is asked to skip the permissions selection
    expect(b2bService.getB2BCompanyUserInfo).toHaveBeenCalledWith(true);
    expect(b2bService.b2bAuthorization).toHaveBeenCalledWith(
      expect.objectContaining({ bcToken: 'bc-jwt' }),
    );
    expect(store.dispatch).toHaveBeenCalledWith(setPermissionModules(BC_PERMISSIONS));
    expect(result).toEqual({
      role: CustomerRole.SENIOR_BUYER,
      userType: UserTypes.MULTIPLE_B2C,
      companyRoleName: 'Senior Buyer',
    });
  });

  it('sources permissions from the customer-info query when the BC login flag is off', async () => {
    mockState({ [COMBINED_QUERY_FLAG]: true });

    vi.spyOn(b2bService, 'getB2BCompanyUserInfo').mockResolvedValue({
      customerInfo: {
        userType: UserTypes.MULTIPLE_B2C,
        userInfo: { role: CustomerRole.SENIOR_BUYER, id: 456, companyRoleName: 'Senior Buyer' },
        permissions: QUERY_PERMISSIONS,
      },
    } as never);

    await getCurrentCustomerInfo();

    expect(b2bService.getB2BCompanyUserInfo).toHaveBeenCalledWith(false);
    expect(b2bService.b2bAuthorization).not.toHaveBeenCalled();
    expect(store.dispatch).toHaveBeenCalledWith(setPermissionModules(QUERY_PERMISSIONS));
  });

  it('dispatches an empty permission set when b2bAuthorization fails', async () => {
    mockState({ [BC_AUTH_FLAG]: true, [COMBINED_QUERY_FLAG]: true });
    vi.spyOn(b2bService, 'b2bAuthorization').mockRejectedValue(new Error('network'));

    await getCurrentCustomerInfo();

    expect(store.dispatch).toHaveBeenCalledWith(setPermissionModules([]));
  });

  it('preserves already-loaded permissions when no customer JWT is available', async () => {
    mockState({ [BC_AUTH_FLAG]: true, [COMBINED_QUERY_FLAG]: true }, '');
    vi.spyOn(bcService, 'getCurrentCustomerJWT').mockResolvedValue('');

    await getCurrentCustomerInfo();

    expect(b2bService.b2bAuthorization).not.toHaveBeenCalled();
    expect(permissionsWereDispatched()).toBe(false);
  });

  it('dispatches an empty permission set when b2bAuthorization returns one', async () => {
    mockState({ [BC_AUTH_FLAG]: true, [COMBINED_QUERY_FLAG]: true });
    vi.spyOn(b2bService, 'b2bAuthorization').mockResolvedValue({
      authorization: { result: { permissions: [] } },
    } as never);

    await getCurrentCustomerInfo();

    expect(store.dispatch).toHaveBeenCalledWith(setPermissionModules([]));
  });

  it('returns undefined and clears the stale token when the BC session has no customer', async () => {
    // given a stale B2BToken in the store (from mockState) and a null BC customer
    mockState({ [BC_AUTH_FLAG]: true, [COMBINED_QUERY_FLAG]: true });
    vi.spyOn(bcService, 'getCustomerInfo').mockResolvedValue({
      data: { customer: null },
    } as never);

    // when
    const result = await getCurrentCustomerInfo();

    // then
    expect(result).toBeUndefined();
    expect(store.dispatch).toHaveBeenCalledWith(setB2BToken(''));
  });
});

describe('getCurrentCustomerInfo on a fresh login', () => {
  const TOKEN_PERMISSIONS = [{ code: 'login_perm', permissionLevel: 2 }];

  const mockFreshLoginState = (featureFlags: Record<string, boolean>) =>
    vi.spyOn(store, 'getState').mockReturnValue({
      company: { tokens: { B2BToken: '', currentCustomerJWT: 'old-jwt' } },
      global: { featureFlags },
    } as unknown as ReturnType<typeof store.getState>);

  beforeEach(() => {
    vi.spyOn(store, 'dispatch').mockImplementation(() => undefined as never);
    vi.spyOn(b2bLogger, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(basicConfig, 'isBigCommercePlatform').mockReturnValue(true);
    stubServices();
    vi.spyOn(bcService, 'getCurrentCustomerJWT').mockResolvedValue('new-jwt');
    vi.spyOn(b2bService, 'getB2BToken').mockResolvedValue({
      authorization: { result: { token: 'fresh-b2b-token', permissions: TOKEN_PERMISSIONS } },
    } as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sources permissions from the token exchange and skips b2bAuthorization when the optimisation flag is on', async () => {
    // given
    mockFreshLoginState({
      [BC_AUTH_FLAG]: true,
      [COMBINED_QUERY_FLAG]: true,
      [OPTIMISE_FETCHES_FLAG]: true,
    });

    // when
    await getCurrentCustomerInfo();

    // then
    expect(b2bService.getB2BToken).toHaveBeenCalledWith('new-jwt', expect.anything(), false, true);
    expect(b2bService.b2bAuthorization).not.toHaveBeenCalled();
    expect(store.dispatch).toHaveBeenCalledWith(setPermissionModules(TOKEN_PERMISSIONS));
  });

  it('keeps the b2bAuthorization fetch and omits token permissions when the optimisation flag is off', async () => {
    // given
    mockFreshLoginState({ [BC_AUTH_FLAG]: true, [COMBINED_QUERY_FLAG]: true });

    // when
    await getCurrentCustomerInfo();

    // then
    expect(b2bService.getB2BToken).toHaveBeenCalledWith('new-jwt', expect.anything(), false, false);
    expect(b2bService.b2bAuthorization).toHaveBeenCalled();
    expect(store.dispatch).toHaveBeenCalledWith(setPermissionModules(BC_PERMISSIONS));
  });

  it('fetches customer info only after the token exchange so the request is authenticated', async () => {
    // given a fresh login with the optimisation flag on
    mockFreshLoginState({
      [BC_AUTH_FLAG]: true,
      [COMBINED_QUERY_FLAG]: true,
      [OPTIMISE_FETCHES_FLAG]: true,
    });
    const callOrder: string[] = [];
    vi.mocked(b2bService.getB2BToken).mockImplementation(async () => {
      callOrder.push('getB2BToken');
      return {
        authorization: { result: { token: 'fresh-b2b-token', permissions: TOKEN_PERMISSIONS } },
      } as never;
    });
    vi.mocked(bcService.getCustomerInfo).mockImplementation(async () => {
      callOrder.push('getCustomerInfo');
      return {
        data: {
          customer: {
            entityId: '123',
            phone: '555-0100',
            firstName: 'First name',
            lastName: 'Last name',
            email: 'first.last@example.com',
            customerGroupId: 0,
          },
        },
      } as never;
    });

    // when
    await getCurrentCustomerInfo();

    // then getCustomerInfo needs the B2B token, so it must run after the token exchange
    expect(callOrder.indexOf('getCustomerInfo')).toBeGreaterThan(callOrder.indexOf('getB2BToken'));
  });
});

describe('getCurrentCustomerInfo company error during token exchange', () => {
  const b2bGraphql = graphql.link('https://api-b2b.bigcommerce.com/graphql');
  const pendingApprovalMessage =
    'Your business account is pending approval. Products, pricing, and ordering will be enabled after account approval.';

  beforeEach(() => {
    vi.spyOn(store, 'dispatch').mockImplementation(() => undefined as never);
    vi.spyOn(b2bLogger, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(snackbar, 'error');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not show a snackbar when getB2BToken returns a company error during init', async () => {
    vi.spyOn(store, 'getState').mockReturnValue({
      company: { tokens: { B2BToken: '', currentCustomerJWT: '' } },
      global: { featureFlags: { [BC_AUTH_FLAG]: true } },
    } as unknown as ReturnType<typeof store.getState>);

    vi.spyOn(bcService, 'getCurrentCustomerJWT').mockResolvedValue('new-jwt');
    server.use(
      b2bGraphql.operation(() =>
        HttpResponse.json({ errors: [{ message: pendingApprovalMessage }] }),
      ),
    );

    await expect(getCurrentCustomerInfo()).rejects.toBeInstanceOf(CompanyError);

    expect(snackbar.error).not.toHaveBeenCalled();
  });
});

describe('ensureBcGraphqlToken', () => {
  const b2bGraphql = graphql.link('https://api-b2b.bigcommerce.com/graphql');

  beforeEach(() => {
    vi.spyOn(store, 'dispatch').mockImplementation(() => undefined as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('coalesces concurrent storefront token requests into one network call', async () => {
    vi.spyOn(store, 'getState').mockReturnValue({
      company: { tokens: { B2BToken: '', bcGraphqlToken: '' } },
      global: { locales: [], featureFlags: {} },
    } as unknown as ReturnType<typeof store.getState>);

    let requestCount = 0;
    server.use(
      b2bGraphql.mutation('storeFrontToken', () => {
        requestCount += 1;
        return HttpResponse.json({ data: { storeFrontToken: { token: 'fresh-token' } } });
      }),
    );

    await Promise.all([ensureBcGraphqlToken(), ensureBcGraphqlToken()]);

    expect(requestCount).toBe(1);
    expect(store.dispatch).toHaveBeenCalledWith(setBcGraphQLToken('fresh-token'));
  });

  describe('storefront token name', () => {
    const NAME_FLAG = 'B2B-6357.name_storefront_api_tokens';

    const requestTokenWithFlag = async (enabled: boolean) => {
      vi.spyOn(store, 'getState').mockReturnValue({
        company: { tokens: { B2BToken: '', bcGraphqlToken: '' } },
        global: { locales: [], featureFlags: { [NAME_FLAG]: enabled } },
      } as unknown as ReturnType<typeof store.getState>);

      let tokenData: Record<string, unknown> = {};
      server.use(
        b2bGraphql.mutation('storeFrontToken', ({ variables }) => {
          tokenData = variables.storeFrontTokenData;
          return HttpResponse.json({ data: { storeFrontToken: { token: 'named-token' } } });
        }),
      );

      await ensureBcGraphqlToken();

      return tokenData;
    };

    it('sends the buyer portal name key when the flag is on', async () => {
      const tokenData = await requestTokenWithFlag(true);

      expect(tokenData.name).toBe('B2B_BUYER_PORTAL');
    });

    it('does not send a name when the flag is off', async () => {
      const tokenData = await requestTokenWithFlag(false);

      expect(tokenData).not.toHaveProperty('name');
    });

    describe('when the backend does not accept the name', () => {
      const unknownFieldMessage =
        "Field 'name' is not defined by type 'CustomerStoreFrontTokenInputType'.";

      let requests: Record<string, unknown>[];

      const mockNameFlag = (enabled: boolean) =>
        vi.spyOn(store, 'getState').mockReturnValue({
          company: { tokens: { B2BToken: '', bcGraphqlToken: '' } },
          global: { locales: [], featureFlags: { [NAME_FLAG]: enabled } },
        } as unknown as ReturnType<typeof store.getState>);

      beforeEach(() => {
        requests = [];
        vi.spyOn(snackbar, 'error').mockImplementation(() => undefined);
        vi.spyOn(b2bLogger, 'error').mockImplementation(() => undefined);
      });

      it('retries once without the name and shows no error', async () => {
        // given
        mockNameFlag(true);
        server.use(
          b2bGraphql.mutation('storeFrontToken', ({ variables }) => {
            requests.push(variables.storeFrontTokenData);

            return 'name' in variables.storeFrontTokenData
              ? HttpResponse.json({ errors: [{ message: unknownFieldMessage }] })
              : HttpResponse.json({ data: { storeFrontToken: { token: 'unnamed-token' } } });
          }),
        );

        // when
        await ensureBcGraphqlToken();

        // then
        expect(requests).toHaveLength(2);
        expect(requests[0].name).toBe('B2B_BUYER_PORTAL');
        expect(requests[1]).not.toHaveProperty('name');
        expect(store.dispatch).toHaveBeenCalledWith(setBcGraphQLToken('unnamed-token'));
        expect(snackbar.error).not.toHaveBeenCalled();
      });

      it('shows the error of the retry when the token cannot be minted without the name either', async () => {
        // given
        mockNameFlag(true);
        server.use(
          b2bGraphql.mutation('storeFrontToken', ({ variables }) => {
            requests.push(variables.storeFrontTokenData);

            return HttpResponse.json({ errors: [{ message: 'Token service unavailable' }] });
          }),
        );

        // when
        await expect(ensureBcGraphqlToken()).rejects.toThrow('Token service unavailable');

        // then
        expect(requests).toHaveLength(2);
        expect(snackbar.error).toHaveBeenCalledTimes(1);
        expect(snackbar.error).toHaveBeenCalledWith('Token service unavailable');
      });

      it('does not retry when no name was sent', async () => {
        // given
        mockNameFlag(false);
        server.use(
          b2bGraphql.mutation('storeFrontToken', ({ variables }) => {
            requests.push(variables.storeFrontTokenData);

            return HttpResponse.json({ errors: [{ message: 'Token service unavailable' }] });
          }),
        );

        // when
        await expect(ensureBcGraphqlToken()).rejects.toThrow('Token service unavailable');

        // then
        expect(requests).toHaveLength(1);
      });
    });
  });

  it('resets the in-flight state after a failed fetch, allowing a retry', async () => {
    vi.spyOn(store, 'getState').mockReturnValue({
      company: { tokens: { B2BToken: '', bcGraphqlToken: '' } },
      global: { locales: [], featureFlags: {} },
    } as unknown as ReturnType<typeof store.getState>);

    let callCount = 0;
    server.use(
      b2bGraphql.mutation('storeFrontToken', () => {
        callCount += 1;
        return callCount === 1
          ? HttpResponse.error()
          : HttpResponse.json({ data: { storeFrontToken: { token: 'retry-token' } } });
      }),
    );

    await expect(ensureBcGraphqlToken()).rejects.toThrow();
    await ensureBcGraphqlToken();

    expect(store.dispatch).toHaveBeenCalledWith(setBcGraphQLToken('retry-token'));
  });
});
