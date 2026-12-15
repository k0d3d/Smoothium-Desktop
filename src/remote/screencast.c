/*
 * The portal's ScreenCast backend and its PipeWire streams. Everything but the
 * public functions at the end runs on the bridge thread, which owns a
 * GMainContext, the bus connection and the PipeWire loop; the public functions
 * only queue commands and pop events under a short lock.
 */
#define _GNU_SOURCE
#include "remote/screencast.h"
/* Before GLib, which replaces util.h's MIN, MAX and CLAMP with its equivalent ones. */
#include "core/util.h"

#include <errno.h>
#include <gio/gio.h>
#include <glib-unix.h>
#include <pipewire/pipewire.h>
#include <spa/buffer/meta.h>
#include <spa/param/buffers.h>
#include <spa/param/video/format-utils.h>
#include <sys/eventfd.h>
#include <unistd.h>
#include <wlr/util/log.h>
#include <xkbcommon/xkbcommon.h>

#define PORTAL_PATH "/org/freedesktop/portal/desktop"
#define SESSION_PREFIX "/org/freedesktop/portal/desktop/session/"
#define FRONTEND "org.freedesktop.portal.Desktop"
#define SCREEN_CAST "org.freedesktop.impl.portal.ScreenCast"
#define GLOBAL_SHORTCUTS "org.freedesktop.impl.portal.GlobalShortcuts"
#define SESSION "org.freedesktop.impl.portal.Session"
#define REQUEST "org.freedesktop.impl.portal.Request"

/* Portal response codes. */
enum { RESPONSE_SUCCESS, RESPONSE_CANCELLED, RESPONSE_OTHER };

/*
 * Browsers prepare sessions while enumerating sources; those hold no pixels or
 * streams, so they have their own quota, bounded per client, apart from streams.
 */
#define MAX_PREPARED 128
#define MAX_PREPARED_PER_CLIENT 32
#define MAX_STREAMS 8

enum command_type {
    COMMAND_ACCEPT,
    COMMAND_CLOSE,
    COMMAND_FRAME,
    COMMAND_REPEAT,
    COMMAND_CURSOR,
    COMMAND_ACTIVATE,
    COMMAND_DEACTIVATE,
    COMMAND_QUIT
};

struct command {
    enum command_type type;
    uint32_t id;
    enum screencast_source source;
    int32_t x, y;
    uint32_t width, height;
    bool visible;
    /* COMMAND_FRAME: width * height * 4 bytes, tightly packed, from malloc. */
    uint8_t *pixels;
    /* COMMAND_ACTIVATE and COMMAND_DEACTIVATE: the bound shortcut's session path and id. */
    char *session, *shortcut;
};

struct session {
    struct screencast *screencast;
    struct session *next;
    gint references;
    uint32_t id, types, cursor_mode;
    enum screencast_source source;
    uint32_t width, height;
    int32_t x, y;
    uint32_t video_format;
    int32_t cursor_x, cursor_y;
    bool cursor_visible, cursor_sent;
    /* Object path, the frontend that created it, the client it serves, the app. */
    char *path, *sender, *client, *app;
    guint registration, request_registration;
    /* STARTING once Start was called, STARTED once it was answered. */
    bool selected, closed, starting, started;
    /* Start, answered once the stream has a node or the session closes. */
    GDBusMethodInvocation *invocation;
    struct pw_stream *stream;
    struct spa_hook listener;
    /* The latest frame, width * height * 4 bytes, sent on every process. */
    uint8_t *pixels;
};

/* One shortcut bound through the portal; the compositor's input code matches it. */
struct shortcut {
    struct shortcut *next;
    char *id, *description, *trigger, *key;
    uint32_t modifiers;
};

struct shortcut_session {
    struct screencast *screencast;
    struct shortcut_session *next;
    gint references;
    char *path, *sender, *app;
    guint registration;
    struct shortcut *shortcuts;
};

struct screencast {
    GThread *thread;
    GMainContext *context;
    GMainLoop *loop;
    /* Guards events, commands and spares. */
    GMutex lock;
    GQueue events, commands;
    /* Frame commands whose buffers come back for the next frame of their size. */
    GQueue spares;
    int event_fd, command_fd;

    /* The bridge thread's own. */
    GDBusConnection *bus;
    GDBusNodeInfo *info;
    guint registration, shortcuts_registration, watch;
    GSource *commands_source, *pipewire_source;
    struct pw_loop *pw_loop;
    struct pw_context *pw_context;
    struct pw_core *core;
    struct session *sessions;
    /* Global shortcut sessions; their shortcuts are guarded by `lock` too. */
    struct shortcut_session *shortcut_sessions;
    uint32_t next_id;
};

static const char introspection[] =
    "<node>"
    "<interface name='" SCREEN_CAST "'>"
    "<property name='version' type='u' access='read'/>"
    "<property name='AvailableSourceTypes' type='u' access='read'/>"
    "<property name='AvailableCursorModes' type='u' access='read'/>"
    "<method name='CreateSession'>"
    "<arg type='o' direction='in'/><arg type='o' direction='in'/>"
    "<arg type='s' direction='in'/><arg type='a{sv}' direction='in'/>"
    "<arg type='u' direction='out'/><arg type='a{sv}' direction='out'/>"
    "</method>"
    "<method name='SelectSources'>"
    "<arg type='o' direction='in'/><arg type='o' direction='in'/>"
    "<arg type='s' direction='in'/><arg type='a{sv}' direction='in'/>"
    "<arg type='u' direction='out'/><arg type='a{sv}' direction='out'/>"
    "</method>"
    "<method name='Start'>"
    "<arg type='o' direction='in'/><arg type='o' direction='in'/>"
    "<arg type='s' direction='in'/><arg type='s' direction='in'/>"
    "<arg type='a{sv}' direction='in'/>"
    "<arg type='u' direction='out'/><arg type='a{sv}' direction='out'/>"
    "</method>"
    "</interface>"
    "<interface name='" SESSION "'>"
    "<property name='version' type='u' access='read'/>"
    "<method name='Close'/>"
    "<signal name='Closed'/>"
    "</interface>"
    "<interface name='" REQUEST "'><method name='Close'/></interface>"
    "<interface name='" GLOBAL_SHORTCUTS "'>"
    "<property name='version' type='u' access='read'/>"
    "<method name='CreateSession'>"
    "<arg type='o' direction='in'/><arg type='o' direction='in'/>"
    "<arg type='s' direction='in'/><arg type='a{sv}' direction='in'/>"
    "<arg type='u' direction='out'/><arg type='a{sv}' direction='out'/>"
    "</method>"
    "<method name='BindShortcuts'>"
    "<arg type='o' direction='in'/><arg type='o' direction='in'/>"
    "<arg type='a(sa{sv})' direction='in'/>"
    "<arg type='s' direction='in'/><arg type='a{sv}' direction='in'/>"
    "<arg type='u' direction='out'/><arg type='a{sv}' direction='out'/>"
    "</method>"
    "<method name='ListShortcuts'>"
    "<arg type='o' direction='in'/><arg type='o' direction='in'/>"
    "<arg type='a{sv}' direction='in'/>"
    "<arg type='u' direction='out'/><arg type='a{sv}' direction='out'/>"
    "</method>"
    "<signal name='Activated'>"
    "<arg type='o'/><arg type='s'/><arg type='t'/><arg type='a{sv}'/>"
    "</signal>"
    "<signal name='Deactivated'>"
    "<arg type='o'/><arg type='s'/><arg type='t'/><arg type='a{sv}'/>"
    "</signal>"
    "<signal name='ShortcutsChanged'>"
    "<arg type='o'/><arg type='a(sa{sv})'/>"
    "</signal>"
    "</interface>"
    "</node>";

static void respond(GDBusMethodInvocation *invocation, uint32_t code) {
    GVariantBuilder results;
    g_variant_builder_init(&results, G_VARIANT_TYPE_VARDICT);
    g_dbus_method_invocation_return_value(invocation, g_variant_new("(ua{sv})", code, &results));
}

static struct session *session_ref(struct session *session) {
    g_atomic_int_inc(&session->references);
    return session;
}

static void session_unref(void *data) {
    struct session *session = data;
    if (!g_atomic_int_dec_and_test(&session->references)) {
        return;
    }
    free(session->path);
    free(session->sender);
    free(session->client);
    free(session->app);
    free(session->pixels);
    free(session);
}

