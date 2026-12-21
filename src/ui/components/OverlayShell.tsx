import { useContext, type ReactNode } from 'react';
import { PanelSound, SoundButton } from '../SoundButton';

export function OverlayShell({
  title,
  eyebrow,
  children,
  onBack,
  wide = false,
  hideBack = false,
  className = '',
}: {
  title: string;
  eyebrow: string;
  children: ReactNode;
  onBack?: () => void;
  wide?: boolean;
  hideBack?: boolean;
  className?: string;
}) {
  const sound = useContext(PanelSound);
  const back = !hideBack && onBack;
  return (
    <main
      className={`ci-overlay ${wide ? 'wide' : ''} ${className}`}
      aria-labelledby={`ci-${title.replaceAll(' ', '-').toLowerCase()}`}
    >
      <section className={`ci-panel ${back ? 'has-back' : ''} ${back && sound ? 'has-sound' : ''}`}>
        {back && (
          <div className="ci-panel-corner">
            {sound && <SoundButton muted={sound.muted} onToggle={sound.onToggle} />}
            <button className="ci-back" onClick={onBack} aria-label="Back">
              ← Back
            </button>
          </div>
        )}
        <p className="ci-kicker">{eyebrow}</p>
        <h2 id={`ci-${title.replaceAll(' ', '-').toLowerCase()}`}>{title}</h2>
        {children}
      </section>
    </main>
  );
}
