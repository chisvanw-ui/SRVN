import React, { useEffect, useRef } from 'react';
import type { WeatherCondition } from '../../store/WeatherContext';
import type { ResolvedSeason } from '../../domain/types';

interface WeatherCanvasProps {
  condition: WeatherCondition;
  season: ResolvedSeason;
  isDark: boolean;
  windKmh: number;
  enabled: boolean;
}

interface Drop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
  width: number;
}

interface Ripple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
}

interface Flake {
  x: number;
  y: number;
  r: number;
  speed: number;
  drift: number;
  phase: number;
  alpha: number;
  isCrystal: boolean;
  rot: number;
  rotSpeed: number;
}

interface Star {
  x: number;
  y: number;
  r: number;
  phase: number;
  speed: number;
}

interface ShootingStar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  life: number;
  maxLife: number;
}

interface CloudBand {
  x: number;
  y: number;
  w: number;
  h: number;
  speed: number;
  alpha: number;
}

interface PetalOrLeaf {
  x: number;
  y: number;
  size: number;
  speedY: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  rot: number;
  rotSpeed: number;
  tilt: number;
  tiltSpeed: number;
  alpha: number;
  kind: 'petal' | 'leaf';
  color: string;
}

/**
 * High-DPI 60fps Canvas atmospheric engine rendering unmistakable real-time weather
 * (rain, thunderstorm w/ lightning, snowfall, fog mist, clouds, sunbeams, starlight)
 * layered cleanly with seasonal signatures (spring petals, autumn leaves).
 */
