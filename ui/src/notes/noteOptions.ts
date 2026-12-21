import type { PostPrivacy } from '@/api/types';

// The composer's fixed choices (design.md, sections 6 and 9).

export const FEELINGS = ['happy', 'excited', 'loved', 'grateful', 'relaxed', 'thoughtful', 'tired', 'sad'] as const;

/** The six paper tints (tokens.css --tint-*), stored on the post as colors; ink passes 4.5:1 on each. */
export const TINTS = [
  { name: 'Sage', color: '#e4ecdf' },
  { name: 'Sky', color: '#e0e9f1' },
  { name: 'Sand', color: '#f1e6d0' },
  { name: 'Rose', color: '#f4e0e2' },
  { name: 'Lavender', color: '#e8e3f0' },
  { name: 'Mist', color: '#e7e7e2' }
] as const;

export const PRIVACY_CHOICES: { value: PostPrivacy; label: string; description: string }[] = [
  { value: 'Public', label: 'Public', description: 'Anyone on RefChat can see it.' },
  { value: 'Followers', label: 'Followers', description: 'Only people who follow you.' },
  { value: 'Private', label: 'Only me', description: 'Only you can see it.' }
];
