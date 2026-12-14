# Performance and stability

Measured on the development machine on 13 December 2026: headless Proscenium on an AMD integrated GPU, one 1920×1080 output at 60 Hz, the imported GNOME profile, Node 24. The compositor and its Node director were sampled with `pidstat` for five seconds after each scenario settled. Frame costs came from `PROSCENIUM_FRAME_LOG=1` during a workspace slide and the overview opening.

## Settled cost

| Scenario | Compositor CPU | Director CPU | Compositor RSS | Director RSS |
|---|---:|---:|---:|---:|
| Empty desktop | 0.2% | 0.2% | 130 MiB | 116 MiB |
| Two tiled terminals | 0.0% | 0.0% | 138 MiB | 117 MiB |
| Same windows, empty workspace active | 0.0% | 0.0% | 138 MiB | 118 MiB |
| Overview, two window previews | 0.0% | 0.0% | 139 MiB | 118 MiB |

`0.0%` is what `pidstat` reports below half a percent of one core; it does not mean zero wakeups. The compositor's RSS grows by about 8 MiB when two clients map and stays there while they are hidden. The director adds about 2 MiB of live state for the same windows. A hidden workspace costs no measurable extra CPU compared with showing the same windows.

## Frame cost

Forty-two frames were drawn while a workspace slid in and the overview opened:

| Measure | p50 | p95 | max |
|---|---:|---:|---:|
| Frame total | 16.0 ms | 31.9 ms | 31.9 ms |
| Building the scene | 0.1 ms | 0.4 ms | — |
| Drawing | 0.9 ms | 2.4 ms | — |

The 16 ms median is the 60 Hz output cadence; one frame in twenty took two refresh intervals. No frame exceeded the compositor's 50 ms slow-frame threshold, and none were dropped in the damage-checked runs.

## What these numbers leave out

- GPU utilization, memory bandwidth, power draw and display scanout, which need a real seat and a sampling GPU.
- Input latency from a device event to a presented frame.
- The cost of applications themselves; only `foot` windows and the desktop were involved.
- Longer sessions, repeated overview entries, video playback, fractional scaling and mixed refresh rates.
- Remote streaming, screen sharing and XWayland client cost.

The first two bullets need the hardware checks below.

## Recovery

The compositor now starts the director again if it exits, after one second, at most five times in a row; a run that lasted more than ten seconds resets that count. Clients, their surfaces and their committed state stay in the compositor while the world is rebuilt, so a crash costs the desktop chrome and its in-memory state, not the windows. A session that ends through logout is not restarted.

Headless drives verify:

- `tests/recovery-smoke.sh`: a terminal keeps its input and the desktop returns with the same window after `SIGKILL` to the director.
- `sh tests/lock-smoke.sh restart`: the session stays locked through the same crash; the rebuilt world locks again and keyboard input stays away from the client. The compositor never unlocks on its own.
- `tests/xwayland-smoke.sh`: an X11 client maps, is managed and closes.

## Still needs a real seat

- Lock and unlock with the account's PAM password, including a wrong password and the delay.
- PolicyKit prompts from a privileged action; the dialog is verified only with a simulated request.
- Suspend, resume and lock-on-suspend through logind.
- Monitor hotplug, fractional scaling and mixed refresh rates.
- Touchpad gestures, keyboard layouts, input methods and accessibility tools.
- Live PipeWire screen sharing and the portal picker against a real client.
- A full working day in the standalone GDM session, then logout.

Reproduce with `scripts/measure-desktop` and `measure-frames` from the same directory.
