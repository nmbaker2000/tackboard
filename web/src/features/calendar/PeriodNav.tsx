import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from '../../components/icons.tsx';

export function PeriodNav({
  title,
  subtitle,
  onPrev,
  onNext,
  onToday,
  todayLabel,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  onPrev: () => void;
  onNext: () => void;
  onToday?: () => void;
  todayLabel: string;
}) {
  return (
    <div className="period-nav">
      <h1 className="large-title">
        {title}
        {subtitle && <span className="title-light"> {subtitle}</span>}
      </h1>
      <div className="period-controls">
        {onToday && (
          <button className="text-button" onClick={onToday}>
            {todayLabel}
          </button>
        )}
        <div className="stepper">
          <button onClick={onPrev} aria-label="Previous">
            <ChevronLeft />
          </button>
          <span className="stepper-divider" />
          <button onClick={onNext} aria-label="Next">
            <ChevronRight />
          </button>
        </div>
      </div>
    </div>
  );
}