static void post_event(struct session *session, enum screencast_event_type type) {
    struct screencast *screencast = session->screencast;
    struct screencast_event *event = xcalloc(1, sizeof(*event));
    event->type = type;
    event->id = session->id;
    event->sources = session->types;
    event->cursor_mode = session->cursor_mode;
    g_strlcpy(event->app, session->app, sizeof(event->app));
    g_mutex_lock(&screencast->lock);
    g_queue_push_tail(&screencast->events, event);
    g_mutex_unlock(&screencast->lock);
    if (eventfd_write(screencast->event_fd, 1) < 0 && errno != EAGAIN) {
        wlr_log_errno(WLR_ERROR, "Screen sharing could not notify the compositor");
    }
}

static void free_command(void *data) {
    struct command *command = data;
    free(command->pixels);
    free(command->session);
    free(command->shortcut);
    free(command);
}

static void free_spares(struct screencast *screencast) {
    g_mutex_lock(&screencast->lock);
    g_queue_clear_full(&screencast->spares, free_command);
    g_mutex_unlock(&screencast->lock);
}

/* PipeWire is connected only while a stream exists, so an idle bridge holds no client. */
static void pipewire_disconnect(struct screencast *screencast) {
    if (screencast->pipewire_source) {
        g_source_destroy(screencast->pipewire_source);
        g_clear_pointer(&screencast->pipewire_source, g_source_unref);
    }
    if (screencast->core) {
        pw_core_disconnect(screencast->core);
        screencast->core = NULL;
    }
    if (screencast->pw_context) {
        pw_context_destroy(screencast->pw_context);
        screencast->pw_context = NULL;
    }
    if (screencast->pw_loop) {
        pw_loop_leave(screencast->pw_loop);
        pw_loop_destroy(screencast->pw_loop);
        screencast->pw_loop = NULL;
    }
}

static gboolean pipewire_ready(gint fd, GIOCondition condition, gpointer data) {
    struct screencast *screencast = data;
    pw_loop_iterate(screencast->pw_loop, 0);
    return G_SOURCE_CONTINUE;
}

static bool pipewire_connect(struct screencast *screencast) {
    if (screencast->core) {
        return true;
    }
    screencast->pw_loop = pw_loop_new(NULL);
    if (screencast->pw_loop) {
        pw_loop_enter(screencast->pw_loop);
        /* A 30 fps share needs no realtime threads, and module-rt leaks on each unload. */
        screencast->pw_context =
            pw_context_new(screencast->pw_loop, pw_properties_new("module.rt", "false", NULL), 0);
    }
    if (screencast->pw_context) {
        screencast->core = pw_context_connect(screencast->pw_context, NULL, 0);
    }
    if (!screencast->core) {
        wlr_log(WLR_ERROR, "Screen sharing cannot reach PipeWire");
        pipewire_disconnect(screencast);
        return false;
    }
    screencast->pipewire_source =
        g_unix_fd_source_new(pw_loop_get_fd(screencast->pw_loop), G_IO_IN);
    g_source_set_callback(screencast->pipewire_source, G_SOURCE_FUNC(pipewire_ready), screencast,
                          NULL);
    g_source_attach(screencast->pipewire_source, screencast->context);
    return true;
}

static void name_owner_changed(GDBusConnection *bus, const char *sender, const char *path,
                               const char *interface, const char *signal, GVariant *parameters,
                               void *data);

/*
 * Sessions end with their client or frontend. Leaving the bus is only watched
 * while a session exists, so other applications' comings and goings never wake
 * an idle bridge.
 */
static void watch_names(struct screencast *screencast, bool watch) {
    if (watch && !screencast->watch) {
        screencast->watch = g_dbus_connection_signal_subscribe(
            screencast->bus, "org.freedesktop.DBus", "org.freedesktop.DBus", "NameOwnerChanged",
            "/org/freedesktop/DBus", NULL, G_DBUS_SIGNAL_FLAGS_NONE, name_owner_changed, screencast,
            NULL);
    } else if (!watch && screencast->watch) {
        g_dbus_connection_signal_unsubscribe(screencast->bus, screencast->watch);
        screencast->watch = 0;
    }
}

static struct shortcut_session *shortcut_session_ref(struct shortcut_session *session) {
    g_atomic_int_inc(&session->references);
    return session;
}

static void free_shortcuts(struct shortcut *shortcut) {
    while (shortcut) {
        struct shortcut *next = shortcut->next;
        free(shortcut->id);
        free(shortcut->description);
        free(shortcut->trigger);
        free(shortcut->key);
        free(shortcut);
        shortcut = next;
    }
}

static void shortcut_session_unref(void *data) {
    struct shortcut_session *session = data;
    if (!g_atomic_int_dec_and_test(&session->references)) {
        return;
    }
    /* The input thread may be matching the bindings this session still lists. */
    g_mutex_lock(&session->screencast->lock);
    free_shortcuts(session->shortcuts);
    session->shortcuts = NULL;
    g_mutex_unlock(&session->screencast->lock);
    free(session->path);
    free(session->sender);
    free(session->app);
    free(session);
}

static struct shortcut_session *find_shortcut_session(struct screencast *screencast,
                                                       const char *path) {
    for (struct shortcut_session *session = screencast->shortcut_sessions; session;
         session = session->next) {
        if (!strcmp(session->path, path)) {
            return session;
        }
    }
    return NULL;
}

static void close_shortcut_session(struct shortcut_session *session) {
    struct screencast *screencast = session->screencast;
    if (session->registration) {
        guint registration = session->registration;
        session->registration = 0;
        g_dbus_connection_emit_signal(screencast->bus, session->sender, session->path, SESSION,
                                      "Closed", NULL, NULL);
        g_dbus_connection_unregister_object(screencast->bus, registration);
    }
    g_mutex_lock(&screencast->lock);
    for (struct shortcut_session **link = &screencast->shortcut_sessions; *link;
         link = &(*link)->next) {
        if (*link == session) {
            *link = session->next;
            break;
        }
    }
    g_mutex_unlock(&screencast->lock);
    shortcut_session_unref(session);
    if (!screencast->sessions && !screencast->shortcut_sessions) {
        watch_names(screencast, false);
    }
}

static struct session *find_session(struct screencast *screencast, uint32_t id) {
    for (struct session *session = screencast->sessions; session; session = session->next) {
        if (session->id == id) {
            return session;
        }
    }
    return NULL;
}

static void close_session(struct session *session) {
    if (session->closed) {
        return;
    }
    struct screencast *screencast = session->screencast;
    session->closed = true;
    if (session->invocation) {
        respond(session->invocation, RESPONSE_CANCELLED);
        session->invocation = NULL;
    }
    if (session->stream) {
        spa_hook_remove(&session->listener);
        pw_stream_destroy(session->stream);
        session->stream = NULL;
    }
    g_clear_pointer(&session->pixels, free);
    if (session->request_registration) {
        g_dbus_connection_unregister_object(screencast->bus, session->request_registration);
        session->request_registration = 0;
    }
    if (session->registration) {
        g_dbus_connection_emit_signal(screencast->bus, session->sender, session->path, SESSION,
                                      "Closed", NULL, NULL);
        g_dbus_connection_unregister_object(screencast->bus, session->registration);
        session->registration = 0;
    }
    /* The owner only knows sessions that asked to start. */
    if (session->starting) {
        post_event(session, SCREENCAST_EVENT_CLOSED);
    }
    /*
     * Calls GDBus has queued keep the session alive through each registration's
     * destroy notifier; commands carry ids, so the list's reference can go now.
     */
    for (struct session **link = &screencast->sessions; *link; link = &(*link)->next) {
        if (*link == session) {
            *link = session->next;
            session_unref(session);
            break;
        }
    }
    if (!screencast->sessions && !screencast->shortcut_sessions) {
        watch_names(screencast, false);
    }
    for (struct session *other = screencast->sessions; other; other = other->next) {
        if (other->stream) {
            return;
        }
    }
    pipewire_disconnect(screencast);
    free_spares(screencast);
}

static gboolean close_now(gpointer data) {
    close_session(data);
    return G_SOURCE_REMOVE;
}

/* A stream must not be destroyed from its own callbacks, so a failure closes from an idle. */
static void close_later(struct session *session) {
    GSource *source = g_idle_source_new();
    g_source_set_callback(source, close_now, session_ref(session), session_unref);
    g_source_attach(source, session->screencast->context);
    g_source_unref(source);
}

