import { renderHook } from '@testing-library/react';

import { useGetButtonText } from './useGetButtonText';

const languagePack: Record<string, string> = {};

vi.mock('@/lib/lang', () => ({
  useB3Lang: () => (key: string) => languagePack[key],
}));

const KEY = 'global.customStyles.addQuoteBtn';
const DEFAULT_TEXT = 'Add to quote';

describe('useGetButtonText', () => {
  it.each([
    {
      name: 'the translated merchant text wins over the language pack',
      packText: 'Ajouter au devis',
      storefrontText: 'Demander un devis',
      preferStorefrontText: true,
      expected: 'Demander un devis',
    },
    {
      name: 'the language pack translates a text the merchant left at the default',
      packText: 'Ajouter au devis',
      storefrontText: DEFAULT_TEXT,
      preferStorefrontText: true,
      expected: 'Ajouter au devis',
    },
    {
      name: 'the language pack translates a default that differs in letter case only',
      packText: 'Ajouter au devis',
      storefrontText: 'ADD TO QUOTE',
      preferStorefrontText: true,
      expected: 'Ajouter au devis',
    },
    {
      name: 'the language pack translates an empty merchant text',
      packText: 'Ajouter au devis',
      storefrontText: '',
      preferStorefrontText: true,
      expected: 'Ajouter au devis',
    },
    {
      name: 'the language pack still wins for buttons that do not opt in',
      packText: 'Ajouter au devis',
      storefrontText: 'Demander un devis',
      preferStorefrontText: false,
      expected: 'Ajouter au devis',
    },
    {
      name: 'the merchant text is used when the language pack holds the default',
      packText: DEFAULT_TEXT,
      storefrontText: 'Request a quote',
      preferStorefrontText: false,
      expected: 'Request a quote',
    },
  ])('$name', ({ packText, storefrontText, preferStorefrontText, expected }) => {
    languagePack[KEY] = packText;

    const { result } = renderHook(() =>
      useGetButtonText(KEY, storefrontText, DEFAULT_TEXT, preferStorefrontText),
    );

    expect(result.current).toBe(expected);
  });
});
