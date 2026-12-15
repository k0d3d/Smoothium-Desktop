/*
 * Screen sharing transport and the desktop portal's global shortcut backend,
 * served by a thread of its own on the session bus. Screen sharing keeps one
 * PipeWire stream per running share; what to share and its pixels are the
 * owner's business (`share.c`). Shortcut triggers are matched by the owner's
 * input code and arrive here as queued activations. This module never touches
 * GL or the scene. The owner thread never blocks on it: requests arrive as
 * events behind an eventfd, answers, frames and activations leave as queued
 * commands. With no share running nothing wakes, and PipeWire is only
 * connected while a stream exists.
 *
 * Install `data/smoothium.portal` and `data/smoothium-portals.conf` so the
 * portal frontend routes ScreenCast and GlobalShortcuts here (see
 * `data/README.md`).
 */
#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define SCREENCAST_BUS_NAME "org.freedesktop.impl.portal.desktop.smoothium"
/* Largest stream; larger sources should be scaled down to fit. */
#define SCREENCAST_MAX_WIDTH 3840
#define SCREENCAST_MAX_HEIGHT 2160

/* Trigger modifiers, numbered as the compositor's `enum modifier` numbers them. */
#define SCREENCAST_MOD_SHIFT (1u << 0)
#define SCREENCAST_MOD_CONTROL (1u << 1)
#define SCREENCAST_MOD_ALT (1u << 2)
#define SCREENCAST_MOD_LOGO (1u << 3)

/* A bound global shortcut, as the input code knows it while a key is held. */
struct screencast_shortcut {
    char session[256];
    char id[256];
};

/* Portal source types, also the bits of a request's `sources`. */
enum screencast_source {
    SCREENCAST_MONITOR = 1,
    SCREENCAST_WINDOW = 2,
};

/* Portal cursor modes (org.freedesktop.portal.ScreenCast AvailableCursorModes). */
enum screencast_cursor_mode {
    SCREENCAST_CURSOR_HIDDEN = 1,
    SCREENCAST_CURSOR_EMBEDDED = 2,
    SCREENCAST_CURSOR_METADATA = 4,
};

enum screencast_event_type {
    /* A client asks to share one of `sources`: screencast_accept or screencast_close it. */
    SCREENCAST_EVENT_REQUEST,
    /* The share ended (client, portal, PipeWire, a refusal or screencast_close); forget its id. */
    SCREENCAST_EVENT_CLOSED,
    /* A consumer started reading the stream; send a frame now even if the source is still. */
    SCREENCAST_EVENT_STREAMING,
    /* No consumer reads the stream any more; frames may stop until it streams again. */
    SCREENCAST_EVENT_PAUSED,
};

struct screencast_event {
    enum screencast_event_type type;
    uint32_t id;
    /* SCREENCAST_MONITOR and/or SCREENCAST_WINDOW: what the client accepts. */
    uint32_t sources;
    /* One of enum screencast_cursor_mode selected by the client. */
    uint32_t cursor_mode;
    /* The requesting application's id as the portal knows it; often empty. */
    char app[256];
};

struct screencast;

/*
 * Start the bridge thread, which owns SCREENCAST_BUS_NAME on the session bus and
 * serves the portal. Returns at once; a bus that is missing or a name owned by
 * someone else is logged by the thread, and then no request ever arrives. NULL
 * only when the thread could not start.
 */
struct screencast *screencast_create(void);

/* Close every share (clients see their sessions close), release the bus name, join the thread. */
void screencast_destroy(struct screencast *screencast);

/* Readable while events wait; watch it in the event loop and drain with screencast_next_event. */
int screencast_get_fd(struct screencast *screencast);

/* Take the oldest event into *EVENT. False when none is left; call until it is. */
bool screencast_next_event(struct screencast *screencast, struct screencast_event *event);

/*
 * Grant request ID a WIDTH x HEIGHT stream (at most SCREENCAST_MAX_*) of SOURCE,
 * which must be one of the request's sources; a monitor reports its layout
 * position X, Y to the client, a window ignores them. An answer the request does
 * not allow refuses it instead. The client's Start returns once PipeWire exported
 * the stream; until the first frame arrives it shows black.
 */
void screencast_accept(struct screencast *screencast, uint32_t id, enum screencast_source source,
                       int32_t x, int32_t y, uint32_t width, uint32_t height);

/* Refuse request ID or stop its stream; the client sees its session close. */
void screencast_close(struct screencast *screencast, uint32_t id);

/*
 * Send share ID the frame in *PIXELS: WIDTH x HEIGHT RGBA pixels (bytes R, G, B, A;
 * top row first, rows packed) in a malloc'd buffer, which the bridge takes,
 * leaving in *PIXELS a buffer of the same size for the next frame. A frame of
 * another size than the accepted one is dropped, and a frame still queued for the
 * same share is replaced. The stream repeats nothing by itself: consumers see a
 * new frame only when one is pushed or repeated.
 */
void screencast_push_frame(struct screencast *screencast, uint32_t id, uint8_t **pixels,
                           uint32_t width, uint32_t height);
/* Send share ID's last frame again, which keeps a still stream alive without a copy. */
void screencast_repeat_frame(struct screencast *screencast, uint32_t id);
/* Update cursor metadata (position in stream pixels and visibility) for share ID. */
void screencast_set_cursor(struct screencast *screencast, uint32_t id, int32_t x, int32_t y,
                           bool visible);

/*
 * Match a key press to the portal's bound shortcuts and emit Activated. KEYSYMS
 * are the key's names at the base layer, in the order input tried them, and
 * MODIFIERS is the same bit set as `enum modifier`. Fills *OUT with the session
 * and shortcut id when it matches, and the caller must pass it to
 * screencast_shortcut_release when the key goes up. False when no shortcut
 * matches. Never blocks for long: the shortcut table is behind a short lock.
 */
bool screencast_shortcut_press(struct screencast *screencast, uint32_t modifiers,
                               const char *const *keysyms, int count,
                               struct screencast_shortcut *out);

/* Emit Deactivated for a shortcut that screencast_shortcut_press activated. */
void screencast_shortcut_release(struct screencast *screencast,
                                 const struct screencast_shortcut *shortcut);
