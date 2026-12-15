import { faker } from '@faker-js/faker';
import { buildGlobalStateWith, waitFor } from 'tests/test-utils';
import { renderHookWithProviders } from 'tests/utils/hook-test-utils';

import setDayjsLocale from '@/utils/b3DateFormat/setDayjsLocale';

import { usePickerLocale } from './usePickerLocale';

const FLAG = 'LOCAL-3509.Translate_b2b_dates';
const STORE_URL = faker.internet.url({ appendSlash: false });

const buildGlobalState = () =>
  buildGlobalStateWith({
    featureFlags: { [FLAG]: true },
    locales: [
      { code: 'de', isDefault: true, fullPath: `${STORE_URL}/` },
      { code: 'en', isDefault: false, fullPath: `${STORE_URL}/en` },
      { code: 'fr', isDefault: false, fullPath: `${STORE_URL}/fr` },
    ],
  });

const setHref = (href: string) => {
  Object.defineProperty(window, 'location', { value: { href }, writable: true });
};

describe('usePickerLocale', () => {
  const originalLocation = window.location;

  beforeEach(() => {
    setDayjsLocale('de');
  });

  afterEach(() => {
    setDayjsLocale('en');
    Object.defineProperty(window, 'location', { value: originalLocation, writable: true });
  });

  it('returns English for an English buyer on a store whose default language is German', () => {
    setHref(`${STORE_URL}/en/invoice`);

    const { result: hook } = renderHookWithProviders(() => usePickerLocale(), {
      preloadedState: { global: buildGlobalState() },
    });

    expect(hook.result.current).toStrictEqual({
      isLocalized: false,
      adapterLocale: 'en',
      localeText: undefined,
    });
  });

  it('returns English instead of the store default while the buyer locale is loading', async () => {
    setHref(`${STORE_URL}/fr/invoice`);

    const { result: hook } = renderHookWithProviders(() => usePickerLocale(), {
      preloadedState: { global: buildGlobalState() },
    });

    expect(hook.result.current.adapterLocale).toBe('en');
    expect(hook.result.current.isLocalized).toBe(false);

    await waitFor(() => expect(hook.result.current.adapterLocale).toBe('fr'));
  });

  it('returns the store default language when the feature flag is off', () => {
    setHref(`${STORE_URL}/fr/invoice`);

    const { result: hook } = renderHookWithProviders(() => usePickerLocale(), {
      preloadedState: {
        global: buildGlobalStateWith({
          featureFlags: { [FLAG]: false },
          locales: buildGlobalState().locales,
        }),
      },
    });

    expect(hook.result.current).toStrictEqual({
      isLocalized: false,
      adapterLocale: 'de',
      localeText: undefined,
    });
  });

  it('returns the buyer language once its locale has loaded', async () => {
    setHref(`${STORE_URL}/fr/invoice`);

    const { result: hook } = renderHookWithProviders(() => usePickerLocale(), {
      preloadedState: { global: buildGlobalState() },
    });

    await waitFor(() => expect(hook.result.current.adapterLocale).toBe('fr'));

    expect(hook.result.current.isLocalized).toBe(true);
  });
});
