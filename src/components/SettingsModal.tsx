import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Gauge,
  Monitor,
  RotateCcw,
  Volume2,
} from 'lucide-react';
import {
  BloomMode,
  CameraPerspective,
  DrawDistanceOption,
  GameSettings,
  ParticleQuality,
  PerformanceMode,
  ResolutionScale,
  ShadowQuality,
  SpeedUnit,
  TransmissionMode,
} from '../sim/gameSettings';
import { AiDifficulty, DrivingAssists } from '../sim/vehiclePhysics';
import { LanguageCode, LANGUAGES, TRANSLATIONS } from '../sim/i18n';

interface SettingsModalProps {
  open: boolean;
  language?: LanguageCode;
  settings: GameSettings;
  assists: DrivingAssists;
  onSelectLanguage?: (lang: LanguageCode) => void;
  onUpdateSettings: (patch: Partial<GameSettings>) => void;
  onResetSettings: () => void;
  onToggleAssist: (key: 'abs' | 'tcs' | 'esc') => void;
  onClose: () => void;
}

type SettingsTab = 'graphics' | 'camera' | 'driving' | 'audio';
type GraphicsPresetUi = PerformanceMode | 'custom';

interface ImpactMeta {
  badge: string;
  tone: 'amber' | 'rose' | 'emerald' | 'sky';
  group: string;
}

const TAB_DEFAULT_ITEM: Record<SettingsTab, number> = {
  graphics: 1,
  camera: 8,
  driving: 12,
  audio: 17,
};

const IMPACT_BY_ITEM: Record<number, ImpactMeta> = {
  1: { badge: 'GPU: PROFILE', tone: 'amber', group: 'PROFILE & DISPLAY' },
  2: { badge: 'GPU: HIGH', tone: 'rose', group: 'PROFILE & DISPLAY' },
  3: { badge: 'GPU: HIGH', tone: 'rose', group: 'LIGHTING & SHADOWS' },
  4: { badge: 'GPU: LOW', tone: 'emerald', group: 'LIGHTING & SHADOWS' },
  5: { badge: 'GPU: MEDIUM', tone: 'amber', group: 'ATMOSPHERE & RANGE' },
  6: { badge: 'GPU: MEDIUM', tone: 'amber', group: 'ATMOSPHERE & RANGE' },
  7: { badge: 'GPU: LOW', tone: 'emerald', group: 'POST-FX & PARTICLES' },
  8: { badge: 'GPU: NONE', tone: 'sky', group: 'OPTICS & FOV' },
  9: { badge: 'GPU: NONE', tone: 'sky', group: 'OPTICS & FOV' },
  10: { badge: 'GPU: LOW', tone: 'emerald', group: 'OPTICS & FOV' },
  11: { badge: 'GPU: MEDIUM', tone: 'amber', group: 'POST-FX & PARTICLES' },
  12: { badge: 'INPUT: LIVE', tone: 'sky', group: 'HANDLING & CONTROLS' },
  13: { badge: 'INPUT: LIVE', tone: 'sky', group: 'HANDLING & CONTROLS' },
  14: { badge: 'CPU: LOW', tone: 'emerald', group: 'OPPONENTS & TRACK AI' },
  15: { badge: 'CPU: MEDIUM', tone: 'amber', group: 'OPPONENTS & TRACK AI' },
  16: { badge: 'INPUT: LIVE', tone: 'sky', group: 'HANDLING & CONTROLS' },
  17: { badge: 'AUDIO: DSP', tone: 'emerald', group: 'SOUND ENGINE' },
  18: { badge: 'GPU: LOW', tone: 'emerald', group: 'TELEMETRY & HUD' },
  19: { badge: 'HUD: NONE', tone: 'sky', group: 'TELEMETRY & HUD' },
  20: { badge: 'HUD: NONE', tone: 'sky', group: 'TELEMETRY & HUD' },
};

const IMPACT_TONE_CLASSES: Record<ImpactMeta['tone'], { pill: string; dot: string }> = {
  amber: {
    pill: 'bg-amber-500/12 border-amber-400/35 text-amber-300',
    dot: 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.9)]',
  },
  rose: {
    pill: 'bg-[#e11d2e]/14 border-[#f43f5e]/40 text-rose-300',
    dot: 'bg-[#f43f5e] shadow-[0_0_6px_rgba(244,63,94,0.9)]',
  },
  emerald: {
    pill: 'bg-emerald-500/12 border-emerald-400/35 text-emerald-300',
    dot: 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]',
  },
  sky: {
    pill: 'bg-sky-500/12 border-sky-400/35 text-sky-300',
    dot: 'bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.9)]',
  },
};

