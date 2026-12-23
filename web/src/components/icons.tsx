// Small SF Symbols–style line icons (inline SVG, inherit currentColor).
import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Icon({ size = 22, children, ...rest }: IconProps & { children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      {children}
    </svg>
  );
}

export const PlusIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);

export const GearIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </Icon>
);

export const ChevronLeft = (p: IconProps) => (
  <Icon {...p}>
    <path d="M15 18l-6-6 6-6" />
  </Icon>
);

export const ChevronRight = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9 18l6-6-6-6" />
  </Icon>
);

export const ChevronUp = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 15l6-6 6 6" />
  </Icon>
);

export const ChevronDown = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 9l6 6 6-6" />
  </Icon>
);

export const PinIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21z" />
    <circle cx="12" cy="9.5" r="2.5" />
  </Icon>
);

export const CheckIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Icon>
);

export const CloudOffIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 3l18 18M8.5 7.4A6 6 0 0 1 17.7 10H18a4 4 0 0 1 2.6 7M17 18H7a5 5 0 0 1-1.5-9.8" />
  </Icon>
);

// Weather glyphs, tinted like iOS Weather: sun/moon in colour, clouds in the text colour, rain blue.
const SUN = '#ffb800';
const RAIN = '#32ade6';

function Sun({ cx = 12, cy = 12, r = 4.2 }) {
  const rays = Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    return `M${cx + c * (r + 2.4)} ${cy + s * (r + 2.4)}L${cx + c * (r + 4.4)} ${cy + s * (r + 4.4)}`;
  }).join('');
  return (
    <g stroke={SUN}>
      <circle cx={cx} cy={cy} r={r} fill={SUN} />
      <path d={rays} />
    </g>
  );
}

const Moon = ({ x = 0, y = 0 }) => <path d="M17.5 14.6A7 7 0 0 1 9.4 6.5a7 7 0 1 0 8.1 8.1z" transform={`translate(${x} ${y})`} fill={SUN} stroke={SUN} />;

/** Cloud outline, sitting low in the box so rain/snow can hang beneath when `raised`. */
const Cloud = ({ raised = false, fill = 'var(--material-thick)' }) => (
  <path d="M7 19h10.5a4 4 0 0 0 .4-8A6 6 0 0 0 6.4 12.3 3.4 3.4 0 0 0 7 19z" transform={raised ? 'translate(0 -4)' : undefined} fill={fill} />
);

export function WeatherIcon({ condition, isDay = true, size = 30 }: { condition: string; isDay?: boolean; size?: number }) {
  const body = (() => {
    switch (condition) {
      case 'clear':
        return isDay ? <Sun /> : <Moon />;
      case 'partly-cloudy':
        return (
          <>
            {isDay ? <Sun cx={9} cy={9} r={3.2} /> : <Moon x={-4} y={-4} />}
            <Cloud />
          </>
        );
      case 'fog':
        return <path d="M4 9h16M6 13h12M4 17h16" />;
      case 'drizzle':
      case 'rain':
        return (
          <>
            <Cloud raised />
            <path d={condition === 'rain' ? 'M8 18l-1 3M12 18l-1 3M16 18l-1 3' : 'M9 18l-.5 1.5M13 18l-.5 1.5M17 18l-.5 1.5'} stroke={RAIN} />
          </>
        );
      case 'snow':
        return (
          <>
            <Cloud raised />
            <path d="M8 19h.01M12 21h.01M16 19h.01" strokeWidth={3} />
          </>
        );
      case 'storm':
        return (
          <>
            <Cloud raised />
            <path d="M12.5 16l-2 3.5h3L11.5 23" stroke={SUN} />
          </>
        );
      default:
        return <Cloud />;
    }
  })();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {body}
    </svg>
  );
}
