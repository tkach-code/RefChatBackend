import type { ReactNode } from 'react';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import styles from './PageHeader.module.css';

interface PageHeaderProps {
  title: string;
  /** A small monospace label above the title, such as "Today / 20 Dec". */
  label?: string;
  description?: ReactNode;
}

/** The page's h1 (one per page) and the tab title. */
export function PageHeader({ title, label, description }: PageHeaderProps) {
  useDocumentTitle(title);
  return (
    <header className={styles.header}>
      {label && <p className={styles.label}>{label}</p>}
      <h1>{title}</h1>
      {description && <p className={styles.description}>{description}</p>}
    </header>
  );
}
