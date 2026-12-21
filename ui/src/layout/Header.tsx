import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { AccountMenu } from './AccountMenu';
import { ConnectionStatus } from './ConnectionStatus';
import styles from './Header.module.css';

export function Header() {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');

  const onSearch = (event: FormEvent) => {
    event.preventDefault();
    const q = query.trim();
    navigate(q ? `/search?q=${encodeURIComponent(q)}` : '/search');
  };

  return (
    <header className={styles.header}>
      <div className={styles.bar}>
        <Link to="/" className={styles.wordmark} aria-label="RefChat, home">
          RefChat
        </Link>
        <form role="search" className={styles.search} onSubmit={onSearch}>
          <label htmlFor="header-search" className="visually-hidden">
            Search people
          </label>
          <input
            id="header-search"
            className={styles.searchInput}
            type="search"
            placeholder="Search people"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </form>
        <div className={styles.account}>
          <AccountMenu />
        </div>
      </div>
      <ConnectionStatus />
    </header>
  );
}
