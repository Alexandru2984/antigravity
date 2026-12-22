'use client';

import NextLink from 'next/link';
import { useState, type ComponentProps } from 'react';

/**
 * Next.js loads the page behind every link on the screen, and a page of results has
 * dozens. This waits until somebody reaches for one.
 */
export default function Link(props: ComponentProps<typeof NextLink>) {
  const [wanted, setWanted] = useState(false);
  const want = () => setWanted(true);
  return <NextLink {...props} prefetch={wanted ? null : false} onPointerEnter={want} onTouchStart={want} onFocus={want} />;
}
