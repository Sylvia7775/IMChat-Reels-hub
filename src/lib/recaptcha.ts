export const RECAPTCHA_SITE_KEY = '6Le2oksuAAAAAHW_RoEFnmNUVGj6xy0s2k65wZAG';

interface GrecaptchaEnterprise {
  ready: (cb: () => void) => void;
  execute: (siteKey: string, options: { action: string }) => Promise<string>;
}

declare global {
  interface Window {
    grecaptcha?: {
      enterprise?: GrecaptchaEnterprise;
    };
  }
}

export async function executeRecaptcha(action: string): Promise<string | null> {
  const enterprise = window.grecaptcha?.enterprise;
  if (!enterprise) {
    return null;
  }

  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(null), 2500);
    try {
      enterprise.ready(() => {
        enterprise
          .execute(RECAPTCHA_SITE_KEY, { action })
          .then((token) => {
            window.clearTimeout(timer);
            resolve(token || null);
          })
          .catch(() => {
            window.clearTimeout(timer);
            resolve(null);
          });
      });
    } catch {
      window.clearTimeout(timer);
      resolve(null);
    }
  });
}
