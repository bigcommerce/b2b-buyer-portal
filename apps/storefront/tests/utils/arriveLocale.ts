import { act } from '@testing-library/react';

import type { AppStore } from '@/store';
import { type Locale, setLocales } from '@/store/slices/global';

export const arriveLocale = (store: AppStore, locale: Pick<Locale, 'code' | 'isDefault'>) => {
  act(() => {
    store.dispatch(setLocales([{ ...locale, fullPath: `${window.location.origin}/` }]));
  });
};