static GVariant *get_property(GDBusConnection *bus, const char *sender, const char *path,
                              const char *interface, const char *name, GError **error, void *data) {
    if (!strcmp(name, "version")) {
        return g_variant_new_uint32(!strcmp(interface, SCREEN_CAST) ? 4 : 1);
    }
    if (!strcmp(name, "AvailableSourceTypes")) {
        return g_variant_new_uint32(SCREENCAST_MONITOR | SCREENCAST_WINDOW);
    }
    /* AvailableCursorModes: hidden (1), embedded (2), and metadata (4). */
    return g_variant_new_uint32(SCREENCAST_CURSOR_HIDDEN | SCREENCAST_CURSOR_EMBEDDED |
                                SCREENCAST_CURSOR_METADATA);
}

/* Session.Close and Request.Close: either ends the session. */
static void close_method(GDBusConnection *bus, const char *sender, const char *path,
                         const char *interface, const char *method, GVariant *parameters,
                         GDBusMethodInvocation *invocation, void *data) {
    struct session *session = data;
    if (strcmp(sender, session->sender)) {
        g_dbus_method_invocation_return_error_literal(
            invocation, G_DBUS_ERROR, G_DBUS_ERROR_ACCESS_DENIED, "Session owner required");
        return;
    }
    close_session(session);
    g_dbus_method_invocation_return_value(invocation, NULL);
}

static const GDBusInterfaceVTable close_vtable = {
    .method_call = close_method,
    .get_property = get_property,
};

/* Only the portal frontend may drive the backend; it checked the application's request. */
static bool from_frontend(struct screencast *screencast, const char *sender) {
    GVariant *reply = g_dbus_connection_call_sync(
        screencast->bus, "org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus",
        "GetNameOwner", g_variant_new("(s)", FRONTEND), G_VARIANT_TYPE("(s)"),
        G_DBUS_CALL_FLAGS_NONE, 1000, NULL, NULL);
    if (!reply) {
        return false;
    }
    const char *owner;
    g_variant_get(reply, "(&s)", &owner);
    bool ok = !strcmp(sender, owner);
    g_variant_unref(reply);
    return ok;
}

/*
 * The application's unique bus name, which the trusted frontend embeds in the
 * session path (`.../session/1_42/token` for `:1.42`); the method's sender is the
 * frontend, not the application.
 */
static char *session_client(const char *handle) {
    if (!g_str_has_prefix(handle, SESSION_PREFIX)) {
        return NULL;
    }
    const char *begin = handle + strlen(SESSION_PREFIX);
    const char *end = strchr(begin, '/');
    if (!end || end == begin) {
        return NULL;
    }
    char *client = xcalloc(1, end - begin + 2);
    client[0] = ':';
    memcpy(client + 1, begin, end - begin);
    for (char *p = client; *p; p++) {
        if (*p == '_') {
            *p = '.';
        }
    }
    if (!g_dbus_is_unique_name(client)) {
        free(client);
        return NULL;
    }
    return client;
}

static void create_session(struct screencast *screencast, GDBusMethodInvocation *invocation,
                           const char *sender, const char *handle, const char *app,
                           const char *client) {
    struct session *session = xcalloc(1, sizeof(*session));
    session->references = 1;
    session->screencast = screencast;
    session->id = ++screencast->next_id;
    session->types = SCREENCAST_MONITOR;
    session->cursor_mode = SCREENCAST_CURSOR_HIDDEN;
    session->video_format = SPA_VIDEO_FORMAT_RGBA;
    session->path = xstrdup(handle);
    session->sender = xstrdup(sender);
    session->client = xstrdup(client);
    session->app = xstrdup(app);
    watch_names(screencast, true);
    session->next = screencast->sessions;
    screencast->sessions = session;
    /* On failure GDBus drops the reference it was given. */
    session->registration =
        g_dbus_connection_register_object(screencast->bus, handle, screencast->info->interfaces[1],
                                          &close_vtable, session_ref(session), session_unref, NULL);
    if (!session->registration) {
        close_session(session);
        respond(invocation, RESPONSE_OTHER);
        return;
    }
    GVariantBuilder results;
    g_variant_builder_init(&results, G_VARIANT_TYPE_VARDICT);
    g_variant_builder_add(&results, "{sv}", "session_id", g_variant_new_string(handle));
    g_dbus_method_invocation_return_value(invocation,
                                          g_variant_new("(ua{sv})", RESPONSE_SUCCESS, &results));
}

static void select_sources(struct session *session, GDBusMethodInvocation *invocation,
                           GVariant *options) {
    uint32_t types = SCREENCAST_MONITOR, cursor_mode = SCREENCAST_CURSOR_HIDDEN;
    g_variant_lookup(options, "types", "u", &types);
    g_variant_lookup(options, "cursor_mode", "u", &cursor_mode);
    uint32_t known = SCREENCAST_MONITOR | SCREENCAST_WINDOW;
    uint32_t allowed_cursors =
        SCREENCAST_CURSOR_HIDDEN | SCREENCAST_CURSOR_EMBEDDED | SCREENCAST_CURSOR_METADATA;
    types &= known;
    cursor_mode &= allowed_cursors;
    if (session->selected || !types || !cursor_mode) {
        respond(invocation, RESPONSE_OTHER);
        close_session(session);
        return;
    }
    session->types = types;
    if (cursor_mode & SCREENCAST_CURSOR_METADATA) {
        session->cursor_mode = SCREENCAST_CURSOR_METADATA;
    } else if (cursor_mode & SCREENCAST_CURSOR_EMBEDDED) {
        session->cursor_mode = SCREENCAST_CURSOR_EMBEDDED;
    } else {
        session->cursor_mode = SCREENCAST_CURSOR_HIDDEN;
    }
    session->selected = true;
    respond(invocation, RESPONSE_SUCCESS);
}

static void start(struct session *session, GDBusMethodInvocation *invocation, const char *request,
                  unsigned streams) {
    struct screencast *screencast = session->screencast;
    if (streams >= MAX_STREAMS) {
        respond(invocation, RESPONSE_OTHER);
        close_session(session);
        return;
    }
    session->request_registration =
        g_dbus_connection_register_object(screencast->bus, request, screencast->info->interfaces[2],
                                          &close_vtable, session_ref(session), session_unref, NULL);
    if (!session->request_registration) {
        respond(invocation, RESPONSE_OTHER);
        return;
    }
    session->starting = true;
    session->invocation = invocation;
    post_event(session, SCREENCAST_EVENT_REQUEST);
}

static void portal_method(GDBusConnection *bus, const char *sender, const char *path,
                          const char *interface, const char *name, GVariant *parameters,
                          GDBusMethodInvocation *invocation, void *data) {
    struct screencast *screencast = data;
    if (!from_frontend(screencast, sender)) {
        g_dbus_method_invocation_return_error_literal(
            invocation, G_DBUS_ERROR, G_DBUS_ERROR_ACCESS_DENIED, "Desktop portal required");
        return;
    }
    const char *request, *handle, *app, *parent;
    GVariant *options;
    bool starting = !strcmp(name, "Start");
    if (starting) {
        g_variant_get(parameters, "(&o&o&s&s@a{sv})", &request, &handle, &app, &parent, &options);
    } else {
        g_variant_get(parameters, "(&o&o&s@a{sv})", &request, &handle, &app, &options);
    }

    char *client = session_client(handle);
    struct session *session = NULL;
    unsigned prepared = 0, client_prepared = 0, streams = 0;
    for (struct session *other = screencast->sessions; other; other = other->next) {
        if (other->closed) {
            continue;
        }
        if (other->starting) {
            streams++;
        } else {
            prepared++;
            if (client && !g_strcmp0(client, other->client)) {
                client_prepared++;
            }
        }
        if (!strcmp(other->path, handle)) {
            session = other;
        }
    }

    if (!strcmp(name, "CreateSession")) {
        if (session || !client || prepared >= MAX_PREPARED ||
            client_prepared >= MAX_PREPARED_PER_CLIENT) {
            respond(invocation, RESPONSE_OTHER);
        } else {
            create_session(screencast, invocation, sender, handle, app, client);
        }
    } else if (!session || strcmp(session->sender, sender) || strcmp(session->app, app) ||
               session->starting) {
        respond(invocation, RESPONSE_OTHER);
    } else if (!strcmp(name, "SelectSources")) {
        select_sources(session, invocation, options);
    } else if (starting && session->selected) {
        start(session, invocation, request, streams);
    } else {
        respond(invocation, RESPONSE_OTHER);
    }
    free(client);
    g_variant_unref(options);
}

