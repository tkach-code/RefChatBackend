import { useId, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import styles from './TextField.module.css';

interface CommonProps {
  label: string;
  /** Shown under the label: format, limits. */
  hint?: string;
  /** Shown under the field, which is then marked invalid. */
  error?: string;
  /** Hides the label visually (it stays the field's accessible name). */
  hideLabel?: boolean;
}

type InputProps = CommonProps & { multiline?: false } & InputHTMLAttributes<HTMLInputElement>;
type TextareaProps = CommonProps & { multiline: true } & TextareaHTMLAttributes<HTMLTextAreaElement>;

/** A labelled input or textarea with its hint and inline error (design.md: persistent labels). */
export function TextField(props: InputProps | TextareaProps) {
  const id = useId();
  const { label, hint, error, hideLabel, className, ...rest } = props;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  const common = {
    id,
    className: [styles.input, className ?? ''].filter(Boolean).join(' '),
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy
  };
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={hideLabel ? 'visually-hidden' : styles.label}>
        {label}
      </label>
      {hint && (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      )}
      {rest.multiline ? (
        <textarea {...omitMultiline(rest as TextareaProps)} {...common} />
      ) : (
        <input {...omitMultiline(rest as InputProps)} {...common} />
      )}
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}

function omitMultiline<T extends { multiline?: boolean }>(props: T): Omit<T, 'multiline' | keyof CommonProps> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { multiline, label, hint, error, hideLabel, ...rest } = props as T & CommonProps;
  return rest as Omit<T, 'multiline' | keyof CommonProps>;
}
