import { QueryClient } from '@tanstack/react-query';

export const queryClientInstance = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: true,
      // api.js errors carry the HTTP status as statusCode: a server failure
      // is tried twice more, a refusal (4xx) never.
      retry: (count, /** @type {any} */ err) => (err?.statusCode ?? err?.status) >= 500 && count < 2,
      // No placeholder data by default: a query asked with new terms (another
      // period, another filter) shows that it is loading until its own answer
      // arrives, never the previous answer under the new label. A list that
      // pages may keep its rows on purpose, with its page number read from
      // those rows (lib/readers/ops.hooks).
    },
    mutations: { retry: 0 },
  },
});
export { queryClientInstance as queryClient };
