import React, { useState } from 'react';
import { resolveEffectiveRecipe, type ServiceInstance } from '@onechat/shared';

interface ServiceIconProps {
  service: ServiceInstance;
  /** Tailwind size/radius classes, e.g. `h-8 w-8 rounded-lg text-[11px]`. */
  className?: string;
  /** Extra overlay nodes (badges, status dots) rendered inside the icon box. */
  children?: React.ReactNode;
  /** Optional test id for the wrapper. */
  testId?: string;
}

/**
 * App icon for a service instance: the real favicon captured from the page when available,
 * otherwise the recipe's colored short-code tile. A per-account accent color (if set) is shown
 * as a ring so several accounts of the same app are easy to tell apart.
 */
export function ServiceIcon({
  service,
  className = 'h-8 w-8 rounded-lg text-[11px]',
  children,
  testId,
}: ServiceIconProps): React.ReactElement {
  const recipe = resolveEffectiveRecipe(service);
  const [imageFailed, setImageFailed] = useState(false);
  const showImage = Boolean(service.iconDataUrl) && !imageFailed;
  const accent = service.accentColor ?? recipe.accentColor;

  return (
    <span
      data-testid={testId}
      data-icon-kind={showImage ? 'favicon' : 'initials'}
      style={{
        backgroundColor: showImage ? undefined : accent,
        boxShadow: service.accentColor ? `0 0 0 2px ${service.accentColor}` : undefined,
      }}
      className={`relative flex shrink-0 items-center justify-center font-bold text-white shadow-sm
        ${showImage ? 'bg-white ring-1 ring-slate-200 dark:bg-slate-100 dark:ring-slate-700' : ''}
        ${className}`}
    >
      {showImage ? (
        <img
          src={service.iconDataUrl}
          alt=""
          aria-hidden="true"
          draggable={false}
          onError={() => setImageFailed(true)}
          className="h-[70%] w-[70%] object-contain"
        />
      ) : (
        <span>{recipe.shortCode}</span>
      )}
      {children}
    </span>
  );
}