export const WeatherCanvas: React.FC<WeatherCanvasProps> = ({
  condition,
  season,
  isDark,
  windKmh,
  enabled,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastFrameTime = 0;
    let isHidden = typeof document !== 'undefined' ? document.hidden : false;
    let width = window.innerWidth;
    let height = window.innerHeight;
    const isMobileViewport = width < 768;
    const dpr = isMobileViewport ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    const frameInterval = isMobileViewport ? 33 : 0; // ~30fps cap on mobile, uncapped 60fps on desktop
    const densityScale = isMobileViewport ? 0.45 : 1;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const onVisibility = () => {
      isHidden = document.hidden;
    };
    document.addEventListener('visibilitychange', onVisibility);

    const windFactor = Math.max(0.5, Math.min(2.6, (windKmh || 10) / 14));

    // Rain & Storm Drops
    const isRain = condition === 'rain' || condition === 'drizzle' || condition === 'storm';
    const baseDrops = condition === 'storm' ? 135 : condition === 'rain' ? 88 : condition === 'drizzle' ? 48 : 0;
    const dropCount = Math.round(baseDrops * densityScale);
    const drops: Drop[] = Array.from({ length: dropCount }, () => ({
      x: Math.random() * width * 1.25 - width * 0.12,
      y: Math.random() * height,
      len: condition === 'storm' ? 28 + Math.random() * 34 : condition === 'rain' ? 18 + Math.random() * 24 : 11 + Math.random() * 14,
      speed: (condition === 'storm' ? 19 : condition === 'rain' ? 13 : 8.5) + Math.random() * 6,
      alpha: (condition === 'storm' ? 0.34 : condition === 'rain' ? 0.28 : 0.18) + Math.random() * 0.24,
      width: condition === 'storm' ? 1.4 : condition === 'rain' ? 1.15 : 0.85,
    }));
    const ripples: Ripple[] = [];

    // Lightning state for storm
    let lightningFlash = 0;
    let lightningCooldown = 220 + Math.random() * 260;
    let lightningBolt: { x: number; y: number }[] = [];

    const buildBolt = () => {
      const startX = width * (0.18 + Math.random() * 0.64);
      const pts: { x: number; y: number }[] = [{ x: startX, y: 0 }];
      let cx = startX;
      let cy = 0;
      while (cy < height * 0.58) {
        cx += (Math.random() - 0.5) * 65;
        cy += 24 + Math.random() * 38;
        pts.push({ x: cx, y: cy });
      }
      return pts;
    };

    // Snowflakes
    const isSnow = condition === 'snow' || (season === 'winter' && !isRain && condition !== 'fog');
    const baseFlakes = condition === 'snow' ? 92 : season === 'winter' ? 52 : 0;
    const flakeCount = Math.round(baseFlakes * densityScale);
    const flakes: Flake[] = Array.from({ length: flakeCount }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 1.5 + Math.random() * (condition === 'snow' ? 4.2 : 3.2),
      speed: 0.55 + Math.random() * (condition === 'snow' ? 1.65 : 1.05),
      drift: (Math.random() - 0.5) * 0.6 + windFactor * 0.22,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.42 + Math.random() * 0.45,
      isCrystal: i % 9 === 0,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.025,
    }));

    // Stars & shooting stars for clear_night
    const isNight = condition === 'clear_night';
    const stars: Star[] = isNight
      ? Array.from({ length: 78 }, () => ({
          x: Math.random() * width,
          y: Math.random() * height * 0.72,
          r: 0.8 + Math.random() * 1.9,
          phase: Math.random() * Math.PI * 2,
          speed: 0.015 + Math.random() * 0.03,
        }))
      : [];
    let shootingStar: ShootingStar | null = null;
    let shootingCooldown = 160 + Math.random() * 240;

    // Cloud / Fog bands
    const hasFog = condition === 'fog';
    const hasClouds = condition === 'overcast' || condition === 'partly_cloudy' || condition === 'fog' || condition === 'storm';
    const cloudCount = hasFog ? 7 : condition === 'overcast' ? 5 : condition === 'storm' ? 6 : 3;
    const clouds: CloudBand[] = hasClouds
      ? Array.from({ length: cloudCount }, (_, i) => ({
          x: (i / cloudCount) * (width + 500) - 250,
          y: hasFog ? height * (0.14 + Math.random() * 0.72) : height * (0.04 + Math.random() * 0.34),
          w: (hasFog ? 520 : 380) + Math.random() * 340,
          h: (hasFog ? 160 : 120) + Math.random() * 95,
          speed: (hasFog ? 0.32 : 0.18 + windFactor * 0.14) * (0.7 + Math.random() * 0.6),
          alpha: hasFog ? (isDark ? 0.12 : 0.18) : isDark ? 0.09 : 0.12,
        }))
      : [];

    // Seasonal Petals (Spring) or Leaves (Autumn)
    const seasonalParticles: PetalOrLeaf[] = [];
    if (season === 'spring') {
      const springColors = isDark
        ? ['#fda4af', '#fb7185', '#fecdd3', '#fde68a', '#f9a8d4']
        : ['#fb7185', '#f43f5e', '#fda4af', '#fbbf24', '#f472b6'];
      const springCount = isMobileViewport ? 12 : 28;
      for (let i = 0; i < springCount; i++) {
        seasonalParticles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          size: 7 + Math.random() * 9,
          speedY: 0.75 + Math.random() * 1.15,
          swayAmp: 0.7 + Math.random() * 1.1,
          swayFreq: 0.012 + Math.random() * 0.016,
          phase: Math.random() * Math.PI * 2,
          rot: Math.random() * Math.PI * 2,
          rotSpeed: (Math.random() - 0.5) * 0.04,
          tilt: Math.random() * Math.PI,
          tiltSpeed: 0.025 + Math.random() * 0.03,
          alpha: 0.55 + Math.random() * 0.38,
          kind: 'petal',
          color: springColors[i % springColors.length],
        });
      }
    } else if (season === 'autumn') {
      const autumnColors = isDark
        ? ['#f59e0b', '#d97706', '#ea580c', '#fbbf24', '#c2410c']
        : ['#d97706', '#b45309', '#ea580c', '#f59e0b', '#9a3412'];
      const autumnCount = isMobileViewport ? 10 : 22;
      for (let i = 0; i < autumnCount; i++) {
        seasonalParticles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          size: 9 + Math.random() * 11,
          speedY: 0.85 + Math.random() * 1.35,
          swayAmp: 1.0 + Math.random() * 1.4,
          swayFreq: 0.01 + Math.random() * 0.015,
          phase: Math.random() * Math.PI * 2,
          rot: Math.random() * Math.PI * 2,
          rotSpeed: (Math.random() - 0.5) * 0.045,
          tilt: Math.random() * Math.PI,
          tiltSpeed: 0.02 + Math.random() * 0.025,
          alpha: 0.62 + Math.random() * 0.32,
          kind: 'leaf',
          color: autumnColors[i % autumnColors.length],
        });
      }
    }

    let t = 0;

    const drawCrystal = (x: number, y: number, r: number, rot: number, alpha: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.strokeStyle = isDark
        ? `rgba(224, 242, 254, ${alpha})`
        : `rgba(59, 130, 246, ${alpha * 0.85})`;
      ctx.lineWidth = 1.15;
      for (let i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -r * 1.85);
        ctx.moveTo(0, -r * 1.15);
        ctx.lineTo(-r * 0.42, -r * 1.55);
        ctx.moveTo(0, -r * 1.15);
        ctx.lineTo(r * 0.42, -r * 1.55);
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawOrganicPetal = (p: PetalOrLeaf) => {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      const scaleX = 0.42 + Math.abs(Math.cos(p.tilt)) * 0.65;
      ctx.scale(scaleX, 1);
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      if (p.kind === 'petal') {
        ctx.moveTo(0, -p.size * 0.6);
        ctx.bezierCurveTo(p.size * 0.72, -p.size * 0.55, p.size * 0.75, p.size * 0.45, 0, p.size * 0.65);
        ctx.bezierCurveTo(-p.size * 0.75, p.size * 0.45, -p.size * 0.72, -p.size * 0.55, 0, -p.size * 0.6);
      } else {
        // Tapered autumn leaf silhouette
        ctx.moveTo(0, -p.size * 0.75);
        ctx.quadraticCurveTo(p.size * 0.65, -p.size * 0.1, 0, p.size * 0.75);
        ctx.quadraticCurveTo(-p.size * 0.65, -p.size * 0.1, 0, -p.size * 0.75);
      }
      ctx.fill();
      ctx.restore();
    };

    const tick = (now: number) => {
      if (isHidden) {
        rafId = window.requestAnimationFrame(tick);
        return;
      }
      if (frameInterval > 0 && now - lastFrameTime < frameInterval) {
        rafId = window.requestAnimationFrame(tick);
        return;
      }
      lastFrameTime = now;
      t += isMobileViewport ? 1.5 : 1;
      ctx.clearRect(0, 0, width, height);

      // 1. Sunbeams for clear_day or summer
      if (condition === 'clear_day' || (season === 'summer' && !isRain && condition !== 'fog')) {
        const beamAlpha = isDark ? 0.055 : 0.14;
        for (let b = 0; b < 3; b++) {
          const sway = Math.sin(t * 0.004 + b * 1.4) * 35;
          const bx = width * (0.62 + b * 0.14) + sway;
          const grad = ctx.createLinearGradient(bx, -80, bx - height * 0.42, height);
          grad.addColorStop(0, `rgba(253, 224, 71, ${beamAlpha * (b === 1 ? 1.35 : 0.85)})`);
          grad.addColorStop(0.55, `rgba(254, 240, 138, ${beamAlpha * 0.35})`);
          grad.addColorStop(1, 'rgba(254, 240, 138, 0)');
          ctx.save();
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(bx - 55, -20);
          ctx.lineTo(bx + 75, -20);
          ctx.lineTo(bx - height * 0.34 + 130, height + 20);
          ctx.lineTo(bx - height * 0.34 - 130, height + 20);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }

      // 2. Twinkling Starfield for clear_night
      if (isNight) {
        for (const s of stars) {
          const tw = 0.45 + 0.55 * Math.sin(t * s.speed + s.phase);
          ctx.fillStyle = isDark
            ? `rgba(241, 245, 249, ${tw * 0.85})`
            : `rgba(71, 85, 105, ${tw * 0.35})`;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
        shootingCooldown -= 1;
        if (shootingCooldown <= 0 && !shootingStar) {
          shootingStar = {
            x: width * (0.2 + Math.random() * 0.65),
            y: height * (0.05 + Math.random() * 0.25),
            vx: -7.5 - Math.random() * 4,
            vy: 3.4 + Math.random() * 2,
            len: 95 + Math.random() * 55,
            life: 0,
            maxLife: 38,
          };
          shootingCooldown = 260 + Math.random() * 320;
        }
        if (shootingStar) {
          shootingStar.x += shootingStar.vx;
          shootingStar.y += shootingStar.vy;
          shootingStar.life += 1;
          const p = 1 - shootingStar.life / shootingStar.maxLife;
          const tailX = shootingStar.x - shootingStar.vx * (shootingStar.len / 8);
          const tailY = shootingStar.y - shootingStar.vy * (shootingStar.len / 8);
          const sg = ctx.createLinearGradient(shootingStar.x, shootingStar.y, tailX, tailY);
          sg.addColorStop(0, `rgba(255, 255, 255, ${Math.max(0, p * 0.9)})`);
          sg.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.strokeStyle = sg;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(shootingStar.x, shootingStar.y);
          ctx.lineTo(tailX, tailY);
          ctx.stroke();
          if (shootingStar.life >= shootingStar.maxLife) shootingStar = null;
        }
      }

      // 3. Drifting Clouds & Volumetric Fog
      for (const c of clouds) {
        c.x += c.speed;
        if (c.x - c.w > width) c.x = -c.w;
        const cg = ctx.createRadialGradient(c.x, c.y, c.h * 0.12, c.x, c.y, c.w * 0.56);
        if (condition === 'storm') {
          cg.addColorStop(0, isDark ? `rgba(30, 41, 59, ${c.alpha * 1.45})` : `rgba(71, 85, 105, ${c.alpha * 1.15})`);
          cg.addColorStop(1, 'rgba(30, 41, 59, 0)');
        } else {
          cg.addColorStop(0, isDark ? `rgba(148, 163, 184, ${c.alpha})` : `rgba(226, 232, 240, ${c.alpha * 1.3})`);
          cg.addColorStop(1, 'rgba(148, 163, 184, 0)');
        }
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.ellipse(c.x, c.y, c.w * 0.55, c.h * 0.52, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // 4. Rain & Storm Streaks + Splash Ripples
      if (isRain) {
        const slopeX = condition === 'storm' ? -4.2 * windFactor : -2.1 * windFactor;
        ctx.lineCap = 'round';
        for (const d of drops) {
          d.x += slopeX * (d.speed / 12);
          d.y += d.speed;
          if (d.y > height) {
            if (Math.random() < (condition === 'storm' ? 0.35 : 0.22) && ripples.length < 28) {
              ripples.push({
                x: d.x,
                y: height - 8 - Math.random() * 26,
                r: 2,
                maxR: 16 + Math.random() * 22,
                alpha: condition === 'storm' ? 0.45 : 0.34,
              });
            }
            d.y = -d.len - Math.random() * 40;
            d.x = Math.random() * width * 1.25;
          }
          if (d.x < -80) d.x = width + 40;

          ctx.strokeStyle = isDark
            ? `rgba(186, 230, 253, ${d.alpha})`
            : `rgba(51, 65, 85, ${d.alpha * 0.9})`;
          ctx.lineWidth = d.width;
          ctx.beginPath();
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(d.x + slopeX * (d.len / 20), d.y + d.len);
          ctx.stroke();
        }

        // Splash Ripples
        for (let i = ripples.length - 1; i >= 0; i--) {
          const rp = ripples[i];
          rp.r += 0.85;
          rp.alpha -= 0.014;
          if (rp.alpha <= 0 || rp.r >= rp.maxR) {
            ripples.splice(i, 1);
            continue;
          }
          ctx.strokeStyle = isDark
            ? `rgba(186, 230, 253, ${rp.alpha})`
            : `rgba(71, 85, 105, ${rp.alpha * 0.8})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse(rp.x, rp.y, rp.r, rp.r * 0.24, 0, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Storm Lightning Bolt & Sky Flash
        if (condition === 'storm') {
          lightningCooldown -= 1;
          if (lightningCooldown <= 0) {
            lightningFlash = 0.85;
            lightningBolt = buildBolt();
            lightningCooldown = 280 + Math.random() * 340;
          }
          if (lightningFlash > 0.02) {
            ctx.fillStyle = isDark
              ? `rgba(224, 242, 254, ${lightningFlash * 0.16})`
              : `rgba(255, 255, 255, ${lightningFlash * 0.22})`;
            ctx.fillRect(0, 0, width, height);

            if (lightningBolt.length > 1 && lightningFlash > 0.35) {
              ctx.save();
              ctx.strokeStyle = `rgba(224, 242, 254, ${lightningFlash * 0.88})`;
              ctx.lineWidth = 2.4;
              ctx.shadowColor = '#7dd3fc';
              ctx.shadowBlur = 18;
              ctx.beginPath();
              ctx.moveTo(lightningBolt[0].x, lightningBolt[0].y);
              for (let i = 1; i < lightningBolt.length; i++) {
                ctx.lineTo(lightningBolt[i].x, lightningBolt[i].y);
              }
              ctx.stroke();
              ctx.restore();
            }
            lightningFlash *= 0.87;
          }
        }
      }

      // 5. Realistic Snowfall & Ice Crystals
      if (isSnow) {
        for (const f of flakes) {
          f.y += f.speed;
          f.x += f.drift + Math.sin(t * 0.014 + f.phase) * 0.45;
          f.rot += f.rotSpeed;
          if (f.y > height + 16) {
            f.y = -16;
            f.x = Math.random() * width;
          }
          if (f.x > width + 20) f.x = -20;
          if (f.x < -20) f.x = width + 20;

          if (f.isCrystal) {
            drawCrystal(f.x, f.y, f.r * 1.6, f.rot, f.alpha);
          } else {
            const fg = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 1.6);
            if (isDark) {
              fg.addColorStop(0, `rgba(255, 255, 255, ${f.alpha})`);
              fg.addColorStop(1, 'rgba(226, 232, 240, 0)');
            } else {
              fg.addColorStop(0, `rgba(255, 255, 255, ${Math.min(1, f.alpha + 0.15)})`);
              fg.addColorStop(0.5, `rgba(147, 197, 253, ${f.alpha * 0.72})`);
              fg.addColorStop(1, 'rgba(147, 197, 253, 0)');
            }
            ctx.fillStyle = fg;
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r * 1.6, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // 6. Seasonal Petals (Spring) & Autumn Leaves (Autumn)
      for (const p of seasonalParticles) {
        p.y += p.speedY;
        p.x += Math.sin(t * p.swayFreq + p.phase) * p.swayAmp + windFactor * 0.25;
        p.rot += p.rotSpeed;
        p.tilt += p.tiltSpeed;
        if (p.y > height + 24) {
          p.y = -24;
          p.x = Math.random() * width;
        }
        if (p.x > width + 24) p.x = -24;
        drawOrganicPetal(p);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [condition, season, isDark, windKmh, enabled]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[1] w-full h-full"
    />
  );
};
