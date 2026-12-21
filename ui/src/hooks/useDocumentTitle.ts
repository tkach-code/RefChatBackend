import { useEffect } from 'react';

/** Sets the tab title to "<title> · RefChat" (or "RefChat" alone) while the page is shown. */
export function useDocumentTitle(title?: string): void {
  useEffect(() => {
    document.title = title ? `${title} · RefChat` : 'RefChat';
  }, [title]);
}
