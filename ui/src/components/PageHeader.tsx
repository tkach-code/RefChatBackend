import type { ReactNode } from 'react';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import styles from './PageHeader.module.css';

interface PageHeaderProps {
  title: string;
  /** A small monospace label above the title, such as "Today / 20 Dec". */
  label?: string;
  description?: ReactNode;
  /** The tab title, when not the title; null leaves it to a nested page. */
  tabTitle?: string | null;
}

/** The page's h1 (one per page) and the tab title. */
export function PageHeader({ title, label, description, tabTitle }: PageHeaderProps) {
  useDocumentTitle(tabTitle === null ? null : (tabTitle ?? title));
  return (
    <header className={styles.header}>
      {label && <p className={styles.label}>{label}</p>}
      <h1>{title}</h1>
      {description && <p className={styles.description}>{description}</p>}
    </header>
  );
}