static const GDBusInterfaceVTable portal_vtable = {
    .method_call = portal_method,
    .get_property = get_property,
};

/* Global shortcuts: the portal's bindings, matched by the compositor's input code. */

static GDBusInterfaceInfo *interface_info(struct screencast *screencast, const char *name) {
    for (int i = 0; screencast->info->interfaces[i]; i++) {
        if (!strcmp(screencast->info->interfaces[i]->name, name)) {
            return screencast->info->interfaces[i];
        }
    }
    return NULL;
}

static bool modifier_keysym(xkb_keysym_t symbol) {
    switch (symbol) {
    case XKB_KEY_Shift_L:
    case XKB_KEY_Shift_R:
    case XKB_KEY_Control_L:
    case XKB_KEY_Control_R:
    case XKB_KEY_Alt_L:
    case XKB_KEY_Alt_R:
    case XKB_KEY_Super_L:
    case XKB_KEY_Super_R:
    case XKB_KEY_Meta_L:
    case XKB_KEY_Meta_R:
    case XKB_KEY_Hyper_L:
    case XKB_KEY_Hyper_R:
    case XKB_KEY_Caps_Lock:
    case XKB_KEY_Num_Lock:
    case XKB_KEY_ISO_Level3_Shift:
    case XKB_KEY_ISO_Level5_Shift: return true;
    default: return false;
    }
}

/*
 * Parse a trigger from the shortcuts specification: modifiers joined by `+`
 * with the base-layer keysym, e.g. "CTRL+SHIFT+t" or "LOGO+Print". NUM is
 * refused because the seat does not model Num Lock. A key that types text
 * needs a modifier that cannot be typed with, so an application cannot take
 * ordinary typing away from the session.
 */
static bool parse_trigger(const char *trigger, char **key, uint32_t *modifiers, char **label) {
    if (!trigger || !*trigger) {
        return false;
    }
    char **parts = g_strsplit(trigger, "+", -1);
    guint count = g_strv_length(parts);
    uint32_t mods = 0;
    GString *text = g_string_new(NULL);
    bool ok = count > 0;
    for (guint i = 0; ok && i + 1 < count; i++) {
        const char *part = parts[i];
        while (g_ascii_isspace(*part)) {
            part++;
        }
        gsize length = strlen(part);
        while (length && g_ascii_isspace(part[length - 1])) {
            length--;
        }
        char name[16];
        if (!length || length >= sizeof name) {
            ok = false;
            break;
        }
        memcpy(name, part, length);
        name[length] = 0;
        uint32_t bit;
        const char *shown;
        if (!g_ascii_strcasecmp(name, "CTRL") || !g_ascii_strcasecmp(name, "CONTROL")) {
            bit = SCREENCAST_MOD_CONTROL;
            shown = "Ctrl";
        } else if (!g_ascii_strcasecmp(name, "ALT")) {
            bit = SCREENCAST_MOD_ALT;
            shown = "Alt";
        } else if (!g_ascii_strcasecmp(name, "SHIFT")) {
            bit = SCREENCAST_MOD_SHIFT;
            shown = "Shift";
        } else if (!g_ascii_strcasecmp(name, "LOGO") || !g_ascii_strcasecmp(name, "SUPER") ||
                   !g_ascii_strcasecmp(name, "META")) {
            bit = SCREENCAST_MOD_LOGO;
            shown = "Super";
        } else {
            ok = false;
            break;
        }
        if (mods & bit) {
            ok = false;
            break;
        }
        mods |= bit;
        if (text->len) {
            g_string_append_c(text, '+');
        }
        g_string_append(text, shown);
    }
    const char *keysym = parts[count ? count - 1 : 0];
    while (g_ascii_isspace(*keysym)) {
        keysym++;
    }
    char name[64];
    g_strlcpy(name, keysym, sizeof name);
    for (char *p = name + strlen(name); p > name && g_ascii_isspace(p[-1]); p--) {
        p[-1] = 0;
    }
    xkb_keysym_t symbol = xkb_keysym_from_name(name, XKB_KEYSYM_NO_FLAGS);
    if (symbol == XKB_KEY_NoSymbol) {
        symbol = xkb_keysym_from_name(name, XKB_KEYSYM_CASE_INSENSITIVE);
    }
    if (!*name || symbol == XKB_KEY_NoSymbol) {
        ok = false;
    }
    if (ok && modifier_keysym(symbol)) {
        ok = false;
    }
    /* Typing keys need Ctrl, Alt or Super: shift alone still types. */
    if (ok && !(mods & (SCREENCAST_MOD_CONTROL | SCREENCAST_MOD_ALT | SCREENCAST_MOD_LOGO)) &&
        xkb_keysym_to_utf32(symbol)) {
        ok = false;
    }
    if (ok) {
        char canonical[64];
        xkb_keysym_get_name(symbol, canonical, sizeof canonical);
        *key = g_strdup(canonical);
        *modifiers = mods;
        if (text->len) {
            g_string_append_c(text, '+');
        }
        g_string_append(text, name);
        *label = g_string_free(text, FALSE);
    } else {
        g_string_free(text, TRUE);
    }
    g_strfreev(parts);
    return ok;
}

static struct shortcut *conflicting_shortcut(struct screencast *screencast,
                                             const struct shortcut_session *owner, const char *key,
                                             uint32_t modifiers) {
    for (struct shortcut_session *session = screencast->shortcut_sessions; session;
         session = session->next) {
        if (session == owner) {
            continue;
        }
        for (struct shortcut *shortcut = session->shortcuts; shortcut; shortcut = shortcut->next) {
            if (shortcut->modifiers == modifiers && !g_ascii_strcasecmp(shortcut->key, key)) {
                return shortcut;
            }
        }
    }
    return NULL;
}

/* The reply to BindShortcuts and ListShortcuts: the session's bound shortcuts. */
static GVariant *shortcuts_results(struct shortcut_session *session) {
    GVariantBuilder list, results;
    g_variant_builder_init(&list, G_VARIANT_TYPE("a(sa{sv})"));
    for (struct shortcut *shortcut = session->shortcuts; shortcut; shortcut = shortcut->next) {
        GVariantBuilder properties;
        g_variant_builder_init(&properties, G_VARIANT_TYPE_VARDICT);
        g_variant_builder_add(&properties, "{sv}", "description",
                              g_variant_new_string(shortcut->description));
        g_variant_builder_add(&properties, "{sv}", "trigger_description",
                              g_variant_new_string(shortcut->trigger));
        g_variant_builder_add(&list, "(sa{sv})", shortcut->id, &properties);
    }
    g_variant_builder_init(&results, G_VARIANT_TYPE_VARDICT);
    g_variant_builder_add(&results, "{sv}", "shortcuts", g_variant_builder_end(&list));
    return g_variant_new("(ua{sv})", RESPONSE_SUCCESS, &results);
}

static void shortcut_close_method(GDBusConnection *bus, const char *sender, const char *path,
                                  const char *interface, const char *method, GVariant *parameters,
                                  GDBusMethodInvocation *invocation, void *data) {
    struct shortcut_session *session = data;
    if (strcmp(sender, session->sender)) {
        g_dbus_method_invocation_return_error_literal(
            invocation, G_DBUS_ERROR, G_DBUS_ERROR_ACCESS_DENIED, "Session owner required");
        return;
    }
    close_shortcut_session(session);
    g_dbus_method_invocation_return_value(invocation, NULL);
}

static const GDBusInterfaceVTable shortcut_session_vtable = {
    .method_call = shortcut_close_method,
    .get_property = get_property,
};

