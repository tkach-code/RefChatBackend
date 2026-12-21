import { useState } from 'react';
import { textColorOn } from './avatarColors';
import styles from './Avatar.module.css';

interface AvatarProps {
  username: string;
  avatarColor?: string;
  profilePicture?: string;
  size?: number;
  /** Decorative by default: the username is shown next to it. Set when the avatar stands alone. */
  label?: string;
}

/** The user's picture, or their initial on their avatar color when there is none or it fails to load. */
export function Avatar({ username, avatarColor, profilePicture, size = 40, label }: AvatarProps) {
  const [failed, setFailed] = useState<string | null>(null);
  const showImage = !!profilePicture && failed !== profilePicture;
  const background = avatarColor || '#8a8478';
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true };
  return (
    <span
      className={styles.avatar}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.45), background, color: textColorOn(background) }}
      {...a11y}
    >
      {showImage ? (
        <img className={styles.image} src={profilePicture} alt="" width={size} height={size} onError={() => setFailed(profilePicture)} />
      ) : (
        (username.trim()[0] ?? '?').toUpperCase()
      )}
    </span>
  );
}
