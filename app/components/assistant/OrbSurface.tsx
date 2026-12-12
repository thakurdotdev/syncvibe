import { memo } from 'react';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Path, Stop } from 'react-native-svg';
import { voiceGlow } from '@/theme/color';
import { useTheme } from '@/context/ThemeContext';

// Project the demo's Fibonacci sphere once. Three paths give the dots depth
// without allocating a view per point or rebuilding the sphere on each frame.
function projectSphere() {
  const paths = ['', '', ''];
  const angle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < 2000; i++) {
    const y = 1 - (i + 0.5) / 1000;
    const r = Math.sqrt(1 - y * y);
    const z = Math.sin(i * angle) * r;
    if (z < 0.04) continue;
    const x = Math.cos(i * angle) * r;
    const light = -0.45 * x - 0.55 * y + 0.7 * z;
    const band = light > 0.65 ? 2 : light > 0.12 ? 1 : 0;
    paths[band] += 'M' + (120 + x * 117).toFixed(1) + ' ' + (120 + y * 117).toFixed(1) + 'h0.05';
  }
  return paths;
}
const paths = projectSphere();
export const OrbSurface = memo(function OrbSurface({
  thinking,
  muted,
}: {
  thinking: boolean;
  muted: boolean;
}) {
  const { theme, colors } = useTheme();
  const palette = thinking ? voiceGlow.thinking : voiceGlow.live;
  const highlight = theme === 'light' ? colors.background : colors.foreground;
  return (
    <Svg width='100%' height='100%' viewBox='0 0 240 240'>
      <Defs>
        <RadialGradient id='light' cx='28%' cy='22%' rx='77%' ry='77%'>
          <Stop offset='0' stopColor={palette[1]} stopOpacity={0.34} />
          <Stop offset='1' stopColor={palette[1]} stopOpacity={0} />
        </RadialGradient>
        <LinearGradient id='dots' x1='0%' y1='25%' x2='100%' y2='72%'>
          <Stop offset='0' stopColor={palette[0]} />
          <Stop offset='0.28' stopColor={highlight} />
          <Stop offset='0.57' stopColor={palette[1]} />
          <Stop offset='1' stopColor={palette[2]} />
        </LinearGradient>
      </Defs>
      {!muted && <Circle cx={120} cy={120} r={119} fill='url(#light)' />}
      {paths.map((d, i) => (
        <Path
          key={i}
          d={d}
          stroke={muted ? colors.mutedForeground : 'url(#dots)'}
          strokeOpacity={muted ? 0.28 : [0.35, 0.56, 0.84][i]}
          strokeWidth={1.7 + i * 0.85}
          strokeLinecap='round'
          fill='none'
        />
      ))}
    </Svg>
  );
});