static void create_shortcut_session(struct screencast *screencast,
                                    GDBusMethodInvocation *invocation, const char *sender,
                                    const char *path, const char *app) {
    char *client = session_client(path);
    if (!client || !app || !*app || find_shortcut_session(screencast, path)) {
        free(client);
        respond(invocation, RESPONSE_OTHER);
        return;
    }
    free(client);
    struct shortcut_session *session = xcalloc(1, sizeof(*session));
    session->references = 1;
    session->screencast = screencast;
    session->path = xstrdup(path);
    session->sender = xstrdup(sender);
    session->app = xstrdup(app);
    session->registration = g_dbus_connection_register_object(
        screencast->bus, path, interface_info(screencast, SESSION), &shortcut_session_vtable,
        shortcut_session_ref(session), shortcut_session_unref, NULL);
    if (!session->registration) {
        shortcut_session_unref(session);
        respond(invocation, RESPONSE_OTHER);
        return;
    }
    g_mutex_lock(&screencast->lock);
    session->next = screencast->shortcut_sessions;
    screencast->shortcut_sessions = session;
    g_mutex_unlock(&screencast->lock);
    watch_names(screencast, true);
    respond(invocation, RESPONSE_SUCCESS);
}

static void bind_shortcuts(struct screencast *screencast, struct shortcut_session *session,
                           GVariant *shortcuts, GDBusMethodInvocation *invocation) {
    g_mutex_lock(&screencast->lock);
    free_shortcuts(session->shortcuts);
    session->shortcuts = NULL;
    GVariantIter iter;
    g_variant_iter_init(&iter, shortcuts);
    const char *id;
    GVariant *properties;
    while (g_variant_iter_loop(&iter, "(&s@a{sv})", &id, &properties)) {
        const char *description = "";
        const char *trigger = NULL;
        g_variant_lookup(properties, "description", "&s", &description);
        if (!id || !*id ||
            !g_variant_lookup(properties, "preferred_trigger", "&s", &trigger) || !trigger) {
            continue;
        }
        char *key, *label;
        uint32_t modifiers;
        if (!parse_trigger(trigger, &key, &modifiers, &label)) {
            continue;
        }
        if (conflicting_shortcut(screencast, session, key, modifiers)) {
            free(key);
            free(label);
            continue;
        }
        struct shortcut *shortcut = xcalloc(1, sizeof(*shortcut));
        shortcut->id = xstrdup(id);
        shortcut->description = xstrdup(description);
        shortcut->trigger = label;
        shortcut->key = key;
        shortcut->modifiers = modifiers;
        shortcut->next = session->shortcuts;
        session->shortcuts = shortcut;
    }
    GVariant *reply = shortcuts_results(session);
    g_mutex_unlock(&screencast->lock);
    g_dbus_method_invocation_return_value(invocation, reply);
}

static void global_shortcuts_method(GDBusConnection *bus, const char *sender, const char *path,
                                    const char *interface, const char *name, GVariant *parameters,
                                    GDBusMethodInvocation *invocation, void *data) {
    struct screencast *screencast = data;
    if (!from_frontend(screencast, sender)) {
        g_dbus_method_invocation_return_error_literal(
            invocation, G_DBUS_ERROR, G_DBUS_ERROR_ACCESS_DENIED, "Desktop portal required");
        return;
    }
    if (!strcmp(name, "CreateSession")) {
        const char *request, *handle, *app;
        GVariant *options;
        g_variant_get(parameters, "(&o&o&s@a{sv})", &request, &handle, &app, &options);
        create_shortcut_session(screencast, invocation, sender, handle, app);
        g_variant_unref(options);
        return;
    }
    const char *request, *handle;
    if (!strcmp(name, "BindShortcuts")) {
        const char *parent;
        GVariant *shortcuts, *options;
        g_variant_get(parameters, "(&oo@a(sa{sv})&s@a{sv})", &request, &handle, &shortcuts,
                      &parent, &options);
        struct shortcut_session *session = find_shortcut_session(screencast, handle);
        if (!session || strcmp(session->sender, sender)) {
            respond(invocation, RESPONSE_OTHER);
        } else {
            bind_shortcuts(screencast, session, shortcuts, invocation);
        }
        g_variant_unref(shortcuts);
        g_variant_unref(options);
        return;
    }
    if (!strcmp(name, "ListShortcuts")) {
        GVariant *options;
        g_variant_get(parameters, "(&oo@a{sv})", &request, &handle, &options);
        struct shortcut_session *session = find_shortcut_session(screencast, handle);
        if (!session || strcmp(session->sender, sender)) {
            respond(invocation, RESPONSE_OTHER);
        } else {
            g_mutex_lock(&screencast->lock);
            GVariant *reply = shortcuts_results(session);
            g_mutex_unlock(&screencast->lock);
            g_dbus_method_invocation_return_value(invocation, reply);
        }
        g_variant_unref(options);
        return;
    }
    respond(invocation, RESPONSE_OTHER);
}

static const GDBusInterfaceVTable global_shortcuts_vtable = {
    .method_call = global_shortcuts_method,
    .get_property = get_property,
};

/* Emit the activation signal the frontend forwards to the application. */
static void emit_shortcut(struct screencast *screencast, const char *session, const char *id,
                          bool activated) {
    GVariantBuilder options;
    g_variant_builder_init(&options, G_VARIANT_TYPE_VARDICT);
    g_dbus_connection_emit_signal(
        screencast->bus, NULL, PORTAL_PATH, GLOBAL_SHORTCUTS,
        activated ? "Activated" : "Deactivated",
        g_variant_new("(ost@a{sv})", session, id,
                      (uint64_t)(g_get_monotonic_time() / 1000),
                      g_variant_builder_end(&options)),
        NULL);
}

static void stream_state_changed(void *data, enum pw_stream_state old, enum pw_stream_state state,
                                 const char *error) {
    struct session *session = data;
    if (session->closed) {
        return;
    }
    if (state == PW_STREAM_STATE_ERROR ||
        (state == PW_STREAM_STATE_UNCONNECTED && old != PW_STREAM_STATE_UNCONNECTED)) {
        wlr_log(WLR_ERROR, "Screen sharing stream %u ended: %s", session->id,
                error ? error : "disconnected");
        close_later(session);
        return;
    }
    if (state == PW_STREAM_STATE_PAUSED && session->invocation) {
        uint32_t node = pw_stream_get_node_id(session->stream);
        if (node == PW_ID_ANY) {
            return;
        }
        GVariantBuilder properties, streams, results;
        g_variant_builder_init(&properties, G_VARIANT_TYPE_VARDICT);
        g_variant_builder_add(&properties, "{sv}", "size",
                              g_variant_new("(ii)", session->width, session->height));
        g_variant_builder_add(&properties, "{sv}", "source_type",
                              g_variant_new_uint32(session->source));
        if (session->source == SCREENCAST_MONITOR) {
            g_variant_builder_add(&properties, "{sv}", "position",
                                  g_variant_new("(ii)", session->x, session->y));
        }
        g_variant_builder_init(&streams, G_VARIANT_TYPE("a(ua{sv})"));
        g_variant_builder_add(&streams, "(ua{sv})", node, &properties);
        g_variant_builder_init(&results, G_VARIANT_TYPE_VARDICT);
        g_variant_builder_add(&results, "{sv}", "streams", g_variant_builder_end(&streams));
        g_dbus_method_invocation_return_value(
            session->invocation, g_variant_new("(ua{sv})", RESPONSE_SUCCESS, &results));
        session->invocation = NULL;
        if (session->request_registration) {
            g_dbus_connection_unregister_object(session->screencast->bus,
                                                session->request_registration);
            session->request_registration = 0;
        }
        session->started = true;
        return;
    }
    if (!session->started) {
        return;
    }
    if (state == PW_STREAM_STATE_STREAMING) {
        post_event(session, SCREENCAST_EVENT_STREAMING);
    } else if (state == PW_STREAM_STATE_PAUSED && old == PW_STREAM_STATE_STREAMING) {
        post_event(session, SCREENCAST_EVENT_PAUSED);
    }
}

/* Crisp 14x20 pointer bitmap (RGBA, dark outline + white interior) for SPA_META_Cursor. */
#define CURSOR_META_W 14
#define CURSOR_META_H 20
static const char *cursor_art[CURSOR_META_H] = {
    "K.............",
    "KK............",
    "KWK...........",
    "KWWK..........",
    "KWWWK.........",
    "KWWWWK........",
    "KWWWWWK.......",
    "KWWWWWWK......",
    "KWWWWWWWK.....",
    "KWWWWWWWWK....",
    "KWWWWWWWWWK...",
    "KWWWWWWWWWWK..",
    "KWWWWWWKKKKKK.",
    "KWWWKWWK......",
    "KWWK.KWWK.....",
    "KWK..KWWK.....",
    "KK....KWWK....",
    "K.....KWWK....",
    ".......KK.....",
    "..............",
};

