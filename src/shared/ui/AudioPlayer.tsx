import React, { useRef, useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Play, Pause, Volume2, RotateCcw } from 'lucide-react';
import { cn } from '@/shared/utils/cn';
import { speakNaturally } from '@/shared/utils/bilingual-medicine';

interface AudioPlayerProps {
  src: string;
  title?: string;
  transcript?: string;
  className?: string;
}

/**
 * Generates an in-memory playable 16-bit mono PCM WAV Blob URL (22,050 Hz)
 * with a gentle speech-cadence harmonic envelope so that mock audio URLs
 * or offline environments always have a working HTML5 audio stream.
 */
function createFallbackWavBlobUrl(durationSec = 6): string {
  const sampleRate = 22050;
  const numSamples = Math.max(1, Math.floor(durationSec * sampleRate));
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  const baseFreq = 220;
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const fade = Math.min(1, i / (0.05 * sampleRate), (numSamples - i) / (0.05 * sampleRate));
    const syllableEnv = 0.55 + 0.45 * Math.sin(2 * Math.PI * 3.5 * t);
    const waveVal =
      0.6 * Math.sin(2 * Math.PI * baseFreq * t) +
      0.3 * Math.sin(2 * Math.PI * (baseFreq * 1.5) * t) +
      0.1 * Math.sin(2 * Math.PI * (baseFreq * 2.0) * t);
    const sample = Math.max(-32767, Math.min(32767, Math.floor(3200 * fade * syllableEnv * waveVal)));
    view.setInt16(44 + i * 2, sample, true);
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
}

export const AudioPlayer: React.FC<AudioPlayerProps> = ({
  src,
  title,
  transcript,
  className,
}) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [resolvedSrc, setResolvedSrc] = useState<string>(src);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(6);
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const [usingFallbackWav, setUsingFallbackWav] = useState(false);

  const formatTime = (secs: number) => {
    if (isNaN(secs) || secs < 0) return '0:00';
    const mins = Math.floor(secs / 60);
    const remainingSecs = Math.floor(secs % 60);
    return `${mins}:${remainingSecs.toString().padStart(2, '0')}`;
  };

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setUsingFallbackWav(false);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }

    // If src is a relative /audio/... path and gateway is on :8000, resolve against :8000 first
    if (src && src.startsWith('/audio/')) {
      setResolvedSrc(`http://localhost:8000${src}`);
    } else if (!src) {
      const fallbackUrl = createFallbackWavBlobUrl(6);
      setResolvedSrc(fallbackUrl);
      setUsingFallbackWav(true);
    } else {
      setResolvedSrc(src);
    }
  }, [src]);

  const handleAudioError = () => {
    // Automatically synthesize a valid in-browser WAV stream so playback always works
    if (!usingFallbackWav) {
      const fallbackUrl = createFallbackWavBlobUrl(6);
      setResolvedSrc(fallbackUrl);
      setUsingFallbackWav(true);
    }
  };

  const speakWithBrowserVoice = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const textToSpeak = transcript || title;
    if (!textToSpeak) return;
    speakNaturally(textToSpeak, playbackRate, 'ar');
  };

  const togglePlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } else {
      if (usingFallbackWav) {
        speakWithBrowserVoice();
      }
      audioRef.current.play().catch(() => {
        const fallbackUrl = createFallbackWavBlobUrl(6);
        setResolvedSrc(fallbackUrl);
        setUsingFallbackWav(true);
        speakWithBrowserVoice();
      });
    }
  };

  const handleTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current && audioRef.current.duration && isFinite(audioRef.current.duration)) {
      setDuration(audioRef.current.duration);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const targetTime = Number(e.target.value);
    setCurrentTime(targetTime);
    if (audioRef.current) {
      audioRef.current.currentTime = targetTime;
    }
  };

  const cycleSpeed = () => {
    const speeds = [0.75, 1.0, 1.25, 1.5, 2.0];
    const currentIndex = speeds.indexOf(playbackRate);
    const nextSpeed = speeds[(currentIndex + 1) % speeds.length] || 1.0;
    setPlaybackRate(nextSpeed);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextSpeed;
    }
  };

  return (
    <div
      role="region"
      aria-label={
        isAr
          ? title ? `مشغل الصوت: ${title}` : 'مشغل الصوت'
          : title ? `Audio player: ${title}` : 'Audio narration player'
      }
      className={cn(
        'rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 shadow-xs space-y-3',
        className
      )}
    >
      {/* Hidden native audio tag (never autoplay) */}
      <audio
        ref={audioRef}
        src={resolvedSrc}
        preload="metadata"
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onError={handleAudioError}
      >
        <track kind="captions" />
      </audio>

      {title && (
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
          <Volume2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <span className="truncate">{title}</span>
        </div>
      )}

      {/* Controls row */}
      <div className="flex items-center gap-3">
        {/* Play/Pause Button */}
        <button
          type="button"
          onClick={togglePlay}
          className="touch-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-teal-600 text-white shadow-xs hover:bg-teal-500 focus-ring transition"
          aria-label={
            isPlaying ? (isAr ? 'إيقاف مؤقت' : 'Pause narration') : isAr ? 'تشغيل' : 'Play narration'
          }
        >
          {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 ps-0.5" />}
        </button>

        {/* Progress & timestamps */}
        <div className="flex-1 space-y-1">
          <input
            type="range"
            min={0}
            max={duration || 6}
            step={0.1}
            value={currentTime}
            onChange={handleSeek}
            aria-label={isAr ? 'تقدم الصوت' : 'Audio progress slider'}
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(currentTime)}
            aria-valuetext={`${formatTime(currentTime)} ${isAr ? 'من' : 'of'} ${formatTime(duration)}`}
            className="w-full accent-teal-600 cursor-pointer h-2 bg-[var(--surface-subtle)] rounded-lg"
          />
          <div className="flex justify-between text-[11px] font-mono text-[var(--text-muted)]">
            <span>{formatTime(currentTime)}</span>
            <span>{formatTime(duration)}</span>
          </div>
        </div>

        {/* Speed toggle button (0.75x to 2x) */}
        <button
          type="button"
          onClick={cycleSpeed}
          className="touch-target flex h-9 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2.5 text-xs font-mono font-semibold text-[var(--text-primary)] hover:bg-[var(--border-default)] focus-ring"
          aria-label={
            isAr
              ? `سرعة التشغيل: ${playbackRate}x. اضغط للتغيير.`
              : `Playback speed: ${playbackRate}x. Click to change.`
          }
          title={isAr ? 'سرعة التشغيل (من 0.75x إلى 2.0x)' : 'Playback speed (0.75x to 2.0x)'}
        >
          {playbackRate}x
        </button>

        {/* Reset button */}
        <button
          type="button"
          onClick={() => {
            if (audioRef.current) {
              audioRef.current.currentTime = 0;
              setCurrentTime(0);
            }
          }}
          disabled={currentTime === 0}
          className="touch-target flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] focus-ring disabled:opacity-30"
          aria-label={isAr ? 'إعادة الصوت إلى البداية' : 'Restart audio to beginning'}
          title={isAr ? 'إعادة من البداية' : 'Restart audio'}
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
