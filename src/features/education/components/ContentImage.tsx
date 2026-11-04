import React, { useState } from 'react';
import { ImageOff } from 'lucide-react';

interface ContentImageProps {
  image: { url: string; alt_text: string } | null;
  caption: string | null;
}

const ContentImage: React.FC<ContentImageProps> = ({ image, caption }) => {
  const [failed, setFailed] = useState(false);

  if (!image) return null;

  return (
    <figure className="rounded-xl overflow-hidden border border-[var(--border-default)] bg-[var(--surface-subtle)]">
      {failed ? (
        <div className="flex flex-col items-center justify-center gap-2 py-12 text-[var(--text-tertiary)]">
          <ImageOff className="h-8 w-8" aria-hidden="true" />
          <p className="text-xs">{image.alt_text}</p>
        </div>
      ) : (
        <img
          src={image.url}
          alt={image.alt_text}
          className="w-full h-auto object-cover"
          onError={() => setFailed(true)}
          loading="lazy"
        />
      )}
      {caption && (
        <figcaption className="px-4 py-2 text-xs text-[var(--text-secondary)] italic border-t border-[var(--border-default)]">
          {caption}
        </figcaption>
      )}
    </figure>
  );
};

export default ContentImage;

