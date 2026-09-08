export function registerServiceWorker() {
  const isProd = (import.meta as any).env?.PROD ?? false;
  if ('serviceWorker' in navigator && isProd) {
    window.addEventListener('load', () => {
      // Use relative path or baseUrl for GitHub Pages compatibility
      const baseUrl = (import.meta as any).env?.BASE_URL || './';
      const swUrl = `${baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'}sw.js`;

      navigator.serviceWorker
        .register(swUrl)
        .then((reg) => {
          console.log('ServiceWorker registered successfully with scope:', reg.scope);
          // Check for update on reload
          reg.update();
        })
        .catch((err) => {
          console.warn('ServiceWorker registration failed (will run in normal web mode):', err);
        });
    });
  }
}
