import { Icon } from './Icons.tsx';

interface ErrorBannerProps {
  message: string;
  onDismiss?: () => void;
}

export function ErrorBanner({ message, onDismiss }: ErrorBannerProps) {
  if (!message) return null;
  return (
    <div className="banner-error" role="alert">
      <span>{message}</span>
      {onDismiss && (
        <button
          type="button"
          className="banner-dismiss"
          aria-label="Dismiss error"
          onClick={onDismiss}
        >
          <Icon name="x" size={14} />
        </button>
      )}
    </div>
  );
}
