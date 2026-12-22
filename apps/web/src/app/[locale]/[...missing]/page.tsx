import { notFound } from 'next/navigation';

/** Sends unknown addresses to the translated 404 page. */
export default function Missing() {
  notFound();
}