static void fill_cursor_bitmap(uint8_t *dst) {
    for (int y = 0; y < CURSOR_META_H; y++) {
        for (int x = 0; x < CURSOR_META_W; x++) {
            uint8_t *p = dst + (y * CURSOR_META_W + x) * 4;
            char c = cursor_art[y][x];
            if (c == 'W') {
                p[0] = 250; p[1] = 250; p[2] = 252; p[3] = 255;
            } else if (c == 'K') {
                p[0] = 16; p[1] = 18; p[2] = 24; p[3] = 235;
            } else {
                p[0] = p[1] = p[2] = p[3] = 0;
            }
        }
    }
}

static void stream_param_changed(void *data, uint32_t id, const struct spa_pod *param) {
    struct session *session = data;
    if (!param || id != SPA_PARAM_Format) {
        return;
    }
    struct spa_video_info_raw parsed = {0};
    if (spa_format_video_raw_parse(param, &parsed) >= 0 && parsed.format != 0) {
        session->video_format = parsed.format;
    }
    uint8_t storage[512];
    struct spa_pod_builder builder = SPA_POD_BUILDER_INIT(storage, sizeof(storage));
    const struct spa_pod *params[2];
    uint32_t n_params = 0;
    params[n_params++] = spa_pod_builder_add_object(
        &builder, SPA_TYPE_OBJECT_ParamBuffers, SPA_PARAM_Buffers, SPA_PARAM_BUFFERS_buffers,
        SPA_POD_CHOICE_RANGE_Int(4, 2, 8), SPA_PARAM_BUFFERS_blocks, SPA_POD_Int(1),
        SPA_PARAM_BUFFERS_size, SPA_POD_Int(session->width * session->height * 4),
        SPA_PARAM_BUFFERS_stride, SPA_POD_Int(session->width * 4), SPA_PARAM_BUFFERS_dataType,
        SPA_POD_CHOICE_FLAGS_Int(1 << SPA_DATA_MemFd));
    if (session->cursor_mode == SCREENCAST_CURSOR_METADATA) {
        uint32_t cursor_size = (uint32_t)(sizeof(struct spa_meta_cursor) +
                                          sizeof(struct spa_meta_bitmap) +
                                          CURSOR_META_W * CURSOR_META_H * 4);
        params[n_params++] = spa_pod_builder_add_object(
            &builder, SPA_TYPE_OBJECT_ParamMeta, SPA_PARAM_Meta, SPA_PARAM_META_type,
            SPA_POD_Id(SPA_META_Cursor), SPA_PARAM_META_size, SPA_POD_Int(cursor_size));
    }
    pw_stream_update_params(session->stream, params, n_params);
}

static void copy_rgba_to_bgra(uint8_t *dst, const uint8_t *src, size_t pixels) {
    for (size_t i = 0; i < pixels; i++) {
        dst[i * 4 + 0] = src[i * 4 + 2];
        dst[i * 4 + 1] = src[i * 4 + 1];
        dst[i * 4 + 2] = src[i * 4 + 0];
        dst[i * 4 + 3] = src[i * 4 + 3];
    }
}

static void stream_process(void *data) {
    struct session *session = data;
    struct pw_buffer *buffer = pw_stream_dequeue_buffer(session->stream);
    if (!buffer) {
        return;
    }
    struct spa_data *plane = buffer->buffer->n_datas ? &buffer->buffer->datas[0] : NULL;
    size_t count = (size_t)session->width * session->height;
    size_t size = count * 4;
    if (plane && plane->data && plane->chunk && plane->maxsize >= size && session->pixels) {
        if (session->video_format == SPA_VIDEO_FORMAT_BGRA ||
            session->video_format == SPA_VIDEO_FORMAT_BGRx) {
            copy_rgba_to_bgra(plane->data, session->pixels, count);
        } else {
            memcpy(plane->data, session->pixels, size);
        }
        plane->chunk->offset = 0;
        plane->chunk->stride = session->width * 4;
        plane->chunk->size = size;
    } else if (plane && plane->chunk) {
        plane->chunk->size = 0;
    }
    if (session->cursor_mode == SCREENCAST_CURSOR_METADATA) {
        struct spa_meta_cursor *mc = spa_buffer_find_meta_data(
            buffer->buffer, SPA_META_Cursor, sizeof(struct spa_meta_cursor));
        if (mc) {
            mc->id = 1;
            mc->flags = 0;
            mc->position.x = session->cursor_x;
            mc->position.y = session->cursor_y;
            mc->hotspot.x = 1;
            mc->hotspot.y = 1;
            mc->bitmap_offset = sizeof(struct spa_meta_cursor);
            struct spa_meta_bitmap *mb = SPA_PTROFF(mc, mc->bitmap_offset, struct spa_meta_bitmap);
            if (session->cursor_visible) {
                mb->format = SPA_VIDEO_FORMAT_RGBA;
                mb->size.width = CURSOR_META_W;
                mb->size.height = CURSOR_META_H;
                mb->stride = CURSOR_META_W * 4;
                mb->offset = sizeof(struct spa_meta_bitmap);
                fill_cursor_bitmap(SPA_PTROFF(mb, mb->offset, uint8_t));
            } else {
                mb->format = SPA_VIDEO_FORMAT_RGBA;
                mb->size.width = 0;
                mb->size.height = 0;
                mb->stride = 0;
                mb->offset = 0;
            }
            session->cursor_sent = true;
        }
    }
    pw_stream_queue_buffer(session->stream, buffer);
}

static const struct pw_stream_events stream_events = {
    PW_VERSION_STREAM_EVENTS,
    .state_changed = stream_state_changed,
    .param_changed = stream_param_changed,
    .process = stream_process,
};

static void accept_session(struct session *session, const struct command *command) {
    struct screencast *screencast = session->screencast;
    if (!session->starting || session->stream ||
        (command->source != SCREENCAST_MONITOR && command->source != SCREENCAST_WINDOW) ||
        !(session->types & command->source) || !command->width || !command->height ||
        command->width > SCREENCAST_MAX_WIDTH || command->height > SCREENCAST_MAX_HEIGHT ||
        !pipewire_connect(screencast)) {
        close_session(session);
        return;
    }
    session->source = command->source;
    session->width = command->width;
    session->height = command->height;
    session->x = command->x;
    session->y = command->y;
    session->pixels = xcalloc((size_t)session->width * session->height, 4);
    session->stream = pw_stream_new(
        screencast->core, "Smoothium screen sharing",
        pw_properties_new(PW_KEY_MEDIA_TYPE, "Video", PW_KEY_MEDIA_CATEGORY, "Capture",
                          PW_KEY_MEDIA_ROLE, "Screen", PW_KEY_MEDIA_CLASS, "Video/Source",
                          PW_KEY_NODE_DESCRIPTION, "Smoothium selected source", NULL));
    if (!session->stream) {
        close_session(session);
        return;
    }
    pw_stream_add_listener(session->stream, &session->listener, &stream_events, session);
    uint8_t storage[512];
    struct spa_pod_builder builder = SPA_POD_BUILDER_INIT(storage, sizeof(storage));
    struct spa_rectangle size_rect = SPA_RECTANGLE(session->width, session->height);
    struct spa_fraction fps_zero = SPA_FRACTION(0, 1);
    struct spa_fraction fps_def = SPA_FRACTION(60, 1);
    struct spa_fraction fps_min = SPA_FRACTION(1, 1);
    struct spa_fraction fps_max = SPA_FRACTION(60, 1);
    const struct spa_pod *format = spa_pod_builder_add_object(
        &builder, SPA_TYPE_OBJECT_Format, SPA_PARAM_EnumFormat,
        SPA_FORMAT_mediaType, SPA_POD_Id(SPA_MEDIA_TYPE_video),
        SPA_FORMAT_mediaSubtype, SPA_POD_Id(SPA_MEDIA_SUBTYPE_raw),
        SPA_FORMAT_VIDEO_format,
        SPA_POD_CHOICE_ENUM_Id(5, SPA_VIDEO_FORMAT_RGBA, SPA_VIDEO_FORMAT_RGBA,
                               SPA_VIDEO_FORMAT_RGBx, SPA_VIDEO_FORMAT_BGRA,
                               SPA_VIDEO_FORMAT_BGRx),
        SPA_FORMAT_VIDEO_size, SPA_POD_Rectangle(&size_rect),
        SPA_FORMAT_VIDEO_framerate, SPA_POD_Fraction(&fps_zero),
        SPA_FORMAT_VIDEO_maxFramerate,
        SPA_POD_CHOICE_RANGE_Fraction(&fps_def, &fps_min, &fps_max));
    if (pw_stream_connect(session->stream, PW_DIRECTION_OUTPUT, PW_ID_ANY,
                          PW_STREAM_FLAG_DRIVER | PW_STREAM_FLAG_MAP_BUFFERS, &format, 1) < 0) {
        close_session(session);
    }
}

