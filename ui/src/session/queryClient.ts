import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { isApiError } from '@/api/errors';

export const SESSION_KEY = ['session'] as const;

/**
 * The app's QueryClient. A 401 from any request means the session has ended: the session becomes empty,
 * and the signed-in routes send the user to sign in. Client errors are not retried; network and server
 * errors twice.
 */
export function createQueryClient(): QueryClient {
  const onError = (error: unknown) => {
    if (isApiError(error) && error.status === 401) {
      queryClient.setQueryData(SESSION_KEY, null);
    }
  };
  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => !(isApiError(error) && error.status >= 400 && error.status < 500) && failureCount < 2
      },
      mutations: { retry: false }
    }
  });
  return queryClient;
}
