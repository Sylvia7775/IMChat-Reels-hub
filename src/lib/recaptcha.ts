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

let recaptchaScriptPromise: Promise<boolean> | null = null;

/**
 * Loads the Google reCAPTCHA Enterprise script lazily ONLY when explicitly
 * requested (e.g., inside the Sign up form), so the floating badge / invalid
 * domain error never renders across the rest of the app.
 */
export function loadRecaptchaEnterpriseScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.grecaptcha?.enterprise) return Promise.resolve(true);
  if (recaptchaScriptPromise) return recaptchaScriptPromise;

  recaptchaScriptPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-imchat-recaptcha="true"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.grecaptcha?.enterprise)), {
        once: true,
      });
      existing.addEventListener('error', () => resolve(false), { once: true });
      window.setTimeout(() => resolve(Boolean(window.grecaptcha?.enterprise)), 3000);
      return;
    }

    const script = document.createElement('script');
    script.src = `https://www.google.com/recaptcha/enterprise.js?render=${encodeURIComponent(
      RECAPTCHA_SITE_KEY
    )}`;
    script.async = true;
    script.defer = true;
    script.dataset.imchatRecaptcha = 'true';
    script.onload = () => resolve(Boolean(window.grecaptcha?.enterprise));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
    window.setTimeout(() => resolve(Boolean(window.grecaptcha?.enterprise)), 3500);
  });

  return recaptchaScriptPromise;
}

export async function executeRecaptcha(
  action: string,
  options?: { loadIfMissing?: boolean }
): Promise<string | null> {
  if (options?.loadIfMissing && !window.grecaptcha?.enterprise) {
    await loadRecaptchaEnterpriseScript();
  }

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