function computeEstimatedFps(s: GameSettings): { fps: number; tier: string } {
  let cost = 0;
  if (s.resolutionScale >= 1.25) cost += 12;
  else if (s.resolutionScale === 1.0) cost += 2;
  else if (s.resolutionScale === 0.85) cost -= 2;
  else cost -= 5;

  if (s.shadowQuality === 'high') cost += 5;
  else if (s.shadowQuality === 'medium') cost += 2;
  else cost -= 3;

  if (s.bloomMode === 'strong') cost += 3;
  else if (s.bloomMode === 'subtle') cost += 1;
  else cost -= 2;

  if (s.drawDistance >= 1600) cost += 3;
  else if (s.drawDistance >= 1150) cost += 1;

  if (s.particleQuality === 'high') cost += 2;
  else if (s.particleQuality === 'off') cost -= 1;

  if (s.motionBlurIntensity > 0.01) cost += 1;
  if (s.performanceMode === 'ultra') cost += 2;

  const fps = Math.max(48, Math.min(75, Math.round(75 - cost)));
  const tier =
    s.performanceMode === 'ultra' && s.shadowQuality === 'high'
      ? 'ULTRA'
      : fps >= 70
        ? 'HIGH'
        : fps >= 60
          ? 'BALANCED'
          : 'HEAVY';
  return { fps, tier };
}

