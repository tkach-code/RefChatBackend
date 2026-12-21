import { useEffect } from 'react';

/** Sets the tab title to "<title> · RefChat" (or "RefChat" alone) while the page is shown; null leaves it. */
export function useDocumentTitle(title?: string | null): void {
  useEffect(() => {
    if (title !== null) {
      document.title = title ? `${title} · RefChat` : 'RefChat';
    }
  }, [title]);
}