/* A frame command whose buffer the session took in exchange for its old one, of the same size. */
static void keep_spare(struct screencast *screencast, struct command *command) {
    g_mutex_lock(&screencast->lock);
    if (screencast->spares.length < MAX_STREAMS) {
        g_queue_push_tail(&screencast->spares, command);
        command = NULL;
    }
    g_mutex_unlock(&screencast->lock);
    if (command) {
        free_command(command);
    }
}

static void run_command(struct screencast *screencast, struct command *command) {
    if (command->type == COMMAND_ACTIVATE || command->type == COMMAND_DEACTIVATE) {
        emit_shortcut(screencast, command->session, command->shortcut,
                      command->type == COMMAND_ACTIVATE);
        free_command(command);
        return;
    }
    struct session *session = find_session(screencast, command->id);
    if (!session || session->closed) {
        free_command(command);
        return;
    }
    switch (command->type) {
    case COMMAND_ACCEPT: accept_session(session, command); break;
    case COMMAND_CLOSE: close_session(session); break;
    case COMMAND_ACTIVATE:
    case COMMAND_DEACTIVATE: break; /* handled before the session lookup */
    case COMMAND_FRAME:
        if (session->pixels && command->width == session->width &&
            command->height == session->height) {
            uint8_t *previous = session->pixels;
            session->pixels = command->pixels;
            command->pixels = previous;
            if (session->stream) {
                pw_stream_trigger_process(session->stream);
            }
            keep_spare(screencast, command);
            return;
        }
        break;
    case COMMAND_REPEAT:
        if (session->stream) {
            pw_stream_trigger_process(session->stream);
        }
        break;
    case COMMAND_CURSOR:
        session->cursor_x = command->x;
        session->cursor_y = command->y;
        session->cursor_visible = command->visible;
        break;
    case COMMAND_QUIT: break;
    }
    free_command(command);
}

static gboolean commands_ready(gint fd, GIOCondition condition, gpointer data) {
    struct screencast *screencast = data;
    eventfd_t count;
    eventfd_read(fd, &count);
    for (;;) {
        g_mutex_lock(&screencast->lock);
        struct command *command = g_queue_pop_head(&screencast->commands);
        g_mutex_unlock(&screencast->lock);
        if (!command) {
            break;
        }
        if (command->type == COMMAND_QUIT) {
            free_command(command);
            g_main_loop_quit(screencast->loop);
            break;
        }
        run_command(screencast, command);
    }
    return G_SOURCE_CONTINUE;
}

static void name_owner_changed(GDBusConnection *bus, const char *sender, const char *path,
                               const char *interface, const char *signal, GVariant *parameters,
                               void *data) {
    struct screencast *screencast = data;
    const char *name, *old_owner, *new_owner;
    g_variant_get(parameters, "(&s&s&s)", &name, &old_owner, &new_owner);
    if (!*old_owner || *new_owner) {
        return;
    }
    for (struct session *session = screencast->sessions, *next; session; session = next) {
        next = session->next;
        if (!strcmp(session->sender, name) || !g_strcmp0(session->client, name)) {
            close_session(session);
        }
    }
    for (struct shortcut_session *session = screencast->shortcut_sessions, *next; session;
         session = next) {
        next = session->next;
        if (!strcmp(session->sender, name)) {
            close_shortcut_session(session);
        }
    }
}

/*
 * Connect to the session bus, export the portal object and claim the name. A
 * private connection, unlike the shared one, does not end the compositor when
 * the bus goes away.
 */
static bool serve(struct screencast *screencast) {
    GError *error = NULL;
    char *address = g_dbus_address_get_for_bus_sync(G_BUS_TYPE_SESSION, NULL, &error);
    if (address) {
        screencast->bus = g_dbus_connection_new_for_address_sync(
            address,
            G_DBUS_CONNECTION_FLAGS_AUTHENTICATION_CLIENT |
                G_DBUS_CONNECTION_FLAGS_MESSAGE_BUS_CONNECTION,
            NULL, NULL, &error);
        g_free(address);
    }
    if (!screencast->bus) {
        wlr_log(WLR_ERROR, "Screen sharing has no session bus: %s", error->message);
        g_error_free(error);
        return false;
    }
    screencast->info = g_dbus_node_info_new_for_xml(introspection, NULL);
    screencast->registration = g_dbus_connection_register_object(
        screencast->bus, PORTAL_PATH, screencast->info->interfaces[0], &portal_vtable, screencast,
        NULL, &error);
    if (!screencast->registration) {
        wlr_log(WLR_ERROR, "Screen sharing could not export the portal: %s", error->message);
        g_error_free(error);
        return false;
    }
    screencast->shortcuts_registration = g_dbus_connection_register_object(
        screencast->bus, PORTAL_PATH, interface_info(screencast, GLOBAL_SHORTCUTS),
        &global_shortcuts_vtable, screencast, NULL, &error);
    if (!screencast->shortcuts_registration) {
        wlr_log(WLR_ERROR, "Global shortcuts could not export the portal: %s", error->message);
        g_error_free(error);
        return false;
    }
    /* DBUS_NAME_FLAG_DO_NOT_QUEUE; 1 is DBUS_REQUEST_NAME_REPLY_PRIMARY_OWNER. */
    GVariant *reply = g_dbus_connection_call_sync(
        screencast->bus, "org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus",
        "RequestName", g_variant_new("(su)", SCREENCAST_BUS_NAME, 4u), G_VARIANT_TYPE("(u)"),
        G_DBUS_CALL_FLAGS_NONE, 3000, NULL, &error);
    uint32_t result = 0;
    if (reply) {
        g_variant_get(reply, "(u)", &result);
        g_variant_unref(reply);
    }
    if (result != 1) {
        wlr_log(WLR_ERROR, "Screen sharing could not own %s: %s", SCREENCAST_BUS_NAME,
                error ? error->message : "owned by another process");
        g_clear_error(&error);
        return false;
    }
    wlr_log(WLR_INFO, "Screen sharing serves %s", SCREENCAST_BUS_NAME);
    return true;
}

static gpointer run(gpointer data) {
    struct screencast *screencast = data;
    g_main_context_push_thread_default(screencast->context);
    screencast->commands_source = g_unix_fd_source_new(screencast->command_fd, G_IO_IN);
    g_source_set_callback(screencast->commands_source, G_SOURCE_FUNC(commands_ready), screencast,
                          NULL);
    g_source_attach(screencast->commands_source, screencast->context);
    if (serve(screencast)) {
        g_main_loop_run(screencast->loop);
    }

    g_source_destroy(screencast->commands_source);
    g_clear_pointer(&screencast->commands_source, g_source_unref);
    while (screencast->sessions) {
        close_session(screencast->sessions);
    }
    while (screencast->shortcut_sessions) {
        close_shortcut_session(screencast->shortcut_sessions);
    }
    pipewire_disconnect(screencast);
    if (screencast->bus) {
        if (screencast->shortcuts_registration) {
            g_dbus_connection_unregister_object(screencast->bus, screencast->shortcuts_registration);
        }
        if (screencast->registration) {
            g_dbus_connection_unregister_object(screencast->bus, screencast->registration);
        }
        /* Answers and Closed signals reach the bus before the name goes. */
        g_dbus_connection_flush_sync(screencast->bus, NULL, NULL);
        g_dbus_connection_close_sync(screencast->bus, NULL, NULL);
        g_clear_object(&screencast->bus);
    }
    /* GDBus releases registrations' data from idles in this context. */
    while (g_main_context_iteration(screencast->context, FALSE)) {
    }
    g_clear_pointer(&screencast->info, g_dbus_node_info_unref);
    g_main_context_pop_thread_default(screencast->context);
    return NULL;
}

