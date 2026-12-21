import { useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router/dom';
import { RealtimeProvider } from '@/realtime/RealtimeProvider';
import { createRouter } from '@/routes';
import { createQueryClient } from '@/session/queryClient';
import { SessionProvider } from '@/session/SessionProvider';

/** Providers around the router: server state, the session, the live connection. */
export function App() {
  const [queryClient] = useState(createQueryClient);
  const [router] = useState(createRouter);
  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <RealtimeProvider>
          <RouterProvider router={router} />
        </RealtimeProvider>
      </SessionProvider>
    </QueryClientProvider>
  );
}
