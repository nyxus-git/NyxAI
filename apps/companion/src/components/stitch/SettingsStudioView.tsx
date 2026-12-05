import React, { useRef, useState } from 'react';
import { Camera, Cpu, Mic, Sparkles } from 'lucide-react';
import { AvatarConfig, HealthInfo } from '../../types/companion';
import { resolveAssetUrl } from '../../services/api';

const DEFAULT_STITCH_PORTRAIT =
  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=900&q=80';

interface SettingsStudioViewProps {
  avatarConfig: AvatarConfig | null;
  health: HealthInfo | null;
  onUploadPhoto: (file: File) => Promise<void>;
  onOpenFullAvatarModal: () => void;
}

export const SettingsStudioView: React.FC<SettingsStudioViewProps> = ({
  avatarConfig,
  health,
  onUploadPhoto,
  onOpenFullAvatarModal,
}) => {
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const portraitUrl =
    resolveAssetUrl(avatarConfig?.photo_url) ?? DEFAULT_STITCH_PORTRAIT;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      await onUploadPhoto(file);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md max-w-[1600px] mx-auto">
      {/* Avatar Studio Card */}
      <div className="lg:col-span-5 glass-card rounded-2xl p-5 border border-white/[0.07] space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-white">Avatar Studio</h2>
            <p className="text-xs text-slate-400">
              Customize Nyx’s portrait, VRM 3D stage, and voice persona.
            </p>
          </div>
          <Sparkles className="w-4 h-4 text-cyan-accent" />
        </div>

        <div className="relative h-72 rounded-xl overflow-hidden bg-dark-surface-container-low border border-white/[0.08]">
          <img
            src={portraitUrl}
            alt="Avatar Studio Preview"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-dark-background/80 via-transparent to-transparent" />
          <div className="absolute bottom-3 left-3 text-xs font-mono text-slate-200">
            Mode: {avatarConfig?.mode?.toUpperCase() || 'PHOTO'} • Persona:{' '}
            {avatarConfig?.name || 'Nyx'}
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-cyan-accent text-dark-background text-xs font-semibold hover:opacity-90"
          >
            <Camera className="w-4 h-4" />
            <span>{uploading ? 'Uploading...' : 'Upload Custom Portrait'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenFullAvatarModal}
            className="px-4 py-2.5 rounded-xl bg-dark-surface-container text-slate-200 border border-white/[0.08] hover:border-cyan-accent/40 text-xs font-medium"
          >
            3D / VRM Studio
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleFileChange}
          />
        </div>
      </div>

      {/* Local LLM & Voice Pipeline Cards */}
      <div className="lg:col-span-7 space-y-gutter-md">
        <div className="glass-card rounded-2xl p-5 border border-white/[0.07] space-y-4">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-violet-accent" />
            <h2 className="text-base font-semibold text-white">
              Local LLM &amp; Inference Engine
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl bg-dark-surface-container-low/80 border border-white/[0.06]">
              <div className="text-[11px] font-mono text-slate-400">ACTIVE MODEL</div>
              <div className="text-sm font-semibold text-white mt-1">
                {health?.model || 'qwen2.5:14b'}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-dark-surface-container-low/80 border border-white/[0.06]">
              <div className="text-[11px] font-mono text-slate-400">STATUS</div>
              <div className="text-sm font-semibold text-emerald-status mt-1 uppercase">
                {health?.status || 'online'}
              </div>
            </div>
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5 border border-white/[0.07] space-y-4">
          <div className="flex items-center gap-2">
            <Mic className="w-4 h-4 text-cyan-accent" />
            <h2 className="text-base font-semibold text-white">
              Voice Pipeline (Wake-Word + Whisper + Kokoro)
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-xl bg-dark-surface-container-low/80 border border-white/[0.06]">
              <div className="text-[11px] font-mono text-slate-400">WAKE WORD</div>
              <div className="text-sm font-semibold text-cyan-accent mt-1">
                “Hey Nyx” / “Wake up Nyx”
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-dark-surface-container-low/80 border border-white/[0.06]">
              <div className="text-[11px] font-mono text-slate-400">STT ENGINE</div>
              <div className="text-sm font-semibold text-white mt-1">
                Whisper ({health?.ollama_connected ? 'Ready' : 'On-Demand'})
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-dark-surface-container-low/80 border border-white/[0.06]">
              <div className="text-[11px] font-mono text-slate-400">TTS ENGINE</div>
              <div className="text-sm font-semibold text-white mt-1">
                Kokoro (On-Demand)
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
