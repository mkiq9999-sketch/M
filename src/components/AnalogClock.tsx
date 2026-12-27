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
    <div className="mx-4 my-3 flex flex-col items-center gap-2 rounded-2xl border border-line bg-canvas p-3.5 shadow-xs">
      <div className="relative h-28 w-28 rounded-full border-2 border-accent/40 bg-surface shadow-inner flex items-center justify-center">
        {/* Clock center pin */}
        <div className="absolute z-20 h-2 w-2 rounded-full bg-accent" />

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
                  isQuarter ? 'h-2.5 w-1 bg-rock' : 'h-1.5 w-0.5 bg-ink-muted/70'
                } rounded-full mt-1`}
              />
            </div>
          );
        })}

        {/* Hour Hand */}
        <div
          className="absolute bottom-1/2 left-1/2 z-10 w-1.5 origin-bottom rounded-full bg-rock transition-transform duration-75"
          style={{
            height: '28px',
            marginLeft: '-0.75px',
            transform: `rotate(${hourDeg}deg)`,
          }}
        />

        {/* Minute Hand */}
        <div
          className="absolute bottom-1/2 left-1/2 z-10 w-1 origin-bottom rounded-full bg-accent transition-transform duration-75"
          style={{
            height: '36px',
            marginLeft: '-0.5px',
            transform: `rotate(${minuteDeg}deg)`,
          }}
        />

        {/* Second Hand */}
        <div
          className="absolute bottom-1/2 left-1/2 z-15 w-0.5 origin-bottom rounded-full bg-danger-ink transition-transform duration-75"
          style={{
            height: '40px',
            marginLeft: '-0.25px',
            transform: `rotate(${secondDeg}deg)`,
          }}
        />
      </div>

      <div className="text-center">
        <span className="block text-[12.5px] font-bold text-rock">
          توقيت بغداد المحلي
        </span>
        <span
          dir="ltr"
          className="mt-0.5 block font-mono text-[13.5px] font-extrabold text-accent"
        >
          {String(baghdad.hour).padStart(2, '0')}:
          {String(baghdad.minute).padStart(2, '0')}:
          {String(baghdad.second).padStart(2, '0')}
        </span>
      </div>
    </div>
  );
}