function getGraphicsPresetUi(s: GameSettings): GraphicsPresetUi {
  const isFps60 =
    s.performanceMode === 'fps60' &&
    s.resolutionScale === 1.0 &&
    s.shadowQuality === 'medium' &&
    s.bloomMode === 'subtle' &&
    s.drawDistance === 1150;
  if (isFps60) return 'fps60';

  const isUltra =
    s.performanceMode === 'ultra' &&
    s.resolutionScale === 1.0 &&
    s.shadowQuality === 'high' &&
    s.bloomMode === 'subtle' &&
    s.drawDistance === 1600;
  if (isUltra) return 'ultra';

  return 'custom';
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  language = 'de',
  settings,
  assists,
  onSelectLanguage,
  onUpdateSettings,
  onResetSettings,
  onToggleAssist,
  onClose,
}) => {
  const [tab, setTab] = useState<SettingsTab>('graphics');
  const [inspectedNum, setInspectedNum] = useState<number>(1);
  const t = TRANSLATIONS[language];
  const ts = t.settings;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  const estimate = useMemo(() => computeEstimatedFps(settings), [settings]);
  const presetUi = useMemo(() => getGraphicsPresetUi(settings), [settings]);

  if (!open) return null;

  const tabs: ReadonlyArray<{
    id: SettingsTab;
    label: string;
    heading: string;
    count: number;
    Icon: typeof Monitor;
  }> = [
    { id: 'graphics', label: ts.tabs.graphics, heading: ts.tabs.graphics, count: 6, Icon: Monitor },
    { id: 'camera', label: ts.tabs.camera, heading: ts.tabs.camera, count: 5, Icon: Camera },
    { id: 'driving', label: ts.tabs.driving, heading: ts.tabs.driving, count: 5, Icon: Gauge },
    { id: 'audio', label: ts.tabs.audio, heading: ts.tabs.audio, count: 4, Icon: Volume2 },
  ];

  const activeTabIdx = Math.max(0, tabs.findIndex((x) => x.id === tab));
  const activeTabMeta = tabs[activeTabIdx];
  const impact = IMPACT_BY_ITEM[inspectedNum] ?? IMPACT_BY_ITEM[1];
  const impactTone = IMPACT_TONE_CLASSES[impact.tone];
  const inspectedItem = ts.items[inspectedNum] ?? ts.items[1];
  const filledSegments = Math.max(1, Math.min(14, Math.round((estimate.fps / 75) * 14)));

  const handleSelectTab = (next: SettingsTab) => {
    setTab(next);
    setInspectedNum(TAB_DEFAULT_ITEM[next]);
  };

  const applyPreset = (mode: GraphicsPresetUi) => {
    if (mode === 'fps60') {
      onUpdateSettings({
        performanceMode: 'fps60',
        resolutionScale: 1.0,
        shadowQuality: 'medium',
        contactShadowIntensity: 1.0,
        bloomMode: 'subtle',
        drawDistance: 1150,
      });
    } else if (mode === 'ultra') {
      onUpdateSettings({
        performanceMode: 'ultra',
        resolutionScale: 1.0,
        shadowQuality: 'high',
        contactShadowIntensity: 1.0,
        bloomMode: 'subtle',
        drawDistance: 1600,
      });
    }
  };

  const chartLabel =
    tab === 'graphics'
      ? 'FPS / QUALITY'
      : tab === 'camera'
        ? 'OPTICS / FOV'
        : tab === 'driving'
          ? 'HANDLING / AI'
          : 'AUDIO / HUD';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#03050a]/85"
      role="dialog"
      aria-modal="true"
      aria-label={ts.title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-[1040px] max-h-[88vh] rounded-xl bg-[#0a0c10] border border-white/[0.10] shadow-[0_28px_80px_rgba(0,0,0,0.88)] flex flex-col overflow-hidden text-slate-100">
        {/* Top crimson edge highlight matching reference */}
        <div
          className="absolute top-0 left-0 right-0 h-[1.5px] pointer-events-none z-20"
          style={{
            background:
              'linear-gradient(90deg, #e11d2e 0%, rgba(225,29,46,0.58) 26%, rgba(255,255,255,0.06) 62%, transparent 100%)',
          }}
        />

        {/* 3-Column Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[220px_1fr] lg:grid-cols-[220px_1fr_256px]">
          {/* LEFT SIDEBAR */}
          <aside className="bg-[#080a0e] border-b md:border-b-0 md:border-r border-white/[0.07] flex flex-col justify-between min-h-0">
            <div>
              {/* Brand & Title */}
              <div className="px-5 pt-5 pb-4">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-[3px]" aria-hidden="true">
                    <span className="block w-[4px] h-[11px] bg-[#e11d2e] -skew-x-[18deg] rounded-[0.5px]" />
                    <span className="block w-[4px] h-[11px] bg-[#e11d2e] -skew-x-[18deg] rounded-[0.5px] opacity-85" />
                  </span>
                  <span className="font-rajdhani italic font-bold text-[11px] tracking-[0.18em] text-[#e11d2e] uppercase">
                    APEX HORIZON
                  </span>
                </div>
                <h2 className="font-rajdhani font-bold text-[24px] tracking-[0.12em] uppercase text-white leading-none mt-1.5">
                  {ts.title}
                </h2>
              </div>

              {/* Category Navigation */}
              <nav className="px-3 pb-3 md:pb-0 flex md:flex-col gap-1.5 overflow-x-auto" aria-label="Settings Categories">
                {tabs.map(({ id, label, count, Icon }) => {
                  const active = tab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-settings-tab={id}
                      onClick={() => handleSelectTab(id)}
                      className={`settings-nav-btn relative shrink-0 md:w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-lg text-[11px] font-mono-tech font-semibold uppercase tracking-[0.1em] cursor-pointer ${
                        active
                          ? 'settings-nav-btn-active bg-gradient-to-r from-[#e11d2e]/14 via-[#121620] to-[#0e1118] border border-[#e11d2e]/35 text-white'
                          : 'border border-transparent text-white/45 hover:bg-white/[0.03]'
                      }`}
                    >
                      {active && (
                        <span className="hidden md:block absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full bg-[#e11d2e] shadow-[0_0_10px_rgba(225,29,46,0.9)]" />
                      )}
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#f43f5e]' : 'text-white/40'}`} />
                        <span className="truncate">{label}</span>
                      </span>
                      <span className={`text-[10px] ${active ? 'text-white/75' : 'text-white/30'}`}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* Bottom-Left LIVE ESTIMATE FPS Card */}
            <div className="hidden md:block m-3 p-3.5 rounded-lg bg-[#0c0f16] border border-white/[0.07]">
              <div className="flex items-center justify-between text-[9.5px] font-mono-tech uppercase tracking-[0.14em]">
                <span className="text-white/40">LIVE ESTIMATE</span>
                <span className="text-[#e11d2e] font-bold">{estimate.tier}</span>
              </div>
              <div className="flex items-baseline justify-between mt-1.5">
                <span className="text-[10px] font-mono-tech uppercase tracking-[0.14em] text-white/50">
                  TARGET
                </span>
                <div className="flex items-baseline gap-1">
                  <span className="font-mono-tech font-bold text-[22px] leading-none text-white">
                    {estimate.fps}
                  </span>
                  <span className="text-[9.5px] font-mono-tech text-white/40">FPS</span>
                </div>
              </div>
              <div className="grid grid-cols-14 gap-[3px] mt-2.5">
                {Array.from({ length: 14 }).map((_, i) => (
                  <span
                    key={i}
                    className={`h-[4px] rounded-[1px] ${
                      i < filledSegments
                        ? 'bg-[#e11d2e] shadow-[0_0_6px_rgba(225,29,46,0.7)]'
                        : 'bg-white/[0.10]'
                    }`}
                  />
                ))}
              </div>
            </div>
          </aside>

          {/* CENTER OPTIONS COLUMN */}
          <section className="flex flex-col min-h-0 bg-[#0b0d12]">
            <header className="px-6 pt-5 pb-4 border-b border-white/[0.06] flex items-center justify-between gap-3 shrink-0">
              <div>
                <div className="text-[10px] font-mono-tech uppercase tracking-[0.2em] text-[#e11d2e]">
                  CATEGORY 0{activeTabIdx + 1} // 04
                </div>
                <h3 className="font-rajdhani font-bold text-[22px] uppercase tracking-[0.08em] text-white leading-tight mt-0.5">
                  {activeTabMeta.heading}
                </h3>
              </div>
              <span className="px-2.5 py-1 rounded bg-white/[0.04] border border-white/[0.08] text-[9.5px] font-mono-tech uppercase tracking-[0.16em] text-white/50 shrink-0">
                {activeTabMeta.count} OPTIONS
              </span>
            </header>

            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
              {tab === 'graphics' && (
                <>
                  <OptionGroup title="PROFILE & DISPLAY">
                    <SegmentRow<GraphicsPresetUi>
                      num={1}
                      label={ts.items[1].label}
                      value={presetUi}
                      options={[
                        { value: 'fps60', label: ts.opt.fps60 },
                        { value: 'ultra', label: ts.opt.ultra },
                        { value: 'custom', label: 'CUSTOM' },
                      ]}
                      onHover={setInspectedNum}
                      onChange={applyPreset}
                    />
                    <SegmentRow<ResolutionScale>
                      num={2}
                      label={ts.items[2].label}
                      value={settings.resolutionScale}
                      options={[
                        { value: 0.75, label: '75%' },
                        { value: 0.85, label: '85%' },
                        { value: 1.0, label: '100%' },
                        { value: 1.25, label: '125%' },
                      ]}
                      onHover={setInspectedNum}
                      onChange={(v) => onUpdateSettings({ resolutionScale: v })}
                    />
                  </OptionGroup>

                  <OptionGroup title="LIGHTING & SHADOWS">
                    <SegmentRow<ShadowQuality>
                      num={3}
                      label={ts.items[3].label}
                      value={settings.shadowQuality}
                      options={[
                        { value: 'off', label: t.common.off },
                        { value: 'medium', label: ts.opt.medium },
                        { value: 'high', label: ts.opt.high },
                      ]}
                      onHover={setInspectedNum}
                      onChange={(v) => onUpdateSettings({ shadowQuality: v })}
                    />
                    <SliderRow
                      num={4}
                      label={ts.items[4].label}
                      min={0}
                      max={1}
                      step={0.05}
                      value={settings.contactShadowIntensity}
                      display={`${Math.round(settings.contactShadowIntensity * 100)}%`}
                      onHover={setInspectedNum}
                      onChange={(v) => onUpdateSettings({ contactShadowIntensity: v })}
                    />
                  </OptionGroup>

                  <OptionGroup title="ATMOSPHERE & RANGE">
                    <SegmentRow<BloomMode>
                      num={5}
                      label={ts.items[5].label}
                      value={settings.bloomMode}
                      options={[
                        { value: 'off', label: t.common.off },
                        { value: 'subtle', label: ts.opt.subtle },
                        { value: 'strong', label: ts.opt.strong },
                      ]}
                      onHover={setInspectedNum}
                      onChange={(v) => onUpdateSettings({ bloomMode: v })}
                    />
                    <SegmentRow<DrawDistanceOption>
                      num={6}
                      label={ts.items[6].label}
                      value={settings.drawDistance}
                      options={[
                        { value: 700, label: '700 M' },
                        { value: 1150, label: '1150 M' },
                        { value: 1600, label: '1600 M' },
                      ]}
                      onHover={setInspectedNum}
                      onChange={(v) => onUpdateSettings({ drawDistance: v })}
                    />
                  </OptionGroup>
                </>
              )}

              {tab === 'camera' && (
                <>
                  <OptionGroup title="OPTICS & FOV">
                    <SliderRow
                      num={8}
                      label={ts.items[8].label}
                      min={50}
                      max={72}
                      step={1}
                      value={settings.baseFov}
                      display={`${settings.baseFov}°`}
                      onHover={setInspectedNum}
                      onChange={(v) => onUpdateSettings({ baseFov: v })}
                    />
                    <ToggleRow
                      num={9}
                      label={ts.items[9].label}
                      checked={settings.dynamicFov}
                      onLabel={t.common.on}
                      offLabel={t.common.off}
                      onHover={setInspectedNum}
                      onChange={(checked) => onUpdateSettings({ dynamicFov: checked })}
                    />
                    <SegmentRow<CameraPerspective>
                      num={10}
                      label={ts.items[10].label}
                      value={settings.cameraMode}
                      options={[
                        { value: 'chase', label: ts.opt.camChase },
                        { value: 'cockpit', label: ts.opt.camCockpit },
                        { value: 'dash', label: ts.opt.camDash },
                        { value: 'hood', label: ts.opt.camHood },
                        { value: 'bumper', label: ts.opt.camBumper },
                        { value: 'tv', label: ts.opt.camTv },
                      ]}
                      onHover={setInspectedNum}
                      onChange={(v) => onUpdateSettings({ cameraMode: v })}
                    />
                  </OptionGroup>

                  <OptionGroup title="POST-FX & PARTICLES">
                    <SliderRow
                      num={7}
                      label={ts.items[7].label}
                      min={0}
                      max={1}
                      step={0.05}
                      value={settings.motionBlurIntensity}
                      display={`${Math.round(settings.motionBlurIntensity * 100)}%`}
                      onHover={setInspectedNum}
                      onChange={(v) => onUpdateSettings({ motionBlurIntensity: v })}
                    />
                    <SegmentRow<ParticleQuality>
                      num={11}
                      label={ts.items[11].label}
                      value={settings.particleQuality}
                      options={[
                        { value: 'off', label: t.common.off },
                        { value: 'normal', label: ts.opt.normal },
                        { value: 'high', label: ts.opt.high },
                      ]}
                      onHover={setInspectedNum}
                      onChange={(v) => onUpdateSettings({ particleQuality: v })}
                    />
                  </OptionGroup>
                </>
              )}

              {tab === 'driving' && (
                <>
                  <OptionGroup title="HANDLING & CONTROLS">
                    <SliderRow
                      num={12}
                      label={ts.items[12].label}
                      min={0.75}
                      max={1.35}
                      step={0.05}
                      value={settings.steerSensitivity}
                      display={`${Math.round(settings.steerSensitivity * 100)}%`}
                      onHover={setInspectedNum}
                      onChange={(v) => onUpdateSettings({ steerSensitivity: v })}
                    />
                    <SliderRow
                      num={13}
                      label={ts.items[13].label}
                      min={0.80}
                      max={1.35}
                      step={0.05}
                      value={settings.brakePower}
                      display={`${Math.round(settings.brakePower * 100)}%`}
                      onHover={setInspectedNum}
                      onChange={(v) => onUpdateSettings({ brakePower: v })}
                    />
                    <SegmentRow<TransmissionMode>
                      num={16}
                      label={ts.items[16].label}
                      value={settings.transmission}
                      options={[
                        { value: 'auto', label: ts.opt.auto },
                        { value: 'manual', label: ts.opt.manual },
                      ]}
                      onHover={setInspectedNum}
                      onChange={(v) => onUpdateSettings({ transmission: v })}
                    />
                  </OptionGroup>

                  <OptionGroup title="OPPONENTS & TRACK AI">
                    <SegmentRow<AiDifficulty>
                      num={14}
                      label={ts.items[14].label}
                      value={settings.aiDifficulty}
                      options={[
                        { value: 'easy', label: t.difficulty.easy },
                        { value: 'medium', label: t.difficulty.medium },
                        { value: 'pro', label: t.difficulty.pro },
                      ]}
                      onHover={setInspectedNum}
                      onChange={(v) => onUpdateSettings({ aiDifficulty: v })}
                    />
                    <ToggleRow
                      num={15}
                      label={ts.items[15].label}
                      checked={settings.glbCircuitAiEnabled}
                      onLabel={t.common.on}
                      offLabel={t.common.off}
                      onHover={setInspectedNum}
                      onChange={(checked) => onUpdateSettings({ glbCircuitAiEnabled: checked })}
                    />
                  </OptionGroup>

                  <OptionGroup title={ts.liveAssists}>
                    <div className="settings-row-card rounded-lg bg-[#10131a]/95 border border-white/[0.07] p-3 grid grid-cols-3 gap-2">
                      {(['abs', 'tcs', 'esc'] as const).map((k) => {
                        const active = assists[k];
                        return (
                          <button
                            key={k}
                            type="button"
                            onClick={() => onToggleAssist(k)}
                            className={`settings-action-btn py-2 px-3 rounded-md text-[10.5px] font-mono-tech font-semibold uppercase tracking-wider border cursor-pointer ${
                              active
                                ? 'bg-emerald-500/14 border-emerald-400/50 text-emerald-300'
                                : 'bg-[#080a0e] border-white/[0.08] text-white/45'
                            }`}
                          >
                            {k.toUpperCase()}: {active ? t.common.on : t.common.off}
                          </button>
                        );
                      })}
                    </div>
                  </OptionGroup>
                </>
              )}

              {tab === 'audio' && (
                <>
                  <OptionGroup title="SOUND ENGINE">
                    <SliderRow
                      num={17}
                      label={ts.items[17].label}
                      min={0}
                      max={1}
                      step={0.05}
                      value={settings.masterVolume}
                      display={`${Math.round(settings.masterVolume * 100)}%`}
                      onHover={setInspectedNum}
                      onChange={(v) => onUpdateSettings({ masterVolume: v })}
                    />
                  </OptionGroup>

                  <OptionGroup title="TELEMETRY & HUD">
                    <ToggleRow
                      num={18}
                      label={ts.items[18].label}
                      checked={settings.racingLineEnabled}
                      onLabel={t.common.on}
                      offLabel={t.common.off}
                      onHover={setInspectedNum}
                      onChange={(checked) => onUpdateSettings({ racingLineEnabled: checked })}
                    />
                    <ToggleRow
                      num={19}
                      label={ts.items[19].label}
                      checked={settings.showFpsCounter}
                      onLabel={t.common.on}
                      offLabel={t.common.off}
                      onHover={setInspectedNum}
                      onChange={(checked) => onUpdateSettings({ showFpsCounter: checked })}
                    />
                    <SegmentRow<SpeedUnit>
                      num={20}
                      label={ts.items[20].label}
                      value={settings.speedUnit}
                      options={[
                        { value: 'kmh', label: 'KM/H' },
                        { value: 'mph', label: 'MPH' },
                      ]}
                      onHover={setInspectedNum}
                      onChange={(v) => onUpdateSettings({ speedUnit: v })}
                    />
                  </OptionGroup>

                  {/* Language selector stored separately so GAME_SETTINGS_COUNT stays strictly 20 */}
                  {onSelectLanguage && (
                    <OptionGroup title={t.common.language}>
                      <div className="settings-row-card rounded-lg bg-[#10131a]/95 border border-white/[0.07] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <span className="text-[11px] font-mono-tech font-semibold uppercase tracking-[0.08em] text-white/90">
                          {t.common.language}
                        </span>
                        <div className="p-1 rounded-md bg-[#080a0e] border border-white/[0.06] inline-flex flex-wrap gap-0.5">
                          {LANGUAGES.map((lang) => {
                            const active = lang.code === language;
                            return (
                              <button
                                key={lang.code}
                                type="button"
                                onClick={() => onSelectLanguage(lang.code)}
                                title={lang.nativeName}
                                className={`settings-seg-btn px-2.5 py-1 rounded-[5px] text-[10px] font-mono-tech font-semibold uppercase tracking-wider border cursor-pointer ${
                                  active
                                    ? 'bg-[#1c212c] border-white/35 text-white'
                                    : 'border-transparent text-white/45'
                                }`}
                              >
                                {lang.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </OptionGroup>
                  )}
                </>
              )}
            </div>
          </section>

          {/* RIGHT INSPECTOR COLUMN */}
          <aside className="hidden lg:flex flex-col justify-between bg-[#090b0f] border-l border-white/[0.07] p-5 min-h-0">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono-tech uppercase tracking-[0.2em] text-white/45">
                  INSPECTOR
                </span>
                <span className="w-2 h-2 rounded-full bg-[#e11d2e] shadow-[0_0_8px_rgba(225,29,46,0.9)]" />
              </div>

              {/* Miniature Live Telemetry SVG Chart */}
              <div className="mt-4 p-3 rounded-lg bg-[#06080c] border border-white/[0.07]">
                <svg viewBox="0 0 180 76" className="w-full h-[76px]" fill="none" aria-hidden="true">
                  <g stroke="rgba(255,255,255,0.05)" strokeWidth="1">
                    <line x1="0" y1="20" x2="180" y2="20" />
                    <line x1="0" y1="40" x2="180" y2="40" />
                    <line x1="0" y1="60" x2="180" y2="60" />
                    <line x1="45" y1="0" x2="45" y2="76" />
                    <line x1="90" y1="0" x2="90" y2="76" />
                    <line x1="135" y1="0" x2="135" y2="76" />
                  </g>
                  <text
                    x="6"
                    y="14"
                    fill="rgba(255,255,255,0.38)"
                    fontSize="8"
                    fontFamily="JetBrains Mono, monospace"
                    letterSpacing="0.12em"
                  >
                    {chartLabel}
                  </text>
                  <path
                    d={
                      tab === 'graphics'
                        ? 'M 10 62 L 42 42 L 78 46 L 116 28 L 146 24 L 170 30'
                        : tab === 'camera'
                          ? 'M 10 58 Q 62 56, 98 32 T 170 20'
                          : tab === 'driving'
                            ? 'M 10 60 L 54 36 L 96 42 L 138 22 L 170 24'
                            : 'M 10 50 L 34 30 L 56 52 L 82 26 L 108 46 L 136 22 L 170 38'
                    }
                    stroke="#e11d2e"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle
                    cx={tab === 'graphics' ? 146 : tab === 'camera' ? 98 : tab === 'driving' ? 138 : 136}
                    cy={tab === 'graphics' ? 24 : tab === 'camera' ? 32 : tab === 'driving' ? 22 : 22}
                    r="3.5"
                    fill="#ffffff"
                    stroke="#e11d2e"
                    strokeWidth="2"
                  />
                </svg>
              </div>

              <div className="mt-5">
                <div className="text-[9.5px] font-mono-tech uppercase tracking-[0.18em] text-white/35">
                  {impact.group}
                </div>
                <h4 className="font-rajdhani font-bold text-[18px] uppercase tracking-[0.06em] text-white leading-snug mt-1">
                  {inspectedItem.label}
                </h4>
                <p className="text-[11.5px] leading-relaxed text-white/55 mt-2">
                  {inspectedItem.desc}
                </p>
              </div>

              <div className="mt-5">
                <div className="text-[9.5px] font-mono-tech uppercase tracking-[0.18em] text-white/35 mb-2">
                  SYSTEM IMPACT
                </div>
                <span
                  className={`inline-flex items-center gap-2 px-3 py-1 rounded-full border text-[10px] font-mono-tech font-semibold uppercase tracking-[0.1em] ${impactTone.pill}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${impactTone.dot}`} />
                  <span>{impact.badge}</span>
                </span>
              </div>
            </div>

            <p className="text-[9.5px] font-mono-tech uppercase tracking-[0.12em] leading-relaxed text-white/28 pt-4 border-t border-white/[0.06]">
              HOVER ANY OPTION TO INSPECT TELEMETRY &amp; HARDWARE IMPACT
            </p>
          </aside>
        </div>

        {/* BOTTOM FOOTER BAR */}
        <footer className="px-5 py-3.5 border-t border-white/[0.07] bg-[#07090d] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-3.5">
            <span className="inline-flex items-center gap-2 text-[10px] font-mono-tech uppercase tracking-[0.14em] text-white/60">
              <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]" />
              <span>{ts.savedNote}</span>
            </span>
            <span className="hidden sm:block w-px h-4 bg-white/12" />
            <button
              type="button"
              onClick={onResetSettings}
              className="settings-action-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-white/[0.12] bg-white/[0.03] hover:bg-white/[0.07] text-[10px] font-mono-tech font-semibold uppercase tracking-[0.12em] text-white/65 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t.common.defaults}</span>
            </button>
          </div>

          <div className="cta-wrap shrink-0">
            <button
              type="button"
              data-settings-close="true"
              onClick={onClose}
              className="cta-btn px-7 py-2.5 text-white font-rajdhani font-bold text-[15px] uppercase tracking-[0.16em] flex items-center gap-2.5 cursor-pointer"
            >
              <span>{t.common.done}</span>
              <span className="font-mono-tech text-[9px] font-semibold tracking-[0.12em] px-1.5 py-0.5 rounded bg-black/30 border border-white/20 text-white/85">
                ESC
              </span>
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};

interface OptionGroupProps {
  title: string;
  children: React.ReactNode;
}

const OptionGroup: React.FC<OptionGroupProps> = ({ title, children }) => (
  <div className="space-y-2">
    <div className="flex items-center gap-3">
      <span className="text-[9.5px] font-mono-tech uppercase tracking-[0.18em] text-white/40 shrink-0">
        {title}
      </span>
      <span className="flex-1 h-px bg-white/[0.06]" />
    </div>
    <div className="space-y-2">{children}</div>
  </div>
);

interface SegmentRowProps<T extends string | number> {
  num: number;
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onHover: (num: number) => void;
  onChange: (value: T) => void;
}

function SegmentRow<T extends string | number>({
  num,
  label,
  value,
  options,
  onHover,
  onChange,
}: SegmentRowProps<T>) {
  return (
    <div
      onMouseEnter={() => onHover(num)}
      onFocus={() => onHover(num)}
      className="settings-row-card rounded-lg bg-[#10131a]/95 border border-white/[0.07] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
    >
      <span className="text-[11px] font-mono-tech font-semibold uppercase tracking-[0.08em] text-white/90">
        {label}
      </span>
      <div className="p-1 rounded-md bg-[#080a0e] border border-white/[0.06] inline-flex flex-wrap gap-0.5 shrink-0">
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={String(opt.value)}
              type="button"
              onClick={() => {
                onHover(num);
                onChange(opt.value);
              }}
              className={`settings-seg-btn px-3 py-1 rounded-[5px] text-[10px] font-mono-tech font-semibold uppercase tracking-[0.08em] border cursor-pointer ${
                active
                  ? 'bg-[#1c212c] border-white/35 text-white'
                  : 'border-transparent text-white/45'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface ToggleRowProps {
  num: number;
  label: string;
  checked: boolean;
  onLabel: string;
  offLabel: string;
  onHover: (num: number) => void;
  onChange: (checked: boolean) => void;
}

const ToggleRow: React.FC<ToggleRowProps> = ({
  num,
  label,
  checked,
  onLabel,
  offLabel,
  onHover,
  onChange,
}) => (
  <div
    onMouseEnter={() => onHover(num)}
    onFocus={() => onHover(num)}
    className="settings-row-card rounded-lg bg-[#10131a]/95 border border-white/[0.07] px-4 py-3 flex items-center justify-between gap-3"
  >
    <span className="text-[11px] font-mono-tech font-semibold uppercase tracking-[0.08em] text-white/90">
      {label}
    </span>
    <div className="p-1 rounded-md bg-[#080a0e] border border-white/[0.06] inline-flex gap-0.5 shrink-0">
      <button
        type="button"
        onClick={() => {
          onHover(num);
          onChange(false);
        }}
        className={`settings-seg-btn px-3 py-1 rounded-[5px] text-[10px] font-mono-tech font-semibold uppercase tracking-[0.08em] border cursor-pointer ${
          !checked
            ? 'bg-[#1c212c] border-white/35 text-white'
            : 'border-transparent text-white/45'
        }`}
      >
        {offLabel}
      </button>
      <button
        type="button"
        onClick={() => {
          onHover(num);
          onChange(true);
        }}
        className={`settings-seg-btn px-3 py-1 rounded-[5px] text-[10px] font-mono-tech font-semibold uppercase tracking-[0.08em] border cursor-pointer ${
          checked
            ? 'bg-[#e11d2e]/20 border-[#f43f5e]/60 text-white shadow-[0_0_10px_rgba(225,29,46,0.28)]'
            : 'border-transparent text-white/45'
        }`}
      >
        {onLabel}
      </button>
    </div>
  </div>
);

interface SliderRowProps {
  num: number;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  display: string;
  onHover: (num: number) => void;
  onChange: (value: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  num,
  label,
  min,
  max,
  step,
  value,
  display,
  onHover,
  onChange,
}) => {
  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(0.0001, max - min)) * 100));
  return (
    <div
      onMouseEnter={() => onHover(num)}
      onFocus={() => onHover(num)}
      className="settings-row-card rounded-lg bg-[#10131a]/95 border border-white/[0.07] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <span className="text-[11px] font-mono-tech font-semibold uppercase tracking-[0.08em] text-white/90">
        {label}
      </span>
      <div className="flex items-center gap-3.5 sm:min-w-[230px] justify-end">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => {
            onHover(num);
            onChange(Number(e.target.value));
          }}
          className="settings-slider flex-1 w-32 sm:w-40"
          style={{
            background: `linear-gradient(90deg, #e11d2e 0%, #e11d2e ${pct}%, rgba(255,255,255,0.12) ${pct}%, rgba(255,255,255,0.12) 100%)`,
          }}
        />
        <span className="w-11 text-right font-mono-tech font-bold text-[11px] text-white tabular-nums">
          {display}
        </span>
      </div>
    </div>
  );
};
