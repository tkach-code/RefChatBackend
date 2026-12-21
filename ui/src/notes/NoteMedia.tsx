import { useState } from 'react';
import type { Post } from '@/api/types';
import { Dialog } from '@/components/Dialog';
import { Icon } from '@/components/Icon';
import { mediaUrl } from '@/config';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import styles from './NoteMedia.module.css';

/** A post's image, GIF or video. The API stores no alt text, so images say whose they are (design.md 8). */
export function NoteMedia({ post }: { post: Post }) {
  const alt = `Photo shared by ${post.username}`;
  return (
    <>
      {post.imgId && <ViewableImage src={mediaUrl(post.imgId, post.imgVersion)} alt={alt} />}
      {post.gifUrl && <Gif src={post.gifUrl} alt={`GIF shared by ${post.username}`} />}
      {post.videoId && (
        <video className={styles.video} src={mediaUrl(post.videoId, post.videoVersion)} controls preload="metadata" playsInline>
          <a href={mediaUrl(post.videoId, post.videoVersion)}>Download the video</a>
        </video>
      )}
    </>
  );
}

/** An image in a reserved frame; pressing it opens the whole image in a viewer. */
function ViewableImage({ src, alt }: { src: string; alt: string }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className={styles.frame} role="img" aria-label={`${alt} (could not be loaded)`}>
        <span className={styles.missing}>The image could not be loaded.</span>
      </div>
    );
  }
  return (
    <>
      <button type="button" className={styles.frame} onClick={() => setOpen(true)} aria-label={`${alt}, open full size`}>
        <img className={styles.media} src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
      </button>
      <Dialog open={open} title={alt} onClose={() => setOpen(false)}>
        <img className={styles.viewerImage} src={src} alt={alt} />
      </Dialog>
    </>
  );
}

/** A GIF: with reduced motion it waits for Play instead of moving on its own. */
function Gif({ src, alt }: { src: string; alt: string }) {
  const reducedMotion = useReducedMotion();
  const [playing, setPlaying] = useState(false);
  if (reducedMotion && !playing) {
    return (
      <button type="button" className={styles.gifButton} onClick={() => setPlaying(true)}>
        <Icon name="play" size={18} /> Play GIF
      </button>
    );
  }
  return (
    <div className={styles.frame}>
      <img className={styles.media} src={src} alt={alt} loading="lazy" decoding="async" />
    </div>
  );
}
