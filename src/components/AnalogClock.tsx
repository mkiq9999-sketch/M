import { useEffect, useState } from 'react';
import { getBaghdadNow } from '../lib/baghdadTime';

interface AnalogClockProps {
  clockOffsetMs?: number;
}

export function AnalogClock({ clockOffsetMs = 0 }: AnalogClockProps) {
  const [time, setTime] = useState<Date>(() => new Date(Date.now() + clockOffsetMs));

  useEffect(() => {
    const timer = window.setInterval(() => {
      setTime(new Date(Date.now() + clockOffsetMs));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [clockOffsetMs]);

  const baghdad = getBaghdadNow(time);
  const hours = baghdad.hour % 12;
  const minutes = baghdad.minute;
  const seconds = baghdad.second;

  // Calculate degrees for hands
  const secondDeg = seconds * 6;
  const minuteDeg = minutes * 6 + seconds * 0.1;
  const hourDeg = hours * 30 + minutes * 0.5;

  return (
    <div className="mx-3 mt-3 flex flex-col items-center gap-2 rounded-xl border border-line bg-canvas p-3">
      <div className="relative flex h-24 w-24 items-center justify-center rounded-full border border-line bg-surface">
        {/* Clock center pin */}
        <div className="absolute z-20 h-1.5 w-1.5 rounded-full bg-accent" />

        {/* Hour markers (12 ticks) */}
        {Array.from({ length: 12 }).map((_, i) => {
          const angle = i * 30;
          const isQuarter = i % 3 === 0;
          return (
            <div
              key={i}
              className="absolute inset-0 flex items-start justify-center"
              style={{ transform: `rotate(${angle}deg)` }}
            >
              <div
                className={`${
                  isQuarter ? 'h-2 w-0.5 bg-rock' : 'h-1 w-0.5 bg-ink-muted/60'
                } mt-1 rounded-full`}
              />
            </div>
          );
        })}

        {/* Hour Hand */}
        <div
          className="absolute bottom-1/2 left-1/2 z-10 w-1 origin-bottom rounded-full bg-rock"
          style={{
            height: '22px',
            marginLeft: '-0.5px',
            transform: `rotate(${hourDeg}deg)`,
          }}
        />

        {/* Minute Hand */}
        <div
          className="absolute bottom-1/2 left-1/2 z-10 w-0.5 origin-bottom rounded-full bg-accent"
          style={{
            height: '30px',
            marginLeft: '-0.25px',
            transform: `rotate(${minuteDeg}deg)`,
          }}
        />

        {/* Second Hand */}
        <div
          className="absolute bottom-1/2 left-1/2 z-15 w-px origin-bottom rounded-full bg-danger-ink"
          style={{
            height: '34px',
            marginLeft: '-0.5px',
            transform: `rotate(${secondDeg}deg)`,
          }}
        />
      </div>

      <div className="text-center">
        <span className="block text-[11.5px] font-medium text-ink-muted">
          توقيت بغداد
        </span>
        <span
          dir="ltr"
          className="mt-0.5 block font-mono text-[12.5px] font-semibold text-rock tabular-nums"
        >
          {String(baghdad.hour).padStart(2, '0')}:
          {String(baghdad.minute).padStart(2, '0')}:
          {String(baghdad.second).padStart(2, '0')}
        </span>
      </div>
    </div>
  );
}
