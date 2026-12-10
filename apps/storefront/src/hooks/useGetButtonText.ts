import { useB3Lang } from '@/lib/lang';

const useGetButtonText = (
  translationVariable: string,
  storefrontText: string,
  defaultText: string,
  preferStorefrontText = false,
) => {
  const b3Lang = useB3Lang();

  // The backend returns the merchant text already translated for the request locale, so a
  // customised text has to win over the language pack, which is never equal to the default
  // text outside the default locale.
  if (preferStorefrontText && storefrontText && storefrontText !== defaultText) {
    return storefrontText;
  }

  const translatedText = b3Lang(translationVariable);
  if (translatedText === defaultText) {
    return storefrontText || defaultText;
  }

  return translatedText;
};

export { useGetButtonText };