static void enqueue(struct screencast *screencast, struct command *command) {
    g_mutex_lock(&screencast->lock);
    /* A newer frame replaces one the bridge has not taken yet, and a repeat is moot
     * behind either. */
    if (command->type == COMMAND_CURSOR) {
        for (GList *link = screencast->commands.head; link; link = link->next) {
            struct command *queued = link->data;
            if (queued->type == COMMAND_CURSOR && queued->id == command->id) {
                queued->x = command->x;
                queued->y = command->y;
                queued->visible = command->visible;
                g_mutex_unlock(&screencast->lock);
                free_command(command);
                return;
            }
        }
    }
    if (command->type == COMMAND_FRAME || command->type == COMMAND_REPEAT) {
        for (GList *link = screencast->commands.head; link; link = link->next) {
            struct command *queued = link->data;
            if ((queued->type == COMMAND_FRAME || queued->type == COMMAND_REPEAT) &&
                queued->id == command->id) {
                struct command *dropped = command;
                if (command->type == COMMAND_FRAME) {
                    link->data = command;
                    dropped = queued;
                }
                /* A frame dropped keeps its pixels for the next one. */
                if (dropped->type == COMMAND_FRAME && screencast->spares.length < MAX_STREAMS) {
                    g_queue_push_tail(&screencast->spares, dropped);
                    dropped = NULL;
                }
                g_mutex_unlock(&screencast->lock);
                if (dropped) free_command(dropped);
                return;
            }
        }
    }
    g_queue_push_tail(&screencast->commands, command);
    g_mutex_unlock(&screencast->lock);
    if (eventfd_write(screencast->command_fd, 1) < 0 && errno != EAGAIN) {
        wlr_log_errno(WLR_ERROR, "Screen sharing could not notify its thread");
    }
}

struct screencast *screencast_create(void) {
    pw_init(NULL, NULL);
    struct screencast *screencast = xcalloc(1, sizeof(*screencast));
    g_mutex_init(&screencast->lock);
    g_queue_init(&screencast->events);
    g_queue_init(&screencast->commands);
    g_queue_init(&screencast->spares);
    screencast->event_fd = eventfd(0, EFD_CLOEXEC | EFD_NONBLOCK);
    screencast->command_fd = eventfd(0, EFD_CLOEXEC | EFD_NONBLOCK);
    if (screencast->event_fd < 0 || screencast->command_fd < 0) {
        wlr_log_errno(WLR_ERROR, "Screen sharing could not start");
        screencast_destroy(screencast);
        return NULL;
    }
    screencast->context = g_main_context_new();
    screencast->loop = g_main_loop_new(screencast->context, FALSE);
    GError *error = NULL;
    screencast->thread = g_thread_try_new("screencast", run, screencast, &error);
    if (!screencast->thread) {
        wlr_log(WLR_ERROR, "Screen sharing could not start: %s", error->message);
        g_error_free(error);
        screencast_destroy(screencast);
        return NULL;
    }
    return screencast;
}

void screencast_destroy(struct screencast *screencast) {
    if (!screencast) {
        return;
    }
    if (screencast->thread) {
        struct command *quit = xcalloc(1, sizeof(*quit));
        quit->type = COMMAND_QUIT;
        enqueue(screencast, quit);
        g_thread_join(screencast->thread);
    }
    g_queue_clear_full(&screencast->commands, free_command);
    g_queue_clear_full(&screencast->spares, free_command);
    g_queue_clear_full(&screencast->events, free);
    if (screencast->event_fd >= 0) {
        close(screencast->event_fd);
    }
    if (screencast->command_fd >= 0) {
        close(screencast->command_fd);
    }
    g_clear_pointer(&screencast->loop, g_main_loop_unref);
    g_clear_pointer(&screencast->context, g_main_context_unref);
    g_mutex_clear(&screencast->lock);
    free(screencast);
}

int screencast_get_fd(struct screencast *screencast) {
    return screencast->event_fd;
}

bool screencast_next_event(struct screencast *screencast, struct screencast_event *event) {
    eventfd_t count;
    eventfd_read(screencast->event_fd, &count);
    g_mutex_lock(&screencast->lock);
    struct screencast_event *next = g_queue_pop_head(&screencast->events);
    g_mutex_unlock(&screencast->lock);
    if (!next) {
        return false;
    }
    *event = *next;
    free(next);
    return true;
}

void screencast_accept(struct screencast *screencast, uint32_t id, enum screencast_source source,
                       int32_t x, int32_t y, uint32_t width, uint32_t height) {
    struct command *command = xcalloc(1, sizeof(*command));
    *command = (struct command){
        .type = COMMAND_ACCEPT,
        .id = id,
        .source = source,
        .x = x,
        .y = y,
        .width = width,
        .height = height,
    };
    enqueue(screencast, command);
}

void screencast_close(struct screencast *screencast, uint32_t id) {
    struct command *command = xcalloc(1, sizeof(*command));
    command->type = COMMAND_CLOSE;
    command->id = id;
    enqueue(screencast, command);
}

void screencast_push_frame(struct screencast *screencast, uint32_t id, uint8_t **pixels,
                           uint32_t width, uint32_t height) {
    if (!width || !height || width > SCREENCAST_MAX_WIDTH || height > SCREENCAST_MAX_HEIGHT) {
        return;
    }
    struct command *command = NULL;
    g_mutex_lock(&screencast->lock);
    for (GList *link = screencast->spares.head; link; link = link->next) {
        struct command *spare = link->data;
        if (spare->width == width && spare->height == height) {
            command = spare;
            g_queue_delete_link(&screencast->spares, link);
            break;
        }
    }
    g_mutex_unlock(&screencast->lock);
    if (!command) {
        command = xcalloc(1, sizeof(*command));
        command->pixels = xmalloc((size_t)width * height * 4);
    }
    /* The frame changes hands; the caller draws the next one into the spare. */
    uint8_t *spare = command->pixels;
    command->pixels = *pixels;
    *pixels = spare;
    command->type = COMMAND_FRAME;
    command->id = id;
    command->width = width;
    command->height = height;
    enqueue(screencast, command);
}

void screencast_repeat_frame(struct screencast *screencast, uint32_t id) {
    struct command *command = xcalloc(1, sizeof(*command));
    command->type = COMMAND_REPEAT;
    command->id = id;
    enqueue(screencast, command);
}

void screencast_set_cursor(struct screencast *screencast, uint32_t id, int32_t x, int32_t y,
                           bool visible) {
    struct command *command = xcalloc(1, sizeof(*command));
    command->type = COMMAND_CURSOR;
    command->id = id;
    command->x = x;
    command->y = y;
    command->visible = visible;
    enqueue(screencast, command);
}

static void queue_shortcut(struct screencast *screencast, enum command_type type,
                           const char *session, const char *shortcut) {
    struct command *command = xcalloc(1, sizeof(*command));
    command->type = type;
    command->session = xstrdup(session);
    command->shortcut = xstrdup(shortcut);
    enqueue(screencast, command);
}

bool screencast_shortcut_press(struct screencast *screencast, uint32_t modifiers,
                               const char *const *keysyms, int count,
                               struct screencast_shortcut *out) {
    if (!screencast || !out || count <= 0) {
        return false;
    }
    bool found = false;
    g_mutex_lock(&screencast->lock);
    for (struct shortcut_session *session = screencast->shortcut_sessions; session && !found;
         session = session->next) {
        for (struct shortcut *shortcut = session->shortcuts; shortcut; shortcut = shortcut->next) {
            if (shortcut->modifiers != modifiers) {
                continue;
            }
            for (int i = 0; i < count; i++) {
                if (keysyms[i] && !g_ascii_strcasecmp(keysyms[i], shortcut->key)) {
                    g_strlcpy(out->session, session->path, sizeof out->session);
                    g_strlcpy(out->id, shortcut->id, sizeof out->id);
                    found = true;
                    break;
                }
            }
            if (found) {
                break;
            }
        }
    }
    g_mutex_unlock(&screencast->lock);
    if (found) {
        queue_shortcut(screencast, COMMAND_ACTIVATE, out->session, out->id);
    }
    return found;
}

void screencast_shortcut_release(struct screencast *screencast,
                                 const struct screencast_shortcut *shortcut) {
    if (!screencast || !shortcut) {
        return;
    }
    queue_shortcut(screencast, COMMAND_DEACTIVATE, shortcut->session, shortcut->id);
}
