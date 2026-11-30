import { contentType as type, renderCard, size as dims } from '../lib/og/cards';

export const alt = 'MentionMoth: Know when AI recommends you. Mote the purple moth sits beside a chat bubble.';
export const size = dims;
export const contentType = type;

export default function Image() {
  return renderCard({ template: 'home' });
}
