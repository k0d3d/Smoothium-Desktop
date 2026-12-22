import { useEffect, useMemo, useState } from "react";
import { Group, Rect, Text } from "smoothium";
import { Icon, ScrollView } from "smoothium/ui";
import type { SurfaceProps } from "../../shell/Plugins.js";
import { ICON } from "./icons.js";
import { canStart, formatElapsed, formatFileSize, friendlyRecordingName } from "./state.js";
import {
  copyRecordingPath,
  deleteRecording,
  exportRecording,
  listRecordings,
  openInSystem,
  recordingsDir,
  setSelectingRegion,
  startRecording,
  stopRecording,
  togglePause,
  useElapsed,
  useLibraryVersion,
  useRecorder,
} from "./store.js";

const AUDIO_CHOICES = [
  { value: "system", label: "System", icon: ICON.speaker },
  { value: "mic", label: "Mic", icon: ICON.mic },
  { value: "both", label: "Both", icon: ICON.audioBoth },
  { value: "none", label: "Off", icon: ICON.audioOff },
] as const;

const ENCODER_LABEL: Record<string, string> = {
  auto: "Auto",
  hardware: "HW",
  software: "SW",
};

/** Redesigned Screen Recorder sheet: clean Record controls + full-featured Library. */
export function RecorderSheet({ tokens, Action, form, settings, setSetting, setHeight, close }: SurfaceProps) {
  const { color, hairline, radius, type } = tokens;
  const recorder = useRecorder();
  const elapsed = useElapsed(recorder);
  const libVer = useLibraryVersion();

  const [view, setView] = useState<"controls" | "library">("controls");
  const [trim, setTrim] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const library = useMemo(() => listRecordings(30), [libVer, view]);
  const recording = recorder.status === "recording" || recorder.status === "paused";
  const busy = recorder.status !== "idle" && !recording;
  const audio = String(settings.audio ?? "system");
  const source = String(settings.source ?? "monitor");
  const fps = Number(settings.fps ?? 30);
  const countdown = Number(settings.countdown ?? 3);
  const encoder = String(settings.encoder ?? "auto");

  const width = 344;
  const activeTabFill = form ? color.accent + "3F" : color.surfacePressed;

  // Compute exact dynamic height so the sheet fits tightly without dead space.
  const showBanner = recorder.status !== "idle" || !!recorder.error;
  const showLastCard = !recording && !!recorder.path;

  let controlsH = 48; // segmented tab bar (36) + 12 gap
  if (showBanner) controlsH += 58;
  controlsH += 90; // Capture target cards
  controlsH += 78; // Audio choices
  controlsH += 78; // Options bar
  controlsH += 54; // Primary CTA
  if (showLastCard) controlsH += 76;

  const libraryCardH = 72;
  const libraryGap = 8;
  const libraryContentH = library.length
    ? library.length * (libraryCardH + libraryGap) - libraryGap
    : 112;
  const libraryViewportH = Math.min(312, libraryContentH);
  const libraryH = 86 + libraryViewportH + 8;

  const totalHeight = view === "library" ? libraryH : controlsH;

  useEffect(() => {
    setHeight?.(totalHeight);
  }, [setHeight, totalHeight]);

  useEffect(() => {
    if (confirmDelete && !library.some(item => item.path === confirmDelete)) {
      setConfirmDelete(null);
    }
  }, [confirmDelete, library]);

  const cycleTrim = () => setTrim(t => (t === 0 ? 5 : t === 5 ? 15 : 0));

  const statusText = recording
    ? recorder.status === "paused" ? "Recording paused" : "Recording live"
    : recorder.status === "picking" ? "Select a display or window…"
    : recorder.status === "countdown" ? `Starting in ${recorder.countdown}s…`
    : recorder.status === "saving" ? "Finalizing MP4…"
    : recorder.status === "exporting" ? "Exporting clip…"
    : "Error";

  const statusDot = recorder.error
    ? color.danger
    : recorder.status === "paused"
      ? color.warning
      : recording
        ? color.danger
        : color.accent;

  let y = 48;

  return (
    <Group width={width} height={totalHeight}>
      {/* Top segmented switcher: Record | Library */}
      <Rect width={width} height={36} radius={radius.control} fill={color.surface} border={hairline}>
        {([
          ["controls", "Record", ICON.camera],
          ["library", library.length ? `Library (${library.length})` : "Library", ICON.videos],
        ] as const).map(([id, label, icon], i) => {
          const active = view === id;
          return (
            <Rect
              key={id}
              x={4 + i * 170}
              y={4}
              width={166}
              height={28}
              radius={radius.micro}
              fill={active ? activeTabFill : "transparent"}
              border={active ? { width: 1, color: color.accent } : undefined}
              cursor="pointer"
              onPointerDown={() => {
                setView(id);
                setConfirmDelete(null);
              }}
            >
              <Icon
                src={icon}
                size={14}
                x={36}
                y={7}
                tint={active ? color.accent : color.textSecondary}
                interactive={false}
              />
              <Text
                x={56}
                y={6}
                width={102}
                maxLines={1}
                {...type.caption}
                weight={active ? 600 : 500}
                color={active ? color.text : color.textSecondary}
                interactive={false}
              >
                {label}
              </Text>
            </Rect>
          );
        })}
      </Rect>

      {view === "library" ? (
        <>
          {/* Library toolbar */}
          <Text x={2} y={53} width={152} maxLines={1} {...type.caption} font={type.mono} color={color.textSecondary} interactive={false}>
            {library.length} {library.length === 1 ? "recording" : "recordings"}
          </Text>
          <Rect
            x={160}
            y={46}
            width={82}
            height={28}
            radius={radius.control}
            fill={trim > 0 ? activeTabFill : color.surface}
            border={trim > 0 ? { width: 1, color: color.accent } : hairline}
            cursor="pointer"
            onPointerDown={cycleTrim}
          >
            <Text y={6} width={82} align="center" {...type.micro} font={type.mono} color={color.text} interactive={false}>
              Trim +{trim}s
            </Text>
          </Rect>
          <Rect
            x={248}
            y={46}
            width={96}
            height={28}
            radius={radius.control}
            fill={color.surface}
            border={hairline}
            cursor="pointer"
            onPointerDown={() => openInSystem(recordingsDir)}
          >
            <Icon src={ICON.folder} size={13} x={10} y={7} tint={color.textSecondary} interactive={false} />
            <Text x={28} y={6} width={60} maxLines={1} {...type.micro} color={color.text} interactive={false}>
              Folder
            </Text>
          </Rect>

          {/* Scrollable recordings list */}
          <Group y={86} width={width} height={libraryViewportH}>
            {!library.length ? (
              <Rect width={width} height={112} radius={radius.container} fill={color.surface} border={hairline} interactive={false}>
                <Icon src={ICON.videos} size={24} x={Math.round((width - 24) / 2)} y={20} tint={color.textMuted} interactive={false} />
                <Text y={52} width={width} align="center" {...type.label} color={color.textSecondary} interactive={false}>
                  No recordings yet
                </Text>
                <Text y={74} width={width} align="center" {...type.caption} color={color.textMuted} interactive={false}>
                  Press Super+Alt+R or Start Recording to capture
                </Text>
              </Rect>
            ) : (
              <ScrollView width={width} height={libraryViewportH} bounces={false} contentStyle={{ height: libraryContentH + 4 }}>
                <Group width={width} height={libraryContentH}>
                  {library.map((item, i) => {
                    const cardY = i * (libraryCardH + libraryGap);
                    const armed = confirmDelete === item.path;
                    return (
                      <Rect
                        key={item.path}
                        y={cardY}
                        width={width}
                        height={libraryCardH}
                        radius={radius.container}
                        fill={color.surface}
                        border={armed ? { width: 1, color: color.danger } : hairline}
                      >
                        {/* Thumbnail / icon plate */}
                        <Rect x={8} y={8} width={32} height={32} radius={radius.micro} fill={color.surfacePressed} interactive={false}>
                          <Icon src={ICON.videoFile} size={16} x={8} y={8} tint={color.accent} interactive={false} />
                        </Rect>

                        {/* Friendly name & telemetry */}
                        <Text x={48} y={8} width={220} maxLines={1} {...type.label} color={color.text} interactive={false}>
                          {friendlyRecordingName(item.name)}
                        </Text>
                        <Text x={48} y={25} width={220} maxLines={1} {...type.micro} font={type.mono} color={color.textSecondary} interactive={false}>
                          {formatFileSize(item.bytes)}{item.annotations ? ` · ${item.annotations} notes` : ""}
                        </Text>

                        {/* Play button */}
                        <Rect
                          x={width - 68}
                          y={8}
                          width={28}
                          height={28}
                          radius={radius.micro}
                          fill={color.surfaceHover}
                          cursor="pointer"
                          onPointerDown={() => openInSystem(item.path)}
                        >
                          <Icon src={ICON.play} size={13} x={8} y={7} tint={color.text} interactive={false} />
                        </Rect>

                        {/* Two-step Delete button */}
                        <Rect
                          x={width - 36}
                          y={8}
                          width={28}
                          height={28}
                          radius={radius.micro}
                          fill={armed ? color.danger + "33" : color.surfaceHover}
                          border={armed ? { width: 1, color: color.danger } : undefined}
                          cursor="pointer"
                          onPointerDown={() => {
                            if (armed) {
                              setConfirmDelete(null);
                              deleteRecording(item.path);
                            } else {
                              setConfirmDelete(item.path);
                            }
                          }}
                        >
                          <Icon src={ICON.trash} size={13} x={7} y={7} tint={armed ? color.danger : color.textSecondary} interactive={false} />
                        </Rect>

                        {/* Bottom action strip */}
                        <Rect
                          x={8}
                          y={44}
                          width={64}
                          height={22}
                          radius={radius.micro}
                          fill={color.surfacePressed}
                          opacity={recorder.status === "idle" ? 1 : 0.45}
                          cursor={recorder.status === "idle" ? "pointer" : "default"}
                          onPointerDown={() => {
                            if (recorder.status === "idle") exportRecording("webm", trim, item.path);
                          }}
                        >
                          <Text y={4} width={64} align="center" {...type.micro} color={color.text} interactive={false}>
                            WebM
                          </Text>
                        </Rect>
                        <Rect
                          x={78}
                          y={44}
                          width={54}
                          height={22}
                          radius={radius.micro}
                          fill={color.surfacePressed}
                          opacity={recorder.status === "idle" ? 1 : 0.45}
                          cursor={recorder.status === "idle" ? "pointer" : "default"}
                          onPointerDown={() => {
                            if (recorder.status === "idle") exportRecording("gif", trim, item.path);
                          }}
                        >
                          <Text y={4} width={54} align="center" {...type.micro} color={color.text} interactive={false}>
                            GIF
                          </Text>
                        </Rect>
                        <Rect
                          x={138}
                          y={44}
                          width={84}
                          height={22}
                          radius={radius.micro}
                          fill={color.surfacePressed}
                          cursor="pointer"
                          onPointerDown={() => copyRecordingPath(item.path)}
                        >
                          <Icon src={ICON.copy} size={11} x={8} y={5} tint={color.textSecondary} interactive={false} />
                          <Text x={24} y={4} width={54} maxLines={1} {...type.micro} color={color.textSecondary} interactive={false}>
                            Copy path
                          </Text>
                        </Rect>
                        {armed && (
                          <Text x={228} y={47} width={108} align="end" {...type.micro} color={color.danger} interactive={false}>
                            Tap trash again
                          </Text>
                        )}
                      </Rect>
                    );
                  })}
                </Group>
              </ScrollView>
            )}
          </Group>
        </>
      ) : (
        <>
          {/* Live status or error banner (only shown when active/busy/error) */}
          {showBanner && (() => {
            const bannerY = y;
            y += 58;
            return (
              <Rect
                y={bannerY}
                width={width}
                height={48}
                radius={radius.container}
                fill={color.surface}
                border={
                  recorder.error
                    ? { width: 1, color: color.danger }
                    : recording
                      ? { width: 1, color: statusDot }
                      : hairline
                }
                interactive={false}
              >
                <Rect x={12} y={19} width={10} height={10} radius={radius.pill} fill={statusDot} interactive={false} />
                <Text x={30} y={8} width={220} maxLines={1} {...type.label} weight={600} color={color.text} interactive={false}>
                  {statusText}
                </Text>
                {recording && (
                  <Text x={256} y={8} width={76} align="end" {...type.label} font={type.mono} color={color.text} interactive={false}>
                    {formatElapsed(elapsed)}
                  </Text>
                )}
                <Text
                  x={30}
                  y={27}
                  width={width - 42}
                  maxLines={1}
                  {...type.micro}
                  font={recorder.error ? undefined : type.mono}
                  color={recorder.error ? color.danger : color.textSecondary}
                  interactive={false}
                >
                  {recorder.error || (recorder.path ? recorder.path.split("/").at(-1) : "Capture active")}
                </Text>
              </Rect>
            );
          })()}

          {/* Section 1: Capture target cards */}
          {(() => {
            const secY = y;
            y += 90;
            const tiles = [
              { id: "monitor", label: "Display", icon: ICON.display, active: source === "monitor", onPress: () => void setSetting?.("source", "monitor") },
              { id: "window", label: "Window", icon: ICON.window, active: source === "window", onPress: () => void setSetting?.("source", "window") },
              { id: "region", label: "Region…", icon: ICON.region, active: false, onPress: () => { close?.(); setSelectingRegion(true); } },
            ];
            return (
              <>
                <Text y={secY} width={width} {...type.caption} color={color.textSecondary} interactive={false}>
                  Capture
                </Text>
                {tiles.map((tile, i) => (
                  <Action
                    key={tile.id}
                    x={i * 117}
                    y={secY + 20}
                    width={110}
                    height={58}
                    active={tile.active}
                    disabled={!canStart(recorder)}
                    press={tile.onPress}
                  >
                    <Icon
                      src={tile.icon}
                      size={18}
                      x={46}
                      y={11}
                      tint={tile.active ? color.accent : color.textSecondary}
                      interactive={false}
                    />
                    <Text
                      y={35}
                      width={110}
                      align="center"
                      {...type.caption}
                      color={tile.active ? color.text : color.textSecondary}
                      interactive={false}
                    >
                      {tile.label}
                    </Text>
                  </Action>
                ))}
              </>
            );
          })()}

          {/* Section 2: Audio source */}
          {(() => {
            const secY = y;
            y += 78;
            return (
              <>
                <Text y={secY} width={width} {...type.caption} color={color.textSecondary} interactive={false}>
                  Audio
                </Text>
                {AUDIO_CHOICES.map((choice, i) => {
                  const active = audio === choice.value;
                  return (
                    <Action
                      key={choice.value}
                      x={1 + i * 87}
                      y={secY + 20}
                      width={81}
                      height={46}
                      active={active}
                      disabled={!canStart(recorder)}
                      press={() => void setSetting?.("audio", choice.value)}
                    >
                      <Icon
                        src={choice.icon}
                        size={15}
                        x={33}
                        y={7}
                        tint={active ? color.accent : color.textSecondary}
                        interactive={false}
                      />
                      <Text
                        y={25}
                        width={81}
                        align="center"
                        {...type.micro}
                        color={active ? color.text : color.textSecondary}
                        interactive={false}
                      >
                        {choice.label}
                      </Text>
                    </Action>
                  );
                })}
              </>
            );
          })()}

          {/* Section 3: Recording options */}
          {(() => {
            const secY = y;
            y += 78;
            const opts = [
              {
                label: "FRAME RATE",
                value: `${fps} fps`,
                onPress: () => void setSetting?.("fps", fps === 30 ? 60 : 30),
              },
              {
                label: "DELAY",
                value: `${countdown}s`,
                onPress: () => void setSetting?.("countdown", countdown === 0 ? 3 : countdown === 3 ? 5 : 0),
              },
              {
                label: "ENCODER",
                value: ENCODER_LABEL[encoder] ?? encoder,
                onPress: () => {
                  const order = ["auto", "hardware", "software"];
                  const next = order[(order.indexOf(encoder) + 1) % order.length]!;
                  void setSetting?.("encoder", next);
                },
              },
            ];
            return (
              <>
                <Text y={secY} width={width} {...type.caption} color={color.textSecondary} interactive={false}>
                  Options
                </Text>
                {opts.map((opt, i) => (
                  <Action
                    key={opt.label}
                    x={i * 117}
                    y={secY + 20}
                    width={110}
                    height={46}
                    disabled={!canStart(recorder)}
                    press={opt.onPress}
                  >
                    <Text y={7} width={110} align="center" {...type.micro} color={color.textMuted} interactive={false}>
                      {opt.label}
                    </Text>
                    <Text y={23} width={110} align="center" {...type.caption} font={type.mono} color={color.text} interactive={false}>
                      {opt.value}
                    </Text>
                  </Action>
                ))}
              </>
            );
          })()}

          {/* Primary CTA */}
          {(() => {
            const ctaY = y;
            y += 54;
            if (recording) {
              return (
                <>
                  <Rect
                    y={ctaY}
                    width={216}
                    height={46}
                    radius={radius.control}
                    fill={color.danger + "26"}
                    border={{ width: 1, color: color.danger }}
                    cursor="pointer"
                    onPointerDown={stopRecording}
                  >
                    <Icon src={ICON.stop} size={16} x={16} y={15} tint={color.danger} interactive={false} />
                    <Text x={42} y={14} width={160} {...type.label} weight={600} color={color.text} interactive={false}>
                      Stop & Save
                    </Text>
                  </Rect>
                  <Action x={224} y={ctaY} width={120} height={46} press={togglePause}>
                    <Icon
                      src={recorder.status === "paused" ? ICON.play : ICON.pause}
                      size={15}
                      x={16}
                      y={15}
                      tint={color.text}
                      interactive={false}
                    />
                    <Text x={38} y={14} width={74} {...type.label} color={color.text} interactive={false}>
                      {recorder.status === "paused" ? "Resume" : "Pause"}
                    </Text>
                  </Action>
                </>
              );
            }
            return (
              <Action
                y={ctaY}
                width={width}
                height={46}
                active={!busy}
                disabled={recorder.status === "saving" || recorder.status === "exporting"}
                press={() => {
                  if (!canStart(recorder)) stopRecording();
                  else {
                    close?.();
                    startRecording(settings);
                  }
                }}
              >
                <Rect x={14} y={17} width={12} height={12} radius={radius.pill} fill={color.danger} interactive={false} />
                <Text x={36} y={14} width={196} maxLines={1} {...type.label} weight={600} color={color.text} interactive={false}>
                  {recorder.status === "saving"
                    ? "Saving…"
                    : recorder.status === "exporting"
                      ? "Exporting…"
                      : busy
                        ? "Cancel"
                        : "Start Recording"}
                </Text>
                {!busy && (
                  <Rect x={width - 102} y={11} width={92} height={24} radius={radius.micro} fill={color.surfacePressed} border={hairline} interactive={false}>
                    <Text y={4} width={92} align="center" {...type.micro} font={type.mono} color={color.textSecondary} interactive={false}>
                      Super+Alt+R
                    </Text>
                  </Rect>
                )}
              </Action>
            );
          })()}

          {/* Last recording quick actions (only shown after a recording completes) */}
          {showLastCard && recorder.path && (
            <Rect y={y} width={width} height={68} radius={radius.container} fill={color.surface} border={hairline}>
              <Icon src={ICON.videoFile} size={15} x={10} y={10} tint={color.accent} interactive={false} />
              <Text x={32} y={9} width={220} maxLines={1} {...type.caption} color={color.text} interactive={false}>
                Last: {friendlyRecordingName(recorder.path.split("/").at(-1) || "recording")}
              </Text>
              {recorder.seconds !== undefined && (
                <Text x={252} y={9} width={44} align="end" {...type.micro} font={type.mono} color={color.textSecondary} interactive={false}>
                  {formatElapsed(recorder.seconds)}
                </Text>
              )}
              <Rect
                x={width - 36}
                y={6}
                width={28}
                height={24}
                radius={radius.micro}
                fill={color.surfaceHover}
                cursor="pointer"
                onPointerDown={() => openInSystem(recorder.path!)}
              >
                <Icon src={ICON.play} size={12} x={8} y={6} tint={color.text} interactive={false} />
              </Rect>

              <Rect
                x={10}
                y={36}
                width={72}
                height={24}
                radius={radius.micro}
                fill={color.surfacePressed}
                opacity={recorder.status === "idle" ? 1 : 0.45}
                cursor={recorder.status === "idle" ? "pointer" : "default"}
                onPointerDown={() => exportRecording("webm", trim)}
              >
                <Text y={5} width={72} align="center" {...type.micro} color={color.text} interactive={false}>
                  WebM
                </Text>
              </Rect>
              <Rect
                x={88}
                y={36}
                width={60}
                height={24}
                radius={radius.micro}
                fill={color.surfacePressed}
                opacity={recorder.status === "idle" ? 1 : 0.45}
                cursor={recorder.status === "idle" ? "pointer" : "default"}
                onPointerDown={() => exportRecording("gif", trim)}
              >
                <Text y={5} width={60} align="center" {...type.micro} color={color.text} interactive={false}>
                  GIF
                </Text>
              </Rect>
              <Rect
                x={154}
                y={36}
                width={84}
                height={24}
                radius={radius.micro}
                fill={trim > 0 ? activeTabFill : color.surfacePressed}
                border={trim > 0 ? { width: 1, color: color.accent } : undefined}
                cursor="pointer"
                onPointerDown={cycleTrim}
              >
                <Text y={5} width={84} align="center" {...type.micro} font={type.mono} color={color.text} interactive={false}>
                  Trim +{trim}s
                </Text>
              </Rect>
              <Rect
                x={244}
                y={36}
                width={90}
                height={24}
                radius={radius.micro}
                fill={color.surfacePressed}
                cursor="pointer"
                onPointerDown={() => copyRecordingPath(recorder.path!)}
              >
                <Icon src={ICON.copy} size={11} x={10} y={6} tint={color.textSecondary} interactive={false} />
                <Text x={26} y={5} width={58} maxLines={1} {...type.micro} color={color.textSecondary} interactive={false}>
                  Copy path
                </Text>
              </Rect>
            </Rect>
          )}
        </>
      )}
    </Group>
  );
}
